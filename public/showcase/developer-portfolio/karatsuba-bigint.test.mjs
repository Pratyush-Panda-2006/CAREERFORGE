import test from 'node:test';
import assert from 'node:assert/strict';
import { DeveloperPortfolioKaratsubaEngine } from './karatsuba-bigint.js';

const engine = new DeveloperPortfolioKaratsubaEngine();

function check(a, b) {
  const x = BigInt(a);
  const y = BigInt(b);
  assert.equal(engine.multiplyKaratsuba(a, b), String(x * y));
  assert.equal(engine.addStrings(a, b), String(x + y));
  assert.equal(engine.subStrings(a, b), String(x - y));
}

test('zero, leading zeros and signs normalize correctly', () => {
  check('-000', '-25');
  check('0', '0');
  check('+00123', '-123');
  check('-54', '-67');
  check('-1', '000');
});

test('asymmetric lengths work in both orders', () => {
  const long = '9876543210'.repeat(90);
  for (const short of ['-7', '12345678901234567890123']) {
    check(long, short);
    check(short, long);
  }
});

test('200-digit operands handle carries, borrows and opposite signs', () => {
  check('9'.repeat(200), '-8' + '1234567890'.repeat(19) + '123456789');
  check('1' + '0'.repeat(199), '9'.repeat(200));
});

test('large recursive multiplication matches the native reference', () => {
  check('31415926535'.repeat(100), '2718281828'.repeat(101));
  const metrics = engine.getMetrics();
  assert.equal(metrics.schoolbookProducts, 1100 * 1010);
  assert.ok(metrics.digitProducts > 0 && metrics.digitProducts < metrics.schoolbookProducts);
  assert.ok(metrics.maxDepth > 1);
});

test('one split uses three children and resets counters on the next run', () => {
  check('1'.repeat(20), '2'.repeat(20));
  assert.deepEqual(engine.getMetrics(), {
    schoolbookProducts: 400, digitProducts: 300, calls: 4, maxDepth: 1, callsByDepth: [1, 3]
  });
  check('12', '34');
  assert.deepEqual(engine.getMetrics(), {
    schoolbookProducts: 4, digitProducts: 4, calls: 1, maxDepth: 0, callsByDepth: [1]
  });
});

test('rejects malformed integers', () => {
  for (const invalid of ['', ' ', '-', '3.5', '2e8', '12x', '--1']) {
    assert.throws(() => engine.multiplyKaratsuba('1', invalid), TypeError);
  }
});

test('depth counts cover every call and are independent of the returned snapshot', () => {
  check('-' + '9'.repeat(1025), '9'.repeat(1025));
  const { calls, maxDepth, callsByDepth } = engine.getMetrics();
  assert.equal(callsByDepth.length, maxDepth + 1);
  assert.equal(callsByDepth.reduce((sum, n) => sum + n, 0), calls);
  callsByDepth[0] = 99;
  assert.equal(engine.getMetrics().callsByDepth[0], 1);
});

test('odd lengths and zero-filled halves across the schoolbook cutoff', () => {
  for (const length of [15, 16, 17, 31, 32, 33, 65, 201]) {
    check('1' + '0'.repeat(length - 1), '-' + '9'.repeat(length));
    check('7'.repeat(length), '1' + '0'.repeat(2 * length));
  }
});

test('signed carries across 1,200 digits and normalized zero reset the profile', () => {
  const nines = '9'.repeat(1200);
  check('-' + nines, '-1');
  check('+' + nines, '-1');
  check('-0000', nines);
  const metrics = engine.getMetrics();
  assert.equal(metrics.digitProducts, 0);
  assert.equal(metrics.calls, 1);
  assert.deepEqual(metrics.callsByDepth, [1]);
});

test('operand order preserves products and recursion profiles for unequal lengths', () => {
  const a = '-' + '9876543210'.repeat(105);
  const b = '123456789'.repeat(37);
  check(a, b);
  const profile = engine.getMetrics();
  check(b, a);
  assert.deepEqual(engine.getMetrics(), profile);
  assert.equal(profile.schoolbookProducts, 1050 * 333);
});

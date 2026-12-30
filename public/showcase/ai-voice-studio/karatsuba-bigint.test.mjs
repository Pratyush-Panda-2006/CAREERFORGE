import test from 'node:test';
import assert from 'node:assert/strict';
import { AiVoiceStudioKaratsubaEngine } from './karatsuba-bigint.js';

const engine = new AiVoiceStudioKaratsubaEngine();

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
    schoolbookProducts: 400, digitProducts: 300, calls: 4, maxDepth: 1
  });
  check('12', '34');
  assert.deepEqual(engine.getMetrics(), {
    schoolbookProducts: 4, digitProducts: 4, calls: 1, maxDepth: 0
  });
});

test('rejects malformed integers', () => {
  for (const invalid of ['', ' ', '-', '3.5', '2e8', '12x', '--1']) {
    assert.throws(() => engine.multiplyKaratsuba('1', invalid), TypeError);
  }
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { EcommerceStoreKaratsubaEngine } from './karatsuba-bigint.js';

function checkArithmetic(engine, a, b) {
  const left = BigInt(a);
  const right = BigInt(b);
  assert.equal(engine.addStrings(a, b), String(left + right));
  assert.equal(engine.subStrings(a, b), String(left - right));
  assert.equal(engine.multiplyKaratsuba(a, b), String(left * right));
}

test('signed and padded decimal operands produce canonical results, including zero', () => {
  const engine = new EcommerceStoreKaratsubaEngine();
  for (const a of ['0', '-0000', '+00009', ' -00099 ', '200']) {
    for (const b of ['-0', '00009', '-99', '+200']) checkArithmetic(engine, a, b);
  }
});

test('asymmetric lengths work in either order, including zero low halves', () => {
  const engine = new EcommerceStoreKaratsubaEngine();
  const long = '123456789'.repeat(83) + '0'.repeat(253);
  for (const short of ['-7', '987654321098765432109']) {
    checkArithmetic(engine, long, short);
    checkArithmetic(engine, short, long);
  }
});

test('200-digit operands match native arithmetic through long carry and borrow chains', () => {
  const engine = new EcommerceStoreKaratsubaEngine();
  const nines = '9'.repeat(200);
  const power = '1' + '0'.repeat(199);
  checkArithmetic(engine, nines, nines);
  checkArithmetic(engine, power, '-1');
  checkArithmetic(engine, power, '1');
  checkArithmetic(engine, '-' + nines, '9876543210'.repeat(20));
});

test('dense operands above 1,000 digits give the exact product with fewer digit products', () => {
  const engine = new EcommerceStoreKaratsubaEngine();
  const a = '-' + '3141592653589793'.repeat(67);
  const b = '987654321012345'.repeat(69);
  checkArithmetic(engine, a, b);
  const metrics = engine.getMetrics();
  assert.equal(metrics.schoolbookDigitProducts, 1072 * 1035);
  assert.ok(metrics.karatsubaDigitProducts > 0 && metrics.karatsubaDigitProducts < metrics.schoolbookDigitProducts);
  assert.equal(metrics.maxDepth, metrics.callsByDepth.length - 1);
  assert.ok(metrics.maxDepth > 1);
  assert.equal(metrics.karatsubaCalls, metrics.callsByDepth.reduce((sum, count) => sum + count, 0));
});

test('one balanced split performs three child calls and counts their digit products', () => {
  const engine = new EcommerceStoreKaratsubaEngine();
  checkArithmetic(engine, '1'.repeat(20), '2'.repeat(20));
  assert.deepEqual(engine.getMetrics(), {
    schoolbookDigitProducts: 400, karatsubaDigitProducts: 300,
    karatsubaCalls: 4, callsByDepth: [1, 3], maxDepth: 1,
  });
  engine.getMetrics().callsByDepth[0] = 99;
  assert.deepEqual(engine.getMetrics().callsByDepth, [1, 3]);
  checkArithmetic(engine, '00012', '034');
  assert.deepEqual(engine.getMetrics(), {
    schoolbookDigitProducts: 4, karatsubaDigitProducts: 4,
    karatsubaCalls: 1, callsByDepth: [1], maxDepth: 0,
  });
  checkArithmetic(engine, '-0', '99999');
  assert.equal(engine.getMetrics().karatsubaDigitProducts, 0);
  assert.equal(engine.getMetrics().schoolbookDigitProducts, 0);
});

test('odd splits, the leaf cutoff, and carry-expanded middle products match BigInt', () => {
  const engine = new EcommerceStoreKaratsubaEngine();
  for (const length of [15, 16, 17, 31, 32, 33, 63, 64, 65, 127, 128, 129]) {
    checkArithmetic(engine, '9'.repeat(length), '8'.repeat(length + 1));
    checkArithmetic(engine, '1' + '0'.repeat(length), '1' + '0'.repeat(length - 1));
  }
});

test('invalid operands are rejected and preserve the last successful profile', () => {
  const engine = new EcommerceStoreKaratsubaEngine();
  engine.multiplyKaratsuba('123', '-456');
  const before = engine.getMetrics();
  for (const invalid of ['', ' ', '+', '--1', '1.5', '1e3', '0xFF', '1 2', '1\n2', null, 12]) {
    for (const method of ['addStrings', 'subStrings', 'multiplyKaratsuba']) {
      assert.throws(() => engine[method](invalid, '1'), TypeError);
      assert.throws(() => engine[method]('1', invalid), TypeError);
    }
  }
  assert.deepEqual(engine.getMetrics(), before);
});

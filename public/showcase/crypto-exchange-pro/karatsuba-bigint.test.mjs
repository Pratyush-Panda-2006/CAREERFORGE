import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CryptoExchangeProKaratsubaEngine,
  formatDigitChunks,
  generateRandomDigits,
} from './karatsuba-bigint.js';

const MODULE_DIR = dirname(fileURLToPath(import.meta.url));

function seededDigits(length, seed) {
  let state = seed >>> 0;
  const out = new Array(length);
  for (let i = 0; i < length; i += 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    out[i] = String(i === 0 ? 1 + (state % 9) : state % 10);
  }
  return out.join('');
}

test('zero, negative, sign normalization, and leading zeros match BigInt', () => {
  const engine = new CryptoExchangeProKaratsubaEngine();

  assert.equal(engine.multiplyKaratsuba('0', '0'), '0');
  assert.equal(engine.multiplyKaratsuba('0', '987654321987654321987654321'), '0');
  assert.equal(engine.multiplyKaratsuba('987654321987654321987654321', '0'), '0');
  assert.equal(engine.multiplyKaratsuba('-0', '12345678901234567890'), '0');
  assert.equal(engine.multiplyKaratsuba('-0000', '+00000'), '0');

  const zeroMetrics = engine.getMetrics();
  assert.equal(zeroMetrics.zeroShortCircuit, true);
  assert.equal(zeroMetrics.karatsubaCalls, 0);
  assert.equal(zeroMetrics.schoolbookOps, 0);

  assert.equal(engine.multiplyKaratsuba('  +00042  ', '  -00010  '), '-420');

  const negA = '-123456789012345678901234567890';
  const posB = '98765432109876543210';
  const negB = '-888888888888888888888888888888';

  assert.equal(engine.multiplyKaratsuba(negA, posB), String(BigInt(negA) * BigInt(posB)));
  assert.equal(engine.multiplyKaratsuba(posB, negA), String(BigInt(posB) * BigInt(negA)));
  assert.equal(engine.multiplyKaratsuba(negA, negB), String(BigInt(negA) * BigInt(negB)));
});

test('asymmetric-length multiplication matches BigInt exactly', () => {
  const engine = new CryptoExchangeProKaratsubaEngine();
  const pairs = [
    ['7', seededDigits(200, 11)],
    [seededDigits(200, 19), '9'],
    [seededDigits(17, 23), seededDigits(199, 29)],
    [`-${seededDigits(256, 37)}`, seededDigits(19, 41)],
    [seededDigits(50, 43), `-${seededDigits(12, 47)}`],
    [`000000${seededDigits(128, 53)}`, seededDigits(31, 59)],
  ];

  for (const [a, b] of pairs) {
    assert.equal(engine.multiplyKaratsuba(a, b), String(BigInt(a) * BigInt(b)));
    assert.equal(engine.multiplySchoolbook(a, b), String(BigInt(a) * BigInt(b)));
  }
});

test('200-digit multiplication matches BigInt and satisfies profiler invariants', () => {
  const engine = new CryptoExchangeProKaratsubaEngine({ threshold: 16 });

  const allNines = '9'.repeat(200);
  const edgeB = '9'.repeat(195) + '12345';
  assert.equal(engine.multiplyKaratsuba(allNines, edgeB), String(BigInt(allNines) * BigInt(edgeB)));

  const a = seededDigits(200, 101);
  const b = seededDigits(200, 202);
  const product = engine.multiplyKaratsuba(a, b);
  assert.equal(product, String(BigInt(a) * BigInt(b)));

  const m = engine.getMetrics();
  assert.ok(m.karatsubaCalls > 1);
  assert.equal(m.recursiveSplits + m.baseCaseCalls, m.karatsubaCalls);
  assert.equal(m.schoolbookOps, 200 * 200);
  assert.ok(m.karatsubaOps < m.schoolbookOps);
  assert.ok(m.karatsubaCalls < m.fourWaySubCalls);
  assert.ok(m.digitMulSpeedup > 1);
  assert.ok(m.subCallReductionRatio > 1);
  assert.ok(m.subCallSavingsPercent > 0);
  assert.ok(m.maxDepth >= 4);
  assert.equal(m.productLength, product.length);
  assert.ok(m.callTrace.length > 0 && m.callTrace.length <= 24);

  const histSum = Object.values(m.depthHistogram).reduce((sum, count) => sum + count, 0);
  assert.equal(histSum, m.karatsubaCalls);
});

test('1,024-digit multiplication matches BigInt with strong sub-call savings', () => {
  const engine = new CryptoExchangeProKaratsubaEngine({ threshold: 16 });
  const a = seededDigits(1024, 307);
  const b = seededDigits(1024, 409);

  const product = engine.multiplyKaratsuba(a, b);
  assert.equal(product, String(BigInt(a) * BigInt(b)));

  const m = engine.getMetrics();
  assert.ok(m.karatsubaCalls < m.fourWaySubCalls);
  assert.ok(m.karatsubaOps < m.schoolbookOps);
  assert.ok(m.digitMulSpeedup > 3);
  assert.ok(m.subCallReductionRatio > 2.5);
  assert.equal(m.operandALength, 1024);
  assert.equal(m.operandBLength, 1024);
  assert.equal(m.productLength, product.length);
});

test('addStrings and subStrings handle carries, borrows, signs, and large lengths', () => {
  const engine = new CryptoExchangeProKaratsubaEngine();
  const cases = [
    ['0', '0'],
    ['-0', '0'],
    ['99999999999999999999', '1'],
    ['100000000000000000000', '1'],
    ['-500', '500'],
    ['-500', '300'],
    ['300', '-500'],
    ['-500', '-700'],
    [seededDigits(220, 701), seededDigits(195, 709)],
    [`-${seededDigits(220, 809)}`, seededDigits(220, 811)],
    [seededDigits(220, 821), `-${seededDigits(220, 823)}`],
    [`-${seededDigits(180, 827)}`, `-${seededDigits(240, 829)}`],
  ];

  for (const [a, b] of cases) {
    assert.equal(engine.addStrings(a, b), String(BigInt(a) + BigInt(b)));
    assert.equal(engine.subStrings(a, b), String(BigInt(a) - BigInt(b)));
  }
});

test('custom thresholds terminate cleanly and produce exact results', () => {
  const a = seededDigits(97, 901);
  const b = seededDigits(97, 907);
  const expected = String(BigInt(a) * BigInt(b));

  for (const threshold of [1, 3, 4, 8, 32, 64]) {
    const engine = new CryptoExchangeProKaratsubaEngine({ threshold });
    assert.equal(engine.multiplyKaratsuba(a, b), expected);
    const m = engine.getMetrics();
    assert.equal(m.threshold, threshold);
    assert.ok(m.effectiveThreshold >= 3);
  }
});

test('getMetrics returns an isolated clone', () => {
  const engine = new CryptoExchangeProKaratsubaEngine();
  engine.multiplyKaratsuba(seededDigits(64, 15), seededDigits(64, 17));

  const snapshot = engine.getMetrics();
  snapshot.karatsubaCalls = -999;
  snapshot.depthHistogram[0] = -999;
  snapshot.callTrace[0].lenA = -999;

  const fresh = engine.getMetrics();
  assert.ok(fresh.karatsubaCalls > 0);
  assert.equal(fresh.depthHistogram[0], 1);
  assert.equal(fresh.callTrace[0].lenA, 64);
});

test('validates invalid operands and constructor options', () => {
  assert.throws(() => new CryptoExchangeProKaratsubaEngine({ threshold: 0 }), RangeError);
  assert.throws(() => new CryptoExchangeProKaratsubaEngine({ threshold: -4 }), RangeError);
  assert.throws(() => new CryptoExchangeProKaratsubaEngine({ threshold: 2.5 }), RangeError);

  const engine = new CryptoExchangeProKaratsubaEngine();
  assert.throws(() => engine.multiplyKaratsuba(12345, '1'), TypeError);
  assert.throws(() => engine.multiplyKaratsuba('1', 12345), TypeError);
  assert.throws(() => engine.addStrings('12a3', '4'), RangeError);
  assert.throws(() => engine.subStrings('12.34', '1'), RangeError);
  assert.throws(() => engine.multiplyKaratsuba('', '10'), RangeError);
  assert.throws(() => engine.multiplyKaratsuba('--10', '10'), RangeError);
});

test('generateRandomDigits and formatDigitChunks helpers behave correctly', () => {
  const d128 = generateRandomDigits(128);
  assert.match(d128, /^[1-9]\d{127}$/);

  const engine = new CryptoExchangeProKaratsubaEngine();
  const d64 = engine.generateRandomDigits(64);
  assert.match(d64, /^[1-9]\d{63}$/);

  assert.throws(() => generateRandomDigits(0), RangeError);

  assert.deepEqual(formatDigitChunks('1234567890123456', 8), ['12345678', '90123456']);
  assert.deepEqual(formatDigitChunks('-123456789', 8), ['-1', '23456789']);
  assert.deepEqual(formatDigitChunks('0', 8), ['0']);
});

test('karatsuba-bigint.js contains no native BigInt usage and matches HTML element IDs', () => {
  const jsSource = readFileSync(join(MODULE_DIR, 'karatsuba-bigint.js'), 'utf8');
  const htmlSource = readFileSync(join(MODULE_DIR, 'karatsuba-bigint.html'), 'utf8');

  assert.doesNotMatch(jsSource, /\bBigInt\b/);
  assert.doesNotMatch(jsSource, /\b\d+n\b/);

  const idRefs = [...jsSource.matchAll(/getElementById\(['"]([^'"]+)['"]\)/g)].map((m) => m[1]);
  assert.ok(idRefs.length > 0);
  for (const id of idRefs) {
    assert.ok(
      htmlSource.includes(`id="${id}"`),
      `HTML missing element with id="${id}" referenced in karatsuba-bigint.js`
    );
  }
});

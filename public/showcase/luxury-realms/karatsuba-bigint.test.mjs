import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  LuxuryRealmsKaratsubaEngine,
  formatDigitChunks,
} from './karatsuba-bigint.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function makeDeterministicDigits(length, seed = 17) {
  let state = seed >>> 0;
  const chars = new Array(length);
  for (let i = 0; i < length; i++) {
    state = (state * 1664525 + 1013904223) >>> 0;
    const digit = state % 10;
    chars[i] = i === 0 && length > 1 && digit === 0 ? '9' : String(digit);
  }
  return chars.join('');
}

test('addStrings and subStrings match BigInt across carries, borrows, negatives, and 250-digit values', () => {
  const engine = new LuxuryRealmsKaratsubaEngine();
  const pairs = [
    ['0', '0'],
    ['-0', '0'],
    ['999999999999999999999999', '1'],
    ['1000000000000000000000000', '1'],
    ['123456789', '-123456789'],
    ['-500', '200'],
    ['200', '-500'],
    ['-999', '-1'],
    ['00042', '00058'],
    [makeDeterministicDigits(250, 11), makeDeterministicDigits(250, 29)],
    [`-${makeDeterministicDigits(250, 31)}`, makeDeterministicDigits(210, 43)],
    [makeDeterministicDigits(180, 53), `-${makeDeterministicDigits(260, 67)}`],
  ];

  for (const [a, b] of pairs) {
    const expectedSum = (BigInt(a) + BigInt(b)).toString();
    const expectedDiff = (BigInt(a) - BigInt(b)).toString();
    assert.equal(engine.addStrings(a, b), expectedSum, `addStrings(${a}, ${b})`);
    assert.equal(engine.subStrings(a, b), expectedDiff, `subStrings(${a}, ${b})`);
  }
});

test('multiplyKaratsuba handles zero, negative-zero, and leading-zero inputs accurately', () => {
  const engine = new LuxuryRealmsKaratsubaEngine();
  const huge = makeDeterministicDigits(200, 101);
  const cases = [
    ['0', '0'],
    ['-0', '0'],
    ['0', huge],
    [huge, '0'],
    ['0', `-${huge}`],
    ['-0', `-${huge}`],
    ['0000000000', '98765432109876543210'],
    ['  +000123  ', '  -000045  '],
  ];

  for (const [a, b] of cases) {
    const expected = (BigInt(a.trim()) * BigInt(b.trim())).toString();
    assert.equal(engine.multiplyKaratsuba(a, b), expected, `multiply(${a}, ${b})`);
  }

  // Confirm pure zero run short-circuits in a single call
  engine.multiplyKaratsuba('0', huge);
  const metrics = engine.getMetrics();
  assert.equal(metrics.karatsubaCalls, 1);
  assert.equal(metrics.zeroShortCircuits, 1);
  assert.equal(metrics.leafDigitOps, 0);
});

test('multiplyKaratsuba handles all negative sign combinations and boundary all-9s inputs', () => {
  const engine = new LuxuryRealmsKaratsubaEngine();
  const cases = [
    ['-1', '-1'],
    ['-1', '1'],
    ['1', '-1'],
    ['99', '99'],
    ['999', '999'],
    ['9999', '9999'],
    ['-999999999999', '999999999999'],
    ['9'.repeat(200), '9'.repeat(200)],
    [`-${'9'.repeat(200)}`, '9'.repeat(200)],
    [`-${'9'.repeat(200)}`, `-${'9'.repeat(200)}`],
  ];

  for (const [a, b] of cases) {
    const expected = (BigInt(a) * BigInt(b)).toString();
    assert.equal(engine.multiplyKaratsuba(a, b), expected);
    assert.equal(engine.multiplySchoolbook(a, b), expected);
  }
});

test('multiplyKaratsuba matches BigInt for asymmetric-length operands', () => {
  const engine = new LuxuryRealmsKaratsubaEngine({ baseThreshold: 8 });
  const shapes = [
    [1, 200],
    [200, 1],
    [3, 150],
    [150, 3],
    [17, 180],
    [180, 17],
    [9, 240],
    [211, 29],
  ];

  shapes.forEach(([lenA, lenB], idx) => {
    const a = (idx % 2 === 1 ? '-' : '') + makeDeterministicDigits(lenA, 200 + idx * 7);
    const b = (idx % 3 === 1 ? '-' : '') + makeDeterministicDigits(lenB, 500 + idx * 13);
    const expected = (BigInt(a) * BigInt(b)).toString();
    assert.equal(engine.multiplyKaratsuba(a, b), expected, `shape ${lenA}x${lenB}`);
  });
});

test('multiplyKaratsuba matches BigInt exactly for 200-digit numbers across thresholds', () => {
  const a = makeDeterministicDigits(200, 777);
  const b = makeDeterministicDigits(200, 999);
  const expected = (BigInt(a) * BigInt(b)).toString();

  for (const threshold of [1, 2, 3, 4, 8, 16, 32]) {
    const engine = new LuxuryRealmsKaratsubaEngine({ baseThreshold: threshold });
    const actual = engine.multiplyKaratsuba(a, b);
    assert.equal(actual, expected, `200-digit mismatch at threshold=${threshold}`);
  }
});

test('multiplyKaratsuba handles 1,000+ digit integers accurately and outperforms schoolbook op count', () => {
  const engine = new LuxuryRealmsKaratsubaEngine({ baseThreshold: 8 });
  const a = makeDeterministicDigits(1024, 1337);
  const b = makeDeterministicDigits(1024, 4242);
  const expected = (BigInt(a) * BigInt(b)).toString();

  const actual = engine.multiplyKaratsuba(a, b);
  assert.equal(actual, expected);

  const metrics = engine.getMetrics();
  assert.equal(metrics.digitsA, 1024);
  assert.equal(metrics.digitsB, 1024);
  assert.equal(metrics.schoolbookOps, 1024 * 1024);
  assert.equal(metrics.productDigits, actual.length);
  assert.ok(metrics.maxDepth >= 5, `expected deep recursion, got ${metrics.maxDepth}`);
  assert.ok(
    metrics.leafDigitOps < metrics.schoolbookOps,
    `expected Karatsuba leaf ops (${metrics.leafDigitOps}) < schoolbook ops (${metrics.schoolbookOps})`
  );
  assert.ok(metrics.speedupRatio > 3, `expected >3x op speedup at 1024d, got ${metrics.speedupRatio}`);

  const depthSum = metrics.depthCounts.reduce((acc, count) => acc + (count || 0), 0);
  assert.equal(depthSum, metrics.karatsubaCalls);

  // Negative asymmetric 1,000+ digit check
  const negA = `-${makeDeterministicDigits(1050, 8080)}`;
  const posB = makeDeterministicDigits(1000, 9090);
  assert.equal(engine.multiplyKaratsuba(negA, posB), (BigInt(negA) * BigInt(posB)).toString());
});

test('getMetrics returns an isolated snapshot and resets between multiplications', () => {
  const engine = new LuxuryRealmsKaratsubaEngine({ baseThreshold: 8 });
  engine.multiplyKaratsuba(makeDeterministicDigits(128, 55), makeDeterministicDigits(128, 66));
  const snap1 = engine.getMetrics();
  const originalDepth0 = snap1.depthCounts[0];
  snap1.karatsubaCalls = 999999;
  snap1.depthCounts[0] = 999;

  const snap1Again = engine.getMetrics();
  assert.notEqual(snap1Again.karatsubaCalls, 999999);
  assert.equal(snap1Again.depthCounts[0], originalDepth0);

  engine.multiplyKaratsuba('12', '34');
  const snap2 = engine.getMetrics();
  assert.equal(snap2.karatsubaCalls, 1);
  assert.equal(snap2.maxDepth, 0);
  assert.equal(snap2.schoolbookOps, 4);
});

test('helper utilities and input validation behave as expected', () => {
  const engine = new LuxuryRealmsKaratsubaEngine();
  assert.throws(() => engine.multiplyKaratsuba('', '12'), RangeError);
  assert.throws(() => engine.multiplyKaratsuba('12.34', '5'), RangeError);
  assert.throws(() => engine.multiplyKaratsuba('12a', '5'), RangeError);
  assert.throws(() => engine.multiplyKaratsuba(123, '5'), TypeError);
  assert.throws(() => new LuxuryRealmsKaratsubaEngine({ baseThreshold: 0 }), RangeError);

  const generated = LuxuryRealmsKaratsubaEngine.generateRandomInteger(128);
  assert.equal(generated.length, 128);
  assert.match(generated, /^[1-9]\d{127}$/);

  const chunked = formatDigitChunks('-1234567890', 4);
  assert.equal(chunked.negative, true);
  assert.deepEqual(chunked.chunks, ['12', '3456', '7890']);
  assert.equal(chunked.totalDigits, 10);
});

test('karatsuba-bigint.js does not use native BigInt', () => {
  const src = fs.readFileSync(path.join(__dirname, 'karatsuba-bigint.js'), 'utf8');
  assert.equal(/\bBigInt\b/.test(src), false, 'karatsuba-bigint.js must not reference BigInt');
});

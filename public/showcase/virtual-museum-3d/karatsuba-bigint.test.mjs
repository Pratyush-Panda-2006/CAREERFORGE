import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { VirtualMuseum3dKaratsubaEngine } from './karatsuba-bigint.js';

function makePrng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function genDigits(len, rng) {
  let out = String(1 + Math.floor(rng() * 9));
  for (let i = 1; i < len; i += 1) {
    out += String(Math.floor(rng() * 10));
  }
  return out;
}

test('addStrings and subStrings handle carries, borrows, signs, and leading zeros', () => {
  const engine = new VirtualMuseum3dKaratsubaEngine();

  assert.equal(engine.addStrings('0', '0'), '0');
  assert.equal(engine.addStrings('-0', '+000'), '0');
  assert.equal(engine.addStrings('000999', '0001'), '1000');
  assert.equal(engine.addStrings('-50', '20'), '-30');
  assert.equal(engine.addStrings('20', '-50'), '-30');
  assert.equal(engine.addStrings('-50', '-20'), '-70');
  assert.equal(engine.addStrings('-42', '42'), '0');
  assert.equal(engine.addStrings('+123456789', '+987654321'), '1111111110');

  assert.equal(engine.subStrings('0', '0'), '0');
  assert.equal(engine.subStrings('-5', '-5'), '0');
  assert.equal(engine.subStrings('1000', '1'), '999');
  assert.equal(engine.subStrings('20', '50'), '-30');
  assert.equal(engine.subStrings('-20', '50'), '-70');
  assert.equal(engine.subStrings('20', '-50'), '70');
  assert.equal(engine.subStrings('-20', '-50'), '30');

  const rng = makePrng(2026);
  const bigA = genDigits(250, rng);
  const bigB = genDigits(197, rng);
  assert.equal(engine.addStrings(bigA, bigB), (BigInt(bigA) + BigInt(bigB)).toString());
  assert.equal(engine.subStrings(bigA, bigB), (BigInt(bigA) - BigInt(bigB)).toString());
  assert.equal(engine.subStrings(bigB, bigA), (BigInt(bigB) - BigInt(bigA)).toString());
});

test('multiplyKaratsuba matches BigInt for zero edge cases', () => {
  const engine = new VirtualMuseum3dKaratsubaEngine();
  const large = '9'.repeat(200);
  const pairs = [
    ['0', '0'],
    ['0', '42'],
    ['42', '0'],
    ['-0', '123456789'],
    ['0000', `-0${large}`],
    ['0', `-${large}`],
    [large, '0'],
  ];

  for (const [a, b] of pairs) {
    const got = engine.multiplyKaratsuba(a, b);
    const expected = (BigInt(a) * BigInt(b)).toString();
    assert.equal(got, expected, `mismatch for ${a} * ${b}`);
    assert.equal(got, '0');
    assert.equal(engine.getMetrics().signResult, 0);
  }
});

test('multiplyKaratsuba matches BigInt for negative and signed combinations', () => {
  const engine = new VirtualMuseum3dKaratsubaEngine();
  const rng = makePrng(8014);
  const a = genDigits(85, rng);
  const b = genDigits(85, rng);

  const cases = [
    [`-${a}`, b],
    [a, `-${b}`],
    [`-${a}`, `-${b}`],
    [`+${a}`, `-${b}`],
    ['-1', a],
    [b, '-1'],
    ['-1', '-1'],
  ];

  for (const [x, y] of cases) {
    const got = engine.multiplyKaratsuba(x, y);
    const expected = (BigInt(x) * BigInt(y)).toString();
    assert.equal(got, expected);
  }
});

test('multiplyKaratsuba matches BigInt for asymmetric-length operands', () => {
  const engine = new VirtualMuseum3dKaratsubaEngine();
  const rng = makePrng(1337);
  const pairs = [
    ['7', genDigits(200, rng)],
    [genDigits(200, rng), '9'],
    ['123', genDigits(180, rng)],
    [genDigits(175, rng), '9876543210987654321'],
    ['0000045', `000${genDigits(210, rng)}`],
    [`-${genDigits(37, rng)}`, genDigits(260, rng)],
    ['1', genDigits(300, rng)],
    [genDigits(1, rng), '1'],
  ];

  for (const [a, b] of pairs) {
    const got = engine.multiplyKaratsuba(a, b);
    const expected = (BigInt(a) * BigInt(b)).toString();
    assert.equal(got, expected);
  }
});

test('multiplyKaratsuba matches BigInt for 200-digit numbers and carry-heavy all-9s', () => {
  const engine = new VirtualMuseum3dKaratsubaEngine({ threshold: 1 });
  const rng = makePrng(99991);

  for (let trial = 0; trial < 5; trial += 1) {
    const a = genDigits(200, rng);
    const b = genDigits(200, rng);
    const got = engine.multiplyKaratsuba(a, b);
    const expected = (BigInt(a) * BigInt(b)).toString();
    assert.equal(got, expected);
    assert.equal(engine.multiplySchoolbook(a, b), expected);
  }

  const allNines200 = '9'.repeat(200);
  const gotNines = engine.multiplyKaratsuba(allNines200, allNines200);
  assert.equal(gotNines, (BigInt(allNines200) * BigInt(allNines200)).toString());

  const metrics = engine.getMetrics();
  assert.equal(metrics.digitsA, 200);
  assert.equal(metrics.digitsB, 200);
  assert.equal(metrics.schoolbookMultiplications, 40_000);
  assert.ok(metrics.karatsubaOps < metrics.schoolbookMultiplications);
  assert.ok(metrics.karatsubaCalls < metrics.schoolbookMultiplications);
  assert.ok(metrics.maxDepth >= 7);
  assert.equal(
    metrics.depthHistogram.reduce((acc, c) => acc + c, 0),
    metrics.karatsubaCalls,
  );
  assert.equal(metrics.usedNativeBigInt, false);
});

test('multiplyKaratsuba handles 1,000+ digit integers and beats schoolbook op counts', () => {
  const engine = new VirtualMuseum3dKaratsubaEngine({ threshold: 1 });
  const rng = makePrng(424242);
  const a = genDigits(1024, rng);
  const b = genDigits(1024, rng);

  const got = engine.multiplyKaratsuba(a, b);
  const expected = (BigInt(a) * BigInt(b)).toString();
  assert.equal(got, expected);

  const metrics = engine.getMetrics();
  assert.equal(metrics.digitsA, 1024);
  assert.equal(metrics.digitsB, 1024);
  assert.equal(metrics.schoolbookMultiplications, 1_048_576);
  assert.ok(metrics.karatsubaOps < metrics.schoolbookMultiplications / 10);
  assert.ok(metrics.opSpeedupRatio > 10);
  assert.ok(metrics.maxDepth >= 10);
});

test('multiplyKaratsuba works across hybrid thresholds and rejects invalid inputs', () => {
  const rng = makePrng(777);
  const a = genDigits(128, rng);
  const b = genDigits(128, rng);
  const expected = (BigInt(a) * BigInt(b)).toString();

  for (const threshold of [1, 4, 8, 16]) {
    const engine = new VirtualMuseum3dKaratsubaEngine({ threshold });
    assert.equal(engine.multiplyKaratsuba(a, b), expected);
    assert.equal(engine.getMetrics().threshold, threshold);
  }

  const engine = new VirtualMuseum3dKaratsubaEngine();
  assert.throws(() => new VirtualMuseum3dKaratsubaEngine({ threshold: 0 }), RangeError);
  assert.throws(() => engine.addStrings('12.34', '5'), RangeError);
  assert.throws(() => engine.subStrings('abc', '1'), RangeError);
  assert.throws(() => engine.multiplyKaratsuba('', '10'), RangeError);
  assert.throws(() => engine.multiplyKaratsuba(123, '10'), TypeError);
});

test('karatsuba-bigint.js source contains zero native BigInt references', () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const source = fs.readFileSync(path.join(here, 'karatsuba-bigint.js'), 'utf8');
  assert.doesNotMatch(source, /\bBigInt\b/);
  assert.doesNotMatch(source, /\d+n\b/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  RenewableMicrogridKaratsubaEngine,
  DEFAULT_BASE_CASE_THRESHOLD,
  MIN_BASE_CASE_THRESHOLD,
  KARATSUBA_EXPONENT,
  generateRandomIntegerString,
  formatDigitChunks,
} from './karatsuba-bigint.js';

/**
 * Deterministic LCG-based digit string generator for reproducible tests.
 * @param {number} digits
 * @param {number} seed
 */
function deterministicDigits(digits, seed) {
  let state = seed >>> 0;
  const chars = new Array(digits);
  for (let i = 0; i < digits; i += 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const d = i === 0 ? 1 + (state % 9) : state % 10;
    chars[i] = String(d);
  }
  return chars.join('');
}

test('zero operands, leading zeros, and explicit plus signs match BigInt', () => {
  const engine = new RenewableMicrogridKaratsubaEngine();
  const cases = [
    ['0', '0'],
    ['0', '987654321987654321987654321'],
    ['987654321987654321987654321', '0'],
    ['-0', '12345678901234567890'],
    ['-99999999999999999999', '-0'],
    ['0000012345', '00067890'],
    ['+42000000000000000000', '+19'],
    ['   -000123   ', '  +000456  '],
  ];

  for (const [a, b] of cases) {
    const expected = String(BigInt(a.trim()) * BigInt(b.trim()));
    assert.equal(engine.multiplyKaratsuba(a, b), expected, `${a} * ${b}`);
  }

  engine.multiplyKaratsuba('0', '9'.repeat(200));
  const zeroMetrics = engine.getMetrics();
  assert.equal(zeroMetrics.shortCircuited, true);
  assert.equal(zeroMetrics.maxDepth, 0);
  assert.equal(zeroMetrics.karatsubaDigitMuls, 0);
  assert.equal(zeroMetrics.sign, '0');
  assert.equal(engine.getLastSplit(), null);
});

test('negative and mixed-sign multiplications match BigInt exactly', () => {
  const engine = new RenewableMicrogridKaratsubaEngine();
  const a = deterministicDigits(85, 101);
  const b = deterministicDigits(72, 202);

  assert.equal(engine.multiplyKaratsuba('-' + a, b), String(-BigInt(a) * BigInt(b)));
  assert.equal(engine.getMetrics().sign, '-');

  assert.equal(engine.multiplyKaratsuba(a, '-' + b), String(BigInt(a) * -BigInt(b)));
  assert.equal(engine.getMetrics().sign, '-');

  assert.equal(engine.multiplyKaratsuba('-' + a, '-' + b), String(-BigInt(a) * -BigInt(b)));
  assert.equal(engine.getMetrics().sign, '+');
});

test('asymmetric-length multiplications match BigInt exactly', () => {
  const engine = new RenewableMicrogridKaratsubaEngine();
  const pairs = [
    ['7', deterministicDigits(300, 3)],
    [deterministicDigits(300, 4), '9'],
    [deterministicDigits(200, 5), deterministicDigits(17, 6)],
    [deterministicDigits(19, 7), deterministicDigits(250, 8)],
    [deterministicDigits(1000, 9), '12345'],
    ['-' + deterministicDigits(512, 10), deterministicDigits(33, 11)],
  ];

  for (const [a, b] of pairs) {
    const expected = String(BigInt(a) * BigInt(b));
    assert.equal(engine.multiplyKaratsuba(a, b), expected, `len ${a.length} x ${b.length}`);
  }
});

test('200-digit multiplications match BigInt exactly with positive recursion metrics', () => {
  const engine = new RenewableMicrogridKaratsubaEngine();
  const pairs = [
    ['9'.repeat(200), '9'.repeat(200)],
    ['7'.repeat(200), '9'.repeat(195) + '12345'],
    ['1' + '0'.repeat(199), '1' + '0'.repeat(199)],
    [deterministicDigits(200, 42), deterministicDigits(200, 84)],
    ['-' + deterministicDigits(200, 1234), deterministicDigits(200, 5678)],
  ];

  for (const [a, b] of pairs) {
    const actual = engine.multiplyKaratsuba(a, b);
    const expected = String(BigInt(a) * BigInt(b));
    assert.equal(actual, expected);

    const metrics = engine.getMetrics();
    assert.ok(metrics.karatsubaCalls > 1, 'expected recursive Karatsuba calls');
    assert.ok(metrics.maxDepth >= 1, 'expected depth >= 1');
    assert.ok(metrics.karatsubaDigitMuls < metrics.schoolbookOpsEstimate);
    assert.ok(metrics.karatsubaCalls < metrics.schoolbookCallsEstimate);
    assert.equal(
      metrics.callsByDepth.reduce((acc, c) => acc + c, 0),
      metrics.karatsubaCalls
    );
  }
});

test('1,024-digit multiplication matches BigInt and demonstrates O(n^1.585) savings', () => {
  const engine = new RenewableMicrogridKaratsubaEngine({ baseCaseThreshold: 16 });
  const a = deterministicDigits(1024, 9001);
  const b = deterministicDigits(1024, 9002);

  const actual = engine.multiplyKaratsuba(a, b);
  const expected = String(BigInt(a) * BigInt(b));
  assert.equal(actual, expected);

  const metrics = engine.getMetrics();
  assert.equal(metrics.digitCountA, 1024);
  assert.equal(metrics.digitCountB, 1024);
  assert.equal(metrics.schoolbookOpsEstimate, 1024 * 1024);
  assert.ok(metrics.maxDepth >= 6 && metrics.maxDepth <= 7, `unexpected depth ${metrics.maxDepth}`);
  assert.ok(metrics.karatsubaCalls >= 1093 && metrics.karatsubaCalls < metrics.schoolbookCallsEstimate);
  assert.equal(metrics.schoolbookCallsEstimate, 5461);
  assert.ok(metrics.digitMulSpeedup > 5.0, `expected >5x speedup, got ${metrics.digitMulSpeedup}`);
  assert.ok(metrics.callReductionRatio > 3.0, `expected >3x call reduction, got ${metrics.callReductionRatio}`);
  assert.ok(Math.abs(metrics.exponent - KARATSUBA_EXPONENT) < 1e-12);
  assert.ok(metrics.elapsedMs >= 0);

  const split = engine.getLastSplit();
  assert.ok(split !== null);
  assert.equal(split.splitIndex, 512);
  assert.equal(
    engine.subStrings(split.z1, engine.addStrings(split.z0, split.z2)),
    split.cross
  );
});

test('different baseCaseThreshold settings terminate and produce identical products', () => {
  const a = deterministicDigits(140, 77);
  const b = deterministicDigits(133, 88);
  const expected = String(BigInt(a) * BigInt(b));

  for (const threshold of [MIN_BASE_CASE_THRESHOLD, 8, DEFAULT_BASE_CASE_THRESHOLD, 32, 64]) {
    const engine = new RenewableMicrogridKaratsubaEngine({ baseCaseThreshold: threshold });
    assert.equal(engine.multiplyKaratsuba(a, b), expected, `threshold=${threshold}`);
    assert.equal(engine.getMetrics().baseCaseThreshold, threshold);
  }
});

test('addStrings and subStrings handle signs, carry/borrow cascades, and preserve multiply metrics', () => {
  const engine = new RenewableMicrogridKaratsubaEngine();
  engine.multiplyKaratsuba(deterministicDigits(128, 11), deterministicDigits(128, 22));
  const savedMetrics = engine.getMetrics();

  const cases = [
    ['0', '0'],
    ['0', '-45'],
    ['-45', '0'],
    ['1000', '-250'],
    ['250', '1000'],
    ['-250', '-750'],
    ['-250', '250'],
    ['9'.repeat(250), '1'],
    ['1' + '0'.repeat(200), '1'],
    ['-' + '9'.repeat(180), '9'.repeat(180)],
    [deterministicDigits(220, 314), '-' + deterministicDigits(219, 271)],
  ];

  for (const [a, b] of cases) {
    assert.equal(engine.addStrings(a, b), String(BigInt(a) + BigInt(b)), `add ${a} + ${b}`);
    assert.equal(engine.subStrings(a, b), String(BigInt(a) - BigInt(b)), `sub ${a} - ${b}`);
  }

  // Standalone add/sub must not overwrite the previous multiply benchmark
  assert.deepEqual(engine.getMetrics(), savedMetrics);
});

test('getMetrics returns a defensive clone and never exposes mutable internal arrays', () => {
  const engine = new RenewableMicrogridKaratsubaEngine();
  engine.multiplyKaratsuba(deterministicDigits(128, 55), deterministicDigits(128, 66));

  const first = engine.getMetrics();
  first.karatsubaCalls = -999;
  first.callsByDepth.push(42);

  const second = engine.getMetrics();
  assert.notEqual(second.karatsubaCalls, -999);
  assert.notEqual(second.callsByDepth.length, first.callsByDepth.length);
});

test('validates constructor thresholds and malformed integer inputs', () => {
  assert.throws(() => new RenewableMicrogridKaratsubaEngine({ baseCaseThreshold: 3 }), RangeError);
  assert.throws(() => new RenewableMicrogridKaratsubaEngine({ baseCaseThreshold: 4.5 }), RangeError);
  assert.throws(() => new RenewableMicrogridKaratsubaEngine({ baseCaseThreshold: 0 }), RangeError);

  const engine = new RenewableMicrogridKaratsubaEngine();
  assert.throws(() => engine.multiplyKaratsuba(123, '456'), TypeError);
  assert.throws(() => engine.addStrings('12', 34), TypeError);
  assert.throws(() => engine.subStrings('', '10'), RangeError);
  assert.throws(() => engine.multiplyKaratsuba('12.34', '5'), RangeError);
  assert.throws(() => engine.multiplyKaratsuba('1e10', '2'), RangeError);
  assert.throws(() => engine.multiplyKaratsuba('-', '2'), RangeError);
  assert.throws(() => engine.multiplyKaratsuba('12_34', '5'), RangeError);
});

test('helper utilities generate exact-width integers and right-aligned chunks', () => {
  const r = generateRandomIntegerString(128, false);
  assert.match(r, /^[1-9]\d{127}$/);

  const chunked = formatDigitChunks('-12345678901', 4);
  assert.equal(chunked.sign, '-');
  assert.equal(chunked.digitCount, 11);
  assert.deepEqual(
    chunked.chunks.map((c) => [c.offset, c.value]),
    [
      [8, '123'],
      [4, '4567'],
      [0, '8901'],
    ]
  );

  const zero = formatDigitChunks('-0', 8);
  assert.equal(zero.sign, '0');
  assert.equal(zero.digits, '0');
});

test('engine implementation does not use native BigInt anywhere', async () => {
  const source = await readFile(new URL('./karatsuba-bigint.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /\bBigInt\b/);
  assert.doesNotMatch(source, /\d+n\b/);
});

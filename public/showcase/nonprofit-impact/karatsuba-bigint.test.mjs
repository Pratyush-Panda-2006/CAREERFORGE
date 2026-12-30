import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  NonprofitImpactKaratsubaEngine,
  DEFAULT_BASE_CASE_THRESHOLD,
  MIN_BASE_CASE_THRESHOLD,
  KARATSUBA_EXPONENT,
  generateRandomIntegerString,
  formatDigitChunks,
  runScalingBenchmark,
} from './karatsuba-bigint.js';

/**
 * Deterministic LCG digit generator so every regression assertion is reproducible.
 * @param {number} digits
 * @param {number} seed
 * @returns {string}
 */
function deterministicDigits(digits, seed) {
  let state = seed >>> 0;
  const chars = new Array(digits);
  for (let i = 0; i < digits; i += 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const digit = i === 0 ? 1 + (state % 9) : state % 10;
    chars[i] = String(digit);
  }
  return chars.join('');
}

test('zero operands, leading zeros, whitespace, and explicit plus signs match BigInt', () => {
  const engine = new NonprofitImpactKaratsubaEngine();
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
  assert.equal(zeroMetrics.karatsubaCalls, 0);
  assert.equal(zeroMetrics.karatsubaDigitMuls, 0);
  assert.equal(zeroMetrics.productDigits, 1);
  assert.equal(zeroMetrics.sign, '0');
  assert.equal(engine.getLastSplit(), null);
});

test('negative and mixed-sign multiplications match BigInt exactly', () => {
  const engine = new NonprofitImpactKaratsubaEngine();
  const a = deterministicDigits(96, 101);
  const b = deterministicDigits(84, 202);

  assert.equal(engine.multiplyKaratsuba('-' + a, b), String(-BigInt(a) * BigInt(b)));
  assert.equal(engine.getMetrics().sign, '-');

  assert.equal(engine.multiplyKaratsuba(a, '-' + b), String(BigInt(a) * -BigInt(b)));
  assert.equal(engine.getMetrics().sign, '-');

  assert.equal(engine.multiplyKaratsuba('-' + a, '-' + b), String(-BigInt(a) * -BigInt(b)));
  assert.equal(engine.getMetrics().sign, '+');
});

test('asymmetric-length multiplications match BigInt exactly', () => {
  const engine = new NonprofitImpactKaratsubaEngine();
  const pairs = [
    ['7', deterministicDigits(300, 3)],
    [deterministicDigits(300, 4), '9'],
    [deterministicDigits(200, 5), deterministicDigits(17, 6)],
    [deterministicDigits(19, 7), deterministicDigits(250, 8)],
    [deterministicDigits(1000, 9), '12345'],
    [deterministicDigits(1000, 12), deterministicDigits(24, 13)],
    ['-' + deterministicDigits(512, 10), deterministicDigits(33, 11)],
  ];

  for (const [a, b] of pairs) {
    const expected = String(BigInt(a) * BigInt(b));
    assert.equal(engine.multiplyKaratsuba(a, b), expected, `len ${a.length} x ${b.length}`);
  }
});

test('200-digit multiplications match BigInt exactly with consistent recursion telemetry', () => {
  const engine = new NonprofitImpactKaratsubaEngine();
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
    assert.equal(metrics.internalCalls + metrics.baseCaseCalls, metrics.karatsubaCalls);
    assert.equal(
      metrics.callsByDepth.reduce((acc, c) => acc + c, 0),
      metrics.karatsubaCalls
    );
    assert.equal(
      metrics.internalByDepth.reduce((acc, c) => acc + c, 0),
      metrics.internalCalls
    );
    assert.equal(
      metrics.baseByDepth.reduce((acc, c) => acc + c, 0),
      metrics.baseCaseCalls
    );
    assert.ok(metrics.karatsubaDigitMuls < metrics.schoolbookOpsEstimate);
    assert.ok(metrics.karatsubaCalls < metrics.schoolbookCallsEstimate);
  }
});

test('1,024-digit multiplication matches BigInt and demonstrates O(n^1.585) savings', () => {
  const engine = new NonprofitImpactKaratsubaEngine({ baseCaseThreshold: 16 });
  const a = deterministicDigits(1024, 9001);
  const b = deterministicDigits(1024, 9002);

  const actual = engine.multiplyKaratsuba(a, b);
  const expected = String(BigInt(a) * BigInt(b));
  assert.equal(actual, expected);

  const metrics = engine.getMetrics();
  assert.equal(metrics.digitCountA, 1024);
  assert.equal(metrics.digitCountB, 1024);
  assert.equal(metrics.schoolbookOpsEstimate, 1024 * 1024);
  assert.equal(metrics.schoolbookCallsEstimate, 5461);
  assert.ok(metrics.maxDepth >= 6 && metrics.maxDepth <= 7, `unexpected depth ${metrics.maxDepth}`);
  assert.ok(metrics.karatsubaCalls >= 1093 && metrics.karatsubaCalls < metrics.schoolbookCallsEstimate);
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

test('different baseCaseThreshold settings produce identical exact products', () => {
  const a = deterministicDigits(140, 77);
  const b = deterministicDigits(133, 88);
  const expected = String(BigInt(a) * BigInt(b));

  for (const threshold of [MIN_BASE_CASE_THRESHOLD, 8, DEFAULT_BASE_CASE_THRESHOLD, 32, 64]) {
    const engine = new NonprofitImpactKaratsubaEngine({ baseCaseThreshold: threshold });
    assert.equal(engine.multiplyKaratsuba(a, b), expected, `threshold=${threshold}`);
    assert.equal(engine.getMetrics().baseCaseThreshold, threshold);
  }
});

test('addStrings and subStrings handle signs, carry/borrow cascades, and preserve multiply metrics', () => {
  const engine = new NonprofitImpactKaratsubaEngine();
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

  assert.deepEqual(engine.getMetrics(), savedMetrics);
});

test('getMetrics and getLastSplit return defensive clones', () => {
  const engine = new NonprofitImpactKaratsubaEngine();
  engine.multiplyKaratsuba(deterministicDigits(128, 55), deterministicDigits(128, 66));

  const first = engine.getMetrics();
  first.karatsubaCalls = -999;
  first.callsByDepth.push(42);
  first.internalByDepth.push(42);
  first.baseByDepth.push(42);

  const second = engine.getMetrics();
  assert.notEqual(second.karatsubaCalls, -999);
  assert.notEqual(second.callsByDepth.length, first.callsByDepth.length);
  assert.notEqual(second.internalByDepth.length, first.internalByDepth.length);
  assert.notEqual(second.baseByDepth.length, first.baseByDepth.length);

  const splitA = engine.getLastSplit();
  assert.ok(splitA !== null);
  splitA.z0 = '0';
  const splitB = engine.getLastSplit();
  assert.notEqual(splitB.z0, '0');
});

test('validates constructor thresholds and malformed integer inputs', () => {
  assert.throws(() => new NonprofitImpactKaratsubaEngine({ baseCaseThreshold: 3 }), RangeError);
  assert.throws(() => new NonprofitImpactKaratsubaEngine({ baseCaseThreshold: 4.5 }), RangeError);
  assert.throws(() => new NonprofitImpactKaratsubaEngine({ baseCaseThreshold: 0 }), RangeError);

  const engine = new NonprofitImpactKaratsubaEngine();
  assert.throws(() => engine.multiplyKaratsuba(123, '456'), TypeError);
  assert.throws(() => engine.addStrings('12', 34), TypeError);
  assert.throws(() => engine.subStrings('', '10'), RangeError);
  assert.throws(() => engine.multiplyKaratsuba('12.34', '5'), RangeError);
  assert.throws(() => engine.multiplyKaratsuba('1e10', '2'), RangeError);
  assert.throws(() => engine.multiplyKaratsuba('-', '2'), RangeError);
  assert.throws(() => engine.multiplyKaratsuba('12_34', '5'), RangeError);
  assert.throws(() => generateRandomIntegerString(0), RangeError);
  assert.throws(() => formatDigitChunks('1234', 0), RangeError);
  assert.throws(() => runScalingBenchmark([0], 16), RangeError);
});

test('helper utilities generate exact-width integers, right-aligned chunks, and sweeps', () => {
  const random128 = generateRandomIntegerString(128, false);
  assert.match(random128, /^[1-9]\d{127}$/);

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

  const sweep = runScalingBenchmark([32, 128, 256], 16);
  assert.equal(sweep.length, 3);
  assert.ok(sweep[2].digitMulSpeedup > sweep[0].digitMulSpeedup);
});

test('engine implementation avoids native BigInt and HTML wires the isolated module safely', async () => {
  const jsSource = await readFile(new URL('./karatsuba-bigint.js', import.meta.url), 'utf8');
  assert.doesNotMatch(jsSource, /\bBigInt\b/);
  assert.doesNotMatch(jsSource, /\d+n\b/);
  assert.doesNotMatch(jsSource, /\binnerHTML\b/);

  const htmlSource = await readFile(new URL('./karatsuba-bigint.html', import.meta.url), 'utf8');
  assert.match(htmlSource, /href="\.\/karatsuba-bigint\.css"/);
  assert.match(htmlSource, /type="module"\s+src="\.\/karatsuba-bigint\.js"/);
  for (const id of [
    'operand-a',
    'operand-b',
    'generate-128-btn',
    'multiply-btn',
    'result-chunks',
    'metric-karatsuba-calls',
    'metric-schoolbook-calls',
    'depth-badges-list',
    'sweep-tbody',
  ]) {
    assert.ok(htmlSource.includes(`id="${id}"`), `missing required element id="${id}"`);
  }
});

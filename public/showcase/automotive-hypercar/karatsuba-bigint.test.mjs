import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  AutomotiveHypercarKaratsubaEngine,
  DEFAULT_BASE_CASE_THRESHOLD,
  MIN_BASE_CASE_THRESHOLD,
  KARATSUBA_EXPONENT,
  generateRandomIntegerString,
  formatDigitChunks,
} from './karatsuba-bigint.js';

/**
 * Deterministic LCG-based base-10 digit string generator for reproducible tests.
 * @param {number} digits
 * @param {number} seed
 * @returns {string}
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

test('zero operands, leading zeros, explicit plus signs, and whitespace match BigInt', () => {
  const engine = new AutomotiveHypercarKaratsubaEngine();
  const cases = [
    ['0', '0'],
    ['0', '987654321987654321987654321'],
    ['987654321987654321987654321', '0'],
    ['-0', '12345678901234567890'],
    ['-99999999999999999999', '-0'],
    ['+0', '-0'],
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
  assert.equal(zeroMetrics.karatsubaCalls, 1);
  assert.equal(zeroMetrics.baseCaseCalls, 1);
  assert.equal(zeroMetrics.internalCalls, 0);
  assert.equal(zeroMetrics.karatsubaDigitMuls, 0);
  assert.equal(zeroMetrics.digitMulSavingsPct, 0);
  assert.equal(zeroMetrics.callSavingsPct, 0);
  assert.equal(zeroMetrics.sign, '0');
  assert.equal(engine.getLastSplit(), null);
});

test('negative and mixed-sign multiplications match BigInt exactly', () => {
  const engine = new AutomotiveHypercarKaratsubaEngine();
  const a = deterministicDigits(96, 101);
  const b = deterministicDigits(81, 202);

  assert.equal(engine.multiplyKaratsuba('-' + a, b), String(-BigInt(a) * BigInt(b)));
  assert.equal(engine.getMetrics().sign, '-');

  assert.equal(engine.multiplyKaratsuba(a, '-' + b), String(BigInt(a) * -BigInt(b)));
  assert.equal(engine.getMetrics().sign, '-');

  assert.equal(engine.multiplyKaratsuba('-' + a, '-' + b), String(-BigInt(a) * -BigInt(b)));
  assert.equal(engine.getMetrics().sign, '+');
});

test('asymmetric-length multiplications match BigInt exactly', () => {
  const engine = new AutomotiveHypercarKaratsubaEngine();
  const pairs = [
    ['7', deterministicDigits(300, 3)],
    [deterministicDigits(300, 4), '9'],
    [deterministicDigits(200, 5), deterministicDigits(17, 6)],
    [deterministicDigits(19, 7), deterministicDigits(250, 8)],
    [deterministicDigits(1000, 9), '12345'],
    ['-' + deterministicDigits(512, 10), deterministicDigits(33, 11)],
    ['1' + '0'.repeat(180), '9'.repeat(23)],
  ];

  for (const [a, b] of pairs) {
    const expected = String(BigInt(a) * BigInt(b));
    assert.equal(engine.multiplyKaratsuba(a, b), expected, `len ${a.length} x ${b.length}`);
  }
});

test('200-digit multiplications match BigInt exactly with positive recursion metrics', () => {
  const engine = new AutomotiveHypercarKaratsubaEngine();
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

test('1,024-digit and 1,200-digit multiplications match BigInt and show O(n^1.585) savings', () => {
  const engine = new AutomotiveHypercarKaratsubaEngine({ baseCaseThreshold: 16 });
  const a1024 = deterministicDigits(1024, 9001);
  const b1024 = deterministicDigits(1024, 9002);

  assert.equal(engine.multiplyKaratsuba(a1024, b1024), String(BigInt(a1024) * BigInt(b1024)));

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

  // Also test >1,000 asymmetric widths
  const a1200 = deterministicDigits(1200, 3331);
  const b1050 = '-' + deterministicDigits(1050, 7771);
  assert.equal(engine.multiplyKaratsuba(a1200, b1050), String(BigInt(a1200) * BigInt(b1050)));
});

test('near-threshold 32-digit carry case remains exact and reports honest metrics', () => {
  const engine = new AutomotiveHypercarKaratsubaEngine({ baseCaseThreshold: 16 });
  const a = '9'.repeat(32);
  const b = '9'.repeat(32);
  assert.equal(engine.multiplyKaratsuba(a, b), String(BigInt(a) * BigInt(b)));

  const metrics = engine.getMetrics();
  assert.equal(metrics.productDigits, 64);
  assert.ok(metrics.karatsubaCalls >= 4);
  assert.equal(
    metrics.callsByDepth.reduce((acc, c) => acc + c, 0),
    metrics.karatsubaCalls
  );
  // Carrying 16-digit halves produces a 17-digit sumX/sumY, triggering depth 2 overhead
  assert.equal(metrics.maxDepth, 2);
  assert.ok(metrics.callSavingsPct < 0);
});

test('different baseCaseThreshold settings terminate and yield identical products', () => {
  const a = deterministicDigits(140, 77);
  const b = deterministicDigits(133, 88);
  const expected = String(BigInt(a) * BigInt(b));

  for (const threshold of [MIN_BASE_CASE_THRESHOLD, 8, DEFAULT_BASE_CASE_THRESHOLD, 32, 64]) {
    const engine = new AutomotiveHypercarKaratsubaEngine({ baseCaseThreshold: threshold });
    assert.equal(engine.multiplyKaratsuba(a, b), expected, `threshold=${threshold}`);
    assert.equal(engine.getMetrics().baseCaseThreshold, threshold);
  }
});

test('addStrings and subStrings handle signs, carries/borrows, and preserve multiply metrics', () => {
  const engine = new AutomotiveHypercarKaratsubaEngine();
  engine.multiplyKaratsuba(deterministicDigits(128, 11), deterministicDigits(128, 22));
  const savedMetrics = engine.getMetrics();

  const cases = [
    ['0', '0'],
    ['0', '-45'],
    ['-45', '0'],
    ['-0', '+0'],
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
  const engine = new AutomotiveHypercarKaratsubaEngine();
  engine.multiplyKaratsuba(deterministicDigits(128, 55), deterministicDigits(128, 66));

  const firstMetrics = engine.getMetrics();
  firstMetrics.karatsubaCalls = -999;
  firstMetrics.callsByDepth.push(42);
  const secondMetrics = engine.getMetrics();
  assert.notEqual(secondMetrics.karatsubaCalls, -999);
  assert.notEqual(secondMetrics.callsByDepth.length, firstMetrics.callsByDepth.length);

  const firstSplit = engine.getLastSplit();
  firstSplit.splitIndex = -1;
  assert.notEqual(engine.getLastSplit().splitIndex, -1);
});

test('validates constructor thresholds and malformed integer inputs', () => {
  assert.throws(() => new AutomotiveHypercarKaratsubaEngine({ baseCaseThreshold: 3 }), RangeError);
  assert.throws(() => new AutomotiveHypercarKaratsubaEngine({ baseCaseThreshold: 4.5 }), RangeError);
  assert.throws(() => new AutomotiveHypercarKaratsubaEngine({ baseCaseThreshold: 0 }), RangeError);

  const engine = new AutomotiveHypercarKaratsubaEngine();
  assert.throws(() => engine.multiplyKaratsuba(123, '456'), TypeError);
  assert.throws(() => engine.addStrings('12', 34), TypeError);
  assert.throws(() => engine.subStrings('', '10'), RangeError);
  assert.throws(() => engine.multiplyKaratsuba('12.34', '5'), RangeError);
  assert.throws(() => engine.multiplyKaratsuba('1e10', '2'), RangeError);
  assert.throws(() => engine.multiplyKaratsuba('-', '2'), RangeError);
  assert.throws(() => engine.multiplyKaratsuba('12_34', '5'), RangeError);
  assert.throws(() => engine.multiplyKaratsuba('12 34', '5'), RangeError);
});

test('helper utilities generate exact-width integers and right-aligned chunks', () => {
  const r = generateRandomIntegerString(128, false);
  assert.match(r, /^[1-9]\d{127}$/);
  assert.throws(() => generateRandomIntegerString(0), RangeError);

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
  assert.throws(() => formatDigitChunks('1234', 0), RangeError);
});

test('engine avoids native BigInt and innerHTML, and all DOM IDs match HTML', async () => {
  const jsSource = await readFile(new URL('./karatsuba-bigint.js', import.meta.url), 'utf8');
  const htmlSource = await readFile(new URL('./karatsuba-bigint.html', import.meta.url), 'utf8');

  assert.doesNotMatch(jsSource, /\bBigInt\b/);
  assert.doesNotMatch(jsSource, /\d+n\b/);
  assert.doesNotMatch(jsSource, /\binnerHTML\b/);
  assert.doesNotMatch(jsSource, /\bouterHTML\b/);

  const htmlIds = new Set(Array.from(htmlSource.matchAll(/\bid="([^"]+)"/g), (m) => m[1]));
  const jsIds = Array.from(jsSource.matchAll(/getElementById\('([^']+)'\)/g), (m) => m[1]);
  assert.ok(jsIds.length >= 20, 'expected browser bindings in karatsuba-bigint.js');
  for (const id of jsIds) {
    assert.ok(htmlIds.has(id), `missing DOM id="${id}" in karatsuba-bigint.html`);
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DEFAULT_BASE_CASE_THRESHOLD,
  KARATSUBA_EXPONENT,
  PodcastAudioStreamKaratsubaEngine,
  chunkIntegerString,
  generateRandomIntegerString,
} from './karatsuba-bigint.js';

/**
 * Deterministic PRNG (Mulberry32) so tests stay 100% reproducible.
 */
function createRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomDigits(len, rng) {
  const out = new Array(len);
  out[0] = String(1 + Math.floor(rng() * 9));
  for (let i = 1; i < len; i += 1) {
    out[i] = String(Math.floor(rng() * 10));
  }
  return out.join('');
}

test('PodcastAudioStreamKaratsubaEngine does not use native BigInt in source', () => {
  const source = readFileSync(new URL('./karatsuba-bigint.js', import.meta.url), 'utf8');
  assert.equal(/\bBigInt\b/.test(source), false, 'karatsuba-bigint.js must not reference BigInt');
});

test('multiplyKaratsuba matches BigInt for zero and leading-zero edge cases', () => {
  const engine = new PodcastAudioStreamKaratsubaEngine();
  const rng = createRng(42);
  const big = randomDigits(200, rng);

  const cases = [
    ['0', '0'],
    ['-0', '0'],
    ['0', big],
    [big, '0'],
    ['-0', '-' + big],
    ['000000', '-000999888777'],
    ['+00042', '000000'],
  ];

  for (const [a, b] of cases) {
    const expected = (BigInt(a) * BigInt(b)).toString();
    assert.equal(engine.multiplyKaratsuba(a, b), expected);
    const m = engine.getMetrics();
    assert.equal(m.shortCircuited, true);
    assert.equal(m.karatsubaCalls, 1);
    assert.equal(m.sign, '0');
    assert.equal(engine.getLastSplit(), null);
  }
});

test('multiplyKaratsuba matches BigInt for signed and negative operands', () => {
  const engine = new PodcastAudioStreamKaratsubaEngine();
  const rng = createRng(1337);
  const a = randomDigits(140, rng);
  const b = randomDigits(140, rng);

  const pairs = [
    ['-' + a, b],
    [a, '-' + b],
    ['-' + a, '-' + b],
    ['+' + a, '+' + b],
    ['   -' + a + '  ', '  ' + b + '\n'],
    ['-1', b],
    [a, '-1'],
  ];

  for (const [x, y] of pairs) {
    const expected = (BigInt(x.trim()) * BigInt(y.trim())).toString();
    assert.equal(engine.multiplyKaratsuba(x, y), expected);
  }
});

test('multiplyKaratsuba matches BigInt for asymmetric-length integers', () => {
  const engine = new PodcastAudioStreamKaratsubaEngine();
  const rng = createRng(9001);

  const pairs = [
    ['1', randomDigits(200, rng)],
    [randomDigits(200, rng), '1'],
    ['7', randomDigits(250, rng)],
    [randomDigits(220, rng), '987654321'],
    [randomDigits(200, rng), randomDigits(33, rng)],
    [randomDigits(25, rng), '-' + randomDigits(310, rng)],
    ['-' + randomDigits(19, rng), randomDigits(185, rng)],
    [randomDigits(1000, rng), '3'],
  ];

  for (const [a, b] of pairs) {
    const expected = (BigInt(a) * BigInt(b)).toString();
    assert.equal(engine.multiplyKaratsuba(a, b), expected);
  }
});

test('multiplyKaratsuba matches BigInt exactly for 200-digit integers', () => {
  const engine = new PodcastAudioStreamKaratsubaEngine({ baseCaseThreshold: 16 });
  const rng = createRng(2026);

  for (let trial = 0; trial < 5; trial += 1) {
    const a = (trial % 2 === 0 ? '' : '-') + randomDigits(200, rng);
    const b = (trial % 3 === 0 ? '-' : '') + randomDigits(200, rng);
    const expected = (BigInt(a) * BigInt(b)).toString();
    const actual = engine.multiplyKaratsuba(a, b);
    assert.equal(actual, expected, `200-digit mismatch on trial ${trial}`);

    const m = engine.getMetrics();
    assert.equal(m.digitCountA, 200);
    assert.equal(m.digitCountB, 200);
    assert.ok(m.karatsubaCalls < m.schoolbookCallsEstimate);
    assert.ok(m.karatsubaDigitMuls < m.schoolbookOpsEstimate);
    assert.ok(m.maxDepth > 0);
  }

  // Carry-heavy boundary: (10^200 - 1)^2
  const nines = '9'.repeat(200);
  assert.equal(engine.multiplyKaratsuba(nines, nines), (BigInt(nines) * BigInt(nines)).toString());
});

test('multiplyKaratsuba handles 1,000+ digit integers with sub-quadratic profiling metrics', () => {
  const engine = new PodcastAudioStreamKaratsubaEngine({ baseCaseThreshold: 16 });
  const rng = createRng(7954);

  const a1024 = randomDigits(1024, rng);
  const b1024 = randomDigits(1024, rng);
  const expected1024 = (BigInt(a1024) * BigInt(b1024)).toString();
  assert.equal(engine.multiplyKaratsuba(a1024, b1024), expected1024);

  const m = engine.getMetrics();
  assert.equal(m.digitCountA, 1024);
  assert.equal(m.digitCountB, 1024);
  assert.equal(m.schoolbookOpsEstimate, 1024 * 1024);
  assert.ok(m.callReductionRatio > 2.5, `Expected strong call reduction, got ${m.callReductionRatio}`);
  assert.ok(m.digitMulSpeedup > 2.5, `Expected strong digit-mul speedup, got ${m.digitMulSpeedup}`);
  assert.equal(
    m.callsByDepth.reduce((acc, n) => acc + n, 0),
    m.karatsubaCalls
  );
  assert.equal(m.internalCalls + m.baseCaseCalls, m.karatsubaCalls);
  assert.equal(m.exponent, KARATSUBA_EXPONENT);
  assert.ok(engine.getLastSplit() !== null);

  // Also test asymmetric 1,200 x 1,050 signed multiplication
  const a1200 = '-' + randomDigits(1200, rng);
  const b1050 = randomDigits(1050, rng);
  assert.equal(
    engine.multiplyKaratsuba(a1200, b1050),
    (BigInt(a1200) * BigInt(b1050)).toString()
  );
});

test('addStrings and subStrings match BigInt across signs, carries, borrows, and 200-digit values', () => {
  const engine = new PodcastAudioStreamKaratsubaEngine();
  const rng = createRng(5555);
  const bigA = randomDigits(200, rng);
  const bigB = randomDigits(200, rng);

  const pairs = [
    ['0', '0'],
    ['-0', '+0'],
    ['99999999999999999999', '1'],
    ['100000000000000000000', '1'],
    ['12345', '12345'],
    ['-12345', '12345'],
    ['12345', '-12345'],
    ['-500', '-750'],
    ['-500', '750'],
    ['500', '-750'],
    [bigA, bigB],
    ['-' + bigA, bigB],
    [bigA, '-' + bigB],
    ['-' + bigA, '-' + bigB],
    ['000042', '-000100'],
  ];

  for (const [a, b] of pairs) {
    assert.equal(engine.addStrings(a, b), (BigInt(a) + BigInt(b)).toString());
    assert.equal(engine.subStrings(a, b), (BigInt(a) - BigInt(b)).toString());
  }
});

test('getMetrics and getLastSplit return defensive snapshots and survive add/sub calls', () => {
  const engine = new PodcastAudioStreamKaratsubaEngine();
  assert.equal(engine.baseCaseThreshold, DEFAULT_BASE_CASE_THRESHOLD);
  assert.equal(engine.getMetrics().lastOperation, 'idle');
  assert.equal(engine.getLastSplit(), null);

  const rng = createRng(8080);
  engine.multiplyKaratsuba(randomDigits(80, rng), randomDigits(80, rng));
  const snapshot = engine.getMetrics();
  const originalCalls = snapshot.karatsubaCalls;
  const originalDepth0 = snapshot.callsByDepth[0];

  snapshot.karatsubaCalls = 999999;
  snapshot.callsByDepth[0] = 999999;

  assert.equal(engine.getMetrics().karatsubaCalls, originalCalls);
  assert.equal(engine.getMetrics().callsByDepth[0], originalDepth0);

  const splitSnap = engine.getLastSplit();
  assert.ok(splitSnap !== null);
  splitSnap.splitIndex = -1;
  assert.notEqual(engine.getLastSplit().splitIndex, -1);

  // addStrings / subStrings must not overwrite the latest multiply benchmark
  engine.addStrings('123456', '654321');
  engine.subStrings('1000', '1');
  assert.equal(engine.getMetrics().karatsubaCalls, originalCalls);
  assert.equal(engine.getMetrics().lastOperation, 'multiply');

  // Subsequent multiply resets counters instead of accumulating
  engine.multiplyKaratsuba('12', '34');
  assert.equal(engine.getMetrics().karatsubaCalls, 1);
  assert.equal(engine.getLastSplit(), null);
});

test('input validation and exported helpers behave safely', () => {
  assert.throws(() => new PodcastAudioStreamKaratsubaEngine({ baseCaseThreshold: 3 }), RangeError);
  assert.throws(() => new PodcastAudioStreamKaratsubaEngine({ baseCaseThreshold: 12.5 }), RangeError);

  const engine = new PodcastAudioStreamKaratsubaEngine();
  assert.throws(() => engine.multiplyKaratsuba(123, '456'), TypeError);
  assert.throws(() => engine.addStrings('12a3', '4'), RangeError);
  assert.throws(() => engine.subStrings('', '5'), RangeError);
  assert.throws(() => engine.multiplyKaratsuba('12.34', '5'), RangeError);

  assert.throws(() => generateRandomIntegerString(0), RangeError);
  const rand128 = generateRandomIntegerString(128, false);
  assert.equal(rand128.length, 128);
  assert.notEqual(rand128[0], '0');
  assert.match(rand128, /^[1-9]\d{127}$/);

  const chunked = chunkIntegerString('-1234567890123456789', 8);
  assert.equal(chunked.sign, '-');
  assert.equal(chunked.digitCount, 19);
  assert.deepEqual(chunked.chunks, [
    { index: 0, offset: 16, value: '123' },
    { index: 1, offset: 8, value: '45678901' },
    { index: 2, offset: 0, value: '23456789' },
  ]);
  assert.equal(chunked.chunks.map((c) => c.value).join(''), '1234567890123456789');
  assert.throws(() => chunkIntegerString('123', 0), RangeError);
});

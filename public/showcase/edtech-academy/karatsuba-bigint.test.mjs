import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { EdtechAcademyKaratsubaEngine } from './karatsuba-bigint.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

function seededRng(seed = 1337) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function makePatternDigits(length, pattern) {
  let out = '';
  while (out.length < length) {
    out += pattern;
  }
  return out.slice(0, length);
}

test('addStrings and subStrings handle carries, borrows, negatives, zero, and validation', () => {
  const engine = new EdtechAcademyKaratsubaEngine();

  assert.equal(engine.addStrings('0', '0'), '0');
  assert.equal(engine.addStrings('-0', '+0'), '0');
  assert.equal(engine.addStrings('00042', '00008'), '50');
  assert.equal(engine.addStrings('99999999999999999999', '1'), '100000000000000000000');
  assert.equal(engine.addStrings('-15', '20'), '5');
  assert.equal(engine.addStrings('-15', '10'), '-5');
  assert.equal(engine.addStrings('-15', '-25'), '-40');
  assert.equal(engine.addStrings('123456', '-123456'), '0');

  assert.equal(engine.subStrings('0', '0'), '0');
  assert.equal(engine.subStrings('100000000000000000000', '1'), '99999999999999999999');
  assert.equal(engine.subStrings('5', '12'), '-7');
  assert.equal(engine.subStrings('1', '1000'), '-999');
  assert.equal(engine.subStrings('42', '42'), '0');
  assert.equal(engine.subStrings('-5', '3'), '-8');
  assert.equal(engine.subStrings('5', '-3'), '8');
  assert.equal(engine.subStrings('-5', '-3'), '-2');
  assert.equal(engine.subStrings('-3', '-5'), '2');

  const rng = seededRng(2026);
  const a200 = EdtechAcademyKaratsubaEngine.generateRandomDigits(200, { rng });
  const b200 = EdtechAcademyKaratsubaEngine.generateRandomDigits(173, { rng });
  assert.equal(engine.addStrings(a200, b200), (BigInt(a200) + BigInt(b200)).toString());
  assert.equal(engine.subStrings(a200, b200), (BigInt(a200) - BigInt(b200)).toString());
  assert.equal(engine.subStrings(b200, a200), (BigInt(b200) - BigInt(a200)).toString());

  assert.throws(() => engine.addStrings('12.34', '5'), SyntaxError);
  assert.throws(() => engine.subStrings('abc', '1'), SyntaxError);
  assert.throws(() => engine.multiplyKaratsuba('', '10'), SyntaxError);
});

test('multiplyKaratsuba matches BigInt for zero, leading-zero, identity, and negative cases', () => {
  const engine = new EdtechAcademyKaratsubaEngine();
  const rng = seededRng(7949);
  const big = EdtechAcademyKaratsubaEngine.generateRandomDigits(128, { rng });

  const zeroPairs = [
    ['0', '0'],
    ['0', big],
    [big, '0'],
    ['-0', big],
    [big, '-0'],
    ['00000', `-${big}`],
    [`0000`, '00000'],
  ];

  for (const [a, b] of zeroPairs) {
    const product = engine.multiplyKaratsuba(a, b);
    assert.equal(product, '0', `Expected "0" for ${a} * ${b}`);
    assert.equal(product.startsWith('-'), false);
    const metrics = engine.getMetrics();
    assert.equal(metrics.zeroShortCircuit, true);
    assert.equal(metrics.karatsubaCalls, 1);
  }

  const signCases = [
    ['1', big],
    ['-1', big],
    [big, '-1'],
    ['-1', '-1'],
    [`-${big}`, big],
    [big, `-${big}`],
    [`-${big}`, `-${big}`],
    [`+${big}`, `+${big}`],
    ['-9', '9'],
  ];

  for (const [a, b] of signCases) {
    const expected = (BigInt(a) * BigInt(b)).toString();
    assert.equal(engine.multiplyKaratsuba(a, b), expected, `Mismatch for ${a} * ${b}`);
  }
});

test('multiplyKaratsuba matches BigInt for asymmetric-length numbers in both operand orders', () => {
  const engine = new EdtechAcademyKaratsubaEngine({ cutoff: 16 });
  const rng = seededRng(4242);

  const lengthPairs = [
    [1, 200],
    [3, 200],
    [16, 200],
    [17, 199],
    [37, 256],
    [53, 128],
    [79, 257],
    [11, 311],
  ];

  for (const [lenA, lenB] of lengthPairs) {
    const a = EdtechAcademyKaratsubaEngine.generateRandomDigits(lenA, { rng });
    const b = EdtechAcademyKaratsubaEngine.generateRandomDigits(lenB, { rng });
    const expected = (BigInt(a) * BigInt(b)).toString();

    assert.equal(engine.multiplyKaratsuba(a, b), expected, `Mismatch for ${lenA}d × ${lenB}d`);
    assert.equal(engine.multiplyKaratsuba(b, a), expected, `Mismatch for ${lenB}d × ${lenA}d`);
    assert.equal(engine.multiplyKaratsuba(`-${a}`, b), `-${expected}`);
  }
});

test('multiplyKaratsuba matches BigInt exactly for multiple 200-digit numbers and all-9s carry stress', () => {
  const engine = new EdtechAcademyKaratsubaEngine({ cutoff: 16 });
  const rng = seededRng(9001);

  for (let i = 0; i < 6; i += 1) {
    const a = EdtechAcademyKaratsubaEngine.generateRandomDigits(200, { rng });
    const b = EdtechAcademyKaratsubaEngine.generateRandomDigits(200, { rng });
    const expected = (BigInt(a) * BigInt(b)).toString();
    const actual = engine.multiplyKaratsuba(a, b);
    assert.equal(actual, expected, `200-digit random trial #${i + 1} failed`);
  }

  const allNines = '9'.repeat(200);
  assert.equal(
    engine.multiplyKaratsuba(allNines, allNines),
    (BigInt(allNines) * BigInt(allNines)).toString(),
  );

  const pow10A = `1${'0'.repeat(199)}`;
  const pow10B = `9${'0'.repeat(199)}`;
  assert.equal(
    engine.multiplyKaratsuba(pow10A, pow10B),
    (BigInt(pow10A) * BigInt(pow10B)).toString(),
  );

  const alternating = makePatternDigits(200, '9081726354');
  assert.equal(
    engine.multiplyKaratsuba(`-${alternating}`, allNines),
    (BigInt(`-${alternating}`) * BigInt(allNines)).toString(),
  );
});

test('multiplyKaratsuba handles 1,000+ digit integers accurately and beats schoolbook O(n^2) counts', () => {
  const engine = new EdtechAcademyKaratsubaEngine({ cutoff: 16 });
  const rng = seededRng(202604);

  const a1024 = EdtechAcademyKaratsubaEngine.generateRandomDigits(1024, { rng });
  const b1024 = EdtechAcademyKaratsubaEngine.generateRandomDigits(1024, { rng });
  const product1024 = engine.multiplyKaratsuba(a1024, b1024);
  const expected1024 = (BigInt(a1024) * BigInt(b1024)).toString();

  assert.equal(product1024, expected1024);

  const metrics = engine.getMetrics();
  assert.equal(metrics.inputDigitsA, 1024);
  assert.equal(metrics.inputDigitsB, 1024);
  assert.equal(metrics.outputDigits, expected1024.length);
  assert.equal(metrics.recursiveCalls + metrics.baseCaseCalls, metrics.karatsubaCalls);
  assert.equal(
    metrics.depthHistogram.reduce((sum, n) => sum + n, 0),
    metrics.karatsubaCalls,
  );
  assert.ok(metrics.maxDepth >= 5, `Expected depth >= 5 for 1024-digit pair, got ${metrics.maxDepth}`);
  assert.ok(metrics.karatsubaOps < metrics.schoolbookOps, 'Expected fewer Karatsuba digit ops than schoolbook');
  assert.ok(
    metrics.karatsubaCalls < metrics.schoolbookSubCalls,
    'Expected fewer Karatsuba calls than 4-way divide-and-conquer',
  );
  assert.ok(metrics.speedupRatio > 3, `Expected >3× digit-op speedup at 1024 digits, got ${metrics.speedupRatio}×`);

  const a1234 = EdtechAcademyKaratsubaEngine.generateRandomDigits(1234, { rng });
  const b1050 = EdtechAcademyKaratsubaEngine.generateRandomDigits(1050, { rng });
  assert.equal(
    engine.multiplyKaratsuba(a1234, `-${b1050}`),
    (BigInt(a1234) * BigInt(`-${b1050}`)).toString(),
  );
});

test('multiplyKaratsuba terminates cleanly and stays exact across all base-case cutoffs including 1 and 2', () => {
  const rng = seededRng(555);
  const a64 = EdtechAcademyKaratsubaEngine.generateRandomDigits(64, { rng });
  const b64 = EdtechAcademyKaratsubaEngine.generateRandomDigits(64, { rng });
  const expected64 = (BigInt(a64) * BigInt(b64)).toString();

  for (const cutoff of [1, 2, 3, 4, 8, 16, 32, 64]) {
    const engine = new EdtechAcademyKaratsubaEngine({ cutoff });
    assert.equal(engine.multiplyKaratsuba('99', '99'), '9801', `Failed 99×99 at cutoff=${cutoff}`);
    assert.equal(engine.multiplyKaratsuba('999', '999'), '998001', `Failed 999×999 at cutoff=${cutoff}`);
    assert.equal(engine.multiplyKaratsuba(a64, b64), expected64, `Failed 64d×64d at cutoff=${cutoff}`);
  }
});

test('getMetrics returns defensive snapshots and benchmark matches schoolbook parity', () => {
  const engine = new EdtechAcademyKaratsubaEngine({ cutoff: 16, traceLimit: 20 });
  const rng = seededRng(888);
  const a = EdtechAcademyKaratsubaEngine.generateRandomDigits(128, { rng });
  const b = EdtechAcademyKaratsubaEngine.generateRandomDigits(128, { rng });

  const bench = engine.benchmark(a, b);
  assert.equal(bench.matches, true);
  assert.equal(bench.product, bench.schoolbookProduct);
  assert.equal(bench.product, (BigInt(a) * BigInt(b)).toString());
  assert.equal(bench.metrics.trace.length, 20);

  // Mutate returned snapshot and verify internal state is untouched.
  bench.metrics.karatsubaCalls = -1;
  bench.metrics.depthHistogram.push(99999);
  bench.metrics.trace[0].depth = 42;
  const fresh = engine.getMetrics();
  assert.ok(fresh.karatsubaCalls > 0);
  assert.notEqual(fresh.depthHistogram[fresh.depthHistogram.length - 1], 99999);
  assert.equal(fresh.trace[0].depth, 0);
});

test('static helpers sanitize inputs, chunk right-aligned digits, and format scientific approximations', () => {
  assert.equal(EdtechAcademyKaratsubaEngine.sanitizeInput(' 123,456_789 000 '), '123456789000');

  const chunks = EdtechAcademyKaratsubaEngine.chunkDigits('-1234567890', 4);
  assert.equal(chunks.sign, -1);
  assert.deepEqual(chunks.groups, ['12', '3456', '7890']);
  assert.equal(chunks.totalDigits, 10);

  assert.equal(EdtechAcademyKaratsubaEngine.formatScientificApprox('0'), '0');
  assert.equal(EdtechAcademyKaratsubaEngine.formatScientificApprox('-123456789', 5), '-1.2345 × 10^8');
});

test('karatsuba-bigint.js does not use native BigInt anywhere in engine code', () => {
  const source = readFileSync(join(__dirname, 'karatsuba-bigint.js'), 'utf8');
  assert.equal(/\bBigInt\b/.test(source), false, 'Found forbidden BigInt identifier in karatsuba-bigint.js');
  assert.equal(/\b\d+n\b/.test(source), false, 'Found forbidden BigInt literal in karatsuba-bigint.js');
});

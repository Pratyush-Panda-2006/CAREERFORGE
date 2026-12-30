import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  FintechVaultKaratsubaEngine,
  formatChunks,
  generateRandomDigits
} from './karatsuba-bigint.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

function deterministicDigits(length, seed) {
  let state = seed >>> 0;
  const out = new Array(length);
  for (let i = 0; i < length; i++) {
    state = (1664525 * state + 1013904223) >>> 0;
    const digit = state % 10;
    out[i] = i === 0 && length > 1 && digit === 0 ? '7' : String(digit);
  }
  return out.join('');
}

test('FintechVaultKaratsubaEngine module does not use native BigInt', () => {
  const source = readFileSync(join(__dirname, 'karatsuba-bigint.js'), 'utf8');
  assert.doesNotMatch(source, /\bBigInt\b/);
  assert.doesNotMatch(source, /\b\d+n\b/);
});

test('addStrings and subStrings match BigInt across signs, carries, borrows, and zeros', () => {
  const engine = new FintechVaultKaratsubaEngine();
  const pairs = [
    ['0', '0'],
    ['-0', '0'],
    ['0', '-0'],
    ['00042', '00058'],
    ['100', '-100'],
    ['-100', '40'],
    ['40', '-100'],
    ['-40', '100'],
    ['-100', '-50'],
    ['9'.repeat(120), '1'],
    ['1' + '0'.repeat(120), '1'],
    ['-' + '9'.repeat(200), '-' + '8'.repeat(199)],
    [deterministicDigits(250, 11), '-' + deterministicDigits(217, 29)]
  ];

  for (const [a, b] of pairs) {
    const expectedAdd = (BigInt(a) + BigInt(b)).toString();
    const expectedSub = (BigInt(a) - BigInt(b)).toString();
    assert.equal(engine.addStrings(a, b), expectedAdd, `addStrings failed for ${a.slice(0, 12)}, ${b.slice(0, 12)}`);
    assert.equal(engine.subStrings(a, b), expectedSub, `subStrings failed for ${a.slice(0, 12)}, ${b.slice(0, 12)}`);
  }
});

test('multiplyKaratsuba matches BigInt for zero, identity, and sign combinations', () => {
  const engine = new FintechVaultKaratsubaEngine();
  const cases = [
    ['0', '0'],
    ['0', '987654321098765432109876543210'],
    ['-987654321098765432109876543210', '0'],
    ['-0', '-123456789'],
    ['1', '42'],
    ['-1', '42'],
    ['1', '-42'],
    ['-1', '-42'],
    ['+00012345', '-00067890'],
    ['-999999999', '-999999999']
  ];

  for (const [a, b] of cases) {
    const expected = (BigInt(a) * BigInt(b)).toString();
    const actual = engine.multiplyKaratsuba(a, b);
    assert.equal(actual, expected, `Failed for ${a} * ${b}`);
    assert.equal(actual.startsWith('-0'), false, 'Result must never be -0');
  }

  engine.multiplyKaratsuba('0', '123456789');
  const zeroMetrics = engine.getMetrics();
  assert.equal(zeroMetrics.shortCircuitedZero, true);
  assert.equal(zeroMetrics.schoolbookSubCalls, 0);
  assert.equal(zeroMetrics.resultDigits, 1);
});

test('multiplyKaratsuba matches BigInt for asymmetric-length operands and all-nines boundaries', () => {
  const engine = new FintechVaultKaratsubaEngine();
  const asymmetricCases = [
    ['7', deterministicDigits(200, 101)],
    [deterministicDigits(200, 202), '9'],
    ['-' + deterministicDigits(13, 303), deterministicDigits(241, 404)],
    [deterministicDigits(257, 505), '-' + deterministicDigits(31, 606)],
    ['1' + '0'.repeat(180), '1' + '0'.repeat(75)],
    ['9'.repeat(2), '9'.repeat(2)],
    ['9'.repeat(3), '9'.repeat(3)],
    ['9'.repeat(37), '9'.repeat(37)],
    ['9'.repeat(200), '9'.repeat(200)]
  ];

  for (const [a, b] of asymmetricCases) {
    const expected = (BigInt(a) * BigInt(b)).toString();
    assert.equal(engine.multiplyKaratsuba(a, b), expected);
    assert.equal(engine.multiplySchoolbook(a, b), expected);
  }
});

test('multiplyKaratsuba matches BigInt exactly for 200-digit numbers across multiple thresholds', () => {
  const a = deterministicDigits(200, 777);
  const b = deterministicDigits(200, 888);
  const negA = `-${a}`;
  const expectedPos = (BigInt(a) * BigInt(b)).toString();
  const expectedNeg = (BigInt(negA) * BigInt(b)).toString();

  for (const threshold of [1, 4, 16]) {
    const engine = new FintechVaultKaratsubaEngine({ baseCaseThreshold: threshold });
    assert.equal(engine.multiplyKaratsuba(a, b), expectedPos);
    const metrics = engine.getMetrics();
    assert.equal(metrics.digitsA, 200);
    assert.equal(metrics.digitsB, 200);
    assert.equal(metrics.schoolbookSubCalls, 40000);
    assert.ok(metrics.karatsubaCalls > 0);
    assert.ok(metrics.maxDepth > 0);
    assert.ok(metrics.depthCounts.length === metrics.maxDepth + 1);
    assert.ok(metrics.karatsubaDigitOps < metrics.schoolbookSubCalls, `Expected fewer leaf ops at threshold=${threshold}`);
    assert.equal(engine.multiplyKaratsuba(negA, b), expectedNeg);
  }
});

test('multiplyKaratsuba handles 1,000+ digit integers accurately and beats schoolbook op counts', () => {
  const engine = new FintechVaultKaratsubaEngine({ baseCaseThreshold: 1 });
  const a = deterministicDigits(1024, 12345);
  const b = deterministicDigits(1024, 67890);

  const expected = (BigInt(a) * BigInt(b)).toString();
  const actual = engine.multiplyKaratsuba(a, b);
  const metrics = engine.getMetrics();

  assert.equal(actual, expected);
  assert.equal(metrics.digitsA, 1024);
  assert.equal(metrics.digitsB, 1024);
  assert.equal(metrics.schoolbookSubCalls, 1024 * 1024);
  assert.ok(metrics.karatsubaDigitOps < metrics.schoolbookSubCalls / 10, `Expected >10x fewer digit ops at 1024d, got ${metrics.digitOpSpeedup}x`);
  assert.ok(metrics.karatsubaCalls < metrics.schoolbookSubCalls / 5, `Expected >5x fewer total calls at 1024d, got ${metrics.callRatioVsSchoolbook}x`);
  assert.ok(metrics.maxDepth >= 9 && metrics.maxDepth <= 14);
  assert.ok(metrics.trace.length > 0 && metrics.trace.length <= 24);
  assert.ok(metrics.durationMs >= 0);

  // Confirm getMetrics() returns defensive copies
  const snapshot = engine.getMetrics();
  snapshot.depthCounts.push(999);
  snapshot.trace[0].label = 'mutated';
  assert.notEqual(engine.getMetrics().depthCounts.at(-1), 999);
  assert.equal(engine.getMetrics().trace[0].label, 'root');
});

test('validates malformed inputs and helper exports', () => {
  const engine = new FintechVaultKaratsubaEngine();
  assert.throws(() => new FintechVaultKaratsubaEngine({ baseCaseThreshold: 0 }), RangeError);
  assert.throws(() => new FintechVaultKaratsubaEngine({ baseCaseThreshold: 1.5 }), RangeError);
  assert.throws(() => engine.setBaseCaseThreshold(-2), RangeError);

  assert.throws(() => engine.multiplyKaratsuba(123, '45'), TypeError);
  assert.throws(() => engine.multiplyKaratsuba('45', null), TypeError);
  assert.throws(() => engine.addStrings('', '1'), RangeError);
  assert.throws(() => engine.subStrings('12.34', '1'), RangeError);
  assert.throws(() => engine.multiplyKaratsuba('--5', '2'), RangeError);
  assert.throws(() => engine.multiplyKaratsuba('12a3', '2'), RangeError);

  const random128 = generateRandomDigits(128);
  assert.equal(random128.length, 128);
  assert.match(random128, /^[1-9]\d{127}$/);
  assert.throws(() => generateRandomDigits(0), RangeError);

  const chunks = formatChunks('-123456789012', 8);
  assert.deepEqual(
    chunks.map((c) => c.text),
    ['-1234', '56789012']
  );
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { QuantumForgeKaratsubaEngine } from './karatsuba-bigint.js';

function makeSeededPrng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function makeDigits(length, rng) {
  const out = new Array(length);
  for (let i = 0; i < length; i += 1) {
    out[i] = i === 0 ? String(1 + Math.floor(rng() * 9)) : String(Math.floor(rng() * 10));
  }
  return out.join('');
}

test('zero multiplication returns "0" without negative zero', () => {
  const engine = new QuantumForgeKaratsubaEngine();
  assert.equal(engine.multiplyKaratsuba('0', '0'), '0');
  assert.equal(engine.multiplyKaratsuba('0', '987654321987654321987654321'), '0');
  assert.equal(engine.multiplyKaratsuba('987654321987654321987654321', '0'), '0');
  assert.equal(engine.multiplyKaratsuba('-0', '123456789012345678901234567890'), '0');
  assert.equal(engine.multiplyKaratsuba('00000', '-999999999999999999999999'), '0');
  const metrics = engine.getMetrics();
  assert.equal(metrics.karatsubaCalls, 0);
  assert.equal(metrics.maxDepth, 0);
  assert.deepEqual(metrics.depthCounts, []);
});

test('negative, leading-zero, plus-sign, and whitespace inputs match BigInt', () => {
  const engine = new QuantumForgeKaratsubaEngine();
  const cases = [
    ['-12345678901234567890', '98765432109876543210'],
    ['12345678901234567890', '-98765432109876543210'],
    ['-99999999999999999999', '-88888888888888888888'],
    ['  -00042  ', '  +000100000000000000000007  '],
  ];
  for (const [a, b] of cases) {
    assert.equal(
      engine.multiplyKaratsuba(a, b),
      (BigInt(a.trim()) * BigInt(b.trim())).toString(),
    );
  }
});

test('asymmetric-length multiplication matches BigInt exactly', () => {
  const engine = new QuantumForgeKaratsubaEngine();
  const cases = [
    ['7', '9'.repeat(200)],
    ['9'.repeat(200), '7'],
    ['12345678901234567', '8'.repeat(220) + '12345'],
    ['8'.repeat(220) + '12345', '-12345678901234567'],
    ['5'.repeat(64), '3'.repeat(256)],
  ];
  for (const [a, b] of cases) {
    assert.equal(
      engine.multiplyKaratsuba(a, b),
      (BigInt(a) * BigInt(b)).toString(),
    );
  }
});

test('200-digit multiplication matches native BigInt and records recursion metrics', () => {
  const engine = new QuantumForgeKaratsubaEngine();
  const a = '7'.repeat(200);
  const b = '9'.repeat(195) + '12345';
  assert.equal(engine.multiplyKaratsuba(a, b), (BigInt(a) * BigInt(b)).toString());

  const metrics = engine.getMetrics();
  assert.ok(metrics.karatsubaCalls > 1);
  assert.ok(metrics.internalCalls >= 1);
  assert.ok(metrics.leafCalls >= 1);
  assert.equal(metrics.internalCalls + metrics.leafCalls, metrics.karatsubaCalls);
  assert.equal(metrics.depthCounts.length, metrics.maxDepth);
  assert.equal(
    metrics.depthCounts.reduce((acc, count) => acc + count, 0),
    metrics.karatsubaCalls,
  );
  assert.equal(metrics.schoolbookOpsEstimate, 200 * 200);
  assert.ok(metrics.karatsubaDigitMuls < metrics.schoolbookOpsEstimate);
  assert.ok(metrics.speedupRatio > 1);
});

test('all-nines 200-digit and 1024-digit carry-heavy multiplications match BigInt', () => {
  const engine = new QuantumForgeKaratsubaEngine();
  const a200 = '9'.repeat(200);
  const b200 = '9'.repeat(200);
  assert.equal(engine.multiplyKaratsuba(a200, b200), (BigInt(a200) * BigInt(b200)).toString());

  const a1024 = '9'.repeat(1024);
  const b1024 = '8'.repeat(512) + '7'.repeat(512);
  assert.equal(engine.multiplyKaratsuba(a1024, b1024), (BigInt(a1024) * BigInt(b1024)).toString());

  const m = engine.getMetrics();
  assert.equal(m.digitCountA, 1024);
  assert.equal(m.digitCountB, 1024);
  assert.ok(m.karatsubaDigitMuls < m.schoolbookOpsEstimate);
  assert.ok(m.speedupRatio > 3, `expected speedup > 3x at 1024 digits, got ${m.speedupRatio}`);
});

test('deterministic randomized parity suite across lengths 1..220', () => {
  const engine = new QuantumForgeKaratsubaEngine({ threshold: 12 });
  const rng = makeSeededPrng(0x51fa42);
  for (let i = 0; i < 25; i += 1) {
    const lenA = 1 + Math.floor(rng() * 220);
    const lenB = 1 + Math.floor(rng() * 220);
    const signA = rng() < 0.4 ? '-' : '';
    const signB = rng() < 0.4 ? '-' : '';
    const a = signA + makeDigits(lenA, rng);
    const b = signB + makeDigits(lenB, rng);
    assert.equal(
      engine.multiplyKaratsuba(a, b),
      (BigInt(a) * BigInt(b)).toString(),
      `mismatch at case ${i} (${lenA}x${lenB})`,
    );
  }
});

test('addStrings and subStrings handle signs, carries, borrows, and zero cancellation', () => {
  const engine = new QuantumForgeKaratsubaEngine();
  assert.equal(engine.addStrings('1000', '-250'), '750');
  assert.equal(engine.subStrings('250', '1000'), '-750');
  assert.equal(engine.addStrings('-99999999999999999999', '99999999999999999999'), '0');
  assert.equal(engine.subStrings('-000500', '-000500'), '0');
  assert.equal(engine.subStrings('0', '-0'), '0');
  assert.equal(engine.addStrings('9'.repeat(200), '1'), `1${'0'.repeat(200)}`);
  assert.equal(engine.subStrings(`1${'0'.repeat(200)}`, '1'), '9'.repeat(200));
  assert.equal(engine.addStrings('-42', '-58'), '-100');
  assert.equal(engine.subStrings('-42', '-58'), '16');
  assert.equal(engine.addStrings('+00123', ' +00456 '), '579');
});

test('getMetrics returns a defensive copy and resets on each multiplication', () => {
  const engine = new QuantumForgeKaratsubaEngine();
  engine.multiplyKaratsuba('9'.repeat(128), '8'.repeat(128));
  const snapshot = engine.getMetrics();
  const savedCalls = snapshot.karatsubaCalls;
  snapshot.karatsubaCalls = 999999;
  snapshot.depthCounts[0] = 999999;

  const secondRead = engine.getMetrics();
  assert.equal(secondRead.karatsubaCalls, savedCalls);
  assert.equal(secondRead.depthCounts[0], 1);

  engine.multiplyKaratsuba('12', '34');
  const smallMetrics = engine.getMetrics();
  assert.equal(smallMetrics.karatsubaCalls, 1);
  assert.equal(smallMetrics.leafCalls, 1);
  assert.equal(smallMetrics.maxDepth, 1);
  assert.equal(smallMetrics.schoolbookOpsEstimate, 4);
});

test('invalid inputs throw descriptive errors', () => {
  const engine = new QuantumForgeKaratsubaEngine();
  assert.throws(() => engine.multiplyKaratsuba(123, '456'), TypeError);
  assert.throws(() => engine.addStrings('', '1'), RangeError);
  assert.throws(() => engine.subStrings('12.34', '5'), RangeError);
  assert.throws(() => engine.multiplyKaratsuba('-', '9'), RangeError);
  assert.throws(() => engine.multiplyKaratsuba('12a3', '9'), RangeError);
  assert.throws(() => new QuantumForgeKaratsubaEngine({ threshold: 0 }), RangeError);
});

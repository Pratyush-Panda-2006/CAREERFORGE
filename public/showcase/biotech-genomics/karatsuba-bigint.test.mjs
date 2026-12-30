import test from 'node:test';
import assert from 'node:assert/strict';
import { BiotechGenomicsKaratsubaEngine } from './karatsuba-bigint.js';

function makeDeterministicDigits(length, seed) {
  let state = seed >>> 0;
  const digits = new Array(length);
  for (let i = 0; i < length; i += 1) {
    state = (state * 1664525 + 1013904223) >>> 0;
    const raw = (state >>> 16) % 10;
    digits[i] = String(i === 0 ? (raw % 9) + 1 : raw);
  }
  return digits.join('');
}

test('zero multiplication short-circuits accurately and avoids negative zero', () => {
  const engine = new BiotechGenomicsKaratsubaEngine();
  assert.equal(engine.multiplyKaratsuba('0', '0'), '0');
  assert.equal(engine.multiplyKaratsuba('0', '987654321987654321987654321'), '0');
  assert.equal(engine.multiplyKaratsuba('-12345678901234567890', '0'), '0');
  assert.equal(engine.multiplyKaratsuba('-0', '42'), '0');
  assert.equal(engine.multiplyKaratsuba('0000', '-000'), '0');

  const metrics = engine.getMetrics();
  assert.equal(metrics.shortCircuited, true);
  assert.equal(metrics.karatsubaCalls, 0);
  assert.equal(metrics.maxDepth, 0);
  assert.equal(metrics.productDigits, 1);
  assert.deepEqual(metrics.depthHistogram, []);
});

test('negative numbers match native BigInt across all sign combinations', () => {
  const engine = new BiotechGenomicsKaratsubaEngine();
  const a = '123456789012345678901234567890123456';
  const b = '98765432109876543210987654321';

  assert.equal(engine.multiplyKaratsuba(`-${a}`, b), String(-BigInt(a) * BigInt(b)));
  assert.equal(engine.multiplyKaratsuba(a, `-${b}`), String(BigInt(a) * -BigInt(b)));
  assert.equal(engine.multiplyKaratsuba(`-${a}`, `-${b}`), String(-BigInt(a) * -BigInt(b)));
  assert.equal(engine.multiplyKaratsuba(`  +${a}  `, `000${b}`), String(BigInt(a) * BigInt(b)));
});

test('asymmetric-length multiplication matches native BigInt exactly', () => {
  const engine = new BiotechGenomicsKaratsubaEngine();
  const pairs = [
    ['7', makeDeterministicDigits(200, 11)],
    [makeDeterministicDigits(250, 23), '99'],
    [makeDeterministicDigits(320, 37), `-${makeDeterministicDigits(19, 41)}`],
    [`-${makeDeterministicDigits(43, 53)}`, makeDeterministicDigits(185, 67)],
  ];

  for (const [a, b] of pairs) {
    assert.equal(engine.multiplyKaratsuba(a, b), String(BigInt(a) * BigInt(b)));
  }
});

test('200-digit multiplication matches native BigInt and records recursion metrics', () => {
  const engine = new BiotechGenomicsKaratsubaEngine();
  const cases = [
    ['7'.repeat(200), '9'.repeat(195) + '12345'],
    ['9'.repeat(200), '9'.repeat(200)],
    [makeDeterministicDigits(200, 101), makeDeterministicDigits(200, 202)],
    [`-${makeDeterministicDigits(200, 303)}`, makeDeterministicDigits(200, 404)],
  ];

  for (const [a, b] of cases) {
    assert.equal(engine.multiplyKaratsuba(a, b), String(BigInt(a) * BigInt(b)));
    const m = engine.getMetrics();
    assert.ok(m.karatsubaCalls > 1);
    assert.ok(m.maxDepth > 1);
    assert.equal(m.baseCaseCalls + m.recursiveCalls, m.karatsubaCalls);
    assert.ok(m.karatsubaLeafOps < m.schoolbookOpsEstimate);
    assert.ok(m.karatsubaCalls < m.schoolbookSubcallEstimate);
    assert.equal(
      m.depthHistogram.reduce((acc, row) => acc + row.calls, 0),
      m.karatsubaCalls,
    );
    assert.equal(m.depthHistogram[m.depthHistogram.length - 1].depth, m.maxDepth);
  }
});

test('1,024-digit multiplication matches native BigInt and beats schoolbook ops', () => {
  const engine = new BiotechGenomicsKaratsubaEngine();
  const a = makeDeterministicDigits(1024, 7999);
  const b = makeDeterministicDigits(1050, 2026);
  const expected = String(BigInt(a) * BigInt(b));

  assert.equal(engine.multiplyKaratsuba(a, b), expected);
  const m = engine.getMetrics();
  assert.equal(m.digitsA, 1024);
  assert.equal(m.digitsB, 1050);
  assert.equal(m.productDigits, expected.length);
  assert.ok(m.opsSpeedupRatio > 3, `expected >3x ops speedup, got ${m.opsSpeedupRatio}`);
  assert.ok(m.callReductionPct > 50, `expected >50% sub-call reduction, got ${m.callReductionPct}`);
});

test('addStrings and subStrings match native BigInt across signs and carries', () => {
  const engine = new BiotechGenomicsKaratsubaEngine();
  const bigA = makeDeterministicDigits(220, 17);
  const bigB = makeDeterministicDigits(215, 29);
  const pairs = [
    ['0', '0'],
    ['1000', '-250'],
    ['-250', '1000'],
    ['-999999', '-1'],
    ['1000000', '1'],
    ['-0', '-0'],
    ['+42', '-42'],
    [bigA, bigB],
    [bigA, `-${bigB}`],
    [`-${bigA}`, bigB],
    [`-${bigA}`, `-${bigB}`],
  ];

  for (const [a, b] of pairs) {
    assert.equal(engine.addStrings(a, b), String(BigInt(a) + BigInt(b)));
    assert.equal(engine.subStrings(a, b), String(BigInt(a) - BigInt(b)));
  }
});

test('getMetrics returns defensive copies and validates constructor and operands', () => {
  assert.throws(() => new BiotechGenomicsKaratsubaEngine({ baseThreshold: 2 }), RangeError);
  assert.throws(() => new BiotechGenomicsKaratsubaEngine({ baseThreshold: 1.5 }), RangeError);

  const engine = new BiotechGenomicsKaratsubaEngine({ baseThreshold: 3 });
  assert.equal(engine.multiplyKaratsuba('99999', '99999'), String(99999n * 99999n));

  const snapshot = engine.getMetrics();
  snapshot.karatsubaCalls = -999;
  snapshot.depthHistogram.push({ depth: 99, calls: 1 });
  const fresh = engine.getMetrics();
  assert.ok(fresh.karatsubaCalls > 0);
  assert.ok(!fresh.depthHistogram.some((row) => row.depth === 99));

  assert.throws(() => engine.multiplyKaratsuba('12.34', '5'), TypeError);
  assert.throws(() => engine.multiplyKaratsuba('12a', '5'), TypeError);
  assert.throws(() => engine.addStrings('', '5'), TypeError);
  assert.throws(() => engine.subStrings(123, '5'), TypeError);
  assert.throws(() => engine.multiplyKaratsuba('-', '5'), TypeError);
});

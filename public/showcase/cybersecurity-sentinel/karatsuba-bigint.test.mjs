import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CybersecuritySentinelKaratsubaEngine,
  chunkDigits,
  generateRandomInteger,
} from './karatsuba-bigint.js';

function makeDeterministicDigits(length, seed = 1) {
  let state = seed >>> 0;
  const digits = [];
  for (let i = 0; i < length; i += 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const d = i === 0 ? (state % 9) + 1 : state % 10;
    digits.push(String(d));
  }
  return digits.join('');
}

test('addStrings and subStrings match native BigInt across signs, carries, and 200-digit numbers', () => {
  const engine = new CybersecuritySentinelKaratsubaEngine();
  const a200 = makeDeterministicDigits(200, 42);
  const b200 = makeDeterministicDigits(200, 99);

  const pairs = [
    ['0', '0'],
    ['0', '12345'],
    ['12345', '0'],
    ['-0', '0'],
    ['-5', '3'],
    ['5', '-5'],
    ['-999999', '-1'],
    ['1000000', '1'],
    ['999'.repeat(20), '1'],
    ['1', '999'.repeat(20)],
    [a200, b200],
    [`-${a200}`, b200],
    [a200, `-${b200}`],
    [`-${a200}`, `-${b200}`],
  ];

  for (const [a, b] of pairs) {
    assert.equal(engine.addStrings(a, b), (BigInt(a) + BigInt(b)).toString(), `addStrings(${a}, ${b})`);
    assert.equal(engine.subStrings(a, b), (BigInt(a) - BigInt(b)).toString(), `subStrings(${a}, ${b})`);
  }
});

test('multiplyKaratsuba handles zero and negative operands exactly against BigInt', () => {
  const engine = new CybersecuritySentinelKaratsubaEngine({ cutoff: 8 });
  const big = makeDeterministicDigits(120, 777);

  const cases = [
    ['0', '0'],
    ['0', big],
    [big, '0'],
    ['-0', big],
    [big, '-0'],
    ['-1', '1'],
    ['-1', '-1'],
    ['-12345678901234567890', '98765432109876543210'],
    ['12345678901234567890', '-98765432109876543210'],
    [`-${big}`, big],
    [`-${big}`, `-${big}`],
    ['000042', '-000010'],
    ['+123456789', '+987654321'],
  ];

  for (const [a, b] of cases) {
    const expected = (BigInt(a) * BigInt(b)).toString();
    assert.equal(engine.multiplyKaratsuba(a, b), expected, `multiplyKaratsuba(${a}, ${b})`);
  }
});

test('multiplyKaratsuba handles asymmetric-length operands accurately against BigInt', () => {
  const engine = new CybersecuritySentinelKaratsubaEngine({ cutoff: 8 });

  const cases = [
    ['7', makeDeterministicDigits(150, 11)],
    [makeDeterministicDigits(300, 19), '9'],
    [makeDeterministicDigits(17, 23), makeDeterministicDigits(211, 29)],
    [`-${makeDeterministicDigits(245, 31)}`, makeDeterministicDigits(13, 37)],
    [makeDeterministicDigits(65, 41), `-${makeDeterministicDigits(199, 43)}`],
  ];

  for (const [a, b] of cases) {
    const expected = (BigInt(a) * BigInt(b)).toString();
    assert.equal(engine.multiplyKaratsuba(a, b), expected);
    assert.equal(engine.multiplySchoolbook(a, b), expected);
  }
});

test('multiplyKaratsuba matches BigInt for 200-digit numbers and records profiling metrics', () => {
  const engine = new CybersecuritySentinelKaratsubaEngine({ cutoff: 16 });
  const a = makeDeterministicDigits(200, 2026);
  const b = makeDeterministicDigits(200, 7974);

  const expected = (BigInt(a) * BigInt(b)).toString();
  const actual = engine.multiplyKaratsuba(a, b);
  assert.equal(actual, expected);

  const metrics = engine.getMetrics();
  assert.equal(metrics.digitsA, 200);
  assert.equal(metrics.digitsB, 200);
  assert.equal(metrics.schoolbookOps, 40000);
  assert.equal(metrics.productDigits, expected.length);
  assert.ok(metrics.karatsubaCalls > 1, 'expected recursive Karatsuba calls');
  assert.ok(metrics.recursiveCalls >= 1, 'expected at least one split call');
  assert.ok(metrics.baseCaseCalls >= 1, 'expected base-case leaf calls');
  assert.ok(metrics.maxDepth >= 1, 'expected recursion depth >= 1');
  assert.ok(metrics.addOps > 0 && metrics.subOps > 0, 'expected string add/sub ops tracked');
  assert.ok(metrics.baseCaseDigitMuls < metrics.schoolbookOps, 'expected fewer digit muls than schoolbook');
  assert.equal(metrics.depthHistogram.reduce((acc, v) => acc + v, 0), metrics.karatsubaCalls);

  // Returned metrics snapshot must not mutate engine state.
  metrics.karatsubaCalls = -1;
  assert.notEqual(engine.getMetrics().karatsubaCalls, -1);
});

test('multiplyKaratsuba handles 1024-digit integers cleanly and terminates safely with cutoff=1', () => {
  const engine = new CybersecuritySentinelKaratsubaEngine({ cutoff: 32 });
  const a = makeDeterministicDigits(1024, 1337);
  const b = makeDeterministicDigits(1024, 4242);

  const expected = (BigInt(a) * BigInt(b)).toString();
  const actual = engine.multiplyKaratsuba(a, b);
  assert.equal(actual, expected);

  const metrics = engine.getMetrics();
  assert.ok(metrics.speedupFactor > 3, `expected >3x fewer digit muls at 1024 digits, got ${metrics.speedupFactor}`);

  // All-9s with minimum cutoff=1 must still terminate and match exact result.
  const tightEngine = new CybersecuritySentinelKaratsubaEngine({ cutoff: 1 });
  const nines = '9'.repeat(24);
  assert.equal(tightEngine.multiplyKaratsuba(nines, nines), (BigInt(nines) * BigInt(nines)).toString());
});

test('helpers validate inputs and format chunks cleanly', () => {
  const engine = new CybersecuritySentinelKaratsubaEngine();
  assert.throws(() => engine.multiplyKaratsuba('12.34', '5'), TypeError);
  assert.throws(() => engine.addStrings('abc', '1'), TypeError);
  assert.throws(() => engine.subStrings('', '1'), TypeError);
  assert.throws(() => new CybersecuritySentinelKaratsubaEngine({ cutoff: 0 }), RangeError);

  assert.deepEqual(chunkDigits('-1234567890', 4), ['-12', '3456', '7890']);
  assert.deepEqual(chunkDigits('0', 8), ['0']);

  const rand128 = generateRandomInteger(128);
  assert.match(rand128, /^[1-9]\d{127}$/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { NeurotechInterfaceKaratsubaEngine } from './karatsuba-bigint.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

/**
 * Deterministic LCG digit generator for reproducible high-precision tests.
 * @param {number} length
 * @param {number} seed
 * @returns {string}
 */
function deterministicDigits(length, seed) {
  let state = seed >>> 0;
  const chars = new Array(length);
  for (let i = 0; i < length; i += 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const digit = state % 10;
    chars[i] = i === 0 && length > 1 ? String((digit % 9) + 1) : String(digit);
  }
  return chars.join('');
}

test('zero, -0, and leading-zero edge cases match native BigInt', () => {
  const eng = new NeurotechInterfaceKaratsubaEngine();
  const huge = '9876543210987654321098765432109876543210';

  assert.equal(eng.multiplyKaratsuba('0', '0'), '0');
  assert.equal(eng.multiplyKaratsuba('0', huge), '0');
  assert.equal(eng.multiplyKaratsuba(huge, '0'), '0');
  assert.equal(eng.multiplyKaratsuba('-0', huge), '0');
  assert.equal(eng.multiplyKaratsuba(`-${huge}`, '-0'), '0');
  assert.equal(eng.multiplyKaratsuba('00000', `-${huge}`), '0');

  const m = eng.getMetrics();
  assert.equal(m.karatsubaCalls, 0);
  assert.equal(m.maxDepth, 0);
  assert.equal(m.schoolbookOpsEstimate, 0);
  assert.deepEqual(m.callsByDepth, []);
});

test('negative, positive, explicit plus, and whitespace-padded operands match BigInt', () => {
  const eng = new NeurotechInterfaceKaratsubaEngine();
  const pairs = [
    ['-123456789012345678901234567890', '987654321098765432109876543210'],
    ['123456789012345678901234567890', '-987654321098765432109876543210'],
    ['-999999999999999999999999999999', '-888888888888888888888888888888'],
    ['  +000421908374615293847562  ', '  -000918273645564738291042  '],
    ['1', '-1'],
    ['-1', '-1'],
  ];

  for (const [a, b] of pairs) {
    const expected = String(BigInt(a.trim()) * BigInt(b.trim()));
    assert.equal(eng.multiplyKaratsuba(a, b), expected);
  }
});

test('asymmetric-length multiplication matches native BigInt exactly', () => {
  const eng = new NeurotechInterfaceKaratsubaEngine();
  const cases = [
    ['7', deterministicDigits(200, 11)],
    [deterministicDigits(200, 22), '-9'],
    [deterministicDigits(17, 33), deterministicDigits(180, 44)],
    [`-${deterministicDigits(199, 55)}`, deterministicDigits(19, 66)],
    [deterministicDigits(35, 77), `-${deterministicDigits(125, 88)}`],
    [`-${deterministicDigits(240, 99)}`, `-${deterministicDigits(48, 101)}`],
    ['1' + '0'.repeat(150), '9'.repeat(25)],
  ];

  for (const [a, b] of cases) {
    const expected = String(BigInt(a) * BigInt(b));
    assert.equal(eng.multiplyKaratsuba(a, b), expected);
  }
});

test('200-digit multiplication matches native BigInt exactly', () => {
  const eng = new NeurotechInterfaceKaratsubaEngine();
  const cases = [
    ['7'.repeat(200), '9'.repeat(195) + '12345'],
    ['9'.repeat(200), '9'.repeat(200)],
    [`-${deterministicDigits(200, 2026)}`, deterministicDigits(200, 8039)],
    [deterministicDigits(201, 31415), `-${deterministicDigits(201, 27182)}`],
  ];

  for (const [a, b] of cases) {
    const expected = String(BigInt(a) * BigInt(b));
    assert.equal(eng.multiplyKaratsuba(a, b), expected);

    const m = eng.getMetrics();
    assert.ok(m.karatsubaCalls > 1, 'Expected multiple recursive Karatsuba calls for 200-digit operands');
    assert.ok(m.maxDepth > 1, 'Expected recursion depth > 1 for 200-digit operands');
    assert.ok(m.baseCaseDigitMuls < m.schoolbookOpsEstimate, 'Expected Karatsuba to execute fewer digit muls than schoolbook');
  }
});

test('1,000+ digit multiplication matches native BigInt and reduces work vs schoolbook', () => {
  const eng = new NeurotechInterfaceKaratsubaEngine();

  const a1024 = deterministicDigits(1024, 1024);
  const b1024 = `-${deterministicDigits(1024, 2048)}`;
  assert.equal(eng.multiplyKaratsuba(a1024, b1024), String(BigInt(a1024) * BigInt(b1024)));

  const m1024 = eng.getMetrics();
  assert.equal(m1024.digitCountA, 1024);
  assert.equal(m1024.digitCountB, 1024);
  assert.equal(m1024.schoolbookOpsEstimate, 1024 * 1024);
  assert.ok(m1024.karatsubaCalls > 100);
  assert.ok(m1024.baseCaseDigitMuls < m1024.schoolbookOpsEstimate / 3);
  assert.ok(m1024.digitMulSpeedup > 3);

  const aAsym = deterministicDigits(1234, 4242);
  const bAsym = deterministicDigits(987, 9876);
  assert.equal(eng.multiplyKaratsuba(aAsym, bAsym), String(BigInt(aAsym) * BigInt(bAsym)));
});

test('addStrings and subStrings handle signs, carries, borrows, and zero normalization', () => {
  const eng = new NeurotechInterfaceKaratsubaEngine();
  const cases = [
    ['1000', '-250'],
    ['-250', '1000'],
    ['250', '1000'],
    ['-1000', '-250'],
    ['0', '-0'],
    ['-42', '42'],
    ['+000999', '-000999'],
    ['9'.repeat(220), '1'],
    ['1' + '0'.repeat(220), '1'],
    [`-${deterministicDigits(180, 123)}`, deterministicDigits(185, 456)],
    [`-${deterministicDigits(185, 789)}`, `-${deterministicDigits(180, 321)}`],
  ];

  for (const [a, b] of cases) {
    const ba = BigInt(a.trim());
    const bb = BigInt(b.trim());
    assert.equal(eng.addStrings(a, b), String(ba + bb));
    assert.equal(eng.subStrings(a, b), String(ba - bb));
  }
});

test('getMetrics maintains recursion invariants and returns an immutable snapshot', () => {
  const eng = new NeurotechInterfaceKaratsubaEngine({ baseCaseThreshold: 12 });
  const a = deterministicDigits(128, 7001);
  const b = deterministicDigits(128, 7002);

  assert.equal(eng.multiplyKaratsuba(a, b), String(BigInt(a) * BigInt(b)));

  const m = eng.getMetrics();
  assert.equal(m.baseCaseThreshold, 12);
  assert.equal(m.karatsubaCalls, m.internalCalls + m.baseCaseCalls);
  assert.equal(m.callsByDepth.length, m.maxDepth);
  assert.equal(
    m.callsByDepth.reduce((sum, count) => sum + count, 0),
    m.karatsubaCalls,
  );
  assert.equal(m.schoolbookOpsEstimate, 128 * 128);

  // Mutating returned snapshot must not affect internal state
  m.karatsubaCalls = -1;
  m.callsByDepth.push(999);
  const mAgain = eng.getMetrics();
  assert.ok(mAgain.karatsubaCalls > 0);
  assert.equal(mAgain.callsByDepth.length, mAgain.maxDepth);

  // addStrings/subStrings preserve last multiplication telemetry
  eng.addStrings('10', '20');
  eng.subStrings('30', '5');
  assert.equal(eng.getMetrics().karatsubaCalls, mAgain.karatsubaCalls);

  // Next multiply resets metrics cleanly
  eng.multiplyKaratsuba('12', '34');
  const mSmall = eng.getMetrics();
  assert.equal(mSmall.karatsubaCalls, 1);
  assert.equal(mSmall.internalCalls, 0);
  assert.equal(mSmall.baseCaseCalls, 1);
  assert.equal(mSmall.maxDepth, 1);
  assert.equal(mSmall.schoolbookOpsEstimate, 4);
  assert.deepEqual(mSmall.callsByDepth, [1]);
});

test('validation rejects malformed operands and unsafe thresholds', () => {
  assert.throws(() => new NeurotechInterfaceKaratsubaEngine({ baseCaseThreshold: 2 }), RangeError);

  const eng = new NeurotechInterfaceKaratsubaEngine();
  const invalidValues = ['', '   ', '+', '-', '12.34', '1e5', '123n', '12a3', '--5', 12345];

  for (const bad of invalidValues) {
    assert.throws(() => eng.multiplyKaratsuba(bad, '10'), TypeError);
    assert.throws(() => eng.multiplyKaratsuba('10', bad), TypeError);
    assert.throws(() => eng.addStrings(bad, '10'), TypeError);
    assert.throws(() => eng.subStrings('10', bad), TypeError);
  }
});

test('static helpers generate exact-length digits and aligned chunks', () => {
  const rand128 = NeurotechInterfaceKaratsubaEngine.generateRandomDigits(128);
  assert.equal(rand128.length, 128);
  assert.match(rand128, /^[1-9]\d{127}$/);

  assert.deepEqual(NeurotechInterfaceKaratsubaEngine.chunkDigits('-1234567890', 4), {
    negative: true,
    chunks: ['12', '3456', '7890'],
    digits: 10,
  });
  assert.deepEqual(NeurotechInterfaceKaratsubaEngine.chunkDigits('-0', 8), {
    negative: false,
    chunks: ['0'],
    digits: 1,
  });
});

test('karatsuba-bigint.js engine does not use native BigInt', () => {
  const source = readFileSync(join(__dirname, 'karatsuba-bigint.js'), 'utf8');
  assert.doesNotMatch(source, /\bBigInt\b/);
  assert.doesNotMatch(source, /\b\d+n\b/);
});

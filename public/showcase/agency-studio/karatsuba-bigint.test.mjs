import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AGENCY_STUDIO_BIGINT_PRESETS,
  AgencyStudioKaratsubaEngine,
  compareMagnitudes,
  formatDigitChunks,
  generateDeterministicDigits,
  generateRandomDigits,
  normalizeIntegerString,
  previewDigits,
  runScaleBenchmarkMatrix,
  sanitizeIntegerInput,
  stripLeadingZeros,
} from './karatsuba-bigint.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

test('static guardrails: no native BigInt, unsafe DOM sinks, or Math.random in module', () => {
  const jsSource = readFileSync(join(__dirname, 'karatsuba-bigint.js'), 'utf8');
  const htmlSource = readFileSync(join(__dirname, 'karatsuba-bigint.html'), 'utf8');

  assert.equal(/\bBigInt\b/.test(jsSource), false, 'karatsuba-bigint.js must not reference BigInt');
  assert.equal(/(?:^|[^\w$])\d+n\b/.test(jsSource), false, 'karatsuba-bigint.js must not use BigInt literals');
  assert.equal(/\binnerHTML\b|\bouterHTML\b|\binsertAdjacentHTML\b|document\.write|\beval\s*\(/.test(jsSource), false);
  assert.equal(/\bMath\.random\b/.test(jsSource), false);

  assert.match(htmlSource, /href="\.\/karatsuba-bigint\.css"/);
  assert.match(htmlSource, /<script\s+type="module"\s+src="\.\/karatsuba-bigint\.js"><\/script>/);
  assert.equal(/\son[a-z]+\s*=/i.test(htmlSource), false, 'HTML must avoid inline event handlers');
});

test('addStrings and subStrings match native BigInt across signs, carries, borrows, and 200+ digits', () => {
  const engine = new AgencyStudioKaratsubaEngine();
  const pairs = [
    ['0', '0'],
    ['-0', '0'],
    ['0', '-0'],
    ['+42', '58'],
    ['999', '1'],
    ['1', '1000'],
    ['1000', '1'],
    ['-5', '-7'],
    ['-5', '12'],
    ['5', '-12'],
    ['-12', '12'],
    ['12', '-12'],
    ['0000123', '0000456'],
    ['-0000999', '0001000'],
    ['9'.repeat(200), '1'],
    ['1' + '0'.repeat(200), '1'],
    [generateDeterministicDigits(205, 11), `-${generateDeterministicDigits(199, 22)}`],
    [`-${generateDeterministicDigits(250, 33)}`, `-${generateDeterministicDigits(12, 44)}`],
    [generateDeterministicDigits(1024, 55), generateDeterministicDigits(1024, 66)],
  ];

  for (const [a, b] of pairs) {
    const expectedAdd = (BigInt(a) + BigInt(b)).toString();
    const expectedSub = (BigInt(a) - BigInt(b)).toString();
    assert.equal(engine.addStrings(a, b), expectedAdd, `addStrings(${a}, ${b})`);
    assert.equal(engine.subStrings(a, b), expectedSub, `subStrings(${a}, ${b})`);
  }
});

test('multiplyKaratsuba matches BigInt for zero, negative, leading zeros, and + signs', () => {
  const engine = new AgencyStudioKaratsubaEngine({ threshold: 16 });
  const big200 = generateDeterministicDigits(200, 909);

  const cases = [
    ['0', '0'],
    ['-0', '0'],
    ['0', big200],
    [big200, '0'],
    ['-0', big200],
    ['0', `-${big200}`],
    ['1', '1'],
    ['-1', '-1'],
    ['-1', '1'],
    ['1', '-1'],
    ['+123456789', '-987654321'],
    ['-123456789', '+987654321'],
    ['-123456789', '-987654321'],
    ['000001234', '00005678'],
    ['-000000', '000099999'],
    [`-${big200}`, generateDeterministicDigits(200, 1212)],
    [generateDeterministicDigits(200, 3434), `-${big200}`],
    [`-${big200}`, `-${generateDeterministicDigits(200, 5656)}`],
  ];

  for (const [a, b] of cases) {
    const expected = (BigInt(a) * BigInt(b)).toString();
    const actual = engine.multiplyKaratsuba(a, b);
    assert.equal(actual, expected, `multiplyKaratsuba failed for ${a.slice(0, 16)} * ${b.slice(0, 16)}`);
    assert.equal(actual.startsWith('-0'), false, 'Product must never be negative zero');
    assert.equal(engine.multiplySchoolbook(a, b), expected, 'multiplySchoolbook must also match BigInt');
  }

  // Verify zero short-circuit metrics
  engine.multiplyKaratsuba('0', big200);
  const zeroMetrics = engine.getMetrics();
  assert.equal(zeroMetrics.zeroShortCircuits, 1);
  assert.equal(zeroMetrics.karatsubaCalls, 1);
  assert.equal(zeroMetrics.recursiveSplits, 0);
  assert.equal(zeroMetrics.karatsubaOps, 0);
  assert.equal(zeroMetrics.topLevelSplit, null);
});

test('multiplyKaratsuba matches BigInt for asymmetric-length operands and zero halves', () => {
  const engine = new AgencyStudioKaratsubaEngine({ threshold: 16 });
  const cases = [
    ['7', generateDeterministicDigits(200, 101)],
    [generateDeterministicDigits(200, 102), '9'],
    ['123', generateDeterministicDigits(210, 103)],
    [generateDeterministicDigits(210, 104), '-456'],
    [generateDeterministicDigits(17, 105), generateDeterministicDigits(220, 106)],
    [generateDeterministicDigits(100, 107), generateDeterministicDigits(200, 108)], // xHigh === '0' at root split
    ['1' + '0'.repeat(150), generateDeterministicDigits(200, 109)], // xLow === '0' at root split
    [generateDeterministicDigits(37, 110), generateDeterministicDigits(256, 111)],
    [`-${generateDeterministicDigits(199, 112)}`, generateDeterministicDigits(53, 113)],
  ];

  for (const [a, b] of cases) {
    const expected = (BigInt(a) * BigInt(b)).toString();
    assert.equal(engine.multiplyKaratsuba(a, b), expected);
    assert.equal(engine.multiplySchoolbook(a, b), expected);
  }
});

test('multiplyKaratsuba matches BigInt for exact 200-digit pairs across multiple thresholds', () => {
  const pairs = [
    ['9'.repeat(200), '9'.repeat(200)],
    ['1' + '0'.repeat(199), '9'.repeat(200)],
    [generateDeterministicDigits(200, 2026), generateDeterministicDigits(200, 7894)],
    [`-${generateDeterministicDigits(200, 10001)}`, generateDeterministicDigits(200, 20002)],
  ];

  for (let i = 0; i < 12; i += 1) {
    const a = (i % 3 === 0 ? '-' : '') + generateDeterministicDigits(200, 3000 + i * 97);
    const b = (i % 2 === 0 ? '' : '-') + generateDeterministicDigits(200, 8000 + i * 131);
    pairs.push([a, b]);
  }

  for (const threshold of [1, 4, 8, 16, 32]) {
    const engine = new AgencyStudioKaratsubaEngine({ threshold });
    for (const [a, b] of pairs) {
      const expected = (BigInt(a) * BigInt(b)).toString();
      assert.equal(
        engine.multiplyKaratsuba(a, b),
        expected,
        `mismatch at threshold=${threshold} for lengths ${a.length}, ${b.length}`
      );
    }
  }
});

test('multiplyKaratsuba handles boundary lengths around threshold cleanly', () => {
  const threshold = 8;
  const engine = new AgencyStudioKaratsubaEngine({ threshold });
  for (const lenA of [7, 8, 9, 15, 16, 17]) {
    for (const lenB of [7, 8, 9, 16, 17]) {
      const a = generateDeterministicDigits(lenA, lenA * 100 + lenB);
      const b = generateDeterministicDigits(lenB, lenB * 100 + lenA + 7);
      const expected = (BigInt(a) * BigInt(b)).toString();
      assert.equal(engine.multiplyKaratsuba(a, b), expected);
    }
  }
});

test('1,024-digit and 2,000-digit multiplication matches BigInt and outperforms schoolbook', () => {
  const engine = new AgencyStudioKaratsubaEngine({ threshold: 16 });
  const a1024 = generateDeterministicDigits(1024, 314159265);
  const b1024 = generateDeterministicDigits(1024, 271828182);

  const actual1024 = engine.multiplyKaratsuba(a1024, b1024);
  const expected1024 = (BigInt(a1024) * BigInt(b1024)).toString();
  assert.equal(actual1024, expected1024);

  const m1024 = engine.getMetrics();
  assert.equal(m1024.digitsA, 1024);
  assert.equal(m1024.digitsB, 1024);
  assert.equal(m1024.schoolbookOps, 1024 * 1024);
  assert.ok(m1024.karatsubaOps < m1024.schoolbookOps, 'Karatsuba must reduce digit ops at 1,024 digits');
  assert.ok(m1024.speedupFactor > 3, `Expected >3× speedup at 1,024d, got ${m1024.speedupFactor.toFixed(2)}×`);
  assert.ok(m1024.maxDepth >= 5);
  assert.equal(m1024.karatsubaSubCalls, m1024.recursiveSplits * 3);
  assert.equal(m1024.topLevelSplit.splitPoint, 512);
  assert.equal(m1024.topLevelSplit.xHigh.digits, 512);

  // Verify 2,000-digit signed multiplication
  const a2000 = `-${generateDeterministicDigits(2000, 111111)}`;
  const b2000 = generateDeterministicDigits(2000, 222222);
  assert.equal(engine.multiplyKaratsuba(a2000, b2000), (BigInt(a2000) * BigInt(b2000)).toString());

  // Pure Karatsuba (threshold=1) beats schoolbook heavily at 128 digits
  const pure = new AgencyStudioKaratsubaEngine({ threshold: 1 });
  const a128 = generateDeterministicDigits(128, 777);
  const b128 = generateDeterministicDigits(128, 888);
  assert.equal(pure.multiplyKaratsuba(a128, b128), (BigInt(a128) * BigInt(b128)).toString());
  const mPure = pure.getMetrics();
  assert.ok(mPure.karatsubaOps < mPure.schoolbookOps / 4, 'Pure Karatsuba should achieve >4× op reduction at 128d');
});

test('getMetrics snapshot invariants, immutability, and isolation from aux calls', () => {
  const engine = new AgencyStudioKaratsubaEngine({ threshold: 16 });
  const a = generateDeterministicDigits(128, 42);
  const b = generateDeterministicDigits(128, 99);
  engine.multiplyKaratsuba(a, b);

  const m1 = engine.getMetrics();
  assert.equal(m1.algorithm, 'karatsuba');
  assert.equal(m1.digitsA, 128);
  assert.equal(m1.digitsB, 128);
  assert.equal(m1.schoolbookOps, 128 * 128);
  assert.equal(
    m1.depthBreakdown.reduce((acc, row) => acc + row.calls, 0),
    m1.karatsubaCalls
  );
  assert.equal(
    m1.depthBreakdown.reduce((acc, row) => acc + row.splits, 0),
    m1.recursiveSplits
  );
  assert.equal(
    m1.depthBreakdown.reduce((acc, row) => acc + row.baseCases, 0),
    m1.baseCaseCalls
  );
  assert.equal(m1.depthBreakdown.at(-1).depth, m1.maxDepth);
  assert.ok(m1.traceSamples.length > 0 && m1.traceSamples.length <= 24);

  // Mutating returned metrics must not affect subsequent getMetrics() calls
  m1.karatsubaCalls = -999;
  m1.depthBreakdown[0].calls = -1;
  m1.topLevelSplit.xHigh.text = 'CORRUPTED';

  // Standalone add/sub/schoolbook must not overwrite the last Karatsuba metrics snapshot
  engine.addStrings('12345', '67890');
  engine.subStrings('12345', '67890');
  engine.multiplySchoolbook('123', '456');

  const m2 = engine.getMetrics();
  assert.notEqual(m2.karatsubaCalls, -999);
  assert.notEqual(m2.depthBreakdown[0].calls, -1);
  assert.notEqual(m2.topLevelSplit.xHigh.text, 'CORRUPTED');
  assert.equal(m2.digitsA, 128);
});

test('validation rejects malformed operands and invalid thresholds', () => {
  const engine = new AgencyStudioKaratsubaEngine();

  assert.throws(() => new AgencyStudioKaratsubaEngine({ threshold: 0 }), RangeError);
  assert.throws(() => new AgencyStudioKaratsubaEngine({ threshold: -4 }), RangeError);
  assert.throws(() => new AgencyStudioKaratsubaEngine({ threshold: 2.5 }), RangeError);
  assert.throws(() => engine.setThreshold(0), RangeError);

  for (const bad of [null, undefined, 12345, {}]) {
    assert.throws(() => engine.multiplyKaratsuba(bad, '10'), TypeError);
    assert.throws(() => engine.addStrings('10', bad), TypeError);
    assert.throws(() => engine.subStrings(bad, '10'), TypeError);
  }

  for (const badStr of ['', '   ', '12.34', '1e5', '12a3', '12 34', '--5', '+-5', '+']) {
    assert.throws(() => normalizeIntegerString(badStr), RangeError);
    assert.throws(() => engine.multiplyKaratsuba(badStr, '5'), RangeError);
  }
});

test('helpers, random 128-digit generator, presets, and scaling matrix work accurately', () => {
  assert.equal(stripLeadingZeros('00042'), '42');
  assert.equal(stripLeadingZeros('0000'), '0');
  assert.equal(sanitizeIntegerInput('  -1234 5678_9012,3456 '), '-1234567890123456');
  assert.equal(compareMagnitudes('99', '100'), -1);
  assert.equal(compareMagnitudes('100', '100'), 0);
  assert.equal(compareMagnitudes('101', '100'), 1);

  const grouped = formatDigitChunks('-001234567890', 4, ' ');
  assert.equal(grouped.sign, '-');
  assert.deepEqual(grouped.chunks, ['12', '3456', '7890']);
  assert.equal(grouped.formatted, '-12 3456 7890');
  assert.equal(grouped.digits, 10);

  const preview = previewDigits('9'.repeat(120), 40);
  assert.equal(preview.truncated, true);
  assert.equal(preview.digits, 120);
  assert.match(preview.text, / … /);

  const rand128 = generateRandomDigits(128);
  assert.equal(rand128.length, 128);
  assert.match(rand128, /^[1-9]\d{127}$/);

  const engine = new AgencyStudioKaratsubaEngine({ threshold: 16 });
  for (const preset of Object.values(AGENCY_STUDIO_BIGINT_PRESETS)) {
    const expected = (BigInt(preset.a) * BigInt(preset.b)).toString();
    assert.equal(engine.multiplyKaratsuba(preset.a, preset.b), expected, `preset ${preset.id} failed`);
  }

  const matrix = runScaleBenchmarkMatrix([16, 32, 64, 128, 256], 16);
  assert.equal(matrix.length, 5);
  assert.equal(matrix[0].schoolbookOps, 256);
  assert.ok(matrix[4].speedupFactor > matrix[0].speedupFactor);
});

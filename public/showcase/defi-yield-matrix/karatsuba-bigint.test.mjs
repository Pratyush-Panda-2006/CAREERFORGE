import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DefiYieldMatrixKaratsubaEngine } from './karatsuba-bigint.js';

const MODULE_DIR = dirname(fileURLToPath(import.meta.url));

function deterministicDigits(length, seed) {
  let state = seed >>> 0;
  const out = new Array(length);
  for (let i = 0; i < length; i += 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const digit = i === 0 ? 1 + (state % 9) : state % 10;
    out[i] = String(digit);
  }
  return out.join('');
}

test('zero, negative, sign normalization, and leading zeros match BigInt', () => {
  const engine = new DefiYieldMatrixKaratsubaEngine();

  assert.equal(engine.multiplyKaratsuba('0', '0'), '0');
  assert.equal(engine.multiplyKaratsuba('0', '987654321987654321987654321'), '0');
  assert.equal(engine.multiplyKaratsuba('987654321987654321987654321', '0'), '0');
  assert.equal(engine.multiplyKaratsuba('-0', '12345678901234567890'), '0');
  assert.equal(engine.multiplyKaratsuba('-0000', '-00000'), '0');
  assert.equal(engine.multiplyKaratsuba('  +00042  ', '  -00010  '), '-420');

  const negA = '-123456789012345678901234567890';
  const posB = '98765432109876543210';
  const negB = '-888888888888888888888888888888';

  assert.equal(engine.multiplyKaratsuba(negA, posB), String(BigInt(negA) * BigInt(posB)));
  assert.equal(engine.multiplyKaratsuba(posB, negA), String(BigInt(posB) * BigInt(negA)));
  assert.equal(engine.multiplyKaratsuba(negA, negB), String(BigInt(negA) * BigInt(negB)));

  assert.equal(engine.multiplyKaratsuba('0', '12345'), '0');
  const zeroMetrics = engine.getMetrics();
  assert.equal(zeroMetrics.zeroShortCircuit, true);
  assert.equal(zeroMetrics.karatsubaCalls, 0);
  assert.equal(zeroMetrics.schoolbookOps, 0);
  assert.equal(zeroMetrics.sign, '0');
});

test('asymmetric-length multiplication matches BigInt exactly', () => {
  const engine = new DefiYieldMatrixKaratsubaEngine();
  const pairs = [
    ['7', deterministicDigits(200, 11)],
    [deterministicDigits(200, 19), '9'],
    [deterministicDigits(17, 23), deterministicDigits(199, 29)],
    [`-${deterministicDigits(256, 37)}`, deterministicDigits(19, 41)],
    [deterministicDigits(50, 43), `-${deterministicDigits(12, 47)}`],
    [`000000${deterministicDigits(128, 53)}`, deterministicDigits(31, 59)],
  ];

  for (const [a, b] of pairs) {
    assert.equal(engine.multiplyKaratsuba(a, b), String(BigInt(a) * BigInt(b)));
  }
});

test('200-digit multiplication matches BigInt and profiles recursion cleanly', () => {
  const engine = new DefiYieldMatrixKaratsubaEngine();

  const allNines = '9'.repeat(200);
  const b1 = `${'9'.repeat(195)}12345`;
  assert.equal(engine.multiplyKaratsuba(allNines, b1), String(BigInt(allNines) * BigInt(b1)));

  const a2 = deterministicDigits(200, 101);
  const b2 = deterministicDigits(200, 202);
  const product = engine.multiplyKaratsuba(a2, b2);
  assert.equal(product, String(BigInt(a2) * BigInt(b2)));

  const m = engine.getMetrics();
  assert.ok(m.karatsubaCalls > 1);
  assert.equal(m.recursiveSplits + m.baseCaseCalls + m.shortCircuitCalls, m.karatsubaCalls);
  assert.equal(m.schoolbookOps, 200 * 200);
  assert.ok(m.karatsubaOps < m.schoolbookOps);
  assert.ok(m.karatsubaCalls < m.fourWayCalls);
  assert.ok(m.speedupFactor > 1);
  assert.ok(m.subCallReductionFactor > 1);
  assert.ok(m.maxDepth >= 4);
  assert.equal(m.productLength, product.length);
  assert.ok(m.callTrace.length > 0 && m.callTrace.length <= 28);

  const histogramSum = Object.values(m.depthHistogram).reduce((sum, count) => sum + count, 0);
  assert.equal(histogramSum, m.karatsubaCalls);

  // Defensive clone guarantee: mutating returned metrics must not corrupt internal state.
  m.karatsubaCalls = -1;
  m.depthHistogram['0'] = 999999;
  m.callTrace.push({ depth: 99 });
  const fresh = engine.getMetrics();
  assert.notEqual(fresh.karatsubaCalls, -1);
  assert.notEqual(fresh.depthHistogram['0'], 999999);
  assert.ok(fresh.callTrace.length <= 28);
});

test('1,000+ digit multiplication matches BigInt with substantial sub-call savings', () => {
  const engine = new DefiYieldMatrixKaratsubaEngine({ threshold: 16 });
  const a = deterministicDigits(1024, 307);
  const b = deterministicDigits(1024, 409);

  const product = engine.multiplyKaratsuba(a, b);
  assert.equal(product, String(BigInt(a) * BigInt(b)));

  const m = engine.getMetrics();
  assert.ok(m.karatsubaCalls < m.fourWayCalls);
  assert.ok(m.baseCaseCalls < m.fourWayLeafCalls);
  assert.ok(m.karatsubaOps < m.schoolbookOps);
  assert.ok(m.speedupFactor > 5);
  assert.ok(m.subCallReductionFactor > 2.5);

  const c = `-${deterministicDigits(1200, 521)}`;
  const d = deterministicDigits(1050, 613);
  assert.equal(engine.multiplyKaratsuba(c, d), String(BigInt(c) * BigInt(d)));
});

test('low recursion thresholds terminate and match BigInt', () => {
  const cases = [
    ['999', '999'],
    ['9999', '9999'],
    ['99999', '88888'],
    [deterministicDigits(35, 701), deterministicDigits(35, 709)],
  ];

  for (const threshold of [1, 2, 3, 4, 8, 32]) {
    const engine = new DefiYieldMatrixKaratsubaEngine({ threshold });
    for (const [a, b] of cases) {
      assert.equal(engine.multiplyKaratsuba(a, b), String(BigInt(a) * BigInt(b)));
    }
  }
});

test('addStrings and subStrings match BigInt across signs, carries, borrows, and 200+ digits', () => {
  const engine = new DefiYieldMatrixKaratsubaEngine();
  const bigA = deterministicDigits(220, 811);
  const bigB = deterministicDigits(195, 821);

  const pairs = [
    ['0', '0'],
    ['-0', '0'],
    ['5', '-5'],
    ['-5', '5'],
    ['-5', '3'],
    ['3', '-5'],
    ['-5', '-8'],
    ['-8', '-5'],
    ['9'.repeat(200), '1'],
    [`1${'0'.repeat(200)}`, '1'],
    [bigA, bigB],
    [`-${bigA}`, bigB],
    [bigA, `-${bigB}`],
    [`-${bigA}`, `-${bigB}`],
    ['  +000123  ', '  -000456  '],
  ];

  for (const [a, b] of pairs) {
    assert.equal(engine.addStrings(a, b), String(BigInt(a) + BigInt(b)));
    assert.equal(engine.subStrings(a, b), String(BigInt(a) - BigInt(b)));
  }
});

test('multiplySchoolbook matches BigInt and does not overwrite Karatsuba metrics', () => {
  const engine = new DefiYieldMatrixKaratsubaEngine();
  const a = deterministicDigits(200, 907);
  const b = `-${deterministicDigits(140, 919)}`;

  const kProd = engine.multiplyKaratsuba(a, b);
  const before = engine.getMetrics();
  const sProd = engine.multiplySchoolbook(a, b);
  const after = engine.getMetrics();

  assert.equal(sProd, kProd);
  assert.equal(sProd, String(BigInt(a) * BigInt(b)));
  assert.deepEqual(after, before);
});

test('validates malformed inputs and constructor/threshold/helper arguments', () => {
  assert.throws(() => new DefiYieldMatrixKaratsubaEngine({ threshold: 0 }), RangeError);
  assert.throws(() => new DefiYieldMatrixKaratsubaEngine({ threshold: -4 }), RangeError);
  assert.throws(() => new DefiYieldMatrixKaratsubaEngine({ threshold: 2.5 }), RangeError);

  const engine = new DefiYieldMatrixKaratsubaEngine();
  assert.throws(() => engine.setThreshold(0), RangeError);
  assert.throws(() => engine.addStrings(123, '1'), TypeError);
  assert.throws(() => engine.subStrings('1', null), TypeError);
  assert.throws(() => engine.multiplyKaratsuba('12.34', '5'), RangeError);
  assert.throws(() => engine.multiplyKaratsuba('1e10', '5'), RangeError);
  assert.throws(() => engine.multiplyKaratsuba('12a3', '5'), RangeError);
  assert.throws(() => engine.generateRandomInteger(0), RangeError);
  assert.throws(() => engine.chunkDigits('1234', 0), RangeError);
});

test('generateRandomInteger and chunkDigits produce canonical outputs', () => {
  const engine = new DefiYieldMatrixKaratsubaEngine();
  const r128 = engine.generateRandomInteger(128);
  assert.match(r128, /^[1-9]\d{127}$/);

  const chunked = engine.chunkDigits('-123456789012345678', 8);
  assert.equal(chunked.sign, '-');
  assert.equal(chunked.digitCount, 18);
  assert.deepEqual(chunked.chunks, ['12', '34567890', '12345678']);

  const zeroChunked = engine.chunkDigits('-000', 8);
  assert.equal(zeroChunked.sign, '');
  assert.equal(zeroChunked.digitCount, 1);
  assert.deepEqual(zeroChunked.chunks, ['0']);
});

test('karatsuba-bigint.js avoids native BigInt and BigInt literal syntax', () => {
  const source = readFileSync(join(MODULE_DIR, 'karatsuba-bigint.js'), 'utf8');
  const withoutComments = source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(withoutComments, /\bBigInt\b/);
  assert.doesNotMatch(withoutComments, /\b\d+n\b/);
});

test('HTML and CSS wire isolated showcase assets properly', () => {
  const html = readFileSync(join(MODULE_DIR, 'karatsuba-bigint.html'), 'utf8');
  const css = readFileSync(join(MODULE_DIR, 'karatsuba-bigint.css'), 'utf8');

  assert.match(html, /href="\.\/karatsuba-bigint\.css"/);
  assert.match(html, /src="\.\/karatsuba-bigint\.js"/);
  assert.match(html, /id="karatsuba-workbench"/);
  assert.match(html, /id="input-a"/);
  assert.match(html, /id="input-b"/);
  assert.match(html, /id="chunk-grid"/);
  assert.match(html, /id="depth-histogram"/);
  assert.match(css, /\.chunk-block/);
  assert.match(css, /\.meter-fill--karatsuba/);
  assert.match(css, /\.depth-badge/);
});

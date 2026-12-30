import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { VrMetaverseHubKaratsubaEngine } from './karatsuba-bigint.js';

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
  const eng = new VrMetaverseHubKaratsubaEngine();

  assert.equal(eng.multiplyKaratsuba('0', '0'), '0');
  assert.equal(eng.multiplyKaratsuba('0', '987654321987654321987654321'), '0');
  assert.equal(eng.multiplyKaratsuba('987654321987654321987654321', '0'), '0');
  assert.equal(eng.multiplyKaratsuba('-0', '12345678901234567890'), '0');
  assert.equal(eng.multiplyKaratsuba('-0000', '-00000'), '0');
  assert.equal(eng.multiplyKaratsuba('  +00042  ', '  -00010  '), '-420');

  const negA = '-123456789012345678901234567890';
  const posB = '98765432109876543210';
  const negB = '-888888888888888888888888888888';

  assert.equal(eng.multiplyKaratsuba(negA, posB), String(BigInt(negA) * BigInt(posB)));
  assert.equal(eng.multiplyKaratsuba(posB, negA), String(BigInt(posB) * BigInt(negA)));
  assert.equal(eng.multiplyKaratsuba(negA, negB), String(BigInt(negA) * BigInt(negB)));

  const zeroMetrics = eng.multiplyKaratsuba('0', '12345');
  assert.equal(zeroMetrics, '0');
  assert.equal(eng.getMetrics().zeroShortCircuit, true);
  assert.equal(eng.getMetrics().karatsubaCalls, 0);
  assert.equal(eng.getMetrics().schoolbookOps, 0);
});

test('asymmetric-length multiplication matches BigInt exactly', () => {
  const eng = new VrMetaverseHubKaratsubaEngine();
  const pairs = [
    ['7', deterministicDigits(200, 11)],
    [deterministicDigits(200, 19), '9'],
    [deterministicDigits(17, 23), deterministicDigits(199, 29)],
    [`-${deterministicDigits(256, 37)}`, deterministicDigits(19, 41)],
    [deterministicDigits(50, 43), `-${deterministicDigits(12, 47)}`],
    ['000000' + deterministicDigits(128, 53), deterministicDigits(31, 59)],
  ];

  for (const [a, b] of pairs) {
    assert.equal(eng.multiplyKaratsuba(a, b), String(BigInt(a) * BigInt(b)));
  }
});

test('200-digit multiplication matches BigInt and profiles recursion cleanly', () => {
  const eng = new VrMetaverseHubKaratsubaEngine();

  const allNines = '9'.repeat(200);
  const b1 = '9'.repeat(195) + '12345';
  assert.equal(eng.multiplyKaratsuba(allNines, b1), String(BigInt(allNines) * BigInt(b1)));

  const a2 = deterministicDigits(200, 101);
  const b2 = deterministicDigits(200, 202);
  const product = eng.multiplyKaratsuba(a2, b2);
  assert.equal(product, String(BigInt(a2) * BigInt(b2)));

  const m = eng.getMetrics();
  assert.ok(m.karatsubaCalls > 1);
  assert.equal(m.recursiveSplits + m.baseCaseCalls, m.karatsubaCalls);
  assert.equal(m.schoolbookOps, 200 * 200);
  assert.ok(m.karatsubaOps < m.schoolbookOps);
  assert.ok(m.karatsubaCalls < m.fourWaySubCalls);
  assert.ok(m.digitMulSpeedup > 1);
  assert.ok(m.subCallReductionRatio > 1);
  assert.ok(m.maxDepth >= 4);
  assert.equal(m.productLength, product.length);
  assert.ok(m.callTrace.length > 0 && m.callTrace.length <= 24);

  const histogramSum = Object.values(m.depthHistogram).reduce((sum, v) => sum + v, 0);
  assert.equal(histogramSum, m.karatsubaCalls);
});

test('1,000+ digit multiplication matches BigInt with substantial sub-call savings', () => {
  const eng = new VrMetaverseHubKaratsubaEngine({ threshold: 16 });
  const a = deterministicDigits(1024, 307);
  const b = deterministicDigits(1024, 409);

  const product = eng.multiplyKaratsuba(a, b);
  assert.equal(product, String(BigInt(a) * BigInt(b)));

  const m = eng.getMetrics();
  assert.ok(m.karatsubaCalls < m.fourWaySubCalls);
  assert.ok(m.karatsubaOps < m.schoolbookOps);
  assert.ok(m.digitMulSpeedup > 3);
  assert.ok(m.subCallReductionRatio > 3);

  const c = `-${deterministicDigits(1200, 521)}`;
  const d = deterministicDigits(1050, 613);
  assert.equal(eng.multiplyKaratsuba(c, d), String(BigInt(c) * BigInt(d)));
});

test('low recursion thresholds terminate and match BigInt', () => {
  const cases = [
    ['999', '999'],
    ['9999', '9999'],
    ['99999', '88888'],
    [deterministicDigits(35, 701), deterministicDigits(35, 709)],
  ];
  for (const threshold of [1, 2, 3, 4, 8, 32]) {
    const eng = new VrMetaverseHubKaratsubaEngine({ threshold });
    for (const [a, b] of cases) {
      assert.equal(eng.multiplyKaratsuba(a, b), String(BigInt(a) * BigInt(b)));
    }
  }
});

test('addStrings and subStrings handle signs, zero, carries, borrows, and 200+ digits', () => {
  const eng = new VrMetaverseHubKaratsubaEngine();

  assert.equal(eng.addStrings('1000', '-250'), '750');
  assert.equal(eng.addStrings('-1000', '250'), '-750');
  assert.equal(eng.addStrings('-500', '-500'), '-1000');
  assert.equal(eng.addStrings('-0', '0'), '0');
  assert.equal(eng.addStrings('+000999', '1'), '1000');
  assert.equal(eng.addStrings('-12345', '12345'), '0');

  assert.equal(eng.subStrings('250', '1000'), '-750');
  assert.equal(eng.subStrings('-250', '-1000'), '750');
  assert.equal(eng.subStrings('-250', '1000'), '-1250');
  assert.equal(eng.subStrings('1000', '-250'), '1250');
  assert.equal(eng.subStrings('0', '-0'), '0');
  assert.equal(eng.subStrings('1000000', '1'), '999999');

  const bigA = deterministicDigits(220, 811);
  const bigB = deterministicDigits(220, 823);
  assert.equal(eng.addStrings(bigA, bigB), String(BigInt(bigA) + BigInt(bigB)));
  assert.equal(eng.subStrings(bigA, bigB), String(BigInt(bigA) - BigInt(bigB)));
  assert.equal(eng.subStrings(bigB, bigA), String(BigInt(bigB) - BigInt(bigA)));
});

test('multiplySchoolbook matches Karatsuba and preserves profiler metrics', () => {
  const eng = new VrMetaverseHubKaratsubaEngine();
  const a = deterministicDigits(200, 907);
  const b = `-${deterministicDigits(180, 911)}`;

  const kProd = eng.multiplyKaratsuba(a, b);
  const before = eng.getMetrics();
  const sProd = eng.multiplySchoolbook(a, b);
  const after = eng.getMetrics();

  assert.equal(sProd, kProd);
  assert.equal(sProd, String(BigInt(a) * BigInt(b)));
  assert.deepEqual(after, before);
});

test('getMetrics returns a defensive copy', () => {
  const eng = new VrMetaverseHubKaratsubaEngine();
  eng.multiplyKaratsuba(deterministicDigits(80, 17), deterministicDigits(80, 31));
  const m1 = eng.getMetrics();
  const origCalls = m1.karatsubaCalls;
  const origD1 = m1.depthHistogram[1];
  m1.karatsubaCalls = -999;
  m1.depthHistogram[1] = 999;
  m1.callTrace.push({ seq: 0, depth: 0, lenA: 0, lenB: 0, branch: 'x', kind: 'x' });

  const m2 = eng.getMetrics();
  assert.equal(m2.karatsubaCalls, origCalls);
  assert.equal(m2.depthHistogram[1], origD1);
  assert.notEqual(m2.callTrace.length, m1.callTrace.length);
});

test('invalid inputs throw descriptive errors', () => {
  const eng = new VrMetaverseHubKaratsubaEngine();
  assert.throws(() => new VrMetaverseHubKaratsubaEngine({ threshold: 0 }), RangeError);
  assert.throws(() => new VrMetaverseHubKaratsubaEngine({ threshold: 3.5 }), RangeError);
  assert.throws(() => eng.multiplyKaratsuba(123, '456'), TypeError);
  assert.throws(() => eng.addStrings('123', null), TypeError);
  assert.throws(() => eng.subStrings('', '1'), RangeError);
  assert.throws(() => eng.multiplyKaratsuba('12a34', '56'), RangeError);
  assert.throws(() => eng.multiplyKaratsuba('-', '56'), RangeError);
  assert.throws(() => VrMetaverseHubKaratsubaEngine.generateRandomDigits(0), RangeError);
  assert.throws(() => VrMetaverseHubKaratsubaEngine.formatChunks('123', 0), RangeError);
});

test('static helpers generate exact lengths and format signed chunks', () => {
  const r128 = VrMetaverseHubKaratsubaEngine.generateRandomDigits(128);
  assert.match(r128, /^[1-9]\d{127}$/);

  const formatted = VrMetaverseHubKaratsubaEngine.formatChunks('-123456789012345678', 8);
  assert.equal(formatted.sign, '-');
  assert.deepEqual(formatted.chunks, ['12', '34567890', '12345678']);

  assert.equal(VrMetaverseHubKaratsubaEngine.normalizeIntegerString('  -0000  '), '0');
  assert.equal(VrMetaverseHubKaratsubaEngine.normalizeIntegerString('  +0042  '), '42');
});

test('engine source does not use native BigInt APIs or literals', () => {
  const src = readFileSync(join(MODULE_DIR, 'karatsuba-bigint.js'), 'utf8');
  const codeOnly = src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(codeOnly, /\bBigInt\b/);
  assert.doesNotMatch(codeOnly, /\b\d+n\b/);
});

test('HTML wires all element IDs referenced by the module script', () => {
  const html = readFileSync(join(MODULE_DIR, 'karatsuba-bigint.html'), 'utf8');
  const js = readFileSync(join(MODULE_DIR, 'karatsuba-bigint.js'), 'utf8');

  assert.match(html, /href="\.\/karatsuba-bigint\.css"/);
  assert.match(html, /src="\.\/karatsuba-bigint\.js"/);

  const htmlIds = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
  const referencedIds = [...js.matchAll(/getElementById\('([^']+)'\)/g)].map((m) => m[1]);
  assert.ok(referencedIds.length > 0);
  for (const id of referencedIds) {
    assert.ok(htmlIds.has(id), `Missing id="${id}" in karatsuba-bigint.html`);
  }
});

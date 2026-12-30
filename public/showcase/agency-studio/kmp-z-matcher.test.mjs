import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AgencyStudioLinearMatcher,
  buildHighlightSegments,
  computeNaiveComparisons,
} from './kmp-z-matcher.js';

function naiveSearch(text, pattern) {
  const hits = [];
  if (pattern.length === 0 || pattern.length > text.length) return hits;
  for (let i = 0; i <= text.length - pattern.length; i += 1) {
    if (text.slice(i, i + pattern.length) === pattern) {
      hits.push(i);
    }
  }
  return hits;
}

function naiveZArray(str) {
  const n = str.length;
  const z = new Array(n).fill(0);
  for (let i = 1; i < n; i += 1) {
    let k = 0;
    while (i + k < n && str[k] === str[i + k]) {
      k += 1;
    }
    z[i] = k;
  }
  return z;
}

test('computeLps computes exact prefix-suffix tables across classic and edge patterns', () => {
  const matcher = new AgencyStudioLinearMatcher();
  assert.deepEqual(matcher.computeLps('ababaca'), [0, 0, 1, 2, 3, 0, 1]);
  assert.deepEqual(matcher.computeLps('aabaaab'), [0, 1, 0, 1, 2, 2, 3]);
  assert.deepEqual(matcher.computeLps('abcdabca'), [0, 0, 0, 0, 1, 2, 3, 1]);
  assert.deepEqual(matcher.computeLps('ababcababa'), [0, 0, 1, 2, 0, 1, 2, 3, 4, 3]);
  assert.deepEqual(matcher.computeLps('aaaa'), [0, 1, 2, 3]);
  assert.deepEqual(matcher.computeLps('abcdef'), [0, 0, 0, 0, 0, 0]);
  assert.deepEqual(matcher.computeLps('a'), [0]);
  assert.deepEqual(matcher.computeLps(''), []);
});

test('overlapping matches return identical indices in KMP and Z-Algorithm', () => {
  const matcher = new AgencyStudioLinearMatcher();
  const cases = [
    ['ABABAABABA', 'ABA', [0, 2, 5, 7]],
    ['aaaaaaaa', 'aaa', [0, 1, 2, 3, 4, 5]],
    ['abababab', 'abab', [0, 2, 4]],
    ['aaaaa', 'a', [0, 1, 2, 3, 4]],
    ['agency-studio', 'agency-studio', [0]],
    ['GCATCGCAGAGAGTATACAGTACG', 'GCAGAGAG', [5]],
    ['hero-glow::cta-glow::mesh-glow-fx::glow', 'glow', [5, 15, 26, 35]],
  ];

  for (const [text, pattern, expected] of cases) {
    const kmp = matcher.searchKmp(text, pattern);
    const z = matcher.searchZ(text, pattern);
    assert.deepEqual(kmp.matches, expected, `KMP mismatch for "${pattern}" in "${text}"`);
    assert.deepEqual(z.matches, expected, `Z mismatch for "${pattern}" in "${text}"`);
    assert.deepEqual(kmp.matches, z.matches);
    assert.deepEqual(kmp.lps, matcher.computeLps(pattern));
    assert.equal(z.zArray.length, pattern.length + 1 + text.length);
  }
});

test('computeZArray returns exact values and reuses interior Z-box entries', () => {
  const matcher = new AgencyStudioLinearMatcher();
  assert.deepEqual(matcher.computeZArray('aabxaab').z, [0, 1, 0, 0, 3, 1, 0]);
  assert.deepEqual(matcher.computeZArray('aaaaaa').z, [0, 5, 4, 3, 2, 1]);
  assert.deepEqual(matcher.computeZArray('abacababa').z, [0, 0, 1, 0, 3, 0, 3, 0, 1]);
  assert.deepEqual(
    matcher.computeZArray('aabxaabxcaabxaabxay').z,
    naiveZArray('aabxaabxcaabxaabxay'),
  );
  assert.deepEqual(matcher.computeZArray('a').z, [0]);
  assert.deepEqual(matcher.computeZArray('').z, []);
  assert.equal(matcher.computeZArray('').comparisons, 0);

  // Positions 5 and 6 copy Z[1]=1 and Z[2]=0 inside [4,6] with zero extra comparisons.
  assert.equal(matcher.computeZArray('aabxaab').comparisons, 7);

  const trace = matcher.traceZ('aabxaabxcaabxaabxay', 'aabxaabx');
  assert.ok(trace.steps.some((step) => step.action === 'reuse' && step.comparedCount === 0));
  assert.ok(trace.steps.some((step) => step.action === 'extend'));
});

test('no-match inputs return empty match arrays across both algorithms', () => {
  const matcher = new AgencyStudioLinearMatcher();
  const cases = [
    ['abcdef', 'xyz'],
    ['ababac-ababac-ababad', 'ababaX'],
    ['short', 'much-longer-pattern'],
    ['', 'aba'],
  ];

  for (const [text, pattern] of cases) {
    const kmp = matcher.searchKmp(text, pattern);
    const z = matcher.searchZ(text, pattern);
    assert.deepEqual(kmp.matches, []);
    assert.deepEqual(z.matches, []);
    assert.equal(kmp.lps.length, pattern.length);
    assert.equal(z.zArray.length, pattern.length + 1 + text.length);
  }
});

test('empty pattern and non-string guards return safe empty outputs', () => {
  const matcher = new AgencyStudioLinearMatcher();

  assert.deepEqual(matcher.searchKmp('ababa', ''), { matches: [], lps: [], comparisons: 0 });
  assert.deepEqual(matcher.searchZ('ababa', ''), { matches: [], zArray: [], comparisons: 0 });
  assert.deepEqual(matcher.searchKmp('', ''), { matches: [], lps: [], comparisons: 0 });
  assert.deepEqual(matcher.searchZ('', ''), { matches: [], zArray: [], comparisons: 0 });
  assert.deepEqual(matcher.computeLps(null), []);
  assert.deepEqual(matcher.computeLps(42), []);
  assert.deepEqual(matcher.computeZArray(undefined), { z: [], comparisons: 0 });
  assert.deepEqual(matcher.searchKmp(null, 'a'), { matches: [], lps: [], comparisons: 0 });
  assert.deepEqual(matcher.searchZ('abc', 123), { matches: [], zArray: [], comparisons: 0 });
});

test('handles literal $, embedded NUL bytes, and Unicode without sentinel collision', () => {
  const matcher = new AgencyStudioLinearMatcher();
  const cases = [
    ['$100+$100=$200::$100', '$100', [0, 5, 16]],
    ['a\u0000b\u0000a\u0000b\u0000a', 'a\u0000b', [0, 4]],
    ['x\u0000\u0001y\u0000\u0001x\u0000\u0001y', '\u0000\u0001y', [1, 7]],
    ['🚀✨🚀✨🚀', '🚀✨🚀', [0, 3]],
  ];

  for (const [text, pattern, expected] of cases) {
    assert.deepEqual(matcher.searchKmp(text, pattern).matches, expected);
    assert.deepEqual(matcher.searchZ(text, pattern).matches, expected);
  }

  const dollarTrace = matcher.traceZ('$100+$100', '$100');
  assert.notEqual(dollarTrace.sentinelDisplay, '$');
  assert.equal(dollarTrace.combinedLabels[dollarTrace.sentinelIndex], dollarTrace.sentinelDisplay);
});

test('compareAlgorithms, highlight segments, Z-box invariants, and step caps stay consistent', () => {
  const matcher = new AgencyStudioLinearMatcher();
  const text = `${'A'.repeat(34)}B`;
  const pattern = `${'A'.repeat(6)}B`;

  const report = matcher.compareAlgorithms(text, pattern);
  assert.equal(report.parity, true);
  assert.deepEqual(report.matches, [28]);
  assert.ok(report.naive.comparisons > report.kmp.comparisons);
  assert.equal(computeNaiveComparisons(text, pattern, 10).capped, true);

  const overlapReport = matcher.compareAlgorithms('ABABA', 'ABA');
  assert.equal(overlapReport.overlapCount, 1);

  const segs = buildHighlightSegments('ABABA', 3, overlapReport.matches);
  assert.equal(segs.map((s) => s.text).join(''), 'ABABA');
  assert.ok(segs.some((s) => s.isOverlap && s.text === 'A' && s.start === 2));

  const zTrace = matcher.traceZ('aabxaabxcaabxaabxay', 'aabxaabx');
  let prevR = 0;
  for (const box of zTrace.boxes) {
    assert.ok(box.l >= 1 && box.l <= box.r && box.r < zTrace.zArray.length);
    assert.equal(box.length, box.r - box.l + 1);
    assert.ok(box.r > prevR);
    prevR = box.r;
  }

  const capped = matcher.traceKmp('a'.repeat(50), 'aa', 5);
  assert.equal(capped.steps.length, 5);
  assert.equal(capped.truncated, true);
  assert.equal(capped.matches.length, 49);
});

test('differential parity between KMP, Z-Algorithm, and naive oracle across 300 deterministic cases', () => {
  const matcher = new AgencyStudioLinearMatcher();
  let seed = 0x20267895;
  const nextRand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed;
  };
  const alphabets = [
    ['a', 'b'],
    ['a', 'b', 'c'],
    ['a', 'b', '$', '\u0000', ' '],
  ];

  for (let trial = 0; trial < 300; trial += 1) {
    const alphabet = alphabets[trial % alphabets.length];
    const tLen = nextRand() % 42;
    const pLen = (nextRand() % 9) + 1;
    let text = '';
    let pattern = '';
    for (let i = 0; i < tLen; i += 1) text += alphabet[nextRand() % alphabet.length];
    for (let i = 0; i < pLen; i += 1) pattern += alphabet[nextRand() % alphabet.length];

    const expected = naiveSearch(text, pattern);
    const kmp = matcher.searchKmp(text, pattern);
    const z = matcher.searchZ(text, pattern);
    assert.deepEqual(kmp.matches, expected, `KMP failed on trial ${trial}`);
    assert.deepEqual(z.matches, expected, `Z failed on trial ${trial}`);
    assert.deepEqual(matcher.computeZArray(text).z, naiveZArray(text), `Z array failed on trial ${trial}`);
    assert.ok(kmp.comparisons <= 2 * text.length);
    assert.ok(z.comparisons <= 2 * (text.length + pattern.length));
  }
});

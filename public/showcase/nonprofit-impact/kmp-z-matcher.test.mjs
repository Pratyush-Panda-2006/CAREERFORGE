import test from 'node:test';
import assert from 'node:assert/strict';
import { NonprofitImpactLinearMatcher } from './kmp-z-matcher.js';

const naiveSearch = (text, pattern) => {
  if (!pattern) return [];
  const matches = [];
  for (let i = 0; i <= text.length - pattern.length; i += 1) {
    if (text.slice(i, i + pattern.length) === pattern) {
      matches.push(i);
    }
  }
  return matches;
};

const naiveZArray = (str) => {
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
};

test('overlapping matches and exact KMP vs Z parity', () => {
  const matcher = new NonprofitImpactLinearMatcher();

  const cases = [
    { text: 'ababaababa', pattern: 'aba', expected: [0, 2, 5, 7] },
    { text: 'aaaaaa', pattern: 'aa', expected: [0, 1, 2, 3, 4] },
    { text: 'aaaaaa', pattern: 'aaa', expected: [0, 1, 2, 3] },
    { text: 'banana', pattern: 'ana', expected: [1, 3] },
    { text: 'CANOPY_ABABAABABA_SEED_ABA_RESTORE', pattern: 'ABA', expected: [7, 9, 12, 14, 23] },
    { text: 'WELL-04: CLEAN_WATER | WELL-05: CLEAN_WATER_PUMP', pattern: 'CLEAN_WATER', expected: [9, 32] },
    { text: 'CGCGATCGCGATGCGATCGCG', pattern: 'GCGAT', expected: [1, 7, 12] },
  ];

  for (const { text, pattern, expected } of cases) {
    const kmp = matcher.searchKmp(text, pattern);
    const z = matcher.searchZ(text, pattern);

    assert.deepEqual(kmp.matches, expected, `KMP mismatch for "${pattern}" in "${text}"`);
    assert.deepEqual(z.matches, expected, `Z mismatch for "${pattern}" in "${text}"`);
    assert.deepEqual(z.matches, kmp.matches);
    assert.equal(kmp.lps.length, pattern.length);
    assert.equal(z.zArray.length, pattern.length + 1 + text.length);
    assert.equal(kmp.comparisons, kmp.lpsComparisons + kmp.scanComparisons);
  }
});

test('computeLps produces exact prefix-suffix table values', () => {
  const matcher = new NonprofitImpactLinearMatcher();

  assert.deepEqual(matcher.computeLps(''), []);
  assert.deepEqual(matcher.computeLps('a'), [0]);
  assert.deepEqual(matcher.computeLps('abcd'), [0, 0, 0, 0]);
  assert.deepEqual(matcher.computeLps('aaaa'), [0, 1, 2, 3]);
  assert.deepEqual(matcher.computeLps('aabaaac'), [0, 1, 0, 1, 2, 2, 0]);
  assert.deepEqual(matcher.computeLps('abcdabca'), [0, 0, 0, 0, 1, 2, 3, 1]);
  assert.deepEqual(matcher.computeLps('ababcabab'), [0, 0, 1, 2, 0, 1, 2, 3, 4]);
});

test('computeZArray produces exact Z-values and Gusfield zero-redundant comparison counts', () => {
  const matcher = new NonprofitImpactLinearMatcher();

  assert.deepEqual(matcher.computeZArray(''), { z: [], comparisons: 0 });
  assert.deepEqual(matcher.computeZArray('a'), { z: [0], comparisons: 0 });

  // Strict interior reuse (Z[mirror] < R - i + 1): positions 5 and 6 do 0 comparisons.
  const strict = matcher.computeZArray('aabxaab');
  assert.deepEqual(strict.z, [0, 1, 0, 0, 3, 1, 0]);
  assert.equal(strict.comparisons, 7);

  // Boundary-capped reuse (Z[mirror] > R - i + 1): positions 2..4 do 0 comparisons.
  const capped = matcher.computeZArray('aaaaa');
  assert.deepEqual(capped.z, [0, 4, 3, 2, 1]);
  assert.equal(capped.comparisons, 4);

  // Boundary-extend case (Z[mirror] === R - i + 1): i=4 extends past R=4 to R=6.
  const extended = matcher.computeZArray('aabaaab');
  assert.deepEqual(extended.z, [0, 1, 0, 2, 3, 1, 0]);
  assert.deepEqual(extended.z, naiveZArray('aabaaab'));

  assert.deepEqual(matcher.computeZArray('aaabaab').z, [0, 2, 1, 0, 2, 1, 0]);
  assert.deepEqual(matcher.computeZArray('abacababa').z, naiveZArray('abacababa'));
});

test('no-match and boundary inputs return empty matches safely', () => {
  const matcher = new NonprofitImpactLinearMatcher();

  const cases = [
    ['SOLAR-MICROGRID-FIELD-AUDIT-2026', 'MANGROVE'],
    ['abcdef', 'xyz'],
    ['abc', 'abcdef'],
    ['', 'seed'],
    ['reforestation', ''],
    ['', ''],
    ['TerraInitia', 'terrainitia'],
  ];

  for (const [text, pattern] of cases) {
    const kmp = matcher.searchKmp(text, pattern);
    const z = matcher.searchZ(text, pattern);

    assert.deepEqual(kmp.matches, []);
    assert.deepEqual(z.matches, []);
    assert.deepEqual(z.matches, kmp.matches);
    assert.equal(kmp.comparisons, kmp.lpsComparisons + kmp.scanComparisons);
  }

  // Pattern longer than text still populates LPS and skips text scan.
  const longer = matcher.searchKmp('abc', 'abab');
  assert.deepEqual(longer.lps, [0, 0, 1, 2]);
  assert.equal(longer.scanComparisons, 0);

  // Non-string inputs fail safe to empty outputs.
  assert.deepEqual(matcher.computeLps(null), []);
  assert.deepEqual(matcher.computeZArray(undefined), { z: [], comparisons: 0 });
  assert.deepEqual(matcher.searchKmp(null, 'abc').matches, []);
  assert.deepEqual(matcher.searchZ('abc', null).matches, []);
});

test('parity holds for exact full match, sentinel collisions, Unicode, and randomized fuzz cases', () => {
  const matcher = new NonprofitImpactLinearMatcher();

  const edgeCases = [
    ['exact-grant', 'exact-grant'],
    ['GRANT$A$B$AB$A$B$FUND', 'A$B'],
    ['a\u0000b\u0000a', 'a\u0000b'],
    ['\u0000\u0000\u0000', '\u0000\u0000'],
    ['\u0000\u0001\u0002\u0000\u0001\u0002', '\u0000\u0001'],
    ['🌱\u0000🌱a🌱\u0000🌱', '🌱\u0000🌱'],
    ['américo_américo_forest', 'américo'],
    ['line1\nseed\tline2\nseed', 'seed'],
  ];

  for (const [text, pattern] of edgeCases) {
    const expected = naiveSearch(text, pattern);
    const kmp = matcher.searchKmp(text, pattern);
    const z = matcher.searchZ(text, pattern);

    assert.deepEqual(kmp.matches, expected, `KMP edge mismatch for ${JSON.stringify(pattern)}`);
    assert.deepEqual(z.matches, expected, `Z edge mismatch for ${JSON.stringify(pattern)}`);
    assert.deepEqual(z.matches, kmp.matches);
  }

  let seed = 79602026;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed;
  };
  const alphabet = 'abc';

  for (let t = 0; t < 200; t += 1) {
    const textLen = nextRand() % 48;
    const patLen = 1 + (nextRand() % 10);
    let text = '';
    let pattern = '';
    for (let i = 0; i < textLen; i += 1) text += alphabet[nextRand() % alphabet.length];
    for (let i = 0; i < patLen; i += 1) pattern += alphabet[nextRand() % alphabet.length];

    const expected = naiveSearch(text, pattern);
    const kmp = matcher.searchKmp(text, pattern);
    const z = matcher.searchZ(text, pattern);

    assert.deepEqual(kmp.matches, expected);
    assert.deepEqual(z.matches, expected);
    assert.deepEqual(z.matches, kmp.matches);
    assert.deepEqual(matcher.computeZArray(text).z, naiveZArray(text));
    assert.ok(kmp.comparisons <= 2 * (text.length + pattern.length));
    assert.ok(z.comparisons <= 2 * (text.length + pattern.length + 1));
  }
});

test('linear O(n + m) comparison bounds outperform quadratic naive worst-case and trace maintains parity', () => {
  const matcher = new NonprofitImpactLinearMatcher();
  const text = `${'A'.repeat(500)}B`;
  const pattern = `${'A'.repeat(50)}B`;

  const kmp = matcher.searchKmp(text, pattern);
  const z = matcher.searchZ(text, pattern);
  const naiveWorst = (text.length - pattern.length + 1) * pattern.length;

  assert.deepEqual(kmp.matches, [450]);
  assert.deepEqual(z.matches, [450]);
  assert.ok(kmp.comparisons <= 2 * (text.length + pattern.length));
  assert.ok(z.comparisons <= 2 * (text.length + pattern.length + 1));
  assert.ok(kmp.comparisons < naiveWorst / 10);
  assert.ok(z.comparisons < naiveWorst / 10);

  const sampleText = 'CANOPY_ABABAABABA_SEED_ABA_RESTORE';
  const samplePattern = 'ABA';
  const baseKmp = matcher.searchKmp(sampleText, samplePattern);
  const baseZ = matcher.searchZ(sampleText, samplePattern);
  const traceKmp = matcher.traceKmp(sampleText, samplePattern);
  const traceZ = matcher.traceZ(sampleText, samplePattern);

  assert.deepEqual(traceKmp.matches, baseKmp.matches);
  assert.deepEqual(traceKmp.lps, baseKmp.lps);
  assert.equal(traceKmp.comparisons, baseKmp.comparisons);
  assert.equal(traceKmp.lpsComparisons + traceKmp.scanComparisons, traceKmp.comparisons);
  assert.equal(traceKmp.stepsTruncated, false);
  assert.ok(traceKmp.steps.length > 0);

  assert.deepEqual(traceZ.matches, baseZ.matches);
  assert.deepEqual(traceZ.zArray, baseZ.zArray);
  assert.equal(traceZ.comparisons, baseZ.comparisons);
  assert.equal(traceZ.sentinelIndex, samplePattern.length);
  assert.equal(traceZ.stepsTruncated, false);
  assert.ok(traceZ.reuseSkips > 0);
  assert.ok(traceZ.steps.length > 0);
  assert.ok(
    traceZ.zBoxes.every(
      (b) => b.l >= 1 && b.r >= b.l && b.r < traceZ.combinedLength && b.length === b.r - b.l + 1,
    ),
  );

  // Truncation cap preserves exact matches, arrays, and comparison totals.
  const cappedKmp = matcher.traceKmp(sampleText, samplePattern, 3);
  const cappedZ = matcher.traceZ(sampleText, samplePattern, 3);
  assert.equal(cappedKmp.steps.length, 3);
  assert.equal(cappedKmp.stepsTruncated, true);
  assert.deepEqual(cappedKmp.matches, baseKmp.matches);
  assert.equal(cappedKmp.comparisons, baseKmp.comparisons);

  assert.equal(cappedZ.steps.length, 3);
  assert.equal(cappedZ.stepsTruncated, true);
  assert.deepEqual(cappedZ.matches, baseZ.matches);
  assert.equal(cappedZ.comparisons, baseZ.comparisons);
});

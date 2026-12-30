import test from 'node:test';
import assert from 'node:assert/strict';
import { PodcastAudioStreamLinearMatcher } from './kmp-z-matcher.js';

function naiveSearch(text, pattern) {
  if (!pattern) return [];
  const hits = [];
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

test('overlapping matches and KMP vs Z parity', () => {
  const matcher = new PodcastAudioStreamLinearMatcher();

  const cases = [
    ['ababaababa', 'aba', [0, 2, 5, 7]],
    ['aaaaaa', 'aaa', [0, 1, 2, 3]],
    ['abababab', 'abab', [0, 2, 4]],
    ['mississippi', 'issi', [1, 4]],
    ['ep04-cue-aba-cue-ababa-cue-aba', 'aba', [9, 17, 19, 27]],
    ['intro-pod-pod-podcast-pod', 'pod', [6, 10, 14, 22]],
  ];

  for (const [text, pattern, expected] of cases) {
    const kmp = matcher.searchKmp(text, pattern);
    const z = matcher.searchZ(text, pattern);
    assert.deepEqual(kmp.matches, expected, `KMP mismatch for (${text}, ${pattern})`);
    assert.deepEqual(z.matches, kmp.matches, `Z parity mismatch for (${text}, ${pattern})`);
    assert.equal(kmp.lps.length, pattern.length);
    assert.equal(z.zArray.length, pattern.length + 1 + text.length);
  }
});

test('computeLps exact prefix-function values', () => {
  const matcher = new PodcastAudioStreamLinearMatcher();

  assert.deepEqual(matcher.computeLps('aabaaac'), [0, 1, 0, 1, 2, 2, 0]);
  assert.deepEqual(matcher.computeLps('ababaca'), [0, 0, 1, 2, 3, 0, 1]);
  assert.deepEqual(matcher.computeLps('abcdabca'), [0, 0, 0, 0, 1, 2, 3, 1]);
  assert.deepEqual(matcher.computeLps('ababcabab'), [0, 0, 1, 2, 0, 1, 2, 3, 4]);
  assert.deepEqual(matcher.computeLps('aaaa'), [0, 1, 2, 3]);
  assert.deepEqual(matcher.computeLps('abcd'), [0, 0, 0, 0]);
  assert.deepEqual(matcher.computeLps('a'), [0]);
  assert.deepEqual(matcher.computeLps(''), []);
});

test('computeZArray exact values and Z-box reuse optimization', () => {
  const matcher = new PodcastAudioStreamLinearMatcher();

  assert.deepEqual(matcher.computeZArray('aabxaab').z, [0, 1, 0, 0, 3, 1, 0]);
  assert.deepEqual(matcher.computeZArray('aaaaaa').z, [0, 5, 4, 3, 2, 1]);
  assert.deepEqual(matcher.computeZArray('aaabaab').z, [0, 2, 1, 0, 2, 1, 0]);
  assert.deepEqual(matcher.computeZArray('abacababa').z, [0, 0, 1, 0, 3, 0, 3, 0, 1]);
  assert.deepEqual(matcher.computeZArray('a').z, [0]);
  assert.deepEqual(matcher.computeZArray('').z, []);
  assert.equal(matcher.computeZArray('').comparisons, 0);

  // Strictly-interior positions 5 and 6 reuse Z[1]=1 and Z[2]=0 with 0 extra comparisons.
  assert.equal(matcher.computeZArray('aabxaab').comparisons, 7);
  // At i=1, Z[1]=5 hits end of string; i=2..5 finish from the active Z-box with 0 extra comparisons.
  assert.equal(matcher.computeZArray('aaaaaa').comparisons, 5);
});

test('no-match inputs return empty match arrays', () => {
  const matcher = new PodcastAudioStreamLinearMatcher();
  const cases = [
    ['abcdef', 'xyz'],
    ['audio-stream-wav-pcm', 'flac'],
    ['ababac', 'ababad'],
    ['short', 'longer-pattern'],
    ['CaseSensitive', 'casesensitive'],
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

test('empty pattern and non-string guards return empty results', () => {
  const matcher = new PodcastAudioStreamLinearMatcher();

  assert.deepEqual(matcher.searchKmp('ababa', ''), { matches: [], lps: [], comparisons: 0 });
  assert.deepEqual(matcher.searchZ('ababa', ''), { matches: [], zArray: [], comparisons: 0 });
  assert.deepEqual(matcher.searchKmp('', ''), { matches: [], lps: [], comparisons: 0 });
  assert.deepEqual(matcher.searchZ('', ''), { matches: [], zArray: [], comparisons: 0 });
  assert.deepEqual(matcher.computeLps(null), []);
  assert.deepEqual(matcher.computeZArray(undefined), { z: [], comparisons: 0 });
  assert.deepEqual(matcher.searchKmp(null, 'a'), { matches: [], lps: [], comparisons: 0 });
  assert.deepEqual(matcher.searchZ('abc', 123), { matches: [], zArray: [], comparisons: 0 });
});

test('handles embedded NUL bytes and full BMP alphabet without sentinel collision', () => {
  const matcher = new PodcastAudioStreamLinearMatcher();
  const nulText = 'a\u0000b\u0000a\u0000b\u0000a';
  const nulPattern = 'a\u0000b';
  assert.deepEqual(matcher.searchKmp(nulText, nulPattern).matches, [0, 4]);
  assert.deepEqual(matcher.searchZ(nulText, nulPattern).matches, [0, 4]);

  const mixedText = 'x\u0000\u0001y\u0000\u0001x\u0000\u0001y';
  const mixedPat = '\u0000\u0001y';
  assert.deepEqual(matcher.searchKmp(mixedText, mixedPat).matches, [1, 7]);
  assert.deepEqual(matcher.searchZ(mixedText, mixedPat).matches, [1, 7]);

  // Exercise the Symbol sentinel fallback when every non-surrogate BMP char appears.
  const chars = [];
  for (let code = 0; code <= 0xffff; code += 1) {
    if (code >= 0xd800 && code <= 0xdfff) continue;
    chars.push(String.fromCharCode(code));
  }
  const allBmp = chars.join('');
  const pat = 'AB';
  assert.deepEqual(matcher.searchZ(allBmp, pat).matches, matcher.searchKmp(allBmp, pat).matches);
  assert.deepEqual(matcher.searchZ(allBmp, pat).matches, [65]);
});

test('trace invariants, Z-box bounds, truncation, and compare summary', () => {
  const matcher = new PodcastAudioStreamLinearMatcher();
  const text = 'aabxaabxcaabxaabxay';
  const pattern = 'aabxaab';

  const comparison = matcher.compare(text, pattern);
  const kmp = matcher.searchKmp(text, pattern);
  const z = matcher.searchZ(text, pattern);

  assert.equal(comparison.parity, true);
  assert.deepEqual(comparison.matches, [0, 9]);
  assert.deepEqual(comparison.kmp.matches, kmp.matches);
  assert.deepEqual(comparison.z.matches, z.matches);
  assert.deepEqual(comparison.kmp.lps, kmp.lps);
  assert.deepEqual(comparison.z.zArray, z.zArray);
  assert.equal(comparison.kmp.searchComparisons, kmp.comparisons);
  assert.equal(comparison.z.comparisons, z.comparisons);
  assert.equal(comparison.naiveWorstCase, (text.length - pattern.length + 1) * pattern.length);
  assert.ok(comparison.z.reusedPositions > 0);
  assert.ok(kmp.comparisons > 0 && kmp.comparisons <= 2 * text.length);
  assert.ok(z.comparisons > 0 && z.comparisons <= 2 * (text.length + pattern.length));

  for (const box of comparison.z.boxes) {
    assert.ok(box.l >= 1 && box.l <= box.r && box.r < comparison.z.zArray.length);
    assert.equal(box.length, box.r - box.l + 1);
  }

  const cappedKmp = matcher.traceKmp('a'.repeat(50), 'aa', 5);
  assert.equal(cappedKmp.steps.length, 5);
  assert.equal(cappedKmp.truncated, true);
  assert.equal(cappedKmp.matches.length, 49);

  const cappedZ = matcher.traceZ('a'.repeat(50), 'aa', 5);
  assert.equal(cappedZ.steps.length, 5);
  assert.equal(cappedZ.truncated, true);
  assert.equal(cappedZ.matches.length, 49);

  const overlapSummary = matcher.compare('ababaababa', 'aba');
  assert.equal(overlapSummary.overlapCount, 2);
});

test('large input stays within linear O(n + m) comparison bounds', () => {
  const matcher = new PodcastAudioStreamLinearMatcher();
  const text = 'a'.repeat(20000);
  const pattern = 'a'.repeat(500);
  const kmp = matcher.searchKmp(text, pattern);
  const z = matcher.searchZ(text, pattern);

  assert.equal(kmp.matches.length, 19501);
  assert.deepEqual(z.matches, kmp.matches);
  assert.ok(kmp.comparisons <= 2 * text.length);
  assert.ok(z.comparisons <= 2 * (text.length + pattern.length));
});

test('differential parity check against naive implementations across 250 deterministic cases', () => {
  const matcher = new PodcastAudioStreamLinearMatcher();
  let seed = 0x51f15e;
  const nextRand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed;
  };
  const alphabets = [['a'], ['a', 'b'], ['a', 'b', 'c'], ['a', 'b', 'c', 'd', 'x']];

  for (let trial = 0; trial < 250; trial += 1) {
    const alphabet = alphabets[trial % alphabets.length];
    const tLen = nextRand() % 36;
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

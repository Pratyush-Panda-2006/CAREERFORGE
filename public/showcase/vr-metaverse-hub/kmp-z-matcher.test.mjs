import test from 'node:test';
import assert from 'node:assert/strict';
import { VrMetaverseHubLinearMatcher } from './kmp-z-matcher.js';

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

test('overlapping matches and KMP vs Z parity', () => {
  const matcher = new VrMetaverseHubLinearMatcher();

  const cases = [
    { text: 'ababaababa', pattern: 'aba', expected: [0, 2, 5, 7] },
    { text: 'aaaaaa', pattern: 'aa', expected: [0, 1, 2, 3, 4] },
    { text: 'ababababa', pattern: 'aba', expected: [0, 2, 4, 6] },
    { text: 'banana', pattern: 'ana', expected: [1, 3] },
    { text: 'XR_NODE_ABABAABABA_PORTAL_ABA', pattern: 'ABA', expected: [8, 10, 13, 15, 26] },
  ];

  for (const { text, pattern, expected } of cases) {
    const kmp = matcher.searchKmp(text, pattern);
    const z = matcher.searchZ(text, pattern);
    assert.deepEqual(kmp.matches, expected, `KMP mismatch for "${pattern}" in "${text}"`);
    assert.deepEqual(z.matches, expected, `Z mismatch for "${pattern}" in "${text}"`);
    assert.deepEqual(z.matches, kmp.matches);
  }
});

test('computeLps exact prefix-suffix table values', () => {
  const matcher = new VrMetaverseHubLinearMatcher();
  assert.deepEqual(matcher.computeLps(''), []);
  assert.deepEqual(matcher.computeLps('a'), [0]);
  assert.deepEqual(matcher.computeLps('abcd'), [0, 0, 0, 0]);
  assert.deepEqual(matcher.computeLps('aaaa'), [0, 1, 2, 3]);
  assert.deepEqual(matcher.computeLps('aabaaac'), [0, 1, 0, 1, 2, 2, 0]);
  assert.deepEqual(matcher.computeLps('abcdabca'), [0, 0, 0, 0, 1, 2, 3, 1]);
  assert.deepEqual(matcher.computeLps('ababcabab'), [0, 0, 1, 2, 0, 1, 2, 3, 4]);
});

test('computeZArray exact Z-values and comparison counts', () => {
  const matcher = new VrMetaverseHubLinearMatcher();
  assert.deepEqual(matcher.computeZArray(''), { z: [], comparisons: 0 });
  assert.deepEqual(matcher.computeZArray('a'), { z: [0], comparisons: 0 });
  assert.deepEqual(matcher.computeZArray('aabxaab').z, [0, 1, 0, 0, 3, 1, 0]);
  assert.deepEqual(matcher.computeZArray('aaaaa').z, [0, 4, 3, 2, 1]);
  assert.deepEqual(matcher.computeZArray('aaabaab').z, [0, 2, 1, 0, 2, 1, 0]);
  assert.deepEqual(matcher.computeZArray('abacababa').z, [0, 0, 1, 0, 3, 0, 3, 0, 1]);
  assert.deepEqual(matcher.computeZArray('abacababa').z, naiveZArray('abacababa'));
  assert.ok(matcher.computeZArray('aabxaab').comparisons > 0);
});

test('no-match and boundary inputs return empty match arrays', () => {
  const matcher = new VrMetaverseHubLinearMatcher();
  const cases = [
    ['abcdef', 'xyz'],
    ['abc', 'abcdef'],
    ['', 'abc'],
    ['abcdef', ''],
    ['', ''],
    ['CaseSensitive', 'casesensitive'],
  ];

  for (const [text, pattern] of cases) {
    const kmp = matcher.searchKmp(text, pattern);
    const z = matcher.searchZ(text, pattern);
    assert.deepEqual(kmp.matches, []);
    assert.deepEqual(z.matches, []);
    assert.deepEqual(z.matches, kmp.matches);
  }
});

test('parity holds for exact full match, sentinel characters, and randomized fuzz cases', () => {
  const matcher = new VrMetaverseHubLinearMatcher();

  const edgeCases = [
    ['exact', 'exact'],
    ['a\u0000b\u0000a', 'a\u0000b'],
    ['\u0000\u0000\u0000', '\u0000\u0000'],
    ['🚀\u0000🚀a🚀\u0000🚀', '🚀\u0000🚀'],
    ['café_café_vr', 'café'],
  ];

  for (const [text, pattern] of edgeCases) {
    const expected = naiveSearch(text, pattern);
    assert.deepEqual(matcher.searchKmp(text, pattern).matches, expected);
    assert.deepEqual(matcher.searchZ(text, pattern).matches, expected);
  }

  let seed = 421337;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed;
  };
  const alphabet = 'abc';

  for (let t = 0; t < 100; t += 1) {
    const textLen = nextRand() % 40;
    const patLen = 1 + (nextRand() % 8);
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
  }
});

test('linear O(n + m) comparison bounds and trace parity', () => {
  const matcher = new VrMetaverseHubLinearMatcher();
  const text = `${'a'.repeat(500)}b`;
  const pattern = `${'a'.repeat(50)}b`;

  const kmp = matcher.searchKmp(text, pattern);
  const z = matcher.searchZ(text, pattern);
  const naiveWorst = (text.length - pattern.length + 1) * pattern.length;

  assert.deepEqual(kmp.matches, [450]);
  assert.deepEqual(z.matches, [450]);
  assert.ok(kmp.comparisons <= 2 * (text.length + pattern.length));
  assert.ok(z.comparisons <= 2 * (text.length + pattern.length + 1));
  assert.ok(kmp.comparisons < naiveWorst / 10);
  assert.ok(z.comparisons < naiveWorst / 10);

  const traceKmp = matcher.traceKmp('ababaababa', 'aba');
  const traceZ = matcher.traceZ('ababaababa', 'aba');
  const baseKmp = matcher.searchKmp('ababaababa', 'aba');
  const baseZ = matcher.searchZ('ababaababa', 'aba');

  assert.deepEqual(traceKmp.matches, baseKmp.matches);
  assert.deepEqual(traceKmp.lps, baseKmp.lps);
  assert.equal(traceKmp.comparisons, baseKmp.comparisons);
  assert.equal(traceKmp.lpsComparisons + traceKmp.scanComparisons, traceKmp.comparisons);
  assert.ok(traceKmp.steps.length > 0);

  assert.deepEqual(traceZ.matches, baseZ.matches);
  assert.deepEqual(traceZ.zArray, baseZ.zArray);
  assert.equal(traceZ.comparisons, baseZ.comparisons);
  assert.ok(traceZ.steps.length > 0);
  assert.ok(traceZ.zBoxes.every((b) => b.l >= 1 && b.r >= b.l && b.length === b.r - b.l + 1));
});

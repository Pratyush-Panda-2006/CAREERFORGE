import test from 'node:test';
import assert from 'node:assert/strict';
import { DefiYieldMatrixLinearMatcher } from './kmp-z-matcher.js';

function bruteForceMatches(text, pattern) {
  if (!pattern.length) return [];
  const hits = [];
  for (let i = 0; i <= text.length - pattern.length; i += 1) {
    if (text.slice(i, i + pattern.length) === pattern) {
      hits.push(i);
    }
  }
  return hits;
}

function bruteForceLps(pattern) {
  const lps = new Array(pattern.length).fill(0);
  for (let i = 1; i < pattern.length; i += 1) {
    for (let len = i; len > 0; len -= 1) {
      if (pattern.slice(0, len) === pattern.slice(i - len + 1, i + 1)) {
        lps[i] = len;
        break;
      }
    }
  }
  return lps;
}

function bruteForceZ(str) {
  const z = new Array(str.length).fill(0);
  for (let i = 1; i < str.length; i += 1) {
    let k = 0;
    while (i + k < str.length && str[k] === str[i + k]) {
      k += 1;
    }
    z[i] = k;
  }
  return z;
}

function createRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

test('computeLps produces exact LPS prefix-suffix values for canonical and edge patterns', () => {
  const matcher = new DefiYieldMatrixLinearMatcher();
  assert.deepEqual(matcher.computeLps(''), []);
  assert.deepEqual(matcher.computeLps('A'), [0]);
  assert.deepEqual(matcher.computeLps('AAAA'), [0, 1, 2, 3]);
  assert.deepEqual(matcher.computeLps('ABCDE'), [0, 0, 0, 0, 0]);
  assert.deepEqual(matcher.computeLps('aabaaac'), [0, 1, 0, 1, 2, 2, 0]);
  assert.deepEqual(matcher.computeLps('AABAACAABAA'), [0, 1, 0, 1, 2, 0, 1, 2, 3, 4, 5]);
  assert.deepEqual(matcher.computeLps('ababaca'), [0, 0, 1, 2, 3, 0, 1]);
  assert.deepEqual(matcher.computeLps('APYYAPY'), [0, 0, 0, 0, 1, 2, 3]);
});

test('computeZArray produces exact Z-box lengths for canonical and edge strings', () => {
  const matcher = new DefiYieldMatrixLinearMatcher();
  assert.deepEqual(matcher.computeZArray(''), []);
  assert.deepEqual(matcher.computeZArray('x'), [0]);
  assert.deepEqual(matcher.computeZArray('aaaaaa'), [0, 5, 4, 3, 2, 1]);
  assert.deepEqual(matcher.computeZArray('aabxaab'), [0, 1, 0, 0, 3, 1, 0]);
  assert.deepEqual(matcher.computeZArray('aabcaabxaaaz'), [0, 1, 0, 0, 3, 1, 0, 0, 2, 2, 1, 0]);
  assert.deepEqual(matcher.computeZArray('ababa$ababa'), [0, 0, 3, 0, 1, 0, 5, 0, 3, 0, 1]);
});

test('overlapping matches are detected identically by KMP and Z-Algorithm', () => {
  const matcher = new DefiYieldMatrixLinearMatcher();
  const cases = [
    { text: 'AAAA', pattern: 'AA', expected: [0, 1, 2] },
    { text: 'AAAAAA', pattern: 'AAA', expected: [0, 1, 2, 3] },
    { text: 'ababaababa', pattern: 'aba', expected: [0, 2, 5, 7] },
    { text: 'APYYAPYYAPXYAPYYAPY', pattern: 'APYYAPY', expected: [0, 12] },
    { text: 'ababababa', pattern: 'ababa', expected: [0, 2, 4] },
  ];

  for (const { text, pattern, expected } of cases) {
    const kmp = matcher.searchKmp(text, pattern);
    const z = matcher.searchZ(text, pattern);
    assert.deepEqual(kmp.matches, expected, `KMP mismatch on ${text} / ${pattern}`);
    assert.deepEqual(z.matches, expected, `Z mismatch on ${text} / ${pattern}`);
    assert.deepEqual(kmp.matches, z.matches);
    assert.ok(kmp.comparisons > 0);
    assert.ok(z.comparisons > 0);
    assert.equal(kmp.comparisons, kmp.lpsComparisons + kmp.searchComparisons);
  }
});

test('no-match, empty, and pattern-longer-than-text inputs return empty match arrays', () => {
  const matcher = new DefiYieldMatrixLinearMatcher();
  const emptyCases = [
    ['abcdef', 'xyz'],
    ['USDC-WETH-WBTC-ARB', 'SOLV'],
    ['', 'abc'],
    ['abc', ''],
    ['', ''],
    ['short', 'longerpattern'],
    ['CaseSensitive', 'casesensitive'],
  ];

  for (const [text, pattern] of emptyCases) {
    const cmp = matcher.compareAlgorithms(text, pattern);
    assert.deepEqual(cmp.kmp.matches, []);
    assert.deepEqual(cmp.z.matches, []);
    assert.equal(cmp.parity, true);
  }
});

test('searchZ remains collision-safe when inputs contain sentinel characters', () => {
  const matcher = new DefiYieldMatrixLinearMatcher();
  const trickyCases = [
    { text: 'ETH$USD$ETH$ETH$', pattern: '$ETH$' },
    { text: 'a$b#c|d\u0000e$b#c|d\u0000f', pattern: '$b#c|d\u0000' },
    { text: '\u0000\u0000\u0000\u0000', pattern: '\u0000\u0000' },
    { text: '$$$$$###|||', pattern: '$$' },
    { text: 'ETH$USD', pattern: 'H$U' },
  ];

  for (const { text, pattern } of trickyCases) {
    const expected = bruteForceMatches(text, pattern);
    const kmp = matcher.searchKmp(text, pattern);
    const z = matcher.searchZ(text, pattern);
    assert.deepEqual(kmp.matches, expected);
    assert.deepEqual(z.matches, expected);
    assert.deepEqual(z.zArray, bruteForceZ(z.combined));
  }
});

test('Z-boxes record valid non-empty intervals and reuse avoids redundant comparisons', () => {
  const matcher = new DefiYieldMatrixLinearMatcher();
  const zRes = matcher.searchZ('ababaababa', 'aba');
  assert.ok(zRes.zBoxes.length > 0);
  for (const box of zRes.zBoxes) {
    assert.ok(box.left > 0);
    assert.ok(box.right >= box.left);
    assert.equal(box.length, box.right - box.left + 1);
    assert.equal(zRes.zArray[box.origin], box.length);
  }
  assert.ok(zRes.reusedPositions > 0);
  const kmpRes = matcher.searchKmp('ababaababa', 'aba');
  assert.ok(kmpRes.steps.length > 0);
  assert.ok(zRes.steps.length > 0);
});

test('randomized parity against brute-force oracles for LPS, Z-array, KMP, and Z search', () => {
  const matcher = new DefiYieldMatrixLinearMatcher();
  const rng = createRng(80102026);
  const alphabet = ['a', 'b', 'c', '$', '\u0000'];

  const randStr = (maxLen) => {
    const len = Math.floor(rng() * (maxLen + 1));
    let out = '';
    for (let i = 0; i < len; i += 1) {
      out += alphabet[Math.floor(rng() * alphabet.length)];
    }
    return out;
  };

  for (let trial = 0; trial < 200; trial += 1) {
    const text = randStr(30);
    const pattern = randStr(10);

    assert.deepEqual(matcher.computeLps(pattern), bruteForceLps(pattern));
    assert.deepEqual(matcher.computeZArray(text), bruteForceZ(text));

    const expected = bruteForceMatches(text, pattern);
    const cmp = matcher.compareAlgorithms(text, pattern, { trace: trial < 25 });
    assert.deepEqual(cmp.kmp.matches, expected);
    assert.deepEqual(cmp.z.matches, expected);
    assert.equal(cmp.parity, true);

    if (pattern.length > 0) {
      assert.ok(cmp.kmp.comparisons <= 2 * pattern.length + 2 * text.length);
      assert.ok(cmp.z.comparisons <= 2 * (pattern.length + 1 + text.length));
    }
  }
});

test('linear-time comparison bound holds on large worst-case naive input', () => {
  const matcher = new DefiYieldMatrixLinearMatcher();
  const text = `${'A'.repeat(4000)}B`;
  const pattern = `${'A'.repeat(1000)}B`;
  const cmp = matcher.compareAlgorithms(text, pattern, { trace: false });

  assert.deepEqual(cmp.kmp.matches, [3000]);
  assert.deepEqual(cmp.z.matches, [3000]);
  assert.equal(cmp.parity, true);
  assert.ok(cmp.kmp.comparisons <= 2 * (text.length + pattern.length));
  assert.ok(cmp.z.comparisons <= 2 * (text.length + pattern.length + 1));
  assert.ok(cmp.kmp.comparisons < cmp.naiveMaxComparisons / 100);
  assert.ok(cmp.z.comparisons < cmp.naiveMaxComparisons / 100);
});

test('maxSteps caps trace memory while preserving exact match results and counts', () => {
  const matcher = new DefiYieldMatrixLinearMatcher();
  const cmp = matcher.compareAlgorithms('ababaababaababa', 'aba', { trace: true, maxSteps: 5 });

  assert.deepEqual(cmp.kmp.matches, [0, 2, 5, 7, 10, 12]);
  assert.deepEqual(cmp.z.matches, [0, 2, 5, 7, 10, 12]);
  assert.equal(cmp.kmp.steps.length, 5);
  assert.equal(cmp.z.steps.length, 5);
  assert.equal(cmp.kmp.stepsTruncated, true);
  assert.equal(cmp.z.stepsTruncated, true);
});

test('non-string inputs throw TypeError', () => {
  const matcher = new DefiYieldMatrixLinearMatcher();
  assert.throws(() => matcher.computeLps(null), TypeError);
  assert.throws(() => matcher.computeZArray(123), TypeError);
  assert.throws(() => matcher.searchKmp(undefined, 'a'), TypeError);
  assert.throws(() => matcher.searchZ('a', {}), TypeError);
});

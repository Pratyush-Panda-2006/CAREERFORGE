import test from 'node:test';
import assert from 'node:assert/strict';
import { VirtualMuseum3dLinearMatcher } from './kmp-z-matcher.js';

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
    while (i + k < n && str[k] === str[i + k]) k += 1;
    z[i] = k;
  }
  return z;
}

test('overlapping matches and KMP vs Z parity', () => {
  const matcher = new VirtualMuseum3dLinearMatcher();

  const cases = [
    ['ababaababa', 'aba', [0, 2, 5, 7]],
    ['aaaaaa', 'aaa', [0, 1, 2, 3]],
    ['abababab', 'abab', [0, 2, 4]],
    ['mississippi', 'issi', [1, 4]],
    ['museum-museum', 'museum', [0, 7]],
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
  const matcher = new VirtualMuseum3dLinearMatcher();

  assert.deepEqual(matcher.computeLps('aabaaac'), [0, 1, 0, 1, 2, 2, 0]);
  assert.deepEqual(matcher.computeLps('ababaca'), [0, 0, 1, 2, 3, 0, 1]);
  assert.deepEqual(matcher.computeLps('aaaa'), [0, 1, 2, 3]);
  assert.deepEqual(matcher.computeLps('abcd'), [0, 0, 0, 0]);
  assert.deepEqual(matcher.computeLps('a'), [0]);
  assert.deepEqual(matcher.computeLps(''), []);
});

test('computeZArray exact values and Z-box reuse optimization', () => {
  const matcher = new VirtualMuseum3dLinearMatcher();

  assert.deepEqual(matcher.computeZArray('aabxaab').z, [0, 1, 0, 0, 3, 1, 0]);
  assert.deepEqual(matcher.computeZArray('aaaaaa').z, [0, 5, 4, 3, 2, 1]);
  assert.deepEqual(matcher.computeZArray('abacababa').z, [0, 0, 1, 0, 3, 0, 3, 0, 1]);
  assert.deepEqual(matcher.computeZArray('a').z, [0]);
  assert.deepEqual(matcher.computeZArray('').z, []);
  assert.equal(matcher.computeZArray('').comparisons, 0);

  // Strictly-interior positions 5 and 6 reuse Z[1]=1 and Z[2]=0 with 0 extra comparisons.
  const reused = matcher.computeZArray('aabxaab');
  assert.equal(reused.comparisons, 7);
});

test('no-match inputs return empty match arrays', () => {
  const matcher = new VirtualMuseum3dLinearMatcher();
  const cases = [
    ['abcdef', 'xyz'],
    ['marble-rotunda-colonnade', 'fresco'],
    ['ababac', 'ababad'],
    ['short', 'longer-pattern'],
    ['', 'aba'],
  ];

  for (const [text, pattern] of cases) {
    const kmp = matcher.searchKmp(text, pattern);
    const z = matcher.searchZ(text, pattern);
    assert.deepEqual(kmp.matches, []);
    assert.deepEqual(z.matches, []);
  }
});

test('empty pattern and non-string guards return empty results', () => {
  const matcher = new VirtualMuseum3dLinearMatcher();

  assert.deepEqual(matcher.searchKmp('ababa', ''), { matches: [], lps: [], comparisons: 0 });
  assert.deepEqual(matcher.searchZ('ababa', ''), { matches: [], zArray: [], comparisons: 0 });
  assert.deepEqual(matcher.computeLps(null), []);
  assert.deepEqual(matcher.computeZArray(undefined), { z: [], comparisons: 0 });
  assert.deepEqual(matcher.searchKmp(null, 'a'), { matches: [], lps: [], comparisons: 0 });
  assert.deepEqual(matcher.searchZ('abc', 123), { matches: [], zArray: [], comparisons: 0 });
});

test('handles embedded NUL bytes without sentinel collision', () => {
  const matcher = new VirtualMuseum3dLinearMatcher();
  const text = 'a\u0000b\u0000a\u0000b\u0000a';
  const pattern = 'a\u0000b';
  const kmp = matcher.searchKmp(text, pattern);
  const z = matcher.searchZ(text, pattern);

  assert.deepEqual(kmp.matches, [0, 4]);
  assert.deepEqual(z.matches, [0, 4]);

  const textWithBoth = 'x\u0000\u0001y\u0000\u0001x\u0000\u0001y';
  const patWithBoth = '\u0000\u0001y';
  assert.deepEqual(matcher.searchKmp(textWithBoth, patWithBoth).matches, [1, 7]);
  assert.deepEqual(matcher.searchZ(textWithBoth, patWithBoth).matches, [1, 7]);
});

test('linear comparison bounds and trace invariants hold', () => {
  const matcher = new VirtualMuseum3dLinearMatcher();
  const text = 'aabxaabxcaabxaabxay';
  const pattern = 'aabxaabx';

  const kmp = matcher.searchKmp(text, pattern);
  const z = matcher.searchZ(text, pattern);
  assert.ok(kmp.comparisons > 0 && kmp.comparisons <= 2 * text.length);
  assert.ok(z.comparisons > 0 && z.comparisons <= 2 * (text.length + pattern.length));

  const kmpTrace = matcher.traceKmp(text, pattern);
  const zTrace = matcher.traceZ(text, pattern);
  assert.deepEqual(kmpTrace.matches, kmp.matches);
  assert.deepEqual(zTrace.matches, z.matches);
  assert.deepEqual(kmpTrace.lps, kmp.lps);
  assert.deepEqual(zTrace.zArray, z.zArray);
  assert.equal(kmpTrace.searchComparisons, kmp.comparisons);
  assert.equal(zTrace.comparisons, z.comparisons);

  for (const box of zTrace.boxes) {
    assert.ok(box.l >= 1 && box.l <= box.r && box.r < zTrace.zArray.length);
    assert.equal(box.length, box.r - box.l + 1);
  }

  const capped = matcher.traceKmp('a'.repeat(50), 'aa', 5);
  assert.equal(capped.steps.length, 5);
  assert.equal(capped.truncated, true);
  assert.equal(capped.matches.length, 49);
});

test('differential parity check against naive implementations across 200 deterministic cases', () => {
  const matcher = new VirtualMuseum3dLinearMatcher();
  let seed = 0x1337c0de;
  const nextRand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed;
  };
  const alphabet = ['a', 'b', 'c'];

  for (let trial = 0; trial < 200; trial += 1) {
    const tLen = nextRand() % 35;
    const pLen = (nextRand() % 8) + 1;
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

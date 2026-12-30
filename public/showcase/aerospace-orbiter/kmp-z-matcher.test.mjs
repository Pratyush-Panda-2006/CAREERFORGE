import test from 'node:test';
import assert from 'node:assert/strict';
import { AerospaceOrbiterLinearMatcher } from './kmp-z-matcher.js';

function naiveSearch(text, pattern) {
  if (!pattern) return [];
  const positions = [];
  for (let i = 0; i <= text.length - pattern.length; i += 1) {
    if (text.slice(i, i + pattern.length) === pattern) {
      positions.push(i);
    }
  }
  return positions;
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

test('overlapping matches and KMP vs Z-Algorithm parity', () => {
  const matcher = new AerospaceOrbiterLinearMatcher();
  const cases = [
    ['ABABAABABABA', 'ABA', [0, 2, 5, 7, 9]],
    ['aaaaaa', 'aaa', [0, 1, 2, 3]],
    ['abababab', 'abab', [0, 2, 4]],
    ['ORBITORBITORBIT', 'ORBITORBIT', [0, 5]],
    ['mississippi', 'issi', [1, 4]],
    ['SYNC', 'SYNC', [0]],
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

test('computeLps produces exact prefix-function values', () => {
  const matcher = new AerospaceOrbiterLinearMatcher();

  assert.deepEqual(matcher.computeLps('aabaaac'), [0, 1, 0, 1, 2, 2, 0]);
  assert.deepEqual(matcher.computeLps('ababaca'), [0, 0, 1, 2, 3, 0, 1]);
  assert.deepEqual(matcher.computeLps('aaaa'), [0, 1, 2, 3]);
  assert.deepEqual(matcher.computeLps('abcd'), [0, 0, 0, 0]);
  assert.deepEqual(matcher.computeLps('ORBIT'), [0, 0, 0, 0, 0]);
  assert.deepEqual(matcher.computeLps('a'), [0]);
  assert.deepEqual(matcher.computeLps(''), []);
});

test('computeZArray returns exact values and applies Z-box reuse optimization', () => {
  const matcher = new AerospaceOrbiterLinearMatcher();

  assert.deepEqual(matcher.computeZArray('aabxaab').z, [0, 1, 0, 0, 3, 1, 0]);
  assert.deepEqual(matcher.computeZArray('aaaaaa').z, [0, 5, 4, 3, 2, 1]);
  assert.deepEqual(matcher.computeZArray('abacababa').z, [0, 0, 1, 0, 3, 0, 3, 0, 1]);
  assert.deepEqual(matcher.computeZArray('a').z, [0]);
  assert.deepEqual(matcher.computeZArray('').z, []);
  assert.equal(matcher.computeZArray('').comparisons, 0);

  // Positions 5 and 6 lie strictly inside Z-box [4, 6] and reuse Z[1]=1, Z[2]=0 with 0 extra cmps.
  const reused = matcher.computeZArray('aabxaab');
  assert.equal(reused.comparisons, 7);
});

test('no-match inputs return empty match arrays for both algorithms', () => {
  const matcher = new AerospaceOrbiterLinearMatcher();
  const cases = [
    ['TX-442-NOMINAL-APOGEE', 'PERIGEE'],
    ['abcdef', 'xyz'],
    ['ababac', 'ababad'],
    ['short', 'much-longer-pattern'],
    ['', 'aba'],
  ];

  for (const [text, pattern] of cases) {
    const kmp = matcher.searchKmp(text, pattern);
    const z = matcher.searchZ(text, pattern);
    assert.deepEqual(kmp.matches, []);
    assert.deepEqual(z.matches, []);
  }
});

test('empty pattern and non-string input guards return safe empty results', () => {
  const matcher = new AerospaceOrbiterLinearMatcher();

  assert.deepEqual(matcher.searchKmp('ababa', ''), { matches: [], lps: [], comparisons: 0 });
  assert.deepEqual(matcher.searchZ('ababa', ''), { matches: [], zArray: [], comparisons: 0 });
  assert.deepEqual(matcher.computeLps(null), []);
  assert.deepEqual(matcher.computeZArray(undefined), { z: [], comparisons: 0 });
  assert.deepEqual(matcher.searchKmp(null, 'a'), { matches: [], lps: [], comparisons: 0 });
  assert.deepEqual(matcher.searchZ('abc', 42), { matches: [], zArray: [], comparisons: 0 });
});

test('embedded NUL and control characters do not cause sentinel collision', () => {
  const matcher = new AerospaceOrbiterLinearMatcher();

  const text = 'a\u0000b\u0000a\u0000b\u0000a';
  const pattern = 'a\u0000b';
  assert.deepEqual(matcher.searchKmp(text, pattern).matches, [0, 4]);
  assert.deepEqual(matcher.searchZ(text, pattern).matches, [0, 4]);

  const textBoth = 'x\u0000\u0001y\u0000\u0001x\u0000\u0001y';
  const patBoth = '\u0000\u0001y';
  assert.deepEqual(matcher.searchKmp(textBoth, patBoth).matches, [1, 7]);
  assert.deepEqual(matcher.searchZ(textBoth, patBoth).matches, [1, 7]);
});

test('linear comparison bounds and trace invariants hold', () => {
  const matcher = new AerospaceOrbiterLinearMatcher();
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
  assert.equal(kmpTrace.totalComparisons, kmpTrace.lpsComparisons + kmpTrace.searchComparisons);
  assert.ok(zTrace.reusedSkips > 0);

  for (const box of zTrace.boxes) {
    assert.ok(box.l >= 1 && box.l <= box.r && box.r < zTrace.zArray.length);
    assert.equal(box.length, box.r - box.l + 1);
  }

  const capped = matcher.traceKmp('a'.repeat(50), 'aa', 6);
  assert.equal(capped.steps.length, 6);
  assert.equal(capped.truncated, true);
  assert.equal(capped.matches.length, 49);

  const cappedZ = matcher.traceZ('a'.repeat(40), 'aaa', 5);
  assert.equal(cappedZ.steps.length, 5);
  assert.equal(cappedZ.truncated, true);
  assert.equal(cappedZ.matches.length, 38);
});

test('differential parity check against naive search and Z-array across 250 deterministic trials', () => {
  const matcher = new AerospaceOrbiterLinearMatcher();
  let seed = 0x51a7f00d;
  const nextRand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed;
  };
  const alphabet = ['a', 'b', 'c'];

  for (let trial = 0; trial < 250; trial += 1) {
    const tLen = nextRand() % 36;
    const pLen = (nextRand() % 9) + 1;
    let text = '';
    let pattern = '';
    for (let i = 0; i < tLen; i += 1) text += alphabet[nextRand() % alphabet.length];
    for (let i = 0; i < pLen; i += 1) pattern += alphabet[nextRand() % alphabet.length];

    const expected = naiveSearch(text, pattern);
    const kmp = matcher.searchKmp(text, pattern);
    const z = matcher.searchZ(text, pattern);
    const naive = matcher.compareNaive(text, pattern);

    assert.deepEqual(kmp.matches, expected, `KMP mismatch on trial ${trial}`);
    assert.deepEqual(z.matches, expected, `Z mismatch on trial ${trial}`);
    assert.deepEqual(naive.matches, expected, `Naive helper mismatch on trial ${trial}`);
    assert.deepEqual(matcher.computeZArray(text).z, naiveZArray(text), `Z-array mismatch on trial ${trial}`);
    assert.ok(kmp.comparisons <= 2 * text.length);
    assert.ok(z.comparisons <= 2 * (text.length + pattern.length));
  }
});

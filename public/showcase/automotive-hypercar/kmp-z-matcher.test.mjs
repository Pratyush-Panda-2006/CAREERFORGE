import test from 'node:test';
import assert from 'node:assert/strict';
import { AutomotiveHypercarLinearMatcher } from './kmp-z-matcher.js';

function naiveSearch(text, pattern) {
  if (!pattern) return [];
  const matches = [];
  for (let i = 0; i <= text.length - pattern.length; i += 1) {
    if (text.slice(i, i + pattern.length) === pattern) {
      matches.push(i);
    }
  }
  return matches;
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

test('computeLps produces exact prefix-suffix tables', () => {
  const matcher = new AutomotiveHypercarLinearMatcher();
  assert.deepEqual(matcher.computeLps(''), []);
  assert.deepEqual(matcher.computeLps('a'), [0]);
  assert.deepEqual(matcher.computeLps('abcd'), [0, 0, 0, 0]);
  assert.deepEqual(matcher.computeLps('aaaa'), [0, 1, 2, 3]);
  assert.deepEqual(matcher.computeLps('aabaaac'), [0, 1, 0, 1, 2, 2, 0]);
  assert.deepEqual(matcher.computeLps('ababaca'), [0, 0, 1, 2, 3, 0, 1]);
  assert.deepEqual(matcher.computeLps('ababcabab'), [0, 0, 1, 2, 0, 1, 2, 3, 4]);
});

test('computeZArray produces exact Z-values, valid Z-box bounds, and Gusfield skips', () => {
  const matcher = new AutomotiveHypercarLinearMatcher();
  assert.deepEqual(matcher.computeZArray('').z, []);
  assert.equal(matcher.computeZArray('').comparisons, 0);
  assert.deepEqual(matcher.computeZArray('a').z, [0]);
  assert.deepEqual(matcher.computeZArray('aabxaab').z, [0, 1, 0, 0, 3, 1, 0]);
  assert.deepEqual(matcher.computeZArray('aaaaaa').z, [0, 5, 4, 3, 2, 1]);
  assert.deepEqual(matcher.computeZArray('aabaabx').z, [0, 1, 0, 3, 1, 0, 0]);
  assert.deepEqual(matcher.computeZArray('abacababa').z, [0, 0, 1, 0, 3, 0, 3, 0, 1]);

  const res = matcher.computeZArray('aabxaab');
  assert.ok(res.boxes.some((b) => b.l === 4 && b.r === 6 && b.length === 3));
  // Strictly interior indices 5 and 6 reuse Z[1]=1 and Z[2]=0 with zero extra comparisons.
  assert.equal(res.comparisons, 7);
  for (const box of res.boxes) {
    assert.ok(box.l >= 1 && box.l <= box.r && box.r < res.z.length);
    assert.equal(box.length, box.r - box.l + 1);
  }
});

test('overlapping matches and KMP vs Z-Algorithm parity', () => {
  const matcher = new AutomotiveHypercarLinearMatcher();
  const cases = [
    { text: 'ababaababa', pattern: 'aba', expected: [0, 2, 5, 7] },
    { text: 'aaaaa', pattern: 'aa', expected: [0, 1, 2, 3] },
    { text: 'aaaaaa', pattern: 'aaa', expected: [0, 1, 2, 3] },
    { text: 'RPM9K_ABS_RPM9K_ABS_RPM9K', pattern: 'RPM9K_ABS_RPM9K', expected: [0, 10] },
    { text: 'mississippi', pattern: 'issi', expected: [1, 4] },
    { text: 'aba', pattern: 'a', expected: [0, 2] },
  ];

  for (const { text, pattern, expected } of cases) {
    const kmp = matcher.searchKmp(text, pattern);
    const z = matcher.searchZ(text, pattern);
    assert.deepEqual(kmp.matches, expected, `KMP mismatch for (${text}, ${pattern})`);
    assert.deepEqual(z.matches, kmp.matches, `Z parity mismatch for (${text}, ${pattern})`);
    assert.equal(kmp.lps.length, pattern.length);
    assert.equal(z.zArray.length, pattern.length + 1 + text.length);
  }
});

test('no-match, boundary, empty, case-sensitive, and non-string inputs', () => {
  const matcher = new AutomotiveHypercarLinearMatcher();
  const cases = [
    ['abcdef', 'xyz'],
    ['APEX_ZERO_MONOCOQUE', 'V12_NA'],
    ['ab', 'abcd'],
    ['', 'abc'],
    ['abc', ''],
    ['', ''],
    ['Hypercar', 'hypercar'],
    ['single', 'single'],
  ];

  for (const [text, pattern] of cases) {
    const expected = naiveSearch(text, pattern);
    const kmp = matcher.searchKmp(text, pattern);
    const z = matcher.searchZ(text, pattern);
    assert.deepEqual(kmp.matches, expected, `KMP mismatch for (${text}, ${pattern})`);
    assert.deepEqual(z.matches, expected, `Z mismatch for (${text}, ${pattern})`);
  }

  assert.deepEqual(matcher.computeLps(null), []);
  assert.deepEqual(matcher.computeZArray(undefined).z, []);
  assert.deepEqual(matcher.searchKmp(null, 'a').matches, []);
  assert.deepEqual(matcher.searchZ('abc', 123).matches, []);
});

test('handles sentinel collisions safely when text and pattern contain NUL and control bytes', () => {
  const matcher = new AutomotiveHypercarLinearMatcher();
  const text = 'a\u0000b\u0000a\u0000b';
  const pattern = 'a\u0000b';
  const kmp = matcher.searchKmp(text, pattern);
  const z = matcher.searchZ(text, pattern);
  assert.deepEqual(kmp.matches, [0, 4]);
  assert.deepEqual(z.matches, kmp.matches);

  const text2 = 'x\u0000\u0001y\u0000\u0001x\u0000\u0001y';
  const pat2 = '\u0000\u0001y';
  assert.deepEqual(matcher.searchKmp(text2, pat2).matches, [1, 7]);
  assert.deepEqual(matcher.searchZ(text2, pat2).matches, [1, 7]);
});

test('comparison-step trace invariants and maxSteps truncation remain accurate', () => {
  const matcher = new AutomotiveHypercarLinearMatcher();
  const text = 'ababaababa';
  const pattern = 'aba';
  const kmp = matcher.searchKmp(text, pattern, { recordSteps: true });
  const z = matcher.searchZ(text, pattern, { recordSteps: true });

  assert.equal(kmp.steps.length, kmp.comparisons);
  assert.equal(kmp.totalComparisons, kmp.comparisons + kmp.lpsComparisons);
  assert.equal(kmp.stepsTruncated, false);
  assert.equal(z.stepsTruncated, false);
  assert.deepEqual(
    kmp.steps.filter((s) => s.matchFoundAt !== null).map((s) => s.matchFoundAt),
    [0, 2, 5, 7],
  );
  assert.deepEqual(
    z.steps.filter((s) => s.matchFoundAt !== null).map((s) => s.matchFoundAt),
    [0, 2, 5, 7],
  );
  assert.ok(z.steps.some((s) => s.skippedByBox), 'expected Z-box comparison skip step');
  assert.ok(kmp.comparisons <= 2 * text.length);
  assert.ok(z.comparisons <= 2 * (text.length + pattern.length + 1));

  // Verify truncation caps trace length without affecting matches or comparison totals.
  const kmpCap = matcher.searchKmp('a'.repeat(50), 'aa', { recordSteps: true, maxSteps: 5 });
  const zCap = matcher.searchZ('a'.repeat(50), 'aa', { recordSteps: true, maxSteps: 5 });
  assert.equal(kmpCap.steps.length, 5);
  assert.equal(kmpCap.stepsTruncated, true);
  assert.equal(kmpCap.matches.length, 49);
  assert.equal(zCap.steps.length, 5);
  assert.equal(zCap.stepsTruncated, true);
  assert.equal(zCap.matches.length, 49);
});

test('differential parity suite against naive ground truth across 200 deterministic trials', () => {
  const matcher = new AutomotiveHypercarLinearMatcher();
  const alphabet = ['a', 'b', 'c'];
  let seed = 0x1337c0de;
  const nextRand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed >>> 0;
  };
  const makeStr = (len) =>
    Array.from({ length: len }, () => alphabet[nextRand() % alphabet.length]).join('');

  for (let trial = 0; trial < 200; trial += 1) {
    const text = makeStr(nextRand() % 38);
    const pattern = makeStr((nextRand() % 8) + 1);
    const expected = naiveSearch(text, pattern);
    const kmp = matcher.searchKmp(text, pattern);
    const z = matcher.searchZ(text, pattern);
    const zSelf = matcher.computeZArray(text);

    assert.deepEqual(kmp.matches, expected, `trial ${trial} KMP`);
    assert.deepEqual(z.matches, expected, `trial ${trial} Z`);
    assert.deepEqual(zSelf.z, naiveZArray(text), `trial ${trial} Z-array`);
    assert.ok(kmp.comparisons <= 2 * text.length, `trial ${trial} KMP search bound`);
    assert.ok(kmp.lpsComparisons <= 2 * pattern.length, `trial ${trial} KMP LPS bound`);
    assert.ok(z.comparisons <= 2 * (text.length + pattern.length + 1), `trial ${trial} Z bound`);
  }
});

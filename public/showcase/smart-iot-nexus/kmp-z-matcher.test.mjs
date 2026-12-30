import test from 'node:test';
import assert from 'node:assert/strict';
import { SmartIotNexusLinearMatcher } from './kmp-z-matcher.js';

function bruteForceMatches(text, pattern) {
  if (!pattern) return [];
  const matches = [];
  for (let i = 0; i <= text.length - pattern.length; i += 1) {
    if (text.slice(i, i + pattern.length) === pattern) {
      matches.push(i);
    }
  }
  return matches;
}

test('computeLps returns exact prefix-suffix lengths for standard and edge inputs', () => {
  const matcher = new SmartIotNexusLinearMatcher();
  assert.deepEqual(matcher.computeLps('aabaaac'), [0, 1, 0, 1, 2, 2, 0]);
  assert.deepEqual(matcher.computeLps('ababaca'), [0, 0, 1, 2, 3, 0, 1]);
  assert.deepEqual(matcher.computeLps('aaaa'), [0, 1, 2, 3]);
  assert.deepEqual(matcher.computeLps('abcd'), [0, 0, 0, 0]);
  assert.deepEqual(matcher.computeLps('z'), [0]);
  assert.deepEqual(matcher.computeLps(''), []);
});

test('computeZArray returns exact Z-values and valid non-empty Z-boxes', () => {
  const matcher = new SmartIotNexusLinearMatcher();
  const sample = matcher.computeZArray('aabxaab');
  assert.deepEqual(sample.z, [0, 1, 0, 0, 3, 1, 0]);
  assert.ok(sample.zBoxes.length > 0);
  for (const box of sample.zBoxes) {
    assert.ok(box.l <= box.r);
    assert.equal(box.length, box.r - box.l + 1);
    assert.ok(box.length > 0);
  }

  assert.deepEqual(matcher.computeZArray('aaaaa').z, [0, 4, 3, 2, 1]);
  assert.deepEqual(matcher.computeZArray('abacaba').z, [0, 0, 1, 0, 3, 0, 1]);
  assert.deepEqual(matcher.computeZArray('x').z, [0]);
  assert.deepEqual(matcher.computeZArray('').z, []);
  assert.deepEqual(matcher.computeZArray('').zBoxes, []);
});

test('overlapping matches are detected accurately with KMP and Z-Algorithm parity', () => {
  const matcher = new SmartIotNexusLinearMatcher();
  const cases = [
    ['ababaababa', 'aba', [0, 2, 5, 7]],
    ['aaaaaa', 'aaa', [0, 1, 2, 3]],
    ['aaaa', 'a', [0, 1, 2, 3]],
    ['NODE:ABABAABABA|ALERT:ABA', 'ABA', [5, 7, 10, 12, 22]]
  ];

  for (const [text, pattern, expected] of cases) {
    const kmp = matcher.searchKmp(text, pattern);
    const z = matcher.searchZ(text, pattern);
    assert.deepEqual(kmp.matches, expected);
    assert.deepEqual(z.matches, expected);
    assert.deepEqual(kmp.matches, z.matches);
  }
});

test('no-match and boundary inputs return empty matches cleanly', () => {
  const matcher = new SmartIotNexusLinearMatcher();
  const cases = [
    ['abcdef', 'xyz'],
    ['short', 'longerpattern'],
    ['', 'abc'],
    ['abc', ''],
    ['', '']
  ];

  for (const [text, pattern] of cases) {
    const kmp = matcher.searchKmp(text, pattern);
    const z = matcher.searchZ(text, pattern);
    assert.deepEqual(kmp.matches, []);
    assert.deepEqual(z.matches, []);
    assert.ok(kmp.comparisons >= 0);
    assert.ok(z.comparisons >= 0);
  }

  assert.deepEqual(matcher.searchKmp('EXACT', 'EXACT').matches, [0]);
  assert.deepEqual(matcher.searchZ('EXACT', 'EXACT').matches, [0]);
});

test('Z-Algorithm handles embedded null bytes safely without sentinel collision', () => {
  const matcher = new SmartIotNexusLinearMatcher();
  const text = 'A\u0000B\u0000A\u0000B';
  const pattern = 'A\u0000B';
  const kmp = matcher.searchKmp(text, pattern);
  const z = matcher.searchZ(text, pattern);

  assert.notEqual(z.sentinel, '\u0000');
  assert.deepEqual(kmp.matches, [0, 4]);
  assert.deepEqual(z.matches, kmp.matches);
});

test('deterministic randomized parity check against brute-force oracle and linear bounds', () => {
  const matcher = new SmartIotNexusLinearMatcher();
  let seed = 0x5f3759df;
  const nextRand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed;
  };
  const alphabet = ['a', 'b', 'c'];

  for (let trial = 0; trial < 100; trial += 1) {
    const n = nextRand() % 80;
    const m = 1 + (nextRand() % 10);
    let text = '';
    let pattern = '';
    for (let i = 0; i < n; i += 1) text += alphabet[nextRand() % alphabet.length];
    for (let i = 0; i < m; i += 1) pattern += alphabet[nextRand() % alphabet.length];

    const expected = bruteForceMatches(text, pattern);
    const kmp = matcher.searchKmp(text, pattern);
    const z = matcher.searchZ(text, pattern);

    assert.deepEqual(kmp.matches, expected);
    assert.deepEqual(z.matches, expected);
    assert.ok(kmp.comparisons <= Math.max(0, 2 * n));
    assert.ok(z.comparisons <= 2 * (n + m + 1));
    assert.equal(kmp.totalComparisons, kmp.buildComparisons + kmp.comparisons);
  }
});

test('trace produces aligned parity metadata and step logs', () => {
  const matcher = new SmartIotNexusLinearMatcher();
  const traced = matcher.trace('ababaababa', 'aba');
  assert.equal(traced.parity, true);
  assert.deepEqual(traced.kmp.matches, [0, 2, 5, 7]);
  assert.deepEqual(traced.z.matches, [0, 2, 5, 7]);
  assert.ok(traced.kmpSteps.length > 0);
  assert.ok(traced.zSteps.length > 0);
  assert.equal(traced.truncated, false);

  const capped = matcher.trace('a'.repeat(300), 'aa', { maxSteps: 20 });
  assert.equal(capped.parity, true);
  assert.equal(capped.kmpSteps.length, 20);
  assert.equal(capped.zSteps.length, 20);
  assert.equal(capped.truncated, true);
  assert.equal(capped.kmp.matches.length, 299);
  assert.equal(capped.z.matches.length, 299);
});

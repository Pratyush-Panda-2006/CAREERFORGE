import test from 'node:test';
import assert from 'node:assert/strict';
import { RoboticsAutomataLinearMatcher } from './kmp-z-matcher.js';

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

test('computeLps produces exact prefix-suffix tables', () => {
  const matcher = new RoboticsAutomataLinearMatcher();
  assert.deepEqual(matcher.computeLps(''), []);
  assert.deepEqual(matcher.computeLps('a'), [0]);
  assert.deepEqual(matcher.computeLps('abcd'), [0, 0, 0, 0]);
  assert.deepEqual(matcher.computeLps('aaaa'), [0, 1, 2, 3]);
  assert.deepEqual(matcher.computeLps('aabaaac'), [0, 1, 0, 1, 2, 2, 0]);
  assert.deepEqual(matcher.computeLps('ababaca'), [0, 0, 1, 2, 3, 0, 1]);
});

test('computeZArray produces exact Z-values and Z-box bounds', () => {
  const matcher = new RoboticsAutomataLinearMatcher();
  assert.deepEqual(matcher.computeZArray('').z, []);
  assert.deepEqual(matcher.computeZArray('a').z, [0]);
  assert.deepEqual(matcher.computeZArray('aabxaab').z, [0, 1, 0, 0, 3, 1, 0]);
  assert.deepEqual(matcher.computeZArray('aaaaaa').z, [0, 5, 4, 3, 2, 1]);
  assert.deepEqual(matcher.computeZArray('aabaabx').z, [0, 1, 0, 3, 1, 0, 0]);

  const res = matcher.computeZArray('aabxaab');
  assert.ok(res.boxes.some((b) => b.l === 4 && b.r === 6 && b.length === 3));
  // With Gusfield Z-box skip optimization, total comparisons are strictly bounded by 2n
  assert.ok(res.comparisons <= 2 * 'aabxaab'.length);
});

test('overlapping matches and KMP vs Z-Algorithm parity', () => {
  const matcher = new RoboticsAutomataLinearMatcher();
  const cases = [
    { text: 'ababaababa', pattern: 'aba', expected: [0, 2, 5, 7] },
    { text: 'aaaaa', pattern: 'aa', expected: [0, 1, 2, 3] },
    { text: 'aaaaaa', pattern: 'aaa', expected: [0, 1, 2, 3] },
    { text: 'SYNC_A1_SYNC_A1_SYNC', pattern: 'SYNC_A1_SYNC', expected: [0, 8] },
    { text: 'mississippi', pattern: 'issi', expected: [1, 4] },
    { text: 'aba', pattern: 'a', expected: [0, 2] },
  ];

  for (const { text, pattern, expected } of cases) {
    const kmp = matcher.searchKmp(text, pattern);
    const z = matcher.searchZ(text, pattern);
    assert.deepEqual(kmp.matches, expected, `KMP mismatch for (${text}, ${pattern})`);
    assert.deepEqual(z.matches, kmp.matches, `Z parity mismatch for (${text}, ${pattern})`);
    assert.ok(kmp.comparisons >= 0 && z.comparisons >= 0);
  }
});

test('no-match, boundary, empty, and case-sensitive inputs', () => {
  const matcher = new RoboticsAutomataLinearMatcher();
  const cases = [
    ['abcdef', 'xyz'],
    ['ab', 'abcd'],
    ['', 'abc'],
    ['abc', ''],
    ['', ''],
    ['Robot', 'robot'],
    ['single', 'single'],
  ];

  for (const [text, pattern] of cases) {
    const expected = naiveSearch(text, pattern);
    const kmp = matcher.searchKmp(text, pattern);
    const z = matcher.searchZ(text, pattern);
    assert.deepEqual(kmp.matches, expected, `KMP mismatch for (${text}, ${pattern})`);
    assert.deepEqual(z.matches, expected, `Z mismatch for (${text}, ${pattern})`);
  }
});

test('handles separator collision safely when text and pattern contain NUL byte', () => {
  const matcher = new RoboticsAutomataLinearMatcher();
  const text = 'a\u0000b\u0000a\u0000b';
  const pattern = 'a\u0000b';
  const kmp = matcher.searchKmp(text, pattern);
  const z = matcher.searchZ(text, pattern);
  assert.deepEqual(kmp.matches, [0, 4]);
  assert.deepEqual(z.matches, kmp.matches);
});

test('comparison trace recording stays consistent with reported match counts and linear bounds', () => {
  const matcher = new RoboticsAutomataLinearMatcher();
  const text = 'ababaababa';
  const pattern = 'aba';
  const kmp = matcher.searchKmp(text, pattern, { recordSteps: true });
  const z = matcher.searchZ(text, pattern, { recordSteps: true });

  assert.equal(kmp.steps.length, kmp.comparisons);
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
});

test('broad deterministic parity suite against naive ground truth', () => {
  const matcher = new RoboticsAutomataLinearMatcher();
  const alphabet = ['a', 'b', 'c'];
  let seed = 42;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  const makeStr = (len) =>
    Array.from({ length: len }, () => alphabet[Math.floor(nextRand() * alphabet.length)]).join('');

  for (let trial = 0; trial < 50; trial += 1) {
    const text = makeStr(Math.floor(nextRand() * 40) + 1);
    const pattern = makeStr(Math.floor(nextRand() * 8) + 1);
    const expected = naiveSearch(text, pattern);
    const kmp = matcher.searchKmp(text, pattern);
    const z = matcher.searchZ(text, pattern);
    assert.deepEqual(kmp.matches, expected, `trial ${trial} KMP`);
    assert.deepEqual(z.matches, expected, `trial ${trial} Z`);
    assert.ok(kmp.comparisons <= 2 * text.length, `trial ${trial} KMP bound`);
    assert.ok(z.comparisons <= 2 * (text.length + pattern.length + 1), `trial ${trial} Z bound`);
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { NeurotechInterfaceLinearMatcher } from './kmp-z-matcher.js';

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

test('overlapping matches and KMP vs Z parity', () => {
  const matcher = new NeurotechInterfaceLinearMatcher();

  const cases = [
    { text: 'ababaababa', pattern: 'aba', expected: [0, 2, 5, 7] },
    { text: 'aaaaaa', pattern: 'aaa', expected: [0, 1, 2, 3] },
    { text: 'abababab', pattern: 'abab', expected: [0, 2, 4] },
    { text: 'zzzaaaazz', pattern: 'zz', expected: [0, 1, 7] },
  ];

  for (const { text, pattern, expected } of cases) {
    const kmp = matcher.searchKmp(text, pattern);
    const z = matcher.searchZ(text, pattern);
    assert.deepEqual(kmp.matches, expected);
    assert.deepEqual(z.matches, kmp.matches);
    assert.ok(kmp.comparisons > 0);
    assert.ok(z.comparisons > 0);
  }
});

test('computeLps exact prefix-suffix table values', () => {
  const matcher = new NeurotechInterfaceLinearMatcher();

  assert.deepEqual(matcher.computeLps(''), []);
  assert.deepEqual(matcher.computeLps('a'), [0]);
  assert.deepEqual(matcher.computeLps('aaaa'), [0, 1, 2, 3]);
  assert.deepEqual(matcher.computeLps('abcd'), [0, 0, 0, 0]);
  assert.deepEqual(matcher.computeLps('aabaaac'), [0, 1, 0, 1, 2, 2, 0]);
  assert.deepEqual(matcher.computeLps('ababaca'), [0, 0, 1, 2, 3, 0, 1]);
  assert.deepEqual(matcher.computeLps('abcabxabcab'), [0, 0, 0, 1, 2, 0, 1, 2, 3, 4, 5]);
});

test('computeZArray exact values and comparison tracking', () => {
  const matcher = new NeurotechInterfaceLinearMatcher();

  assert.deepEqual(matcher.computeZArray(''), { z: [], comparisons: 0 });
  assert.deepEqual(matcher.computeZArray('a'), { z: [0], comparisons: 0 });
  assert.deepEqual(matcher.computeZArray('aabxaab').z, [0, 1, 0, 0, 3, 1, 0]);
  assert.deepEqual(matcher.computeZArray('aaaaa').z, [0, 4, 3, 2, 1]);
  assert.deepEqual(matcher.computeZArray('abacaba').z, [0, 0, 1, 0, 3, 0, 1]);
  assert.ok(matcher.computeZArray('aabxaab').comparisons > 0);
});

test('no-match, boundary, and empty inputs', () => {
  const matcher = new NeurotechInterfaceLinearMatcher();

  assert.deepEqual(matcher.searchKmp('abcdef', 'xyz').matches, []);
  assert.deepEqual(matcher.searchZ('abcdef', 'xyz').matches, []);

  assert.deepEqual(matcher.searchKmp('ab', 'abcd').matches, []);
  assert.deepEqual(matcher.searchZ('ab', 'abcd').matches, []);

  assert.deepEqual(matcher.searchKmp('', 'aba').matches, []);
  assert.deepEqual(matcher.searchZ('', 'aba').matches, []);
  assert.deepEqual(matcher.searchKmp('', 'aba').lps, [0, 0, 1]);

  assert.deepEqual(matcher.searchKmp('abcdef', ''), { matches: [], lps: [], comparisons: 0 });
  assert.deepEqual(matcher.searchZ('abcdef', ''), { matches: [], zArray: [], comparisons: 0 });

  assert.deepEqual(matcher.searchKmp('x', 'x').matches, [0]);
  assert.deepEqual(matcher.searchZ('x', 'x').matches, [0]);
  assert.deepEqual(matcher.searchKmp('a.*+?^$b.*+?^$', '.*+?^$').matches, [1, 8]);
  assert.deepEqual(matcher.searchZ('a.*+?^$b.*+?^$', '.*+?^$').matches, [1, 8]);
});

test('null-byte sentinel safety and parity between KMP and Z-Algorithm', () => {
  const matcher = new NeurotechInterfaceLinearMatcher();
  const text = 'ab\u0000ab\u0000ab\u0000';
  const pattern = 'ab\u0000ab';
  const kmp = matcher.searchKmp(text, pattern);
  const z = matcher.searchZ(text, pattern);

  assert.deepEqual(kmp.matches, [0, 3]);
  assert.deepEqual(z.matches, [0, 3]);
  assert.equal(z.zArray.length, pattern.length + 1 + text.length);
  assert.equal(z.zArray[pattern.length], 0);
});

test('linear O(n + m) comparison bounds on worst-case naive pattern', () => {
  const matcher = new NeurotechInterfaceLinearMatcher();
  const text = `${'a'.repeat(500)}b`;
  const pattern = `${'a'.repeat(100)}b`;

  const kmp = matcher.searchKmp(text, pattern);
  const z = matcher.searchZ(text, pattern);

  assert.deepEqual(kmp.matches, [400]);
  assert.deepEqual(z.matches, [400]);
  assert.ok(kmp.comparisons <= 2 * text.length);
  assert.ok(z.comparisons <= 2 * (pattern.length + 1 + text.length));
});

test('randomized parity against brute force reference', () => {
  const matcher = new NeurotechInterfaceLinearMatcher();
  let seed = 0x5f3759df;
  const nextRand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  const alphabet = ['a', 'b', 'c'];
  const randStr = (len) => {
    let out = '';
    for (let i = 0; i < len; i += 1) {
      out += alphabet[Math.floor(nextRand() * alphabet.length)];
    }
    return out;
  };

  for (let trial = 0; trial < 100; trial += 1) {
    const text = randStr(Math.floor(nextRand() * 40));
    const pattern = randStr(1 + Math.floor(nextRand() * 8));
    const expected = bruteForceMatches(text, pattern);
    const kmp = matcher.searchKmp(text, pattern);
    const z = matcher.searchZ(text, pattern);

    assert.deepEqual(kmp.matches, expected, `KMP mismatch on text="${text}", pattern="${pattern}"`);
    assert.deepEqual(z.matches, expected, `Z mismatch on text="${text}", pattern="${pattern}"`);
  }
});

test('traceKmp and traceZ match core results and record valid Z-boxes', () => {
  const matcher = new NeurotechInterfaceLinearMatcher();
  const text = 'ababaababa';
  const pattern = 'aba';

  const kmp = matcher.searchKmp(text, pattern);
  const kmpTrace = matcher.traceKmp(text, pattern);
  assert.deepEqual(kmpTrace.matches, kmp.matches);
  assert.deepEqual(kmpTrace.lps, kmp.lps);
  assert.equal(kmpTrace.comparisons, kmp.comparisons);
  assert.equal(kmpTrace.steps.length, kmp.comparisons);
  assert.equal(kmpTrace.truncatedSteps, false);

  const z = matcher.searchZ(text, pattern);
  const zTrace = matcher.traceZ(text, pattern);
  assert.deepEqual(zTrace.matches, z.matches);
  assert.deepEqual(zTrace.zArray, z.zArray);
  assert.equal(zTrace.comparisons, z.comparisons);
  assert.equal(zTrace.steps.length, z.comparisons);
  assert.equal(zTrace.truncatedSteps, false);
  assert.ok(zTrace.zBoxes.length > 0);
  for (const box of zTrace.zBoxes) {
    assert.equal(box.l, box.i);
    assert.ok(box.r >= box.l);
    assert.equal(box.r - box.l + 1, box.length);
    assert.equal(z.zArray[box.i], box.length);
  }

  const cappedKmp = matcher.traceKmp(text, pattern, 3);
  const cappedZ = matcher.traceZ(text, pattern, 3);
  assert.equal(cappedKmp.steps.length, 3);
  assert.equal(cappedKmp.truncatedSteps, true);
  assert.deepEqual(cappedKmp.matches, kmp.matches);
  assert.equal(cappedZ.steps.length, 3);
  assert.equal(cappedZ.truncatedSteps, true);
  assert.deepEqual(cappedZ.matches, z.matches);

  const noBoxTrace = matcher.traceZ('SYNAPSE-EEG-ALPHA', 'DELTA');
  assert.deepEqual(noBoxTrace.matches, []);
  assert.deepEqual(noBoxTrace.zBoxes, []);
  assert.equal(noBoxTrace.comparisons, matcher.searchZ('SYNAPSE-EEG-ALPHA', 'DELTA').comparisons);

  const reuseEndMatch = matcher.traceZ('ababa', 'aba');
  assert.deepEqual(reuseEndMatch.matches, [0, 2]);
  assert.ok(reuseEndMatch.zBoxes.every((b) => b.length >= 1 && b.r >= b.l));
});

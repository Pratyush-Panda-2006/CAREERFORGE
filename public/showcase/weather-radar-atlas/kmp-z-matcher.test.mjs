import test from 'node:test';
import assert from 'node:assert/strict';
import { WeatherRadarAtlasLinearMatcher } from './kmp-z-matcher.js';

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

function createRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

test('computeLps returns exact prefix-suffix table values', () => {
  const m = new WeatherRadarAtlasLinearMatcher();
  assert.deepEqual(m.computeLps(''), []);
  assert.deepEqual(m.computeLps('a'), [0]);
  assert.deepEqual(m.computeLps('aaaa'), [0, 1, 2, 3]);
  assert.deepEqual(m.computeLps('abcde'), [0, 0, 0, 0, 0]);
  assert.deepEqual(m.computeLps('aabaaac'), [0, 1, 0, 1, 2, 2, 0]);
  assert.deepEqual(m.computeLps('abcdabca'), [0, 0, 0, 0, 1, 2, 3, 1]);
  assert.deepEqual(m.computeLps('aabaabaab'), [0, 1, 0, 1, 2, 3, 4, 5, 6]);
});

test('computeZArray returns exact Z values and valid non-inverted Z-boxes', () => {
  const m = new WeatherRadarAtlasLinearMatcher();

  const empty = m.computeZArray('');
  assert.deepEqual(empty.z, []);
  assert.deepEqual(empty.boxes, []);
  assert.equal(empty.comparisons, 0);

  assert.deepEqual(m.computeZArray('a').z, [0]);
  assert.deepEqual(m.computeZArray('aaaa').z, [0, 3, 2, 1]);
  assert.deepEqual(m.computeZArray('aabxaab').z, [0, 1, 0, 0, 3, 1, 0]);

  const complex = m.computeZArray('aabxaabxcaabxaabxay');
  assert.deepEqual(
    complex.z,
    [0, 1, 0, 0, 4, 1, 0, 0, 0, 8, 1, 0, 0, 5, 1, 0, 0, 1, 0]
  );

  let prevRight = -1;
  for (const box of complex.boxes) {
    assert.ok(box.length > 0, 'Z-box length must be positive');
    assert.equal(box.left, box.index);
    assert.equal(box.right, box.left + box.length - 1);
    assert.ok(box.right >= box.left, 'Z-box must not be inverted');
    assert.equal(complex.z[box.index], box.length);
    assert.ok(box.right > prevRight, 'Recorded Z-box right boundary must strictly increase');
    prevRight = box.right;
  }
});

test('overlapping matches and KMP vs Z parity', () => {
  const m = new WeatherRadarAtlasLinearMatcher();
  const cases = [
    { text: 'ababaababa', pattern: 'aba', expected: [0, 2, 5, 7] },
    { text: 'aaaaaa', pattern: 'aa', expected: [0, 1, 2, 3, 4] },
    { text: 'WX-DBZ-55-DBZ-55-DBZ-62', pattern: 'DBZ-55-DBZ', expected: [3, 10] },
    { text: 'mississippi', pattern: 'issi', expected: [1, 4] },
    { text: 'pattern', pattern: 'pattern', expected: [0] },
    { text: 'a', pattern: 'a', expected: [0] },
    { text: 'hello world', pattern: 'world', expected: [6] },
    { text: 'hello world', pattern: 'hello', expected: [0] }
  ];

  for (const { text, pattern, expected } of cases) {
    const kmp = m.searchKmp(text, pattern);
    const z = m.searchZ(text, pattern);
    assert.deepEqual(kmp.matches, expected, `KMP failed for "${pattern}" in "${text}"`);
    assert.deepEqual(z.matches, expected, `Z failed for "${pattern}" in "${text}"`);
    assert.deepEqual(kmp.matches, z.matches);
    assert.equal(kmp.totalComparisons, kmp.buildComparisons + kmp.comparisons);
  }
});

test('no-match, empty, and oversized pattern inputs return empty arrays', () => {
  const m = new WeatherRadarAtlasLinearMatcher();
  const noMatchCases = [
    ['abcdef', 'xyz'],
    ['CALM-1018HPA-NORTH', 'TORNADO'],
    ['', 'abc'],
    ['ab', 'abcd'],
    ['abc', ''],
    ['', '']
  ];

  for (const [text, pattern] of noMatchCases) {
    const kmp = m.searchKmp(text, pattern);
    const z = m.searchZ(text, pattern);
    assert.deepEqual(kmp.matches, []);
    assert.deepEqual(z.matches, []);
  }
});

test('Z-Algorithm handles embedded sentinel null bytes cleanly with KMP parity', () => {
  const m = new WeatherRadarAtlasLinearMatcher();
  const text = 'echo\u0000echo\u0000\uFFFFecho';
  const pattern = 'echo\u0000echo';
  const kmp = m.searchKmp(text, pattern);
  const z = m.searchZ(text, pattern);
  assert.deepEqual(kmp.matches, [0]);
  assert.deepEqual(z.matches, kmp.matches);
  assert.notEqual(z.sentinel, '\u0000');
  assert.notEqual(z.sentinel, '\uFFFF');
  assert.ok(!text.includes(z.sentinel) && !pattern.includes(z.sentinel));
});

test('randomized parity against brute-force and linear comparison bounds', () => {
  const m = new WeatherRadarAtlasLinearMatcher();
  const rng = createRng(8045);
  const alphabets = ['ab', 'abc', '01'];

  for (let trial = 0; trial < 120; trial += 1) {
    const alpha = alphabets[trial % alphabets.length];
    const n = Math.floor(rng() * 60);
    const patLen = 1 + Math.floor(rng() * 8);
    let text = '';
    let pattern = '';
    for (let i = 0; i < n; i += 1) text += alpha[Math.floor(rng() * alpha.length)];
    for (let j = 0; j < patLen; j += 1) pattern += alpha[Math.floor(rng() * alpha.length)];

    const expected = bruteForceMatches(text, pattern);
    const kmp = m.searchKmp(text, pattern);
    const z = m.searchZ(text, pattern);

    assert.deepEqual(kmp.matches, expected);
    assert.deepEqual(z.matches, expected);
    assert.ok(kmp.comparisons <= 2 * text.length, `KMP scan comparisons exceeded 2n on trial ${trial}`);
    assert.ok(kmp.buildComparisons <= 2 * pattern.length, `KMP LPS comparisons exceeded 2m on trial ${trial}`);
    assert.ok(z.comparisons <= 2 * (text.length + pattern.length + 1), `Z comparisons exceeded 2(n+m+1) on trial ${trial}`);
  }
});

test('traceSteps matches core results and records chronological steps', () => {
  const m = new WeatherRadarAtlasLinearMatcher();
  const traced = m.traceSteps('ABABAABABA', 'ABA');
  const kmp = m.searchKmp('ABABAABABA', 'ABA');
  const z = m.searchZ('ABABAABABA', 'ABA');

  assert.deepEqual(traced.kmp.matches, kmp.matches);
  assert.deepEqual(traced.z.matches, z.matches);
  assert.equal(traced.kmp.totalComparisons, kmp.totalComparisons);
  assert.equal(traced.z.comparisons, z.comparisons);
  assert.ok(traced.kmpSteps.length > 0);
  assert.ok(traced.zSteps.length > 0);
  assert.equal(traced.kmpSteps[traced.kmpSteps.length - 1].totalComparisons, kmp.totalComparisons);
  assert.equal(traced.zSteps[traced.zSteps.length - 1].comparisons, z.comparisons);
  assert.ok(traced.zSteps.some((step) => step.outcome === 'box-expand'));
  assert.ok(traced.zSteps.some((step) => step.outcome === 'pattern-hit'));
});

test('non-string inputs throw TypeError', () => {
  const m = new WeatherRadarAtlasLinearMatcher();
  assert.throws(() => m.computeLps(null), TypeError);
  assert.throws(() => m.computeZArray(123), TypeError);
  assert.throws(() => m.searchKmp(undefined, 'a'), TypeError);
  assert.throws(() => m.searchZ('abc', {}), TypeError);
  assert.throws(() => m.traceSteps(42, 'a'), TypeError);
});

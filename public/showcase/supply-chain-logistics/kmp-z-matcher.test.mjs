import test from 'node:test';
import assert from 'node:assert/strict';
import { SupplyChainLogisticsLinearMatcher } from './kmp-z-matcher.js';

function naiveFindAll(text, pattern) {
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
    while (i + k < n && str[k] === str[i + k]) {
      k += 1;
    }
    z[i] = k;
  }
  return z;
}

test('overlapping matches and KMP vs Z parity', () => {
  const matcher = new SupplyChainLogisticsLinearMatcher();
  const cases = [
    { text: 'ababaababa', pattern: 'aba', expected: [0, 2, 5, 7] },
    { text: 'aaaaaa', pattern: 'aaa', expected: [0, 1, 2, 3] },
    { text: 'ababababa', pattern: 'ababa', expected: [0, 2, 4] },
    { text: 'SKU-ABABAABABA-PORT-ABABA', pattern: 'ABA', expected: [4, 6, 9, 11, 20, 22] },
  ];

  for (const { text, pattern, expected } of cases) {
    const kmp = matcher.searchKmp(text, pattern);
    const z = matcher.searchZ(text, pattern);
    assert.deepEqual(kmp.matches, expected, `KMP mismatch for "${pattern}" in "${text}"`);
    assert.deepEqual(z.matches, kmp.matches, `Z parity mismatch for "${pattern}" in "${text}"`);
  }
});

test('computeLps exact prefix-suffix table values', () => {
  const matcher = new SupplyChainLogisticsLinearMatcher();
  assert.deepEqual(matcher.computeLps(''), []);
  assert.deepEqual(matcher.computeLps('a'), [0]);
  assert.deepEqual(matcher.computeLps('aaaa'), [0, 1, 2, 3]);
  assert.deepEqual(matcher.computeLps('aabaaac'), [0, 1, 0, 1, 2, 2, 0]);
  assert.deepEqual(matcher.computeLps('abcdabca'), [0, 0, 0, 0, 1, 2, 3, 1]);
  assert.deepEqual(matcher.computeLps('abacababc'), [0, 0, 1, 0, 1, 2, 3, 2, 0]);
});

test('computeZArray exact values and linear comparison bounds', () => {
  const matcher = new SupplyChainLogisticsLinearMatcher();
  const samples = ['', 'x', 'aabxaab', 'aaaaaa', 'ababa', 'abacababc', 'aabaabaab'];

  for (const sample of samples) {
    const res = matcher.computeZArray(sample);
    assert.deepEqual(res.z, naiveZArray(sample), `Z-array mismatch for "${sample}"`);
    assert.ok(
      res.comparisons <= Math.max(0, 2 * sample.length),
      `Expected linear comparisons <= 2n for "${sample}", got ${res.comparisons}`,
    );
  }

  assert.deepEqual(matcher.computeZArray('aabxaab').z, [0, 1, 0, 0, 3, 1, 0]);
  assert.deepEqual(matcher.computeZArray('aaaaaa').z, [0, 5, 4, 3, 2, 1]);
});

test('no-match, empty, and boundary inputs return accurate empty or edge matches', () => {
  const matcher = new SupplyChainLogisticsLinearMatcher();

  const noMatchCases = [
    ['abcdef', 'xyz'],
    ['short', 'much-longer-pattern'],
    ['', 'abc'],
    ['abc', ''],
    ['', ''],
  ];

  for (const [text, pattern] of noMatchCases) {
    const kmp = matcher.searchKmp(text, pattern);
    const z = matcher.searchZ(text, pattern);
    assert.deepEqual(kmp.matches, []);
    assert.deepEqual(z.matches, []);
  }

  assert.deepEqual(matcher.searchKmp('CONTAINER', 'CONTAINER').matches, [0]);
  assert.deepEqual(matcher.searchZ('CONTAINER', 'CONTAINER').matches, [0]);
  assert.deepEqual(matcher.searchKmp('PORT-42', 'PORT').matches, [0]);
  assert.deepEqual(matcher.searchZ('PORT-42', 'PORT').matches, [0]);
  assert.deepEqual(matcher.searchKmp('PORT-42', '-42').matches, [4]);
  assert.deepEqual(matcher.searchZ('PORT-42', '-42').matches, [4]);
});

test('handles sentinel null character safely without false matches', () => {
  const matcher = new SupplyChainLogisticsLinearMatcher();
  const text = 'A\u0000B\u0000AB\u0000A';
  const pattern = 'A\u0000B';
  const expected = naiveFindAll(text, pattern);
  const kmp = matcher.searchKmp(text, pattern);
  const z = matcher.searchZ(text, pattern);

  assert.deepEqual(kmp.matches, expected);
  assert.deepEqual(z.matches, expected);
});

test('randomized parity check against naive matcher with O(n + m) comparison bounds', () => {
  const matcher = new SupplyChainLogisticsLinearMatcher();
  let seed = 0x5eed1234;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed;
  };
  const alphabet = ['a', 'b', 'c'];

  for (let trial = 0; trial < 200; trial += 1) {
    const textLen = nextRand() % 45;
    const patLen = 1 + (nextRand() % 8);
    let text = '';
    let pattern = '';
    for (let i = 0; i < textLen; i += 1) text += alphabet[nextRand() % alphabet.length];
    for (let i = 0; i < patLen; i += 1) pattern += alphabet[nextRand() % alphabet.length];

    const expected = naiveFindAll(text, pattern);
    const kmp = matcher.searchKmp(text, pattern);
    const z = matcher.searchZ(text, pattern);

    assert.deepEqual(kmp.matches, expected, `KMP failed on trial ${trial}`);
    assert.deepEqual(z.matches, expected, `Z failed on trial ${trial}`);
    assert.ok(kmp.comparisons <= 2 * text.length, `KMP exceeded 2n on trial ${trial}`);
    assert.ok(
      z.comparisons <= 2 * (text.length + pattern.length + 1),
      `Z exceeded 2(n+m+1) on trial ${trial}`,
    );
  }
});

test('traceKmp and traceZ match core search results and maintain valid Z-box invariants', () => {
  const matcher = new SupplyChainLogisticsLinearMatcher();
  const text = 'SKU-ABABAABABA-PORT-ABABA';
  const pattern = 'ABABA';

  const kmp = matcher.searchKmp(text, pattern);
  const z = matcher.searchZ(text, pattern);
  const kmpTrace = matcher.traceKmp(text, pattern);
  const zTrace = matcher.traceZ(text, pattern);

  assert.deepEqual(kmpTrace.matches, kmp.matches);
  assert.deepEqual(kmpTrace.lps, kmp.lps);
  assert.equal(kmpTrace.searchComparisons, kmp.comparisons);
  assert.equal(kmpTrace.totalComparisons, kmpTrace.preprocessingComparisons + kmp.comparisons);
  assert.ok(kmpTrace.steps.length > 0);

  assert.deepEqual(zTrace.matches, z.matches);
  assert.deepEqual(zTrace.zArray, z.zArray);
  assert.equal(zTrace.comparisons, z.comparisons);
  assert.ok(zTrace.steps.length > 0);

  for (const box of zTrace.zBoxes) {
    assert.ok(box.l >= 1 && box.l <= box.r && box.r < zTrace.combined.length);
    assert.equal(box.length, box.r - box.l + 1);
    assert.equal(
      zTrace.combined.slice(0, box.length),
      zTrace.combined.slice(box.l, box.r + 1),
    );
  }

  // Ensure no empty or bogus Z-boxes on boundary case
  const edgeTrace = matcher.traceZ('xyz', 'abc');
  assert.deepEqual(edgeTrace.matches, []);
  for (const box of edgeTrace.zBoxes) {
    assert.ok(box.length > 0 && box.l <= box.r);
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { EcommerceStoreLinearMatcher } from './kmp-z-matcher.js';

const matcher = new EcommerceStoreLinearMatcher();

function expectMatches(text, pattern, expected) {
  assert.deepEqual(matcher.searchKmp(text, pattern).matches, expected);
  assert.deepEqual(matcher.searchZ(text, pattern).matches, expected);
}

test('LPS and Z arrays give the longest border and prefix match at each index', () => {
  for (const [input, lps, z] of [
    ['', [], []],
    ['A', [0], [0]],
    ['AAAA', [0, 1, 2, 3], [0, 3, 2, 1]],
    ['ABABACA', [0, 0, 1, 2, 3, 0, 1], [0, 0, 3, 0, 1, 0, 1]],
    ['aabxaab', [0, 1, 0, 0, 1, 2, 3], [0, 1, 0, 0, 3, 1, 0]],
  ]) {
    assert.deepEqual(matcher.computeLps(input), lps);
    assert.deepEqual(matcher.computeZArray(input), z);
  }
  assert.deepEqual(matcher.searchZ('ABA', 'AB').zArray, [0, 0, 0, 2, 0, 1]);
});

test('both matchers retain overlaps and include matches at either boundary', () => {
  expectMatches('SKU-ABABABA / SKU-ABA', 'ABA', [4, 6, 8, 18]);
  expectMatches('AAAAA', 'AAA', [0, 1, 2]);
  expectMatches('ABABA', 'ABA', [0, 2]);
  expectMatches('cart', 'cart', [0]);
  expectMatches('AABAA', 'A', [0, 1, 3, 4]);
});

test('absent, longer, case-mismatched and empty queries have no matches', () => {
  for (const [text, pattern] of [
    ['checkout', 'cart'], ['SKU', 'SKU-A'], ['Sku', 'sku'], ['', 'A'], ['ABC', ''], ['', ''],
  ]) expectMatches(text, pattern, []);
});

test('literal separators, control characters and UTF-16 offsets are preserved', () => {
  expectMatches('A$A$A', 'A$A', [0, 2]);
  expectMatches('a\0a\0a', '\0a', [1, 3]);
  expectMatches(' 📦📦📦\n', '📦📦', [1, 3]);
  expectMatches('A\n A\n ', '\n ', [1, 4]);
});

test('counters count actual comparisons and trace the same execution as the result', () => {
  const kmp = [];
  const z = [];
  const text = 'aaa';
  const pattern = 'aa';
  const joined = ['a', 'a', Symbol('boundary'), 'a', 'a', 'a'];
  const kmpResult = matcher.searchKmp(text, pattern, step => kmp.push(step));
  const zResult = matcher.searchZ(text, pattern, step => z.push(step));
  assert.equal(kmpResult.comparisons, 4); // One prefix comparison and three scan comparisons.
  assert.equal(zResult.comparisons, 7);
  assert.equal(kmp.length, kmpResult.comparisons);
  assert.equal(z.length, zResult.comparisons);
  for (const step of kmp) {
    const source = step.phase === 'LPS' ? pattern : text;
    assert.equal(step.equal, source[step.right] === pattern[step.left]);
  }
  assert.deepEqual(kmp.filter(step => step.match != null).map(step => step.match), [0, 1]);
  let lastEnd = 0;
  for (const step of z) {
    assert.equal(step.equal, joined[step.left] === joined[step.right]);
    assert.ok(step.boxEnd >= lastEnd);
    assert.deepEqual(joined.slice(step.boxStart, step.boxEnd), joined.slice(0, step.boxEnd - step.boxStart));
    lastEnd = step.boxEnd;
  }
});

test('KMP and Z agree with an independent search on every short binary input', () => {
  const words = [''];
  for (let length = 1; length <= 6; length++) {
    for (const prefix of words.filter(word => word.length === length - 1)) {
      words.push(prefix + 'A', prefix + 'B');
    }
  }
  for (const text of words) {
    for (const pattern of words) {
      const expected = [];
      if (pattern.length) {
        for (let i = 0; i + pattern.length <= text.length; i++) {
          if (text.startsWith(pattern, i)) expected.push(i);
        }
      }
      expectMatches(text, pattern, expected);
    }
  }
});

test('repetitive near-matches and dense overlaps stay within a linear comparison bound', () => {
  const text = 'a'.repeat(12_000) + 'b';
  for (const pattern of ['a'.repeat(160) + 'b', 'a'.repeat(160)]) {
    const kmp = matcher.searchKmp(text, pattern);
    const z = matcher.searchZ(text, pattern);
    assert.deepEqual(kmp.matches, z.matches);
    assert.equal(kmp.matches.length, pattern.endsWith('b') ? 1 : 11_841);
    assert.ok(kmp.comparisons <= 2 * (text.length + pattern.length));
    assert.ok(z.comparisons <= 2 * (text.length + pattern.length + 1));
  }
});

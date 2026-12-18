import test from 'node:test';
import assert from 'node:assert/strict';
import { GamingEsportsHubSuffixIndex } from './suffix-array-lcp.js';

test('lexicographical suffix ordering', () => {
  const idx = new GamingEsportsHubSuffixIndex('banana');
  assert.deepEqual(idx.sa, [5, 3, 1, 0, 4, 2]);
});

test('Kasai LCP correctness', () => {
  const idx = new GamingEsportsHubSuffixIndex('banana');
  assert.deepEqual(idx.lcp, [0, 1, 3, 0, 0, 2]);
  assert.equal(idx.longestRepeatedSubstring(), 'ana');
});

test('multi-occurrence binary search', () => {
  const idx = new GamingEsportsHubSuffixIndex('abracadabra');
  assert.deepEqual(idx.search('abra'), [0, 7]);
  assert.deepEqual(idx.search('a'), [0, 3, 5, 7, 10]);
  assert.deepEqual(idx.search('xyz'), []);
});

test('distinct substring count', () => {
  const idx = new GamingEsportsHubSuffixIndex('aba');
  // Substrings: a, b, ab, ba, aba -> 5
  assert.equal(idx.distinctSubstringCount(), 5);
});

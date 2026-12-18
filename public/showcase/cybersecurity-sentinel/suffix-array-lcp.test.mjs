import test from 'node:test';
import assert from 'node:assert/strict';
import { CybersecuritySentinelSuffixIndex } from './suffix-array-lcp.js';

test('CybersecuritySentinelSuffixIndex computes SA, Kasai LCP, multi-occurrence search, and distinct substrings', () => {
  const idx = new CybersecuritySentinelSuffixIndex();
  idx.buildSuffixArray('banana');
  idx.buildLcpArray();
  assert.deepEqual(idx.sa, [5, 3, 1, 0, 4, 2]);
  assert.deepEqual(idx.lcp, [1, 3, 0, 0, 2, 0]);
  assert.deepEqual(idx.search('ana'), [1, 3]);
  assert.equal(idx.longestRepeatedSubstring(), 'ana');
  assert.equal(idx.countDistinctSubstrings(), 15);
});

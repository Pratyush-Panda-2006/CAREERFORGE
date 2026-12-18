import test from 'node:test';
import assert from 'node:assert/strict';
import { EdtechAcademySuffixIndex } from './suffix-array-lcp.js';

test('EdtechAcademySuffixIndex computes SA, Kasai LCP, multi-occurrence search, and distinct substrings', () => {
  const idx = new EdtechAcademySuffixIndex();
  idx.buildSuffixArray('banana');
  idx.buildLcpArray();
  assert.deepEqual(idx.sa, [5, 3, 1, 0, 4, 2]);
  assert.deepEqual(idx.lcp, [1, 3, 0, 0, 2, 0]);
  assert.deepEqual(idx.search('ana'), [1, 3]);
  assert.equal(idx.longestRepeatedSubstring(), 'ana');
  assert.equal(idx.countDistinctSubstrings(), 15);
});

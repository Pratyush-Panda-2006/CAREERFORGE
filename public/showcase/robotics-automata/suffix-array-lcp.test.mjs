import test from 'node:test';
import assert from 'node:assert/strict';
import { RoboticsAutomataSuffixIndex } from './suffix-array-lcp.js';

test('RoboticsAutomataSuffixIndex builds suffix array, Kasai LCP, finds multi-occurrences, and counts distinct substrings', () => {
  const idx = new RoboticsAutomataSuffixIndex('banana');
  assert.deepEqual(idx.sa, [5, 3, 1, 0, 4, 2]);
  assert.deepEqual(idx.lcp, [1, 3, 0, 0, 2, 0]);
  assert.deepEqual(idx.search('ana'), [1, 3]);
  assert.equal(idx.longestRepeatedSubstring(), 'ana');
  assert.equal(idx.countDistinctSubstrings(), 15);
});

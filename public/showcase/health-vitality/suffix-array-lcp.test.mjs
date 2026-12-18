import test from 'node:test';
import assert from 'node:assert/strict';
import { HealthVitalitySuffixIndex } from './suffix-array-lcp.js';

test('HealthVitalitySuffixIndex builds lexicographically sorted suffix array & Kasai LCP', () => {
  const idx = new HealthVitalitySuffixIndex('banana');
  assert.deepEqual(idx.sa, [5, 3, 1, 0, 4, 2]);
  assert.deepEqual(idx.lcp, [0, 1, 3, 0, 0, 2]);
});

test('HealthVitalitySuffixIndex multi-occurrence binary search', () => {
  const idx = new HealthVitalitySuffixIndex('mississippi');
  assert.deepEqual(idx.search('issi'), [1, 4]);
  assert.deepEqual(idx.search('ss'), [2, 5]);
  assert.deepEqual(idx.search('xyz'), []);
});

test('HealthVitalitySuffixIndex longest repeated substring and distinct substring count', () => {
  const idx = new HealthVitalitySuffixIndex('banana');
  const lrs = idx.longestRepeatedSubstring();
  assert.equal(lrs.substring, 'ana');
  assert.equal(lrs.length, 3);
  assert.deepEqual(lrs.positions, [1, 3]);

  // Distinct substrings of "banana": 6*7/2 - (0+1+3+0+0+2) = 21 - 6 = 15
  assert.equal(idx.distinctSubstringCount(), 15);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { EcommerceStoreLinearMatcher } from './kmp-z-matcher.js';

test('EcommerceStoreLinearMatcher matches overlapping patterns with KMP and Z parity', () => {
  const m = new EcommerceStoreLinearMatcher();
  assert.deepEqual(m.computeLps('ababaca'), [0, 0, 1, 2, 3, 0, 1]);
  assert.deepEqual(m.searchKmp('aaaaa', 'aa'), [0, 1, 2, 3]);
  assert.deepEqual(m.searchZ('aaaaa', 'aa'), [0, 1, 2, 3]);
  assert.deepEqual(m.searchKmp('abcdef', 'xyz'), []);
  assert.deepEqual(m.searchZ('abcdef', 'xyz'), []);
});

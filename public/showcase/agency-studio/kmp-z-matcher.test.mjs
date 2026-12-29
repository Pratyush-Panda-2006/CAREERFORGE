import test from 'node:test';
import assert from 'node:assert/strict';
import { AgencyStudioLinearMatcher } from './kmp-z-matcher.js';

test('AgencyStudioLinearMatcher matches overlapping patterns with KMP and Z parity', () => {
  const m = new AgencyStudioLinearMatcher();
  assert.deepEqual(m.computeLps('ababaca'), [0, 0, 1, 2, 3, 0, 1]);
  assert.deepEqual(m.searchKmp('aaaaa', 'aa'), [0, 1, 2, 3]);
  assert.deepEqual(m.searchZ('aaaaa', 'aa'), [0, 1, 2, 3]);
  assert.deepEqual(m.searchKmp('abcdef', 'xyz'), []);
  assert.deepEqual(m.searchZ('abcdef', 'xyz'), []);
});

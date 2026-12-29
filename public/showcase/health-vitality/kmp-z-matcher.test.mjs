import test from 'node:test';
import assert from 'node:assert/strict';
import { HealthVitalityLinearMatcher } from './kmp-z-matcher.js';

test('HealthVitalityLinearMatcher matches overlapping patterns with KMP and Z parity', () => {
  const m = new HealthVitalityLinearMatcher();
  assert.deepEqual(m.computeLps('ababaca'), [0, 0, 1, 2, 3, 0, 1]);
  assert.deepEqual(m.searchKmp('aaaaa', 'aa'), [0, 1, 2, 3]);
  assert.deepEqual(m.searchZ('aaaaa', 'aa'), [0, 1, 2, 3]);
  assert.deepEqual(m.searchKmp('abcdef', 'xyz'), []);
  assert.deepEqual(m.searchZ('abcdef', 'xyz'), []);
});

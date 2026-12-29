import test from 'node:test';
import assert from 'node:assert/strict';
import { FitnessCrossfitProLinearMatcher } from './kmp-z-matcher.js';

test('overlapping matches and KMP vs Z parity', () => {
  const m = new FitnessCrossfitProLinearMatcher();
  const kmp = m.searchKmp('ababaababa', 'aba');
  const z = m.searchZ('ababaababa', 'aba');
  assert.deepEqual(kmp.matches, [0, 2, 5, 7]);
  assert.deepEqual(z.matches, kmp.matches);
});

test('computeLps and computeZArray exact values', () => {
  const m = new FitnessCrossfitProLinearMatcher();
  assert.deepEqual(m.computeLps('aabaaac'), [0, 1, 0, 1, 2, 2, 0]);
  assert.deepEqual(m.computeZArray('aabxaab').z, [0, 1, 0, 0, 3, 1, 0]);
});

test('no-match inputs return empty match arrays', () => {
  const m = new FitnessCrossfitProLinearMatcher();
  assert.deepEqual(m.searchKmp('abcdef', 'xyz').matches, []);
  assert.deepEqual(m.searchZ('abcdef', 'xyz').matches, []);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { CybersecuritySentinelRopeBuffer } from './rope-text-buffer.js';

test('CybersecuritySentinelRopeBuffer matches native String across split, insert, delete, charAt, and slice', () => {
  let native = 'AlphaBetaGammaDeltaEpsilon';
  const rope = new CybersecuritySentinelRopeBuffer(native, 4);

  assert.equal(rope.toString(), native);
  assert.equal(rope.charAt(5), native.charAt(5));

  rope.insert(9, '_MID_');
  native = native.slice(0, 9) + '_MID_' + native.slice(9);
  assert.equal(rope.toString(), native);

  rope.delete(4, 12);
  native = native.slice(0, 4) + native.slice(12);
  assert.equal(rope.toString(), native);
  assert.equal(rope.slice(2, 10), native.slice(2, 10));
});

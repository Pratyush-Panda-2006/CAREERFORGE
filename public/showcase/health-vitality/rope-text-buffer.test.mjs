import test from 'node:test';
import assert from 'node:assert/strict';
import { HealthVitalityRopeBuffer } from './rope-text-buffer.js';

test('HealthVitalityRopeBuffer insert, delete, slice, charAt match native String', () => {
  const initial = 'HealthVitalityCoreEngine';
  const rope = new HealthVitalityRopeBuffer(initial, 6);
  let ref = initial;

  rope.insert(6, '_ECG_');
  ref = ref.slice(0, 6) + '_ECG_' + ref.slice(6);
  assert.equal(rope.toString(), ref);

  rope.delete(10, 15);
  ref = ref.slice(0, 10) + ref.slice(15);
  assert.equal(rope.toString(), ref);

  assert.equal(rope.slice(2, 12), ref.slice(2, 12));
  assert.equal(rope.charAt(4), ref.charAt(4));
});

test('HealthVitalityRopeBuffer large-string equivalence', () => {
  const chunk = '0123456789abcdef';
  const big = chunk.repeat(40);
  const rope = new HealthVitalityRopeBuffer(big, 16);
  assert.equal(rope.toString(), big);
  assert.equal(rope.slice(100, 250), big.slice(100, 250));
});

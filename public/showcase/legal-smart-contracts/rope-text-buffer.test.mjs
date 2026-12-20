import test from 'node:test';
import assert from 'node:assert/strict';
import { LegalSmartContractsRopeBuffer } from './rope-text-buffer.js';

test('LegalSmartContractsRopeBuffer matches native String across split, insert, delete, charAt, and slice', () => {
  const base = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const rope = new LegalSmartContractsRopeBuffer(base, 4);
  assert.equal(rope.toString(), base);
  assert.equal(rope.charAt(10), 'k');

  rope.insert(10, '[MID]');
  const expected1 = base.slice(0, 10) + '[MID]' + base.slice(10);
  assert.equal(rope.toString(), expected1);
  assert.equal(rope.slice(8, 17), expected1.slice(8, 17));

  rope.delete(10, 15);
  assert.equal(rope.toString(), base);
});

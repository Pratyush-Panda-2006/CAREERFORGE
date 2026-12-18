import test from 'node:test';
import assert from 'node:assert/strict';
import { SaasLaunchpadRopeBuffer } from './rope-text-buffer.js';
test('SaasLaunchpadRopeBuffer insert/delete/slice', () => {
  const r = new SaasLaunchpadRopeBuffer('HelloWorld', 4); r.insert(5, '_'); assert.equal(r.toString(), 'Hello_World');
  r.delete(5, 6); assert.equal(r.slice(0, 5), 'Hello'); assert.equal(r.charAt(5), 'W');
});

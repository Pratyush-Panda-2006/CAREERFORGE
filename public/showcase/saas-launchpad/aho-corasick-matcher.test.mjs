import test from 'node:test';
import assert from 'node:assert/strict';
import { SaasLaunchpadAhoCorasick } from './aho-corasick-matcher.js';
test('SaasLaunchpadAhoCorasick overlapping patterns', () => {
  const ac = new SaasLaunchpadAhoCorasick(); ac.addPattern(''); ['he','she','hers','his'].forEach((p) => ac.addPattern(p));
  assert.deepEqual(ac.search('ushers').map((h) => `${h.pattern}@${h.index}`).sort(), ['he@2','hers@2','she@1']);
});

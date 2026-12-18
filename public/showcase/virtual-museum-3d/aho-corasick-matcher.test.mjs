import test from 'node:test';
import assert from 'node:assert/strict';
import { VirtualMuseum3dAhoCorasick } from './aho-corasick-matcher.js';
test('VirtualMuseum3dAhoCorasick locates overlapping, prefix, and suffix patterns and ignores empty patterns', () => {
  const ac = new VirtualMuseum3dAhoCorasick();
  ac.addPattern('');
  ['he', 'she', 'hers', 'his'].forEach((p) => ac.addPattern(p));
  ac.buildFailureLinks();
  const hits = ac.search('ushers');
  const summary = hits.map((h) => `${h.pattern}@${h.index}`).sort();
  assert.deepEqual(summary, ['he@2', 'hers@2', 'she@1']);
});

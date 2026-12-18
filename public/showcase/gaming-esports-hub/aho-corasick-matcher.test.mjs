import test from 'node:test';
import assert from 'node:assert/strict';
import { GamingEsportsHubAhoCorasick } from './aho-corasick-matcher.js';
test('GamingEsportsHubAhoCorasick locates overlapping, prefix, and suffix patterns and ignores empty patterns', () => {
  const ac = new GamingEsportsHubAhoCorasick(); ac.addPattern('');
  ['he', 'she', 'hers', 'his'].forEach((p) => ac.addPattern(p));
  ac.buildFailureLinks();
  const summary = ac.search('ushers').map((h) => `${h.pattern}@${h.index}`).sort();
  assert.deepEqual(summary, ['he@2', 'hers@2', 'she@1']);
});

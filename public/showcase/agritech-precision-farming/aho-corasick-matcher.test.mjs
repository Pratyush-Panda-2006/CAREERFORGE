import test from 'node:test';
import assert from 'node:assert/strict';
import { AgritechPrecisionFarmingAhoCorasick } from './aho-corasick-matcher.js';

test('AgritechPrecisionFarmingAhoCorasick finds overlapping patterns and guards empty patterns', () => {
  const ac = new AgritechPrecisionFarmingAhoCorasick();
  assert.equal(ac.addPattern(''), false);
  ['he', 'she', 'hers', 'his'].forEach((p) => assert.equal(ac.addPattern(p), true));
  ac.buildFailureLinks();

  const hits = ac.search('ahishers');
  assert.deepEqual(hits, [
    { pattern: 'his', index: 1 },
    { pattern: 'she', index: 3 },
    { pattern: 'he', index: 4 },
    { pattern: 'hers', index: 4 }
  ]);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { GamingEsportsHubTagInput } from './tag-input-chips.js';

test('GamingEsportsHubTagInput enforces case-insensitive duplicate guard and maxTags', () => {
  const input = new GamingEsportsHubTagInput({ suggestions: ['FPS', 'MOBA', 'CS2'], maxTags: 2 });
  assert.equal(input.addTag('FPS').added, true);
  assert.equal(input.addTag('fps').added, false);
  assert.equal(input.addTag('MOBA').added, true);
  assert.equal(input.addTag('CS2').reason, 'max_limit');
});

test('GamingEsportsHubTagInput filters unselected suggestions and removes tags', () => {
  const input = new GamingEsportsHubTagInput({ suggestions: ['FPS', 'MOBA', 'Valorant'] });
  input.addTag('FPS');
  assert.deepEqual(input.filterSuggestions(''), ['MOBA', 'Valorant']);
  assert.deepEqual(input.filterSuggestions('val'), ['Valorant']);
  assert.equal(input.removeTag(0), 'FPS');
  assert.deepEqual(input.getTags(), []);
});

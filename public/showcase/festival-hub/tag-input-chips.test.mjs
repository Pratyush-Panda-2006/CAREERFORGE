import test from 'node:test';
import assert from 'node:assert/strict';
import { FestivalHubTagInput } from './tag-input-chips.js';

test('FestivalHubTagInput prevents case-insensitive duplicates and filters suggestions', () => {
  const input = new FestivalHubTagInput({ maxTags: 3 });
  assert.equal(input.addTag('Indie-Rock').added, true);
  assert.equal(input.addTag('indie-rock').added, false);
  assert.equal(input.addTag('indie-rock').reason, 'duplicate');

  const suggestions = input.filterSuggestions('indie');
  assert.deepEqual(suggestions, []);

  assert.equal(input.addTag('electronic').added, true);
  assert.equal(input.addTag('acoustic').added, true);
  assert.equal(input.addTag('jazz').reason, 'max-reached');

  input.removeTag(0);
  assert.deepEqual(input.getTags(), ['electronic', 'acoustic']);
});

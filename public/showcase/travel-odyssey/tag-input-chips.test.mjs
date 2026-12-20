import test from 'node:test';
import assert from 'node:assert/strict';
import { TravelOdysseyTagInput } from './tag-input-chips.js';

test('TravelOdysseyTagInput enforces case-insensitive duplicate guard and maxTags', () => {
  const input = new TravelOdysseyTagInput({ suggestions: ['Tokyo', 'Kyoto', 'Paris'], maxTags: 2 });
  assert.equal(input.addTag('Tokyo').added, true);
  assert.equal(input.addTag('tokyo').added, false);
  assert.equal(input.addTag('Kyoto').added, true);
  assert.equal(input.addTag('Paris').reason, 'max_limit');
});

test('TravelOdysseyTagInput filters unselected suggestions and removes tags', () => {
  const input = new TravelOdysseyTagInput({ suggestions: ['Tokyo', 'Kyoto', 'Paris'] });
  input.addTag('Tokyo');
  assert.deepEqual(input.filterSuggestions(''), ['Kyoto', 'Paris']);
  assert.deepEqual(input.filterSuggestions('kyo'), ['Kyoto']);
  assert.equal(input.removeTag(0), 'Tokyo');
  assert.deepEqual(input.getTags(), []);
});

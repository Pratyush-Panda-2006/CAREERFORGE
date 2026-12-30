import test from 'node:test';
import assert from 'node:assert/strict';
import { CulinaryBistroTagInput, normalizeLabel, tagKey, tokenize, DEFAULT_SUGGESTIONS, DIET_TAGS } from './tag-input-chips.js';

test('normalizeLabel trims, collapses spaces and strips leading hashes', () => {
  assert.equal(normalizeLabel('  chef   special '), 'chef special');
  assert.equal(normalizeLabel('#vegan'), 'vegan');
  assert.equal(normalizeLabel('##  spicy'), 'spicy');
  assert.equal(normalizeLabel(null), '');
  assert.equal(normalizeLabel(undefined), '');
  assert.equal(normalizeLabel(7), '7');
});

test('tagKey is case-insensitive', () => {
  assert.equal(tagKey(' Gluten-Free '), 'gluten-free');
});

test('tokenize splits on commas, semicolons and newlines and drops empties', () => {
  assert.deepEqual(tokenize('a, b;c\nd,, ,e'), ['a', 'b', 'c', 'd', 'e']);
  assert.deepEqual(tokenize(''), []);
  assert.deepEqual(tokenize(null), []);
  assert.deepEqual(tokenize(' , ; '), []);
});

test('addTag adds, trims and returns true', () => {
  const w = new CulinaryBistroTagInput();
  assert.equal(w.addTag('  seasonal  '), true);
  assert.deepEqual(w.getTags(), ['seasonal']);
  assert.equal(w.lastReason, null);
});

test('addTag rejects empty and whitespace-only input', () => {
  const w = new CulinaryBistroTagInput();
  assert.equal(w.addTag(''), false);
  assert.equal(w.lastReason, 'empty');
  assert.equal(w.addTag('   '), false);
  assert.equal(w.addTag(null), false);
  assert.equal(w.addTag('#'), false);
  assert.deepEqual(w.getTags(), []);
});

test('duplicates are rejected case-insensitively and keep the first casing', () => {
  const w = new CulinaryBistroTagInput();
  assert.equal(w.addTag('Vegan'), true);
  assert.equal(w.addTag('vegan'), false);
  assert.equal(w.lastReason, 'duplicate');
  assert.equal(w.addTag(' VEGAN '), false);
  assert.equal(w.addTag('#vegan'), false);
  assert.deepEqual(w.getTags(), ['Vegan']);
});

test('addTag enforces the max length at the boundary', () => {
  const w = new CulinaryBistroTagInput({ maxLength: 5 });
  assert.equal(w.addTag('abcdef'), false);
  assert.equal(w.lastReason, 'too-long');
  assert.equal(w.addTag('abcde'), true);
});

test('addTag enforces the limit and frees a slot after removal', () => {
  const w = new CulinaryBistroTagInput({ maxTags: 2 });
  assert.equal(w.addTag('a'), true);
  assert.equal(w.addTag('b'), true);
  assert.equal(w.isFull, true);
  assert.equal(w.addTag('c'), false);
  assert.equal(w.lastReason, 'limit');
  w.removeTag(0);
  assert.equal(w.remaining, 1);
  assert.equal(w.addTag('c'), true);
  assert.deepEqual(w.getTags(), ['b', 'c']);
});

test('default limit is 6 and default length is 20', () => {
  const w = new CulinaryBistroTagInput();
  for (let i = 0; i < 10; i++) w.addTag(`t${i}`);
  assert.equal(w.getTags().length, 6);
  assert.equal(w.maxLength, 20);
  assert.equal(w.addTag('x'.repeat(21)), false);
});

test('a full widget reports limit before duplicate for a repeated tag', () => {
  const w = new CulinaryBistroTagInput({ maxTags: 1, initial: ['a'] });
  assert.equal(w.addTag('A'), false);
  assert.equal(w.lastReason, 'limit');
});

test('removeTag removes by index and returns the label', () => {
  const w = new CulinaryBistroTagInput({ initial: ['a', 'b', 'c'] });
  assert.equal(w.removeTag(1), 'b');
  assert.deepEqual(w.getTags(), ['a', 'c']);
});

test('removeTag ignores invalid indexes', () => {
  const w = new CulinaryBistroTagInput({ initial: ['a', 'b'] });
  assert.equal(w.removeTag(-1), null);
  assert.equal(w.removeTag(2), null);
  assert.equal(w.removeTag(0.5), null);
  assert.equal(w.removeTag('0'), null);
  assert.equal(w.removeTag(NaN), null);
  assert.deepEqual(w.getTags(), ['a', 'b']);
});

test('removeLast mimics backspace and is safe on an empty list', () => {
  const w = new CulinaryBistroTagInput({ initial: ['a', 'b'] });
  assert.equal(w.removeLast(), 'b');
  assert.equal(w.removeLast(), 'a');
  assert.equal(w.removeLast(), null);
  assert.deepEqual(w.getTags(), []);
});

test('addMany handles a pasted list and reports each rejection', () => {
  const w = new CulinaryBistroTagInput({ maxTags: 3 });
  const r = w.addMany('vegan, VEGAN, spicy, raw, truffle');
  assert.deepEqual(r.added, ['vegan', 'spicy', 'raw']);
  assert.deepEqual(r.rejected, [
    { label: 'VEGAN', reason: 'duplicate' },
    { label: 'truffle', reason: 'limit' }
  ]);
});

test('getTags returns a copy', () => {
  const w = new CulinaryBistroTagInput({ initial: ['a'] });
  w.getTags().push('x');
  assert.deepEqual(w.getTags(), ['a']);
});

test('filterSuggestions: empty query lists suggestions, capped', () => {
  const w = new CulinaryBistroTagInput({ suggestions: ['a1', 'a2', 'a3'], maxSuggestions: 2 });
  assert.deepEqual(w.filterSuggestions(''), ['a1', 'a2']);
  assert.deepEqual(w.filterSuggestions(undefined), ['a1', 'a2']);
});

test('filterSuggestions ranks prefix matches before substring matches', () => {
  const w = new CulinaryBistroTagInput({ suggestions: ['house-made', 'cheese-board', 'chef-special', 'chicken'] });
  assert.deepEqual(w.filterSuggestions('che'), ['cheese-board', 'chef-special']);
  assert.deepEqual(w.filterSuggestions('ch'), ['cheese-board', 'chef-special', 'chicken']);
  assert.deepEqual(w.filterSuggestions('ma'), ['house-made']);
});

test('filterSuggestions is case-insensitive and hides tags already used', () => {
  const w = new CulinaryBistroTagInput({ suggestions: ['Vegan', 'Vegetarian', 'raw'], initial: ['vegan'] });
  assert.deepEqual(w.filterSuggestions('VEG'), ['Vegetarian']);
  assert.deepEqual(w.filterSuggestions('vega'), []);
});

test('filterSuggestions returns nothing for an unmatched query and de-duplicates the source list', () => {
  const w = new CulinaryBistroTagInput({ suggestions: ['nut-free', 'Nut-Free', 'nutmeg'] });
  assert.deepEqual(w.filterSuggestions('nut'), ['nut-free', 'nutmeg']);
  assert.deepEqual(w.filterSuggestions('zzz'), []);
});

test('default suggestions are bistro specific and searchable', () => {
  const w = new CulinaryBistroTagInput();
  assert.ok(DEFAULT_SUGGESTIONS.length >= 15);
  assert.ok(w.filterSuggestions('glu').includes('gluten-free'));
  assert.ok(DIET_TAGS.every((t) => DEFAULT_SUGGESTIONS.includes(t)));
});

test('has() and toKeys()', () => {
  const w = new CulinaryBistroTagInput({ initial: ['Chef Special', 'Gluten-Free', 'Truffle!'] });
  assert.equal(w.has('chef special'), true);
  assert.equal(w.has(''), false);
  assert.equal(w.has('nope'), false);
  assert.deepEqual(w.toKeys(), ['chef-special', 'gluten-free', 'truffle']);
});

test('dietTags picks only diet and allergen tags in insertion order', () => {
  const w = new CulinaryBistroTagInput({ initial: ['Chef Special', 'Gluten-Free', 'spicy', 'VEGAN'] });
  assert.deepEqual(w.dietTags(), ['Gluten-Free', 'VEGAN']);
  assert.deepEqual(new CulinaryBistroTagInput().dietTags(), []);
});

test('clear empties the list; constructor tolerates odd options', () => {
  const w = new CulinaryBistroTagInput({ initial: ['a', 'b'] });
  w.clear();
  assert.deepEqual(w.getTags(), []);
  const legacy = new CulinaryBistroTagInput(['x', 'y']);
  assert.deepEqual(legacy.filterSuggestions('x'), ['x']);
  const odd = new CulinaryBistroTagInput({ maxTags: -3, maxLength: 'a', maxSuggestions: 0 });
  assert.equal(odd.maxTags, 6);
  assert.equal(odd.maxLength, 20);
  assert.equal(odd.maxSuggestions, 6);
});

test('initial tags skip invalid entries and leave no stale failure reason', () => {
  const w = new CulinaryBistroTagInput({ initial: ['a', 'A', '', 'b'] });
  assert.deepEqual(w.getTags(), ['a', 'b']);
  assert.equal(w.lastReason, null);
});

test('behaviour is deterministic for the same input sequence', () => {
  const run = () => {
    const w = new CulinaryBistroTagInput();
    w.addMany('a, b, A, c');
    w.removeTag(1);
    return [w.getTags(), w.toKeys(), w.filterSuggestions('s')];
  };
  assert.deepEqual(run(), run());
});

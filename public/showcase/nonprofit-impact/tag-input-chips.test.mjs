import test from 'node:test';
import assert from 'node:assert/strict';
import { NonprofitImpactTagInput, normalizeLabel, tagKey, tokenize, DEFAULT_SUGGESTIONS, REASON_TEXT } from './tag-input-chips.js';

test('normalizeLabel trims, collapses spaces and strips leading hashes', () => {
  assert.equal(normalizeLabel('  blue   carbon '), 'blue carbon');
  assert.equal(normalizeLabel('#seed-bank'), 'seed-bank');
  assert.equal(normalizeLabel('##  wetlands'), 'wetlands');
  assert.equal(normalizeLabel(null), '');
  assert.equal(normalizeLabel(undefined), '');
  assert.equal(normalizeLabel(2026), '2026');
});

test('tagKey is case-insensitive', () => {
  assert.equal(tagKey(' Blue-Carbon '), 'blue-carbon');
});

test('tokenize splits on commas, semicolons and newlines and drops empties', () => {
  assert.deepEqual(tokenize('a, b;c\nd,, ,e'), ['a', 'b', 'c', 'd', 'e']);
  assert.deepEqual(tokenize(''), []);
  assert.deepEqual(tokenize(null), []);
  assert.deepEqual(tokenize(' , ; '), []);
});

test('addTag adds, trims and returns true', () => {
  const w = new NonprofitImpactTagInput();
  assert.equal(w.addTag('  seed-bank  '), true);
  assert.deepEqual(w.getTags(), ['seed-bank']);
  assert.equal(w.lastReason, null);
});

test('addTag rejects empty and whitespace-only input', () => {
  const w = new NonprofitImpactTagInput();
  assert.equal(w.addTag(''), false);
  assert.equal(w.lastReason, 'empty');
  assert.equal(w.addTag('   '), false);
  assert.equal(w.addTag(null), false);
  assert.equal(w.addTag('#'), false);
  assert.deepEqual(w.getTags(), []);
});

test('duplicates are rejected case-insensitively and the first casing is kept', () => {
  const w = new NonprofitImpactTagInput();
  assert.equal(w.addTag('Blue-Carbon'), true);
  assert.equal(w.addTag('blue-carbon'), false);
  assert.equal(w.lastReason, 'duplicate');
  assert.equal(w.addTag('  BLUE-carbon '), false);
  assert.equal(w.addTag('#Blue-Carbon'), false);
  assert.deepEqual(w.getTags(), ['Blue-Carbon']);
});

test('addTag enforces the maximum length at the boundary', () => {
  const w = new NonprofitImpactTagInput({ maxLength: 5 });
  assert.equal(w.addTag('abcdef'), false);
  assert.equal(w.lastReason, 'too-long');
  assert.equal(w.addTag('abcde'), true);
});

test('addTag enforces the tag limit and frees a slot after removal', () => {
  const w = new NonprofitImpactTagInput({ maxTags: 2 });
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

test('default limits are 7 topics of 28 characters', () => {
  const w = new NonprofitImpactTagInput();
  for (let i = 0; i < 12; i++) w.addTag(`t${i}`);
  assert.equal(w.getTags().length, 7);
  assert.equal(w.addTag('x'.repeat(29)), false);
  assert.equal(w.lastReason, 'too-long');
});

test('removeTag removes by index and returns the label', () => {
  const w = new NonprofitImpactTagInput({ initial: ['a', 'b', 'c'] });
  assert.equal(w.removeTag(1), 'b');
  assert.deepEqual(w.getTags(), ['a', 'c']);
});

test('removeTag ignores invalid indexes', () => {
  const w = new NonprofitImpactTagInput({ initial: ['a', 'b'] });
  assert.equal(w.removeTag(-1), null);
  assert.equal(w.removeTag(2), null);
  assert.equal(w.removeTag(0.5), null);
  assert.equal(w.removeTag('0'), null);
  assert.equal(w.removeTag(NaN), null);
  assert.deepEqual(w.getTags(), ['a', 'b']);
});

test('removeLast mimics backspace and is safe on an empty list', () => {
  const w = new NonprofitImpactTagInput({ initial: ['a', 'b'] });
  assert.equal(w.removeLast(), 'b');
  assert.equal(w.removeLast(), 'a');
  assert.equal(w.removeLast(), null);
  assert.deepEqual(w.getTags(), []);
});

test('addMany handles a pasted list and reports rejections', () => {
  const w = new NonprofitImpactTagInput({ maxTags: 3 });
  const r = w.addMany('seed-bank, Seed-Bank, soil-health, river-cleanup, drone-mapping');
  assert.deepEqual(r.added, ['seed-bank', 'soil-health', 'river-cleanup']);
  assert.deepEqual(r.rejected, [
    { label: 'Seed-Bank', reason: 'duplicate' },
    { label: 'drone-mapping', reason: 'limit' }
  ]);
});

test('getTags returns a copy', () => {
  const w = new NonprofitImpactTagInput({ initial: ['a'] });
  w.getTags().push('x');
  assert.deepEqual(w.getTags(), ['a']);
});

test('filterSuggestions: empty query lists suggestions, capped', () => {
  const w = new NonprofitImpactTagInput({ suggestions: ['a1', 'a2', 'a3'], maxSuggestions: 2 });
  assert.deepEqual(w.filterSuggestions(''), ['a1', 'a2']);
  assert.deepEqual(w.filterSuggestions(undefined), ['a1', 'a2']);
});

test('filterSuggestions ranks prefix matches before substring matches', () => {
  const w = new NonprofitImpactTagInput({ suggestions: ['blue-carbon', 'carbon-credits', 'low-carbon', 'carbon'] });
  assert.deepEqual(w.filterSuggestions('carbon'), ['carbon-credits', 'carbon', 'blue-carbon', 'low-carbon']);
});

test('filterSuggestions is case-insensitive and hides topics already used', () => {
  const w = new NonprofitImpactTagInput({ suggestions: ['Seed-Bank', 'Soil-Health', 'sea-wall'], initial: ['seed-bank'] });
  assert.deepEqual(w.filterSuggestions('S'), ['Soil-Health', 'sea-wall']);
  assert.deepEqual(w.filterSuggestions('seed'), []);
});

test('filterSuggestions returns nothing for an unmatched query and de-duplicates suggestions', () => {
  const w = new NonprofitImpactTagInput({ suggestions: ['river-cleanup', 'River-Cleanup', 'river-map'] });
  assert.deepEqual(w.filterSuggestions('river'), ['river-cleanup', 'river-map']);
  assert.deepEqual(w.filterSuggestions('zzz'), []);
});

test('default suggestions fit the reforestation and ocean domain', () => {
  const w = new NonprofitImpactTagInput();
  assert.ok(DEFAULT_SUGGESTIONS.length >= 10);
  assert.ok(w.filterSuggestions('mang').includes('mangrove-belt'));
  assert.ok(w.filterSuggestions('coral').includes('coral-nursery'));
});

test('has() and toCodes()', () => {
  const w = new NonprofitImpactTagInput({ initial: ['Mangrove Belt', 'Blue-Carbon', 'Seed Bank!'] });
  assert.equal(w.has('mangrove belt'), true);
  assert.equal(w.has(''), false);
  assert.equal(w.has('coral'), false);
  assert.deepEqual(w.toCodes(), ['mangrove-belt', 'blue-carbon', 'seed-bank']);
});

test('clear empties the list; constructor tolerates odd options', () => {
  const w = new NonprofitImpactTagInput({ initial: ['a', 'b'] });
  w.clear();
  assert.deepEqual(w.getTags(), []);
  const legacy = new NonprofitImpactTagInput(['x', 'y']);
  assert.deepEqual(legacy.filterSuggestions('x'), ['x']);
  const odd = new NonprofitImpactTagInput({ maxTags: -3, maxLength: 'a' });
  assert.equal(odd.maxTags, 7);
  assert.equal(odd.maxLength, 28);
});

test('every refusal reason has user facing text', () => {
  for (const key of ['empty', 'too-long', 'limit', 'duplicate']) assert.ok(REASON_TEXT[key].length > 5);
});

test('behaviour is deterministic for the same input sequence', () => {
  const run = () => {
    const w = new NonprofitImpactTagInput();
    w.addMany('a, b, A, c');
    w.removeTag(1);
    return w.getTags();
  };
  assert.deepEqual(run(), run());
});

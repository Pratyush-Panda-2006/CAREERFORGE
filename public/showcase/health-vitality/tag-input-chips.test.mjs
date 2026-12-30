import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HealthVitalityTagInput, normalizeLabel, tagKey, tokenize, categoryOf, DEFAULT_SUGGESTIONS, CATEGORIES
} from './tag-input-chips.js';

test('normalizeLabel trims, collapses spaces and strips leading hashes', () => {
  assert.equal(normalizeLabel('  deep   sleep '), 'deep sleep');
  assert.equal(normalizeLabel('#yoga'), 'yoga');
  assert.equal(normalizeLabel('##  yoga'), 'yoga');
  assert.equal(normalizeLabel(null), '');
  assert.equal(normalizeLabel(undefined), '');
  assert.equal(normalizeLabel(10), '10');
});

test('tagKey is case-insensitive', () => {
  assert.equal(tagKey(' HYDRATED '), 'hydrated');
});

test('tokenize splits on commas, semicolons and newlines and drops empties', () => {
  assert.deepEqual(tokenize('a, b;c\nd,, ,e'), ['a', 'b', 'c', 'd', 'e']);
  assert.deepEqual(tokenize(''), []);
  assert.deepEqual(tokenize(null), []);
  assert.deepEqual(tokenize(' , ; '), []);
});

test('addTag adds, trims and returns true', () => {
  const w = new HealthVitalityTagInput();
  assert.equal(w.addTag('  hydrated  '), true);
  assert.deepEqual(w.getTags(), ['hydrated']);
  assert.equal(w.lastReason, null);
});

test('addTag rejects empty and whitespace-only input', () => {
  const w = new HealthVitalityTagInput();
  for (const bad of ['', '   ', null, undefined, '#']) assert.equal(w.addTag(bad), false);
  assert.equal(w.lastReason, 'empty');
  assert.deepEqual(w.getTags(), []);
});

test('duplicates are refused case-insensitively and the first casing is kept', () => {
  const w = new HealthVitalityTagInput();
  assert.equal(w.addTag('Deep Sleep'), true);
  assert.equal(w.addTag('deep sleep'), false);
  assert.equal(w.lastReason, 'duplicate');
  assert.equal(w.addTag('  DEEP   SLEEP '), false);
  assert.equal(w.addTag('#deep sleep'), false);
  assert.deepEqual(w.getTags(), ['Deep Sleep']);
});

test('length limit is 28 characters by default and inclusive', () => {
  const w = new HealthVitalityTagInput();
  assert.equal(w.addTag('x'.repeat(28)), true);
  assert.equal(w.addTag('y'.repeat(29)), false);
  assert.equal(w.lastReason, 'too-long');
  assert.equal(w.tags.length, 1);
});

test('tag limit is 10 by default and reason is limit', () => {
  const w = new HealthVitalityTagInput();
  for (let i = 0; i < 10; i += 1) assert.equal(w.addTag(`t${i}`), true);
  assert.equal(w.isFull, true);
  assert.equal(w.remaining, 0);
  assert.equal(w.addTag('extra'), false);
  assert.equal(w.lastReason, 'limit');
  assert.equal(w.tags.length, 10);
});

test('custom options are honoured and invalid ones fall back', () => {
  const a = new HealthVitalityTagInput({ maxTags: 2, maxLength: 5 });
  assert.equal(a.addTag('abcdef'), false);
  assert.equal(a.addTag('abc'), true);
  assert.equal(a.addTag('abd'), true);
  assert.equal(a.addTag('abe'), false);
  const b = new HealthVitalityTagInput({ maxTags: -1, maxLength: 1.5 });
  assert.equal(b.maxTags, 10);
  assert.equal(b.maxLength, 28);
});

test('initial tags are applied through the same rules and lastReason is cleared', () => {
  const w = new HealthVitalityTagInput({ initial: ['yoga', 'YOGA', '', 'sauna'] });
  assert.deepEqual(w.getTags(), ['yoga', 'sauna']);
  assert.equal(w.lastReason, null);
});

test('removeTag returns the label and validates the index', () => {
  const w = new HealthVitalityTagInput({ initial: ['a', 'b', 'c'] });
  assert.equal(w.removeTag(1), 'b');
  assert.deepEqual(w.getTags(), ['a', 'c']);
  for (const bad of [-1, 2, 1.5, NaN, '0', undefined]) assert.equal(w.removeTag(bad), null);
  assert.deepEqual(w.getTags(), ['a', 'c']);
});

test('removeLast mimics backspace and is safe when empty', () => {
  const w = new HealthVitalityTagInput({ initial: ['a', 'b'] });
  assert.equal(w.removeLast(), 'b');
  assert.equal(w.removeLast(), 'a');
  assert.equal(w.removeLast(), null);
});

test('a removed tag can be added again and frees capacity', () => {
  const w = new HealthVitalityTagInput({ maxTags: 1, initial: ['yoga'] });
  assert.equal(w.addTag('sauna'), false);
  w.removeTag(0);
  assert.equal(w.addTag('sauna'), true);
  assert.equal(w.addTag('sauna'), false);
});

test('getTags returns a copy', () => {
  const w = new HealthVitalityTagInput({ initial: ['a'] });
  const copy = w.getTags();
  copy.push('hack');
  assert.deepEqual(w.getTags(), ['a']);
});

test('addMany tokenizes pasted lists and reports rejections', () => {
  const w = new HealthVitalityTagInput({ maxTags: 3 });
  const r = w.addMany('yoga, YOGA; sauna\nnapped, hydrated');
  assert.deepEqual(r.added, ['yoga', 'sauna', 'napped']);
  assert.deepEqual(r.rejected, [
    { label: 'YOGA', reason: 'duplicate' },
    { label: 'hydrated', reason: 'limit' }
  ]);
  assert.deepEqual(new HealthVitalityTagInput().addMany(' , '), { added: [], rejected: [] });
});

test('has is case-insensitive and false for blanks', () => {
  const w = new HealthVitalityTagInput({ initial: ['Yoga'] });
  assert.equal(w.has('yoga'), true);
  assert.equal(w.has(' YOGA '), true);
  assert.equal(w.has(''), false);
  assert.equal(w.has('sauna'), false);
});

test('filterSuggestions ranks prefix before substring and is case-insensitive', () => {
  const w = new HealthVitalityTagInput({ suggestions: ['rest day', 'sore legs', 'forest walk', 'Rest stop'] });
  assert.deepEqual(w.filterSuggestions('rest'), ['rest day', 'Rest stop', 'forest walk']);
  assert.deepEqual(w.filterSuggestions('REST'), ['rest day', 'Rest stop', 'forest walk']);
});

test('filterSuggestions hides used tags, dedupes, caps results and handles empty query', () => {
  const w = new HealthVitalityTagInput({ suggestions: ['yoga', 'Yoga', 'sauna', 'napped'], maxSuggestions: 2, initial: ['sauna'] });
  assert.deepEqual(w.filterSuggestions(''), ['yoga', 'napped']);
  assert.deepEqual(w.filterSuggestions('zzz'), []);
  assert.deepEqual(w.filterSuggestions(null), ['yoga', 'napped']);
});

test('filterSuggestions on the default list is deterministic', () => {
  const w = new HealthVitalityTagInput();
  assert.deepEqual(w.filterSuggestions('sl'), w.filterSuggestions('sl'));
  assert.ok(w.filterSuggestions('sleep').includes('deep sleep'));
  assert.ok(w.filterSuggestions('').length <= w.maxSuggestions);
});

test('categoryOf uses exact matches, keyword fallback and other', () => {
  assert.equal(categoryOf('Deep Sleep'), 'sleep');
  assert.equal(categoryOf('sauna'), 'recovery');
  assert.equal(categoryOf('evening swim'), 'movement');
  assert.equal(categoryOf('green smoothie lunch'), 'nutrition');
  assert.equal(categoryOf('breathwork'), 'mind');
  assert.equal(categoryOf('toothache'), 'other');
  assert.equal(categoryOf(''), 'other');
  assert.equal(categoryOf('constructor'), 'other');
});

test('every default suggestion maps to a real category', () => {
  for (const s of DEFAULT_SUGGESTIONS) assert.ok(CATEGORIES.includes(categoryOf(s)), s);
});

test('categoryCounts always has every key and totals the tag count', () => {
  const w = new HealthVitalityTagInput({ initial: ['yoga', 'hydrated', 'cycling', 'toothache'] });
  assert.deepEqual(w.categoryCounts(), { sleep: 0, nutrition: 1, movement: 2, mind: 0, recovery: 0, other: 1 });
  assert.deepEqual(new HealthVitalityTagInput().categoryCounts(),
    { sleep: 0, nutrition: 0, movement: 0, mind: 0, recovery: 0, other: 0 });
});

test('toHashtags builds journal hashtags and skips symbol-only labels', () => {
  const w = new HealthVitalityTagInput({ initial: ['Deep Sleep', '10k steps', 'omega-3', '!!!'] });
  assert.deepEqual(w.toHashtags(), ['#deep-sleep', '#10k-steps', '#omega-3']);
  assert.deepEqual(new HealthVitalityTagInput().toHashtags(), []);
});

test('balanceTip names the first uncovered category', () => {
  assert.match(new HealthVitalityTagInput().balanceTip(), /Add a few tags/);
  assert.equal(new HealthVitalityTagInput({ initial: ['yoga'] }).balanceTip(), 'Nothing logged for sleep yet.');
  const all = new HealthVitalityTagInput({ initial: ['napped', 'hydrated', 'yoga', 'focused', 'sauna'] });
  assert.match(all.balanceTip(), /All five areas/);
});

test('clear empties the list and the reason', () => {
  const w = new HealthVitalityTagInput({ initial: ['a', 'b'] });
  w.addTag('a');
  w.clear();
  assert.deepEqual(w.getTags(), []);
  assert.equal(w.lastReason, null);
});

test('a bare array argument is treated as the suggestion list', () => {
  const w = new HealthVitalityTagInput(['alpha', 'beta']);
  assert.deepEqual(w.filterSuggestions('a'), ['alpha', 'beta']);
});

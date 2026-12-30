import test from 'node:test';
import assert from 'node:assert/strict';
import { RealEstateLuxeTagInput, normalizeLabel, tagKey, tokenize, DEFAULT_SUGGESTIONS, REASON_TEXT } from './tag-input-chips.js';

test('normalizeLabel trims, collapses spaces and strips leading hashes', () => {
  assert.equal(normalizeLabel('  wine   cellar '), 'wine cellar');
  assert.equal(normalizeLabel('#Helipad'), 'Helipad');
  assert.equal(normalizeLabel('##  Vineyard'), 'Vineyard');
  assert.equal(normalizeLabel(null), '');
  assert.equal(normalizeLabel(undefined), '');
  assert.equal(normalizeLabel(2026), '2026');
});

test('tagKey is case-insensitive', () => {
  assert.equal(tagKey(' Infinity POOL '), 'infinity pool');
});

test('tokenize splits on commas, semicolons and newlines and drops empties', () => {
  assert.deepEqual(tokenize('a, b;c\nd,, ,e'), ['a', 'b', 'c', 'd', 'e']);
  assert.deepEqual(tokenize(''), []);
  assert.deepEqual(tokenize(null), []);
  assert.deepEqual(tokenize(' , ; '), []);
});

test('addTag adds, trims and returns true', () => {
  const w = new RealEstateLuxeTagInput();
  assert.equal(w.addTag('  Helipad  '), true);
  assert.deepEqual(w.getTags(), ['Helipad']);
  assert.equal(w.lastReason, null);
});

test('addTag rejects empty and whitespace-only input', () => {
  const w = new RealEstateLuxeTagInput();
  assert.equal(w.addTag(''), false);
  assert.equal(w.lastReason, 'empty');
  assert.equal(w.addTag('   '), false);
  assert.equal(w.addTag(null), false);
  assert.equal(w.addTag('#'), false);
  assert.deepEqual(w.getTags(), []);
});

test('duplicates are refused case-insensitively and the first casing is kept', () => {
  const w = new RealEstateLuxeTagInput();
  assert.equal(w.addTag('Wine Cellar'), true);
  assert.equal(w.addTag('wine cellar'), false);
  assert.equal(w.lastReason, 'duplicate');
  assert.equal(w.addTag('  WINE   CELLAR '), false);
  assert.equal(w.addTag('#wine cellar'), false);
  assert.deepEqual(w.getTags(), ['Wine Cellar']);
});

test('length limit: exactly 24 characters is allowed, 25 is refused', () => {
  const w = new RealEstateLuxeTagInput();
  assert.equal(w.addTag('a'.repeat(24)), true);
  assert.equal(w.addTag('b'.repeat(25)), false);
  assert.equal(w.lastReason, 'too-long');
});

test('tag limit of 8: the ninth is refused and removing one frees a slot', () => {
  const w = new RealEstateLuxeTagInput();
  for (let i = 1; i <= 8; i++) assert.equal(w.addTag(`feature ${i}`), true);
  assert.equal(w.isFull, true);
  assert.equal(w.remaining, 0);
  assert.equal(w.addTag('one more'), false);
  assert.equal(w.lastReason, 'limit');
  w.removeTag(0);
  assert.equal(w.isFull, false);
  assert.equal(w.addTag('one more'), true);
});

test('custom maxTags, maxLength and invalid options fall back to defaults', () => {
  const w = new RealEstateLuxeTagInput({ maxTags: 2, maxLength: 5 });
  assert.equal(w.addTag('pool'), true);
  assert.equal(w.addTag('toolong'), false);
  assert.equal(w.addTag('spa'), true);
  assert.equal(w.addTag('gym'), false);
  assert.equal(w.lastReason, 'limit');
  const d = new RealEstateLuxeTagInput({ maxTags: -3, maxLength: 0, maxSuggestions: 1.5 });
  assert.equal(d.maxTags, 8);
  assert.equal(d.maxLength, 24);
  assert.equal(d.maxSuggestions, 6);
});

test('removeTag removes by index and rejects bad indexes', () => {
  const w = new RealEstateLuxeTagInput({ initial: ['a', 'b', 'c'] });
  assert.equal(w.removeTag(1), 'b');
  assert.deepEqual(w.getTags(), ['a', 'c']);
  assert.equal(w.removeTag(5), null);
  assert.equal(w.removeTag(-1), null);
  assert.equal(w.removeTag(0.5), null);
  assert.equal(w.removeTag('0'), null);
  assert.deepEqual(w.getTags(), ['a', 'c']);
});

test('removeLast mimics Backspace and returns null when empty', () => {
  const w = new RealEstateLuxeTagInput({ initial: ['a', 'b'] });
  assert.equal(w.removeLast(), 'b');
  assert.equal(w.removeLast(), 'a');
  assert.equal(w.removeLast(), null);
});

test('addMany splits text and reports rejections with reasons', () => {
  const w = new RealEstateLuxeTagInput();
  const r = w.addMany('Helipad, helipad; Vineyard\n, ,' + 'x'.repeat(30));
  assert.deepEqual(r.added, ['Helipad', 'Vineyard']);
  assert.deepEqual(r.rejected.map((x) => x.reason), ['duplicate', 'too-long']);
});

test('addMany stops adding at the limit and flags the rest', () => {
  const w = new RealEstateLuxeTagInput({ maxTags: 2 });
  const r = w.addMany('a,b,c,d');
  assert.deepEqual(r.added, ['a', 'b']);
  assert.deepEqual(r.rejected.map((x) => x.reason), ['limit', 'limit']);
});

test('initial tags are normalised, de-duplicated and do not leave a stale reason', () => {
  const w = new RealEstateLuxeTagInput({ initial: ['Pool', 'pool', ' Spa '] });
  assert.deepEqual(w.getTags(), ['Pool', 'Spa']);
  assert.equal(w.lastReason, null);
});

test('has() ignores case and spacing', () => {
  const w = new RealEstateLuxeTagInput({ initial: ['Ocean View'] });
  assert.equal(w.has('ocean   view'), true);
  assert.equal(w.has('Helipad'), false);
  assert.equal(w.has(''), false);
});

test('filterSuggestions ranks prefix matches before substring matches', () => {
  const w = new RealEstateLuxeTagInput({ suggestions: ['Rooftop Terrace', 'Terrace Garden', 'Ski Terrace', 'Helipad'] });
  assert.deepEqual(w.filterSuggestions('terr'), ['Terrace Garden', 'Rooftop Terrace', 'Ski Terrace']);
});

test('filterSuggestions hides used features and is case-insensitive', () => {
  const w = new RealEstateLuxeTagInput({ suggestions: ['Wine Cellar', 'Wine Bar'], initial: ['wine cellar'] });
  assert.deepEqual(w.filterSuggestions('WINE'), ['Wine Bar']);
});

test('filterSuggestions with empty query returns the first suggestions up to the cap', () => {
  const w = new RealEstateLuxeTagInput();
  const list = w.filterSuggestions('');
  assert.equal(list.length, 6);
  assert.deepEqual(list, DEFAULT_SUGGESTIONS.slice(0, 6));
});

test('filterSuggestions returns nothing for an unknown query and drops duplicate suggestions', () => {
  const w = new RealEstateLuxeTagInput({ suggestions: ['Spa', 'spa', 'Spa And Sauna'] });
  assert.deepEqual(w.filterSuggestions('zzz'), []);
  assert.deepEqual(w.filterSuggestions('spa'), ['Spa', 'Spa And Sauna']);
});

test('suggestions given as a plain array are accepted', () => {
  const w = new RealEstateLuxeTagInput(['Gym', 'Garage']);
  assert.deepEqual(w.filterSuggestions('g'), ['Gym', 'Garage']);
});

test('toSlugs builds portal filters', () => {
  const w = new RealEstateLuxeTagInput({ initial: ['Ski In Ski Out', 'Spa & Sauna!', 'Helipad'] });
  assert.deepEqual(w.toSlugs(), ['ski-in-ski-out', 'spa-sauna', 'helipad']);
});

test('getTags returns a copy and clear empties the list', () => {
  const w = new RealEstateLuxeTagInput({ initial: ['a'] });
  const copy = w.getTags();
  copy.push('hack');
  assert.deepEqual(w.getTags(), ['a']);
  w.clear();
  assert.deepEqual(w.getTags(), []);
  assert.equal(w.remaining, 8);
});

test('every refusal reason has user-facing text and defaults are stable', () => {
  for (const reason of ['empty', 'too-long', 'limit', 'duplicate']) assert.ok(REASON_TEXT[reason].length > 5);
  assert.equal(new Set(DEFAULT_SUGGESTIONS.map((s) => s.toLowerCase())).size, DEFAULT_SUGGESTIONS.length);
});

test('behaviour is deterministic for the same input sequence', () => {
  const run = () => { const w = new RealEstateLuxeTagInput(); w.addMany('Helipad, Vineyard, helipad, Spa'); return JSON.stringify([w.getTags(), w.filterSuggestions('s')]); };
  assert.equal(run(), run());
});

test('markup-like text is stored as plain text, never interpreted', () => {
  const w = new RealEstateLuxeTagInput();
  assert.equal(w.addTag('<img src=x onerror=alert(1)>'), false);
  assert.equal(w.addTag('<b>Pool</b>'), true);
  assert.deepEqual(w.getTags(), ['<b>Pool</b>']);
});

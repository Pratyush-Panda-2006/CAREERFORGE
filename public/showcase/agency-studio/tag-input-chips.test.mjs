import test from 'node:test';
import assert from 'node:assert/strict';
import { AgencyStudioTagInput, normalizeLabel, tagKey, tokenize, DEFAULT_SUGGESTIONS, REASON_TEXT } from './tag-input-chips.js';

test('normalizeLabel trims, collapses spaces and strips leading hashes', () => {
  assert.equal(normalizeLabel('  motion   design '), 'motion design');
  assert.equal(normalizeLabel('#Packaging'), 'Packaging');
  assert.equal(normalizeLabel('##  Copywriting'), 'Copywriting');
  assert.equal(normalizeLabel(null), '');
  assert.equal(normalizeLabel(undefined), '');
  assert.equal(normalizeLabel(2026), '2026');
});

test('tagKey is case-insensitive', () => {
  assert.equal(tagKey(' Brand IDENTITY '), 'brand identity');
});

test('tokenize splits on commas, semicolons and newlines and drops empties', () => {
  assert.deepEqual(tokenize('a, b;c\nd,, ,e'), ['a', 'b', 'c', 'd', 'e']);
  assert.deepEqual(tokenize(''), []);
  assert.deepEqual(tokenize(null), []);
  assert.deepEqual(tokenize(' , ; '), []);
});

test('addTag adds, trims and returns true', () => {
  const w = new AgencyStudioTagInput();
  assert.equal(w.addTag('  Packaging  '), true);
  assert.deepEqual(w.getTags(), ['Packaging']);
  assert.equal(w.lastReason, null);
});

test('addTag rejects empty and whitespace-only input', () => {
  const w = new AgencyStudioTagInput();
  assert.equal(w.addTag(''), false);
  assert.equal(w.lastReason, 'empty');
  assert.equal(w.addTag('   '), false);
  assert.equal(w.addTag(null), false);
  assert.equal(w.addTag('#'), false);
  assert.deepEqual(w.getTags(), []);
});

test('duplicates are refused case-insensitively and the first casing is kept', () => {
  const w = new AgencyStudioTagInput();
  assert.equal(w.addTag('Motion Design'), true);
  assert.equal(w.addTag('motion design'), false);
  assert.equal(w.lastReason, 'duplicate');
  assert.equal(w.addTag('  MOTION   DESIGN '), false);
  assert.equal(w.addTag('#motion design'), false);
  assert.deepEqual(w.getTags(), ['Motion Design']);
});

test('length limit: exactly 26 characters is allowed, 27 is refused', () => {
  const w = new AgencyStudioTagInput();
  assert.equal(w.addTag('a'.repeat(26)), true);
  assert.equal(w.addTag('b'.repeat(27)), false);
  assert.equal(w.lastReason, 'too-long');
});

test('tag limit of 7: the eighth is refused and removing one frees a slot', () => {
  const w = new AgencyStudioTagInput();
  for (let i = 1; i <= 7; i++) assert.equal(w.addTag(`discipline ${i}`), true);
  assert.equal(w.isFull, true);
  assert.equal(w.remaining, 0);
  assert.equal(w.addTag('extra lane'), false);
  assert.equal(w.lastReason, 'limit');
  w.removeTag(0);
  assert.equal(w.isFull, false);
  assert.equal(w.addTag('extra lane'), true);
});

test('custom maxTags, maxLength and invalid options fall back to defaults', () => {
  const w = new AgencyStudioTagInput({ maxTags: 2, maxLength: 5 });
  assert.equal(w.addTag('logo'), true);
  assert.equal(w.addTag('toolong'), false);
  assert.equal(w.addTag('web'), true);
  assert.equal(w.addTag('ads'), false);
  assert.equal(w.lastReason, 'limit');
  const d = new AgencyStudioTagInput({ maxTags: -3, maxLength: 0, maxSuggestions: 1.5 });
  assert.equal(d.maxTags, 7);
  assert.equal(d.maxLength, 26);
  assert.equal(d.maxSuggestions, 6);
});

test('removeTag removes by index and rejects bad indexes', () => {
  const w = new AgencyStudioTagInput({ initial: ['a', 'b', 'c'] });
  assert.equal(w.removeTag(1), 'b');
  assert.deepEqual(w.getTags(), ['a', 'c']);
  assert.equal(w.removeTag(5), null);
  assert.equal(w.removeTag(-1), null);
  assert.equal(w.removeTag(0.5), null);
  assert.equal(w.removeTag('0'), null);
  assert.deepEqual(w.getTags(), ['a', 'c']);
});

test('removeLast mimics Backspace and returns null when empty', () => {
  const w = new AgencyStudioTagInput({ initial: ['a', 'b'] });
  assert.equal(w.removeLast(), 'b');
  assert.equal(w.removeLast(), 'a');
  assert.equal(w.removeLast(), null);
});

test('addMany splits text and reports rejections with reasons', () => {
  const w = new AgencyStudioTagInput();
  const r = w.addMany('Packaging, packaging; Copywriting\n, ,' + 'x'.repeat(40));
  assert.deepEqual(r.added, ['Packaging', 'Copywriting']);
  assert.deepEqual(r.rejected.map((x) => x.reason), ['duplicate', 'too-long']);
});

test('addMany stops adding at the limit and flags the rest', () => {
  const w = new AgencyStudioTagInput({ maxTags: 2 });
  const r = w.addMany('a,b,c,d');
  assert.deepEqual(r.added, ['a', 'b']);
  assert.deepEqual(r.rejected.map((x) => x.reason), ['limit', 'limit']);
});

test('initial tags are normalised, de-duplicated and do not leave a stale reason', () => {
  const w = new AgencyStudioTagInput({ initial: ['Logo', 'logo', ' Pitch Deck '] });
  assert.deepEqual(w.getTags(), ['Logo', 'Pitch Deck']);
  assert.equal(w.lastReason, null);
});

test('has() ignores case and spacing', () => {
  const w = new AgencyStudioTagInput({ initial: ['UX Research'] });
  assert.equal(w.has('ux   research'), true);
  assert.equal(w.has('Packaging'), false);
  assert.equal(w.has(''), false);
});

test('filterSuggestions ranks prefix matches before substring matches', () => {
  const w = new AgencyStudioTagInput({ suggestions: ['Social Campaign', 'Campaign Brief', 'Pre Campaign', 'Packaging'] });
  assert.deepEqual(w.filterSuggestions('camp'), ['Campaign Brief', 'Social Campaign', 'Pre Campaign']);
});

test('filterSuggestions hides used disciplines and is case-insensitive', () => {
  const w = new AgencyStudioTagInput({ suggestions: ['Motion Design', 'Motion Capture'], initial: ['motion design'] });
  assert.deepEqual(w.filterSuggestions('MOTION'), ['Motion Capture']);
});

test('filterSuggestions with empty query returns the first suggestions up to the cap', () => {
  const w = new AgencyStudioTagInput();
  const list = w.filterSuggestions('');
  assert.equal(list.length, 6);
  assert.deepEqual(list, DEFAULT_SUGGESTIONS.slice(0, 6));
});

test('filterSuggestions returns nothing for an unknown query and drops duplicate suggestions', () => {
  const w = new AgencyStudioTagInput({ suggestions: ['Pitch Deck', 'pitch deck', 'Pitch Deck Review'] });
  assert.deepEqual(w.filterSuggestions('zzz'), []);
  assert.deepEqual(w.filterSuggestions('pitch'), ['Pitch Deck', 'Pitch Deck Review']);
});

test('suggestions given as a plain array are accepted', () => {
  const w = new AgencyStudioTagInput(['Grid Systems', 'Gradients']);
  assert.deepEqual(w.filterSuggestions('g'), ['Grid Systems', 'Gradients']);
});

test('toRoutingKeys builds resourcing board keys', () => {
  const w = new AgencyStudioTagInput({ initial: ['Out Of Home', 'R&D / Tests!', 'Packaging'] });
  assert.deepEqual(w.toRoutingKeys(), ['out-of-home', 'r-d-tests', 'packaging']);
});

test('getTags returns a copy and clear empties the list', () => {
  const w = new AgencyStudioTagInput({ initial: ['a'] });
  const copy = w.getTags();
  copy.push('hack');
  assert.deepEqual(w.getTags(), ['a']);
  w.clear();
  assert.deepEqual(w.getTags(), []);
  assert.equal(w.remaining, 7);
});

test('every refusal reason has user-facing text and defaults are stable', () => {
  for (const reason of ['empty', 'too-long', 'limit', 'duplicate']) assert.ok(REASON_TEXT[reason].length > 5);
  assert.equal(new Set(DEFAULT_SUGGESTIONS.map((s) => s.toLowerCase())).size, DEFAULT_SUGGESTIONS.length);
});

test('behaviour is deterministic for the same input sequence', () => {
  const run = () => { const w = new AgencyStudioTagInput(); w.addMany('Packaging, Copywriting, packaging, Sound Design'); return JSON.stringify([w.getTags(), w.filterSuggestions('so')]); };
  assert.equal(run(), run());
});

test('markup-like text is stored as plain text, never interpreted', () => {
  const w = new AgencyStudioTagInput();
  assert.equal(w.addTag('<img src=x onerror=alert(1)>'), false);
  assert.equal(w.addTag('<b>Logo</b>'), true);
  assert.deepEqual(w.getTags(), ['<b>Logo</b>']);
});

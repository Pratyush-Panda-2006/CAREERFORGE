import test from 'node:test';
import assert from 'node:assert/strict';
import { AiVoiceStudioTagInput, normalizeLabel, tagKey, tokenize, DEFAULT_SUGGESTIONS, REASON_TEXT } from './tag-input-chips.js';

test('normalizeLabel trims, collapses spaces and strips leading hashes', () => {
  assert.equal(normalizeLabel('  british   accent '), 'british accent');
  assert.equal(normalizeLabel('#warm'), 'warm');
  assert.equal(normalizeLabel('##  calm'), 'calm');
  assert.equal(normalizeLabel(null), '');
  assert.equal(normalizeLabel(undefined), '');
  assert.equal(normalizeLabel(24), '24');
});

test('tagKey is case-insensitive', () => {
  assert.equal(tagKey(' Low-Pitch '), 'low-pitch');
});

test('tokenize splits on commas, semicolons and newlines and drops empties', () => {
  assert.deepEqual(tokenize('a, b;c\nd,, ,e'), ['a', 'b', 'c', 'd', 'e']);
  assert.deepEqual(tokenize(''), []);
  assert.deepEqual(tokenize(null), []);
  assert.deepEqual(tokenize(' , ; '), []);
});

test('addTag adds, trims and returns true', () => {
  const w = new AiVoiceStudioTagInput();
  assert.equal(w.addTag('  whisper  '), true);
  assert.deepEqual(w.getTags(), ['whisper']);
  assert.equal(w.lastReason, null);
});

test('addTag rejects empty and whitespace-only input', () => {
  const w = new AiVoiceStudioTagInput();
  assert.equal(w.addTag(''), false);
  assert.equal(w.lastReason, 'empty');
  assert.equal(w.addTag('   '), false);
  assert.equal(w.addTag(null), false);
  assert.equal(w.addTag('#'), false);
  assert.deepEqual(w.getTags(), []);
});

test('duplicates are rejected case-insensitively and the first casing is kept', () => {
  const w = new AiVoiceStudioTagInput();
  assert.equal(w.addTag('Deep-Bass'), true);
  assert.equal(w.addTag('deep-bass'), false);
  assert.equal(w.lastReason, 'duplicate');
  assert.equal(w.addTag('  DEEP-bass '), false);
  assert.equal(w.addTag('#Deep-Bass'), false);
  assert.deepEqual(w.getTags(), ['Deep-Bass']);
});

test('addTag enforces the maximum length at the boundary', () => {
  const w = new AiVoiceStudioTagInput({ maxLength: 5 });
  assert.equal(w.addTag('abcdef'), false);
  assert.equal(w.lastReason, 'too-long');
  assert.equal(w.addTag('abcde'), true);
});

test('addTag enforces the tag limit and frees a slot after removal', () => {
  const w = new AiVoiceStudioTagInput({ maxTags: 2 });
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

test('default limits are 8 tags of 24 characters', () => {
  const w = new AiVoiceStudioTagInput();
  for (let i = 0; i < 12; i++) w.addTag(`t${i}`);
  assert.equal(w.getTags().length, 8);
  assert.equal(w.addTag('x'.repeat(25)), false);
  assert.equal(w.lastReason, 'too-long');
});

test('removeTag removes by index and returns the label', () => {
  const w = new AiVoiceStudioTagInput({ initial: ['a', 'b', 'c'] });
  assert.equal(w.removeTag(1), 'b');
  assert.deepEqual(w.getTags(), ['a', 'c']);
});

test('removeTag ignores invalid indexes', () => {
  const w = new AiVoiceStudioTagInput({ initial: ['a', 'b'] });
  assert.equal(w.removeTag(-1), null);
  assert.equal(w.removeTag(2), null);
  assert.equal(w.removeTag(0.5), null);
  assert.equal(w.removeTag('0'), null);
  assert.equal(w.removeTag(NaN), null);
  assert.deepEqual(w.getTags(), ['a', 'b']);
});

test('removeLast mimics backspace and is safe on an empty list', () => {
  const w = new AiVoiceStudioTagInput({ initial: ['a', 'b'] });
  assert.equal(w.removeLast(), 'b');
  assert.equal(w.removeLast(), 'a');
  assert.equal(w.removeLast(), null);
  assert.deepEqual(w.getTags(), []);
});

test('addMany handles a pasted list and reports rejections', () => {
  const w = new AiVoiceStudioTagInput({ maxTags: 3 });
  const r = w.addMany('warm, Warm, calm, whisper, deep-bass');
  assert.deepEqual(r.added, ['warm', 'calm', 'whisper']);
  assert.deepEqual(r.rejected, [
    { label: 'Warm', reason: 'duplicate' },
    { label: 'deep-bass', reason: 'limit' }
  ]);
});

test('getTags returns a copy', () => {
  const w = new AiVoiceStudioTagInput({ initial: ['a'] });
  w.getTags().push('x');
  assert.deepEqual(w.getTags(), ['a']);
});

test('filterSuggestions: empty query lists suggestions, capped', () => {
  const w = new AiVoiceStudioTagInput({ suggestions: ['a1', 'a2', 'a3'], maxSuggestions: 2 });
  assert.deepEqual(w.filterSuggestions(''), ['a1', 'a2']);
  assert.deepEqual(w.filterSuggestions(undefined), ['a1', 'a2']);
});

test('filterSuggestions ranks prefix matches before substring matches', () => {
  const w = new AiVoiceStudioTagInput({ suggestions: ['low-pitch', 'pitch-bend', 'high-pitch', 'pitch'] });
  assert.deepEqual(w.filterSuggestions('pitch'), ['pitch-bend', 'pitch', 'low-pitch', 'high-pitch']);
});

test('filterSuggestions is case-insensitive and hides tags already used', () => {
  const w = new AiVoiceStudioTagInput({ suggestions: ['Soft-Spoken', 'Storyteller', 'studio'], initial: ['soft-spoken'] });
  assert.deepEqual(w.filterSuggestions('S'), ['Storyteller', 'studio']);
  assert.deepEqual(w.filterSuggestions('soft'), []);
});

test('filterSuggestions returns nothing for an unmatched query and de-duplicates suggestions', () => {
  const w = new AiVoiceStudioTagInput({ suggestions: ['podcast-host', 'Podcast-Host', 'podcast-intro'] });
  assert.deepEqual(w.filterSuggestions('pod'), ['podcast-host', 'podcast-intro']);
  assert.deepEqual(w.filterSuggestions('zzz'), []);
});

test('default suggestions fit the voice studio domain', () => {
  const w = new AiVoiceStudioTagInput();
  assert.ok(DEFAULT_SUGGESTIONS.length >= 10);
  assert.ok(w.filterSuggestions('narr').includes('narrator'));
  assert.ok(w.filterSuggestions('brit').includes('british-accent'));
});

test('has() and toSlugs()', () => {
  const w = new AiVoiceStudioTagInput({ initial: ['British Accent', 'Low-Pitch', 'Soft Spoken!'] });
  assert.equal(w.has('british accent'), true);
  assert.equal(w.has(''), false);
  assert.equal(w.has('whisper'), false);
  assert.deepEqual(w.toSlugs(), ['british-accent', 'low-pitch', 'soft-spoken']);
});

test('clear empties the list; constructor tolerates odd options', () => {
  const w = new AiVoiceStudioTagInput({ initial: ['a', 'b'] });
  w.clear();
  assert.deepEqual(w.getTags(), []);
  const legacy = new AiVoiceStudioTagInput(['x', 'y']);
  assert.deepEqual(legacy.filterSuggestions('x'), ['x']);
  const odd = new AiVoiceStudioTagInput({ maxTags: -3, maxLength: 'a' });
  assert.equal(odd.maxTags, 8);
  assert.equal(odd.maxLength, 24);
});

test('constructor initial tags respect the limits and leave no stale reason', () => {
  const w = new AiVoiceStudioTagInput({ maxTags: 2, initial: ['a', 'A', 'b', 'c'] });
  assert.deepEqual(w.getTags(), ['a', 'b']);
  assert.equal(w.lastReason, null);
});

test('every refusal reason has user facing text', () => {
  for (const key of ['empty', 'too-long', 'limit', 'duplicate']) assert.ok(REASON_TEXT[key].length > 5);
});

test('behaviour is deterministic for the same input sequence', () => {
  const run = () => {
    const w = new AiVoiceStudioTagInput();
    w.addMany('a, b, A, c');
    w.removeTag(1);
    return w.getTags();
  };
  assert.deepEqual(run(), run());
});

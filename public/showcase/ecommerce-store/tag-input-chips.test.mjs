import test from 'node:test';
import assert from 'node:assert/strict';
import { EcommerceStoreTagInput, normalizeLabel, tagKey, tokenize, DEFAULT_SUGGESTIONS } from './tag-input-chips.js';

test('normalizeLabel trims, collapses spaces and strips leading hashes', () => {
  assert.equal(normalizeLabel('  hot   swap '), 'hot swap');
  assert.equal(normalizeLabel('#wireless'), 'wireless');
  assert.equal(normalizeLabel('##  rgb'), 'rgb');
  assert.equal(normalizeLabel(null), '');
  assert.equal(normalizeLabel(undefined), '');
  assert.equal(normalizeLabel(42), '42');
});

test('tagKey is case-insensitive', () => {
  assert.equal(tagKey(' RGB '), 'rgb');
});

test('tokenize splits on commas, semicolons and newlines and drops empties', () => {
  assert.deepEqual(tokenize('a, b;c\nd,, ,e'), ['a', 'b', 'c', 'd', 'e']);
  assert.deepEqual(tokenize(''), []);
  assert.deepEqual(tokenize(null), []);
  assert.deepEqual(tokenize(' , ; '), []);
});

test('addTag adds, trims and returns true', () => {
  const w = new EcommerceStoreTagInput();
  assert.equal(w.addTag('  wireless  '), true);
  assert.deepEqual(w.getTags(), ['wireless']);
  assert.equal(w.lastReason, null);
});

test('addTag rejects empty and whitespace-only input', () => {
  const w = new EcommerceStoreTagInput();
  assert.equal(w.addTag(''), false);
  assert.equal(w.lastReason, 'empty');
  assert.equal(w.addTag('   '), false);
  assert.equal(w.addTag(null), false);
  assert.equal(w.addTag('#'), false);
  assert.deepEqual(w.getTags(), []);
});

test('duplicates are rejected case-insensitively but keep the first casing', () => {
  const w = new EcommerceStoreTagInput();
  assert.equal(w.addTag('RGB'), true);
  assert.equal(w.addTag('rgb'), false);
  assert.equal(w.lastReason, 'duplicate');
  assert.equal(w.addTag(' Rgb '), false);
  assert.equal(w.addTag('#RGB'), false);
  assert.deepEqual(w.getTags(), ['RGB']);
});

test('addTag enforces the max length', () => {
  const w = new EcommerceStoreTagInput({ maxLength: 5 });
  assert.equal(w.addTag('abcdef'), false);
  assert.equal(w.lastReason, 'too-long');
  assert.equal(w.addTag('abcde'), true);
});

test('addTag enforces the tag limit and frees a slot after removal', () => {
  const w = new EcommerceStoreTagInput({ maxTags: 2 });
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

test('default limit is 8', () => {
  const w = new EcommerceStoreTagInput();
  for (let i = 0; i < 12; i++) w.addTag(`t${i}`);
  assert.equal(w.getTags().length, 8);
});

test('removeTag removes by index and returns the label', () => {
  const w = new EcommerceStoreTagInput({ initial: ['a', 'b', 'c'] });
  assert.equal(w.removeTag(1), 'b');
  assert.deepEqual(w.getTags(), ['a', 'c']);
});

test('removeTag ignores invalid indexes', () => {
  const w = new EcommerceStoreTagInput({ initial: ['a', 'b'] });
  assert.equal(w.removeTag(-1), null);
  assert.equal(w.removeTag(2), null);
  assert.equal(w.removeTag(0.5), null);
  assert.equal(w.removeTag('0'), null);
  assert.equal(w.removeTag(NaN), null);
  assert.deepEqual(w.getTags(), ['a', 'b']);
});

test('removeLast mimics backspace and is safe on an empty list', () => {
  const w = new EcommerceStoreTagInput({ initial: ['a', 'b'] });
  assert.equal(w.removeLast(), 'b');
  assert.equal(w.removeLast(), 'a');
  assert.equal(w.removeLast(), null);
  assert.deepEqual(w.getTags(), []);
});

test('addMany handles a pasted list and reports rejections', () => {
  const w = new EcommerceStoreTagInput({ maxTags: 3 });
  const r = w.addMany('rgb, RGB, wireless, usb-c, linear');
  assert.deepEqual(r.added, ['rgb', 'wireless', 'usb-c']);
  assert.deepEqual(r.rejected, [
    { label: 'RGB', reason: 'duplicate' },
    { label: 'linear', reason: 'limit' }
  ]);
});

test('getTags returns a copy', () => {
  const w = new EcommerceStoreTagInput({ initial: ['a'] });
  w.getTags().push('x');
  assert.deepEqual(w.getTags(), ['a']);
});

test('filterSuggestions: empty query lists suggestions, capped', () => {
  const w = new EcommerceStoreTagInput({ suggestions: ['a1', 'a2', 'a3'], maxSuggestions: 2 });
  assert.deepEqual(w.filterSuggestions(''), ['a1', 'a2']);
  assert.deepEqual(w.filterSuggestions(undefined), ['a1', 'a2']);
});

test('filterSuggestions ranks prefix matches before substring matches', () => {
  const w = new EcommerceStoreTagInput({ suggestions: ['low-profile', 'tenkeyless', 'key-travel', 'keycaps'] });
  assert.deepEqual(w.filterSuggestions('key'), ['key-travel', 'keycaps', 'tenkeyless']);
});

test('filterSuggestions is case-insensitive and hides tags already used', () => {
  const w = new EcommerceStoreTagInput({ suggestions: ['RGB', 'Wireless', 'wired'], initial: ['rgb'] });
  assert.deepEqual(w.filterSuggestions('W'), ['Wireless', 'wired']);
  assert.deepEqual(w.filterSuggestions('rg'), []);
});

test('filterSuggestions returns nothing for an unmatched query and de-duplicates suggestions', () => {
  const w = new EcommerceStoreTagInput({ suggestions: ['usb-c', 'USB-C', 'usb-a'] });
  assert.deepEqual(w.filterSuggestions('usb'), ['usb-c', 'usb-a']);
  assert.deepEqual(w.filterSuggestions('zzz'), []);
});

test('default suggestion list is domain specific and non-empty', () => {
  const w = new EcommerceStoreTagInput();
  assert.ok(DEFAULT_SUGGESTIONS.length >= 10);
  assert.ok(w.filterSuggestions('hot').includes('hot-swap'));
});

test('has() and toSlugs()', () => {
  const w = new EcommerceStoreTagInput({ initial: ['Hot Swap', 'USB-C', 'RGB!'] });
  assert.equal(w.has('hot swap'), true);
  assert.equal(w.has(''), false);
  assert.deepEqual(w.toSlugs(), ['hot-swap', 'usb-c', 'rgb']);
});

test('clear empties the list; constructor tolerates odd options', () => {
  const w = new EcommerceStoreTagInput({ initial: ['a', 'b'] });
  w.clear();
  assert.deepEqual(w.getTags(), []);
  const legacy = new EcommerceStoreTagInput(['x', 'y']);
  assert.deepEqual(legacy.filterSuggestions('x'), ['x']);
  const odd = new EcommerceStoreTagInput({ maxTags: -3, maxLength: 'a' });
  assert.equal(odd.maxTags, 8);
  assert.equal(odd.maxLength, 24);
});

test('behaviour is deterministic for the same input sequence', () => {
  const run = () => {
    const w = new EcommerceStoreTagInput();
    w.addMany('a, b, A, c');
    w.removeTag(1);
    return w.getTags();
  };
  assert.deepEqual(run(), run());
});

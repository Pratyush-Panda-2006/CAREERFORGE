import test from 'node:test';
import assert from 'node:assert/strict';
import { AutomotiveHypercarTagInput, normalizeLabel, tagKey, tokenize, DEFAULT_SUGGESTIONS, REASON_TEXT } from './tag-input-chips.js';

test('normalizeLabel trims, collapses spaces and strips leading hashes', () => {
  assert.equal(normalizeLabel('  blue   carbon '), 'blue carbon');
  assert.equal(normalizeLabel('#active-aero'), 'active-aero');
  assert.equal(normalizeLabel('##  wetlands'), 'wetlands');
  assert.equal(normalizeLabel(null), '');
  assert.equal(normalizeLabel(undefined), '');
  assert.equal(normalizeLabel(2026), '2026');
});

test('tagKey is case-insensitive', () => {
  assert.equal(tagKey(' Carbon-Monocoque '), 'carbon-monocoque');
});

test('tokenize splits on commas, semicolons and newlines and drops empties', () => {
  assert.deepEqual(tokenize('a, b;c\nd,, ,e'), ['a', 'b', 'c', 'd', 'e']);
  assert.deepEqual(tokenize(''), []);
  assert.deepEqual(tokenize(null), []);
  assert.deepEqual(tokenize(' , ; '), []);
});

test('addTag adds, trims and returns true', () => {
  const w = new AutomotiveHypercarTagInput();
  assert.equal(w.addTag('  active-aero  '), true);
  assert.deepEqual(w.getTags(), ['active-aero']);
  assert.equal(w.lastReason, null);
});

test('addTag rejects empty and whitespace-only input', () => {
  const w = new AutomotiveHypercarTagInput();
  assert.equal(w.addTag(''), false);
  assert.equal(w.lastReason, 'empty');
  assert.equal(w.addTag('   '), false);
  assert.equal(w.addTag(null), false);
  assert.equal(w.addTag('#'), false);
  assert.deepEqual(w.getTags(), []);
});

test('duplicates are rejected case-insensitively and the first casing is kept', () => {
  const w = new AutomotiveHypercarTagInput();
  assert.equal(w.addTag('Carbon-Monocoque'), true);
  assert.equal(w.addTag('carbon-monocoque'), false);
  assert.equal(w.lastReason, 'duplicate');
  assert.equal(w.addTag('  CARBON-monocoque '), false);
  assert.equal(w.addTag('#Carbon-Monocoque'), false);
  assert.deepEqual(w.getTags(), ['Carbon-Monocoque']);
});

test('addTag enforces the maximum length at the boundary', () => {
  const w = new AutomotiveHypercarTagInput({ maxLength: 5 });
  assert.equal(w.addTag('abcdef'), false);
  assert.equal(w.lastReason, 'too-long');
  assert.equal(w.addTag('abcde'), true);
});

test('addTag enforces the tag limit and frees a slot after removal', () => {
  const w = new AutomotiveHypercarTagInput({ maxTags: 2 });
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

test('default limits are 6 options of 24 characters', () => {
  const w = new AutomotiveHypercarTagInput();
  for (let i = 0; i < 12; i++) w.addTag(`t${i}`);
  assert.equal(w.getTags().length, 6);
  assert.equal(w.addTag('x'.repeat(25)), false);
  assert.equal(w.lastReason, 'too-long');
});

test('removeTag removes by index and returns the label', () => {
  const w = new AutomotiveHypercarTagInput({ initial: ['a', 'b', 'c'] });
  assert.equal(w.removeTag(1), 'b');
  assert.deepEqual(w.getTags(), ['a', 'c']);
});

test('removeTag ignores invalid indexes', () => {
  const w = new AutomotiveHypercarTagInput({ initial: ['a', 'b'] });
  assert.equal(w.removeTag(-1), null);
  assert.equal(w.removeTag(2), null);
  assert.equal(w.removeTag(0.5), null);
  assert.equal(w.removeTag('0'), null);
  assert.equal(w.removeTag(NaN), null);
  assert.deepEqual(w.getTags(), ['a', 'b']);
});

test('removeLast mimics backspace and is safe on an empty list', () => {
  const w = new AutomotiveHypercarTagInput({ initial: ['a', 'b'] });
  assert.equal(w.removeLast(), 'b');
  assert.equal(w.removeLast(), 'a');
  assert.equal(w.removeLast(), null);
  assert.deepEqual(w.getTags(), []);
});

test('addMany handles a pasted list and reports rejections', () => {
  const w = new AutomotiveHypercarTagInput({ maxTags: 3 });
  const r = w.addMany('active-aero, Active-Aero, ceramic-brakes, launch-control, track-pack');
  assert.deepEqual(r.added, ['active-aero', 'ceramic-brakes', 'launch-control']);
  assert.deepEqual(r.rejected, [
    { label: 'Active-Aero', reason: 'duplicate' },
    { label: 'track-pack', reason: 'limit' }
  ]);
});

test('getTags returns a copy', () => {
  const w = new AutomotiveHypercarTagInput({ initial: ['a'] });
  w.getTags().push('x');
  assert.deepEqual(w.getTags(), ['a']);
});

test('filterSuggestions: empty query lists suggestions, capped', () => {
  const w = new AutomotiveHypercarTagInput({ suggestions: ['a1', 'a2', 'a3'], maxSuggestions: 2 });
  assert.deepEqual(w.filterSuggestions(''), ['a1', 'a2']);
  assert.deepEqual(w.filterSuggestions(undefined), ['a1', 'a2']);
});

test('filterSuggestions ranks prefix matches before substring matches', () => {
  const w = new AutomotiveHypercarTagInput({ suggestions: ['carbon-monocoque', 'carbon-ducts', 'low-carbon', 'carbon'] });
  assert.deepEqual(w.filterSuggestions('carbon'), ['carbon-monocoque', 'carbon-ducts', 'carbon', 'low-carbon']);
});

test('filterSuggestions is case-insensitive and hides options already used', () => {
  const w = new AutomotiveHypercarTagInput({ suggestions: ['Active-Aero', 'Ceramic-Brakes', 'sea-wall'], initial: ['active-aero'] });
  assert.deepEqual(w.filterSuggestions('C'), ['Ceramic-Brakes']);
  assert.deepEqual(w.filterSuggestions('active'), []);
});

test('filterSuggestions returns nothing for an unmatched query and de-duplicates suggestions', () => {
  const w = new AutomotiveHypercarTagInput({ suggestions: ['launch-control', 'Launch-Control', 'launch-map'] });
  assert.deepEqual(w.filterSuggestions('launch'), ['launch-control', 'launch-map']);
  assert.deepEqual(w.filterSuggestions('zzz'), []);
});

test('default suggestions fit the hypercar build-sheet domain', () => {
  const w = new AutomotiveHypercarTagInput();
  assert.ok(DEFAULT_SUGGESTIONS.length >= 10);
  assert.ok(w.filterSuggestions('titan').includes('titanium-exhaust'));
  assert.ok(w.filterSuggestions('torque').includes('torque-vectoring'));
});

test('has() and toCodes()', () => {
  const w = new AutomotiveHypercarTagInput({ initial: ['Titanium Exhaust', 'Carbon-Monocoque', 'Active Aero!'] });
  assert.equal(w.has('titanium exhaust'), true);
  assert.equal(w.has(''), false);
  assert.equal(w.has('torque'), false);
  assert.deepEqual(w.toCodes(), ['TITANIUM-EXHAUST', 'CARBON-MONOCOQUE', 'ACTIVE-AERO']);
});

test('clear empties the list; constructor tolerates odd options', () => {
  const w = new AutomotiveHypercarTagInput({ initial: ['a', 'b'] });
  w.clear();
  assert.deepEqual(w.getTags(), []);
  const legacy = new AutomotiveHypercarTagInput(['x', 'y']);
  assert.deepEqual(legacy.filterSuggestions('x'), ['x']);
  const odd = new AutomotiveHypercarTagInput({ maxTags: -3, maxLength: 'a' });
  assert.equal(odd.maxTags, 6);
  assert.equal(odd.maxLength, 24);
});

test('every refusal reason has user facing text', () => {
  for (const key of ['empty', 'too-long', 'limit', 'duplicate']) assert.ok(REASON_TEXT[key].length > 5);
});

test('behaviour is deterministic for the same input sequence', () => {
  const run = () => {
    const w = new AutomotiveHypercarTagInput();
    w.addMany('a, b, A, c');
    w.removeTag(1);
    return w.getTags();
  };
  assert.deepEqual(run(), run());
});

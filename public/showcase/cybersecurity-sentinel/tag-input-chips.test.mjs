import test from 'node:test';
import assert from 'node:assert/strict';
import { CybersecuritySentinelTagInput, normalizeLabel, tagKey, tokenize, DEFAULT_SUGGESTIONS } from './tag-input-chips.js';

test('normalizeLabel trims, collapses spaces and strips leading hashes', () => {
  assert.equal(normalizeLabel('  c2   beacon '), 'c2 beacon');
  assert.equal(normalizeLabel('#phishing'), 'phishing');
  assert.equal(normalizeLabel('##  ddos'), 'ddos');
  assert.equal(normalizeLabel(null), '');
  assert.equal(normalizeLabel(undefined), '');
  assert.equal(normalizeLabel(443), '443');
});

test('tagKey is case-insensitive', () => {
  assert.equal(tagKey(' DDoS '), 'ddos');
});

test('tokenize splits on commas, semicolons and newlines and drops empties', () => {
  assert.deepEqual(tokenize('a, b;c\nd,, ,e'), ['a', 'b', 'c', 'd', 'e']);
  assert.deepEqual(tokenize(''), []);
  assert.deepEqual(tokenize(null), []);
  assert.deepEqual(tokenize(' , ; '), []);
});

test('addTag adds, trims and returns true', () => {
  const w = new CybersecuritySentinelTagInput();
  assert.equal(w.addTag('  phishing  '), true);
  assert.deepEqual(w.getTags(), ['phishing']);
  assert.equal(w.lastReason, null);
});

test('addTag rejects empty and whitespace-only input', () => {
  const w = new CybersecuritySentinelTagInput();
  assert.equal(w.addTag(''), false);
  assert.equal(w.lastReason, 'empty');
  assert.equal(w.addTag('   '), false);
  assert.equal(w.addTag(null), false);
  assert.equal(w.addTag('#'), false);
  assert.deepEqual(w.getTags(), []);
});

test('duplicates are rejected case-insensitively but keep the first casing', () => {
  const w = new CybersecuritySentinelTagInput();
  assert.equal(w.addTag('DDoS'), true);
  assert.equal(w.addTag('ddos'), false);
  assert.equal(w.lastReason, 'duplicate');
  assert.equal(w.addTag(' Ddos '), false);
  assert.equal(w.addTag('#DDOS'), false);
  assert.deepEqual(w.getTags(), ['DDoS']);
});

test('addTag enforces the max length', () => {
  const w = new CybersecuritySentinelTagInput({ maxLength: 5 });
  assert.equal(w.addTag('abcdef'), false);
  assert.equal(w.lastReason, 'too-long');
  assert.equal(w.addTag('abcde'), true);
});

test('addTag enforces the label limit and frees a slot after removal', () => {
  const w = new CybersecuritySentinelTagInput({ maxTags: 2 });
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

test('default limit is 10 and default length 28', () => {
  const w = new CybersecuritySentinelTagInput();
  for (let i = 0; i < 14; i++) w.addTag(`t${i}`);
  assert.equal(w.getTags().length, 10);
  assert.equal(w.maxLength, 28);
  assert.equal(new CybersecuritySentinelTagInput().addTag('x'.repeat(29)), false);
  assert.equal(new CybersecuritySentinelTagInput().addTag('x'.repeat(28)), true);
});

test('removeTag removes by index and returns the label', () => {
  const w = new CybersecuritySentinelTagInput({ initial: ['a', 'b', 'c'] });
  assert.equal(w.removeTag(1), 'b');
  assert.deepEqual(w.getTags(), ['a', 'c']);
});

test('removeTag ignores invalid indexes', () => {
  const w = new CybersecuritySentinelTagInput({ initial: ['a', 'b'] });
  assert.equal(w.removeTag(-1), null);
  assert.equal(w.removeTag(2), null);
  assert.equal(w.removeTag(0.5), null);
  assert.equal(w.removeTag('0'), null);
  assert.equal(w.removeTag(NaN), null);
  assert.deepEqual(w.getTags(), ['a', 'b']);
});

test('removeLast mimics backspace and is safe on an empty list', () => {
  const w = new CybersecuritySentinelTagInput({ initial: ['a', 'b'] });
  assert.equal(w.removeLast(), 'b');
  assert.equal(w.removeLast(), 'a');
  assert.equal(w.removeLast(), null);
  assert.deepEqual(w.getTags(), []);
});

test('addMany handles a pasted list and reports rejections', () => {
  const w = new CybersecuritySentinelTagInput({ maxTags: 3 });
  const r = w.addMany('ddos, DDOS, phishing, port-scan, zero-day');
  assert.deepEqual(r.added, ['ddos', 'phishing', 'port-scan']);
  assert.deepEqual(r.rejected, [
    { label: 'DDOS', reason: 'duplicate' },
    { label: 'zero-day', reason: 'limit' }
  ]);
});

test('getTags returns a copy', () => {
  const w = new CybersecuritySentinelTagInput({ initial: ['a'] });
  w.getTags().push('x');
  assert.deepEqual(w.getTags(), ['a']);
});

test('filterSuggestions: empty query lists suggestions, capped', () => {
  const w = new CybersecuritySentinelTagInput({ suggestions: ['a1', 'a2', 'a3'], maxSuggestions: 2 });
  assert.deepEqual(w.filterSuggestions(''), ['a1', 'a2']);
  assert.deepEqual(w.filterSuggestions(undefined), ['a1', 'a2']);
});

test('filterSuggestions ranks prefix matches before substring matches', () => {
  const w = new CybersecuritySentinelTagInput({ suggestions: ['lateral-movement', 'brute-force', 'force-reset', 'forensics'] });
  assert.deepEqual(w.filterSuggestions('for'), ['force-reset', 'forensics', 'brute-force']);
});

test('filterSuggestions is case-insensitive and hides labels already used', () => {
  const w = new CybersecuritySentinelTagInput({ suggestions: ['DDoS', 'Dropper', 'dns'], initial: ['ddos'] });
  assert.deepEqual(w.filterSuggestions('D'), ['Dropper', 'dns']);
  assert.deepEqual(w.filterSuggestions('dd'), []);
});

test('filterSuggestions returns nothing for an unmatched query and de-duplicates suggestions', () => {
  const w = new CybersecuritySentinelTagInput({ suggestions: ['port-scan', 'PORT-SCAN', 'port-mirror'] });
  assert.deepEqual(w.filterSuggestions('port'), ['port-scan', 'port-mirror']);
  assert.deepEqual(w.filterSuggestions('zzz'), []);
});

test('default suggestion list is domain specific and non-empty', () => {
  const w = new CybersecuritySentinelTagInput();
  assert.ok(DEFAULT_SUGGESTIONS.length >= 15);
  assert.ok(w.filterSuggestions('ransom').includes('ransomware'));
});

test('has() and toSlugs()', () => {
  const w = new CybersecuritySentinelTagInput({ initial: ['C2 Beacon', 'Data-Exfil', 'DNS!'] });
  assert.equal(w.has('c2 beacon'), true);
  assert.equal(w.has(''), false);
  assert.deepEqual(w.toSlugs(), ['c2-beacon', 'data-exfil', 'dns']);
});

test('toQuery joins slugs into a SIEM search and is empty without labels', () => {
  const w = new CybersecuritySentinelTagInput({ initial: ['Phishing', 'Needs Forensics'] });
  assert.equal(w.toQuery(), 'label:"phishing" AND label:"needs-forensics"');
  w.clear();
  assert.equal(w.toQuery(), '');
});

test('toQuery never lets quotes or operators through', () => {
  const w = new CybersecuritySentinelTagInput({ initial: ['a" OR label:"b'] });
  assert.equal(w.toQuery(), 'label:"a-or-label-b"');
});

test('severity follows the applied labels', () => {
  const w = new CybersecuritySentinelTagInput();
  assert.equal(w.severity(), 'none');
  w.addTag('port-scan');
  assert.equal(w.severity(), 'low');
  w.addTag('C2-Beacon');
  assert.equal(w.severity(), 'elevated');
  w.addTag('Ransomware');
  assert.equal(w.severity(), 'critical');
  w.removeTag(2);
  assert.equal(w.severity(), 'elevated');
});

test('a false-positive label always rates low', () => {
  const w = new CybersecuritySentinelTagInput({ initial: ['ransomware', 'false-positive'] });
  assert.equal(w.severity(), 'low');
});

test('clear empties the list; constructor tolerates odd options', () => {
  const w = new CybersecuritySentinelTagInput({ initial: ['a', 'b'] });
  w.clear();
  assert.deepEqual(w.getTags(), []);
  const legacy = new CybersecuritySentinelTagInput(['x', 'y']);
  assert.deepEqual(legacy.filterSuggestions('x'), ['x']);
  const odd = new CybersecuritySentinelTagInput({ maxTags: -3, maxLength: 'a' });
  assert.equal(odd.maxTags, 10);
  assert.equal(odd.maxLength, 28);
});

test('behaviour is deterministic for the same input sequence', () => {
  const run = () => {
    const w = new CybersecuritySentinelTagInput();
    w.addMany('a, b, A, c');
    w.removeTag(1);
    return [w.getTags(), w.toQuery(), w.severity()];
  };
  assert.deepEqual(run(), run());
});

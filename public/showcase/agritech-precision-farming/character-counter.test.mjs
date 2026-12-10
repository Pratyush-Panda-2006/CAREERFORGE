import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AgritechPrecisionFarmingCharCounter, countCharacters, countWords, countLines, statusFor, describeStatus,
  normalizeMax, DEFAULT_MAX_CHARS
} from './character-counter.js';

function fakeEl(extra = {}) {
  const attrs = {};
  const listeners = {};
  const styles = {};
  return {
    attrs, listeners, styles, textContent: '', value: '', focused: false, selected: false,
    style: { setProperty: (k, v) => { styles[k] = v; } },
    setAttribute: (k, v) => { attrs[k] = String(v); },
    getAttribute: (k) => attrs[k] ?? null,
    addEventListener: (t, h) => { (listeners[t] ||= []).push(h); },
    removeEventListener: (t, h) => { listeners[t] = (listeners[t] || []).filter((x) => x !== h); },
    focus() { this.focused = true; },
    select() { this.selected = true; },
    fire(type, event = {}) { return (listeners[type] || []).map((h) => h(event)); },
    ...extra
  };
}

function build(options = {}) {
  const els = {
    '[data-cc-input]': fakeEl(),
    '[data-cc-count="characters"]': fakeEl(),
    '[data-cc-count="words"]': fakeEl(),
    '[data-cc-count="lines"]': fakeEl(),
    '[data-cc-count="remaining"]': fakeEl(),
    '[data-cc-bar]': fakeEl(),
    '[data-cc-meter]': fakeEl(),
    '[data-cc-status]': fakeEl(),
    '[data-cc-live]': fakeEl(),
    '[data-cc-action="copy"]': fakeEl(),
    '[data-cc-action="clear"]': fakeEl()
  };
  const root = fakeEl({ querySelector: (sel) => els[sel] || null });
  const counter = new AgritechPrecisionFarmingCharCounter(root, options);
  return { root, els, counter };
}

test('countCharacters counts graphemes, not UTF-16 units', () => {
  assert.equal(countCharacters(''), 0);
  assert.equal(countCharacters('abc'), 3);
  assert.equal(countCharacters('\u{1F331}'), 1);
  assert.equal(countCharacters('é'), 1);
  assert.equal(countCharacters(null), 0);
});

test('countWords ignores extra whitespace', () => {
  assert.equal(countWords(''), 0);
  assert.equal(countWords('   '), 0);
  assert.equal(countWords('one'), 1);
  assert.equal(countWords('  one   two\nthree\tfour '), 4);
});

test('countLines handles every line break style', () => {
  assert.equal(countLines(''), 0);
  assert.equal(countLines('single'), 1);
  assert.equal(countLines('a\nb\r\nc\rd'), 4);
  assert.equal(countLines('trailing\n'), 2);
});

test('normalizeMax falls back on junk', () => {
  assert.equal(normalizeMax('300'), 300);
  assert.equal(normalizeMax(0), DEFAULT_MAX_CHARS);
  assert.equal(normalizeMax(-5), DEFAULT_MAX_CHARS);
  assert.equal(normalizeMax('abc'), DEFAULT_MAX_CHARS);
});

test('statusFor switches at 80% and past the limit', () => {
  assert.equal(statusFor(0, 100), 'safe');
  assert.equal(statusFor(79, 100), 'safe');
  assert.equal(statusFor(80, 100), 'warning');
  assert.equal(statusFor(100, 100), 'warning');
  assert.equal(statusFor(101, 100), 'exceeded');
});

test('describeStatus words each level', () => {
  assert.match(describeStatus('safe', 50), /Within the limit: 50 left/);
  assert.match(describeStatus('warning', 3), /Approaching the limit: 3 left/);
  assert.equal(describeStatus('exceeded', -1), 'Over the limit by 1 character');
  assert.equal(describeStatus('exceeded', -4), 'Over the limit by 4 characters');
});

test('analyzeText returns and stores the counts', () => {
  const counter = new AgritechPrecisionFarmingCharCounter(null, { maxChars: 20 });
  const stats = counter.analyzeText('hello world\nagain');
  assert.deepEqual(stats, { characters: 17, words: 3, lines: 2 });
  stats.characters = 999;
  assert.equal(counter.stats.characters, 17, 'returned object is a copy');
});

test('getRemaining goes negative past the limit', () => {
  const counter = new AgritechPrecisionFarmingCharCounter(null, { maxChars: 10 });
  counter.analyzeText('12345');
  assert.equal(counter.getRemaining(), 5);
  assert.equal(counter.getRemaining(8), 3);
  counter.analyzeText('123456789012');
  assert.equal(counter.getRemaining(), -2);
});

test('getStatusLevel follows the analysed text', () => {
  const counter = new AgritechPrecisionFarmingCharCounter(null, { maxChars: 10 });
  counter.analyzeText('abc');
  assert.equal(counter.getStatusLevel(), 'safe');
  counter.analyzeText('abcdefgh');
  assert.equal(counter.getStatusLevel(), 'warning');
  counter.analyzeText('abcdefghijk');
  assert.equal(counter.getStatusLevel(), 'exceeded');
});

test('render updates pills, meter, status and aria-invalid', () => {
  const { root, els, counter } = build({ maxChars: 10 });
  counter.update('abcdefghijkl');
  assert.equal(els['[data-cc-count="characters"]'].textContent, '12');
  assert.equal(els['[data-cc-count="remaining"]'].textContent, '-2');
  assert.equal(root.attrs['data-cc-level'], 'exceeded');
  assert.equal(els['[data-cc-bar]'].styles['--cc-fill'], '100%');
  assert.equal(els['[data-cc-meter]'].attrs['aria-valuenow'], '10');
  assert.equal(els['[data-cc-input]'].attrs['aria-invalid'], 'true');
  assert.match(els['[data-cc-status]'].textContent, /Over the limit by 2/);
});

test('live region speaks only when the level changes', () => {
  const { els, counter } = build({ maxChars: 10 });
  counter.update('a');
  assert.equal(els['[data-cc-live]'].textContent, '', 'first render is silent');
  counter.update('ab');
  assert.equal(els['[data-cc-live]'].textContent, '', 'same level stays silent');
  counter.update('abcdefghi');
  assert.match(els['[data-cc-live]'].textContent, /Approaching/);
});

test('bind wires input, copy and clear', async () => {
  const writes = [];
  const { els, counter } = build({ maxChars: 50, clipboard: { writeText: async (t) => { writes.push(t); } } });
  counter.bind();
  els['[data-cc-input]'].value = 'two words';
  els['[data-cc-input]'].fire('input');
  assert.equal(els['[data-cc-count="words"]'].textContent, '2');
  await Promise.all(els['[data-cc-action="copy"]'].fire('click'));
  assert.deepEqual(writes, ['two words']);
  assert.equal(els['[data-cc-live]'].textContent, 'Copied to clipboard');
  els['[data-cc-action="clear"]'].fire('click');
  assert.equal(els['[data-cc-input]'].value, '');
  assert.equal(els['[data-cc-input]'].focused, true);
  assert.equal(els['[data-cc-count="characters"]'].textContent, '0');
  counter.destroy();
  assert.equal(els['[data-cc-input]'].listeners.input.length, 0);
});

test('copy falls back to selecting the text when the clipboard fails', async () => {
  const { els, counter } = build({ clipboard: { writeText: async () => { throw new Error('denied'); } } });
  els['[data-cc-input]'].value = 'note';
  const message = await counter.copy();
  assert.match(message, /Copy blocked/);
  assert.equal(els['[data-cc-input]'].selected, true);
  els['[data-cc-input]'].value = '';
  assert.equal(await counter.copy(), 'Nothing to copy yet');
});

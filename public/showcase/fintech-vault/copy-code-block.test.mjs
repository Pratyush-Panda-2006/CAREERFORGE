import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FintechVaultCodeBlockWidget, tokenize, splitTokensByLine } from './copy-code-block.js';

// Timers the test can run by hand.
function manualTimers() {
  const pending = new Map();
  let next = 1;
  return {
    pending,
    set: (fn) => { pending.set(next, fn); return next++; },
    clear: (id) => pending.delete(id),
    runAll() { const fns = [...pending.values()]; pending.clear(); fns.forEach((fn) => fn()); },
  };
}

test('formatLineNumbers numbers lines and normalises line endings', () => {
  const widget = new FintechVaultCodeBlockWidget({ clipboard: null });
  assert.deepEqual(widget.formatLineNumbers('const a = 1;\r\nconst b = 2;\n'), [
    { number: 1, text: 'const a = 1;' },
    { number: 2, text: 'const b = 2;' },
  ]);
  assert.deepEqual(widget.formatLineNumbers('a\rb\n\nc').map((line) => line.number), [1, 2, 3, 4]);
  assert.deepEqual(widget.formatLineNumbers(''), [{ number: 1, text: '' }]);
  assert.deepEqual(widget.formatLineNumbers(null), [{ number: 1, text: '' }]);
});

test('copySnippet uses the Clipboard API when it works', async () => {
  const copied = [];
  const widget = new FintechVaultCodeBlockWidget({
    clipboard: { writeText: async (text) => { copied.push(text); } },
    fallbackCopy: () => { throw new Error('should not be called'); },
  });
  assert.equal(await widget.copySnippet('{ "id": 1 }'), true);
  assert.deepEqual(copied, ['{ "id": 1 }']);
  assert.equal(await widget.copySnippet(''), false);
  assert.equal(copied.length, 1);
});

test('copySnippet falls back when the Clipboard API is missing or refuses', async () => {
  const fallback = [];
  const fallbackCopy = (text) => { fallback.push(text); return true; };
  const denied = { writeText: async () => { throw new Error('NotAllowedError'); } };
  assert.equal(await new FintechVaultCodeBlockWidget({ clipboard: denied, fallbackCopy }).copySnippet('a'), true);
  assert.equal(await new FintechVaultCodeBlockWidget({ clipboard: null, fallbackCopy }).copySnippet('b'), true);
  assert.deepEqual(fallback, ['a', 'b']);
  assert.equal(await new FintechVaultCodeBlockWidget({ clipboard: denied }).copySnippet('c'), false);
  assert.equal(await new FintechVaultCodeBlockWidget({ clipboard: null, fallbackCopy: () => false }).copySnippet('d'), false);
  assert.equal(await new FintechVaultCodeBlockWidget({ clipboard: null, fallbackCopy: () => { throw new Error('x'); } }).copySnippet('e'), false);
});

test('triggerCopyFeedback reports, then resets once even after repeated copies', () => {
  const timers = manualTimers();
  const seen = [];
  const widget = new FintechVaultCodeBlockWidget({ clipboard: null, timers, onFeedback: (state) => seen.push(state) });
  assert.deepEqual(widget.triggerCopyFeedback(true), { copied: true, message: 'Copied to clipboard' });
  widget.triggerCopyFeedback(true);
  assert.equal(timers.pending.size, 1);
  timers.runAll();
  assert.deepEqual(seen.at(-1), { copied: false, message: '', reset: true });
  assert.equal(seen.length, 3);
  assert.equal(widget.triggerCopyFeedback(false).copied, false);
  assert.match(seen.at(-1).message, /Copy failed/);
});

test('tokenize colours JavaScript without touching words that contain keywords or digits', () => {
  const tokens = tokenize('const format2 = round(0.07); // rate', 'js');
  const typed = tokens.filter((token) => token.type !== 'plain').map((token) => `${token.type}:${token.text}`);
  assert.deepEqual(typed, ['keyword:const', 'fn:round', 'number:0.07', 'comment:// rate']);
  assert.ok(tokens.some((token) => token.type === 'plain' && token.text.includes('format2')));
  assert.equal(tokens.map((token) => token.text).join(''), 'const format2 = round(0.07); // rate');
});

test('tokenize handles JSON keys, strings, numbers and literals', () => {
  const typed = tokenize('{ "value": -250.5, "memo": "a\\"b", "ok": true, "x": null }', 'json')
    .filter((token) => token.type !== 'plain')
    .map((token) => token.type);
  assert.deepEqual(typed, ['key', 'number', 'key', 'string', 'key', 'literal', 'key', 'literal']);
  assert.deepEqual(tokenize('<b>hi</b>', 'cobol'), [{ type: 'plain', text: '<b>hi</b>' }]);
});

test('splitTokensByLine keeps a multi-line comment on the right lines', () => {
  const code = 'a();\n/* one\ntwo */\nb();';
  const lines = splitTokensByLine(tokenize(code, 'js'));
  assert.equal(lines.length, 4);
  assert.deepEqual(lines[1], [{ type: 'comment', text: '/* one' }]);
  assert.deepEqual(lines[2], [{ type: 'comment', text: 'two */' }]);
  assert.equal(lines.map((line) => line.map((token) => token.text).join('')).join('\n'), code);
});

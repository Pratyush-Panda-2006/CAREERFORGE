import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GamingEsportsHubCodeBlockWidget, normalizeCode, splitTokenLines, tokenize } from './copy-code-block.js';

// Manual timers so the feedback reset can be stepped without waiting.
function fakeTimers() {
  const pending = new Map();
  let next = 1;
  return {
    pending,
    setTimer: (fn, ms) => { pending.set(next, { fn, ms }); return next++; },
    clearTimer: (id) => pending.delete(id),
    runAll: () => { for (const [id, { fn }] of [...pending]) { pending.delete(id); fn(); } },
  };
}

function widget(options = {}) {
  const timers = fakeTimers();
  const feedback = [];
  const spoken = [];
  const instance = new GamingEsportsHubCodeBlockWidget({
    clipboard: null,
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
    onFeedback: (state) => feedback.push(state),
    announce: (message) => spoken.push(message),
    ...options,
  });
  return { instance, timers, feedback, spoken };
}

test('formatLineNumbers numbers each line from 1', () => {
  const { instance } = widget();
  assert.deepEqual(instance.formatLineNumbers('const a = 1;\n\nconsole.log(a);'), [
    { number: 1, text: 'const a = 1;' },
    { number: 2, text: '' },
    { number: 3, text: 'console.log(a);' },
  ]);
});

test('formatLineNumbers handles CRLF, one trailing newline and empty input', () => {
  const { instance } = widget();
  assert.deepEqual(instance.formatLineNumbers('a\r\nb\rc\n').map((line) => line.text), ['a', 'b', 'c']);
  assert.deepEqual(instance.formatLineNumbers(''), []);
  assert.deepEqual(instance.formatLineNumbers(null), []);
  assert.equal(normalizeCode('x\r\n'), 'x');
});

test('tokenize keeps the text intact and tags JavaScript tokens', () => {
  const code = "import { simulateMatch } from './match-model.js';\n// seed it\nconst match = simulateMatch({ seed: 2026, ok: true });";
  const tokens = tokenize(code, 'js');
  assert.equal(tokens.map((t) => t.text).join(''), code);
  const typeOf = (text) => tokens.find((t) => t.text === text)?.type;
  assert.equal(typeOf('import'), 'keyword');
  assert.equal(typeOf("'./match-model.js'"), 'string');
  assert.equal(typeOf('// seed it'), 'comment');
  assert.equal(typeOf('2026'), 'number');
  assert.equal(typeOf('true'), 'literal');
  // Only the call is tagged as a function, the imported name stays plain text.
  assert.deepEqual(tokens.filter((t) => t.type === 'function').map((t) => t.text), ['simulateMatch']);
  assert.ok(tokens.some((t) => t.type === 'plain' && t.text.includes('simulateMatch')));
});

test('tokenize marks JSON keys apart from string values', () => {
  const tokens = tokenize('{ "round": 4, "type": "kill", "lost": null }', 'json');
  assert.deepEqual(tokens.filter((t) => t.type === 'key').map((t) => t.text), ['"round"', '"type"', '"lost"']);
  assert.deepEqual(tokens.filter((t) => t.type === 'string').map((t) => t.text), ['"kill"']);
  assert.equal(tokens.find((t) => t.text === 'null').type, 'literal');
});

test('splitTokenLines splits multi-line tokens so every line lines up with its number', () => {
  const code = '/* a\nb */ let x = `1\n2`;';
  const lines = splitTokenLines(tokenize(code, 'js'));
  assert.equal(lines.length, 3);
  assert.deepEqual(lines.map((line) => line.map((t) => t.text).join('')), ['/* a', 'b */ let x = `1', '2`;']);
  assert.equal(lines[1][0].type, 'comment');
});

test('copySnippet writes the code to the clipboard and shows feedback', async () => {
  const written = [];
  const { instance, feedback, spoken } = widget({ clipboard: { writeText: async (text) => { written.push(text); } } });
  assert.equal(await instance.copySnippet('line one\r\nline two\n'), true);
  assert.deepEqual(written, ['line one\nline two']);
  assert.equal(instance.copied, true);
  assert.deepEqual(feedback.at(-1), { copied: true, failed: false, message: 'Copied 2 lines to the clipboard.' });
  assert.deepEqual(spoken, ['Copied 2 lines to the clipboard.']);
});

test('copySnippet falls back when the Clipboard API rejects', async () => {
  const fallback = [];
  const { instance } = widget({
    clipboard: { writeText: async () => { throw new Error('NotAllowedError'); } },
    fallbackCopy: (text) => { fallback.push(text); return true; },
  });
  assert.equal(await instance.copySnippet('x'), true);
  assert.deepEqual(fallback, ['x']);
});

test('copySnippet reports a failure when no copy path works', async () => {
  const { instance, feedback, spoken } = widget({ fallbackCopy: () => false });
  assert.equal(await instance.copySnippet('const a = 1;'), false);
  assert.equal(instance.copied, false);
  assert.equal(feedback.at(-1).failed, true);
  assert.match(spoken.at(-1), /blocked/);
});

test('copySnippet does nothing for blank code', async () => {
  let calls = 0;
  const { instance, spoken } = widget({ clipboard: { writeText: async () => { calls += 1; } } });
  assert.equal(await instance.copySnippet('   \n'), false);
  assert.equal(calls, 0);
  assert.match(spoken[0], /Nothing to copy/);
});

test('triggerCopyFeedback resets after the delay and a second copy restarts the timer', () => {
  const { instance, timers, feedback } = widget({ feedbackMs: 1500 });
  instance.lastCopied = 'one line';
  assert.equal(instance.triggerCopyFeedback(), 'Copied 1 line to the clipboard.');
  instance.triggerCopyFeedback();
  assert.equal(timers.pending.size, 1, 'the first timer was cleared');
  assert.equal([...timers.pending.values()][0].ms, 1500);
  timers.runAll();
  assert.equal(instance.copied, false);
  assert.deepEqual(feedback.at(-1), { copied: false, failed: false, message: '' });
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CulinaryBistroCodeBlockWidget, highlightLine, legacyCopy } from './copy-code-block.js';

// Manual clock so the feedback reset can be checked without waiting.
function fakeTimers() {
  const timers = new Map();
  let next = 1;
  return {
    timers,
    setTimer: (fn, ms) => { timers.set(next, { fn, ms }); return next++; },
    clearTimer: (id) => timers.delete(id),
    runAll() {
      for (const [id, { fn }] of [...timers]) { timers.delete(id); fn(); }
    },
  };
}

function build(options = {}) {
  const clock = fakeTimers();
  const states = [];
  const widget = new CulinaryBistroCodeBlockWidget({
    code: 'const covers = 4;\n',
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    onFeedback: (state) => states.push(state),
    fallbackCopy: () => false,
    ...options,
  });
  return { widget, clock, states };
}

test('formatLineNumbers numbers each line and drops one trailing newline', () => {
  const { widget } = build();
  assert.deepEqual(widget.formatLineNumbers('a\nb\n'), [
    { number: 1, text: 'a' },
    { number: 2, text: 'b' },
  ]);
  assert.deepEqual(widget.formatLineNumbers('x\r\n\r\ny').map((l) => l.text), ['x', '', 'y']);
  assert.deepEqual(widget.formatLineNumbers(''), [{ number: 1, text: '' }]);
  assert.equal(widget.formatLineNumbers().length, 1);
});

test('copySnippet writes the exact text through the Clipboard API', async () => {
  const written = [];
  const { widget, states } = build({ clipboard: { writeText: async (text) => { written.push(text); } } });
  const result = await widget.copySnippet('splitBill(186, 4);\n');
  assert.deepEqual(result, { ok: true, method: 'clipboard' });
  assert.deepEqual(written, ['splitBill(186, 4);\n']);
  assert.deepEqual(states, ['copied']);
  assert.equal(widget.copied, true);
});

test('copySnippet copies the stored code when no text is passed', async () => {
  const written = [];
  const { widget } = build({ clipboard: { writeText: async (text) => { written.push(text); } } });
  await widget.copySnippet();
  assert.deepEqual(written, ['const covers = 4;\n']);
});

test('copySnippet falls back when the Clipboard API is missing or blocked', async () => {
  const fallback = [];
  const blocked = { writeText: async () => { throw new Error('NotAllowedError'); } };
  const { widget, states } = build({ clipboard: blocked, fallbackCopy: (text) => { fallback.push(text); return true; } });
  assert.deepEqual(await widget.copySnippet('a'), { ok: true, method: 'fallback' });
  assert.deepEqual(fallback, ['a']);
  assert.deepEqual(states, ['copied']);

  const none = build({ clipboard: undefined, fallbackCopy: () => true });
  assert.deepEqual(await none.widget.copySnippet('b'), { ok: true, method: 'fallback' });
});

test('copySnippet reports failure when nothing works or there is no text', async () => {
  const { widget, states } = build({ clipboard: undefined });
  assert.deepEqual(await widget.copySnippet('a'), { ok: false, method: null });
  assert.deepEqual(await widget.copySnippet(''), { ok: false, method: null });
  assert.deepEqual(states, ['failed', 'failed']);
  assert.equal(widget.copied, false);
});

test('triggerCopyFeedback resets after the delay and restarts on a second copy', () => {
  const { widget, clock, states } = build({ feedbackMs: 1500 });
  widget.triggerCopyFeedback();
  widget.triggerCopyFeedback();
  assert.equal(clock.timers.size, 1, 'the first timer is cleared');
  assert.equal([...clock.timers.values()][0].ms, 1500);
  clock.runAll();
  assert.equal(widget.copied, false);
  assert.equal(widget.timer, null);
  assert.deepEqual(states, ['copied', 'copied', 'idle']);
});

test('highlightLine tags JavaScript tokens and keeps the line text intact', () => {
  const line = "  const total = splitBill(186, 4); // 'each'";
  const tokens = highlightLine(line, 'javascript');
  assert.equal(tokens.map((t) => t.text).join(''), line);
  const typed = tokens.filter((t) => t.type).map((t) => `${t.type}:${t.text}`);
  assert.deepEqual(typed, ['keyword:const', 'function:splitBill', 'number:186', 'number:4', "comment:// 'each'"]);
  assert.deepEqual(highlightLine('"a // b"').map((t) => t.type), ['string']);
});

test('highlightLine tells JSON keys from string values', () => {
  const line = '  "menu": "chef-tasting", "size": 4, "ok": true, "notes": null';
  const tokens = highlightLine(line, 'json');
  assert.equal(tokens.map((t) => t.text).join(''), line);
  const typed = tokens.filter((t) => t.type).map((t) => `${t.type}:${t.text}`);
  assert.deepEqual(typed, [
    'key:"menu"', 'string:"chef-tasting"', 'key:"size"', 'number:4', 'key:"ok"', 'keyword:true', 'key:"notes"', 'keyword:null',
  ]);
});

test('legacyCopy returns false without a document', () => {
  assert.equal(legacyCopy('text', undefined), false);
  assert.equal(legacyCopy('text', { body: {} }), false);
});

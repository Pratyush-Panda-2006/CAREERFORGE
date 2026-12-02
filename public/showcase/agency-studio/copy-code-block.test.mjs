import test from 'node:test';
import assert from 'node:assert/strict';
import { AgencyStudioCodeBlockWidget, highlight, textareaCopy } from './copy-code-block.js';

const SNIPPET = ':root {\n  --ae-accent: #a855f7;\n}\n';

// Fake timers so feedback resets can be checked without waiting.
function timers() {
  const pending = new Map();
  let id = 0;
  return {
    pending,
    setTimer: (fn) => { pending.set(++id, fn); return id; },
    clearTimer: (key) => pending.delete(key),
    runAll: () => { const fns = [...pending.values()]; pending.clear(); fns.forEach((fn) => fn()); },
  };
}

function build({ clipboard, fallbackCopy = () => false } = {}) {
  const clock = timers();
  const feedback = [];
  const widget = new AgencyStudioCodeBlockWidget({
    clipboard,
    fallbackCopy,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    onFeedback: ({ state }) => feedback.push(state),
  });
  return { widget, clock, feedback };
}

test('formatLineNumbers numbers each line and pads the gutter', () => {
  const widget = new AgencyStudioCodeBlockWidget();
  const lines = widget.formatLineNumbers(Array.from({ length: 10 }, (_, i) => `line ${i}`).join('\n'));
  assert.equal(lines.length, 10);
  assert.deepEqual(lines[0], { number: 1, gutter: ' 1', text: 'line 0' });
  assert.equal(lines[9].gutter, '10');
});

test('formatLineNumbers ignores one trailing newline and handles CRLF and empty text', () => {
  const widget = new AgencyStudioCodeBlockWidget();
  assert.deepEqual(widget.formatLineNumbers(SNIPPET).map((l) => l.text), [':root {', '  --ae-accent: #a855f7;', '}']);
  assert.deepEqual(widget.formatLineNumbers('a\r\nb\r\n').map((l) => l.text), ['a', 'b']);
  assert.deepEqual(widget.formatLineNumbers('a\n\nb').map((l) => l.text), ['a', '', 'b']);
  assert.deepEqual(widget.formatLineNumbers(''), [{ number: 1, gutter: '1', text: '' }]);
});

test('copySnippet writes the exact code with the Clipboard API, without line numbers', async () => {
  const written = [];
  const { widget, feedback } = build({ clipboard: { writeText: async (text) => { written.push(text); } } });
  assert.deepEqual(await widget.copySnippet('a\r\nb'), { ok: true, method: 'clipboard' });
  assert.deepEqual(written, ['a\nb']);
  assert.deepEqual(feedback, ['copied']);
});

test('copySnippet falls back when the Clipboard API is missing or refuses', async () => {
  const fallbackTexts = [];
  const fallbackCopy = (text) => { fallbackTexts.push(text); return true; };
  const missing = build({ clipboard: undefined, fallbackCopy });
  assert.deepEqual(await missing.widget.copySnippet('one'), { ok: true, method: 'fallback' });
  const denied = build({ clipboard: { writeText: async () => { throw new Error('NotAllowedError'); } }, fallbackCopy });
  assert.deepEqual(await denied.widget.copySnippet('two'), { ok: true, method: 'fallback' });
  assert.deepEqual(fallbackTexts, ['one', 'two']);
});

test('copySnippet reports a failure when both ways are blocked', async () => {
  const { widget, feedback } = build({ clipboard: { writeText: () => Promise.reject(new Error('no')) } });
  assert.deepEqual(await widget.copySnippet('x'), { ok: false, method: null });
  assert.equal(widget.state, 'failed');
  assert.deepEqual(feedback, ['failed']);
});

test('triggerCopyFeedback resets to idle, and a second copy restarts the timer', () => {
  const { widget, clock, feedback } = build();
  assert.equal(widget.triggerCopyFeedback(), 'Copied');
  widget.triggerCopyFeedback();
  assert.equal(clock.pending.size, 1);
  clock.runAll();
  assert.equal(widget.state, 'idle');
  assert.deepEqual(feedback, ['copied', 'copied', 'idle']);
  assert.match(widget.triggerCopyFeedback(false), /Ctrl\+C/);
});

test('highlight finds keywords, strings, comments and numbers in JavaScript', () => {
  const parts = highlight("const io = new IntersectionObserver(show, { rootMargin: '0px', threshold: 0.2 }); // 2 rows", 'js');
  const kinds = parts.filter((p) => p.kind).map((p) => `${p.kind}:${p.text}`);
  assert.deepEqual(kinds, ['keyword:const', 'keyword:new', "string:'0px'", 'number:0.2', 'comment:// 2 rows']);
});

test('highlight handles CSS properties, colours and HTML tags', () => {
  const css = highlight('  --ae-accent: #a855f7; /* brand */', 'css').filter((p) => p.kind);
  assert.deepEqual(css.map((p) => p.kind), ['property', 'number', 'comment']);
  const html = highlight('<a class="ae-cta" href="#kickoff">Start</a>', 'html').filter((p) => p.kind);
  assert.deepEqual(html.map((p) => `${p.kind}:${p.text.trim()}`), ['tag:<a', 'attr:class', 'string:"ae-cta"', 'attr:href', 'string:"#kickoff"', 'tag:>', 'tag:</a', 'tag:>']);
});

test('highlight never drops or changes characters, so rendered code matches the source', () => {
  const samples = [
    ["<script>alert('x')</script> & <!-- note -->", 'html'],
    ['@media (prefers-reduced-motion: reduce) { :root { --ae-duration: 0ms; } }', 'css'],
    ['const s = "a \\" b"; for (const n of [1, 2.5]) continue;', 'js'],
    ['plain text', 'unknown'],
  ];
  for (const [line, lang] of samples) assert.equal(highlight(line, lang).map((p) => p.text).join(''), line);
  assert.deepEqual(highlight('', 'js'), []);
});

test('textareaCopy returns false when there is no document to use', () => {
  assert.equal(textareaCopy('x', null), false);
  assert.equal(textareaCopy('x', { body: null }), false);
});

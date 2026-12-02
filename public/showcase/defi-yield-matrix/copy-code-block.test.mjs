import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DefiYieldMatrixCodeBlockWidget, tokenizeLine } from './copy-code-block.js';

// Manual timers so the "Copied" reset can be stepped through without waiting.
function fakeTimers() {
  const pending = new Map();
  let next = 1;
  return {
    pending,
    setTimer: (fn, ms) => { pending.set(next, { fn, ms }); return next++; },
    clearTimer: (id) => pending.delete(id),
    runAll: () => { [...pending.entries()].forEach(([id, t]) => { pending.delete(id); t.fn(); }); },
  };
}

const join = (tokens) => tokens.map((t) => t.text).join('');

test('formatLineNumbers numbers lines, pads labels and drops one trailing newline', () => {
  const widget = new DefiYieldMatrixCodeBlockWidget();
  const lines = widget.formatLineNumbers('a\r\nb\rc\n');
  assert.deepEqual(lines.map((l) => [l.number, l.text]), [[1, 'a'], [2, 'b'], [3, 'c']]);

  const long = widget.formatLineNumbers(Array.from({ length: 12 }, (_, i) => `line ${i}`).join('\n'));
  assert.equal(long.length, 12);
  assert.equal(long[0].label, ' 1');
  assert.equal(long[11].label, '12');

  assert.deepEqual(widget.formatLineNumbers('x\n\n').map((l) => l.text), ['x', '']);
  assert.deepEqual(widget.formatLineNumbers(''), []);
  assert.deepEqual(widget.formatLineNumbers(null), []);
});

test('tokenizeLine marks keywords, strings, numbers and comments without changing the text', () => {
  const line = "const apy = (1 + apr / 365) ** 365 - 1; // 'compounded'";
  const tokens = tokenizeLine(line, 'js');
  assert.equal(join(tokens), line);
  assert.deepEqual(tokens.filter((t) => t.type !== 'plain').map((t) => [t.type, t.text]), [
    ['keyword', 'const'],
    ['number', '1'],
    ['number', '365'],
    ['number', '365'],
    ['number', '1'],
    ['comment', "// 'compounded'"],
  ]);
});

test('comment markers inside strings stay strings, and each language has its own rules', () => {
  const url = tokenizeLine('const url = "https://pool.example"; // note', 'js');
  assert.deepEqual(url.filter((t) => t.type === 'string').map((t) => t.text), ['"https://pool.example"']);
  assert.equal(url.at(-1).text, '// note');

  const py = tokenizeLine('def il(r):  # price ratio', 'py');
  assert.equal(py[0].type, 'keyword');
  assert.equal(py.at(-1).type, 'comment');

  const sol = tokenizeLine('require(bps <= 10_000, "too high");', 'sol');
  assert.equal(join(sol), 'require(bps <= 10_000, "too high");');
  assert.ok(sol.some((t) => t.type === 'number' && t.text === '10_000'));
  assert.equal(sol[0].type, 'keyword');

  assert.deepEqual(tokenizeLine('', 'js'), []);
  const markup = '<img src=x onerror=alert(1)>';
  assert.equal(join(tokenizeLine(markup, 'js')), markup);
});

test('copySnippet uses the Clipboard API and shows feedback', async () => {
  const timers = fakeTimers();
  const written = [];
  const seen = [];
  const widget = new DefiYieldMatrixCodeBlockWidget({
    clipboard: { writeText: async (text) => { written.push(text); } },
    fallbackCopy: () => { throw new Error('should not run'); },
    onFeedback: (copied) => seen.push(copied),
    ...timers,
  });
  const result = await widget.copySnippet('const a = 1;');
  assert.deepEqual(result, { ok: true, method: 'clipboard' });
  assert.deepEqual(written, ['const a = 1;']);
  assert.equal(widget.copied, true);
  timers.runAll();
  assert.equal(widget.copied, false);
  assert.deepEqual(seen, [true, false]);
});

test('copySnippet falls back when the Clipboard API is missing or rejects', async () => {
  const copiedByFallback = [];
  const fallbackCopy = (text) => { copiedByFallback.push(text); return true; };
  const timers = fakeTimers();

  const missing = new DefiYieldMatrixCodeBlockWidget({ clipboard: undefined, fallbackCopy, ...timers });
  assert.deepEqual(await missing.copySnippet('x = 1'), { ok: true, method: 'fallback' });

  const denied = new DefiYieldMatrixCodeBlockWidget({
    clipboard: { writeText: async () => { throw new Error('NotAllowedError'); } },
    fallbackCopy,
    ...timers,
  });
  assert.deepEqual(await denied.copySnippet('y = 2'), { ok: true, method: 'fallback' });
  assert.deepEqual(copiedByFallback, ['x = 1', 'y = 2']);
});

test('copySnippet reports failure without feedback when nothing can copy', async () => {
  const seen = [];
  const base = { onFeedback: (c) => seen.push(c), ...fakeTimers() };
  const none = new DefiYieldMatrixCodeBlockWidget({ clipboard: null, ...base });
  assert.deepEqual(await none.copySnippet('code'), { ok: false, method: null, reason: 'unavailable' });

  const broken = new DefiYieldMatrixCodeBlockWidget({
    clipboard: { writeText: () => Promise.reject(new Error('denied')) },
    fallbackCopy: () => { throw new Error('blocked'); },
    ...base,
  });
  assert.deepEqual(await broken.copySnippet('code'), { ok: false, method: null, reason: 'denied' });
  assert.deepEqual(await broken.copySnippet('   \n'), { ok: false, method: null, reason: 'empty' });
  assert.deepEqual(seen, []);
});

test('triggerCopyFeedback restarts the reset timer on a second copy', () => {
  const timers = fakeTimers();
  const seen = [];
  const widget = new DefiYieldMatrixCodeBlockWidget({ onFeedback: (c) => seen.push(c), resetMs: 1500, ...timers });
  widget.triggerCopyFeedback();
  widget.triggerCopyFeedback();
  assert.equal(timers.pending.size, 1);
  assert.equal([...timers.pending.values()][0].ms, 1500);
  timers.runAll();
  assert.equal(widget.copied, false);
  assert.deepEqual(seen, [true, true, false]);
});

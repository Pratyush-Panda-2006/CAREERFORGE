import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SaasLaunchpadCodeBlockWidget, tokenizeLine } from './copy-code-block.js';

// Timers that only run when the test says so.
function manualTimers() {
  const pending = new Map();
  let id = 0;
  return {
    pending,
    setTimer: (fn, ms) => { id += 1; pending.set(id, { fn, ms }); return id; },
    clearTimer: (key) => pending.delete(key),
    runAll() { const jobs = [...pending.values()]; pending.clear(); jobs.forEach((job) => job.fn()); },
  };
}

function make(options = {}) {
  const timers = manualTimers();
  const widget = new SaasLaunchpadCodeBlockWidget({ doc: null, label: 'send-metric.js', ...timers, ...options });
  return { widget, timers };
}

test('formatLineNumbers numbers each line and ignores one trailing newline', () => {
  const { widget } = make();
  assert.deepEqual(widget.formatLineNumbers('a\nb\n'), [{ number: 1, text: 'a' }, { number: 2, text: 'b' }]);
  assert.deepEqual(widget.formatLineNumbers('a\r\nb\rc').map((l) => l.text), ['a', 'b', 'c']);
  assert.deepEqual(widget.formatLineNumbers('a\n\n').map((l) => l.text), ['a', '']);
  assert.deepEqual(widget.formatLineNumbers(''), [{ number: 1, text: '' }]);
  assert.deepEqual(widget.formatLineNumbers(null), [{ number: 1, text: '' }]);
});

test('copySnippet uses the Clipboard API with the exact text', async () => {
  const written = [];
  const { widget } = make({ clipboard: { writeText: async (text) => { written.push(text); } } });
  const code = 'const a = 1;\n  <b>&amp;</b>\n';
  assert.equal(await widget.copySnippet(code), true);
  assert.deepEqual(written, [code]);
  assert.equal(widget.state, 'copied');
});

test('copySnippet falls back to a hidden textarea when the Clipboard API fails', async () => {
  const calls = [];
  const area = { style: {}, setAttribute() {}, select: () => calls.push('select'), remove: () => calls.push('remove') };
  const doc = {
    body: { append: () => calls.push('append') },
    createElement: () => area,
    execCommand: (command) => { calls.push(command); return true; },
  };
  const { widget } = make({ doc, clipboard: { writeText: async () => { throw new Error('denied'); } } });
  assert.equal(await widget.copySnippet('curl --silent'), true);
  assert.equal(area.value, 'curl --silent');
  assert.deepEqual(calls, ['append', 'select', 'copy', 'remove']);
});

test('copySnippet reports failure when nothing can copy, or the text is empty', async () => {
  const { widget } = make({ clipboard: undefined });
  assert.equal(await widget.copySnippet('echo hi'), false);
  assert.equal(widget.state, 'failed');
  const written = [];
  const other = make({ clipboard: { writeText: async (t) => written.push(t) } }).widget;
  assert.equal(await other.copySnippet(''), false);
  assert.deepEqual(written, []);
});

test('triggerCopyFeedback announces, then resets after the delay', () => {
  const status = { textContent: '' };
  const text = { textContent: 'Copy' };
  const button = { dataset: {}, querySelector: () => text };
  const { widget, timers } = make({ button, status, resetMs: 1500 });
  const message = widget.triggerCopyFeedback(true);
  assert.equal(message, 'send-metric.js copied to the clipboard.');
  assert.equal(status.textContent, message);
  assert.equal(button.dataset.state, 'copied');
  assert.equal(text.textContent, 'Copied');
  assert.equal([...timers.pending.values()][0].ms, 1500);
  timers.runAll();
  assert.equal(button.dataset.state, 'idle');
  assert.equal(text.textContent, 'Copy');
  assert.equal(widget.state, 'idle');
});

test('a second copy restarts the reset timer instead of stacking them', () => {
  const { widget, timers } = make();
  widget.triggerCopyFeedback(true);
  widget.triggerCopyFeedback(false);
  assert.equal(timers.pending.size, 1);
  assert.match(widget.triggerCopyFeedback(false), /Could not copy send-metric\.js/);
});

test('tokenizeLine colours JavaScript without splitting words', () => {
  const tokens = tokenizeLine("const total = await fetch('x'); // done", 'javascript');
  assert.deepEqual(tokens.filter((t) => t.type !== 'plain'), [
    { type: 'keyword', value: 'const' },
    { type: 'keyword', value: 'await' },
    { type: 'string', value: "'x'" },
    { type: 'comment', value: '// done' },
  ]);
  assert.deepEqual(tokenizeLine('constant awaited x1', 'javascript'), [{ type: 'plain', value: 'constant awaited x1' }]);
  assert.equal(tokens.map((t) => t.value).join(''), "const total = await fetch('x'); // done");
});

test('tokenizeLine handles bash and YAML', () => {
  const sh = tokenizeLine('curl --silent "a#b" $TOKEN # note', 'bash').filter((t) => t.type !== 'plain');
  assert.deepEqual(sh.map((t) => t.type), ['flag', 'string', 'variable', 'comment']);
  const yaml = tokenizeLine('  - channel: pagerduty # who', 'yaml').filter((t) => t.type !== 'plain');
  assert.deepEqual(yaml, [{ type: 'key', value: 'channel' }, { type: 'comment', value: '# who' }]);
  assert.deepEqual(tokenizeLine('url: https://x.example', 'yaml')[0], { type: 'key', value: 'url' });
  assert.deepEqual(tokenizeLine('<b>', 'ruby'), [{ type: 'plain', value: '<b>' }]);
});

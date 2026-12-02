import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DeveloperPortfolioCodeBlockWidget, legacyCopy, tokenizeLine } from './copy-code-block.js';

// Manual timers so the feedback reset can be stepped through without waiting.
function fakeTimers() {
  const pending = new Map();
  let next = 1;
  return {
    pending,
    setTimer: (fn, ms) => {
      pending.set(next, { fn, ms });
      return next++;
    },
    clearTimer: (id) => pending.delete(id),
    flush() {
      for (const [id, { fn }] of [...pending]) {
        pending.delete(id);
        fn();
      }
    },
  };
}

function makeWidget(options = {}) {
  const timers = fakeTimers();
  const events = [];
  const widget = new DeveloperPortfolioCodeBlockWidget({
    label: 'healthz.go',
    clipboard: null,
    fallbackCopy: null,
    onFeedback: (state, message) => events.push({ state, message }),
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
    ...options,
  });
  return { widget, timers, events };
}

test('formatLineNumbers numbers each line and ignores one trailing newline', () => {
  const { widget } = makeWidget();
  assert.deepEqual(widget.formatLineNumbers('let a = 1;\n\nlet b = 2;\n'), [
    { number: 1, text: 'let a = 1;' },
    { number: 2, text: '' },
    { number: 3, text: 'let b = 2;' },
  ]);
  assert.deepEqual(widget.formatLineNumbers('a\r\nb\rc').map((l) => l.text), ['a', 'b', 'c']);
  assert.deepEqual(widget.formatLineNumbers(''), []);
  assert.deepEqual(widget.formatLineNumbers(null), []);
  assert.equal(widget.formatLineNumbers('x\n\n').length, 2);
});

test('copySnippet uses the Clipboard API and reports success', async () => {
  const written = [];
  const { widget, events } = makeWidget({ clipboard: { writeText: async (text) => written.push(text) } });
  assert.equal(await widget.copySnippet('fn main() {}'), true);
  assert.deepEqual(written, ['fn main() {}']);
  assert.equal(widget.state, 'copied');
  assert.deepEqual(events.at(-1), { state: 'copied', message: 'Copied healthz.go to the clipboard.' });
});

test('copySnippet falls back to the legacy copy when the Clipboard API rejects or is missing', async () => {
  const fallback = [];
  const rejecting = makeWidget({
    clipboard: { writeText: async () => { throw new Error('NotAllowedError'); } },
    fallbackCopy: (text) => fallback.push(text) > 0,
  });
  assert.equal(await rejecting.widget.copySnippet('package mesh'), true);
  assert.deepEqual(fallback, ['package mesh']);

  const missing = makeWidget({ clipboard: undefined, fallbackCopy: () => true });
  assert.equal(await missing.widget.copySnippet('kind: DaemonSet'), true);
  assert.equal(missing.widget.state, 'copied');
});

test('copySnippet reports failure when nothing works or there is no code', async () => {
  const broken = makeWidget({ fallbackCopy: () => { throw new Error('blocked'); } });
  assert.equal(await broken.widget.copySnippet('x'), false);
  assert.equal(broken.widget.state, 'failed');
  assert.match(broken.events.at(-1).message, /Ctrl\+C/);

  const empty = makeWidget({ fallbackCopy: () => true });
  assert.equal(await empty.widget.copySnippet('   \n'), false);
  assert.equal(empty.events.at(-1).message, 'There is no code to copy.');
});

test('triggerCopyFeedback resets to idle once and restarts the timer on repeat clicks', () => {
  const { widget, timers, events } = makeWidget({ feedbackMs: 1500 });
  widget.triggerCopyFeedback();
  widget.triggerCopyFeedback();
  assert.equal(timers.pending.size, 1, 'old timer is cleared');
  assert.equal([...timers.pending.values()][0].ms, 1500);
  timers.flush();
  assert.equal(widget.state, 'idle');
  assert.deepEqual(events.map((e) => e.state), ['copied', 'copied', 'idle']);
  assert.equal(widget.timer, null);
});

test('tokenizeLine keeps the text intact and tags rust, go and yaml tokens', () => {
  const line = 'pub fn lookup(buf: &[u8]) -> u32 { 42 } // done';
  const tokens = tokenizeLine(line, 'rust');
  assert.equal(tokens.map((t) => t.text).join(''), line);
  assert.deepEqual(tokens.filter((t) => t.type === 'keyword').map((t) => t.text), ['pub', 'fn']);
  assert.deepEqual(tokens.filter((t) => t.type === 'number').map((t) => t.text), ['42'], 'u8 and u32 stay identifiers');
  assert.equal(tokens.at(-1).type, 'comment');

  const go = tokenizeLine('w.Header().Set("Content-Type", "application/json")', 'go');
  assert.deepEqual(go.filter((t) => t.type === 'string').map((t) => t.text), ['"Content-Type"', '"application/json"']);

  const yaml = tokenizeLine('  - name: daemon # sidecar', 'yaml');
  assert.deepEqual(yaml.map((t) => t.type), ['plain', 'key', 'plain', 'comment']);
  assert.equal(tokenizeLine('url: http://host/#anchor', 'yaml').some((t) => t.type === 'comment'), false);
  assert.deepEqual(tokenizeLine('', 'go'), []);
});

test('tokenizeLine treats markup-looking code as plain text', () => {
  const line = 'let s = "<img src=x onerror=alert(1)>";';
  assert.equal(tokenizeLine(line, 'rust').map((t) => t.text).join(''), line);
});

test('legacyCopy selects a temporary textarea, removes it and restores focus', () => {
  const calls = [];
  const button = { focus: () => calls.push('focus') };
  const area = { style: {}, setAttribute() {}, select: () => calls.push('select'), remove: () => calls.push('remove') };
  const doc = {
    activeElement: button,
    body: { append: (el) => calls.push(el === area ? 'append' : 'other') },
    createElement: () => area,
    execCommand: (cmd) => calls.push(cmd) && true,
  };
  assert.equal(legacyCopy('cargo build', doc), true);
  assert.equal(area.value, 'cargo build');
  assert.deepEqual(calls, ['append', 'select', 'copy', 'remove', 'focus']);
  assert.equal(legacyCopy('x', {}), false);
});

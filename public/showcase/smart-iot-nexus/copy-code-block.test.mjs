import test from 'node:test';
import assert from 'node:assert/strict';
import { SmartIotNexusCodeBlockWidget, tokenize } from './copy-code-block.js';

// A manual clock so the feedback timer can be stepped by hand.
function fakeTimers() {
  const pending = new Map();
  let nextId = 1;
  return {
    schedule: (fn) => { const id = nextId++; pending.set(id, fn); return id; },
    cancel: (id) => pending.delete(id),
    flush: () => { for (const [id, fn] of [...pending]) { pending.delete(id); fn(); } },
    get size() { return pending.size; },
  };
}

function widgetWith(overrides = {}) {
  const timers = fakeTimers();
  const events = [];
  const widget = new SmartIotNexusCodeBlockWidget({
    clipboard: null,
    fallbackCopy: () => false,
    schedule: timers.schedule,
    cancel: timers.cancel,
    onFeedback: (state, message) => events.push([state, message]),
    ...overrides,
  });
  return { widget, timers, events };
}

test('formatLineNumbers numbers each line and ignores one trailing newline', () => {
  const { widget } = widgetWith();
  assert.deepEqual(widget.formatLineNumbers('a\r\n\nb\n'), [
    { number: 1, text: 'a' },
    { number: 2, text: '' },
    { number: 3, text: 'b' },
  ]);
  assert.deepEqual(widget.formatLineNumbers('one line'), [{ number: 1, text: 'one line' }]);
  assert.deepEqual(widget.formatLineNumbers(''), []);
  assert.deepEqual(widget.formatLineNumbers(null), []);
});

test('tokenize keeps every character and tags python parts', () => {
  const line = 'if reading["value"] > 85.5:  # alert high';
  const parts = tokenize(line, 'python');
  assert.equal(parts.map((part) => part.text).join(''), line);
  assert.deepEqual(parts.filter((part) => part.kind).map((part) => [part.kind, part.text]), [
    ['keyword', 'if'],
    ['string', '"value"'],
    ['number', '85.5'],
    ['comment', '# alert high'],
  ]);
});

test('tokenize does not treat a # inside a string as a comment', () => {
  const parts = tokenize('print(f"room #4: {x}")  # done', 'python');
  assert.deepEqual(parts.filter((part) => part.kind).map((part) => part.kind), ['string', 'comment']);
  assert.equal(parts.find((part) => part.kind === 'string').text, 'f"room #4: {x}"');
});

test('tokenize tells json keys from values and spots bash flags', () => {
  const json = tokenize('  "value": 71.4, "online": true, "unit": "C"', 'json');
  assert.deepEqual(json.filter((part) => part.kind).map((part) => part.kind), ['key', 'number', 'key', 'literal', 'key', 'string']);

  const bash = tokenize("mosquitto_sub -h gateway.local -t 'nexus/+/telemetry' -v", 'bash');
  assert.deepEqual(bash.filter((part) => part.kind).map((part) => part.text), ['-h', '-t', "'nexus/+/telemetry'", '-v']);
  assert.deepEqual(tokenize('a-b gateway-2', 'bash').filter((part) => part.kind), []);
});

test('unknown languages and empty lines come back as plain text', () => {
  assert.deepEqual(tokenize('<b>raw</b>', 'cobol'), [{ text: '<b>raw</b>', kind: null }]);
  assert.deepEqual(tokenize('', 'python'), []);
});

test('copySnippet writes the exact text and shows feedback that clears itself', async () => {
  const copied = [];
  const { widget, timers, events } = widgetWith({ clipboard: { writeText: async (text) => { copied.push(text); } } });
  assert.equal(await widget.copySnippet('  x = 1\n'), true);
  assert.deepEqual(copied, ['  x = 1\n']);
  assert.equal(widget.copied, true);
  assert.deepEqual(events, [['copied', 'Copied to clipboard']]);
  timers.flush();
  assert.equal(widget.copied, false);
  assert.deepEqual(events.at(-1), ['idle', '']);
});

test('copySnippet defaults to the widget code and refuses empty input', async () => {
  const copied = [];
  const { widget } = widgetWith({ code: 'client.loop_forever()', clipboard: { writeText: async (text) => { copied.push(text); } } });
  assert.equal(await widget.copySnippet(), true);
  assert.equal(await widget.copySnippet(''), false);
  assert.equal(await widget.copySnippet(42), false);
  assert.deepEqual(copied, ['client.loop_forever()']);
});

test('falls back to the legacy copy when the Clipboard API is missing or blocked', async () => {
  for (const clipboard of [null, { writeText: async () => { throw new Error('denied'); } }]) {
    const used = [];
    const { widget, events } = widgetWith({ clipboard, fallbackCopy: (text) => { used.push(text); return true; } });
    assert.equal(await widget.copySnippet('qos=1'), true);
    assert.deepEqual(used, ['qos=1']);
    assert.equal(events[0][0], 'copied');
  }
});

test('reports a failure when no copy route works', async () => {
  const { widget, timers, events } = widgetWith({ clipboard: { writeText: async () => { throw new Error('denied'); } } });
  assert.equal(await widget.copySnippet('qos=1'), false);
  assert.equal(widget.copied, false);
  assert.equal(events.length, 1);
  assert.equal(events[0][0], 'failed');
  assert.match(events[0][1], /Ctrl\+C/);
  assert.equal(timers.size, 0);
});

test('triggerCopyFeedback restarts the timer instead of stacking them', () => {
  const { widget, timers, events } = widgetWith();
  widget.triggerCopyFeedback();
  widget.triggerCopyFeedback();
  assert.equal(timers.size, 1);
  timers.flush();
  assert.deepEqual(events.map(([state]) => state), ['copied', 'copied', 'idle']);
});

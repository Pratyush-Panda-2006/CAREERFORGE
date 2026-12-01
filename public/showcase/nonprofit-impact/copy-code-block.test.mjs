import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NonprofitImpactCodeBlockWidget, copyWithTextarea, tokenizeLine } from './copy-code-block.js';

// Hand-cranked timers so the "Copied" reset can be checked without waiting.
function manualTimers() {
  const pending = new Map();
  const cancelled = [];
  let nextId = 1;
  return {
    pending,
    cancelled,
    schedule: (fn, ms) => { pending.set(nextId, { fn, ms }); return nextId++; },
    cancel: (id) => { cancelled.push(id); pending.delete(id); },
    flush() {
      for (const [id, { fn }] of [...pending]) { pending.delete(id); fn(); }
    },
  };
}

function makeWidget(overrides = {}) {
  const timers = manualTimers();
  const states = [];
  const widget = new NonprofitImpactCodeBlockWidget({
    code: 'NDVI_THRESHOLD = 0.45\n',
    clipboard: undefined,
    fallbackCopy: () => false,
    schedule: timers.schedule,
    cancel: timers.cancel,
    onStateChange: (state) => states.push(state),
    ...overrides,
  });
  return { widget, timers, states };
}

const recordingClipboard = () => {
  const writes = [];
  return { writes, writeText: async (text) => { writes.push(text); } };
};

test('formatLineNumbers numbers lines from 1 and drops a single trailing newline', () => {
  const { widget } = makeWidget();
  assert.deepEqual(widget.formatLineNumbers('total = nir + red\nreturn total\n'), [
    { number: 1, text: 'total = nir + red' },
    { number: 2, text: 'return total' },
  ]);
  // Blank lines in the middle stay, only the last newline goes.
  assert.deepEqual(widget.formatLineNumbers('a\n\nb\n\n').map((l) => l.text), ['a', '', 'b', '']);
});

test('formatLineNumbers handles CRLF, empty input and the stored code', () => {
  const { widget } = makeWidget();
  assert.deepEqual(widget.formatLineNumbers('x\r\ny\rz').map((l) => l.text), ['x', 'y', 'z']);
  assert.deepEqual(widget.formatLineNumbers(''), [{ number: 1, text: '' }]);
  assert.deepEqual(widget.formatLineNumbers(null), [{ number: 1, text: '' }]);
  assert.deepEqual(widget.formatLineNumbers(), [{ number: 1, text: 'NDVI_THRESHOLD = 0.45' }]);
});

test('copySnippet writes the exact text with the Clipboard API', async () => {
  const clipboard = recordingClipboard();
  const { widget, states } = makeWidget({ clipboard });
  const result = await widget.copySnippet('print(verify_plot("BR-AM-0142", []))\n');
  assert.deepEqual(result, { copied: true, via: 'clipboard' });
  assert.deepEqual(clipboard.writes, ['print(verify_plot("BR-AM-0142", []))\n']);
  assert.deepEqual(states, ['copied']);
  assert.equal(widget.state, 'copied');
});

test('copySnippet copies the stored code when no text is passed', async () => {
  const clipboard = recordingClipboard();
  const { widget } = makeWidget({ clipboard });
  await widget.copySnippet();
  assert.deepEqual(clipboard.writes, ['NDVI_THRESHOLD = 0.45\n']);
});

test('copySnippet uses the textarea fallback when the Clipboard API rejects or is missing', async () => {
  const fallbackTexts = [];
  const fallbackCopy = (text) => { fallbackTexts.push(text); return true; };

  const rejecting = { writeText: async () => { throw new Error('NotAllowedError'); } };
  const first = makeWidget({ clipboard: rejecting, fallbackCopy });
  assert.deepEqual(await first.widget.copySnippet('{"tranche": 2}'), { copied: true, via: 'fallback' });
  assert.deepEqual(first.states, ['copied']);

  const second = makeWidget({ clipboard: {}, fallbackCopy });
  assert.deepEqual(await second.widget.copySnippet('{"tranche": 3}'), { copied: true, via: 'fallback' });
  assert.deepEqual(fallbackTexts, ['{"tranche": 2}', '{"tranche": 3}']);
});

test('copySnippet reports failure when both copy paths fail, and never copies blank text', async () => {
  const rejecting = { writeText: async () => { throw new Error('blocked'); } };
  const { widget, states, timers } = makeWidget({ clipboard: rejecting });
  assert.deepEqual(await widget.copySnippet('mean(scores)'), { copied: false, via: null });
  assert.equal(widget.state, 'failed');
  assert.equal(timers.pending.size, 0);

  const clipboard = recordingClipboard();
  const blank = makeWidget({ clipboard });
  assert.deepEqual(await blank.widget.copySnippet('   \n'), { copied: false, via: null });
  assert.deepEqual(clipboard.writes, []);
  assert.deepEqual(states, ['failed']);
  assert.deepEqual(blank.states, ['failed']);
});

test('triggerCopyFeedback resets to idle after the delay and restarts on a repeat copy', () => {
  const { widget, timers, states } = makeWidget({ resetAfterMs: 1500 });
  assert.equal(widget.triggerCopyFeedback(), 'copied');
  assert.equal(timers.pending.size, 1);
  assert.equal([...timers.pending.values()][0].ms, 1500);

  widget.triggerCopyFeedback();
  assert.deepEqual(timers.cancelled, [1]);
  assert.equal(timers.pending.size, 1);

  timers.flush();
  assert.equal(widget.state, 'idle');
  assert.equal(widget.resetTimer, null);
  assert.deepEqual(states, ['copied', 'copied', 'idle']);
});

test('tokenizeLine colours Python and always rebuilds the original line', () => {
  const line = 'def ndvi(nir: float, red: float) -> float:  # band ratio';
  const pieces = tokenizeLine(line, 'python');
  assert.equal(pieces.map((p) => p.text).join(''), line);
  const kinds = Object.fromEntries(pieces.filter((p) => p.kind).map((p) => [p.text, p.kind]));
  assert.equal(kinds.def, 'keyword');
  assert.equal(kinds.ndvi, 'function');
  assert.equal(kinds.float, 'builtin');
  assert.equal(kinds['# band ratio'], 'comment');

  const call = tokenizeLine('return {"plot": plot_id, "ndvi": 0.609, "ok": True}', 'python');
  assert.deepEqual(call.filter((p) => p.kind).map((p) => p.kind), ['keyword', 'string', 'string', 'number', 'string', 'keyword']);
  assert.deepEqual(tokenizeLine('', 'python'), []);
});

test('tokenizeLine tells JSON keys from string values', () => {
  const line = '  "satelliteCheck": "passed", "amountUsd": -12.5e2, "fieldAudit": true, "notes": null';
  const pieces = tokenizeLine(line, 'json');
  assert.equal(pieces.map((p) => p.text).join(''), line);
  assert.deepEqual(pieces.filter((p) => p.kind).map((p) => `${p.kind}:${p.text}`), [
    'key:"satelliteCheck"', 'string:"passed"', 'key:"amountUsd"', 'number:-12.5e2',
    'key:"fieldAudit"', 'literal:true', 'key:"notes"', 'literal:null',
  ]);
});

test('copyWithTextarea copies through execCommand, cleans up and gives focus back', () => {
  const log = [];
  const button = { focus: () => log.push('focus-button') };
  const doc = {
    activeElement: button,
    body: { append: (el) => log.push(`append:${el.value}`) },
    createElement: () => ({
      value: '',
      style: {},
      setAttribute() {},
      select() { log.push('select'); },
      remove() { log.push('remove'); },
    }),
    execCommand: (cmd) => { log.push(cmd); return true; },
  };
  assert.equal(copyWithTextarea('plot = "ID-SU-0077"', doc), true);
  assert.deepEqual(log, ['append:plot = "ID-SU-0077"', 'select', 'copy', 'remove', 'focus-button']);

  doc.execCommand = () => { throw new Error('unsupported'); };
  log.length = 0;
  assert.equal(copyWithTextarea('x', doc), false);
  assert.ok(log.includes('remove'));
  assert.equal(copyWithTextarea('x', { body: {} }), false);
  assert.equal(copyWithTextarea('x', undefined), false);
});

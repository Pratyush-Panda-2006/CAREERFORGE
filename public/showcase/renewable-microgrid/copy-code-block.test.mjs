import test from 'node:test';
import assert from 'node:assert/strict';
import { RenewableMicrogridCodeBlockWidget, SNIPPETS, legacyCopy } from './copy-code-block.js';

const recorder = () => {
  const events = [];
  return { events, onFeedback: (event) => events.push(event) };
};

test('formatLineNumbers numbers each line and ignores the final newline', () => {
  const widget = new RenewableMicrogridCodeBlockWidget({ clipboard: null, fallbackCopy: null });
  assert.deepEqual(widget.formatLineNumbers('const a = 1;\r\n\n  return a;\n'), [
    { number: 1, text: 'const a = 1;' },
    { number: 2, text: '' },
    { number: 3, text: '  return a;' },
  ]);
  assert.deepEqual(widget.formatLineNumbers(''), []);
  assert.deepEqual(widget.formatLineNumbers(undefined), []);
  assert.deepEqual(widget.formatLineNumbers('\n'), [{ number: 1, text: '' }]);
  assert.equal(widget.formatLineNumbers(SNIPPETS.dispatch.code).length, 20);
});

test('highlightLine keeps every character and tags tokens', () => {
  const widget = new RenewableMicrogridCodeBlockWidget({ clipboard: null });
  const line = "  const chargeKw = Math.min(surplusKw, 0.25); // 'kW' cap";
  const parts = widget.highlightLine(line, 'javascript');
  assert.equal(parts.map((p) => p.text).join(''), line);
  assert.deepEqual(parts.filter((p) => p.kind).map((p) => p.kind), ['keyword', 'number', 'comment']);

  const json = widget.highlightLine('  "maxKw": 400, "on": true, "src": "solar"', 'json');
  assert.deepEqual(json.filter((p) => p.kind).map((p) => [p.kind, p.text]), [
    ['key', '"maxKw"'], ['number', '400'], ['key', '"on"'], ['keyword', 'true'], ['key', '"src"'], ['string', '"solar"'],
  ]);
  assert.deepEqual(widget.highlightLine('plain <b>text</b>', 'cobol'), [{ text: 'plain <b>text</b>', kind: null }]);
  assert.deepEqual(widget.highlightLine('', 'json'), []);
});

test('copySnippet writes the exact text through the Clipboard API', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const written = [];
  const { events, onFeedback } = recorder();
  const widget = new RenewableMicrogridCodeBlockWidget({
    clipboard: { writeText: async (text) => { written.push(text); } },
    fallbackCopy: () => { throw new Error('fallback should not run'); },
    onFeedback,
    label: 'dispatch.js',
  });
  assert.equal(await widget.copySnippet(SNIPPETS.dispatch.code), true);
  assert.deepEqual(written, [SNIPPETS.dispatch.code]);
  assert.deepEqual(events[0], { state: 'copied', message: 'Copied dispatch.js to the clipboard' });
  assert.equal(widget.state, 'copied');
  t.mock.timers.tick(1800);
  assert.deepEqual(events.at(-1), { state: 'idle', message: '' });
  assert.equal(widget.state, 'idle');
});

test('copySnippet falls back when the Clipboard API is missing or refused', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const clipboard of [undefined, { writeText: async () => { throw new Error('NotAllowedError'); } }]) {
    const fallback = [];
    const widget = new RenewableMicrogridCodeBlockWidget({ clipboard, fallbackCopy: (text) => fallback.push(text) > 0 });
    assert.equal(await widget.copySnippet('{"maxKw": 400}'), true);
    assert.deepEqual(fallback, ['{"maxKw": 400}']);
  }
});

test('copySnippet reports a failure when nothing could copy, and refuses empty code', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { events, onFeedback } = recorder();
  const widget = new RenewableMicrogridCodeBlockWidget({ clipboard: null, fallbackCopy: () => false, onFeedback });
  assert.equal(await widget.copySnippet('x = 1'), false);
  assert.equal(events[0].state, 'failed');
  assert.match(events[0].message, /Copy failed/);
  assert.equal(await widget.copySnippet('   \n'), false);
  assert.match(events.at(-1).message, /Nothing to copy/);
});

test('triggerCopyFeedback restarts the reset timer on repeated copies', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { events, onFeedback } = recorder();
  const widget = new RenewableMicrogridCodeBlockWidget({ clipboard: null, onFeedback, feedbackMs: 1000 });
  widget.triggerCopyFeedback();
  t.mock.timers.tick(800);
  widget.triggerCopyFeedback();
  t.mock.timers.tick(800);
  assert.equal(widget.state, 'copied');
  t.mock.timers.tick(200);
  assert.equal(widget.state, 'idle');
  assert.deepEqual(events.map((e) => e.state), ['copied', 'copied', 'idle']);
});

test('legacyCopy returns false without a document instead of throwing', () => {
  assert.equal(legacyCopy('x', undefined), false);
  assert.equal(legacyCopy('x', { body: {} }), false);
});

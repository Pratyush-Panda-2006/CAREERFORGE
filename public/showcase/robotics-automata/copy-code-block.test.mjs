import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RoboticsAutomataCodeBlockWidget, SNIPPETS, textareaCopy } from './copy-code-block.js';

const kinds = (parts) => parts.filter((p) => p.kind).map((p) => [p.kind, p.text]);

test('formatLineNumbers pads the labels and does not count the final newline', () => {
  const widget = new RoboticsAutomataCodeBlockWidget({ clipboard: null });
  const lines = widget.formatLineNumbers('a\r\nb\n'.repeat(5));
  assert.equal(lines.length, 10);
  assert.deepEqual(lines[0], { number: 1, label: ' 1', text: 'a' });
  assert.deepEqual(lines[9], { number: 10, label: '10', text: 'b' });
  assert.deepEqual(widget.formatLineNumbers('\tjoint.write(deg);'), [{ number: 1, label: '1', text: '  joint.write(deg);' }]);
  assert.deepEqual(widget.formatLineNumbers(''), []);
  assert.deepEqual(widget.formatLineNumbers(null), []);
  assert.equal(widget.formatLineNumbers('\n').length, 1);
});

test('the shipped snippets keep their blank lines', () => {
  const widget = new RoboticsAutomataCodeBlockWidget({ clipboard: null });
  const ik = widget.formatLineNumbers(SNIPPETS[0].code);
  assert.equal(ik.length, 19);
  assert.equal(ik[1].text, '');
  assert.equal(widget.formatLineNumbers(SNIPPETS[1].code).length, 26);
});

test('highlight tags python and arduino tokens without losing characters', () => {
  const widget = new RoboticsAutomataCodeBlockWidget({ clipboard: null });
  const py = '    raise ValueError(f"({x}, {y}) is out") # 0.55 m';
  const pyParts = widget.highlight(py, 'python');
  assert.equal(pyParts.map((p) => p.text).join(''), py);
  assert.deepEqual(kinds(pyParts), [['keyword', 'raise'], ['string', 'f"({x}, {y}) is out"'], ['comment', '# 0.55 m']]);
  assert.deepEqual(kinds(widget.highlight('    """Doc with "quotes" in it."""', 'python')), [['string', '"""Doc with "quotes" in it."""']]);

  assert.deepEqual(kinds(widget.highlight('#include <Servo.h>', 'cpp')), [['meta', '#include <Servo.h>']]);
  const cpp = '    delay(15);  // about 2.7 s';
  assert.deepEqual(kinds(widget.highlight(cpp, 'cpp')), [['number', '15'], ['comment', '// about 2.7 s']]);
  assert.deepEqual(widget.highlight('<script>x</script>', 'rust'), [{ text: '<script>x</script>', kind: null }]);
});

test('copySnippet uses the Clipboard API and reports it', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const written = [];
  const feedback = [];
  const widget = new RoboticsAutomataCodeBlockWidget({
    clipboard: { writeText: async (text) => { written.push(text); } },
    fallbackCopy: () => assert.fail('fallback should not run'),
    onFeedback: (status, message) => feedback.push([status, message]),
  });
  assert.equal(await widget.copySnippet(SNIPPETS[1].code), 'clipboard');
  assert.deepEqual(written, [SNIPPETS[1].code]);
  assert.deepEqual(feedback, [['copied', 'Code copied to the clipboard']]);
  t.mock.timers.tick(2000);
  assert.deepEqual(feedback.at(-1), ['idle', '']);
  assert.equal(widget.status, 'idle');
});

test('copySnippet falls back to the textarea copy when the API is missing or denied', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const clipboard of [undefined, { writeText: () => Promise.reject(new Error('NotAllowedError')) }]) {
    const copied = [];
    const widget = new RoboticsAutomataCodeBlockWidget({ clipboard, fallbackCopy: (text) => { copied.push(text); return true; } });
    assert.equal(await widget.copySnippet('elbow.attach(10);'), 'fallback');
    assert.deepEqual(copied, ['elbow.attach(10);']);
    assert.equal(widget.status, 'copied');
  }
});

test('copySnippet reports failure and empty input', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const feedback = [];
  const widget = new RoboticsAutomataCodeBlockWidget({
    clipboard: null,
    fallbackCopy: () => { throw new Error('execCommand blocked'); },
    onFeedback: (status, message) => feedback.push([status, message]),
  });
  assert.equal(await widget.copySnippet('x = 1'), null);
  assert.equal(feedback[0][0], 'error');
  assert.match(feedback[0][1], /Ctrl\+C/);
  assert.equal(await widget.copySnippet('  \n '), null);
  assert.equal(await widget.copySnippet(42), null);
  assert.equal(feedback.at(-1)[1], 'There is no code to copy.');
});

test('triggerCopyFeedback keeps the copied state until resetMs after the last copy', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const widget = new RoboticsAutomataCodeBlockWidget({ clipboard: null, resetMs: 500 });
  assert.equal(widget.triggerCopyFeedback(), 'Code copied to the clipboard');
  t.mock.timers.tick(400);
  widget.triggerCopyFeedback();
  t.mock.timers.tick(400);
  assert.equal(widget.status, 'copied');
  t.mock.timers.tick(100);
  assert.equal(widget.status, 'idle');
});

test('textareaCopy is a safe no-op outside a browser', () => {
  assert.equal(textareaCopy('x'), false);
  assert.equal(textareaCopy('x', { body: {} }), false);
});

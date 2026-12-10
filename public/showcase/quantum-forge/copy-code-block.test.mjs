import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QuantumForgeCodeBlockWidget, highlight, languageLabel } from './copy-code-block.js';

const BELL_QASM = 'OPENQASM 2.0;\ninclude "qelib1.inc";\n\n// Bell pair\nqreg q[2];\nh q[0];\ncx q[0], q[1];\nmeasure q -> c;';

// Collects feedback and announcements, and lets the test fire the reset timer by hand.
function setup(options = {}) {
  const log = { feedback: [], spoken: [], timers: [] };
  const widget = new QuantumForgeCodeBlockWidget({
    clipboard: null,
    onFeedback: (state) => log.feedback.push(state),
    announce: (message) => log.spoken.push(message),
    schedule: (fn, ms) => { log.timers.push({ fn, ms, cancelled: false }); return log.timers.length - 1; },
    cancel: (id) => { log.timers[id].cancelled = true; },
    ...options,
  });
  return { widget, log };
}

test('formatLineNumbers numbers lines and reports the gutter width', () => {
  const { widget } = setup();
  const { lines, gutterWidth } = widget.formatLineNumbers(BELL_QASM);
  assert.equal(lines.length, 8);
  assert.deepEqual(lines[0], { number: 1, text: 'OPENQASM 2.0;' });
  assert.deepEqual(lines[2], { number: 3, text: '' }, 'blank lines keep their number');
  assert.equal(gutterWidth, 1);
  assert.equal(widget.formatLineNumbers(Array(12).fill('h q[0];').join('\n')).gutterWidth, 2);
});

test('formatLineNumbers normalises line endings and handles empty input', () => {
  const { widget } = setup();
  assert.deepEqual(widget.formatLineNumbers('h q[0];\r\ncx q[0], q[1];\r\n').lines.map((l) => l.text), ['h q[0];', 'cx q[0], q[1];']);
  assert.deepEqual(widget.formatLineNumbers(''), { lines: [], gutterWidth: 0 });
  assert.deepEqual(widget.formatLineNumbers(undefined), { lines: [], gutterWidth: 0 });
});

test('highlight tags OpenQASM keywords, gates, strings, numbers and comments without losing text', () => {
  const tokens = highlight(BELL_QASM, 'qasm');
  assert.equal(tokens.map((t) => t.text).join(''), BELL_QASM);
  const typesOf = (type) => tokens.filter((t) => t.type === type).map((t) => t.text);
  assert.deepEqual(typesOf('keyword'), ['OPENQASM', 'include', 'qreg', 'measure']);
  assert.deepEqual(typesOf('gate'), ['h', 'cx']);
  assert.deepEqual(typesOf('string'), ['"qelib1.inc"']);
  assert.deepEqual(typesOf('comment'), ['// Bell pair']);
  assert.deepEqual(typesOf('operator'), ['->']);
  assert.ok(typesOf('number').includes('2.0'));
});

test('highlight handles Qiskit Python: calls, comments, literals and strings', () => {
  const code = "from qiskit import QuantumCircuit\n# two qubits\nqc = QuantumCircuit(2, 2)\nqc.h(0)\nprint(qc.draw(), 'ok', True)";
  const tokens = highlight(code, 'python');
  assert.equal(tokens.map((t) => t.text).join(''), code);
  const typesOf = (type) => tokens.filter((t) => t.type === type).map((t) => t.text);
  assert.deepEqual(typesOf('keyword'), ['from', 'import']);
  assert.deepEqual(typesOf('function'), ['QuantumCircuit', 'h', 'print', 'draw']);
  assert.deepEqual(typesOf('comment'), ['# two qubits']);
  assert.deepEqual(typesOf('literal'), ['True']);
  assert.deepEqual(typesOf('string'), ["'ok'"]);
  assert.equal(typesOf('gate').length, 0, 'gate names only apply to QASM');
});

test('highlight leaves unknown languages as plain text', () => {
  assert.deepEqual(highlight('h q[0];', 'cobol'), [{ type: 'plain', text: 'h q[0];' }]);
  assert.equal(languageLabel('qasm'), 'OpenQASM 2.0');
  assert.equal(languageLabel('cobol'), 'Plain text');
});

test('copySnippet copies through the Clipboard API and shows the copied state', async () => {
  const writes = [];
  const { widget, log } = setup({ clipboard: { writeText: async (text) => { writes.push(text); } } });
  assert.equal(await widget.copySnippet(`${BELL_QASM}\r\n`), true);
  assert.deepEqual(writes, [BELL_QASM]);
  assert.equal(widget.status, 'copied');
  assert.deepEqual(log.feedback.at(-1), { status: 'copied', message: 'Copied 8 lines.' });
  assert.deepEqual(log.spoken, ['Copied 8 lines.']);
});

test('copySnippet uses the legacy copy when the Clipboard API throws or is missing', async () => {
  const legacy = [];
  const legacyCopy = (text) => { legacy.push(text); return true; };
  const rejecting = setup({ clipboard: { writeText: async () => { throw new DOMException('denied', 'NotAllowedError'); } }, legacyCopy });
  assert.equal(await rejecting.widget.copySnippet('h q[0];'), true);
  const missing = setup({ legacyCopy });
  assert.equal(await missing.widget.copySnippet('x q[1];'), true);
  assert.deepEqual(legacy, ['h q[0];', 'x q[1];']);
  assert.equal(missing.log.spoken.at(-1), 'Copied 1 line.');
});

test('copySnippet reports failure, and skips empty snippets', async () => {
  const failing = setup({ legacyCopy: () => false });
  assert.equal(await failing.widget.copySnippet('h q[0];'), false);
  assert.equal(failing.widget.status, 'failed');
  assert.equal(failing.log.feedback.at(-1).status, 'failed');
  assert.match(failing.log.spoken.at(-1), /Ctrl\+C/);

  let called = false;
  const empty = setup({ clipboard: { writeText: async () => { called = true; } } });
  assert.equal(await empty.widget.copySnippet(' \n\n'), false);
  assert.equal(called, false);
  assert.match(empty.log.spoken[0], /empty/);
});

test('triggerCopyFeedback resets to idle and a repeat copy cancels the old timer', () => {
  const { widget, log } = setup({ resetAfterMs: 900 });
  widget.copiedText = 'h q[0];\ncx q[0], q[1];';
  assert.equal(widget.triggerCopyFeedback(), 'Copied 2 lines.');
  widget.triggerCopyFeedback();
  assert.deepEqual(log.timers.map((t) => [t.ms, t.cancelled]), [[900, true], [900, false]]);
  log.timers[1].fn();
  assert.equal(widget.status, 'idle');
  assert.deepEqual(log.feedback.at(-1), { status: 'idle', message: '' });
  assert.equal(widget.resetTimer, null);
});

test('getCodeStats counts total lines, non-empty lines, and characters', () => {
  const widget = new QuantumForgeCodeBlockWidget();
  assert.deepEqual(widget.getCodeStats(''), { lines: 0, nonEmptyLines: 0, characters: 0 });
  assert.deepEqual(widget.getCodeStats('const a = 1;\n\nconst b = 2;'), {
    lines: 3,
    nonEmptyLines: 2,
    characters: 26,
  });
});

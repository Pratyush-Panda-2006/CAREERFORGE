import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CryptoExchangeProCodeBlockWidget, SNIPPETS, highlightLine } from './copy-code-block.js';

// Hand driven timers, so the "Copied" reset can be checked without waiting.
function manualTimers() {
  const queue = new Map();
  let id = 0;
  return {
    queue,
    schedule: (fn, ms) => { id += 1; queue.set(id, { fn, ms }); return id; },
    cancel: (key) => queue.delete(key),
    flush: () => { for (const [key, job] of [...queue]) { queue.delete(key); job.fn(); } },
  };
}

const joined = (tokens) => tokens.map((token) => token.text).join('');
const coloured = (tokens) => tokens.filter((token) => token.type !== 'plain').map((token) => `${token.type}:${token.text}`);

test('formatLineNumbers numbers each line and builds a padded gutter', () => {
  const widget = new CryptoExchangeProCodeBlockWidget();
  const out = widget.formatLineNumbers('a\r\nb\rc\n');
  assert.deepEqual(out.lines.map((line) => [line.number, line.text]), [[1, 'a'], [2, 'b'], [3, 'c']]);
  assert.equal(out.gutter, '1\n2\n3');

  const twelve = widget.formatLineNumbers(Array.from({ length: 12 }, (_, i) => `row ${i}`).join('\n'));
  assert.equal(twelve.width, 2);
  assert.equal(twelve.lines[0].label, ' 1');
  assert.equal(twelve.gutter.split('\n').at(-1), '12');

  // Only one trailing newline is dropped, a real blank last line stays.
  assert.deepEqual(widget.formatLineNumbers('x\n\n').lines.map((line) => line.text), ['x', '']);
  assert.deepEqual(widget.formatLineNumbers(''), { lines: [], width: 0, gutter: '' });
  assert.deepEqual(widget.formatLineNumbers(undefined).lines, []);
});

test('highlightLine keeps the text intact and colours keywords, types, strings, numbers and comments', () => {
  const ts = "if (entry <= 0) throw new RangeError('entry'); // guard";
  const tokens = highlightLine(ts, 'ts');
  assert.equal(joined(tokens), ts);
  assert.deepEqual(coloured(tokens), ['keyword:if', 'number:0', 'keyword:throw', 'keyword:new', 'type:RangeError', "string:'entry'", 'comment:// guard']);

  // A comment marker inside a string is still part of the string.
  const url = highlightLine('const feed = "wss://stream.example/btc"; // feed', 'ts');
  assert.deepEqual(coloured(url), ['keyword:const', 'string:"wss://stream.example/btc"', 'comment:// feed']);

  // A punctuation run right before a comment does not swallow the marker.
  assert.equal(highlightLine('x();// done', 'ts').at(-1).text, '// done');
});

test('Python and Rust rules: docstrings, # comments, underscores in numbers and macros', () => {
  const py = highlightLine('    """Docstring with # inside."""  # real comment', 'py');
  assert.deepEqual(coloured(py), ['string:"""Docstring with # inside."""', 'comment:# real comment']);
  assert.deepEqual(coloured(highlightLine('def f(x):', 'py')), ['keyword:def']);

  const rs = highlightLine('    println!("{pnl:.2}", 94_250.0 != x);', 'rs');
  assert.equal(joined(rs), '    println!("{pnl:.2}", 94_250.0 != x);');
  assert.deepEqual(coloured(rs), ['keyword:println!', 'string:"{pnl:.2}"', 'number:94_250.0']);
  assert.equal(highlightLine('/// doc', 'rs')[0].type, 'comment');
  // The macro rule is Rust only.
  assert.deepEqual(coloured(highlightLine('a!', 'ts')), []);
  assert.deepEqual(highlightLine('', 'ts'), []);
});

test('every built in snippet survives highlighting unchanged and ends in one newline', () => {
  for (const snippet of SNIPPETS) {
    assert.ok(snippet.code.endsWith('\n') && !snippet.code.endsWith('\n\n'), snippet.id);
    assert.ok(!/\t| +\n/.test(snippet.code), `${snippet.id} has tabs or trailing spaces`);
    for (const line of snippet.code.split('\n')) assert.equal(joined(highlightLine(line, snippet.lang)), line);
  }
  assert.deepEqual(SNIPPETS.map((s) => s.lang), ['ts', 'py', 'rs']);
});

test('copySnippet uses the Clipboard API and shows feedback until the timer runs', async () => {
  const timers = manualTimers();
  const written = [];
  const states = [];
  const widget = new CryptoExchangeProCodeBlockWidget({
    clipboard: { writeText: async (text) => { written.push(text); } },
    legacyCopy: () => { throw new Error('should not be used'); },
    onFeedback: (on) => states.push(on),
    feedbackMs: 1800,
    ...timers,
  });

  assert.deepEqual(await widget.copySnippet('const x = 1;'), { ok: true, via: 'clipboard' });
  assert.deepEqual(written, ['const x = 1;']);
  assert.equal(widget.showing, true);
  assert.equal([...timers.queue.values()][0].ms, 1800);
  timers.flush();
  assert.equal(widget.showing, false);
  assert.deepEqual(states, [true, false]);
});

test('copySnippet falls back to the legacy copy when the Clipboard API is blocked or missing', async () => {
  const legacy = [];
  const blocked = new CryptoExchangeProCodeBlockWidget({
    clipboard: { writeText: () => Promise.reject(new Error('NotAllowedError')) },
    legacyCopy: (text) => { legacy.push(text); return true; },
    ...manualTimers(),
  });
  assert.deepEqual(await blocked.copySnippet('fn main() {}'), { ok: true, via: 'legacy' });
  assert.deepEqual(legacy, ['fn main() {}']);

  const missing = new CryptoExchangeProCodeBlockWidget({ clipboard: undefined, legacyCopy: () => true, ...manualTimers() });
  assert.equal((await missing.copySnippet('x')).via, 'legacy');
});

test('copySnippet reports failure without feedback, and empty code is never copied', async () => {
  const states = [];
  const none = new CryptoExchangeProCodeBlockWidget({ clipboard: null, legacyCopy: null, onFeedback: (on) => states.push(on), ...manualTimers() });
  assert.deepEqual(await none.copySnippet('x'), { ok: false, via: null, reason: 'unsupported' });

  const both = new CryptoExchangeProCodeBlockWidget({
    clipboard: { writeText: () => Promise.reject(new Error('denied')) },
    legacyCopy: () => { throw new Error('execCommand blew up'); },
    onFeedback: (on) => states.push(on),
    ...manualTimers(),
  });
  assert.deepEqual(await both.copySnippet('x'), { ok: false, via: null, reason: 'blocked' });

  let calls = 0;
  const empty = new CryptoExchangeProCodeBlockWidget({ clipboard: { writeText: async () => { calls += 1; } }, ...manualTimers() });
  assert.equal((await empty.copySnippet('   \n')).reason, 'empty');
  assert.equal(calls, 0);
  assert.deepEqual(states, []);
});

test('triggerCopyFeedback restarts the countdown when called again', () => {
  const timers = manualTimers();
  const states = [];
  const widget = new CryptoExchangeProCodeBlockWidget({ onFeedback: (on) => states.push(on), ...timers });
  widget.triggerCopyFeedback();
  widget.triggerCopyFeedback();
  assert.equal(timers.queue.size, 1);
  timers.flush();
  assert.deepEqual(states, [true, true, false]);
  assert.equal(widget.pending, null);
});

test('getCodeStats counts total lines, non-empty lines, and characters', () => {
  const widget = new CryptoExchangeProCodeBlockWidget();
  assert.deepEqual(widget.getCodeStats(''), { lines: 0, nonEmptyLines: 0, characters: 0 });
  assert.deepEqual(widget.getCodeStats('const a = 1;\n\nconst b = 2;'), {
    lines: 3,
    nonEmptyLines: 2,
    characters: 26,
  });
});

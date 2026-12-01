import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { EdtechAcademyCodeBlockWidget, LANGUAGES, highlightLine, textareaCopy } from './copy-code-block.js';

// Timers that only fire when the test says so.
function manualTimers() {
  const queue = new Map();
  let id = 0;
  return {
    queue,
    schedule: (fn, ms) => { queue.set(++id, { fn, ms }); return id; },
    cancel: (key) => { queue.delete(key); },
    runAll() { for (const [key, { fn }] of [...queue]) { queue.delete(key); fn(); } },
  };
}

function setup(options = {}) {
  const timers = manualTimers();
  const seen = [];
  const widget = new EdtechAcademyCodeBlockWidget({
    fileName: 'kv_cache_size.py',
    clipboard: null,
    fallback: null,
    onChange: (state, message) => seen.push([state, message]),
    schedule: timers.schedule,
    cancel: timers.cancel,
    ...options,
  });
  return { widget, timers, seen };
}

const joined = (parts) => parts.map((part) => part.text).join('');
const typesOf = (parts, type) => parts.filter((part) => part.type === type).map((part) => part.text);

describe('formatLineNumbers', () => {
  it('numbers every line, keeps blank ones and ignores a single trailing newline', () => {
    const { widget } = setup();
    assert.deepEqual(widget.formatLineNumbers('LAYERS = 32\n\nprint(LAYERS)\n'), [
      { number: 1, text: 'LAYERS = 32' },
      { number: 2, text: '' },
      { number: 3, text: 'print(LAYERS)' },
    ]);
  });

  it('treats CRLF and CR as line breaks and handles empty input', () => {
    const { widget } = setup();
    assert.deepEqual(widget.formatLineNumbers('a\r\nb\rc').map((line) => line.text), ['a', 'b', 'c']);
    assert.deepEqual(widget.formatLineNumbers(''), []);
    assert.deepEqual(widget.formatLineNumbers(undefined), []);
    assert.equal(widget.formatLineNumbers('x\n\n').length, 2, 'only one trailing newline is dropped');
    assert.equal(widget.formatLineNumbers('\tindented')[0].text, '\tindented', 'tabs are left alone');
  });
});

describe('copySnippet', () => {
  it('uses the Clipboard API first and passes the exact text', async () => {
    const written = [];
    const { widget, seen } = setup({ clipboard: { writeText: async (text) => { written.push(text); } }, fallback: () => assert.fail('fallback not needed') });
    assert.equal(await widget.copySnippet('BLOCK_TOKENS = 16\n'), 'clipboard');
    assert.deepEqual(written, ['BLOCK_TOKENS = 16\n']);
    assert.deepEqual(seen, [['copied', 'Copied kv_cache_size.py to the clipboard.']]);
  });

  it('falls back to the textarea copy when the clipboard is missing or refuses', async () => {
    const used = [];
    const fallback = (text) => { used.push(text); return true; };
    assert.equal(await setup({ fallback }).widget.copySnippet('a'), 'fallback');
    const refusing = { writeText: async () => { throw new Error('NotAllowedError'); } };
    assert.equal(await setup({ clipboard: refusing, fallback }).widget.copySnippet('b'), 'fallback');
    assert.deepEqual(used, ['a', 'b']);
  });

  it('reports failure when nothing works, and refuses blank input', async () => {
    const broken = setup({ clipboard: { writeText: async () => { throw new Error('denied'); } }, fallback: () => { throw new Error('no execCommand'); } });
    assert.equal(await broken.widget.copySnippet('x'), null);
    assert.equal(broken.widget.state, 'failed');
    assert.match(broken.seen[0][1], /Select the code and press Ctrl\+C/);

    const blank = setup({ clipboard: { writeText: async () => assert.fail('should not copy') } });
    assert.equal(await blank.widget.copySnippet('  \n '), null);
    assert.deepEqual(blank.seen, [['failed', 'Nothing to copy in this box.']]);
  });
});

describe('triggerCopyFeedback', () => {
  it('goes back to idle after the delay, and a second copy restarts the timer', () => {
    const { widget, timers, seen } = setup({ feedbackMs: 1500 });
    assert.equal(widget.triggerCopyFeedback(), 'copied');
    assert.equal(timers.queue.size, 1);
    assert.equal([...timers.queue.values()][0].ms, 1500);
    widget.triggerCopyFeedback('fallback');
    assert.equal(timers.queue.size, 1, 'old timer cancelled');
    timers.runAll();
    assert.equal(widget.state, 'idle');
    assert.equal(widget.message, '');
    assert.deepEqual(seen.map(([state]) => state), ['copied', 'copied', 'idle']);
  });
});

describe('textareaCopy', () => {
  it('copies through a hidden textarea, removes it and gives focus back', () => {
    const log = [];
    const previous = { focus: () => log.push('focus back') };
    const doc = {
      activeElement: previous,
      body: { append: (el) => log.push(`append ${el.value}`) },
      createElement: () => ({ style: {}, setAttribute() {}, select: () => log.push('select'), remove: () => log.push('remove') }),
      execCommand: (command) => { log.push(command); return true; },
    };
    assert.equal(textareaCopy('set -euo pipefail', doc), true);
    assert.deepEqual(log, ['append set -euo pipefail', 'select', 'copy', 'remove', 'focus back']);
    assert.equal(textareaCopy('x', {}), false, 'no document, no copy');
  });
});

describe('highlightLine', () => {
  it('marks keywords, strings, numbers and comments in Python', () => {
    const parts = highlightLine('def blocks_for(tokens):  # round up', 'python');
    assert.deepEqual(typesOf(parts, 'keyword'), ['def']);
    assert.deepEqual(typesOf(parts, 'comment'), ['# round up']);
    const fstring = highlightLine('print(f"{per_token // 1024} KiB # not a comment")', 'python');
    assert.deepEqual(typesOf(fstring, 'string'), ['"{per_token // 1024} KiB # not a comment"']);
    assert.deepEqual(typesOf(fstring, 'comment'), []);
  });

  it('marks bash flags and keeps $# out of comments', () => {
    const parts = highlightLine('  --gpu-memory-utilization 0.90 \\', 'bash');
    assert.deepEqual(typesOf(parts, 'flag'), ['--gpu-memory-utilization']);
    assert.deepEqual(typesOf(parts, 'number'), ['0.90']);
    assert.deepEqual(typesOf(highlightLine('echo $# args  # count', 'bash'), 'comment'), ['# count']);
    assert.deepEqual(typesOf(highlightLine('vllm serve "$MODEL"', 'bash'), 'flag'), [], 'a dash inside a word is not a flag');
  });

  it('treats C #include lines as directives and // as a comment', () => {
    assert.deepEqual(highlightLine('#include <linux/bpf.h>', 'c'), [{ type: 'directive', text: '#include <linux/bpf.h>' }]);
    const parts = highlightLine('    return XDP_PASS; // let it through', 'c');
    assert.deepEqual(typesOf(parts, 'keyword'), ['return']);
    assert.deepEqual(typesOf(parts, 'comment'), ['// let it through']);
    assert.deepEqual(highlightLine('anything', 'cobol'), [{ type: 'plain', text: 'anything' }], 'unknown language stays plain');
  });

  it('gives back every snippet on the page unchanged, line by line', () => {
    const html = readFileSync(new URL('./copy-code-block.html', import.meta.url), 'utf8');
    const boxes = [...html.matchAll(/data-language="(\w+)"[\s\S]*?<code>([\s\S]*?)<\/code>/g)];
    assert.equal(boxes.length, 3);
    for (const [, language, escaped] of boxes) {
      assert.ok(LANGUAGES[language], `${language} is supported`);
      const source = escaped.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
      for (const line of source.split('\n')) assert.equal(joined(highlightLine(line, language)), line);
    }
  });
});

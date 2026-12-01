import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CybersecuritySentinelCodeBlockWidget, tokenize } from './copy-code-block.js';

// Timers the test fires by hand.
function handTimers() {
  const jobs = new Map();
  let id = 0;
  return {
    jobs,
    wait: (fn, ms) => { id += 1; jobs.set(id, { fn, ms }); return id; },
    stopWaiting: (key) => jobs.delete(key),
    fire: () => { for (const [key, job] of [...jobs]) { jobs.delete(key); job.fn(); } },
  };
}

const text = (tokens) => tokens.map((t) => t.text).join('');
const marked = (tokens) => tokens.filter((t) => t.type !== 'plain').map((t) => `${t.type}:${t.text.trim()}`);

// The snippets as they appear on the page, with the HTML entities decoded.
function pageSnippets() {
  const html = readFileSync(new URL('./copy-code-block.html', import.meta.url), 'utf8');
  return [...html.matchAll(/<code data-lang="(\w+)">([\s\S]*?)<\/code>/g)].map(([, lang, body]) => ({
    lang,
    code: body.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'),
  }));
}

test('formatLineNumbers splits on any line ending and reports the number width', () => {
  const widget = new CybersecuritySentinelCodeBlockWidget();
  const out = widget.formatLineNumbers('a\r\nb\rc\n');
  assert.deepEqual(out.lines, [{ number: 1, text: 'a' }, { number: 2, text: 'b' }, { number: 3, text: 'c' }]);
  assert.equal(out.digits, 1);
  assert.equal(widget.formatLineNumbers('x\n'.repeat(120)).digits, 3);
  assert.deepEqual(widget.formatLineNumbers('top\n\n').lines.map((l) => l.text), ['top', '']);
  assert.deepEqual(widget.formatLineNumbers(''), { lines: [], digits: 1 });
  assert.deepEqual(widget.formatLineNumbers(null).lines, []);
});

test('tokenize colours YAML keys, list dashes, quoted strings and literals', () => {
  const key = tokenize('    ParentImage|endswith:', 'yaml');
  assert.deepEqual(marked(key), ['key:ParentImage|endswith']);
  assert.deepEqual(marked(tokenize("      - '\\winword.exe'", 'yaml')), ['punct:-', "string:'\\winword.exe'"]);
  assert.deepEqual(marked(tokenize('  condition: parent and encoded  # both', 'yaml')), ['key:condition', 'literal:and', 'comment:# both']);
  // A # inside a quoted value is not a comment.
  assert.deepEqual(marked(tokenize("title: 'C# loader'", 'yaml')), ['key:title', "string:'C# loader'"]);
});

test('tokenize handles Bash pipes, flags, variables and quoted awk programs', () => {
  const line = "  | awk '{print $(NF-3)}' | sort -rn | head -n 10 \\";
  assert.equal(text(tokenize(line, 'bash')), line);
  assert.deepEqual(marked(tokenize(line, 'bash')), ['punct:|', 'keyword:awk', "string:'{print $(NF-3)}'", 'punct:|', 'keyword:sort', 'flag:-rn', 'punct:|', 'keyword:head', 'flag:-n', 'number:10', 'punct:\\']);
  assert.deepEqual(marked(tokenize('echo "$HOME" $USER # who', 'bash')), ['string:"$HOME"', 'variable:$USER', 'comment:# who']);
  // "$#" is a variable, not the start of a comment.
  assert.deepEqual(marked(tokenize('echo $#', 'bash')), ['variable:$#']);
});

test('tokenize handles Python docstrings, prefixed strings and comments after code', () => {
  assert.deepEqual(marked(tokenize('    """Doc with # inside."""', 'py')), ['string:"""Doc with # inside."""']);
  assert.deepEqual(marked(tokenize('for chunk in iter(f, b""):  # read', 'py')), ['keyword:for', 'keyword:in', 'builtin:iter', 'string:b""', 'comment:# read']);
  assert.deepEqual(marked(tokenize('open("rb")', 'py')), ['builtin:open', 'string:"rb"']);
  // Unknown languages and empty lines stay plain.
  assert.deepEqual(tokenize('anything', 'cobol'), [{ type: 'plain', text: 'anything' }]);
  assert.deepEqual(tokenize('', 'py'), []);
});

test('every snippet on the page tokenizes back to exactly the same text', () => {
  const snippets = pageSnippets();
  assert.deepEqual(snippets.map((s) => s.lang), ['yaml', 'bash', 'py']);
  for (const { lang, code } of snippets) {
    for (const line of code.split('\n')) assert.equal(text(tokenize(line, lang)), line, `${lang}: ${line}`);
  }
});

test('copySnippet writes through the Clipboard API and the copied state times out', async () => {
  const timers = handTimers();
  const copied = [];
  const states = [];
  const widget = new CybersecuritySentinelCodeBlockWidget({
    clipboard: { writeText: async (value) => { copied.push(value); } },
    onState: (on) => states.push(on),
    holdMs: 2000,
    ...timers,
  });
  assert.deepEqual(await widget.copySnippet('grep x\r\nsort\n'), { ok: true, method: 'clipboard' });
  assert.deepEqual(copied, ['grep x\nsort\n']);
  assert.equal(widget.copied, true);
  assert.equal([...timers.jobs.values()][0].ms, 2000);
  timers.fire();
  assert.equal(widget.copied, false);
  assert.deepEqual(states, [true, false]);
});

test('copySnippet uses the fallback when the Clipboard API is denied or missing', async () => {
  const used = [];
  const denied = new CybersecuritySentinelCodeBlockWidget({
    clipboard: { writeText: () => Promise.reject(Object.assign(new Error('nope'), { name: 'NotAllowedError' })) },
    fallback: (value) => { used.push(value); return true; },
    ...handTimers(),
  });
  assert.deepEqual(await denied.copySnippet('id'), { ok: true, method: 'fallback' });
  assert.deepEqual(used, ['id']);

  const missing = new CybersecuritySentinelCodeBlockWidget({ clipboard: undefined, fallback: () => true, ...handTimers() });
  assert.equal((await missing.copySnippet('id')).method, 'fallback');
});

test('copySnippet reports why it failed and never shows the copied state', async () => {
  const states = [];
  const onState = (on) => states.push(on);
  const denied = new CybersecuritySentinelCodeBlockWidget({
    clipboard: { writeText: () => Promise.reject(Object.assign(new Error('nope'), { name: 'NotAllowedError' })) },
    fallback: () => false,
    onState,
    ...handTimers(),
  });
  assert.deepEqual(await denied.copySnippet('id'), { ok: false, method: 'none', error: 'permission' });

  const broken = new CybersecuritySentinelCodeBlockWidget({ clipboard: null, fallback: () => { throw new Error('boom'); }, onState, ...handTimers() });
  assert.deepEqual(await broken.copySnippet('id'), { ok: false, method: 'none', error: 'no-clipboard' });

  let writes = 0;
  const blank = new CybersecuritySentinelCodeBlockWidget({ clipboard: { writeText: async () => { writes += 1; } }, onState, ...handTimers() });
  assert.equal((await blank.copySnippet(' \n\t')).error, 'empty');
  assert.equal(writes, 0);
  assert.deepEqual(states, []);
});

test('triggerCopyFeedback keeps a single pending timer when called twice', () => {
  const timers = handTimers();
  const states = [];
  const widget = new CybersecuritySentinelCodeBlockWidget({ onState: (on) => states.push(on), ...timers });
  widget.triggerCopyFeedback();
  widget.triggerCopyFeedback();
  assert.equal(timers.jobs.size, 1);
  timers.fire();
  assert.deepEqual(states, [true, true, false]);
  assert.equal(widget.timer, null);
});

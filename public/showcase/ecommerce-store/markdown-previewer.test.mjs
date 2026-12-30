import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { EcommerceStoreMarkdownParser, SAMPLE_DOCUMENT, HOSTILE_DOCUMENT } from './markdown-previewer.js';

const p = new EcommerceStoreMarkdownParser();
// Tags with their quoted attribute values blanked, so only real attribute names remain.
const tagsOf = (html) => (html.match(/<[^>]*>/g) || []).map((tag) => tag.replace(/"[^"]*"/g, '""'));
const snip = (syntax, value, a = value.length, b = a) => new EcommerceStoreMarkdownParser().insertSnippet(syntax, { value, selectionStart: a, selectionEnd: b });

describe('escapeHtml', () => {
  it('escapes the characters that open tags and attributes', () => {
    assert.equal(p.escapeHtml(`<a href="x" onclick='y'>&\``), '&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;&#96;');
  });
  it('returns an empty string for null, undefined and keeps numbers as text', () => {
    assert.equal(p.escapeHtml(null), '');
    assert.equal(p.escapeHtml(undefined), '');
    assert.equal(p.escapeHtml(42), '42');
  });
  it('does not double decode existing entities', () => {
    assert.equal(p.escapeHtml('&lt;b&gt;'), '&amp;lt;b&amp;gt;');
  });
});

describe('parseMarkdown blocks', () => {
  it('returns an empty string for empty or non-string input', () => {
    assert.equal(p.parseMarkdown(''), '');
    assert.equal(p.parseMarkdown('   \n \n'), '');
    assert.equal(p.parseMarkdown(null), '');
    assert.equal(p.parseMarkdown(12), '');
  });
  it('renders headings level 1 to 6 and trims closing hashes', () => {
    const html = p.parseMarkdown('# One\n## Two ##\n###### Six');
    assert.ok(html.includes('<h1>One</h1>'));
    assert.ok(html.includes('<h2>Two</h2>'));
    assert.ok(html.includes('<h6>Six</h6>'));
  });
  it('does not treat seven hashes or a hash without space as a heading', () => {
    assert.ok(!p.parseMarkdown('####### too deep').includes('<h'));
    assert.ok(!p.parseMarkdown('#hashtag').includes('<h'));
  });
  it('joins consecutive lines into one paragraph with line breaks', () => {
    assert.equal(p.parseMarkdown('first\nsecond\n\nthird'), '<p>first<br>second</p>\n<p>third</p>');
  });
  it('renders bullet lists with -, * and +', () => {
    assert.equal(p.parseMarkdown('- a\n* b\n+ c'), '<ul><li>a</li><li>b</li><li>c</li></ul>');
  });
  it('renders ordered lists and keeps a custom start number', () => {
    assert.equal(p.parseMarkdown('1. a\n2. b'), '<ol><li>a</li><li>b</li></ol>');
    assert.ok(p.parseMarkdown('3. a\n4. b').startsWith('<ol start="3">'));
  });
  it('renders task list items with disabled checkboxes', () => {
    const html = p.parseMarkdown('- [x] done\n- [ ] open');
    assert.ok(html.includes('<input type="checkbox" disabled checked aria-label="Done"> done'));
    assert.ok(html.includes('<input type="checkbox" disabled aria-label="Not done"> open'));
  });
  it('switches between list types and paragraphs', () => {
    const html = p.parseMarkdown('- a\n1. b\ntext');
    assert.equal(html, '<ul><li>a</li></ul>\n<ol><li>b</li></ol>\n<p>text</p>');
  });
  it('renders blockquotes, including nested blocks', () => {
    const html = p.parseMarkdown('> **Note**\n> - item');
    assert.ok(html.startsWith('<blockquote>'));
    assert.ok(html.includes('<strong>Note</strong>'));
    assert.ok(html.includes('<ul><li>item</li></ul>'));
  });
  it('renders horizontal rules', () => {
    assert.equal(p.parseMarkdown('---'), '<hr>');
    assert.equal(p.parseMarkdown('* * *'), '<hr>');
  });
  it('renders fenced code blocks verbatim with an escaped body', () => {
    const html = p.parseMarkdown('```js\nconst a = "<b>" && **x**;\n```');
    assert.equal(html, '<pre><code class="language-js">const a = &quot;&lt;b&gt;&quot; &amp;&amp; **x**;</code></pre>');
  });
  it('closes an unterminated fence at the end of input', () => {
    assert.equal(p.parseMarkdown('```\nopen'), '<pre><code>open</code></pre>');
  });
  it('supports tilde fences and keeps blank lines inside code', () => {
    assert.equal(p.parseMarkdown('~~~\na\n\nb\n~~~'), '<pre><code>a\n\nb</code></pre>');
  });
  it('sanitises the fence language so it cannot break out of the attribute', () => {
    const html = p.parseMarkdown('```js" onmouseover="x\ncode\n```');
    assert.ok(!tagsOf(html).some((tag) => tag.includes('onmouseover')), html);
  });
  it('normalises Windows and old Mac line endings', () => {
    assert.equal(p.parseMarkdown('# A\r\n\r\ntext\r- x'), '<h1>A</h1>\n<p>text</p>\n<ul><li>x</li></ul>');
  });
  it('is deterministic for the same input', () => {
    assert.equal(p.parseMarkdown(SAMPLE_DOCUMENT), p.parseMarkdown(SAMPLE_DOCUMENT));
  });
});

describe('parseMarkdown inline', () => {
  it('renders bold, italic and strikethrough', () => {
    assert.equal(p.parseInline('**b** _i_ *j* ~~s~~'), '<strong>b</strong> <em>i</em> <em>j</em> <del>s</del>');
  });
  it('does not italicise snake_case words', () => {
    assert.equal(p.parseInline('use my_var_name here'), 'use my_var_name here');
  });
  it('keeps code span content literal', () => {
    assert.equal(p.parseInline('`**x** <b>`'), '<code>**x** &lt;b&gt;</code>');
  });
  it('renders links with title and opens external links safely', () => {
    const html = p.parseInline('[shop](https://example.com/a?x=1&y=2 "Nexus")');
    assert.equal(html, '<a href="https://example.com/a?x=1&amp;y=2" title="Nexus" target="_blank" rel="noopener noreferrer">shop</a>');
  });
  it('allows relative, anchor and mailto links without target', () => {
    assert.equal(p.parseInline('[a](/cart)'), '<a href="/cart">a</a>');
    assert.equal(p.parseInline('[a](#top)'), '<a href="#top">a</a>');
    assert.equal(p.parseInline('[m](mailto:a@b.co)'), '<a href="mailto:a@b.co">m</a>');
  });
  it('honours backslash escapes', () => {
    assert.equal(p.parseInline('\\*not bold\\*'), '*not bold*');
  });
  it('parses emphasis inside a link label', () => {
    assert.ok(p.parseInline('[**hot**](/deals)').includes('<a href="/deals"><strong>hot</strong></a>'));
  });
  it('strips NUL characters so placeholders cannot be forged', () => {
    const html = p.parseInline('a\u00000\u0000 `x`');
    assert.ok(!html.includes('\u0000'));
  });
});

describe('XSS safety', () => {
  const dangerous = [
    '<script>alert(1)</script>',
    '<img src=x onerror=alert(1)>',
    '<svg/onload=alert(1)>',
    '<iframe src="javascript:alert(1)"></iframe>',
    '<a href="javascript:alert(1)">x</a>'
  ];
  for (const payload of dangerous) {
    it(`shows ${payload} as text`, () => {
      const html = p.parseMarkdown(payload);
      assert.ok(!/<(script|img|svg|iframe|a)\b/i.test(html), html);
      assert.ok(html.includes('&lt;'));
    });
  }
  it('blocks javascript:, data: and vbscript: link targets', () => {
    for (const url of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,x', 'vbscript:x', 'java\tscript:alert(1)', ' javascript:alert(1)']) {
      const html = p.parseInline(`[click](${url.replace(/\s/g, (c) => c)})`);
      assert.ok(!/href=/i.test(html), `${JSON.stringify(url)} -> ${html}`);
    }
  });
  it('blocks protocol-relative and unknown scheme targets', () => {
    assert.equal(p.sanitizeUrl('//evil.example'), null);
    assert.equal(p.sanitizeUrl('ftp://x'), null);
    assert.equal(p.sanitizeUrl('1:2'), null);
    assert.equal(p.sanitizeUrl(''), null);
    assert.equal(p.sanitizeUrl(undefined), null);
    assert.equal(p.sanitizeUrl('https://ok.example'), 'https://ok.example');
  });
  it('cannot break out of the href or title attribute', () => {
    const html = p.parseInline('[x](https://a.example/"onmouseover="y)');
    assert.ok(!tagsOf(html).some((tag) => /\sonmouseover=/.test(tag)), html);
    const titled = p.parseInline('[x](https://a.example "t\' onmouseover=\'y")');
    assert.ok(!tagsOf(titled).some((tag) => /\sonmouseover=/.test(tag)), titled);
    assert.ok(titled.includes('title="t&#39; onmouseover=&#39;y"'));
  });
  it('renders the hostile demo document without any live script, image or event handler', () => {
    const html = p.parseMarkdown(HOSTILE_DOCUMENT);
    assert.ok(!/<script|<img|javascript:/i.test(html.replace(/&lt;[^]*?&gt;/g, '')));
    assert.ok(html.includes('&lt;script&gt;'));
    assert.ok(html.includes('href="https://example.com/returns"'));
  });
});

describe('outline and stats', () => {
  it('lists headings and skips those inside code fences', () => {
    const o = p.outline('# A\n```\n# hidden\n```\n## B ##');
    assert.deepEqual(o, [{ level: 1, text: 'A' }, { level: 2, text: 'B' }]);
  });
  it('returns an empty outline for bad input', () => {
    assert.deepEqual(p.outline(null), []);
    assert.deepEqual(p.outline(''), []);
  });
  it('counts words, characters and reading minutes', () => {
    assert.deepEqual(p.stats(''), { words: 0, characters: 0, minutes: 0 });
    assert.deepEqual(p.stats('one two  three'), { words: 3, characters: 14, minutes: 1 });
    assert.equal(p.stats(Array(401).fill('w').join(' ')).minutes, 3);
  });
  it('respects a custom words-per-minute and ignores invalid values', () => {
    assert.equal(new EcommerceStoreMarkdownParser({ wordsPerMinute: 100 }).stats(Array(150).fill('w').join(' ')).minutes, 2);
    assert.equal(new EcommerceStoreMarkdownParser({ wordsPerMinute: -5 }).wordsPerMinute, 200);
  });
});

describe('insertSnippet', () => {
  it('wraps a selection in bold and keeps it selected', () => {
    const r = snip('bold', 'buy now please', 4, 7);
    assert.equal(r.value, 'buy **now** please');
    assert.equal(r.value.slice(r.selectionStart, r.selectionEnd), 'now');
  });
  it('inserts a selected placeholder when nothing is selected', () => {
    const r = snip('italic', 'a b', 1, 1);
    assert.equal(r.value, 'a_italic text_ b');
    assert.equal(r.value.slice(r.selectionStart, r.selectionEnd), 'italic text');
  });
  it('toggles bold off when the markers surround the selection', () => {
    const r = snip('bold', '**now**', 2, 5);
    assert.equal(r.value, 'now');
    assert.equal(r.value.slice(r.selectionStart, r.selectionEnd), 'now');
  });
  it('toggles off when the selection includes the markers', () => {
    const r = snip('code', '`x`', 0, 3);
    assert.equal(r.value, 'x');
  });
  it('supports strike and inline code', () => {
    assert.equal(snip('strike', 'old', 0, 3).value, '~~old~~');
    assert.equal(snip('code', 'sku', 0, 3).value, '`sku`');
  });
  it('creates a link and selects the URL part', () => {
    const r = snip('link', 'see docs', 4, 8);
    assert.equal(r.value, 'see [docs](https://)');
    assert.equal(r.value.slice(r.selectionStart, r.selectionEnd), 'https://');
  });
  it('creates a link with a placeholder label from an empty selection', () => {
    assert.equal(snip('link', '', 0, 0).value, '[link text](https://)');
  });
  it('prefixes headings and replaces an existing heading level', () => {
    assert.equal(snip('h2', 'Title', 0, 0).value, '## Title');
    assert.equal(snip('h3', '# Title', 2, 2).value, '### Title');
  });
  it('removes a heading prefix when applied twice', () => {
    assert.equal(snip('h1', '# Title', 0, 0).value, 'Title');
  });
  it('turns every selected line into a bullet and toggles back', () => {
    const on = snip('ul', 'a\nb\nc', 0, 5);
    assert.equal(on.value, '- a\n- b\n- c');
    const off = snip('ul', on.value, on.selectionStart, on.selectionEnd);
    assert.equal(off.value, 'a\nb\nc');
  });
  it('only touches the lines that intersect the selection', () => {
    assert.equal(snip('quote', 'one\ntwo\nthree', 5, 6).value, 'one\n> two\nthree');
  });
  it('does not include the next line when the selection ends after a newline', () => {
    assert.equal(snip('ul', 'a\nb', 0, 2).value, '- a\nb');
  });
  it('numbers ordered lists and toggles them off', () => {
    const on = snip('ol', 'x\ny', 0, 3);
    assert.equal(on.value, '1. x\n2. y');
    assert.equal(snip('ol', on.value, 0, on.value.length).value, 'x\ny');
  });
  it('adds a task checkbox prefix', () => {
    assert.equal(snip('task', 'pack', 0, 0).value, '- [ ] pack');
  });
  it('uses a placeholder for an empty line list item', () => {
    assert.equal(snip('ul', '', 0, 0).value, '- List item');
  });
  it('inserts a fenced code block around the selection on its own lines', () => {
    const r = snip('codeblock', 'run npm test now', 4, 12);
    assert.equal(r.value, 'run \n```\nnpm test\n```\n now');
    assert.equal(r.value.slice(r.selectionStart, r.selectionEnd), 'npm test');
  });
  it('inserts a horizontal rule with blank lines around it', () => {
    const r = snip('hr', 'abc', 3, 3);
    assert.equal(r.value, 'abc\n\n---\n');
    assert.equal(r.selectionStart, r.value.length);
  });
  it('leaves the state alone for an unknown syntax', () => {
    const r = snip('sparkles', 'text', 1, 2);
    assert.deepEqual(r, { value: 'text', selectionStart: 1, selectionEnd: 2 });
  });
  it('clamps and orders out-of-range selections', () => {
    const engine = new EcommerceStoreMarkdownParser();
    assert.deepEqual(engine.setState('abc', 99, -4), { value: 'abc', selectionStart: 0, selectionEnd: 3 });
    assert.deepEqual(engine.setState(undefined, 2, 2), { value: '', selectionStart: 0, selectionEnd: 0 });
  });
  it('keeps its own state between calls so toggles chain', () => {
    const engine = new EcommerceStoreMarkdownParser();
    engine.setState('word', 0, 4);
    engine.insertSnippet('bold');
    assert.equal(engine.getState().value, '**word**');
    engine.insertSnippet('bold');
    assert.equal(engine.getState().value, 'word');
  });
  it('produces output that parses back to the expected HTML', () => {
    const r = snip('bold', 'sale', 0, 4);
    assert.equal(p.parseMarkdown(r.value), '<p><strong>sale</strong></p>');
  });
});

describe('sample document', () => {
  it('renders every block type the previewer advertises', () => {
    const html = p.parseMarkdown(SAMPLE_DOCUMENT);
    for (const needle of ['<h1>', '<h2>', '<h3>', '<ul>', '<ol>', '<blockquote>', '<pre><code class="language-json">', '<hr>', 'class="task-item"', '<a href="mailto:']) {
      assert.ok(html.includes(needle), `missing ${needle}`);
    }
  });
});

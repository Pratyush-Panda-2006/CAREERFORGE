import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CulinaryBistroRegexTester, normalizeFlags, looksRisky, escapeHtml, cleanErrorMessage, describeFlag,
  BISTRO_PRESETS, MAX_MATCHES, RISKY_TEXT_LIMIT
} from './regex-tester-live.js';

const make = (pattern, flags, opts) => {
  const t = new CulinaryBistroRegexTester(opts);
  const status = t.compilePattern(pattern, flags);
  return { t, status };
};

test('normalizeFlags orders flags canonically and reports unknown and repeated ones', () => {
  assert.deepEqual(normalizeFlags('uigm'), { flags: 'gimu', unknown: [], duplicated: [] });
  assert.deepEqual(normalizeFlags(['s', 'g']), { flags: 'gs', unknown: [], duplicated: [] });
  assert.deepEqual(normalizeFlags('gx'), { flags: 'g', unknown: ['x'], duplicated: [] });
  assert.deepEqual(normalizeFlags('gg'), { flags: 'g', unknown: [], duplicated: ['g'] });
  assert.deepEqual(normalizeFlags(undefined), { flags: '', unknown: [], duplicated: [] });
  assert.deepEqual(normalizeFlags(42), { flags: '', unknown: [], duplicated: [] });
});

test('describeFlag names the five supported flags', () => {
  assert.equal(describeFlag('g'), 'global');
  assert.equal(describeFlag('s'), 'dot matches newline');
  assert.equal(describeFlag('z'), 'unknown flag');
});

test('compilePattern accepts a valid pattern and canonicalises flags', () => {
  const { status } = make('a(b)', 'ig');
  assert.equal(status.ok, true);
  assert.equal(status.flags, 'gi');
  assert.equal(status.error, null);
});

test('compilePattern treats an empty pattern as nothing to test, not an error', () => {
  const { t, status } = make('', 'g');
  assert.equal(status.ok, true);
  assert.equal(status.empty, true);
  assert.deepEqual(t.findMatches('anything'), []);
});

test('compilePattern reports invalid syntax without throwing', () => {
  for (const bad of ['(', '[a-', '*abc', 'a{2,1}', '\\']) {
    const { t, status } = make(bad, 'g');
    assert.equal(status.ok, false, bad);
    assert.ok(status.error && status.error.length > 0, bad);
    assert.deepEqual(t.findMatches('abc'), [], bad);
  }
});

test('error messages are short and capitalised', () => {
  const { status } = make('(abc', '');
  assert.match(status.error, /^[A-Z]/);
  assert.ok(!status.error.includes('Invalid regular expression:'));
  assert.equal(cleanErrorMessage(null), 'Invalid regular expression');
});

test('compilePattern rejects unsupported and repeated flags', () => {
  assert.match(make('a', 'gy').status.error, /Unsupported flag: y/);
  assert.match(make('a', 'gyd').status.error, /Unsupported flags: y, d/);
  assert.match(make('a', 'gg').status.error, /Repeated flag: g/);
});

test('compilePattern rejects non-string patterns', () => {
  const t = new CulinaryBistroRegexTester();
  assert.equal(t.compilePattern(null, 'g').ok, false);
  assert.equal(t.compilePattern(123, 'g').ok, false);
});

test('unicode flag turns on unicode-only syntax errors', () => {
  assert.equal(make('\\p{L}+', 'u').status.ok, true);
  assert.equal(make('\\p{L}+', '').status.ok, true);
  assert.equal(make('\\-', 'u').status.ok, false);
  assert.equal(make('\\-', '').status.ok, true);
});

test('findMatches returns every match with index, end and text under g', () => {
  const { t } = make('\\d+', 'g');
  const m = t.findMatches('a1 b22 c333');
  assert.deepEqual(m.map((x) => [x.text, x.index, x.end, x.number]), [['1', 1, 2, 0], ['22', 4, 6, 1], ['333', 8, 11, 2]]);
});

test('without the g flag only the first match is returned', () => {
  const { t } = make('\\d+', '');
  const m = t.findMatches('a1 b22 c333');
  assert.equal(m.length, 1);
  assert.equal(m[0].text, '1');
});

test('running the same compiled pattern twice gives identical results (no lastIndex leak)', () => {
  const { t } = make('o', 'g');
  const a = t.findMatches('foo boo');
  const b = t.findMatches('foo boo');
  assert.deepEqual(a, b);
  assert.equal(a.length, 4);
});

test('i, m and s flags change matching', () => {
  assert.equal(make('API', 'g').t.findMatches('api API').length, 1);
  assert.equal(make('API', 'gi').t.findMatches('api API').length, 2);
  assert.equal(make('^x', 'g').t.findMatches('x\nx').length, 1);
  assert.equal(make('^x', 'gm').t.findMatches('x\nx').length, 2);
  assert.equal(make('a.b', 'g').t.findMatches('a\nb').length, 0);
  assert.equal(make('a.b', 'gs').t.findMatches('a\nb').length, 1);
});

test('numbered capture groups carry text and exact ranges', () => {
  const { t } = make('(API)-(\\d{4})', 'g');
  const [m] = t.findMatches('code API-2041 here');
  assert.equal(m.groups.length, 2);
  assert.deepEqual(m.groups.map((g) => [g.number, g.text, g.start, g.end, g.name]), [
    [1, 'API', 5, 8, null],
    [2, '2041', 9, 13, null]
  ]);
});

test('named groups are tied to their numbers', () => {
  const { t, status } = make('(?<level>[A-Z]+)(?<code>\\d{2})', 'g');
  assert.deepEqual(status.groupNames, ['level', 'code']);
  const [m] = t.findMatches('WARN42');
  assert.deepEqual(m.groups.map((g) => g.name), ['level', 'code']);
  assert.deepEqual(m.groups.map((g) => g.text), ['WARN', '42']);
});

test('an optional group that did not take part is reported as unmatched', () => {
  const { t } = make('(API)(?:-([A-Z]))?', 'g');
  const [m] = t.findMatches('API');
  assert.equal(m.groups[1].matched, false);
  assert.equal(m.groups[1].text, '');
  assert.equal(m.groups[1].start, null);
});

test('an empty-string capture is distinguished from an unmatched group', () => {
  const { t } = make('a(b*)c', 'g');
  const [m] = t.findMatches('ac');
  assert.equal(m.groups[0].matched, true);
  assert.equal(m.groups[0].text, '');
});

test('zero-length matches advance and never loop forever', () => {
  const { t } = make('x*', 'g');
  const m = t.findMatches('abc');
  assert.equal(m.length, 4);
  assert.deepEqual(m.map((x) => x.index), [0, 1, 2, 3]);
  assert.ok(m.every((x) => x.text === ''));
});

test('zero-length matches step over astral characters under the u flag', () => {
  const { t } = make('', 'gu');
  assert.deepEqual(t.findMatches('x'), []);
  const r = make('(?:)', 'gu');
  const m = r.t.findMatches('a\u{1F600}b');
  assert.deepEqual(m.map((x) => x.index), [0, 1, 3, 4]);
});

test('match count is capped and the cap is flagged', () => {
  const { t } = make('a', 'g', { maxMatches: 10 });
  const m = t.findMatches('a'.repeat(50));
  assert.equal(m.length, 10);
  assert.equal(t.lastRun.capped, true);
  assert.equal(MAX_MATCHES, 500);
});

test('very long text is truncated and the run says so', () => {
  const { t } = make('a', 'g', { maxTextLength: 100 });
  const m = t.findMatches('a'.repeat(500));
  assert.equal(m.length, 100);
  assert.equal(t.lastRun.truncated, true);
  assert.equal(t.lastRun.analysedLength, 100);
});

test('nested quantifiers are flagged risky and only a short prefix is scanned', () => {
  assert.equal(looksRisky(['(a+', ')+$'].join('')), true);
  assert.equal(looksRisky(['(\\w*', ')*x'].join('')), true);
  assert.equal(looksRisky('(ab){2,}'), false);
  assert.equal(looksRisky('(a|b)+'), false);
  assert.equal(looksRisky('\\d+'), false);
  assert.equal(looksRisky(null), false);
  const nested = ['(a+', ')+$'].join('');
  const { t, status } = make(nested, '');
  assert.equal(status.risky, true);
  const started = Date.now();
  t.findMatches('a'.repeat(5000) + '!');
  assert.ok(Date.now() - started < 2000);
  assert.equal(t.lastRun.analysedLength, RISKY_TEXT_LIMIT);
});

test('findMatches tolerates non-string input', () => {
  const { t } = make('\\d', 'g');
  assert.deepEqual(t.findMatches(null), []);
  assert.deepEqual(t.findMatches(undefined), []);
  assert.equal(t.findMatches(12345).length, 5);
});

test('escapeHtml escapes the five dangerous characters', () => {
  assert.equal(escapeHtml(`<a href="x">&'</a>`), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;');
});

test('highlightMatches wraps matches and alternates the colour class', () => {
  const { t } = make('\\d+', 'g');
  const text = 'a1 b22 c333';
  const html = t.highlightMatches(text, t.findMatches(text));
  assert.equal(
    html,
    'a<mark class="cb-mark cb-m0" title="Match 1">1</mark> b<mark class="cb-mark cb-m1" title="Match 2">22</mark> c<mark class="cb-mark cb-m0" title="Match 3">333</mark>'
  );
});

test('highlightMatches escapes markup in the test string so it cannot inject HTML', () => {
  const { t } = make('<b>', 'g');
  const text = '<b>bold</b> & <script>alert(1)</script>';
  const html = t.highlightMatches(text, t.findMatches(text));
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('&lt;b&gt;</mark>'));
});

test('highlightMatches keeps text without matches intact and escaped', () => {
  const { t } = make('zzz', 'g');
  const html = t.highlightMatches('a < b', t.findMatches('a < b'));
  assert.equal(html, 'a &lt; b');
  assert.equal(t.highlightMatches('', []), '');
  assert.equal(t.highlightMatches(null, null), '');
});

test('highlightMatches marks empty matches without swallowing text', () => {
  const { t } = make('x*', 'g');
  const html = t.highlightMatches('ab', t.findMatches('ab'));
  assert.equal((html.match(/cb-empty/g) || []).length, 3);
  assert.equal(html.replace(/<span[^>]*><\/span>/g, ''), 'ab');
});

test('highlighted text reassembles to the original string', () => {
  const { t } = make('(\\w)(\\d)', 'g');
  const text = 'a1 <b2> c3 & d';
  const html = t.highlightMatches(text, t.findMatches(text));
  const plain = html.replace(/<\/?mark[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  assert.equal(plain, text);
});

test('highlightMatches notes truncated input', () => {
  const { t } = make('a', 'g', { maxTextLength: 10 });
  const text = 'a'.repeat(30);
  const html = t.highlightMatches(text, t.findMatches(text));
  assert.match(html, /20 more characters not scanned/);
});

test('summarize covers each state', () => {
  const { t } = make('\\d(\\d)?', 'g');
  assert.equal(t.summarize([]), 'No matches.');
  assert.equal(t.summarize(t.findMatches('1 22')), '2 matches, 2 capture group values.');
  assert.equal(t.summarize(t.findMatches('7')), '1 match, 1 capture group value.');
  assert.match(make('(', '').t.summarize([]), /^Pattern error: /);
  assert.equal(new CulinaryBistroRegexTester().summarize([]), 'Enter a pattern to start testing.');
});

test('a bad pattern after a good one clears the old regex', () => {
  const t = new CulinaryBistroRegexTester();
  t.compilePattern('a', 'g');
  assert.equal(t.findMatches('a').length, 1);
  t.compilePattern('(', 'g');
  assert.deepEqual(t.findMatches('a'), []);
  assert.ok(t.error);
});

test('every shipped bistro preset compiles and finds matches', () => {
  assert.ok(BISTRO_PRESETS.length >= 5);
  for (const preset of BISTRO_PRESETS) {
    const { t, status } = make(preset.pattern, preset.flags);
    assert.equal(status.ok, true, preset.id);
    assert.equal(status.risky, false, preset.id);
    assert.ok(t.findMatches(preset.text).length > 0, preset.id);
  }
});

test('preset results are deterministic and as documented', () => {
  const byId = (id) => BISTRO_PRESETS.find((p) => p.id === id);
  const run = (id) => { const p = byId(id); return make(p.pattern, p.flags).t.findMatches(p.text); };

  const booking = run('booking');
  assert.deepEqual(booking.map((x) => x.groups[0].text), ['Patel', 'Okafor', 'Lindqvist']);
  assert.deepEqual(booking[1].groups.map((g) => g.name), ['name', 'size', 'hour', 'min', 'ampm']);
  assert.equal(booking[1].groups[1].text, '12');

  const price = run('price');
  assert.deepEqual(price.map((x) => x.groups[0].text), ['Burrata and blood orange', 'Duck confit', "Chef's tasting", 'Lemon tart']);
  assert.equal(price[3].groups[2].text, '50');

  const allergen = run('allergen');
  assert.deepEqual(allergen.map((x) => x.text), ['[gf]', '[DF/GF]', '[nf]', '[VG/NF]']);
  assert.equal(allergen[0].groups[1].matched, false);
  assert.equal(allergen[1].groups[1].text, 'GF');

  const phone = run('phone');
  assert.equal(phone.length, 3);
  assert.equal(phone[1].groups[0].text, '415');
  assert.equal(phone[2].groups[3].text, '4');
  assert.equal(phone[2].groups[4].text, 'House salad');

  const cellar = run('cellar');
  assert.equal(cellar.length, 5);
  assert.equal(cellar[4].groups[0].text, 'Ch\u00e2teau Lune');
  assert.deepEqual(cellar[2].groups.map((g) => g.text), ['Gaja', '2015', 'Barolo']);
});

test('highlightSegments mirrors highlightMatches without any HTML', () => {
  const { t } = make('\\d+', 'g');
  const text = 'a1 <b>22';
  const segs = t.highlightSegments(text, t.findMatches(text));
  assert.deepEqual(segs.map((s) => [s.text, s.match]), [['a', null], ['1', 0], [' <b>', null], ['22', 1]]);
  assert.equal(segs.map((s) => s.text).join(''), text);
  assert.deepEqual(t.highlightSegments('', []), []);
});

test('the class name and public API match the issue contract', () => {
  const t = new CulinaryBistroRegexTester();
  assert.equal(typeof t.compilePattern, 'function');
  assert.equal(typeof t.findMatches, 'function');
  assert.equal(typeof t.highlightMatches, 'function');
});

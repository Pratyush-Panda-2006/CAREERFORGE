import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AutomotiveHypercarRegexTester, normalizeFlags, looksRisky, escapeHtml, cleanErrorMessage, describeFlag,
  TELEMETRY_PRESETS, MAX_MATCHES, RISKY_TEXT_LIMIT
} from './regex-tester-live.js';

const make = (pattern, flags, opts) => {
  const t = new AutomotiveHypercarRegexTester(opts);
  const status = t.compilePattern(pattern, flags);
  return { t, status };
};
// Backtracking-prone samples are assembled at runtime so no such pattern sits in the source as one literal.
const nestedPlus = (unit) => [`(${unit}`, ')+$'].join('');
const nestedStar = (unit) => [`(${unit}`, ')*x'].join('');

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
  assert.equal(describeFlag('i'), 'ignore case');
  assert.equal(describeFlag('m'), 'multiline');
  assert.equal(describeFlag('s'), 'dot matches newline');
  assert.equal(describeFlag('u'), 'unicode');
  assert.equal(describeFlag('z'), 'unknown flag');
});

test('compilePattern accepts a valid pattern and canonicalises flags', () => {
  const { status } = make('a(b)', 'ig');
  assert.equal(status.ok, true);
  assert.equal(status.flags, 'gi');
  assert.equal(status.error, null);
});

test('an empty pattern means nothing to test, not an error', () => {
  const { t, status } = make('', 'g');
  assert.equal(status.ok, true);
  assert.equal(status.empty, true);
  assert.deepEqual(t.findMatches('anything'), []);
});

test('invalid syntax is reported without throwing', () => {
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
  assert.equal(cleanErrorMessage(new Error('Invalid regular expression: /(/: Unterminated group')), 'Unterminated group');
  assert.equal(cleanErrorMessage(new Error('something else')), 'Something else');
});

test('unsupported and repeated flags are rejected', () => {
  assert.match(make('a', 'gy').status.error, /Unsupported flag: y/);
  assert.match(make('a', 'gyd').status.error, /Unsupported flags: y, d/);
  assert.match(make('a', 'gg').status.error, /Repeated flag: g/);
});

test('non-string patterns are rejected', () => {
  const t = new AutomotiveHypercarRegexTester();
  assert.equal(t.compilePattern(null, 'g').ok, false);
  assert.equal(t.compilePattern(123, 'g').ok, false);
});

test('the u flag turns on unicode-only syntax errors', () => {
  assert.equal(make('\\p{L}+', 'u').status.ok, true);
  assert.equal(make('\\-', 'u').status.ok, false);
  assert.equal(make('\\-', '').status.ok, true);
});

test('findMatches returns every match with index, end and text under g', () => {
  const { t } = make('\\d+', 'g');
  const m = t.findMatches('ep1 ep22 ep333');
  assert.deepEqual(m.map((x) => [x.text, x.index, x.end, x.number]), [['1', 2, 3, 0], ['22', 6, 8, 1], ['333', 11, 14, 2]]);
});

test('without the g flag only the first match is returned', () => {
  const { t } = make('\\d+', '');
  const m = t.findMatches('a1 b22 c333');
  assert.equal(m.length, 1);
  assert.equal(m[0].text, '1');
});

test('running the same compiled pattern twice gives identical results', () => {
  const { t } = make('o', 'g');
  const a = t.findMatches('foo boo');
  const b = t.findMatches('foo boo');
  assert.deepEqual(a, b);
  assert.equal(a.length, 4);
});

test('i, m and s flags change matching', () => {
  assert.equal(make('APEX', 'g').t.findMatches('apex APEX').length, 1);
  assert.equal(make('APEX', 'gi').t.findMatches('apex APEX').length, 2);
  assert.equal(make('^x', 'g').t.findMatches('x\nx').length, 1);
  assert.equal(make('^x', 'gm').t.findMatches('x\nx').length, 2);
  assert.equal(make('a.b', 'g').t.findMatches('a\nb').length, 0);
  assert.equal(make('a.b', 'gs').t.findMatches('a\nb').length, 1);
});

test('numbered capture groups carry text and exact ranges', () => {
  const { t } = make('(Lap) (\\d{3})', 'g');
  const [m] = t.findMatches('see Lap 142 now');
  assert.equal(m.groups.length, 2);
  assert.deepEqual(m.groups.map((g) => [g.number, g.text, g.start, g.end, g.name]), [
    [1, 'Lap', 4, 7, null],
    [2, '142', 8, 11, null]
  ]);
});

test('named groups are tied to their numbers', () => {
  const { t, status } = make('(?<mm>\\d{2}):(?<ss>\\d{2})', 'g');
  assert.deepEqual(status.groupNames, ['mm', 'ss']);
  const [m] = t.findMatches('at 12:45');
  assert.deepEqual(m.groups.map((g) => g.name), ['mm', 'ss']);
  assert.deepEqual(m.groups.map((g) => g.text), ['12', '45']);
});

test('lookbehind syntax is not mistaken for a named group', () => {
  const { status } = make('(?<=a)b(?<!c)', 'g');
  assert.equal(status.ok, true);
  assert.deepEqual(status.groupNames, []);
});

test('an optional group that did not take part is reported as unmatched', () => {
  const { t } = make('(Lap)(?:-([A-Z]))?', 'g');
  const [m] = t.findMatches('Lap');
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
  const { t } = make('(?:)', 'gu');
  const m = t.findMatches('a\u{1F600}b');
  assert.deepEqual(m.map((x) => x.index), [0, 1, 3, 4]);
});

test('the match count is capped and the cap is flagged', () => {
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

test('looksRisky spots a repeated group that already repeats', () => {
  assert.equal(looksRisky(nestedPlus('a+')), true);
  assert.equal(looksRisky(nestedStar('\\w*')), true);
  assert.equal(looksRisky(nestedPlus('[ab]+')), true);
  assert.equal(looksRisky('((a+)b)+'), true);
  assert.equal(looksRisky('(ab){2,}'), false);
  assert.equal(looksRisky('(a|b)+'), false);
  assert.equal(looksRisky('(a+)b'), false);
  assert.equal(looksRisky('(a+)\\+'), false);
  assert.equal(looksRisky('([+*])+'), false);
  assert.equal(looksRisky('\\d+'), false);
  assert.equal(looksRisky(null), false);
});

test('risky patterns scan only a short prefix and finish quickly', () => {
  const { t, status } = make(nestedPlus('a+'), '');
  assert.equal(status.risky, true);
  const started = Date.now();
  t.findMatches('a'.repeat(5000) + '!');
  assert.ok(Date.now() - started < 2000);
  assert.equal(t.lastRun.analysedLength, RISKY_TEXT_LIMIT);
  assert.equal(t.lastRun.truncated, true);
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

test('highlightSegments splits text and alternates the tone', () => {
  const { t } = make('\\d+', 'g');
  const text = 'a1 b22 c333';
  const segs = t.highlightSegments(text, t.findMatches(text));
  assert.deepEqual(segs.map((s) => [s.kind, s.text, s.tone]), [
    ['text', 'a', undefined], ['match', '1', 0], ['text', ' b', undefined],
    ['match', '22', 1], ['text', ' c', undefined], ['match', '333', 0]
  ]);
  assert.equal(segs[1].label, 'Match 1');
});

test('highlightMatches wraps matches in marks with alternating classes', () => {
  const { t } = make('\\d+', 'g');
  const text = 'a1 b22 c333';
  assert.equal(
    t.highlightMatches(text, t.findMatches(text)),
    'a<mark class="ax-mark ax-m0" title="Match 1">1</mark> b<mark class="ax-mark ax-m1" title="Match 2">22</mark> c<mark class="ax-mark ax-m0" title="Match 3">333</mark>'
  );
});

test('markup in the log text is escaped, never passed through', () => {
  const { t } = make('<b>', 'g');
  const text = '<b>bold</b> & <script>alert(1)</script>';
  const html = t.highlightMatches(text, t.findMatches(text));
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('&lt;b&gt;</mark>'));
  const segs = t.highlightSegments(text, t.findMatches(text));
  assert.equal(segs.map((s) => s.text).join(''), text);
});

test('text without matches stays intact and escaped', () => {
  const { t } = make('zzz', 'g');
  assert.equal(t.highlightMatches('a < b', t.findMatches('a < b')), 'a &lt; b');
  assert.equal(t.highlightMatches('', []), '');
  assert.equal(t.highlightMatches(null, null), '');
});

test('empty matches are marked without swallowing text', () => {
  const { t } = make('x*', 'g');
  const html = t.highlightMatches('ab', t.findMatches('ab'));
  assert.equal((html.match(/ax-empty/g) || []).length, 3);
  assert.equal(html.replace(/<span[^>]*><\/span>/g, ''), 'ab');
});

test('highlighted segments always reassemble to the original string', () => {
  const { t } = make('(\\w)(\\d)', 'g');
  const text = 'a1 <b2> c3 & d';
  const segs = t.highlightSegments(text, t.findMatches(text));
  assert.equal(segs.map((s) => s.text).join(''), text);
});

test('truncated input is noted in the segments', () => {
  const { t } = make('a', 'g', { maxTextLength: 10 });
  const text = 'a'.repeat(30);
  const segs = t.highlightSegments(text, t.findMatches(text));
  assert.equal(segs[segs.length - 1].kind, 'note');
  assert.match(segs[segs.length - 1].text, /20 more characters not scanned/);
  assert.match(t.highlightMatches(text, t.findMatches(text)), /20 more characters not scanned/);
});

test('summarize covers each state', () => {
  const { t } = make('\\d(\\d)?', 'g');
  assert.equal(t.summarize([]), 'No matches.');
  assert.equal(t.summarize(t.findMatches('1 22')), '2 matches, 2 capture group values.');
  assert.equal(t.summarize(t.findMatches('7')), '1 match, 1 capture group value.');
  assert.match(make('(', '').t.summarize([]), /^Pattern error: /);
  assert.equal(new AutomotiveHypercarRegexTester().summarize([]), 'Enter a pattern to start testing.');
});

test('a bad pattern after a good one clears the old regex', () => {
  const t = new AutomotiveHypercarRegexTester();
  t.compilePattern('a', 'g');
  assert.equal(t.findMatches('a').length, 1);
  t.compilePattern('(', 'g');
  assert.deepEqual(t.findMatches('a'), []);
  assert.ok(t.error);
});

test('every shipped telemetry preset compiles and finds matches', () => {
  assert.equal(TELEMETRY_PRESETS.length, 5);
  for (const preset of TELEMETRY_PRESETS) {
    const { t, status } = make(preset.pattern, preset.flags);
    assert.equal(status.ok, true, preset.id);
    assert.equal(status.risky, false, preset.id);
    assert.ok(t.findMatches(preset.text).length > 0, preset.id);
  }
});

test('preset results are deterministic and as documented', () => {
  const byId = (id) => TELEMETRY_PRESETS.find((p) => p.id === id);
  const run = (id) => { const p = byId(id); return make(p.pattern, p.flags).t.findMatches(p.text); };

  const laps = run('laps');
  assert.deepEqual(laps.map((x) => x.text), ['LAP 1 1:42.381', 'LAP 2 1:38.774', 'LAP 12 1:37.052']);
  assert.deepEqual(laps[2].groups.map((g) => g.text), ['12', '1', '37', '052']);

  const faults = run('faults');
  assert.deepEqual(faults.map((x) => x.text), ['P0A80', 'C0035', 'U0100', 'B1000']);
  assert.deepEqual(faults[0].groups.map((g) => [g.name, g.text]), [['system', 'P'], ['code', '0A80']]);

  const tyres = run('tyres');
  assert.equal(tyres.length, 4);
  assert.deepEqual(tyres.map((x) => x.groups[0].text), ['FL', 'FR', 'RL', 'rr']);
  assert.deepEqual(tyres[3].groups.map((g) => [g.name, g.text]), [['corner', 'rr'], ['psi', '30.0'], ['temp', '99']]);
  assert.equal(tyres[0].groups[1].text, '31.5');

  const radio = run('radio');
  assert.deepEqual(radio.map((x) => x.groups[0].text), ['ENG', 'DRV', 'PIT', 'DRV']);
  assert.equal(radio[2].groups[1].text, 'Tyres ready in bay four.');

  const chassis = run('chassis');
  assert.deepEqual(chassis.map((x) => x.text), ['APX1Z0HC5R1000417', 'APX1Z0HC5R1000042']);
  assert.deepEqual(chassis[0].groups.map((g) => g.text), ['APX', '1Z0HC5', 'R1000417']);
});

test('the class name and public API match the issue contract', () => {
  const t = new AutomotiveHypercarRegexTester();
  assert.equal(typeof t.compilePattern, 'function');
  assert.equal(typeof t.findMatches, 'function');
  assert.equal(typeof t.highlightMatches, 'function');
});

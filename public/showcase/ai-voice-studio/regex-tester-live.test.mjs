import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AiVoiceStudioRegexTester, normalizeFlags, looksRisky, cleanErrorMessage, describeFlag,
  VOICE_PRESETS, MAX_MATCHES, RISKY_TEXT_LIMIT
} from './regex-tester-live.js';

const make = (pattern, flags, opts) => {
  const t = new AiVoiceStudioRegexTester(opts);
  const status = t.compilePattern(pattern, flags);
  return { t, status };
};
const joinSegments = (segs) => segs.map((s) => s.text).join('');

test('normalizeFlags orders flags and reports unknown and repeated ones', () => {
  assert.deepEqual(normalizeFlags('uigm'), { flags: 'gimu', unknown: [], duplicated: [] });
  assert.deepEqual(normalizeFlags(['s', 'g']), { flags: 'gs', unknown: [], duplicated: [] });
  assert.deepEqual(normalizeFlags('ggx'), { flags: 'g', unknown: ['x'], duplicated: ['g'] });
  assert.deepEqual(normalizeFlags(undefined), { flags: '', unknown: [], duplicated: [] });
  assert.deepEqual(normalizeFlags(42), { flags: '', unknown: [], duplicated: [] });
});

test('describeFlag names the five supported flags', () => {
  assert.equal(describeFlag('g'), 'global');
  assert.equal(describeFlag('s'), 'dot matches newline');
  assert.equal(describeFlag('y'), 'unknown flag');
});

test('compilePattern accepts valid patterns and exposes canonical flags', () => {
  const { status } = make('a(b)', 'ig');
  assert.equal(status.ok, true);
  assert.equal(status.flags, 'gi');
  assert.equal(status.error, null);
});

test('empty pattern is not an error and matches nothing', () => {
  const { t, status } = make('', 'g');
  assert.equal(status.ok, true);
  assert.equal(status.empty, true);
  assert.deepEqual(t.findMatches('anything'), []);
  assert.match(t.summarize([]), /Enter a pattern/);
});

test('invalid syntax is reported without throwing', () => {
  for (const bad of ['(', '[a-', '*a', 'a{2,1}', '(?<n>a)(?<n>b)', '\\k<x>(?<y>a)']) {
    const { t, status } = make(bad, 'u');
    assert.equal(status.ok, false, bad);
    assert.ok(status.error && status.error.length > 0, bad);
    assert.deepEqual(t.findMatches('a b'), []);
    assert.match(t.summarize([]), /^Pattern error:/);
  }
});

test('non-string pattern and bad flags are rejected cleanly', () => {
  assert.equal(make(null, 'g').status.error, 'Pattern must be a string');
  assert.match(make('a', 'gx').status.error, /Unsupported flag: x/);
  assert.match(make('a', 'gxy').status.error, /Unsupported flags: x, y/);
  assert.match(make('a', 'gg').status.error, /Repeated flag: g/);
});

test('cleanErrorMessage strips the engine prefix', () => {
  assert.equal(cleanErrorMessage(new Error('Invalid regular expression: /(/: Unterminated group')), 'Unterminated group');
  assert.equal(cleanErrorMessage(null), 'Invalid regular expression');
  assert.equal(cleanErrorMessage(new Error('boom')), 'Boom');
});

test('without the g flag only the first match is returned', () => {
  const { t } = make('\\d+', '');
  const matches = t.findMatches('12 34 56');
  assert.equal(matches.length, 1);
  assert.equal(matches[0].text, '12');
});

test('with the g flag all matches are returned with index and end', () => {
  const { t } = make('\\d+', 'g');
  const matches = t.findMatches('12 34 56');
  assert.deepEqual(matches.map((m) => [m.index, m.end, m.text]), [[0, 2, '12'], [3, 5, '34'], [6, 8, '56']]);
  assert.deepEqual(matches.map((m) => m.number), [0, 1, 2]);
});

test('i flag controls case sensitivity', () => {
  assert.equal(make('take', 'g').t.findMatches('Take TAKE take').length, 1);
  assert.equal(make('take', 'gi').t.findMatches('Take TAKE take').length, 3);
});

test('m flag changes what anchors mean', () => {
  const text = 'TK-01\nTK-02\nTK-03';
  assert.equal(make('^TK-\\d+$', 'g').t.findMatches(text).length, 0);
  assert.equal(make('^TK-\\d+$', 'gm').t.findMatches(text).length, 3);
});

test('s flag lets dot cross a newline', () => {
  assert.equal(make('a.b', 'g').t.findMatches('a\nb').length, 0);
  assert.equal(make('a.b', 'gs').t.findMatches('a\nb').length, 1);
});

test('u flag enables unicode property escapes and code point steps', () => {
  const { t, status } = make('\\p{Lu}\\p{Ll}+', 'gu');
  assert.equal(status.ok, true);
  assert.deepEqual(t.findMatches('Aria Ñandú x').map((m) => m.text), ['Aria', 'Ñandú']);
  assert.equal(make('\\p{Lu}', 'g').status.ok, true);
  const emoji = make('', 'gu');
  assert.equal(emoji.status.empty, true);
});

test('numbered capture groups carry text, position and participation', () => {
  const { t } = make('(\\w+)-(\\d+)(x)?', 'g');
  const [m] = t.findMatches('take-12');
  assert.equal(m.groups.length, 3);
  assert.deepEqual(m.groups.map((g) => g.number), [1, 2, 3]);
  assert.equal(m.groups[0].text, 'take');
  assert.equal(m.groups[1].text, '12');
  assert.equal(m.groups[2].matched, false);
  assert.equal(m.groups[2].text, '');
  assert.equal(m.groups[0].start, 0);
  assert.equal(m.groups[0].end, 4);
});

test('named groups are mapped to their numbers', () => {
  const { t, status } = make('(?<year>\\d{4})-(?<region>[A-Z]{3})', 'g');
  assert.deepEqual(status.groupNames, ['year', 'region']);
  const [m] = t.findMatches('2026-AMZ');
  assert.equal(m.groups[0].name, 'year');
  assert.equal(m.groups[1].name, 'region');
  assert.equal(m.groups[1].text, 'AMZ');
});

test('zero-length matches advance and terminate', () => {
  const { t } = make('x*', 'g');
  const matches = t.findMatches('abc');
  assert.equal(matches.length, 4);
  assert.ok(matches.every((m) => m.text === ''));
  assert.deepEqual(matches.map((m) => m.index), [0, 1, 2, 3]);
});

test('zero-length matches step over astral characters with the u flag', () => {
  const { t } = make('', 'gu');
  assert.deepEqual(t.findMatches('\u{1F333}'), []);
  const star = make('(?:)', 'gu');
  const found = star.t.findMatches('\u{1F333}a');
  assert.deepEqual(found.map((m) => m.index), [0, 2, 3]);
});

test('match cap stops very long result lists', () => {
  const { t } = make('a', 'g', { maxMatches: 5 });
  const matches = t.findMatches('a'.repeat(50));
  assert.equal(matches.length, 5);
  assert.equal(t.lastRun.capped, true);
  assert.match(t.summarize(matches), /capped/);
  assert.equal(MAX_MATCHES, 400);
});

test('long text is truncated to the configured limit', () => {
  const { t } = make('a', 'g', { maxTextLength: 10 });
  const matches = t.findMatches('a'.repeat(30));
  assert.equal(matches.length, 10);
  assert.equal(t.lastRun.truncated, true);
  assert.equal(t.lastRun.analysedLength, 10);
  assert.equal(t.lastRun.textLength, 30);
});

test('nested quantifiers are flagged risky and only a short prefix is scanned', () => {
  const nested = ['(a+', ')+$'].join('');
  assert.equal(looksRisky(nested), true);
  assert.equal(looksRisky(['(\\w*', ')*x'].join('')), true);
  assert.equal(looksRisky('(ab){2,}'), false);
  assert.equal(looksRisky('(a|b)+'), false);
  assert.equal(looksRisky('\\d+'), false);
  assert.equal(looksRisky(null), false);
  const { t, status } = make(nested, 'g');
  assert.equal(status.risky, true);
  const started = Date.now();
  t.findMatches('a'.repeat(5000) + 'b');
  assert.ok(Date.now() - started < 2000);
  assert.equal(t.lastRun.analysedLength, RISKY_TEXT_LIMIT);
  assert.equal(t.lastRun.truncated, true);
});

test('findMatches coerces odd input', () => {
  const { t } = make('\\d', 'g');
  assert.deepEqual(t.findMatches(null), []);
  assert.deepEqual(t.findMatches(undefined), []);
  assert.equal(t.findMatches(1234).length, 4);
  assert.deepEqual(t.findMatches(''), []);
});

test('findMatches is deterministic and does not leak lastIndex between calls', () => {
  const { t } = make('\\d+', 'g');
  const a = t.findMatches('7 8 9');
  const b = t.findMatches('7 8 9');
  assert.deepEqual(a, b);
  assert.equal(t.findMatches('1').length, 1);
});

test('highlightMatches yields data segments that rebuild the text exactly', () => {
  const text = 'MK-014 and VX-102 done';
  const { t } = make('([A-Z]{2})-(\\d{3})', 'g');
  const matches = t.findMatches(text);
  const segs = t.highlightMatches(text, matches);
  assert.equal(joinSegments(segs), text);
  const marked = segs.filter((s) => s.matchNumber !== null);
  assert.deepEqual(marked.map((s) => s.text), ['MK-014', 'VX-102']);
  assert.deepEqual(marked.map((s) => s.tone), [0, 1]);
  assert.deepEqual(segs.map((s) => s.matchNumber), [0, null, 1, null]);
});

test('highlightMatches never creates markup: html-looking text stays plain text', () => {
  const text = '<img src=x onerror=alert(1)> & "q"';
  const { t } = make('<[^>]+>', 'g');
  const segs = t.highlightMatches(text, t.findMatches(text));
  assert.equal(joinSegments(segs), text);
  assert.ok(segs.every((s) => typeof s.text === 'string'));
  assert.equal(segs[0].text, '<img src=x onerror=alert(1)>');
});

test('highlightMatches marks empty matches and handles no matches', () => {
  const { t } = make('x*', 'g');
  const text = 'ab';
  const segs = t.highlightMatches(text, t.findMatches(text));
  assert.equal(joinSegments(segs), text);
  assert.ok(segs.some((s) => s.empty));
  const none = make('zzz', 'g').t;
  assert.deepEqual(none.highlightMatches('abc', none.findMatches('abc')), [{ text: 'abc', matchNumber: null, tone: null, empty: false }]);
  assert.deepEqual(none.highlightMatches('', []), []);
});

test('highlightMatches skips malformed match records and follows truncation', () => {
  const { t } = make('a', 'g', { maxTextLength: 4 });
  const text = 'aaaaaaaa';
  const matches = t.findMatches(text);
  const segs = t.highlightMatches(text, [null, { index: 'x', text: 'a' }, ...matches]);
  assert.equal(joinSegments(segs), 'aaaa');
  assert.deepEqual(t.highlightMatches(text, 'nope').map((s) => s.text), ['aaaa']);
});

test('summarize counts matches and groups', () => {
  const { t } = make('(a)(b)?', 'g');
  const matches = t.findMatches('ab a');
  assert.equal(t.summarize(matches), '2 matches, 4 capture group values.');
  const one = make('a', 'g').t;
  assert.equal(one.summarize(one.findMatches('a')), '1 match, 0 capture group values.');
  assert.equal(one.summarize(one.findMatches('b')), 'No matches.');
});

test('every voice preset compiles, matches its own sample text and has groups', () => {
  assert.ok(VOICE_PRESETS.length >= 4);
  const ids = new Set(VOICE_PRESETS.map((p) => p.id));
  assert.equal(ids.size, VOICE_PRESETS.length);
  for (const p of VOICE_PRESETS) {
    const { t, status } = make(p.pattern, p.flags);
    assert.equal(status.ok, true, p.id);
    assert.equal(status.risky, false, p.id);
    const matches = t.findMatches(p.text);
    assert.ok(matches.length >= 2, `${p.id} should match at least twice`);
    assert.ok(matches.every((m) => m.groups.length >= 2), `${p.id} should have capture groups`);
  }
});

test('timestamp preset captures hours, minutes, seconds and millis and skips malformed stamps', () => {
  const p = VOICE_PRESETS.find((x) => x.id === 'timestamps');
  const { t } = make(p.pattern, p.flags);
  const matches = t.findMatches(p.text);
  assert.deepEqual(matches.map((m) => m.text), ['[00:00:03.120]', '[00:00:07.480]', '[00:01:12.005]', '[00:03:01.999]']);
  assert.deepEqual(matches[2].groups.map((g) => g.text), ['00', '01', '12', '005']);
});

test('voice command preset exposes named groups and an optional take number', () => {
  const p = VOICE_PRESETS.find((x) => x.id === 'commands');
  const { t, status } = make(p.pattern, p.flags);
  assert.deepEqual(status.groupNames, ['verb', 'target', 'n']);
  const matches = t.findMatches(p.text);
  assert.equal(matches.length, 4);
  assert.deepEqual(matches[0].groups.map((g) => g.name), ['verb', 'target', 'n']);
  assert.equal(matches[0].groups[2].matched, false);
  assert.equal(matches[2].groups[2].text, '4');
});

test('speaker preset ignores lowercase labels and unlabelled lines', () => {
  const p = VOICE_PRESETS.find((x) => x.id === 'speakers');
  const { t } = make(p.pattern, p.flags);
  assert.deepEqual(t.findMatches(p.text).map((m) => m.groups[0].text), ['Maya Rao', 'Jonas', 'Dr Park']);
});

test('filler preset is case-insensitive and does not hit ordinary words', () => {
  const p = VOICE_PRESETS.find((x) => x.id === 'fillers');
  const { t } = make(p.pattern, p.flags);
  const found = t.findMatches(p.text).map((m) => m.groups[0].text.toLowerCase());
  assert.deepEqual(found, ['um', 'uh', 'umm', 'erm', 'uuuh']);
});

test('voice id preset uses unicode property escapes for accented names', () => {
  const p = VOICE_PRESETS.find((x) => x.id === 'voiceids');
  const { t } = make(p.pattern, p.flags);
  const matches = t.findMatches(p.text);
  assert.deepEqual(matches.map((m) => m.groups[2].text), ['Amara', 'Sof\u00eda', 'J\u00fcrgen']);
  assert.equal(matches[1].groups[3].text, '12');
});

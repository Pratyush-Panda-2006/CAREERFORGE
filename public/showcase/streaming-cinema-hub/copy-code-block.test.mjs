import assert from 'node:assert/strict';
import { test } from 'node:test';
import { StreamingCinemaHubCodeBlockWidget, tokenizeLine, normalizeCode, languageName } from './copy-code-block.js';

const PLAYLIST = '#EXTM3U\n#EXT-X-VERSION:6\n\n# 4K rendition\n#EXT-X-STREAM-INF:BANDWIDTH=16800000,RESOLUTION=3840x2160,CODECS="hvc1.2.4.L153.B0,mp4a.40.2",VIDEO-RANGE=PQ\n2160p/index.m3u8';

// Fake clipboard, timers and listeners so every path can be checked without a browser.
function rig({ clipboard = null, fallbackCopy = null } = {}) {
  const log = { feedback: [], spoken: [], timers: [] };
  const widget = new StreamingCinemaHubCodeBlockWidget({
    clipboard,
    fallbackCopy,
    onFeedback: (event) => log.feedback.push(event),
    announce: (message) => log.spoken.push(message),
    setTimer: (fn, ms) => { log.timers.push({ fn, ms, cleared: false }); return log.timers.length - 1; },
    clearTimer: (id) => { log.timers[id].cleared = true; },
  });
  return { widget, log };
}

const types = (tokens, type) => tokens.filter((token) => token.type === type).map((token) => token.text);

test('formatLineNumbers numbers every line, blank ones too, and reports gutter digits', () => {
  const { widget } = rig();
  const result = widget.formatLineNumbers(PLAYLIST);
  assert.equal(result.count, 6);
  assert.equal(result.digits, 1);
  assert.deepEqual(result.lines[0], { number: 1, text: '#EXTM3U' });
  assert.deepEqual(result.lines[2], { number: 3, text: '' });
  assert.equal(widget.formatLineNumbers(Array.from({ length: 120 }, () => 'x').join('\n')).digits, 3);
});

test('formatLineNumbers handles Windows line endings, trailing newlines and empty input', () => {
  const { widget } = rig();
  assert.deepEqual(widget.formatLineNumbers('WEBVTT\r\n\r\n1\r\n\n\n').lines.map((line) => line.text), ['WEBVTT', '', '1']);
  assert.deepEqual(widget.formatLineNumbers(''), { count: 0, digits: 0, lines: [] });
  assert.deepEqual(widget.formatLineNumbers(null), { count: 0, digits: 0, lines: [] });
  assert.equal(normalizeCode('a\r\nb\rc\n'), 'a\nb\nc');
});

test('copySnippet uses the Clipboard API and shows copied feedback', async () => {
  const written = [];
  const { widget, log } = rig({ clipboard: { writeText: async (text) => { written.push(text); } } });
  assert.equal(await widget.copySnippet(`${PLAYLIST}\r\n`), true);
  assert.deepEqual(written, [PLAYLIST], 'normalised code only, no line numbers');
  assert.equal(widget.state, 'copied');
  assert.deepEqual(log.feedback.at(-1), { state: 'copied', message: 'Copied 6 lines to the clipboard.' });
  assert.deepEqual(log.spoken, ['Copied 6 lines to the clipboard.']);
  assert.equal(log.timers[0].ms, 2000);
  log.timers[0].fn();
  assert.equal(widget.state, 'idle');
  assert.deepEqual(log.feedback.at(-1), { state: 'idle', message: '' });
});

test('copySnippet falls back to the textarea copy when the Clipboard API is missing or refuses', async () => {
  const fallbackGot = [];
  const fallbackCopy = (text) => { fallbackGot.push(text); return true; };
  const missing = rig({ fallbackCopy });
  assert.equal(await missing.widget.copySnippet('WEBVTT'), true);
  const refused = rig({ clipboard: { writeText: async () => { throw new Error('NotAllowedError'); } }, fallbackCopy });
  assert.equal(await refused.widget.copySnippet('const a = 1;'), true);
  assert.deepEqual(fallbackGot, ['WEBVTT', 'const a = 1;']);
  assert.equal(refused.log.spoken[0], 'Copied 1 line to the clipboard.');
});

test('copySnippet reports failure when nothing works and skips empty snippets', async () => {
  const { widget, log } = rig({ clipboard: { writeText: async () => { throw new Error('blocked'); } }, fallbackCopy: () => { throw new Error('no execCommand'); } });
  assert.equal(await widget.copySnippet('2160p/index.m3u8'), false);
  assert.equal(widget.state, 'failed');
  assert.match(log.spoken[0], /Copy failed/);
  assert.equal(log.timers[0].ms, 4000, 'the failure hint stays up longer');
  assert.equal(await widget.copySnippet('  \n '), false);
  assert.equal(log.spoken.at(-1), 'Nothing to copy, this snippet is empty.');
  assert.equal(log.timers.length, 1, 'an empty snippet does not start a timer');
});

test('triggerCopyFeedback restarts the reset timer when you copy again', async () => {
  const { widget, log } = rig({ clipboard: { writeText: async () => {} } });
  await widget.copySnippet('a\nb');
  await widget.copySnippet('a\nb\nc');
  assert.equal(log.timers[0].cleared, true);
  assert.equal(log.timers[1].cleared, false);
  assert.equal(widget.triggerCopyFeedback(), 'Copied 3 lines to the clipboard.');
});

test('tokenizeLine reads HLS tags, attributes, values and URIs without losing text', () => {
  for (const line of PLAYLIST.split('\n')) {
    assert.equal(tokenizeLine(line, 'm3u8').map((token) => token.text).join(''), line);
  }
  const inf = tokenizeLine(PLAYLIST.split('\n')[4], 'm3u8');
  assert.deepEqual(types(inf, 'tag'), ['#EXT-X-STREAM-INF']);
  assert.deepEqual(types(inf, 'attr'), ['BANDWIDTH', 'RESOLUTION', 'CODECS', 'VIDEO-RANGE']);
  assert.deepEqual(types(inf, 'number'), ['16800000', '3840x2160']);
  assert.deepEqual(types(inf, 'string'), ['"hvc1.2.4.L153.B0,mp4a.40.2"']);
  assert.deepEqual(tokenizeLine('# 4K rendition', 'm3u8'), [{ type: 'comment', text: '# 4K rendition' }]);
  assert.deepEqual(tokenizeLine('2160p/index.m3u8', 'm3u8'), [{ type: 'uri', text: '2160p/index.m3u8' }]);
});

test('tokenizeLine reads WebVTT headers, cue ids, timings, settings and voice tags', () => {
  assert.deepEqual(tokenizeLine('WEBVTT', 'vtt'), [{ type: 'tag', text: 'WEBVTT' }]);
  assert.deepEqual(tokenizeLine('12', 'vtt'), [{ type: 'tag', text: '12' }]);
  assert.equal(tokenizeLine('NOTE trailer cues', 'vtt')[0].type, 'comment');
  const timing = tokenizeLine('00:00:04.200 --> 00:00:07.000 line:85%', 'vtt');
  assert.deepEqual(types(timing, 'number'), ['00:00:04.200', '00:00:07.000']);
  assert.deepEqual(types(timing, 'operator'), ['-->']);
  assert.deepEqual(types(timing, 'attr'), ['line:85%']);
  const cue = tokenizeLine("<v Mei>Keep the lanterns lit until I'm back.</v>", 'vtt');
  assert.deepEqual(types(cue, 'tag'), ['<v Mei>', '</v>']);
  assert.deepEqual(types(cue, 'plain'), ["Keep the lanterns lit until I'm back."], 'cue text stays as one plain run');
});

test('tokenizeLine reads JavaScript keywords, calls, strings, numbers and comments', () => {
  const line = "const drift = Math.abs(video.currentTime - 1.5) > 2 ? 'seek' : null; // jump";
  const tokens = tokenizeLine(line, 'js');
  assert.equal(tokens.map((token) => token.text).join(''), line);
  assert.deepEqual(types(tokens, 'keyword'), ['const']);
  assert.deepEqual(types(tokens, 'function'), ['abs']);
  assert.deepEqual(types(tokens, 'number'), ['1.5', '2']);
  assert.deepEqual(types(tokens, 'string'), ["'seek'"]);
  assert.deepEqual(types(tokens, 'literal'), ['null']);
  assert.deepEqual(types(tokens, 'comment'), ['// jump']);
  assert.deepEqual(tokenizeLine('<b>not html</b>', 'plain'), [{ type: 'plain', text: '<b>not html</b>' }], 'unknown language stays plain text');
});

test('languageName gives the pill text', () => {
  assert.equal(languageName('m3u8'), 'HLS playlist');
  assert.equal(languageName('vtt'), 'WebVTT');
  assert.equal(languageName('js'), 'JavaScript');
  assert.equal(languageName('cobol'), 'Plain text');
});

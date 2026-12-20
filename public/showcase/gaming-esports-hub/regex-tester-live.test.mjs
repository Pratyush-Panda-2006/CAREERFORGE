import test from 'node:test';
import assert from 'node:assert/strict';
import { GamingEsportsHubRegexTester } from './regex-tester-live.js';

test('GamingEsportsHubRegexTester compiles valid regex and catches syntax errors', () => {
  const tester = new GamingEsportsHubRegexTester();
  assert.equal(tester.compilePattern('(\\w+):(\\d+)', 'gi').valid, true);
  const bad = tester.compilePattern('(unclosed', 'g');
  assert.equal(bad.valid, false);
  assert.ok(bad.error);
});

test('GamingEsportsHubRegexTester finds capture groups and builds highlight segments', () => {
  const tester = new GamingEsportsHubRegexTester();
  tester.compilePattern('\\[(\\w+)\\]\\s+(\\d+)', 'g');
  const text = '[CRIT] 420 -> [HEADSHOT] 850';
  const matches = tester.findMatches(text);

  assert.equal(matches.length, 2);
  assert.deepEqual(matches[0].groups, ['CRIT', '420']);
  assert.deepEqual(matches[1].groups, ['HEADSHOT', '850']);

  const segments = tester.highlightMatches(text, matches);
  assert.equal(segments.filter((s) => s.isMatch).length, 2);
});

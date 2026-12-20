import test from 'node:test';
import assert from 'node:assert/strict';
import { HealthVitalityRegexTester } from './regex-tester-live.js';

test('HealthVitalityRegexTester compiles valid regex and catches syntax errors', () => {
  const tester = new HealthVitalityRegexTester();
  const ok = tester.compilePattern('(HR):(\\d+)', 'gi');
  assert.equal(ok.valid, true);

  const bad = tester.compilePattern('[unclosed', 'g');
  assert.equal(bad.valid, false);
  assert.ok(bad.error);
});

test('HealthVitalityRegexTester finds capture groups and builds highlight segments', () => {
  const tester = new HealthVitalityRegexTester();
  tester.compilePattern('(HR|SpO2):(\\d+)', 'g');
  const text = 'HR:72 SpO2:99';
  const matches = tester.findMatches(text);

  assert.equal(matches.length, 2);
  assert.deepEqual(matches[0].groups, ['HR', '72']);
  assert.deepEqual(matches[1].groups, ['SpO2', '99']);

  const segments = tester.highlightMatches(text, matches);
  assert.equal(segments.filter((s) => s.isMatch).length, 2);
});

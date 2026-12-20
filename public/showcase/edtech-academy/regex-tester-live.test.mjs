import test from 'node:test';
import assert from 'node:assert/strict';
import { EdtechAcademyRegexTester } from './regex-tester-live.js';

test('EdtechAcademyRegexTester compiles patterns, finds matches, escapes highlights', () => {
  const tester = new EdtechAcademyRegexTester();
  const compiled = tester.compilePattern('(\\w+)=([\\w-]+)', 'gi');
  assert.equal(compiled.ok, true);

  const matches = tester.findMatches('env=prod tier=pro <tag>');
  assert.equal(matches.length, 2);
  assert.deepEqual(matches[0].groups, ['env', 'prod']);

  const html = tester.highlightMatches('env=prod <tag>', matches.slice(0, 1));
  assert.ok(html.includes('<mark class="hl-a">env=prod</mark>'));
  assert.ok(html.includes('&lt;tag&gt;'));

  const bad = tester.compilePattern('[unclosed', 'g');
  assert.equal(bad.ok, false);
  assert.ok(bad.error.length > 0);
});

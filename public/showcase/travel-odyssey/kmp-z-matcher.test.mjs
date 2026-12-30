import test from 'node:test';
import assert from 'node:assert/strict';
import { TravelOdysseyLinearMatcher } from './kmp-z-matcher.js';

const matcher = new TravelOdysseyLinearMatcher();

function check(text, pattern, expected) {
  assert.deepEqual(matcher.searchKmp(text, pattern), expected);
  assert.deepEqual(matcher.searchZ(text, pattern), expected);
}

test('LPS falls back through nested prefixes', () => {
  assert.deepEqual(matcher.computeLps('ABABCABAB'), [0, 0, 1, 2, 0, 1, 2, 3, 4]);
  assert.deepEqual(matcher.computeLps('aaaaab'), [0, 1, 2, 3, 4, 0]);
  assert.deepEqual(matcher.computeLps(''), []);
});

test('Z values reuse and extend prefix boxes with Z[0] equal to zero', () => {
  assert.deepEqual(matcher.computeZArray('aabcaabxaaaz'), [0, 1, 0, 0, 3, 1, 0, 0, 2, 2, 1, 0]);
  assert.deepEqual(matcher.computeZArray('aaaa'), [0, 3, 2, 1]);
  assert.deepEqual(matcher.computeZArray(''), []);
});

test('overlapping matches include the final possible start', () => {
  check('aaaaa', 'aaa', [0, 1, 2]);
  check('abababa', 'aba', [0, 2, 4]);
  check('paris', 'paris', [0]);
});

test('no match, longer pattern and empty inputs yield no positions', () => {
  check('Paris', 'paris', []);
  check('a', 'abc', []);
  check('', 'a', []);
  check('abc', '', []);
});

test('literal delimiters and UTF-16 positions', () => {
  check('#$◇\0#$◇\0', '#$◇\0', [0, 4]);
  check('🎙🎙🎙', '🎙🎙', [0, 2]);
});

test('both algorithms agree with direct matching on all short binary inputs', () => {
  const words = Array.from({ length: 255 }, (_, i) => (i + 1).toString(2).slice(1));
  for (const text of words) {
    for (const pattern of words.slice(1, 31)) {
      const expected = [];
      for (let i = 0; i < text.length; i++) {
        if (text.startsWith(pattern, i)) expected.push(i);
      }
      check(text, pattern, expected);
    }
  }
});

test('comparison counts remain linear on repetitive input', () => {
  const text = 'a'.repeat(10000);
  const pattern = 'a'.repeat(999) + 'b';
  for (const method of ['searchKmp', 'searchZ']) {
    let count = 0;
    assert.deepEqual(matcher[method](text, pattern, () => count++), []);
    assert.ok(count >= text.length && count <= 2 * (text.length + pattern.length + 1));
  }
});

test('overlapping route segments and exact comparison counts', () => {
  check('BOM-DEL-BOM-DEL-BOM', 'BOM-DEL-BOM', [0, 8]);
  const kmp = [];
  const z = [];
  matcher.searchKmp('aaaaa', 'aaa', phase => kmp.push(phase));
  matcher.searchZ('aaaaa', 'aaa', (...step) => z.push(step));
  assert.deepEqual(kmp, ['LPS', 'LPS', 'Scan', 'Scan', 'Scan', 'Scan', 'Scan']);
  assert.deepEqual(z[3], ['Z', 3, 1, 1, 3]);
  // Five checks through the separator, then seven in the text.
  assert.equal(z.length, 12);
});

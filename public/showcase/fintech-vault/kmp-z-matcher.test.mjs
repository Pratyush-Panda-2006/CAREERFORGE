import test from 'node:test';
import assert from 'node:assert/strict';
import { FintechVaultLinearMatcher } from './kmp-z-matcher.js';

const matcher = new FintechVaultLinearMatcher();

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
  check('steps', 'steps', [0]);
});

test('no match, longer pattern and empty inputs yield no positions', () => {
  check('Steps', 'steps', []);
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

test('overlapping transaction references and exact comparison counts', () => {
  check('PAY-0042-PAY-0042-PAY', 'PAY-0042-PAY', [0, 9]);
  const kmp = [];
  const z = [];
  matcher.searchKmp('aaaaa', 'aaa', phase => kmp.push(phase));
  matcher.searchZ('aaaaa', 'aaa', (...step) => z.push(step));
  assert.deepEqual(kmp, ['LPS', 'LPS', 'Scan', 'Scan', 'Scan', 'Scan', 'Scan']);
  assert.deepEqual(z[3], ['Z', 3, 1, 1, 3]);
  // Five checks through the separator, then seven in the text.
  assert.equal(z.length, 12);
});

test('single character matches and repeated separators retain exact offsets', () => {
  check('R R R', ' ', [1, 3]);
  check('RUN◇RUN◇RUN', 'RUN◇RUN', [0, 4]);
  check('----', '--', [0, 1, 2]);
  check('x', 'x', [0]);
});

test('visualization receives the exact tables used for overlapping searches', () => {
  const tables = [];
  const collect = (_, table) => tables.push(table);
  assert.deepEqual(matcher.searchKmp('ababa', 'aba', undefined, collect), [0, 2]);
  assert.deepEqual(matcher.searchZ('ababa', 'aba', undefined, collect), [0, 2]);
  assert.deepEqual(tables, [[0, 0, 1], [0, 0, 1, 0, 3, 0, 3, 0, 1]]);
});

test('transaction references preserve leading zeros, punctuation and case', () => {
  check('PAY-0042|PAY-42|pay-0042|PAY-0042', 'PAY-0042', [0, 25]);
  check('USD$10.00 USD$10.01', '$10.00', [3]);
  check('000000', '0000', [0, 1, 2]);
});

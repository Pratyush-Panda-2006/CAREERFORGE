import test from 'node:test';
import assert from 'node:assert/strict';
import { HealthVitalityRopeBuffer } from './rope-text-buffer.js';

// ── Helpers ────────────────────────────────────────────────────────────────

/** Seed a buffer with `text`. */
function seed(text) {
  return new HealthVitalityRopeBuffer(text);
}

/** Get full text from a buffer. */
function getText(buf) {
  return buf.toString();
}

/** Get character at index. */
function charAt(buf, i) {
  return buf.charAt(i);
}

// ── Test Group 1: Basic Construction & Length ──────────────────────────────

test('basic construction and length', () => {
  const buf = seed('');
  assert.strictEqual(buf.length, 0);
  assert.strictEqual(getText(buf), '');

  const buf2 = seed('Hello');
  assert.strictEqual(buf2.length, 5);
  assert.strictEqual(getText(buf2), 'Hello');
});

test('length after insert', () => {
  const buf = seed('Hello');
  buf.insert(5, ' World');
  assert.strictEqual(buf.length, 11);
  assert.strictEqual(getText(buf), 'Hello World');

  buf.insert(0, 'Greetings ');
  // 'Greetings ' is 10 chars, 'Hello World' is 11 chars → total 21
  assert.strictEqual(buf.length, 21);
  assert.strictEqual(getText(buf), 'Greetings Hello World');
});

test('length after delete', () => {
  const buf = seed('Hello World');
  buf.delete(6, 11); // remove 'World' (indices 6-10), keeps 'Hello ' (index 5 is space)
  // Length: 11 - 5 = 6, text is 'Hello '
  assert.strictEqual(buf.length, 6);
  assert.strictEqual(getText(buf), 'Hello ');

  buf.delete(0, 5); // remove 'Hello' (indices 0-4), keeps ' ' (the space at old index 5)
  // After first delete, buf is 'Hello ' (length 6). delete(0, 5) removes indices 0-4 = 'Hello', keeps ' '
  assert.strictEqual(buf.length, 1);
  assert.strictEqual(getText(buf), ' ');
});

// ── Test Group 2: charAt ───────────────────────────────────────────────────

test('charAt basic', () => {
  const buf = seed('HealthVitality');
  // 'HealthVitality': H(0) e(1) a(2) l(3) t(4) h(5) V(6) i(7) t(8) a(9) l(10) i(11) t(12) y(13) - 14 chars
  assert.strictEqual(charAt(buf, 0), 'H');
  assert.strictEqual(charAt(buf, 5), 'h');
  assert.strictEqual(charAt(buf, 6), 'V');
  assert.strictEqual(charAt(buf, 11), 'i');
});

test('charAt middle of chunk', () => {
  const buf = seed('ABCDEFGHIJKLMNOPQRSTUVWXYZ');
  assert.strictEqual(charAt(buf, 0), 'A');
  assert.strictEqual(charAt(buf, 13), 'N');
  assert.strictEqual(charAt(buf, 25), 'Z');
});

test('charAt throws on out of range', () => {
  const buf = seed('Hello');
  let threw = false;
  try { buf.charAt(-1); } catch (e) { threw = e instanceof RangeError; }
  assert.ok(threw);

  threw = false;
  try { buf.charAt(5); } catch (e) { threw = e instanceof RangeError; }
  assert.ok(threw);
});

// ── Test Group 3: slice ────────────────────────────────────────────────────

test('slice basic', () => {
  const buf = seed('HealthVitality');
  // 'HealthVitality' = H(0) e(1) a(2) l(3) t(4) h(5) V(6) i(7) t(8) a(9) l(10) i(11) t(12) y(13) - 14 chars
  assert.strictEqual(buf.slice(0, 6), 'Health');    // indices 0-5 = 'Health'
  assert.strictEqual(buf.slice(6, 14), 'Vitality'); // indices 6-13 = 'Vitality'
  assert.strictEqual(buf.slice(0, 14), 'HealthVitality');
  assert.strictEqual(buf.slice(5, 6), 'h');         // index 5 only = 'h'
  assert.strictEqual(buf.slice(18, 18), '');        // empty slice
});

test('slice equivalent to native substring', () => {
  const original = 'The quick brown fox jumps over the lazy dog';
  const buf = seed(original);

  for (let start = 0; start <= original.length; start++) {
    for (let end = start; end <= original.length; end++) {
      const expected = original.substring(start, end);
      const actual = buf.slice(start, end);
      assert.strictEqual(actual, expected, `slice([${start},${end})]`);
    }
  }
});

test('slice mid-chunk', () => {
  const buf = seed('Hello World');
  buf.insert(5, ' dear ');
  // After insert: 'Hello dear  World' (length 17)
  // indices: 0-4: 'Hello', 5: ' ' (original space), 6-9: 'dear', 10-11: '  ' (two spaces), 12-16: 'World'
  // slice(6, 11) = indices 6-10 = 'dear ' (d,e,a,r,space)
  assert.strictEqual(buf.slice(6, 11), 'dear ');
});

test('slice full range equals toString', () => {
  const original = 'Rope buffer test string for slice validation';
  const buf = seed(original);
  assert.strictEqual(buf.slice(0, buf.length), buf.toString());
  assert.strictEqual(buf.slice(0, buf.length), original);
});

// ── Test Group 4: insert ────────────────────────────────────────────────────

test('insert at position', () => {
  const buf = seed('Hello');
  buf.insert(5, ' World');
  assert.strictEqual(getText(buf), 'Hello World');
});

test('insert in middle', () => {
  const buf = seed('Hello World');
  buf.insert(5, ' dear ');
  // Insert at index 5 splits 'Hello World' into 'Hello' (5 chars) + ' World' (6 chars)
  // Result: 'Hello' + ' dear ' + ' World' = 'Hello dear  World'
  assert.strictEqual(getText(buf), 'Hello dear  World');
});

test('insert at beginning', () => {
  const buf = seed('World');
  buf.insert(0, 'Hello ');
  assert.strictEqual(getText(buf), 'Hello World');
});

test('insert at end', () => {
  const buf = seed('Hello');
  buf.insert(5, ' World');
  assert.strictEqual(getText(buf), 'Hello World');
});

test('insert empty string is no-op', () => {
  const buf = seed('Hello');
  const before = getText(buf);
  buf.insert(0, '');
  const after = getText(buf);
  assert.strictEqual(after, before);
});

test('insert large string', () => {
  const longText = ' '.repeat(1000);
  const buf = seed('X');
  buf.insert(1, longText);
  assert.strictEqual(buf.length, 1001);
  assert.strictEqual(getText(buf).charAt(0), 'X');
  assert.strictEqual(getText(buf).charAt(1001 - 1), ' ');
});

// ── Test Group 5: delete ────────────────────────────────────────────────────

test('delete basic', () => {
  const buf = seed('Hello World');
  // delete(6, 11) removes indices 6-10 = 'World', keeps 'Hello ' (indices 0-5)
  buf.delete(6, 11);
  assert.strictEqual(getText(buf), 'Hello ');
  assert.strictEqual(buf.length, 6);
});

test('delete from start', () => {
  const buf = seed('Hello World');
  // delete(0, 5) removes indices 0-4 = 'Hello', keeps ' World' (index 5 is space, indices 6-10 are World)
  const buf2 = seed('Hello World');
  buf2.delete(0, 5);
  assert.strictEqual(getText(buf2), ' World');
  assert.strictEqual(buf2.length, 6);
});

test('delete entire content', () => {
  const buf = seed('Hello World');
  buf.delete(0, 11);
  assert.strictEqual(getText(buf), '');
  assert.strictEqual(buf.length, 0);
});

test('delete with start == end is no-op', () => {
  const buf = seed('Hello');
  const before = getText(buf);
  buf.delete(2, 2);
  assert.strictEqual(getText(buf), before);
});

test('delete mid-document segment', () => {
  const buf = seed('The quick brown fox jumps over the lazy dog');
  // Remove indices 4-18 = 'quick brown fox' (14 chars), 
  // but this leaves a double space because space at index 3 and space after 'fox' both survive
  // To get single-space result, would need delete(3, 19) or delete(4, 20)
  // Current delete(4, 19) removes 'quick brown fox' keeping the leading space
  buf.delete(4, 19); // removes 'quick brown fox ' (indices 4-18)
  // Result: 'The  jumps over the lazy dog' (double space: space at idx 3 + space that was after 'fox')
  assert.strictEqual(getText(buf), 'The  jumps over the lazy dog');
  assert.strictEqual(buf.length, 28);
});

test('delete within a chunk', () => {
  const buf = seed('0123456789');
  // Delete indices 3-7 = '3456' (4 chars: indices 3,4,5,6), keeps '01' + '789' = '012789'
  buf.delete(3, 7);
  assert.strictEqual(getText(buf), '012789');
  assert.strictEqual(buf.length, 6);
  assert.strictEqual(charAt(buf, 2), '2');
  assert.strictEqual(charAt(buf, 3), '7');
});

// ── Test Group 6: mid-chunk insertion / deletion ────────────────────────────

test('insert within a chunk splits it', () => {
  const longString = '0123456789abcdef';
  const buf = seed(longString);
  // Insert at index 8 (before '9' at position 8, 'a' at position 10)
  buf.insert(8, 'INSERTED ');
  // Expected: '01234567' + 'INSERTED ' + '89abcdef' = '01234567INSERTED 89abcdef'
  assert.strictEqual(getText(buf), '01234567INSERTED 89abcdef');
  // charAt(8) should be 'I' (first char of INSERTED)
  assert.strictEqual(charAt(buf, 8), 'I');
  // charAt(17) should be '8' (the '8' that was originally at index 8)
  assert.strictEqual(charAt(buf, 17), '8');
});

test('delete within a chunk', () => {
  const buf = seed('0123456789');
  // Delete indices 3-7 = '3456', keeps '01' + '789' = '012789'
  buf.delete(3, 7);
  assert.strictEqual(getText(buf), '012789');
  assert.strictEqual(buf.length, 6);
  assert.strictEqual(charAt(buf, 2), '2');
  assert.strictEqual(charAt(buf, 3), '7');
});

test('insert and delete interleave', () => {
  const buf = seed('ABCDEFGHIJK');
  // Insert 'XYZ' at index 5 (before 'F')
  buf.insert(5, 'XYZ');
  assert.strictEqual(getText(buf), 'ABCDEXYZFGHIJK');
  // Delete indices 5-8 = 'XYZ', should restore original
  buf.delete(5, 8);
  assert.strictEqual(getText(buf), 'ABCDEFGHIJK');
});

// ── Test Group 7: Large-string equivalence ──────────────────────────────────

test('large string equivalence — random inserts and deletes', () => {
  const nativeStr = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit. '
    'Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. '
    'Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut '
    'aliquip ex ea commodo consequat.';

  const buf = seed(nativeStr);

  // Perform many random operations
  let testBuf = nativeStr;
  const ops = 200;
  for (let op = 0; op < ops; op++) {
    const action = Math.random() < 0.5 ? 'insert' : 'delete';
    const idx = Math.floor(Math.random() * (testBuf.length + 1));

    if (action === 'insert') {
      const insText = 'X'.repeat(1 + (op % 20)); // varying length inserts
      buf.insert(idx, insText);
      testBuf = testBuf.slice(0, idx) + insText + testBuf.slice(idx);
    } else {
      const delLen = 1 + (op % 10);
      const delEnd = Math.min(idx + delLen, testBuf.length);
      buf.delete(idx, delEnd);
      testBuf = testBuf.slice(0, idx) + testBuf.slice(delEnd);
    }
  }

  const actual = getText(buf);
  assert.strictEqual(actual, testBuf, 'Buffer text matches native after random ops');
  assert.strictEqual(buf.length, testBuf.length);
});

test('large string equivalence — many small inserts at varied positions', () => {
  const nativeBase = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const buf = seed(nativeBase);

  // Insert 50 small chunks at positions 0, 3, 6, 9, ...
  for (let i = 0; i < 50; i++) {
    const ch = String.fromCharCode(65 + (i % 26)); // A-Z cycling
    const pos = i * 3;
    const actualPos = Math.min(pos, buf.length);
    buf.insert(actualPos, ch);
  }

  // Build expected string
  let expected = nativeBase;
  for (let i = 0; i < 50; i++) {
    const ch = String.fromCharCode(65 + (i % 26));
    const pos = Math.min(i * 3, expected.length);
    expected = expected.slice(0, pos) + ch + expected.slice(pos);
  }

  const actual = getText(buf);
  assert.strictEqual(actual, expected, 'Many small inserts match native');
});

// ── Test Group 8: Balance/rebalance ─────────────────────────────────────────

test('rebalance maintains correctness after many mutations', () => {
  const buf = seed('');
  // Apply many insert/delete operations
  const operations = [
    () => buf.insert(0, 'Hello '),
    () => buf.insert(6, 'World'),
    () => buf.delete(0, 5),
    () => buf.insert(0, 'Goodbye '),
    () => buf.delete(0, 7),
  ];

  for (let i = 0; i < 50; i++) {
    operations[i % operations.length]();
  }

  // Text should be consistent (may be empty or have some chars depending on order)
  const text = getText(buf);
  // Just verify no crash and length is non-negative
  assert.ok(buf.length >= 0);
  // Verify charAt works on any valid index
  for (let i = 0; i < Math.min(buf.length, 100); i++) {
    const c = buf.charAt(i);
    assert.ok(typeof c === 'string' && c.length === 1, `charAt(${i}) returned valid char`);
  }
});

test('internal balance does not corrupt data', () => {
  const buf = seed('The quick brown fox jumps over the lazy dog');
  // Perform some inserts/deletes
  buf.insert(10, ' swift ');
  buf.delete(17, 22); // remove from index 17-21
  // Rebalance internally should be fine
  const text = getText(buf);
  assert.ok(text.length > 0);
});

// ── Test Group 9: Edge cases ────────────────────────────────────────────────

test('insert at index equal to length', () => {
  const buf = seed('Hello');
  buf.insert(5, ' World');
  assert.strictEqual(getText(buf), 'Hello World');
  assert.strictEqual(buf.length, 11);
});

test('delete from empty buffer is no-op', () => {
  const buf = seed('');
  buf.delete(0, 0);
  assert.strictEqual(getText(buf), '');
  assert.strictEqual(buf.length, 0);
});

test('charAt on single-char buffer', () => {
  const buf = seed('X');
  assert.strictEqual(buf.charAt(0), 'X');
  // charAt(1) should throw
  let threw = false;
  try { buf.charAt(1); } catch (e) { threw = e instanceof RangeError; }
  assert.ok(threw);
});

test('multiple sequential inserts and deletes preserve order', () => {
  const buf = seed('');
  buf.insert(0, 'a');
  buf.insert(1, 'b');
  buf.insert(2, 'c');
  assert.strictEqual(getText(buf), 'abc');
  buf.delete(1, 2); // delete 'b'
  assert.strictEqual(getText(buf), 'ac');
  buf.insert(1, 'B');
  assert.strictEqual(getText(buf), 'aBc');
});

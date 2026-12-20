import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import {
  buildSuffixArray,
  buildLcpArray,
  search,
  longestRepeatedSubstring,
  distinctSubstringCount,
} from './suffix-array-lcp.js';

const TEXT = 'ABRA$CA$KADA$ABRA$';
const SA = buildSuffixArray(TEXT);
const LCP = buildLcpArray(TEXT, SA);

describe('Suffix Array - Lexicographical Ordering', () => {
  test('suffix array is a permutation of [0..n-1]', () => {
    const indices = buildSuffixArray(TEXT);
    const expected = new Set(Array.from({ length: TEXT.length }, (_, i) => i));
    const actual = new Set(indices);
    assert.deepStrictEqual(actual, expected);
  });

  test('suffixes are in lexicographical order', () => {
    const sa = buildSuffixArray(TEXT);
    for (let i = 0; i + 1 < sa.length; i++) {
      const s1 = TEXT.substring(sa[i]);
      const s2 = TEXT.substring(sa[i + 1]);
      assert.ok(s1 <= s2, `${s1} should be <= ${s2}`);
    }
  });
});

describe('Kasai LCP Correctness', () => {
  test('buildLcpArray produces correct LCP values', () => {
    const lcp = buildLcpArray(TEXT, SA);
    assert.deepStrictEqual(lcp, LCP);
  });

  test('LCP array length matches text length', () => {
    const lcp = buildLcpArray(TEXT, SA);
    assert.strictEqual(lcp.length, TEXT.length);
  });

  test('LCP is zero at last position', () => {
    const lcp = buildLcpArray(TEXT, SA);
    assert.strictEqual(lcp[lcp.length - 1], 0);
  });
});

describe('Binary Search Substring Matching', () => {
  test('search finds pattern that occurs multiple times', () => {
    // 'A' occurs in ABRA$ at index 0 and 9
    const result = search('A', SA, TEXT);
    assert.notStrictEqual(result, null);
    if (result) {
      assert.ok(result.lowerBound < result.upperBound);
    }
  });

  test('search finds single occurrence', () => {
    // 'K' occurs exactly once
    const result = search('K', SA, TEXT);
    assert.notStrictEqual(result, null);
    if (result) {
      assert.strictEqual(result.lowerBound + 1, result.upperBound);
    }
  });

  test('search returns null for absent pattern', () => {
    const result = search('Z', SA, TEXT);
    assert.strictEqual(result, null);
  });

  test('search handles empty pattern', () => {
    // Empty pattern should return null
    const result = search('', SA, TEXT);
    assert.strictEqual(result, null);
  });

  test('search partial match prefix', () => {
    // 'AB' should find suffixes starting with AB
    const result = search('AB', SA, TEXT);
    assert.notStrictEqual(result, null);
    if (result) {
      // All returned suffixes should start with 'AB'
      for (let i = result.lowerBound; i < result.upperBound; i++) {
        const suffix = TEXT.substring(SA[i]);
        assert.ok(suffix.startsWith('AB'), `${suffix} should start with AB`);
      }
    }
  });
});

describe('Longest Repeated Substring', () => {
  test('finds longest repeated substring', () => {
    const result = longestRepeatedSubstring(LCP, SA, TEXT);
    // For ABRA$CA$KADA$ABRA$, longest repeated substring is 'ABRA$' with length 5
    assert.ok(result.length > 0, `Expected length > 0, got ${result.length}`);
    assert.strictEqual(result.substring, 'ABRA$', `Expected 'ABRA$', got '${result.substring}'`);
    assert.strictEqual(result.length, 5, `Expected length 5, got ${result.length}`);
    // The longest repeated substring should appear at least twice
    assert.ok(result.indices.length >= 2, `Expected at least 2 indices, got ${result.indices.length}`);
  });

  test('no repeated substring returns empty', () => {
    const textNoRepeat = 'ABCDE$';
    const sa = buildSuffixArray(textNoRepeat);
    const lcp = buildLcpArray(textNoRepeat, sa);
    const result = longestRepeatedSubstring(lcp, sa, textNoRepeat);
    assert.strictEqual(result.substring, '');
    assert.strictEqual(result.length, 0);
  });
});

describe('Distinct Substring Count', () => {
  test('distinct substring count using formula', () => {
    const n = TEXT.length;
    const lcp = buildLcpArray(TEXT, SA);
    const count = distinctSubstringCount(lcp, n);

    // Brute-force verification (includes sentinel in substring count)
    const substrings = new Set();
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j <= n; j++) {
        substrings.add(TEXT.substring(i, j));
      }
    }
    const expected = substrings.size;

    assert.strictEqual(count, expected, `Expected ${expected}, got ${count}`);
  });

  test('distinct count for single-character text A$', () => {
    const text = 'A$';
    const sa = buildSuffixArray(text);
    const lcp = buildLcpArray(text, sa);
    const count = distinctSubstringCount(lcp, text.length);
    // For A$: substrings are 'A', 'A$', '$' = 3 distinct
    assert.strictEqual(count, 3);
  });

  test('distinct count for two-character repeated text AA$', () => {
    const text = 'AA$';
    const sa = buildSuffixArray(text);
    const lcp = buildLcpArray(text, sa);
    const count = distinctSubstringCount(lcp, text.length);
    // For AA$: substrings are 'A', 'A$', 'AA$', '$' = 5 distinct
    assert.strictEqual(count, 5);
  });
});
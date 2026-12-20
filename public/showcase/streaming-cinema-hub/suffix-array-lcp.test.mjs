import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSuffixArray,
  buildLcpArray,
  searchRange,
  search,
  longestRepeatedSubstring,
  countDistinctSubstrings,
} from './suffix-array-lcp.js';

const TEXT = 'ABRACADABRA!';
const SA = buildSuffixArray(TEXT);

function suite(name, fn) {
  test(name, fn);
}

// 1. Lexicographical suffix ordering
suite('suffix array: lexicographical suffix ordering', () => {
  // Verify all suffixes are present (one per starting index)
  assert.strictEqual(SA.length, TEXT.length);

  // Verify every index 0..n-1 appears exactly once
  const seen = new Set(SA);
  assert.strictEqual(seen.size, TEXT.length);
  for (let i = 0; i < TEXT.length; i++) {
    assert.ok(seen.has(i), `Index ${i} missing from suffix array`);
  }

  // Verify lexicographical order: suffix at SA[i] <= suffix at SA[i+1]
  for (let i = 0; i < SA.length - 1; i++) {
    const a = TEXT.slice(SA[i]);
    const b = TEXT.slice(SA[i + 1]);
    assert.ok(a <= b, `Suffixes not in order at rank ${i}: ${a} > ${b}`);
  }
});

// 2. Kasai LCP correctness
suite('kasai LCP: correctness', () => {
  const lcp = buildLcpArray(TEXT, SA);

  // LCP array length should be n (lcp[0] is conventionally 0/undefined)
  assert.strictEqual(lcp.length, TEXT.length);

  // Verify Kasai's algorithm: lcp[i] = LCP of suffixes at rank i and i-1
  const rank = new Uint32Array(TEXT.length);
  for (let i = 0; i < TEXT.length; i++) {
    rank[SA[i]] = i;
  }

  for (let i = 0; i < TEXT.length; i++) {
    const r = rank[i];
    if (r === 0) {
      // lcp[0] should be 0 (no previous suffix)
      assert.strictEqual(lcp[0], 0, `lcp[0] should be 0 for TEXT[${i}] at rank 0`);
      continue;
    }
    const j = SA[r - 1]; // previous suffix in sorted order
    let h = 0;
    while (
      i + h < TEXT.length &&
      j + h < TEXT.length &&
      TEXT[i + h] === TEXT[j + h]
    ) {
      h++;
    }
    assert.strictEqual(lcp[r], h, `LCP mismatch at rank ${r} for suffix starting at ${i}`);
  }
});

// 3. Multi-occurrence binary search
suite('search: multi-occurrence binary search', () => {
  // Search for 'A' which appears multiple times in 'ABRACADABRA!'
  const rangeA = searchRange('A', TEXT, SA);
  // 'A' as prefix appears at ranks 1-5 (A!, ADABRA!, ACADABRA!, ABRA!, ABRACADABRA!)
  // rank 0 is '!' which is < 'A'
  assert.strictEqual(rangeA[0], 1, 'lower bound for A should be 1 (rank 0 is !)');
  assert.ok(rangeA[1] >= 1, 'upper bound for A should be >= 1');
  const positionsA = search('A', TEXT, SA);
  // 'A' appears at indices: 0, 3, 5, 7, 10 in 'ABRACADABRA!'
  const expectedA = [0, 3, 5, 7, 10];
  assert.deepStrictEqual(
    positionsA.sort((a, b) => a - b),
    expectedA.sort((a, b) => a - b),
    `Search A should return ${expectedA}, got ${positionsA}`
  );

  // Search for 'RA' which appears at indices 2 and 8
  const rangeRA = searchRange('RA', TEXT, SA);
  assert.ok(rangeRA[0] !== -1, 'RA should be found');
  const positionsRA = search('RA', TEXT, SA);
  const expectedRA = [2, 9];
  assert.deepStrictEqual(
    positionsRA.sort((a, b) => a - b),
    expectedRA.sort((a, b) => a - b),
    `Search RA should return ${expectedRA}, got ${positionsRA}`
  );

  // Search for non-existent pattern
  const rangeXYZ = searchRange('XYZ', TEXT, SA);
  assert.strictEqual(rangeXYZ[0], -1, 'XYZ should not be found');
  assert.strictEqual(rangeXYZ[1], -1, 'XYZ upper bound should be -1');
  const positionsXYZ = search('XYZ', TEXT, SA);
  assert.strictEqual(positionsXYZ, null, 'Search XYZ should return null');
});

// 4. Longest repeated substring
suite('longestRepeatedSubstring: correctness', () => {
  const lcp = buildLcpArray(TEXT, SA);
  const result = longestRepeatedSubstring(TEXT, SA, lcp);

  // 'A' is the most repeated single char, but there may be longer repeated substrings
  assert.ok(result.length > 0, 'longestRepeatedSubstring should return a result');
  assert.ok(result.length >= 1, `longest repeat length should be >= 1, got ${result.length}`);
  // The substring should actually repeat in the text
  const substr = result.substring;
  if (substr.length > 0) {
    const count = (TEXT.match(new RegExp(substr, 'g')) || []).length;
    assert.ok(count >= 2, `Substring "${substr}" should appear at least twice, found ${count} times`);
  }
});

// 5. Distinct substring count
suite('countDistinctSubstrings: correctness', () => {
  const lcp = buildLcpArray(TEXT, SA);
  const distinct = countDistinctSubstrings(TEXT, lcp);

  // Manual verification: total substrings = n*(n+1)/2, subtract sum(LCP)
  const n = TEXT.length;
  const totalSubstrings = (n * (n + 1)) / 2;
  const lcpSum = lcp.reduce((sum, val) => sum + val, 0);
  const expectedDistinct = totalSubstrings - lcpSum;

  assert.strictEqual(
    distinct,
    expectedDistinct,
    `Expected ${expectedDistinct} distinct substrings, got ${distinct}`
  );
});

// 6. Edge cases
suite('edge cases', () => {
  // Empty text
  assert.strictEqual(
    buildSuffixArray('').length,
    0,
    'buildSuffixArray of empty string should return []'
  );

  // Single character text
  const sa1 = buildSuffixArray('A');
  assert.strictEqual(sa1.length, 1);
  assert.strictEqual(sa1[0], 0);

  // Single character LCP
  const lcp1 = buildLcpArray('A', sa1);
  assert.strictEqual(lcp1.length, 1);

  // Distinct substrings for single char
  const d1 = countDistinctSubstrings('A', lcp1);
  assert.strictEqual(d1, 1, 'Single character should have 1 distinct substring');

  // Longest repeated substring for non-repeating text
  const lr1 = longestRepeatedSubstring('ABCD', sa1, lcp1);
  assert.strictEqual(lr1.length, 0, 'Non-repeating text should have longest repeated length 0');
  assert.strictEqual(lr1.substring, '', 'Substring should be empty');

  // Search in single char
  const posA = search('A', 'A', sa1);
  assert.deepStrictEqual(posA, [0], 'Search A in A should return [0]');
});
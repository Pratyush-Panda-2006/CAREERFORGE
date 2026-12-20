/**
 * Streaming Cinema Hub - Suffix Array & Kasai LCP Index Engine
 *
 * Supports O(m log n) binary-search substring matching,
 * longest repeated substring discovery, and distinct substring counting.
 *
 * Follows the zero-merge-conflict guarantee: all code lives in isolated files.
 */

export function buildSuffixArray(text) {
  if (text.length === 0) return [];
  const suffixes = Array.from({ length: text.length }, (_, i) => i);
  suffixes.sort((a, b) => {
    const sa = text.slice(a);
    const sb = text.slice(b);
    if (sa < sb) return -1;
    if (sa > sb) return 1;
    return 0;
  });
  return suffixes;
}

export function buildLcpArray(text, suffixArray) {
  if (text.length === 0 || suffixArray.length === 0) return [];
  const n = text.length;
  const rank = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    rank[suffixArray[i]] = i;
  }
  const lcp = new Int32Array(n);
  let h = 0;
  for (let i = 0; i < n; i++) {
    if (rank[i] > 0) {
      const j = suffixArray[rank[i] - 1];
      while (
        i + h < n &&
        j + h < n &&
        text[i + h] === text[j + h]
      ) {
        h++;
      }
      lcp[rank[i]] = h;
      if (h > 0) h--;
    }
  }
  // lcp[0] is undefined by convention (no previous suffix)
  return Array.from(lcp);
}

export function searchRange(pattern, text, suffixArray) {
  const n = suffixArray.length;
  if (n === 0) return [-1, -1];

  // Compare pattern with the first m characters of the suffix at rank mid.
  // Returns: -1 if pattern < suffix[:m], 0 if equal, 1 if pattern > suffix[:m]
  function cmp(mid) {
    const suffix = text.slice(suffixArray[mid]);
    const prefix = suffix.slice(0, pattern.length);
    if (pattern < prefix) return -1;
    if (pattern > prefix) return 1;
    return 0;
  }

  // Lower bound: first rank where suffix starts with pattern
  let lo = 0,
    hi = n;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const c = cmp(mid);
    if (c <= 0) { // pattern <= suffix[:mid] → match or go left
      hi = mid;
    } else { // pattern > suffix[:mid]
      lo = mid + 1;
    }
  }
  const low = lo;

  // Verify that a match exists at low
  if (low === n || !text.slice(suffixArray[low]).startsWith(pattern)) {
    return [-1, -1];
  }

  // Upper bound: first rank where suffix no longer starts with pattern
  lo = 0;
  hi = n;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const c = cmp(mid);
    if (c < 0) { // pattern < suffix[:mid] → no match, go left
      hi = mid;
    } else { // pattern >= suffix[:mid] → match, go right
      lo = mid + 1;
    }
  }
  const high = lo - 1;

  return [low, high];
}

export function search(pattern, text, suffixArray) {
  const range = searchRange(pattern, text, suffixArray);
  if (range[0] === -1) return null;
  return suffixArray.slice(range[0], range[1] + 1);
}

export function longestRepeatedSubstring(text, suffixArray, lcpArray) {
  if (suffixArray.length === 0 || lcpArray.length === 0) {
    return { substring: '', position: -1, length: 0 };
  }
  let maxLen = 0;
  let maxIdx = -1;
  for (let i = 1; i < lcpArray.length; i++) {
    if (lcpArray[i] > maxLen) {
      maxLen = lcpArray[i];
      maxIdx = i;
    }
  }
  if (maxLen === 0) {
    return { substring: '', position: -1, length: 0 };
  }
  const startPos = suffixArray[maxIdx];
  return {
    substring: text.slice(startPos, startPos + maxLen),
    position: startPos,
    length: maxLen,
  };
}

export function countDistinctSubstrings(text, lcpArray) {
  const n = text.length;
  if (n === 0) return 0;
  const totalSubstrings = (n * (n + 1)) / 2;
  const lcpSum = lcpArray.reduce((sum, val) => sum + val, 0);
  return totalSubstrings - lcpSum;
}

/**
 * Main suffix index class for Streaming Cinema Hub.
 */
export class StreamingCinemaHubSuffixIndex {
  /**
   * Builds the suffix array for the given text.
   * @param {string} text - The input text corpus.
   * @returns {number[]} - Sorted suffix array (indices into the text).
   */
  static buildSuffixArray(text) {
    return buildSuffixArray(text);
  }

  /**
   * Builds the LCP array using Kasai's algorithm.
   * @param {string} text - The input text corpus.
   * @param {number[]} suffixArray - The suffix array (indices into the text).
   * @returns {number[]} - LCP array where lcp[i] = LCP of suffixes at rank i and i-1.
   */
  static buildLcpArray(text, suffixArray) {
    return buildLcpArray(text, suffixArray);
  }

  /**
   * Binary search for a pattern in the suffix array.
   * Returns the range [low, high] of suffix indices that start with the pattern,
   * or [-1, -1] if the pattern is not found.
   * @param {string} pattern - The search pattern.
   * @param {string} text - The original text corpus.
   * @param {number[]} suffixArray - The suffix array.
   * @returns {number[]} - [low, high] range of matching suffix positions, or [-1, -1].
   */
  static searchRange(pattern, text, suffixArray) {
    return searchRange(pattern, text, suffixArray);
  }

  /**
   * Search for a pattern in the text using the suffix array.
   * Returns the range of positions where the pattern occurs, or null if not found.
   * @param {string} pattern - The search pattern.
   * @param {string} text - The original text corpus.
   * @param {number[]} suffixArray - The suffix array (cached via instance).
   * @returns {number[]|null} - Array of starting positions, or null if not found.
   */
  static search(pattern, text, suffixArray) {
    return search(pattern, text, suffixArray);
  }

  /**
   * Finds the longest repeated substring in the text.
   * @param {string} text - The input text corpus.
   * @param {number[]} suffixArray - The suffix array.
   * @param {number[]} lcpArray - The LCP array (built via buildLcpArray).
   * @returns {{substring: string, position: number, length: number}} - The longest repeated substring info.
   */
  static longestRepeatedSubstring(text, suffixArray, lcpArray) {
    return longestRepeatedSubstring(text, suffixArray, lcpArray);
  }

  /**
   * Counts the number of distinct substrings in the text.
   * Formula: total substrings - sum(LCP array)
   * Total substrings of a string of length n is n*(n+1)/2
   * @param {string} text - The input text corpus.
   * @param {number[]} lcpArray - The LCP array.
   * @returns {number} - Count of distinct substrings.
   */
  static countDistinctSubstrings(text, lcpArray) {
    return countDistinctSubstrings(text, lcpArray);
  }
}
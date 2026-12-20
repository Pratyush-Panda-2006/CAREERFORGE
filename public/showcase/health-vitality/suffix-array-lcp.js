/**
 * HealthVitalitySuffixIndex — Suffix Array & Kasai LCP engine
 * Supports O(m log n) binary-search substring matching,
 * longest repeated substring discovery, and distinct substring counting.
 *
 * Algorithm notes:
 *  - Suffix array built by sorting suffixes lexicographically.
 *  - LCP array built in O(n) via Kasai's algorithm.
 *  - Pattern search via binary search on the suffix array in O(m log n).
 *  - Longest repeated substring: index of maximum LCP value.
 *  - Distinct substring count: n*(n+1)/2 - sum(LCP).
 */
export class HealthVitalitySuffixIndex {
  /**
   * Build the suffix array for the given text.
   * @param {string} text - The input text (must end with a unique sentinel, e.g. '$').
   * @returns {number[]} The suffix array: starting indices of sorted suffixes.
   */
  static buildSuffixArray(text) {
    const n = text.length;
    if (n === 0) return [];

    // Build suffixes as {index, suffixString} objects for sorting
    const suffixes = new Array(n);
    for (let i = 0; i < n; i++) {
      suffixes[i] = {
        index: i,
        suffix: text.substring(i),
      };
    }

    // Sort suffixes lexicographically by their suffix string
    suffixes.sort((a, b) => {
      if (a.suffix < b.suffix) return -1;
      if (a.suffix > b.suffix) return 1;
      return 0;
    });

    // Extract the starting indices
    const suffixArray = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      suffixArray[i] = suffixes[i].index;
    }

    return Array.from(suffixArray);
  }

  /**
   * Build the LCP array using Kasai's algorithm.
   * @param {string} text - The original text.
   * @param {number[]} suffixArray - The suffix array.
   * @returns {number[]} The LCP array: LCP[i] = LCP of suffixes at rank i and rank i+1.
   */
  static buildLcpArray(text, suffixArray) {
    const n = text.length;
    if (n <= 1) return new Array(n).fill(0);

    // Position inverse: pos[suffixArray[i]] = i
    const pos = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      pos[suffixArray[i]] = i;
    }

    const lcp = new Int32Array(n);
    let h = 0;

    for (let i = 0; i < n; i++) {
      // i is the starting index in the original text
      if (pos[i] === n - 1) {
        h = 0;
        continue;
      }
      const j = suffixArray[pos[i] + 1]; // next suffix in SA order

      // Extend LCP while characters match
      while (
        i + h < n &&
        j + h < n &&
        text.charCodeAt(i + h) === text.charCodeAt(j + h)
      ) {
        h++;
      }

      lcp[pos[i]] = h;
      if (h > 0) h--;
    }

    return Array.from(lcp);
  }

  /**
   * Binary search for a pattern in the suffix array.
   * Finds the range [lowerBound, upperBound] of suffixes that start with the pattern.
   * @param {string} pattern - The pattern to search for.
   * @param {number[]} suffixArray - The suffix array.
   * @param {string} text - The original text.
   * @returns {{lowerBound: number, upperBound: number}|null} The range of matching suffix indices, or null if not found.
   */
  static search(pattern, suffixArray, text) {
    const n = text.length;
    let m = pattern.length;
    if (m === 0) return null;

    // Binary search for lower bound
    let lo = 0;
    let hi = n;

    // Compare pattern with suffix starting at suffixArray[mid]
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      const suffixStart = suffixArray[mid];
      const suffix = text.substring(suffixStart);
      if (suffix < pattern) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    let lowerBound = lo;

    // Check if pattern actually exists
    if (
      lowerBound >= n ||
      text.substring(suffixArray[lowerBound]).indexOf(pattern) !== 0
    ) {
      return null;
    }

    // Binary search for upper bound (first suffix that no longer matches pattern)
    lo = lowerBound;
    hi = n;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      const suffixStart = suffixArray[mid];
      const suffix = text.substring(suffixStart);
      // If the suffix starts with pattern, it's still in the matching range
      const prefix = suffix.substring(0, m);
      if (prefix === pattern) {
        lo = mid + 1; // look further right
      } else if (suffix < pattern) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    let upperBound = lo; // first index where suffix no longer matches pattern

    return { lowerBound, upperBound };
  }

  /**
   * Find the longest repeated substring using the LCP array.
   * The longest repeated substring corresponds to the maximum value in the LCP array.
   * Uses binary search via the search() function to find all occurrences.
   * @param {number[]} lcpArray - The LCP array.
   * @param {number[]} suffixArray - The suffix array.
   * @param {string} text - The original text.
   * @returns {{substring: string, length: number, indices: number[]}} The longest repeated substring and its occurrence indices.
   */
  static longestRepeatedSubstring(lcpArray, suffixArray, text) {
    if (lcpArray.length === 0) return { substring: '', length: 0, indices: [] };

    let maxLen = 0;
    let maxIdx = -1;

    for (let i = 0; i < lcpArray.length; i++) {
      if (lcpArray[i] > maxLen) {
        maxLen = lcpArray[i];
        maxIdx = i;
      }
    }

    if (maxLen === 0) return { substring: '', length: 0, indices: [] };

    const startIndex = suffixArray[maxIdx];
    const substring = text.substring(startIndex, startIndex + maxLen);

    // Use binary search to find all suffixes that start with this substring
    const searchResult = search(substring, suffixArray, text);

    const indices = [];
    if (searchResult) {
      for (let i = searchResult.lowerBound; i < searchResult.upperBound; i++) {
        indices.push(suffixArray[i]);
      }
    }

    // Sort indices for consistent output
    indices.sort((a, b) => a - b);

    return { substring, length: maxLen, indices };
  }

  /**
   * Count the number of distinct substrings in the text.
   * Formula: n*(n+1)/2 - sum(LCP[i]) for i = 0 .. n-1
   * @param {number[]} lcpArray - The LCP array.
   * @param {number} n - Text length.
   * @returns {number} The count of distinct substrings.
   */
  static distinctSubstringCount(lcpArray, n) {
    const totalPairs = (n * (n + 1)) / 2;
    const lcpSum = lcpArray.reduce((sum, val) => sum + val, 0);
    return totalPairs - lcpSum;
  }
}

/** Named exports for module consumers */
export const buildSuffixArray = (text) => HealthVitalitySuffixIndex.buildSuffixArray(text);
export const buildLcpArray = (text, suffixArray) => HealthVitalitySuffixIndex.buildLcpArray(text, suffixArray);
export const search = (pattern, suffixArray, text) => HealthVitalitySuffixIndex.search(pattern, suffixArray, text);
export const longestRepeatedSubstring = (lcpArray, suffixArray, text) => HealthVitalitySuffixIndex.longestRepeatedSubstring(lcpArray, suffixArray, text);
export const distinctSubstringCount = (lcpArray, n) => HealthVitalitySuffixIndex.distinctSubstringCount(lcpArray, n);
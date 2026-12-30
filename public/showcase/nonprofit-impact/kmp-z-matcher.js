/**
 * Nonprofit Impact — Linear-Time Exact Pattern Matcher (KMP & Z-Algorithm)
 * TerraInitia · Isolated module (no shared file dependencies)
 *
 * Exports `NonprofitImpactLinearMatcher` with:
 *  - computeLps(pattern)
 *  - searchKmp(text, pattern)
 *  - computeZArray(str)
 *  - searchZ(text, pattern)
 *  - traceKmp(text, pattern, maxSteps)
 *  - traceZ(text, pattern, maxSteps)
 */

const DEFAULT_MAX_TRACE_STEPS = 400;
const MAX_VISUAL_TEXT_CELLS = 120;
const MAX_VISUAL_COMBINED_CELLS = 120;
const MAX_VISUAL_PATTERN_CELLS = 48;
const MAX_NAIVE_WORK = 250000;
const Z_SENTINEL_SYMBOL = Symbol('nonprofit-impact-z-sentinel');

const DOMAIN_PRESETS = Object.freeze([
  {
    id: 'overlapping-grants',
    label: 'Overlapping Grant Codes',
    description: 'Overlapping ABA occurrences inside a canopy monitoring ID string.',
    text: 'CANOPY_ABABAABABA_SEED_ABA_RESTORE',
    pattern: 'ABA',
  },
  {
    id: 'borehole-logs',
    label: 'Clean Water Log',
    description: 'Locate recurring verified field tags across community borehole updates.',
    text: 'WELL-04: CLEAN_WATER | WELL-05: CLEAN_WATER_PUMP',
    pattern: 'CLEAN_WATER',
  },
  {
    id: 'worst-case-naive',
    label: 'Linear vs Naive Stress',
    description: 'Repetitive input that triggers quadratic backtracking in naive matching.',
    text: `${'A'.repeat(42)}B`,
    pattern: `${'A'.repeat(6)}B`,
  },
  {
    id: 'mangrove-motif',
    label: 'Mangrove DNA Motif',
    description: 'Conservation barcode scan across repeated mangrove eDNA markers.',
    text: 'CGCGATCGCGATGCGATCGCG',
    pattern: 'GCGAT',
  },
  {
    id: 'dollar-sentinel-safe',
    label: 'Literal $ Safety',
    description: 'Text and pattern containing "$" prove sentinel collision immunity.',
    text: 'GRANT$A$B$AB$A$B$FUND',
    pattern: 'A$B',
  },
  {
    id: 'no-match',
    label: 'No Match Control',
    description: 'Zero-match baseline audit comparing KMP fallback skips and Z-boxes.',
    text: 'SOLAR-MICROGRID-FIELD-AUDIT-2026',
    pattern: 'MANGROVE',
  },
]);

/**
 * Selects a sentinel guaranteed not to appear in either `pattern` or `text`.
 * Falls back to a unique Symbol only if every non-surrogate BMP code unit is used.
 * @param {string} pattern
 * @param {string} text
 * @returns {{ sentinel: string | symbol, isSymbolSentinel: boolean }}
 */
function pickSentinel(pattern, text) {
  if (!pattern.includes('\u0000') && !text.includes('\u0000')) {
    return { sentinel: '\u0000', isSymbolSentinel: false };
  }

  const used = new Set();
  for (let i = 0; i < pattern.length; i += 1) {
    used.add(pattern.charCodeAt(i));
  }
  for (let i = 0; i < text.length; i += 1) {
    used.add(text.charCodeAt(i));
  }

  for (let code = 1; code <= 0xffff; code += 1) {
    if (code >= 0xd800 && code <= 0xdfff) continue;
    if (!used.has(code)) {
      return { sentinel: String.fromCharCode(code), isSymbolSentinel: false };
    }
  }

  return { sentinel: Z_SENTINEL_SYMBOL, isSymbolSentinel: true };
}

/**
 * Builds the combined `pattern + sentinel + text` sequence for Z-Algorithm search.
 * @param {string} pattern
 * @param {string} text
 */
function buildCombinedSequence(pattern, text) {
  const { sentinel, isSymbolSentinel } = pickSentinel(pattern, text);
  if (isSymbolSentinel) {
    const seq = new Array(pattern.length + 1 + text.length);
    for (let i = 0; i < pattern.length; i += 1) seq[i] = pattern[i];
    seq[pattern.length] = sentinel;
    for (let i = 0; i < text.length; i += 1) seq[pattern.length + 1 + i] = text[i];
    return { combined: seq, sentinel, isSymbolSentinel: true };
  }

  return {
    combined: `${pattern}${sentinel}${text}`,
    sentinel,
    isSymbolSentinel: false,
  };
}

/**
 * Formats a character or Symbol sentinel for compact grid cell rendering.
 * @param {string | symbol} token
 * @param {number} idx
 * @param {number} sentinelIndex
 * @returns {string}
 */
function formatToken(token, idx = -1, sentinelIndex = -1) {
  if (typeof token === 'symbol' || (sentinelIndex >= 0 && idx === sentinelIndex)) {
    return '◆';
  }
  if (token === ' ') return '·';
  if (token === '\n') return '↵';
  if (token === '\t') return '⇥';
  if (token === '\r') return '↩';
  if (token === '\u0000') return '\\0';
  const code = token.charCodeAt(0);
  if (code < 0x20 || code === 0x7f) {
    return `\\x${code.toString(16).padStart(2, '0')}`;
  }
  if (code >= 0xd800 && code <= 0xdfff) {
    return `\\u${code.toString(16).padStart(4, '0')}`;
  }
  return token;
}

/**
 * Formats a readable sentinel indicator for the UI banner.
 * @param {string | symbol} sentinel
 * @param {boolean} isSymbolSentinel
 * @returns {string}
 */
function formatSentinelLabel(sentinel, isSymbolSentinel) {
  if (isSymbolSentinel) return 'Symbol(sentinel)';
  if (sentinel === '\u0000') return '\\u0000 (NUL)';
  const code = sentinel.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0');
  return `\\u${code}`;
}

/**
 * Computes exact naive sliding-window comparison count when work is bounded.
 * Returns `{ comparisons, estimated }` so large inputs never stall the browser.
 * @param {string} text
 * @param {string} pattern
 */
function computeNaiveComparisonStats(text, pattern) {
  const n = text.length;
  const m = pattern.length;
  if (m === 0 || n === 0 || m > n) {
    return { comparisons: 0, estimated: false };
  }
  const windows = n - m + 1;
  if (windows * m > MAX_NAIVE_WORK) {
    return { comparisons: windows * m, estimated: true };
  }
  let comparisons = 0;
  for (let i = 0; i <= n - m; i += 1) {
    for (let j = 0; j < m; j += 1) {
      comparisons += 1;
      if (text[i + j] !== pattern[j]) {
        break;
      }
    }
  }
  return { comparisons, estimated: false };
}

/**
 * Linear-time O(n + m) exact pattern matcher implementing both
 * Knuth-Morris-Pratt (LPS prefix table) and Z-Algorithm (Z-box array).
 */
export class NonprofitImpactLinearMatcher {
  /**
   * Computes the LPS (Longest Proper Prefix which is also a Suffix) array.
   * @param {string} pattern
   * @param {boolean} recordSteps
   * @param {number} maxSteps
   */
  _computeLpsInternal(pattern, recordSteps = false, maxSteps = DEFAULT_MAX_TRACE_STEPS) {
    const m = pattern.length;
    const lps = new Array(m).fill(0);
    const steps = [];
    let comparisons = 0;
    let stepsTruncated = false;
    let len = 0;
    let i = 1;

    const pushStep = (entry) => {
      if (!recordSteps) return;
      if (steps.length < maxSteps) {
        steps.push({ step: steps.length + 1, ...entry });
      } else {
        stepsTruncated = true;
      }
    };

    while (i < m) {
      comparisons += 1;
      const compareIndex = len;
      const patternChar = pattern[i];
      const prefixChar = pattern[compareIndex];
      const matched = patternChar === prefixChar;

      if (matched) {
        len += 1;
        lps[i] = len;
        pushStep({
          phase: 'lps',
          action: 'lps-match',
          i,
          j: compareIndex,
          textIndex: -1,
          patternIndex: i,
          compareIndex,
          charA: patternChar,
          charB: prefixChar,
          matched: true,
          lpsValue: len,
          lpsNext: len,
          fallbackFrom: -1,
          fallbackTo: -1,
          matchAt: -1,
          comparisonsSoFar: comparisons,
          lpsSnapshot: lps.slice(0, Math.min(m, MAX_VISUAL_PATTERN_CELLS)),
          note: `LPS: P[${i}] ('${formatToken(patternChar)}') == P[${compareIndex}] ('${formatToken(prefixChar)}') → lps[${i}] = ${len}`,
        });
        i += 1;
      } else if (len !== 0) {
        const nextLen = lps[len - 1];
        pushStep({
          phase: 'lps',
          action: 'lps-fallback',
          i,
          j: compareIndex,
          textIndex: -1,
          patternIndex: i,
          compareIndex,
          charA: patternChar,
          charB: prefixChar,
          matched: false,
          lpsValue: null,
          lpsNext: nextLen,
          fallbackFrom: len - 1,
          fallbackTo: nextLen,
          matchAt: -1,
          comparisonsSoFar: comparisons,
          lpsSnapshot: lps.slice(0, Math.min(m, MAX_VISUAL_PATTERN_CELLS)),
          note: `LPS: P[${i}] ('${formatToken(patternChar)}') ≠ P[${compareIndex}] ('${formatToken(prefixChar)}') → fallback len = lps[${len - 1}] = ${nextLen}`,
        });
        len = nextLen;
      } else {
        lps[i] = 0;
        pushStep({
          phase: 'lps',
          action: 'lps-zero',
          i,
          j: 0,
          textIndex: -1,
          patternIndex: i,
          compareIndex: 0,
          charA: patternChar,
          charB: prefixChar,
          matched: false,
          lpsValue: 0,
          lpsNext: 0,
          fallbackFrom: -1,
          fallbackTo: -1,
          matchAt: -1,
          comparisonsSoFar: comparisons,
          lpsSnapshot: lps.slice(0, Math.min(m, MAX_VISUAL_PATTERN_CELLS)),
          note: `LPS: P[${i}] ('${formatToken(patternChar)}') ≠ P[0] ('${formatToken(prefixChar)}') → lps[${i}] = 0`,
        });
        i += 1;
      }
    }

    return { lps, comparisons, steps, stepsTruncated };
  }

  /**
   * Computes Gusfield's linear-time Z-array using `[L, R]` Z-box reuse.
   * Performs 0 character comparisons whenever `i <= R` and `Z[i - L] !== R - i + 1`.
   * @param {string | Array<string | symbol>} seq
   * @param {boolean} recordSteps
   * @param {number} maxSteps
   * @param {number} patternLen
   * @param {number} textOffset
   */
  _computeZInternal(
    seq,
    recordSteps = false,
    maxSteps = DEFAULT_MAX_TRACE_STEPS,
    patternLen = -1,
    textOffset = -1,
  ) {
    const n = seq.length;
    const z = new Array(n).fill(0);
    const zBoxes = [];
    const steps = [];
    let comparisons = 0;
    let reuseSkips = 0;
    let stepsTruncated = false;
    let l = 0;
    let r = 0;

    const pushStep = (entry) => {
      if (!recordSteps) return;
      if (steps.length < maxSteps) {
        steps.push({ step: steps.length + 1, ...entry });
      } else {
        stepsTruncated = true;
      }
    };

    for (let i = 1; i < n; i += 1) {
      let k = 0;
      let reusedFrom = -1;
      let reusedValue = 0;
      let reuseCase = 'outside';
      let extended = false;
      let shouldExtend = true;

      if (i <= r) {
        const mirror = i - l;
        const rem = r - i + 1;
        reusedFrom = mirror;

        if (z[mirror] < rem) {
          k = z[mirror];
          reusedValue = k;
          reuseCase = 'interior-strict';
          shouldExtend = false;
          reuseSkips += 1;
          pushStep({
            phase: 'z-reuse',
            action: 'z-interior-reuse',
            i,
            k,
            prefixIndex: -1,
            seqIndex: i,
            charA: null,
            charB: null,
            matched: null,
            l,
            r,
            mirror,
            reusedValue: k,
            rem,
            zValue: k,
            matchAt: -1,
            comparisonsSoFar: comparisons,
            reuseSkipsSoFar: reuseSkips,
            note: `Z-box [${l}, ${r}] hit at i=${i}: mirror=${mirror}, Z[${mirror}]=${z[mirror]} < ${rem} → copy Z[${i}]=${k} (0 comparisons)`,
          });
        } else if (z[mirror] > rem) {
          k = rem;
          reusedValue = k;
          reuseCase = 'boundary-capped';
          shouldExtend = false;
          reuseSkips += 1;
          pushStep({
            phase: 'z-reuse',
            action: 'z-boundary-cap',
            i,
            k,
            prefixIndex: -1,
            seqIndex: i,
            charA: null,
            charB: null,
            matched: null,
            l,
            r,
            mirror,
            reusedValue: k,
            rem,
            zValue: k,
            matchAt: -1,
            comparisonsSoFar: comparisons,
            reuseSkipsSoFar: reuseSkips,
            note: `Z-box [${l}, ${r}] cap at i=${i}: mirror=${mirror}, Z[${mirror}]=${z[mirror]} > ${rem} → cap Z[${i}]=${k} (0 comparisons)`,
          });
        } else {
          k = rem;
          reusedValue = k;
          reuseCase = 'boundary-extend';
          shouldExtend = true;
          reuseSkips += 1;
          pushStep({
            phase: 'z-reuse',
            action: 'z-boundary-seed',
            i,
            k,
            prefixIndex: -1,
            seqIndex: i,
            charA: null,
            charB: null,
            matched: null,
            l,
            r,
            mirror,
            reusedValue: k,
            rem,
            zValue: null,
            matchAt: -1,
            comparisonsSoFar: comparisons,
            reuseSkipsSoFar: reuseSkips,
            note: `Z-box [${l}, ${r}] edge at i=${i}: mirror=${mirror}, Z[${mirror}]=${z[mirror]} == ${rem} → start extending at k=${k}`,
          });
        }
      }

      if (shouldExtend) {
        while (i + k < n) {
          comparisons += 1;
          const charA = seq[k];
          const charB = seq[i + k];
          const isMatch = charA === charB;
          if (isMatch) {
            const nextK = k + 1;
            const provisionalR = i + k > r ? i + k : r;
            const provisionalL = i + k > r ? i : l;
            pushStep({
              phase: 'z-compare',
              action: reuseCase === 'boundary-extend' ? 'z-extend-match' : 'z-match',
              i,
              k: nextK,
              prefixIndex: k,
              seqIndex: i + k,
              charA: formatToken(charA, k, patternLen),
              charB: formatToken(charB, i + k, patternLen),
              matched: true,
              l: provisionalL,
              r: provisionalR,
              mirror: reusedFrom,
              reusedValue,
              rem: reusedFrom !== -1 ? r - i + 1 : 0,
              zValue: nextK,
              matchAt: -1,
              comparisonsSoFar: comparisons,
              reuseSkipsSoFar: reuseSkips,
              note: `Z: S[${k}] ('${formatToken(charA, k, patternLen)}') == S[${i + k}] ('${formatToken(charB, i + k, patternLen)}') → k=${nextK}`,
            });
            k = nextK;
            extended = true;
          } else {
            pushStep({
              phase: 'z-compare',
              action: 'z-mismatch',
              i,
              k,
              prefixIndex: k,
              seqIndex: i + k,
              charA: formatToken(charA, k, patternLen),
              charB: formatToken(charB, i + k, patternLen),
              matched: false,
              l,
              r,
              mirror: reusedFrom,
              reusedValue,
              rem: reusedFrom !== -1 ? r - i + 1 : 0,
              zValue: k,
              matchAt: -1,
              comparisonsSoFar: comparisons,
              reuseSkipsSoFar: reuseSkips,
              note: `Z: S[${k}] ('${formatToken(charA, k, patternLen)}') ≠ S[${i + k}] ('${formatToken(charB, i + k, patternLen)}') → finalize Z[${i}]=${k}`,
            });
            break;
          }
        }
      }

      z[i] = k;

      if (k > 0 && i + k - 1 > r) {
        l = i;
        r = i + k - 1;
        zBoxes.push({
          id: zBoxes.length,
          l,
          r,
          length: k,
          origin: i,
          zValue: k,
          reused: reusedFrom !== -1,
          extended,
        });
      }

      if (recordSteps && textOffset >= 0 && i >= textOffset && k === patternLen && patternLen > 0) {
        const matchAt = i - textOffset;
        pushStep({
          phase: 'z-match-found',
          action: 'z-pattern-match',
          i,
          k,
          prefixIndex: -1,
          seqIndex: i,
          charA: null,
          charB: null,
          matched: true,
          l,
          r,
          mirror: reusedFrom,
          reusedValue,
          rem: 0,
          zValue: k,
          matchAt,
          comparisonsSoFar: comparisons,
          reuseSkipsSoFar: reuseSkips,
          note: `Match found! Z[${i}] == ${patternLen} → text index ${matchAt}`,
        });
      }
    }

    return { z, comparisons, reuseSkips, zBoxes, steps, stepsTruncated };
  }

  /**
   * Computes the LPS prefix-suffix table for `pattern`.
   * @param {string} pattern
   * @returns {number[]}
   */
  computeLps(pattern) {
    if (typeof pattern !== 'string' || pattern.length === 0) {
      return [];
    }
    return this._computeLpsInternal(pattern, false).lps;
  }

  /**
   * Runs Knuth-Morris-Pratt search in O(n + m) time.
   * `comparisons` equals `lpsComparisons + scanComparisons`.
   * @param {string} text
   * @param {string} pattern
   * @returns {{ matches: number[], lps: number[], comparisons: number, lpsComparisons: number, scanComparisons: number }}
   */
  searchKmp(text, pattern) {
    if (typeof text !== 'string' || typeof pattern !== 'string' || pattern.length === 0) {
      return {
        matches: [],
        lps: [],
        comparisons: 0,
        lpsComparisons: 0,
        scanComparisons: 0,
      };
    }

    const { lps, comparisons: lpsComparisons } = this._computeLpsInternal(pattern, false);
    const matches = [];
    let scanComparisons = 0;

    if (text.length >= pattern.length) {
      let i = 0;
      let j = 0;
      while (i < text.length) {
        scanComparisons += 1;
        if (text[i] === pattern[j]) {
          i += 1;
          j += 1;
          if (j === pattern.length) {
            matches.push(i - j);
            j = lps[j - 1];
          }
        } else if (j !== 0) {
          j = lps[j - 1];
        } else {
          i += 1;
        }
      }
    }

    return {
      matches,
      lps,
      comparisons: lpsComparisons + scanComparisons,
      lpsComparisons,
      scanComparisons,
    };
  }

  /**
   * Computes the Z-array for `str` in O(|str|) time.
   * @param {string} str
   * @returns {{ z: number[], comparisons: number }}
   */
  computeZArray(str) {
    if (typeof str !== 'string' || str.length === 0) {
      return { z: [], comparisons: 0 };
    }
    const { z, comparisons } = this._computeZInternal(str, false);
    return { z, comparisons };
  }

  /**
   * Runs Z-Algorithm search on `pattern + sentinel + text` in O(n + m) time.
   * @param {string} text
   * @param {string} pattern
   * @returns {{ matches: number[], zArray: number[], comparisons: number }}
   */
  searchZ(text, pattern) {
    if (typeof text !== 'string' || typeof pattern !== 'string' || pattern.length === 0) {
      return { matches: [], zArray: [], comparisons: 0 };
    }
    const { combined } = buildCombinedSequence(pattern, text);
    const offset = pattern.length + 1;
    const { z, comparisons } = this._computeZInternal(combined, false, 0, pattern.length, offset);
    const matches = [];
    for (let i = offset; i < combined.length; i += 1) {
      if (z[i] === pattern.length) {
        matches.push(i - offset);
      }
    }
    return { matches, zArray: z, comparisons };
  }

  /**
   * Runs KMP with bounded step-by-step trace records for side-by-side visualization.
   * Guaranteed exact parity with `searchKmp(text, pattern)`.
   * @param {string} text
   * @param {string} pattern
   * @param {number} maxSteps
   */
  traceKmp(text, pattern, maxSteps = DEFAULT_MAX_TRACE_STEPS) {
    if (typeof text !== 'string' || typeof pattern !== 'string' || pattern.length === 0) {
      return {
        matches: [],
        lps: [],
        lpsComparisons: 0,
        scanComparisons: 0,
        comparisons: 0,
        steps: [],
        stepsTruncated: false,
      };
    }

    const safeMax = Math.max(0, maxSteps);
    const lpsResult = this._computeLpsInternal(pattern, safeMax > 0, safeMax);
    const { lps, comparisons: lpsComparisons } = lpsResult;
    const steps = lpsResult.steps;
    let stepsTruncated = lpsResult.stepsTruncated;
    const matches = [];
    let scanComparisons = 0;

    const pushStep = (entry) => {
      if (steps.length < safeMax) {
        steps.push({ step: steps.length + 1, ...entry });
      } else {
        stepsTruncated = true;
      }
    };

    if (text.length >= pattern.length) {
      let i = 0;
      let j = 0;
      while (i < text.length) {
        scanComparisons += 1;
        const textChar = text[i];
        const patternChar = pattern[j];
        const matched = textChar === patternChar;

        if (matched) {
          const isFullMatch = j + 1 === pattern.length;
          const matchAt = isFullMatch ? i - j : -1;
          const nextJ = isFullMatch ? lps[j] : j + 1;
          if (isFullMatch) {
            matches.push(matchAt);
          }
          pushStep({
            phase: 'scan',
            action: isFullMatch ? 'scan-full-match' : 'scan-match',
            i,
            j,
            textIndex: i,
            patternIndex: j,
            compareIndex: j,
            charA: textChar,
            charB: patternChar,
            matched: true,
            lpsValue: isFullMatch ? lps[j] : null,
            lpsNext: nextJ,
            fallbackFrom: isFullMatch ? j : -1,
            fallbackTo: isFullMatch ? nextJ : -1,
            matchAt,
            comparisonsSoFar: lpsComparisons + scanComparisons,
            note: isFullMatch
              ? `Match @ ${matchAt}! T[${i}] == P[${j}] ('${formatToken(textChar)}') → shift j = lps[${j}] = ${nextJ}`
              : `Scan: T[${i}] ('${formatToken(textChar)}') == P[${j}] ('${formatToken(patternChar)}') → advance to (${i + 1}, ${j + 1})`,
          });
          i += 1;
          j = nextJ;
        } else if (j !== 0) {
          const nextJ = lps[j - 1];
          pushStep({
            phase: 'scan',
            action: 'scan-fallback',
            i,
            j,
            textIndex: i,
            patternIndex: j,
            compareIndex: j,
            charA: textChar,
            charB: patternChar,
            matched: false,
            lpsValue: null,
            lpsNext: nextJ,
            fallbackFrom: j - 1,
            fallbackTo: nextJ,
            matchAt: -1,
            comparisonsSoFar: lpsComparisons + scanComparisons,
            note: `Scan: T[${i}] ('${formatToken(textChar)}') ≠ P[${j}] ('${formatToken(patternChar)}') → jump j = lps[${j - 1}] = ${nextJ}`,
          });
          j = nextJ;
        } else {
          pushStep({
            phase: 'scan',
            action: 'scan-advance',
            i,
            j: 0,
            textIndex: i,
            patternIndex: 0,
            compareIndex: 0,
            charA: textChar,
            charB: patternChar,
            matched: false,
            lpsValue: null,
            lpsNext: 0,
            fallbackFrom: -1,
            fallbackTo: -1,
            matchAt: -1,
            comparisonsSoFar: lpsComparisons + scanComparisons,
            note: `Scan: T[${i}] ('${formatToken(textChar)}') ≠ P[0] ('${formatToken(patternChar)}') → advance text i=${i + 1}`,
          });
          i += 1;
        }
      }
    }

    return {
      matches,
      lps,
      lpsComparisons,
      scanComparisons,
      comparisons: lpsComparisons + scanComparisons,
      steps,
      stepsTruncated,
    };
  }

  /**
   * Runs Z-Algorithm with bounded step-by-step trace records and Z-box intervals.
   * Guaranteed exact parity with `searchZ(text, pattern)`.
   * @param {string} text
   * @param {string} pattern
   * @param {number} maxSteps
   */
  traceZ(text, pattern, maxSteps = DEFAULT_MAX_TRACE_STEPS) {
    if (typeof text !== 'string' || typeof pattern !== 'string' || pattern.length === 0) {
      return {
        matches: [],
        zArray: [],
        sentinelIndex: -1,
        sentinelDisplay: '—',
        isSymbolSentinel: false,
        patternLength: 0,
        combinedLength: 0,
        comparisons: 0,
        reuseSkips: 0,
        zBoxes: [],
        steps: [],
        stepsTruncated: false,
        combinedTokens: [],
      };
    }

    const safeMax = Math.max(0, maxSteps);
    const { combined, sentinel, isSymbolSentinel } = buildCombinedSequence(pattern, text);
    const offset = pattern.length + 1;
    const { z, comparisons, reuseSkips, zBoxes, steps, stepsTruncated } = this._computeZInternal(
      combined,
      safeMax > 0,
      safeMax,
      pattern.length,
      offset,
    );

    const matches = [];
    for (let i = offset; i < combined.length; i += 1) {
      if (z[i] === pattern.length) {
        matches.push(i - offset);
      }
    }

    const tokenLimit = Math.min(combined.length, MAX_VISUAL_COMBINED_CELLS);
    const combinedTokens = new Array(tokenLimit);
    for (let i = 0; i < tokenLimit; i += 1) {
      combinedTokens[i] = formatToken(combined[i], i, pattern.length);
    }

    return {
      matches,
      zArray: z,
      sentinelIndex: pattern.length,
      sentinelDisplay: formatSentinelLabel(sentinel, isSymbolSentinel),
      isSymbolSentinel,
      patternLength: pattern.length,
      combinedLength: combined.length,
      comparisons,
      reuseSkips,
      zBoxes,
      steps,
      stepsTruncated,
      combinedTokens,
    };
  }
}

/* ============================
 * Interactive Browser UI
 * ============================ */
if (typeof document !== 'undefined') {
  const matcher = new NonprofitImpactLinearMatcher();

  const el = {
    textInput: document.getElementById('text-input'),
    patternInput: document.getElementById('pattern-input'),
    runBtn: document.getElementById('run-btn'),
    swapCaseBtn: document.getElementById('clear-btn'),
    presetStrip: document.getElementById('preset-strip'),
    statusBanner: document.getElementById('status-banner'),
    truncationNotice: document.getElementById('truncation-notice'),

    // Summary KPIs
    metricMatches: document.getElementById('metric-matches'),
    metricParity: document.getElementById('metric-parity'),
    metricKmpComparisons: document.getElementById('metric-kmp-comparisons'),
    metricKmpBreakdown: document.getElementById('metric-kmp-breakdown'),
    metricZComparisons: document.getElementById('metric-z-comparisons'),
    metricZBreakdown: document.getElementById('metric-z-breakdown'),
    metricNaiveComparisons: document.getElementById('metric-naive-comparisons'),
    metricSavings: document.getElementById('metric-savings'),

    // Playback
    resetBtn: document.getElementById('step-reset-btn'),
    prevBtn: document.getElementById('step-prev-btn'),
    playBtn: document.getElementById('step-play-btn'),
    nextBtn: document.getElementById('step-next-btn'),
    endBtn: document.getElementById('step-end-btn'),
    speedSelect: document.getElementById('speed-select'),
    stepSlider: document.getElementById('step-slider'),
    stepReadout: document.getElementById('step-readout'),

    // Highlighted matches
    matchBadges: document.getElementById('match-badges'),
    textRibbon: document.getElementById('text-ribbon'),
    overlapNote: document.getElementById('overlap-note'),

    // KMP panel
    kmpCounter: document.getElementById('kmp-counter'),
    kmpPhaseBadge: document.getElementById('kmp-phase-badge'),
    kmpPointerReadout: document.getElementById('kmp-pointer-readout'),
    lpsTable: document.getElementById('lps-table'),
    kmpAlignment: document.getElementById('kmp-alignment'),
    kmpStepNote: document.getElementById('kmp-step-note'),

    // Z panel
    zCounter: document.getElementById('z-counter'),
    zPhaseBadge: document.getElementById('z-phase-badge'),
    zPointerReadout: document.getElementById('z-pointer-readout'),
    zSentinelChip: document.getElementById('z-sentinel-chip'),
    zBoxOverlay: document.getElementById('z-box-overlay'),
    zArrayTable: document.getElementById('z-array-table'),
    zBoxChips: document.getElementById('z-box-chips'),
    zStepNote: document.getElementById('z-step-note'),

    // Comparison chart
    barKmp: document.getElementById('bar-kmp'),
    barZ: document.getElementById('bar-z'),
    barNaive: document.getElementById('bar-naive'),
    barKmpVal: document.getElementById('bar-kmp-val'),
    barZVal: document.getElementById('bar-z-val'),
    barNaiveVal: document.getElementById('bar-naive-val'),
  };

  const state = {
    text: '',
    pattern: '',
    kmp: null,
    z: null,
    naive: { comparisons: 0, estimated: false },
    parityOk: true,
    stepCursor: 0,
    maxSteps: 0,
    timerId: null,
    selectedMatchIndex: -1,
    selectedZBoxId: -1,
    activePresetId: DOMAIN_PRESETS[0].id,
  };

  const stopPlayback = () => {
    if (state.timerId !== null) {
      window.clearInterval(state.timerId);
      state.timerId = null;
    }
    el.playBtn.textContent = '▶ Play';
    el.playBtn.setAttribute('aria-pressed', 'false');
  };

  const getPlaybackIntervalMs = () => {
    const speed = Number(el.speedSelect.value) || 1;
    return Math.max(80, Math.round(520 / speed));
  };

  const startPlayback = () => {
    if (state.maxSteps === 0) return;
    if (state.stepCursor >= state.maxSteps) {
      state.stepCursor = 0;
    }
    stopPlayback();
    el.playBtn.textContent = '⏸ Pause';
    el.playBtn.setAttribute('aria-pressed', 'true');
    state.timerId = window.setInterval(() => {
      if (state.stepCursor >= state.maxSteps) {
        stopPlayback();
        return;
      }
      state.stepCursor += 1;
      renderStepFrame();
    }, getPlaybackIntervalMs());
  };

  const makeEl = (tag, className, textContent) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (textContent !== undefined) node.textContent = String(textContent);
    return node;
  };

  const renderPresets = () => {
    const buttons = DOMAIN_PRESETS.map((preset) => {
      const btn = makeEl(
        'button',
        `preset-chip${preset.id === state.activePresetId ? ' is-active' : ''}`,
        preset.label,
      );
      btn.type = 'button';
      btn.title = preset.description;
      btn.addEventListener('click', () => {
        state.activePresetId = preset.id;
        el.textInput.value = preset.text;
        el.patternInput.value = preset.pattern;
        renderPresets();
        runMatch(true);
      });
      return btn;
    });
    el.presetStrip.replaceChildren(...buttons);
  };

  const getCurrentKmpStep = () => {
    if (!state.kmp || state.stepCursor === 0 || state.kmp.steps.length === 0) return null;
    const idx = Math.min(state.stepCursor, state.kmp.steps.length) - 1;
    return state.kmp.steps[idx];
  };

  const getCurrentZStep = () => {
    if (!state.z || state.stepCursor === 0 || state.z.steps.length === 0) return null;
    const idx = Math.min(state.stepCursor, state.z.steps.length) - 1;
    return state.z.steps[idx];
  };

  const detectOverlaps = (matches, patternLen) => {
    let overlapCount = 0;
    for (let i = 1; i < matches.length; i += 1) {
      if (matches[i] < matches[i - 1] + patternLen) {
        overlapCount += 1;
      }
    }
    return overlapCount;
  };

  const renderMatchHighlights = (kmpStep) => {
    const { text, pattern, kmp } = state;
    const matches = kmp ? kmp.matches : [];
    const m = pattern.length;

    if (m === 0) {
      el.matchBadges.replaceChildren(makeEl('span', 'empty-pill', 'Enter a non-empty pattern'));
      el.textRibbon.replaceChildren(makeEl('span', 'empty-pill', 'Awaiting pattern input'));
      el.overlapNote.textContent = '';
      return;
    }

    if (matches.length === 0) {
      el.matchBadges.replaceChildren(makeEl('span', 'empty-pill no-match', 'No matches found'));
    } else {
      const badges = matches.map((pos, idx) => {
        const isSelected = state.selectedMatchIndex === idx;
        const isOverlapping =
          (idx > 0 && pos < matches[idx - 1] + m) ||
          (idx < matches.length - 1 && matches[idx + 1] < pos + m);
        const btn = makeEl(
          'button',
          `match-badge${isSelected ? ' is-selected' : ''}${isOverlapping ? ' is-overlap' : ''}`,
          `#${idx + 1} @ ${pos}..${pos + m - 1}`,
        );
        btn.type = 'button';
        btn.title = isOverlapping
          ? `Overlapping match starting at index ${pos}`
          : `Match starting at index ${pos}`;
        btn.addEventListener('click', () => {
          state.selectedMatchIndex = state.selectedMatchIndex === idx ? -1 : idx;
          renderMatchHighlights(getCurrentKmpStep());
          renderZPanel(getCurrentZStep());
        });
        return btn;
      });
      el.matchBadges.replaceChildren(...badges);
    }

    const overlaps = detectOverlaps(matches, m);
    el.overlapNote.textContent =
      overlaps > 0
        ? `${overlaps} overlapping transition${overlaps > 1 ? 's' : ''} highlighted on staggered lanes.`
        : matches.length > 0
          ? 'Click any match badge to isolate its span in both views.'
          : '';

    const visibleLen = Math.min(text.length, MAX_VISUAL_TEXT_CELLS);
    if (visibleLen === 0) {
      el.textRibbon.replaceChildren(makeEl('span', 'empty-pill', 'Empty text input'));
      return;
    }

    // Build greedy lane assignment so overlapping matches never hide each other
    const lanes = [];
    const laneEnd = [];
    for (let i = 0; i < matches.length; i += 1) {
      const start = matches[i];
      if (start >= visibleLen) break;
      let assigned = -1;
      for (let lane = 0; lane < laneEnd.length; lane += 1) {
        if (laneEnd[lane] <= start) {
          assigned = lane;
          break;
        }
      }
      if (assigned === -1) {
        assigned = laneEnd.length;
        laneEnd.push(0);
      }
      laneEnd[assigned] = start + m;
      lanes.push({ idx: i, start, end: start + m - 1, lane });
    }

    const covered = new Set();
    const matchStarts = new Set();
    for (const item of lanes) {
      matchStarts.add(item.start);
      for (let pos = item.start; pos <= Math.min(item.end, visibleLen - 1); pos += 1) {
        covered.add(pos);
      }
    }

    const selectedSpan =
      state.selectedMatchIndex >= 0 && state.selectedMatchIndex < matches.length
        ? {
            start: matches[state.selectedMatchIndex],
            end: matches[state.selectedMatchIndex] + m - 1,
          }
        : null;

    const grid = makeEl('div', 'ribbon-grid');
    grid.style.setProperty('--cols', String(visibleLen));

    const cellNodes = [];
    for (let idx = 0; idx < visibleLen; idx += 1) {
      const cell = makeEl('div', 'ribbon-cell');
      if (covered.has(idx)) cell.classList.add('is-matched');
      if (matchStarts.has(idx)) cell.classList.add('is-match-start');
      if (selectedSpan && idx >= selectedSpan.start && idx <= selectedSpan.end) {
        cell.classList.add('is-selected-span');
      }
      if (kmpStep && kmpStep.phase === 'scan' && kmpStep.textIndex === idx) {
        cell.classList.add(kmpStep.matched ? 'is-cursor-match' : 'is-cursor-mismatch');
      }

      cell.appendChild(makeEl('span', 'cell-idx', idx));
      cell.appendChild(makeEl('span', 'cell-char', formatToken(text[idx])));
      cellNodes.push(cell);
    }

    const row = makeEl('div', 'ribbon-row');
    row.replaceChildren(...cellNodes);
    grid.appendChild(row);

    const visibleLaneCount = Math.min(laneEnd.length, 4);
    for (let lane = 0; lane < visibleLaneCount; lane += 1) {
      const track = makeEl('div', 'overlap-lane');
      track.style.gridTemplateColumns = `repeat(${visibleLen}, var(--ribbon-cell-w))`;
      for (const item of lanes) {
        if (item.lane !== lane) continue;
        const endCol = Math.min(item.end, visibleLen - 1);
        const bar = makeEl(
          'div',
          `overlap-bar${state.selectedMatchIndex === item.idx ? ' is-selected' : ''}`,
          `#${item.idx + 1} @${item.start}`,
        );
        bar.style.gridColumn = `${item.start + 1} / ${endCol + 2}`;
        bar.title = `Match #${item.idx + 1}: [${item.start}..${item.end}]`;
        track.appendChild(bar);
      }
      grid.appendChild(track);
    }

    el.textRibbon.replaceChildren(grid);
  };

  const renderKmpPanel = (step) => {
    const { pattern, text, kmp } = state;
    if (!kmp || pattern.length === 0) {
      el.kmpCounter.textContent = '0 cmp';
      el.kmpPhaseBadge.textContent = 'Idle';
      el.kmpPointerReadout.textContent = 'Enter pattern to build LPS table';
      el.lpsTable.replaceChildren(makeEl('span', 'empty-pill', 'No pattern'));
      el.kmpAlignment.replaceChildren();
      el.kmpStepNote.textContent = 'Waiting for input.';
      return;
    }

    const showTotal = step ? step.comparisonsSoFar : state.stepCursor === 0 ? 0 : kmp.comparisons;
    el.kmpCounter.textContent = `${showTotal} / ${kmp.comparisons} cmp`;

    if (!step) {
      el.kmpPhaseBadge.textContent = state.stepCursor === 0 ? 'Ready' : 'Complete';
      el.kmpPhaseBadge.className = 'phase-pill';
      el.kmpPointerReadout.textContent = `m=${pattern.length} · n=${text.length} · LPS=${kmp.lpsComparisons} cmp · Scan=${kmp.scanComparisons} cmp`;
      el.kmpStepNote.textContent =
        state.stepCursor === 0
          ? 'Press Step Forward or Play to inspect LPS construction and text scanning.'
          : `Finished with ${kmp.matches.length} match${kmp.matches.length === 1 ? '' : 'es'} in ${kmp.comparisons} total comparisons.`;
    } else {
      el.kmpPhaseBadge.textContent = step.phase === 'lps' ? 'Phase 1 · LPS' : 'Phase 2 · Scan';
      el.kmpPhaseBadge.className = `phase-pill ${step.phase === 'lps' ? 'is-lps' : 'is-scan'}`;
      el.kmpPointerReadout.textContent =
        step.phase === 'lps'
          ? `i=${step.i} · len=${step.j} · action=${step.action}`
          : `text i=${step.textIndex} · pat j=${step.patternIndex} · shift=${step.textIndex - step.patternIndex}`;
      el.kmpStepNote.textContent = step.note;
    }

    const visM = Math.min(pattern.length, MAX_VISUAL_PATTERN_CELLS);
    const lpsGrid = makeEl('div', 'array-grid');
    for (let idx = 0; idx < visM; idx += 1) {
      const cell = makeEl('div', 'array-cell');
      const isComputed =
        !step ||
        state.stepCursor >= kmp.steps.length ||
        step.phase === 'scan' ||
        idx < step.i ||
        (idx === step.i && step.lpsValue !== null);

      if (step && step.phase === 'lps') {
        if (idx === step.i) {
          cell.classList.add(step.matched ? 'is-active-match' : 'is-active-mismatch');
        } else if (idx === step.compareIndex) {
          cell.classList.add('is-mirror-ref');
        } else if (idx === step.fallbackFrom) {
          cell.classList.add('is-fallback-ref');
        }
      } else if (step && step.phase === 'scan') {
        if (idx === step.patternIndex) {
          cell.classList.add(step.matched ? 'is-active-match' : 'is-active-mismatch');
        } else if (idx < step.patternIndex) {
          cell.classList.add('is-prefix-matched');
        } else if (idx === step.fallbackFrom) {
          cell.classList.add('is-fallback-ref');
        }
      }

      cell.appendChild(makeEl('span', 'cell-idx', idx));
      cell.appendChild(makeEl('span', 'cell-char', formatToken(pattern[idx])));
      cell.appendChild(makeEl('span', 'cell-val', isComputed ? kmp.lps[idx] : '·'));
      lpsGrid.appendChild(cell);
    }
    el.lpsTable.replaceChildren(lpsGrid);

    // KMP alignment view (only active during scan or completed state)
    const visText = Math.min(text.length, MAX_VISUAL_TEXT_CELLS);
    if (visText === 0 || pattern.length > text.length) {
      el.kmpAlignment.replaceChildren(
        makeEl(
          'span',
          'empty-pill',
          pattern.length > text.length
            ? 'Pattern longer than text — scan skipped (0 scan comparisons)'
            : 'Empty text',
        ),
      );
      return;
    }

    const alignShift =
      step && step.phase === 'scan'
        ? step.textIndex - step.patternIndex
        : kmp.matches.length > 0
          ? kmp.matches[0]
          : 0;
    const windowStart = Math.max(0, alignShift - 4);
    const windowEnd = Math.min(visText, Math.max(windowStart + Math.min(visM + 8, 28), alignShift + visM));
    const safeStart = Math.max(0, Math.min(windowStart, Math.max(0, windowEnd - 24)));

    const wrap = makeEl('div', 'alignment-wrap');
    const textRow = makeEl('div', 'align-row');
    const patRow = makeEl('div', 'align-row');

    textRow.appendChild(makeEl('span', 'align-label', 'T'));
    patRow.appendChild(makeEl('span', 'align-label', 'P'));

    for (let tIdx = safeStart; tIdx < windowEnd; tIdx += 1) {
      const tCell = makeEl('span', 'align-cell', formatToken(text[tIdx]));
      tCell.title = `T[${tIdx}]`;
      const pIdx = tIdx - alignShift;
      const pInRange = pIdx >= 0 && pIdx < pattern.length;
      const pCell = makeEl(
        'span',
        `align-cell${pInRange ? ' is-pattern-slot' : ' is-blank'}`,
        pInRange ? formatToken(pattern[pIdx]) : '',
      );
      if (pInRange) pCell.title = `P[${pIdx}]`;

      if (step && step.phase === 'scan' && tIdx === step.textIndex) {
        tCell.classList.add(step.matched ? 'is-active-match' : 'is-active-mismatch');
        pCell.classList.add(step.matched ? 'is-active-match' : 'is-active-mismatch');
      } else if (step && step.phase === 'scan' && pInRange && pIdx < step.patternIndex) {
        tCell.classList.add('is-prefix-matched');
        pCell.classList.add('is-prefix-matched');
      }

      textRow.appendChild(tCell);
      patRow.appendChild(pCell);
    }

    wrap.appendChild(textRow);
    wrap.appendChild(patRow);
    el.kmpAlignment.replaceChildren(wrap);
  };

  const renderZPanel = (step) => {
    const { z, pattern } = state;
    if (!z || pattern.length === 0) {
      el.zCounter.textContent = '0 cmp';
      el.zPhaseBadge.textContent = 'Idle';
      el.zPointerReadout.textContent = 'Enter pattern to build Z-array';
      el.zSentinelChip.textContent = 'Sentinel: —';
      el.zBoxOverlay.replaceChildren();
      el.zArrayTable.replaceChildren(makeEl('span', 'empty-pill', 'No pattern'));
      el.zBoxChips.replaceChildren();
      el.zStepNote.textContent = 'Waiting for input.';
      return;
    }

    el.zSentinelChip.textContent = `Sentinel: ${z.sentinelDisplay}`;
    const showCmp = step ? step.comparisonsSoFar : state.stepCursor === 0 ? 0 : z.comparisons;
    const showSkips = step ? step.reuseSkipsSoFar : state.stepCursor === 0 ? 0 : z.reuseSkips;
    el.zCounter.textContent = `${showCmp} / ${z.comparisons} cmp · ${showSkips} skips`;

    if (!step) {
      el.zPhaseBadge.textContent = state.stepCursor === 0 ? 'Ready' : 'Complete';
      el.zPhaseBadge.className = 'phase-pill is-z';
      el.zPointerReadout.textContent = `len=${z.combinedLength} · Z-boxes=${z.zBoxes.length} · reuse skips=${z.reuseSkips}`;
      el.zStepNote.textContent =
        state.stepCursor === 0
          ? 'Press Step Forward or Play to watch [L, R] Z-boxes expand and skip comparisons.'
          : `Finished with ${z.matches.length} match${z.matches.length === 1 ? '' : 'es'} in ${z.comparisons} comparisons (${z.reuseSkips} Z-box reuses).`;
    } else {
      const badgeLabel =
        step.phase === 'z-reuse'
          ? 'Z-Box Reuse'
          : step.phase === 'z-match-found'
            ? 'Match Hit'
            : 'Compare';
      el.zPhaseBadge.textContent = badgeLabel;
      el.zPhaseBadge.className = `phase-pill ${step.phase === 'z-reuse' ? 'is-reuse' : step.phase === 'z-match-found' ? 'is-scan' : 'is-z'}`;
      const mirrorTxt = step.mirror >= 0 ? ` · mirror=${step.mirror}` : '';
      el.zPointerReadout.textContent = `i=${step.i} · [L, R]=[${step.l}, ${step.r}]${mirrorTxt}`;
      el.zStepNote.textContent = step.note;
    }

    // Active box to highlight with a bracket
    let activeBox = null;
    if (state.selectedZBoxId >= 0) {
      activeBox = z.zBoxes.find((b) => b.id === state.selectedZBoxId) || null;
    } else if (step && step.r >= step.l && step.l >= 1) {
      activeBox = { l: step.l, r: step.r, length: step.r - step.l + 1, label: `[${step.l}, ${step.r}]` };
    } else if (state.stepCursor >= z.steps.length && z.zBoxes.length > 0) {
      activeBox = z.zBoxes[z.zBoxes.length - 1];
    }

    const visLen = z.combinedTokens.length;
    const offset = z.patternLength + 1;
    const selectedMatchPos =
      state.selectedMatchIndex >= 0 && state.selectedMatchIndex < z.matches.length
        ? offset + z.matches[state.selectedMatchIndex]
        : -1;

    // Bracket row aligned column-for-column with Z-array cells
    const bracketTrack = makeEl('div', 'zbox-bracket-track');
    bracketTrack.style.gridTemplateColumns = `repeat(${visLen}, var(--z-cell-w))`;

    if (activeBox && activeBox.l < visLen) {
      const clampedR = Math.min(activeBox.r, visLen - 1);
      const span = makeEl(
        'div',
        `zbox-bracket${activeBox.r >= visLen ? ' is-clipped' : ''}`,
        `Z-box [${activeBox.l}, ${activeBox.r}] · len=${activeBox.length}`,
      );
      span.style.gridColumn = `${activeBox.l + 1} / ${clampedR + 2}`;
      span.title = `Active Z-box [L=${activeBox.l}, R=${activeBox.r}] matching prefix [0..${activeBox.length - 1}]`;
      bracketTrack.appendChild(span);
    }
    el.zBoxOverlay.replaceChildren(bracketTrack);

    const zGrid = makeEl('div', 'array-grid z-grid');
    zGrid.style.gridTemplateColumns = `repeat(${visLen}, var(--z-cell-w))`;

    for (let idx = 0; idx < visLen; idx += 1) {
      const cell = makeEl('div', 'array-cell z-cell');
      if (idx < z.patternLength) cell.classList.add('is-pattern-zone');
      else if (idx === z.sentinelIndex) cell.classList.add('is-sentinel-zone');
      else cell.classList.add('is-text-zone');

      if (activeBox && idx >= activeBox.l && idx <= activeBox.r) {
        cell.classList.add('is-in-zbox');
        if (idx === activeBox.l) cell.classList.add('is-zbox-left');
        if (idx === activeBox.r) cell.classList.add('is-zbox-right');
      }

      const isMatchCell = idx >= offset && z.zArray[idx] === z.patternLength;
      if (isMatchCell) cell.classList.add('is-z-match-val');
      if (idx === selectedMatchPos) cell.classList.add('is-selected-span');

      if (step) {
        if (step.phase === 'z-reuse' && idx === step.mirror) {
          cell.classList.add('is-mirror-ref');
        }
        if (step.phase === 'z-reuse' && idx === step.i) {
          cell.classList.add('is-reuse-target');
        }
        if (step.phase === 'z-compare' && (idx === step.prefixIndex || idx === step.seqIndex)) {
          cell.classList.add(step.matched ? 'is-active-match' : 'is-active-mismatch');
        }
        if (step.phase === 'z-match-found' && idx === step.i) {
          cell.classList.add('is-active-match');
        }
      }

      const isRevealed =
        !step ||
        state.stepCursor >= z.steps.length ||
        idx < step.i ||
        (idx === step.i && step.zValue !== null);
      const displayVal =
        idx === 0
          ? 0
          : step && idx === step.i && step.zValue !== null && state.stepCursor < z.steps.length
            ? step.zValue
            : isRevealed
              ? z.zArray[idx]
              : '·';

      cell.appendChild(makeEl('span', 'cell-idx', idx));
      cell.appendChild(makeEl('span', 'cell-char', z.combinedTokens[idx]));
      cell.appendChild(makeEl('span', 'cell-val', displayVal));
      zGrid.appendChild(cell);
    }

    el.zArrayTable.replaceChildren(zGrid);

    // Interactive Z-box history chips
    if (z.zBoxes.length === 0) {
      el.zBoxChips.replaceChildren(makeEl('span', 'empty-pill', 'No non-empty Z-boxes formed'));
    } else {
      const chips = z.zBoxes.slice(0, 18).map((box) => {
        const chip = makeEl(
          'button',
          `zbox-chip${state.selectedZBoxId === box.id ? ' is-active' : ''}`,
          `[${box.l}, ${box.r}] (${box.length})${box.reused ? ' ↻' : ''}`,
        );
        chip.type = 'button';
        chip.title = `Inspect Z-box originating at i=${box.origin} (length ${box.length})`;
        chip.addEventListener('click', () => {
          state.selectedZBoxId = state.selectedZBoxId === box.id ? -1 : box.id;
          renderZPanel(getCurrentZStep());
        });
        return chip;
      });
      if (z.zBoxes.length > 18) {
        chips.push(makeEl('span', 'empty-pill', `+${z.zBoxes.length - 18} more`));
      }
      el.zBoxChips.replaceChildren(...chips);
    }
  };

  const renderComplexityBars = () => {
    const kmpC = state.kmp ? state.kmp.comparisons : 0;
    const zC = state.z ? state.z.comparisons : 0;
    const naiveC = state.naive.comparisons;
    const maxVal = Math.max(1, kmpC, zC, naiveC);

    el.barKmp.style.width = `${Math.round((kmpC / maxVal) * 100)}%`;
    el.barZ.style.width = `${Math.round((zC / maxVal) * 100)}%`;
    el.barNaive.style.width = `${Math.round((naiveC / maxVal) * 100)}%`;

    el.barKmpVal.textContent = `${kmpC} cmp`;
    el.barZVal.textContent = `${zC} cmp`;
    el.barNaiveVal.textContent = state.naive.estimated ? `~${naiveC.toLocaleString()} max` : `${naiveC} cmp`;
  };

  const renderStepFrame = () => {
    el.stepSlider.value = String(state.stepCursor);
    el.stepReadout.textContent = `Step ${state.stepCursor} / ${state.maxSteps}`;
    el.prevBtn.disabled = state.stepCursor <= 0;
    el.resetBtn.disabled = state.stepCursor <= 0;
    el.nextBtn.disabled = state.stepCursor >= state.maxSteps;
    el.endBtn.disabled = state.stepCursor >= state.maxSteps;
    el.playBtn.disabled = state.maxSteps === 0;

    const kmpStep = getCurrentKmpStep();
    const zStep = getCurrentZStep();
    renderMatchHighlights(kmpStep);
    renderKmpPanel(kmpStep);
    renderZPanel(zStep);
  };

  const renderSummary = () => {
    const { kmp, z, naive, parityOk, text, pattern } = state;
    const matchCount = kmp ? kmp.matches.length : 0;

    el.metricMatches.textContent = String(matchCount);
    el.metricParity.textContent =
      pattern.length === 0
        ? 'Awaiting pattern'
        : parityOk
          ? '✓ KMP ≡ Z exact parity'
          : '✗ Parity mismatch!';
    el.metricParity.className = `kpi-sub${parityOk ? ' is-ok' : ' is-err'}`;

    el.metricKmpComparisons.textContent = String(kmp ? kmp.comparisons : 0);
    el.metricKmpBreakdown.textContent = kmp
      ? `LPS ${kmp.lpsComparisons} + Scan ${kmp.scanComparisons}`
      : '—';

    el.metricZComparisons.textContent = String(z ? z.comparisons : 0);
    el.metricZBreakdown.textContent = z
      ? `${z.zBoxes.length} Z-boxes · ${z.reuseSkips} reuse skips`
      : '—';

    el.metricNaiveComparisons.textContent = naive.estimated
      ? `~${naive.comparisons.toLocaleString()}`
      : String(naive.comparisons);

    if (naive.comparisons > 0 && kmp && z) {
      const bestLinear = Math.min(kmp.comparisons, z.comparisons);
      const savedPct = Math.round(((naive.comparisons - bestLinear) / naive.comparisons) * 100);
      el.metricSavings.textContent =
        savedPct > 0
          ? `${savedPct}% fewer than naive`
          : savedPct === 0
            ? 'Equal on short input'
            : `${Math.abs(savedPct)}% overhead (small n)`;
    } else {
      el.metricSavings.textContent = 'O(n + m) guarantee';
    }

    const notices = [];
    if (text.length > MAX_VISUAL_TEXT_CELLS) {
      notices.push(`Text ribbon shows first ${MAX_VISUAL_TEXT_CELLS} of ${text.length} code units.`);
    }
    if (pattern.length > MAX_VISUAL_PATTERN_CELLS) {
      notices.push(`LPS grid shows first ${MAX_VISUAL_PATTERN_CELLS} of ${pattern.length} cells.`);
    }
    if (z && z.combinedLength > MAX_VISUAL_COMBINED_CELLS) {
      notices.push(`Z-array grid shows first ${MAX_VISUAL_COMBINED_CELLS} of ${z.combinedLength} cells.`);
    }
    if ((kmp && kmp.stepsTruncated) || (z && z.stepsTruncated)) {
      notices.push(`Step trace capped at ${DEFAULT_MAX_TRACE_STEPS} frames; counters & matches remain exact.`);
    }

    el.truncationNotice.hidden = notices.length === 0;
    el.truncationNotice.textContent = notices.join(' ');

    if (pattern.length === 0) {
      el.statusBanner.textContent = 'Enter a pattern to run both linear-time O(n + m) matchers side by side.';
      el.statusBanner.className = 'status-banner';
    } else if (!parityOk) {
      el.statusBanner.textContent = 'Parity error detected between KMP and Z-Algorithm outputs.';
      el.statusBanner.className = 'status-banner is-error';
    } else {
      const preview = kmp.matches.length > 0 ? `[${kmp.matches.slice(0, 12).join(', ')}${kmp.matches.length > 12 ? ', …' : ''}]` : '[]';
      el.statusBanner.textContent = `O(n + m) Verified · n=${text.length}, m=${pattern.length} · Matches: ${preview}`;
      el.statusBanner.className = 'status-banner is-ok';
    }

    renderComplexityBars();
  };

  const runMatch = (startAtEnd = false) => {
    stopPlayback();
    const text = el.textInput.value;
    const pattern = el.patternInput.value;
    state.text = text;
    state.pattern = pattern;
    state.selectedMatchIndex = -1;
    state.selectedZBoxId = -1;

    state.kmp = matcher.traceKmp(text, pattern, DEFAULT_MAX_TRACE_STEPS);
    state.z = matcher.traceZ(text, pattern, DEFAULT_MAX_TRACE_STEPS);
    state.naive = computeNaiveComparisonStats(text, pattern);

    state.parityOk =
      state.kmp.matches.length === state.z.matches.length &&
      state.kmp.matches.every((val, idx) => val === state.z.matches[idx]);

    state.maxSteps = Math.max(state.kmp.steps.length, state.z.steps.length);
    el.stepSlider.max = String(state.maxSteps);
    state.stepCursor = startAtEnd ? state.maxSteps : 0;

    renderSummary();
    renderStepFrame();
  };

  const wireEvents = () => {
    el.runBtn.addEventListener('click', () => runMatch(false));
    el.swapCaseBtn.addEventListener('click', () => {
      stopPlayback();
      el.textInput.value = '';
      el.patternInput.value = '';
      state.activePresetId = '';
      renderPresets();
      runMatch(false);
      el.textInput.focus();
    });

    const handleCustomInput = () => {
      if (state.activePresetId) {
        const matchPreset = DOMAIN_PRESETS.find((p) => p.id === state.activePresetId);
        if (!matchPreset || matchPreset.text !== el.textInput.value || matchPreset.pattern !== el.patternInput.value) {
          state.activePresetId = '';
          renderPresets();
        }
      }
      runMatch(false);
    };

    el.textInput.addEventListener('input', handleCustomInput);
    el.patternInput.addEventListener('input', handleCustomInput);

    el.resetBtn.addEventListener('click', () => {
      stopPlayback();
      state.stepCursor = 0;
      renderStepFrame();
    });

    el.prevBtn.addEventListener('click', () => {
      stopPlayback();
      if (state.stepCursor > 0) {
        state.stepCursor -= 1;
        renderStepFrame();
      }
    });

    el.nextBtn.addEventListener('click', () => {
      stopPlayback();
      if (state.stepCursor < state.maxSteps) {
        state.stepCursor += 1;
        renderStepFrame();
      }
    });

    el.endBtn.addEventListener('click', () => {
      stopPlayback();
      state.stepCursor = state.maxSteps;
      renderStepFrame();
    });

    el.playBtn.addEventListener('click', () => {
      if (state.timerId !== null) {
        stopPlayback();
      } else {
        startPlayback();
      }
    });

    el.speedSelect.addEventListener('change', () => {
      if (state.timerId !== null) {
        startPlayback();
      }
    });

    el.stepSlider.addEventListener('input', () => {
      stopPlayback();
      state.stepCursor = Number(el.stepSlider.value) || 0;
      renderStepFrame();
    });

    window.addEventListener('keydown', (event) => {
      const target = event.target;
      const isEditing =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement;
      if (isEditing) return;

      if (event.code === 'Space') {
        event.preventDefault();
        if (state.timerId !== null) stopPlayback();
        else startPlayback();
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        stopPlayback();
        if (state.stepCursor < state.maxSteps) {
          state.stepCursor += 1;
          renderStepFrame();
        }
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        stopPlayback();
        if (state.stepCursor > 0) {
          state.stepCursor -= 1;
          renderStepFrame();
        }
      } else if (event.key === 'Home') {
        event.preventDefault();
        stopPlayback();
        state.stepCursor = 0;
        renderStepFrame();
      } else if (event.key === 'End') {
        event.preventDefault();
        stopPlayback();
        state.stepCursor = state.maxSteps;
        renderStepFrame();
      }
    });
  };

  // Initialize with default Nonprofit Impact overlapping grant preset
  const initialPreset = DOMAIN_PRESETS[0];
  el.textInput.value = initialPreset.text;
  el.patternInput.value = initialPreset.pattern;
  renderPresets();
  wireEvents();
  runMatch(true);
}

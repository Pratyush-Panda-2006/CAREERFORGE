/**
 * Aetheria Studio — Linear-Time Pattern Matcher (KMP & Z-Algorithm)
 * Isolated module with zero shared-file dependencies.
 *
 * Exports:
 *  - AgencyStudioLinearMatcher (computeLps, searchKmp, computeZArray, searchZ, traceKmp, traceZ, compareAlgorithms)
 *  - buildHighlightSegments
 *  - computeNaiveComparisons
 *  - DOMAIN_PRESETS
 *  - initLinearMatcherStudio
 */

const DEFAULT_MAX_TRACE_STEPS = 400;
const MAX_NAIVE_WORK = 250_000;
const MAX_VISUAL_CELLS = 96;
const MAX_HIGHLIGHT_LENGTH = 2_400;
const MAX_MATCH_BADGES = 120;
const Z_SENTINEL_SYMBOL = Symbol('agency-studio-z-sentinel');
const DISPLAY_SENTINEL_CANDIDATES = ['$', '§', '◈', '◊', '∆'];

export const DOMAIN_PRESETS = Object.freeze([
  {
    id: 'copy-overlap',
    label: 'Overlapping Copy',
    description: 'Interlocking ABA motifs showing KMP fallback reuse and Z-box mirroring.',
    text: 'ABABAABABA',
    pattern: 'ABA',
  },
  {
    id: 'naive-stress',
    label: 'O(n+m) vs O(n·m)',
    description: 'Worst-case repetitive prefix triggers quadratic backtracking in naive search.',
    text: `${'A'.repeat(34)}B`,
    pattern: `${'A'.repeat(6)}B`,
  },
  {
    id: 'zbox-reuse',
    label: 'Z-Box Reuse Chain',
    description: 'Classic example where interior Z-box positions copy Z[i-L] with zero comparisons.',
    text: 'aabxaabxcaabxaabxay',
    pattern: 'aabxaabx',
  },
  {
    id: 'brand-tokens',
    label: 'Brand Token Audit',
    description: 'Locate recurring design tokens across a component telemetry string.',
    text: 'hero-glow::cta-glow::mesh-glow-fx::glow',
    pattern: 'glow',
  },
  {
    id: 'dollar-safe',
    label: 'Literal $ Safety',
    description: 'Inputs containing "$" prove collision-free sentinel selection in Z-Algorithm.',
    text: '$100+$100=$200::$100',
    pattern: '$100',
  },
  {
    id: 'no-match',
    label: 'No-Match Control',
    description: 'Near-miss prefixes compare KMP fallback skips against Z-box exhaustion.',
    text: 'ababac-ababac-ababad',
    pattern: 'ababaX',
  },
]);

function normalizeMaxSteps(maxSteps) {
  if (Number.isFinite(maxSteps) && maxSteps >= 0) {
    return Math.floor(maxSteps);
  }
  return DEFAULT_MAX_TRACE_STEPS;
}

function pickSentinel(pattern, text) {
  if (!pattern.includes('\u0000') && !text.includes('\u0000')) {
    return '\u0000';
  }
  for (let code = 1; code <= 0xffff; code += 1) {
    if (code >= 0xd800 && code <= 0xdfff) continue;
    const ch = String.fromCharCode(code);
    if (!pattern.includes(ch) && !text.includes(ch)) {
      return ch;
    }
  }
  return Z_SENTINEL_SYMBOL;
}

function pickDisplaySentinel(pattern, text) {
  for (const candidate of DISPLAY_SENTINEL_CANDIDATES) {
    if (!pattern.includes(candidate) && !text.includes(candidate)) {
      return candidate;
    }
  }
  return '⊗';
}

function buildCombinedSequence(pattern, text) {
  const sentinel = pickSentinel(pattern, text);
  if (typeof sentinel === 'symbol') {
    const seq = new Array(pattern.length + 1 + text.length);
    for (let i = 0; i < pattern.length; i += 1) seq[i] = pattern[i];
    seq[pattern.length] = sentinel;
    for (let i = 0; i < text.length; i += 1) seq[pattern.length + 1 + i] = text[i];
    return { combined: seq, sentinel };
  }
  return {
    combined: `${pattern}${sentinel}${text}`,
    sentinel,
  };
}

function formatVisibleChar(ch) {
  if (ch === ' ') return '·';
  if (ch === '\n') return '↵';
  if (ch === '\r') return '␍';
  if (ch === '\t') return '⇥';
  if (ch === '\u0000') return '\\0';
  return String(ch);
}

function computeWindowRange(totalLen, maxVisible, focusIdx) {
  if (totalLen <= maxVisible) {
    return { start: 0, end: totalLen };
  }
  const safeFocus = Math.max(0, Math.min(totalLen - 1, focusIdx));
  const half = Math.floor(maxVisible / 2);
  let start = Math.max(0, safeFocus - half);
  let end = start + maxVisible;
  if (end > totalLen) {
    end = totalLen;
    start = end - maxVisible;
  }
  return { start, end };
}

function arraysEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function countOverlaps(matches, patternLength) {
  if (patternLength <= 0 || matches.length < 2) return 0;
  let overlaps = 0;
  for (let i = 1; i < matches.length; i += 1) {
    if (matches[i] < matches[i - 1] + patternLength) {
      overlaps += 1;
    }
  }
  return overlaps;
}

export function computeNaiveComparisons(text, pattern, maxWork = MAX_NAIVE_WORK) {
  if (typeof text !== 'string' || typeof pattern !== 'string' || pattern.length === 0) {
    return { comparisons: 0, matches: [], capped: false };
  }
  if (pattern.length > text.length) {
    return { comparisons: 0, matches: [], capped: false };
  }
  const workLimit = Number.isFinite(maxWork) && maxWork >= 0 ? Math.floor(maxWork) : MAX_NAIVE_WORK;
  const matches = [];
  let comparisons = 0;
  const lastStart = text.length - pattern.length;

  for (let i = 0; i <= lastStart; i += 1) {
    let j = 0;
    while (j < pattern.length) {
      if (comparisons >= workLimit) {
        return { comparisons, matches: [], capped: true };
      }
      comparisons += 1;
      if (text[i + j] !== pattern[j]) {
        break;
      }
      j += 1;
    }
    if (j === pattern.length) {
      matches.push(i);
    }
  }

  return { comparisons, matches, capped: false };
}

/**
 * Splits `text` into contiguous non-overlapping segments tagged with match and overlap state.
 */
export function buildHighlightSegments(text, patternLength, matches) {
  if (typeof text !== 'string' || text.length === 0) {
    return [];
  }
  if (!Number.isInteger(patternLength) || patternLength <= 0 || !Array.isArray(matches) || matches.length === 0) {
    return [{
      start: 0,
      end: text.length,
      text,
      isMatch: false,
      isOverlap: false,
      matchStarts: [],
    }];
  }

  const events = new Map();
  const seenStarts = new Set();
  for (const rawStart of matches) {
    if (!Number.isInteger(rawStart) || rawStart < 0 || rawStart >= text.length || seenStarts.has(rawStart)) {
      continue;
    }
    seenStarts.add(rawStart);
    const end = Math.min(text.length, rawStart + patternLength);
    if (!events.has(rawStart)) events.set(rawStart, { add: [], remove: [] });
    if (!events.has(end)) events.set(end, { add: [], remove: [] });
    events.get(rawStart).add.push(rawStart);
    events.get(end).remove.push(rawStart);
  }

  if (events.size === 0) {
    return [{
      start: 0,
      end: text.length,
      text,
      isMatch: false,
      isOverlap: false,
      matchStarts: [],
    }];
  }

  const boundaries = [...events.keys()].sort((a, b) => a - b);
  const segments = [];
  const active = new Set();
  let cursor = 0;

  for (const pos of boundaries) {
    if (pos > cursor) {
      const matchStarts = active.size > 0 ? [...active].sort((a, b) => a - b) : [];
      segments.push({
        start: cursor,
        end: pos,
        text: text.slice(cursor, pos),
        isMatch: active.size > 0,
        isOverlap: active.size > 1,
        matchStarts,
      });
    }
    const bucket = events.get(pos);
    for (const s of bucket.remove) active.delete(s);
    for (const s of bucket.add) active.add(s);
    cursor = pos;
  }

  if (cursor < text.length) {
    segments.push({
      start: cursor,
      end: text.length,
      text: text.slice(cursor),
      isMatch: false,
      isOverlap: false,
      matchStarts: [],
    });
  }

  return segments;
}

export class AgencyStudioLinearMatcher {
  _computeLpsInternal(pattern, recordSteps = false, maxSteps = DEFAULT_MAX_TRACE_STEPS) {
    const m = pattern.length;
    const lps = new Array(m).fill(0);
    const steps = [];
    const stepCap = normalizeMaxSteps(maxSteps);
    let comparisons = 0;
    let truncated = false;
    let len = 0;
    let i = 1;

    while (i < m) {
      comparisons += 1;
      if (pattern[i] === pattern[len]) {
        const prevLen = len;
        len += 1;
        lps[i] = len;
        if (recordSteps) {
          if (steps.length < stepCap) {
            steps.push({
              phase: 'lps',
              i,
              j: prevLen,
              patternChar: pattern[i],
              prefixChar: pattern[prevLen],
              matched: true,
              action: 'lps-match',
              lpsValue: len,
              lpsNext: len,
              lpsSourceIdx: null,
              comparisonsSoFar: comparisons,
            });
          } else {
            truncated = true;
          }
        }
        i += 1;
      } else if (len !== 0) {
        const nextLen = lps[len - 1];
        if (recordSteps) {
          if (steps.length < stepCap) {
            steps.push({
              phase: 'lps',
              i,
              j: len,
              patternChar: pattern[i],
              prefixChar: pattern[len],
              matched: false,
              action: 'lps-fallback',
              lpsNext: nextLen,
              lpsSourceIdx: len - 1,
              comparisonsSoFar: comparisons,
            });
          } else {
            truncated = true;
          }
        }
        len = nextLen;
      } else {
        lps[i] = 0;
        if (recordSteps) {
          if (steps.length < stepCap) {
            steps.push({
              phase: 'lps',
              i,
              j: 0,
              patternChar: pattern[i],
              prefixChar: pattern[0],
              matched: false,
              action: 'lps-zero',
              lpsValue: 0,
              lpsNext: 0,
              lpsSourceIdx: null,
              comparisonsSoFar: comparisons,
            });
          } else {
            truncated = true;
          }
        }
        i += 1;
      }
    }

    return { lps, comparisons, steps, truncated };
  }

  _computeZInternal(seq, recordSteps = false, maxSteps = DEFAULT_MAX_TRACE_STEPS, matchLen = -1, offset = -1) {
    const n = seq.length;
    const z = new Array(n).fill(0);
    const boxes = [];
    const steps = [];
    const stepCap = normalizeMaxSteps(maxSteps);
    let comparisons = 0;
    let truncated = false;
    let l = 0;
    let r = 0;

    for (let i = 1; i < n; i += 1) {
      let action = 'fresh';
      let reusedFrom = null;
      let comparedCount = 0;
      let lastCompareIdx = null;
      let lastMismatch = false;
      const boxBeforeL = l;
      const boxBeforeR = r;
      let canExtend = true;

      if (i <= r) {
        reusedFrom = i - l;
        const remaining = r - i + 1;
        if (z[reusedFrom] < remaining) {
          z[i] = z[reusedFrom];
          action = 'reuse';
          canExtend = false;
        } else {
          z[i] = remaining;
          action = 'extend';
        }
      }

      if (canExtend) {
        while (i + z[i] < n) {
          comparisons += 1;
          comparedCount += 1;
          lastCompareIdx = i + z[i];
          if (seq[z[i]] === seq[i + z[i]]) {
            z[i] += 1;
          } else {
            lastMismatch = true;
            break;
          }
        }
      }

      let updatedBox = false;
      if (z[i] > 0 && i + z[i] - 1 > r) {
        l = i;
        r = i + z[i] - 1;
        updatedBox = true;
        if (recordSteps) {
          boxes.push({ id: boxes.length + 1, l, r, length: z[i], sourceIndex: i });
        }
      }

      if (recordSteps) {
        if (steps.length < stepCap) {
          const isMatch = matchLen > 0 && offset >= 0 && i >= offset && z[i] === matchLen;
          steps.push({
            i,
            zValue: z[i],
            l,
            r,
            boxBeforeL,
            boxBeforeR,
            updatedBox,
            action,
            reusedFrom,
            comparedCount,
            lastCompareIdx,
            lastMismatch,
            matchStart: isMatch ? i - offset : null,
            comparisonsSoFar: comparisons,
          });
        } else {
          truncated = true;
        }
      }
    }

    return { z, comparisons, boxes, steps, truncated };
  }

  /**
   * Computes the Longest Proper Prefix-Suffix (LPS) table in O(m).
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
   * Runs Knuth-Morris-Pratt exact pattern search in O(n + m).
   * @param {string} text
   * @param {string} pattern
   * @returns {{ matches: number[], lps: number[], comparisons: number }}
   */
  searchKmp(text, pattern) {
    if (typeof text !== 'string' || typeof pattern !== 'string' || pattern.length === 0) {
      return { matches: [], lps: [], comparisons: 0 };
    }
    const lps = this.computeLps(pattern);
    const matches = [];
    let i = 0;
    let j = 0;
    let comparisons = 0;

    while (i < text.length) {
      comparisons += 1;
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

    return { matches, lps, comparisons };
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
   * Runs Z-Algorithm exact pattern search over `pattern + sentinel + text` in O(n + m).
   * @param {string} text
   * @param {string} pattern
   * @returns {{ matches: number[], zArray: number[], comparisons: number }}
   */
  searchZ(text, pattern) {
    if (typeof text !== 'string' || typeof pattern !== 'string' || pattern.length === 0) {
      return { matches: [], zArray: [], comparisons: 0 };
    }
    const { combined } = buildCombinedSequence(pattern, text);
    const { z, comparisons } = this._computeZInternal(combined, false);
    const matches = [];
    const offset = pattern.length + 1;
    for (let i = offset; i < combined.length; i += 1) {
      if (z[i] === pattern.length) {
        matches.push(i - offset);
      }
    }
    return { matches, zArray: z, comparisons };
  }

  /**
   * Runs KMP with a step-by-step preprocessing + search trace capped at `maxSteps`.
   * @param {string} text
   * @param {string} pattern
   * @param {number} [maxSteps]
   */
  traceKmp(text, pattern, maxSteps = DEFAULT_MAX_TRACE_STEPS) {
    if (typeof text !== 'string' || typeof pattern !== 'string' || pattern.length === 0) {
      return {
        matches: [],
        lps: [],
        lpsComparisons: 0,
        searchComparisons: 0,
        comparisons: 0,
        steps: [],
        truncated: false,
      };
    }

    const stepCap = normalizeMaxSteps(maxSteps);
    const lpsResult = this._computeLpsInternal(pattern, true, stepCap);
    const { lps, steps } = lpsResult;
    const lpsComparisons = lpsResult.comparisons;
    let truncated = lpsResult.truncated;

    const matches = [];
    let i = 0;
    let j = 0;
    let searchComparisons = 0;

    while (i < text.length) {
      searchComparisons += 1;
      const textIdx = i;
      const patIdx = j;
      const textChar = text[i];
      const patternChar = pattern[j];

      if (textChar === patternChar) {
        i += 1;
        j += 1;
        let action = 'match';
        let matchStart = null;
        let lpsSourceIdx = null;
        let lpsNext = j;

        if (j === pattern.length) {
          matchStart = i - j;
          matches.push(matchStart);
          lpsSourceIdx = j - 1;
          lpsNext = lps[j - 1];
          action = 'complete-match';
          j = lpsNext;
        }

        if (steps.length < stepCap) {
          steps.push({
            phase: 'search',
            i: textIdx,
            j: patIdx,
            alignmentStart: textIdx - patIdx,
            textChar,
            patternChar,
            matched: true,
            action,
            matchStart,
            lpsSourceIdx,
            lpsNext,
            comparisonsSoFar: searchComparisons,
            matchesFoundSoFar: matches.length,
          });
        } else {
          truncated = true;
        }
      } else if (j !== 0) {
        const lpsSourceIdx = j - 1;
        const lpsNext = lps[lpsSourceIdx];
        if (steps.length < stepCap) {
          steps.push({
            phase: 'search',
            i: textIdx,
            j: patIdx,
            alignmentStart: textIdx - patIdx,
            textChar,
            patternChar,
            matched: false,
            action: 'fallback',
            matchStart: null,
            lpsSourceIdx,
            lpsNext,
            comparisonsSoFar: searchComparisons,
            matchesFoundSoFar: matches.length,
          });
        } else {
          truncated = true;
        }
        j = lpsNext;
      } else {
        if (steps.length < stepCap) {
          steps.push({
            phase: 'search',
            i: textIdx,
            j: 0,
            alignmentStart: textIdx,
            textChar,
            patternChar,
            matched: false,
            action: 'advance',
            matchStart: null,
            lpsSourceIdx: null,
            lpsNext: 0,
            comparisonsSoFar: searchComparisons,
            matchesFoundSoFar: matches.length,
          });
        } else {
          truncated = true;
        }
        i += 1;
      }
    }

    return {
      matches,
      lps,
      lpsComparisons,
      searchComparisons,
      comparisons: searchComparisons,
      steps,
      truncated,
    };
  }

  /**
   * Runs Z-Algorithm with per-index Z-box step tracing capped at `maxSteps`.
   * @param {string} text
   * @param {string} pattern
   * @param {number} [maxSteps]
   */
  traceZ(text, pattern, maxSteps = DEFAULT_MAX_TRACE_STEPS) {
    if (typeof text !== 'string' || typeof pattern !== 'string' || pattern.length === 0) {
      return {
        matches: [],
        zArray: [],
        boxes: [],
        combinedLabels: [],
        sentinelIndex: -1,
        sentinelDisplay: '$',
        comparisons: 0,
        steps: [],
        truncated: false,
      };
    }

    const stepCap = normalizeMaxSteps(maxSteps);
    const { combined } = buildCombinedSequence(pattern, text);
    const sentinelIndex = pattern.length;
    const sentinelDisplay = pickDisplaySentinel(pattern, text);
    const offset = pattern.length + 1;
    const { z, comparisons, boxes, steps, truncated } = this._computeZInternal(
      combined,
      true,
      stepCap,
      pattern.length,
      offset,
    );

    const matches = [];
    for (let i = offset; i < combined.length; i += 1) {
      if (z[i] === pattern.length) {
        matches.push(i - offset);
      }
    }

    const combinedLabels = new Array(combined.length);
    for (let i = 0; i < combined.length; i += 1) {
      combinedLabels[i] = i === sentinelIndex ? sentinelDisplay : formatVisibleChar(combined[i]);
    }

    return {
      matches,
      zArray: z,
      boxes,
      combinedLabels,
      sentinelIndex,
      sentinelDisplay,
      comparisons,
      steps,
      truncated,
    };
  }

  /**
   * Runs both KMP and Z-Algorithm plus a capped naive baseline and verifies match parity.
   * @param {string} text
   * @param {string} pattern
   */
  compareAlgorithms(text, pattern) {
    const kmp = this.searchKmp(text, pattern);
    const z = this.searchZ(text, pattern);
    const naive = computeNaiveComparisons(text, pattern);
    const parity = arraysEqual(kmp.matches, z.matches);
    const patternLen = typeof pattern === 'string' ? pattern.length : 0;
    return {
      text: typeof text === 'string' ? text : '',
      pattern: typeof pattern === 'string' ? pattern : '',
      matches: kmp.matches,
      parity,
      overlapCount: countOverlaps(kmp.matches, patternLen),
      kmp,
      z,
      naive,
    };
  }
}

/* =========================== Safe DOM Visualizer =========================== */

function createEl(tag, className, textContent) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (textContent !== undefined) el.textContent = textContent;
  return el;
}

function getSpeedIntervalMs(speed) {
  if (speed === '4x') return 140;
  if (speed === '2x') return 280;
  if (speed === '0.5x') return 900;
  return 520;
}

function describeKmpStep(step, patternLen) {
  if (!step) {
    return { badge: 'READY', tone: 'neutral', text: 'Enter text and pattern to inspect KMP comparisons.' };
  }
  if (step.phase === 'lps') {
    if (step.action === 'lps-match') {
      return {
        badge: 'LPS MATCH',
        tone: 'emerald',
        text: `Build LPS: P[${step.i}] ('${formatVisibleChar(step.patternChar)}') == P[${step.j}] ('${formatVisibleChar(step.prefixChar)}') → lps[${step.i}] = ${step.lpsValue}.`,
      };
    }
    if (step.action === 'lps-fallback') {
      return {
        badge: 'LPS FALLBACK',
        tone: 'amber',
        text: `Build LPS: P[${step.i}] ('${formatVisibleChar(step.patternChar)}') != P[${step.j}] ('${formatVisibleChar(step.prefixChar)}') → jump len to lps[${step.lpsSourceIdx}] = ${step.lpsNext}.`,
      };
    }
    return {
      badge: 'LPS ZERO',
      tone: 'rose',
      text: `Build LPS: P[${step.i}] ('${formatVisibleChar(step.patternChar)}') != P[0] ('${formatVisibleChar(step.prefixChar)}') → lps[${step.i}] = 0.`,
    };
  }

  if (step.action === 'complete-match') {
    return {
      badge: `MATCH @${step.matchStart}`,
      tone: 'purple',
      text: `Scan: T[${step.i}] == P[${step.j}] completes match at index ${step.matchStart} (len ${patternLen}). Fallback j → lps[${step.lpsSourceIdx}] = ${step.lpsNext}.`,
    };
  }
  if (step.action === 'match') {
    return {
      badge: 'MATCH CHAR',
      tone: 'emerald',
      text: `Scan: T[${step.i}] ('${formatVisibleChar(step.textChar)}') == P[${step.j}] ('${formatVisibleChar(step.patternChar)}') → advance to i = ${step.i + 1}, j = ${step.j + 1}.`,
    };
  }
  if (step.action === 'fallback') {
    return {
      badge: 'LPS SHIFT',
      tone: 'amber',
      text: `Scan: T[${step.i}] ('${formatVisibleChar(step.textChar)}') != P[${step.j}] ('${formatVisibleChar(step.patternChar)}') → skip via lps[${step.lpsSourceIdx}] to j = ${step.lpsNext} without rewinding i.`,
    };
  }
  return {
    badge: 'ADVANCE i',
    tone: 'rose',
    text: `Scan: T[${step.i}] ('${formatVisibleChar(step.textChar)}') != P[0] ('${formatVisibleChar(step.patternChar)}') → advance i to ${step.i + 1}.`,
  };
}

function describeZStep(step, sentinelIndex, patternLen) {
  if (!step) {
    return { badge: 'READY', tone: 'neutral', text: 'Enter text and pattern to inspect Z-box computation.' };
  }
  const region = step.i < sentinelIndex ? 'P' : step.i === sentinelIndex ? 'sentinel' : `T[${step.i - sentinelIndex - 1}]`;
  const boxTag = step.r > 0 ? `[${step.l}, ${step.r}]` : 'none';

  if (step.action === 'reuse') {
    return {
      badge: 'REUSE (0 CMP)',
      tone: 'cyan',
      text: `i=${step.i} (${region}) lies inside [${step.boxBeforeL}, ${step.boxBeforeR}]. Mirrors Z[${step.reusedFrom}] = ${step.zValue} with 0 comparisons.`,
    };
  }
  if (step.matchStart !== null) {
    return {
      badge: `MATCH @${step.matchStart}`,
      tone: 'purple',
      text: `i=${step.i} (${region}): Z[${step.i}] = ${patternLen} equals |P| → exact match at text index ${step.matchStart}. Active Z-box: ${boxTag}.`,
    };
  }
  if (step.action === 'extend') {
    const ext = step.updatedBox ? ` Extended Z-box → ${boxTag}.` : ` Z-box remains ${boxTag}.`;
    return {
      badge: 'EXTEND BOX',
      tone: 'emerald',
      text: `i=${step.i} (${region}) reused prefix up to R=${step.boxBeforeR}, then performed ${step.comparedCount} comparison(s) → Z[${step.i}] = ${step.zValue}.${ext}`,
    };
  }
  const boxNote = step.updatedBox ? ` Opened new Z-box ${boxTag}.` : ` Active Z-box: ${boxTag}.`;
  return {
    badge: step.zValue > 0 ? 'FRESH MATCH' : 'FRESH MISS',
    tone: step.zValue > 0 ? 'emerald' : 'rose',
    text: `i=${step.i} (${region}) outside previous Z-box; ran ${step.comparedCount} comparison(s) → Z[${step.i}] = ${step.zValue}.${boxNote}`,
  };
}

export function initLinearMatcherStudio(root = document.querySelector('[data-kmp-z-studio]')) {
  if (!root || typeof document === 'undefined') return null;

  const matcher = new AgencyStudioLinearMatcher();
  const els = {
    textInput: root.querySelector('#kz-text-input'),
    patternInput: root.querySelector('#kz-pattern-input'),
    runBtn: root.querySelector('#kz-run-btn'),
    swapBtn: root.querySelector('#kz-swap-btn'),
    clearBtn: root.querySelector('#kz-clear-btn'),
    liveToggle: root.querySelector('#kz-live-toggle'),
    presetRack: root.querySelector('#kz-preset-rack'),
    statusBanner: root.querySelector('#kz-status-banner'),
    statusMsg: root.querySelector('#kz-status-msg'),

    metricMatches: root.querySelector('#metric-matches'),
    metricMatchesSub: root.querySelector('#metric-matches-sub'),
    metricKmp: root.querySelector('#metric-kmp'),
    metricKmpSub: root.querySelector('#metric-kmp-sub'),
    metricZ: root.querySelector('#metric-z'),
    metricZSub: root.querySelector('#metric-z-sub'),
    metricNaive: root.querySelector('#metric-naive'),
    metricNaiveSub: root.querySelector('#metric-naive-sub'),

    barKmp: root.querySelector('#bar-kmp'),
    barKmpVal: root.querySelector('#bar-kmp-val'),
    barZ: root.querySelector('#bar-z'),
    barZVal: root.querySelector('#bar-z-val'),
    barNaive: root.querySelector('#bar-naive'),
    barNaiveVal: root.querySelector('#bar-naive-val'),

    highlightOutput: root.querySelector('#kz-highlight-output'),
    highlightNote: root.querySelector('#kz-highlight-note'),
    matchBadges: root.querySelector('#kz-match-badges'),

    btnStart: root.querySelector('#kz-step-start'),
    btnPrev: root.querySelector('#kz-step-prev'),
    btnPlay: root.querySelector('#kz-step-play'),
    btnNext: root.querySelector('#kz-step-next'),
    btnEnd: root.querySelector('#kz-step-end'),
    speedSelect: root.querySelector('#kz-speed-select'),
    scrubber: root.querySelector('#kz-scrubber'),
    frameLabel: root.querySelector('#kz-frame-label'),

    kmpStateBadge: root.querySelector('#kmp-step-badge'),
    kmpCmpCounter: root.querySelector('#kmp-step-cmp'),
    kmpLpsTable: root.querySelector('#kmp-lps-table'),
    kmpAlignMeta: root.querySelector('#kmp-align-meta'),
    kmpAlignTrack: root.querySelector('#kmp-align-track'),
    kmpExplanation: root.querySelector('#kmp-explanation'),

    zStateBadge: root.querySelector('#z-step-badge'),
    zCmpCounter: root.querySelector('#z-step-cmp'),
    zArrayMeta: root.querySelector('#z-array-meta'),
    zArrayTrack: root.querySelector('#z-array-track'),
    zBoxRack: root.querySelector('#z-box-rack'),
    zExplanation: root.querySelector('#z-explanation'),
  };

  const state = {
    text: '',
    pattern: '',
    kmpTrace: null,
    zTrace: null,
    naive: { comparisons: 0, matches: [], capped: false },
    parity: true,
    overlapCount: 0,
    totalFrames: 0,
    frame: 0,
    timerId: null,
    activePresetId: DOMAIN_PRESETS[0].id,
    focusedMatchStart: null,
  };

  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function stopPlayback() {
    if (state.timerId !== null) {
      window.clearInterval(state.timerId);
      state.timerId = null;
    }
    if (els.btnPlay) {
      els.btnPlay.textContent = 'Play';
      els.btnPlay.setAttribute('aria-pressed', 'false');
    }
  }

  function setStatus(tone, msg) {
    if (els.statusBanner) els.statusBanner.dataset.tone = tone;
    if (els.statusMsg) els.statusMsg.textContent = msg;
  }

  function renderPresetButtons() {
    if (!els.presetRack) return;
    const frag = document.createDocumentFragment();
    for (const preset of DOMAIN_PRESETS) {
      const btn = createEl('button', 'btn btn-chip', preset.label);
      btn.type = 'button';
      btn.dataset.presetId = preset.id;
      btn.title = preset.description;
      if (preset.id === state.activePresetId) {
        btn.classList.add('is-active');
      }
      btn.addEventListener('click', () => {
        state.activePresetId = preset.id;
        els.textInput.value = preset.text;
        els.patternInput.value = preset.pattern;
        runAnalysis({ jumpToEnd: true });
        renderPresetButtons();
      });
      frag.appendChild(btn);
    }
    els.presetRack.replaceChildren(frag);
  }

  function renderMetrics() {
    const n = state.text.length;
    const m = state.pattern.length;
    const kmp = state.kmpTrace;
    const z = state.zTrace;
    const matches = kmp ? kmp.matches : [];
    const totalKmp = kmp ? kmp.lpsComparisons + kmp.searchComparisons : 0;
    const zReuseSteps = z ? z.steps.filter((s) => s.action === 'reuse').length : 0;

    if (m === 0) {
      els.metricMatches.textContent = '—';
      els.metricMatchesSub.textContent = 'Provide a pattern to scan';
      els.metricKmp.textContent = '0 cmp';
      els.metricKmpSub.textContent = 'LPS build + search';
      els.metricZ.textContent = '0 cmp';
      els.metricZSub.textContent = 'Combined P + sentinel + T';
      els.metricNaive.textContent = '0 cmp';
      els.metricNaiveSub.textContent = 'Brute-force reference';
      updateComparisonBars(0, 0, 0, false);
      return;
    }

    els.metricMatches.textContent = `${matches.length} ${matches.length === 1 ? 'Match' : 'Matches'}`;
    els.metricMatchesSub.textContent = `${state.parity ? 'KMP ≡ Z verified' : 'Parity mismatch!'} · ${state.overlapCount} overlap${state.overlapCount === 1 ? '' : 's'}`;

    els.metricKmp.textContent = `${kmp.searchComparisons} cmp`;
    els.metricKmpSub.textContent = `${totalKmp} incl. LPS (${kmp.lpsComparisons}) · bound ≤ ${2 * n}`;

    els.metricZ.textContent = `${z.comparisons} cmp`;
    els.metricZSub.textContent = `${zReuseSteps} zero-cmp reuse · bound ≤ ${2 * (n + m + 1)}`;

    if (state.naive.capped) {
      els.metricNaive.textContent = `>${state.naive.comparisons.toLocaleString()}`;
      els.metricNaiveSub.textContent = 'Guard capped (O(n·m) too large)';
    } else {
      els.metricNaive.textContent = `${state.naive.comparisons} cmp`;
      if (state.naive.comparisons > 0 && kmp.searchComparisons > 0) {
        const ratio = (state.naive.comparisons / Math.max(1, kmp.searchComparisons)).toFixed(2);
        els.metricNaiveSub.textContent = `${ratio}× KMP scan comparisons`;
      } else {
        els.metricNaiveSub.textContent = `Worst-case O(${n} × ${m})`;
      }
    }

    updateComparisonBars(kmp.searchComparisons, z.comparisons, state.naive.comparisons, state.naive.capped);
  }

  function updateComparisonBars(kmpCmp, zCmp, naiveCmp, naiveCapped) {
    const peak = Math.max(1, kmpCmp, zCmp, naiveCmp);
    const pct = (val) => `${Math.max(val > 0 ? 4 : 0, Math.round((val / peak) * 100))}%`;
    els.barKmp.style.width = pct(kmpCmp);
    els.barKmpVal.textContent = `${kmpCmp} cmp`;
    els.barZ.style.width = pct(zCmp);
    els.barZVal.textContent = `${zCmp} cmp`;
    els.barNaive.style.width = pct(naiveCmp);
    els.barNaiveVal.textContent = naiveCapped ? `>${naiveCmp.toLocaleString()} cmp` : `${naiveCmp} cmp`;
  }

  function renderHighlightAndBadges() {
    const text = state.text;
    const m = state.pattern.length;
    const matches = state.kmpTrace ? state.kmpTrace.matches : [];

    if (!text) {
      els.highlightOutput.replaceChildren(createEl('span', 'muted-placeholder', '(Empty text input)'));
      els.highlightNote.textContent = '';
    } else {
      const displaySlice = text.length > MAX_HIGHLIGHT_LENGTH ? text.slice(0, MAX_HIGHLIGHT_LENGTH) : text;
      const visibleMatches = matches.filter((idx) => idx < displaySlice.length);
      const segments = buildHighlightSegments(displaySlice, m, visibleMatches);
      const frag = document.createDocumentFragment();
      for (const seg of segments) {
        if (!seg.isMatch) {
          frag.appendChild(document.createTextNode(seg.text));
        } else {
          const mark = createEl('mark', seg.isOverlap ? 'hl-match hl-overlap' : 'hl-match', seg.text);
          if (state.focusedMatchStart !== null && seg.matchStarts.includes(state.focusedMatchStart)) {
            mark.classList.add('is-focused');
          }
          mark.title = seg.isOverlap
            ? `Overlapping matches starting at: ${seg.matchStarts.map((s) => `@${s}`).join(', ')}`
            : `Match starting at index ${seg.matchStarts[0]}`;
          frag.appendChild(mark);
        }
      }
      if (text.length > MAX_HIGHLIGHT_LENGTH) {
        frag.appendChild(createEl('span', 'muted-placeholder', ` … (+${text.length - MAX_HIGHLIGHT_LENGTH} chars)`));
        els.highlightNote.textContent = `Preview truncated to first ${MAX_HIGHLIGHT_LENGTH.toLocaleString()} chars for rendering speed.`;
      } else {
        els.highlightNote.textContent = matches.length > 0
          ? 'Click any match badge below to jump the step visualizer to that occurrence.'
          : '';
      }
      els.highlightOutput.replaceChildren(frag);
    }

    if (m === 0 || matches.length === 0) {
      els.matchBadges.replaceChildren(
        createEl('span', 'muted-placeholder', m === 0 ? 'No pattern active.' : 'No exact matches found.'),
      );
      return;
    }

    const frag = document.createDocumentFragment();
    const shown = matches.slice(0, MAX_MATCH_BADGES);
    for (let idx = 0; idx < shown.length; idx += 1) {
      const start = shown[idx];
      const isOverlap =
        (idx > 0 && start < shown[idx - 1] + m) ||
        (idx < matches.length - 1 && matches[idx + 1] < start + m);
      const badge = createEl(
        'button',
        `match-badge${isOverlap ? ' is-overlap' : ''}${state.focusedMatchStart === start ? ' is-active' : ''}`,
        `@${start}..${start + m - 1}`,
      );
      badge.type = 'button';
      badge.title = isOverlap
        ? `Overlapping match at index ${start}`
        : `Exact match at index ${start}`;
      badge.addEventListener('click', () => {
        stopPlayback();
        state.focusedMatchStart = start;
        const targetIdx = state.kmpTrace.steps.findIndex((s) => s.matchStart === start);
        if (targetIdx >= 0) {
          state.frame = targetIdx;
        }
        renderHighlightAndBadges();
        renderFrame();
      });
      frag.appendChild(badge);
    }
    if (matches.length > MAX_MATCH_BADGES) {
      frag.appendChild(createEl('span', 'muted-placeholder', `+${matches.length - MAX_MATCH_BADGES} more`));
    }
    els.matchBadges.replaceChildren(frag);
  }

  function renderKmpPanel(step) {
    const kmp = state.kmpTrace;
    if (!kmp || state.pattern.length === 0) {
      els.kmpStateBadge.textContent = 'IDLE';
      els.kmpStateBadge.dataset.tone = 'neutral';
      els.kmpCmpCounter.textContent = '0 cmp';
      els.kmpLpsTable.replaceChildren(createEl('span', 'muted-placeholder', 'LPS table appears here once a pattern is provided.'));
      els.kmpAlignMeta.textContent = '';
      els.kmpAlignTrack.replaceChildren();
      els.kmpExplanation.textContent = 'Enter a non-empty pattern to trace LPS construction and text scanning.';
      return;
    }

    const info = describeKmpStep(step, state.pattern.length);
    const kmpDone = state.frame >= kmp.steps.length && kmp.steps.length > 0;
    els.kmpStateBadge.textContent = kmpDone ? `DONE · ${kmp.matches.length} HITS` : info.badge;
    els.kmpStateBadge.dataset.tone = kmpDone ? 'purple' : info.tone;

    if (step) {
      const cmpLabel = step.phase === 'lps'
        ? `LPS ${step.comparisonsSoFar}/${kmp.lpsComparisons} cmp`
        : `Scan ${step.comparisonsSoFar}/${kmp.searchComparisons} cmp`;
      els.kmpCmpCounter.textContent = cmpLabel;
    } else {
      els.kmpCmpCounter.textContent = `0/${kmp.searchComparisons} cmp`;
    }

    // LPS Table
    const patWin = computeWindowRange(state.pattern.length, MAX_VISUAL_CELLS, step ? step.j : 0);
    const lpsFrag = document.createDocumentFragment();
    for (let idx = patWin.start; idx < patWin.end; idx += 1) {
      const cell = createEl('div', 'array-cell');
      if (step && step.phase === 'lps' && idx === step.i) cell.classList.add('is-cursor');
      if (step && step.phase === 'lps' && idx === step.j) cell.classList.add(step.matched ? 'is-match' : 'is-mismatch');
      if (step && step.phase === 'search' && idx === step.j) cell.classList.add(step.matched ? 'is-match' : 'is-mismatch');
      if (step && step.lpsSourceIdx === idx) cell.classList.add('is-source');

      let shownVal = String(kmp.lps[idx]);
      if (step && step.phase === 'lps' && idx > step.i) {
        shownVal = '·';
        cell.classList.add('is-pending');
      }

      cell.appendChild(createEl('span', 'cell-idx', String(idx)));
      cell.appendChild(createEl('span', 'cell-char', formatVisibleChar(state.pattern[idx])));
      cell.appendChild(createEl('span', 'cell-val', shownVal));
      lpsFrag.appendChild(cell);
    }
    els.kmpLpsTable.replaceChildren(lpsFrag);

    // Text + Shifted Pattern alignment strip
    const tLen = state.text.length;
    if (tLen === 0) {
      els.kmpAlignMeta.textContent = 'Empty text (0 scan comparisons)';
      els.kmpAlignTrack.replaceChildren(createEl('span', 'muted-placeholder', 'Nothing to scan.'));
    } else {
      const alignStart = step && step.phase === 'search' ? step.alignmentStart : 0;
      const focusIdx = step && step.phase === 'search' ? step.i : 0;
      const win = computeWindowRange(tLen, MAX_VISUAL_CELLS, focusIdx);
      els.kmpAlignMeta.textContent = tLen > MAX_VISUAL_CELLS
        ? `Window [${win.start}..${win.end - 1}] of ${tLen} chars · align @${alignStart}`
        : `Text n = ${tLen} · pattern offset @${alignStart}`;

      const matchStartSet = new Set(kmp.matches);
      const trackFrag = document.createDocumentFragment();
      for (let i = win.start; i < win.end; i += 1) {
        const col = createEl('div', 'align-col');
        const patOffset = i - alignStart;
        const inPattern = step && step.phase === 'search' && patOffset >= 0 && patOffset < state.pattern.length;
        const isActiveCompare = step && step.phase === 'search' && i === step.i;

        const idxEl = createEl('span', 'cell-idx', String(i));
        if (matchStartSet.has(i)) idxEl.classList.add('has-match-start');

        const textCell = createEl('span', 'cell-char align-text', formatVisibleChar(state.text[i]));
        if (isActiveCompare) {
          textCell.classList.add(step.matched ? 'is-match' : 'is-mismatch');
          if (step.action === 'complete-match') textCell.classList.add('is-complete');
        } else if (inPattern && patOffset < step.j) {
          textCell.classList.add('is-prefix-ok');
        }

        const patCell = createEl('span', 'cell-val align-pat', inPattern ? formatVisibleChar(state.pattern[patOffset]) : '');
        if (isActiveCompare) {
          patCell.classList.add(step.matched ? 'is-match' : 'is-mismatch');
        } else if (inPattern && patOffset < step.j) {
          patCell.classList.add('is-prefix-ok');
        } else if (!inPattern) {
          patCell.classList.add('is-empty');
        }

        col.appendChild(idxEl);
        col.appendChild(textCell);
        col.appendChild(patCell);
        trackFrag.appendChild(col);
      }
      els.kmpAlignTrack.replaceChildren(trackFrag);
    }

    els.kmpExplanation.textContent = info.text;
  }

  function renderZPanel(step) {
    const z = state.zTrace;
    if (!z || state.pattern.length === 0) {
      els.zStateBadge.textContent = 'IDLE';
      els.zStateBadge.dataset.tone = 'neutral';
      els.zCmpCounter.textContent = '0 cmp';
      els.zArrayMeta.textContent = '';
      els.zArrayTrack.replaceChildren(createEl('span', 'muted-placeholder', 'Z-array and [L, R] brackets appear here once a pattern is provided.'));
      els.zBoxRack.replaceChildren();
      els.zExplanation.textContent = 'Enter a non-empty pattern to trace Z-box computation and reuse.';
      return;
    }

    const info = describeZStep(step, z.sentinelIndex, state.pattern.length);
    const zDone = state.frame >= z.steps.length && z.steps.length > 0;
    els.zStateBadge.textContent = zDone ? `DONE · ${z.matches.length} HITS` : info.badge;
    els.zStateBadge.dataset.tone = zDone ? 'purple' : info.tone;
    els.zCmpCounter.textContent = step
      ? `${step.comparisonsSoFar}/${z.comparisons} cmp`
      : `0/${z.comparisons} cmp`;

    const totalLen = z.zArray.length;
    const focusIdx = step ? step.i : 0;
    const win = computeWindowRange(totalLen, MAX_VISUAL_CELLS, focusIdx);
    const activeL = step ? step.l : 0;
    const activeR = step ? step.r : 0;
    const hasBox = activeR > 0 && activeL <= activeR;

    const rangeLabel = totalLen > MAX_VISUAL_CELLS
      ? `Window [${win.start}..${win.end - 1}] of ${totalLen}`
      : `Combined |P${z.sentinelDisplay}T| = ${totalLen}`;
    const boxLabel = hasBox ? `Active Z-box: [${activeL}, ${activeR}]` : 'Active Z-box: none';
    els.zArrayMeta.textContent = `${rangeLabel} · ${boxLabel}`;

    const trackInner = createEl('div', 'z-track-inner');

    // Bracket row aligned column-for-column via CSS Grid
    const colCount = win.end - win.start;
    const bracketRow = createEl('div', 'zbox-bracket-row');
    bracketRow.style.gridTemplateColumns = `repeat(${colCount}, minmax(30px, 1fr))`;

    if (hasBox && activeR >= win.start && activeL < win.end) {
      const startCol = Math.max(activeL, win.start) - win.start + 1;
      const endCol = Math.min(activeR, win.end - 1) - win.start + 2;
      const bracket = createEl('div', 'zbox-bracket');
      bracket.style.gridColumn = `${startCol} / ${endCol}`;
      if (activeL < win.start) bracket.classList.add('clips-left');
      if (activeR >= win.end) bracket.classList.add('clips-right');
      const label = createEl('span', 'zbox-bracket-label', `[L=${activeL}..R=${activeR}]`);
      bracket.appendChild(label);
      bracketRow.appendChild(bracket);
    }

    const cellsGrid = createEl('div', 'z-cells-grid');
    cellsGrid.style.gridTemplateColumns = `repeat(${colCount}, minmax(30px, 1fr))`;

    for (let idx = win.start; idx < win.end; idx += 1) {
      const cell = createEl('div', 'array-cell');
      if (idx < z.sentinelIndex) cell.classList.add('is-pattern-region');
      else if (idx === z.sentinelIndex) cell.classList.add('is-sentinel');
      else cell.classList.add('is-text-region');

      if (hasBox && idx >= activeL && idx <= activeR) {
        cell.classList.add('in-zbox');
      }
      if (step && idx === step.i) {
        cell.classList.add('is-cursor');
        if (step.action === 'reuse') cell.classList.add('is-reuse');
      }
      if (step && step.reusedFrom !== null && idx === step.reusedFrom) {
        cell.classList.add('is-source');
      }
      if (step && step.lastCompareIdx === idx) {
        cell.classList.add(step.lastMismatch ? 'is-mismatch' : 'is-match');
      }
      const isComputed = !step || idx <= step.i;
      const isMatchPos = isComputed && idx > z.sentinelIndex && z.zArray[idx] === state.pattern.length;
      if (isMatchPos) cell.classList.add('is-full-match');

      cell.appendChild(createEl('span', 'cell-idx', String(idx)));
      cell.appendChild(createEl('span', 'cell-char', z.combinedLabels[idx]));
      cell.appendChild(createEl('span', 'cell-val', isComputed ? String(z.zArray[idx]) : '·'));
      if (!isComputed) cell.classList.add('is-pending');
      cellsGrid.appendChild(cell);
    }

    trackInner.appendChild(bracketRow);
    trackInner.appendChild(cellsGrid);
    els.zArrayTrack.replaceChildren(trackInner);

    // Z-box history chips
    const rackFrag = document.createDocumentFragment();
    if (z.boxes.length === 0) {
      rackFrag.appendChild(createEl('span', 'muted-placeholder', 'No non-empty Z-boxes formed.'));
    } else {
      const shownBoxes = z.boxes.slice(0, 40);
      for (const box of shownBoxes) {
        const chip = createEl('button', 'zbox-chip', `#${box.id} [${box.l}..${box.r}] len=${box.length}`);
        chip.type = 'button';
        if (hasBox && activeL === box.l && activeR === box.r) {
          chip.classList.add('is-active');
        }
        chip.addEventListener('click', () => {
          stopPlayback();
          const idx = z.steps.findIndex((s) => s.i === box.sourceIndex);
          if (idx >= 0) {
            state.frame = idx;
            renderFrame();
          }
        });
        rackFrag.appendChild(chip);
      }
      if (z.boxes.length > 40) {
        rackFrag.appendChild(createEl('span', 'muted-placeholder', `+${z.boxes.length - 40} more`));
      }
    }
    els.zBoxRack.replaceChildren(rackFrag);

    els.zExplanation.textContent = info.text;
  }

  function renderFrame() {
    const kmpSteps = state.kmpTrace ? state.kmpTrace.steps : [];
    const zSteps = state.zTrace ? state.zTrace.steps : [];
    const maxFrame = Math.max(0, state.totalFrames - 1);
    state.frame = Math.max(0, Math.min(state.frame, maxFrame));

    const kmpStep = kmpSteps.length > 0 ? kmpSteps[Math.min(state.frame, kmpSteps.length - 1)] : null;
    const zStep = zSteps.length > 0 ? zSteps[Math.min(state.frame, zSteps.length - 1)] : null;

    if (els.scrubber) {
      els.scrubber.max = String(maxFrame);
      els.scrubber.value = String(state.frame);
      els.scrubber.disabled = state.totalFrames <= 1;
    }
    if (els.frameLabel) {
      els.frameLabel.textContent = state.totalFrames > 0
        ? `Step ${state.frame + 1} / ${state.totalFrames}`
        : 'Step 0 / 0';
    }

    const canStep = state.totalFrames > 0;
    els.btnStart.disabled = !canStep || state.frame === 0;
    els.btnPrev.disabled = !canStep || state.frame === 0;
    els.btnNext.disabled = !canStep || state.frame >= maxFrame;
    els.btnEnd.disabled = !canStep || state.frame >= maxFrame;
    els.btnPlay.disabled = state.totalFrames <= 1;

    renderKmpPanel(kmpStep);
    renderZPanel(zStep);
  }

  function runAnalysis({ jumpToEnd = true } = {}) {
    stopPlayback();
    state.text = els.textInput.value;
    state.pattern = els.patternInput.value;
    state.focusedMatchStart = null;

    if (state.pattern.length === 0) {
      state.kmpTrace = null;
      state.zTrace = null;
      state.naive = { comparisons: 0, matches: [], capped: false };
      state.parity = true;
      state.overlapCount = 0;
      state.totalFrames = 0;
      state.frame = 0;
      setStatus('warn', 'Enter a non-empty pattern to run KMP and Z-Algorithm.');
      renderMetrics();
      renderHighlightAndBadges();
      renderFrame();
      return;
    }

    const kmpTrace = matcher.traceKmp(state.text, state.pattern);
    const zTrace = matcher.traceZ(state.text, state.pattern);
    const naive = computeNaiveComparisons(state.text, state.pattern);

    state.kmpTrace = kmpTrace;
    state.zTrace = zTrace;
    state.naive = naive;
    state.parity = arraysEqual(kmpTrace.matches, zTrace.matches);
    state.overlapCount = countOverlaps(kmpTrace.matches, state.pattern.length);
    state.totalFrames = Math.max(kmpTrace.steps.length, zTrace.steps.length);
    state.frame = jumpToEnd && state.totalFrames > 0 ? state.totalFrames - 1 : 0;

    const truncNote = (kmpTrace.truncated || zTrace.truncated)
      ? ` Visual trace capped at ${DEFAULT_MAX_TRACE_STEPS} steps (full exact matches still computed).`
      : '';
    if (!state.parity) {
      setStatus('error', 'Parity check failed between KMP and Z-Algorithm.');
    } else if (kmpTrace.matches.length === 0) {
      setStatus('info', `Parity verified: 0 matches found. KMP scan used ${kmpTrace.searchComparisons} cmp; Z combined used ${zTrace.comparisons} cmp.${truncNote}`);
    } else {
      setStatus('ok', `Parity verified: ${kmpTrace.matches.length} exact match${kmpTrace.matches.length === 1 ? '' : 'es'} (${state.overlapCount} overlap${state.overlapCount === 1 ? '' : 's'}) in O(n + m).${truncNote}`);
    }

    renderMetrics();
    renderHighlightAndBadges();
    renderFrame();
  }

  function togglePlay() {
    if (state.totalFrames <= 1) return;
    if (state.timerId !== null) {
      stopPlayback();
      return;
    }
    if (state.frame >= state.totalFrames - 1) {
      state.frame = 0;
      renderFrame();
    }
    els.btnPlay.textContent = 'Pause';
    els.btnPlay.setAttribute('aria-pressed', 'true');
    const interval = prefersReducedMotion ? Math.max(450, getSpeedIntervalMs(els.speedSelect.value)) : getSpeedIntervalMs(els.speedSelect.value);
    state.timerId = window.setInterval(() => {
      if (state.frame >= state.totalFrames - 1) {
        stopPlayback();
        return;
      }
      state.frame += 1;
      renderFrame();
    }, interval);
  }

  // Wire controls
  const onInputChanged = () => {
    state.activePresetId = null;
    renderPresetButtons();
    if (els.liveToggle.checked) {
      runAnalysis({ jumpToEnd: true });
    }
  };

  els.textInput.addEventListener('input', onInputChanged);
  els.patternInput.addEventListener('input', onInputChanged);
  els.runBtn.addEventListener('click', () => runAnalysis({ jumpToEnd: true }));
  els.swapBtn.addEventListener('click', () => {
    const tmp = els.textInput.value;
    els.textInput.value = els.patternInput.value;
    els.patternInput.value = tmp;
    state.activePresetId = null;
    renderPresetButtons();
    runAnalysis({ jumpToEnd: true });
  });
  els.clearBtn.addEventListener('click', () => {
    els.textInput.value = '';
    els.patternInput.value = '';
    state.activePresetId = null;
    renderPresetButtons();
    runAnalysis({ jumpToEnd: true });
  });

  els.btnStart.addEventListener('click', () => {
    stopPlayback();
    state.frame = 0;
    renderFrame();
  });
  els.btnPrev.addEventListener('click', () => {
    stopPlayback();
    state.frame = Math.max(0, state.frame - 1);
    renderFrame();
  });
  els.btnNext.addEventListener('click', () => {
    stopPlayback();
    state.frame = Math.min(Math.max(0, state.totalFrames - 1), state.frame + 1);
    renderFrame();
  });
  els.btnEnd.addEventListener('click', () => {
    stopPlayback();
    state.frame = Math.max(0, state.totalFrames - 1);
    renderFrame();
  });
  els.btnPlay.addEventListener('click', togglePlay);
  els.speedSelect.addEventListener('change', () => {
    if (state.timerId !== null) {
      stopPlayback();
      togglePlay();
    }
  });
  els.scrubber.addEventListener('input', () => {
    stopPlayback();
    state.frame = Number(els.scrubber.value) || 0;
    renderFrame();
  });

  // Load initial preset
  const initialPreset = DOMAIN_PRESETS[0];
  els.textInput.value = initialPreset.text;
  els.patternInput.value = initialPreset.pattern;
  renderPresetButtons();
  runAnalysis({ jumpToEnd: true });

  return { matcher, runAnalysis, stopPlayback };
}

if (typeof document !== 'undefined' && document.querySelector('[data-kmp-z-studio]')) {
  initLinearMatcherStudio();
}

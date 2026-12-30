/**
 * DeFi Yield Matrix — Linear-Time O(n + m) Exact String Matching Engine
 * Implements Knuth-Morris-Pratt (LPS prefix table) and Z-Algorithm (Z-box array)
 * with synchronized comparison-step tracing and sentinel-safe search.
 */

const SEPARATOR_CANDIDATES = ['$', '#', '|', '\u0000', '\u0001', '\u001f', '\uFFFF'];
const DEFAULT_MAX_STEPS = 4000;
const SNAPSHOT_LENGTH_LIMIT = 80;

function assertString(value, name) {
  if (typeof value !== 'string') {
    throw new TypeError(`${name} must be a string, received ${typeof value}`);
  }
}

function chooseSeparator(pattern, text) {
  for (const candidate of SEPARATOR_CANDIDATES) {
    if (!pattern.includes(candidate) && !text.includes(candidate)) {
      return candidate;
    }
  }
  for (let code = 0xe000; code <= 0xf8ff; code += 1) {
    const ch = String.fromCharCode(code);
    if (!pattern.includes(ch) && !text.includes(ch)) {
      return ch;
    }
  }
  return '\u0000';
}

function formatPrintableChar(ch, isSentinel = false) {
  if (isSentinel) {
    if (ch === '\u0000') return '␀';
    if (ch === '\u0001') return '␁';
    if (ch === '\u001f') return '␟';
    if (ch === '\uFFFF') return '◆';
    return ch;
  }
  if (ch === ' ') return '␣';
  if (ch === '\t') return '⇥';
  if (ch === '\n') return '↵';
  if (ch === '\u0000') return '␀';
  return ch;
}

export class DefiYieldMatrixLinearMatcher {
  /**
   * Computes the Knuth-Morris-Pratt Longest Proper Prefix-Suffix (LPS) table.
   * @param {string} pattern
   * @returns {number[]}
   */
  computeLps(pattern) {
    assertString(pattern, 'pattern');
    return this.computeLpsWithTrace(pattern, { trace: false }).lps;
  }

  /**
   * Computes the KMP LPS table alongside character comparison count and optional trace steps.
   * @param {string} pattern
   * @param {{ trace?: boolean, maxSteps?: number }} [options]
   */
  computeLpsWithTrace(pattern, options = {}) {
    assertString(pattern, 'pattern');
    const trace = options.trace !== false;
    const maxSteps = Number.isFinite(options.maxSteps) ? Math.max(0, options.maxSteps) : DEFAULT_MAX_STEPS;

    const m = pattern.length;
    const lps = new Array(m).fill(0);
    const steps = [];
    let comparisons = 0;
    let stepsTruncated = false;

    const record = (entry) => {
      if (!trace) return;
      if (steps.length >= maxSteps) {
        stepsTruncated = true;
        return;
      }
      steps.push({
        step: steps.length + 1,
        ...entry,
        comparisons,
      });
    };

    let len = 0;
    let i = 1;

    while (i < m) {
      comparisons += 1;
      const charA = pattern[i];
      const charB = pattern[len];
      const matched = charA === charB;

      if (matched) {
        len += 1;
        lps[i] = len;
        record({
          phase: 'lps',
          patternIndex: i,
          prefixLen: len - 1,
          charA,
          charB,
          matched: true,
          action: 'lps-match',
          writtenIndex: i,
          writtenValue: len,
          nextPrefixLen: len,
          nextPatternIndex: i + 1,
          lpsSnapshot: m <= SNAPSHOT_LENGTH_LIMIT ? lps.slice() : null,
        });
        i += 1;
      } else if (len !== 0) {
        const prevLen = len;
        len = lps[len - 1];
        record({
          phase: 'lps',
          patternIndex: i,
          prefixLen: prevLen,
          charA,
          charB,
          matched: false,
          action: 'lps-fallback',
          writtenIndex: null,
          writtenValue: null,
          nextPrefixLen: len,
          nextPatternIndex: i,
          lpsSnapshot: m <= SNAPSHOT_LENGTH_LIMIT ? lps.slice() : null,
        });
      } else {
        lps[i] = 0;
        record({
          phase: 'lps',
          patternIndex: i,
          prefixLen: 0,
          charA,
          charB,
          matched: false,
          action: 'lps-zero',
          writtenIndex: i,
          writtenValue: 0,
          nextPrefixLen: 0,
          nextPatternIndex: i + 1,
          lpsSnapshot: m <= SNAPSHOT_LENGTH_LIMIT ? lps.slice() : null,
        });
        i += 1;
      }
    }

    return { lps, comparisons, steps, stepsTruncated };
  }

  /**
   * Executes exact linear-time O(n + m) pattern matching using Knuth-Morris-Pratt.
   * Returns overlapping 0-based match positions, LPS array, comparison counts, and step trace.
   * @param {string} text
   * @param {string} pattern
   * @param {{ trace?: boolean, maxSteps?: number }} [options]
   */
  searchKmp(text, pattern, options = {}) {
    assertString(text, 'text');
    assertString(pattern, 'pattern');

    if (pattern.length === 0) {
      return {
        algorithm: 'KMP',
        text,
        pattern,
        matches: [],
        lps: [],
        comparisons: 0,
        lpsComparisons: 0,
        searchComparisons: 0,
        steps: [],
        stepsTruncated: false,
      };
    }

    const trace = options.trace !== false;
    const maxSteps = Number.isFinite(options.maxSteps) ? Math.max(0, options.maxSteps) : DEFAULT_MAX_STEPS;

    const lpsResult = this.computeLpsWithTrace(pattern, { trace, maxSteps });
    const { lps } = lpsResult;
    const lpsComparisons = lpsResult.comparisons;
    const steps = lpsResult.steps;
    let stepsTruncated = lpsResult.stepsTruncated;

    const matches = [];
    let searchComparisons = 0;
    let i = 0;
    let j = 0;
    const n = text.length;
    const m = pattern.length;

    const record = (entry) => {
      if (!trace) return;
      if (steps.length >= maxSteps) {
        stepsTruncated = true;
        return;
      }
      steps.push({
        step: steps.length + 1,
        ...entry,
        comparisons: lpsComparisons + searchComparisons,
        searchComparisons,
      });
    };

    while (i < n) {
      searchComparisons += 1;
      const charA = text[i];
      const charB = pattern[j];
      const matched = charA === charB;
      const alignment = i - j;

      if (matched) {
        const currentTextIdx = i;
        const currentPatIdx = j;
        i += 1;
        j += 1;

        if (j === m) {
          const matchStart = i - j;
          matches.push(matchStart);
          const nextJ = lps[j - 1];
          record({
            phase: 'search',
            textIndex: currentTextIdx,
            patternIndex: currentPatIdx,
            alignment,
            charA,
            charB,
            matched: true,
            action: 'match-found',
            matchStart,
            nextTextIndex: i,
            nextPatternIndex: nextJ,
            matchesCount: matches.length,
          });
          j = nextJ;
        } else {
          record({
            phase: 'search',
            textIndex: currentTextIdx,
            patternIndex: currentPatIdx,
            alignment,
            charA,
            charB,
            matched: true,
            action: 'advance',
            matchStart: null,
            nextTextIndex: i,
            nextPatternIndex: j,
            matchesCount: matches.length,
          });
        }
      } else if (j !== 0) {
        const nextJ = lps[j - 1];
        record({
          phase: 'search',
          textIndex: i,
          patternIndex: j,
          alignment,
          charA,
          charB,
          matched: false,
          action: 'fallback',
          matchStart: null,
          nextTextIndex: i,
          nextPatternIndex: nextJ,
          matchesCount: matches.length,
        });
        j = nextJ;
      } else {
        record({
          phase: 'search',
          textIndex: i,
          patternIndex: 0,
          alignment,
          charA,
          charB,
          matched: false,
          action: 'shift',
          matchStart: null,
          nextTextIndex: i + 1,
          nextPatternIndex: 0,
          matchesCount: matches.length,
        });
        i += 1;
      }
    }

    return {
      algorithm: 'KMP',
      text,
      pattern,
      matches,
      lps,
      comparisons: lpsComparisons + searchComparisons,
      lpsComparisons,
      searchComparisons,
      steps,
      stepsTruncated,
    };
  }

  /**
   * Computes the Z-array where z[i] is the length of the longest substring starting
   * at index i that matches a prefix of str (z[0] = 0 by convention).
   * @param {string} str
   * @returns {number[]}
   */
  computeZArray(str) {
    assertString(str, 'str');
    return this.computeZArrayWithTrace(str, { trace: false }).z;
  }

  /**
   * Computes the Z-array alongside Z-box intervals, comparison counts, and optional trace steps.
   * When sentinelIndex >= 0, that index acts as an unmatchable boundary so Z-boxes never cross it.
   * @param {string} str
   * @param {{ trace?: boolean, maxSteps?: number, sentinelIndex?: number }} [options]
   */
  computeZArrayWithTrace(str, options = {}) {
    assertString(str, 'str');
    const trace = options.trace !== false;
    const maxSteps = Number.isFinite(options.maxSteps) ? Math.max(0, options.maxSteps) : DEFAULT_MAX_STEPS;
    const sentinelIndex = Number.isInteger(options.sentinelIndex) ? options.sentinelIndex : -1;

    const n = str.length;
    const z = new Array(n).fill(0);
    const zBoxes = [];
    const steps = [];
    let comparisons = 0;
    let reusedPositions = 0;
    let stepsTruncated = false;

    const record = (entry) => {
      if (!trace) return;
      if (steps.length >= maxSteps) {
        stepsTruncated = true;
        return;
      }
      steps.push({
        step: steps.length + 1,
        ...entry,
        comparisons,
      });
    };

    let left = 0;
    let right = 0;

    for (let i = 1; i < n; i += 1) {
      if (i === sentinelIndex) {
        z[i] = 0;
        record({
          phase: 'z-sentinel',
          i,
          compareIndexA: null,
          compareIndexB: i,
          charA: null,
          charB: str[i],
          matched: false,
          reused: false,
          reusedFrom: null,
          initialZ: 0,
          zValue: 0,
          left,
          right,
          boxExtended: false,
          boxId: null,
          action: 'sentinel',
        });
        continue;
      }

      const inBox = i <= right;
      let initialZ = 0;
      let reusedFrom = null;
      let skipExtend = false;

      if (inBox) {
        reusedPositions += 1;
        reusedFrom = i - left;
        const windowRemaining = right - i + 1;
        if (z[reusedFrom] < windowRemaining) {
          z[i] = z[reusedFrom];
          initialZ = z[i];
          skipExtend = true;
        } else {
          z[i] = windowRemaining;
          initialZ = z[i];
        }
      }

      let recordedForI = false;

      if (skipExtend) {
        record({
          phase: 'z-reuse',
          i,
          compareIndexA: null,
          compareIndexB: null,
          charA: null,
          charB: null,
          matched: false,
          reused: true,
          reusedFrom,
          initialZ,
          zValue: z[i],
          left,
          right,
          boxExtended: false,
          boxId: null,
          action: 'reuse-skip',
        });
        recordedForI = true;
      } else {
        while (i + z[i] < n) {
          const idxA = z[i];
          const idxB = i + z[i];
          const isSentinel = idxA === sentinelIndex || idxB === sentinelIndex;
          const charA = str[idxA];
          const charB = str[idxB];

          if (isSentinel) {
            record({
              phase: 'z-sentinel',
              i,
              compareIndexA: idxA,
              compareIndexB: idxB,
              charA,
              charB,
              matched: false,
              reused: inBox,
              reusedFrom,
              initialZ,
              zValue: z[i],
              left,
              right,
              boxExtended: false,
              boxId: null,
              action: 'sentinel-stop',
            });
            recordedForI = true;
            break;
          }

          comparisons += 1;
          const matched = charA === charB;
          record({
            phase: 'z-compare',
            i,
            compareIndexA: idxA,
            compareIndexB: idxB,
            charA,
            charB,
            matched,
            reused: inBox,
            reusedFrom,
            initialZ,
            zValue: matched ? z[i] + 1 : z[i],
            left,
            right,
            boxExtended: false,
            boxId: null,
            action: matched ? 'extend' : 'mismatch',
          });
          recordedForI = true;

          if (matched) {
            z[i] += 1;
          } else {
            break;
          }
        }
      }

      if (!recordedForI && inBox) {
        record({
          phase: 'z-reuse',
          i,
          compareIndexA: null,
          compareIndexB: null,
          charA: null,
          charB: null,
          matched: false,
          reused: true,
          reusedFrom,
          initialZ,
          zValue: z[i],
          left,
          right,
          boxExtended: false,
          boxId: null,
          action: 'reuse-end',
        });
      }

      if (z[i] > 0 && i + z[i] - 1 > right) {
        left = i;
        right = i + z[i] - 1;
        const box = {
          id: zBoxes.length + 1,
          origin: i,
          left,
          right,
          length: z[i],
        };
        zBoxes.push(box);

        if (trace && steps.length > 0 && steps[steps.length - 1].i === i) {
          const last = steps[steps.length - 1];
          last.left = left;
          last.right = right;
          last.boxExtended = true;
          last.boxId = box.id;
        }
      }
    }

    return {
      z,
      zArray: z,
      zBoxes,
      comparisons,
      reusedPositions,
      steps,
      stepsTruncated,
    };
  }

  /**
   * Executes exact linear-time O(n + m) pattern matching using the Z-Algorithm.
   * Uses a collision-safe separator plus unmatchable sentinel guard.
   * @param {string} text
   * @param {string} pattern
   * @param {{ trace?: boolean, maxSteps?: number }} [options]
   */
  searchZ(text, pattern, options = {}) {
    assertString(text, 'text');
    assertString(pattern, 'pattern');

    if (pattern.length === 0) {
      return {
        algorithm: 'Z',
        text,
        pattern,
        combined: '',
        separator: null,
        offset: 0,
        matches: [],
        zArray: [],
        zBoxes: [],
        comparisons: 0,
        reusedPositions: 0,
        steps: [],
        stepsTruncated: false,
      };
    }

    const separator = chooseSeparator(pattern, text);
    const sentinelIndex = pattern.length;
    const offset = pattern.length + 1;
    const combined = `${pattern}${separator}${text}`;

    const zResult = this.computeZArrayWithTrace(combined, {
      trace: options.trace,
      maxSteps: options.maxSteps,
      sentinelIndex,
    });

    const matches = [];
    for (let i = offset; i < combined.length; i += 1) {
      if (zResult.z[i] === pattern.length) {
        matches.push(i - offset);
      }
    }

    return {
      algorithm: 'Z',
      text,
      pattern,
      combined,
      separator,
      offset,
      matches,
      zArray: zResult.z,
      zBoxes: zResult.zBoxes,
      comparisons: zResult.comparisons,
      reusedPositions: zResult.reusedPositions,
      steps: zResult.steps,
      stepsTruncated: zResult.stepsTruncated,
    };
  }

  /**
   * Runs both KMP and Z-Algorithm on the same inputs and reports parity and comparison metrics.
   * @param {string} text
   * @param {string} pattern
   * @param {{ trace?: boolean, maxSteps?: number }} [options]
   */
  compareAlgorithms(text, pattern, options = {}) {
    const kmp = this.searchKmp(text, pattern, options);
    const z = this.searchZ(text, pattern, options);
    const parity =
      kmp.matches.length === z.matches.length &&
      kmp.matches.every((pos, idx) => pos === z.matches[idx]);
    const naiveMaxComparisons =
      pattern.length > 0 && text.length >= pattern.length
        ? (text.length - pattern.length + 1) * pattern.length
        : 0;

    return {
      kmp,
      z,
      parity,
      naiveMaxComparisons,
      comparisonDelta: kmp.comparisons - z.comparisons,
    };
  }
}

const PRESETS = {
  overlapping: {
    label: 'Overlapping Signal',
    text: 'ababaababa',
    pattern: 'aba',
  },
  defi: {
    label: 'Yield Pulse',
    text: 'APYYAPYYAPXYAPYYAPY',
    pattern: 'APYYAPY',
  },
  worstCase: {
    label: 'Worst-Case Naive',
    text: 'AAAAAAAAAAAAAAB',
    pattern: 'AAAAB',
  },
  lpsClassic: {
    label: 'LPS Prefix Test',
    text: 'aabaaabaaac',
    pattern: 'aabaaac',
  },
  sentinel: {
    label: 'Sentinel Safe ($)',
    text: 'ETH$USD$ETH$ETH$',
    pattern: '$ETH$',
  },
  noMatch: {
    label: 'No Match',
    text: 'USDC-WETH-WBTC-ARB',
    pattern: 'SOLV',
  },
};

const MAX_RENDER_CELLS = 64;

function el(tag, className, textContent) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (textContent !== undefined) node.textContent = textContent;
  return node;
}

function describeKmpStep(step) {
  if (!step) return 'Step 0 — Ready to run Knuth-Morris-Pratt.';
  const a = formatPrintableChar(step.charA);
  const b = formatPrintableChar(step.charB);
  if (step.phase === 'lps') {
    if (step.action === 'lps-match') {
      return `LPS[${step.patternIndex}]: P[${step.patternIndex}]='${a}' == P[${step.prefixLen}]='${b}' → set LPS[${step.patternIndex}] = ${step.writtenValue}`;
    }
    if (step.action === 'lps-fallback') {
      return `LPS[${step.patternIndex}]: P[${step.patternIndex}]='${a}' != P[${step.prefixLen}]='${b}' → fallback len = ${step.nextPrefixLen}`;
    }
    return `LPS[${step.patternIndex}]: P[${step.patternIndex}]='${a}' != P[0]='${b}' → set LPS[${step.patternIndex}] = 0`;
  }
  if (step.action === 'match-found') {
    return `Scan: T[${step.textIndex}]='${a}' == P[${step.patternIndex}]='${b}' → MATCH @ ${step.matchStart}, overlap shift j → ${step.nextPatternIndex}`;
  }
  if (step.action === 'advance') {
    return `Scan: T[${step.textIndex}]='${a}' == P[${step.patternIndex}]='${b}' → advance i=${step.nextTextIndex}, j=${step.nextPatternIndex}`;
  }
  if (step.action === 'fallback') {
    return `Scan: T[${step.textIndex}]='${a}' != P[${step.patternIndex}]='${b}' → LPS fallback j → ${step.nextPatternIndex} (i stays ${step.nextTextIndex})`;
  }
  return `Scan: T[${step.textIndex}]='${a}' != P[0]='${b}' → shift text index i → ${step.nextTextIndex}`;
}

function describeZStep(step, sentinelIndex) {
  if (!step) return 'Step 0 — Ready to run Z-Algorithm.';
  if (step.action === 'sentinel') {
    return `Index ${step.i}: separator boundary → Z[${step.i}] = 0 (blocks cross-boundary matches)`;
  }
  if (step.action === 'reuse-skip') {
    return `Index ${step.i}: inside Z-box [${step.left}, ${step.right}] → Z[${step.i}] = Z[${step.reusedFrom}] = ${step.zValue} (0 comparisons!)`;
  }
  if (step.action === 'reuse-end') {
    return `Index ${step.i}: inside Z-box [${step.left}, ${step.right}] → reused ${step.zValue}, reached string end`;
  }
  if (step.action === 'sentinel-stop') {
    return `Index ${step.i}: stopped at separator boundary (idx ${step.compareIndexA === sentinelIndex ? step.compareIndexA : step.compareIndexB}) → Z[${step.i}] = ${step.zValue}`;
  }
  const a = formatPrintableChar(step.charA, step.compareIndexA === sentinelIndex);
  const b = formatPrintableChar(step.charB, step.compareIndexB === sentinelIndex);
  if (step.matched) {
    const ext = step.boxExtended ? ` · new Z-box [${step.left}, ${step.right}]` : '';
    return `Index ${step.i}: S[${step.compareIndexA}]='${a}' == S[${step.compareIndexB}]='${b}' → Z[${step.i}] = ${step.zValue}${ext}`;
  }
  const ext = step.boxExtended ? ` · new Z-box [${step.left}, ${step.right}]` : '';
  return `Index ${step.i}: S[${step.compareIndexA}]='${a}' != S[${step.compareIndexB}]='${b}' → stop at Z[${step.i}] = ${step.zValue}${ext}`;
}

function mountBrowserApp() {
  const matcher = new DefiYieldMatrixLinearMatcher();

  const textInput = document.getElementById('text-input');
  const patternInput = document.getElementById('pattern-input');
  const runBtn = document.getElementById('run-btn');
  const presetRow = document.getElementById('preset-row');
  const statusBanner = document.getElementById('status-banner');

  const matchCountEl = document.getElementById('match-count');
  const parityBadgeEl = document.getElementById('parity-badge');
  const kmpCmpTotalEl = document.getElementById('kmp-cmp-total');
  const kmpCmpBreakdownEl = document.getElementById('kmp-cmp-breakdown');
  const zCmpTotalEl = document.getElementById('z-cmp-total');
  const zCmpBreakdownEl = document.getElementById('z-cmp-breakdown');
  const naiveCmpBoundEl = document.getElementById('naive-cmp-bound');
  const efficiencyDeltaEl = document.getElementById('efficiency-delta');

  const matchTextRibbonEl = document.getElementById('match-text-ribbon');
  const kmpMatchBadgesEl = document.getElementById('kmp-match-badges');
  const zMatchBadgesEl = document.getElementById('z-match-badges');

  const btnReset = document.getElementById('btn-reset');
  const btnPrev = document.getElementById('btn-prev');
  const btnPlay = document.getElementById('btn-play');
  const btnNext = document.getElementById('btn-next');
  const btnEnd = document.getElementById('btn-end');
  const stepScrubber = document.getElementById('step-scrubber');
  const speedSelect = document.getElementById('speed-select');
  const stepReadout = document.getElementById('step-readout');

  const kmpStepMetaEl = document.getElementById('kmp-step-meta');
  const kmpStepDetailEl = document.getElementById('kmp-step-detail');
  const kmpLpsTableEl = document.getElementById('kmp-lps-table');
  const kmpAlignmentViewEl = document.getElementById('kmp-alignment-view');
  const kmpTraceListEl = document.getElementById('kmp-trace-list');

  const zStepMetaEl = document.getElementById('z-step-meta');
  const zStepDetailEl = document.getElementById('z-step-detail');
  const zArrayTableEl = document.getElementById('z-array-table');
  const zBoxesTrackEl = document.getElementById('z-boxes-track');
  const zBoxesLegendEl = document.getElementById('z-boxes-legend');
  const zTraceListEl = document.getElementById('z-trace-list');

  let state = {
    result: null,
    stepIndex: 0,
    maxStep: 0,
    playing: false,
    timerId: null,
  };

  function stopPlayback() {
    if (state.timerId !== null) {
      window.clearInterval(state.timerId);
      state.timerId = null;
    }
    state.playing = false;
    btnPlay.textContent = 'Play';
    btnPlay.setAttribute('aria-pressed', 'false');
  }

  function startPlayback() {
    if (!state.result || state.maxStep === 0) return;
    if (state.stepIndex >= state.maxStep) {
      state.stepIndex = 0;
    }
    stopPlayback();
    state.playing = true;
    btnPlay.textContent = 'Pause';
    btnPlay.setAttribute('aria-pressed', 'true');
    const speed = Number(speedSelect.value) || 1;
    const intervalMs = Math.max(90, Math.round(520 / speed));
    state.timerId = window.setInterval(() => {
      if (state.stepIndex >= state.maxStep) {
        stopPlayback();
        return;
      }
      state.stepIndex += 1;
      renderStepViews();
    }, intervalMs);
  }

  function computeOverlapCounts(textLength, patternLength, matches) {
    const counts = new Array(textLength).fill(0);
    for (const start of matches) {
      for (let k = 0; k < patternLength; k += 1) {
        if (start + k < textLength) counts[start + k] += 1;
      }
    }
    return counts;
  }

  function renderMatchBadges(container, matches, patternLength, algorithm) {
    if (!matches.length) {
      container.replaceChildren(el('span', 'empty-pill', 'No matches'));
      return;
    }
    const nodes = matches.map((pos) => {
      const btn = el('button', 'match-badge', `@${pos}..${pos + patternLength - 1}`);
      btn.type = 'button';
      btn.title = `Jump to ${algorithm} match at index ${pos}`;
      btn.addEventListener('click', () => {
        stopPlayback();
        if (algorithm === 'KMP') {
          const idx = state.result.kmp.steps.findIndex(
            (s) => s.action === 'match-found' && s.matchStart === pos,
          );
          if (idx >= 0) {
            state.stepIndex = idx + 1;
            renderStepViews();
          }
        } else {
          const targetI = state.result.z.offset + pos;
          let foundIdx = -1;
          for (let sIdx = 0; sIdx < state.result.z.steps.length; sIdx += 1) {
            if (state.result.z.steps[sIdx].i === targetI) foundIdx = sIdx;
          }
          if (foundIdx >= 0) {
            state.stepIndex = foundIdx + 1;
            renderStepViews();
          }
        }
      });
      return btn;
    });
    container.replaceChildren(...nodes);
  }

  function renderRibbon() {
    const { kmp } = state.result;
    const { text, pattern, matches } = kmp;
    if (!text.length) {
      matchTextRibbonEl.replaceChildren(el('span', 'empty-pill', 'Empty text input'));
      return;
    }
    if (text.length > MAX_RENDER_CELLS) {
      matchTextRibbonEl.replaceChildren(
        el(
          'span',
          'empty-pill',
          `Showing match badges only for large text (${text.length} chars; ribbon cap ${MAX_RENDER_CELLS}).`,
        ),
      );
      return;
    }
    const overlaps = computeOverlapCounts(text.length, pattern.length, matches);
    const cells = [];
    for (let i = 0; i < text.length; i += 1) {
      const depth = overlaps[i];
      const cell = el('div', 'ribbon-cell');
      if (depth === 1) cell.classList.add('is-match');
      if (depth > 1) cell.classList.add('is-overlap');
      cell.appendChild(el('span', 'cell-idx', String(i)));
      cell.appendChild(el('span', 'cell-char', formatPrintableChar(text[i])));
      if (depth > 1) {
        const tag = el('span', 'overlap-dot', `${depth}×`);
        tag.title = `Covered by ${depth} overlapping matches`;
        cell.appendChild(tag);
      }
      cells.push(cell);
    }
    matchTextRibbonEl.replaceChildren(...cells);
  }

  function renderKmpLps(activeStep) {
    const { pattern, lps } = state.result.kmp;
    if (!pattern.length) {
      kmpLpsTableEl.replaceChildren(el('span', 'empty-pill', 'Enter a non-empty pattern.'));
      return;
    }
    if (pattern.length > MAX_RENDER_CELLS) {
      kmpLpsTableEl.replaceChildren(
        el('span', 'empty-pill', `LPS table has ${pattern.length} entries (visual cap ${MAX_RENDER_CELLS}).`),
      );
      return;
    }

    const row = el('div', 'array-grid');
    for (let idx = 0; idx < pattern.length; idx += 1) {
      const cell = el('div', 'array-cell');
      if (activeStep && activeStep.phase === 'lps') {
        if (idx === activeStep.patternIndex) cell.classList.add('is-active');
        if (idx === activeStep.prefixLen) cell.classList.add('is-compare');
        if (idx === activeStep.writtenIndex) {
          cell.classList.add(activeStep.matched ? 'is-matched' : 'is-mismatch');
        }
      } else if (activeStep && activeStep.phase === 'search') {
        if (idx === activeStep.patternIndex) cell.classList.add('is-active');
        if (activeStep.action === 'fallback' && idx === activeStep.nextPatternIndex) {
          cell.classList.add('is-reuse');
        }
      }
      cell.appendChild(el('span', 'cell-idx', String(idx)));
      cell.appendChild(el('span', 'cell-char', formatPrintableChar(pattern[idx])));
      cell.appendChild(el('span', 'cell-val', String(lps[idx])));
      row.appendChild(cell);
    }
    kmpLpsTableEl.replaceChildren(row);
  }

  function renderKmpAlignment(activeStep) {
    const { text, pattern } = state.result.kmp;
    if (!pattern.length || !text.length) {
      kmpAlignmentViewEl.replaceChildren(el('span', 'empty-pill', 'No alignment to display.'));
      return;
    }
    if (text.length > MAX_RENDER_CELLS || pattern.length > MAX_RENDER_CELLS) {
      kmpAlignmentViewEl.replaceChildren(
        el('span', 'empty-pill', `Alignment view capped at ${MAX_RENDER_CELLS} chars.`),
      );
      return;
    }

    const alignment = activeStep && activeStep.phase === 'search' ? activeStep.alignment : 0;
    const textRow = el('div', 'align-row');
    const patRow = el('div', 'align-row');

    const totalCols = Math.max(text.length, alignment + pattern.length);
    for (let col = 0; col < totalCols; col += 1) {
      const tCell = el('div', 'align-cell');
      if (col < text.length) {
        tCell.appendChild(el('span', 'cell-idx', String(col)));
        tCell.appendChild(el('span', 'cell-char', formatPrintableChar(text[col])));
        if (activeStep && activeStep.phase === 'search' && col === activeStep.textIndex) {
          tCell.classList.add(activeStep.matched ? 'is-matched' : 'is-mismatch');
        }
      } else {
        tCell.classList.add('is-blank');
      }
      textRow.appendChild(tCell);

      const pIdx = col - alignment;
      const pCell = el('div', 'align-cell');
      if (pIdx >= 0 && pIdx < pattern.length) {
        pCell.appendChild(el('span', 'cell-char', formatPrintableChar(pattern[pIdx])));
        pCell.appendChild(el('span', 'cell-idx', `P${pIdx}`));
        if (activeStep && activeStep.phase === 'search') {
          if (activeStep.action === 'match-found') {
            pCell.classList.add('is-matched');
          } else if (pIdx === activeStep.patternIndex) {
            pCell.classList.add(activeStep.matched ? 'is-matched' : 'is-mismatch');
          } else if (pIdx < activeStep.patternIndex) {
            pCell.classList.add('is-prefix-ok');
          }
        }
      } else {
        pCell.classList.add('is-blank');
      }
      patRow.appendChild(pCell);
    }

    const wrapper = el('div', 'align-stack');
    wrapper.appendChild(el('div', 'align-label', `Text (n=${text.length})`));
    wrapper.appendChild(textRow);
    wrapper.appendChild(el('div', 'align-label', `Pattern (m=${pattern.length}) · Shift offset = ${alignment}`));
    wrapper.appendChild(patRow);
    kmpAlignmentViewEl.replaceChildren(wrapper);
  }

  function renderZTable(activeStep) {
    const { combined, zArray, zBoxes, offset, pattern } = state.result.z;
    const sentinelIndex = offset - 1;
    if (!combined.length) {
      zArrayTableEl.replaceChildren(el('span', 'empty-pill', 'Enter a non-empty pattern.'));
      zBoxesTrackEl.replaceChildren();
      zBoxesLegendEl.replaceChildren();
      return;
    }
    if (combined.length > MAX_RENDER_CELLS) {
      zArrayTableEl.replaceChildren(
        el(
          'span',
          'empty-pill',
          `Z-array has ${combined.length} entries (visual cap ${MAX_RENDER_CELLS}); ${zBoxes.length} Z-boxes computed.`,
        ),
      );
      zBoxesTrackEl.replaceChildren();
      zBoxesLegendEl.replaceChildren();
      return;
    }

    const activeBox =
      activeStep && activeStep.right >= activeStep.left && activeStep.left > 0
        ? { left: activeStep.left, right: activeStep.right }
        : null;

    const row = el('div', 'array-grid');
    for (let idx = 0; idx < combined.length; idx += 1) {
      const cell = el('div', 'array-cell');
      const isSep = idx === sentinelIndex;
      const isPattern = idx < sentinelIndex;
      const isMatchCell = idx >= offset && zArray[idx] === pattern.length;

      if (isSep) cell.classList.add('is-sentinel');
      if (isPattern) cell.classList.add('is-pattern-zone');
      if (isMatchCell) cell.classList.add('is-match-value');
      if (activeBox && idx >= activeBox.left && idx <= activeBox.right) {
        cell.classList.add('is-in-zbox');
      }
      if (activeStep) {
        if (idx === activeStep.i) cell.classList.add('is-active');
        if (idx === activeStep.compareIndexA || idx === activeStep.compareIndexB) {
          cell.classList.add(activeStep.matched ? 'is-matched' : 'is-mismatch');
        }
        if (activeStep.reusedFrom !== null && idx === activeStep.reusedFrom) {
          cell.classList.add('is-reuse');
        }
      }

      cell.appendChild(el('span', 'cell-idx', String(idx)));
      cell.appendChild(el('span', 'cell-char', formatPrintableChar(combined[idx], isSep)));
      cell.appendChild(el('span', 'cell-val', isSep ? '—' : String(zArray[idx])));
      row.appendChild(cell);
    }

    zArrayTableEl.replaceChildren(row);

    // Render stacked CSS Z-box range brackets aligned proportionally to combined.length
    const total = combined.length;
    const lanes = [];
    const maxVisibleBoxes = 16;
    const visibleBoxes = zBoxes.slice(0, maxVisibleBoxes);

    const laneById = new Map();
    for (const box of visibleBoxes) {
      let laneIdx = lanes.findIndex((end) => box.left > end);
      if (laneIdx === -1) {
        laneIdx = lanes.length;
        lanes.push(-1);
      }
      lanes[laneIdx] = box.right;
      laneById.set(box.id, laneIdx);
    }

    const bracketNodes = [];
    for (let laneIdx = 0; laneIdx < lanes.length; laneIdx += 1) {
      const lane = el('div', 'zbox-lane');
      for (const box of visibleBoxes) {
        if (laneById.get(box.id) !== laneIdx) continue;
        const leftPct = (box.left / total) * 100;
        const widthPct = ((box.right - box.left + 1) / total) * 100;
        const bracket = el('div', 'zbox-bracket');
        bracket.style.left = `${leftPct}%`;
        bracket.style.width = `${widthPct}%`;
        if (activeBox && activeBox.left === box.left && activeBox.right === box.right) {
          bracket.classList.add('is-active-box');
        }
        bracket.title = `Z-box #${box.id}: [${box.left}, ${box.right}] (len ${box.length})`;
        bracket.appendChild(el('span', 'zbox-bracket-label', `[${box.left},${box.right}]`));
        lane.appendChild(bracket);
      }
      bracketNodes.push(lane);
    }
    zBoxesTrackEl.replaceChildren(
      ...(bracketNodes.length
        ? bracketNodes
        : [el('span', 'empty-pill', 'No non-empty Z-boxes formed.')]),
    );

    const legendNodes = zBoxes.slice(0, 10).map((box) => {
      const pill = el('span', 'zbox-pill', `Z#${box.id} [${box.left}..${box.right}] (len ${box.length})`);
      if (activeBox && activeBox.left === box.left && activeBox.right === box.right) {
        pill.classList.add('is-active-box');
      }
      return pill;
    });
    if (zBoxes.length > 10) {
      legendNodes.push(el('span', 'empty-pill', `+${zBoxes.length - 10} more`));
    }
    zBoxesLegendEl.replaceChildren(...legendNodes);
  }

  function renderTraceLists() {
    const { kmp, z } = state.result;
    const sentinelIndex = z.offset - 1;

    const kmpItems = kmp.steps.slice(0, 150).map((step, idx) => {
      const btn = el('button', `trace-item trace-${step.action}`, '');
      btn.type = 'button';
      btn.dataset.step = String(idx + 1);
      btn.appendChild(el('span', 'trace-num', `#${step.step}`));
      btn.appendChild(el('span', 'trace-text', describeKmpStep(step)));
      btn.addEventListener('click', () => {
        stopPlayback();
        state.stepIndex = idx + 1;
        renderStepViews();
      });
      return btn;
    });
    if (kmp.steps.length > 150) {
      kmpItems.push(el('div', 'empty-pill', `Showing first 150 of ${kmp.steps.length} KMP steps.`));
    }
    kmpTraceListEl.replaceChildren(
      ...(kmpItems.length ? kmpItems : [el('div', 'empty-pill', 'No KMP steps recorded.')]),
    );

    const zItems = z.steps.slice(0, 150).map((step, idx) => {
      const btn = el('button', `trace-item trace-${step.action}`, '');
      btn.type = 'button';
      btn.dataset.step = String(idx + 1);
      btn.appendChild(el('span', 'trace-num', `#${step.step}`));
      btn.appendChild(el('span', 'trace-text', describeZStep(step, sentinelIndex)));
      btn.addEventListener('click', () => {
        stopPlayback();
        state.stepIndex = idx + 1;
        renderStepViews();
      });
      return btn;
    });
    if (z.steps.length > 150) {
      zItems.push(el('div', 'empty-pill', `Showing first 150 of ${z.steps.length} Z steps.`));
    }
    zTraceListEl.replaceChildren(
      ...(zItems.length ? zItems : [el('div', 'empty-pill', 'No Z-Algorithm steps recorded.')]),
    );
  }

  function highlightActiveTraceRow(container, stepIndex) {
    const prev = container.querySelector('.trace-item.is-current');
    if (prev) prev.classList.remove('is-current');
    if (stepIndex <= 0) return;
    const active = container.querySelector(`.trace-item[data-step="${stepIndex}"]`);
    if (active) {
      active.classList.add('is-current');
      active.scrollIntoView({ block: 'nearest' });
    }
  }

  function renderStepViews() {
    const { kmp, z } = state.result;
    const sentinelIndex = z.offset - 1;
    const s = state.stepIndex;

    const kmpStep = s > 0 ? kmp.steps[Math.min(s - 1, kmp.steps.length - 1)] : null;
    const zStep = s > 0 ? z.steps[Math.min(s - 1, z.steps.length - 1)] : null;

    stepScrubber.max = String(state.maxStep);
    stepScrubber.value = String(s);
    stepReadout.textContent = `Step ${s} / ${state.maxStep}`;

    kmpStepMetaEl.textContent = kmpStep
      ? `Step ${Math.min(s, kmp.steps.length)} / ${kmp.steps.length} · Comparisons: ${kmpStep.comparisons}`
      : `0 / ${kmp.steps.length} steps · Total comparisons: ${kmp.comparisons}`;
    kmpStepDetailEl.textContent = describeKmpStep(kmpStep);

    zStepMetaEl.textContent = zStep
      ? `Step ${Math.min(s, z.steps.length)} / ${z.steps.length} · Comparisons: ${zStep.comparisons}`
      : `0 / ${z.steps.length} steps · Total comparisons: ${z.comparisons}`;
    zStepDetailEl.textContent = describeZStep(zStep, sentinelIndex);

    renderKmpLps(kmpStep);
    renderKmpAlignment(kmpStep);
    renderZTable(zStep);

    highlightActiveTraceRow(kmpTraceListEl, Math.min(s, kmp.steps.length));
    highlightActiveTraceRow(zTraceListEl, Math.min(s, z.steps.length));
  }

  function runMatcher() {
    stopPlayback();
    const text = textInput.value;
    const pattern = patternInput.value;
    const result = matcher.compareAlgorithms(text, pattern, { trace: true, maxSteps: DEFAULT_MAX_STEPS });
    state.result = result;
    state.maxStep = Math.max(result.kmp.steps.length, result.z.steps.length);
    state.stepIndex = state.maxStep > 0 ? state.maxStep : 0;

    if (!pattern.length) {
      statusBanner.textContent = 'Enter a non-empty pattern to compute LPS, Z-array, and exact match offsets.';
      statusBanner.classList.add('is-warn');
    } else if (result.kmp.stepsTruncated || result.z.stepsTruncated) {
      statusBanner.textContent = `Matches are exact for full input; step trace capped at ${DEFAULT_MAX_STEPS} steps for responsiveness.`;
      statusBanner.classList.add('is-warn');
    } else {
      statusBanner.textContent = `Linear scan complete — O(${text.length} + ${pattern.length}) · Exact case-sensitive match · Sentinel: ${formatPrintableChar(result.z.separator, true)}`;
      statusBanner.classList.remove('is-warn');
    }

    matchCountEl.textContent = String(result.kmp.matches.length);
    parityBadgeEl.textContent = result.parity ? 'PARITY OK' : 'MISMATCH';
    parityBadgeEl.classList.toggle('is-bad', !result.parity);

    kmpCmpTotalEl.textContent = String(result.kmp.comparisons);
    kmpCmpBreakdownEl.textContent = `LPS: ${result.kmp.lpsComparisons} · Scan: ${result.kmp.searchComparisons}`;

    zCmpTotalEl.textContent = String(result.z.comparisons);
    zCmpBreakdownEl.textContent = `Z-boxes: ${result.z.zBoxes.length} · Reused: ${result.z.reusedPositions}`;

    naiveCmpBoundEl.textContent = String(result.naiveMaxComparisons);
    const delta = result.comparisonDelta;
    efficiencyDeltaEl.textContent =
      delta === 0 ? 'Equal comparisons' : delta > 0 ? `Z saved ${delta}` : `KMP saved ${Math.abs(delta)}`;

    renderRibbon();
    renderMatchBadges(kmpMatchBadgesEl, result.kmp.matches, pattern.length, 'KMP');
    renderMatchBadges(zMatchBadgesEl, result.z.matches, pattern.length, 'Z');
    renderTraceLists();
    renderStepViews();
  }

  runBtn.addEventListener('click', runMatcher);
  textInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') runMatcher();
  });
  patternInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') runMatcher();
  });

  presetRow.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-preset]');
    if (!btn) return;
    const preset = PRESETS[btn.dataset.preset];
    if (!preset) return;
    textInput.value = preset.text;
    patternInput.value = preset.pattern;
    runMatcher();
  });

  btnReset.addEventListener('click', () => {
    stopPlayback();
    state.stepIndex = 0;
    renderStepViews();
  });
  btnPrev.addEventListener('click', () => {
    stopPlayback();
    state.stepIndex = Math.max(0, state.stepIndex - 1);
    renderStepViews();
  });
  btnNext.addEventListener('click', () => {
    stopPlayback();
    state.stepIndex = Math.min(state.maxStep, state.stepIndex + 1);
    renderStepViews();
  });
  btnEnd.addEventListener('click', () => {
    stopPlayback();
    state.stepIndex = state.maxStep;
    renderStepViews();
  });
  btnPlay.addEventListener('click', () => {
    if (state.playing) {
      stopPlayback();
    } else {
      startPlayback();
    }
  });
  stepScrubber.addEventListener('input', () => {
    stopPlayback();
    state.stepIndex = Number(stepScrubber.value) || 0;
    renderStepViews();
  });
  speedSelect.addEventListener('change', () => {
    if (state.playing) startPlayback();
  });

  runMatcher();
}

if (typeof document !== 'undefined' && document.getElementById('kmp-z-app')) {
  mountBrowserApp();
}

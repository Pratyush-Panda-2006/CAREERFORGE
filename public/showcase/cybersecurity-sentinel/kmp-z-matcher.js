/**
 * Cybersecurity Sentinel — Linear-Time Pattern Matching Engine
 * Implements Knuth-Morris-Pratt (LPS prefix table) and Z-Algorithm (Z-box array)
 * in strict O(n + m) time with step-by-step comparison tracing and UI bindings.
 */

const DEFAULT_MAX_TRACE_STEPS = 1200;
const NAIVE_BASELINE_MAX_WORK = 250000;
const SENTINEL_CANDIDATES = [
  '\u0000',
  '\u0001',
  '\u0002',
  '\u0003',
  '\u001f',
  '\uE000',
  '\uE001',
  '\uE002',
  '\uF8FF',
];

function nowMs() {
  if (typeof globalThis.performance?.now === 'function') {
    return globalThis.performance.now();
  }
  return Date.now();
}

function assertString(value, name) {
  if (typeof value !== 'string') {
    throw new TypeError(`Expected "${name}" to be a string, received ${typeof value}.`);
  }
}

function arraysEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function chooseSentinel(text, pattern) {
  for (const candidate of SENTINEL_CANDIDATES) {
    if (!text.includes(candidate) && !pattern.includes(candidate)) {
      return candidate;
    }
  }
  // Fallback across the Unicode Private Use Area.
  for (let code = 0xe003; code <= 0xf8fe; code += 1) {
    const ch = String.fromCharCode(code);
    if (!text.includes(ch) && !pattern.includes(ch)) {
      return ch;
    }
  }
  return '\uFFFF';
}

function displayChar(ch, sentinel = null) {
  if (sentinel !== null && ch === sentinel) return '␀';
  if (ch === ' ') return '␣';
  if (ch === '\t') return '⇥';
  if (ch === '\n') return '↵';
  if (ch === '\r') return '⏎';
  const code = ch.charCodeAt(0);
  if (code < 0x20 || code === 0x7f) return '·';
  return ch;
}

function countNaiveComparisons(text, pattern) {
  const n = text.length;
  const m = pattern.length;
  if (m === 0 || m > n) return 0;
  if (n * m > NAIVE_BASELINE_MAX_WORK) return null;

  let comparisons = 0;
  for (let i = 0; i <= n - m; i += 1) {
    for (let j = 0; j < m; j += 1) {
      comparisons += 1;
      if (text[i + j] !== pattern[j]) {
        break;
      }
    }
  }
  return comparisons;
}

export class CybersecuritySentinelLinearMatcher {
  /**
   * Computes the LPS (Longest Proper Prefix which is also a Suffix) array in O(m).
   * @param {string} pattern
   * @returns {number[]}
   */
  computeLps(pattern) {
    assertString(pattern, 'pattern');
    return this._computeLpsInternal(pattern, false, 0).lps;
  }

  _computeLpsInternal(pattern, recordSteps = false, maxSteps = DEFAULT_MAX_TRACE_STEPS) {
    const m = pattern.length;
    const lps = new Array(m).fill(0);
    const steps = [];
    let truncated = false;
    let comparisons = 0;

    const pushStep = (step) => {
      if (!recordSteps) return;
      if (steps.length < maxSteps) {
        steps.push(step);
      } else {
        truncated = true;
      }
    };

    if (m === 0) {
      return { lps, comparisons, steps, truncated };
    }

    let len = 0;
    let i = 1;

    if (recordSteps) {
      pushStep({
        phase: 'lps',
        i: 0,
        j: 0,
        len: 0,
        textIndex: -1,
        patternIndex: 0,
        comparedIndices: [0],
        outcome: 'init',
        comparisons: 0,
        lpsComparisons: 0,
        scanComparisons: 0,
        lpsSnapshot: lps.slice(),
        matches: [],
        explanation: `Initialize LPS[0] = 0 for pattern[0] = "${displayChar(pattern[0])}".`,
      });
    }

    while (i < m) {
      comparisons += 1;
      const isMatch = pattern[i] === pattern[len];

      if (isMatch) {
        len += 1;
        lps[i] = len;
        if (recordSteps) {
          pushStep({
            phase: 'lps',
            i,
            j: len - 1,
            len,
            textIndex: -1,
            patternIndex: i,
            comparedIndices: [len - 1, i],
            outcome: 'match',
            comparisons,
            lpsComparisons: comparisons,
            scanComparisons: 0,
            lpsSnapshot: lps.slice(),
            matches: [],
            explanation: `LPS match: P[${i}] ("${displayChar(pattern[i])}") === P[${len - 1}] ("${displayChar(pattern[len - 1])}") → LPS[${i}] = ${len}.`,
          });
        }
        i += 1;
      } else if (len !== 0) {
        const previousLen = len;
        len = lps[len - 1];
        if (recordSteps) {
          pushStep({
            phase: 'lps',
            i,
            j: previousLen,
            len,
            textIndex: -1,
            patternIndex: i,
            comparedIndices: [previousLen, i],
            outcome: 'fallback',
            comparisons,
            lpsComparisons: comparisons,
            scanComparisons: 0,
            lpsSnapshot: lps.slice(),
            matches: [],
            explanation: `LPS mismatch: P[${i}] ("${displayChar(pattern[i])}") !== P[${previousLen}] ("${displayChar(pattern[previousLen])}") → fall back len: ${previousLen} → LPS[${previousLen - 1}] = ${len}.`,
          });
        }
      } else {
        lps[i] = 0;
        if (recordSteps) {
          pushStep({
            phase: 'lps',
            i,
            j: 0,
            len: 0,
            textIndex: -1,
            patternIndex: i,
            comparedIndices: [0, i],
            outcome: 'mismatch',
            comparisons,
            lpsComparisons: comparisons,
            scanComparisons: 0,
            lpsSnapshot: lps.slice(),
            matches: [],
            explanation: `LPS mismatch at len = 0: P[${i}] ("${displayChar(pattern[i])}") !== P[0] ("${displayChar(pattern[0])}") → LPS[${i}] = 0.`,
          });
        }
        i += 1;
      }
    }

    return { lps, comparisons, steps, truncated };
  }

  /**
   * Executes Knuth-Morris-Pratt exact pattern search in O(n + m).
   * @param {string} text
   * @param {string} pattern
   */
  searchKmp(text, pattern) {
    assertString(text, 'text');
    assertString(pattern, 'pattern');
    const started = nowMs();

    const n = text.length;
    const m = pattern.length;
    if (m === 0) {
      return {
        algorithm: 'KMP',
        text,
        pattern,
        matches: [],
        lps: [],
        comparisons: 0,
        lpsComparisons: 0,
        scanComparisons: 0,
        elapsedMs: nowMs() - started,
      };
    }

    const { lps, comparisons: lpsComparisons } = this._computeLpsInternal(pattern, false, 0);
    const matches = [];
    let scanComparisons = 0;
    let i = 0;
    let j = 0;

    while (i < n) {
      scanComparisons += 1;
      if (text[i] === pattern[j]) {
        i += 1;
        j += 1;
        if (j === m) {
          matches.push(i - j);
          j = lps[j - 1];
        }
      } else if (j !== 0) {
        j = lps[j - 1];
      } else {
        i += 1;
      }
    }

    return {
      algorithm: 'KMP',
      text,
      pattern,
      matches,
      lps,
      comparisons: lpsComparisons + scanComparisons,
      lpsComparisons,
      scanComparisons,
      elapsedMs: nowMs() - started,
    };
  }

  /**
   * Produces bounded step-by-step trace records for KMP visualization.
   * @param {string} text
   * @param {string} pattern
   * @param {number} [maxSteps=1200]
   */
  traceKmp(text, pattern, maxSteps = DEFAULT_MAX_TRACE_STEPS) {
    assertString(text, 'text');
    assertString(pattern, 'pattern');
    const started = nowMs();
    const limit = Math.max(1, Number.isFinite(maxSteps) ? Math.floor(maxSteps) : DEFAULT_MAX_TRACE_STEPS);

    const n = text.length;
    const m = pattern.length;
    if (m === 0) {
      return {
        algorithm: 'KMP',
        text,
        pattern,
        matches: [],
        lps: [],
        comparisons: 0,
        lpsComparisons: 0,
        scanComparisons: 0,
        elapsedMs: nowMs() - started,
        steps: [],
        truncated: false,
      };
    }

    const lpsRun = this._computeLpsInternal(pattern, true, limit);
    const { lps, comparisons: lpsComparisons } = lpsRun;
    const steps = lpsRun.steps;
    let truncated = lpsRun.truncated;
    const matches = [];
    let scanComparisons = 0;

    const pushStep = (step) => {
      if (steps.length < limit) {
        steps.push(step);
      } else {
        truncated = true;
      }
    };

    let i = 0;
    let j = 0;

    while (i < n) {
      scanComparisons += 1;
      const totalComparisons = lpsComparisons + scanComparisons;
      const isMatch = text[i] === pattern[j];

      if (isMatch) {
        const matchedTextIndex = i;
        const matchedPatternIndex = j;
        i += 1;
        j += 1;

        if (j === m) {
          const startPos = i - j;
          const nextJ = lps[j - 1];
          matches.push(startPos);
          pushStep({
            phase: 'scan',
            i: matchedTextIndex,
            j: matchedPatternIndex,
            alignStart: startPos,
            textIndex: matchedTextIndex,
            patternIndex: matchedPatternIndex,
            nextJ,
            outcome: 'found',
            comparisons: totalComparisons,
            lpsComparisons,
            scanComparisons,
            lpsSnapshot: lps.slice(),
            matches: matches.slice(),
            explanation: `MATCH at index ${startPos}! T[${matchedTextIndex}] === P[${matchedPatternIndex}] completes signature. Resume with j = LPS[${m - 1}] = ${nextJ}.`,
          });
          j = nextJ;
        } else {
          pushStep({
            phase: 'scan',
            i: matchedTextIndex,
            j: matchedPatternIndex,
            alignStart: matchedTextIndex - matchedPatternIndex,
            textIndex: matchedTextIndex,
            patternIndex: matchedPatternIndex,
            nextJ: j,
            outcome: 'match',
            comparisons: totalComparisons,
            lpsComparisons,
            scanComparisons,
            lpsSnapshot: lps.slice(),
            matches: matches.slice(),
            explanation: `Match: T[${matchedTextIndex}] ("${displayChar(text[matchedTextIndex])}") === P[${matchedPatternIndex}] ("${displayChar(pattern[matchedPatternIndex])}") → advance i = ${i}, j = ${j}.`,
          });
        }
      } else if (j !== 0) {
        const prevJ = j;
        j = lps[j - 1];
        pushStep({
          phase: 'scan',
          i,
          j: prevJ,
          alignStart: i - prevJ,
          textIndex: i,
          patternIndex: prevJ,
          nextJ: j,
          outcome: 'fallback',
          comparisons: totalComparisons,
          lpsComparisons,
          scanComparisons,
          lpsSnapshot: lps.slice(),
          matches: matches.slice(),
          explanation: `Mismatch: T[${i}] ("${displayChar(text[i])}") !== P[${prevJ}] ("${displayChar(pattern[prevJ])}") → skip via LPS[${prevJ - 1}], shift j: ${prevJ} → ${j} (i stays at ${i}).`,
        });
      } else {
        pushStep({
          phase: 'scan',
          i,
          j: 0,
          alignStart: i,
          textIndex: i,
          patternIndex: 0,
          nextJ: 0,
          outcome: 'mismatch',
          comparisons: totalComparisons,
          lpsComparisons,
          scanComparisons,
          lpsSnapshot: lps.slice(),
          matches: matches.slice(),
          explanation: `Mismatch at j = 0: T[${i}] ("${displayChar(text[i])}") !== P[0] ("${displayChar(pattern[0])}") → advance i = ${i + 1}.`,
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
      comparisons: lpsComparisons + scanComparisons,
      lpsComparisons,
      scanComparisons,
      elapsedMs: nowMs() - started,
      steps,
      truncated,
    };
  }

  /**
   * Computes the Z-array in strict O(n) time using the [L, R] Z-box window.
   * Convention: z[0] = 0.
   * @param {string} str
   * @returns {number[]}
   */
  computeZArray(str) {
    assertString(str, 'str');
    return this._computeZInternal(str, false, 0, -1, null).zArray;
  }

  _computeZInternal(
    str,
    recordSteps = false,
    maxSteps = DEFAULT_MAX_TRACE_STEPS,
    patternLength = -1,
    sentinel = null
  ) {
    const n = str.length;
    const zArray = new Array(n).fill(0);
    const steps = [];
    let truncated = false;
    let comparisons = 0;
    let zBoxCopies = 0;

    const pushStep = (step) => {
      if (!recordSteps) return;
      if (steps.length < maxSteps) {
        steps.push(step);
      } else {
        truncated = true;
      }
    };

    if (n === 0) {
      return { zArray, comparisons, zBoxCopies, steps, truncated };
    }

    let l = 0;
    let r = 0;

    if (recordSteps) {
      pushStep({
        i: 0,
        l: 0,
        r: 0,
        compareA: -1,
        compareB: -1,
        outcome: 'init',
        comparisons: 0,
        zBoxCopies: 0,
        zSnapshot: zArray.slice(),
        matches: [],
        explanation: `Initialize Z[0] = 0 and Z-box [L=0, R=0] over concatenated string of length ${n}.`,
      });
    }

    const matches = [];

    for (let i = 1; i < n; i += 1) {
      if (i <= r) {
        const k = i - l;
        const remaining = r - i + 1;
        if (zArray[k] < remaining) {
          zArray[i] = zArray[k];
          zBoxCopies += 1;

          const isFound = patternLength > 0 && i > patternLength && zArray[i] === patternLength;
          if (isFound) {
            matches.push(i - patternLength - 1);
          }

          if (recordSteps) {
            pushStep({
              i,
              k,
              l,
              r,
              compareA: -1,
              compareB: -1,
              outcome: isFound ? 'found' : 'zbox-copy',
              comparisons,
              zBoxCopies,
              zSnapshot: zArray.slice(),
              matches: matches.slice(),
              explanation: isFound
                ? `O(1) Z-box copy: Z[${i}] = Z[${k}] = ${zArray[i]} === m → MATCH at text index ${i - patternLength - 1}!`
                : `O(1) Z-box copy: i=${i} is inside [${l}, ${r}] and Z[${k}]=${zArray[k]} < ${remaining} → set Z[${i}] = ${zArray[i]} (0 char comparisons).`,
            });
          }
          continue;
        }
        // Start extending from current right boundary r.
        zArray[i] = remaining;
      }

      const startBox = i > r ? 'fresh' : 'extend';
      while (i + zArray[i] < n) {
        const a = zArray[i];
        const b = i + zArray[i];
        comparisons += 1;
        const equal = str[a] === str[b];

        if (equal) {
          zArray[i] += 1;
          if (recordSteps) {
            pushStep({
              i,
              l,
              r,
              compareA: a,
              compareB: b,
              outcome: startBox === 'extend' ? 'zbox-extend' : 'match',
              comparisons,
              zBoxCopies,
              zSnapshot: zArray.slice(),
              matches: matches.slice(),
              explanation: `Compare S[${a}] ("${displayChar(str[a], sentinel)}") === S[${b}] ("${displayChar(str[b], sentinel)}") → ${startBox === 'extend' ? 'extend Z-box' : 'advance'} Z[${i}] = ${zArray[i]}.`,
            });
          }
        } else {
          if (recordSteps) {
            pushStep({
              i,
              l,
              r,
              compareA: a,
              compareB: b,
              outcome: 'mismatch',
              comparisons,
              zBoxCopies,
              zSnapshot: zArray.slice(),
              matches: matches.slice(),
              explanation: `Mismatch: S[${a}] ("${displayChar(str[a], sentinel)}") !== S[${b}] ("${displayChar(str[b], sentinel)}") → finalize Z[${i}] = ${zArray[i]}.`,
            });
          }
          break;
        }
      }

      if (i + zArray[i] - 1 > r) {
        l = i;
        r = i + zArray[i] - 1;
      }

      if (patternLength > 0 && i > patternLength && zArray[i] === patternLength) {
        const startPos = i - patternLength - 1;
        matches.push(startPos);
        if (recordSteps) {
          pushStep({
            i,
            l,
            r,
            compareA: -1,
            compareB: -1,
            outcome: 'found',
            comparisons,
            zBoxCopies,
            zSnapshot: zArray.slice(),
            matches: matches.slice(),
            explanation: `MATCH at text index ${startPos}! Z[${i}] = ${zArray[i]} equals pattern length m = ${patternLength}. Active Z-box: [${l}, ${r}].`,
          });
        }
      } else if (i + zArray[i] >= n && recordSteps) {
        pushStep({
          i,
          l,
          r,
          compareA: -1,
          compareB: -1,
          outcome: 'boundary',
          comparisons,
          zBoxCopies,
          zSnapshot: zArray.slice(),
          matches: matches.slice(),
          explanation: `Reached end of concatenated string at i = ${i} → finalize Z[${i}] = ${zArray[i]}. Active Z-box: [${l}, ${r}].`,
        });
      }
    }

    return { zArray, comparisons, zBoxCopies, steps, truncated };
  }

  /**
   * Executes Z-Algorithm exact pattern search in O(n + m).
   * Dynamically picks a sentinel absent from both text and pattern.
   * @param {string} text
   * @param {string} pattern
   */
  searchZ(text, pattern) {
    assertString(text, 'text');
    assertString(pattern, 'pattern');
    const started = nowMs();

    const m = pattern.length;
    if (m === 0) {
      return {
        algorithm: 'Z',
        text,
        pattern,
        sentinel: null,
        combined: text,
        matches: [],
        zArray: [],
        comparisons: 0,
        zBoxCopies: 0,
        elapsedMs: nowMs() - started,
      };
    }

    const sentinel = chooseSentinel(text, pattern);
    const combined = `${pattern}${sentinel}${text}`;
    const { zArray, comparisons, zBoxCopies } = this._computeZInternal(
      combined,
      false,
      0,
      m,
      sentinel
    );
    const matches = [];

    for (let i = m + 1; i < zArray.length; i += 1) {
      if (zArray[i] === m) {
        matches.push(i - m - 1);
      }
    }

    return {
      algorithm: 'Z',
      text,
      pattern,
      sentinel,
      combined,
      matches,
      zArray,
      comparisons,
      zBoxCopies,
      elapsedMs: nowMs() - started,
    };
  }

  /**
   * Produces bounded step-by-step trace records for Z-Algorithm visualization.
   * @param {string} text
   * @param {string} pattern
   * @param {number} [maxSteps=1200]
   */
  traceZ(text, pattern, maxSteps = DEFAULT_MAX_TRACE_STEPS) {
    assertString(text, 'text');
    assertString(pattern, 'pattern');
    const started = nowMs();
    const limit = Math.max(1, Number.isFinite(maxSteps) ? Math.floor(maxSteps) : DEFAULT_MAX_TRACE_STEPS);

    const m = pattern.length;
    if (m === 0) {
      return {
        algorithm: 'Z',
        text,
        pattern,
        sentinel: null,
        combined: text,
        matches: [],
        zArray: [],
        comparisons: 0,
        zBoxCopies: 0,
        elapsedMs: nowMs() - started,
        steps: [],
        truncated: false,
      };
    }

    const sentinel = chooseSentinel(text, pattern);
    const combined = `${pattern}${sentinel}${text}`;
    const { zArray, comparisons, zBoxCopies, steps, truncated } = this._computeZInternal(
      combined,
      true,
      limit,
      m,
      sentinel
    );
    const matches = [];

    for (let i = m + 1; i < zArray.length; i += 1) {
      if (zArray[i] === m) {
        matches.push(i - m - 1);
      }
    }

    return {
      algorithm: 'Z',
      text,
      pattern,
      sentinel,
      combined,
      matches,
      zArray,
      comparisons,
      zBoxCopies,
      elapsedMs: nowMs() - started,
      steps,
      truncated,
    };
  }

  /**
   * Runs both KMP and Z-Algorithm with step traces and parity verification.
   * @param {string} text
   * @param {string} pattern
   * @param {number} [maxSteps=1200]
   */
  compare(text, pattern, maxSteps = DEFAULT_MAX_TRACE_STEPS) {
    assertString(text, 'text');
    assertString(pattern, 'pattern');

    const kmp = this.traceKmp(text, pattern, maxSteps);
    const z = this.traceZ(text, pattern, maxSteps);
    const naiveComparisons = countNaiveComparisons(text, pattern);
    const parity = arraysEqual(kmp.matches, z.matches);

    return {
      text,
      pattern,
      matches: kmp.matches,
      parity,
      kmp,
      z,
      naiveComparisons,
    };
  }
}

/* ============================================================================
 * Browser UI Controller (guarded so node:test imports stay completely pure)
 * ============================================================================ */

const THREAT_PRESETS = [
  {
    id: 'syn-burst',
    label: 'SYN Flood Overlap',
    text: 'SYN-ACK-SYN-ACK-SYN-ACK-RST',
    pattern: 'SYN-ACK-SYN',
  },
  {
    id: 'sqli-probe',
    label: 'SQLi Probe',
    text: 'GET /auth?id=1OR1OR1OR1&ok=1',
    pattern: 'OR1OR1',
  },
  {
    id: 'worst-case',
    label: 'Worst-Case Naive',
    text: 'AAAAAAAAAAAAAAAAAAAAAB',
    pattern: 'AAAAAB',
  },
  {
    id: 'classic-kmp',
    label: 'Classic LPS Cascade',
    text: 'ABABDABACDABABCABAB',
    pattern: 'ABABCABAB',
  },
  {
    id: 'sentinel-stress',
    label: 'Sentinel Char Stress',
    text: 'log$#A$#A$#B%$#A$#A',
    pattern: '$#A$#A',
  },
  {
    id: 'no-match',
    label: 'Clean Baseline',
    text: 'TLS1.3:HANDSHAKE:OK:CERT_VALID',
    pattern: 'EXPLOIT',
  },
];

function createEl(tag, className = '', text = null) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== null) el.textContent = text;
  return el;
}

function initMatcherUI() {
  const root = document.querySelector('[data-kmp-z-app]');
  if (!root) return;

  const matcher = new CybersecuritySentinelLinearMatcher();

  const els = {
    textInput: document.getElementById('textInput'),
    patternInput: document.getElementById('patternInput'),
    caseToggle: document.getElementById('caseSensitiveToggle'),
    runBtn: document.getElementById('runBtn'),
    presetStrip: document.getElementById('presetStrip'),
    prevBtn: document.getElementById('prevBtn'),
    playBtn: document.getElementById('playBtn'),
    nextBtn: document.getElementById('nextBtn'),
    resetBtn: document.getElementById('resetBtn'),
    speedRange: document.getElementById('speedRange'),
    speedValue: document.getElementById('speedValue'),
    stepScrubber: document.getElementById('stepScrubber'),
    stepLabel: document.getElementById('stepLabel'),
    truncatedNotice: document.getElementById('truncatedNotice'),

    // Telemetry KPIs
    parityBadge: document.getElementById('parityBadge'),
    totalMatchesKpi: document.getElementById('totalMatchesKpi'),
    kmpCompKpi: document.getElementById('kmpCompKpi'),
    zCompKpi: document.getElementById('zCompKpi'),
    naiveSavingsKpi: document.getElementById('naiveSavingsKpi'),

    // Highlighted text tape
    textMatchTape: document.getElementById('textMatchTape'),
    matchPositions: document.getElementById('matchPositions'),

    // KMP card
    kmpPhaseBadge: document.getElementById('kmpPhaseBadge'),
    kmpLpsTable: document.getElementById('kmpLpsTable'),
    kmpAlignmentTape: document.getElementById('kmpAlignmentTape'),
    kmpPrepCount: document.getElementById('kmpPrepCount'),
    kmpScanCount: document.getElementById('kmpScanCount'),
    kmpTotalCount: document.getElementById('kmpTotalCount'),
    kmpNarration: document.getElementById('kmpNarration'),

    // Z card
    zBoxBadge: document.getElementById('zBoxBadge'),
    zArrayTape: document.getElementById('zArrayTape'),
    zSentinelNote: document.getElementById('zSentinelNote'),
    zCharCount: document.getElementById('zCharCount'),
    zCopyCount: document.getElementById('zCopyCount'),
    zTotalCount: document.getElementById('zTotalCount'),
    zNarration: document.getElementById('zNarration'),

    // Benchmark & match window table
    benchBars: document.getElementById('benchBars'),
    matchTableBody: document.getElementById('matchTableBody'),
    matchEmptyState: document.getElementById('matchEmptyState'),
    errorBanner: document.getElementById('errorBanner'),
  };

  let state = {
    result: null,
    stepIndex: 0,
    maxStepIndex: 0,
    playing: false,
    timerId: null,
    selectedMatch: null,
  };

  function stopPlayback() {
    state.playing = false;
    if (state.timerId !== null) {
      window.clearInterval(state.timerId);
      state.timerId = null;
    }
    if (els.playBtn) {
      els.playBtn.textContent = 'Play';
      els.playBtn.setAttribute('aria-pressed', 'false');
    }
  }

  function stepIntervalMs() {
    const speed = Number(els.speedRange?.value || 4);
    return Math.round(920 / Math.max(1, speed));
  }

  function startPlayback() {
    if (!state.result) return;
    if (state.stepIndex >= state.maxStepIndex) {
      state.stepIndex = 0;
    }
    state.playing = true;
    els.playBtn.textContent = 'Pause';
    els.playBtn.setAttribute('aria-pressed', 'true');
    if (state.timerId !== null) window.clearInterval(state.timerId);
    state.timerId = window.setInterval(() => {
      if (state.stepIndex >= state.maxStepIndex) {
        stopPlayback();
        return;
      }
      state.stepIndex += 1;
      renderStepFrame();
    }, stepIntervalMs());
  }

  function getActiveKmpStep() {
    const steps = state.result?.kmp.steps || [];
    if (steps.length === 0) return null;
    return steps[Math.min(state.stepIndex, steps.length - 1)];
  }

  function getActiveZStep() {
    const steps = state.result?.z.steps || [];
    if (steps.length === 0) return null;
    return steps[Math.min(state.stepIndex, steps.length - 1)];
  }

  function computeOverlapMask(textLength, patternLength, matches) {
    const coverage = new Array(textLength).fill(0);
    if (patternLength === 0) return coverage;
    for (const start of matches) {
      for (let idx = start; idx < start + patternLength && idx < textLength; idx += 1) {
        coverage[idx] += 1;
      }
    }
    return coverage;
  }

  function renderTextMatchTape() {
    const container = els.textMatchTape;
    container.replaceChildren();

    const { text, pattern, matches } = state.result;
    const m = pattern.length;
    const coverage = computeOverlapMask(text.length, m, matches);
    const kmpStep = getActiveKmpStep();
    const activeTextIdx = kmpStep && kmpStep.phase === 'scan' ? kmpStep.textIndex : -1;

    if (text.length === 0) {
      container.appendChild(createEl('span', 'empty-tape-note', 'Payload stream is empty.'));
      return;
    }

    const fragment = document.createDocumentFragment();
    for (let i = 0; i < text.length; i += 1) {
      const cell = createEl('div', 'tape-cell text-cell');
      if (coverage[i] === 1) cell.classList.add('is-matched');
      if (coverage[i] > 1) cell.classList.add('is-matched', 'is-overlap');
      if (state.selectedMatch !== null && i >= state.selectedMatch && i < state.selectedMatch + m) {
        cell.classList.add('is-selected-match');
      }
      if (i === activeTextIdx) {
        cell.classList.add('is-active');
        if (kmpStep.outcome === 'mismatch' || kmpStep.outcome === 'fallback') {
          cell.classList.add('is-mismatch');
        } else if (kmpStep.outcome === 'match' || kmpStep.outcome === 'found') {
          cell.classList.add('is-match-pulse');
        }
      }

      cell.appendChild(createEl('span', 'cell-index', String(i)));
      cell.appendChild(createEl('span', 'cell-char', displayChar(text[i])));
      if (coverage[i] > 1) {
        cell.title = `Index ${i}: covered by ${coverage[i]} overlapping matches`;
      } else {
        cell.title = `Index ${i}: "${text[i]}"`;
      }
      fragment.appendChild(cell);
    }
    container.appendChild(fragment);
  }

  function renderMatchBadges() {
    els.matchPositions.replaceChildren();
    const { matches, pattern } = state.result;

    if (matches.length === 0) {
      els.matchPositions.appendChild(createEl('span', 'no-match-pill', 'No threat signature matches found'));
      return;
    }

    const fragment = document.createDocumentFragment();
    for (let idx = 0; idx < matches.length; idx += 1) {
      const start = matches[idx];
      const overlapsPrev = idx > 0 && start < matches[idx - 1] + pattern.length;
      const badge = createEl('button', 'match-badge');
      badge.type = 'button';
      if (overlapsPrev) badge.classList.add('is-overlap-badge');
      if (state.selectedMatch === start) badge.classList.add('is-selected');
      badge.textContent = overlapsPrev
        ? `@${start}–${start + pattern.length - 1} (overlap)`
        : `@${start}–${start + pattern.length - 1}`;
      badge.addEventListener('click', () => {
        state.selectedMatch = state.selectedMatch === start ? null : start;
        renderTextMatchTape();
        renderMatchBadges();
      });
      fragment.appendChild(badge);
    }
    els.matchPositions.appendChild(fragment);
  }

  function renderKmpPanel() {
    const { kmp, pattern, text } = state.result;
    const step = getActiveKmpStep();
    const lpsValues = step ? step.lpsSnapshot : kmp.lps;

    // Phase badge
    if (!step) {
      els.kmpPhaseBadge.textContent = 'IDLE';
      els.kmpPhaseBadge.className = 'phase-pill';
    } else if (step.phase === 'lps') {
      els.kmpPhaseBadge.textContent = 'PHASE 1 · BUILD LPS';
      els.kmpPhaseBadge.className = 'phase-pill phase-lps';
    } else if (step.outcome === 'found') {
      els.kmpPhaseBadge.textContent = 'PHASE 2 · MATCH FOUND';
      els.kmpPhaseBadge.className = 'phase-pill phase-found';
    } else {
      els.kmpPhaseBadge.textContent = 'PHASE 2 · SCAN TEXT';
      els.kmpPhaseBadge.className = 'phase-pill phase-scan';
    }

    // LPS table
    els.kmpLpsTable.replaceChildren();
    if (pattern.length === 0) {
      els.kmpLpsTable.appendChild(createEl('span', 'empty-tape-note', 'Enter a non-empty signature pattern.'));
    } else {
      const frag = document.createDocumentFragment();
      for (let idx = 0; idx < pattern.length; idx += 1) {
        const cell = createEl('div', 'tape-cell lps-cell');
        if (step && step.phase === 'lps') {
          if (idx === step.i) cell.classList.add('is-active');
          if (step.comparedIndices && step.comparedIndices.includes(idx)) {
            if (step.outcome === 'match') cell.classList.add('is-match-pulse');
            if (step.outcome === 'fallback') cell.classList.add('is-fallback');
            if (step.outcome === 'mismatch') cell.classList.add('is-mismatch');
          }
        } else if (step && step.phase === 'scan' && idx === step.patternIndex) {
          cell.classList.add('is-active');
          if (step.outcome === 'fallback') cell.classList.add('is-fallback');
        }
        cell.appendChild(createEl('span', 'cell-index', String(idx)));
        cell.appendChild(createEl('span', 'cell-char', displayChar(pattern[idx])));
        cell.appendChild(createEl('span', 'cell-val', String(lpsValues[idx] ?? 0)));
        frag.appendChild(cell);
      }
      els.kmpLpsTable.appendChild(frag);
    }

    // Alignment tape
    els.kmpAlignmentTape.replaceChildren();
    if (pattern.length === 0 || text.length === 0) {
      els.kmpAlignmentTape.appendChild(createEl('span', 'empty-tape-note', 'Alignment view activates during scan.'));
    } else {
      const alignStart =
        step && step.phase === 'scan' && Number.isFinite(step.alignStart)
          ? Math.max(0, step.alignStart)
          : 0;
      const maxCols = Math.min(text.length, Math.max(alignStart + pattern.length + 4, 24));
      const minCol = Math.max(0, Math.min(alignStart - 3, maxCols - 24));

      const textRow = createEl('div', 'align-row');
      const patRow = createEl('div', 'align-row');

      for (let ti = minCol; ti < maxCols; ti += 1) {
        const tCell = createEl('div', 'mini-cell');
        tCell.appendChild(createEl('span', 'mini-idx', String(ti)));
        tCell.appendChild(createEl('span', 'mini-ch', displayChar(text[ti])));

        const pCell = createEl('div', 'mini-cell pattern-mini');
        const pj = ti - alignStart;
        if (pj >= 0 && pj < pattern.length) {
          pCell.appendChild(createEl('span', 'mini-idx', `P${pj}`));
          pCell.appendChild(createEl('span', 'mini-ch', displayChar(pattern[pj])));
          pCell.classList.add('is-aligned');
          if (step && step.phase === 'scan' && ti === step.textIndex && pj === step.patternIndex) {
            if (step.outcome === 'match' || step.outcome === 'found') {
              tCell.classList.add('is-match-pulse');
              pCell.classList.add('is-match-pulse');
            } else if (step.outcome === 'fallback') {
              tCell.classList.add('is-fallback');
              pCell.classList.add('is-fallback');
            } else {
              tCell.classList.add('is-mismatch');
              pCell.classList.add('is-mismatch');
            }
          }
        } else {
          pCell.classList.add('is-spacer');
          pCell.appendChild(createEl('span', 'mini-ch', ' '));
        }

        textRow.appendChild(tCell);
        patRow.appendChild(pCell);
      }

      els.kmpAlignmentTape.appendChild(textRow);
      els.kmpAlignmentTape.appendChild(patRow);
    }

    // Counters & narration
    const prep = step ? step.lpsComparisons : kmp.lpsComparisons;
    const scan = step ? step.scanComparisons : kmp.scanComparisons;
    const total = step ? step.comparisons : kmp.comparisons;
    els.kmpPrepCount.textContent = String(prep);
    els.kmpScanCount.textContent = String(scan);
    els.kmpTotalCount.textContent = String(total);
    els.kmpNarration.textContent = step
      ? step.explanation
      : 'No steps recorded for empty pattern.';
  }

  function renderZPanel() {
    const { z, pattern } = state.result;
    const step = getActiveZStep();
    const zValues = step ? step.zSnapshot : z.zArray;
    const m = pattern.length;
    const l = step ? step.l : 0;
    const r = step ? step.r : 0;
    const hasBox = step && r > 0 && r >= l && l > 0;

    els.zBoxBadge.textContent = hasBox ? `Z-BOX [L=${l}, R=${r}]` : 'Z-BOX [L=0, R=0]';
    els.zBoxBadge.className = hasBox ? 'phase-pill phase-zbox' : 'phase-pill';

    if (z.sentinel !== null) {
      const codeHex = z.sentinel.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0');
      els.zSentinelNote.textContent = `Sentinel U+${codeHex} (shown as ␀) auto-selected outside input alphabet`;
    } else {
      els.zSentinelNote.textContent = 'Enter a pattern to build P + ␀ + T.';
    }

    els.zArrayTape.replaceChildren();
    if (!z.combined || m === 0) {
      els.zArrayTape.appendChild(createEl('span', 'empty-tape-note', 'Enter a non-empty signature pattern.'));
    } else {
      const frag = document.createDocumentFragment();
      for (let idx = 0; idx < z.combined.length; idx += 1) {
        const ch = z.combined[idx];
        const val = zValues[idx] ?? 0;
        const cell = createEl('div', 'tape-cell z-cell');

        if (idx < m) {
          cell.classList.add('is-pattern-zone');
        } else if (idx === m) {
          cell.classList.add('is-sentinel');
        }

        if (hasBox && idx >= l && idx <= r) {
          cell.classList.add('z-in-box');
          if (idx === l) cell.classList.add('z-bracket-start');
          if (idx === r) cell.classList.add('z-bracket-end');
        }

        if (idx > m && val === m) {
          cell.classList.add('is-matched');
        }

        if (step) {
          if (idx === step.i) cell.classList.add('is-active');
          if (idx === step.compareA || idx === step.compareB) {
            if (step.outcome === 'mismatch') {
              cell.classList.add('is-mismatch');
            } else {
              cell.classList.add('is-match-pulse');
            }
          }
          if (idx === step.i && step.outcome === 'zbox-copy') {
            cell.classList.add('is-zbox-copy');
          }
        }

        const bracketRow = createEl('span', 'z-bracket-tag');
        if (hasBox && idx === l && idx === r) {
          bracketRow.textContent = '[L=R]';
        } else if (hasBox && idx === l) {
          bracketRow.textContent = '[L';
        } else if (hasBox && idx === r) {
          bracketRow.textContent = 'R]';
        } else {
          bracketRow.textContent = '\u00A0';
        }

        cell.appendChild(bracketRow);
        cell.appendChild(createEl('span', 'cell-index', String(idx)));
        cell.appendChild(createEl('span', 'cell-char', displayChar(ch, z.sentinel)));
        cell.appendChild(createEl('span', 'cell-val', String(val)));
        cell.title =
          idx === m
            ? `Sentinel separator at index ${idx}`
            : `S[${idx}] = "${displayChar(ch, z.sentinel)}", Z[${idx}] = ${val}`;
        frag.appendChild(cell);
      }
      els.zArrayTape.appendChild(frag);
    }

    const charComps = step ? step.comparisons : z.comparisons;
    const copies = step ? step.zBoxCopies : z.zBoxCopies;
    els.zCharCount.textContent = String(charComps);
    els.zCopyCount.textContent = String(copies);
    els.zTotalCount.textContent = String(charComps);
    els.zNarration.textContent = step ? step.explanation : 'No steps recorded for empty pattern.';
  }

  function renderBenchmarkAndTable() {
    const { kmp, z, naiveComparisons, matches, text, pattern } = state.result;

    // Comparison bars
    els.benchBars.replaceChildren();
    const rows = [
      { label: 'KMP O(n + m)', value: kmp.comparisons, cls: 'bar-kmp' },
      { label: 'Z-Algorithm O(n + m)', value: z.comparisons, cls: 'bar-z' },
    ];
    if (naiveComparisons !== null) {
      rows.push({ label: 'Naive Brute Force O(n·m)', value: naiveComparisons, cls: 'bar-naive' });
    }
    const maxVal = Math.max(1, ...rows.map((r) => r.value));

    for (const row of rows) {
      const wrap = createEl('div', 'bench-row');
      const head = createEl('div', 'bench-head');
      head.appendChild(createEl('span', 'bench-label', row.label));
      head.appendChild(createEl('span', 'bench-val', `${row.value} comparisons`));
      const track = createEl('div', 'bench-track');
      const fill = createEl('div', `bench-fill ${row.cls}`);
      const pct = row.value === 0 ? 0 : Math.max(3, Math.round((row.value / maxVal) * 100));
      fill.style.width = `${pct}%`;
      track.appendChild(fill);
      wrap.appendChild(head);
      wrap.appendChild(track);
      els.benchBars.appendChild(wrap);
    }

    // Match window table
    els.matchTableBody.replaceChildren();
    if (matches.length === 0) {
      els.matchEmptyState.hidden = false;
      return;
    }
    els.matchEmptyState.hidden = true;

    const m = pattern.length;
    const frag = document.createDocumentFragment();
    for (let idx = 0; idx < matches.length; idx += 1) {
      const start = matches[idx];
      const end = start + m - 1;
      const overlapsPrev = idx > 0 && start < matches[idx - 1] + m;
      const contextStart = Math.max(0, start - 5);
      const contextEnd = Math.min(text.length, end + 6);

      const tr = document.createElement('tr');
      tr.appendChild(createEl('td', '', `#${idx + 1}`));
      tr.appendChild(createEl('td', 'mono-num', String(start)));
      tr.appendChild(createEl('td', 'mono-num', String(end)));

      const snippetTd = document.createElement('td');
      snippetTd.className = 'snippet-cell';
      if (contextStart > 0) snippetTd.appendChild(createEl('span', 'snippet-dim', '…'));
      snippetTd.appendChild(createEl('span', 'snippet-dim', text.slice(contextStart, start)));
      snippetTd.appendChild(createEl('mark', 'snippet-hit', text.slice(start, start + m)));
      snippetTd.appendChild(createEl('span', 'snippet-dim', text.slice(start + m, contextEnd)));
      if (contextEnd < text.length) snippetTd.appendChild(createEl('span', 'snippet-dim', '…'));
      tr.appendChild(snippetTd);

      const overlapTd = document.createElement('td');
      overlapTd.appendChild(
        createEl('span', overlapsPrev ? 'flag-pill flag-overlap' : 'flag-pill flag-clean', overlapsPrev ? 'Overlapping' : 'Disjoint')
      );
      tr.appendChild(overlapTd);

      frag.appendChild(tr);
    }
    els.matchTableBody.appendChild(frag);
  }

  function renderTelemetry() {
    const { parity, matches, kmp, z, naiveComparisons } = state.result;
    els.parityBadge.textContent = parity ? 'VERIFIED PARITY' : 'MISMATCH';
    els.parityBadge.className = parity ? 'kpi-value parity-ok' : 'kpi-value parity-bad';
    els.totalMatchesKpi.textContent = String(matches.length);
    els.kmpCompKpi.textContent = String(kmp.comparisons);
    els.zCompKpi.textContent = String(z.comparisons);

    if (naiveComparisons !== null && naiveComparisons > 0) {
      const bestLinear = Math.min(kmp.comparisons, z.comparisons);
      const savedPct = Math.round(((naiveComparisons - bestLinear) / naiveComparisons) * 100);
      els.naiveSavingsKpi.textContent = savedPct > 0 ? `-${savedPct}%` : '0%';
      els.naiveSavingsKpi.title = `Best linear (${bestLinear}) vs naive (${naiveComparisons}) comparisons`;
    } else {
      els.naiveSavingsKpi.textContent = 'N/A';
      els.naiveSavingsKpi.title = 'Naive comparison count omitted for empty or very large inputs';
    }
  }

  function renderStepFrame() {
    if (!state.result) return;
    els.stepScrubber.max = String(state.maxStepIndex);
    els.stepScrubber.value = String(state.stepIndex);
    const total = state.maxStepIndex + 1;
    els.stepLabel.textContent = `Step ${Math.min(state.stepIndex + 1, total)} / ${total}`;
    els.prevBtn.disabled = state.stepIndex <= 0;
    els.nextBtn.disabled = state.stepIndex >= state.maxStepIndex;

    renderTextMatchTape();
    renderKmpPanel();
    renderZPanel();
  }

  function runComparison(resetToEnd = false) {
    stopPlayback();
    els.errorBanner.hidden = true;
    els.errorBanner.textContent = '';

    const rawText = els.textInput.value;
    const rawPattern = els.patternInput.value;
    const caseSensitive = els.caseToggle.checked;

    const text = caseSensitive ? rawText : rawText.toLowerCase();
    const pattern = caseSensitive ? rawPattern : rawPattern.toLowerCase();

    if (pattern.length === 0) {
      els.errorBanner.textContent = 'Please provide a non-empty threat signature pattern to scan.';
      els.errorBanner.hidden = false;
    }

    const result = matcher.compare(text, pattern, DEFAULT_MAX_TRACE_STEPS);
    state.result = result;
    state.selectedMatch = null;
    state.maxStepIndex = Math.max(0, result.kmp.steps.length - 1, result.z.steps.length - 1);
    state.stepIndex = resetToEnd ? state.maxStepIndex : 0;

    if (result.kmp.truncated || result.z.truncated) {
      els.truncatedNotice.hidden = false;
      els.truncatedNotice.textContent = `Trace capped at ${DEFAULT_MAX_TRACE_STEPS} steps for responsiveness; final match counts and comparisons remain exact.`;
    } else {
      els.truncatedNotice.hidden = true;
    }

    renderTelemetry();
    renderMatchBadges();
    renderBenchmarkAndTable();
    renderStepFrame();
  }

  // Render threat scenario presets
  for (const preset of THREAT_PRESETS) {
    const btn = createEl('button', 'preset-btn', preset.label);
    btn.type = 'button';
    btn.addEventListener('click', () => {
      els.textInput.value = preset.text;
      els.patternInput.value = preset.pattern;
      runComparison(false);
    });
    els.presetStrip.appendChild(btn);
  }

  // Event listeners
  els.runBtn.addEventListener('click', () => runComparison(false));
  els.caseToggle.addEventListener('change', () => runComparison(false));
  els.textInput.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      runComparison(false);
    }
  });
  els.patternInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      runComparison(false);
    }
  });

  els.prevBtn.addEventListener('click', () => {
    stopPlayback();
    if (state.stepIndex > 0) {
      state.stepIndex -= 1;
      renderStepFrame();
    }
  });

  els.nextBtn.addEventListener('click', () => {
    stopPlayback();
    if (state.stepIndex < state.maxStepIndex) {
      state.stepIndex += 1;
      renderStepFrame();
    }
  });

  els.resetBtn.addEventListener('click', () => {
    stopPlayback();
    state.stepIndex = 0;
    renderStepFrame();
  });

  els.playBtn.addEventListener('click', () => {
    if (state.playing) {
      stopPlayback();
    } else {
      startPlayback();
    }
  });

  els.stepScrubber.addEventListener('input', () => {
    stopPlayback();
    state.stepIndex = Number(els.stepScrubber.value);
    renderStepFrame();
  });

  els.speedRange.addEventListener('input', () => {
    els.speedValue.textContent = `${els.speedRange.value}×`;
    if (state.playing) {
      startPlayback();
    }
  });

  document.addEventListener('keydown', (event) => {
    const tag = event.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (event.key === ' ') {
      event.preventDefault();
      if (state.playing) stopPlayback();
      else startPlayback();
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      stopPlayback();
      if (state.stepIndex < state.maxStepIndex) {
        state.stepIndex += 1;
        renderStepFrame();
      }
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      stopPlayback();
      if (state.stepIndex > 0) {
        state.stepIndex -= 1;
        renderStepFrame();
      }
    }
  });

  // Load initial cybersecurity scenario
  els.textInput.value = THREAT_PRESETS[0].text;
  els.patternInput.value = THREAT_PRESETS[0].pattern;
  els.speedValue.textContent = `${els.speedRange.value}×`;
  runComparison(false);
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initMatcherUI, { once: true });
  } else {
    initMatcherUI();
  }
}

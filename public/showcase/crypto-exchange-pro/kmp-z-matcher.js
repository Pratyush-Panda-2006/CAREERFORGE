const DEFAULT_MAX_TRACE_STEPS = 420;
const MAX_VISUAL_CHARS = 96;
const MAX_COMBINED_VISUAL = 110;
const Z_SENTINEL_SYMBOL = Symbol('crypto-exchange-pro-z-sentinel');

/**
 * Selects a separator guaranteed absent from both pattern and text so Z-values
 * never bleed across the pattern/text boundary.
 */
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

function buildCombinedSequence(pattern, text) {
  const sentinel = pickSentinel(pattern, text);
  if (typeof sentinel === 'symbol') {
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

function displayChar(ch, isSentinel = false) {
  if (isSentinel) return '◆';
  if (ch === ' ') return '·';
  if (ch === '\n') return '↵';
  if (ch === '\t') return '⇥';
  if (ch === '\u0000') return '\\0';
  return String(ch);
}

function formatSentinelLabel(sentinel) {
  if (typeof sentinel === 'symbol') return 'Unique Symbol ◆';
  if (sentinel === '\u0000') return 'NUL (\\0)';
  return `U+${sentinel.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`;
}

/**
 * Counts naive O(n * m) character comparisons purely for educational comparison
 * against the O(n + m) linear engines. Capped for huge inputs so the UI never stalls.
 */
function computeNaiveBaseline(text, pattern, maxOps = 200000) {
  const n = text.length;
  const m = pattern.length;
  if (m === 0 || n < m) {
    return { comparisons: 0, matches: [], capped: false };
  }
  const matches = [];
  let comparisons = 0;
  let capped = false;
  for (let i = 0; i <= n - m; i += 1) {
    let j = 0;
    while (j < m) {
      comparisons += 1;
      if (text[i + j] !== pattern[j]) break;
      j += 1;
      if (comparisons >= maxOps) {
        capped = true;
        return { comparisons, matches, capped };
      }
    }
    if (j === m) matches.push(i);
    if (comparisons >= maxOps) {
      capped = true;
      break;
    }
  }
  return { comparisons, matches, capped };
}

/**
 * Linear-time O(n + m) exact pattern matching engine for Crypto Exchange Pro
 * implementing both Knuth-Morris-Pratt (LPS prefix table) and Z-Algorithm (Z-box array).
 */
export class CryptoExchangeProLinearMatcher {
  _computeLpsInternal(pattern, recordSteps = false, maxSteps = DEFAULT_MAX_TRACE_STEPS) {
    const m = pattern.length;
    const lps = new Array(m).fill(0);
    const steps = [];
    let comparisons = 0;
    let truncated = false;
    let len = 0;
    let i = 1;

    while (i < m) {
      comparisons += 1;
      const matched = pattern[i] === pattern[len];
      if (matched) {
        len += 1;
        lps[i] = len;
        if (recordSteps) {
          if (steps.length < maxSteps) {
            steps.push({
              phase: 'lps',
              action: 'lps-match',
              i,
              j: len - 1,
              len,
              patternChar: pattern[i],
              refChar: pattern[len - 1],
              matched: true,
              lpsIndex: i,
              lpsValue: len,
              lpsSnapshot: lps.slice(),
              comparisonsSoFar: comparisons,
              message: `LPS match: P[${i}] ('${displayChar(pattern[i])}') == P[${len - 1}] ('${displayChar(pattern[len - 1])}') -> LPS[${i}] = ${len}`,
            });
          } else {
            truncated = true;
          }
        }
        i += 1;
      } else if (len !== 0) {
        const prevLen = len;
        const nextLen = lps[len - 1];
        if (recordSteps) {
          if (steps.length < maxSteps) {
            steps.push({
              phase: 'lps',
              action: 'lps-fallback',
              i,
              j: prevLen,
              len: nextLen,
              patternChar: pattern[i],
              refChar: pattern[prevLen],
              matched: false,
              lpsIndex: i,
              lpsValue: lps[i],
              lpsSnapshot: lps.slice(),
              comparisonsSoFar: comparisons,
              message: `LPS mismatch: P[${i}] ('${displayChar(pattern[i])}') != P[${prevLen}] ('${displayChar(pattern[prevLen])}') -> fallback len ${prevLen} -> LPS[${prevLen - 1}] = ${nextLen}`,
            });
          } else {
            truncated = true;
          }
        }
        len = nextLen;
      } else {
        lps[i] = 0;
        if (recordSteps) {
          if (steps.length < maxSteps) {
            steps.push({
              phase: 'lps',
              action: 'lps-zero',
              i,
              j: 0,
              len: 0,
              patternChar: pattern[i],
              refChar: pattern[0],
              matched: false,
              lpsIndex: i,
              lpsValue: 0,
              lpsSnapshot: lps.slice(),
              comparisonsSoFar: comparisons,
              message: `LPS mismatch at len 0: P[${i}] ('${displayChar(pattern[i])}') != P[0] ('${displayChar(pattern[0])}') -> LPS[${i}] = 0`,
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

  /**
   * Computes the Longest Proper Prefix which is also Suffix (LPS) array for `pattern`.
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
   * Searches `text` for all (including overlapping) exact occurrences of `pattern` using KMP.
   * @param {string} text
   * @param {string} pattern
   * @returns {{ matches: number[], lps: number[], comparisons: number }}
   */
  searchKmp(text, pattern) {
    if (typeof text !== 'string' || typeof pattern !== 'string' || pattern.length === 0) {
      return { matches: [], lps: [], comparisons: 0 };
    }

    const { lps, comparisons: lpsComparisons } = this._computeLpsInternal(pattern, false);
    const matches = [];
    let scanComparisons = 0;
    const n = text.length;
    const m = pattern.length;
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
      matches,
      lps,
      comparisons: lpsComparisons + scanComparisons,
    };
  }

  /**
   * Full KMP execution trace for side-by-side step visualization.
   */
  traceKmp(text, pattern, maxSteps = DEFAULT_MAX_TRACE_STEPS) {
    if (typeof text !== 'string' || typeof pattern !== 'string' || pattern.length === 0) {
      return {
        matches: [],
        lps: [],
        comparisons: 0,
        lpsComparisons: 0,
        scanComparisons: 0,
        steps: [],
        truncated: false,
      };
    }

    const lpsResult = this._computeLpsInternal(pattern, true, maxSteps);
    const { lps, comparisons: lpsComparisons, steps } = lpsResult;
    let truncated = lpsResult.truncated;
    const matches = [];
    let scanComparisons = 0;
    const n = text.length;
    const m = pattern.length;
    let i = 0;
    let j = 0;

    while (i < n) {
      scanComparisons += 1;
      const totalSoFar = lpsComparisons + scanComparisons;
      const tChar = text[i];
      const pChar = pattern[j];
      if (tChar === pChar) {
        const alignStart = i - j;
        const willMatchFull = j + 1 === m;
        const nextJ = willMatchFull ? lps[m - 1] : j + 1;
        if (willMatchFull) {
          matches.push(alignStart);
        }
        if (steps.length < maxSteps) {
          steps.push({
            phase: 'scan',
            action: willMatchFull ? 'scan-full-match' : 'scan-match',
            i,
            j,
            alignStart,
            textChar: tChar,
            patternChar: pChar,
            matched: true,
            matchIndex: willMatchFull ? alignStart : null,
            nextI: i + 1,
            nextJ,
            matchesSnapshot: matches.slice(),
            comparisonsSoFar: totalSoFar,
            message: willMatchFull
              ? `Match complete at index ${alignStart}! T[${i}] == P[${j}] ('${displayChar(tChar)}'). Shift j -> LPS[${m - 1}] = ${nextJ}`
              : `Scan match: T[${i}] == P[${j}] ('${displayChar(tChar)}'). Advance i -> ${i + 1}, j -> ${nextJ}`,
          });
        } else {
          truncated = true;
        }
        i += 1;
        j = nextJ;
      } else if (j !== 0) {
        const alignStart = i - j;
        const nextJ = lps[j - 1];
        if (steps.length < maxSteps) {
          steps.push({
            phase: 'scan',
            action: 'scan-fallback',
            i,
            j,
            alignStart,
            textChar: tChar,
            patternChar: pChar,
            matched: false,
            matchIndex: null,
            nextI: i,
            nextJ,
            matchesSnapshot: matches.slice(),
            comparisonsSoFar: totalSoFar,
            message: `Mismatch: T[${i}] ('${displayChar(tChar)}') != P[${j}] ('${displayChar(pChar)}'). Keep i=${i}, jump j ${j} -> LPS[${j - 1}] = ${nextJ}`,
          });
        } else {
          truncated = true;
        }
        j = nextJ;
      } else {
        if (steps.length < maxSteps) {
          steps.push({
            phase: 'scan',
            action: 'scan-advance',
            i,
            j: 0,
            alignStart: i,
            textChar: tChar,
            patternChar: pChar,
            matched: false,
            matchIndex: null,
            nextI: i + 1,
            nextJ: 0,
            matchesSnapshot: matches.slice(),
            comparisonsSoFar: totalSoFar,
            message: `Mismatch at j=0: T[${i}] ('${displayChar(tChar)}') != P[0] ('${displayChar(pChar)}'). Advance i -> ${i + 1}`,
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
      comparisons: lpsComparisons + scanComparisons,
      lpsComparisons,
      scanComparisons,
      steps,
      truncated,
    };
  }

  _computeZInternal(str, recordSteps = false, maxSteps = DEFAULT_MAX_TRACE_STEPS, patternLength = 0) {
    const n = str.length;
    const z = new Array(n).fill(0);
    const steps = [];
    let comparisons = 0;
    let zBoxReuses = 0;
    let zBoxUpdates = 0;
    let truncated = false;
    let l = 0;
    let r = 0;

    for (let i = 1; i < n; i += 1) {
      let reused = false;
      let reuseSource = null;
      let initZ = 0;
      let skipExpand = false;
      let enteredLoop = false;
      const boxBefore = { l, r };

      if (i <= r) {
        reused = true;
        reuseSource = i - l;
        const remaining = r - i + 1;
        initZ = Math.min(remaining, z[reuseSource]);
        z[i] = initZ;
        if (z[reuseSource] < remaining) {
          zBoxReuses += 1;
          skipExpand = true;
        }
      }

      let localChecks = 0;
      while (!skipExpand && i + z[i] < n) {
        enteredLoop = true;
        comparisons += 1;
        localChecks += 1;
        const leftIdx = z[i];
        const rightIdx = i + z[i];
        const matched = str[leftIdx] === str[rightIdx];

        if (recordSteps && steps.length < maxSteps) {
          steps.push({
            phase: 'z-expand',
            action: matched ? 'z-match' : 'z-mismatch',
            i,
            l,
            r,
            leftIdx,
            rightIdx,
            leftChar: str[leftIdx],
            rightChar: str[rightIdx],
            reused,
            reuseSource,
            initZ,
            zValue: matched ? z[i] + 1 : z[i],
            matched,
            zSnapshot: z.slice(),
            comparisonsSoFar: comparisons,
            matchIndex: null,
            message: matched
              ? `Z[${i}] expand: S[${leftIdx}] == S[${rightIdx}] ('${displayChar(str[leftIdx], leftIdx === patternLength && patternLength > 0)}') -> Z[${i}] = ${z[i] + 1}`
              : `Z[${i}] stop: S[${leftIdx}] ('${displayChar(str[leftIdx], leftIdx === patternLength && patternLength > 0)}') != S[${rightIdx}] ('${displayChar(str[rightIdx], rightIdx === patternLength && patternLength > 0)}') -> Z[${i}] = ${z[i]}`,
          });
        } else if (recordSteps) {
          truncated = true;
        }

        if (matched) {
          z[i] += 1;
        } else {
          break;
        }
      }

      let expandedBox = false;
      if (i + z[i] - 1 > r) {
        l = i;
        r = i + z[i] - 1;
        zBoxUpdates += 1;
        expandedBox = true;
      }

      const isPatternHit = patternLength > 0 && i > patternLength && z[i] === patternLength;
      const matchIndex = isPatternHit ? i - patternLength - 1 : null;

      if (recordSteps && (!enteredLoop || expandedBox || isPatternHit)) {
        if (steps.length < maxSteps) {
          let action = 'z-reuse';
          let message = '';
          if (isPatternHit) {
            action = 'z-hit';
            message = `Pattern hit at text[${matchIndex}]! Z[${i}] == m (${patternLength}). Active Z-box [${l}, ${r}]`;
          } else if (expandedBox) {
            action = 'z-box-update';
            message = `Z-box expanded: [${boxBefore.l}, ${boxBefore.r}] -> [${l}, ${r}] (Z[${i}] = ${z[i]})`;
          } else if (reused && localChecks === 0) {
            action = 'z-reuse';
            message = `Z-box shortcut at i=${i} inside [${l}, ${r}]: copied Z[${reuseSource}] = ${z[i]} with 0 comparisons`;
          } else {
            action = 'z-boundary';
            message = `Z[${i}] hit end of string with value ${z[i]}`;
          }
          steps.push({
            phase: isPatternHit ? 'z-hit' : 'z-box',
            action,
            i,
            l,
            r,
            leftIdx: z[i],
            rightIdx: i + z[i],
            reused,
            reuseSource,
            initZ,
            zValue: z[i],
            matched: isPatternHit || (reused && localChecks === 0),
            zSnapshot: z.slice(),
            comparisonsSoFar: comparisons,
            matchIndex,
            message,
          });
        } else {
          truncated = true;
        }
      }
    }

    return { z, comparisons, zBoxReuses, zBoxUpdates, steps, truncated };
  }

  /**
   * Computes the Z-array for `str` (or array of tokens) using the linear-time Z-box algorithm.
   * @param {string | Array<string | symbol>} str
   * @returns {{ z: number[], comparisons: number }}
   */
  computeZArray(str) {
    if ((typeof str !== 'string' && !Array.isArray(str)) || str.length === 0) {
      return { z: [], comparisons: 0 };
    }
    const { z, comparisons } = this._computeZInternal(str, false);
    return { z, comparisons };
  }

  /**
   * Searches `text` for all (including overlapping) exact occurrences of `pattern` using Z-Algorithm.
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
    const m = pattern.length;
    const matches = [];

    for (let i = m + 1; i < combined.length; i += 1) {
      if (z[i] === m) {
        matches.push(i - m - 1);
      }
    }

    return {
      matches,
      zArray: z,
      comparisons,
    };
  }

  /**
   * Full Z-Algorithm execution trace for side-by-side step visualization.
   */
  traceZ(text, pattern, maxSteps = DEFAULT_MAX_TRACE_STEPS) {
    if (typeof text !== 'string' || typeof pattern !== 'string' || pattern.length === 0) {
      return {
        matches: [],
        zArray: [],
        comparisons: 0,
        zBoxReuses: 0,
        zBoxUpdates: 0,
        combined: '',
        sentinelIndex: -1,
        sentinelLabel: '',
        isSymbolSentinel: false,
        steps: [],
        truncated: false,
      };
    }

    const { combined, sentinel, isSymbolSentinel } = buildCombinedSequence(pattern, text);
    const m = pattern.length;
    const result = this._computeZInternal(combined, true, maxSteps, m);
    const matches = [];
    for (let i = m + 1; i < combined.length; i += 1) {
      if (result.z[i] === m) {
        matches.push(i - m - 1);
      }
    }

    return {
      matches,
      zArray: result.z,
      comparisons: result.comparisons,
      zBoxReuses: result.zBoxReuses,
      zBoxUpdates: result.zBoxUpdates,
      combined,
      sentinelIndex: m,
      sentinelLabel: formatSentinelLabel(sentinel),
      isSymbolSentinel,
      steps: result.steps,
      truncated: result.truncated,
    };
  }

  /**
   * Runs both KMP and Z-Algorithm plus a naive comparison baseline for parity & efficiency checks.
   */
  compareAlgorithms(text, pattern, maxSteps = DEFAULT_MAX_TRACE_STEPS) {
    const safeText = typeof text === 'string' ? text : '';
    const safePattern = typeof pattern === 'string' ? pattern : '';
    const kmp = this.traceKmp(safeText, safePattern, maxSteps);
    const z = this.traceZ(safeText, safePattern, maxSteps);
    const naive = computeNaiveBaseline(safeText, safePattern);
    const parity =
      kmp.matches.length === z.matches.length &&
      kmp.matches.every((val, idx) => val === z.matches[idx]);

    return {
      text: safeText,
      pattern: safePattern,
      kmp,
      z,
      naive,
      parity,
    };
  }
}

/* ==========================================================================
 * Interactive Browser Controller (runs only when loaded in a DOM document)
 * ========================================================================== */

const PRESETS = [
  {
    id: 'order-overlap',
    label: 'Overlapping Ticks',
    text: 'BTC-USDT-BTC-USDT-BTC-USDT',
    pattern: 'BTC-USDT-BTC',
  },
  {
    id: 'lps-classic',
    label: 'LPS Stress',
    text: 'ABABDABACDABABCABAB',
    pattern: 'ABABCABAB',
  },
  {
    id: 'worst-case',
    label: 'Worst-Case Naive',
    text: 'AAAAAAAAAAAAAAAAAAAB',
    pattern: 'AAAAAB',
  },
  {
    id: 'z-box-reuse',
    label: 'Z-Box Reuse',
    text: 'aabxaabxcaabxaabxay',
    pattern: 'aabxaabx',
  },
  {
    id: 'no-match',
    label: 'No Match',
    text: 'ETH-PERP|SOL-PERP|AVAX-PERP',
    pattern: 'DOGE-PERP',
  },
];

function createEl(tag, className = '', text = '') {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== '') el.textContent = text;
  return el;
}

function buildMatchCoverage(length, patternLen, matches) {
  const coverage = new Uint8Array(length);
  const starts = new Set(matches);
  for (const pos of matches) {
    for (let k = 0; k < patternLen && pos + k < length; k += 1) {
      coverage[pos + k] += 1;
    }
  }
  return { coverage, starts };
}

function mountApp() {
  const refs = {
    textInput: document.getElementById('text-input'),
    patternInput: document.getElementById('pattern-input'),
    presetBar: document.getElementById('preset-bar'),
    runBtn: document.getElementById('run-btn'),
    swapBtn: document.getElementById('swap-btn'),
    resetBtn: document.getElementById('reset-btn'),
    prevBtn: document.getElementById('prev-btn'),
    playBtn: document.getElementById('play-btn'),
    nextBtn: document.getElementById('next-btn'),
    scrubber: document.getElementById('step-scrubber'),
    speedSelect: document.getElementById('speed-select'),
    stepCounter: document.getElementById('step-counter'),
    parityBadge: document.getElementById('parity-badge'),
    errorBanner: document.getElementById('error-banner'),
    truncationNote: document.getElementById('truncation-note'),
    matchSummary: document.getElementById('match-summary'),
    matchBadges: document.getElementById('match-badges'),
    textRibbon: document.getElementById('text-ribbon'),
    kmpTotal: document.getElementById('kmp-total'),
    kmpBreakdown: document.getElementById('kmp-breakdown'),
    kmpBound: document.getElementById('kmp-bound'),
    zTotal: document.getElementById('z-total'),
    zBreakdown: document.getElementById('z-breakdown'),
    zSentinel: document.getElementById('z-sentinel'),
    naiveTotal: document.getElementById('naive-total'),
    savingsRatio: document.getElementById('savings-ratio'),
    lpsTable: document.getElementById('lps-table'),
    kmpScanRibbon: document.getElementById('kmp-scan-ribbon'),
    kmpStepText: document.getElementById('kmp-step-text'),
    kmpStepLog: document.getElementById('kmp-step-log'),
    zBoxIndicator: document.getElementById('z-box-indicator'),
    zTable: document.getElementById('z-table'),
    zStepText: document.getElementById('z-step-text'),
    zStepLog: document.getElementById('z-step-log'),
    kmpProgressBar: document.getElementById('kmp-bar'),
    zProgressBar: document.getElementById('z-bar'),
    naiveProgressBar: document.getElementById('naive-bar'),
  };

  if (!refs.textInput || !refs.patternInput || !refs.runBtn) {
    return;
  }

  const matcher = new CryptoExchangeProLinearMatcher();
  let state = {
    result: null,
    stepIdx: 0,
    maxSteps: 0,
    timerId: null,
  };

  function stopPlayback() {
    if (state.timerId !== null) {
      window.clearInterval(state.timerId);
      state.timerId = null;
    }
    refs.playBtn.textContent = 'Play';
    refs.playBtn.setAttribute('aria-pressed', 'false');
  }

  function renderPresets() {
    refs.presetBar.innerHTML = '';
    for (const preset of PRESETS) {
      const btn = createEl('button', 'preset-chip', preset.label);
      btn.type = 'button';
      btn.dataset.presetId = preset.id;
      btn.addEventListener('click', () => {
        refs.textInput.value = preset.text;
        refs.patternInput.value = preset.pattern;
        for (const el of refs.presetBar.querySelectorAll('.preset-chip')) {
          el.classList.toggle('is-active', el.dataset.presetId === preset.id);
        }
        runAnalysis();
      });
      refs.presetBar.appendChild(btn);
    }
  }

  function getCurrentKmpStep() {
    const steps = state.result?.kmp.steps ?? [];
    if (steps.length === 0) return null;
    return steps[Math.min(state.stepIdx, steps.length - 1)];
  }

  function getCurrentZStep() {
    const steps = state.result?.z.steps ?? [];
    if (steps.length === 0) return null;
    return steps[Math.min(state.stepIdx, steps.length - 1)];
  }

  function renderSummaryMetrics() {
    const { text, pattern, kmp, z, naive, parity } = state.result;
    const n = text.length;
    const m = pattern.length;

    refs.parityBadge.textContent = parity
      ? `Parity Verified · ${kmp.matches.length} Match${kmp.matches.length === 1 ? '' : 'es'}`
      : 'Parity Mismatch';
    refs.parityBadge.classList.toggle('badge-ok', parity);
    refs.parityBadge.classList.toggle('badge-err', !parity);

    refs.kmpTotal.textContent = String(kmp.comparisons);
    refs.kmpBreakdown.textContent = `LPS: ${kmp.lpsComparisons} · Scan: ${kmp.scanComparisons}`;
    refs.kmpBound.textContent = `n + m = ${n + m}`;

    refs.zTotal.textContent = String(z.comparisons);
    refs.zBreakdown.textContent = `Reuses: ${z.zBoxReuses} · Box Updates: ${z.zBoxUpdates}`;
    refs.zSentinel.textContent = m > 0 ? `Sentinel: ${z.sentinelLabel}` : 'Sentinel: —';

    refs.naiveTotal.textContent = naive.capped ? `${naive.comparisons}+` : String(naive.comparisons);
    const bestLinear = Math.max(1, Math.min(kmp.comparisons, z.comparisons));
    if (naive.comparisons > 0) {
      const ratio = naive.comparisons / bestLinear;
      refs.savingsRatio.textContent = ratio >= 1
        ? `${ratio.toFixed(2)}× vs best linear`
        : `${bestLinear} linear vs ${naive.comparisons} naive`;
    } else {
      refs.savingsRatio.textContent = '0 scan ops';
    }

    const barMax = Math.max(1, kmp.comparisons, z.comparisons, naive.comparisons);
    refs.kmpProgressBar.style.width = `${Math.max(2, (kmp.comparisons / barMax) * 100)}%`;
    refs.zProgressBar.style.width = `${Math.max(2, (z.comparisons / barMax) * 100)}%`;
    refs.naiveProgressBar.style.width = `${Math.max(2, (naive.comparisons / barMax) * 100)}%`;

    refs.matchBadges.innerHTML = '';
    if (m === 0) {
      refs.matchSummary.textContent = 'Enter a non-empty pattern to execute KMP and Z-Algorithm.';
      return;
    }
    if (kmp.matches.length === 0) {
      refs.matchSummary.textContent = `No exact occurrences of "${pattern}" found in ${n} characters.`;
      refs.matchBadges.appendChild(createEl('span', 'match-badge is-empty', '0 matches'));
    } else {
      const overlaps = kmp.matches.some((pos, idx) => idx > 0 && pos < kmp.matches[idx - 1] + m);
      refs.matchSummary.textContent = `Found ${kmp.matches.length} exact match${kmp.matches.length === 1 ? '' : 'es'}${overlaps ? ' (including overlapping hits)' : ''}:`;
      for (const pos of kmp.matches.slice(0, 60)) {
        const badge = createEl('span', 'match-badge', `@${pos}..${pos + m - 1}`);
        badge.title = `Match starting at index ${pos}`;
        refs.matchBadges.appendChild(badge);
      }
      if (kmp.matches.length > 60) {
        refs.matchBadges.appendChild(createEl('span', 'match-badge is-more', `+${kmp.matches.length - 60} more`));
      }
    }

    const notices = [];
    if (n > MAX_VISUAL_CHARS) {
      notices.push(`Ribbon preview shows first ${MAX_VISUAL_CHARS} of ${n} text characters`);
    }
    if (kmp.truncated || z.truncated) {
      notices.push(`step trace capped at ${DEFAULT_MAX_TRACE_STEPS} steps`);
    }
    if (notices.length > 0) {
      refs.truncationNote.hidden = false;
      refs.truncationNote.textContent = `Note: Exact matches and full comparison counts are computed across the entire input (${notices.join('; ')}).`;
    } else {
      refs.truncationNote.hidden = true;
    }
  }

  function renderTextRibbon() {
    const { text, pattern, kmp } = state.result;
    refs.textRibbon.innerHTML = '';
    if (!text.length) {
      refs.textRibbon.appendChild(createEl('span', 'empty-state', 'Empty text'));
      return;
    }
    const { coverage, starts } = buildMatchCoverage(text.length, pattern.length, kmp.matches);
    const limit = Math.min(text.length, MAX_VISUAL_CHARS);
    const kmpStep = getCurrentKmpStep();

    for (let i = 0; i < limit; i += 1) {
      const cell = createEl('div', 'char-cell');
      if (coverage[i] > 0) cell.classList.add('is-match');
      if (coverage[i] > 1) cell.classList.add('is-overlap');
      if (starts.has(i)) cell.classList.add('is-match-start');
      if (kmpStep && kmpStep.phase === 'scan' && kmpStep.i === i) {
        cell.classList.add(kmpStep.matched ? 'is-cursor-hit' : 'is-cursor-miss');
      }
      cell.appendChild(createEl('span', 'char-idx', String(i)));
      cell.appendChild(createEl('span', 'char-val', displayChar(text[i])));
      refs.textRibbon.appendChild(cell);
    }
    if (text.length > limit) {
      refs.textRibbon.appendChild(createEl('span', 'ellipsis-chip', `+${text.length - limit} chars`));
    }
  }

  function renderLpsTable() {
    const { pattern, kmp } = state.result;
    const step = getCurrentKmpStep();
    refs.lpsTable.innerHTML = '';
    if (!pattern.length) {
      refs.lpsTable.appendChild(createEl('span', 'empty-state', 'No pattern entered'));
      return;
    }

    const inLpsPhase = step && step.phase === 'lps';
    const snapshot = inLpsPhase ? step.lpsSnapshot : kmp.lps;
    const limit = Math.min(pattern.length, MAX_VISUAL_CHARS);

    for (let idx = 0; idx < limit; idx += 1) {
      const cell = createEl('div', 'array-cell lps-cell');
      if (inLpsPhase) {
        if (idx === step.i) cell.classList.add(step.matched ? 'is-active-match' : 'is-active-miss');
        if (idx === step.j) cell.classList.add('is-ref');
      } else if (step && step.phase === 'scan' && idx === step.j) {
        cell.classList.add(step.matched ? 'is-active-match' : 'is-active-miss');
      }

      const tags = [];
      if (inLpsPhase && idx === step.i) tags.push('i');
      if (inLpsPhase && idx === step.j) tags.push('len');
      if (step && step.phase === 'scan' && idx === step.j) tags.push('j');

      const tagRow = createEl('span', 'ptr-row', tags.join('/') || ' ');
      const idxEl = createEl('span', 'cell-idx', String(idx));
      const chEl = createEl('span', 'cell-char', displayChar(pattern[idx]));
      const valEl = createEl('span', 'cell-val', String(snapshot[idx] ?? 0));

      cell.append(tagRow, idxEl, chEl, valEl);
      refs.lpsTable.appendChild(cell);
    }
  }

  function renderKmpScanRibbon() {
    const { text, pattern } = state.result;
    const step = getCurrentKmpStep();
    refs.kmpScanRibbon.innerHTML = '';
    if (!text.length || !pattern.length) {
      refs.kmpScanRibbon.appendChild(createEl('span', 'empty-state', 'Provide text and pattern to visualize KMP window alignment.'));
      return;
    }

    const alignStart = step && step.phase === 'scan' ? step.alignStart : 0;
    const limit = Math.min(text.length, MAX_VISUAL_CHARS);
    const windowSize = Math.min(limit, 24);
    const viewStart = Math.max(0, Math.min(alignStart - 4, limit - windowSize));
    const viewEnd = Math.min(limit, viewStart + windowSize);

    const textRow = createEl('div', 'align-row');
    textRow.appendChild(createEl('span', 'align-label', 'T'));
    const patRow = createEl('div', 'align-row');
    patRow.appendChild(createEl('span', 'align-label', 'P'));

    for (let ti = viewStart; ti < viewEnd; ti += 1) {
      const tCell = createEl('div', 'mini-cell');
      tCell.appendChild(createEl('span', 'mini-idx', String(ti)));
      tCell.appendChild(createEl('span', 'mini-ch', displayChar(text[ti])));

      const pj = ti - alignStart;
      const pCell = createEl('div', 'mini-cell');
      if (pj >= 0 && pj < pattern.length) {
        pCell.classList.add('is-in-window');
        pCell.appendChild(createEl('span', 'mini-idx', String(pj)));
        pCell.appendChild(createEl('span', 'mini-ch', displayChar(pattern[pj])));
      } else {
        pCell.classList.add('is-blank');
        pCell.appendChild(createEl('span', 'mini-idx', ' '));
        pCell.appendChild(createEl('span', 'mini-ch', ' '));
      }

      if (step && step.phase === 'scan' && ti === step.i && pj === step.j) {
        const cls = step.matched ? 'is-active-match' : 'is-active-miss';
        tCell.classList.add(cls);
        pCell.classList.add(cls);
      } else if (step && step.phase === 'scan' && pj >= 0 && pj < step.j) {
        tCell.classList.add('is-matched-prefix');
        pCell.classList.add('is-matched-prefix');
      }

      textRow.appendChild(tCell);
      patRow.appendChild(pCell);
    }

    refs.kmpScanRibbon.append(textRow, patRow);
  }

  function renderZTable() {
    const { pattern, z } = state.result;
    const step = getCurrentZStep();
    refs.zTable.innerHTML = '';

    const combinedLen = z.combined.length;
    if (combinedLen === 0 || pattern.length === 0) {
      refs.zBoxIndicator.textContent = 'Z-box: —';
      refs.zTable.appendChild(createEl('span', 'empty-state', 'No combined sequence'));
      return;
    }

    const activeL = step ? step.l : 0;
    const activeR = step ? step.r : 0;
    const hasBox = step && activeR > 0 && activeL > 0 && activeR >= activeL;
    refs.zBoxIndicator.textContent = hasBox
      ? `Active Z-box: [${activeL}, ${activeR}] (width ${activeR - activeL + 1})`
      : 'Active Z-box: none';

    const snapshot = step ? step.zSnapshot : z.zArray;
    const limit = Math.min(combinedLen, MAX_COMBINED_VISUAL);

    for (let idx = 0; idx < limit; idx += 1) {
      const isSentinel = idx === z.sentinelIndex;
      const isPattern = idx < z.sentinelIndex;
      const cell = createEl('div', 'array-cell z-cell');
      if (isSentinel) cell.classList.add('is-sentinel');
      else if (isPattern) cell.classList.add('is-pattern-zone');
      else cell.classList.add('is-text-zone');

      if (hasBox && idx >= activeL && idx <= activeR) {
        cell.classList.add('in-zbox');
        if (idx === activeL) cell.classList.add('zbox-start');
        if (idx === activeR) cell.classList.add('zbox-end');
      }

      if (step && idx === step.i) {
        cell.classList.add(step.action === 'z-hit' ? 'is-z-hit' : step.matched ? 'is-active-match' : 'is-active-miss');
      } else if (step && (idx === step.leftIdx || idx === step.rightIdx) && step.phase === 'z-expand') {
        cell.classList.add('is-ref');
      } else if (idx > z.sentinelIndex && snapshot[idx] === pattern.length && (!step || idx <= step.i)) {
        cell.classList.add('is-z-hit-done');
      }

      const tags = [];
      if (hasBox && idx === activeL) tags.push('L');
      if (hasBox && idx === activeR) tags.push('R');
      if (step && idx === step.i) tags.push('i');

      const zDisplay = idx === 0 ? '—' : String(snapshot[idx] ?? 0);
      const cellCh = displayChar(z.combined[idx], isSentinel);

      const bracket = createEl('span', 'zbox-bracket-label', tags.join('/') || ' ');
      const idxEl = createEl('span', 'cell-idx', String(idx));
      const chEl = createEl('span', 'cell-char', cellCh);
      const valEl = createEl('span', 'cell-val', zDisplay);

      cell.append(bracket, idxEl, chEl, valEl);
      refs.zTable.appendChild(cell);
    }

    if (combinedLen > limit) {
      refs.zTable.appendChild(createEl('span', 'ellipsis-chip', `+${combinedLen - limit} cells`));
    }
  }

  function renderStepLogs() {
    const kmpSteps = state.result.kmp.steps;
    const zSteps = state.result.z.steps;
    const kmpStep = getCurrentKmpStep();
    const zStep = getCurrentZStep();

    refs.kmpStepText.textContent = kmpStep
      ? kmpStep.message
      : 'No KMP steps recorded for empty pattern.';
    refs.zStepText.textContent = zStep
      ? zStep.message
      : 'No Z-Algorithm steps recorded for empty pattern.';

    renderLogList(refs.kmpStepLog, kmpSteps, Math.min(state.stepIdx, Math.max(0, kmpSteps.length - 1)));
    renderLogList(refs.zStepLog, zSteps, Math.min(state.stepIdx, Math.max(0, zSteps.length - 1)));
  }

  function renderLogList(container, steps, activeIndex) {
    container.innerHTML = '';
    if (!steps.length) {
      container.appendChild(createEl('li', 'log-empty', 'No steps yet.'));
      return;
    }
    const start = Math.max(0, activeIndex - 3);
    const end = Math.min(steps.length, start + 8);
    for (let s = start; s < end; s += 1) {
      const li = createEl('li', s === activeIndex ? 'log-item is-current' : 'log-item');
      li.appendChild(createEl('span', 'log-num', `#${s + 1}`));
      li.appendChild(createEl('span', 'log-msg', steps[s].message));
      container.appendChild(li);
    }
  }

  function renderStep() {
    const total = state.maxSteps;
    refs.stepCounter.textContent = total > 0
      ? `Step ${state.stepIdx + 1} / ${total}`
      : 'Step 0 / 0';
    refs.scrubber.max = String(Math.max(0, total - 1));
    refs.scrubber.value = String(state.stepIdx);
    refs.scrubber.disabled = total <= 1;
    refs.prevBtn.disabled = state.stepIdx <= 0;
    refs.nextBtn.disabled = total === 0 || state.stepIdx >= total - 1;
    refs.playBtn.disabled = total <= 1;

    renderTextRibbon();
    renderLpsTable();
    renderKmpScanRibbon();
    renderZTable();
    renderStepLogs();
  }

  function runAnalysis() {
    stopPlayback();
    const text = refs.textInput.value;
    const pattern = refs.patternInput.value;

    if (!pattern) {
      refs.errorBanner.hidden = false;
      refs.errorBanner.textContent = 'Pattern cannot be empty — enter at least 1 character to run KMP & Z-Algorithm.';
    } else {
      refs.errorBanner.hidden = true;
    }

    state.result = matcher.compareAlgorithms(text, pattern, DEFAULT_MAX_TRACE_STEPS);
    state.maxSteps = Math.max(state.result.kmp.steps.length, state.result.z.steps.length);
    state.stepIdx = 0;

    renderSummaryMetrics();
    renderStep();
  }

  function stepForward() {
    if (state.stepIdx < state.maxSteps - 1) {
      state.stepIdx += 1;
      renderStep();
    } else {
      stopPlayback();
    }
  }

  function stepBack() {
    if (state.stepIdx > 0) {
      state.stepIdx -= 1;
      renderStep();
    }
  }

  function togglePlay() {
    if (state.timerId !== null) {
      stopPlayback();
      return;
    }
    if (state.maxSteps <= 1) return;
    if (state.stepIdx >= state.maxSteps - 1) {
      state.stepIdx = 0;
      renderStep();
    }
    const intervalMs = Number(refs.speedSelect.value) || 450;
    refs.playBtn.textContent = 'Pause';
    refs.playBtn.setAttribute('aria-pressed', 'true');
    state.timerId = window.setInterval(stepForward, intervalMs);
  }

  refs.runBtn.addEventListener('click', runAnalysis);
  refs.textInput.addEventListener('input', runAnalysis);
  refs.patternInput.addEventListener('input', runAnalysis);
  refs.swapBtn.addEventListener('click', () => {
    const tmp = refs.textInput.value;
    refs.textInput.value = refs.patternInput.value;
    refs.patternInput.value = tmp;
    runAnalysis();
  });
  refs.resetBtn.addEventListener('click', () => {
    stopPlayback();
    state.stepIdx = 0;
    renderStep();
  });
  refs.prevBtn.addEventListener('click', () => {
    stopPlayback();
    stepBack();
  });
  refs.nextBtn.addEventListener('click', () => {
    stopPlayback();
    stepForward();
  });
  refs.playBtn.addEventListener('click', togglePlay);
  refs.scrubber.addEventListener('input', () => {
    stopPlayback();
    state.stepIdx = Number(refs.scrubber.value) || 0;
    renderStep();
  });
  refs.speedSelect.addEventListener('change', () => {
    if (state.timerId !== null) {
      stopPlayback();
      togglePlay();
    }
  });

  renderPresets();
  refs.textInput.value = PRESETS[0].text;
  refs.patternInput.value = PRESETS[0].pattern;
  const firstChip = refs.presetBar.querySelector('.preset-chip');
  if (firstChip) firstChip.classList.add('is-active');
  runAnalysis();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountApp);
  } else {
    mountApp();
  }
}

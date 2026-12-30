const DEFAULT_MAX_TRACE_STEPS = 400;
const MAX_VISUAL_CELLS = 96;
const SENTINEL_SYMBOL = Symbol('aerospace-orbiter-z-sentinel');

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
  return SENTINEL_SYMBOL;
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

function formatGlyph(ch, isSentinel = false) {
  if (isSentinel || typeof ch === 'symbol') return '◇';
  if (ch === ' ') return '·';
  if (ch === '\t') return '⇥';
  if (ch === '\n') return '↵';
  if (ch === '\r') return '⏎';
  if (ch === '\u0000') return '\\0';
  return String(ch);
}

export class AerospaceOrbiterLinearMatcher {
  #computeLpsCore(pattern, recordSteps = false, maxSteps = DEFAULT_MAX_TRACE_STEPS) {
    if (typeof pattern !== 'string' || pattern.length === 0) {
      return { lps: [], comparisons: 0, steps: [], truncated: false };
    }

    const m = pattern.length;
    const lps = new Array(m).fill(0);
    const steps = [];
    let comparisons = 0;
    let truncated = false;
    let len = 0;
    let i = 1;

    while (i < m) {
      comparisons += 1;
      const patternChar = pattern[i];
      const prefixChar = pattern[len];
      const matched = patternChar === prefixChar;

      if (matched) {
        len += 1;
        lps[i] = len;
        if (recordSteps) {
          if (steps.length < maxSteps) {
            steps.push({
              phase: 'lps',
              index: i,
              prefixIndex: len - 1,
              patternChar,
              prefixChar,
              matched: true,
              action: 'lps-match',
              lpsValue: len,
              nextLen: len,
              lpsSnapshot: lps.slice(),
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
          if (steps.length < maxSteps) {
            steps.push({
              phase: 'lps',
              index: i,
              prefixIndex: len,
              patternChar,
              prefixChar,
              matched: false,
              action: 'lps-fallback',
              lpsValue: lps[i],
              nextLen,
              lpsSnapshot: lps.slice(),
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
          if (steps.length < maxSteps) {
            steps.push({
              phase: 'lps',
              index: i,
              prefixIndex: 0,
              patternChar,
              prefixChar,
              matched: false,
              action: 'lps-zero',
              lpsValue: 0,
              nextLen: 0,
              lpsSnapshot: lps.slice(),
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

  #computeZCore(str, recordSteps = false, maxSteps = DEFAULT_MAX_TRACE_STEPS, sentinelIndex = -1) {
    const isSeq = typeof str === 'string' || Array.isArray(str);
    if (!isSeq || str.length === 0) {
      return { z: [], comparisons: 0, reusedSkips: 0, boxes: [], steps: [], truncated: false };
    }

    const n = str.length;
    const z = new Array(n).fill(0);
    const boxes = [];
    const steps = [];
    let comparisons = 0;
    let reusedSkips = 0;
    let truncated = false;
    let l = 0;
    let r = 0;

    const pushStep = (entry) => {
      if (!recordSteps) return;
      if (steps.length < maxSteps) {
        steps.push(entry);
      } else {
        truncated = true;
      }
    };

    for (let i = 1; i < n; i += 1) {
      let insideBox = false;
      let mirrorIndex = -1;

      if (i <= r) {
        insideBox = true;
        mirrorIndex = i - l;
        z[i] = Math.min(r - i + 1, z[mirrorIndex]);
      }

      const strictlyInterior = insideBox && z[mirrorIndex] < r - i + 1;

      if (strictlyInterior) {
        reusedSkips += 1;
        pushStep({
          phase: 'z',
          i,
          compareLeft: -1,
          compareRight: -1,
          matched: null,
          action: 'z-reuse',
          mirrorIndex,
          l,
          r,
          zValue: z[i],
          zSnapshot: recordSteps ? z.slice() : null,
          comparisonsSoFar: comparisons,
          reusedSoFar: reusedSkips,
          isSentinelCompare: false,
        });
      } else {
        while (i + z[i] < n) {
          const leftIdx = z[i];
          const rightIdx = i + z[i];
          comparisons += 1;
          const matched = str[leftIdx] === str[rightIdx];
          const isSentinelCompare = leftIdx === sentinelIndex || rightIdx === sentinelIndex;

          if (matched) {
            z[i] += 1;
            pushStep({
              phase: 'z',
              i,
              compareLeft: leftIdx,
              compareRight: rightIdx,
              matched: true,
              action: insideBox ? 'z-extend-match' : 'z-match',
              mirrorIndex,
              l,
              r,
              zValue: z[i],
              zSnapshot: recordSteps ? z.slice() : null,
              comparisonsSoFar: comparisons,
              reusedSoFar: reusedSkips,
              isSentinelCompare,
            });
          } else {
            pushStep({
              phase: 'z',
              i,
              compareLeft: leftIdx,
              compareRight: rightIdx,
              matched: false,
              action: isSentinelCompare ? 'z-sentinel-stop' : 'z-mismatch',
              mirrorIndex,
              l,
              r,
              zValue: z[i],
              zSnapshot: recordSteps ? z.slice() : null,
              comparisonsSoFar: comparisons,
              reusedSoFar: reusedSkips,
              isSentinelCompare,
            });
            break;
          }
        }
      }

      if (z[i] > 0 && i + z[i] - 1 > r) {
        l = i;
        r = i + z[i] - 1;
        boxes.push({
          l,
          r,
          length: r - l + 1,
          sourceIndex: i,
        });
        pushStep({
          phase: 'z',
          i,
          compareLeft: -1,
          compareRight: -1,
          matched: null,
          action: 'z-box-update',
          mirrorIndex,
          l,
          r,
          zValue: z[i],
          zSnapshot: recordSteps ? z.slice() : null,
          comparisonsSoFar: comparisons,
          reusedSoFar: reusedSkips,
          isSentinelCompare: false,
        });
      }
    }

    return { z, comparisons, reusedSkips, boxes, steps, truncated };
  }

  computeLps(pattern) {
    return this.#computeLpsCore(pattern, false).lps;
  }

  searchKmp(text, pattern) {
    if (typeof text !== 'string' || typeof pattern !== 'string' || pattern.length === 0) {
      return { matches: [], lps: [], comparisons: 0 };
    }

    const lps = this.computeLps(pattern);
    const n = text.length;
    const m = pattern.length;
    if (n === 0 || m > n) {
      return { matches: [], lps, comparisons: 0 };
    }

    const matches = [];
    let comparisons = 0;
    let i = 0;
    let j = 0;

    while (i < n) {
      comparisons += 1;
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

    return { matches, lps, comparisons };
  }

  computeZArray(str) {
    const result = this.#computeZCore(str, false);
    return { z: result.z, comparisons: result.comparisons };
  }

  searchZ(text, pattern) {
    if (typeof text !== 'string' || typeof pattern !== 'string' || pattern.length === 0) {
      return { matches: [], zArray: [], comparisons: 0 };
    }

    const m = pattern.length;
    const { combined } = buildCombinedSequence(pattern, text);
    const offset = m + 1;
    const { z, comparisons } = this.#computeZCore(combined, false, 0, m);
    const matches = [];

    for (let i = offset; i < combined.length; i += 1) {
      if (z[i] === m) {
        matches.push(i - offset);
      }
    }

    return { matches, zArray: z, comparisons };
  }

  traceKmp(text, pattern, maxSteps = DEFAULT_MAX_TRACE_STEPS) {
    const safeMax = Number.isFinite(maxSteps) && maxSteps >= 0 ? Math.floor(maxSteps) : DEFAULT_MAX_TRACE_STEPS;
    if (typeof text !== 'string' || typeof pattern !== 'string' || pattern.length === 0) {
      return {
        matches: [],
        lps: [],
        lpsComparisons: 0,
        searchComparisons: 0,
        totalComparisons: 0,
        steps: [],
        truncated: false,
      };
    }

    const lpsResult = this.#computeLpsCore(pattern, true, safeMax);
    const lps = lpsResult.lps;
    const steps = lpsResult.steps;
    let truncated = lpsResult.truncated;

    const n = text.length;
    const m = pattern.length;
    const matches = [];
    let searchComparisons = 0;

    if (n > 0 && m <= n) {
      let i = 0;
      let j = 0;
      while (i < n) {
        searchComparisons += 1;
        const textChar = text[i];
        const patternChar = pattern[j];
        const matched = textChar === patternChar;

        if (matched) {
          const prevI = i;
          const prevJ = j;
          i += 1;
          j += 1;
          let foundAt = -1;
          let nextJ = j;

          if (j === m) {
            foundAt = i - j;
            matches.push(foundAt);
            nextJ = lps[j - 1];
            j = nextJ;
          }

          if (steps.length < safeMax) {
            steps.push({
              phase: 'search',
              i: prevI,
              j: prevJ,
              alignStart: prevI - prevJ,
              textChar,
              patternChar,
              matched: true,
              action: foundAt >= 0 ? 'match-complete' : 'char-match',
              foundAt,
              nextI: i,
              nextJ,
              comparisonsSoFar: searchComparisons,
              totalComparisonsSoFar: lpsResult.comparisons + searchComparisons,
            });
          } else {
            truncated = true;
          }
        } else if (j !== 0) {
          const nextJ = lps[j - 1];
          if (steps.length < safeMax) {
            steps.push({
              phase: 'search',
              i,
              j,
              alignStart: i - j,
              textChar,
              patternChar,
              matched: false,
              action: 'lps-shift',
              foundAt: -1,
              nextI: i,
              nextJ,
              comparisonsSoFar: searchComparisons,
              totalComparisonsSoFar: lpsResult.comparisons + searchComparisons,
            });
          } else {
            truncated = true;
          }
          j = nextJ;
        } else {
          if (steps.length < safeMax) {
            steps.push({
              phase: 'search',
              i,
              j: 0,
              alignStart: i,
              textChar,
              patternChar,
              matched: false,
              action: 'advance-text',
              foundAt: -1,
              nextI: i + 1,
              nextJ: 0,
              comparisonsSoFar: searchComparisons,
              totalComparisonsSoFar: lpsResult.comparisons + searchComparisons,
            });
          } else {
            truncated = true;
          }
          i += 1;
        }
      }
    }

    return {
      matches,
      lps,
      lpsComparisons: lpsResult.comparisons,
      searchComparisons,
      totalComparisons: lpsResult.comparisons + searchComparisons,
      steps,
      truncated,
    };
  }

  traceZ(text, pattern, maxSteps = DEFAULT_MAX_TRACE_STEPS) {
    const safeMax = Number.isFinite(maxSteps) && maxSteps >= 0 ? Math.floor(maxSteps) : DEFAULT_MAX_TRACE_STEPS;
    if (typeof text !== 'string' || typeof pattern !== 'string' || pattern.length === 0) {
      return {
        matches: [],
        zArray: [],
        combinedChars: [],
        sentinelIndex: -1,
        comparisons: 0,
        reusedSkips: 0,
        boxes: [],
        steps: [],
        truncated: false,
      };
    }

    const m = pattern.length;
    const { combined } = buildCombinedSequence(pattern, text);
    const offset = m + 1;
    const core = this.#computeZCore(combined, true, safeMax, m);
    const matches = [];
    for (let i = offset; i < combined.length; i += 1) {
      if (core.z[i] === m) {
        matches.push(i - offset);
      }
    }

    const combinedChars = new Array(combined.length);
    for (let i = 0; i < combined.length; i += 1) {
      combinedChars[i] = formatGlyph(combined[i], i === m);
    }

    return {
      matches,
      zArray: core.z,
      combinedChars,
      sentinelIndex: m,
      comparisons: core.comparisons,
      reusedSkips: core.reusedSkips,
      boxes: core.boxes,
      steps: core.steps,
      truncated: core.truncated,
    };
  }

  compareNaive(text, pattern) {
    if (typeof text !== 'string' || typeof pattern !== 'string' || pattern.length === 0) {
      return { matches: [], comparisons: 0 };
    }
    const n = text.length;
    const m = pattern.length;
    const matches = [];
    let comparisons = 0;
    for (let s = 0; s <= n - m; s += 1) {
      let matched = true;
      for (let k = 0; k < m; k += 1) {
        comparisons += 1;
        if (text[s + k] !== pattern[k]) {
          matched = false;
          break;
        }
      }
      if (matched) matches.push(s);
    }
    return { matches, comparisons };
  }
}

const PRESETS = [
  {
    id: 'overlapping-beacon',
    label: 'Overlapping Beacon',
    text: 'ABABAABABABA',
    pattern: 'ABA',
  },
  {
    id: 'sync-frame',
    label: 'Orbital Sync Frame',
    text: 'ORB-SYNCSYNC-ORB-SYNC',
    pattern: 'SYNC',
  },
  {
    id: 'carrier-burst',
    label: 'Worst-Case Carrier',
    text: 'AAAAAAAAAAAAB',
    pattern: 'AAAAB',
  },
  {
    id: 'no-match',
    label: 'No-Lock Telemetry',
    text: 'TX-442-NOMINAL-APOGEE',
    pattern: 'PERIGEE',
  },
];

function describeKmpStep(step) {
  if (!step) return 'No KMP comparison steps generated for this input.';
  if (step.phase === 'lps') {
    if (step.action === 'lps-match') {
      return `LPS[${step.index}]: P[${step.index}] '${formatGlyph(step.patternChar)}' == P[${step.prefixIndex}] '${formatGlyph(step.prefixChar)}' → set LPS[${step.index}] = ${step.lpsValue}.`;
    }
    if (step.action === 'lps-fallback') {
      return `LPS[${step.index}]: '${formatGlyph(step.patternChar)}' != '${formatGlyph(step.prefixChar)}' → fallback len to LPS[${step.prefixIndex - 1}] = ${step.nextLen}.`;
    }
    return `LPS[${step.index}]: '${formatGlyph(step.patternChar)}' != '${formatGlyph(step.prefixChar)}' at len 0 → set LPS[${step.index}] = 0.`;
  }
  if (step.action === 'match-complete') {
    return `Match locked at T[${step.foundAt}]! P[${step.j}] matched T[${step.i}]; shift j → LPS[${step.j}] = ${step.nextJ}.`;
  }
  if (step.action === 'char-match') {
    return `Compare T[${step.i}] '${formatGlyph(step.textChar)}' == P[${step.j}] '${formatGlyph(step.patternChar)}' → advance (i=${step.nextI}, j=${step.nextJ}).`;
  }
  if (step.action === 'lps-shift') {
    return `Mismatch T[${step.i}] '${formatGlyph(step.textChar)}' != P[${step.j}] '${formatGlyph(step.patternChar)}' → shift pattern via LPS[${step.j - 1}] = ${step.nextJ}.`;
  }
  return `Mismatch T[${step.i}] '${formatGlyph(step.textChar)}' != P[0] '${formatGlyph(step.patternChar)}' → advance i to ${step.nextI}.`;
}

function describeZStep(step, sentinelIndex) {
  if (!step) return 'No Z-Algorithm comparison steps generated for this input.';
  if (step.action === 'z-reuse') {
    return `Index ${step.i} inside Z-box [${step.l}, ${step.r}]: strictly interior copy Z[${step.mirrorIndex}] = ${step.zValue} (0 comparisons!).`;
  }
  if (step.action === 'z-box-update') {
    return `Z-box expanded to [${step.l}, ${step.r}] (length ${step.r - step.l + 1}) from i = ${step.i}.`;
  }
  if (step.action === 'z-sentinel-stop') {
    const side =
      step.compareRight === sentinelIndex
        ? `sentinel index ${step.compareRight}`
        : `compare hitting sentinel at ${step.compareLeft === sentinelIndex ? step.compareLeft : step.compareRight}`;
    return `Sentinel guard reached (${side}) → Z[${step.i}] = ${step.zValue}.`;
  }
  if (step.matched) {
    const verb = step.action === 'z-extend-match' ? 'Extend Z-box' : 'Prefix match';
    return `${verb}: S[${step.compareLeft}] == S[${step.compareRight}] → Z[${step.i}] = ${step.zValue}.`;
  }
  return `Mismatch: S[${step.compareLeft}] != S[${step.compareRight}] → finalize Z[${step.i}] = ${step.zValue}.`;
}

function initMatcherUI() {
  const matcher = new AerospaceOrbiterLinearMatcher();

  const textInput = document.getElementById('text-input');
  const patternInput = document.getElementById('pattern-input');
  const runBtn = document.getElementById('run-btn');
  const presetRow = document.getElementById('preset-row');
  const parityBadge = document.getElementById('parity-badge');

  const kmpSearchCmpEl = document.getElementById('kmp-search-cmp');
  const kmpLpsCmpEl = document.getElementById('kmp-lps-cmp');
  const zCmpEl = document.getElementById('z-cmp');
  const zReuseEl = document.getElementById('z-reuse');
  const naiveCmpEl = document.getElementById('naive-cmp');
  const matchCountEl = document.getElementById('match-count');

  const textStreamEl = document.getElementById('text-stream');
  const matchBadgesEl = document.getElementById('match-badges');
  const truncationNoticeEl = document.getElementById('truncation-notice');

  const lpsTableEl = document.getElementById('lps-table');
  const kmpAlignEl = document.getElementById('kmp-alignment');
  const kmpNarrativeEl = document.getElementById('kmp-narrative');
  const kmpStepCounterEl = document.getElementById('kmp-step-counter');

  const zTableEl = document.getElementById('z-table');
  const zBoxTrackEl = document.getElementById('z-box-track');
  const zNarrativeEl = document.getElementById('z-narrative');
  const zStepCounterEl = document.getElementById('z-step-counter');

  const stepPrevBtn = document.getElementById('step-prev-btn');
  const stepPlayBtn = document.getElementById('step-play-btn');
  const stepNextBtn = document.getElementById('step-next-btn');
  const stepResetBtn = document.getElementById('step-reset-btn');
  const stepSlider = document.getElementById('step-slider');
  const speedSelect = document.getElementById('speed-select');
  const globalStepLabel = document.getElementById('global-step-label');

  let state = {
    text: '',
    pattern: '',
    kmpTrace: null,
    zTrace: null,
    naive: null,
    stepIdx: 0,
    maxStepIdx: 0,
    timerId: null,
  };

  function stopPlayback() {
    if (state.timerId !== null) {
      window.clearInterval(state.timerId);
      state.timerId = null;
    }
    stepPlayBtn.textContent = 'Play';
    stepPlayBtn.setAttribute('aria-pressed', 'false');
  }

  function buildCell(index, glyph, value, classes = [], subLabel = '') {
    const cell = document.createElement('div');
    cell.className = ['array-cell', ...classes].join(' ');

    const idxEl = document.createElement('span');
    idxEl.className = 'cell-index';
    idxEl.textContent = String(index);

    const charEl = document.createElement('span');
    charEl.className = 'cell-char';
    charEl.textContent = glyph;

    const valEl = document.createElement('span');
    valEl.className = 'cell-value';
    valEl.textContent = String(value);

    cell.append(idxEl, charEl, valEl);
    if (subLabel) {
      const tag = document.createElement('span');
      tag.className = 'cell-tag';
      tag.textContent = subLabel;
      cell.appendChild(tag);
    }
    return cell;
  }

  function renderPresets() {
    presetRow.replaceChildren(...PRESETS.map((preset) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'preset-btn';
      btn.textContent = preset.label;
      btn.addEventListener('click', () => {
        textInput.value = preset.text;
        patternInput.value = preset.pattern;
        recompute();
      });
      return btn;
    }));
  }

  function renderTextHighlights(text, pattern, matches, activeKmpStep) {
    const m = pattern.length;
    const matchCoverage = new Array(text.length).fill(0);
    const matchStarts = new Set(matches);

    for (const start of matches) {
      for (let k = 0; k < m && start + k < text.length; k += 1) {
        matchCoverage[start + k] += 1;
      }
    }

    const visibleLen = Math.min(text.length, MAX_VISUAL_CELLS);
    const nodes = [];
    for (let i = 0; i < visibleLen; i += 1) {
      const cell = document.createElement('div');
      const classes = ['stream-cell'];
      if (matchCoverage[i] > 0) classes.push('is-match');
      if (matchCoverage[i] > 1) classes.push('is-overlap');
      if (matchStarts.has(i)) classes.push('is-match-start');
      if (activeKmpStep && activeKmpStep.phase === 'search' && activeKmpStep.i === i) {
        classes.push(activeKmpStep.matched ? 'is-cursor-match' : 'is-cursor-miss');
      }
      cell.className = classes.join(' ');

      const idxEl = document.createElement('span');
      idxEl.className = 'cell-index';
      idxEl.textContent = String(i);

      const chEl = document.createElement('span');
      chEl.className = 'cell-char';
      chEl.textContent = formatGlyph(text[i]);

      cell.append(idxEl, chEl);
      nodes.push(cell);
    }

    if (nodes.length === 0) {
      const empty = document.createElement('span');
      empty.className = 'empty-hint';
      empty.textContent = 'Empty telemetry stream';
      textStreamEl.replaceChildren(empty);
    } else {
      textStreamEl.replaceChildren(...nodes);
    }

    if (matches.length === 0) {
      const badge = document.createElement('span');
      badge.className = 'match-badge is-empty';
      badge.textContent = pattern.length ? 'No matches locked' : 'Enter a pattern to search';
      matchBadgesEl.replaceChildren(badge);
    } else {
      matchBadgesEl.replaceChildren(...matches.map((pos) => {
        const badge = document.createElement('span');
        badge.className = 'match-badge';
        badge.textContent = `@${pos}..${pos + m - 1}`;
        return badge;
      }));
    }
  }

  function renderKmpPane(kmpStep) {
    const { text, pattern, kmpTrace } = state;
    const m = pattern.length;
    const lpsSnapshot =
      kmpStep && kmpStep.phase === 'lps' ? kmpStep.lpsSnapshot : kmpTrace.lps;

    const visiblePatLen = Math.min(m, MAX_VISUAL_CELLS);
    const lpsCells = [];
    for (let idx = 0; idx < visiblePatLen; idx += 1) {
      const classes = [];
      let tag = '';
      if (kmpStep) {
        if (kmpStep.phase === 'lps') {
          if (idx === kmpStep.index) {
            classes.push(kmpStep.matched ? 'is-match' : 'is-mismatch');
            tag = 'i';
          } else if (idx === kmpStep.prefixIndex) {
            classes.push('is-active');
            tag = 'len';
          }
        } else if (kmpStep.phase === 'search') {
          if (idx === kmpStep.j) {
            classes.push(kmpStep.matched ? 'is-match' : 'is-mismatch');
            tag = 'j';
          } else if (kmpStep.action === 'lps-shift' && idx === kmpStep.nextJ) {
            classes.push('is-reused');
            tag = 'next';
          }
        }
      }
      lpsCells.push(buildCell(idx, formatGlyph(pattern[idx]), lpsSnapshot[idx] ?? 0, classes, tag));
    }

    if (lpsCells.length === 0) {
      const empty = document.createElement('span');
      empty.className = 'empty-hint';
      empty.textContent = 'No pattern provided';
      lpsTableEl.replaceChildren(empty);
    } else {
      lpsTableEl.replaceChildren(...lpsCells);
    }

    // Current alignment snapshot
    if (kmpStep && kmpStep.phase === 'search' && m <= MAX_VISUAL_CELLS && text.length <= MAX_VISUAL_CELLS) {
      const alignStart = Math.max(0, kmpStep.alignStart);
      const line = document.createElement('div');
      line.className = 'align-grid';
      const cells = [];
      for (let t = 0; t < text.length; t += 1) {
        const pIdx = t - alignStart;
        const cell = document.createElement('div');
        cell.className = 'align-cell';
        if (pIdx >= 0 && pIdx < m) {
          cell.textContent = formatGlyph(pattern[pIdx]);
          cell.classList.add('has-pat');
          if (t === kmpStep.i) {
            cell.classList.add(kmpStep.matched ? 'is-match' : 'is-mismatch');
          }
        } else {
          cell.textContent = '·';
          cell.classList.add('is-pad');
        }
        cells.push(cell);
      }
      line.replaceChildren(...cells);
      kmpAlignEl.replaceChildren(line);
    } else {
      const hint = document.createElement('span');
      hint.className = 'empty-hint';
      hint.textContent =
        kmpStep && kmpStep.phase === 'lps'
          ? 'Building LPS prefix table before text scan…'
          : 'Step into search phase to inspect pattern alignment.';
      kmpAlignEl.replaceChildren(hint);
    }

    const totalKmpSteps = kmpTrace.steps.length;
    const shownStep = totalKmpSteps ? Math.min(state.stepIdx + 1, totalKmpSteps) : 0;
    kmpStepCounterEl.textContent = `Step ${shownStep} / ${totalKmpSteps}`;
    kmpNarrativeEl.textContent = describeKmpStep(kmpStep);
  }

  function renderZPane(zStep) {
    const { pattern, zTrace } = state;
    const totalLen = zTrace.combinedChars.length;
    const visibleLen = Math.min(totalLen, MAX_VISUAL_CELLS);
    const zSnapshot = zStep && zStep.zSnapshot ? zStep.zSnapshot : zTrace.zArray;
    const activeL = zStep && zStep.r >= zStep.l && zStep.r > 0 ? zStep.l : -1;
    const activeR = zStep && zStep.r >= zStep.l && zStep.r > 0 ? zStep.r : -1;
    const matchSet = new Set(zTrace.matches.map((pos) => pos + zTrace.sentinelIndex + 1));

    const cells = [];
    for (let idx = 0; idx < visibleLen; idx += 1) {
      const classes = [];
      let tag = '';
      if (idx === zTrace.sentinelIndex) {
        classes.push('is-sentinel');
        tag = 'SEP';
      } else if (matchSet.has(idx)) {
        classes.push('is-match-origin');
        tag = 'HIT';
      }

      if (activeL >= 0 && idx >= activeL && idx <= activeR) {
        classes.push('is-in-zbox');
        if (idx === activeL) classes.push('is-zbox-left');
        if (idx === activeR) classes.push('is-zbox-right');
      }

      if (zStep) {
        if (idx === zStep.compareLeft || idx === zStep.compareRight) {
          classes.push(zStep.matched ? 'is-match' : 'is-mismatch');
        }
        if (idx === zStep.i) {
          classes.push('is-active');
          if (!tag) tag = 'i';
        }
        if (zStep.action === 'z-reuse' && idx === zStep.mirrorIndex) {
          classes.push('is-reused');
          tag = 'mir';
        }
      }

      cells.push(buildCell(idx, zTrace.combinedChars[idx], zSnapshot[idx] ?? 0, classes, tag));
    }

    if (cells.length === 0) {
      const empty = document.createElement('span');
      empty.className = 'empty-hint';
      empty.textContent = 'No pattern provided';
      zTableEl.replaceChildren(empty);
    } else {
      zTableEl.replaceChildren(...cells);
    }

    // Z-box range brackets
    if (zTrace.boxes.length === 0) {
      const hint = document.createElement('span');
      hint.className = 'empty-hint';
      hint.textContent = 'No Z-box intervals formed yet.';
      zBoxTrackEl.replaceChildren(hint);
    } else {
      const boxesToShow = zTrace.boxes.slice(0, 12);
      zBoxTrackEl.replaceChildren(...boxesToShow.map((box) => {
        const chip = document.createElement('div');
        const isCurrent = activeL === box.l && activeR === box.r;
        chip.className = isCurrent ? 'z-box-bracket is-current' : 'z-box-bracket';

        const leftHook = document.createElement('span');
        leftHook.className = 'bracket-hook';
        leftHook.textContent = '[';

        const label = document.createElement('span');
        label.className = 'bracket-label';
        const region = box.l > zTrace.sentinelIndex ? `T@${box.l - pattern.length - 1}` : `P@${box.l}`;
        label.textContent = `${box.l}..${box.r} · len ${box.length} (${region})`;

        const rightHook = document.createElement('span');
        rightHook.className = 'bracket-hook';
        rightHook.textContent = ']';

        chip.append(leftHook, label, rightHook);
        return chip;
      }));
    }

    const totalZSteps = zTrace.steps.length;
    const shownStep = totalZSteps ? Math.min(state.stepIdx + 1, totalZSteps) : 0;
    zStepCounterEl.textContent = `Step ${shownStep} / ${totalZSteps}`;
    zNarrativeEl.textContent = describeZStep(zStep, zTrace.sentinelIndex);
  }

  function renderStep() {
    const kmpSteps = state.kmpTrace.steps;
    const zSteps = state.zTrace.steps;

    const kmpStep = kmpSteps.length
      ? kmpSteps[Math.min(state.stepIdx, kmpSteps.length - 1)]
      : null;
    const zStep = zSteps.length
      ? zSteps[Math.min(state.stepIdx, zSteps.length - 1)]
      : null;

    renderTextHighlights(state.text, state.pattern, state.kmpTrace.matches, kmpStep);
    renderKmpPane(kmpStep);
    renderZPane(zStep);

    stepSlider.value = String(state.stepIdx);
    globalStepLabel.textContent = state.maxStepIdx > 0
      ? `Frame ${state.stepIdx + 1} / ${state.maxStepIdx}`
      : 'Frame 0 / 0';
    stepPrevBtn.disabled = state.stepIdx <= 0;
    stepNextBtn.disabled = state.maxStepIdx === 0 || state.stepIdx >= state.maxStepIdx - 1;
    stepPlayBtn.disabled = state.maxStepIdx <= 1;
    stepResetBtn.disabled = state.stepIdx === 0;
  }

  function recompute() {
    stopPlayback();
    const text = textInput.value;
    const pattern = patternInput.value;
    const kmpTrace = matcher.traceKmp(text, pattern);
    const zTrace = matcher.traceZ(text, pattern);
    const naive = matcher.compareNaive(text, pattern);

    const parityOk =
      kmpTrace.matches.length === zTrace.matches.length &&
      kmpTrace.matches.every((val, idx) => val === zTrace.matches[idx]);

    state = {
      text,
      pattern,
      kmpTrace,
      zTrace,
      naive,
      stepIdx: 0,
      maxStepIdx: Math.max(kmpTrace.steps.length, zTrace.steps.length),
      timerId: null,
    };

    parityBadge.textContent = parityOk ? 'KMP ≡ Z Parity Verified' : 'Parity Mismatch';
    parityBadge.className = parityOk ? 'badge badge-ok' : 'badge badge-err';

    kmpSearchCmpEl.textContent = String(kmpTrace.searchComparisons);
    kmpLpsCmpEl.textContent = String(kmpTrace.lpsComparisons);
    zCmpEl.textContent = String(zTrace.comparisons);
    zReuseEl.textContent = String(zTrace.reusedSkips);
    naiveCmpEl.textContent = String(naive.comparisons);
    matchCountEl.textContent = String(kmpTrace.matches.length);

    const notes = [];
    if (text.length > MAX_VISUAL_CELLS || zTrace.combinedChars.length > MAX_VISUAL_CELLS) {
      notes.push(`Display capped to first ${MAX_VISUAL_CELLS} cells (full input still computed accurately).`);
    }
    if (kmpTrace.truncated || zTrace.truncated) {
      notes.push(`Step trace capped at ${DEFAULT_MAX_TRACE_STEPS} frames.`);
    }
    truncationNoticeEl.textContent = notes.join(' ');
    truncationNoticeEl.hidden = notes.length === 0;

    stepSlider.min = '0';
    stepSlider.max = String(Math.max(0, state.maxStepIdx - 1));
    stepSlider.disabled = state.maxStepIdx <= 1;

    renderStep();
  }

  runBtn.addEventListener('click', recompute);
  textInput.addEventListener('input', recompute);
  patternInput.addEventListener('input', recompute);

  stepPrevBtn.addEventListener('click', () => {
    stopPlayback();
    if (state.stepIdx > 0) {
      state.stepIdx -= 1;
      renderStep();
    }
  });

  stepNextBtn.addEventListener('click', () => {
    stopPlayback();
    if (state.stepIdx < state.maxStepIdx - 1) {
      state.stepIdx += 1;
      renderStep();
    }
  });

  stepResetBtn.addEventListener('click', () => {
    stopPlayback();
    state.stepIdx = 0;
    renderStep();
  });

  stepSlider.addEventListener('input', () => {
    stopPlayback();
    state.stepIdx = Number(stepSlider.value);
    renderStep();
  });

  stepPlayBtn.addEventListener('click', () => {
    if (state.timerId !== null) {
      stopPlayback();
      return;
    }
    if (state.maxStepIdx <= 1) return;
    if (state.stepIdx >= state.maxStepIdx - 1) {
      state.stepIdx = 0;
      renderStep();
    }
    stepPlayBtn.textContent = 'Pause';
    stepPlayBtn.setAttribute('aria-pressed', 'true');
    const delay = Number(speedSelect.value) || 450;
    state.timerId = window.setInterval(() => {
      if (state.stepIdx >= state.maxStepIdx - 1) {
        stopPlayback();
        return;
      }
      state.stepIdx += 1;
      renderStep();
    }, delay);
  });

  speedSelect.addEventListener('change', () => {
    if (state.timerId !== null) {
      stopPlayback();
      stepPlayBtn.click();
    }
  });

  renderPresets();
  recompute();
}

if (typeof document !== 'undefined') {
  initMatcherUI();
}

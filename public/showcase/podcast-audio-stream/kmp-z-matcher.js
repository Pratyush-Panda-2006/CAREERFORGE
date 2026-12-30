const DEFAULT_MAX_TRACE_STEPS = 400;
const MAX_VISUAL_TEXT = 120;
const MAX_VISUAL_COMBINED = 120;
const Z_SENTINEL_SYMBOL = Symbol('z-sentinel');

const DEFAULT_SAMPLE = {
  text: 'ababaababa',
  pattern: 'aba',
};

const PRESETS = [
  { label: 'Overlapping', text: 'ababaababa', pattern: 'aba' },
  { label: 'Podcast Cue', text: 'ep04-cue-aba-cue-ababa-cue-aba', pattern: 'aba' },
  { label: 'Pod Repeat', text: 'intro-pod-pod-podcast-pod', pattern: 'pod' },
  { label: 'Z-Box Reuse', text: 'aabxaabxcaabxaabxay', pattern: 'aabxaab' },
  { label: 'Dense Run', text: 'aaaaaa', pattern: 'aaa' },
  { label: 'No Match', text: 'audio-stream-wav-pcm', pattern: 'flac' },
];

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
    for (let i = 0; i < pattern.length; i += 1) {
      seq[i] = pattern[i];
    }
    seq[pattern.length] = sentinel;
    for (let i = 0; i < text.length; i += 1) {
      seq[pattern.length + 1 + i] = text[i];
    }
    return { combined: seq, sentinel, isSymbolSentinel: true };
  }
  return {
    combined: `${pattern}${sentinel}${text}`,
    sentinel,
    isSymbolSentinel: false,
  };
}

function formatVisibleChar(ch, sentinelIndex, idx) {
  if (idx === sentinelIndex) return '$';
  if (ch === ' ') return '·';
  if (ch === '\n') return '↵';
  if (ch === '\r') return '⏎';
  if (ch === '\t') return '⇥';
  if (ch === '\u0000') return '\\0';
  return String(ch);
}

function normalizeForCaseInsensitive(str) {
  let out = '';
  let changedLength = false;
  for (let i = 0; i < str.length; i += 1) {
    const ch = str[i];
    const lower = ch.toLowerCase();
    if (lower.length === 1) {
      out += lower;
    } else {
      // Preserve 1-to-1 character indexing when locale-independent lowering expands length (e.g. 'İ').
      out += ch;
      changedLength = true;
    }
  }
  return { value: out, changedLength };
}

function countOverlappingMatches(matches, patternLength) {
  let overlaps = 0;
  for (let i = 1; i < matches.length; i += 1) {
    if (matches[i] < matches[i - 1] + patternLength) {
      overlaps += 1;
    }
  }
  return overlaps;
}

export class PodcastAudioStreamLinearMatcher {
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
              i,
              j: len - 1,
              patternChar: pattern[i],
              prefixChar: pattern[len - 1],
              matched: true,
              action: 'lps-match',
              lpsValue: len,
              lpsNext: len,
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
              i,
              j: len,
              patternChar: pattern[i],
              prefixChar: pattern[len],
              matched: false,
              action: 'lps-fallback',
              lpsNext: nextLen,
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
              i,
              j: 0,
              patternChar: pattern[i],
              prefixChar: pattern[0],
              matched: false,
              action: 'lps-zero',
              lpsValue: 0,
              lpsNext: 0,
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

  _computeZInternal(
    seq,
    recordSteps = false,
    maxSteps = DEFAULT_MAX_TRACE_STEPS,
    matchLen = -1,
    offset = -1,
  ) {
    const n = seq.length;
    const z = new Array(n).fill(0);
    const boxes = [];
    const steps = [];
    let comparisons = 0;
    let reusedPositions = 0;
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
          reusedPositions += 1;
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
          boxes.push({
            id: boxes.length + 1,
            l,
            r,
            length: z[i],
            sourceIndex: i,
          });
        }
      }

      if (recordSteps) {
        if (steps.length < maxSteps) {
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
            reusedSoFar: reusedPositions,
          });
        } else {
          truncated = true;
        }
      }
    }

    return { z, comparisons, reusedPositions, boxes, steps, truncated };
  }

  computeLps(pattern) {
    if (typeof pattern !== 'string' || pattern.length === 0) {
      return [];
    }
    return this._computeLpsInternal(pattern, false).lps;
  }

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

  computeZArray(str) {
    if (typeof str !== 'string' || str.length === 0) {
      return { z: [], comparisons: 0 };
    }
    const { z, comparisons } = this._computeZInternal(str, false);
    return { z, comparisons };
  }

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

    const limit = Math.max(0, Number.isFinite(maxSteps) ? Math.floor(maxSteps) : DEFAULT_MAX_TRACE_STEPS);
    const lpsResult = this._computeLpsInternal(pattern, true, limit);
    const { lps } = lpsResult;
    const steps = lpsResult.steps.slice();
    let truncated = lpsResult.truncated;
    const matches = [];
    let i = 0;
    let j = 0;
    let searchComparisons = 0;

    while (i < text.length) {
      searchComparisons += 1;
      const textChar = text[i];
      const patternChar = pattern[j];
      const matched = textChar === patternChar;

      if (matched) {
        const matchStart = j + 1 === pattern.length ? i - j : null;
        const lpsNext = matchStart !== null ? lps[j] : j + 1;
        if (matchStart !== null) {
          matches.push(matchStart);
        }
        if (steps.length < limit) {
          steps.push({
            phase: 'search',
            i,
            j,
            textChar,
            patternChar,
            matched: true,
            action: matchStart !== null ? 'match-found' : 'char-match',
            matchStart,
            lpsNext,
            comparisonsSoFar: searchComparisons,
          });
        } else {
          truncated = true;
        }
        i += 1;
        j = lpsNext;
      } else if (j !== 0) {
        const lpsNext = lps[j - 1];
        if (steps.length < limit) {
          steps.push({
            phase: 'search',
            i,
            j,
            textChar,
            patternChar,
            matched: false,
            action: 'fallback',
            matchStart: null,
            lpsNext,
            comparisonsSoFar: searchComparisons,
          });
        } else {
          truncated = true;
        }
        j = lpsNext;
      } else {
        if (steps.length < limit) {
          steps.push({
            phase: 'search',
            i,
            j: 0,
            textChar,
            patternChar,
            matched: false,
            action: 'advance',
            matchStart: null,
            lpsNext: 0,
            comparisonsSoFar: searchComparisons,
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
      lpsComparisons: lpsResult.comparisons,
      searchComparisons,
      comparisons: searchComparisons,
      steps,
      truncated,
    };
  }

  traceZ(text, pattern, maxSteps = DEFAULT_MAX_TRACE_STEPS) {
    if (typeof text !== 'string' || typeof pattern !== 'string' || pattern.length === 0) {
      return {
        matches: [],
        zArray: [],
        boxes: [],
        combinedLabels: [],
        sentinelIndex: -1,
        comparisons: 0,
        reusedPositions: 0,
        steps: [],
        truncated: false,
      };
    }

    const limit = Math.max(0, Number.isFinite(maxSteps) ? Math.floor(maxSteps) : DEFAULT_MAX_TRACE_STEPS);
    const { combined, sentinel, isSymbolSentinel } = buildCombinedSequence(pattern, text);
    const offset = pattern.length + 1;
    const {
      z,
      comparisons,
      reusedPositions,
      boxes,
      steps,
      truncated,
    } = this._computeZInternal(combined, true, limit, pattern.length, offset);

    const matches = [];
    for (let i = offset; i < combined.length; i += 1) {
      if (z[i] === pattern.length) {
        matches.push(i - offset);
      }
    }

    const combinedLabels = [];
    for (let i = 0; i < combined.length; i += 1) {
      const ch = isSymbolSentinel && i === pattern.length ? sentinel : combined[i];
      combinedLabels.push(formatVisibleChar(ch, pattern.length, i));
    }

    return {
      matches,
      zArray: z,
      boxes,
      combinedLabels,
      sentinelIndex: pattern.length,
      comparisons,
      reusedPositions,
      steps,
      truncated,
    };
  }

  compare(text, pattern, maxSteps = DEFAULT_MAX_TRACE_STEPS) {
    const kmp = this.traceKmp(text, pattern, maxSteps);
    const z = this.traceZ(text, pattern, maxSteps);
    const parity =
      kmp.matches.length === z.matches.length &&
      kmp.matches.every((val, idx) => val === z.matches[idx]);
    const textLength = typeof text === 'string' ? text.length : 0;
    const patternLength = typeof pattern === 'string' ? pattern.length : 0;
    const naiveWorstCase =
      patternLength > 0 && textLength >= patternLength
        ? (textLength - patternLength + 1) * patternLength
        : 0;
    return {
      kmp,
      z,
      parity,
      naiveWorstCase,
      overlapCount: countOverlappingMatches(kmp.matches, patternLength),
      matches: kmp.matches,
    };
  }
}

function scrollChildIntoContainer(container, child) {
  const cTop = container.scrollTop;
  const cBottom = cTop + container.clientHeight;
  const eTop = child.offsetTop;
  const eBottom = eTop + child.offsetHeight;
  if (eTop < cTop) {
    container.scrollTop = eTop;
  } else if (eBottom > cBottom) {
    container.scrollTop = eBottom - container.clientHeight;
  }
}

function createEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined && text !== null) el.textContent = String(text);
  return el;
}

function formatCharToken(ch) {
  if (ch === ' ') return '·';
  if (ch === '\n') return '↵';
  if (ch === '\r') return '⏎';
  if (ch === '\t') return '⇥';
  if (ch === '\u0000') return '\\0';
  return ch;
}

function describeKmpStep(step) {
  if (!step) {
    return 'Ready. Use Play, Next, or the scrubber to walk through KMP LPS construction and text search.';
  }
  const pChar = formatCharToken(step.patternChar);
  if (step.phase === 'lps') {
    if (step.action === 'lps-match') {
      return `LPS [${step.i}]: P[${step.i}]='${pChar}' matches P[${step.j}]='${formatCharToken(step.prefixChar)}' → LPS[${step.i}] = ${step.lpsValue}.`;
    }
    if (step.action === 'lps-fallback') {
      return `LPS [${step.i}]: P[${step.i}]='${pChar}' ≠ P[${step.j}]='${formatCharToken(step.prefixChar)}' → fallback len to LPS[${step.j - 1}] = ${step.lpsNext}.`;
    }
    return `LPS [${step.i}]: P[${step.i}]='${pChar}' ≠ P[0]='${formatCharToken(step.prefixChar)}' → LPS[${step.i}] = 0.`;
  }
  const tChar = formatCharToken(step.textChar);
  if (step.action === 'match-found') {
    return `Search i=${step.i}, j=${step.j}: '${tChar}' == '${pChar}' → MATCH at index ${step.matchStart}! Jump j → LPS[${step.j}] = ${step.lpsNext}.`;
  }
  if (step.action === 'char-match') {
    return `Search i=${step.i}, j=${step.j}: '${tChar}' == '${pChar}' → advance to i=${step.i + 1}, j=${step.j + 1}.`;
  }
  if (step.action === 'fallback') {
    return `Search i=${step.i}, j=${step.j}: '${tChar}' ≠ '${pChar}' → shift pattern via j = LPS[${step.j - 1}] = ${step.lpsNext}.`;
  }
  return `Search i=${step.i}, j=0: '${tChar}' ≠ '${pChar}' → advance text pointer to i=${step.i + 1}.`;
}

function describeZStep(step) {
  if (!step) {
    return 'Ready. Step forward to watch Z-box [L, R] reuse, boundary extension, and pattern matches.';
  }
  const parts = [];
  if (step.action === 'reuse') {
    parts.push(
      `i=${step.i}: strictly inside Z-box [${step.boxBeforeL}, ${step.boxBeforeR}] → reuse Z[${step.reusedFrom}] = ${step.zValue} (0 comparisons).`,
    );
  } else if (step.action === 'extend') {
    parts.push(
      `i=${step.i}: inside Z-box [${step.boxBeforeL}, ${step.boxBeforeR}] → seed from border and extend (${step.comparedCount} cmp) → Z[${step.i}] = ${step.zValue}.`,
    );
  } else {
    parts.push(
      `i=${step.i}: outside active Z-box → fresh scan (${step.comparedCount} cmp) → Z[${step.i}] = ${step.zValue}.`,
    );
  }
  if (step.updatedBox) {
    parts.push(`New Z-box [${step.l}, ${step.r}].`);
  }
  if (step.matchStart !== null) {
    parts.push(`MATCH at transcript index ${step.matchStart}!`);
  }
  return parts.join(' ');
}

function initVisualizer() {
  const matcher = new PodcastAudioStreamLinearMatcher();

  const textInput = document.getElementById('text-input');
  const patternInput = document.getElementById('pattern-input');
  const caseToggle = document.getElementById('case-sensitive-toggle');
  const presetList = document.getElementById('preset-list');
  const runBtn = document.getElementById('run-btn');
  const resetBtn = document.getElementById('reset-btn');

  const metricMatches = document.getElementById('metric-matches');
  const metricMatchesSub = document.getElementById('metric-matches-sub');
  const metricKmpCmp = document.getElementById('metric-kmp-cmp');
  const metricKmpLpsCmp = document.getElementById('metric-kmp-lps-cmp');
  const metricZCmp = document.getElementById('metric-z-cmp');
  const metricZReused = document.getElementById('metric-z-reused');
  const metricNaiveBound = document.getElementById('metric-naive-bound');
  const metricRatio = document.getElementById('metric-ratio');
  const parityBadge = document.getElementById('parity-badge');

  const stepResetBtn = document.getElementById('step-reset-btn');
  const stepPrevBtn = document.getElementById('step-prev-btn');
  const playPauseBtn = document.getElementById('play-pause-btn');
  const stepNextBtn = document.getElementById('step-next-btn');
  const stepEndBtn = document.getElementById('step-end-btn');
  const stepScrubber = document.getElementById('step-scrubber');
  const stepCounter = document.getElementById('step-counter');
  const speedSelect = document.getElementById('speed-select');

  const inputNotice = document.getElementById('input-notice');
  const liveAnnouncer = document.getElementById('live-announcer');

  const matchBadges = document.getElementById('match-badges');
  const matchTapeMeta = document.getElementById('match-tape-meta');
  const textTape = document.getElementById('text-tape');

  const kmpPhaseBadge = document.getElementById('kmp-phase-badge');
  const kmpStepDetail = document.getElementById('kmp-step-detail');
  const kmpCounters = document.getElementById('kmp-counters');
  const kmpLpsGrid = document.getElementById('kmp-lps-grid');
  const kmpAlignWindow = document.getElementById('kmp-align-window');
  const kmpTraceLog = document.getElementById('kmp-trace-log');

  const zActionBadge = document.getElementById('z-action-badge');
  const zStepDetail = document.getElementById('z-step-detail');
  const zCounters = document.getElementById('z-counters');
  const zBracketTrack = document.getElementById('z-bracket-track');
  const zArrayGrid = document.getElementById('z-array-grid');
  const zBoxHistory = document.getElementById('z-box-history');
  const zTraceLog = document.getElementById('z-trace-log');

  const comparisonChart = document.getElementById('comparison-chart');

  if (!textInput || !patternInput || !kmpLpsGrid || !zArrayGrid || !textTape) {
    return;
  }

  let state = {
    rawText: DEFAULT_SAMPLE.text,
    rawPattern: DEFAULT_SAMPLE.pattern,
    caseSensitive: true,
    result: null,
    currentStep: 0,
    maxTimeline: 0,
    selectedMatch: null,
    pinnedBoxId: null,
    timerId: null,
    caseNote: false,
  };

  function stopPlayback() {
    if (state.timerId !== null) {
      window.clearInterval(state.timerId);
      state.timerId = null;
    }
    if (playPauseBtn) {
      playPauseBtn.textContent = '▶ Play';
      playPauseBtn.setAttribute('aria-pressed', 'false');
    }
  }

  function startPlayback() {
    if (state.maxTimeline === 0) return;
    if (state.currentStep >= state.maxTimeline) {
      state.currentStep = 0;
    }
    stopPlayback();
    const delay = Number(speedSelect?.value) || 480;
    if (playPauseBtn) {
      playPauseBtn.textContent = '❚❚ Pause';
      playPauseBtn.setAttribute('aria-pressed', 'true');
    }
    state.timerId = window.setInterval(() => {
      if (state.currentStep >= state.maxTimeline) {
        stopPlayback();
        return;
      }
      state.currentStep += 1;
      state.pinnedBoxId = null;
      renderStepViews();
    }, delay);
  }

  function buildPresets() {
    if (!presetList) return;
    presetList.textContent = '';
    for (const preset of PRESETS) {
      const btn = createEl('button', 'preset-btn', preset.label);
      btn.type = 'button';
      btn.title = `Text: "${preset.text}" | Pattern: "${preset.pattern}"`;
      btn.addEventListener('click', () => {
        textInput.value = preset.text;
        patternInput.value = preset.pattern;
        recompute(true);
      });
      presetList.appendChild(btn);
    }
  }

  function getActiveSteps() {
    const { result, currentStep } = state;
    if (!result) return { kmpStep: null, zStep: null, kmpIdx: -1, zIdx: -1 };
    const kmpLen = result.kmp.steps.length;
    const zLen = result.z.steps.length;
    const kmpIdx = kmpLen > 0 && currentStep > 0 ? Math.min(currentStep, kmpLen) - 1 : -1;
    const zIdx = zLen > 0 && currentStep > 0 ? Math.min(currentStep, zLen) - 1 : -1;
    return {
      kmpStep: kmpIdx >= 0 ? result.kmp.steps[kmpIdx] : null,
      zStep: zIdx >= 0 ? result.z.steps[zIdx] : null,
      kmpIdx,
      zIdx,
    };
  }

  function recompute(jumpToEnd = true) {
    stopPlayback();
    state.rawText = textInput.value;
    state.rawPattern = patternInput.value;
    state.caseSensitive = Boolean(caseToggle?.checked ?? true);
    state.selectedMatch = null;
    state.pinnedBoxId = null;

    let searchText = state.rawText;
    let searchPattern = state.rawPattern;
    state.caseNote = false;
    if (!state.caseSensitive) {
      const normText = normalizeForCaseInsensitive(state.rawText);
      const normPat = normalizeForCaseInsensitive(state.rawPattern);
      searchText = normText.value;
      searchPattern = normPat.value;
      state.caseNote = normText.changedLength || normPat.changedLength;
    }

    state.result = matcher.compare(searchText, searchPattern, DEFAULT_MAX_TRACE_STEPS);
    state.maxTimeline = Math.max(state.result.kmp.steps.length, state.result.z.steps.length);
    state.currentStep = jumpToEnd ? state.maxTimeline : 0;

    renderStaticSummary();
    renderStepViews();

    if (liveAnnouncer) {
      if (!state.rawPattern.length) {
        liveAnnouncer.textContent = 'Enter a non-empty pattern to run KMP and Z-Algorithm matching.';
      } else {
        const count = state.result.matches.length;
        liveAnnouncer.textContent = `Found ${count} match${count === 1 ? '' : 'es'}. KMP and Z parity ${state.result.parity ? 'verified' : 'mismatch'}.`;
      }
    }
  }

  function renderNotice() {
    if (!inputNotice) return;
    const notes = [];
    const { result, rawText, rawPattern, caseNote } = state;
    if (rawPattern.length === 0) {
      notes.push('Enter a search pattern to compute the LPS prefix table, Z-array, and match positions.');
    } else if (rawPattern.length > rawText.length) {
      notes.push(`Pattern length (${rawPattern.length}) exceeds text length (${rawText.length}) — zero matches possible.`);
    }
    if (rawText.length > MAX_VISUAL_TEXT) {
      notes.push(`Visual transcript tape displays first ${MAX_VISUAL_TEXT} of ${rawText.length} characters; matching runs on full input.`);
    }
    if (rawPattern.length + 1 + rawText.length > MAX_VISUAL_COMBINED) {
      notes.push(`Visual Z-array displays first ${MAX_VISUAL_COMBINED} of ${rawPattern.length + 1 + rawText.length} combined slots; comparison counts cover full input.`);
    }
    if (result && (result.kmp.truncated || result.z.truncated)) {
      notes.push(`Step trace capped at ${DEFAULT_MAX_TRACE_STEPS} steps per engine; final matches and comparison counts remain exact.`);
    }
    if (caseNote) {
      notes.push('Case-insensitive mode kept characters whose lowercase form expands length unchanged to preserve exact text indices.');
    }

    if (notes.length === 0) {
      inputNotice.hidden = true;
      inputNotice.textContent = '';
    } else {
      inputNotice.hidden = false;
      inputNotice.textContent = notes.join(' · ');
    }
  }

  function renderStaticSummary() {
    const { result, rawText, rawPattern } = state;
    renderNotice();

    if (metricMatches) {
      metricMatches.textContent = String(result.matches.length);
    }
    if (metricMatchesSub) {
      if (result.matches.length === 0) {
        metricMatchesSub.textContent = '0 overlapping';
      } else if (result.overlapCount > 0) {
        metricMatchesSub.textContent = `${result.overlapCount} overlap${result.overlapCount === 1 ? '' : 's'} detected`;
      } else {
        metricMatchesSub.textContent = 'disjoint occurrences';
      }
    }
    if (metricKmpCmp) {
      metricKmpCmp.textContent = String(result.kmp.searchComparisons);
    }
    if (metricKmpLpsCmp) {
      metricKmpLpsCmp.textContent = `+ ${result.kmp.lpsComparisons} LPS build cmp`;
    }
    if (metricZCmp) {
      metricZCmp.textContent = String(result.z.comparisons);
    }
    if (metricZReused) {
      metricZReused.textContent = `${result.z.reusedPositions} Z-box reuse${result.z.reusedPositions === 1 ? '' : 's'}`;
    }
    if (metricNaiveBound) {
      metricNaiveBound.textContent = String(result.naiveWorstCase);
    }
    if (metricRatio) {
      if (result.naiveWorstCase > 0) {
        const kmpTotal = result.kmp.searchComparisons + result.kmp.lpsComparisons;
        const delta = Math.round((1 - kmpTotal / result.naiveWorstCase) * 100);
        metricRatio.textContent =
          delta >= 0
            ? `KMP total ${kmpTotal} (${delta}% vs naive bound)`
            : `KMP total ${kmpTotal} (linear O(n+m))`;
      } else {
        metricRatio.textContent = 'O(n · m) upper bound';
      }
    }

    if (parityBadge) {
      parityBadge.className = 'parity-pill';
      if (rawPattern.length === 0) {
        parityBadge.textContent = 'Awaiting Pattern';
        parityBadge.classList.add('is-idle');
      } else if (!result.parity) {
        parityBadge.textContent = 'Parity Mismatch';
        parityBadge.classList.add('is-warn');
      } else if (result.matches.length === 0) {
        parityBadge.textContent = 'KMP = Z Parity · No Match';
        parityBadge.classList.add('is-neutral');
      } else {
        parityBadge.textContent = '✓ KMP = Z Exact Parity';
        parityBadge.classList.add('is-ok');
      }
    }

    if (matchTapeMeta) {
      matchTapeMeta.textContent = `Text n=${rawText.length} · Pattern m=${rawPattern.length} · Combined=${rawPattern.length > 0 ? rawPattern.length + 1 + rawText.length : 0}`;
    }

    renderMatchBadges();
    renderComparisonChart();
    renderZBoxHistory();
    renderTraceLogs();

    if (stepScrubber) {
      stepScrubber.min = '0';
      stepScrubber.max = String(state.maxTimeline);
      stepScrubber.disabled = state.maxTimeline === 0;
    }
  }

  function renderMatchBadges() {
    if (!matchBadges) return;
    matchBadges.textContent = '';
    const { matches } = state.result;
    if (state.rawPattern.length === 0) {
      matchBadges.appendChild(createEl('span', 'empty-pill', 'Pattern required'));
      return;
    }
    if (matches.length === 0) {
      matchBadges.appendChild(createEl('span', 'empty-pill is-miss', 'No matches found'));
      return;
    }
    const m = state.rawPattern.length;
    for (const pos of matches) {
      const btn = createEl('button', 'match-badge', `idx ${pos}–${pos + m - 1}`);
      btn.type = 'button';
      if (state.selectedMatch === pos) {
        btn.classList.add('is-selected');
      }
      btn.setAttribute('aria-pressed', state.selectedMatch === pos ? 'true' : 'false');
      btn.title = `Highlight match at position ${pos}`;
      btn.addEventListener('click', () => {
        state.selectedMatch = state.selectedMatch === pos ? null : pos;
        renderMatchBadges();
        renderStepViews();
      });
      matchBadges.appendChild(btn);
    }
  }

  function renderComparisonChart() {
    if (!comparisonChart) return;
    comparisonChart.textContent = '';
    const { kmp, z, naiveWorstCase } = state.result;
    const kmpTotal = kmp.lpsComparisons + kmp.searchComparisons;
    const rows = [
      { label: 'KMP LPS Build', value: kmp.lpsComparisons, cls: 'bar-lps' },
      { label: 'KMP Text Search', value: kmp.searchComparisons, cls: 'bar-kmp' },
      { label: 'KMP Total', value: kmpTotal, cls: 'bar-kmp-total' },
      { label: 'Z-Algorithm (P$T)', value: z.comparisons, cls: 'bar-z' },
      { label: 'Naive Worst Case', value: naiveWorstCase, cls: 'bar-naive' },
    ];
    const maxVal = Math.max(1, ...rows.map((row) => row.value));
    for (const row of rows) {
      const wrap = createEl('div', 'meter-row');
      wrap.appendChild(createEl('span', 'meter-label', row.label));
      const track = createEl('div', 'meter-track');
      const fill = createEl('div', `meter-fill ${row.cls}`);
      const pct = row.value === 0 ? 0 : Math.max(3, (row.value / maxVal) * 100);
      fill.style.width = `${pct}%`;
      track.appendChild(fill);
      wrap.appendChild(track);
      wrap.appendChild(createEl('span', 'meter-value', String(row.value)));
      comparisonChart.appendChild(wrap);
    }
  }

  function renderZBoxHistory() {
    if (!zBoxHistory) return;
    zBoxHistory.textContent = '';
    const { boxes } = state.result.z;
    if (boxes.length === 0) {
      zBoxHistory.appendChild(createEl('span', 'empty-pill', 'No non-empty Z-boxes formed'));
      return;
    }
    const maxBoxes = 24;
    for (const box of boxes.slice(0, maxBoxes)) {
      const btn = createEl('button', 'zbox-pill', `[${box.l}, ${box.r}] len ${box.length}`);
      btn.type = 'button';
      btn.dataset.boxId = String(box.id);
      btn.title = `Highlight Z-box #${box.id} spanning indices ${box.l}..${box.r}`;
      btn.addEventListener('click', () => {
        state.pinnedBoxId = state.pinnedBoxId === box.id ? null : box.id;
        renderZSection(getActiveSteps().zStep, getActiveSteps().zIdx);
      });
      zBoxHistory.appendChild(btn);
    }
    if (boxes.length > maxBoxes) {
      zBoxHistory.appendChild(createEl('span', 'empty-pill', `+${boxes.length - maxBoxes} more`));
    }
  }

  function renderTraceLogs() {
    if (kmpTraceLog) {
      kmpTraceLog.textContent = '';
      state.result.kmp.steps.forEach((step, idx) => {
        const btn = createEl('button', 'trace-row');
        btn.type = 'button';
        btn.dataset.kmpStepIdx = String(idx);
        const tag = createEl('span', `trace-tag tag-${step.action}`, step.phase === 'lps' ? 'LPS' : 'KMP');
        const msg = createEl('span', 'trace-text', describeKmpStep(step));
        btn.appendChild(tag);
        btn.appendChild(msg);
        btn.addEventListener('click', () => {
          stopPlayback();
          state.currentStep = idx + 1;
          state.pinnedBoxId = null;
          renderStepViews();
        });
        kmpTraceLog.appendChild(btn);
      });
      if (state.result.kmp.steps.length === 0) {
        kmpTraceLog.appendChild(createEl('div', 'empty-log', 'No KMP steps recorded for this input.'));
      }
    }

    if (zTraceLog) {
      zTraceLog.textContent = '';
      state.result.z.steps.forEach((step, idx) => {
        const btn = createEl('button', 'trace-row');
        btn.type = 'button';
        btn.dataset.zStepIdx = String(idx);
        const label = step.matchStart !== null ? 'HIT' : step.action.toUpperCase();
        const cls = step.matchStart !== null ? 'tag-match-found' : `tag-z-${step.action}`;
        const tag = createEl('span', `trace-tag ${cls}`, label);
        const msg = createEl('span', 'trace-text', describeZStep(step));
        btn.appendChild(tag);
        btn.appendChild(msg);
        btn.addEventListener('click', () => {
          stopPlayback();
          state.currentStep = idx + 1;
          state.pinnedBoxId = null;
          renderStepViews();
        });
        zTraceLog.appendChild(btn);
      });
      if (state.result.z.steps.length === 0) {
        zTraceLog.appendChild(createEl('div', 'empty-log', 'No Z-Algorithm steps recorded for this input.'));
      }
    }
  }

  function renderTextTape(kmpStep, zStep) {
    textTape.textContent = '';
    const text = state.rawText;
    const m = state.rawPattern.length;
    const { matches } = state.result;
    if (text.length === 0) {
      textTape.appendChild(createEl('span', 'empty-pill', 'Empty transcript text'));
      return;
    }

    const visibleLen = Math.min(text.length, MAX_VISUAL_TEXT);
    const coverCount = new Array(visibleLen).fill(0);
    const startSet = new Set();
    if (m > 0) {
      for (const pos of matches) {
        if (pos < visibleLen) startSet.add(pos);
        const end = Math.min(visibleLen, pos + m);
        for (let k = pos; k < end; k += 1) {
          coverCount[k] += 1;
        }
      }
    }

    const kmpTextCursor = kmpStep && kmpStep.phase === 'search' ? kmpStep.i : -1;
    const zOffset = m + 1;
    const zTextCursor =
      zStep && zStep.i >= zOffset ? zStep.i - zOffset : -1;

    for (let i = 0; i < visibleLen; i += 1) {
      const cell = createEl('div', 'tape-cell');
      if (coverCount[i] === 1) cell.classList.add('is-match-cover');
      if (coverCount[i] > 1) cell.classList.add('is-match-overlap');
      if (startSet.has(i)) cell.classList.add('is-match-start');
      if (state.selectedMatch !== null && i >= state.selectedMatch && i < state.selectedMatch + m) {
        cell.classList.add('is-focused-match');
      }
      if (i === kmpTextCursor) cell.classList.add('is-kmp-cursor');
      if (i === zTextCursor) cell.classList.add('is-z-cursor');
      cell.title = `Index ${i}: '${formatCharToken(text[i])}'${coverCount[i] > 0 ? ` (${coverCount[i]} match cover)` : ''}`;
      cell.appendChild(createEl('span', 'cell-index', String(i)));
      cell.appendChild(createEl('span', 'cell-char', formatCharToken(text[i])));
      cell.appendChild(
        createEl('span', 'tape-marker', coverCount[i] > 1 ? `×${coverCount[i]}` : startSet.has(i) ? '●' : ''),
      );
      textTape.appendChild(cell);
    }
  }

  function renderKmpSection(kmpStep, kmpIdx) {
    const { lps, lpsComparisons, searchComparisons, steps } = state.result.kmp;
    const pattern = state.rawPattern;
    const isComplete = state.maxTimeline > 0 && state.currentStep >= steps.length;

    if (kmpPhaseBadge) {
      kmpPhaseBadge.className = 'phase-pill is-kmp';
      if (pattern.length === 0) {
        kmpPhaseBadge.textContent = 'Idle';
      } else if (!kmpStep) {
        kmpPhaseBadge.textContent = 'Ready';
      } else if (isComplete && state.currentStep === state.maxTimeline) {
        kmpPhaseBadge.textContent = 'Complete';
      } else if (kmpStep.phase === 'lps') {
        kmpPhaseBadge.textContent = 'Phase 1 · LPS Build';
      } else {
        kmpPhaseBadge.textContent = 'Phase 2 · Text Search';
      }
    }

    if (kmpStepDetail) {
      kmpStepDetail.textContent =
        isComplete && state.currentStep === state.maxTimeline
          ? `Complete: ${state.result.matches.length} match${state.result.matches.length === 1 ? '' : 'es'} in ${searchComparisons} search comparisons (+${lpsComparisons} LPS build).`
          : describeKmpStep(kmpStep);
    }

    if (kmpCounters) {
      const currentCmp = !kmpStep
        ? 0
        : kmpStep.phase === 'lps'
          ? kmpStep.comparisonsSoFar
          : lpsComparisons + kmpStep.comparisonsSoFar;
      const shown = state.currentStep === state.maxTimeline ? lpsComparisons + searchComparisons : currentCmp;
      kmpCounters.textContent = `LPS: ${lpsComparisons} · Search: ${searchComparisons} · Active Total: ${shown}`;
    }

    kmpLpsGrid.textContent = '';
    if (pattern.length === 0) {
      kmpLpsGrid.appendChild(createEl('span', 'empty-pill', 'Enter pattern to build LPS table'));
    } else {
      const visM = Math.min(pattern.length, MAX_VISUAL_COMBINED);
      kmpLpsGrid.style.gridTemplateColumns = `repeat(${visM}, minmax(44px, 44px))`;

      // Determine how many LPS entries have been finalized up to current step.
      let revealedMaxIdx = pattern.length - 1;
      if (kmpStep && kmpStep.phase === 'lps') {
        revealedMaxIdx = kmpStep.action === 'lps-fallback' ? kmpStep.i - 1 : kmpStep.i;
      } else if (!kmpStep && state.currentStep === 0) {
        revealedMaxIdx = 0;
      }

      for (let idx = 0; idx < visM; idx += 1) {
        const cell = createEl('div', 'array-cell cell-role-pattern');
        const valueRevealed = idx <= revealedMaxIdx;
        if (kmpStep?.phase === 'lps') {
          if (idx === kmpStep.i) {
            cell.classList.add(kmpStep.matched ? 'is-match' : 'is-mismatch', 'is-active-i');
          } else if (idx === kmpStep.j) {
            cell.classList.add('is-active-j');
          }
        } else if (kmpStep?.phase === 'search') {
          if (idx === kmpStep.j) {
            cell.classList.add(kmpStep.matched ? 'is-match' : 'is-mismatch', 'is-active-j');
          } else if (idx < kmpStep.j) {
            cell.classList.add('is-in-prefix');
          }
          if (kmpStep.action === 'fallback' && idx === kmpStep.j - 1) {
            cell.classList.add('is-fallback-src');
          }
        }

        cell.appendChild(createEl('span', 'cell-index', String(idx)));
        cell.appendChild(createEl('span', 'cell-char', formatCharToken(pattern[idx])));
        cell.appendChild(createEl('span', 'cell-value', valueRevealed ? String(lps[idx]) : '·'));
        kmpLpsGrid.appendChild(cell);
      }
    }

    if (kmpAlignWindow) {
      kmpAlignWindow.textContent = '';
      if (pattern.length === 0 || state.rawText.length === 0) {
        kmpAlignWindow.appendChild(createEl('span', 'align-caption', 'Provide text and pattern to inspect alignment.'));
      } else if (kmpStep && kmpStep.phase === 'search') {
        const start = kmpStep.i - kmpStep.j;
        kmpAlignWindow.appendChild(
          createEl(
            'span',
            'align-caption',
            `Window text[${start}..${start + pattern.length - 1}] · pointer i=${kmpStep.i}, j=${kmpStep.j}`,
          ),
        );
        const strip = createEl('div', 'align-strip');
        const visM = Math.min(pattern.length, 24);
        for (let offset = 0; offset < visM; offset += 1) {
          const tIdx = start + offset;
          const tCh = tIdx >= 0 && tIdx < state.rawText.length ? formatCharToken(state.rawText[tIdx]) : '∅';
          const pCh = formatCharToken(pattern[offset]);
          const pair = createEl('div', 'align-pair');
          if (offset < kmpStep.j) pair.classList.add('is-matched');
          if (offset === kmpStep.j) pair.classList.add(kmpStep.matched ? 'is-matched' : 'is-mismatch');
          pair.appendChild(createEl('span', 'align-top', tCh));
          pair.appendChild(createEl('span', 'align-bot', pCh));
          strip.appendChild(pair);
        }
        kmpAlignWindow.appendChild(strip);
      } else {
        kmpAlignWindow.appendChild(
          createEl(
            'span',
            'align-caption',
            `LPS = [${lps.slice(0, 24).join(', ')}${lps.length > 24 ? ', …' : ''}] · Matches = [${state.result.matches.slice(0, 16).join(', ')}${state.result.matches.length > 16 ? ', …' : ''}]`,
          ),
        );
      }
    }

    if (kmpTraceLog) {
      let activeRow = null;
      kmpTraceLog.querySelectorAll('.trace-row').forEach((row) => {
        const isAct = Number(row.dataset.kmpStepIdx) === kmpIdx;
        row.classList.toggle('is-active', isAct);
        if (isAct) activeRow = row;
      });
      if (activeRow) {
        scrollChildIntoContainer(kmpTraceLog, activeRow);
      }
    }
  }

  function resolveActiveZBox(zStep) {
    const { boxes } = state.result.z;
    if (state.pinnedBoxId !== null) {
      return boxes.find((b) => b.id === state.pinnedBoxId) || null;
    }
    if (zStep && zStep.r >= zStep.l && zStep.l >= 1) {
      return { l: zStep.l, r: zStep.r, length: zStep.r - zStep.l + 1, label: `Z-box [${zStep.l}, ${zStep.r}]` };
    }
    if (state.currentStep === state.maxTimeline && boxes.length > 0) {
      const last = boxes[boxes.length - 1];
      return { l: last.l, r: last.r, length: last.length, label: `Final Z-box [${last.l}, ${last.r}]` };
    }
    return null;
  }

  function renderZSection(zStep, zIdx) {
    const { zArray, combinedLabels, sentinelIndex, comparisons, reusedPositions, boxes, steps } = state.result.z;
    const m = state.rawPattern.length;
    const offset = m + 1;
    const isComplete = state.maxTimeline > 0 && state.currentStep >= steps.length;

    if (zActionBadge) {
      zActionBadge.className = 'phase-pill is-z';
      if (m === 0) {
        zActionBadge.textContent = 'Idle';
      } else if (!zStep) {
        zActionBadge.textContent = 'Ready';
      } else if (isComplete && state.currentStep === state.maxTimeline) {
        zActionBadge.textContent = 'Complete';
      } else if (zStep.matchStart !== null) {
        zActionBadge.textContent = 'MATCH';
        zActionBadge.classList.add('is-hit');
      } else if (zStep.action === 'reuse') {
        zActionBadge.textContent = 'Z-Box Reuse';
        zActionBadge.classList.add('is-reuse');
      } else if (zStep.action === 'extend') {
        zActionBadge.textContent = 'Z-Box Extend';
      } else {
        zActionBadge.textContent = 'Fresh Scan';
      }
    }

    if (zStepDetail) {
      zStepDetail.textContent =
        isComplete && state.currentStep === state.maxTimeline
          ? `Complete: ${state.result.matches.length} match${state.result.matches.length === 1 ? '' : 'es'} in ${comparisons} comparisons with ${reusedPositions} zero-comparison Z-box reuse${reusedPositions === 1 ? '' : 's'}.`
          : describeZStep(zStep);
    }

    if (zCounters) {
      const shownCmp = zStep ? zStep.comparisonsSoFar : state.currentStep === state.maxTimeline ? comparisons : 0;
      const shownReuse = zStep ? zStep.reusedSoFar : state.currentStep === state.maxTimeline ? reusedPositions : 0;
      zCounters.textContent = `Cmp: ${shownCmp} · Reuses: ${shownReuse} · Boxes: ${boxes.length}`;
    }

    if (zBoxHistory) {
      zBoxHistory.querySelectorAll('.zbox-pill').forEach((pill) => {
        pill.classList.toggle('is-active', Number(pill.dataset.boxId) === state.pinnedBoxId);
      });
    }

    zBracketTrack.textContent = '';
    zArrayGrid.textContent = '';

    if (zArray.length === 0) {
      zBracketTrack.style.gridTemplateColumns = 'none';
      zArrayGrid.style.gridTemplateColumns = 'none';
      zArrayGrid.appendChild(createEl('span', 'empty-pill', 'Enter pattern to build combined P$T Z-array'));
      return;
    }

    const visLen = Math.min(zArray.length, MAX_VISUAL_COMBINED);
    const colTemplate = `repeat(${visLen}, minmax(44px, 44px))`;
    zBracketTrack.style.gridTemplateColumns = colTemplate;
    zArrayGrid.style.gridTemplateColumns = colTemplate;

    const activeBox = resolveActiveZBox(zStep);
    if (activeBox && activeBox.l < visLen) {
      const startCol = activeBox.l + 1;
      const endCol = Math.min(activeBox.r, visLen - 1) + 2;
      const bracket = createEl('div', 'zbox-bracket');
      bracket.style.gridColumn = `${startCol} / ${endCol}`;
      if (state.pinnedBoxId !== null) bracket.classList.add('is-pinned');
      bracket.appendChild(
        createEl('span', 'zbox-bracket-label', activeBox.label || `[${activeBox.l}, ${activeBox.r}]`),
      );
      zBracketTrack.appendChild(bracket);
    } else {
      const spacer = createEl('div', 'zbox-bracket-empty');
      spacer.style.gridColumn = `1 / ${visLen + 1}`;
      spacer.textContent = 'Z-box range bracket appears here when [L, R] is active';
      zBracketTrack.appendChild(spacer);
    }

    const revealedMax = zStep ? zStep.i : state.currentStep === state.maxTimeline ? zArray.length - 1 : 0;
    const focusedZIdx = state.selectedMatch !== null ? offset + state.selectedMatch : -1;

    for (let i = 0; i < visLen; i += 1) {
      const cell = createEl('div', 'array-cell');
      if (i < sentinelIndex) cell.classList.add('cell-role-pattern');
      else if (i === sentinelIndex) cell.classList.add('cell-role-sentinel');
      else cell.classList.add('cell-role-text');

      if (activeBox && i >= activeBox.l && i <= activeBox.r) {
        cell.classList.add('is-in-box');
      }
      if (i >= offset && zArray[i] === m && i <= revealedMax) {
        cell.classList.add('is-match-value');
      }
      if (i === focusedZIdx) {
        cell.classList.add('is-focused-match');
      }
      if (zStep) {
        if (i === zStep.i) {
          cell.classList.add('is-active-i');
          if (zStep.action === 'reuse') cell.classList.add('is-reused');
          if (zStep.matchStart !== null) cell.classList.add('is-match');
        } else if (zStep.reusedFrom !== null && i === zStep.reusedFrom) {
          cell.classList.add('is-active-j');
        }
      }

      cell.title =
        i === sentinelIndex
          ? `Index ${i}: unique sentinel separator`
          : i < sentinelIndex
            ? `Pattern[${i}] = '${combinedLabels[i]}', Z[${i}] = ${zArray[i]}`
            : `Text[${i - offset}] = '${combinedLabels[i]}', Z[${i}] = ${zArray[i]}`;
      cell.appendChild(createEl('span', 'cell-index', String(i)));
      cell.appendChild(createEl('span', 'cell-char', combinedLabels[i]));
      cell.appendChild(createEl('span', 'cell-value', i <= revealedMax ? String(zArray[i]) : '·'));
      zArrayGrid.appendChild(cell);
    }

    if (zTraceLog) {
      let activeRow = null;
      zTraceLog.querySelectorAll('.trace-row').forEach((row) => {
        const isAct = Number(row.dataset.zStepIdx) === zIdx;
        row.classList.toggle('is-active', isAct);
        if (isAct) activeRow = row;
      });
      if (activeRow) {
        scrollChildIntoContainer(zTraceLog, activeRow);
      }
    }
  }

  function renderStepViews() {
    const { kmpStep, zStep, kmpIdx, zIdx } = getActiveSteps();
    if (stepScrubber) {
      stepScrubber.value = String(state.currentStep);
    }
    if (stepCounter) {
      stepCounter.textContent = `Step ${state.currentStep} / ${state.maxTimeline}`;
    }
    if (stepPrevBtn) stepPrevBtn.disabled = state.currentStep <= 0;
    if (stepResetBtn) stepResetBtn.disabled = state.currentStep <= 0;
    if (stepNextBtn) stepNextBtn.disabled = state.currentStep >= state.maxTimeline;
    if (stepEndBtn) stepEndBtn.disabled = state.currentStep >= state.maxTimeline;
    if (playPauseBtn) playPauseBtn.disabled = state.maxTimeline === 0;

    renderTextTape(kmpStep, zStep);
    renderKmpSection(kmpStep, kmpIdx);
    renderZSection(zStep, zIdx);
  }

  runBtn?.addEventListener('click', () => recompute(true));
  resetBtn?.addEventListener('click', () => {
    textInput.value = DEFAULT_SAMPLE.text;
    patternInput.value = DEFAULT_SAMPLE.pattern;
    if (caseToggle) caseToggle.checked = true;
    recompute(true);
  });

  textInput.addEventListener('input', () => recompute(true));
  patternInput.addEventListener('input', () => recompute(true));
  caseToggle?.addEventListener('change', () => recompute(true));

  stepResetBtn?.addEventListener('click', () => {
    stopPlayback();
    state.currentStep = 0;
    state.pinnedBoxId = null;
    renderStepViews();
  });

  stepPrevBtn?.addEventListener('click', () => {
    stopPlayback();
    state.currentStep = Math.max(0, state.currentStep - 1);
    state.pinnedBoxId = null;
    renderStepViews();
  });

  stepNextBtn?.addEventListener('click', () => {
    stopPlayback();
    state.currentStep = Math.min(state.maxTimeline, state.currentStep + 1);
    state.pinnedBoxId = null;
    renderStepViews();
  });

  stepEndBtn?.addEventListener('click', () => {
    stopPlayback();
    state.currentStep = state.maxTimeline;
    state.pinnedBoxId = null;
    renderStepViews();
  });

  playPauseBtn?.addEventListener('click', () => {
    if (state.timerId !== null) stopPlayback();
    else startPlayback();
  });

  speedSelect?.addEventListener('change', () => {
    if (state.timerId !== null) startPlayback();
  });

  stepScrubber?.addEventListener('input', () => {
    stopPlayback();
    state.currentStep = Number(stepScrubber.value);
    state.pinnedBoxId = null;
    renderStepViews();
  });

  document.addEventListener('keydown', (event) => {
    const tag = event.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      stopPlayback();
      state.currentStep = Math.min(state.maxTimeline, state.currentStep + 1);
      state.pinnedBoxId = null;
      renderStepViews();
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      stopPlayback();
      state.currentStep = Math.max(0, state.currentStep - 1);
      state.pinnedBoxId = null;
      renderStepViews();
    } else if (event.key === ' ') {
      event.preventDefault();
      if (state.timerId !== null) stopPlayback();
      else startPlayback();
    }
  });

  buildPresets();
  textInput.value = DEFAULT_SAMPLE.text;
  patternInput.value = DEFAULT_SAMPLE.pattern;
  recompute(true);
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initVisualizer);
  } else {
    initVisualizer();
  }
}

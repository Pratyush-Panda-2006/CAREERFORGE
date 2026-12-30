const FALLBACK_SENTINELS = ['\u0000', '\uFFFF', '\uFFFE'];

const PRESETS = {
  overlap: {
    label: 'Overlapping Echo',
    text: 'ABABAABABA',
    pattern: 'ABA'
  },
  doppler: {
    label: 'Doppler Squall Cell',
    text: 'WX-DBZ-55-DBZ-55-DBZ-62',
    pattern: 'DBZ-55-DBZ'
  },
  periodic: {
    label: 'Periodic Pulse',
    text: 'AAAAAAAAAAAA',
    pattern: 'AAA'
  },
  nomatch: {
    label: 'Clear Sky (No Match)',
    text: 'CALM-1018HPA-NORTH',
    pattern: 'TORNADO'
  }
};

const MAX_TRACE_COMBINED_LEN = 220;

function assertString(value, name) {
  if (typeof value !== 'string') {
    throw new TypeError(`${name} must be a string.`);
  }
}

export class WeatherRadarAtlasLinearMatcher {
  _selectSentinel(text, pattern) {
    for (const candidate of FALLBACK_SENTINELS) {
      if (!text.includes(candidate) && !pattern.includes(candidate)) {
        return candidate;
      }
    }
    for (let code = 0xFDD0; code <= 0xFDEF; code += 1) {
      const candidate = String.fromCharCode(code);
      if (!text.includes(candidate) && !pattern.includes(candidate)) {
        return candidate;
      }
    }
    for (let code = 0xE000; code <= 0xF8FF; code += 1) {
      const candidate = String.fromCharCode(code);
      if (!text.includes(candidate) && !pattern.includes(candidate)) {
        return candidate;
      }
    }
    for (let code = 1; code < 0xE000; code += 1) {
      const candidate = String.fromCharCode(code);
      if (!text.includes(candidate) && !pattern.includes(candidate)) {
        return candidate;
      }
    }
    throw new Error('Unable to select a unique sentinel character for Z-Algorithm search.');
  }

  _computeLpsInternal(pattern, onStep = null) {
    const m = pattern.length;
    const lps = new Array(m).fill(0);
    let comparisons = 0;
    let len = 0;
    let i = 1;

    while (i < m) {
      comparisons += 1;
      const prefixChar = pattern[len];
      const patternChar = pattern[i];

      if (patternChar === prefixChar) {
        len += 1;
        lps[i] = len;
        if (onStep) {
          onStep({
            phase: 'lps',
            i,
            j: len - 1,
            len,
            leftChar: prefixChar,
            rightChar: patternChar,
            outcome: 'match',
            lpsValue: len,
            comparisons
          });
        }
        i += 1;
      } else if (len !== 0) {
        const nextLen = lps[len - 1];
        if (onStep) {
          onStep({
            phase: 'lps',
            i,
            j: len,
            len: nextLen,
            leftChar: prefixChar,
            rightChar: patternChar,
            outcome: 'mismatch-fallback',
            fallbackTo: nextLen,
            lpsValue: lps[i],
            comparisons
          });
        }
        len = nextLen;
      } else {
        lps[i] = 0;
        if (onStep) {
          onStep({
            phase: 'lps',
            i,
            j: 0,
            len: 0,
            leftChar: prefixChar,
            rightChar: patternChar,
            outcome: 'mismatch-advance',
            lpsValue: 0,
            comparisons
          });
        }
        i += 1;
      }
    }

    return { lps, comparisons };
  }

  computeLps(pattern) {
    assertString(pattern, 'pattern');
    if (pattern.length === 0) {
      return [];
    }
    return this._computeLpsInternal(pattern, null).lps;
  }

  _searchKmpInternal(text, pattern, onStep = null) {
    if (pattern.length === 0) {
      return {
        matches: [],
        lps: [],
        comparisons: 0,
        buildComparisons: 0,
        totalComparisons: 0
      };
    }

    const { lps, comparisons: buildComparisons } = this._computeLpsInternal(pattern, onStep);
    const matches = [];
    let comparisons = 0;
    let i = 0;
    let j = 0;

    while (i < text.length) {
      comparisons += 1;
      const textChar = text[i];
      const patternChar = pattern[j];

      if (textChar === patternChar) {
        const nextI = i + 1;
        const nextJ = j + 1;

        if (nextJ === pattern.length) {
          const matchIndex = nextI - nextJ;
          const fallbackTo = lps[nextJ - 1];
          matches.push(matchIndex);
          if (onStep) {
            onStep({
              phase: 'scan',
              i,
              j,
              alignment: matchIndex,
              leftChar: textChar,
              rightChar: patternChar,
              outcome: 'full-match',
              matchIndex,
              fallbackTo,
              comparisons,
              totalComparisons: buildComparisons + comparisons
            });
          }
          i = nextI;
          j = fallbackTo;
        } else {
          if (onStep) {
            onStep({
              phase: 'scan',
              i,
              j,
              alignment: i - j,
              leftChar: textChar,
              rightChar: patternChar,
              outcome: 'match',
              comparisons,
              totalComparisons: buildComparisons + comparisons
            });
          }
          i = nextI;
          j = nextJ;
        }
      } else if (j !== 0) {
        const fallbackTo = lps[j - 1];
        if (onStep) {
          onStep({
            phase: 'scan',
            i,
            j,
            alignment: i - j,
            leftChar: textChar,
            rightChar: patternChar,
            outcome: 'mismatch-fallback',
            fallbackTo,
            comparisons,
            totalComparisons: buildComparisons + comparisons
          });
        }
        j = fallbackTo;
      } else {
        if (onStep) {
          onStep({
            phase: 'scan',
            i,
            j: 0,
            alignment: i,
            leftChar: textChar,
            rightChar: patternChar,
            outcome: 'mismatch-advance',
            comparisons,
            totalComparisons: buildComparisons + comparisons
          });
        }
        i += 1;
      }
    }

    return {
      matches,
      lps,
      comparisons,
      buildComparisons,
      totalComparisons: buildComparisons + comparisons
    };
  }

  searchKmp(text, pattern) {
    assertString(text, 'text');
    assertString(pattern, 'pattern');
    return this._searchKmpInternal(text, pattern, null);
  }

  _computeZInternal(str, onStep = null, onIndexDone = null) {
    const n = str.length;
    const z = new Array(n).fill(0);
    const boxes = [];
    let comparisons = 0;
    let left = 0;
    let right = 0;

    for (let i = 1; i < n; i += 1) {
      let reusedPrefix = 0;
      if (i <= right) {
        reusedPrefix = Math.min(right - i + 1, z[i - left]);
        z[i] = reusedPrefix;
        if (onStep && reusedPrefix > 0) {
          onStep({
            phase: 'z',
            i,
            compareLeft: 0,
            compareRight: i,
            leftChar: str[0],
            rightChar: str[i],
            zValue: z[i],
            boxLeft: left,
            boxRight: right,
            reusedPrefix,
            outcome: 'seed',
            comparisons
          });
        }
      }

      while (i + z[i] < n) {
        comparisons += 1;
        const cLeft = z[i];
        const cRight = i + z[i];
        const leftChar = str[cLeft];
        const rightChar = str[cRight];
        if (leftChar === rightChar) {
          z[i] += 1;
          if (onStep) {
            onStep({
              phase: 'z',
              i,
              compareLeft: cLeft,
              compareRight: cRight,
              leftChar,
              rightChar,
              zValue: z[i],
              boxLeft: left,
              boxRight: right,
              reusedPrefix,
              outcome: 'match',
              comparisons
            });
          }
        } else {
          if (onStep) {
            onStep({
              phase: 'z',
              i,
              compareLeft: cLeft,
              compareRight: cRight,
              leftChar,
              rightChar,
              zValue: z[i],
              boxLeft: left,
              boxRight: right,
              reusedPrefix,
              outcome: 'mismatch',
              comparisons
            });
          }
          break;
        }
      }

      if (z[i] > 0 && i + z[i] - 1 > right) {
        left = i;
        right = i + z[i] - 1;
        const box = { index: i, left, right, length: z[i] };
        boxes.push(box);
        if (onStep) {
          onStep({
            phase: 'z',
            i,
            compareLeft: z[i] - 1,
            compareRight: right,
            leftChar: str[z[i] - 1],
            rightChar: str[right],
            zValue: z[i],
            boxLeft: left,
            boxRight: right,
            reusedPrefix,
            outcome: 'box-expand',
            comparisons
          });
        }
      }

      if (onIndexDone) {
        onIndexDone(i, z[i], left, right, comparisons);
      }
    }

    return { z, boxes, comparisons };
  }

  computeZArray(str) {
    assertString(str, 'str');
    if (str.length === 0) {
      return { z: [], boxes: [], comparisons: 0 };
    }
    return this._computeZInternal(str, null, null);
  }

  _searchZInternal(text, pattern, onStep = null) {
    if (pattern.length === 0) {
      return {
        matches: [],
        zArray: [],
        boxes: [],
        combined: '',
        sentinel: '',
        comparisons: 0
      };
    }

    const sentinel = this._selectSentinel(text, pattern);
    const combined = `${pattern}${sentinel}${text}`;
    const offset = pattern.length + 1;
    const matches = [];

    const { z, boxes, comparisons } = this._computeZInternal(
      combined,
      onStep,
      (i, zVal, boxLeft, boxRight, currentCmp) => {
        if (i >= offset && zVal === pattern.length) {
          const matchIndex = i - offset;
          matches.push(matchIndex);
          if (onStep) {
            onStep({
              phase: 'z',
              i,
              compareLeft: pattern.length - 1,
              compareRight: i + pattern.length - 1,
              leftChar: pattern[pattern.length - 1],
              rightChar: combined[i + pattern.length - 1],
              zValue: zVal,
              boxLeft,
              boxRight,
              reusedPrefix: 0,
              outcome: 'pattern-hit',
              matchIndex,
              comparisons: currentCmp
            });
          }
        }
      }
    );

    return {
      matches,
      zArray: z,
      boxes,
      combined,
      sentinel,
      comparisons
    };
  }

  searchZ(text, pattern) {
    assertString(text, 'text');
    assertString(pattern, 'pattern');
    return this._searchZInternal(text, pattern, null);
  }

  traceSteps(text, pattern) {
    assertString(text, 'text');
    assertString(pattern, 'pattern');

    const kmpSteps = [];
    const zSteps = [];

    const kmp = this._searchKmpInternal(text, pattern, (event) => {
      kmpSteps.push({ step: kmpSteps.length + 1, ...event });
    });

    const z = this._searchZInternal(text, pattern, (event) => {
      zSteps.push({ step: zSteps.length + 1, ...event });
    });

    return { kmp, z, kmpSteps, zSteps };
  }
}

function formatVisibleChar(ch, sentinel = '') {
  if (sentinel && ch === sentinel) return '◇';
  if (ch === '\u0000') return '\\0';
  if (ch === ' ') return '·';
  if (ch === '\t') return '→';
  if (ch === '\n') return '↵';
  return ch;
}

function initMatcherUI() {
  const matcher = new WeatherRadarAtlasLinearMatcher();

  const textEl = document.getElementById('text-input');
  const patEl = document.getElementById('pattern-input');
  const runBtn = document.getElementById('btn-run');
  const clearBtn = document.getElementById('btn-clear');
  const kmpMatchesEl = document.getElementById('kmp-matches');
  const zMatchesEl = document.getElementById('z-matches');
  const parityBadgeEl = document.getElementById('parity-badge');
  const cmpCountsEl = document.getElementById('cmp-counts');
  const cmpDetailEl = document.getElementById('cmp-detail');
  const zboxCountEl = document.getElementById('zbox-count');
  const zboxSummaryEl = document.getElementById('zbox-summary');
  const highlightedTextEl = document.getElementById('highlighted-text');
  const matchBadgesEl = document.getElementById('match-badges');
  const lpsTableEl = document.getElementById('lps-table');
  const lpsMetaEl = document.getElementById('lps-meta');
  const zTableEl = document.getElementById('z-table');
  const zMetaEl = document.getElementById('z-meta');
  const zBoxesEl = document.getElementById('z-boxes');
  const statusLineEl = document.getElementById('status-line');

  const stepResetBtn = document.getElementById('step-reset');
  const stepPrevBtn = document.getElementById('step-prev');
  const stepPlayBtn = document.getElementById('step-play');
  const stepNextBtn = document.getElementById('step-next');
  const stepScrubber = document.getElementById('step-scrubber');
  const stepLabelEl = document.getElementById('step-label');
  const stepNoticeEl = document.getElementById('step-notice');
  const kmpStepMetaEl = document.getElementById('kmp-step-meta');
  const kmpStepAlignEl = document.getElementById('kmp-step-align');
  const kmpStepDescEl = document.getElementById('kmp-step-desc');
  const zStepMetaEl = document.getElementById('z-step-meta');
  const zStepStripEl = document.getElementById('z-step-strip');
  const zStepDescEl = document.getElementById('z-step-desc');

  const state = {
    text: '',
    pattern: '',
    kmp: null,
    z: null,
    kmpSteps: [],
    zSteps: [],
    stepIdx: 0,
    traceTruncated: false,
    selectedBoxIdx: null,
    selectedMatchPos: null,
    timerId: null
  };

  function stopPlayback() {
    if (state.timerId !== null) {
      window.clearInterval(state.timerId);
      state.timerId = null;
    }
    if (stepPlayBtn) {
      stepPlayBtn.textContent = 'Play';
      stepPlayBtn.setAttribute('aria-pressed', 'false');
    }
  }

  function makeEmptyNote(message) {
    const span = document.createElement('span');
    span.className = 'empty-note';
    span.textContent = message;
    return span;
  }

  function arraysEqual(a, b) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (a[i] !== b[i]) return false;
    }
    return true;
  }

  function getActiveZBox() {
    const boxes = state.z?.boxes ?? [];
    if (boxes.length === 0) return null;
    if (state.selectedBoxIdx !== null && boxes[state.selectedBoxIdx]) {
      return boxes[state.selectedBoxIdx];
    }
    if (!state.traceTruncated && state.zSteps.length > 0) {
      const zStep = state.zSteps[Math.min(state.stepIdx, state.zSteps.length - 1)];
      if (zStep && zStep.boxRight >= zStep.boxLeft && zStep.boxLeft > 0) {
        return {
          index: zStep.boxLeft,
          left: zStep.boxLeft,
          right: zStep.boxRight,
          length: zStep.boxRight - zStep.boxLeft + 1
        };
      }
    }
    return boxes[boxes.length - 1];
  }

  function renderHighlightedText() {
    if (!highlightedTextEl) return;
    const { text, pattern, kmp } = state;
    if (!text) {
      highlightedTextEl.replaceChildren(makeEmptyNote('Enter a text stream to inspect echo matches.'));
      return;
    }

    const coverage = new Array(text.length).fill(0);
    if (pattern && kmp) {
      for (const start of kmp.matches) {
        for (let i = start; i < start + pattern.length && i < text.length; i += 1) {
          coverage[i] += 1;
        }
      }
    }

    const nodes = [];
    for (let i = 0; i < text.length; i += 1) {
      const cell = document.createElement('div');
      const classes = ['text-char'];
      if (coverage[i] === 1) classes.push('is-match');
      if (coverage[i] > 1) classes.push('is-overlap');
      if (
        state.selectedMatchPos !== null &&
        pattern &&
        i >= state.selectedMatchPos &&
        i < state.selectedMatchPos + pattern.length
      ) {
        classes.push('is-selected-match');
      }
      cell.className = classes.join(' ');
      if (coverage[i] > 0) {
        cell.title = `Index ${i}: covered by ${coverage[i]} match${coverage[i] === 1 ? '' : 'es'}`;
      }

      const idxSpan = document.createElement('span');
      idxSpan.className = 'char-idx';
      idxSpan.textContent = String(i);

      const chSpan = document.createElement('span');
      chSpan.className = 'char-glyph';
      chSpan.textContent = formatVisibleChar(text[i]);

      cell.append(idxSpan, chSpan);
      nodes.push(cell);
    }

    highlightedTextEl.replaceChildren(...nodes);
  }

  function renderMatchBadges() {
    if (!matchBadgesEl) return;
    const { pattern, kmp } = state;
    if (!pattern) {
      matchBadgesEl.replaceChildren(makeEmptyNote('Enter a non-empty pattern to search.'));
      return;
    }
    if (!kmp || kmp.matches.length === 0) {
      matchBadgesEl.replaceChildren(makeEmptyNote('No pattern occurrences found.'));
      return;
    }

    const badges = kmp.matches.map((start) => {
      const end = start + pattern.length - 1;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = state.selectedMatchPos === start ? 'match-badge is-selected' : 'match-badge';
      btn.textContent = `[${start}..${end}]`;
      btn.title = `Highlight occurrence starting at index ${start}`;
      btn.addEventListener('click', () => {
        state.selectedMatchPos = state.selectedMatchPos === start ? null : start;
        state.selectedBoxIdx = null;
        renderMatchBadges();
        renderHighlightedText();
        renderZTable();
      });
      return btn;
    });

    matchBadgesEl.replaceChildren(...badges);
  }

  function renderLpsTable() {
    if (!lpsTableEl) return;
    const { pattern, kmp } = state;
    if (!pattern || !kmp) {
      lpsTableEl.replaceChildren(makeEmptyNote('Enter a pattern to build the LPS prefix table.'));
      if (lpsMetaEl) lpsMetaEl.textContent = 'm = 0';
      return;
    }

    if (lpsMetaEl) {
      lpsMetaEl.textContent = `m = ${pattern.length} · build comparisons = ${kmp.buildComparisons}`;
    }

    const kmpStep = !state.traceTruncated ? state.kmpSteps[Math.min(state.stepIdx, state.kmpSteps.length - 1)] : null;
    const activeLpsIdx = kmpStep && kmpStep.phase === 'lps' ? kmpStep.i : -1;
    const activeFallbackIdx = kmpStep && kmpStep.phase === 'scan' && kmpStep.outcome === 'mismatch-fallback'
      ? kmpStep.j - 1
      : -1;

    const cells = kmp.lps.map((val, idx) => {
      const d = document.createElement('div');
      const classes = ['cell'];
      if (val > 0) classes.push('lps-nonzero');
      if (idx === activeLpsIdx) classes.push('is-active');
      if (idx === activeFallbackIdx) classes.push('is-fallback');
      d.className = classes.join(' ');
      d.title = `LPS[${idx}] = ${val} (prefix len for "${pattern.slice(0, idx + 1)}")`;

      const idxEl = document.createElement('span');
      idxEl.className = 'cell-idx';
      idxEl.textContent = String(idx);

      const chEl = document.createElement('span');
      chEl.className = 'cell-char';
      chEl.textContent = formatVisibleChar(pattern[idx]);

      const valEl = document.createElement('span');
      valEl.className = 'cell-val';
      valEl.textContent = String(val);

      d.append(idxEl, chEl, valEl);
      return d;
    });

    lpsTableEl.replaceChildren(...cells);
  }

  function renderZTable() {
    if (!zTableEl) return;
    const { pattern, z } = state;
    if (!pattern || !z || z.zArray.length === 0) {
      zTableEl.replaceChildren(makeEmptyNote('Enter a pattern to build the Z-array (P ◇ T).'));
      if (zMetaEl) zMetaEl.textContent = 'combined = 0';
      return;
    }

    const activeBox = getActiveZBox();
    const offset = pattern.length + 1;
    const selectedCombinedIdx = state.selectedMatchPos !== null ? offset + state.selectedMatchPos : -1;
    const zStep = !state.traceTruncated && state.zSteps.length > 0
      ? state.zSteps[Math.min(state.stepIdx, state.zSteps.length - 1)]
      : null;

    if (zMetaEl) {
      const boxLabel = activeBox ? `active Z-box [${activeBox.left}..${activeBox.right}]` : 'no active Z-box';
      zMetaEl.textContent = `|P ◇ T| = ${z.combined.length} · sentinel offset = ${offset} · ${boxLabel}`;
    }

    const cells = z.zArray.map((val, idx) => {
      const d = document.createElement('div');
      const classes = ['cell'];
      const isPattern = idx < pattern.length;
      const isSentinel = idx === pattern.length;
      const isHit = idx >= offset && val === pattern.length;
      const inBox = activeBox && idx >= activeBox.left && idx <= activeBox.right;
      const isBoxStart = activeBox && idx === activeBox.left;
      const isBoxEnd = activeBox && idx === activeBox.right;

      if (isPattern) classes.push('is-pattern');
      if (isSentinel) classes.push('is-sentinel');
      if (val > 0 && !isHit) classes.push('z-positive');
      if (isHit) classes.push('is-hit');
      if (inBox) classes.push('in-zbox');
      if (isBoxStart) classes.push('zbox-start');
      if (isBoxEnd) classes.push('zbox-end');
      if (idx === selectedCombinedIdx) classes.push('is-selected-match');
      if (zStep && (idx === zStep.compareLeft || idx === zStep.compareRight)) {
        classes.push('is-active');
      }

      d.className = classes.join(' ');
      if (isHit) {
        d.title = `Match hit at text index ${idx - offset} (Z[${idx}] = ${val})`;
      } else if (isSentinel) {
        d.title = `Sentinel separator at index ${idx}`;
      } else if (inBox) {
        d.title = `Inside Z-box [${activeBox.left}..${activeBox.right}] · Z[${idx}] = ${val}`;
      } else {
        d.title = `Z[${idx}] = ${val}`;
      }

      const idxEl = document.createElement('span');
      idxEl.className = 'cell-idx';
      idxEl.textContent = String(idx);

      const chEl = document.createElement('span');
      chEl.className = 'cell-char';
      chEl.textContent = formatVisibleChar(z.combined[idx], z.sentinel);

      const valEl = document.createElement('span');
      valEl.className = 'cell-val';
      valEl.textContent = String(val);

      if (isBoxStart || isBoxEnd) {
        const bracket = document.createElement('span');
        bracket.className = 'zbox-bracket-tag';
        if (isBoxStart && isBoxEnd) {
          bracket.textContent = `[${activeBox.left}]`;
        } else if (isBoxStart) {
          bracket.textContent = `[L=${activeBox.left}`;
        } else {
          bracket.textContent = `R=${activeBox.right}]`;
        }
        d.append(bracket);
      }

      d.append(idxEl, chEl, valEl);
      return d;
    });

    zTableEl.replaceChildren(...cells);
  }

  function renderZBoxPills() {
    if (!zBoxesEl) return;
    const boxes = state.z?.boxes ?? [];
    if (boxes.length === 0) {
      zBoxesEl.replaceChildren(makeEmptyNote('No expanded Z-boxes recorded.'));
      return;
    }

    const activeBox = getActiveZBox();
    const pills = boxes.map((box, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isSelected = activeBox && box.left === activeBox.left && box.right === activeBox.right;
      btn.className = isSelected ? 'zbox-pill is-selected' : 'zbox-pill';
      btn.textContent = `[${box.left}..${box.right}] len=${box.length}`;
      btn.title = `Inspect Z-box starting at index ${box.index}`;
      btn.addEventListener('click', () => {
        state.selectedBoxIdx = state.selectedBoxIdx === idx ? null : idx;
        renderZBoxPills();
        renderZTable();
      });
      return btn;
    });

    zBoxesEl.replaceChildren(...pills);
  }

  function describeKmpStep(step) {
    if (!step) return 'No KMP comparison steps recorded.';
    if (step.phase === 'lps') {
      if (step.outcome === 'match') {
        return `LPS build: P[${step.j}] (${formatVisibleChar(step.leftChar)}) == P[${step.i}] (${formatVisibleChar(step.rightChar)}) → LPS[${step.i}] = ${step.lpsValue}.`;
      }
      if (step.outcome === 'mismatch-fallback') {
        return `LPS build: P[${step.j}] (${formatVisibleChar(step.leftChar)}) != P[${step.i}] (${formatVisibleChar(step.rightChar)}) → fall back len to ${step.fallbackTo}.`;
      }
      return `LPS build: P[0] (${formatVisibleChar(step.leftChar)}) != P[${step.i}] (${formatVisibleChar(step.rightChar)}) → LPS[${step.i}] = 0, advance i.`;
    }
    if (step.outcome === 'full-match') {
      return `Full match at text[${step.matchIndex}]! T[${step.i}] == P[${step.j}]; shift j using LPS[${step.j}] = ${step.fallbackTo}.`;
    }
    if (step.outcome === 'match') {
      return `Scan match: T[${step.i}] (${formatVisibleChar(step.leftChar)}) == P[${step.j}] (${formatVisibleChar(step.rightChar)}); advance i and j.`;
    }
    if (step.outcome === 'mismatch-fallback') {
      return `Mismatch: T[${step.i}] (${formatVisibleChar(step.leftChar)}) != P[${step.j}] (${formatVisibleChar(step.rightChar)}); shift j → LPS[${step.j - 1}] = ${step.fallbackTo}.`;
    }
    return `Mismatch at j=0: T[${step.i}] (${formatVisibleChar(step.leftChar)}) != P[0] (${formatVisibleChar(step.rightChar)}); advance i.`;
  }

  function describeZStep(step) {
    if (!step) return 'No Z-Algorithm comparison steps recorded.';
    const combined = state.z?.combined ?? '';
    const sentinel = state.z?.sentinel ?? '';
    const lGlyph = formatVisibleChar(step.leftChar ?? combined[step.compareLeft] ?? '', sentinel);
    const rGlyph = formatVisibleChar(step.rightChar ?? combined[step.compareRight] ?? '', sentinel);
    if (step.outcome === 'seed') {
      return `Inside Z-box [${step.boxLeft}..${step.boxRight}]: reuse prefix length min(R-i+1, Z[i-L]) = ${step.reusedPrefix} for Z[${step.i}].`;
    }
    if (step.outcome === 'match') {
      return `Compare S[${step.compareLeft}] (${lGlyph}) == S[${step.compareRight}] (${rGlyph}) → extend Z[${step.i}] = ${step.zValue}.`;
    }
    if (step.outcome === 'mismatch') {
      return `Compare S[${step.compareLeft}] (${lGlyph}) != S[${step.compareRight}] (${rGlyph}) → stop expanding Z[${step.i}] at ${step.zValue}.`;
    }
    if (step.outcome === 'box-expand') {
      return `Expand Z-box to [${step.boxLeft}..${step.boxRight}] (length ${step.zValue}).`;
    }
    return `Pattern hit! Z[${step.i}] equals m=${state.pattern.length} → match at text[${step.matchIndex}].`;
  }

  function renderKmpStepStrip(step) {
    if (!kmpStepAlignEl) return;
    if (!step || !state.pattern) {
      kmpStepAlignEl.replaceChildren(makeEmptyNote('No alignment step to display.'));
      return;
    }

    const row = document.createElement('div');
    row.className = 'align-stack';

    const source = step.phase === 'lps' ? state.pattern : state.text;
    const target = state.pattern;
    const offset = step.phase === 'lps' ? step.i - step.j : step.alignment;

    const srcRow = document.createElement('div');
    srcRow.className = 'align-row';
    const srcLabel = document.createElement('span');
    srcLabel.className = 'align-label';
    srcLabel.textContent = step.phase === 'lps' ? 'Pat' : 'Text';
    srcRow.append(srcLabel);

    const patRow = document.createElement('div');
    patRow.className = 'align-row';
    const patLabel = document.createElement('span');
    patLabel.className = 'align-label';
    patLabel.textContent = step.phase === 'lps' ? 'Pref' : 'Pat';
    patRow.append(patLabel);

    const minPos = Math.min(0, offset);
    const maxPos = Math.max(source.length, offset + target.length);

    for (let pos = minPos; pos < maxPos; pos += 1) {
      const sCell = document.createElement('span');
      const sClasses = ['mini-cell'];
      if (pos >= 0 && pos < source.length) {
        sCell.textContent = formatVisibleChar(source[pos]);
        if (pos === step.i) {
          sClasses.push(step.outcome.startsWith('mismatch') ? 'is-mismatch' : 'is-match');
        }
      } else {
        sClasses.push('is-spacer');
        sCell.textContent = ' ';
      }
      sCell.className = sClasses.join(' ');
      srcRow.append(sCell);

      const pCell = document.createElement('span');
      const pClasses = ['mini-cell'];
      const pIdx = pos - offset;
      if (pIdx >= 0 && pIdx < target.length) {
        pCell.textContent = formatVisibleChar(target[pIdx]);
        if (pos === step.i) {
          pClasses.push(step.outcome.startsWith('mismatch') ? 'is-mismatch' : 'is-match');
        }
      } else {
        pClasses.push('is-spacer');
        pCell.textContent = ' ';
      }
      pCell.className = pClasses.join(' ');
      patRow.append(pCell);
    }

    row.append(srcRow, patRow);
    kmpStepAlignEl.replaceChildren(row);
  }

  function renderZStepStrip(step) {
    if (!zStepStripEl) return;
    if (!step || !state.z || !state.z.combined) {
      zStepStripEl.replaceChildren(makeEmptyNote('No Z-box step to display.'));
      return;
    }

    const row = document.createElement('div');
    row.className = 'align-row wrap';

    for (let idx = 0; idx < state.z.combined.length; idx += 1) {
      const cell = document.createElement('span');
      const classes = ['mini-cell'];
      const inBox = step.boxLeft > 0 && idx >= step.boxLeft && idx <= step.boxRight;
      if (idx === state.pattern.length) classes.push('is-sentinel');
      if (inBox) classes.push('in-zbox');
      if (idx === step.compareLeft || idx === step.compareRight) {
        classes.push(step.outcome === 'mismatch' ? 'is-mismatch' : 'is-match');
      }
      cell.className = classes.join(' ');
      cell.textContent = formatVisibleChar(state.z.combined[idx], state.z.sentinel);
      cell.title = `S[${idx}]`;
      row.append(cell);
    }

    zStepStripEl.replaceChildren(row);
  }

  function renderStepViews() {
    const maxSteps = Math.max(state.kmpSteps.length, state.zSteps.length);
    if (stepScrubber) {
      stepScrubber.max = String(Math.max(0, maxSteps - 1));
      stepScrubber.value = String(Math.min(state.stepIdx, Math.max(0, maxSteps - 1)));
      stepScrubber.disabled = state.traceTruncated || maxSteps <= 1;
    }

    const navDisabled = state.traceTruncated || maxSteps === 0;
    if (stepResetBtn) stepResetBtn.disabled = navDisabled;
    if (stepPrevBtn) stepPrevBtn.disabled = navDisabled || state.stepIdx <= 0;
    if (stepNextBtn) stepNextBtn.disabled = navDisabled || state.stepIdx >= maxSteps - 1;
    if (stepPlayBtn) stepPlayBtn.disabled = navDisabled || maxSteps <= 1;

    if (stepNoticeEl) {
      if (state.traceTruncated) {
        stepNoticeEl.textContent = `Step trace disabled for inputs with |P ◇ T| > ${MAX_TRACE_COMBINED_LEN} to keep rendering responsive. Exact matches and counts above remain complete.`;
        stepNoticeEl.hidden = false;
      } else {
        stepNoticeEl.hidden = true;
      }
    }

    if (stepLabelEl) {
      stepLabelEl.textContent = maxSteps === 0 ? 'Step 0 / 0' : `Step ${state.stepIdx + 1} / ${maxSteps}`;
    }

    const kmpStep = maxSteps > 0 ? state.kmpSteps[Math.min(state.stepIdx, state.kmpSteps.length - 1)] : null;
    const zStep = maxSteps > 0 ? state.zSteps[Math.min(state.stepIdx, state.zSteps.length - 1)] : null;

    if (kmpStepMetaEl) {
      kmpStepMetaEl.textContent = kmpStep
        ? `KMP ${kmpStep.step}/${state.kmpSteps.length} · ${kmpStep.phase.toUpperCase()} · ${kmpStep.outcome}`
        : 'idle';
    }
    if (kmpStepDescEl) kmpStepDescEl.textContent = describeKmpStep(kmpStep);
    renderKmpStepStrip(kmpStep);

    if (zStepMetaEl) {
      zStepMetaEl.textContent = zStep
        ? `Z ${zStep.step}/${state.zSteps.length} · cmp=${zStep.comparisons} · ${zStep.outcome}`
        : 'idle';
    }
    if (zStepDescEl) zStepDescEl.textContent = describeZStep(zStep);
    renderZStepStrip(zStep);

    renderLpsTable();
    renderZTable();
    renderZBoxPills();
  }

  function stepForward() {
    const maxSteps = Math.max(state.kmpSteps.length, state.zSteps.length);
    if (state.stepIdx < maxSteps - 1) {
      state.stepIdx += 1;
      state.selectedBoxIdx = null;
      renderStepViews();
    } else {
      stopPlayback();
    }
  }

  function runAnalysis() {
    stopPlayback();
    const text = textEl ? textEl.value : '';
    const pattern = patEl ? patEl.value : '';

    state.text = text;
    state.pattern = pattern;
    state.selectedBoxIdx = null;
    state.selectedMatchPos = null;
    state.stepIdx = 0;

    const combinedLen = pattern ? pattern.length + 1 + text.length : 0;
    if (combinedLen > MAX_TRACE_COMBINED_LEN) {
      state.kmp = matcher.searchKmp(text, pattern);
      state.z = matcher.searchZ(text, pattern);
      state.kmpSteps = [];
      state.zSteps = [];
      state.traceTruncated = true;
    } else {
      const traced = matcher.traceSteps(text, pattern);
      state.kmp = traced.kmp;
      state.z = traced.z;
      state.kmpSteps = traced.kmpSteps;
      state.zSteps = traced.zSteps;
      state.traceTruncated = false;
    }

    const parityOk = arraysEqual(state.kmp.matches, state.z.matches);

    if (kmpMatchesEl) {
      kmpMatchesEl.textContent = JSON.stringify(state.kmp.matches);
    }
    if (zMatchesEl) {
      zMatchesEl.textContent = JSON.stringify(state.z.matches);
    }
    if (parityBadgeEl) {
      parityBadgeEl.textContent = parityOk ? 'Parity Verified' : 'Parity Mismatch';
      parityBadgeEl.className = parityOk ? 'parity-badge is-ok' : 'parity-badge is-err';
    }
    if (cmpCountsEl) {
      cmpCountsEl.textContent = `${state.kmp.totalComparisons} / ${state.z.comparisons}`;
    }
    if (cmpDetailEl) {
      const naiveWorst = pattern ? Math.max(0, text.length - pattern.length + 1) * pattern.length : 0;
      cmpDetailEl.textContent = `KMP: ${state.kmp.buildComparisons} LPS + ${state.kmp.comparisons} scan · Naive bound: ${naiveWorst}`;
    }
    if (zboxCountEl) {
      zboxCountEl.textContent = String(state.z.boxes.length);
    }
    if (zboxSummaryEl) {
      const lastBox = state.z.boxes[state.z.boxes.length - 1];
      zboxSummaryEl.textContent = lastBox
        ? `Latest box: [${lastBox.left}..${lastBox.right}] (len ${lastBox.length})`
        : 'No Z-box expanded';
    }
    if (statusLineEl) {
      statusLineEl.textContent = pattern
        ? `Scanned n=${text.length}, m=${pattern.length} · ${state.kmp.matches.length} occurrence${state.kmp.matches.length === 1 ? '' : 's'} found · KMP & Z parity ${parityOk ? 'confirmed' : 'FAILED'}.`
        : 'Enter a pattern to execute linear-time KMP and Z-Algorithm matching.';
    }

    renderHighlightedText();
    renderMatchBadges();
    renderStepViews();
  }

  runBtn?.addEventListener('click', runAnalysis);
  textEl?.addEventListener('input', runAnalysis);
  patEl?.addEventListener('input', runAnalysis);

  clearBtn?.addEventListener('click', () => {
    if (textEl) textEl.value = '';
    if (patEl) patEl.value = '';
    runAnalysis();
  });

  document.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.getAttribute('data-preset');
      const preset = PRESETS[key];
      if (!preset) return;
      if (textEl) textEl.value = preset.text;
      if (patEl) patEl.value = preset.pattern;
      runAnalysis();
    });
  });

  stepScrubber?.addEventListener('input', () => {
    stopPlayback();
    state.stepIdx = Number(stepScrubber.value);
    state.selectedBoxIdx = null;
    renderStepViews();
  });

  stepResetBtn?.addEventListener('click', () => {
    stopPlayback();
    state.stepIdx = 0;
    state.selectedBoxIdx = null;
    renderStepViews();
  });

  stepPrevBtn?.addEventListener('click', () => {
    stopPlayback();
    if (state.stepIdx > 0) {
      state.stepIdx -= 1;
      state.selectedBoxIdx = null;
      renderStepViews();
    }
  });

  stepNextBtn?.addEventListener('click', () => {
    stopPlayback();
    stepForward();
  });

  stepPlayBtn?.addEventListener('click', () => {
    if (state.timerId !== null) {
      stopPlayback();
      return;
    }
    const maxSteps = Math.max(state.kmpSteps.length, state.zSteps.length);
    if (state.stepIdx >= maxSteps - 1) {
      state.stepIdx = 0;
      renderStepViews();
    }
    stepPlayBtn.textContent = 'Pause';
    stepPlayBtn.setAttribute('aria-pressed', 'true');
    state.timerId = window.setInterval(stepForward, 550);
  });

  runAnalysis();
}

if (typeof document !== 'undefined') {
  initMatcherUI();
}

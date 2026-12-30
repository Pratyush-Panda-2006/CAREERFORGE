const DEFAULT_MAX_TRACE_STEPS = 400;
const MAX_VISUAL_TEXT = 120;
const MAX_VISUAL_COMBINED = 120;
const Z_SENTINEL_SYMBOL = Symbol('z-sentinel');
const DISPLAY_SENTINEL_CANDIDATES = ['$', '§', '◈', '◊'];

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
  return '◊';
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

function formatVisibleChar(ch, sentinelIndex, idx, sentinelDisplay = '$') {
  if (idx === sentinelIndex) return sentinelDisplay;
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

export class EdtechAcademyLinearMatcher {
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
      const matched = pattern[i] === pattern[len];
      if (matched) {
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

    const stepCap = normalizeMaxSteps(maxSteps);
    const lpsResult = this._computeLpsInternal(pattern, true, stepCap);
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
        if (steps.length < stepCap) {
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
            lpsSourceIdx: matchStart !== null ? j : null,
            comparisonsSoFar: searchComparisons,
          });
        } else {
          truncated = true;
        }
        i += 1;
        j = lpsNext;
      } else if (j !== 0) {
        const lpsNext = lps[j - 1];
        if (steps.length < stepCap) {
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
            lpsSourceIdx: j - 1,
            comparisonsSoFar: searchComparisons,
          });
        } else {
          truncated = true;
        }
        j = lpsNext;
      } else {
        if (steps.length < stepCap) {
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
            lpsSourceIdx: null,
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
        sentinelDisplay: '$',
        comparisons: 0,
        steps: [],
        truncated: false,
      };
    }

    const stepCap = normalizeMaxSteps(maxSteps);
    const sentinelDisplay = pickDisplaySentinel(pattern, text);
    const { combined, sentinel, isSymbolSentinel } = buildCombinedSequence(pattern, text);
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

    const combinedLabels = [];
    for (let i = 0; i < combined.length; i += 1) {
      const ch = isSymbolSentinel && i === pattern.length ? sentinel : combined[i];
      combinedLabels.push(formatVisibleChar(ch, pattern.length, i, sentinelDisplay));
    }

    return {
      matches,
      zArray: z,
      boxes,
      combinedLabels,
      sentinelIndex: pattern.length,
      sentinelDisplay,
      comparisons,
      steps,
      truncated,
    };
  }
}

function initVisualizer() {
  const textEl = document.getElementById('text-input');
  const patternEl = document.getElementById('pattern-input');
  if (!textEl || !patternEl) return;

  const matcher = new EdtechAcademyLinearMatcher();
  const btnRun = document.getElementById('btn-run');
  const btnReset = document.getElementById('btn-reset');
  const btnPrev = document.getElementById('btn-prev');
  const btnPlay = document.getElementById('btn-play');
  const btnNext = document.getElementById('btn-next');
  const btnEnd = document.getElementById('btn-end');
  const scrubberEl = document.getElementById('step-scrubber');
  const speedEl = document.getElementById('speed-select');
  const stepCounterEl = document.getElementById('step-counter');
  const truncationEl = document.getElementById('truncation-banner');

  const kmpMatchesEl = document.getElementById('kmp-matches');
  const zMatchesEl = document.getElementById('z-matches');
  const parityBadgeEl = document.getElementById('parity-badge');
  const kmpCmpEl = document.getElementById('kmp-cmp');
  const kmpCmpDetailEl = document.getElementById('kmp-cmp-detail');
  const zCmpEl = document.getElementById('z-cmp');
  const naiveCmpEl = document.getElementById('naive-cmp');
  const barKmpEl = document.getElementById('bar-kmp');
  const barZEl = document.getElementById('bar-z');
  const barNaiveEl = document.getElementById('bar-naive');

  const highlightedTextEl = document.getElementById('highlighted-text');
  const matchBadgesEl = document.getElementById('match-badges');

  const kmpStepMetaEl = document.getElementById('kmp-step-meta');
  const kmpStepNoteEl = document.getElementById('kmp-step-note');
  const kmpAlignmentEl = document.getElementById('kmp-alignment');
  const lpsTableEl = document.getElementById('lps-table');
  const kmpLogEl = document.getElementById('kmp-log');

  const zStepMetaEl = document.getElementById('z-step-meta');
  const zStepNoteEl = document.getElementById('z-step-note');
  const zBoxActiveEl = document.getElementById('z-box-active');
  const zBracketTrackEl = document.getElementById('z-bracket-track');
  const zTableEl = document.getElementById('z-table');
  const zBoxesEl = document.getElementById('z-boxes');
  const zLogEl = document.getElementById('z-log');

  let state = {
    text: '',
    pattern: '',
    kmpTrace: null,
    zTrace: null,
    totalSteps: 0,
    currentStep: 0,
    timerId: null,
  };

  function stopPlayback() {
    if (state.timerId !== null) {
      globalThis.clearInterval(state.timerId);
      state.timerId = null;
    }
    btnPlay.textContent = 'Play';
    btnPlay.setAttribute('aria-pressed', 'false');
  }

  function arraysEqual(a, b) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (a[i] !== b[i]) return false;
    }
    return true;
  }

  function computeNaiveUpperBound(textLen, patternLen) {
    if (textLen === 0 || patternLen === 0 || patternLen > textLen) return 0;
    return (textLen - patternLen + 1) * patternLen;
  }

  function formatKmpStep(step) {
    if (!step) return 'No KMP steps recorded for this input.';
    if (step.phase === 'lps') {
      if (step.action === 'lps-match') {
        return `LPS build i=${step.i}: P[${step.i}]='${formatVisibleChar(step.patternChar, -1, step.i)}' matches P[${step.j}]='${formatVisibleChar(step.prefixChar, -1, step.j)}' -> lps[${step.i}] = ${step.lpsValue}.`;
      }
      if (step.action === 'lps-fallback') {
        return `LPS build i=${step.i}: P[${step.i}]='${formatVisibleChar(step.patternChar, -1, step.i)}' != P[${step.j}]='${formatVisibleChar(step.prefixChar, -1, step.j)}' -> fallback len to lps[${step.j - 1}] = ${step.lpsNext}.`;
      }
      return `LPS build i=${step.i}: P[${step.i}]='${formatVisibleChar(step.patternChar, -1, step.i)}' != P[0]='${formatVisibleChar(step.prefixChar, -1, 0)}' -> lps[${step.i}] = 0.`;
    }
    const tc = formatVisibleChar(step.textChar, -1, step.i);
    const pc = formatVisibleChar(step.patternChar, -1, step.j);
    if (step.action === 'match-found') {
      return `Match! T[${step.i}]='${tc}' == P[${step.j}]='${pc}' completes hit @${step.matchStart}. Fallback j -> lps[${step.j}] = ${step.lpsNext}.`;
    }
    if (step.action === 'char-match') {
      return `Compare T[${step.i}]='${tc}' == P[${step.j}]='${pc}' -> advance i=${step.i + 1}, j=${step.j + 1}.`;
    }
    if (step.action === 'fallback') {
      return `Mismatch T[${step.i}]='${tc}' != P[${step.j}]='${pc}' -> keep i=${step.i}, shift j to lps[${step.j - 1}] = ${step.lpsNext}.`;
    }
    return `Mismatch T[${step.i}]='${tc}' != P[0]='${pc}' -> j=0, advance i=${step.i + 1}.`;
  }

  function formatZStep(step, patternLen) {
    if (!step) return 'No Z-Algorithm steps recorded for this input.';
    const boxText = step.r > 0 ? `[L=${step.l}, R=${step.r}]` : 'none';
    let base = '';
    if (step.action === 'reuse') {
      base = `i=${step.i}: strictly inside Z-box [${step.boxBeforeL}, ${step.boxBeforeR}]. Reused Z[${step.reusedFrom}]=${step.zValue} with 0 comparisons.`;
    } else if (step.action === 'extend') {
      base = `i=${step.i}: inside Z-box [${step.boxBeforeL}, ${step.boxBeforeR}], seeded from Z[${step.reusedFrom}], ran ${step.comparedCount} comparison(s) -> Z[${step.i}]=${step.zValue}.`;
    } else {
      base = `i=${step.i}: outside active Z-box, ran ${step.comparedCount} comparison(s) -> Z[${step.i}]=${step.zValue}.`;
    }
    if (step.updatedBox) {
      base += ` Expanded box to ${boxText}.`;
    }
    if (step.matchStart !== null && patternLen > 0) {
      base += ` Match @${step.matchStart}!`;
    }
    return base;
  }

  function renderHighlightedText(text, patternLen, matches) {
    if (!text.length) {
      const empty = document.createElement('span');
      empty.className = 'empty-state';
      empty.textContent = 'Enter text to inspect highlighted match positions.';
      highlightedTextEl.replaceChildren(empty);
    } else {
      const hitCounts = new Array(text.length).fill(0);
      if (patternLen > 0) {
        matches.forEach((pos) => {
          const end = Math.min(text.length, pos + patternLen);
          for (let k = pos; k < end; k += 1) {
            hitCounts[k] += 1;
          }
        });
      }
      const displayLen = Math.min(text.length, MAX_VISUAL_TEXT);
      const frag = document.createDocumentFragment();
      for (let i = 0; i < displayLen; i += 1) {
        const span = document.createElement('span');
        const count = hitCounts[i];
        span.className = 'text-char';
        if (count === 1) span.classList.add('is-hit');
        if (count > 1) span.classList.add('is-overlap');
        span.title = count > 0 ? `Index ${i} (${count} match${count > 1 ? 'es' : ''})` : `Index ${i}`;

        const chEl = document.createElement('span');
        chEl.className = 'char-glyph';
        chEl.textContent = formatVisibleChar(text[i], -1, i);
        const idxEl = document.createElement('span');
        idxEl.className = 'char-idx';
        idxEl.textContent = String(i);
        span.append(chEl, idxEl);
        frag.appendChild(span);
      }
      if (text.length > displayLen) {
        const more = document.createElement('span');
        more.className = 'truncated-pill';
        more.textContent = `+${text.length - displayLen} more chars`;
        frag.appendChild(more);
      }
      highlightedTextEl.replaceChildren(frag);
    }

    if (!matches.length) {
      const none = document.createElement('span');
      none.className = 'empty-state';
      none.textContent = 'No match positions found.';
      matchBadgesEl.replaceChildren(none);
    } else {
      const frag = document.createDocumentFragment();
      const cap = 40;
      matches.slice(0, cap).forEach((pos) => {
        const badge = document.createElement('span');
        badge.className = 'match-badge';
        badge.textContent = `@${pos}..${pos + patternLen - 1}`;
        frag.appendChild(badge);
      });
      if (matches.length > cap) {
        const more = document.createElement('span');
        more.className = 'truncated-pill';
        more.textContent = `+${matches.length - cap} more matches`;
        frag.appendChild(more);
      }
      matchBadgesEl.replaceChildren(frag);
    }
  }

  function renderKmpAlignment(text, pattern, kmpStep) {
    if (!pattern.length || !text.length) {
      const empty = document.createElement('span');
      empty.className = 'empty-state';
      empty.textContent = 'Enter both text and pattern to visualize KMP alignment.';
      kmpAlignmentEl.replaceChildren(empty);
      return;
    }

    const activeSearch = kmpStep && kmpStep.phase === 'search' ? kmpStep : null;
    const alignStart = activeSearch ? activeSearch.i - activeSearch.j : 0;
    const focusIdx = activeSearch ? activeSearch.i : 0;
    const { start, end } = computeWindowRange(text.length, MAX_VISUAL_TEXT, focusIdx);

    const grid = document.createElement('div');
    grid.className = 'align-grid';

    const idxRow = document.createElement('div');
    idxRow.className = 'align-row';
    const idxLabel = document.createElement('span');
    idxLabel.className = 'align-label';
    idxLabel.textContent = 'Index';
    idxRow.appendChild(idxLabel);

    const textRow = document.createElement('div');
    textRow.className = 'align-row';
    const textLabel = document.createElement('span');
    textLabel.className = 'align-label';
    textLabel.textContent = 'Text';
    textRow.appendChild(textLabel);

    const patRow = document.createElement('div');
    patRow.className = 'align-row';
    const patLabel = document.createElement('span');
    patLabel.className = 'align-label';
    patLabel.textContent = 'Pattern';
    patRow.appendChild(patLabel);

    if (start > 0) {
      const labelText = `…+${start}`;
      const idxSpacer = document.createElement('span');
      idxSpacer.className = 'truncated-pill is-spacer';
      idxSpacer.setAttribute('aria-hidden', 'true');
      idxSpacer.textContent = labelText;
      idxRow.appendChild(idxSpacer);

      const moreLeft = document.createElement('span');
      moreLeft.className = 'truncated-pill';
      moreLeft.textContent = labelText;
      textRow.appendChild(moreLeft);

      const patSpacer = document.createElement('span');
      patSpacer.className = 'truncated-pill is-spacer';
      patSpacer.setAttribute('aria-hidden', 'true');
      patSpacer.textContent = labelText;
      patRow.appendChild(patSpacer);
    }

    for (let idx = start; idx < end; idx += 1) {
      const iCell = document.createElement('span');
      iCell.className = 'tape-idx';
      iCell.textContent = String(idx);
      idxRow.appendChild(iCell);

      const tCell = document.createElement('div');
      tCell.className = 'tape-cell';
      tCell.textContent = formatVisibleChar(text[idx], -1, idx);

      const pIdx = idx - alignStart;
      const pCell = document.createElement('div');
      pCell.className = 'tape-cell tape-empty';

      if (pIdx >= 0 && pIdx < pattern.length) {
        pCell.classList.remove('tape-empty');
        pCell.textContent = formatVisibleChar(pattern[pIdx], -1, pIdx);
        if (activeSearch) {
          if (activeSearch.action === 'match-found' && pIdx <= activeSearch.j) {
            tCell.classList.add('is-match');
            pCell.classList.add('is-match');
          } else if (idx === activeSearch.i && pIdx === activeSearch.j) {
            const stateClass = activeSearch.matched ? 'is-compare' : 'is-mismatch';
            tCell.classList.add(stateClass);
            pCell.classList.add(stateClass);
          } else if (pIdx < activeSearch.j) {
            tCell.classList.add('is-prefix-ok');
            pCell.classList.add('is-prefix-ok');
          }
        }
      }

      textRow.appendChild(tCell);
      patRow.appendChild(pCell);
    }

    if (end < text.length) {
      const labelText = `+${text.length - end}…`;
      const idxSpacer = document.createElement('span');
      idxSpacer.className = 'truncated-pill is-spacer';
      idxSpacer.setAttribute('aria-hidden', 'true');
      idxSpacer.textContent = labelText;
      idxRow.appendChild(idxSpacer);

      const moreRight = document.createElement('span');
      moreRight.className = 'truncated-pill';
      moreRight.textContent = labelText;
      textRow.appendChild(moreRight);

      const patSpacer = document.createElement('span');
      patSpacer.className = 'truncated-pill is-spacer';
      patSpacer.setAttribute('aria-hidden', 'true');
      patSpacer.textContent = labelText;
      patRow.appendChild(patSpacer);
    }

    grid.append(idxRow, textRow, patRow);
    kmpAlignmentEl.replaceChildren(grid);
  }

  function renderLpsTable(pattern, lps, kmpStep) {
    if (!pattern.length) {
      const empty = document.createElement('span');
      empty.className = 'empty-state';
      empty.textContent = 'Pattern is empty.';
      lpsTableEl.replaceChildren(empty);
      return;
    }

    const focusIdx = kmpStep ? (kmpStep.phase === 'lps' ? kmpStep.i : kmpStep.j) : 0;
    const { start, end } = computeWindowRange(pattern.length, MAX_VISUAL_COMBINED, focusIdx);
    const frag = document.createDocumentFragment();
    if (start > 0) {
      const moreLeft = document.createElement('span');
      moreLeft.className = 'truncated-pill';
      moreLeft.textContent = `…+${start}`;
      frag.appendChild(moreLeft);
    }
    for (let idx = start; idx < end; idx += 1) {
      const cell = document.createElement('div');
      cell.className = 'array-cell';
      const val = lps[idx];
      if (val > 0) cell.classList.add('has-value');
      if (kmpStep) {
        if (kmpStep.phase === 'lps' && idx === kmpStep.i) {
          cell.classList.add(kmpStep.matched ? 'is-compare' : 'is-mismatch');
        } else if (kmpStep.phase === 'lps' && idx === kmpStep.j) {
          cell.classList.add('is-active');
        } else if (kmpStep.phase === 'search' && idx === kmpStep.j) {
          cell.classList.add(kmpStep.matched ? 'is-compare' : 'is-mismatch');
        }
        if (kmpStep.lpsSourceIdx !== null && idx === kmpStep.lpsSourceIdx) {
          cell.classList.add('is-fallback-src');
        }
      }

      const idxEl = document.createElement('span');
      idxEl.className = 'cell-idx';
      idxEl.textContent = String(idx);
      const chEl = document.createElement('span');
      chEl.className = 'cell-char';
      chEl.textContent = formatVisibleChar(pattern[idx], -1, idx);
      const valEl = document.createElement('span');
      valEl.className = 'cell-val';
      valEl.textContent = String(val);

      cell.append(idxEl, chEl, valEl);
      frag.appendChild(cell);
    }
    if (end < pattern.length) {
      const moreRight = document.createElement('span');
      moreRight.className = 'truncated-pill';
      moreRight.textContent = `+${pattern.length - end}…`;
      frag.appendChild(moreRight);
    }
    lpsTableEl.replaceChildren(frag);
  }

  function renderZTable(zTrace, patternLen, zStep) {
    const labels = zTrace.combinedLabels;
    if (!labels.length) {
      const empty = document.createElement('span');
      empty.className = 'empty-state';
      empty.textContent = 'Pattern is empty.';
      zBracketTrackEl.replaceChildren();
      zTableEl.replaceChildren(empty);
      return;
    }

    const focusIdx = zStep ? zStep.i : 0;
    const { start, end } = computeWindowRange(labels.length, MAX_VISUAL_COMBINED, focusIdx);
    const activeL = zStep && zStep.r > 0 ? zStep.l : -1;
    const activeR = zStep && zStep.r > 0 ? zStep.r : -1;

    const bracketFrag = document.createDocumentFragment();
    const cellFrag = document.createDocumentFragment();

    if (start > 0) {
      const labelText = `…+${start}`;
      const bracketSpacer = document.createElement('span');
      bracketSpacer.className = 'truncated-pill is-spacer';
      bracketSpacer.setAttribute('aria-hidden', 'true');
      bracketSpacer.textContent = labelText;
      bracketFrag.appendChild(bracketSpacer);

      const moreLeft = document.createElement('span');
      moreLeft.className = 'truncated-pill';
      moreLeft.textContent = labelText;
      cellFrag.appendChild(moreLeft);
    }

    for (let idx = start; idx < end; idx += 1) {
      const inBox = activeL >= 1 && idx >= activeL && idx <= activeR;
      const bracketSlot = document.createElement('div');
      bracketSlot.className = 'zbox-slot';
      if (inBox) {
        bracketSlot.classList.add('is-in-box');
        if (idx === activeL) bracketSlot.classList.add('is-left');
        if (idx === activeR) bracketSlot.classList.add('is-right');
        if (activeL === activeR && idx === activeL) {
          const tag = document.createElement('span');
          tag.className = 'zbox-tag is-single';
          tag.textContent = `L=R=${activeL}`;
          bracketSlot.appendChild(tag);
        } else if (activeR - activeL === 1 && idx === activeL) {
          const tag = document.createElement('span');
          tag.className = 'zbox-tag is-pair';
          tag.textContent = `L=${activeL} R=${activeR}`;
          bracketSlot.appendChild(tag);
        } else if (activeR - activeL > 1) {
          if (idx === activeL) {
            const tag = document.createElement('span');
            tag.className = 'zbox-tag is-left';
            tag.textContent = `L=${activeL}`;
            bracketSlot.appendChild(tag);
          } else if (idx === activeR) {
            const tag = document.createElement('span');
            tag.className = 'zbox-tag is-right';
            tag.textContent = `R=${activeR}`;
            bracketSlot.appendChild(tag);
          }
        }
      }
      bracketFrag.appendChild(bracketSlot);

      const cell = document.createElement('div');
      cell.className = 'array-cell';
      const val = zTrace.zArray[idx];
      if (idx < zTrace.sentinelIndex) {
        cell.classList.add('is-pattern');
      } else if (idx === zTrace.sentinelIndex) {
        cell.classList.add('is-sentinel');
      }
      if (inBox) {
        cell.classList.add('in-zbox');
        if (idx === activeL) cell.classList.add('zbox-left');
        if (idx === activeR) cell.classList.add('zbox-right');
      }
      if (idx > zTrace.sentinelIndex && val === patternLen && patternLen > 0) {
        cell.classList.add('is-match');
      }
      if (zStep) {
        if (idx === zStep.i) {
          cell.classList.add(zStep.action === 'reuse' ? 'is-reused' : 'is-active');
        } else if (zStep.reusedFrom !== null && idx === zStep.reusedFrom) {
          cell.classList.add('is-mirror');
        }
      }

      const idxEl = document.createElement('span');
      idxEl.className = 'cell-idx';
      idxEl.textContent = String(idx);
      const chEl = document.createElement('span');
      chEl.className = 'cell-char';
      chEl.textContent = labels[idx];
      const valEl = document.createElement('span');
      valEl.className = 'cell-val';
      valEl.textContent = String(val);

      cell.append(idxEl, chEl, valEl);
      cellFrag.appendChild(cell);
    }

    zBracketTrackEl.replaceChildren(bracketFrag);
    if (end < labels.length) {
      const moreRight = document.createElement('span');
      moreRight.className = 'truncated-pill';
      moreRight.textContent = `+${labels.length - end}…`;
      cellFrag.appendChild(moreRight);
    }
    zTableEl.replaceChildren(cellFrag);

    if (!zTrace.boxes.length) {
      const none = document.createElement('span');
      none.className = 'empty-state';
      none.textContent = 'No non-empty Z-boxes recorded.';
      zBoxesEl.replaceChildren(none);
    } else {
      const frag = document.createDocumentFragment();
      zTrace.boxes.slice(0, 20).forEach((box) => {
        const chip = document.createElement('span');
        chip.className = 'zbox-chip';
        if (zStep && zStep.l === box.l && zStep.r === box.r) {
          chip.classList.add('is-current');
        }
        chip.textContent = `[L=${box.l}, R=${box.r}] len=${box.length}`;
        frag.appendChild(chip);
      });
      if (zTrace.boxes.length > 20) {
        const more = document.createElement('span');
        more.className = 'truncated-pill';
        more.textContent = `+${zTrace.boxes.length - 20} more boxes`;
        frag.appendChild(more);
      }
      zBoxesEl.replaceChildren(frag);
    }
  }

  function renderStepLog(target, items, activeIdx) {
    if (!items.length) {
      const li = document.createElement('li');
      li.className = 'empty-state';
      li.textContent = 'No steps.';
      target.replaceChildren(li);
      return;
    }
    const start = Math.max(0, activeIdx - 3);
    const end = Math.min(items.length, start + 7);
    const frag = document.createDocumentFragment();
    for (let idx = start; idx < end; idx += 1) {
      const li = document.createElement('li');
      li.className = idx === activeIdx ? 'log-item is-current' : 'log-item';
      li.textContent = `#${idx + 1}: ${items[idx]}`;
      frag.appendChild(li);
    }
    target.replaceChildren(frag);
  }

  function renderStep() {
    const { text, pattern, kmpTrace, zTrace, totalSteps, currentStep } = state;
    const kmpIdx = kmpTrace.steps.length ? Math.min(currentStep, kmpTrace.steps.length - 1) : -1;
    const zIdx = zTrace.steps.length ? Math.min(currentStep, zTrace.steps.length - 1) : -1;
    const kmpStep = kmpIdx >= 0 ? kmpTrace.steps[kmpIdx] : null;
    const zStep = zIdx >= 0 ? zTrace.steps[zIdx] : null;

    scrubberEl.max = String(Math.max(0, totalSteps - 1));
    scrubberEl.value = String(currentStep);
    scrubberEl.disabled = totalSteps <= 1;
    stepCounterEl.textContent = totalSteps > 0 ? `Step ${currentStep + 1} / ${totalSteps}` : 'Step 0 / 0';
    btnPrev.disabled = currentStep <= 0;
    btnReset.disabled = totalSteps === 0 || currentStep === 0;
    btnNext.disabled = totalSteps === 0 || currentStep >= totalSteps - 1;
    btnEnd.disabled = totalSteps === 0 || currentStep >= totalSteps - 1;
    btnPlay.disabled = totalSteps <= 1;

    kmpStepMetaEl.textContent = kmpIdx >= 0 ? `Step ${kmpIdx + 1}/${kmpTrace.steps.length} · ${kmpStep.phase.toUpperCase()}` : 'Idle';
    kmpStepNoteEl.textContent = formatKmpStep(kmpStep);
    renderKmpAlignment(text, pattern, kmpStep);
    renderLpsTable(pattern, kmpTrace.lps, kmpStep);
    renderStepLog(kmpLogEl, kmpTrace.steps.map(formatKmpStep), kmpIdx);

    zStepMetaEl.textContent = zIdx >= 0 ? `Step ${zIdx + 1}/${zTrace.steps.length} · i=${zStep.i}` : 'Idle';
    zStepNoteEl.textContent = formatZStep(zStep, pattern.length);
    zBoxActiveEl.textContent = zStep && zStep.r > 0 ? `Active Z-box: [L=${zStep.l}, R=${zStep.r}]` : 'Active Z-box: none';
    renderZTable(zTrace, pattern.length, zStep);
    renderStepLog(
      zLogEl,
      zTrace.steps.map((s) => formatZStep(s, pattern.length)),
      zIdx,
    );
  }

  function runMatch(jumpToEnd = false) {
    stopPlayback();
    const text = textEl.value;
    const pattern = patternEl.value;

    const kmp = matcher.searchKmp(text, pattern);
    const zRes = matcher.searchZ(text, pattern);
    const kmpTrace = matcher.traceKmp(text, pattern);
    const zTrace = matcher.traceZ(text, pattern);

    const hasParity = arraysEqual(kmp.matches, zRes.matches);
    const naiveBound = computeNaiveUpperBound(text.length, pattern.length);
    const maxCmp = Math.max(1, kmp.comparisons, zRes.comparisons, naiveBound);

    kmpMatchesEl.textContent = JSON.stringify(kmp.matches);
    zMatchesEl.textContent = JSON.stringify(zRes.matches);
    parityBadgeEl.textContent = hasParity ? 'Parity Verified' : 'Mismatch Detected';
    parityBadgeEl.className = hasParity ? 'parity-badge is-ok' : 'parity-badge is-err';

    kmpCmpEl.textContent = String(kmp.comparisons);
    kmpCmpDetailEl.textContent = `search (${kmpTrace.lpsComparisons} LPS prep)`;
    zCmpEl.textContent = String(zRes.comparisons);
    naiveCmpEl.textContent = String(naiveBound);

    barKmpEl.style.width = `${Math.round((kmp.comparisons / maxCmp) * 100)}%`;
    barZEl.style.width = `${Math.round((zRes.comparisons / maxCmp) * 100)}%`;
    barNaiveEl.style.width = `${Math.round((naiveBound / maxCmp) * 100)}%`;

    renderHighlightedText(text, pattern.length, kmp.matches);

    const notes = [];
    if (kmpTrace.truncated || zTrace.truncated) {
      notes.push(`Step trace capped at ${DEFAULT_MAX_TRACE_STEPS} entries; match indices and comparison counters remain exact.`);
    }
    if (text.length > MAX_VISUAL_TEXT || zTrace.combinedLabels.length > MAX_VISUAL_COMBINED) {
      notes.push(`Tape display shows a sliding ${MAX_VISUAL_TEXT}-cell window centered on the active step.`);
    }
    truncationEl.hidden = notes.length === 0;
    truncationEl.textContent = notes.join(' ');

    const totalSteps = Math.max(kmpTrace.steps.length, zTrace.steps.length);
    state = {
      text,
      pattern,
      kmpTrace,
      zTrace,
      totalSteps,
      currentStep: jumpToEnd && totalSteps > 0 ? totalSteps - 1 : 0,
      timerId: null,
    };
    renderStep();
  }

  function startPlayback() {
    if (state.totalSteps <= 1) return;
    if (state.currentStep >= state.totalSteps - 1) {
      state.currentStep = 0;
      renderStep();
    }
    const intervalMs = Number(speedEl.value) || 650;
    btnPlay.textContent = 'Pause';
    btnPlay.setAttribute('aria-pressed', 'true');
    state.timerId = globalThis.setInterval(() => {
      if (state.currentStep < state.totalSteps - 1) {
        state.currentStep += 1;
        renderStep();
      } else {
        stopPlayback();
      }
    }, intervalMs);
  }

  btnRun.addEventListener('click', () => runMatch(false));
  textEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') runMatch(false);
  });
  patternEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') runMatch(false);
  });

  document.querySelectorAll('#preset-row button[data-text]').forEach((btn) => {
    btn.addEventListener('click', () => {
      textEl.value = btn.dataset.text ?? '';
      patternEl.value = btn.dataset.pattern ?? '';
      runMatch(false);
    });
  });

  btnReset.addEventListener('click', () => {
    stopPlayback();
    state.currentStep = 0;
    renderStep();
  });
  btnPrev.addEventListener('click', () => {
    stopPlayback();
    if (state.currentStep > 0) {
      state.currentStep -= 1;
      renderStep();
    }
  });
  btnNext.addEventListener('click', () => {
    stopPlayback();
    if (state.currentStep < state.totalSteps - 1) {
      state.currentStep += 1;
      renderStep();
    }
  });
  btnEnd.addEventListener('click', () => {
    stopPlayback();
    if (state.totalSteps > 0) {
      state.currentStep = state.totalSteps - 1;
      renderStep();
    }
  });
  btnPlay.addEventListener('click', () => {
    if (state.timerId !== null) stopPlayback();
    else startPlayback();
  });
  scrubberEl.addEventListener('input', () => {
    stopPlayback();
    state.currentStep = Number(scrubberEl.value) || 0;
    renderStep();
  });
  speedEl.addEventListener('change', () => {
    if (state.timerId !== null) {
      stopPlayback();
      startPlayback();
    }
  });

  runMatch(false);
}

if (typeof document !== 'undefined') {
  initVisualizer();
}

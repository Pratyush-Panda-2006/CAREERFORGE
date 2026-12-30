const FALLBACK_SENTINELS = ['\u0000', '\uFFFF', '\uFFFE'];

export class SmartIotNexusLinearMatcher {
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
      const patternChar = pattern[i];
      const prefixChar = pattern[len];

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
            outcome: 'fallback',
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
            outcome: 'advance',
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
    if (typeof pattern !== 'string' || pattern.length === 0) {
      return [];
    }
    return this._computeLpsInternal(pattern, null).lps;
  }

  _searchKmpInternal(text, pattern, onStep = null) {
    if (typeof text !== 'string' || typeof pattern !== 'string' || pattern.length === 0) {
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
              textChar,
              patternChar,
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
              textChar,
              patternChar,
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
            textChar,
            patternChar,
            outcome: 'fallback',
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
            j,
            textChar,
            patternChar,
            outcome: 'advance',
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
    return this._searchKmpInternal(text, pattern, null);
  }

  _computeZInternal(str, onStep = null, matchOffset = -1, patternLength = 0) {
    if (typeof str !== 'string' || str.length === 0) {
      return { z: [], comparisons: 0, zBoxes: [] };
    }

    const n = str.length;
    const z = new Array(n).fill(0);
    const zBoxes = [];
    let l = 0;
    let r = 0;
    let comparisons = 0;

    for (let i = 1; i < n; i += 1) {
      if (i <= r) {
        const mirrored = z[i - l];
        const remaining = r - i + 1;
        z[i] = Math.min(remaining, mirrored);
        if (onStep && z[i] > 0) {
          onStep({
            phase: 'z-reuse',
            i,
            k: z[i],
            boxL: l,
            boxR: r,
            zValue: z[i],
            mirroredIdx: i - l,
            mirroredVal: mirrored,
            outcome: 'reuse',
            comparisons
          });
        }
      }

      while (i + z[i] < n) {
        comparisons += 1;
        const leftIdx = z[i];
        const rightIdx = i + z[i];
        const leftChar = str[leftIdx];
        const rightChar = str[rightIdx];

        if (leftChar === rightChar) {
          z[i] += 1;
          if (onStep) {
            onStep({
              phase: 'compare',
              i,
              k: leftIdx,
              leftIdx,
              rightIdx,
              leftChar,
              rightChar,
              boxL: l,
              boxR: r,
              zValue: z[i],
              outcome: 'match',
              comparisons
            });
          }
        } else {
          if (onStep) {
            onStep({
              phase: 'compare',
              i,
              k: leftIdx,
              leftIdx,
              rightIdx,
              leftChar,
              rightChar,
              boxL: l,
              boxR: r,
              zValue: z[i],
              outcome: 'mismatch',
              comparisons
            });
          }
          break;
        }
      }

      if (z[i] > 0 && i + z[i] - 1 > r) {
        l = i;
        r = i + z[i] - 1;
        const box = { l, r, length: z[i] };
        zBoxes.push(box);
        if (onStep) {
          onStep({
            phase: 'z-box',
            i,
            boxL: l,
            boxR: r,
            length: box.length,
            zValue: z[i],
            outcome: 'box-update',
            comparisons
          });
        }
      }

      if (onStep && matchOffset >= 0 && i >= matchOffset && z[i] === patternLength) {
        onStep({
          phase: 'match',
          i,
          boxL: l,
          boxR: r,
          zValue: z[i],
          matchIndex: i - matchOffset,
          outcome: 'full-match',
          comparisons
        });
      }
    }

    return { z, comparisons, zBoxes };
  }

  computeZArray(str) {
    return this._computeZInternal(str, null, -1, 0);
  }

  _searchZInternal(text, pattern, onStep = null) {
    if (typeof text !== 'string' || typeof pattern !== 'string' || pattern.length === 0) {
      return {
        matches: [],
        zArray: [],
        comparisons: 0,
        zBoxes: [],
        combined: '',
        sentinel: '\u0000',
        offset: 0
      };
    }

    const sentinel = this._selectSentinel(text, pattern);
    const combined = `${pattern}${sentinel}${text}`;
    const offset = pattern.length + 1;
    const { z, comparisons, zBoxes } = this._computeZInternal(
      combined,
      onStep,
      offset,
      pattern.length
    );

    const matches = [];
    for (let i = offset; i < combined.length; i += 1) {
      if (z[i] === pattern.length) {
        matches.push(i - offset);
      }
    }

    return {
      matches,
      zArray: z,
      comparisons,
      zBoxes,
      combined,
      sentinel,
      offset
    };
  }

  searchZ(text, pattern) {
    return this._searchZInternal(text, pattern, null);
  }

  trace(text, pattern, { maxSteps = 400 } = {}) {
    const kmpSteps = [];
    const zSteps = [];
    let kmpTotalSteps = 0;
    let zTotalSteps = 0;

    const kmp = this._searchKmpInternal(text, pattern, (step) => {
      kmpTotalSteps += 1;
      if (kmpSteps.length < maxSteps) {
        kmpSteps.push(step);
      }
    });

    const z = this._searchZInternal(text, pattern, (step) => {
      zTotalSteps += 1;
      if (zSteps.length < maxSteps) {
        zSteps.push(step);
      }
    });

    const parity =
      kmp.matches.length === z.matches.length &&
      kmp.matches.every((pos, idx) => pos === z.matches[idx]);

    return {
      kmp,
      z,
      parity,
      kmpSteps,
      zSteps,
      kmpTotalSteps,
      zTotalSteps,
      truncated: kmpTotalSteps > kmpSteps.length || zTotalSteps > zSteps.length
    };
  }
}

const PRESETS = {
  overlap: {
    text: 'NODE:ABABAABABA|ALERT:ABA',
    pattern: 'ABA'
  },
  lps: {
    text: 'SENS-AABAAACAABAAACAABAAAC',
    pattern: 'AABAAAC'
  },
  repeat: {
    text: 'PKT_11111111_SYNC',
    pattern: '1111'
  },
  nomatch: {
    text: 'TEMP:28.4C|HUM:61%|NOMINAL',
    pattern: 'FAULT'
  }
};

const DISPLAY_CHAR_LIMIT = 120;

const formatGlyph = (ch, sentinel) => {
  if (ch === sentinel) return '$';
  if (ch === ' ') return '·';
  if (ch === '\n') return '↵';
  if (ch === '\t') return '→';
  if (ch === '\u0000') return '\\0';
  return ch;
};

const outcomeMeta = (outcome) => {
  switch (outcome) {
    case 'full-match':
      return { label: 'FULL MATCH', cls: 'tone-match' };
    case 'match':
      return { label: 'CHAR MATCH', cls: 'tone-ok' };
    case 'fallback':
      return { label: 'LPS FALLBACK', cls: 'tone-warn' };
    case 'reuse':
      return { label: 'Z-BOX REUSE', cls: 'tone-info' };
    case 'box-update':
      return { label: 'BOX EXTENDED', cls: 'tone-info' };
    case 'mismatch':
      return { label: 'MISMATCH', cls: 'tone-err' };
    default:
      return { label: 'ADVANCE', cls: 'tone-muted' };
  }
};

if (typeof document !== 'undefined') {
  const matcher = new SmartIotNexusLinearMatcher();

  const textInput = document.getElementById('text-input');
  const patternInput = document.getElementById('pattern-input');
  const runBtn = document.getElementById('run-btn');
  const kmpMatchesCount = document.getElementById('kmp-matches-count');
  const kmpCmpCount = document.getElementById('kmp-comparisons');
  const kmpCmpMeta = document.getElementById('kmp-cmp-meta');
  const zMatchesCount = document.getElementById('z-matches-count');
  const zCmpCount = document.getElementById('z-comparisons');
  const zCmpMeta = document.getElementById('z-cmp-meta');
  const parityBadge = document.getElementById('parity-badge');
  const highlightedText = document.getElementById('highlighted-text');
  const matchBadges = document.getElementById('match-badges');
  const lpsTable = document.getElementById('lps-table');
  const lpsSummary = document.getElementById('lps-summary');
  const zTable = document.getElementById('z-table');
  const zBoxStrip = document.getElementById('z-box-strip');
  const zTruncationNote = document.getElementById('z-truncation-note');
  const stepScrubber = document.getElementById('step-scrubber');
  const stepCounter = document.getElementById('step-counter');
  const stepTruncNote = document.getElementById('step-trunc-note');
  const kmpStepCard = document.getElementById('kmp-step-view');
  const zStepCard = document.getElementById('z-step-view');
  const stepResetBtn = document.getElementById('step-reset-btn');
  const stepPrevBtn = document.getElementById('step-prev-btn');
  const stepPlayBtn = document.getElementById('step-play-btn');
  const stepNextBtn = document.getElementById('step-next-btn');
  const effBars = document.getElementById('efficiency-bars');

  let state = {
    text: '',
    pattern: '',
    trace: null,
    stepIdx: 0,
    selectedMatch: null,
    selectedBoxIdx: null,
    timerId: null
  };

  const stopPlayback = () => {
    if (state.timerId !== null) {
      window.clearInterval(state.timerId);
      state.timerId = null;
    }
    if (stepPlayBtn) {
      stepPlayBtn.textContent = 'Play';
      stepPlayBtn.setAttribute('aria-pressed', 'false');
    }
  };

  const el = (tag, className, textContent) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (textContent !== undefined) node.textContent = textContent;
    return node;
  };

  const renderHighlightedStream = () => {
    const { text, pattern, trace, selectedMatch } = state;
    const matches = trace.kmp.matches;
    const m = pattern.length;

    if (!text) {
      highlightedText.replaceChildren(el('span', 'empty-note', 'Empty telemetry text.'));
      matchBadges.replaceChildren(el('span', 'empty-note', 'No match positions.'));
      return;
    }

    const counts = new Uint16Array(text.length);
    for (const pos of matches) {
      for (let k = pos; k < Math.min(text.length, pos + m); k += 1) {
        counts[k] += 1;
      }
    }

    const selStart = selectedMatch !== null ? selectedMatch : -1;
    const selEnd = selStart >= 0 ? selStart + m : -1;

    const nodes = [];
    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i];
      const display = ch === ' ' ? '·' : ch === '\n' ? '↵' : ch;
      if (counts[i] > 0) {
        const classes = ['match-span'];
        if (counts[i] > 1) classes.push('match-overlap');
        if (i >= selStart && i < selEnd) classes.push('match-focus');
        const mark = el('mark', classes.join(' '), display);
        mark.title = `Index ${i} (covered by ${counts[i]} match${counts[i] > 1 ? 'es' : ''})`;
        nodes.push(mark);
      } else {
        const span = el('span', 'plain-char', display);
        span.title = `Index ${i}`;
        nodes.push(span);
      }
    }
    highlightedText.replaceChildren(...nodes);

    if (matches.length === 0) {
      matchBadges.replaceChildren(el('span', 'empty-note', 'No occurrences found'));
      return;
    }

    const badges = matches.map((pos) => {
      const end = pos + m - 1;
      const btn = el(
        'button',
        `match-badge${selectedMatch === pos ? ' is-selected' : ''}`,
        `@${pos} [${pos}..${end}]`
      );
      btn.type = 'button';
      btn.title = `Focus match at index ${pos}`;
      btn.addEventListener('click', () => {
        state.selectedMatch = state.selectedMatch === pos ? null : pos;
        renderHighlightedStream();
      });
      return btn;
    });
    matchBadges.replaceChildren(...badges);
  };

  const renderEfficiencyBars = () => {
    const { text, pattern, trace } = state;
    const naiveWorst = Math.max(1, text.length * Math.max(1, pattern.length));
    const maxVal = Math.max(
      1,
      trace.kmp.totalComparisons,
      trace.z.comparisons,
      Math.min(naiveWorst, Math.max(trace.kmp.totalComparisons, trace.z.comparisons) * 2)
    );

    const rows = [
      {
        label: 'KMP Scan',
        value: trace.kmp.comparisons,
        cls: 'bar-kmp',
        note: 'text scan only'
      },
      {
        label: 'KMP Total',
        value: trace.kmp.totalComparisons,
        cls: 'bar-kmp-total',
        note: `${trace.kmp.buildComparisons} LPS + ${trace.kmp.comparisons} scan`
      },
      {
        label: 'Z-Algorithm',
        value: trace.z.comparisons,
        cls: 'bar-z',
        note: `|P| + 1 + |T| = ${trace.z.combined.length}`
      },
      {
        label: 'Naive Bound (n × m)',
        value: text.length * pattern.length,
        cls: 'bar-naive',
        note: 'worst-case reference'
      }
    ];

    effBars.replaceChildren(
      ...rows.map((row) => {
        const wrapper = el('div', 'eff-row');
        const head = el('div', 'eff-head');
        head.append(
          el('span', 'eff-label', row.label),
          el('span', 'eff-stat', `${row.value} (${row.note})`)
        );
        const track = el('div', 'eff-track');
        const fill = el('div', `eff-fill ${row.cls}`);
        const pct = Math.min(100, Math.round((row.value / maxVal) * 100));
        fill.style.width = `${row.value > 0 ? Math.max(3, pct) : 0}%`;
        track.appendChild(fill);
        wrapper.append(head, track);
        return wrapper;
      })
    );
  };

  const getActiveBoxesAndIndices = () => {
    const { trace, stepIdx, selectedBoxIdx } = state;
    const kmpStep = trace.kmpSteps[Math.min(stepIdx, trace.kmpSteps.length - 1)] || null;
    const zStep = trace.zSteps[Math.min(stepIdx, trace.zSteps.length - 1)] || null;

    let activeBox = null;
    if (selectedBoxIdx !== null && trace.z.zBoxes[selectedBoxIdx]) {
      activeBox = trace.z.zBoxes[selectedBoxIdx];
    } else if (zStep && zStep.boxR >= zStep.boxL && zStep.boxR > 0) {
      activeBox = { l: zStep.boxL, r: zStep.boxR };
    } else if (trace.z.zBoxes.length > 0) {
      activeBox = trace.z.zBoxes[trace.z.zBoxes.length - 1];
    }

    return { kmpStep, zStep, activeBox };
  };

  const renderLpsTable = (kmpStep) => {
    const { pattern, trace } = state;
    const lps = trace.kmp.lps;

    if (!pattern) {
      lpsSummary.textContent = 'Enter a non-empty pattern';
      lpsTable.replaceChildren(el('span', 'empty-note', 'Pattern is empty.'));
      return;
    }

    const maxLps = Math.max(0, ...lps);
    lpsSummary.textContent = `m = ${pattern.length} · max LPS = ${maxLps} · build cmp = ${trace.kmp.buildComparisons}`;

    const activeIdx = kmpStep
      ? kmpStep.phase === 'lps'
        ? kmpStep.i
        : kmpStep.j
      : -1;

    const cells = [];
    for (let idx = 0; idx < pattern.length; idx += 1) {
      const classes = ['array-cell'];
      if (lps[idx] > 0) classes.push('has-prefix');
      if (idx === activeIdx) classes.push('is-active-kmp');
      const cell = el('div', classes.join(' '));
      cell.append(
        el('span', 'cell-index', String(idx)),
        el('span', 'cell-char', formatGlyph(pattern[idx], '\u0000')),
        el('span', 'cell-value', String(lps[idx]))
      );
      cells.push(cell);
    }
    lpsTable.replaceChildren(...cells);
  };

  const renderZBoxesAndTable = (zStep, activeBox) => {
    const { pattern, trace } = state;
    const { combined, zArray, zBoxes, offset, sentinel } = trace.z;

    if (!pattern) {
      zBoxStrip.replaceChildren(el('span', 'empty-note', 'Enter a non-empty pattern'));
      zTable.replaceChildren(el('span', 'empty-note', 'Pattern is empty.'));
      zTruncationNote.textContent = '';
      return;
    }

    if (zBoxes.length === 0) {
      zBoxStrip.replaceChildren(el('span', 'empty-note', 'No non-empty Z-boxes formed.'));
    } else {
      const pills = zBoxes.slice(0, 18).map((box, idx) => {
        const isActive = activeBox && activeBox.l === box.l && activeBox.r === box.r;
        const btn = el(
          'button',
          `zbox-pill${isActive ? ' is-selected' : ''}`,
          `[L=${box.l}, R=${box.r}] len=${box.length}`
        );
        btn.type = 'button';
        btn.title = 'Highlight this Z-box bracket on the Z-array';
        btn.addEventListener('click', () => {
          state.selectedBoxIdx = state.selectedBoxIdx === idx ? null : idx;
          renderDynamicStepViews();
        });
        return btn;
      });
      if (zBoxes.length > 18) {
        pills.push(el('span', 'empty-note', `+${zBoxes.length - 18} more`));
      }
      zBoxStrip.replaceChildren(...pills);
    }

    const limit = Math.min(combined.length, DISPLAY_CHAR_LIMIT);
    zTruncationNote.textContent =
      combined.length > DISPLAY_CHAR_LIMIT
        ? `Showing first ${DISPLAY_CHAR_LIMIT} of ${combined.length} cells (matching ran on full input).`
        : `Combined length |P| + 1 + |T| = ${combined.length} (sentinel shown as $).`;

    const cells = [];
    for (let idx = 0; idx < limit; idx += 1) {
      const classes = ['array-cell'];
      if (idx < pattern.length) {
        classes.push('region-pattern');
      } else if (idx === pattern.length) {
        classes.push('region-sentinel');
      } else {
        classes.push('region-text');
      }

      if (idx >= offset && zArray[idx] === pattern.length) {
        classes.push('is-match-cell');
      }

      if (activeBox && idx >= activeBox.l && idx <= activeBox.r) {
        classes.push('zbox-active');
        if (idx === activeBox.l) classes.push('zbox-start');
        if (idx === activeBox.r) classes.push('zbox-end');
      }

      if (zStep && idx === zStep.i) {
        classes.push('is-active-z');
      }

      const cell = el('div', classes.join(' '));
      cell.append(
        el('span', 'cell-index', String(idx)),
        el('span', 'cell-char', formatGlyph(combined[idx], sentinel)),
        el('span', 'cell-value', String(zArray[idx]))
      );
      if (activeBox && idx === activeBox.l) {
        cell.appendChild(el('span', 'zbox-tag zbox-tag-l', 'L'));
      }
      if (activeBox && idx === activeBox.r) {
        cell.appendChild(el('span', 'zbox-tag zbox-tag-r', 'R'));
      }
      cells.push(cell);
    }
    zTable.replaceChildren(...cells);
  };

  const renderKmpStep = (step) => {
    if (!step) {
      kmpStepCard.replaceChildren(el('p', 'empty-note', 'No KMP steps recorded for this input.'));
      return;
    }

    const meta = outcomeMeta(step.outcome);
    const header = el('div', 'step-header');
    header.append(
      el('span', 'phase-chip phase-kmp', step.phase === 'lps' ? 'LPS Build' : 'Text Scan'),
      el('span', `outcome-chip ${meta.cls}`, meta.label)
    );

    const compareBox = el('div', 'compare-strip');
    if (step.phase === 'lps') {
      compareBox.append(
        el('span', 'cmp-slot', `P[${step.j}]='${formatGlyph(step.leftChar, '\u0000')}'`),
        el('span', 'cmp-op', step.outcome === 'match' ? '===' : '!=='),
        el('span', 'cmp-slot', `P[${step.i}]='${formatGlyph(step.rightChar, '\u0000')}'`)
      );
    } else {
      compareBox.append(
        el('span', 'cmp-slot', `T[${step.i}]='${formatGlyph(step.textChar, '\u0000')}'`),
        el(
          'span',
          'cmp-op',
          step.outcome === 'match' || step.outcome === 'full-match' ? '===' : '!=='
        ),
        el('span', 'cmp-slot', `P[${step.j}]='${formatGlyph(step.patternChar, '\u0000')}'`)
      );
    }

    const details = el('div', 'step-details');
    if (step.outcome === 'full-match') {
      details.textContent = `Matched pattern at text index ${step.matchIndex}; shifting j -> lps[m-1] = ${step.fallbackTo} (supports overlaps).`;
    } else if (step.outcome === 'fallback') {
      details.textContent = `Mismatch with prefix length > 0; reusing LPS jump to index ${step.fallbackTo} without backtracking i.`;
    } else if (step.phase === 'lps' && step.outcome === 'match') {
      details.textContent = `Extended border length: lps[${step.i}] = ${step.lpsValue}.`;
    } else if (step.phase === 'lps') {
      details.textContent = `No proper prefix matches P[${step.i}]; setting lps[${step.i}] = 0.`;
    } else if (step.outcome === 'match') {
      details.textContent = `Matched character; advancing i -> ${step.i + 1}, j -> ${step.j + 1}.`;
    } else {
      details.textContent = `Mismatch at j = 0; advancing text pointer i -> ${step.i + 1}.`;
    }

    const stats = el(
      'div',
      'step-meta-line',
      step.phase === 'lps'
        ? `LPS comparisons: ${step.comparisons}`
        : `Scan comparisons: ${step.comparisons} · Total: ${step.totalComparisons}`
    );

    kmpStepCard.replaceChildren(header, compareBox, details, stats);
  };

  const renderZStep = (step, sentinel) => {
    if (!step) {
      zStepCard.replaceChildren(el('p', 'empty-note', 'No Z-Algorithm steps recorded for this input.'));
      return;
    }

    const meta = outcomeMeta(step.outcome);
    const phaseLabel =
      step.phase === 'z-reuse'
        ? 'Z-Box Reuse'
        : step.phase === 'z-box'
          ? 'Box Update'
          : step.phase === 'match'
            ? 'Pattern Match'
            : 'Char Compare';

    const header = el('div', 'step-header');
    header.append(
      el('span', 'phase-chip phase-z', phaseLabel),
      el('span', `outcome-chip ${meta.cls}`, meta.label)
    );

    const compareBox = el('div', 'compare-strip');
    if (step.phase === 'compare') {
      compareBox.append(
        el('span', 'cmp-slot', `S[${step.leftIdx}]='${formatGlyph(step.leftChar, sentinel)}'`),
        el('span', 'cmp-op', step.outcome === 'match' ? '===' : '!=='),
        el('span', 'cmp-slot', `S[${step.rightIdx}]='${formatGlyph(step.rightChar, sentinel)}'`)
      );
    } else if (step.phase === 'z-reuse') {
      compareBox.append(
        el('span', 'cmp-slot', `i=${step.i} ∈ [${step.boxL}, ${step.boxR}]`),
        el('span', 'cmp-op', '→'),
        el('span', 'cmp-slot', `seed Z[${step.i}] = ${step.zValue}`)
      );
    } else if (step.phase === 'z-box') {
      compareBox.append(
        el('span', 'cmp-slot', `Z-box updated`),
        el('span', 'cmp-op', '→'),
        el('span', 'cmp-slot', `[L=${step.boxL}, R=${step.boxR}]`)
      );
    } else {
      compareBox.append(
        el('span', 'cmp-slot', `Z[${step.i}] === |P|`),
        el('span', 'cmp-op', '→'),
        el('span', 'cmp-slot', `match @${step.matchIndex}`)
      );
    }

    const details = el('div', 'step-details');
    if (step.phase === 'z-reuse') {
      details.textContent = `Copied min(R - i + 1, Z[${step.mirroredIdx}]=${step.mirroredVal}) to initialize Z[${step.i}] = ${step.zValue}.`;
    } else if (step.phase === 'z-box') {
      details.textContent = `Right boundary expanded to R = ${step.boxR} (window length ${step.length}).`;
    } else if (step.phase === 'match') {
      details.textContent = `Exact match detected at text offset ${step.matchIndex} from Z[${step.i}] = ${step.zValue}.`;
    } else if (step.outcome === 'match') {
      details.textContent = `Prefix extended at i = ${step.i}; current Z[${step.i}] = ${step.zValue}.`;
    } else {
      details.textContent = `Mismatch ended expansion at i = ${step.i}; final Z[${step.i}] = ${step.zValue}.`;
    }

    const boxLabel = step.boxR > 0 ? `[${step.boxL}, ${step.boxR}]` : 'none';
    const stats = el(
      'div',
      'step-meta-line',
      `Active Z-box: ${boxLabel} · Comparisons: ${step.comparisons}`
    );

    zStepCard.replaceChildren(header, compareBox, details, stats);
  };

  const renderDynamicStepViews = () => {
    const { trace } = state;
    const maxSteps = Math.max(trace.kmpSteps.length, trace.zSteps.length);
    const { kmpStep, zStep, activeBox } = getActiveBoxesAndIndices();

    if (maxSteps === 0) {
      stepScrubber.max = '0';
      stepScrubber.value = '0';
      stepScrubber.disabled = true;
      stepCounter.textContent = 'Step 0 / 0';
    } else {
      state.stepIdx = Math.max(0, Math.min(state.stepIdx, maxSteps - 1));
      stepScrubber.max = String(maxSteps - 1);
      stepScrubber.value = String(state.stepIdx);
      stepScrubber.disabled = false;
      stepCounter.textContent = `Step ${state.stepIdx + 1} / ${maxSteps}`;
    }

    stepPrevBtn.disabled = maxSteps === 0 || state.stepIdx <= 0;
    stepNextBtn.disabled = maxSteps === 0 || state.stepIdx >= maxSteps - 1;
    stepPlayBtn.disabled = maxSteps <= 1;

    renderLpsTable(kmpStep);
    renderZBoxesAndTable(zStep, activeBox);
    renderKmpStep(kmpStep);
    renderZStep(zStep, trace.z.sentinel);
  };

  const runAnalysis = () => {
    stopPlayback();
    state.text = textInput.value;
    state.pattern = patternInput.value;
    state.trace = matcher.trace(state.text, state.pattern);
    state.stepIdx = 0;
    state.selectedMatch = null;
    state.selectedBoxIdx = null;

    const { kmp, z, parity, kmpTotalSteps, zTotalSteps, truncated } = state.trace;

    kmpMatchesCount.textContent = String(kmp.matches.length);
    kmpCmpCount.textContent = String(kmp.comparisons);
    kmpCmpMeta.textContent = `build ${kmp.buildComparisons} + scan ${kmp.comparisons} = ${kmp.totalComparisons} total`;

    zMatchesCount.textContent = String(z.matches.length);
    zCmpCount.textContent = String(z.comparisons);
    zCmpMeta.textContent = `${z.zBoxes.length} Z-box update${z.zBoxes.length === 1 ? '' : 's'} · |S|=${z.combined.length}`;

    parityBadge.textContent = parity ? 'PARITY VERIFIED' : 'PARITY MISMATCH';
    parityBadge.className = `parity-badge ${parity ? 'is-ok' : 'is-err'}`;

    stepTruncNote.textContent = truncated
      ? `Trace capped at 400 steps/engine for UI smoothness (full totals: KMP ${kmpTotalSteps}, Z ${zTotalSteps}).`
      : `Full trace loaded: ${kmpTotalSteps} KMP steps · ${zTotalSteps} Z-Algorithm steps.`;

    renderHighlightedStream();
    renderEfficiencyBars();
    renderDynamicStepViews();
  };

  const stepForward = () => {
    const maxSteps = Math.max(state.trace.kmpSteps.length, state.trace.zSteps.length);
    if (state.stepIdx < maxSteps - 1) {
      state.stepIdx += 1;
      state.selectedBoxIdx = null;
      renderDynamicStepViews();
    } else {
      stopPlayback();
    }
  };

  runBtn?.addEventListener('click', runAnalysis);
  textInput?.addEventListener('input', runAnalysis);
  patternInput?.addEventListener('input', runAnalysis);

  document.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const preset = PRESETS[btn.getAttribute('data-preset')];
      if (!preset) return;
      textInput.value = preset.text;
      patternInput.value = preset.pattern;
      runAnalysis();
    });
  });

  stepScrubber?.addEventListener('input', () => {
    stopPlayback();
    state.stepIdx = Number(stepScrubber.value);
    state.selectedBoxIdx = null;
    renderDynamicStepViews();
  });

  stepResetBtn?.addEventListener('click', () => {
    stopPlayback();
    state.stepIdx = 0;
    state.selectedBoxIdx = null;
    renderDynamicStepViews();
  });

  stepPrevBtn?.addEventListener('click', () => {
    stopPlayback();
    if (state.stepIdx > 0) {
      state.stepIdx -= 1;
      state.selectedBoxIdx = null;
      renderDynamicStepViews();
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
    const maxSteps = Math.max(state.trace.kmpSteps.length, state.trace.zSteps.length);
    if (state.stepIdx >= maxSteps - 1) {
      state.stepIdx = 0;
      renderDynamicStepViews();
    }
    stepPlayBtn.textContent = 'Pause';
    stepPlayBtn.setAttribute('aria-pressed', 'true');
    state.timerId = window.setInterval(stepForward, 520);
  });

  runAnalysis();
}

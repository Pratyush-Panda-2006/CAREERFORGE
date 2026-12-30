const SENTINEL = Symbol('z-separator');

export class NeurotechInterfaceLinearMatcher {
  computeLps(pattern) {
    const m = pattern.length;
    const lps = new Array(m).fill(0);
    let len = 0;
    let i = 1;

    while (i < m) {
      if (pattern[i] === pattern[len]) {
        len += 1;
        lps[i] = len;
        i += 1;
      } else if (len !== 0) {
        len = lps[len - 1];
      } else {
        lps[i] = 0;
        i += 1;
      }
    }

    return lps;
  }

  searchKmp(text, pattern) {
    if (!pattern) {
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
    const n = str.length;
    const z = new Array(n).fill(0);
    let l = 0;
    let r = 0;
    let comparisons = 0;

    for (let i = 1; i < n; i += 1) {
      if (i <= r) {
        z[i] = Math.min(r - i + 1, z[i - l]);
      }

      while (i + z[i] < n) {
        comparisons += 1;
        if (str[z[i]] === str[i + z[i]]) {
          z[i] += 1;
        } else {
          break;
        }
      }

      if (z[i] > 0 && i + z[i] - 1 > r) {
        l = i;
        r = i + z[i] - 1;
      }
    }

    return { z, comparisons };
  }

  #computeZWithSentinel(pattern, text) {
    const m = pattern.length;
    const n = m + 1 + text.length;
    const z = new Array(n).fill(0);
    const at = (idx) => {
      if (idx < m) return pattern[idx];
      if (idx === m) return SENTINEL;
      return text[idx - m - 1];
    };

    let l = 0;
    let r = 0;
    let comparisons = 0;

    for (let i = 1; i < n; i += 1) {
      if (i <= r) {
        z[i] = Math.min(r - i + 1, z[i - l]);
      }

      while (i + z[i] < n) {
        comparisons += 1;
        if (at(z[i]) === at(i + z[i])) {
          z[i] += 1;
        } else {
          break;
        }
      }

      if (z[i] > 0 && i + z[i] - 1 > r) {
        l = i;
        r = i + z[i] - 1;
      }
    }

    return { z, comparisons };
  }

  searchZ(text, pattern) {
    if (!pattern) {
      return { matches: [], zArray: [], comparisons: 0 };
    }

    const separator = '\u0000';
    const hasNull = pattern.includes(separator) || text.includes(separator);
    const { z, comparisons } = hasNull
      ? this.#computeZWithSentinel(pattern, text)
      : this.computeZArray(`${pattern}${separator}${text}`);

    const matches = [];
    const offset = pattern.length + 1;
    const totalLength = offset + text.length;

    for (let i = offset; i < totalLength; i += 1) {
      if (z[i] === pattern.length) {
        matches.push(i - offset);
      }
    }

    return { matches, zArray: z, comparisons };
  }

  traceKmp(text, pattern, maxSteps = 400) {
    if (!pattern) {
      return {
        matches: [],
        lps: [],
        comparisons: 0,
        lpsComparisons: 0,
        steps: [],
        truncatedSteps: false,
      };
    }

    const m = pattern.length;
    const lps = new Array(m).fill(0);
    let len = 0;
    let pi = 1;
    let lpsComparisons = 0;

    while (pi < m) {
      lpsComparisons += 1;
      if (pattern[pi] === pattern[len]) {
        len += 1;
        lps[pi] = len;
        pi += 1;
      } else if (len !== 0) {
        len = lps[len - 1];
      } else {
        lps[pi] = 0;
        pi += 1;
      }
    }

    const matches = [];
    const steps = [];
    let truncatedSteps = false;
    let i = 0;
    let j = 0;
    let comparisons = 0;

    while (i < text.length) {
      comparisons += 1;
      const textIndex = i;
      const patternIndex = j;
      const textChar = text[i];
      const patternChar = pattern[j];
      const matched = textChar === patternChar;
      let action = 'advance';
      let matchFoundAt = null;
      let fallbackTo = null;

      if (matched) {
        i += 1;
        j += 1;
        if (j === m) {
          matchFoundAt = i - j;
          matches.push(matchFoundAt);
          fallbackTo = lps[j - 1];
          j = fallbackTo;
          action = 'match-found';
        } else {
          action = 'char-match';
        }
      } else if (j !== 0) {
        fallbackTo = lps[j - 1];
        j = fallbackTo;
        action = 'fallback';
      } else {
        i += 1;
        action = 'advance';
      }

      if (steps.length < maxSteps) {
        steps.push({
          step: comparisons,
          textIndex,
          patternIndex,
          textChar,
          patternChar,
          matched,
          action,
          matchFoundAt,
          fallbackTo,
          nextTextIndex: i,
          nextPatternIndex: j,
          comparisons,
        });
      } else {
        truncatedSteps = true;
      }
    }

    return {
      matches,
      lps,
      comparisons,
      lpsComparisons,
      steps,
      truncatedSteps,
    };
  }

  traceZ(text, pattern, maxSteps = 400) {
    if (!pattern) {
      return {
        matches: [],
        zArray: [],
        comparisons: 0,
        separatorIndex: -1,
        zBoxes: [],
        steps: [],
        truncatedSteps: false,
      };
    }

    const m = pattern.length;
    const n = m + 1 + text.length;
    const z = new Array(n).fill(0);
    const matches = [];
    const zBoxes = [];
    const steps = [];
    let truncatedSteps = false;

    const at = (idx) => {
      if (idx < m) return pattern[idx];
      if (idx === m) return SENTINEL;
      return text[idx - m - 1];
    };

    const formatChar = (val) => (val === SENTINEL ? '∅' : val);

    let l = 0;
    let r = 0;
    let comparisons = 0;

    for (let i = 1; i < n; i += 1) {
      const reusedInit = i <= r ? Math.min(r - i + 1, z[i - l]) : 0;
      const reusedFrom = i <= r ? i - l : null;
      if (i <= r) {
        z[i] = reusedInit;
      }

      const startStepIndex = steps.length;
      while (i + z[i] < n) {
        comparisons += 1;
        const leftIdx = z[i];
        const rightIdx = i + z[i];
        const leftVal = at(leftIdx);
        const rightVal = at(rightIdx);
        const matched = leftVal === rightVal;

        if (matched) {
          z[i] += 1;
        }

        if (steps.length < maxSteps) {
          steps.push({
            step: comparisons,
            i,
            compareLeft: leftIdx,
            compareRight: rightIdx,
            leftChar: formatChar(leftVal),
            rightChar: formatChar(rightVal),
            matched,
            l,
            r,
            zAfter: z[i],
            reusedInit,
            reusedFrom,
            expandedBox: false,
            isMatch: false,
            comparisons,
          });
        } else {
          truncatedSteps = true;
        }

        if (!matched) {
          break;
        }
      }

      let expandedBox = false;
      if (z[i] > 0 && i + z[i] - 1 > r) {
        l = i;
        r = i + z[i] - 1;
        expandedBox = true;
        zBoxes.push({
          id: zBoxes.length + 1,
          i,
          l,
          r,
          length: z[i],
          isMatch: i > m && z[i] === m,
        });
      }

      const isMatch = i > m && z[i] === m;
      if (isMatch) {
        matches.push(i - (m + 1));
      }

      if (steps.length > startStepIndex) {
        const lastStep = steps[steps.length - 1];
        lastStep.l = l;
        lastStep.r = r;
        lastStep.expandedBox = expandedBox;
        lastStep.isMatch = isMatch;
      }
    }

    return {
      matches,
      zArray: z,
      comparisons,
      separatorIndex: m,
      zBoxes,
      steps,
      truncatedSteps,
    };
  }
}

function makeEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function formatVisibleChar(ch) {
  if (ch === ' ') return '␣';
  if (ch === '\t') return '⇥';
  if (ch === '\n') return '↵';
  if (ch === '\u0000') return '∅';
  return ch;
}

function computeNaiveUpperComparisons(text, pattern) {
  if (!pattern || text.length < pattern.length) return 0;
  let count = 0;
  const limit = text.length - pattern.length;
  for (let i = 0; i <= limit; i += 1) {
    for (let j = 0; j < pattern.length; j += 1) {
      count += 1;
      if (text[i + j] !== pattern[j]) break;
    }
  }
  return count;
}

if (typeof document !== 'undefined') {
  const matcher = new NeurotechInterfaceLinearMatcher();

  const textEl = document.getElementById('text-input');
  const patEl = document.getElementById('pattern-input');
  const btnRun = document.getElementById('btn-run');
  const btnReset = document.getElementById('btn-reset');
  const btnPrev = document.getElementById('btn-prev');
  const btnPlay = document.getElementById('btn-play');
  const btnNext = document.getElementById('btn-next');
  const stepSlider = document.getElementById('step-slider');
  const stepIndicator = document.getElementById('step-indicator');

  const kmpEl = document.getElementById('kmp-matches');
  const zEl = document.getElementById('z-matches');
  const cmpEl = document.getElementById('cmp-counts');
  const cmpMetaEl = document.getElementById('cmp-meta');
  const parityEl = document.getElementById('parity-status');
  const matchCountEl = document.getElementById('match-count-label');
  const matchBadgesEl = document.getElementById('match-badges');
  const textStripEl = document.getElementById('text-strip');

  const lpsTableEl = document.getElementById('lps-table');
  const zTableEl = document.getElementById('z-table');
  const zBoxSummaryEl = document.getElementById('zbox-summary');
  const zBoxListEl = document.getElementById('zbox-list');

  const kmpActiveEl = document.getElementById('kmp-active-step');
  const zActiveEl = document.getElementById('z-active-step');
  const kmpStepListEl = document.getElementById('kmp-step-list');
  const zStepListEl = document.getElementById('z-step-list');
  const truncationNoteEl = document.getElementById('truncation-note');

  const state = {
    text: '',
    pattern: '',
    kmpTrace: null,
    zTrace: null,
    kmpRes: null,
    zRes: null,
    stepIdx: 0,
    maxStep: 0,
    focusedMatch: null,
    playTimer: null,
  };

  function stopPlayback() {
    if (state.playTimer !== null) {
      window.clearInterval(state.playTimer);
      state.playTimer = null;
      if (btnPlay) btnPlay.textContent = 'Play';
    }
  }

  function arraysEqual(a, b) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (a[i] !== b[i]) return false;
    }
    return true;
  }

  function renderTextStrip(text, pattern, matches, activeKmpStep) {
    if (!textStripEl) return;
    if (!text) {
      textStripEl.replaceChildren(makeEl('span', 'empty-msg', 'Enter a text string to inspect match positions.'));
      return;
    }

    const coverage = new Array(text.length).fill(0);
    const matchStarts = new Set(matches);
    const m = pattern.length;

    if (m > 0) {
      for (const start of matches) {
        for (let k = 0; k < m; k += 1) {
          coverage[start + k] += 1;
        }
      }
    }

    const focusedStart = state.focusedMatch;
    const focusedEnd = focusedStart !== null && m > 0 ? focusedStart + m - 1 : -1;

    const nodes = [];
    for (let i = 0; i < text.length; i += 1) {
      const classes = ['text-char'];
      if (coverage[i] >= 1) classes.push('matched');
      if (coverage[i] >= 2) classes.push('overlap');
      if (matchStarts.has(i)) classes.push('match-start');
      if (activeKmpStep && activeKmpStep.textIndex === i) classes.push('cursor-kmp');
      if (focusedStart !== null && i >= focusedStart && i <= focusedEnd) classes.push('focused-match');

      const box = makeEl('div', classes.join(' '));
      box.title = coverage[i] > 0
        ? `Index ${i} — covered by ${coverage[i]} match${coverage[i] === 1 ? '' : 'es'}`
        : `Index ${i}`;
      box.append(
        makeEl('span', 'tc-idx', String(i)),
        makeEl('span', 'tc-ch', formatVisibleChar(text[i])),
      );
      if (coverage[i] >= 2) {
        box.append(makeEl('span', 'tc-overlap', `×${coverage[i]}`));
      }
      nodes.push(box);
    }

    textStripEl.replaceChildren(...nodes);
  }

  function renderMatchBadges(matches, text, pattern) {
    if (!matchBadgesEl) return;
    if (!pattern) {
      matchBadgesEl.replaceChildren(makeEl('span', 'empty-msg', 'Empty pattern — no matches computed.'));
      return;
    }
    if (matches.length === 0) {
      matchBadgesEl.replaceChildren(makeEl('span', 'match-badge no-match', 'No matches found'));
      return;
    }

    const badges = matches.map((pos, idx) => {
      const isFocused = state.focusedMatch === pos;
      const btn = makeEl(
        'button',
        isFocused ? 'match-badge active' : 'match-badge',
        `#${idx + 1} @ ${pos}: "${text.slice(pos, pos + pattern.length)}"`,
      );
      btn.type = 'button';
      btn.addEventListener('click', () => {
        state.focusedMatch = state.focusedMatch === pos ? null : pos;
        renderMatchBadges(matches, text, pattern);
        const activeKmp = state.stepIdx > 0 ? state.kmpTrace.steps[Math.min(state.stepIdx - 1, state.kmpTrace.steps.length - 1)] : null;
        renderTextStrip(text, pattern, matches, activeKmp);
      });
      return btn;
    });
    matchBadgesEl.replaceChildren(...badges);
  }

  function renderLpsTable(pattern, lps, activeKmpStep) {
    if (!lpsTableEl) return;
    if (!pattern) {
      lpsTableEl.replaceChildren(makeEl('span', 'empty-msg', 'Enter a non-empty pattern to build its LPS prefix table.'));
      return;
    }

    const nodes = lps.map((val, idx) => {
      const classes = ['cell', 'lps-cell'];
      if (val > 0) classes.push('prefix-nonzero');
      if (activeKmpStep && activeKmpStep.patternIndex === idx) {
        classes.push(activeKmpStep.matched ? 'active-hit' : 'active-miss');
      }
      if (activeKmpStep && activeKmpStep.fallbackTo === idx && activeKmpStep.action === 'fallback') {
        classes.push('fallback-target');
      }

      const cell = makeEl('div', classes.join(' '));
      cell.append(
        makeEl('span', 'cell-idx', String(idx)),
        makeEl('span', 'cell-ch', formatVisibleChar(pattern[idx])),
        makeEl('span', 'cell-val', String(val)),
      );
      return cell;
    });

    lpsTableEl.replaceChildren(...nodes);
  }

  function renderZTableAndBoxes(text, pattern, zTrace, activeZStep) {
    if (!zTableEl || !zBoxListEl || !zBoxSummaryEl) return;
    if (!pattern) {
      zTableEl.replaceChildren(makeEl('span', 'empty-msg', 'Enter a non-empty pattern to build the Z-array.'));
      zBoxListEl.replaceChildren();
      zBoxSummaryEl.textContent = 'No active Z-box';
      return;
    }

    const m = pattern.length;
    const sepIdx = zTrace.separatorIndex;
    const activeL = activeZStep ? activeZStep.l : (zTrace.zBoxes.length ? zTrace.zBoxes[zTrace.zBoxes.length - 1].l : 0);
    const activeR = activeZStep ? activeZStep.r : (zTrace.zBoxes.length ? zTrace.zBoxes[zTrace.zBoxes.length - 1].r : 0);
    const hasBox = activeR > 0 && activeR >= activeL;

    if (hasBox) {
      zBoxSummaryEl.textContent = `Active Z-box: [L=${activeL}, R=${activeR}] (len ${activeR - activeL + 1})`;
    } else {
      zBoxSummaryEl.textContent = 'No active Z-box yet';
    }

    const nodes = zTrace.zArray.map((val, idx) => {
      const classes = ['cell', 'z-cell'];
      const isSep = idx === sepIdx;
      const isMatchStart = idx > sepIdx && val === m;
      const ch = idx < m ? pattern[idx] : isSep ? '\u0000' : text[idx - sepIdx - 1];

      if (isSep) classes.push('sep');
      if (val > 0) classes.push('zbox');
      if (isMatchStart) classes.push('match-start');
      if (hasBox && idx >= activeL && idx <= activeR) {
        classes.push('in-active-box');
        if (idx === activeL) classes.push('box-left');
        if (idx === activeR) classes.push('box-right');
      }
      if (activeZStep && activeZStep.i === idx) {
        classes.push('active-i');
      }
      if (activeZStep && (activeZStep.compareLeft === idx || activeZStep.compareRight === idx)) {
        classes.push(activeZStep.matched ? 'active-hit' : 'active-miss');
      }

      const cell = makeEl('div', classes.join(' '));
      cell.append(
        makeEl('span', 'cell-idx', String(idx)),
        makeEl('span', 'cell-ch', formatVisibleChar(ch)),
        makeEl('span', 'cell-val', String(val)),
      );

      if (hasBox && idx >= activeL && idx <= activeR) {
        const bracket = makeEl('span', 'zbox-bracket-bar');
        if (idx === activeL) bracket.classList.add('bracket-start');
        if (idx === activeR) bracket.classList.add('bracket-end');
        cell.append(bracket);
      }

      return cell;
    });

    zTableEl.replaceChildren(...nodes);

    if (zTrace.zBoxes.length === 0) {
      zBoxListEl.replaceChildren(makeEl('span', 'empty-msg', 'No Z-box expansions occurred (all Z[i] = 0).'));
      return;
    }

    const boxNodes = zTrace.zBoxes.map((box) => {
      const isCurrent = hasBox && box.l === activeL && box.r === activeR;
      const chipClasses = ['zbox-chip'];
      if (box.isMatch) chipClasses.push('is-match');
      if (isCurrent) chipClasses.push('active');

      const chip = makeEl('button', chipClasses.join(' '));
      chip.type = 'button';
      chip.append(
        makeEl('span', 'zbox-bracket-glyph', '['),
        makeEl('span', 'zbox-coords', `${box.l}..${box.r}`),
        makeEl('span', 'zbox-bracket-glyph', ']'),
        makeEl('span', 'zbox-len', `len ${box.length}`),
      );
      if (box.isMatch) {
        chip.append(makeEl('span', 'zbox-tag', `match @ ${box.i - m - 1}`));
      }
      chip.addEventListener('click', () => {
        const idx = zTrace.steps.findIndex((s) => s.i === box.i && s.expandedBox);
        if (idx >= 0) {
          stopPlayback();
          state.stepIdx = idx + 1;
          renderStepFrame();
        }
      });
      return chip;
    });

    zBoxListEl.replaceChildren(...boxNodes);
  }

  function describeKmpStep(step) {
    const pair = `text[${step.textIndex}]='${formatVisibleChar(step.textChar)}' vs pat[${step.patternIndex}]='${formatVisibleChar(step.patternChar)}'`;
    if (step.action === 'match-found') {
      return `${pair} -> MATCH @ ${step.matchFoundAt}, fallback j=${step.fallbackTo}`;
    }
    if (step.action === 'char-match') {
      return `${pair} -> equal, advance i=${step.nextTextIndex}, j=${step.nextPatternIndex}`;
    }
    if (step.action === 'fallback') {
      return `${pair} -> mismatch, LPS fallback j=${step.fallbackTo}`;
    }
    return `${pair} -> mismatch at j=0, advance i=${step.nextTextIndex}`;
  }

  function describeZStep(step) {
    const pair = `S[${step.compareLeft}]='${formatVisibleChar(step.leftChar)}' vs S[${step.compareRight}]='${formatVisibleChar(step.rightChar)}'`;
    const reuseNote = step.reusedFrom !== null ? ` (init Z[${step.i}] from Z[${step.reusedFrom}]=${step.reusedInit})` : '';
    const outcome = step.matched ? `equal -> Z[${step.i}]=${step.zAfter}` : 'mismatch -> stop';
    const boxNote = step.expandedBox ? ` • box [${step.l}, ${step.r}]` : '';
    const matchNote = step.isMatch ? ' • MATCH' : '';
    return `i=${step.i}: ${pair} -> ${outcome}${reuseNote}${boxNote}${matchNote}`;
  }

  function renderStepPanels(kmpTrace, zTrace) {
    const activeKmp = state.stepIdx > 0 && kmpTrace.steps.length > 0
      ? kmpTrace.steps[Math.min(state.stepIdx - 1, kmpTrace.steps.length - 1)]
      : null;
    const activeZ = state.stepIdx > 0 && zTrace.steps.length > 0
      ? zTrace.steps[Math.min(state.stepIdx - 1, zTrace.steps.length - 1)]
      : null;

    if (kmpActiveEl) {
      kmpActiveEl.textContent = activeKmp
        ? `Step ${activeKmp.step}/${kmpTrace.comparisons}: ${describeKmpStep(activeKmp)}`
        : kmpTrace.steps.length === 0
          ? 'No text-vs-pattern comparisons performed.'
          : 'Press Step Forward or Play to trace KMP comparisons.';
    }

    if (zActiveEl) {
      zActiveEl.textContent = activeZ
        ? `Step ${activeZ.step}/${zTrace.comparisons}: ${describeZStep(activeZ)}`
        : zTrace.steps.length === 0
          ? 'No Z-array comparisons performed.'
          : 'Press Step Forward or Play to trace Z-box comparisons.';
    }

    if (kmpStepListEl) {
      const kmpRows = kmpTrace.steps.map((s, idx) => {
        const classes = ['step-row'];
        if (s.action === 'match-found') classes.push('is-match');
        else if (s.matched) classes.push('is-hit');
        else classes.push('is-miss');
        if (state.stepIdx === idx + 1) classes.push('is-current');
        const btn = makeEl('button', classes.join(' '));
        btn.type = 'button';
        btn.append(
          makeEl('span', 'step-num', `#${s.step}`),
          makeEl('span', 'step-desc', describeKmpStep(s)),
        );
        btn.addEventListener('click', () => {
          stopPlayback();
          state.stepIdx = idx + 1;
          renderStepFrame();
        });
        return btn;
      });
      kmpStepListEl.replaceChildren(...(kmpRows.length ? kmpRows : [makeEl('div', 'empty-msg', 'No steps recorded.')]));
    }

    if (zStepListEl) {
      const zRows = zTrace.steps.map((s, idx) => {
        const classes = ['step-row'];
        if (s.isMatch) classes.push('is-match');
        else if (s.matched) classes.push('is-hit');
        else classes.push('is-miss');
        if (state.stepIdx === idx + 1) classes.push('is-current');
        const btn = makeEl('button', classes.join(' '));
        btn.type = 'button';
        btn.append(
          makeEl('span', 'step-num', `#${s.step}`),
          makeEl('span', 'step-desc', describeZStep(s)),
        );
        btn.addEventListener('click', () => {
          stopPlayback();
          state.stepIdx = idx + 1;
          renderStepFrame();
        });
        return btn;
      });
      zStepListEl.replaceChildren(...(zRows.length ? zRows : [makeEl('div', 'empty-msg', 'No steps recorded.')]));
    }
  }

  function renderStepFrame() {
    if (!state.kmpTrace || !state.zTrace) return;

    const kmpSteps = state.kmpTrace.steps;
    const zSteps = state.zTrace.steps;
    const activeKmp = state.stepIdx > 0 && kmpSteps.length > 0
      ? kmpSteps[Math.min(state.stepIdx - 1, kmpSteps.length - 1)]
      : null;
    const activeZ = state.stepIdx > 0 && zSteps.length > 0
      ? zSteps[Math.min(state.stepIdx - 1, zSteps.length - 1)]
      : null;

    if (stepSlider) {
      stepSlider.max = String(state.maxStep);
      stepSlider.value = String(state.stepIdx);
      stepSlider.disabled = state.maxStep === 0;
    }
    if (stepIndicator) {
      stepIndicator.textContent = `Step ${state.stepIdx} / ${state.maxStep}`;
    }
    if (btnPrev) btnPrev.disabled = state.stepIdx <= 0;
    if (btnNext) btnNext.disabled = state.stepIdx >= state.maxStep;
    if (btnReset) btnReset.disabled = state.stepIdx === 0;
    if (btnPlay) btnPlay.disabled = state.maxStep === 0;

    renderTextStrip(state.text, state.pattern, state.kmpRes.matches, activeKmp);
    renderLpsTable(state.pattern, state.kmpRes.lps, activeKmp);
    renderZTableAndBoxes(state.text, state.pattern, state.zTrace, activeZ);
    renderStepPanels(state.kmpTrace, state.zTrace);
  }

  function runMatch() {
    stopPlayback();
    const text = textEl ? textEl.value : '';
    const pattern = patEl ? patEl.value : '';

    state.text = text;
    state.pattern = pattern;
    state.focusedMatch = null;
    state.kmpRes = matcher.searchKmp(text, pattern);
    state.zRes = matcher.searchZ(text, pattern);
    state.kmpTrace = matcher.traceKmp(text, pattern);
    state.zTrace = matcher.traceZ(text, pattern);
    state.maxStep = Math.max(state.kmpTrace.steps.length, state.zTrace.steps.length);
    state.stepIdx = 0;

    if (kmpEl) kmpEl.textContent = JSON.stringify(state.kmpRes.matches);
    if (zEl) zEl.textContent = JSON.stringify(state.zRes.matches);
    if (cmpEl) cmpEl.textContent = `${state.kmpRes.comparisons} / ${state.zRes.comparisons}`;
    if (cmpMetaEl) {
      const naiveCmp = computeNaiveUpperComparisons(text, pattern);
      cmpMetaEl.textContent = `LPS prep: ${state.kmpTrace.lpsComparisons} • Naive: ${naiveCmp}`;
    }

    if (matchCountEl) {
      const count = state.kmpRes.matches.length;
      matchCountEl.textContent = `${count} match${count === 1 ? '' : 'es'}`;
    }

    if (parityEl) {
      const parityOk = arraysEqual(state.kmpRes.matches, state.zRes.matches);
      parityEl.textContent = parityOk ? 'PARITY VERIFIED' : 'MISMATCH';
      parityEl.className = parityOk ? 'status-pill ok' : 'status-pill err';
    }

    if (truncationNoteEl) {
      const isTruncated = state.kmpTrace.truncatedSteps || state.zTrace.truncatedSteps;
      truncationNoteEl.textContent = isTruncated
        ? 'Showing the first 400 traced comparison steps; match indices and total comparison counts reflect the complete input.'
        : '';
      truncationNoteEl.hidden = !isTruncated;
    }

    renderMatchBadges(state.kmpRes.matches, text, pattern);
    renderStepFrame();
  }

  btnRun?.addEventListener('click', runMatch);
  textEl?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') runMatch();
  });
  patEl?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') runMatch();
  });

  document.querySelectorAll('[data-preset-text]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (textEl) textEl.value = btn.dataset.presetText ?? '';
      if (patEl) patEl.value = btn.dataset.presetPattern ?? '';
      runMatch();
    });
  });

  btnReset?.addEventListener('click', () => {
    stopPlayback();
    state.stepIdx = 0;
    renderStepFrame();
  });

  btnPrev?.addEventListener('click', () => {
    stopPlayback();
    state.stepIdx = Math.max(0, state.stepIdx - 1);
    renderStepFrame();
  });

  btnNext?.addEventListener('click', () => {
    stopPlayback();
    state.stepIdx = Math.min(state.maxStep, state.stepIdx + 1);
    renderStepFrame();
  });

  btnPlay?.addEventListener('click', () => {
    if (state.playTimer !== null) {
      stopPlayback();
      return;
    }
    if (state.stepIdx >= state.maxStep) {
      state.stepIdx = 0;
    }
    btnPlay.textContent = 'Pause';
    state.playTimer = window.setInterval(() => {
      if (state.stepIdx >= state.maxStep) {
        stopPlayback();
        return;
      }
      state.stepIdx += 1;
      renderStepFrame();
    }, 450);
  });

  stepSlider?.addEventListener('input', () => {
    stopPlayback();
    state.stepIdx = Number(stepSlider.value);
    renderStepFrame();
  });

  if (textEl && patEl) {
    runMatch();
  }
}

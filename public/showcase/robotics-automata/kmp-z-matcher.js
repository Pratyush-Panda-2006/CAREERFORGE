const Z_SENTINEL_SYMBOL = Symbol('z-sentinel');
const MAX_DEFAULT_TRACE_STEPS = 400;

function normalizeInput(value) {
  return value == null ? '' : String(value);
}

function pickSeparator(text, pattern) {
  if (!text.includes('\u0000') && !pattern.includes('\u0000')) {
    return '\u0000';
  }
  for (let code = 1; code <= 0xffff; code += 1) {
    const candidate = String.fromCharCode(code);
    if (!text.includes(candidate) && !pattern.includes(candidate)) {
      return candidate;
    }
  }
  return Z_SENTINEL_SYMBOL;
}

function formatChar(ch, separator = null) {
  if (ch === Z_SENTINEL_SYMBOL || (separator !== null && ch === separator)) {
    return '◇';
  }
  if (ch === '\u0000') return '\\0';
  if (ch === ' ') return '·';
  if (ch === '\t') return '→';
  if (ch === '\n') return '↵';
  return String(ch);
}

export class RoboticsAutomataLinearMatcher {
  #computeLpsInternal(pattern, recordSteps = false, maxSteps = MAX_DEFAULT_TRACE_STEPS) {
    const pat = normalizeInput(pattern);
    const m = pat.length;
    const lps = new Array(m).fill(0);
    const steps = [];
    let comparisons = 0;
    let len = 0;
    let i = 1;

    while (i < m) {
      comparisons += 1;
      const matched = pat[i] === pat[len];
      const prevLen = len;
      const prevI = i;
      let fallback = false;

      if (matched) {
        len += 1;
        lps[i] = len;
        i += 1;
      } else if (len !== 0) {
        len = lps[len - 1];
        fallback = true;
      } else {
        lps[i] = 0;
        i += 1;
      }

      if (recordSteps && steps.length < maxSteps) {
        steps.push({
          step: comparisons,
          phase: 'lps',
          i: prevI,
          len: prevLen,
          matched,
          fallback,
          nextLen: len,
          lpsValue: matched ? lps[prevI] : fallback ? null : 0,
        });
      }
    }

    return { lps, comparisons, steps };
  }

  computeLps(pattern) {
    return this.#computeLpsInternal(pattern, false).lps;
  }

  searchKmp(text, pattern, options = {}) {
    const haystack = normalizeInput(text);
    const needle = normalizeInput(pattern);
    const recordSteps = Boolean(options.recordSteps);
    const maxSteps = options.maxSteps ?? MAX_DEFAULT_TRACE_STEPS;

    if (!needle) {
      return {
        matches: [],
        lps: [],
        comparisons: 0,
        lpsComparisons: 0,
        totalComparisons: 0,
        steps: [],
      };
    }

    const { lps, comparisons: lpsComparisons } = this.#computeLpsInternal(needle, false);
    const matches = [];
    const steps = [];
    let comparisons = 0;
    let i = 0;
    let j = 0;

    while (i < haystack.length) {
      comparisons += 1;
      const textChar = haystack[i];
      const patternChar = needle[j];
      const matched = textChar === patternChar;
      const curI = i;
      const curJ = j;
      let fallback = false;
      let matchFoundAt = null;
      let action = '';

      if (matched) {
        i += 1;
        j += 1;
        if (j === needle.length) {
          matchFoundAt = i - j;
          matches.push(matchFoundAt);
          const nextJ = lps[j - 1];
          action = `Match '${formatChar(textChar)}' == '${formatChar(patternChar)}'; emit match @ ${matchFoundAt}, fallback j → LPS[${j - 1}] = ${nextJ}`;
          j = nextJ;
          fallback = true;
        } else {
          action = `Match '${formatChar(textChar)}' == '${formatChar(patternChar)}'; advance i → ${i}, j → ${j}`;
        }
      } else if (j !== 0) {
        const nextJ = lps[j - 1];
        action = `Mismatch '${formatChar(textChar)}' != '${formatChar(patternChar)}'; fallback j: ${j} → LPS[${j - 1}] = ${nextJ}`;
        j = nextJ;
        fallback = true;
      } else {
        i += 1;
        action = `Mismatch '${formatChar(textChar)}' != '${formatChar(patternChar)}' at j = 0; advance i → ${i}`;
      }

      if (recordSteps && steps.length < maxSteps) {
        steps.push({
          step: comparisons,
          phase: 'search',
          textIndex: curI,
          patternIndex: curJ,
          textChar,
          patternChar,
          matched,
          fallback,
          matchFoundAt,
          nextTextIndex: i,
          nextPatternIndex: j,
          action,
        });
      }
    }

    return {
      matches,
      lps,
      comparisons,
      lpsComparisons,
      totalComparisons: comparisons + lpsComparisons,
      steps,
    };
  }

  computeZArray(str, options = {}) {
    const seq = Array.isArray(str) ? str : normalizeInput(str);
    const n = seq.length;
    const z = new Array(n).fill(0);
    const boxes = [];
    const steps = [];
    const recordSteps = Boolean(options.recordSteps);
    const maxSteps = options.maxSteps ?? MAX_DEFAULT_TRACE_STEPS;
    const separator = options.separator ?? null;
    const offset = options.matchOffset ?? -1;
    const matchLen = options.matchLength ?? -1;

    let l = 0;
    let r = 0;
    let comparisons = 0;

    for (let i = 1; i < n; i += 1) {
      let reusedFromBox = false;
      let skippedByBox = false;
      let enteredWhile = false;
      let boxUpdated = false;
      const boxBefore = r >= i ? { l, r } : null;

      if (i <= r) {
        reusedFromBox = true;
        const mirror = z[i - l];
        const remaining = r - i + 1;
        if (mirror < remaining) {
          z[i] = mirror;
          skippedByBox = true;
        } else {
          z[i] = remaining;
        }
      }

      if (!skippedByBox) {
        while (i + z[i] < n) {
          enteredWhile = true;
          comparisons += 1;
          const leftIdx = z[i];
          const rightIdx = i + z[i];
          const leftChar = seq[leftIdx];
          const rightChar = seq[rightIdx];
          const matched = leftChar === rightChar;

          if (matched) {
            z[i] += 1;
          }

          if (recordSteps && steps.length < maxSteps) {
            const willUpdateBox = matched && i + z[i] - 1 > r;
            const previewL = willUpdateBox ? i : l;
            const previewR = willUpdateBox ? i + z[i] - 1 : r;
            const reachesEnd = matched && i + z[i] === n;
            const isFullMatch =
              offset >= 0 &&
              matchLen > 0 &&
              i >= offset &&
              z[i] === matchLen &&
              (!matched || reachesEnd);

            let action;
            if (matched) {
              action = `Match S[${leftIdx}]='${formatChar(leftChar, separator)}' == S[${rightIdx}]='${formatChar(rightChar, separator)}'; Z[${i}] = ${z[i]}`;
              if (isFullMatch) {
                action += ` (emit match @ ${i - offset})`;
              }
            } else {
              action = `Mismatch S[${leftIdx}]='${formatChar(leftChar, separator)}' != S[${rightIdx}]='${formatChar(rightChar, separator)}'; stop Z[${i}] = ${z[i]}`;
              if (isFullMatch) {
                action += ` (emit match @ ${i - offset})`;
              }
            }

            if (reusedFromBox) {
              action = `Z-box [${boxBefore.l}, ${boxBefore.r}] · ${action}`;
            }

            steps.push({
              step: steps.length + 1,
              i,
              prefixIndex: leftIdx,
              compareIndex: rightIdx,
              leftChar,
              rightChar,
              matched,
              reusedFromBox,
              skippedByBox: false,
              zValue: z[i],
              boxL: previewR >= previewL && (z[i] > 0 || r > 0) ? previewL : null,
              boxR: previewR >= previewL && (z[i] > 0 || r > 0) ? previewR : null,
              boxUpdated: willUpdateBox,
              matchFoundAt: isFullMatch ? i - offset : null,
              action,
            });
          }

          if (!matched) {
            break;
          }
        }
      }

      if (i + z[i] - 1 > r) {
        l = i;
        r = i + z[i] - 1;
        boxUpdated = true;
        boxes.push({ index: i, l, r, length: z[i] });
      }

      if (recordSteps && steps.length < maxSteps && (skippedByBox || !enteredWhile)) {
        const isFullMatch = offset >= 0 && matchLen > 0 && i >= offset && z[i] === matchLen;
        steps.push({
          step: steps.length + 1,
          i,
          prefixIndex: z[i],
          compareIndex: i + z[i],
          leftChar: null,
          rightChar: null,
          matched: null,
          reusedFromBox,
          skippedByBox,
          zValue: z[i],
          boxL: r > 0 ? l : null,
          boxR: r > 0 ? r : null,
          boxUpdated,
          matchFoundAt: isFullMatch ? i - offset : null,
          action: skippedByBox
            ? `Inside Z-box [${boxBefore.l}, ${boxBefore.r}]: Z[${i - boxBefore.l}]=${z[i - boxBefore.l]} < ${boxBefore.r - i + 1} → copy Z[${i}]=${z[i]} (0 comparisons)`
            : `Reached end of string at i=${i}; finalize Z[${i}]=${z[i]}${isFullMatch ? ` (emit match @ ${i - offset})` : ''}`,
        });
      }
    }

    return { z, comparisons, boxes, steps };
  }

  searchZ(text, pattern, options = {}) {
    const haystack = normalizeInput(text);
    const needle = normalizeInput(pattern);
    const recordSteps = Boolean(options.recordSteps);
    const maxSteps = options.maxSteps ?? MAX_DEFAULT_TRACE_STEPS;

    if (!needle) {
      return {
        matches: [],
        zArray: [],
        comparisons: 0,
        offset: 0,
        separator: null,
        combined: '',
        boxes: [],
        steps: [],
      };
    }

    const separator = pickSeparator(haystack, needle);
    const combined =
      typeof separator === 'symbol'
        ? [...needle, separator, ...haystack]
        : `${needle}${separator}${haystack}`;
    const offset = needle.length + 1;

    const { z, comparisons, boxes, steps } = this.computeZArray(combined, {
      recordSteps,
      maxSteps,
      separator,
      matchOffset: offset,
      matchLength: needle.length,
    });

    const matches = [];
    for (let i = offset; i < combined.length; i += 1) {
      if (z[i] === needle.length) {
        matches.push(i - offset);
      }
    }

    return {
      matches,
      zArray: z,
      comparisons,
      offset,
      separator,
      combined,
      boxes,
      steps,
    };
  }
}

function createEl(tag, className = '', text = '') {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== '') el.textContent = text;
  return el;
}

function buildBadges(container, items, variantClass, emptyText) {
  container.replaceChildren();
  if (!items.length) {
    container.appendChild(createEl('span', 'empty-note', emptyText));
    return;
  }
  for (const idx of items) {
    container.appendChild(createEl('span', `match-badge ${variantClass}`, `@${idx}`));
  }
}

function packBoxLanes(boxes, maxVisible = 32) {
  const selected = boxes.slice(0, maxVisible);
  const laneEnds = [];
  const placed = [];

  for (const box of selected) {
    let lane = laneEnds.findIndex((end) => box.l > end);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(box.r);
    } else {
      laneEnds[lane] = box.r;
    }
    placed.push({ ...box, lane });
  }

  return { placed, laneCount: Math.max(laneEnds.length, 1), truncated: boxes.length > maxVisible };
}

function initMatcherUI() {
  const textEl = document.getElementById('text-input');
  const patEl = document.getElementById('pattern-input');
  if (!textEl || !patEl) return;

  const matcher = new RoboticsAutomataLinearMatcher();

  const parityEl = document.getElementById('parity-status');
  const matchCountEl = document.getElementById('match-count');
  const matchBadgesEl = document.getElementById('match-badges');
  const kmpCmpEl = document.getElementById('kmp-cmp-count');
  const kmpCmpDetailEl = document.getElementById('kmp-cmp-detail');
  const zCmpEl = document.getElementById('z-cmp-count');
  const zCmpDetailEl = document.getElementById('z-cmp-detail');
  const naiveBoundEl = document.getElementById('naive-bound');
  const cmpCountsEl = document.getElementById('cmp-counts');
  const highlightedTextEl = document.getElementById('highlighted-text');
  const lpsTableEl = document.getElementById('lps-table');
  const lpsMetaEl = document.getElementById('lps-meta');
  const zTableEl = document.getElementById('z-table');
  const zBoxTrackEl = document.getElementById('z-box-track');
  const zMetaEl = document.getElementById('z-meta');
  const kmpMatchesEl = document.getElementById('kmp-matches');
  const zMatchesEl = document.getElementById('z-matches');
  const stepPrevBtn = document.getElementById('step-prev');
  const stepPlayBtn = document.getElementById('step-play');
  const stepNextBtn = document.getElementById('step-next');
  const stepResetBtn = document.getElementById('step-reset');
  const stepSpeedEl = document.getElementById('step-speed');
  const stepIndicatorEl = document.getElementById('step-indicator');
  const kmpStepViewEl = document.getElementById('kmp-step-view');
  const zStepViewEl = document.getElementById('z-step-view');
  const kmpStepActionEl = document.getElementById('kmp-step-action');
  const zStepActionEl = document.getElementById('z-step-action');
  const runBtn = document.getElementById('btn-run');

  const state = {
    text: '',
    pattern: '',
    kmp: null,
    zRes: null,
    maxSteps: 0,
    stepIdx: -1,
    timerId: null,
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

  function getActiveSteps() {
    if (state.stepIdx < 0 || !state.kmp || !state.zRes) {
      return { kmpStep: null, zStep: null };
    }
    const kmpStep = state.kmp.steps[Math.min(state.stepIdx, state.kmp.steps.length - 1)] || null;
    const zStep = state.zRes.steps[Math.min(state.stepIdx, state.zRes.steps.length - 1)] || null;
    return {
      kmpStep: state.kmp.steps[state.stepIdx] || (state.kmp.steps.length ? kmpStep : null),
      zStep: state.zRes.steps[state.stepIdx] || (state.zRes.steps.length ? zStep : null),
    };
  }

  function renderHighlightedText(kmpStep) {
    highlightedTextEl.replaceChildren();
    const { text, pattern, kmp } = state;
    if (!text.length) {
      highlightedTextEl.appendChild(createEl('span', 'empty-note', 'Enter text to inspect match positions.'));
      return;
    }

    const coverCount = new Array(text.length).fill(0);
    const matchStarts = new Set(kmp.matches);
    for (const start of kmp.matches) {
      for (let k = 0; k < pattern.length && start + k < text.length; k += 1) {
        coverCount[start + k] += 1;
      }
    }

    for (let i = 0; i < text.length; i += 1) {
      const cell = createEl('div', 'char-cell');
      if (coverCount[i] > 0) cell.classList.add('in-match');
      if (coverCount[i] > 1) cell.classList.add('is-overlap');
      if (matchStarts.has(i)) cell.classList.add('match-start');
      if (kmpStep && kmpStep.textIndex === i) cell.classList.add('is-cursor');

      cell.appendChild(createEl('span', 'cell-index', String(i)));
      cell.appendChild(createEl('span', 'cell-char', formatChar(text[i])));
      cell.appendChild(
        createEl('span', 'cell-sub', matchStarts.has(i) ? 'HIT' : coverCount[i] > 1 ? '×' + coverCount[i] : '')
      );
      highlightedTextEl.appendChild(cell);
    }
  }

  function renderLpsTable(kmpStep) {
    lpsTableEl.replaceChildren();
    const { pattern, kmp } = state;
    if (!pattern.length) {
      lpsTableEl.appendChild(createEl('span', 'empty-note', 'Empty pattern — LPS table is [].'));
      lpsMetaEl.textContent = '0 cells · 0 prep comparisons';
      return;
    }

    const fallbackTarget = kmpStep && kmpStep.fallback
      ? kmpStep.matchFoundAt !== null
        ? pattern.length - 1
        : kmpStep.patternIndex - 1
      : -1;

    for (let i = 0; i < pattern.length; i += 1) {
      const cell = createEl('div', 'cell-card');
      if (kmpStep && kmpStep.patternIndex === i) cell.classList.add('is-active');
      if (fallbackTarget === i) cell.classList.add('is-fallback');

      cell.appendChild(createEl('span', 'cell-index', String(i)));
      cell.appendChild(createEl('span', 'cell-char', formatChar(pattern[i])));
      cell.appendChild(createEl('span', 'cell-value', String(kmp.lps[i])));
      lpsTableEl.appendChild(cell);
    }

    lpsMetaEl.textContent = `m = ${pattern.length} · ${kmp.lpsComparisons} prep cmp`;
  }

  function renderZTableAndBoxes(zStep) {
    zTableEl.replaceChildren();
    zBoxTrackEl.replaceChildren();
    const { pattern, zRes } = state;
    const seq = zRes.combined;
    const seqLen = seq.length;

    if (!pattern.length) {
      zTableEl.appendChild(createEl('span', 'empty-note', 'Empty pattern — Z-array is [].'));
      zBoxTrackEl.style.height = '0px';
      zMetaEl.textContent = '0 cells · 0 Z-boxes';
      return;
    }

    const sepIdx = pattern.length;
    const activeL = zStep && zStep.boxL !== null ? zStep.boxL : -1;
    const activeR = zStep && zStep.boxR !== null ? zStep.boxR : -1;
    const stride = 54;

    for (let i = 0; i < seqLen; i += 1) {
      const ch = seq[i];
      const val = zRes.zArray[i];
      const cell = createEl('div', 'cell-card');
      if (i === sepIdx) cell.classList.add('is-separator');
      if (i >= zRes.offset && val === pattern.length) cell.classList.add('is-match-end');
      if (activeL >= 0 && i >= activeL && i <= activeR) cell.classList.add('is-in-zbox');
      if (
        zStep &&
        (zStep.i === i || (!zStep.skippedByBox && zStep.matched !== null && zStep.compareIndex === i))
      ) {
        cell.classList.add('is-active');
      }

      cell.appendChild(createEl('span', 'cell-index', String(i)));
      cell.appendChild(createEl('span', 'cell-char', i === sepIdx ? '◇' : formatChar(ch, zRes.separator)));
      cell.appendChild(createEl('span', 'cell-value', String(val)));
      zTableEl.appendChild(cell);
    }

    const trackWidth = Math.max(seqLen * stride - 6, 0);
    zBoxTrackEl.style.width = `${trackWidth}px`;

    const { placed, laneCount, truncated } = packBoxLanes(zRes.boxes);
    const laneHeight = 24;
    zBoxTrackEl.style.height = zRes.boxes.length ? `${laneCount * laneHeight + 4}px` : '24px';

    if (!placed.length) {
      zBoxTrackEl.appendChild(createEl('span', 'empty-note', 'No Z-box extensions recorded.'));
    } else {
      for (const box of placed) {
        const isCurrent = zStep && zStep.boxL === box.l && zStep.boxR === box.r;
        const bracket = createEl('div', `z-box-bracket${isCurrent ? ' is-active' : ''}`);
        bracket.style.left = `${box.l * stride}px`;
        bracket.style.width = `${(box.r - box.l + 1) * stride - 6}px`;
        bracket.style.top = `${box.lane * laneHeight}px`;
        bracket.title = `Z-box [${box.l}, ${box.r}] · length ${box.length}`;
        bracket.appendChild(createEl('span', 'z-box-bracket-label', `[${box.l},${box.r}]`));
        zBoxTrackEl.appendChild(bracket);
      }
      if (truncated) {
        zMetaEl.textContent = `|P◇T| = ${seqLen} · ${zRes.boxes.length} Z-boxes (showing 32)`;
        return;
      }
    }

    zMetaEl.textContent = `|P◇T| = ${seqLen} · ${zRes.boxes.length} Z-boxes · offset ${zRes.offset}`;
  }

  function renderStepCard(container, actionEl, mode, step, totalSteps) {
    container.replaceChildren();
    if (!step) {
      const msg = totalSteps === 0
        ? 'No comparison steps for the current input.'
        : state.stepIdx >= totalSteps
          ? `Completed all ${totalSteps} recorded step(s).`
          : 'Press Next or Play to step through comparisons side-by-side.';
      container.appendChild(createEl('div', 'step-idle', msg));
      actionEl.textContent = msg;
      return;
    }

    const head = createEl('div', 'step-meta-row');
    head.appendChild(createEl('span', 'step-pill', `Step ${step.step} / ${totalSteps}`));
    if (mode === 'kmp') {
      head.appendChild(createEl('span', 'step-pill is-muted', `i = ${step.textIndex} · j = ${step.patternIndex}`));
      if (step.matchFoundAt !== null) {
        head.appendChild(createEl('span', 'match-badge is-kmp', `Match @${step.matchFoundAt}`));
      } else if (step.fallback) {
        head.appendChild(createEl('span', 'step-pill is-warn', 'LPS Fallback'));
      }
    } else {
      head.appendChild(createEl('span', 'step-pill is-muted', `i = ${step.i} · Z[i] = ${step.zValue}`));
      if (step.matchFoundAt !== null) {
        head.appendChild(createEl('span', 'match-badge is-z', `Match @${step.matchFoundAt}`));
      } else if (step.skippedByBox) {
        head.appendChild(createEl('span', 'step-pill is-good', 'Z-Box Skip (0 cmp)'));
      } else if (step.boxUpdated) {
        head.appendChild(createEl('span', 'step-pill is-warn', `Box [${step.boxL},${step.boxR}]`));
      }
    }
    container.appendChild(head);

    const expr = createEl('div', 'cmp-expression');
    if (mode === 'kmp') {
      const left = createEl('span', `cmp-token${step.matched ? ' is-eq' : ' is-neq'}`, `T[${step.textIndex}]='${formatChar(step.textChar)}'`);
      const op = createEl('span', 'cmp-op', step.matched ? '==' : '!=');
      const right = createEl('span', `cmp-token${step.matched ? ' is-eq' : ' is-neq'}`, `P[${step.patternIndex}]='${formatChar(step.patternChar)}'`);
      expr.append(left, op, right);
    } else if (step.skippedByBox || step.matched === null) {
      const token = createEl('span', 'cmp-token is-box', step.skippedByBox ? `Z[${step.i}] ← mirror (${step.zValue})` : `EOF · Z[${step.i}] = ${step.zValue}`);
      expr.appendChild(token);
    } else {
      const sep = state.zRes.separator;
      const left = createEl('span', `cmp-token${step.matched ? ' is-eq' : ' is-neq'}`, `S[${step.prefixIndex}]='${formatChar(step.leftChar, sep)}'`);
      const op = createEl('span', 'cmp-op', step.matched ? '==' : '!=');
      const right = createEl('span', `cmp-token${step.matched ? ' is-eq' : ' is-neq'}`, `S[${step.compareIndex}]='${formatChar(step.rightChar, sep)}'`);
      expr.append(left, op, right);
    }
    container.appendChild(expr);

    actionEl.textContent = step.action;
  }

  function renderStepState() {
    const { kmpStep, zStep } = getActiveSteps();
    const kmpTotal = state.kmp.steps.length;
    const zTotal = state.zRes.steps.length;
    const displayStep = state.stepIdx < 0 ? 0 : state.stepIdx + 1;

    stepIndicatorEl.textContent = `Step ${displayStep} / ${state.maxSteps}`;
    stepPrevBtn.disabled = state.stepIdx <= -1;
    stepNextBtn.disabled = state.maxSteps === 0 || state.stepIdx >= state.maxSteps - 1;
    stepPlayBtn.disabled = state.maxSteps === 0;
    stepResetBtn.disabled = state.maxSteps === 0 || state.stepIdx <= 0;

    renderHighlightedText(kmpStep);
    renderLpsTable(kmpStep);
    renderZTableAndBoxes(zStep);
    renderStepCard(kmpStepViewEl, kmpStepActionEl, 'kmp', state.kmp.steps[state.stepIdx] || null, kmpTotal);
    renderStepCard(zStepViewEl, zStepActionEl, 'z', state.zRes.steps[state.stepIdx] || null, zTotal);
  }

  function runMatcher() {
    stopPlayback();
    state.text = textEl.value;
    state.pattern = patEl.value;
    state.kmp = matcher.searchKmp(state.text, state.pattern, { recordSteps: true });
    state.zRes = matcher.searchZ(state.text, state.pattern, { recordSteps: true });
    state.maxSteps = Math.max(state.kmp.steps.length, state.zRes.steps.length);
    state.stepIdx = state.maxSteps > 0 ? 0 : -1;

    const parityOk =
      state.kmp.matches.length === state.zRes.matches.length &&
      state.kmp.matches.every((val, idx) => val === state.zRes.matches[idx]);

    parityEl.textContent = parityOk ? 'PARITY VERIFIED' : 'MISMATCH';
    parityEl.className = `status-badge ${parityOk ? 'is-pass' : 'is-fail'}`;

    matchCountEl.textContent = String(state.kmp.matches.length);
    buildBadges(matchBadgesEl, state.kmp.matches, 'is-overlap', 'No matches');
    buildBadges(kmpMatchesEl, state.kmp.matches, 'is-kmp', '[] (no matches)');
    buildBadges(zMatchesEl, state.zRes.matches, 'is-z', '[] (no matches)');

    kmpCmpEl.textContent = String(state.kmp.comparisons);
    kmpCmpDetailEl.textContent = `search · +${state.kmp.lpsComparisons} LPS (${state.kmp.totalComparisons} total)`;

    zCmpEl.textContent = String(state.zRes.comparisons);
    zCmpDetailEl.textContent = `total across P◇T (${state.zRes.boxes.length} Z-box updates)`;

    const naiveMax = state.text.length * state.pattern.length;
    naiveBoundEl.textContent = String(naiveMax);
    cmpCountsEl.textContent = `KMP ${state.kmp.comparisons} (+${state.kmp.lpsComparisons} prep) vs Z ${state.zRes.comparisons}`;

    renderStepState();
  }

  function advanceStep(delta) {
    if (state.maxSteps === 0) return;
    const next = Math.max(-1, Math.min(state.maxSteps - 1, state.stepIdx + delta));
    state.stepIdx = next;
    renderStepState();
    if (state.stepIdx >= state.maxSteps - 1) {
      stopPlayback();
    }
  }

  function togglePlayback() {
    if (state.timerId !== null) {
      stopPlayback();
      return;
    }
    if (state.maxSteps === 0) return;
    if (state.stepIdx >= state.maxSteps - 1) {
      state.stepIdx = -1;
    }
    const intervalMs = Number(stepSpeedEl.value) || 480;
    stepPlayBtn.textContent = 'Pause';
    stepPlayBtn.setAttribute('aria-pressed', 'true');
    state.timerId = window.setInterval(() => {
      if (state.stepIdx >= state.maxSteps - 1) {
        stopPlayback();
        return;
      }
      advanceStep(1);
    }, intervalMs);
  }

  runBtn?.addEventListener('click', runMatcher);
  textEl.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') runMatcher();
  });
  patEl.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') runMatcher();
  });

  stepPrevBtn?.addEventListener('click', () => {
    stopPlayback();
    advanceStep(-1);
  });
  stepNextBtn?.addEventListener('click', () => {
    stopPlayback();
    advanceStep(1);
  });
  stepResetBtn?.addEventListener('click', () => {
    stopPlayback();
    state.stepIdx = state.maxSteps > 0 ? 0 : -1;
    renderStepState();
  });
  stepPlayBtn?.addEventListener('click', togglePlayback);
  stepSpeedEl?.addEventListener('change', () => {
    if (state.timerId !== null) {
      stopPlayback();
      togglePlayback();
    }
  });

  document.querySelectorAll('.preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      textEl.value = btn.dataset.text ?? '';
      patEl.value = btn.dataset.pattern ?? '';
      runMatcher();
    });
  });

  runMatcher();
}

if (typeof document !== 'undefined') {
  initMatcherUI();
}

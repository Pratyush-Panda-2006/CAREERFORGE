const Z_SENTINEL_SYMBOL = Symbol('z-sentinel');
const MAX_DEFAULT_TRACE_STEPS = 400;
const CELL_STRIDE_PX = 54;
const MAX_VISIBLE_Z_BOXES = 32;

function pickSeparator(text, pattern) {
  if (!text.includes('\u0000') && !pattern.includes('\u0000')) {
    return '\u0000';
  }
  for (let code = 1; code <= 0xffff; code += 1) {
    if (code >= 0xd800 && code <= 0xdfff) continue;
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

export class AutomotiveHypercarLinearMatcher {
  #computeLpsInternal(pattern) {
    const m = pattern.length;
    const lps = new Array(m).fill(0);
    let comparisons = 0;
    let len = 0;
    let i = 1;

    while (i < m) {
      comparisons += 1;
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

    return { lps, comparisons };
  }

  #computeZInternal(seq, options = {}) {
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
    let stepsTruncated = false;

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

          if (recordSteps) {
            if (steps.length < maxSteps) {
              const willUpdateBox = matched && z[i] > 0 && i + z[i] - 1 > r;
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
              } else {
                action = `Mismatch S[${leftIdx}]='${formatChar(leftChar, separator)}' != S[${rightIdx}]='${formatChar(rightChar, separator)}'; stop Z[${i}] = ${z[i]}`;
              }

              if (isFullMatch) {
                action += ` (emit match @ ${i - offset})`;
              }

              if (reusedFromBox && boxBefore !== null) {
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
                boxL: previewR >= previewL && previewR > 0 ? previewL : null,
                boxR: previewR >= previewL && previewR > 0 ? previewR : null,
                boxUpdated: willUpdateBox,
                matchFoundAt: isFullMatch ? i - offset : null,
                action,
              });
            } else {
              stepsTruncated = true;
            }
          }

          if (!matched) {
            break;
          }
        }
      }

      if (z[i] > 0 && i + z[i] - 1 > r) {
        l = i;
        r = i + z[i] - 1;
        boxUpdated = true;
        boxes.push({ index: i, l, r, length: z[i] });
      }

      if (recordSteps && (skippedByBox || !enteredWhile)) {
        if (steps.length < maxSteps) {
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
            action: skippedByBox && boxBefore !== null
              ? `Inside Z-box [${boxBefore.l}, ${boxBefore.r}]: Z[${i - boxBefore.l}]=${z[i - boxBefore.l]} < ${boxBefore.r - i + 1} → copy Z[${i}]=${z[i]} (0 cmp)`
              : `Reached end of string at i=${i}; finalize Z[${i}]=${z[i]}${isFullMatch ? ` (emit match @ ${i - offset})` : ''}`,
          });
        } else {
          stepsTruncated = true;
        }
      }
    }

    return { z, comparisons, boxes, steps, stepsTruncated };
  }

  computeLps(pattern) {
    if (typeof pattern !== 'string' || pattern.length === 0) {
      return [];
    }
    return this.#computeLpsInternal(pattern).lps;
  }

  searchKmp(text, pattern, options = {}) {
    if (typeof text !== 'string' || typeof pattern !== 'string' || pattern.length === 0) {
      return {
        matches: [],
        lps: [],
        comparisons: 0,
        lpsComparisons: 0,
        totalComparisons: 0,
        steps: [],
        stepsTruncated: false,
      };
    }

    const recordSteps = Boolean(options.recordSteps);
    const maxSteps = options.maxSteps ?? MAX_DEFAULT_TRACE_STEPS;
    const { lps, comparisons: lpsComparisons } = this.#computeLpsInternal(pattern);
    const matches = [];
    const steps = [];
    let comparisons = 0;
    let stepsTruncated = false;
    let i = 0;
    let j = 0;

    while (i < text.length) {
      comparisons += 1;
      const textChar = text[i];
      const patternChar = pattern[j];
      const matched = textChar === patternChar;
      const curI = i;
      const curJ = j;
      let fallback = false;
      let matchFoundAt = null;
      let action = '';

      if (matched) {
        i += 1;
        j += 1;
        if (j === pattern.length) {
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

      if (recordSteps) {
        if (steps.length < maxSteps) {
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
        } else {
          stepsTruncated = true;
        }
      }
    }

    return {
      matches,
      lps,
      comparisons,
      lpsComparisons,
      totalComparisons: comparisons + lpsComparisons,
      steps,
      stepsTruncated,
    };
  }

  computeZArray(str, options = {}) {
    if (typeof str !== 'string' || str.length === 0) {
      return { z: [], comparisons: 0, boxes: [], steps: [], stepsTruncated: false };
    }
    return this.#computeZInternal(str, options);
  }

  searchZ(text, pattern, options = {}) {
    if (typeof text !== 'string' || typeof pattern !== 'string' || pattern.length === 0) {
      return {
        matches: [],
        zArray: [],
        comparisons: 0,
        offset: 0,
        separator: null,
        combined: '',
        boxes: [],
        steps: [],
        stepsTruncated: false,
      };
    }

    const recordSteps = Boolean(options.recordSteps);
    const maxSteps = options.maxSteps ?? MAX_DEFAULT_TRACE_STEPS;
    const separator = pickSeparator(text, pattern);
    const combined =
      typeof separator === 'symbol'
        ? [...pattern, separator, ...text]
        : `${pattern}${separator}${text}`;
    const offset = pattern.length + 1;

    const { z, comparisons, boxes, steps, stepsTruncated } = this.#computeZInternal(combined, {
      recordSteps,
      maxSteps,
      separator,
      matchOffset: offset,
      matchLength: pattern.length,
    });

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
      offset,
      separator,
      combined,
      boxes,
      steps,
      stepsTruncated,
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

function packBoxLanes(boxes, maxVisible = MAX_VISIBLE_Z_BOXES) {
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

  return {
    placed,
    laneCount: Math.max(laneEnds.length, 1),
    truncated: boxes.length > maxVisible,
  };
}

function initMatcherUI() {
  const textEl = document.getElementById('text-input');
  const patEl = document.getElementById('pattern-input');
  if (!textEl || !patEl) return;

  const matcher = new AutomotiveHypercarLinearMatcher();

  const parityEl = document.getElementById('parity-status');
  const matchCountEl = document.getElementById('match-count');
  const matchBadgesEl = document.getElementById('match-badges');
  const kmpCmpEl = document.getElementById('kmp-cmp-count');
  const kmpCmpDetailEl = document.getElementById('kmp-cmp-detail');
  const zCmpEl = document.getElementById('z-cmp-count');
  const zCmpDetailEl = document.getElementById('z-cmp-detail');
  const naiveBoundEl = document.getElementById('naive-bound');
  const cmpCountsEl = document.getElementById('cmp-counts');
  const barKmpEl = document.getElementById('bar-kmp');
  const barZEl = document.getElementById('bar-z');
  const barNaiveEl = document.getElementById('bar-naive');
  const barKmpLabelEl = document.getElementById('bar-kmp-label');
  const barZLabelEl = document.getElementById('bar-z-label');
  const barNaiveLabelEl = document.getElementById('bar-naive-label');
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
  const stepScrubberEl = document.getElementById('step-scrubber');
  const stepIndicatorEl = document.getElementById('step-indicator');
  const traceNoticeEl = document.getElementById('trace-notice');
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
      globalThis.clearInterval(state.timerId);
      state.timerId = null;
    }
    if (stepPlayBtn) {
      stepPlayBtn.textContent = 'Play';
      stepPlayBtn.setAttribute('aria-pressed', 'false');
    }
  }

  function updateComparisonBars(kmpTotal, zCmp, naiveMax) {
    const scaleMax = Math.max(kmpTotal, zCmp, naiveMax, 1);
    barKmpEl.style.width = `${Math.round((kmpTotal / scaleMax) * 100)}%`;
    barZEl.style.width = `${Math.round((zCmp / scaleMax) * 100)}%`;
    barNaiveEl.style.width = `${Math.round((naiveMax / scaleMax) * 100)}%`;
    barKmpLabelEl.textContent = String(kmpTotal);
    barZLabelEl.textContent = String(zCmp);
    barNaiveLabelEl.textContent = String(naiveMax);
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
        createEl('span', 'cell-sub', matchStarts.has(i) ? 'HIT' : coverCount[i] > 1 ? `×${coverCount[i]}` : ''),
      );
      highlightedTextEl.appendChild(cell);
    }
  }

  function renderLpsTable(kmpStep) {
    lpsTableEl.replaceChildren();
    const { pattern, kmp } = state;
    if (!pattern.length) {
      lpsTableEl.appendChild(createEl('span', 'empty-note', 'Empty pattern — LPS table is [].'));
      lpsMetaEl.textContent = '0 cells · 0 prep cmp';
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

    const trackWidth = Math.max(seqLen * CELL_STRIDE_PX - 6, 0);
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
        bracket.style.left = `${box.l * CELL_STRIDE_PX}px`;
        bracket.style.width = `${(box.r - box.l + 1) * CELL_STRIDE_PX - 6}px`;
        bracket.style.top = `${box.lane * laneHeight}px`;
        bracket.title = `Z-box [${box.l}, ${box.r}] · length ${box.length}`;
        bracket.appendChild(createEl('span', 'z-box-bracket-label', `[${box.l},${box.r}]`));
        zBoxTrackEl.appendChild(bracket);
      }
      if (truncated) {
        zMetaEl.textContent = `|P◇T| = ${seqLen} · ${zRes.boxes.length} Z-boxes (showing ${MAX_VISIBLE_Z_BOXES})`;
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
          ? `Finished in ${totalSteps} recorded step(s).`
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
      const token = createEl(
        'span',
        'cmp-token is-box',
        step.skippedByBox ? `Z[${step.i}] ← mirror (${step.zValue})` : `EOF · Z[${step.i}] = ${step.zValue}`,
      );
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
    const kmpStep = state.stepIdx >= 0 ? state.kmp.steps[state.stepIdx] || null : null;
    const zStep = state.stepIdx >= 0 ? state.zRes.steps[state.stepIdx] || null : null;
    const kmpTotal = state.kmp.steps.length;
    const zTotal = state.zRes.steps.length;
    const displayStep = state.stepIdx < 0 ? 0 : state.stepIdx + 1;

    stepIndicatorEl.textContent = `Step ${displayStep} / ${state.maxSteps}`;
    stepScrubberEl.max = String(state.maxSteps);
    stepScrubberEl.value = String(displayStep);
    stepScrubberEl.disabled = state.maxSteps === 0;
    stepPrevBtn.disabled = state.stepIdx <= -1;
    stepNextBtn.disabled = state.maxSteps === 0 || state.stepIdx >= state.maxSteps - 1;
    stepPlayBtn.disabled = state.maxSteps === 0;
    stepResetBtn.disabled = state.maxSteps === 0 || state.stepIdx <= 0;

    renderHighlightedText(kmpStep);
    renderLpsTable(kmpStep);
    renderZTableAndBoxes(zStep);
    renderStepCard(kmpStepViewEl, kmpStepActionEl, 'kmp', kmpStep, kmpTotal);
    renderStepCard(zStepViewEl, zStepActionEl, 'z', zStep, zTotal);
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

    updateComparisonBars(state.kmp.totalComparisons, state.zRes.comparisons, naiveMax);

    if (state.kmp.stepsTruncated || state.zRes.stepsTruncated) {
      traceNoticeEl.hidden = false;
      traceNoticeEl.textContent = `Trace capped at ${MAX_DEFAULT_TRACE_STEPS} steps for display. Exact match indices and comparison totals remain unaffected.`;
    } else {
      traceNoticeEl.hidden = true;
      traceNoticeEl.textContent = '';
    }

    renderStepState();
  }

  function advanceStep(delta) {
    if (state.maxSteps === 0) return;
    state.stepIdx = Math.max(-1, Math.min(state.maxSteps - 1, state.stepIdx + delta));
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
    state.timerId = globalThis.setInterval(() => {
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
  stepScrubberEl?.addEventListener('input', () => {
    stopPlayback();
    const raw = Number(stepScrubberEl.value);
    state.stepIdx = raw <= 0 ? -1 : Math.min(state.maxSteps - 1, raw - 1);
    renderStepState();
  });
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

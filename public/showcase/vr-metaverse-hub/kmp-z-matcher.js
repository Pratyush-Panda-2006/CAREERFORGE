const SENTINEL_FALLBACK = Symbol('z-sentinel');
const DEFAULT_SENTINEL = '\u0000';
const MAX_TRACE_STEPS = 240;
const MAX_RENDER_CELLS = 140;

const formatToken = (token) => {
  if (typeof token === 'symbol' || token === DEFAULT_SENTINEL) return '$';
  if (token === ' ') return '·';
  if (token === '\n') return '↵';
  if (token === '\t') return '⇥';
  return String(token);
};

export class VrMetaverseHubLinearMatcher {
  #buildLps(pattern, recordSteps = false) {
    const m = pattern.length;
    const lps = new Array(m).fill(0);
    const steps = [];
    let comparisons = 0;
    let stepsTruncated = false;
    let len = 0;
    let i = 1;

    while (i < m) {
      comparisons += 1;
      const compareIndex = len;
      const charA = pattern[i];
      const charB = pattern[compareIndex];
      const matched = charA === charB;

      if (matched) {
        len += 1;
        lps[i] = len;
        if (recordSteps) {
          if (steps.length < MAX_TRACE_STEPS) {
            steps.push({
              step: steps.length + 1,
              phase: 'lps',
              textIndex: -1,
              patternIndex: i,
              compareIndex,
              charA,
              charB,
              matched: true,
              lpsValue: len,
              matchAt: -1,
              comparisons,
              action: `LPS P[${i}]('${formatToken(charA)}') == P[${compareIndex}]('${formatToken(charB)}') -> lps[${i}] = ${len}`,
            });
          } else {
            stepsTruncated = true;
          }
        }
        i += 1;
      } else if (len !== 0) {
        const nextLen = lps[len - 1];
        if (recordSteps) {
          if (steps.length < MAX_TRACE_STEPS) {
            steps.push({
              step: steps.length + 1,
              phase: 'lps',
              textIndex: -1,
              patternIndex: i,
              compareIndex,
              charA,
              charB,
              matched: false,
              lpsValue: nextLen,
              matchAt: -1,
              comparisons,
              action: `LPS P[${i}]('${formatToken(charA)}') != P[${compareIndex}]('${formatToken(charB)}') -> len = lps[${len - 1}] = ${nextLen}`,
            });
          } else {
            stepsTruncated = true;
          }
        }
        len = nextLen;
      } else {
        lps[i] = 0;
        if (recordSteps) {
          if (steps.length < MAX_TRACE_STEPS) {
            steps.push({
              step: steps.length + 1,
              phase: 'lps',
              textIndex: -1,
              patternIndex: i,
              compareIndex,
              charA,
              charB,
              matched: false,
              lpsValue: 0,
              matchAt: -1,
              comparisons,
              action: `LPS P[${i}]('${formatToken(charA)}') != P[0]('${formatToken(charB)}') -> lps[${i}] = 0`,
            });
          } else {
            stepsTruncated = true;
          }
        }
        i += 1;
      }
    }

    return { lps, comparisons, steps, stepsTruncated };
  }

  #buildZ(seq, recordSteps = false, patternLen = 0) {
    const n = seq.length;
    const z = new Array(n).fill(0);
    const boxes = [];
    const steps = [];
    let comparisons = 0;
    let stepsTruncated = false;
    let l = 0;
    let r = 0;

    for (let i = 1; i < n; i += 1) {
      let reusedFrom = -1;
      if (i <= r) {
        const mirror = i - l;
        z[i] = Math.min(r - i + 1, z[mirror]);
        reusedFrom = mirror;

        if (recordSteps && z[i] > 0) {
          if (steps.length < MAX_TRACE_STEPS) {
            steps.push({
              step: steps.length + 1,
              phase: 'reuse',
              i,
              leftIdx: null,
              rightIdx: null,
              charA: null,
              charB: null,
              matched: null,
              reusedFrom: mirror,
              l,
              r,
              zValue: z[i],
              matchAt: -1,
              comparisons,
              action: `Z-box [${l}, ${r}] reuse: z[${i}] = min(${r - i + 1}, z[${mirror}]) = ${z[i]}`,
            });
          } else {
            stepsTruncated = true;
          }
        }
      }

      while (i + z[i] < n) {
        const leftIdx = z[i];
        const rightIdx = i + z[i];
        const charA = seq[leftIdx];
        const charB = seq[rightIdx];
        comparisons += 1;
        const matched = charA === charB;

        if (matched) {
          z[i] += 1;
        }

        if (recordSteps) {
          if (steps.length < MAX_TRACE_STEPS) {
            steps.push({
              step: steps.length + 1,
              phase: 'compare',
              i,
              leftIdx,
              rightIdx,
              charA,
              charB,
              matched,
              reusedFrom,
              l,
              r,
              zValue: z[i],
              matchAt: -1,
              comparisons,
              action: matched
                ? `S[${leftIdx}]('${formatToken(charA)}') == S[${rightIdx}]('${formatToken(charB)}') -> z[${i}] = ${z[i]}`
                : `S[${leftIdx}]('${formatToken(charA)}') != S[${rightIdx}]('${formatToken(charB)}') -> z[${i}] = ${z[i]}`,
            });
          } else {
            stepsTruncated = true;
          }
        }

        if (!matched) {
          break;
        }
      }

      if (patternLen > 0 && i > patternLen && z[i] === patternLen && recordSteps) {
        const matchAt = i - patternLen - 1;
        if (!stepsTruncated && steps.length > 0 && steps[steps.length - 1].i === i) {
          steps[steps.length - 1].matchAt = matchAt;
          steps[steps.length - 1].action += ` [MATCH @${matchAt}]`;
        } else if (steps.length < MAX_TRACE_STEPS) {
          steps.push({
            step: steps.length + 1,
            phase: 'match',
            i,
            leftIdx: null,
            rightIdx: null,
            charA: null,
            charB: null,
            matched: true,
            reusedFrom,
            l,
            r,
            zValue: z[i],
            matchAt,
            comparisons,
            action: `Z[${i}] == ${patternLen} [MATCH @${matchAt}]`,
          });
        } else {
          stepsTruncated = true;
        }
      }

      if (i + z[i] - 1 > r) {
        l = i;
        r = i + z[i] - 1;
        boxes.push({ l, r, length: z[i], expandedAt: i });
      }
    }

    return { z, boxes, comparisons, steps, stepsTruncated };
  }

  #buildCombinedSequence(text, pattern) {
    const useSafeTokenArray = pattern.includes(DEFAULT_SENTINEL) || text.includes(DEFAULT_SENTINEL);
    if (useSafeTokenArray) {
      return pattern.split('').concat([SENTINEL_FALLBACK], text.split(''));
    }
    return `${pattern}${DEFAULT_SENTINEL}${text}`;
  }

  #runKmp(text, pattern, recordSteps = false) {
    const src = String(text ?? '');
    const pat = String(pattern ?? '');
    if (!pat.length) {
      return {
        matches: [],
        lps: [],
        comparisons: 0,
        lpsComparisons: 0,
        scanComparisons: 0,
        steps: [],
        stepsTruncated: false,
      };
    }

    const lpsRun = this.#buildLps(pat, recordSteps);
    const lps = lpsRun.lps;
    const steps = lpsRun.steps;
    let stepsTruncated = lpsRun.stepsTruncated;
    let scanComparisons = 0;
    const matches = [];
    let i = 0;
    let j = 0;

    while (i < src.length) {
      scanComparisons += 1;
      const totalComparisons = lpsRun.comparisons + scanComparisons;
      const textChar = src[i];
      const patChar = pat[j];
      const matched = textChar === patChar;

      if (matched) {
        let matchAt = -1;
        const nextI = i + 1;
        const nextJ = j + 1;
        if (nextJ === pat.length) {
          matchAt = nextI - nextJ;
          matches.push(matchAt);
        }

        if (recordSteps) {
          if (steps.length < MAX_TRACE_STEPS) {
            steps.push({
              step: steps.length + 1,
              phase: 'scan',
              textIndex: i,
              patternIndex: j,
              charA: textChar,
              charB: patChar,
              matched: true,
              lpsValue: matchAt >= 0 ? lps[nextJ - 1] : null,
              matchAt,
              comparisons: totalComparisons,
              action: matchAt >= 0
                ? `T[${i}]('${formatToken(textChar)}') == P[${j}]('${formatToken(patChar)}') [MATCH @${matchAt}] -> j = lps[${nextJ - 1}] = ${lps[nextJ - 1]}`
                : `T[${i}]('${formatToken(textChar)}') == P[${j}]('${formatToken(patChar)}') -> i=${nextI}, j=${nextJ}`,
            });
          } else {
            stepsTruncated = true;
          }
        }

        i = nextI;
        j = matchAt >= 0 ? lps[nextJ - 1] : nextJ;
      } else if (j !== 0) {
        const nextJ = lps[j - 1];
        if (recordSteps) {
          if (steps.length < MAX_TRACE_STEPS) {
            steps.push({
              step: steps.length + 1,
              phase: 'scan',
              textIndex: i,
              patternIndex: j,
              charA: textChar,
              charB: patChar,
              matched: false,
              lpsValue: nextJ,
              matchAt: -1,
              comparisons: totalComparisons,
              action: `T[${i}]('${formatToken(textChar)}') != P[${j}]('${formatToken(patChar)}') -> shift j = lps[${j - 1}] = ${nextJ}`,
            });
          } else {
            stepsTruncated = true;
          }
        }
        j = nextJ;
      } else {
        if (recordSteps) {
          if (steps.length < MAX_TRACE_STEPS) {
            steps.push({
              step: steps.length + 1,
              phase: 'scan',
              textIndex: i,
              patternIndex: 0,
              charA: textChar,
              charB: patChar,
              matched: false,
              lpsValue: 0,
              matchAt: -1,
              comparisons: totalComparisons,
              action: `T[${i}]('${formatToken(textChar)}') != P[0]('${formatToken(patChar)}') -> advance i=${i + 1}`,
            });
          } else {
            stepsTruncated = true;
          }
        }
        i += 1;
      }
    }

    return {
      matches,
      lps,
      comparisons: lpsRun.comparisons + scanComparisons,
      lpsComparisons: lpsRun.comparisons,
      scanComparisons,
      steps,
      stepsTruncated,
    };
  }

  #runZ(text, pattern, recordSteps = false) {
    const src = String(text ?? '');
    const pat = String(pattern ?? '');
    if (!pat.length) {
      return {
        matches: [],
        zArray: [],
        combinedTokens: [],
        zBoxes: [],
        comparisons: 0,
        steps: [],
        stepsTruncated: false,
      };
    }

    const combined = this.#buildCombinedSequence(src, pat);
    const zRun = this.#buildZ(combined, recordSteps, pat.length);
    const matches = [];
    const offset = pat.length + 1;

    for (let i = offset; i < combined.length; i += 1) {
      if (zRun.z[i] === pat.length) {
        matches.push(i - offset);
      }
    }

    return {
      matches,
      zArray: zRun.z,
      combinedTokens: Array.isArray(combined) ? combined : combined.split(''),
      zBoxes: zRun.boxes,
      comparisons: zRun.comparisons,
      steps: zRun.steps,
      stepsTruncated: zRun.stepsTruncated,
    };
  }

  computeLps(pattern) {
    const pat = String(pattern ?? '');
    if (!pat.length) return [];
    return this.#buildLps(pat, false).lps;
  }

  searchKmp(text, pattern) {
    const { matches, lps, comparisons } = this.#runKmp(text, pattern, false);
    return { matches, lps, comparisons };
  }

  computeZArray(str) {
    const seq = Array.isArray(str) ? str : String(str ?? '');
    if (!seq.length) return { z: [], comparisons: 0 };
    const { z, comparisons } = this.#buildZ(seq, false, 0);
    return { z, comparisons };
  }

  searchZ(text, pattern) {
    const { matches, zArray, comparisons } = this.#runZ(text, pattern, false);
    return { matches, zArray, comparisons };
  }

  traceKmp(text, pattern) {
    return this.#runKmp(text, pattern, true);
  }

  traceZ(text, pattern) {
    return this.#runZ(text, pattern, true);
  }
}

if (typeof document !== 'undefined' && document.getElementById('kmp-z-app')) {
  const matcher = new VrMetaverseHubLinearMatcher();

  const textInput = document.getElementById('text-input');
  const patternInput = document.getElementById('pattern-input');
  const textLenMeta = document.getElementById('text-len-meta');
  const patLenMeta = document.getElementById('pat-len-meta');
  const btnRun = document.getElementById('btn-run');

  const kmpMatchCount = document.getElementById('kmp-match-count');
  const kmpMatchesEl = document.getElementById('kmp-matches');
  const zMatchCount = document.getElementById('z-match-count');
  const zMatchesEl = document.getElementById('z-matches');
  const kmpCmpEl = document.getElementById('kmp-comparisons');
  const kmpBreakdownEl = document.getElementById('kmp-breakdown');
  const zCmpEl = document.getElementById('z-comparisons');
  const zBreakdownEl = document.getElementById('z-breakdown');
  const parityBadge = document.getElementById('parity-badge');
  const complexityHint = document.getElementById('complexity-hint');

  const matchBadgesEl = document.getElementById('match-badges');
  const highlightedTextEl = document.getElementById('highlighted-text');
  const lpsTableEl = document.getElementById('lps-table');
  const zBoxBracketsEl = document.getElementById('z-box-brackets');
  const zTableEl = document.getElementById('z-table');

  const btnReset = document.getElementById('btn-step-reset');
  const btnPrev = document.getElementById('btn-step-prev');
  const btnPlay = document.getElementById('btn-step-play');
  const btnNext = document.getElementById('btn-step-next');
  const stepSlider = document.getElementById('step-slider');
  const speedSelect = document.getElementById('speed-select');
  const stepIndicator = document.getElementById('step-indicator');
  const truncationNote = document.getElementById('truncation-note');
  const kmpStepSummary = document.getElementById('kmp-step-summary');
  const zStepSummary = document.getElementById('z-step-summary');
  const kmpStepsList = document.getElementById('kmp-steps-list');
  const zStepsList = document.getElementById('z-steps-list');

  let state = {
    text: '',
    pattern: '',
    kmp: null,
    z: null,
    maxSteps: 0,
    cursor: 0,
    selectedBoxIdx: -1,
    timerId: null,
  };

  const stopPlayback = () => {
    if (state.timerId !== null) {
      window.clearInterval(state.timerId);
      state.timerId = null;
    }
    btnPlay.textContent = 'Play';
  };

  const renderHighlightedText = (text, patternLen, matches) => {
    if (!text.length) {
      const empty = document.createElement('span');
      empty.className = 'empty-note';
      empty.textContent = 'Enter source text to preview match highlights.';
      highlightedTextEl.replaceChildren(empty);
      return;
    }

    if (!patternLen || !matches.length) {
      highlightedTextEl.textContent = text;
      return;
    }

    const coverage = new Int32Array(text.length);
    for (const pos of matches) {
      const end = Math.min(text.length, pos + patternLen);
      for (let i = pos; i < end; i += 1) {
        coverage[i] += 1;
      }
    }

    const frag = document.createDocumentFragment();
    let idx = 0;
    while (idx < text.length) {
      const level = coverage[idx];
      let end = idx + 1;
      while (end < text.length && coverage[end] === level) {
        end += 1;
      }
      const chunk = text.slice(idx, end);
      if (level === 0) {
        frag.appendChild(document.createTextNode(chunk));
      } else {
        const mark = document.createElement('mark');
        mark.className = level > 1 ? 'highlight-overlap' : 'highlight-span';
        mark.title = level > 1
          ? `Covered by ${level} overlapping matches`
          : 'Matched pattern span';
        mark.textContent = chunk;
        frag.appendChild(mark);
      }
      idx = end;
    }

    highlightedTextEl.replaceChildren(frag);
  };

  const renderMatchBadges = (matches) => {
    if (!matches.length) {
      const none = document.createElement('span');
      none.className = 'match-badge is-none';
      none.textContent = 'No matches found';
      matchBadgesEl.replaceChildren(none);
      return;
    }

    const limit = 60;
    const nodes = matches.slice(0, limit).map((pos) => {
      const badge = document.createElement('span');
      badge.className = 'match-badge';
      badge.textContent = `@${pos}`;
      return badge;
    });

    if (matches.length > limit) {
      const extra = document.createElement('span');
      extra.className = 'match-badge is-none';
      extra.textContent = `+${matches.length - limit} more`;
      nodes.push(extra);
    }

    matchBadgesEl.replaceChildren(...nodes);
  };

  const renderLpsTable = (pattern, lps, activeIdx = -1) => {
    if (!pattern.length) {
      const empty = document.createElement('span');
      empty.className = 'empty-note';
      empty.textContent = 'Enter a non-empty pattern to compute the LPS prefix table.';
      lpsTableEl.replaceChildren(empty);
      return;
    }

    const count = Math.min(pattern.length, MAX_RENDER_CELLS);
    const nodes = [];
    for (let i = 0; i < count; i += 1) {
      const cell = document.createElement('div');
      cell.setAttribute('role', 'listitem');
      cell.className = 'array-cell is-pattern';
      if (lps[i] > 0) cell.classList.add('is-nonzero');
      if (i === activeIdx) cell.classList.add('is-active');
      cell.title = `Index ${i} | P[${i}]='${pattern[i]}' | LPS[${i}]=${lps[i]}`;

      const idxEl = document.createElement('span');
      idxEl.className = 'cell-index';
      idxEl.textContent = String(i);

      const charEl = document.createElement('span');
      charEl.className = 'cell-char';
      charEl.textContent = formatToken(pattern[i]);

      const valEl = document.createElement('span');
      valEl.className = 'cell-value';
      valEl.textContent = String(lps[i]);

      cell.append(idxEl, charEl, valEl);
      nodes.push(cell);
    }

    if (pattern.length > MAX_RENDER_CELLS) {
      const more = document.createElement('span');
      more.className = 'empty-note';
      more.textContent = `Showing first ${MAX_RENDER_CELLS} of ${pattern.length} LPS cells.`;
      nodes.push(more);
    }

    lpsTableEl.replaceChildren(...nodes);
  };

  const getActiveZBox = () => {
    const boxes = state.z?.zBoxes ?? [];
    if (state.selectedBoxIdx >= 0 && state.selectedBoxIdx < boxes.length) {
      return boxes[state.selectedBoxIdx];
    }
    if (state.cursor > 0 && state.z?.steps.length) {
      const stepIdx = Math.min(state.cursor, state.z.steps.length) - 1;
      const step = state.z.steps[stepIdx];
      if (step && step.r >= step.l && step.l > 0) {
        return { l: step.l, r: step.r };
      }
    }
    return null;
  };

  const renderZBoxBrackets = () => {
    const boxes = state.z?.zBoxes ?? [];
    if (!boxes.length) {
      const empty = document.createElement('span');
      empty.className = 'empty-note';
      empty.textContent = 'No non-empty Z-boxes recorded yet.';
      zBoxBracketsEl.replaceChildren(empty);
      return;
    }

    const limit = 18;
    const nodes = boxes.slice(0, limit).map((box, idx) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'zbox-bracket-chip';
      if (idx === state.selectedBoxIdx) {
        chip.classList.add('is-selected');
      }
      chip.textContent = `[${box.l}, ${box.r}] len=${box.length}`;
      chip.title = `Highlight Z-box [${box.l}, ${box.r}] in the Z-array`;
      chip.addEventListener('click', () => {
        state.selectedBoxIdx = state.selectedBoxIdx === idx ? -1 : idx;
        renderZBoxBrackets();
        syncActiveStepHighlights();
      });
      return chip;
    });

    if (boxes.length > limit) {
      const more = document.createElement('span');
      more.className = 'empty-note';
      more.textContent = `+${boxes.length - limit} more`;
      nodes.push(more);
    }

    zBoxBracketsEl.replaceChildren(...nodes);
  };

  const renderZTable = (tokens, zArray, patternLen, activeIdx = -1, activeBox = null) => {
    if (!tokens.length) {
      const empty = document.createElement('span');
      empty.className = 'empty-note';
      empty.textContent = 'Enter a non-empty pattern to compute the Z-array.';
      zTableEl.replaceChildren(empty);
      return;
    }

    const count = Math.min(tokens.length, MAX_RENDER_CELLS);
    const nodes = [];
    for (let i = 0; i < count; i += 1) {
      const cell = document.createElement('div');
      cell.setAttribute('role', 'listitem');
      cell.className = 'array-cell';

      if (i < patternLen) {
        cell.classList.add('is-pattern');
      } else if (i === patternLen) {
        cell.classList.add('is-sentinel');
      } else {
        cell.classList.add('is-text');
      }

      if (zArray[i] > 0) cell.classList.add('is-nonzero');
      if (i > patternLen && patternLen > 0 && zArray[i] === patternLen) {
        cell.classList.add('is-match');
      }
      if (activeBox && i >= activeBox.l && i <= activeBox.r) {
        cell.classList.add('in-zbox');
        if (i === activeBox.l) cell.classList.add('zbox-start');
        if (i === activeBox.r) cell.classList.add('zbox-end');
      }
      if (i === activeIdx) cell.classList.add('is-active');

      const label = i === patternLen ? 'Sentinel' : i < patternLen ? 'Pattern' : `Text[${i - patternLen - 1}]`;
      cell.title = `Index ${i} (${label}) | Z[${i}]=${zArray[i]}`;

      const idxEl = document.createElement('span');
      idxEl.className = 'cell-index';
      idxEl.textContent = String(i);

      const charEl = document.createElement('span');
      charEl.className = 'cell-char';
      charEl.textContent = formatToken(tokens[i]);

      const valEl = document.createElement('span');
      valEl.className = 'cell-value';
      valEl.textContent = String(zArray[i]);

      cell.append(idxEl, charEl, valEl);
      nodes.push(cell);
    }

    if (tokens.length > MAX_RENDER_CELLS) {
      const more = document.createElement('span');
      more.className = 'empty-note';
      more.textContent = `Showing first ${MAX_RENDER_CELLS} of ${tokens.length} Z-array cells.`;
      nodes.push(more);
    }

    zTableEl.replaceChildren(...nodes);
  };

  const buildStepRow = (step, idx, isKmp) => {
    const li = document.createElement('li');
    li.className = 'step-row';
    li.dataset.stepIndex = String(idx + 1);

    if (step.phase === 'reuse') {
      li.classList.add('step-reuse');
    } else if (step.matchAt >= 0) {
      li.classList.add('step-match');
    } else if (step.matched === true) {
      li.classList.add('step-hit');
    } else if (step.matched === false) {
      li.classList.add('step-miss');
    }

    const numEl = document.createElement('span');
    numEl.className = 'step-num';
    numEl.textContent = `#${step.step}`;

    const descEl = document.createElement('span');
    descEl.className = 'step-desc';
    descEl.textContent = step.action;

    const tagEl = document.createElement('span');
    tagEl.className = 'step-tag';
    if (step.phase === 'reuse') {
      tagEl.textContent = 'reuse';
    } else if (step.matchAt >= 0) {
      tagEl.textContent = 'match';
    } else if (step.matched === true) {
      tagEl.textContent = 'hit';
    } else if (step.matched === false) {
      tagEl.textContent = 'miss';
    } else {
      tagEl.textContent = isKmp ? 'step' : 'box';
    }

    li.append(numEl, descEl, tagEl);
    li.addEventListener('click', () => {
      stopPlayback();
      state.cursor = idx + 1;
      syncActiveStepHighlights();
    });
    return li;
  };

  const renderStepLists = () => {
    const kmpSteps = state.kmp?.steps ?? [];
    const zSteps = state.z?.steps ?? [];

    if (!kmpSteps.length) {
      const empty = document.createElement('li');
      empty.className = 'empty-note';
      empty.textContent = 'No KMP comparison steps for current inputs.';
      kmpStepsList.replaceChildren(empty);
    } else {
      kmpStepsList.replaceChildren(...kmpSteps.map((s, idx) => buildStepRow(s, idx, true)));
    }

    if (!zSteps.length) {
      const empty = document.createElement('li');
      empty.className = 'empty-note';
      empty.textContent = 'No Z-Algorithm comparison steps for current inputs.';
      zStepsList.replaceChildren(empty);
    } else {
      zStepsList.replaceChildren(...zSteps.map((s, idx) => buildStepRow(s, idx, false)));
    }

    const truncated = Boolean(state.kmp?.stepsTruncated || state.z?.stepsTruncated);
    if (truncated) {
      truncationNote.hidden = false;
      truncationNote.textContent = `Step trace capped at ${MAX_TRACE_STEPS} entries per algorithm for responsive rendering; match arrays and comparison counters reflect the full input.`;
    } else {
      truncationNote.hidden = true;
      truncationNote.textContent = '';
    }
  };

  const syncActiveStepHighlights = () => {
    const kmpSteps = state.kmp?.steps ?? [];
    const zSteps = state.z?.steps ?? [];

    stepSlider.max = String(state.maxSteps);
    stepSlider.value = String(state.cursor);
    stepIndicator.textContent = `Step ${state.cursor} / ${state.maxSteps}`;
    btnPrev.disabled = state.cursor <= 0;
    btnReset.disabled = state.cursor <= 0;
    btnNext.disabled = state.cursor >= state.maxSteps;
    btnPlay.disabled = state.maxSteps === 0;

    const kmpIdx = state.cursor > 0 && state.cursor <= kmpSteps.length
      ? kmpSteps[state.cursor - 1].patternIndex
      : -1;
    const zIdx = state.cursor > 0 && state.cursor <= zSteps.length
      ? zSteps[state.cursor - 1].i
      : -1;

    renderLpsTable(state.pattern, state.kmp?.lps ?? [], kmpIdx);
    renderZTable(state.z?.combinedTokens ?? [], state.z?.zArray ?? [], state.pattern.length, zIdx, getActiveZBox());

    const kmpCmpAtCursor = state.cursor === 0
      ? 0
      : kmpSteps.length
        ? kmpSteps[Math.min(state.cursor, kmpSteps.length) - 1].comparisons
        : 0;
    const zCmpAtCursor = state.cursor === 0
      ? 0
      : zSteps.length
        ? zSteps[Math.min(state.cursor, zSteps.length) - 1].comparisons
        : 0;

    kmpStepSummary.textContent = state.cursor === 0
      ? `${state.kmp?.comparisons ?? 0} total comparisons`
      : `${kmpCmpAtCursor} / ${state.kmp?.comparisons ?? 0} cmp`;
    zStepSummary.textContent = state.cursor === 0
      ? `${state.z?.comparisons ?? 0} total comparisons`
      : `${zCmpAtCursor} / ${state.z?.comparisons ?? 0} cmp`;

    for (const [listEl, count] of [[kmpStepsList, kmpSteps.length], [zStepsList, zSteps.length]]) {
      const rows = listEl.querySelectorAll('.step-row');
      rows.forEach((row) => {
        const idx = Number(row.dataset.stepIndex);
        const isCurrent = state.cursor > 0 && idx === Math.min(state.cursor, count) && state.cursor <= count;
        row.classList.toggle('step-current', isCurrent);
        if (isCurrent) {
          row.scrollIntoView({ block: 'nearest' });
        }
      });
    }
  };

  const runMatcher = () => {
    stopPlayback();
    const text = textInput.value;
    const pattern = patternInput.value;
    const kmp = matcher.traceKmp(text, pattern);
    const z = matcher.traceZ(text, pattern);

    state = {
      text,
      pattern,
      kmp,
      z,
      maxSteps: Math.max(kmp.steps.length, z.steps.length),
      cursor: 0,
      selectedBoxIdx: z.zBoxes.length ? z.zBoxes.length - 1 : -1,
      timerId: null,
    };

    textLenMeta.textContent = `(n = ${text.length})`;
    patLenMeta.textContent = `(m = ${pattern.length})`;

    kmpMatchCount.textContent = String(kmp.matches.length);
    kmpMatchesEl.textContent = JSON.stringify(kmp.matches.slice(0, 20)) + (kmp.matches.length > 20 ? '…' : '');
    zMatchCount.textContent = String(z.matches.length);
    zMatchesEl.textContent = JSON.stringify(z.matches.slice(0, 20)) + (z.matches.length > 20 ? '…' : '');

    kmpCmpEl.textContent = String(kmp.comparisons);
    kmpBreakdownEl.textContent = `LPS: ${kmp.lpsComparisons} • Scan: ${kmp.scanComparisons}`;
    zCmpEl.textContent = String(z.comparisons);
    zBreakdownEl.textContent = `Z-boxes: ${z.zBoxes.length}`;

    const sameParity = kmp.matches.length === z.matches.length
      && kmp.matches.every((val, i) => val === z.matches[i]);
    parityBadge.textContent = sameParity ? 'PARITY OK' : 'MISMATCH';
    parityBadge.classList.toggle('is-parity', sameParity);
    parityBadge.classList.toggle('is-mismatch', !sameParity);

    if (pattern.length > 0 && text.length >= pattern.length) {
      const naiveWorst = (text.length - pattern.length + 1) * pattern.length;
      complexityHint.textContent = `Linear n+m=${text.length + pattern.length} vs naive worst=${naiveWorst}`;
    } else {
      complexityHint.textContent = `O(n + m) linear bound`;
    }

    renderMatchBadges(kmp.matches);
    renderHighlightedText(text, pattern.length, kmp.matches);
    renderZBoxBrackets();
    renderStepLists();
    syncActiveStepHighlights();
  };

  btnRun.addEventListener('click', runMatcher);
  textInput.addEventListener('input', runMatcher);
  patternInput.addEventListener('input', runMatcher);

  patternInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      runMatcher();
    }
  });

  document.querySelectorAll('.btn-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      textInput.value = chip.dataset.text ?? '';
      patternInput.value = chip.dataset.pattern ?? '';
      runMatcher();
    });
  });

  btnReset.addEventListener('click', () => {
    stopPlayback();
    state.cursor = 0;
    syncActiveStepHighlights();
  });

  btnPrev.addEventListener('click', () => {
    stopPlayback();
    if (state.cursor > 0) {
      state.cursor -= 1;
      syncActiveStepHighlights();
    }
  });

  btnNext.addEventListener('click', () => {
    stopPlayback();
    if (state.cursor < state.maxSteps) {
      state.cursor += 1;
      syncActiveStepHighlights();
    }
  });

  btnPlay.addEventListener('click', () => {
    if (state.timerId !== null) {
      stopPlayback();
      return;
    }
    if (state.maxSteps === 0) return;
    if (state.cursor >= state.maxSteps) {
      state.cursor = 0;
    }
    const interval = Number(speedSelect.value) || 400;
    btnPlay.textContent = 'Pause';
    state.timerId = window.setInterval(() => {
      if (state.cursor >= state.maxSteps) {
        stopPlayback();
        return;
      }
      state.cursor += 1;
      syncActiveStepHighlights();
    }, interval);
  });

  stepSlider.addEventListener('input', () => {
    stopPlayback();
    state.cursor = Number(stepSlider.value);
    syncActiveStepHighlights();
  });

  speedSelect.addEventListener('change', () => {
    if (state.timerId !== null) {
      stopPlayback();
      btnPlay.click();
    }
  });

  runMatcher();
}

const DEFAULT_SENTINEL = '\u0000';
const MAX_UI_CELLS = 140;
const MAX_TRACE_STEPS = 400;

const PRESETS = Object.freeze({
  overlapping: {
    text: 'SKU-ABABAABABA-PORT-ABABA',
    pattern: 'ABA',
  },
  manifest: {
    text: 'HUB01:CONT-42|HUB02:CONT-42|DOCK:CONT-4242',
    pattern: 'CONT-42',
  },
  worstcase: {
    text: 'AAAAAAAAAAAAAAAAAAAB',
    pattern: 'AAAAAB',
  },
  nomatch: {
    text: 'CARGO-ALPHA-BETA-DELTA',
    pattern: 'OMEGA',
  },
});

function pickSentinel(text, pattern) {
  if (!text.includes(DEFAULT_SENTINEL) && !pattern.includes(DEFAULT_SENTINEL)) {
    return DEFAULT_SENTINEL;
  }
  const used = new Set();
  for (let i = 0; i < pattern.length; i += 1) used.add(pattern.charCodeAt(i));
  for (let i = 0; i < text.length; i += 1) used.add(text.charCodeAt(i));
  for (let code = 1; code <= 0xffff; code += 1) {
    if (!used.has(code)) return String.fromCharCode(code);
  }
  return null;
}

function buildCombinedSequence(text, pattern) {
  const sentinel = pickSentinel(text, pattern);
  if (sentinel !== null) {
    const combined = `${pattern}${sentinel}${text}`;
    return {
      sequence: combined,
      sentinel,
      isArray: false,
      displaySentinel: !text.includes('$') && !pattern.includes('$') ? '$' : '␀',
    };
  }
  const sentinelSymbol = Symbol('kmp-z-sentinel');
  const sequence = [...pattern, sentinelSymbol, ...text];
  return {
    sequence,
    sentinel: sentinelSymbol,
    isArray: true,
    displaySentinel: '␀',
  };
}

function formatGlyph(ch, sentinel, displaySentinel) {
  if (ch === sentinel) return displaySentinel;
  if (ch === ' ') return '·';
  if (ch === '\t') return '⇥';
  if (ch === '\n') return '↵';
  return String(ch);
}

export class SupplyChainLogisticsLinearMatcher {
  computeLps(pattern) {
    const pat = typeof pattern === 'string' ? pattern : String(pattern ?? '');
    const m = pat.length;
    if (m === 0) return [];

    const lps = new Array(m).fill(0);
    let len = 0;
    let i = 1;

    while (i < m) {
      if (pat[i] === pat[len]) {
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
    const haystack = typeof text === 'string' ? text : String(text ?? '');
    const needle = typeof pattern === 'string' ? pattern : String(pattern ?? '');
    if (needle.length === 0) {
      return { matches: [], lps: [], comparisons: 0 };
    }

    const lps = this.computeLps(needle);
    const matches = [];
    let i = 0;
    let j = 0;
    let comparisons = 0;

    while (i < haystack.length) {
      comparisons += 1;
      if (haystack[i] === needle[j]) {
        i += 1;
        j += 1;
        if (j === needle.length) {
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
    const isSeq = Array.isArray(str);
    const seq = isSeq ? str : typeof str === 'string' ? str : String(str ?? '');
    const n = seq.length;
    if (n === 0) {
      return { z: [], comparisons: 0 };
    }

    const z = new Array(n).fill(0);
    let l = 0;
    let r = 0;
    let comparisons = 0;

    for (let i = 1; i < n; i += 1) {
      if (i <= r) {
        const remaining = r - i + 1;
        const mirror = z[i - l];
        if (mirror < remaining) {
          z[i] = mirror;
          continue;
        }
        if (mirror > remaining) {
          z[i] = remaining;
          continue;
        }
        z[i] = remaining;
      }

      while (i + z[i] < n) {
        comparisons += 1;
        if (seq[z[i]] === seq[i + z[i]]) {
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
    const haystack = typeof text === 'string' ? text : String(text ?? '');
    const needle = typeof pattern === 'string' ? pattern : String(pattern ?? '');
    if (needle.length === 0) {
      return { matches: [], zArray: [], comparisons: 0 };
    }

    const { sequence } = buildCombinedSequence(haystack, needle);
    const { z, comparisons } = this.computeZArray(sequence);
    const matches = [];
    const offset = needle.length + 1;

    for (let i = offset; i < sequence.length; i += 1) {
      if (z[i] === needle.length) {
        matches.push(i - offset);
      }
    }

    return { matches, zArray: z, comparisons };
  }

  traceKmp(text, pattern, maxSteps = MAX_TRACE_STEPS) {
    const haystack = typeof text === 'string' ? text : String(text ?? '');
    const needle = typeof pattern === 'string' ? pattern : String(pattern ?? '');
    if (needle.length === 0) {
      return {
        matches: [],
        lps: [],
        preprocessingComparisons: 0,
        searchComparisons: 0,
        totalComparisons: 0,
        steps: [],
        truncated: false,
      };
    }

    const lps = new Array(needle.length).fill(0);
    let len = 0;
    let pIdx = 1;
    let preprocessingComparisons = 0;

    while (pIdx < needle.length) {
      preprocessingComparisons += 1;
      if (needle[pIdx] === needle[len]) {
        len += 1;
        lps[pIdx] = len;
        pIdx += 1;
      } else if (len !== 0) {
        len = lps[len - 1];
      } else {
        lps[pIdx] = 0;
        pIdx += 1;
      }
    }

    const matches = [];
    const steps = [];
    let truncated = false;
    let i = 0;
    let j = 0;
    let searchComparisons = 0;

    const record = (step) => {
      if (steps.length < maxSteps) {
        steps.push(step);
      } else {
        truncated = true;
      }
    };

    while (i < haystack.length) {
      searchComparisons += 1;
      const textChar = haystack[i];
      const patChar = needle[j];
      const align = i - j;

      if (textChar === patChar) {
        if (j + 1 === needle.length) {
          const foundAt = align;
          const nextJ = lps[j];
          matches.push(foundAt);
          record({
            type: 'found',
            i,
            j,
            align,
            nextJ,
            comparisons: searchComparisons,
            matchStart: foundAt,
            matches: [...matches],
            detail: `Matched "${patChar}" at text[${i}] — full match at index ${foundAt}; shift j to lps[${j}] = ${nextJ}.`,
          });
          i += 1;
          j = nextJ;
        } else {
          record({
            type: 'match',
            i,
            j,
            align,
            nextJ: j + 1,
            comparisons: searchComparisons,
            matchStart: null,
            matches: [...matches],
            detail: `Matched "${patChar}" at text[${i}] == pattern[${j}]; advance both cursors.`,
          });
          i += 1;
          j += 1;
        }
      } else if (j !== 0) {
        const nextJ = lps[j - 1];
        record({
          type: 'fallback',
          i,
          j,
          align,
          nextJ,
          comparisons: searchComparisons,
          matchStart: null,
          matches: [...matches],
          detail: `Mismatch text[${i}]="${textChar}" vs pattern[${j}]="${patChar}"; LPS fallback j: ${j} -> ${nextJ}.`,
        });
        j = nextJ;
      } else {
        record({
          type: 'advance',
          i,
          j: 0,
          align,
          nextJ: 0,
          comparisons: searchComparisons,
          matchStart: null,
          matches: [...matches],
          detail: `Mismatch text[${i}]="${textChar}" vs pattern[0]="${patChar}"; advance text cursor i to ${i + 1}.`,
        });
        i += 1;
      }
    }

    return {
      matches,
      lps,
      preprocessingComparisons,
      searchComparisons,
      totalComparisons: preprocessingComparisons + searchComparisons,
      steps,
      truncated,
    };
  }

  traceZ(text, pattern, maxSteps = MAX_TRACE_STEPS) {
    const haystack = typeof text === 'string' ? text : String(text ?? '');
    const needle = typeof pattern === 'string' ? pattern : String(pattern ?? '');
    if (needle.length === 0) {
      return {
        matches: [],
        zArray: [],
        zBoxes: [],
        combined: '',
        sentinel: DEFAULT_SENTINEL,
        displaySentinel: '$',
        offset: 0,
        comparisons: 0,
        steps: [],
        truncated: false,
      };
    }

    const { sequence, sentinel, displaySentinel } = buildCombinedSequence(haystack, needle);
    const n = sequence.length;
    const m = needle.length;
    const offset = m + 1;
    const z = new Array(n).fill(0);
    const zBoxes = [];
    const matches = [];
    const steps = [];
    let truncated = false;
    let l = 0;
    let r = 0;
    let comparisons = 0;

    const record = (step) => {
      if (steps.length < maxSteps) {
        steps.push(step);
      } else {
        truncated = true;
      }
    };

    for (let i = 1; i < n; i += 1) {
      let skipped = false;
      if (i <= r) {
        const remaining = r - i + 1;
        const mirrorIndex = i - l;
        const mirrorVal = z[mirrorIndex];
        if (mirrorVal !== remaining) {
          z[i] = mirrorVal < remaining ? mirrorVal : remaining;
          skipped = true;
          const isMatch = i >= offset && z[i] === m;
          if (isMatch) matches.push(i - offset);
          record({
            type: isMatch ? 'found' : 'reuse',
            i,
            k: z[i],
            compareIndex: null,
            mirrorIndex,
            l,
            r,
            zValue: z[i],
            comparisons,
            isMatch,
            matchStart: isMatch ? i - offset : null,
            matches: [...matches],
            detail:
              mirrorVal < remaining
                ? `Reused Z[${mirrorIndex}] = ${mirrorVal} inside box [${l}, ${r}] (0 comparisons).`
                : `Capped Z[${i}] = ${remaining} at box edge R=${r} since Z[${mirrorIndex}] = ${mirrorVal} (0 comparisons).`,
          });
        } else {
          z[i] = remaining;
        }
      }

      if (!skipped) {
        while (i + z[i] < n) {
          const prefixIdx = z[i];
          const rightIdx = i + z[i];
          comparisons += 1;
          const a = sequence[prefixIdx];
          const b = sequence[rightIdx];
          const eq = a === b;
          const glyphA = formatGlyph(a, sentinel, displaySentinel);
          const glyphB = formatGlyph(b, sentinel, displaySentinel);

          if (eq) {
            z[i] += 1;
            const willMatch = i >= offset && z[i] === m;
            record({
              type: willMatch ? 'found' : 'match',
              i,
              k: prefixIdx,
              compareIndex: rightIdx,
              mirrorIndex: i <= r ? i - l : null,
              l,
              r,
              zValue: z[i],
              comparisons,
              isMatch: willMatch,
              matchStart: willMatch ? i - offset : null,
              matches: willMatch ? [...matches, i - offset] : [...matches],
              detail: willMatch
                ? `Matched s[${prefixIdx}] == s[${rightIdx}] ("${glyphA}"); Z[${i}] hit m=${m} — match at index ${i - offset}.`
                : `Matched s[${prefixIdx}] == s[${rightIdx}] ("${glyphA}"); extend Z[${i}] to ${z[i]}.`,
            });
          } else {
            record({
              type: 'mismatch',
              i,
              k: prefixIdx,
              compareIndex: rightIdx,
              mirrorIndex: i <= r ? i - l : null,
              l,
              r,
              zValue: z[i],
              comparisons,
              isMatch: false,
              matchStart: null,
              matches: [...matches],
              detail: `Mismatch s[${prefixIdx}] ("${glyphA}") vs s[${rightIdx}] ("${glyphB}"); finalize Z[${i}] = ${z[i]}.`,
            });
            break;
          }
        }

        if (i + z[i] === n && i + z[i] > 0) {
          const isBoundaryMatch = i >= offset && z[i] === m;
          if (isBoundaryMatch && (steps.length === 0 || steps[steps.length - 1].i !== i || !steps[steps.length - 1].isMatch)) {
            record({
              type: 'found',
              i,
              k: z[i],
              compareIndex: null,
              mirrorIndex: i <= r ? i - l : null,
              l,
              r,
              zValue: z[i],
              comparisons,
              isMatch: true,
              matchStart: i - offset,
              matches: [...matches, i - offset],
              detail: `Reached end of combined string with Z[${i}] = ${m} — match at index ${i - offset}.`,
            });
          }
        }

        if (z[i] > 0 && i + z[i] - 1 > r) {
          l = i;
          r = i + z[i] - 1;
          zBoxes.push({ l, r, length: z[i] });
        }

        if (i >= offset && z[i] === m) {
          matches.push(i - offset);
        }
      }
    }

    return {
      matches,
      zArray: z,
      zBoxes,
      combined: sequence,
      sentinel,
      displaySentinel,
      offset,
      comparisons,
      steps,
      truncated,
    };
  }
}

function initDom() {
  const textInput = document.getElementById('text-input');
  const patternInput = document.getElementById('pattern-input');
  if (!textInput || !patternInput) return;

  const matcher = new SupplyChainLogisticsLinearMatcher();

  const btnRun = document.getElementById('btn-run');
  const presetBtns = Array.from(document.querySelectorAll('[data-preset]'));

  const kmpMatchesCountEl = document.getElementById('kmp-matches-count');
  const kmpMatchesEl = document.getElementById('kmp-matches');
  const kmpComparisonsEl = document.getElementById('kmp-comparisons');
  const kmpTotalComparisonsEl = document.getElementById('kmp-total-comparisons');
  const zMatchesCountEl = document.getElementById('z-matches-count');
  const zMatchesEl = document.getElementById('z-matches');
  const zComparisonsEl = document.getElementById('z-comparisons');
  const cmpCountsEl = document.getElementById('cmp-counts');
  const parityStatusEl = document.getElementById('parity-status');

  const highlightedTextEl = document.getElementById('highlighted-text');
  const matchBadgesEl = document.getElementById('match-badges');
  const lpsTableEl = document.getElementById('lps-table');
  const zTableEl = document.getElementById('z-table');
  const zBoxesEl = document.getElementById('z-boxes');
  const zTruncateNoteEl = document.getElementById('z-truncate-note');

  const btnStepReset = document.getElementById('btn-step-reset');
  const btnStepPrev = document.getElementById('btn-step-prev');
  const btnStepPlay = document.getElementById('btn-step-play');
  const btnStepNext = document.getElementById('btn-step-next');
  const stepSlider = document.getElementById('step-slider');
  const stepCounterEl = document.getElementById('step-counter');
  const stepTruncateNoteEl = document.getElementById('step-truncate-note');

  const kmpStepTapeEl = document.getElementById('kmp-step-tape');
  const kmpStepStatusEl = document.getElementById('kmp-step-status');
  const zStepTapeEl = document.getElementById('z-step-tape');
  const zStepStatusEl = document.getElementById('z-step-status');

  let state = {
    text: '',
    pattern: '',
    kmpTrace: null,
    zTrace: null,
    stepIndex: 0,
    totalSteps: 0,
    timerId: null,
  };

  function stopPlayback() {
    if (state.timerId !== null) {
      window.clearInterval(state.timerId);
      state.timerId = null;
    }
    if (btnStepPlay) {
      btnStepPlay.textContent = 'Play';
      btnStepPlay.setAttribute('aria-pressed', 'false');
    }
  }

  function renderHighlightedText(text, patternLen, matches) {
    if (!highlightedTextEl) return;
    if (!text.length) {
      const empty = document.createElement('span');
      empty.className = 'muted-note';
      empty.textContent = 'Enter manifest text to scan.';
      highlightedTextEl.replaceChildren(empty);
      return;
    }

    if (!patternLen || !matches.length) {
      highlightedTextEl.textContent = text;
      return;
    }

    const coverage = new Uint16Array(text.length);
    const origins = Array.from({ length: text.length }, () => []);
    for (const start of matches) {
      const end = Math.min(text.length, start + patternLen);
      for (let idx = start; idx < end; idx += 1) {
        coverage[idx] += 1;
        origins[idx].push(start);
      }
    }

    const frag = document.createDocumentFragment();
    let i = 0;
    while (i < text.length) {
      const depth = coverage[i];
      if (depth === 0) {
        let end = i + 1;
        while (end < text.length && coverage[end] === 0) end += 1;
        frag.appendChild(document.createTextNode(text.slice(i, end)));
        i = end;
      } else {
        const isOverlap = depth > 1;
        let end = i + 1;
        while (end < text.length && (coverage[end] > 1) === isOverlap && coverage[end] > 0) {
          end += 1;
        }
        const mark = document.createElement('mark');
        mark.className = isOverlap ? 'match-mark match-overlap' : 'match-mark';
        mark.textContent = text.slice(i, end);
        const covering = new Set();
        for (let k = i; k < end; k += 1) {
          for (const o of origins[k]) covering.add(o);
        }
        mark.title = isOverlap
          ? `Overlapping matches starting at: ${Array.from(covering).join(', ')}`
          : `Match starting at index ${Array.from(covering).join(', ')}`;
        frag.appendChild(mark);
        i = end;
      }
    }

    highlightedTextEl.replaceChildren(frag);
  }

  function renderMatchBadges(matches, patternLen) {
    if (!matchBadgesEl) return;
    if (!matches.length) {
      const none = document.createElement('span');
      none.className = 'muted-note';
      none.textContent = 'No match positions found.';
      matchBadgesEl.replaceChildren(none);
      return;
    }

    const nodes = matches.map((pos, idx) => {
      const overlapsPrev = idx > 0 && pos < matches[idx - 1] + patternLen;
      const badge = document.createElement('span');
      badge.className = overlapsPrev ? 'match-badge match-badge-overlap' : 'match-badge';
      badge.textContent = `@${pos} [${pos}..${pos + patternLen - 1}]`;
      if (overlapsPrev) {
        badge.title = 'Overlaps with previous match';
      }
      return badge;
    });
    matchBadgesEl.replaceChildren(...nodes);
  }

  function renderLpsTable(pattern, lps) {
    if (!lpsTableEl) return;
    if (!pattern.length) {
      const empty = document.createElement('span');
      empty.className = 'muted-note';
      empty.textContent = 'Enter a pattern to compute its LPS prefix table.';
      lpsTableEl.replaceChildren(empty);
      return;
    }

    const limit = Math.min(pattern.length, MAX_UI_CELLS);
    const frag = document.createDocumentFragment();
    for (let idx = 0; idx < limit; idx += 1) {
      const cell = document.createElement('div');
      const val = lps[idx];
      cell.className = val > 0 ? 'array-cell has-prefix' : 'array-cell';

      const idxEl = document.createElement('span');
      idxEl.className = 'cell-idx';
      idxEl.textContent = String(idx);

      const charEl = document.createElement('span');
      charEl.className = 'cell-char';
      charEl.textContent = formatGlyph(pattern[idx], null, '');

      const valEl = document.createElement('span');
      valEl.className = 'cell-val';
      valEl.textContent = String(val);

      cell.append(idxEl, charEl, valEl);
      frag.appendChild(cell);
    }
    lpsTableEl.replaceChildren(frag);
  }

  function renderZArray(zTrace, patternLen) {
    if (!zTableEl || !zBoxesEl) return;
    if (!patternLen) {
      const empty = document.createElement('span');
      empty.className = 'muted-note';
      empty.textContent = 'Enter a pattern to compute the Z-array.';
      zTableEl.replaceChildren(empty);
      zBoxesEl.replaceChildren();
      if (zTruncateNoteEl) zTruncateNoteEl.textContent = '';
      return;
    }

    const { combined, zArray, zBoxes, sentinel, displaySentinel } = zTrace;
    const totalLen = combined.length;
    const limit = Math.min(totalLen, MAX_UI_CELLS);

    const activeBox = zBoxes.length ? zBoxes[zBoxes.length - 1] : null;
    const boxAt = new Array(limit).fill(null);
    for (const box of zBoxes) {
      const start = Math.max(0, box.l);
      const end = Math.min(limit - 1, box.r);
      for (let idx = start; idx <= end; idx += 1) {
        boxAt[idx] = box;
      }
    }

    if (zBoxes.length === 0) {
      const none = document.createElement('span');
      none.className = 'muted-note';
      none.textContent = 'No Z-boxes expanded.';
      zBoxesEl.replaceChildren(none);
    } else {
      const pills = zBoxes.slice(-10).map((box) => {
        const pill = document.createElement('span');
        pill.className = 'zbox-bracket';
        pill.textContent = `[L=${box.l}, R=${box.r}] len=${box.length}`;
        return pill;
      });
      zBoxesEl.replaceChildren(...pills);
    }

    const frag = document.createDocumentFragment();
    for (let idx = 0; idx < limit; idx += 1) {
      const ch = combined[idx];
      const val = zArray[idx];
      const isSep = ch === sentinel;
      const isHit = !isSep && idx >= patternLen + 1 && val === patternLen;
      const box = boxAt[idx];
      const inBox = Boolean(box);
      const isBoxStart = Boolean(box && idx === box.l);
      const isBoxEnd = Boolean(box && idx === box.r);
      const inActiveBox = Boolean(activeBox && idx >= activeBox.l && idx <= activeBox.r);

      const classes = ['array-cell'];
      if (isSep) classes.push('is-separator');
      if (isHit) classes.push('is-match');
      if (inBox) classes.push('in-zbox');
      if (isBoxStart) classes.push('zbox-start');
      if (isBoxEnd) classes.push('zbox-end');
      if (inActiveBox) classes.push('in-active-zbox');

      const cell = document.createElement('div');
      cell.className = classes.join(' ');
      if (isSep) cell.title = 'Unique sentinel separator';
      else if (isHit) cell.title = `Full pattern match at text index ${idx - (patternLen + 1)}`;
      else if (box) cell.title = `Inside Z-box [${box.l}, ${box.r}]`;

      const idxEl = document.createElement('span');
      idxEl.className = 'cell-idx';
      idxEl.textContent = String(idx);

      const charEl = document.createElement('span');
      charEl.className = 'cell-char';
      charEl.textContent = formatGlyph(ch, sentinel, displaySentinel);

      const valEl = document.createElement('span');
      valEl.className = 'cell-val';
      valEl.textContent = String(val);

      cell.append(idxEl, charEl, valEl);
      frag.appendChild(cell);
    }
    zTableEl.replaceChildren(frag);

    if (zTruncateNoteEl) {
      zTruncateNoteEl.textContent =
        totalLen > MAX_UI_CELLS
          ? `Showing first ${MAX_UI_CELLS} of ${totalLen} combined Z-array cells. Full O(n + m) matching ran across all ${totalLen} positions.`
          : '';
    }
  }

  function renderKmpStep(step) {
    if (!kmpStepTapeEl || !kmpStepStatusEl) return;
    const { text, pattern, kmpTrace } = state;

    if (!pattern.length || !text.length) {
      kmpStepStatusEl.textContent = 'Enter non-empty text and pattern to step through KMP.';
      kmpStepTapeEl.replaceChildren();
      return;
    }

    if (!step) {
      kmpStepStatusEl.textContent = `Completed KMP in ${kmpTrace.searchComparisons} search comparisons (+${kmpTrace.preprocessingComparisons} LPS).`;
      kmpStepTapeEl.replaceChildren();
      return;
    }

    const badge = document.createElement('span');
    badge.className = `step-pill step-${step.type}`;
    badge.textContent = step.type.toUpperCase();

    const meta = document.createElement('span');
    meta.className = 'step-meta';
    meta.textContent = `cmp=${step.comparisons} · i=${step.i} · j=${step.j}`;

    const detail = document.createElement('p');
    detail.className = 'step-detail';
    detail.textContent = step.detail;

    kmpStepStatusEl.replaceChildren(badge, meta, detail);

    const windowWidth = 22;
    const start = Math.max(0, Math.min(text.length - windowWidth, step.i - 9));
    const end = Math.min(text.length, start + windowWidth);

    const textRow = document.createElement('div');
    textRow.className = 'tape-row';
    const textLabel = document.createElement('span');
    textLabel.className = 'tape-label';
    textLabel.textContent = 'T';
    textRow.appendChild(textLabel);

    for (let idx = start; idx < end; idx += 1) {
      const box = document.createElement('span');
      const cls = ['tape-cell'];
      if (idx === step.i) {
        cls.push(step.type === 'match' || step.type === 'found' ? 'is-ok' : 'is-bad');
      }
      box.className = cls.join(' ');
      box.textContent = formatGlyph(text[idx], null, '');
      box.title = `text[${idx}]`;
      textRow.appendChild(box);
    }

    const patRow = document.createElement('div');
    patRow.className = 'tape-row';
    const patLabel = document.createElement('span');
    patLabel.className = 'tape-label';
    patLabel.textContent = 'P';
    patRow.appendChild(patLabel);

    for (let idx = start; idx < end; idx += 1) {
      const pIdx = idx - step.align;
      const box = document.createElement('span');
      if (pIdx >= 0 && pIdx < pattern.length) {
        const cls = ['tape-cell', 'is-pattern'];
        if (pIdx === step.j) {
          cls.push(step.type === 'match' || step.type === 'found' ? 'is-ok' : 'is-bad');
        } else if (pIdx < step.j) {
          cls.push('is-matched-prefix');
        }
        box.className = cls.join(' ');
        box.textContent = formatGlyph(pattern[pIdx], null, '');
        box.title = `pattern[${pIdx}]`;
      } else {
        box.className = 'tape-cell is-empty';
        box.textContent = ' ';
      }
      patRow.appendChild(box);
    }

    kmpStepTapeEl.replaceChildren(textRow, patRow);
  }

  function renderZStep(step) {
    if (!zStepTapeEl || !zStepStatusEl) return;
    const { pattern, zTrace } = state;
    if (!pattern.length || !zTrace.combined.length) {
      zStepStatusEl.textContent = 'Enter non-empty text and pattern to step through Z-Algorithm.';
      zStepTapeEl.replaceChildren();
      return;
    }

    if (!step) {
      zStepStatusEl.textContent = `Completed Z-Algorithm in ${zTrace.comparisons} total comparisons.`;
      zStepTapeEl.replaceChildren();
      return;
    }

    const badge = document.createElement('span');
    badge.className = `step-pill step-${step.type}`;
    badge.textContent = step.type.toUpperCase();

    const meta = document.createElement('span');
    meta.className = 'step-meta';
    meta.textContent = `cmp=${step.comparisons} · i=${step.i} · box=[${step.l},${step.r}] · z=${step.zValue}`;

    const detail = document.createElement('p');
    detail.className = 'step-detail';
    detail.textContent = step.detail;

    zStepStatusEl.replaceChildren(badge, meta, detail);

    const seq = zTrace.combined;
    const windowWidth = 22;
    const anchor = step.compareIndex !== null ? step.compareIndex : step.i;
    const start = Math.max(0, Math.min(seq.length - windowWidth, anchor - 10));
    const end = Math.min(seq.length, start + windowWidth);

    const idxRow = document.createElement('div');
    idxRow.className = 'tape-row';
    const idxLabel = document.createElement('span');
    idxLabel.className = 'tape-label';
    idxLabel.textContent = 'i';
    idxRow.appendChild(idxLabel);

    const seqRow = document.createElement('div');
    seqRow.className = 'tape-row';
    const seqLabel = document.createElement('span');
    seqLabel.className = 'tape-label';
    seqLabel.textContent = 'S';
    seqRow.appendChild(seqLabel);

    for (let pos = start; pos < end; pos += 1) {
      const idxCell = document.createElement('span');
      idxCell.className = 'tape-cell is-index';
      idxCell.textContent = String(pos);
      idxRow.appendChild(idxCell);

      const ch = seq[pos];
      const cell = document.createElement('span');
      const cls = ['tape-cell'];
      if (ch === zTrace.sentinel) cls.push('is-separator');
      if (step.r >= step.l && step.r > 0 && pos >= step.l && pos <= step.r) {
        cls.push('in-zbox');
        if (pos === step.l) cls.push('zbox-start');
        if (pos === step.r) cls.push('zbox-end');
      }
      if (pos === step.i) cls.push('is-anchor');
      if (pos === step.mirrorIndex) cls.push('is-mirror');
      if (pos === step.compareIndex) {
        cls.push(step.type === 'mismatch' ? 'is-bad' : 'is-ok');
      }
      cell.className = cls.join(' ');
      cell.textContent = formatGlyph(ch, zTrace.sentinel, zTrace.displaySentinel);
      cell.title = `combined[${pos}]`;
      seqRow.appendChild(cell);
    }

    zStepTapeEl.replaceChildren(idxRow, seqRow);
  }

  function renderCurrentStep() {
    const kSteps = state.kmpTrace?.steps || [];
    const zSteps = state.zTrace?.steps || [];
    const maxLen = Math.max(kSteps.length, zSteps.length);
    state.totalSteps = maxLen;

    if (stepSlider) {
      stepSlider.min = '0';
      stepSlider.max = String(Math.max(0, maxLen - 1));
      stepSlider.value = String(Math.min(state.stepIndex, Math.max(0, maxLen - 1)));
      stepSlider.disabled = maxLen === 0;
    }

    if (stepCounterEl) {
      stepCounterEl.textContent = maxLen === 0 ? 'Step 0 / 0' : `Step ${state.stepIndex + 1} / ${maxLen}`;
    }

    const kStep = kSteps.length ? kSteps[Math.min(state.stepIndex, kSteps.length - 1)] : null;
    const zStep = zSteps.length ? zSteps[Math.min(state.stepIndex, zSteps.length - 1)] : null;
    renderKmpStep(kStep);
    renderZStep(zStep);

    if (btnStepPrev) btnStepPrev.disabled = state.stepIndex <= 0;
    if (btnStepNext) btnStepNext.disabled = maxLen === 0 || state.stepIndex >= maxLen - 1;
    if (btnStepReset) btnStepReset.disabled = maxLen === 0;
    if (btnStepPlay) btnStepPlay.disabled = maxLen === 0;
  }

  function runMatcher() {
    stopPlayback();
    const text = textInput.value;
    const pattern = patternInput.value;

    const kmp = matcher.searchKmp(text, pattern);
    const zRes = matcher.searchZ(text, pattern);
    const kmpTrace = matcher.traceKmp(text, pattern);
    const zTrace = matcher.traceZ(text, pattern);

    const hasParity =
      kmp.matches.length === zRes.matches.length &&
      kmp.matches.every((val, idx) => val === zRes.matches[idx]);

    state = {
      text,
      pattern,
      kmpTrace,
      zTrace,
      stepIndex: 0,
      totalSteps: Math.max(kmpTrace.steps.length, zTrace.steps.length),
      timerId: null,
    };

    if (kmpMatchesCountEl) kmpMatchesCountEl.textContent = String(kmp.matches.length);
    if (kmpMatchesEl) kmpMatchesEl.textContent = JSON.stringify(kmp.matches);
    if (kmpComparisonsEl) kmpComparisonsEl.textContent = String(kmp.comparisons);
    if (kmpTotalComparisonsEl) {
      kmpTotalComparisonsEl.textContent = `${kmpTrace.preprocessingComparisons} LPS + ${kmp.comparisons} scan = ${kmpTrace.totalComparisons}`;
    }

    if (zMatchesCountEl) zMatchesCountEl.textContent = String(zRes.matches.length);
    if (zMatchesEl) zMatchesEl.textContent = JSON.stringify(zRes.matches);
    if (zComparisonsEl) zComparisonsEl.textContent = String(zRes.comparisons);
    if (cmpCountsEl) cmpCountsEl.textContent = `${kmp.comparisons} / ${zRes.comparisons}`;

    if (parityStatusEl) {
      parityStatusEl.textContent = hasParity ? 'KMP = Z Parity Verified' : 'Parity Mismatch';
      parityStatusEl.className = hasParity ? 'badge badge-ok' : 'badge badge-err';
    }

    renderHighlightedText(text, pattern.length, kmp.matches);
    renderMatchBadges(kmp.matches, pattern.length);
    renderLpsTable(pattern, kmp.lps);
    renderZArray(zTrace, pattern.length);

    if (stepTruncateNoteEl) {
      stepTruncateNoteEl.textContent =
        kmpTrace.truncated || zTrace.truncated
          ? `Step playback capped at ${MAX_TRACE_STEPS} steps per engine for responsiveness; full match results above are exact.`
          : '';
    }

    renderCurrentStep();
  }

  btnRun?.addEventListener('click', runMatcher);
  textInput.addEventListener('input', runMatcher);
  patternInput.addEventListener('input', runMatcher);

  for (const btn of presetBtns) {
    btn.addEventListener('click', () => {
      const preset = PRESETS[btn.dataset.preset];
      if (!preset) return;
      textInput.value = preset.text;
      patternInput.value = preset.pattern;
      runMatcher();
    });
  }

  btnStepReset?.addEventListener('click', () => {
    stopPlayback();
    state.stepIndex = 0;
    renderCurrentStep();
  });

  btnStepPrev?.addEventListener('click', () => {
    stopPlayback();
    if (state.stepIndex > 0) {
      state.stepIndex -= 1;
      renderCurrentStep();
    }
  });

  btnStepNext?.addEventListener('click', () => {
    stopPlayback();
    if (state.stepIndex < state.totalSteps - 1) {
      state.stepIndex += 1;
      renderCurrentStep();
    }
  });

  stepSlider?.addEventListener('input', () => {
    stopPlayback();
    state.stepIndex = Number.parseInt(stepSlider.value, 10) || 0;
    renderCurrentStep();
  });

  btnStepPlay?.addEventListener('click', () => {
    if (state.timerId !== null) {
      stopPlayback();
      return;
    }
    if (state.totalSteps === 0) return;
    if (state.stepIndex >= state.totalSteps - 1) {
      state.stepIndex = 0;
      renderCurrentStep();
    }
    btnStepPlay.textContent = 'Pause';
    btnStepPlay.setAttribute('aria-pressed', 'true');
    state.timerId = window.setInterval(() => {
      if (state.stepIndex >= state.totalSteps - 1) {
        stopPlayback();
        return;
      }
      state.stepIndex += 1;
      renderCurrentStep();
    }, 450);
  });

  runMatcher();
}

if (typeof document !== 'undefined') {
  initDom();
}

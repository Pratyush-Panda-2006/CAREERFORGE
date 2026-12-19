/**
 * PULSE-WOD // Fitness Crossfit Pro Suffix Array & Kasai LCP Substring Search Engine
 *
 * Implements:
 * - O(n log n) prefix-doubling suffix array construction with coordinate compression
 *   and stable counting sort.
 * - O(n) Kasai Longest Common Prefix (LCP) array construction (LCP[0] = 0,
 *   LCP[i] = longest common prefix of suffixes SA[i - 1] and SA[i]).
 * - O(m log n) lower/upper bound binary-search substring matching.
 * - Longest repeated substring discovery and O(n) distinct substring counting.
 */

const MAX_TABLE_ROWS_DEFAULT = 250;
const MAX_SUFFIX_PREVIEW_CHARS = 96;

/**
 * Domain-tailored CrossFit WOD telemetry and benchmark string presets.
 */
export const CROSSFIT_CORPUS_PRESETS = Object.freeze({
  wodLog: {
    label: 'WOD Telemetry Log',
    corpus: 'WOD-AMRAP20//ATHLETE:MAYA-R//SPLIT:THRUSTER-21-15-9//WOD-EMOM12//ATHLETE:KAI-T//SPLIT:THRUSTER-21-15-9',
    pattern: 'THRUSTER-21-15-9',
  },
  benchmark: {
    label: 'Benchmark Splits',
    corpus: 'FRAN:21-15-9:PULLUPS-THRUSTERS|GRACE:30-CLEAN-JERK|FRAN:21-15-9:PULLUPS-THRUSTERS|ISABEL:30-SNATCH|FRAN:21-15-9:PULLUPS-THRUSTERS',
    pattern: 'FRAN:21-15-9',
  },
  heartRate: {
    label: 'HR Zone Stream',
    corpus: 'Z4-PEAK-178BPM|Z3-TEMPO-156BPM|Z4-PEAK-178BPM|Z5-REDLINE-191BPM|Z4-PEAK-178BPM',
    pattern: 'Z4-PEAK-178BPM',
  },
  banana: {
    label: 'BANANA',
    corpus: 'BANANA',
    pattern: 'ANA',
  },
  mississippi: {
    label: 'MISSISSIPPI',
    corpus: 'MISSISSIPPI',
    pattern: 'ISSI',
  },
});

/**
 * Suffix Array and Kasai LCP substring index for PULSE-WOD Fitness Crossfit Pro.
 */
export class FitnessCrossfitProSuffixIndex {
  #lcpBuilt = false;

  /**
   * @param {string} [text=''] Initial corpus text to index.
   */
  constructor(text = '') {
    if (typeof text !== 'string') {
      throw new TypeError('Corpus text must be a string.');
    }
    this.text = '';
    this.suffixArray = [];
    this.lcpArray = [];
    this.rank = [];
    this.buildSuffixArray(text);
    this.buildLcpArray();
  }

  /**
   * Builds the lexicographically sorted suffix array in O(n log n) time
   * using prefix doubling and stable counting sort.
   *
   * @param {string} text Corpus string to index.
   * @returns {number[]} Defensive copy of sorted starting indices of all suffixes.
   */
  buildSuffixArray(text) {
    if (typeof text !== 'string') {
      throw new TypeError('Corpus text must be a string.');
    }

    this.text = text;
    this.lcpArray = [];
    this.#lcpBuilt = false;

    const n = text.length;
    if (n === 0) {
      this.suffixArray = [];
      this.rank = [];
      return [];
    }
    if (n === 1) {
      this.suffixArray = [0];
      this.rank = [0];
      return [0];
    }

    // Coordinate-compress UTF-16 code units into 1..classes so 0 serves strictly
    // as the sentinel for out-of-bounds suffix offsets (i + k >= n).
    const rawCodes = new Uint16Array(n);
    for (let i = 0; i < n; i += 1) {
      rawCodes[i] = text.charCodeAt(i);
    }

    const uniqueSorted = Array.from(new Set(rawCodes)).sort((a, b) => a - b);
    const codeToRank = new Map();
    for (let i = 0; i < uniqueSorted.length; i += 1) {
      codeToRank.set(uniqueSorted[i], i + 1);
    }

    let classes = uniqueSorted.length;
    let rank = new Int32Array(n);
    let nextRank = new Int32Array(n);
    const sa = new Int32Array(n);
    const orderBySecond = new Int32Array(n);
    const counts = new Int32Array(n + 1);

    for (let i = 0; i < n; i += 1) {
      const r = codeToRank.get(rawCodes[i]);
      rank[i] = r;
      counts[r] += 1;
    }
    for (let c = 1; c <= classes; c += 1) {
      counts[c] += counts[c - 1];
    }
    for (let i = n - 1; i >= 0; i -= 1) {
      const r = rank[i];
      counts[r] -= 1;
      sa[counts[r]] = i;
    }

    for (let k = 1; k < n && classes < n; k *= 2) {
      let ptr = 0;
      for (let i = n - k; i < n; i += 1) {
        orderBySecond[ptr] = i;
        ptr += 1;
      }
      for (let i = 0; i < n; i += 1) {
        if (sa[i] >= k) {
          orderBySecond[ptr] = sa[i] - k;
          ptr += 1;
        }
      }

      counts.fill(0, 0, classes + 1);
      for (let i = 0; i < n; i += 1) {
        counts[rank[orderBySecond[i]]] += 1;
      }
      for (let c = 1; c <= classes; c += 1) {
        counts[c] += counts[c - 1];
      }
      for (let i = n - 1; i >= 0; i -= 1) {
        const idx = orderBySecond[i];
        const r = rank[idx];
        counts[r] -= 1;
        sa[counts[r]] = idx;
      }

      nextRank[sa[0]] = 1;
      classes = 1;
      for (let i = 1; i < n; i += 1) {
        const cur = sa[i];
        const prev = sa[i - 1];
        const curSecond = cur + k < n ? rank[cur + k] : 0;
        const prevSecond = prev + k < n ? rank[prev + k] : 0;
        if (rank[cur] !== rank[prev] || curSecond !== prevSecond) {
          classes += 1;
        }
        nextRank[cur] = classes;
      }

      const tmp = rank;
      rank = nextRank;
      nextRank = tmp;
    }

    this.suffixArray = Array.from(sa);
    this.rank = new Array(n);
    for (let i = 0; i < n; i += 1) {
      this.rank[this.suffixArray[i]] = i;
    }

    return this.suffixArray.slice();
  }

  /**
   * Builds the Longest Common Prefix (LCP) array in O(n) time via Kasai's algorithm.
   * Convention: lcp[0] = 0, and for i > 0, lcp[i] = LCP(suffix(SA[i - 1]), suffix(SA[i])).
   *
   * @returns {number[]} Defensive copy of the computed LCP array.
   */
  buildLcpArray() {
    const n = this.text.length;
    if (n === 0) {
      this.lcpArray = [];
      this.#lcpBuilt = true;
      return [];
    }
    if (this.suffixArray.length !== n) {
      this.buildSuffixArray(this.text);
    }
    if (n === 1) {
      this.lcpArray = [0];
      this.#lcpBuilt = true;
      return [0];
    }

    const sa = this.suffixArray;
    const rank = new Array(n);
    for (let i = 0; i < n; i += 1) {
      rank[sa[i]] = i;
    }
    this.rank = rank;

    const lcp = new Array(n).fill(0);
    let k = 0;

    for (let i = 0; i < n; i += 1) {
      const r = rank[i];
      if (r === 0) {
        k = 0;
        continue;
      }
      const prevSuffixStart = sa[r - 1];
      while (
        i + k < n &&
        prevSuffixStart + k < n &&
        this.text.charCodeAt(i + k) === this.text.charCodeAt(prevSuffixStart + k)
      ) {
        k += 1;
      }
      lcp[r] = k;
      if (k > 0) {
        k -= 1;
      }
    }

    this.lcpArray = lcp;
    this.#lcpBuilt = true;
    return lcp.slice();
  }

  /**
   * Compares the length-`pattern.length` prefix of `text.slice(suffixStart)` against `pattern`.
   * Returns < 0 if suffix < pattern, 0 if suffix starts with pattern, > 0 if suffix > pattern.
   */
  #compareSuffixPrefix(suffixStart, pattern) {
    const m = pattern.length;
    const n = this.text.length;
    let i = 0;
    while (i < m && suffixStart + i < n) {
      const a = this.text.charCodeAt(suffixStart + i);
      const b = pattern.charCodeAt(i);
      if (a !== b) {
        return a - b;
      }
      i += 1;
    }
    return i === m ? 0 : -1;
  }

  /**
   * Finds all occurrences of `pattern` in O(m log n) time using dual binary searches
   * (lower bound and upper bound) over the sorted suffix array.
   *
   * @param {string} pattern Non-empty substring pattern to search for.
   * @returns {{
   *   pattern: string,
   *   found: boolean,
   *   count: number,
   *   positions: number[],
   *   ranges: Array<{start: number, end: number}>,
   *   saRange: [number, number] | null,
   *   comparisons: number,
   *   probes: Array<{phase: string, lo: number, hi: number, mid: number, suffixStart: number, comparison: number}>
   * }}
   */
  search(pattern) {
    if (typeof pattern !== 'string') {
      throw new TypeError('Search pattern must be a string.');
    }

    const emptyResult = (comparisons = 0, probes = []) => ({
      pattern,
      found: false,
      count: 0,
      positions: [],
      ranges: [],
      saRange: null,
      comparisons,
      probes,
    });

    const n = this.text.length;
    const m = pattern.length;
    if (m === 0 || n === 0 || m > n) {
      return emptyResult();
    }

    const sa = this.suffixArray;
    const probes = [];
    let comparisons = 0;

    // 1. Lower bound: first SA row whose suffix >= pattern
    let lo = 0;
    let hi = n;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      const suffixStart = sa[mid];
      const cmp = this.#compareSuffixPrefix(suffixStart, pattern);
      comparisons += 1;
      probes.push({ phase: 'lower', lo, hi, mid, suffixStart, comparison: cmp });
      if (cmp < 0) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    const left = lo;

    if (left === n) {
      return emptyResult(comparisons, probes);
    }

    const firstCmp = this.#compareSuffixPrefix(sa[left], pattern);
    comparisons += 1;
    if (firstCmp !== 0) {
      return emptyResult(comparisons, probes);
    }

    // 2. Upper bound: first SA row in [left + 1, n) whose m-prefix > pattern
    lo = left + 1;
    hi = n;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      const suffixStart = sa[mid];
      const cmp = this.#compareSuffixPrefix(suffixStart, pattern);
      comparisons += 1;
      probes.push({ phase: 'upper', lo, hi, mid, suffixStart, comparison: cmp });
      if (cmp <= 0) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    const right = lo;

    const positions = sa.slice(left, right).sort((a, b) => a - b);
    const ranges = positions.map((start) => ({ start, end: start + m }));

    return {
      pattern,
      found: true,
      count: positions.length,
      positions,
      ranges,
      saRange: [left, right - 1],
      comparisons,
      probes,
    };
  }

  /**
   * Discovers the longest repeated substring(s) in the indexed corpus using Kasai's LCP array.
   *
   * @returns {{
   *   substring: string,
   *   length: number,
   *   positions: number[],
   *   occurrences: number,
   *   lcpRow: number,
   *   ties: Array<{substring: string, length: number, positions: number[], occurrences: number, lcpRow: number}>
   * }}
   */
  longestRepeatedSubstring() {
    if (!this.#lcpBuilt) {
      this.buildLcpArray();
    }

    const noRepeat = {
      substring: '',
      length: 0,
      positions: [],
      occurrences: 0,
      lcpRow: -1,
      ties: [],
    };

    const n = this.text.length;
    if (n < 2) {
      return noRepeat;
    }

    let maxLcp = 0;
    for (let i = 1; i < n; i += 1) {
      if (this.lcpArray[i] > maxLcp) {
        maxLcp = this.lcpArray[i];
      }
    }

    if (maxLcp === 0) {
      return noRepeat;
    }

    const ties = [];
    let i = 1;
    while (i < n) {
      if (this.lcpArray[i] !== maxLcp) {
        i += 1;
        continue;
      }
      const witnessRow = i;
      const groupPositions = [this.suffixArray[i - 1], this.suffixArray[i]];
      i += 1;
      while (i < n && this.lcpArray[i] === maxLcp) {
        groupPositions.push(this.suffixArray[i]);
        i += 1;
      }
      groupPositions.sort((a, b) => a - b);
      const start = this.suffixArray[witnessRow];
      ties.push({
        substring: this.text.slice(start, start + maxLcp),
        length: maxLcp,
        positions: groupPositions,
        occurrences: groupPositions.length,
        lcpRow: witnessRow,
      });
    }

    const primary = ties[0];
    return {
      substring: primary.substring,
      length: primary.length,
      positions: primary.positions.slice(),
      occurrences: primary.occurrences,
      lcpRow: primary.lcpRow,
      ties,
    };
  }

  /**
   * Computes the exact count of distinct non-empty substrings in O(n) time:
   * total substrings n*(n+1)/2 minus sum(LCP).
   *
   * @returns {number} Number of distinct non-empty substrings.
   */
  countDistinctSubstrings() {
    if (!this.#lcpBuilt) {
      this.buildLcpArray();
    }

    const n = this.text.length;
    if (n === 0) {
      return 0;
    }

    const total = (n * (n + 1)) / 2;
    let lcpSum = 0;
    for (let i = 0; i < n; i += 1) {
      lcpSum += this.lcpArray[i];
    }
    return total - lcpSum;
  }

  /**
   * Returns summary telemetry metrics for the current corpus index.
   *
   * @returns {{
   *   length: number,
   *   totalSubstrings: number,
   *   distinctSubstrings: number,
   *   maxLcp: number,
   *   longestRepeatedSubstring: ReturnType<FitnessCrossfitProSuffixIndex['longestRepeatedSubstring']>
   * }}
   */
  getMetrics() {
    const n = this.text.length;
    const lrs = this.longestRepeatedSubstring();
    return {
      length: n,
      totalSubstrings: (n * (n + 1)) / 2,
      distinctSubstrings: this.countDistinctSubstrings(),
      maxLcp: lrs.length,
      longestRepeatedSubstring: lrs,
    };
  }

  /**
   * Returns structured rows for rendering the sorted suffix/LCP table.
   *
   * @param {number} [maxSuffixLength=96] Maximum suffix characters to slice for preview.
   * @returns {Array<{rankIndex: number, suffixStart: number, lcp: number, fullLength: number, truncated: boolean, preview: string}>}
   */
  getTableRows(maxSuffixLength = MAX_SUFFIX_PREVIEW_CHARS) {
    if (!this.#lcpBuilt) {
      this.buildLcpArray();
    }
    const n = this.text.length;
    const rows = new Array(n);
    for (let i = 0; i < n; i += 1) {
      const start = this.suffixArray[i];
      const lcp = this.lcpArray[i];
      const fullLen = n - start;
      rows[i] = {
        rankIndex: i,
        suffixStart: start,
        lcp,
        fullLength: fullLen,
        truncated: fullLen > maxSuffixLength,
        preview: this.text.slice(start, start + maxSuffixLength),
      };
    }
    return rows;
  }
}

/* --- Interactive UI Workbench (Browser Runtime Only) --- */

function formatVisibleWhitespace(text) {
  return text.replace(/ /g, '␣').replace(/\n/g, '↵').replace(/\t/g, '⇥');
}

function renderHighlightedCorpus(doc, container, text, ranges, lrsRanges) {
  container.replaceChildren();
  if (!text.length) {
    const empty = doc.createElement('span');
    empty.className = 'corpus-empty';
    empty.textContent = '(Empty corpus — enter WOD telemetry text above or load a preset.)';
    container.append(empty);
    return;
  }

  const n = text.length;
  const activeRanges = ranges.length > 0 ? ranges : lrsRanges;
  const isPatternMode = ranges.length > 0;
  const covered = new Uint8Array(n);
  const starts = new Uint8Array(n);

  for (const { start, end } of activeRanges) {
    const clampedStart = Math.max(0, start);
    const clampedEnd = Math.min(n, end);
    if (clampedStart < clampedEnd) {
      starts[clampedStart] = 1;
      for (let i = clampedStart; i < clampedEnd; i += 1) {
        covered[i] = 1;
      }
    }
  }

  let i = 0;
  while (i < n) {
    const flag = covered[i];
    let j = i + 1;
    while (j < n && covered[j] === flag && (!flag || !starts[j])) {
      j += 1;
    }
    const slice = text.slice(i, j);
    if (flag) {
      const mark = doc.createElement('mark');
      mark.className = isPatternMode ? 'range-highlight is-pattern' : 'range-highlight is-lrs';
      if (starts[i]) {
        mark.dataset.offset = String(i);
      }
      mark.title = `${isPatternMode ? 'Match' : 'LRS'} @ index ${i}`;
      mark.textContent = slice;
      container.append(mark);
    } else {
      container.append(doc.createTextNode(slice));
    }
    i = j;
  }
}

function renderSuffixTextRuns(doc, cell, preview, truncated, lcpLen, matchLen, isMatchRow) {
  cell.replaceChildren();
  const len = preview.length;
  if (len === 0) return;

  const effectiveLcp = Math.min(lcpLen, len);
  const effectiveMatch = isMatchRow ? Math.min(matchLen, len) : 0;

  let i = 0;
  while (i < len) {
    const inLcp = i < effectiveLcp;
    const inMatch = i < effectiveMatch;
    let j = i + 1;
    while (j < len && (j < effectiveLcp) === inLcp && (j < effectiveMatch) === inMatch) {
      j += 1;
    }
    const segment = formatVisibleWhitespace(preview.slice(i, j));
    if (inMatch) {
      const mark = doc.createElement('mark');
      mark.className = inLcp ? 'suffix-seg is-match is-lcp' : 'suffix-seg is-match';
      mark.textContent = segment;
      cell.append(mark);
    } else if (inLcp) {
      const span = doc.createElement('span');
      span.className = 'suffix-seg is-lcp';
      span.textContent = segment;
      cell.append(span);
    } else {
      const span = doc.createElement('span');
      span.className = 'suffix-seg is-tail';
      span.textContent = segment;
      cell.append(span);
    }
    i = j;
  }

  if (truncated) {
    const ellipsis = doc.createElement('span');
    ellipsis.className = 'suffix-ellipsis';
    ellipsis.textContent = '…';
    cell.append(ellipsis);
  }
}

/**
 * Mounts the interactive Suffix Array & Kasai LCP workbench onto a DOM document.
 *
 * @param {Document} doc Target DOM document (or mock document in unit tests).
 * @returns {FitnessCrossfitProSuffixIndex | null} Active index engine instance or null if DOM absent.
 */
export function mountSuffixArrayApp(doc) {
  const corpusInput = doc.getElementById('corpus-input');
  if (!corpusInput) return null;

  const patternInput = doc.getElementById('pattern-input');
  const buildBtn = doc.getElementById('build-index-btn');
  const clearCorpusBtn = doc.getElementById('clear-corpus-btn');
  const searchBtn = doc.getElementById('search-btn');
  const useLrsBtn = doc.getElementById('use-lrs-btn');
  const clearPatternBtn = doc.getElementById('clear-pattern-btn');
  const onlyMatchesToggle = doc.getElementById('only-matches-toggle');
  const showAllRowsBtn = doc.getElementById('show-all-rows-btn');

  const metricLength = doc.getElementById('metric-length');
  const metricDistinct = doc.getElementById('metric-distinct');
  const metricTotal = doc.getElementById('metric-total');
  const metricMaxLcp = doc.getElementById('metric-max-lcp');
  const metricComparisons = doc.getElementById('metric-comparisons');

  const corpusPreview = doc.getElementById('corpus-preview');
  const corpusStatus = doc.getElementById('corpus-status');
  const searchStatus = doc.getElementById('search-status');
  const searchPositions = doc.getElementById('search-positions');
  const probeTrace = doc.getElementById('probe-trace');

  const lrsSubstringEl = doc.getElementById('lrs-substring');
  const lrsLengthEl = doc.getElementById('lrs-length');
  const lrsOccurrencesEl = doc.getElementById('lrs-occurrences');
  const lrsTiesEl = doc.getElementById('lrs-ties');
  const lrsInspectBtn = doc.getElementById('lrs-inspect-btn');

  const suffixTbody = doc.getElementById('suffix-tbody');
  const tableCaption = doc.getElementById('table-status');
  const presetButtons = Array.from(doc.querySelectorAll('[data-preset]'));

  const engine = new FitnessCrossfitProSuffixIndex();
  let showAllRows = false;

  const syncPresetButtons = () => {
    const activeCorpus = corpusInput.value;
    for (const btn of presetButtons) {
      const preset = CROSSFIT_CORPUS_PRESETS[btn.dataset.preset];
      btn.classList.toggle('is-active', Boolean(preset && preset.corpus === activeCorpus));
    }
  };

  const renderAll = () => {
    const text = engine.text;
    const metrics = engine.getMetrics();
    const lrs = metrics.longestRepeatedSubstring;
    const pattern = patternInput.value;
    const searchResult = engine.search(pattern);

    metricLength.textContent = String(metrics.length);
    metricDistinct.textContent = metrics.distinctSubstrings.toLocaleString('en-US');
    metricTotal.textContent = metrics.totalSubstrings.toLocaleString('en-US');
    metricMaxLcp.textContent = String(metrics.maxLcp);
    metricComparisons.textContent = pattern.length > 0 ? String(searchResult.comparisons) : '—';

    const lrsRanges = lrs.length > 0
      ? lrs.positions.map((start) => ({ start, end: start + lrs.length }))
      : [];
    renderHighlightedCorpus(doc, corpusPreview, text, searchResult.ranges, lrsRanges);

    corpusStatus.textContent = metrics.length === 0
      ? 'Corpus is empty. Enter WOD telemetry text or choose a preset.'
      : `Indexed ${metrics.length} characters into ${metrics.length} sorted suffixes (${metrics.distinctSubstrings.toLocaleString('en-US')} distinct substrings).`;

    if (lrs.length > 0) {
      lrsSubstringEl.textContent = `"${formatVisibleWhitespace(lrs.substring)}"`;
      lrsSubstringEl.classList.remove('is-empty');
      lrsLengthEl.textContent = `Length ${lrs.length}`;
      lrsOccurrencesEl.textContent = `${lrs.occurrences} occurrences @ [${lrs.positions.join(', ')}] (SA row #${lrs.lcpRow})`;
      if (lrs.ties.length > 1) {
        lrsTiesEl.hidden = false;
        lrsTiesEl.textContent = `Ties (${lrs.ties.length}): ${lrs.ties.map((t) => `"${formatVisibleWhitespace(t.substring)}"`).join(', ')}`;
      } else {
        lrsTiesEl.hidden = true;
        lrsTiesEl.textContent = '';
      }
      lrsInspectBtn.disabled = false;
      useLrsBtn.disabled = false;
    } else {
      lrsSubstringEl.textContent = 'No repeated substring';
      lrsSubstringEl.classList.add('is-empty');
      lrsLengthEl.textContent = 'Length 0';
      lrsOccurrencesEl.textContent = metrics.length < 2
        ? 'Need at least 2 characters to detect repeats.'
        : 'All characters in the corpus are unique (max LCP = 0).';
      lrsTiesEl.hidden = true;
      lrsTiesEl.textContent = '';
      lrsInspectBtn.disabled = true;
      useLrsBtn.disabled = true;
    }

    searchPositions.replaceChildren();
    probeTrace.replaceChildren();

    if (pattern.length === 0) {
      searchStatus.textContent = 'Enter a substring pattern to run O(m log n) lower/upper binary search.';
      searchStatus.className = 'search-status';
    } else if (searchResult.found) {
      const [saLo, saHi] = searchResult.saRange;
      searchStatus.textContent = `Found ${searchResult.count} match${searchResult.count === 1 ? '' : 'es'} in SA[${saLo}..${saHi}] using ${searchResult.comparisons} probe${searchResult.comparisons === 1 ? '' : 's'}.`;
      searchStatus.className = 'search-status is-hit';

      for (const pos of searchResult.positions) {
        const chip = doc.createElement('button');
        chip.type = 'button';
        chip.className = 'pos-chip';
        chip.textContent = `@ ${pos}..${pos + pattern.length}`;
        chip.title = `Scroll to SA row for offset ${pos}`;
        chip.addEventListener('click', () => {
          const targetRow = suffixTbody.querySelector(`tr[data-suffix-start="${pos}"]`);
          targetRow?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        });
        searchPositions.append(chip);
      }
    } else {
      searchStatus.textContent = `0 matches for "${pattern}" after ${searchResult.comparisons} binary-search probe${searchResult.comparisons === 1 ? '' : 's'}.`;
      searchStatus.className = 'search-status is-miss';
    }

    for (const probe of searchResult.probes) {
      const item = doc.createElement('li');
      item.className = `probe-item is-${probe.phase}`;
      const relation = probe.comparison < 0 ? '<' : probe.comparison > 0 ? '>' : '=';
      const snippet = formatVisibleWhitespace(text.slice(probe.suffixStart, probe.suffixStart + Math.max(pattern.length, 10)));
      item.textContent = `${probe.phase.toUpperCase()} [${probe.lo}, ${probe.hi}) mid=${probe.mid} SA=${probe.suffixStart} "${snippet}" ${relation} "${formatVisibleWhitespace(pattern)}"`;
      probeTrace.append(item);
    }

    suffixTbody.replaceChildren();
    const allRows = engine.getTableRows();
    const [saLo, saHi] = searchResult.saRange ?? [-1, -2];
    const onlyMatches = Boolean(onlyMatchesToggle?.checked && pattern.length > 0);
    const lcpDenom = Math.max(metrics.maxLcp, 1);

    let rowsToRender = allRows;
    if (onlyMatches) {
      rowsToRender = searchResult.found ? allRows.slice(saLo, saHi + 1) : [];
    } else if (!showAllRows && allRows.length > MAX_TABLE_ROWS_DEFAULT) {
      const slice = allRows.slice(0, MAX_TABLE_ROWS_DEFAULT);
      if (searchResult.found && saHi >= MAX_TABLE_ROWS_DEFAULT) {
        const extra = allRows.slice(Math.max(MAX_TABLE_ROWS_DEFAULT, saLo), saHi + 1);
        rowsToRender = slice.concat(extra);
      } else {
        rowsToRender = slice;
      }
    }

    if (showAllRowsBtn) {
      showAllRowsBtn.hidden = onlyMatches || allRows.length <= MAX_TABLE_ROWS_DEFAULT || showAllRows;
    }

    if (rowsToRender.length === 0) {
      const emptyRow = doc.createElement('tr');
      emptyRow.className = 'empty-table-row';
      const td = doc.createElement('td');
      td.colSpan = 4;
      td.textContent = onlyMatches
        ? 'No suffix array rows match the active search pattern.'
        : 'Enter corpus text to populate the sorted suffix and Kasai LCP table.';
      emptyRow.append(td);
      suffixTbody.append(emptyRow);
    } else {
      const fragment = doc.createDocumentFragment();
      for (const row of rowsToRender) {
        const isMatchRow = searchResult.found && row.rankIndex >= saLo && row.rankIndex <= saHi;
        const isLrsPeak = metrics.maxLcp > 0 && row.lcp === metrics.maxLcp;
        const isLrsPair = metrics.maxLcp > 0 && (
          row.lcp === metrics.maxLcp ||
          (row.rankIndex + 1 < allRows.length && allRows[row.rankIndex + 1].lcp === metrics.maxLcp)
        );

        const tr = doc.createElement('tr');
        tr.dataset.rankIndex = String(row.rankIndex);
        tr.dataset.suffixStart = String(row.suffixStart);
        tr.className = 'suffix-row';
        if (isMatchRow) tr.classList.add('is-match');
        if (isLrsPeak) tr.classList.add('is-lrs-peak');
        else if (isLrsPair) tr.classList.add('is-lrs-witness');

        const tdRank = doc.createElement('td');
        tdRank.className = 'col-rank';
        tdRank.textContent = String(row.rankIndex);

        const tdSa = doc.createElement('td');
        tdSa.className = 'col-sa';
        tdSa.textContent = String(row.suffixStart);

        const tdLcp = doc.createElement('td');
        tdLcp.className = 'col-lcp';
        const lcpWrap = doc.createElement('div');
        lcpWrap.className = 'lcp-cell';
        const lcpNum = doc.createElement('span');
        lcpNum.className = 'lcp-value';
        lcpNum.textContent = String(row.lcp);
        const lcpTrack = doc.createElement('div');
        lcpTrack.className = 'lcp-bar-track';
        lcpTrack.setAttribute('aria-hidden', 'true');
        const lcpFill = doc.createElement('div');
        lcpFill.className = isLrsPeak ? 'lcp-bar-fill is-peak' : 'lcp-bar-fill';
        const widthPct = metrics.maxLcp > 0 ? Math.round((row.lcp / lcpDenom) * 100) : 0;
        lcpFill.style.width = `${widthPct}%`;
        lcpTrack.append(lcpFill);
        lcpWrap.append(lcpNum, lcpTrack);
        tdLcp.append(lcpWrap);

        const tdSuffix = doc.createElement('td');
        tdSuffix.className = 'col-suffix';
        renderSuffixTextRuns(doc, tdSuffix, row.preview, row.truncated, row.lcp, pattern.length, isMatchRow);

        tr.append(tdRank, tdSa, tdLcp, tdSuffix);
        fragment.append(tr);
      }
      suffixTbody.append(fragment);
    }

    if (tableCaption) {
      tableCaption.textContent = rowsToRender.length < allRows.length && !onlyMatches
        ? `Showing ${rowsToRender.length} of ${allRows.length} sorted suffixes`
        : `${rowsToRender.length} sorted suffix row${rowsToRender.length === 1 ? '' : 's'}`;
    }
  };

  const syncIndexAndRender = () => {
    syncPresetButtons();
    engine.buildSuffixArray(corpusInput.value);
    engine.buildLcpArray();
    renderAll();
  };

  corpusInput.addEventListener('input', () => {
    showAllRows = false;
    syncIndexAndRender();
  });

  buildBtn?.addEventListener('click', () => {
    showAllRows = false;
    syncIndexAndRender();
  });

  clearCorpusBtn?.addEventListener('click', () => {
    corpusInput.value = '';
    patternInput.value = '';
    showAllRows = false;
    syncIndexAndRender();
    corpusInput.focus();
  });

  patternInput.addEventListener('input', renderAll);
  searchBtn?.addEventListener('click', renderAll);

  clearPatternBtn?.addEventListener('click', () => {
    patternInput.value = '';
    renderAll();
    patternInput.focus();
  });

  const applyLrsToSearch = () => {
    const lrs = engine.longestRepeatedSubstring();
    if (lrs.length > 0) {
      patternInput.value = lrs.substring;
      renderAll();
    }
  };

  useLrsBtn?.addEventListener('click', applyLrsToSearch);
  lrsInspectBtn?.addEventListener('click', applyLrsToSearch);
  onlyMatchesToggle?.addEventListener('change', renderAll);
  showAllRowsBtn?.addEventListener('click', () => {
    showAllRows = true;
    renderAll();
  });

  for (const btn of presetButtons) {
    btn.addEventListener('click', () => {
      const preset = CROSSFIT_CORPUS_PRESETS[btn.dataset.preset];
      if (!preset) return;
      corpusInput.value = preset.corpus;
      patternInput.value = preset.pattern;
      showAllRows = false;
      syncIndexAndRender();
    });
  }

  if (!corpusInput.value) {
    const initial = CROSSFIT_CORPUS_PRESETS.wodLog;
    corpusInput.value = initial.corpus;
    if (!patternInput.value) {
      patternInput.value = initial.pattern;
    }
  }

  syncIndexAndRender();
  return engine;
}

if (typeof document !== 'undefined') {
  mountSuffixArrayApp(document);
}

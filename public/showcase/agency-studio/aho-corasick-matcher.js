/**
 * Aetheria Studio — Aho-Corasick Multi-Pattern String Search Automaton & Highlighter
 *
 * Implements a deterministic finite-state pattern matching machine with:
 *   1. Prefix Trie construction over all dictionary keywords
 *   2. BFS failure-link computation (fail) for O(n) single-pass traversal
 *   3. Dictionary-suffix compression links (dictSuffix) for O(1)-per-match output emission
 *   4. Overlap-aware text segmentation & safe DOM highlighting (no innerHTML sinks)
 *
 * Overall complexity: O(n + m + z)
 *   n = target text length, m = sum of pattern lengths, z = total reported matches.
 */

export const HIGHLIGHT_PALETTE_SIZE = 10;

export const AGENCY_STUDIO_PRESETS = Object.freeze({
  classic: {
    id: 'classic',
    label: 'Classic Overlaps',
    description: 'Textbook overlapping suffix chain ("ushers" -> she, he, hers).',
    patterns: ['he', 'she', 'hers', 'his'],
    text: 'ushers',
  },
  nested: {
    id: 'nested',
    label: 'Prefix & Suffix Chain',
    description: 'Multi-hop failure & dictionary-suffix links across overlapping prefixes.',
    patterns: ['a', 'ab', 'bab', 'bc', 'bca', 'c', 'caa', 'abcc'],
    text: 'abccabcaaabcc',
  },
  agency: {
    id: 'agency',
    label: 'Brand & Copy Guard',
    description: 'Agency Studio editorial QA scanning claims, banned clichés, and design tokens.',
    patterns: [
      'Aetheria',
      'aetheria',
      'synergy',
      'synergistic',
      'AI-powered',
      'AI',
      'liquid',
      'design system',
      'design',
      'system',
      'guarantee',
      '100%',
      'pixel-perfect',
      'pixel',
      'latency',
      'zero-latency',
    ],
    text:
      'Aetheria engineers liquid design system tokens with zero-latency rendering. ' +
      'Never promise 100% guarantee or generic synergistic AI-powered buzzwords; ' +
      'instead prove pixel-perfect craft and measurable latency budgets.',
  },
  stress250: {
    id: 'stress250',
    label: '260-Keyword Stress Dict',
    description: 'Hundreds of technical, telemetry, and overlapping affix patterns in one pass.',
    patterns: buildStressKeywordCatalog(260),
    text: buildStressSampleText(18),
  },
});

function createNode(id, char = '', parent = -1, depth = 0) {
  return {
    id,
    char,
    parent,
    depth,
    next: new Map(),
    fail: 0,
    dictSuffix: -1,
    outputs: [],
  };
}

function normalizeChar(ch, caseSensitive) {
  if (caseSensitive) return ch;
  const lower = ch.toLowerCase();
  // Preserve 1:1 UTF-16 code unit indexing so match offsets slice the original text accurately.
  return lower.length === 1 ? lower : ch;
}

function normalizeKey(str, caseSensitive) {
  if (caseSensitive) return str;
  let out = '';
  for (let i = 0; i < str.length; i += 1) {
    out += normalizeChar(str[i], false);
  }
  return out;
}

function buildStressKeywordCatalog(targetCount = 260) {
  const roots = [
    'render',
    'mesh',
    'token',
    'cache',
    'graph',
    'route',
    'stream',
    'shader',
    'vector',
    'matrix',
    'signal',
    'frame',
    'batch',
    'queue',
    'atlas',
    'bloom',
    'pulse',
    'synth',
    'probe',
    'vault',
    'canvas',
    'layout',
    'spline',
    'ripple',
    'kernel',
    'tensor',
    'bridge',
    'daemon',
    'ledger',
    'beacon',
  ];
  const suffixes = ['', 's', 'ed', 'er', 'ing', 'ize', 'Core', 'Node', 'Sync', 'Link', 'Guard', 'Flow', 'Map'];
  const prefixes = ['', 'auto-', 'edge-', 'meta-'];
  const keywords = new Set(['he', 'she', 'hers', 'his', 'a', 'ab', 'abc', 'bc', 'c']);
  for (const pfx of prefixes) {
    for (const root of roots) {
      for (const sfx of suffixes) {
        keywords.add(`${pfx}${root}${sfx}`);
        if (keywords.size >= targetCount) break;
      }
      if (keywords.size >= targetCount) break;
    }
    if (keywords.size >= targetCount) break;
  }
  return Array.from(keywords).slice(0, targetCount);
}

function buildStressSampleText(repeatBlocks = 18) {
  const segments = [
    'Aetheria renderCore dispatches batchSync frames through a lock-free queueNode.',
    'Each vectorFlow shaderLink verifies cacheGuard invariants while ushers inspect meshAtlas.',
    'During high-throughput streamPulse bursts, routeMap and graphLink re-index tokenBloom.',
    'Nested probes test abccab and she-hers-his overlaps under sustained synthGuard telemetry.',
  ];
  const parts = [];
  for (let i = 0; i < repeatBlocks; i += 1) {
    parts.push(segments[i % segments.length]);
  }
  return parts.join(' ');
}

export function generateStressDataset(keywordCount = 280, textLength = 60000) {
  const patterns = buildStressKeywordCatalog(keywordCount);
  const block = buildStressSampleText(4);
  const repeats = Math.max(1, Math.ceil(textLength / (block.length + 1)));
  const chunks = [];
  for (let i = 0; i < repeats; i += 1) {
    chunks.push(block);
  }
  const text = chunks.join(' ').slice(0, textLength);
  return { patterns, text };
}

export class AgencyStudioAhoCorasick {
  /**
   * @param {{ caseSensitive?: boolean }} [options]
   */
  constructor(options = {}) {
    this.caseSensitive = options.caseSensitive !== false;
    this.nodes = [createNode(0, '', -1, 0)];
    this.patterns = [];
    this.patternKeys = new Set();
    this.totalPatternChars = 0;
    this.built = false;
  }

  /**
   * Inserts a non-empty keyword into the prefix trie.
   * Empty or non-string patterns are safely ignored.
   * @param {string} pattern
   * @returns {boolean} True when newly inserted; false if guarded or already present.
   */
  addPattern(pattern) {
    if (typeof pattern !== 'string' || pattern.length === 0) {
      return false;
    }

    const key = normalizeKey(pattern, this.caseSensitive);
    if (this.patternKeys.has(key)) {
      return false;
    }

    let state = 0;
    for (let i = 0; i < key.length; i += 1) {
      const ch = key[i];
      let nextState = this.nodes[state].next.get(ch);
      if (nextState === undefined) {
        nextState = this.nodes.length;
        this.nodes.push(createNode(nextState, ch, state, this.nodes[state].depth + 1));
        this.nodes[state].next.set(ch, nextState);
      }
      state = nextState;
    }

    this.nodes[state].outputs.push(pattern);
    this.patternKeys.add(key);
    this.patterns.push(pattern);
    this.totalPatternChars += pattern.length;
    this.built = false;
    return true;
  }

  /**
   * Batch-inserts an iterable of keyword patterns.
   * @param {Iterable<string>} patterns
   * @returns {{ added: number, skipped: number, total: number }}
   */
  addPatterns(patterns) {
    let added = 0;
    let skipped = 0;
    if (patterns && typeof patterns[Symbol.iterator] === 'function') {
      for (const pattern of patterns) {
        if (this.addPattern(pattern)) {
          added += 1;
        } else {
          skipped += 1;
        }
      }
    }
    return { added, skipped, total: this.patterns.length };
  }

  /**
   * Removes a pattern (if present) and compacts the trie cleanly.
   * @param {string} pattern
   * @returns {boolean}
   */
  removePattern(pattern) {
    if (typeof pattern !== 'string' || pattern.length === 0) {
      return false;
    }
    const key = normalizeKey(pattern, this.caseSensitive);
    if (!this.patternKeys.has(key)) {
      return false;
    }
    const remaining = this.patterns.filter((p) => normalizeKey(p, this.caseSensitive) !== key);
    this.clear();
    this.addPatterns(remaining);
    return true;
  }

  /**
   * Resets the automaton back to an empty single-root trie.
   */
  clear() {
    this.nodes = [createNode(0, '', -1, 0)];
    this.patterns = [];
    this.patternKeys.clear();
    this.totalPatternChars = 0;
    this.built = false;
  }

  /**
   * Runs Breadth-First Search (BFS) from root to compute failure links (fail)
   * and dictionary-suffix compression links (dictSuffix) in O(m) time.
   * Terminal output arrays are NOT copied across states; matches along suffix chains
   * are emitted in O(1) per match via dictSuffix traversal during search().
   * @returns {ReturnType<AgencyStudioAhoCorasick['getAutomatonStats']>}
   */
  buildFailureLinks() {
    this.nodes[0].fail = 0;
    this.nodes[0].dictSuffix = -1;

    const queue = [];
    for (const childId of this.nodes[0].next.values()) {
      const child = this.nodes[childId];
      child.fail = 0;
      child.dictSuffix = -1;
      queue.push(childId);
    }

    let head = 0;
    while (head < queue.length) {
      const currId = queue[head];
      head += 1;
      const currNode = this.nodes[currId];

      for (const [ch, nextId] of currNode.next.entries()) {
        let fallback = currNode.fail;
        while (fallback !== 0 && !this.nodes[fallback].next.has(ch)) {
          fallback = this.nodes[fallback].fail;
        }

        const candidate = this.nodes[fallback].next.get(ch) ?? 0;
        const failTarget = candidate === nextId ? 0 : candidate;
        const nextNode = this.nodes[nextId];
        nextNode.fail = failTarget;

        const failNode = this.nodes[failTarget];
        nextNode.dictSuffix = failNode.outputs.length > 0 ? failTarget : failNode.dictSuffix;

        queue.push(nextId);
      }
    }

    this.built = true;
    return this.getAutomatonStats();
  }

  /**
   * Scans the target text in a single O(n + z) pass and returns all occurrences
   * (including overlapping, prefix, and nested suffix matches).
   * @param {string} text
   * @returns {Array<{ pattern: string, index: number, end: number }>}
   */
  search(text) {
    if (typeof text !== 'string' || text.length === 0 || this.patterns.length === 0) {
      return [];
    }
    if (!this.built) {
      this.buildFailureLinks();
    }

    const matches = [];
    const nodes = this.nodes;
    const caseSensitive = this.caseSensitive;
    let state = 0;

    for (let i = 0; i < text.length; i += 1) {
      const ch = caseSensitive ? text[i] : normalizeChar(text[i], false);
      while (state !== 0 && !nodes[state].next.has(ch)) {
        state = nodes[state].fail;
      }
      state = nodes[state].next.get(ch) ?? 0;

      const directOutputs = nodes[state].outputs;
      for (let k = 0; k < directOutputs.length; k += 1) {
        const pattern = directOutputs[k];
        matches.push({
          pattern,
          index: i - pattern.length + 1,
          end: i + 1,
        });
      }

      let suffixState = nodes[state].dictSuffix;
      while (suffixState !== -1) {
        const suffixOutputs = nodes[suffixState].outputs;
        for (let k = 0; k < suffixOutputs.length; k += 1) {
          const pattern = suffixOutputs[k];
          matches.push({
            pattern,
            index: i - pattern.length + 1,
            end: i + 1,
          });
        }
        suffixState = nodes[suffixState].dictSuffix;
      }
    }

    return matches;
  }

  /**
   * Executes a single-pass search while capturing algorithmic telemetry
   * (failure hops, dict-suffix emissions, overlap counts, timing, and optional trace).
   * @param {string} text
   * @param {{ collectTrace?: boolean, maxTraceSteps?: number }} [options]
   */
  searchWithMetrics(text, options = {}) {
    const collectTrace = Boolean(options.collectTrace);
    const maxTraceSteps = Number.isInteger(options.maxTraceSteps) ? options.maxTraceSteps : 240;

    const startTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (typeof text !== 'string' || text.length === 0 || this.patterns.length === 0) {
      const endTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
      return {
        matches: [],
        detailedMatches: [],
        frequencies: computeMatchFrequencies([], this.patterns),
        trace: [],
        stats: {
          textLength: typeof text === 'string' ? text.length : 0,
          matchCount: 0,
          uniqueMatchedPatterns: 0,
          overlapCount: 0,
          stateTransitions: 0,
          failureHops: 0,
          dictSuffixEmissions: 0,
          durationMs: Math.max(0, endTime - startTime),
        },
      };
    }

    if (!this.built) {
      this.buildFailureLinks();
    }

    const matches = [];
    const detailedMatches = [];
    const trace = [];
    const nodes = this.nodes;
    const caseSensitive = this.caseSensitive;
    let state = 0;
    let failureHops = 0;
    let dictSuffixEmissions = 0;
    let overlapCount = 0;
    let maxPrevEnd = -1;

    for (let i = 0; i < text.length; i += 1) {
      const rawChar = text[i];
      const ch = caseSensitive ? rawChar : normalizeChar(rawChar, false);
      const fromState = state;
      let stepHops = 0;

      while (state !== 0 && !nodes[state].next.has(ch)) {
        state = nodes[state].fail;
        stepHops += 1;
      }
      failureHops += stepHops;
      state = nodes[state].next.get(ch) ?? 0;

      const stepEmissions = [];
      const directOutputs = nodes[state].outputs;
      for (let k = 0; k < directOutputs.length; k += 1) {
        const pattern = directOutputs[k];
        const index = i - pattern.length + 1;
        const end = i + 1;
        if (index < maxPrevEnd) overlapCount += 1;
        if (end > maxPrevEnd) maxPrevEnd = end;
        matches.push({ pattern, index, end });
        detailedMatches.push({ pattern, index, end, stateId: state, viaDictSuffix: false });
        stepEmissions.push({ pattern, index, end, viaDictSuffix: false, stateId: state });
      }

      let suffixState = nodes[state].dictSuffix;
      while (suffixState !== -1) {
        const suffixOutputs = nodes[suffixState].outputs;
        for (let k = 0; k < suffixOutputs.length; k += 1) {
          const pattern = suffixOutputs[k];
          const index = i - pattern.length + 1;
          const end = i + 1;
          if (index < maxPrevEnd) overlapCount += 1;
          if (end > maxPrevEnd) maxPrevEnd = end;
          dictSuffixEmissions += 1;
          matches.push({ pattern, index, end });
          detailedMatches.push({ pattern, index, end, stateId: suffixState, viaDictSuffix: true });
          stepEmissions.push({ pattern, index, end, viaDictSuffix: true, stateId: suffixState });
        }
        suffixState = nodes[suffixState].dictSuffix;
      }

      if (collectTrace && trace.length < maxTraceSteps) {
        trace.push({
          pos: i,
          char: rawChar,
          fromState,
          toState: state,
          failureHops: stepHops,
          dictSuffixTarget: nodes[state].dictSuffix,
          emissions: stepEmissions,
        });
      }
    }

    const endTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const frequencies = computeMatchFrequencies(matches, this.patterns);
    const uniqueMatchedPatterns = frequencies.filter((entry) => entry.count > 0).length;

    return {
      matches,
      detailedMatches,
      frequencies,
      trace,
      stats: {
        textLength: text.length,
        matchCount: matches.length,
        uniqueMatchedPatterns,
        overlapCount,
        stateTransitions: text.length,
        failureHops,
        dictSuffixEmissions,
        durationMs: Math.max(0, endTime - startTime),
      },
    };
  }

  /**
   * Reconstructs the trie path string for a given state ID.
   * @param {number} stateId
   * @returns {string}
   */
  getStatePrefix(stateId) {
    if (!Number.isInteger(stateId) || stateId < 0 || stateId >= this.nodes.length) {
      return '';
    }
    const chars = [];
    let curr = stateId;
    while (curr > 0) {
      chars.push(this.nodes[curr].char);
      curr = this.nodes[curr].parent;
    }
    chars.reverse();
    return chars.join('');
  }

  /**
   * Summarizes structural metrics of the built trie, failure links, and dict-suffix links.
   */
  getAutomatonStats() {
    let edgeCount = 0;
    let maxDepth = 0;
    let rootFailCount = 0;
    let nonRootFailCount = 0;
    let dictSuffixCount = 0;
    let terminalStateCount = 0;

    for (let i = 0; i < this.nodes.length; i += 1) {
      const node = this.nodes[i];
      edgeCount += node.next.size;
      if (node.depth > maxDepth) maxDepth = node.depth;
      if (node.outputs.length > 0) terminalStateCount += 1;
      if (i > 0) {
        if (node.fail > 0) nonRootFailCount += 1;
        else rootFailCount += 1;
        if (node.dictSuffix !== -1) dictSuffixCount += 1;
      }
    }

    return {
      stateCount: this.nodes.length,
      edgeCount,
      patternCount: this.patterns.length,
      totalPatternChars: this.totalPatternChars,
      maxDepth,
      rootFailCount,
      nonRootFailCount,
      dictSuffixCount,
      terminalStateCount,
      built: this.built,
    };
  }

  /**
   * Returns inspectable state table rows for the failure-link & dict-suffix panel.
   * @param {{ filter?: 'all'|'non-root-fail'|'dict-suffix'|'terminal', limit?: number }} [options]
   */
  getStateTable(options = {}) {
    const filter = options.filter ?? 'all';
    const limit = Number.isInteger(options.limit) && options.limit > 0 ? options.limit : 250;
    const prefixCache = new Array(this.nodes.length);
    prefixCache[0] = 'ε';
    for (let i = 1; i < this.nodes.length; i += 1) {
      const node = this.nodes[i];
      const parentPrefix = node.parent === 0 ? '' : prefixCache[node.parent];
      prefixCache[i] = parentPrefix + node.char;
    }

    const rows = [];
    for (let i = 0; i < this.nodes.length; i += 1) {
      const node = this.nodes[i];
      if (filter === 'non-root-fail' && !(i > 0 && node.fail > 0)) continue;
      if (filter === 'dict-suffix' && node.dictSuffix === -1) continue;
      if (filter === 'terminal' && node.outputs.length === 0) continue;

      rows.push({
        id: node.id,
        char: node.char,
        depth: node.depth,
        prefix: prefixCache[i],
        fail: node.fail,
        failPrefix: prefixCache[node.fail],
        dictSuffix: node.dictSuffix,
        dictSuffixPrefix: node.dictSuffix === -1 ? null : prefixCache[node.dictSuffix],
        outputs: [...node.outputs],
        transitions: Array.from(node.next.entries()).map(([ch, target]) => ({ ch, target })),
      });
      if (rows.length >= limit) break;
    }
    return rows;
  }
}

/**
 * Computes per-pattern match frequencies and stable deterministic color slot indices.
 * @param {Array<{ pattern: string, index: number, end: number }>} matches
 * @param {string[]} [dictionary]
 */
export function computeMatchFrequencies(matches, dictionary = []) {
  const colorByPattern = new Map();
  const counts = new Map();
  const firstIndex = new Map();

  for (let i = 0; i < dictionary.length; i += 1) {
    const p = dictionary[i];
    if (!colorByPattern.has(p)) {
      colorByPattern.set(p, colorByPattern.size % HIGHLIGHT_PALETTE_SIZE);
      counts.set(p, 0);
      firstIndex.set(p, -1);
    }
  }

  for (let i = 0; i < matches.length; i += 1) {
    const m = matches[i];
    if (!colorByPattern.has(m.pattern)) {
      colorByPattern.set(m.pattern, colorByPattern.size % HIGHLIGHT_PALETTE_SIZE);
    }
    counts.set(m.pattern, (counts.get(m.pattern) ?? 0) + 1);
    const prev = firstIndex.get(m.pattern);
    if (prev === undefined || prev === -1 || m.index < prev) {
      firstIndex.set(m.pattern, m.index);
    }
  }

  const entries = [];
  for (const [pattern, count] of counts.entries()) {
    entries.push({
      pattern,
      count,
      firstIndex: firstIndex.get(pattern) ?? -1,
      colorIndex: colorByPattern.get(pattern) ?? 0,
    });
  }

  entries.sort((a, b) => b.count - a.count || a.pattern.localeCompare(b.pattern));
  return entries;
}

/**
 * Splits target text into atomic non-overlapping boundary slices where each slice
 * carries all matching patterns covering that exact character span.
 * Runs in O(n_slices + z log z) via boundary sweep-line.
 *
 * @param {string} text
 * @param {Array<{ pattern: string, index: number, end: number }>} matches
 */
export function buildHighlightSegments(text, matches) {
  if (typeof text !== 'string' || text.length === 0) {
    return [];
  }
  if (!Array.isArray(matches) || matches.length === 0) {
    return [
      {
        start: 0,
        end: text.length,
        text,
        patterns: [],
        matches: [],
        isMatch: false,
        isOverlap: false,
      },
    ];
  }

  const events = [];
  const boundariesSet = new Set([0, text.length]);

  for (let i = 0; i < matches.length; i += 1) {
    const m = matches[i];
    if (!m || typeof m.pattern !== 'string') continue;
    const start = Math.max(0, Math.min(text.length, m.index));
    const end = Math.max(0, Math.min(text.length, m.end));
    if (end <= start) continue;

    boundariesSet.add(start);
    boundariesSet.add(end);
    const entry = { pattern: m.pattern, index: start, end };
    events.push({ pos: start, delta: 1, id: i, match: entry });
    events.push({ pos: end, delta: -1, id: i, match: entry });
  }

  if (events.length === 0) {
    return [
      {
        start: 0,
        end: text.length,
        text,
        patterns: [],
        matches: [],
        isMatch: false,
        isOverlap: false,
      },
    ];
  }

  const boundaries = Array.from(boundariesSet).sort((a, b) => a - b);
  events.sort((a, b) => a.pos - b.pos || a.delta - b.delta);

  const active = new Map();
  let evIdx = 0;
  const segments = [];

  for (let i = 0; i < boundaries.length - 1; i += 1) {
    const segStart = boundaries[i];
    const segEnd = boundaries[i + 1];

    while (evIdx < events.length && events[evIdx].pos <= segStart) {
      const ev = events[evIdx];
      if (ev.delta > 0) active.set(ev.id, ev.match);
      else active.delete(ev.id);
      evIdx += 1;
    }

    const activeMatches = Array.from(active.values());
    const uniquePatterns = [];
    const seenPatterns = new Set();
    for (let k = 0; k < activeMatches.length; k += 1) {
      const p = activeMatches[k].pattern;
      if (!seenPatterns.has(p)) {
        seenPatterns.add(p);
        uniquePatterns.push(p);
      }
    }

    segments.push({
      start: segStart,
      end: segEnd,
      text: text.slice(segStart, segEnd),
      patterns: uniquePatterns,
      matches: activeMatches,
      isMatch: activeMatches.length > 0,
      isOverlap: activeMatches.length > 1,
    });
  }

  return segments;
}

/**
 * Parses comma- or newline-delimited keyword dictionary entries while preserving
 * embedded spaces inside multi-word phrases and discarding empty lines.
 * @param {string} raw
 * @returns {string[]}
 */
export function parseDictionaryInput(raw) {
  if (typeof raw !== 'string' || raw.length === 0) return [];
  return raw
    .split(/[\n,]+/)
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

/* ============================================================================
 * Browser UI Controller (only activates when DOM is present)
 * Uses pure createElement / textContent rendering to guarantee zero XSS sinks.
 * ============================================================================ */
if (typeof document !== 'undefined') {
  const MAX_HIGHLIGHT_RENDER_CHARS = 35000;
  const MAX_OCCURRENCE_CHIPS = 180;

  const els = {
    dictInput: document.getElementById('ac-dict-input'),
    quickAddInput: document.getElementById('ac-quick-add'),
    quickAddBtn: document.getElementById('ac-quick-add-btn'),
    textInput: document.getElementById('ac-text-input'),
    caseSensitiveCheck: document.getElementById('ac-case-sensitive'),
    liveScanCheck: document.getElementById('ac-live-scan'),
    buildScanBtn: document.getElementById('ac-scan-btn'),
    clearDictBtn: document.getElementById('ac-clear-dict-btn'),
    stressTextBtn: document.getElementById('ac-stress-text-btn'),
    presetButtons: document.querySelectorAll('[data-preset]'),
    freqChips: document.getElementById('ac-freq-chips'),
    filterBanner: document.getElementById('ac-filter-banner'),
    clearFilterBtn: document.getElementById('ac-clear-filter-btn'),
    highlightOutput: document.getElementById('ac-highlight-output'),
    occurrenceList: document.getElementById('ac-occurrence-list'),
    occurrenceMeta: document.getElementById('ac-occurrence-meta'),
    renderFullBtn: document.getElementById('ac-render-full-btn'),
    stateTableBody: document.getElementById('ac-state-table-body'),
    stateFilterTabs: document.querySelectorAll('[data-state-filter]'),
    traceList: document.getElementById('ac-trace-list'),
    traceToggle: document.getElementById('ac-trace-toggle'),
    metricStates: document.getElementById('metric-states'),
    metricStatesSub: document.getElementById('metric-states-sub'),
    metricPatterns: document.getElementById('metric-patterns'),
    metricPatternsSub: document.getElementById('metric-patterns-sub'),
    metricFailureLinks: document.getElementById('metric-failure-links'),
    metricFailureLinksSub: document.getElementById('metric-failure-links-sub'),
    metricMatches: document.getElementById('metric-matches'),
    metricMatchesSub: document.getElementById('metric-matches-sub'),
    statusBanner: document.getElementById('ac-status-banner'),
    statusMsg: document.getElementById('ac-status-msg'),
  };

  if (els.dictInput && els.textInput && els.highlightOutput) {
    const uiState = {
      selectedPattern: null,
      stateFilter: 'all',
      forceFullHighlight: false,
      lastResult: null,
      lastAutomaton: null,
      lastStats: null,
    };

    const createEl = (tag, className, text) => {
      const node = document.createElement(tag);
      if (className) node.className = className;
      if (text !== undefined) node.textContent = text;
      return node;
    };

    const setStatus = (message, tone = 'info') => {
      if (els.statusMsg) els.statusMsg.textContent = message;
      if (els.statusBanner) els.statusBanner.dataset.tone = tone;
    };

    const renderSummaryCards = (autoStats, scanStats) => {
      if (els.metricStates) {
        els.metricStates.textContent = `${autoStats.stateCount} States`;
        els.metricStatesSub.textContent = `${autoStats.edgeCount} goto edges · max depth ${autoStats.maxDepth}`;
      }
      if (els.metricPatterns) {
        els.metricPatterns.textContent = `${autoStats.patternCount} Keywords`;
        els.metricPatternsSub.textContent = `m = ${autoStats.totalPatternChars} chars · ${autoStats.terminalStateCount} terminals`;
      }
      if (els.metricFailureLinks) {
        els.metricFailureLinks.textContent = `${autoStats.nonRootFailCount} / ${autoStats.dictSuffixCount}`;
        els.metricFailureLinksSub.textContent = `${autoStats.nonRootFailCount} non-root fail · ${autoStats.dictSuffixCount} dict-suffix`;
      }
      if (els.metricMatches) {
        els.metricMatches.textContent = `${scanStats.matchCount} Hits`;
        els.metricMatchesSub.textContent =
          `n = ${scanStats.textLength} · ${scanStats.overlapCount} overlaps · ${scanStats.failureHops} hops · ${scanStats.durationMs.toFixed(2)} ms`;
      }
    };

    const renderFrequencyChips = (frequencies) => {
      if (!els.freqChips) return;
      els.freqChips.replaceChildren();

      if (frequencies.length === 0) {
        els.freqChips.appendChild(
          createEl('span', 'empty-note', 'No active keywords. Add patterns in the dictionary editor.')
        );
        return;
      }

      const maxChips = 120;
      const visible = frequencies.slice(0, maxChips);
      for (const item of visible) {
        const chip = createEl('button', `freq-chip ac-chip-color-${item.colorIndex}`);
        chip.type = 'button';
        if (item.count === 0) chip.classList.add('is-zero');
        if (uiState.selectedPattern === item.pattern) chip.classList.add('is-active');
        chip.setAttribute('aria-pressed', String(uiState.selectedPattern === item.pattern));

        const dot = createEl('span', `swatch ac-swatch-${item.colorIndex}`);
        dot.setAttribute('aria-hidden', 'true');
        const label = createEl('span', 'freq-label', item.pattern);
        const count = createEl('span', 'freq-count', `×${item.count}`);

        chip.append(dot, label, count);
        chip.addEventListener('click', () => {
          uiState.selectedPattern = uiState.selectedPattern === item.pattern ? null : item.pattern;
          renderAllViews();
        });
        els.freqChips.appendChild(chip);
      }

      if (frequencies.length > maxChips) {
        els.freqChips.appendChild(
          createEl('span', 'empty-note', `+${frequencies.length - maxChips} more keywords in trie`)
        );
      }
    };

    const renderHighlightedText = (text, matches, colorMap) => {
      els.highlightOutput.replaceChildren();

      if (!text) {
        els.highlightOutput.appendChild(
          createEl('p', 'empty-note', 'Enter target text to visualize single-pass Aho-Corasick matches.')
        );
        if (els.renderFullBtn) els.renderFullBtn.hidden = true;
        return;
      }

      const truncated = !uiState.forceFullHighlight && text.length > MAX_HIGHLIGHT_RENDER_CHARS;
      const displayText = truncated ? text.slice(0, MAX_HIGHLIGHT_RENDER_CHARS) : text;
      const displayMatches = truncated
        ? matches.filter((m) => m.index < MAX_HIGHLIGHT_RENDER_CHARS).map((m) => ({
            ...m,
            end: Math.min(m.end, MAX_HIGHLIGHT_RENDER_CHARS),
          }))
        : matches;

      if (els.renderFullBtn) {
        els.renderFullBtn.hidden = !truncated;
      }

      if (els.filterBanner) {
        const activeFilter = uiState.selectedPattern;
        els.filterBanner.hidden = !activeFilter;
        if (activeFilter) {
          const textNode = els.filterBanner.querySelector('[data-filter-text]');
          if (textNode) textNode.textContent = `Filtering highlight focus: "${activeFilter}"`;
        }
      }

      const segments = buildHighlightSegments(displayText, displayMatches);
      const fragment = document.createDocumentFragment();

      for (const seg of segments) {
        if (!seg.isMatch) {
          fragment.appendChild(document.createTextNode(seg.text));
          continue;
        }

        const primaryPattern =
          uiState.selectedPattern && seg.patterns.includes(uiState.selectedPattern)
            ? uiState.selectedPattern
            : seg.patterns[0];
        const colorIdx = colorMap.get(primaryPattern) ?? 0;

        const mark = createEl('mark', `ac-mark ac-color-${colorIdx}`);
        mark.textContent = seg.text;

        if (seg.isOverlap) {
          mark.classList.add('ac-mark-overlap');
          mark.dataset.overlapCount = String(seg.patterns.length);
        }
        if (uiState.selectedPattern && !seg.patterns.includes(uiState.selectedPattern)) {
          mark.classList.add('ac-mark-dim');
        }
        if (uiState.selectedPattern && seg.patterns.includes(uiState.selectedPattern)) {
          mark.classList.add('ac-mark-focused');
        }

        const tooltipParts = seg.matches.map((m) => `${m.pattern} [${m.index}..${m.end})`);
        mark.title = tooltipParts.join(' | ');
        mark.addEventListener('click', () => {
          uiState.selectedPattern = uiState.selectedPattern === primaryPattern ? null : primaryPattern;
          renderAllViews();
        });

        fragment.appendChild(mark);
      }

      if (truncated) {
        const notice = createEl(
          'div',
          'truncation-notice',
          `Showing first ${MAX_HIGHLIGHT_RENDER_CHARS.toLocaleString()} of ${text.length.toLocaleString()} characters for responsive DOM rendering (full O(n+m+z) scan completed).`
        );
        fragment.appendChild(notice);
      }

      els.highlightOutput.appendChild(fragment);
    };

    const renderOccurrenceList = (detailedMatches, colorMap) => {
      if (!els.occurrenceList) return;
      els.occurrenceList.replaceChildren();

      const filtered = uiState.selectedPattern
        ? detailedMatches.filter((m) => m.pattern === uiState.selectedPattern)
        : detailedMatches;

      if (els.occurrenceMeta) {
        els.occurrenceMeta.textContent = `${filtered.length} occurrence${filtered.length === 1 ? '' : 's'}`;
      }

      if (filtered.length === 0) {
        els.occurrenceList.appendChild(
          createEl('span', 'empty-note', 'No match occurrences emitted in current scan.')
        );
        return;
      }

      const shown = filtered.slice(0, MAX_OCCURRENCE_CHIPS);
      for (const hit of shown) {
        const colorIdx = colorMap.get(hit.pattern) ?? 0;
        const pill = createEl('span', `occ-pill ac-chip-color-${colorIdx}`);
        const label = createEl('strong', null, hit.pattern);
        const spanText = createEl('span', 'occ-offset', `@[${hit.index}..${hit.end})`);
        const linkBadge = createEl(
          'span',
          hit.viaDictSuffix ? 'occ-via is-dict' : 'occ-via is-direct',
          hit.viaDictSuffix ? 'dictSuffix' : 'terminal'
        );
        pill.append(label, spanText, linkBadge);
        els.occurrenceList.appendChild(pill);
      }

      if (filtered.length > MAX_OCCURRENCE_CHIPS) {
        els.occurrenceList.appendChild(
          createEl(
            'span',
            'empty-note',
            `+${filtered.length - MAX_OCCURRENCE_CHIPS} additional matches omitted from chip list`
          )
        );
      }
    };

    const renderStateTable = (automaton) => {
      if (!els.stateTableBody) return;
      els.stateTableBody.replaceChildren();

      const rows = automaton.getStateTable({ filter: uiState.stateFilter, limit: 160 });
      if (rows.length === 0) {
        const tr = createEl('tr');
        const td = createEl('td', 'empty-cell', 'No automaton states match this filter.');
        td.colSpan = 7;
        tr.appendChild(td);
        els.stateTableBody.appendChild(tr);
        return;
      }

      const fragment = document.createDocumentFragment();
      for (const row of rows) {
        const tr = createEl('tr');
        if (row.outputs.length > 0) tr.classList.add('row-terminal');
        if (row.dictSuffix !== -1) tr.classList.add('row-has-dict');

        tr.appendChild(createEl('td', 'mono-cell', `q${row.id}`));
        tr.appendChild(createEl('td', 'mono-cell', row.prefix));
        tr.appendChild(createEl('td', 'mono-cell', String(row.depth)));

        const edgesCell = createEl('td', 'mono-cell');
        if (row.transitions.length === 0) {
          edgesCell.textContent = '—';
        } else {
          edgesCell.textContent = row.transitions
            .slice(0, 6)
            .map((t) => `${t.ch}->q${t.target}`)
            .join(', ') + (row.transitions.length > 6 ? ` (+${row.transitions.length - 6})` : '');
        }
        tr.appendChild(edgesCell);

        const failCell = createEl('td');
        const failBadge = createEl(
          'span',
          row.fail > 0 ? 'link-badge link-fail-jump' : 'link-badge link-fail-root',
          `q${row.fail} (${row.failPrefix})`
        );
        failCell.appendChild(failBadge);
        tr.appendChild(failCell);

        const dictCell = createEl('td');
        if (row.dictSuffix === -1) {
          dictCell.appendChild(createEl('span', 'link-badge link-none', '—'));
        } else {
          dictCell.appendChild(
            createEl(
              'span',
              'link-badge link-dict',
              `q${row.dictSuffix} (${row.dictSuffixPrefix})`
            )
          );
        }
        tr.appendChild(dictCell);

        const outCell = createEl('td');
        if (row.outputs.length === 0) {
          outCell.appendChild(createEl('span', 'empty-note', '—'));
        } else {
          for (const out of row.outputs) {
            outCell.appendChild(createEl('span', 'output-pill', out));
          }
        }
        tr.appendChild(outCell);

        fragment.appendChild(tr);
      }

      els.stateTableBody.appendChild(fragment);
    };

    const renderTrace = (trace) => {
      if (!els.traceList) return;
      els.traceList.replaceChildren();
      if (!els.traceToggle?.checked) return;

      if (!trace || trace.length === 0) {
        els.traceList.appendChild(createEl('li', 'empty-note', 'No character steps recorded.'));
        return;
      }

      const fragment = document.createDocumentFragment();
      for (const step of trace) {
        const li = createEl('li', 'trace-row');
        if (step.emissions.length > 0) li.classList.add('is-hit');
        if (step.failureHops > 0) li.classList.add('is-jump');

        li.appendChild(createEl('span', 'mono-cell trace-idx', `[${step.pos}]`));
        li.appendChild(createEl('span', 'mono-cell trace-ch', JSON.stringify(step.char)));
        li.appendChild(
          createEl(
            'span',
            'mono-cell trace-trans',
            `q${step.fromState} -> q${step.toState}` +
              (step.failureHops > 0 ? ` (${step.failureHops} fail hop${step.failureHops > 1 ? 's' : ''})` : '')
          )
        );

        const emitBox = createEl('span', 'trace-emits');
        if (step.emissions.length === 0) {
          emitBox.textContent = step.dictSuffixTarget !== -1 ? `dict->q${step.dictSuffixTarget}` : '·';
        } else {
          for (const e of step.emissions) {
            emitBox.appendChild(
              createEl(
                'span',
                e.viaDictSuffix ? 'occ-via is-dict' : 'occ-via is-direct',
                `${e.pattern}@${e.index}${e.viaDictSuffix ? ' (dictSuffix)' : ''}`
              )
            );
          }
        }
        li.appendChild(emitBox);
        fragment.appendChild(li);
      }
      els.traceList.appendChild(fragment);
    };

    const renderAllViews = () => {
      if (!uiState.lastResult || !uiState.lastAutomaton || !uiState.lastStats) return;
      const result = uiState.lastResult;
      const colorMap = new Map(result.frequencies.map((f) => [f.pattern, f.colorIndex]));
      renderSummaryCards(uiState.lastStats, result.stats);
      renderFrequencyChips(result.frequencies);
      renderHighlightedText(els.textInput.value, result.matches, colorMap);
      renderOccurrenceList(result.detailedMatches, colorMap);
      renderStateTable(uiState.lastAutomaton);
      renderTrace(result.trace);
    };

    const runAutomaton = () => {
      const caseSensitive = els.caseSensitiveCheck ? els.caseSensitiveCheck.checked : true;
      const patterns = parseDictionaryInput(els.dictInput.value);
      const ac = new AgencyStudioAhoCorasick({ caseSensitive });
      const { added, skipped } = ac.addPatterns(patterns);
      const autoStats = ac.buildFailureLinks();

      if (uiState.selectedPattern && !ac.patterns.includes(uiState.selectedPattern)) {
        uiState.selectedPattern = null;
      }

      const collectTrace = Boolean(els.traceToggle?.checked);
      const result = ac.searchWithMetrics(els.textInput.value, {
        collectTrace,
        maxTraceSteps: 180,
      });

      uiState.lastAutomaton = ac;
      uiState.lastStats = autoStats;
      uiState.lastResult = result;

      renderAllViews();

      setStatus(
        `Built ${autoStats.stateCount} states (${added} active keyword${added === 1 ? '' : 's'}` +
          (skipped > 0 ? `, ${skipped} duplicate/empty guarded` : '') +
          `). Found ${result.stats.matchCount} match${result.stats.matchCount === 1 ? '' : 'es'} in ${result.stats.durationMs.toFixed(2)} ms.`,
        result.stats.matchCount > 0 ? 'success' : 'info'
      );
    };

    const loadPreset = (presetId) => {
      const preset = AGENCY_STUDIO_PRESETS[presetId];
      if (!preset) return;
      uiState.selectedPattern = null;
      uiState.forceFullHighlight = false;
      els.dictInput.value = preset.patterns.join(', ');
      els.textInput.value = preset.text;
      runAutomaton();
    };

    els.buildScanBtn?.addEventListener('click', () => {
      uiState.forceFullHighlight = false;
      runAutomaton();
    });

    els.quickAddBtn?.addEventListener('click', () => {
      const val = els.quickAddInput?.value.trim();
      if (!val) {
        setStatus('Guarded empty keyword input — enter at least 1 character.', 'warn');
        return;
      }
      const existing = parseDictionaryInput(els.dictInput.value);
      existing.push(val);
      els.dictInput.value = existing.join(', ');
      if (els.quickAddInput) els.quickAddInput.value = '';
      runAutomaton();
    });

    els.quickAddInput?.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        els.quickAddBtn?.click();
      }
    });

    els.clearDictBtn?.addEventListener('click', () => {
      els.dictInput.value = '';
      uiState.selectedPattern = null;
      runAutomaton();
    });

    els.stressTextBtn?.addEventListener('click', () => {
      const { patterns, text } = generateStressDataset(260, 50000);
      els.dictInput.value = patterns.join(', ');
      els.textInput.value = text;
      uiState.forceFullHighlight = false;
      uiState.selectedPattern = null;
      runAutomaton();
    });

    els.clearFilterBtn?.addEventListener('click', () => {
      uiState.selectedPattern = null;
      renderAllViews();
    });

    els.renderFullBtn?.addEventListener('click', () => {
      uiState.forceFullHighlight = true;
      renderAllViews();
    });

    for (const btn of els.presetButtons) {
      btn.addEventListener('click', () => {
        loadPreset(btn.dataset.preset);
      });
    }

    for (const tab of els.stateFilterTabs) {
      tab.addEventListener('click', () => {
        for (const t of els.stateFilterTabs) {
          t.classList.remove('is-active');
          t.setAttribute('aria-pressed', 'false');
        }
        tab.classList.add('is-active');
        tab.setAttribute('aria-pressed', 'true');
        uiState.stateFilter = tab.dataset.stateFilter || 'all';
        if (uiState.lastAutomaton) renderStateTable(uiState.lastAutomaton);
      });
    }

    const maybeLiveScan = () => {
      if (!els.liveScanCheck || els.liveScanCheck.checked) {
        uiState.forceFullHighlight = false;
        runAutomaton();
      }
    };

    els.dictInput.addEventListener('input', maybeLiveScan);
    els.textInput.addEventListener('input', maybeLiveScan);
    els.caseSensitiveCheck?.addEventListener('change', runAutomaton);
    els.traceToggle?.addEventListener('change', () => {
      const tracePanel = document.getElementById('ac-trace-panel');
      if (tracePanel) tracePanel.hidden = !els.traceToggle.checked;
      runAutomaton();
    });

    // Initial boot with default preset loaded into the editor if blank
    if (!els.dictInput.value.trim()) {
      loadPreset('agency');
    } else {
      runAutomaton();
    }
  }
}

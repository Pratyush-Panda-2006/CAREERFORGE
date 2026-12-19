import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DroneDeliverySkywaySuffixIndex,
  SKYWAY_CORPUS_PRESETS,
  mountSuffixArrayApp,
} from './suffix-array-lcp.js';

function bruteLcp(a, b) {
  const limit = Math.min(a.length, b.length);
  let k = 0;
  while (k < limit && a.charCodeAt(k) === b.charCodeAt(k)) {
    k += 1;
  }
  return k;
}

function bruteDistinctSubstrings(text) {
  const seen = new Set();
  for (let i = 0; i < text.length; i += 1) {
    for (let j = i + 1; j <= text.length; j += 1) {
      seen.add(text.slice(i, j));
    }
  }
  return seen.size;
}

function bruteAllOccurrences(text, pattern) {
  if (!pattern) return [];
  const positions = [];
  let idx = text.indexOf(pattern, 0);
  while (idx !== -1) {
    positions.push(idx);
    idx = text.indexOf(pattern, idx + 1);
  }
  return positions;
}

function createRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('DroneDeliverySkywaySuffixIndex — Lexicographical Suffix Ordering', () => {
  test('constructs exact suffix array for classic BANANA and MISSISSIPPI corpora', () => {
    const banana = new DroneDeliverySkywaySuffixIndex();
    assert.deepEqual(banana.buildSuffixArray('BANANA'), [5, 3, 1, 0, 4, 2]);

    const mississippi = new DroneDeliverySkywaySuffixIndex();
    assert.deepEqual(
      mississippi.buildSuffixArray('MISSISSIPPI'),
      [10, 7, 4, 1, 0, 9, 8, 6, 3, 5, 2],
    );
  });

  test('handles empty, single-char, identical-char, and reversed-order strings', () => {
    const idx = new DroneDeliverySkywaySuffixIndex();
    assert.deepEqual(idx.buildSuffixArray(''), []);
    assert.deepEqual(idx.buildSuffixArray('Z'), [0]);
    assert.deepEqual(idx.buildSuffixArray('AAAA'), [3, 2, 1, 0]);
    assert.deepEqual(idx.buildSuffixArray('ABCDEF'), [0, 1, 2, 3, 4, 5]);
    assert.deepEqual(idx.buildSuffixArray('FEDCBA'), [5, 4, 3, 2, 1, 0]);
  });

  test('maintains strict lexicographical order and permutation completeness on Skyway logs', () => {
    const corpus = SKYWAY_CORPUS_PRESETS.corridor.corpus;
    const idx = new DroneDeliverySkywaySuffixIndex(corpus);
    const sa = idx.suffixArray;
    const n = corpus.length;

    assert.equal(sa.length, n);
    assert.equal(new Set(sa).size, n);

    for (let i = 1; i < n; i += 1) {
      const prevSuffix = corpus.slice(sa[i - 1]);
      const currSuffix = corpus.slice(sa[i]);
      assert.ok(
        prevSuffix < currSuffix,
        `Expected SA[${i - 1}]=${sa[i - 1]} ("${prevSuffix}") < SA[${i}]=${sa[i]} ("${currSuffix}")`,
      );
    }
  });
});

describe('DroneDeliverySkywaySuffixIndex — Kasai LCP Correctness', () => {
  test('computes exact Kasai LCP array for classic benchmark strings', () => {
    const idx = new DroneDeliverySkywaySuffixIndex();

    idx.buildSuffixArray('BANANA');
    assert.deepEqual(idx.buildLcpArray(), [0, 1, 3, 0, 0, 2]);

    idx.buildSuffixArray('MISSISSIPPI');
    assert.deepEqual(idx.buildLcpArray(), [0, 1, 1, 4, 0, 0, 1, 0, 2, 1, 3]);

    idx.buildSuffixArray('AAAA');
    assert.deepEqual(idx.buildLcpArray(), [0, 1, 2, 3]);

    idx.buildSuffixArray('UNIQUE');
    assert.deepEqual(idx.buildLcpArray(), [0, 0, 0, 0, 0, 1]);

    idx.buildSuffixArray('X');
    assert.deepEqual(idx.buildLcpArray(), [0]);

    idx.buildSuffixArray('');
    assert.deepEqual(idx.buildLcpArray(), []);
  });

  test('matches brute-force LCP between adjacent sorted suffixes across presets', () => {
    for (const preset of Object.values(SKYWAY_CORPUS_PRESETS)) {
      const idx = new DroneDeliverySkywaySuffixIndex();
      const sa = idx.buildSuffixArray(preset.corpus);
      const lcp = idx.buildLcpArray();

      assert.equal(lcp[0], 0);
      for (let i = 1; i < sa.length; i += 1) {
        const expected = bruteLcp(
          preset.corpus.slice(sa[i - 1]),
          preset.corpus.slice(sa[i]),
        );
        assert.equal(lcp[i], expected, `LCP mismatch at row ${i} for ${preset.label}`);
      }
    }
  });
});

describe('DroneDeliverySkywaySuffixIndex — O(m log n) Binary-Search Matching', () => {
  test('finds all overlapping and non-overlapping occurrences in sorted order', () => {
    const banana = new DroneDeliverySkywaySuffixIndex('BANANA');
    const ana = banana.search('ANA');
    assert.equal(ana.found, true);
    assert.equal(ana.count, 2);
    assert.deepEqual(ana.positions, [1, 3]);
    assert.deepEqual(ana.ranges, [
      { start: 1, end: 4 },
      { start: 3, end: 6 },
    ]);
    assert.deepEqual(ana.saRange, [1, 2]);

    const aaaa = new DroneDeliverySkywaySuffixIndex('AAAA');
    const aa = aaaa.search('AA');
    assert.equal(aa.found, true);
    assert.equal(aa.count, 3);
    assert.deepEqual(aa.positions, [0, 1, 2]);
    assert.deepEqual(aa.saRange, [1, 3]);
  });

  test('handles Skyway corridor multi-occurrence queries and logarithmic probe bounds', () => {
    const { corpus, pattern } = SKYWAY_CORPUS_PRESETS.corridor;
    const idx = new DroneDeliverySkywaySuffixIndex(corpus);
    const res = idx.search(pattern);

    assert.equal(res.found, true);
    assert.deepEqual(res.positions, bruteAllOccurrences(corpus, pattern));
    assert.equal(res.count, 2);

    const maxExpectedProbes = 2 * Math.ceil(Math.log2(corpus.length + 1)) + 2;
    assert.ok(
      res.comparisons <= maxExpectedProbes,
      `Expected O(log n) probes <= ${maxExpectedProbes}, got ${res.comparisons}`,
    );

    const corridors = idx.search('SKYWAY-CORRIDOR-');
    assert.equal(corridors.count, 2);
    assert.deepEqual(corridors.positions, [0, 47]);
  });

  test('handles missing patterns, boundary comparisons, empty queries, and full-text matches', () => {
    const idx = new DroneDeliverySkywaySuffixIndex('BANANA');

    for (const missing of ['000', 'ZZZ', 'BANZ', 'BANANA!', 'NANA1']) {
      const res = idx.search(missing);
      assert.equal(res.found, false);
      assert.equal(res.count, 0);
      assert.deepEqual(res.positions, []);
      assert.equal(res.saRange, null);
    }

    const full = idx.search('BANANA');
    assert.equal(full.found, true);
    assert.deepEqual(full.positions, [0]);

    const emptyPattern = idx.search('');
    assert.equal(emptyPattern.found, false);
    assert.equal(emptyPattern.count, 0);

    const emptyCorpus = new DroneDeliverySkywaySuffixIndex('');
    assert.equal(emptyCorpus.search('A').found, false);
  });
});

describe('DroneDeliverySkywaySuffixIndex — Longest Repeated Substring & Distinct Count', () => {
  test('discovers longest repeated substrings including multi-way repeats and ties', () => {
    const banana = new DroneDeliverySkywaySuffixIndex('BANANA');
    const bananaLrs = banana.longestRepeatedSubstring();
    assert.equal(bananaLrs.substring, 'ANA');
    assert.equal(bananaLrs.length, 3);
    assert.deepEqual(bananaLrs.positions, [1, 3]);
    assert.equal(bananaLrs.occurrences, 2);

    const mississippi = new DroneDeliverySkywaySuffixIndex('MISSISSIPPI');
    const missLrs = mississippi.longestRepeatedSubstring();
    assert.equal(missLrs.substring, 'ISSI');
    assert.equal(missLrs.length, 4);
    assert.deepEqual(missLrs.positions, [1, 4]);

    const triple = new DroneDeliverySkywaySuffixIndex('ABXABYAB');
    const tripleLrs = triple.longestRepeatedSubstring();
    assert.equal(tripleLrs.substring, 'AB');
    assert.equal(tripleLrs.length, 2);
    assert.deepEqual(tripleLrs.positions, [0, 3, 6]);
    assert.equal(tripleLrs.occurrences, 3);

    const tied = new DroneDeliverySkywaySuffixIndex('AABB');
    const tiedLrs = tied.longestRepeatedSubstring();
    assert.equal(tiedLrs.length, 1);
    assert.deepEqual(
      tiedLrs.ties.map((t) => t.substring),
      ['A', 'B'],
    );
  });

  test('returns empty LRS when all characters are distinct or corpus length < 2', () => {
    for (const s of ['', 'A', 'ABCDEF']) {
      const idx = new DroneDeliverySkywaySuffixIndex(s);
      const lrs = idx.longestRepeatedSubstring();
      assert.equal(lrs.substring, '');
      assert.equal(lrs.length, 0);
      assert.deepEqual(lrs.positions, []);
      assert.equal(lrs.occurrences, 0);
    }
  });

  test('counts distinct substrings accurately via n(n+1)/2 - sum(LCP)', () => {
    const cases = [
      ['', 0],
      ['A', 1],
      ['AA', 2],
      ['AAA', 3],
      ['ABC', 6],
      ['BANANA', 15],
      ['MISSISSIPPI', 53],
      [SKYWAY_CORPUS_PRESETS.corridor.corpus, bruteDistinctSubstrings(SKYWAY_CORPUS_PRESETS.corridor.corpus)],
      [SKYWAY_CORPUS_PRESETS.telemetry.corpus, bruteDistinctSubstrings(SKYWAY_CORPUS_PRESETS.telemetry.corpus)],
    ];

    for (const [text, expected] of cases) {
      const idx = new DroneDeliverySkywaySuffixIndex(text);
      assert.equal(
        idx.countDistinctSubstrings(),
        expected,
        `Distinct substring count mismatch for "${text}"`,
      );
    }
  });

  test('lazily computes Kasai LCP if caller calls buildSuffixArray() without buildLcpArray()', () => {
    const idx = new DroneDeliverySkywaySuffixIndex();
    idx.buildSuffixArray('BANANA');
    assert.equal(idx.countDistinctSubstrings(), 15);
    assert.equal(idx.longestRepeatedSubstring().substring, 'ANA');
    assert.deepEqual(idx.lcpArray, [0, 1, 3, 0, 0, 2]);
  });
});

describe('DroneDeliverySkywaySuffixIndex — Property Oracle & Input Validation', () => {
  test('matches brute-force suffix/LCP/search/distinct-count across 100 deterministic random strings', () => {
    const rng = createRng(20260419);
    const alphabet = 'ABC0-';

    for (let trial = 0; trial < 100; trial += 1) {
      const len = Math.floor(rng() * 42);
      let text = '';
      for (let i = 0; i < len; i += 1) {
        text += alphabet[Math.floor(rng() * alphabet.length)];
      }

      const idx = new DroneDeliverySkywaySuffixIndex();
      const sa = idx.buildSuffixArray(text);
      const lcp = idx.buildLcpArray();

      const expectedSa = Array.from({ length: len }, (_, i) => i).sort((a, b) => {
        const saStr = text.slice(a);
        const sbStr = text.slice(b);
        return saStr < sbStr ? -1 : saStr > sbStr ? 1 : 0;
      });
      assert.deepEqual(sa, expectedSa, `SA mismatch on trial ${trial}: "${text}"`);

      for (let i = 0; i < len; i += 1) {
        const expectedLcp = i === 0 ? 0 : bruteLcp(text.slice(sa[i - 1]), text.slice(sa[i]));
        assert.equal(lcp[i], expectedLcp, `LCP mismatch at ${i} on trial ${trial}: "${text}"`);
      }

      assert.equal(
        idx.countDistinctSubstrings(),
        bruteDistinctSubstrings(text),
        `Distinct count mismatch on trial ${trial}: "${text}"`,
      );

      if (len > 0) {
        const start = Math.floor(rng() * len);
        const patLen = 1 + Math.floor(rng() * Math.min(5, len - start));
        const presentPat = text.slice(start, start + patLen);
        const res = idx.search(presentPat);
        assert.deepEqual(res.positions, bruteAllOccurrences(text, presentPat));
      }
      const absentRes = idx.search('XYZ');
      assert.deepEqual(absentRes.positions, bruteAllOccurrences(text, 'XYZ'));
    }
  });

  test('validates non-string arguments and protects internal arrays against caller mutation', () => {
    for (const invalid of [null, 42, {}, []]) {
      assert.throws(() => new DroneDeliverySkywaySuffixIndex(invalid), TypeError);
      const idx = new DroneDeliverySkywaySuffixIndex('SKYWAY');
      assert.throws(() => idx.buildSuffixArray(invalid), TypeError);
      assert.throws(() => idx.search(invalid), TypeError);
    }

    const idx = new DroneDeliverySkywaySuffixIndex('BANANA');
    const saCopy = idx.buildSuffixArray('BANANA');
    const lcpCopy = idx.buildLcpArray();
    saCopy[0] = 999;
    lcpCopy[0] = 999;
    assert.deepEqual(idx.suffixArray, [5, 3, 1, 0, 4, 2]);
    assert.deepEqual(idx.lcpArray, [0, 1, 3, 0, 0, 2]);
  });
});

describe('Suffix Array Workbench — Isolated DOM Integration Smoke Test', () => {
  function createMockDocument() {
    class MockElement {
      constructor(tagName) {
        this.tagName = tagName.toUpperCase();
        this.id = '';
        this.className = '';
        this.textContent = '';
        this.value = '';
        this.checked = false;
        this.hidden = false;
        this.disabled = false;
        this.title = '';
        this.colSpan = 1;
        this.type = '';
        this.style = {};
        this.dataset = {};
        this.attributes = {};
        this.children = [];
        this.listeners = new Map();
        this.classList = {
          add: (...names) => {
            const set = new Set(this.className.split(/\s+/).filter(Boolean));
            names.forEach((n) => set.add(n));
            this.className = Array.from(set).join(' ');
          },
          remove: (...names) => {
            const set = new Set(this.className.split(/\s+/).filter(Boolean));
            names.forEach((n) => set.delete(n));
            this.className = Array.from(set).join(' ');
          },
          toggle: (name, force) => {
            const set = new Set(this.className.split(/\s+/).filter(Boolean));
            const next = force === undefined ? !set.has(name) : Boolean(force);
            if (next) set.add(name);
            else set.delete(name);
            this.className = Array.from(set).join(' ');
          },
        };
      }
      setAttribute(k, v) { this.attributes[k] = String(v); }
      addEventListener(type, fn) {
        if (!this.listeners.has(type)) this.listeners.set(type, []);
        this.listeners.get(type).push(fn);
      }
      dispatch(type) {
        for (const fn of this.listeners.get(type) ?? []) fn({ target: this });
      }
      append(...nodes) {
        for (const node of nodes) {
          if (typeof node === 'string') {
            this.children.push({ textContent: node });
          } else if (node?.tagName === 'FRAGMENT') {
            this.children.push(...node.children);
          } else {
            this.children.push(node);
          }
        }
      }
      replaceChildren(...nodes) {
        this.children = [];
        this.append(...nodes);
      }
      focus() {}
      scrollIntoView() {}
      querySelector() { return null; }
    }

    const ids = [
      'corpus-input', 'pattern-input', 'build-index-btn', 'clear-corpus-btn',
      'search-btn', 'use-lrs-btn', 'clear-pattern-btn', 'only-matches-toggle',
      'show-all-rows-btn', 'metric-length', 'metric-distinct', 'metric-total',
      'metric-max-lcp', 'metric-comparisons', 'corpus-preview', 'corpus-status',
      'search-status', 'search-positions', 'probe-trace', 'lrs-substring',
      'lrs-length', 'lrs-occurrences', 'lrs-ties', 'lrs-inspect-btn',
      'suffix-tbody', 'table-status',
    ];
    const byId = new Map(ids.map((id) => {
      const el = new MockElement('div');
      el.id = id;
      return [id, el];
    }));
    const presets = Object.keys(SKYWAY_CORPUS_PRESETS).map((key) => {
      const btn = new MockElement('button');
      btn.dataset.preset = key;
      return btn;
    });

    return {
      byId,
      presets,
      getElementById: (id) => byId.get(id) ?? null,
      querySelectorAll: (selector) => (selector === '[data-preset]' ? presets : []),
      createElement: (tag) => new MockElement(tag),
      createTextNode: (text) => ({ textContent: String(text), nodeType: 3 }),
      createDocumentFragment: () => new MockElement('fragment'),
    };
  }

  test('mounts workbench, renders BANANA preset, and searches LRS interactively', () => {
    const doc = createMockDocument();
    const engine = mountSuffixArrayApp(doc);

    assert.ok(engine instanceof DroneDeliverySkywaySuffixIndex);
    assert.equal(
      doc.byId.get('metric-length').textContent,
      String(SKYWAY_CORPUS_PRESETS.corridor.corpus.length),
    );

    const bananaPresetBtn = doc.presets.find((b) => b.dataset.preset === 'banana');
    bananaPresetBtn.dispatch('click');

    assert.equal(doc.byId.get('metric-length').textContent, '6');
    assert.equal(doc.byId.get('metric-distinct').textContent, '15');
    assert.equal(doc.byId.get('metric-max-lcp').textContent, '3');
    assert.equal(doc.byId.get('lrs-substring').textContent, '"ANA"');

    // 6 sorted suffix rows inserted into suffix-tbody
    const tbody = doc.byId.get('suffix-tbody');
    const renderedRows = tbody.children;
    assert.equal(renderedRows.length, 6);
    assert.equal(renderedRows[2].dataset.suffixStart, '1');
    assert.ok(renderedRows[1].className.includes('is-match'));
    assert.ok(renderedRows[2].className.includes('is-match'));

    doc.byId.get('pattern-input').value = '';
    doc.byId.get('pattern-input').dispatch('input');
    doc.byId.get('lrs-inspect-btn').dispatch('click');
    assert.equal(doc.byId.get('pattern-input').value, 'ANA');
    assert.ok(doc.byId.get('search-status').textContent.includes('Found 2 matches'));

    doc.byId.get('only-matches-toggle').checked = true;
    doc.byId.get('only-matches-toggle').dispatch('change');
    assert.equal(tbody.children.length, 2);

    doc.byId.get('clear-pattern-btn').dispatch('click');
    assert.equal(doc.byId.get('pattern-input').value, '');
    assert.equal(tbody.children.length, 6);

    doc.byId.get('clear-corpus-btn').dispatch('click');
    assert.equal(doc.byId.get('metric-length').textContent, '0');
    assert.equal(doc.byId.get('lrs-substring').textContent, 'No repeated substring');
  });

  test('scales cleanly to 5,000-character telemetry strings and caps initial table rows until expanded', () => {
    const chunk = 'SKYWAY-SECTOR-7//ALT-120M//';
    const largeText = chunk.repeat(186); // 5,022 chars
    const t0 = performance.now();
    const idx = new DroneDeliverySkywaySuffixIndex(largeText);
    const lrs = idx.longestRepeatedSubstring();
    const search = idx.search('ALT-120M');
    const elapsedMs = performance.now() - t0;

    assert.equal(idx.suffixArray.length, largeText.length);
    assert.equal(lrs.length, largeText.length - chunk.length);
    assert.equal(search.count, 186);
    assert.ok(elapsedMs < 1500, `Expected fast O(n log n) indexing, took ${elapsedMs.toFixed(1)}ms`);

    const doc = createMockDocument();
    mountSuffixArrayApp(doc);
    doc.byId.get('corpus-input').value = 'AB'.repeat(150); // 300 chars (> 250 default cap)
    doc.byId.get('corpus-input').dispatch('input');
    assert.equal(doc.byId.get('show-all-rows-btn').hidden, false);
    assert.equal(doc.byId.get('suffix-tbody').children.length, 250);

    doc.byId.get('show-all-rows-btn').dispatch('click');
    assert.equal(doc.byId.get('show-all-rows-btn').hidden, true);
    assert.equal(doc.byId.get('suffix-tbody').children.length, 300);
  });
});

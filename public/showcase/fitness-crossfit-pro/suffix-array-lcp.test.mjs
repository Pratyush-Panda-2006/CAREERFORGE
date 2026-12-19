import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FitnessCrossfitProSuffixIndex,
  CROSSFIT_CORPUS_PRESETS,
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

describe('FitnessCrossfitProSuffixIndex — Lexicographical Suffix Ordering', () => {
  test('constructs exact suffix array for classic BANANA and MISSISSIPPI strings', () => {
    const banana = new FitnessCrossfitProSuffixIndex();
    assert.deepEqual(banana.buildSuffixArray('BANANA'), [5, 3, 1, 0, 4, 2]);

    const mississippi = new FitnessCrossfitProSuffixIndex();
    assert.deepEqual(
      mississippi.buildSuffixArray('MISSISSIPPI'),
      [10, 7, 4, 1, 0, 9, 8, 6, 3, 5, 2],
    );
  });

  test('handles empty, single-char, identical-char, sorted, and reversed-order corpora', () => {
    const idx = new FitnessCrossfitProSuffixIndex();
    assert.deepEqual(idx.buildSuffixArray(''), []);
    assert.deepEqual(idx.buildSuffixArray('Z'), [0]);
    assert.deepEqual(idx.buildSuffixArray('AAAA'), [3, 2, 1, 0]);
    assert.deepEqual(idx.buildSuffixArray('ABCDEF'), [0, 1, 2, 3, 4, 5]);
    assert.deepEqual(idx.buildSuffixArray('FEDCBA'), [5, 4, 3, 2, 1, 0]);
  });

  test('maintains strict lexicographical order and permutation completeness on WOD telemetry corpora', () => {
    for (const preset of Object.values(CROSSFIT_CORPUS_PRESETS)) {
      const corpus = preset.corpus;
      const idx = new FitnessCrossfitProSuffixIndex(corpus);
      const sa = idx.suffixArray;
      const n = corpus.length;

      assert.equal(sa.length, n);
      assert.equal(new Set(sa).size, n);

      for (let i = 1; i < n; i += 1) {
        const prevSuffix = corpus.slice(sa[i - 1]);
        const currSuffix = corpus.slice(sa[i]);
        assert.ok(
          prevSuffix < currSuffix,
          `Expected SA[${i - 1}]=${sa[i - 1]} < SA[${i}]=${sa[i]} for ${preset.label}`,
        );
      }
    }
  });
});

describe('FitnessCrossfitProSuffixIndex — Kasai LCP Correctness', () => {
  test('computes exact Kasai LCP array for benchmark corpora', () => {
    const idx = new FitnessCrossfitProSuffixIndex();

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

  test('matches brute-force adjacent LCP values across all CrossFit presets', () => {
    for (const preset of Object.values(CROSSFIT_CORPUS_PRESETS)) {
      const idx = new FitnessCrossfitProSuffixIndex();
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

describe('FitnessCrossfitProSuffixIndex — O(m log n) Binary-Search Substring Search', () => {
  test('locates overlapping and non-overlapping matches in sorted index order', () => {
    const banana = new FitnessCrossfitProSuffixIndex('BANANA');
    const ana = banana.search('ANA');
    assert.equal(ana.found, true);
    assert.equal(ana.count, 2);
    assert.deepEqual(ana.positions, [1, 3]);
    assert.deepEqual(ana.ranges, [
      { start: 1, end: 4 },
      { start: 3, end: 6 },
    ]);
    assert.deepEqual(ana.saRange, [1, 2]);

    const aaaa = new FitnessCrossfitProSuffixIndex('AAAA');
    const aa = aaaa.search('AA');
    assert.equal(aa.found, true);
    assert.equal(aa.count, 3);
    assert.deepEqual(aa.positions, [0, 1, 2]);
    assert.deepEqual(aa.saRange, [1, 3]);
  });

  test('handles multi-occurrence WOD telemetry queries within O(log n) probe bounds', () => {
    const { corpus, pattern } = CROSSFIT_CORPUS_PRESETS.wodLog;
    const idx = new FitnessCrossfitProSuffixIndex(corpus);
    const res = idx.search(pattern);

    assert.equal(res.found, true);
    assert.deepEqual(res.positions, bruteAllOccurrences(corpus, pattern));
    assert.equal(res.count, 2);

    const maxExpectedProbes = 2 * Math.ceil(Math.log2(corpus.length + 1)) + 2;
    assert.ok(
      res.comparisons <= maxExpectedProbes,
      `Expected O(log n) probes <= ${maxExpectedProbes}, got ${res.comparisons}`,
    );

    const benchIdx = new FitnessCrossfitProSuffixIndex(CROSSFIT_CORPUS_PRESETS.benchmark.corpus);
    const benchRes = benchIdx.search(CROSSFIT_CORPUS_PRESETS.benchmark.pattern);
    assert.equal(benchRes.found, true);
    assert.equal(benchRes.count, 3);
    assert.deepEqual(
      benchRes.positions,
      bruteAllOccurrences(
        CROSSFIT_CORPUS_PRESETS.benchmark.corpus,
        CROSSFIT_CORPUS_PRESETS.benchmark.pattern,
      ),
    );
  });

  test('handles missing patterns, empty queries, empty corpus, and full-text matches', () => {
    const idx = new FitnessCrossfitProSuffixIndex('BANANA');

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

    const emptyCorpus = new FitnessCrossfitProSuffixIndex('');
    assert.equal(emptyCorpus.search('A').found, false);
  });
});

describe('FitnessCrossfitProSuffixIndex — Longest Repeated Substring & Distinct Count', () => {
  test('discovers longest repeated substrings including multi-way repeats and ties', () => {
    const banana = new FitnessCrossfitProSuffixIndex('BANANA');
    const bananaLrs = banana.longestRepeatedSubstring();
    assert.equal(bananaLrs.substring, 'ANA');
    assert.equal(bananaLrs.length, 3);
    assert.deepEqual(bananaLrs.positions, [1, 3]);
    assert.equal(bananaLrs.occurrences, 2);

    const mississippi = new FitnessCrossfitProSuffixIndex('MISSISSIPPI');
    const missLrs = mississippi.longestRepeatedSubstring();
    assert.equal(missLrs.substring, 'ISSI');
    assert.equal(missLrs.length, 4);
    assert.deepEqual(missLrs.positions, [1, 4]);

    const triple = new FitnessCrossfitProSuffixIndex('ABXABYAB');
    const tripleLrs = triple.longestRepeatedSubstring();
    assert.equal(tripleLrs.substring, 'AB');
    assert.equal(tripleLrs.length, 2);
    assert.deepEqual(tripleLrs.positions, [0, 3, 6]);
    assert.equal(tripleLrs.occurrences, 3);

    const tied = new FitnessCrossfitProSuffixIndex('AABB');
    const tiedLrs = tied.longestRepeatedSubstring();
    assert.equal(tiedLrs.length, 1);
    assert.deepEqual(
      tiedLrs.ties.map((t) => t.substring),
      ['A', 'B'],
    );
  });

  test('returns empty LRS when all characters are unique or corpus length < 2', () => {
    for (const s of ['', 'A', 'ABCDEF']) {
      const idx = new FitnessCrossfitProSuffixIndex(s);
      const lrs = idx.longestRepeatedSubstring();
      assert.equal(lrs.substring, '');
      assert.equal(lrs.length, 0);
      assert.deepEqual(lrs.positions, []);
      assert.equal(lrs.occurrences, 0);
    }
  });

  test('computes distinct substring count accurately via n(n+1)/2 - sum(LCP)', () => {
    const cases = [
      ['', 0],
      ['A', 1],
      ['AA', 2],
      ['AAA', 3],
      ['ABC', 6],
      ['BANANA', 15],
      ['MISSISSIPPI', 53],
      [
        CROSSFIT_CORPUS_PRESETS.wodLog.corpus,
        bruteDistinctSubstrings(CROSSFIT_CORPUS_PRESETS.wodLog.corpus),
      ],
      [
        CROSSFIT_CORPUS_PRESETS.benchmark.corpus,
        bruteDistinctSubstrings(CROSSFIT_CORPUS_PRESETS.benchmark.corpus),
      ],
    ];

    for (const [text, expected] of cases) {
      const idx = new FitnessCrossfitProSuffixIndex(text);
      assert.equal(
        idx.countDistinctSubstrings(),
        expected,
        `Distinct substring count mismatch for "${text}"`,
      );
    }
  });

  test('lazily computes Kasai LCP if caller calls buildSuffixArray() without buildLcpArray()', () => {
    const idx = new FitnessCrossfitProSuffixIndex();
    const returnedSa = idx.buildSuffixArray('BANANA');
    returnedSa[0] = 999; // Ensure internal state is protected by defensive copy
    assert.equal(idx.countDistinctSubstrings(), 15);
    assert.equal(idx.longestRepeatedSubstring().substring, 'ANA');
    const returnedLcp = idx.buildLcpArray();
    returnedLcp[0] = 777;
    assert.deepEqual(idx.lcpArray, [0, 1, 3, 0, 0, 2]);
  });
});

describe('FitnessCrossfitProSuffixIndex — Property Oracle & Input Validation', () => {
  test('matches brute-force oracle for SA, Kasai LCP, distinct count, and search across 100 random strings', () => {
    const rng = createRng(202607146);
    const alphabet = 'WOD0-';

    for (let trial = 0; trial < 100; trial += 1) {
      const len = Math.floor(rng() * 42);
      let text = '';
      for (let i = 0; i < len; i += 1) {
        text += alphabet[Math.floor(rng() * alphabet.length)];
      }

      const idx = new FitnessCrossfitProSuffixIndex();
      const sa = idx.buildSuffixArray(text);
      const lcp = idx.buildLcpArray();

      const expectedSa = Array.from({ length: len }, (_, i) => i).sort((a, b) => {
        const saStr = text.slice(a);
        const sbStr = text.slice(b);
        return saStr < sbStr ? -1 : saStr > sbStr ? 1 : 0;
      });
      assert.deepEqual(sa, expectedSa);

      const expectedLcp = expectedSa.map((_, i) => (
        i === 0 ? 0 : bruteLcp(text.slice(expectedSa[i - 1]), text.slice(expectedSa[i]))
      ));
      assert.deepEqual(lcp, expectedLcp);

      assert.equal(idx.countDistinctSubstrings(), bruteDistinctSubstrings(text));

      for (let q = 0; q < 8; q += 1) {
        let query = '';
        if (len > 0 && rng() < 0.7) {
          const start = Math.floor(rng() * len);
          const qLen = 1 + Math.floor(rng() * Math.min(6, len - start));
          query = text.slice(start, start + qLen);
        } else {
          const qLen = 1 + Math.floor(rng() * 4);
          for (let j = 0; j < qLen; j += 1) {
            query += alphabet[Math.floor(rng() * alphabet.length)];
          }
        }
        const search = idx.search(query);
        assert.deepEqual(search.positions, bruteAllOccurrences(text, query));
      }
    }
  });

  test('throws TypeError for non-string corpus or search pattern inputs', () => {
    assert.throws(() => new FitnessCrossfitProSuffixIndex(123), TypeError);
    const idx = new FitnessCrossfitProSuffixIndex('AMRAP');
    assert.throws(() => idx.buildSuffixArray(null), TypeError);
    assert.throws(() => idx.search(42), TypeError);
  });
});

describe('FitnessCrossfitProSuffixIndex — Interactive Workbench & Scale', () => {
  function createMockDocument() {
    class MockElement {
      constructor(tagName) {
        this.tagName = tagName.toUpperCase();
        this.children = [];
        this.dataset = {};
        this.listeners = {};
        this.className = '';
        this.textContent = '';
        this.value = '';
        this.checked = false;
        this.disabled = false;
        this.hidden = false;
        this.style = {};
        this.title = '';
        this.attributes = {};
        this.classList = {
          toggle: (cls, force) => {
            const set = new Set(this.className.split(/\s+/).filter(Boolean));
            const shouldAdd = force === undefined ? !set.has(cls) : Boolean(force);
            if (shouldAdd) set.add(cls);
            else set.delete(cls);
            this.className = Array.from(set).join(' ');
          },
          add: (...classes) => {
            const set = new Set(this.className.split(/\s+/).filter(Boolean));
            for (const c of classes) set.add(c);
            this.className = Array.from(set).join(' ');
          },
          remove: (...classes) => {
            const set = new Set(this.className.split(/\s+/).filter(Boolean));
            for (const c of classes) set.delete(c);
            this.className = Array.from(set).join(' ');
          },
        };
      }
      setAttribute(name, val) {
        this.attributes[name] = String(val);
      }
      addEventListener(type, fn) {
        this.listeners[type] = this.listeners[type] || [];
        this.listeners[type].push(fn);
      }
      dispatch(type) {
        for (const fn of this.listeners[type] || []) {
          fn({ target: this });
        }
      }
      append(...nodes) {
        for (const node of nodes) {
          if (node?.tagName === 'FRAGMENT') {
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
    const presets = Object.keys(CROSSFIT_CORPUS_PRESETS).map((key) => {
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

  test('mounts workbench, switches presets, inspects LRS, and filters suffix table rows', () => {
    const doc = createMockDocument();
    const engine = mountSuffixArrayApp(doc);

    assert.ok(engine instanceof FitnessCrossfitProSuffixIndex);
    assert.equal(
      doc.byId.get('metric-length').textContent,
      String(CROSSFIT_CORPUS_PRESETS.wodLog.corpus.length),
    );

    const bananaPresetBtn = doc.presets.find((b) => b.dataset.preset === 'banana');
    bananaPresetBtn.dispatch('click');

    assert.equal(doc.byId.get('metric-length').textContent, '6');
    assert.equal(doc.byId.get('metric-distinct').textContent, '15');
    assert.equal(doc.byId.get('metric-max-lcp').textContent, '3');
    assert.equal(doc.byId.get('lrs-substring').textContent, '"ANA"');

    const tbody = doc.byId.get('suffix-tbody');
    assert.equal(tbody.children.length, 6);
    assert.equal(tbody.children[2].dataset.suffixStart, '1');
    assert.ok(tbody.children[1].className.includes('is-match'));
    assert.ok(tbody.children[2].className.includes('is-match'));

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

  test('scales cleanly to 5,000+ character WOD telemetry corpora and caps initial rows until expanded', () => {
    const chunk = 'WOD-AMRAP20//THRUSTER-21-15-9//';
    const largeText = chunk.repeat(175); // 5,425 chars
    const t0 = performance.now();
    const idx = new FitnessCrossfitProSuffixIndex(largeText);
    const lrs = idx.longestRepeatedSubstring();
    const search = idx.search('THRUSTER-21-15-9');
    const elapsedMs = performance.now() - t0;

    assert.equal(idx.suffixArray.length, largeText.length);
    assert.equal(lrs.length, largeText.length - chunk.length);
    assert.equal(search.count, 175);
    assert.ok(elapsedMs < 1500, `Expected fast O(n log n) indexing, took ${elapsedMs.toFixed(1)}ms`);

    const doc = createMockDocument();
    mountSuffixArrayApp(doc);
    doc.byId.get('corpus-input').value = 'AB'.repeat(150); // 300 chars (> 250 row cap)
    doc.byId.get('corpus-input').dispatch('input');
    assert.equal(doc.byId.get('show-all-rows-btn').hidden, false);
    assert.equal(doc.byId.get('suffix-tbody').children.length, 250);

    doc.byId.get('show-all-rows-btn').dispatch('click');
    assert.equal(doc.byId.get('show-all-rows-btn').hidden, true);
    assert.equal(doc.byId.get('suffix-tbody').children.length, 300);
  });
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EcommerceStoreAhoCorasick,
  buildHighlightSegments,
  computeMatchFrequencies,
  generateStressDataset,
  parseDictionaryInput,
} from './aho-corasick-matcher.js';

function naiveMultiSearch(patterns, text, caseSensitive = true) {
  const haystack = caseSensitive ? text : text.toLowerCase();
  const hits = [];
  for (const pattern of patterns) {
    if (typeof pattern !== 'string' || pattern.length === 0) continue;
    const needle = caseSensitive ? pattern : pattern.toLowerCase();
    let idx = haystack.indexOf(needle, 0);
    while (idx !== -1) {
      hits.push({ pattern, index: idx, end: idx + pattern.length });
      idx = haystack.indexOf(needle, idx + 1);
    }
  }
  return hits;
}

function normalizeHits(hits) {
  return hits
    .map((h) => `${h.pattern}@${h.index}:${h.end}`)
    .sort();
}

test('empty pattern and empty text guards ignore invalid inputs cleanly', () => {
  const ac = new EcommerceStoreAhoCorasick();

  assert.equal(ac.addPattern(''), false);
  assert.equal(ac.addPattern(null), false);
  assert.equal(ac.addPattern(undefined), false);
  assert.equal(ac.addPattern(42), false);
  assert.equal(ac.addPattern({}), false);
  assert.equal(ac.patterns.length, 0);
  assert.equal(ac.nodes.length, 1);

  assert.deepEqual(ac.search('CyberDeck Pro'), []);

  assert.equal(ac.addPattern('CYBER20'), true);
  assert.equal(ac.addPattern('CYBER20'), false); // duplicate guard
  assert.equal(ac.patterns.length, 1);

  assert.deepEqual(ac.search(''), []);
  assert.deepEqual(ac.search(null), []);
  assert.deepEqual(ac.search(undefined), []);

  const emptyAfterValid = ac.addPattern('');
  assert.equal(emptyAfterValid, false);
  assert.equal(ac.patterns.length, 1);
});

test('overlapping patterns match identically to brute-force oracle', () => {
  const ac = new EcommerceStoreAhoCorasick();
  const dict = ['', 'he', 'she', 'hers', 'his'];
  const { added, skipped } = ac.addPatterns(dict);

  assert.equal(added, 4);
  assert.equal(skipped, 1);

  const hits = ac.search('ushers');
  assert.deepEqual(normalizeHits(hits), ['he@2:4', 'hers@2:6', 'she@1:4']);

  // Classic multi-branch overlap test against brute-force oracle
  const multi = new EcommerceStoreAhoCorasick();
  const patterns = ['a', 'ab', 'bab', 'bc', 'bca', 'c', 'caa'];
  multi.addPatterns(patterns);
  multi.buildFailureLinks();

  const target = 'abccabcaa';
  assert.deepEqual(
    normalizeHits(multi.search(target)),
    normalizeHits(naiveMultiSearch(patterns, target))
  );

  // E-commerce overlapping catalog terms
  const store = new EcommerceStoreAhoCorasick();
  const storePatterns = ['CyberDeck', 'CyberDeck Pro', 'Pro', 'CYBER', 'CYBER20', 'keyboard', 'mechanical keyboard'];
  store.addPatterns(storePatterns);
  const promoText = 'CyberDeck Pro mechanical keyboard + CYBER20';
  assert.deepEqual(
    normalizeHits(store.search(promoText)),
    normalizeHits(naiveMultiSearch(storePatterns, promoText))
  );
});

test('prefix and suffix matches traverse failure and dictSuffix links accurately', () => {
  const ac = new EcommerceStoreAhoCorasick();
  ac.addPatterns(['abcde', 'bcde', 'e']);
  ac.buildFailureLinks();

  const table = ac.getStateTable();
  const byPrefix = new Map(table.map((row) => [row.prefix, row]));

  const sAbcde = byPrefix.get('abcde').id;
  const sBcde = byPrefix.get('bcde').id;
  const sE = byPrefix.get('e').id;

  assert.equal(ac.nodes[sAbcde].fail, sBcde);
  assert.equal(ac.nodes[sAbcde].dictSuffix, sBcde);
  assert.equal(ac.nodes[sBcde].fail, sE);
  assert.equal(ac.nodes[sBcde].dictSuffix, sE);
  assert.equal(ac.nodes[sE].fail, 0);
  assert.equal(ac.nodes[sE].dictSuffix, -1);

  const hits = ac.search('xabcdey');
  assert.deepEqual(normalizeHits(hits), ['abcde@1:6', 'bcde@2:6', 'e@5:6']);

  // Dense nested prefix/suffix pyramid 'a', 'aa', 'aaa', 'aaaa'
  const pyramid = new EcommerceStoreAhoCorasick();
  pyramid.addPatterns(['a', 'aa', 'aaa', 'aaaa']);
  const text = 'aaaaaa';
  assert.deepEqual(
    normalizeHits(pyramid.search(text)),
    normalizeHits(naiveMultiSearch(['a', 'aa', 'aaa', 'aaaa'], text))
  );
});

test('auto-builds failure links on demand and handles dynamic mutations', () => {
  const ac = new EcommerceStoreAhoCorasick();
  ac.addPatterns(['she', 'he']);
  assert.equal(ac.built, false);

  const firstHits = ac.search('she');
  assert.equal(ac.built, true);
  assert.deepEqual(normalizeHits(firstHits), ['he@1:3', 'she@0:3']);

  ac.addPattern('hers');
  assert.equal(ac.built, false);
  const secondHits = ac.search('shers');
  assert.equal(ac.built, true);
  assert.deepEqual(normalizeHits(secondHits), ['he@1:3', 'hers@1:5', 'she@0:3']);

  assert.equal(ac.removePattern('she'), true);
  assert.equal(ac.removePattern('missing'), false);
  assert.equal(ac.removePattern(''), false);
  const thirdHits = ac.search('shers');
  assert.deepEqual(normalizeHits(thirdHits), ['he@1:3', 'hers@1:5']);

  ac.clear();
  assert.equal(ac.patterns.length, 0);
  assert.equal(ac.nodes.length, 1);
  assert.deepEqual(ac.search('shers'), []);
});

test('case-insensitive mode and UTF-16 emoji surrogate patterns preserve exact slice indices', () => {
  const ac = new EcommerceStoreAhoCorasick({ caseSensitive: false });
  ac.addPatterns(['CyberDeck', 'cyberdeck', 'Free Shipping', 'ANC']);
  assert.equal(ac.patterns.length, 3);

  const text = 'CYBERDECK qualifies for free shipping and anc.';
  const hits = ac.search(text);
  assert.deepEqual(normalizeHits(hits), [
    'ANC@42:45',
    'CyberDeck@0:9',
    'Free Shipping@24:37',
  ]);
  for (const hit of hits) {
    assert.equal(text.slice(hit.index, hit.end).toLowerCase(), hit.pattern.toLowerCase());
  }

  // Surrogate pair / emoji pattern alignment
  const emojiAc = new EcommerceStoreAhoCorasick();
  emojiAc.addPatterns(['⌨️', 'CyberDeck ⌨️ Pro', 'Pro']);
  const emojiText = 'Featured: CyberDeck ⌨️ Pro bundle';
  const emojiHits = emojiAc.search(emojiText);
  assert.ok(emojiHits.length === 3);
  for (const hit of emojiHits) {
    assert.equal(emojiText.slice(hit.index, hit.end), hit.pattern);
  }
});

test('large text multi-match accuracy across 320 keywords in O(n + m + z)', () => {
  const { patterns, text } = generateStressDataset(320, 100000);
  assert.equal(patterns.length, 320);
  assert.equal(text.length, 100000);

  const ac = new EcommerceStoreAhoCorasick();
  const batch = ac.addPatterns(patterns);
  assert.equal(batch.added, patterns.length);
  const autoStats = ac.buildFailureLinks();
  assert.ok(autoStats.nonRootFailCount > 0);
  assert.ok(autoStats.dictSuffixCount > 0);

  const { matches, stats } = ac.searchWithMetrics(text);
  assert.equal(stats.textLength, 100000);
  assert.equal(stats.stateTransitions, 100000);
  assert.ok(stats.failureHops <= text.length);
  assert.ok(stats.matchCount > 5000, `Expected high-volume matches, got ${stats.matchCount}`);
  assert.ok(stats.dictSuffixEmissions > 0);

  // Differential oracle check on a 15,000-character slice across all 320 patterns
  const slice = text.slice(0, 15000);
  assert.deepEqual(
    normalizeHits(ac.search(slice)),
    normalizeHits(naiveMultiSearch(patterns, slice))
  );

  // Spot-check exact substring slices
  for (let i = 0; i < matches.length; i += 43) {
    const m = matches[i];
    assert.equal(text.slice(m.index, m.end), m.pattern);
  }
});

test('highlight segmenter, frequency chips, and dictionary parser handle overlaps safely', () => {
  const ac = new EcommerceStoreAhoCorasick();
  ac.addPatterns(['he', 'she', 'hers', '<script>']);
  const text = 'ushers <script>alert(1)</script>';
  const matches = ac.search(text);

  const segments = buildHighlightSegments(text, matches);
  assert.equal(segments.map((s) => s.text).join(''), text);

  const overlapSeg = segments.find((s) => s.start === 2 && s.end === 4);
  assert.ok(overlapSeg);
  assert.equal(overlapSeg.text, 'he');
  assert.equal(overlapSeg.isOverlap, true);
  assert.deepEqual(overlapSeg.patterns.sort(), ['he', 'hers', 'she']);

  const scriptSeg = segments.find((s) => s.text === '<script>');
  assert.ok(scriptSeg);
  assert.equal(scriptSeg.isMatch, true);
  assert.deepEqual(scriptSeg.patterns, ['<script>']);

  const freqs = computeMatchFrequencies(matches, ac.patterns);
  assert.deepEqual(
    freqs.map((f) => [f.pattern, f.count]),
    [
      ['<script>', 1],
      ['he', 1],
      ['hers', 1],
      ['she', 1],
    ]
  );

  assert.deepEqual(parseDictionaryInput('CyberDeck, CYBER20,\n  free shipping ,\n\n OLED '), [
    'CyberDeck',
    'CYBER20',
    'free shipping',
    'OLED',
  ]);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AgencyStudioAhoCorasick,
  buildHighlightSegments,
  computeMatchFrequencies,
  generateStressDataset,
  parseDictionaryInput,
} from './aho-corasick-matcher.js';

/**
 * Independent naive reference oracle for differential verification.
 */
function naiveMultiSearch(patterns, text, caseSensitive = true) {
  const unique = [];
  const seen = new Set();
  for (const p of patterns) {
    if (typeof p !== 'string' || p.length === 0) continue;
    const key = caseSensitive ? p : p.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(p);
    }
  }
  const hay = caseSensitive ? text : text.toLowerCase();
  const hits = [];
  for (const p of unique) {
    const needle = caseSensitive ? p : p.toLowerCase();
    let from = 0;
    while (from <= hay.length - needle.length) {
      const idx = hay.indexOf(needle, from);
      if (idx === -1) break;
      hits.push({ pattern: p, index: idx, end: idx + p.length });
      from = idx + 1;
    }
  }
  hits.sort((a, b) => a.index - b.index || a.end - b.end || a.pattern.localeCompare(b.pattern));
  return hits;
}

function normalizeHits(hits) {
  return [...hits]
    .map((h) => `${h.pattern}@${h.index}:${h.end}`)
    .sort();
}

test('empty pattern guards, malformed inputs, and duplicate deduplication', () => {
  const ac = new AgencyStudioAhoCorasick();

  assert.equal(ac.addPattern(''), false);
  assert.equal(ac.addPattern(null), false);
  assert.equal(ac.addPattern(undefined), false);
  assert.equal(ac.addPattern(42), false);
  assert.equal(ac.addPattern({}), false);

  assert.equal(ac.patterns.length, 0);
  assert.equal(ac.nodes.length, 1);
  assert.deepEqual(ac.nodes[0].outputs, []);

  ac.buildFailureLinks();
  assert.equal(ac.built, true);
  assert.deepEqual(ac.search('anything'), []);
  assert.deepEqual(ac.search(''), []);
  assert.deepEqual(ac.search(null), []);
  assert.deepEqual(ac.search(undefined), []);

  assert.equal(ac.addPattern('alpha'), true);
  assert.equal(ac.addPattern('alpha'), false);
  assert.equal(ac.patterns.length, 1);

  assert.deepEqual(ac.search(''), []);
  assert.deepEqual(ac.search('alpha alpha'), [
    { pattern: 'alpha', index: 0, end: 5 },
    { pattern: 'alpha', index: 6, end: 11 },
  ]);

  // Whitespace and surrogate-pair patterns retain exact slice offsets
  assert.equal(ac.addPattern('🚀'), true);
  const emojiText = 'go🚀alpha🚀';
  const emojiHits = ac.search(emojiText);
  assert.deepEqual(normalizeHits(emojiHits), ['alpha@4:9', '🚀@2:4', '🚀@9:11']);
  for (const h of emojiHits) {
    assert.equal(emojiText.slice(h.index, h.end), h.pattern);
  }
});

test('overlapping patterns emit all interleaved matches in one pass', () => {
  const ac = new AgencyStudioAhoCorasick();
  ac.addPatterns(['he', 'she', 'hers', 'his']);
  ac.buildFailureLinks();

  const classic = ac.search('ushers');
  assert.deepEqual(normalizeHits(classic), ['he@2:4', 'hers@2:6', 'she@1:4']);

  // Interlocking shifted overlaps across repeated text
  const ac2 = new AgencyStudioAhoCorasick();
  ac2.addPatterns(['a', 'ab', 'bab', 'bc', 'bca', 'c', 'caa']);
  const text2 = 'abccabcaa';
  const hits2 = ac2.search(text2);
  assert.deepEqual(normalizeHits(hits2), normalizeHits(naiveMultiSearch(ac2.patterns, text2)));

  // Self-overlapping pattern occurrences
  const ac3 = new AgencyStudioAhoCorasick();
  ac3.addPatterns(['aba', 'bab', 'ababa']);
  const hits3 = ac3.search('abababa');
  assert.deepEqual(
    normalizeHits(hits3),
    normalizeHits(naiveMultiSearch(['aba', 'bab', 'ababa'], 'abababa'))
  );
});

test('prefix and suffix matches preserve strict dictionary-suffix links without output duplication', () => {
  const ac = new AgencyStudioAhoCorasick();
  // 'de' and 'cde' are non-terminal intermediate states; 'e' and 'bcde' and 'abcde' are terminals
  ac.addPatterns(['e', 'bcde', 'abcde']);
  ac.buildFailureLinks();

  const stateOf = (str) => {
    let s = 0;
    for (let i = 0; i < str.length; i += 1) {
      s = ac.nodes[s].next.get(str[i]);
    }
    return s;
  };

  const sE = stateOf('e');
  const sBcde = stateOf('bcde');
  const sAbcde = stateOf('abcde');

  // Outputs remain strictly on their own terminal state (no O(m^2) array copying)
  assert.deepEqual(ac.nodes[sE].outputs, ['e']);
  assert.deepEqual(ac.nodes[sBcde].outputs, ['bcde']);
  assert.deepEqual(ac.nodes[sAbcde].outputs, ['abcde']);

  // Dictionary-suffix compression jumps directly across non-terminal suffix states
  assert.equal(ac.nodes[sAbcde].fail, sBcde);
  assert.equal(ac.nodes[sAbcde].dictSuffix, sBcde);
  assert.equal(ac.nodes[sBcde].dictSuffix, sE);
  assert.equal(ac.nodes[sE].dictSuffix, -1);

  const hits = ac.search('xabcdey');
  assert.deepEqual(normalizeHits(hits), ['abcde@1:6', 'bcde@2:6', 'e@5:6']);

  // Dense nested prefix/suffix pyramid 'a', 'aa', 'aaa', 'aaaa'
  const pyramid = new AgencyStudioAhoCorasick();
  pyramid.addPatterns(['a', 'aa', 'aaa', 'aaaa']);
  const text = 'aaaaaa';
  assert.deepEqual(
    normalizeHits(pyramid.search(text)),
    normalizeHits(naiveMultiSearch(['a', 'aa', 'aaa', 'aaaa'], text))
  );
});

test('auto-builds failure links on demand and rebuilds cleanly after mutations', () => {
  const ac = new AgencyStudioAhoCorasick();
  ac.addPatterns(['she', 'he']);
  assert.equal(ac.built, false);

  // First search auto-builds
  const firstHits = ac.search('she');
  assert.equal(ac.built, true);
  assert.deepEqual(normalizeHits(firstHits), ['he@1:3', 'she@0:3']);

  // Adding a new pattern invalidates built flag and rebuilds cleanly
  ac.addPattern('hers');
  assert.equal(ac.built, false);
  const secondHits = ac.search('shers');
  assert.equal(ac.built, true);
  assert.deepEqual(normalizeHits(secondHits), ['he@1:3', 'hers@1:5', 'she@0:3']);

  // Removing a pattern compacts trie cleanly
  assert.equal(ac.removePattern('she'), true);
  assert.equal(ac.removePattern('missing'), false);
  const thirdHits = ac.search('shers');
  assert.deepEqual(normalizeHits(thirdHits), ['he@1:3', 'hers@1:5']);

  ac.clear();
  assert.equal(ac.patterns.length, 0);
  assert.equal(ac.nodes.length, 1);
  assert.deepEqual(ac.search('shers'), []);
});

test('case-insensitive mode matches accurately while preserving original offset spans', () => {
  const ac = new AgencyStudioAhoCorasick({ caseSensitive: false });
  ac.addPatterns(['Aetheria', 'aetheria', 'Liquid', 'Design System']);
  assert.equal(ac.patterns.length, 3);

  const text = 'AETHERIA crafts liquid DESIGN SYSTEM foundations inside aetheria.';
  const hits = ac.search(text);
  assert.deepEqual(normalizeHits(hits), [
    'Aetheria@0:8',
    'Aetheria@56:64',
    'Design System@23:36',
    'Liquid@16:22',
  ]);
});

test('large text and hundreds-of-keywords multi-match parity and O(n+m+z) transition bounds', () => {
  const { patterns, text } = generateStressDataset(320, 100000);
  assert.equal(patterns.length, 320);
  assert.equal(text.length, 100000);

  const ac = new AgencyStudioAhoCorasick();
  const batch = ac.addPatterns(patterns);
  assert.equal(batch.added, patterns.length);
  const autoStats = ac.buildFailureLinks();
  assert.ok(autoStats.nonRootFailCount > 0);
  assert.ok(autoStats.dictSuffixCount > 0);

  const { matches, stats } = ac.searchWithMetrics(text);
  assert.equal(stats.textLength, 100000);
  assert.equal(stats.stateTransitions, 100000);
  // Potential-method guarantee: total failure pointer hops across the scan never exceeds text length
  assert.ok(stats.failureHops <= text.length);
  assert.ok(stats.matchCount > 5000, `Expected high-volume matches, got ${stats.matchCount}`);
  assert.ok(stats.dictSuffixEmissions > 0);

  // Differential check against brute-force oracle on a 15,000-char slice with all 320 keywords
  const slice = text.slice(0, 15000);
  const acSlice = ac.search(slice);
  const oracleSlice = naiveMultiSearch(patterns, slice);
  assert.deepEqual(normalizeHits(acSlice), normalizeHits(oracleSlice));

  // Verify every emitted match matches exact substring at [index, end)
  for (let i = 0; i < matches.length; i += 47) {
    const m = matches[i];
    assert.equal(text.slice(m.index, m.end), m.pattern);
  }
});

test('highlight segmenter handles overlapping spans, XSS-like literals, and frequency chips', () => {
  const ac = new AgencyStudioAhoCorasick();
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
  assert.equal(freqs.length, 4);
  assert.deepEqual(
    freqs.map((f) => [f.pattern, f.count]),
    [
      ['<script>', 1],
      ['he', 1],
      ['hers', 1],
      ['she', 1],
    ]
  );

  assert.deepEqual(parseDictionaryInput('he, she,\n  hers ,\n\n design system '), [
    'he',
    'she',
    'hers',
    'design system',
  ]);
});

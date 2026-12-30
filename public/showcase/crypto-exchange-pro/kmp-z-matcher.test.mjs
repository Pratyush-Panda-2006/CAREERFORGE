import test from 'node:test';
import assert from 'node:assert/strict';
import { CryptoExchangeProLinearMatcher } from './kmp-z-matcher.js';

function naiveSearch(text, pattern) {
  if (!pattern) return [];
  const hits = [];
  for (let i = 0; i <= text.length - pattern.length; i += 1) {
    if (text.slice(i, i + pattern.length) === pattern) {
      hits.push(i);
    }
  }
  return hits;
}

function naiveZArray(str) {
  const n = str.length;
  const z = new Array(n).fill(0);
  for (let i = 1; i < n; i += 1) {
    let k = 0;
    while (i + k < n && str[k] === str[i + k]) {
      k += 1;
    }
    z[i] = k;
  }
  return z;
}

test('overlapping matches and strict KMP vs Z parity', () => {
  const matcher = new CryptoExchangeProLinearMatcher();
  const cases = [
    ['BTC-USDT-BTC-USDT-BTC-USDT', 'BTC-USDT-BTC', [0, 9]],
    ['ababaababa', 'aba', [0, 2, 5, 7]],
    ['aaaaaa', 'aaa', [0, 1, 2, 3]],
    ['abababab', 'abab', [0, 2, 4]],
    ['mississippi', 'issi', [1, 4]],
    ['ABABDABACDABABCABAB', 'ABABCABAB', [10]],
  ];

  for (const [text, pattern, expected] of cases) {
    const kmp = matcher.searchKmp(text, pattern);
    const z = matcher.searchZ(text, pattern);
    assert.deepEqual(kmp.matches, expected, `KMP mismatch for (${text}, ${pattern})`);
    assert.deepEqual(z.matches, expected, `Z mismatch for (${text}, ${pattern})`);
    assert.deepEqual(z.matches, kmp.matches, `Parity mismatch for (${text}, ${pattern})`);
    assert.equal(kmp.lps.length, pattern.length);
    assert.equal(z.zArray.length, pattern.length + 1 + text.length);
    assert.ok(kmp.comparisons > 0);
    assert.ok(z.comparisons > 0);
  }
});

test('computeLps produces exact prefix-suffix table values', () => {
  const matcher = new CryptoExchangeProLinearMatcher();

  assert.deepEqual(matcher.computeLps('aabaaac'), [0, 1, 0, 1, 2, 2, 0]);
  assert.deepEqual(matcher.computeLps('ababaca'), [0, 0, 1, 2, 3, 0, 1]);
  assert.deepEqual(matcher.computeLps('ABABCABAB'), [0, 0, 1, 2, 0, 1, 2, 3, 4]);
  assert.deepEqual(matcher.computeLps('aaaa'), [0, 1, 2, 3]);
  assert.deepEqual(matcher.computeLps('abcd'), [0, 0, 0, 0]);
  assert.deepEqual(matcher.computeLps('x'), [0]);
  assert.deepEqual(matcher.computeLps(''), []);
});

test('computeZArray produces exact values and reuses Z-box intervals', () => {
  const matcher = new CryptoExchangeProLinearMatcher();

  assert.deepEqual(matcher.computeZArray('aabxaab').z, [0, 1, 0, 0, 3, 1, 0]);
  assert.deepEqual(matcher.computeZArray('aaaaaa').z, [0, 5, 4, 3, 2, 1]);
  assert.deepEqual(matcher.computeZArray('abacababa').z, [0, 0, 1, 0, 3, 0, 3, 0, 1]);
  assert.deepEqual(matcher.computeZArray('x').z, [0]);
  assert.deepEqual(matcher.computeZArray('').z, []);
  assert.equal(matcher.computeZArray('').comparisons, 0);

  // Inside Z-box [4, 6], indices 5 and 6 copy Z[1]=1 and Z[2]=0 with 0 extra comparisons.
  const reused = matcher.computeZArray('aabxaab');
  assert.equal(reused.comparisons, 7);
});

test('no-match inputs and longer-pattern cases return empty matches', () => {
  const matcher = new CryptoExchangeProLinearMatcher();
  const cases = [
    ['ETH-PERP|SOL-PERP|AVAX-PERP', 'DOGE-PERP'],
    ['abcdef', 'xyz'],
    ['ababac', 'ababad'],
    ['short', 'much-longer-pattern'],
    ['', 'BTC'],
    ['BTC-USDT', 'btc-usdt'], // exact case-sensitive matching
  ];

  for (const [text, pattern] of cases) {
    const kmp = matcher.searchKmp(text, pattern);
    const z = matcher.searchZ(text, pattern);
    assert.deepEqual(kmp.matches, []);
    assert.deepEqual(z.matches, []);
    assert.deepEqual(z.matches, kmp.matches);
  }
});

test('empty and non-string input guards return safe empty results', () => {
  const matcher = new CryptoExchangeProLinearMatcher();

  assert.deepEqual(matcher.searchKmp('BTCBTC', ''), { matches: [], lps: [], comparisons: 0 });
  assert.deepEqual(matcher.searchZ('BTCBTC', ''), { matches: [], zArray: [], comparisons: 0 });
  assert.deepEqual(matcher.computeLps(null), []);
  assert.deepEqual(matcher.computeLps(42), []);
  assert.deepEqual(matcher.computeZArray(undefined), { z: [], comparisons: 0 });
  assert.deepEqual(matcher.computeZArray(123), { z: [], comparisons: 0 });
  assert.deepEqual(matcher.searchKmp(null, 'a'), { matches: [], lps: [], comparisons: 0 });
  assert.deepEqual(matcher.searchZ('abc', {}), { matches: [], zArray: [], comparisons: 0 });
});

test('sentinel collision safety when text and pattern contain NUL and punctuation', () => {
  const matcher = new CryptoExchangeProLinearMatcher();
  const pattern = 'a\u0000$#';
  const text = 'x\u0000a\u0000$#a\u0000$#\u0000$';
  const kmp = matcher.searchKmp(text, pattern);
  const z = matcher.searchZ(text, pattern);
  const expected = naiveSearch(text, pattern);

  assert.deepEqual(kmp.matches, expected);
  assert.deepEqual(z.matches, expected);
});

test('linear comparison bounds hold on worst-case repetitive inputs', () => {
  const matcher = new CryptoExchangeProLinearMatcher();
  const text = 'A'.repeat(400) + 'B';
  const pattern = 'A'.repeat(150) + 'B';
  const kmp = matcher.searchKmp(text, pattern);
  const z = matcher.searchZ(text, pattern);

  assert.deepEqual(kmp.matches, [250]);
  assert.deepEqual(z.matches, [250]);
  assert.ok(kmp.comparisons <= 2 * (text.length + pattern.length));
  assert.ok(z.comparisons <= 2 * (text.length + pattern.length + 1));
});

test('deterministic randomized parity across KMP, Z-Algorithm, and naive reference', () => {
  const matcher = new CryptoExchangeProLinearMatcher();
  const alphabet = ['A', 'B', 'C'];
  let seed = 133791;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  const makeStr = (len) => {
    let out = '';
    for (let i = 0; i < len; i += 1) {
      out += alphabet[Math.floor(nextRand() * alphabet.length)];
    }
    return out;
  };

  for (let trial = 0; trial < 80; trial += 1) {
    const text = makeStr(Math.floor(nextRand() * 45));
    const pattern = makeStr(1 + Math.floor(nextRand() * 7));
    const expected = naiveSearch(text, pattern);
    const kmp = matcher.searchKmp(text, pattern);
    const z = matcher.searchZ(text, pattern);

    assert.deepEqual(kmp.matches, expected, `KMP failed on trial ${trial}`);
    assert.deepEqual(z.matches, expected, `Z failed on trial ${trial}`);
    assert.deepEqual(matcher.computeZArray(text).z, naiveZArray(text), `Z-array failed on trial ${trial}`);
  }
});

test('compareAlgorithms and trace APIs agree with direct search methods', () => {
  const matcher = new CryptoExchangeProLinearMatcher();
  const text = 'aabxaabxcaabxaabxay';
  const pattern = 'aabxaabx';
  const compared = matcher.compareAlgorithms(text, pattern);
  const directKmp = matcher.searchKmp(text, pattern);
  const directZ = matcher.searchZ(text, pattern);

  assert.equal(compared.parity, true);
  assert.deepEqual(compared.kmp.matches, directKmp.matches);
  assert.deepEqual(compared.z.matches, directZ.matches);
  assert.equal(compared.kmp.comparisons, directKmp.comparisons);
  assert.equal(compared.z.comparisons, directZ.comparisons);
  assert.equal(compared.kmp.lpsComparisons + compared.kmp.scanComparisons, directKmp.comparisons);
  assert.ok(compared.kmp.steps.length > 0);
  assert.ok(compared.z.steps.length > 0);
  assert.equal(compared.kmp.steps.at(-1).comparisonsSoFar, directKmp.comparisons);
  assert.ok(compared.z.zBoxReuses > 0);
  assert.ok(compared.z.zBoxUpdates > 0);

  // Verify truncation flag when maxSteps is tight
  const capped = matcher.traceKmp(text, pattern, 3);
  assert.equal(capped.steps.length, 3);
  assert.equal(capped.truncated, true);
  assert.deepEqual(capped.matches, directKmp.matches);
  assert.equal(capped.comparisons, directKmp.comparisons);
});

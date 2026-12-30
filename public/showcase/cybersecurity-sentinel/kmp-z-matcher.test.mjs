import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CybersecuritySentinelLinearMatcher } from './kmp-z-matcher.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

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

function createRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

test('computeLps returns exact prefix-suffix table values', () => {
  const matcher = new CybersecuritySentinelLinearMatcher();

  assert.deepEqual(matcher.computeLps(''), []);
  assert.deepEqual(matcher.computeLps('x'), [0]);
  assert.deepEqual(matcher.computeLps('abcd'), [0, 0, 0, 0]);
  assert.deepEqual(matcher.computeLps('aaaa'), [0, 1, 2, 3]);
  assert.deepEqual(matcher.computeLps('aabaaac'), [0, 1, 0, 1, 2, 2, 0]);
  assert.deepEqual(matcher.computeLps('ababaca'), [0, 0, 1, 2, 3, 0, 1]);
  assert.deepEqual(matcher.computeLps('ABABCABAB'), [0, 0, 1, 2, 0, 1, 2, 3, 4]);
  assert.deepEqual(matcher.computeLps('SYN-ACK-SYN'), [0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3]);
});

test('computeZArray matches naive reference across tricky Z-box cases', () => {
  const matcher = new CybersecuritySentinelLinearMatcher();
  const samples = [
    '',
    'a',
    'aaaaa',
    'abcdef',
    'aabcaabxaaaz',
    'ababaababa',
    'ababababab',
    'aaabaab',
    'SYN-ACK-SYN$SYN-ACK-SYN-ACK-SYN-ACK-RST',
    'OR1OR1\0GET /auth?id=1OR1OR1OR1&ok=1',
  ];

  for (const s of samples) {
    assert.deepEqual(matcher.computeZArray(s), naiveZArray(s), `Z-array mismatch for "${s}"`);
  }
});

test('overlapping matches and strict KMP vs Z-Algorithm parity', () => {
  const matcher = new CybersecuritySentinelLinearMatcher();
  const cases = [
    ['SYN-ACK-SYN-ACK-SYN-ACK-RST', 'SYN-ACK-SYN', [0, 8]],
    ['GET /auth?id=1OR1OR1OR1&ok=1', 'OR1OR1', [14, 17]],
    ['aaaaaa', 'aaa', [0, 1, 2, 3]],
    ['ababaababa', 'aba', [0, 2, 5, 7]],
    ['abababab', 'abab', [0, 2, 4]],
    ['mississippi', 'issi', [1, 4]],
    ['ABABDABACDABABCABAB', 'ABABCABAB', [10]],
    ['exact', 'exact', [0]],
    ['a', 'a', [0]],
  ];

  for (const [text, pattern, expected] of cases) {
    const kmp = matcher.searchKmp(text, pattern);
    const z = matcher.searchZ(text, pattern);

    assert.deepEqual(kmp.matches, expected, `KMP mismatch for (${text}, ${pattern})`);
    assert.deepEqual(z.matches, expected, `Z mismatch for (${text}, ${pattern})`);
    assert.deepEqual(kmp.matches, z.matches, `Parity mismatch for (${text}, ${pattern})`);
    assert.equal(kmp.lps.length, pattern.length);
    assert.equal(z.zArray.length, pattern.length + 1 + text.length);
    assert.equal(kmp.comparisons, kmp.lpsComparisons + kmp.scanComparisons);
    assert.ok(kmp.comparisons > 0);
    assert.ok(z.comparisons > 0);
  }
});

test('no-match, empty, and length edge cases', () => {
  const matcher = new CybersecuritySentinelLinearMatcher();
  const noMatchCases = [
    ['TLS1.3:HANDSHAKE:OK:CERT_VALID', 'EXPLOIT'],
    ['', 'EXPLOIT'],
    ['payload', ''],
    ['', ''],
    ['short', 'much-longer-signature'],
    ['aaaaaaab', 'aaac'],
    ['1234567890', '0987654321'],
  ];

  for (const [text, pattern] of noMatchCases) {
    const kmp = matcher.searchKmp(text, pattern);
    const z = matcher.searchZ(text, pattern);

    assert.deepEqual(kmp.matches, [], `Expected no KMP matches for (${text}, ${pattern})`);
    assert.deepEqual(z.matches, [], `Expected no Z matches for (${text}, ${pattern})`);
    assert.deepEqual(kmp.matches, z.matches);
    assert.equal(kmp.lps.length, pattern.length);
    if (pattern.length === 0) {
      assert.deepEqual(z.zArray, []);
      assert.equal(kmp.comparisons, 0);
      assert.equal(z.comparisons, 0);
    } else {
      assert.equal(z.zArray.length, pattern.length + 1 + text.length);
    }
  }
});

test('sentinel collision safety when input contains delimiter characters', () => {
  const matcher = new CybersecuritySentinelLinearMatcher();
  const tricky = [
    ['log$#A$#A$#B%$#A$#A', '$#A$#A'],
    ['\u0000\u0001\u0002abc\u0000\u0001\u0002abc', '\u0000\u0001\u0002abc'],
    ['a\u0000b\u0001c\u0002d\u0003e\u001ff\uE000g\uE001h', '\u0003e\u001ff'],
    ['$$$###$$$###$$$', '$$$###$$$'],
  ];

  for (const [text, pattern] of tricky) {
    const expected = naiveSearch(text, pattern);
    const kmp = matcher.searchKmp(text, pattern);
    const z = matcher.searchZ(text, pattern);

    assert.ok(!text.includes(z.sentinel) && !pattern.includes(z.sentinel), 'Sentinel must not collide with input');
    assert.deepEqual(kmp.matches, expected);
    assert.deepEqual(z.matches, expected);
  }
});

test('unicode, whitespace, and multiline payload logs maintain parity', () => {
  const matcher = new CybersecuritySentinelLinearMatcher();
  const text = 'line1\tALERT\nline2\t🛡️ ALERT\nline3\tALERT!';
  const pattern = '\tALERT';

  const expected = naiveSearch(text, pattern);
  const kmp = matcher.searchKmp(text, pattern);
  const z = matcher.searchZ(text, pattern);

  assert.deepEqual(kmp.matches, expected);
  assert.deepEqual(z.matches, expected);
});

test('randomized differential fuzz testing confirms exact parity with naive oracle', () => {
  const matcher = new CybersecuritySentinelLinearMatcher();
  const rng = createRng(0x5e71e1);
  const alphabet = ['a', 'b', 'c', '$', '0'];

  for (let trial = 0; trial < 200; trial += 1) {
    const textLen = Math.floor(rng() * 80);
    const patLen = Math.floor(rng() * 12);
    const alphaSize = 2 + Math.floor(rng() * (alphabet.length - 1));

    let text = '';
    let pattern = '';
    for (let i = 0; i < textLen; i += 1) {
      text += alphabet[Math.floor(rng() * alphaSize)];
    }
    for (let i = 0; i < patLen; i += 1) {
      pattern += alphabet[Math.floor(rng() * alphaSize)];
    }

    const expected = naiveSearch(text, pattern);
    const kmp = matcher.searchKmp(text, pattern);
    const z = matcher.searchZ(text, pattern);

    assert.deepEqual(kmp.matches, expected, `KMP fuzz failure on trial ${trial}`);
    assert.deepEqual(z.matches, expected, `Z fuzz failure on trial ${trial}`);
  }
});

test('linear-time worst-case bound stays strictly O(n + m)', () => {
  const matcher = new CybersecuritySentinelLinearMatcher();
  const n = 50000;
  const m = 2000;
  const text = `${'A'.repeat(n - 1)}B`;
  const pattern = `${'A'.repeat(m - 1)}B`;

  const kmp = matcher.searchKmp(text, pattern);
  const z = matcher.searchZ(text, pattern);

  assert.deepEqual(kmp.matches, [n - m]);
  assert.deepEqual(z.matches, [n - m]);
  assert.ok(kmp.comparisons <= 3 * (n + m), `KMP comparisons exceeded linear bound: ${kmp.comparisons}`);
  assert.ok(z.comparisons <= 3 * (n + m), `Z comparisons exceeded linear bound: ${z.comparisons}`);
  assert.ok(kmp.elapsedMs < 250, `KMP unexpectedly slow: ${kmp.elapsedMs}ms`);
  assert.ok(z.elapsedMs < 250, `Z unexpectedly slow: ${z.elapsedMs}ms`);
});

test('trace and compare APIs produce consistent bounded step histories', () => {
  const matcher = new CybersecuritySentinelLinearMatcher();
  const result = matcher.compare('SYN-ACK-SYN-ACK-SYN-ACK-RST', 'SYN-ACK-SYN', 50);

  assert.equal(result.parity, true);
  assert.deepEqual(result.matches, [0, 8]);
  assert.deepEqual(result.kmp.matches, result.z.matches);
  assert.ok(result.kmp.steps.length > 0 && result.kmp.steps.length <= 50);
  assert.ok(result.z.steps.length > 0 && result.z.steps.length <= 50);
  assert.ok(typeof result.naiveComparisons === 'number' && result.naiveComparisons >= result.kmp.scanComparisons);

  // Verify truncation flag on very small maxSteps cap
  const capped = matcher.compare('A'.repeat(60) + 'B', 'A'.repeat(10) + 'B', 8);
  assert.equal(capped.kmp.steps.length, 8);
  assert.equal(capped.z.steps.length, 8);
  assert.equal(capped.kmp.truncated, true);
  assert.equal(capped.z.truncated, true);
  assert.deepEqual(capped.matches, [50]);
});

test('invalid non-string arguments throw TypeError', () => {
  const matcher = new CybersecuritySentinelLinearMatcher();

  assert.throws(() => matcher.computeLps(null), TypeError);
  assert.throws(() => matcher.computeZArray(12345), TypeError);
  assert.throws(() => matcher.searchKmp(undefined, 'abc'), TypeError);
  assert.throws(() => matcher.searchKmp('abc', ['a']), TypeError);
  assert.throws(() => matcher.searchZ({}, 'abc'), TypeError);
  assert.throws(() => matcher.searchZ('abc', null), TypeError);
});

test('isolated showcase HTML references dedicated CSS and JS assets', () => {
  const html = readFileSync(resolve(__dirname, 'kmp-z-matcher.html'), 'utf8');
  assert.match(html, /href="\.\/kmp-z-matcher\.css"/);
  assert.match(html, /type="module"\s+src="\.\/kmp-z-matcher\.js"/);
  assert.match(html, /id="textInput"/);
  assert.match(html, /id="patternInput"/);
  assert.match(html, /id="kmpLpsTable"/);
  assert.match(html, /id="zArrayTape"/);
  assert.match(html, /id="matchPositions"/);
});

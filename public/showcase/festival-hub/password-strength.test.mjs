import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FestivalHubPasswordMeter,
  ATTACK_SCENARIOS,
  TIER_LABELS,
  formatDuration,
  describeResult
} from './password-strength.js';

const meter = () => new FestivalHubPasswordMeter();
const kinds = (pwd) => meter().detectWeakPatterns(pwd).map((p) => p.kind);

test('computeEntropyBits is 0 for empty and non-string input', () => {
  const m = meter();
  assert.equal(m.computeEntropyBits(''), 0);
  assert.equal(m.computeEntropyBits(undefined), 0);
  assert.equal(m.computeEntropyBits(null), 0);
  assert.equal(m.computeEntropyBits(12345), 0);
});

test('charset size adds up per character class', () => {
  const m = meter();
  assert.equal(m.charsetSize('abc'), 26);
  assert.equal(m.charsetSize('abcD'), 52);
  assert.equal(m.charsetSize('abcD1'), 62);
  assert.equal(m.charsetSize('abcD1!'), 95);
  assert.equal(m.charsetSize('abcD1! '), 95);
  assert.equal(m.charsetSize('abc\u00e9'), 126);
  assert.equal(m.charsetSize(''), 0);
});

test('charset entropy is length times log2 of the pool', () => {
  const m = meter();
  assert.ok(Math.abs(m.charsetEntropyBits('abcdefgh') - 8 * Math.log2(26)) < 1e-9);
  assert.ok(Math.abs(m.charsetEntropyBits('Ab1!Ab1!') - 8 * Math.log2(95)) < 1e-9);
});

test('shannon entropy is zero for one repeated character and log2(n) for n distinct', () => {
  const m = meter();
  assert.equal(m.shannonEntropyBits('zzzzzz'), 0);
  assert.ok(Math.abs(m.shannonEntropyBits('abcd') - 8) < 1e-9);
  assert.equal(m.shannonEntropyBits(''), 0);
});

test('computeEntropyBits takes the smaller figure so repeats do not earn bits', () => {
  const m = meter();
  assert.equal(m.computeEntropyBits('aaaaaaaaaaaa'), 0);
  const distinct = m.computeEntropyBits('qazxswedcvfr');
  assert.ok(distinct > 0);
  assert.ok(distinct <= m.charsetEntropyBits('qazxswedcvfr'));
});

test('computeEntropyBits is deterministic and rounded to one decimal', () => {
  const m = meter();
  const a = m.computeEntropyBits('Tr0ub4dor&3');
  const b = m.computeEntropyBits('Tr0ub4dor&3');
  assert.equal(a, b);
  assert.equal(a, Math.round(a * 10) / 10);
});

test('longer unique passwords have more entropy', () => {
  const m = meter();
  assert.ok(m.computeEntropyBits('k8Vq2mZp') < m.computeEntropyBits('k8Vq2mZpX4tR'));
});

test('astral characters count once', () => {
  const m = meter();
  assert.equal(m.shannonEntropyBits('\u{1F600}\u{1F601}'), 2);
  assert.equal(m.charsetSize('\u{1F600}'), 100);
});

test('detectWeakPatterns returns an empty list for empty and clean passwords', () => {
  const m = meter();
  assert.deepEqual(m.detectWeakPatterns(''), []);
  assert.deepEqual(m.detectWeakPatterns(undefined), []);
  assert.deepEqual(m.detectWeakPatterns('x7#Kp9!vQ2$mLz'), []);
});

test('repeated characters are flagged from three in a row', () => {
  assert.ok(kinds('aaa').includes('repeat'));
  assert.ok(kinds('hello111world').includes('repeat'));
  assert.ok(!kinds('aabb').includes('repeat'));
});

test('repeated blocks are flagged', () => {
  assert.ok(kinds('abab').includes('block'));
  assert.ok(kinds('xyzxyz').includes('block'));
  assert.ok(!kinds('aaaa').includes('block'), 'a single repeated char is a repeat, not a block');
});

test('ascending and descending sequences are flagged', () => {
  const asc = meter().detectWeakPatterns('xxabcxx').find((p) => p.kind === 'sequence');
  assert.equal(asc.match, 'abc');
  assert.match(asc.label, /Ascending/);
  const desc = meter().detectWeakPatterns('9876').find((p) => p.kind === 'sequence');
  assert.equal(desc.match, '9876');
  assert.match(desc.label, /Descending/);
  assert.ok(!kinds('ab').includes('sequence'));
  assert.ok(!kinds('az9').includes('sequence'));
});

test('sequences do not run across letter and digit classes', () => {
  assert.ok(!kinds('z0').includes('sequence'));
  assert.ok(!kinds('a1b2').includes('sequence'));
});

test('keyboard runs are flagged forwards and backwards', () => {
  assert.ok(kinds('myqwertypass').includes('keyboard'));
  assert.ok(kinds('ytrewq99').includes('keyboard'));
  assert.ok(kinds('asdfgh').includes('keyboard'));
});

test('common words are flagged, including look-alike substitutions and case', () => {
  assert.ok(kinds('Password').includes('common'));
  assert.ok(kinds('P@ssw0rd').includes('common'));
  assert.ok(kinds('xxPULSEWAVExx').includes('common'));
  assert.ok(kinds('!l0veyou').includes('common'));
});

test('year-like numbers are flagged', () => {
  assert.ok(kinds('summer1994').includes('year'));
  assert.ok(kinds('x2031y').includes('year'));
  assert.ok(!kinds('x1850y').includes('year'));
});

test('the same pattern is reported only once', () => {
  const list = meter().detectWeakPatterns('passwordpassword');
  const common = list.filter((p) => p.kind === 'common' && p.match === 'password');
  assert.equal(common.length, 1);
});

test('effective entropy never goes below zero or above the raw estimate', () => {
  const m = meter();
  for (const pwd of ['', 'aaa', 'abc123', 'password', 'x7#Kp9!vQ2$mLz', 'qwerty12345']) {
    const eff = m.effectiveEntropyBits(pwd);
    assert.ok(eff >= 0);
    assert.ok(eff <= m.computeEntropyBits(pwd));
  }
});

test('a common word caps the effective entropy at 25 bits', () => {
  const m = meter();
  assert.ok(m.effectiveEntropyBits('Zq8!password!Vw3#Lm') <= 25);
});

test('tier boundaries', () => {
  const m = meter();
  assert.equal(m.tierForBits(0, true), -1);
  assert.equal(m.tierForBits(0), 0);
  assert.equal(m.tierForBits(27.9), 0);
  assert.equal(m.tierForBits(28), 1);
  assert.equal(m.tierForBits(35.9), 1);
  assert.equal(m.tierForBits(36), 2);
  assert.equal(m.tierForBits(59.9), 2);
  assert.equal(m.tierForBits(60), 3);
  assert.equal(m.tierForBits(79.9), 3);
  assert.equal(m.tierForBits(80), 4);
  assert.equal(m.tierForBits(500), 4);
  assert.equal(TIER_LABELS.length, 5);
});

test('estimateCrackTime handles zero, NaN and negative bits', () => {
  const m = meter();
  for (const bits of [0, -5, NaN, Infinity, undefined]) {
    const r = m.estimateCrackTime(bits);
    if (bits === Infinity) continue;
    assert.equal(r.seconds, 0);
    assert.equal(r.label, 'instantly');
  }
});

test('estimateCrackTime uses half the keyspace and the scenario rate', () => {
  const m = meter();
  const r = m.estimateCrackTime(41, 'sha256');
  assert.equal(r.guessesPerSecond, ATTACK_SCENARIOS.sha256.guessesPerSecond);
  assert.ok(Math.abs(r.seconds - Math.pow(2, 40) / 1e10) < 1e-6);
});

test('a slower hash gives a longer crack time, a custom rate is honoured', () => {
  const m = meter();
  const slow = m.estimateCrackTime(50, 'argon').seconds;
  const mid = m.estimateCrackTime(50, 'sha256').seconds;
  const fast = m.estimateCrackTime(50, 'md5').seconds;
  assert.ok(slow > mid && mid > fast);
  assert.equal(m.estimateCrackTime(50, 1).guessesPerSecond, 1);
});

test('setScenario rejects unknown ids and keeps the old one', () => {
  const m = meter();
  assert.equal(m.setScenario('nope'), false);
  assert.equal(m.scenario, 'sha256');
  assert.equal(m.setScenario('md5'), true);
  assert.equal(m.estimateCrackTime(40).guessesPerSecond, 1e12);
});

test('estimateCrackTime does not overflow for huge entropy', () => {
  const r = meter().estimateCrackTime(5000);
  assert.equal(r.seconds, Infinity);
  assert.equal(r.label, 'more than a trillion years');
});

test('formatDuration picks sensible units and plurals', () => {
  assert.equal(formatDuration(0), 'instantly');
  assert.equal(formatDuration(0.2), 'less than a second');
  assert.equal(formatDuration(1), '1 second');
  assert.equal(formatDuration(59), '59 seconds');
  assert.equal(formatDuration(60), '1 minute');
  assert.equal(formatDuration(7200), '2 hours');
  assert.equal(formatDuration(86400 * 3), '3 days');
  assert.equal(formatDuration(2629800 * 5), '5 months');
  assert.equal(formatDuration(31557600 * 40), '40 years');
  assert.equal(formatDuration(31557600 * 5000), '5 thousand years');
  assert.equal(formatDuration(31557600 * 3e6), '3 million years');
  assert.equal(formatDuration(31557600 * 2e9), '2 billion years');
  assert.equal(formatDuration(31557600 * 5e12), 'more than a trillion years');
  assert.equal(formatDuration(NaN), 'more than a trillion years');
});

test('checklist reports each requirement', () => {
  const m = meter();
  const byId = (pwd) => Object.fromEntries(m.checklist(pwd).map((c) => [c.id, c.met]));
  assert.deepEqual(byId(''), { length: false, lower: false, upper: false, digit: false, symbol: false, pattern: false });
  const ok = byId('x7#Kp9!vQ2$mLz');
  assert.ok(Object.values(ok).every(Boolean));
  assert.equal(byId('short').length, false);
  assert.equal(byId('abcdefghijkl').upper, false);
  assert.equal(byId('Pulsewave2026!!!').pattern, false);
});

test('analyze for an empty password', () => {
  const r = meter().analyze('');
  assert.equal(r.empty, true);
  assert.equal(r.tier, -1);
  assert.equal(r.segments, 0);
  assert.equal(r.bits, 0);
  assert.equal(r.tierLabel, 'Nothing typed yet');
  assert.equal(describeResult(r), 'Type a password to see its strength.');
});

test('analyze ranks a weak, a fair and a strong password in order', () => {
  const m = meter();
  const weak = m.analyze('password123');
  const fair = m.analyze('Tr0ub4dor&3');
  const strong = m.analyze('mango-ladder-quartz-biscuit-47');
  assert.equal(weak.tier, 0);
  assert.ok(fair.tier > weak.tier);
  assert.ok(strong.tier >= 3);
  assert.ok(strong.tier > fair.tier);
  assert.equal(strong.segments, strong.tier + 1);
  assert.ok(weak.patterns.length > 0);
});

test('analyze follows the scenario passed in', () => {
  const m = meter();
  const slow = m.analyze('Tr0ub4dor&3', 'argon').crack.seconds;
  const fast = m.analyze('Tr0ub4dor&3', 'md5').crack.seconds;
  assert.ok(slow > fast);
});

test('describeResult mentions the tier, the crack time and pattern count', () => {
  const text = describeResult(meter().analyze('password123'));
  assert.match(text, /^Very weak\./);
  assert.match(text, /A thief would need /);
  assert.match(text, /predictable pattern/);
});

test('analyze does not mutate state: repeated calls agree', () => {
  const m = meter();
  assert.deepEqual(m.analyze('Pulsewave2026!'), m.analyze('Pulsewave2026!'));
});

test('festival words are flagged as common passwords', () => {
  for (const pwd of ['MyWristband77', 'tokyoNights', 'neon-Lights', 'VIPaccess!']) {
    assert.ok(kinds(pwd).includes('common'), pwd);
  }
  assert.ok(!kinds('lantern-orbit-velvet-kayak-83').includes('common'));
});

test('the offline scenarios are ordered from slowest to fastest attacker', () => {
  const rates = ['argon', 'sha256', 'md5'].map((id) => ATTACK_SCENARIOS[id].guessesPerSecond);
  assert.ok(rates[0] < rates[1] && rates[1] < rates[2]);
  assert.equal(Object.keys(ATTACK_SCENARIOS).length, 3);
});

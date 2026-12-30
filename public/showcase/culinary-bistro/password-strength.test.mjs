import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CulinaryBistroPasswordMeter,
  ATTACK_SCENARIOS,
  TIER_LABELS,
  TIER_LIMITS,
  formatDuration,
  describeResult
} from './password-strength.js';

const make = () => new CulinaryBistroPasswordMeter();
const kindsOf = (pwd) => make().detectWeakPatterns(pwd).map((p) => p.kind);

test('computeEntropyBits returns 0 for empty and non-string input', () => {
  const m = make();
  for (const v of ['', undefined, null, 42, {}]) assert.equal(m.computeEntropyBits(v), 0);
});

test('poolSize adds one block per character class', () => {
  const m = make();
  assert.equal(m.poolSize(''), 0);
  assert.equal(m.poolSize('abc'), 26);
  assert.equal(m.poolSize('aB'), 52);
  assert.equal(m.poolSize('aB3'), 62);
  assert.equal(m.poolSize('aB3%'), 95);
  assert.equal(m.poolSize('aB3% '), 95);
  assert.equal(m.poolSize('ab\u00fc'), 126);
});

test('poolEntropyBits equals length times log2(pool)', () => {
  const m = make();
  assert.ok(Math.abs(m.poolEntropyBits('abcdefgh') - 8 * Math.log2(26)) < 1e-9);
  assert.ok(Math.abs(m.poolEntropyBits('aB3%aB3%') - 8 * Math.log2(95)) < 1e-9);
  assert.equal(m.poolEntropyBits(''), 0);
});

test('shannonBits: zero for one repeated symbol, log2(n) per symbol for n distinct', () => {
  const m = make();
  assert.equal(m.shannonBits('kkkkkk'), 0);
  assert.equal(m.shannonBits(''), 0);
  assert.ok(Math.abs(m.shannonBits('abcdefgh') - 24) < 1e-9);
});

test('computeEntropyBits uses the lower figure so repeats earn nothing', () => {
  const m = make();
  assert.equal(m.computeEntropyBits('zzzzzzzzzzzz'), 0);
  const pwd = 'vXq7wLm2Rt';
  assert.ok(m.computeEntropyBits(pwd) <= m.poolEntropyBits(pwd));
  assert.ok(m.computeEntropyBits(pwd) <= m.shannonBits(pwd) + 0.05);
});

test('computeEntropyBits is deterministic, rounded to a tenth and grows with length', () => {
  const m = make();
  const a = m.computeEntropyBits('Vq7&wLm2Rt');
  assert.equal(a, m.computeEntropyBits('Vq7&wLm2Rt'));
  assert.equal(a, Math.round(a * 10) / 10);
  assert.ok(m.computeEntropyBits('Vq7&wLm2') < m.computeEntropyBits('Vq7&wLm2RtXk'));
});

test('astral characters count as one symbol', () => {
  const m = make();
  assert.equal(m.shannonBits('\u{1F680}\u{1F4A1}'), 2);
  assert.equal(m.poolSize('\u{1F680}'), 100);
});

test('detectWeakPatterns is empty for empty, non-string and clean input', () => {
  const m = make();
  assert.deepEqual(m.detectWeakPatterns(''), []);
  assert.deepEqual(m.detectWeakPatterns(null), []);
  assert.deepEqual(m.detectWeakPatterns('Vq7&wLm2Rt_Xk9'), []);
});

test('three equal characters in a row are a repeat, two are not', () => {
  assert.ok(kindsOf('xx000yy').includes('repeat'));
  assert.ok(!kindsOf('aabbcc').includes('repeat'));
  const hit = make().detectWeakPatterns('qqqqq').find((p) => p.kind === 'repeat');
  assert.match(hit.label, /5 times/);
});

test('a repeated unit of two to four different characters is a block', () => {
  assert.ok(kindsOf('4545').includes('block'));
  assert.ok(kindsOf('xyzxyz').includes('block'));
  assert.ok(!kindsOf('bbbb').includes('block'));
});

test('ascending and descending runs of three or more are sequences', () => {
  const up = make().detectWeakPatterns('qq4567qq').find((p) => p.kind === 'sequence');
  assert.equal(up.match, '4567');
  assert.match(up.label, /Ascending/);
  const down = make().detectWeakPatterns('fed').find((p) => p.kind === 'sequence');
  assert.equal(down.match, 'fed');
  assert.match(down.label, /Descending/);
  assert.ok(!kindsOf('ab').includes('sequence'));
  assert.ok(!kindsOf('ac e').includes('sequence'));
});

test('sequences stop at a letter and digit boundary', () => {
  assert.ok(!kindsOf('z0').includes('sequence'));
  assert.ok(!kindsOf('a1b2').includes('sequence'));
});

test('keyboard rows are caught forwards and backwards', () => {
  assert.ok(kindsOf('xxasdfghxx').includes('keyboard'));
  assert.ok(kindsOf('mnbvcx77').includes('keyboard'));
  assert.ok(kindsOf('1qaz2wsx').includes('keyboard'));
  assert.ok(!kindsOf('qwe').includes('keyboard'));
});

test('well-known words match case-insensitively and through look-alike swaps', () => {
  assert.ok(kindsOf('PASSWORD').includes('common'));
  assert.ok(kindsOf('P@ssw0rd').includes('common'));
  assert.ok(kindsOf('zzLumierezz').includes('common'));
  assert.ok(kindsOf('Adm1n').includes('common'));
  assert.ok(kindsOf('my-b1stro').includes('common'));
});

test('year-like numbers from 1960 to 2039 are flagged', () => {
  assert.ok(kindsOf('rocket1988').includes('year'));
  assert.ok(kindsOf('x2039y').includes('year'));
  assert.ok(!kindsOf('x2040y').includes('year'));
  assert.ok(!kindsOf('x1959y').includes('year'));
});

test('an identical pattern is listed once', () => {
  const list = make().detectWeakPatterns('adminadmin');
  assert.equal(list.filter((p) => p.kind === 'common' && p.match === 'admin').length, 1);
});

test('effective entropy stays between zero and the raw estimate', () => {
  const m = make();
  for (const pwd of ['', 'aaa', 'abc123', 'password', 'Vq7&wLm2Rt_Xk9', 'qwerty12345']) {
    const eff = m.effectiveEntropyBits(pwd);
    assert.ok(eff >= 0 && eff <= m.computeEntropyBits(pwd), pwd);
  }
});

test('a well-known word caps the effective entropy at 28 bits', () => {
  assert.ok(make().effectiveEntropyBits('Zq8&admin&Vw3_Lm') <= 28);
});

test('tierForBits boundaries follow TIER_LIMITS', () => {
  const m = make();
  assert.deepEqual(TIER_LIMITS, [30, 40, 64, 90]);
  assert.equal(TIER_LABELS.length, 5);
  assert.equal(m.tierForBits(0, true), -1);
  assert.equal(m.tierForBits(0), 0);
  assert.equal(m.tierForBits(29.9), 0);
  assert.equal(m.tierForBits(30), 1);
  assert.equal(m.tierForBits(39.9), 1);
  assert.equal(m.tierForBits(40), 2);
  assert.equal(m.tierForBits(63.9), 2);
  assert.equal(m.tierForBits(64), 3);
  assert.equal(m.tierForBits(89.9), 3);
  assert.equal(m.tierForBits(90), 4);
  assert.equal(m.tierForBits(1000), 4);
});

test('estimateCrackTime treats zero, negative, NaN and missing bits as instant', () => {
  const m = make();
  for (const bits of [0, -3, NaN, undefined, null]) {
    const r = m.estimateCrackTime(bits);
    assert.equal(r.seconds, 0);
    assert.equal(r.label, 'instantly');
  }
});

test('estimateCrackTime is half the keyspace divided by the rate', () => {
  const r = make().estimateCrackTime(41, 'md5');
  assert.equal(r.guessesPerSecond, ATTACK_SCENARIOS.md5.guessesPerSecond);
  assert.ok(Math.abs(r.seconds - Math.pow(2, 40) / 2e11) < 1e-9);
  assert.equal(r.bits, 41);
});

test('slower hashes take longer and a numeric rate is accepted', () => {
  const m = make();
  const argon = m.estimateCrackTime(55, 'scrypt').seconds;
  const pbkdf = m.estimateCrackTime(55, 'salted').seconds;
  const sha = m.estimateCrackTime(55, 'md5').seconds;
  assert.ok(argon > pbkdf && pbkdf > sha);
  assert.equal(m.estimateCrackTime(55, 10).guessesPerSecond, 10);
  assert.equal(m.estimateCrackTime(55, 'unknown').guessesPerSecond, ATTACK_SCENARIOS.scrypt.guessesPerSecond);
});

test('setScenario validates ids and drives the default rate', () => {
  const m = make();
  assert.equal(m.scenario, 'scrypt');
  assert.equal(m.setScenario('nope'), false);
  assert.equal(m.scenario, 'scrypt');
  assert.equal(m.setScenario('salted'), true);
  assert.equal(m.estimateCrackTime(30).guessesPerSecond, 8e9);
  assert.equal(new CulinaryBistroPasswordMeter({ scenario: 'md5' }).scenario, 'md5');
  assert.equal(new CulinaryBistroPasswordMeter({ scenario: 'bogus' }).scenario, 'scrypt');
});

test('estimateCrackTime stays finite-safe for enormous entropy', () => {
  const r = make().estimateCrackTime(5000);
  assert.equal(r.seconds, Infinity);
  assert.equal(r.label, 'over a trillion years');
});

test('formatDuration picks units and plurals', () => {
  assert.equal(formatDuration(0), 'instantly');
  assert.equal(formatDuration(0.4), 'under a second');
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
  assert.equal(formatDuration(31557600 * 5e12), 'over a trillion years');
  assert.equal(formatDuration(NaN), 'over a trillion years');
  assert.equal(formatDuration(-4), 'instantly');
});

test('checklist reports each requirement', () => {
  const m = make();
  const flags = (pwd) => Object.fromEntries(m.checklist(pwd).map((c) => [c.id, c.met]));
  assert.deepEqual(flags(''), { length: false, lower: false, upper: false, digit: false, symbol: false, pattern: false });
  assert.ok(Object.values(flags('Vq7&wLm2Rt_Xk9')).every(Boolean));
  assert.equal(flags('Vq7&wLm2').length, false);
  assert.equal(flags('vq7&wlm2rt_xk9z').upper, false);
  assert.equal(flags('Lumiere#2024!!').pattern, false);
  assert.equal(m.checklist('a')[0].label, '12+ characters');
});

test('analyze on empty input', () => {
  const r = make().analyze('');
  assert.equal(r.empty, true);
  assert.equal(r.tier, -1);
  assert.equal(r.segments, 0);
  assert.equal(r.bits, 0);
  assert.equal(r.tierLabel, 'Awaiting input');
  assert.equal(describeResult(r), 'Enter a passphrase to measure its entropy.');
});

test('analyze orders weak, middling and strong passwords', () => {
  const m = make();
  const weak = m.analyze('admin2025');
  const mid = m.analyze('Tr0ub4dor&3');
  const strong = m.analyze('saffron_Walnut_ember_quay_72');
  assert.equal(weak.tier, 0);
  assert.ok(mid.tier > weak.tier);
  assert.ok(strong.tier >= 3);
  assert.ok(strong.tier > mid.tier);
  assert.equal(strong.segments, strong.tier + 1);
  assert.ok(weak.patterns.length >= 1);
  assert.equal(strong.patterns.length, 0);
});

test('analyze honours a scenario argument', () => {
  const m = make();
  assert.ok(m.analyze('Tr0ub4dor&3', 'scrypt').crack.seconds > m.analyze('Tr0ub4dor&3', 'md5').crack.seconds);
});

test('describeResult names the tier, the crack time and the pattern count', () => {
  const text = describeResult(make().analyze('admin2025'));
  assert.match(text, /^Unseasoned\./);
  assert.match(text, /Offline crack time: /);
  assert.match(text, /guessable pattern/);
  const clean = describeResult(make().analyze('saffron_Walnut_ember_quay_72'));
  assert.doesNotMatch(clean, /guessable/);
});

test('analyze is pure: repeated calls agree and do not change the scenario', () => {
  const m = make();
  assert.deepEqual(m.analyze('Lumiere#2024'), m.analyze('Lumiere#2024'));
  m.analyze('x', 'md5');
  assert.equal(m.scenario, 'scrypt');
});

test('bistro vocabulary is flagged, including look-alike spellings', () => {
  assert.ok(kindsOf('Sommelier99').includes('common'));
  assert.ok(kindsOf('b1str0-night').includes('common'));
  assert.ok(kindsOf('myCELLARkey').includes('common'));
  assert.ok(!kindsOf('Vq7&wLm2Rt_Xk9').includes('common'));
});

test('every scenario has a positive guess rate and a matching id', () => {
  for (const [key, s] of Object.entries(ATTACK_SCENARIOS)) {
    assert.equal(s.id, key);
    assert.ok(s.guessesPerSecond > 0);
    assert.ok(s.label.length > 0);
  }
  assert.deepEqual(Object.keys(ATTACK_SCENARIOS), ['scrypt', 'salted', 'md5']);
});

test('tier labels are the five bistro grades in order', () => {
  assert.deepEqual(TIER_LABELS, ['Unseasoned', 'Mild', 'Seasoned', 'Rich', 'Cellar-grade']);
});

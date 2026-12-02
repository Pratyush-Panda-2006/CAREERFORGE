import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AgencyStudioContrastAuditor } from './color-contrast-auditor.js';

const auditor = new AgencyStudioContrastAuditor();
const passing = (ratio) => auditor.evaluateWcagCompliance(ratio).filter((r) => r.passes).map((r) => r.id);

test('accepts short and long hex with or without #', () => {
  assert.equal(auditor.normalizeHex('ABC'), '#aabbcc');
  assert.equal(auditor.normalizeHex(' #123456 '), '#123456');
  for (const bad of ['', '#12', '#1234', 'ggg', 'red']) {
    assert.throws(() => auditor.normalizeHex(bad), Error, bad);
  }
});

test('luminance spans 0 to 1', () => {
  assert.equal(auditor.getLuminance('#000'), 0);
  assert.ok(Math.abs(auditor.getLuminance('#fff') - 1) < 1e-9);
});

test('ratio is symmetric and matches known values', () => {
  assert.equal(auditor.formatRatio(auditor.calculateRatio('#000', '#fff')), '21.00:1');
  assert.equal(auditor.calculateRatio('#fff', '#000'), auditor.calculateRatio('#000', '#fff'));
  assert.equal(auditor.formatRatio(auditor.calculateRatio('#777', '#fff')), '4.47:1');
});

test('thresholds are inclusive and never rounded up', () => {
  assert.deepEqual(passing(4.5), ['aa-normal', 'aa-large', 'aaa-large', 'ui']);
  assert.deepEqual(passing(4.499), ['aa-large', 'ui']);
  assert.equal(auditor.formatRatio(4.499), '4.49:1');
  assert.deepEqual(passing(2.9), []);
});

test('agency-studio brand palette WCAG contrast compliance (#3538)', () => {
  const ratio = auditor.calculateRatio('#f8fafc', '#0f172a');
  const grades = passing(ratio);

  assert.ok(ratio >= 15);
  assert.ok(grades.includes('aa-normal'));
  assert.ok(grades.includes('aaa-normal'));
});

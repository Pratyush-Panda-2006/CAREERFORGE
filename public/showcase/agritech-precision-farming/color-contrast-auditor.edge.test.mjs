import test from 'node:test';
import assert from 'node:assert/strict';
import { AgritechPrecisionFarmingContrastAuditor } from './color-contrast-auditor.js';

test('Issue #3522 - contrast ratio symmetry holds across arbitrary color pairs', () => {
  const auditor = new AgritechPrecisionFarmingContrastAuditor();
  const pairs = [
    ['#10b981', '#0f172a'],
    ['#f59e0b', '#1e293b'],
    ['#38bdf8', '#020617'],
    ['#ffffff', '#14532d']
  ];
  for (const [fg, bg] of pairs) {
    const r1 = auditor.calculateRatio(fg, bg);
    const r2 = auditor.calculateRatio(bg, fg);
    assert.ok(Math.abs(r1 - r2) < 1e-12);
    assert.ok(r1 >= 1 && r1 <= 21);
  }
});

test('Issue #3522 - identical foreground and background always yields 1:1 and fails AA/AAA', () => {
  const auditor = new AgritechPrecisionFarmingContrastAuditor();
  const ratio = auditor.calculateRatio('#16a34a', '#16a34a');
  assert.equal(ratio, 1);
  const res = auditor.evaluateWcagCompliance(ratio);
  assert.equal(res.normalAA, false);
  assert.equal(res.normalAAA, false);
  assert.equal(res.largeAA, false);
  assert.equal(res.largeAAA, false);
  assert.equal(res.uiComponents, false);
});

test('Issue #3522 - boundary thresholds 3.0, 4.5, and 7.0 are enforced strictly', () => {
  const auditor = new AgritechPrecisionFarmingContrastAuditor();
  const at3 = auditor.evaluateWcagCompliance(3.0);
  assert.equal(at3.largeAA, true);
  assert.equal(at3.uiComponents, true);
  assert.equal(at3.normalAA, false);

  const at45 = auditor.evaluateWcagCompliance(4.5);
  assert.equal(at45.normalAA, true);
  assert.equal(at45.largeAAA, true);
  assert.equal(at45.normalAAA, false);

  const at7 = auditor.evaluateWcagCompliance(7.0);
  assert.equal(at7.normalAAA, true);
});

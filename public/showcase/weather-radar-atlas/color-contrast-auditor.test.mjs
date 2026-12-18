import test from 'node:test';
import assert from 'node:assert/strict';
import { WeatherRadarAtlasContrastAuditor } from './color-contrast-auditor.js';

test('WeatherRadarAtlasContrastAuditor - calculateRatio returns 21:1 for black on white', () => {
  const auditor = new WeatherRadarAtlasContrastAuditor();
  const ratio = auditor.calculateRatio('#000000', '#ffffff');
  assert.equal(ratio, 21);
});

test('WeatherRadarAtlasContrastAuditor - calculateRatio returns 1:1 for identical colors', () => {
  const auditor = new WeatherRadarAtlasContrastAuditor();
  const ratio = auditor.calculateRatio('#ffffff', '#ffffff');
  assert.equal(ratio, 1);
});

test('WeatherRadarAtlasContrastAuditor - evaluateWcagCompliance accurately grades thresholds', () => {
  const auditor = new WeatherRadarAtlasContrastAuditor();
  const high = auditor.evaluateWcagCompliance(8.5);
  assert.equal(high.normalAA, true);
  assert.equal(high.normalAAA, true);
  assert.equal(high.largeAA, true);

  const mid = auditor.evaluateWcagCompliance(5.0);
  assert.equal(mid.normalAA, true);
  assert.equal(mid.normalAAA, false);

  const low = auditor.evaluateWcagCompliance(2.5);
  assert.equal(low.normalAA, false);
  assert.equal(low.uiComponents, false);
});

test('WeatherRadarAtlasContrastAuditor - getComplianceSummary and suggestAccessibleHex', () => {
  const auditor = new WeatherRadarAtlasContrastAuditor();
  const summary = auditor.getComplianceSummary('#777777', '#ffffff');
  assert.equal(summary.normalAA, false);
  assert.equal(summary.largeAA, true);
  const suggested = auditor.suggestAccessibleHex('#999999', '#ffffff', 4.5);
  assert.ok(auditor.calculateRatio(suggested, '#ffffff') >= 4.5);
  assert.equal(auditor.suggestAccessibleHex('#000000', '#ffffff', 4.5), '#000000');
});

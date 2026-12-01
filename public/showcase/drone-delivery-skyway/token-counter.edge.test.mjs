import test from 'node:test';
import assert from 'node:assert/strict';
import { DroneDeliverySkywayTokenAnalyzer } from './token-counter.js';

test('Issue #3494 - tokenizes flight telemetry and preserves emoji/CJK boundaries', () => {
  const analyzer = new DroneDeliverySkywayTokenAnalyzer();
  const input = 'Route SKY-901 ✈️ alt=120m 航路OK';
  const res = analyzer.estimateTokens(input);
  assert.ok(Array.isArray(res.tokens));
  assert.equal(res.tokens.length, res.count);
  assert.equal(res.tokens.join(''), input);
  assert.equal(analyzer.calculateByteSize(input) > input.length, true);
});

test('Issue #3494 - getTokenDensity enforces nominal, warning, and critical thresholds', () => {
  const analyzer = new DroneDeliverySkywayTokenAnalyzer();
  const low = analyzer.getTokenDensity('alpha beta', 100);
  assert.equal(low.thresholdStatus, 'nominal');

  const warn = analyzer.getTokenDensity('a '.repeat(7).trim(), 10);
  assert.equal(warn.thresholdStatus, 'warning');

  const crit = analyzer.getTokenDensity('a '.repeat(9).trim(), 10);
  assert.equal(crit.thresholdStatus, 'critical');
});

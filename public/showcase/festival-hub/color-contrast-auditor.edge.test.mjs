import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FestivalHubContrastAuditor } from './color-contrast-auditor.js';

test('Issue #3548 - contrast matrix and best foreground selection enforce WCAG 2.1 thresholds', () => {
  const auditor = new FestivalHubContrastAuditor();
  const palette = ['#0f172a', '#f8fafc', '#f43f5e', '#facc15'];
  const matrix = auditor.generateContrastMatrix(palette);
  assert.equal(matrix.length, 4);
  for (let i = 0; i < 4; i++) {
    assert.equal(matrix[i].length, 4);
    assert.equal(Math.round(matrix[i][i].ratio), 1);
  }

  const best = auditor.findBestForeground('#0f172a', ['#1e293b', '#f8fafc', '#94a3b8']);
  assert.equal(best.color, '#f8fafc');
  assert.equal(auditor.evaluateWcagCompliance(best.ratio).aaaNormal, true);
});

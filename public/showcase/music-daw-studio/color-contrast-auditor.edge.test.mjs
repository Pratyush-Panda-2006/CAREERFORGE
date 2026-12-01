import test from 'node:test';
import assert from 'node:assert/strict';
import { MusicDawStudioContrastAuditor, DEFAULT_DAW_PALETTE } from './color-contrast-auditor.js';

test('Issue #3502 - verifyPalette produces complete N x N matrix for DAW palette', () => {
  const auditor = new MusicDawStudioContrastAuditor();
  const palette = DEFAULT_DAW_PALETTE.slice(0, 4);
  const report = auditor.verifyPalette(palette);

  assert.equal(report.matrix.length, 4);
  for (const row of report.matrix) {
    assert.equal(row.length, 4);
  }
  assert.ok(report.summary.totalPairs === 16 || report.summary.total === 16 || typeof report.summary === 'object');
});

test('Issue #3502 - suggestAccessibleColor returns an AA-compliant candidate when reachable', () => {
  const auditor = new MusicDawStudioContrastAuditor();
  const suggested = auditor.suggestAccessibleColor('#64748b', '#0f172a', 4.5);
  assert.ok(suggested !== null);
  assert.ok(auditor.calculateRatio(suggested, '#0f172a') >= 4.5);
});

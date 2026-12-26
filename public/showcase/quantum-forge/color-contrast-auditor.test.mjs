import test from 'node:test';
import assert from 'node:assert/strict';
import { QuantumForgeContrastAuditor, normalizeHex } from './color-contrast-auditor.js';

test('normalizeHex expands 3-digit hex and rejects invalid colors', () => {
    assert.equal(normalizeHex('#abc'), '#AABBCC');
    assert.equal(normalizeHex('0f172a'), '#0F172A');
    assert.throws(() => normalizeHex('xyz'), /Invalid hex color/);
});

test('getLuminance and calculateRatio compute WCAG 2.1 contrast ratios accurately', () => {
    const auditor = new QuantumForgeContrastAuditor();
    assert.equal(auditor.getLuminance('#000000'), 0);
    assert.equal(auditor.getLuminance('#FFFFFF'), 1);
    assert.equal(auditor.calculateRatio('#FFFFFF', '#000000'), 21);
    assert.equal(auditor.calculateRatio('#0F172A', '#0F172A'), 1);
});

test('evaluateWcagCompliance classifies AA and AAA thresholds', () => {
    const auditor = new QuantumForgeContrastAuditor();
    assert.deepEqual(auditor.evaluateWcagCompliance(2.5), {
        ratio: 2.5,
        aaNormal: false,
        aaLarge: false,
        aaaNormal: false,
        aaaLarge: false,
    });
    assert.deepEqual(auditor.evaluateWcagCompliance(4.8), {
        ratio: 4.8,
        aaNormal: true,
        aaLarge: true,
        aaaNormal: false,
        aaaLarge: true,
    });
    assert.deepEqual(auditor.evaluateWcagCompliance(7.5), {
        ratio: 7.5,
        aaNormal: true,
        aaLarge: true,
        aaaNormal: true,
        aaaLarge: true,
    });
});

test('auditPaletteMatrix generates N x N pairings with WCAG tiers', () => {
    const auditor = new QuantumForgeContrastAuditor();
    const matrix = auditor.auditPaletteMatrix(['#FFFFFF', '#000000']);
    assert.equal(matrix.length, 2);
    assert.equal(matrix[0][0].ratio, 1);
    assert.equal(matrix[0][0].tier, 'FAIL');
    assert.equal(matrix[0][1].ratio, 21);
    assert.equal(matrix[0][1].tier, 'AAA');
    assert.throws(() => auditor.auditPaletteMatrix([]), TypeError);
});

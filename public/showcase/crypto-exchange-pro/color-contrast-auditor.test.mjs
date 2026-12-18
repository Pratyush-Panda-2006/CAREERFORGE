import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { CryptoExchangeProContrastAuditor } from './color-contrast-auditor.js';

const here = dirname(fileURLToPath(import.meta.url));

test('the page loads the script by the name the HTML asks for', () => {
  const html = readFileSync(join(here, 'color-contrast-auditor.html'), 'utf8');
  const match = html.match(/<script[^>]+src="\.\/([^"]+)"/);
  assert.ok(match, 'the page has a module script');
  assert.equal(existsSync(join(here, match[1])), true, `${match[1]} exists next to the page`);
});

test('getLuminance: black is 0, white is 1, and 3-digit hex expands', () => {
  const a = new CryptoExchangeProContrastAuditor();
  assert.equal(a.getLuminance('#000000'), 0);
  assert.equal(a.getLuminance('#FFFFFF'), 1);
  assert.equal(a.getLuminance('#fff'), a.getLuminance('#FFFFFF'));
});

test('calculateRatio: black on white is 21:1 and the order of colours does not matter', () => {
  const a = new CryptoExchangeProContrastAuditor();
  assert.equal(a.calculateRatio('#000000', '#FFFFFF'), 21);
  assert.equal(a.calculateRatio('#FFFFFF', '#000000'), 21);
  assert.equal(a.calculateRatio('#777777', '#777777'), 1);
});

test('calculateRatio: a known mid-grey pair lands on the WCAG AA boundary', () => {
  const a = new CryptoExchangeProContrastAuditor();
  // #767676 on white is the lightest grey that still passes AA for normal text.
  assert.equal(a.calculateRatio('#767676', '#FFFFFF'), 4.54);
});

test('calculateRatio: rejects colours that are not valid hex', () => {
  const a = new CryptoExchangeProContrastAuditor();
  assert.throws(() => a.calculateRatio('red', '#FFFFFF'), /Invalid hex color/);
  assert.throws(() => a.getLuminance('#12345'), /Invalid hex color/);
  assert.throws(() => a.getLuminance(''), /Invalid hex color/);
});

test('evaluateWcagCompliance: thresholds for AA and AAA, normal and large text', () => {
  const a = new CryptoExchangeProContrastAuditor();
  assert.deepEqual(a.evaluateWcagCompliance(7), { ratio: 7, aaNormal: true, aaLarge: true, aaaNormal: true, aaaLarge: true });
  assert.deepEqual(a.evaluateWcagCompliance(4.5), { ratio: 4.5, aaNormal: true, aaLarge: true, aaaNormal: false, aaaLarge: true });
  assert.deepEqual(a.evaluateWcagCompliance(3), { ratio: 3, aaNormal: false, aaLarge: true, aaaNormal: false, aaaLarge: false });
  assert.deepEqual(a.evaluateWcagCompliance(2.99), { ratio: 2.99, aaNormal: false, aaLarge: false, aaaNormal: false, aaaLarge: false });
});

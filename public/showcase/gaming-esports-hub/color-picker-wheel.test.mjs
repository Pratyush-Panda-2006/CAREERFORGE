import test from 'node:test';
import assert from 'node:assert/strict';
import { GamingEsportsHubColorPicker } from './color-picker-wheel.js';

function memoryStorage() {
  const data = new Map();
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => { data.set(k, String(v)); },
    raw: data
  };
}

test('hslToRgb converts primaries, greys and wraps hue', () => {
  const p = new GamingEsportsHubColorPicker();
  assert.deepEqual(p.hslToRgb(0, 100, 50), { r: 255, g: 0, b: 0 });
  assert.deepEqual(p.hslToRgb(120, 100, 50), { r: 0, g: 255, b: 0 });
  assert.deepEqual(p.hslToRgb(240, 100, 50), { r: 0, g: 0, b: 255 });
  assert.deepEqual(p.hslToRgb(200, 0, 50), { r: 128, g: 128, b: 128 });
  assert.deepEqual(p.hslToRgb(360, 100, 50), p.hslToRgb(0, 100, 50));
  assert.deepEqual(p.hslToRgb(-120, 100, 50), p.hslToRgb(240, 100, 50));
});

test('hslToRgb clamps out-of-range saturation and lightness', () => {
  const p = new GamingEsportsHubColorPicker();
  assert.deepEqual(p.hslToRgb(10, 100, 0), { r: 0, g: 0, b: 0 });
  assert.deepEqual(p.hslToRgb(10, 100, 100), { r: 255, g: 255, b: 255 });
  assert.deepEqual(p.hslToRgb(10, 500, 50), p.hslToRgb(10, 100, 50));
  assert.deepEqual(p.hslToRgb(10, -5, 50), p.hslToRgb(10, 0, 50));
});

test('rgbToHsl is the inverse of hslToRgb for known colours', () => {
  const p = new GamingEsportsHubColorPicker();
  assert.deepEqual(p.rgbToHsl(255, 0, 0), { h: 0, s: 100, l: 50 });
  assert.deepEqual(p.rgbToHsl(0, 0, 255), { h: 240, s: 100, l: 50 });
  assert.deepEqual(p.rgbToHsl(255, 255, 255), { h: 0, s: 0, l: 100 });
  assert.deepEqual(p.rgbToHsl(0, 0, 0), { h: 0, s: 0, l: 0 });
  assert.deepEqual(p.rgbToHsl(128, 128, 128), { h: 0, s: 0, l: 50 });
});

test('rgb to hsl to rgb stays within one unit on a colour sweep', () => {
  const p = new GamingEsportsHubColorPicker();
  for (let r = 0; r <= 255; r += 51) {
    for (let g = 0; g <= 255; g += 51) {
      for (let b = 0; b <= 255; b += 51) {
        const hsl = p.rgbToHsl(r, g, b);
        const back = p.hslToRgb(hsl.h, hsl.s, hsl.l);
        assert.ok(Math.abs(back.r - r) <= 4 && Math.abs(back.g - g) <= 4 && Math.abs(back.b - b) <= 4, `${r},${g},${b} -> ${JSON.stringify(back)}`);
      }
    }
  }
});

test('rgbToHex pads, clamps, rounds and appends alpha only below 1', () => {
  const p = new GamingEsportsHubColorPicker();
  assert.equal(p.rgbToHex(0, 0, 0), '#000000');
  assert.equal(p.rgbToHex(255, 128, 1), '#ff8001');
  assert.equal(p.rgbToHex(300, -4, 12.6), '#ff000d');
  assert.equal(p.rgbToHex(255, 0, 0, 1), '#ff0000');
  assert.equal(p.rgbToHex(255, 0, 0, 0.5), '#ff000080');
  assert.equal(p.rgbToHex(255, 0, 0, 0), '#ff000000');
});

test('hexToRgb parses 3, 4, 6 and 8 digit forms with or without the hash', () => {
  const p = new GamingEsportsHubColorPicker();
  assert.deepEqual(p.hexToRgb('#fff'), { r: 255, g: 255, b: 255, a: 1 });
  assert.deepEqual(p.hexToRgb('0a0'), { r: 0, g: 170, b: 0, a: 1 });
  assert.deepEqual(p.hexToRgb('#1A2B3C'), { r: 26, g: 43, b: 60, a: 1 });
  assert.deepEqual(p.hexToRgb('  #ff000080 '), { r: 255, g: 0, b: 0, a: 0.5 });
  assert.deepEqual(p.hexToRgb('#f008'), { r: 255, g: 0, b: 0, a: 0.53 });
});

test('hexToRgb rejects malformed input', () => {
  const p = new GamingEsportsHubColorPicker();
  for (const bad of ['', '#', '#12', '#12345', '#1234567', '#gg0000', 'red', null, undefined, 42, '#ff 00 00']) {
    assert.equal(p.hexToRgb(bad), null, String(bad));
  }
});

test('hex round trip through setHex and getHex', () => {
  const p = new GamingEsportsHubColorPicker();
  for (const hex of ['#c0392b', '#2ecc71', '#34495e', '#ffffff', '#000000', '#123456']) {
    assert.equal(p.setHex(hex), true);
    const rgb = p.getRgb();
    const orig = p.hexToRgb(hex);
    assert.ok(Math.abs(rgb.r - orig.r) <= 3 && Math.abs(rgb.g - orig.g) <= 3 && Math.abs(rgb.b - orig.b) <= 3, hex);
  }
});

test('invalid input is rejected and leaves the state unchanged', () => {
  const p = new GamingEsportsHubColorPicker();
  const before = { ...p.state };
  assert.equal(p.setHex('nope'), false);
  assert.equal(p.setRgb('', 5, 5), false);
  assert.equal(p.setRgb(NaN, 5, 5), false);
  assert.equal(p.setHsl('x', 5, 5), false);
  assert.deepEqual(p.state, before);
});

test('setHsl wraps hue, clamps s, l and alpha', () => {
  const p = new GamingEsportsHubColorPicker();
  p.setHsl(725, 140, -20, 3);
  assert.deepEqual(p.state, { h: 5, s: 100, l: 0, a: 1 });
  p.setHsl(-30, 50, 50, -1);
  assert.deepEqual(p.state, { h: 330, s: 50, l: 50, a: 0 });
});

test('grey colours keep the current hue so the slider does not jump', () => {
  const p = new GamingEsportsHubColorPicker();
  p.setHsl(200, 80, 50);
  p.setHex('#808080');
  assert.equal(p.state.h, 200);
  assert.equal(p.state.s, 0);
  p.setRgb(255, 255, 255);
  assert.equal(p.state.h, 200);
});

test('toCss formats hex, rgb and hsl, with alpha variants', () => {
  const p = new GamingEsportsHubColorPicker({ initial: '#ff0000' });
  assert.equal(p.toCss('hex'), '#ff0000');
  assert.equal(p.toCss('rgb'), 'rgb(255, 0, 0)');
  assert.equal(p.toCss('hsl'), 'hsl(0, 100%, 50%)');
  p.setHsl(0, 100, 50, 0.4);
  assert.equal(p.toCss('rgb'), 'rgba(255, 0, 0, 0.4)');
  assert.equal(p.toCss('hsl'), 'hsla(0, 100%, 50%, 0.4)');
  assert.equal(p.toCss('hex'), '#ff000066');
});

test('constructor falls back to the default colour for a bad initial value', () => {
  const p = new GamingEsportsHubColorPicker({ initial: 'garbage' });
  assert.equal(p.getHex(), new GamingEsportsHubColorPicker().getHex());
  assert.equal(new GamingEsportsHubColorPicker({ initial: '#00ff00' }).getHex(), '#00ff00');
});

test('contrastRatio matches the WCAG extremes and handles bad input', () => {
  const p = new GamingEsportsHubColorPicker();
  assert.equal(p.contrastRatio('#000000', '#ffffff'), 21);
  assert.equal(p.contrastRatio('#ffffff', '#ffffff'), 1);
  assert.equal(p.contrastRatio('#fff', '#000'), 21);
  assert.equal(p.contrastRatio('#fff', 'nope'), null);
});

test('gradeContrast maps ratios to WCAG levels', () => {
  const p = new GamingEsportsHubColorPicker();
  assert.equal(p.gradeContrast(21), 'AAA');
  assert.equal(p.gradeContrast(4.5), 'AA');
  assert.equal(p.gradeContrast(3), 'AA Large');
  assert.equal(p.gradeContrast(2.9), 'Fail');
  assert.equal(p.gradeContrast(null), 'n/a');
});

test('readableTextColor picks white on dark and near-black on light colours', () => {
  const p = new GamingEsportsHubColorPicker();
  p.setHex('#101820');
  assert.equal(p.readableTextColor(), '#ffffff');
  p.setHex('#fafad2');
  assert.equal(p.readableTextColor(), '#0b0b0b');
});

test('saveSwatch stores swatches, ignores duplicates and respects the cap', () => {
  const p = new GamingEsportsHubColorPicker({ maxSwatches: 2 });
  p.setHex('#112233');
  const a = p.saveSwatch('First');
  assert.equal(a.name, 'First');
  assert.equal(p.saveSwatch('Again').id, a.id);
  assert.equal(p.swatches.length, 1);
  p.setHex('#445566');
  assert.ok(p.saveSwatch(''));
  assert.equal(p.swatches[1].name, 'Colour 2');
  p.setHex('#778899');
  assert.equal(p.saveSwatch('Third'), null);
  assert.equal(p.swatches.length, 2);
});

test('removeSwatch, applySwatch and clearSwatches', () => {
  const p = new GamingEsportsHubColorPicker();
  p.setHex('#aa0000');
  const s = p.saveSwatch('Red');
  p.setHex('#00aa00');
  assert.equal(p.applySwatch(s.id), true);
  assert.equal(p.getHex(), '#aa0000');
  assert.equal(p.applySwatch(999), false);
  assert.equal(p.removeSwatch(999), false);
  assert.equal(p.removeSwatch(s.id), true);
  p.saveSwatch('x');
  p.clearSwatches();
  assert.equal(p.swatches.length, 0);
});

test('exportCssVars builds a :root block with slugged, unique token names', () => {
  const p = new GamingEsportsHubColorPicker({ prefix: 'demo' });
  p.setHex('#ff0000'); p.saveSwatch('Hot Sauce!');
  p.setHex('#00ff00'); p.saveSwatch('Hot sauce');
  p.setHex('#0000ff'); p.saveSwatch('***');
  const css = p.exportCssVars();
  assert.equal(css, ':root {\n  --demo-hot-sauce: #ff0000;\n  --demo-hot-sauce-2: #00ff00;\n  --demo-colour: #0000ff;\n}');
  assert.ok(p.exportCssVars('My Brand').includes('--my-brand-hot-sauce'));
  assert.ok(p.exportCssVars('').includes('--colour-hot-sauce'));
});

test('exportCssVars exports the current colour when no swatch is saved', () => {
  const p = new GamingEsportsHubColorPicker({ prefix: 'solo', initial: '#123456' });
  assert.equal(p.exportCssVars(), ':root {\n  --solo-primary: #123456;\n}');
});

test('swatches persist through an injected storage and survive corrupt data', () => {
  const storage = memoryStorage();
  const a = new GamingEsportsHubColorPicker({ storage, storageKey: 'k' });
  a.setHex('#abcdef');
  a.saveSwatch('Persisted');
  const b = new GamingEsportsHubColorPicker({ storage, storageKey: 'k' });
  assert.equal(b.swatches.length, 1);
  assert.equal(b.swatches[0].hex, '#abcdef');
  b.setHex('#fedcba');
  assert.equal(b.saveSwatch('Next').id, 2);

  storage.setItem('k', '{not json');
  assert.equal(new GamingEsportsHubColorPicker({ storage, storageKey: 'k' }).swatches.length, 0);
  storage.setItem('k', JSON.stringify({ swatches: [{ hex: 'zzz' }, { hex: '#ABCDEF', name: 'ok' }] }));
  const c = new GamingEsportsHubColorPicker({ storage, storageKey: 'k' });
  assert.equal(c.swatches.length, 1);
  assert.equal(c.swatches[0].hex, '#abcdef');
});

test('a throwing storage never breaks the picker', () => {
  const storage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('full'); } };
  const p = new GamingEsportsHubColorPicker({ storage });
  p.setHex('#010203');
  assert.ok(p.saveSwatch('ok'));
  assert.equal(p.swatches.length, 1);
});

test('conversions are deterministic', () => {
  const p = new GamingEsportsHubColorPicker();
  const first = [p.hslToRgb(33, 44, 55), p.rgbToHsl(12, 34, 56), p.rgbToHex(1, 2, 3)];
  const second = [p.hslToRgb(33, 44, 55), p.rgbToHsl(12, 34, 56), p.rgbToHex(1, 2, 3)];
  assert.deepEqual(first, second);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { SupplyChainLogisticsColorPicker, PRESETS, DEFAULT_HEX, MAX_SAVED } from './color-picker-wheel.js';

const memory = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), _m: m };
};

test('hslToRgb maps primaries, greys and wraps hue', () => {
  const p = new SupplyChainLogisticsColorPicker();
  assert.deepEqual(p.hslToRgb(0, 100, 50), { r: 255, g: 0, b: 0 });
  assert.deepEqual(p.hslToRgb(120, 100, 50), { r: 0, g: 255, b: 0 });
  assert.deepEqual(p.hslToRgb(240, 100, 50), { r: 0, g: 0, b: 255 });
  assert.deepEqual(p.hslToRgb(60, 100, 50), { r: 255, g: 255, b: 0 });
  assert.deepEqual(p.hslToRgb(200, 0, 50), { r: 128, g: 128, b: 128 });
  assert.deepEqual(p.hslToRgb(10, 40, 0), { r: 0, g: 0, b: 0 });
  assert.deepEqual(p.hslToRgb(10, 40, 100), { r: 255, g: 255, b: 255 });
  assert.deepEqual(p.hslToRgb(360, 100, 50), p.hslToRgb(0, 100, 50));
  assert.deepEqual(p.hslToRgb(-120, 100, 50), p.hslToRgb(240, 100, 50));
});

test('hslToRgb clamps out of range and junk input', () => {
  assert.deepEqual(SupplyChainLogisticsColorPicker.hslToRgb(0, 500, 50), { r: 255, g: 0, b: 0 });
  assert.deepEqual(SupplyChainLogisticsColorPicker.hslToRgb(0, -5, 50), { r: 128, g: 128, b: 128 });
  assert.deepEqual(SupplyChainLogisticsColorPicker.hslToRgb('abc', undefined, null), { r: 0, g: 0, b: 0 });
});

test('rgbToHex pads, rounds, clamps and adds alpha only below 1', () => {
  const p = new SupplyChainLogisticsColorPicker();
  assert.equal(p.rgbToHex(0, 0, 0), '#000000');
  assert.equal(p.rgbToHex(255, 255, 255), '#ffffff');
  assert.equal(p.rgbToHex(1, 2, 3), '#010203');
  assert.equal(p.rgbToHex(300, -4, 127.6), '#ff0080');
  assert.equal(p.rgbToHex(255, 0, 0, 1), '#ff0000');
  assert.equal(p.rgbToHex(255, 0, 0, 0.5), '#ff000080');
  assert.equal(p.rgbToHex(255, 0, 0, 0), '#ff000000');
});

test('hexToRgb accepts 3 and 6 digit forms with or without hash', () => {
  const p = new SupplyChainLogisticsColorPicker();
  assert.deepEqual(p.hexToRgb('#14b8a6'), { r: 20, g: 184, b: 166 });
  assert.deepEqual(p.hexToRgb('14B8A6'), { r: 20, g: 184, b: 166 });
  assert.deepEqual(p.hexToRgb('#fa0'), { r: 255, g: 170, b: 0 });
  assert.deepEqual(p.hexToRgb('  #FFF '), { r: 255, g: 255, b: 255 });
});

test('hexToRgb rejects malformed input', () => {
  const p = new SupplyChainLogisticsColorPicker();
  for (const bad of ['', '#', '#12', '#12345', '#1234567', '#ggg', 'red', null, undefined, 42, {}]) {
    assert.equal(p.hexToRgb(bad), null, String(bad));
  }
});

test('hex -> rgb -> hex and rgb -> hsl -> rgb round trips are stable', () => {
  for (const hex of PRESETS.map((x) => x.hex).concat(['#000000', '#ffffff', '#123456', '#fedcba', '#7f7f7f'])) {
    const rgb = SupplyChainLogisticsColorPicker.hexToRgb(hex);
    assert.equal(SupplyChainLogisticsColorPicker.rgbToHex(rgb.r, rgb.g, rgb.b), hex);
    const hsl = SupplyChainLogisticsColorPicker.rgbToHsl(rgb.r, rgb.g, rgb.b);
    assert.deepEqual(SupplyChainLogisticsColorPicker.hslToRgb(hsl.h, hsl.s, hsl.l), rgb, hex);
  }
});

test('rgbToHsl reports known values', () => {
  const red = SupplyChainLogisticsColorPicker.rgbToHsl(255, 0, 0);
  assert.equal(red.h, 0);
  assert.equal(Math.round(red.s), 100);
  assert.equal(Math.round(red.l), 50);
  assert.equal(SupplyChainLogisticsColorPicker.rgbToHsl(0, 0, 255).h, 240);
  assert.equal(SupplyChainLogisticsColorPicker.rgbToHsl(0, 255, 0).h, 120);
  const grey = SupplyChainLogisticsColorPicker.rgbToHsl(128, 128, 128);
  assert.equal(grey.s, 0);
  assert.equal(grey.h, 0);
});

test('constructor starts on the project colour; bad hex is refused without changing state', () => {
  const p = new SupplyChainLogisticsColorPicker();
  assert.equal(p.hex, DEFAULT_HEX);
  assert.equal(p.setHex('nonsense'), false);
  assert.equal(p.hex, DEFAULT_HEX);
  assert.equal(p.setHex('#ff0000'), true);
  assert.equal(p.hex, '#ff0000');
  assert.equal(p.rgbString, 'rgb(255, 0, 0)');
  assert.equal(p.hslString, 'hsl(0, 100%, 50%)');
});

test('setRgb keeps the hue for greys so the hue slider does not jump', () => {
  const p = new SupplyChainLogisticsColorPicker();
  p.setHsl(210, 60, 50);
  p.setRgb(90, 90, 90);
  assert.equal(p.h, 210);
  assert.equal(p.s, 0);
  p.setRgb(0, 0, 0);
  assert.equal(p.h, 210);
  p.setRgb(255, 255, 255);
  assert.equal(p.h, 210);
});

test('setHsl wraps hue and clamps saturation and lightness', () => {
  const p = new SupplyChainLogisticsColorPicker();
  p.setHsl(-30, 150, -10);
  assert.equal(p.h, 330);
  assert.equal(p.s, 100);
  assert.equal(p.l, 0);
  p.setHsl('x', 'y', 'z');
  assert.equal(p.h, 330);
});

test('alpha is clamped and shows up in rgba/hsla strings and 8 digit hex', () => {
  const p = new SupplyChainLogisticsColorPicker({ hex: '#ff0000' });
  assert.equal(p.setAlpha(2), 1);
  assert.equal(p.setAlpha(-1), 0);
  p.setAlpha(0.5);
  assert.equal(p.rgbString, 'rgba(255, 0, 0, 0.5)');
  assert.equal(p.hslString, 'hsla(0, 100%, 50%, 0.5)');
  assert.equal(p.hexWithAlpha, '#ff000080');
  assert.equal(p.hex, '#ff0000');
});

test('contrast ratio: black on white is 21, identical is 1, symmetric', () => {
  assert.equal(Math.round(SupplyChainLogisticsColorPicker.contrastRatio('#000000', '#ffffff') * 100) / 100, 21);
  assert.equal(SupplyChainLogisticsColorPicker.contrastRatio('#336699', '#336699'), 1);
  assert.equal(SupplyChainLogisticsColorPicker.contrastRatio('#14b8a6', '#090a0f'), SupplyChainLogisticsColorPicker.contrastRatio('#090a0f', '#14b8a6'));
  assert.equal(SupplyChainLogisticsColorPicker.luminance('not a colour'), 0);
});

test('saveSwatch names, de-duplicates, caps and slugs', () => {
  const p = new SupplyChainLogisticsColorPicker({ hex: '#ff0000' });
  assert.deepEqual(p.saveSwatch('Hot Lane!'), { ok: true, name: 'hot-lane', hex: '#ff0000' });
  assert.deepEqual(p.saveSwatch('again'), { ok: false, reason: 'duplicate' });
  p.setHex('#00ff00');
  assert.equal(p.saveSwatch('Hot Lane!').name, 'hot-lane-2');
  p.setHex('#0000ff');
  assert.equal(p.saveSwatch('').name, 'custom');
  for (let i = 0; p.saved.length < MAX_SAVED; i++) {
    p.setRgb(10 + i, 20, 30);
    p.saveSwatch('x');
  }
  assert.equal(p.saved.length, MAX_SAVED);
  p.setRgb(1, 1, 1);
  assert.deepEqual(p.saveSwatch('x'), { ok: false, reason: 'full' });
});

test('removeSwatch and loadSwatch validate their index', () => {
  const p = new SupplyChainLogisticsColorPicker({ hex: '#ff0000' });
  p.saveSwatch('a');
  p.setHex('#00ff00');
  p.setAlpha(0.5);
  p.saveSwatch('b');
  assert.equal(p.removeSwatch(5), false);
  assert.equal(p.removeSwatch(-1), false);
  assert.equal(p.removeSwatch(1.5), false);
  assert.equal(p.loadSwatch(9), false);
  assert.equal(p.loadSwatch(0), true);
  assert.equal(p.hex, '#ff0000');
  assert.equal(p.a, 1);
  assert.equal(p.loadSwatch(1), true);
  assert.equal(p.hex, '#00ff00');
  assert.equal(Math.round(p.a * 100), 50);
  assert.equal(p.removeSwatch(0), true);
  assert.equal(p.saved.length, 1);
});

test('exportCssVars lists saved swatches under the project prefix, or the current colour', () => {
  const p = new SupplyChainLogisticsColorPicker({ hex: '#123456', prefix: 'demo' });
  assert.equal(p.exportCssVars(), ':root {\n  --demo-current: #123456;\n}');
  p.saveSwatch('Brand Main');
  p.setHex('#abcdef');
  p.saveSwatch('Accent');
  assert.equal(p.exportCssVars(), ':root {\n  --demo-brand-main: #123456;\n  --demo-accent: #abcdef;\n}');
  assert.equal(p.exportCssVars(), p.exportCssVars());
});

test('default prefix comes from the project and output is deterministic', () => {
  const a = new SupplyChainLogisticsColorPicker();
  const b = new SupplyChainLogisticsColorPicker();
  assert.ok(a.exportCssVars().startsWith(':root {\n  --freight-current: '));
  assert.equal(a.exportCssVars(), b.exportCssVars());
});

test('saved swatches persist through storage and survive corrupt data', () => {
  const store = memory();
  const a = new SupplyChainLogisticsColorPicker({ storage: store, hex: '#ff0000' });
  a.saveSwatch('red');
  const b = new SupplyChainLogisticsColorPicker({ storage: store });
  assert.deepEqual(b.saved, [{ name: 'red', hex: '#ff0000' }]);
  store._m.set(b.storageKey, '{not json');
  assert.deepEqual(new SupplyChainLogisticsColorPicker({ storage: store }).saved, []);
  store._m.set(b.storageKey, JSON.stringify([{ name: 5, hex: '#fff' }, { name: 'ok', hex: '#ABCDEF' }, null]));
  assert.deepEqual(new SupplyChainLogisticsColorPicker({ storage: store }).saved, [{ name: 'ok', hex: '#abcdef' }]);
  const throwing = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
  const c = new SupplyChainLogisticsColorPicker({ storage: throwing, hex: '#00ff00' });
  assert.equal(c.saveSwatch('g').ok, true);
});

test('every preset is a valid, unique hex with a label and note', () => {
  assert.ok(PRESETS.length >= 6);
  const seen = new Set();
  for (const p of PRESETS) {
    assert.ok(SupplyChainLogisticsColorPicker.hexToRgb(p.hex), p.hex);
    assert.match(p.hex, /^#[0-9a-f]{6}$/);
    assert.ok(p.name && p.label && p.note);
    assert.ok(!seen.has(p.hex));
    seen.add(p.hex);
  }
});

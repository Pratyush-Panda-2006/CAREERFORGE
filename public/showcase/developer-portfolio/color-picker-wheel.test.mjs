import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DeveloperPortfolioColorPicker, hslToRgb, rgbToHsl, rgbToHex, hexToRgb, normalizeHex, parseColor, formatRgb, formatHsl,
  normalizeHue, contrastRatio, wcagLevel, readableTextOn, slugify, buildCssVars, clamp
} from './color-picker-wheel.js';

test('hslToRgb hits the primary and secondary corners', () => {
  assert.deepEqual(hslToRgb(0, 100, 50), { r: 255, g: 0, b: 0 });
  assert.deepEqual(hslToRgb(60, 100, 50), { r: 255, g: 255, b: 0 });
  assert.deepEqual(hslToRgb(120, 100, 50), { r: 0, g: 255, b: 0 });
  assert.deepEqual(hslToRgb(180, 100, 50), { r: 0, g: 255, b: 255 });
  assert.deepEqual(hslToRgb(240, 100, 50), { r: 0, g: 0, b: 255 });
  assert.deepEqual(hslToRgb(300, 100, 50), { r: 255, g: 0, b: 255 });
});

test('hslToRgb handles black, white and greys at any hue', () => {
  assert.deepEqual(hslToRgb(200, 80, 0), { r: 0, g: 0, b: 0 });
  assert.deepEqual(hslToRgb(200, 80, 100), { r: 255, g: 255, b: 255 });
  assert.deepEqual(hslToRgb(123, 0, 50), { r: 128, g: 128, b: 128 });
});

test('hslToRgb wraps and clamps out-of-range input without NaN', () => {
  assert.deepEqual(hslToRgb(360, 100, 50), hslToRgb(0, 100, 50));
  assert.deepEqual(hslToRgb(-120, 100, 50), hslToRgb(240, 100, 50));
  assert.deepEqual(hslToRgb(720 + 60, 100, 50), hslToRgb(60, 100, 50));
  assert.deepEqual(hslToRgb(10, 500, 50), hslToRgb(10, 100, 50));
  assert.deepEqual(hslToRgb(10, -5, 50), hslToRgb(10, 0, 50));
  const bad = hslToRgb(NaN, undefined, 'x');
  Object.values(bad).forEach((v) => assert.ok(Number.isInteger(v)));
});

test('rgbToHsl matches known values', () => {
  assert.deepEqual(rgbToHsl(255, 0, 0), { h: 0, s: 100, l: 50 });
  assert.deepEqual(rgbToHsl(0, 0, 0), { h: 0, s: 0, l: 0 });
  assert.deepEqual(rgbToHsl(255, 255, 255), { h: 0, s: 0, l: 100 });
  const blue = rgbToHsl(0, 0, 255);
  assert.equal(blue.h, 240);
});

test('RGB -> HSL -> RGB round trips exactly across a coarse sweep', () => {
  const steps = [0, 1, 17, 64, 100, 128, 200, 254, 255];
  for (const r of steps) for (const g of steps) for (const b of steps) {
    const hsl = rgbToHsl(r, g, b);
    assert.deepEqual(hslToRgb(hsl.h, hsl.s, hsl.l), { r, g, b }, `rgb(${r},${g},${b})`);
  }
});

test('rgbToHex pads, rounds and clamps', () => {
  assert.equal(rgbToHex(0, 0, 0), '#000000');
  assert.equal(rgbToHex(255, 255, 255), '#ffffff');
  assert.equal(rgbToHex(1, 2, 3), '#010203');
  assert.equal(rgbToHex(254.6, 0.4, 300), '#ff00ff');
  assert.equal(rgbToHex(-10, 12, 'x'), '#000c00');
});

test('hexToRgb accepts 3 and 6 digit forms, with or without #', () => {
  assert.deepEqual(hexToRgb('#f59e0b'), { r: 245, g: 158, b: 11 });
  assert.deepEqual(hexToRgb('F59E0B'), { r: 245, g: 158, b: 11 });
  assert.deepEqual(hexToRgb('#abc'), { r: 170, g: 187, b: 204 });
  assert.deepEqual(hexToRgb('  #0f0  '), { r: 0, g: 255, b: 0 });
});

test('hexToRgb rejects malformed input', () => {
  ['', '#', '#12', '#1234', '#12345', '#1234567', '#ggg', 'zzzzzz', '##fff', null, undefined, 42, {}].forEach((v) => {
    assert.equal(hexToRgb(v), null, String(v));
  });
});

test('hex round trip for every grey and a spread of colours', () => {
  for (let v = 0; v < 256; v += 5) {
    const hex = rgbToHex(v, v, v);
    assert.deepEqual(hexToRgb(hex), { r: v, g: v, b: v });
  }
  assert.equal(normalizeHex('#ABC'), '#aabbcc');
  assert.equal(normalizeHex('nope'), null);
});

test('parseColor reads hex, rgb(), hsl() and bare triples', () => {
  assert.deepEqual(parseColor('#f59e0b'), { r: 245, g: 158, b: 11 });
  assert.deepEqual(parseColor('rgb(245, 158, 11)'), { r: 245, g: 158, b: 11 });
  assert.deepEqual(parseColor('rgba(245 158 11 / 0.5)'), { r: 245, g: 158, b: 11 });
  assert.deepEqual(parseColor('245 158 11'), { r: 245, g: 158, b: 11 });
  assert.deepEqual(parseColor('hsl(120, 100%, 50%)'), { r: 0, g: 255, b: 0 });
  assert.deepEqual(parseColor('hsl(240deg 100% 50%)'), { r: 0, g: 0, b: 255 });
  assert.deepEqual(parseColor('120 100% 25%'), hslToRgb(120, 100, 25));
});

test('parseColor rejects out-of-range and junk', () => {
  ['', '   ', 'rgb(256, 0, 0)', 'rgb(-1, 0, 0)', 'rgb(1, 2)', 'rgb(a, b, c)', 'hsl(10, 101%, 50%)',
    'hsl(10, 50%, -1%)', 'banana', '1 2', null, undefined, 7].forEach((v) => {
    assert.equal(parseColor(v), null, String(v));
  });
});

test('formatters give stable CSS strings', () => {
  assert.equal(formatRgb({ r: 245, g: 158, b: 11 }), 'rgb(245, 158, 11)');
  assert.equal(formatHsl({ h: 37.6, s: 92.4, l: 50.2 }), 'hsl(38, 92%, 50%)');
  assert.equal(formatHsl({ h: 359.8, s: 10, l: 10 }), 'hsl(0, 10%, 10%)');
});

test('normalizeHue folds into [0, 360)', () => {
  assert.equal(normalizeHue(360), 0);
  assert.equal(normalizeHue(-1), 359);
  assert.equal(normalizeHue(725), 5);
  assert.equal(normalizeHue(NaN), 0);
  assert.equal(clamp(5, 0, 3), 3);
});

test('contrast ratio and WCAG levels', () => {
  assert.equal(Math.round(contrastRatio('#000000', '#ffffff')), 21);
  assert.equal(contrastRatio('#777777', '#777777'), 1);
  assert.equal(contrastRatio('nope', '#fff'), null);
  assert.equal(wcagLevel(21), 'AAA');
  assert.equal(wcagLevel(5), 'AA');
  assert.equal(wcagLevel(3.2), 'AA large');
  assert.equal(wcagLevel(2), 'Fail');
  assert.equal(wcagLevel(null), 'n/a');
  assert.equal(readableTextOn('#ffffff'), '#0b0b10');
  assert.equal(readableTextOn('#000000'), '#ffffff');
  assert.equal(readableTextOn('nonsense'), '#ffffff');
});

test('slugify keeps names safe for CSS custom properties', () => {
  assert.equal(slugify('Signal Amber!'), 'signal-amber');
  assert.equal(slugify('  Crème  brûlée '), 'creme-brulee');
  assert.equal(slugify(''), '');
  assert.equal(slugify(null), '');
  assert.ok(slugify('x'.repeat(100)).length <= 40);
});

test('buildCssVars numbers duplicates, skips bad hex and is deterministic', () => {
  const list = [
    { name: 'Brand', hex: '#F59E0B' },
    { name: 'brand', hex: '#111111' },
    { name: '', hex: '#222222' },
    { name: 'Broken', hex: 'nope' }
  ];
  const css = buildCssVars(list, { prefix: 'Nexus Store', current: '#abc' });
  assert.equal(css, [
    ':root {',
    '  --nexus-store-current: #aabbcc;',
    '  --nexus-store-brand: #f59e0b;',
    '  --nexus-store-brand-2: #111111;',
    '  --nexus-store-swatch-4: #222222;',
    '}'
  ].join('\n'));
  assert.equal(buildCssVars(list, { prefix: 'Nexus Store', current: '#abc' }), css);
  assert.equal(buildCssVars([], { prefix: '' }), ':root {\n\n}');
});

test('DeveloperPortfolioColorPicker starts from the initial colour and converts both ways', () => {
  const p = new DeveloperPortfolioColorPicker({ initial: '#f59e0b' });
  assert.equal(p.hex, '#f59e0b');
  assert.deepEqual(p.rgb, { r: 245, g: 158, b: 11 });
  assert.deepEqual(p.hexToRgb('#fff'), { r: 255, g: 255, b: 255 });
  assert.equal(p.rgbToHex(255, 0, 128), '#ff0080');
  assert.deepEqual(p.hslToRgb(0, 100, 50), { r: 255, g: 0, b: 0 });
  p.setHsl(240, 100, 50);
  assert.equal(p.hex, '#0000ff');
  p.setRgb(0, 255, 0);
  assert.equal(p.hex, '#00ff00');
  assert.equal(Math.round(p.h), 120);
});

test('DeveloperPortfolioColorPicker ignores invalid input and keeps the current colour', () => {
  const p = new DeveloperPortfolioColorPicker({ initial: '#336699' });
  assert.equal(p.setHex('not a colour'), false);
  assert.equal(p.setFromText('rgb(999,0,0)'), false);
  assert.equal(p.hex, '#336699');
  assert.equal(p.setFromText('hsl(0, 100%, 50%)'), true);
  assert.equal(p.hex, '#ff0000');
});

test('DeveloperPortfolioColorPicker keeps the hue when the colour turns grey', () => {
  const p = new DeveloperPortfolioColorPicker({ initial: '#336699' });
  const hue = p.h;
  p.setRgb(128, 128, 128);
  assert.equal(p.h, hue);
  assert.equal(p.s, 0);
});

test('DeveloperPortfolioColorPicker nudge clamps to the plane and setAlpha clamps to 0-1', () => {
  const p = new DeveloperPortfolioColorPicker({ initial: '#336699' });
  p.setHsl(10, 50, 50);
  p.nudge(100, 100);
  assert.equal(p.s, 100);
  assert.equal(p.l, 100);
  p.nudge(-500, -500);
  assert.equal(p.s, 0);
  assert.equal(p.l, 0);
  p.setAlpha(2);
  assert.equal(p.alpha, 1);
  p.setAlpha(-1);
  assert.equal(p.alpha, 0);
  p.setHex('#ff0000');
  p.setAlpha(0.456);
  assert.equal(p.cssRgba(), 'rgba(255, 0, 0, 0.46)');
});

test('DeveloperPortfolioColorPicker swatches: add, duplicate, limit, remove, load', () => {
  const p = new DeveloperPortfolioColorPicker({ initial: '#336699', maxSwatches: 3 });
  const a = p.addSwatch('  First  ', '#ff0000');
  assert.equal(a.name, 'First');
  assert.equal(p.addSwatch('Again', '#FF0000'), null, 'same hex is not saved twice');
  assert.equal(p.addSwatch('Bad', 'zzz'), null);
  const b = p.addSwatch('', '#00ff00');
  assert.equal(b.name, 'Swatch 2');
  p.addSwatch('Third', '#0000ff');
  assert.equal(p.addSwatch('Fourth', '#ffffff'), null, 'strip is full');
  assert.equal(p.swatches.length, 3);
  assert.equal(p.loadSwatch(b.id), true);
  assert.equal(p.hex, '#00ff00');
  assert.equal(p.loadSwatch('nope'), false);
  assert.equal(p.removeSwatch(a.id), true);
  assert.equal(p.removeSwatch(a.id), false);
  assert.equal(p.swatches.length, 2);
  p.clearSwatches();
  assert.equal(p.swatches.length, 0);
});

test('DeveloperPortfolioColorPicker exportCssVars lists current colour then saved swatches', () => {
  const p = new DeveloperPortfolioColorPicker({ initial: '#112233', prefix: 'devcraft', swatches: [{ name: 'Alpha One', hex: '#445566' }] });
  const css = p.exportCssVars();
  assert.ok(css.startsWith(':root {'));
  assert.ok(css.includes('--devcraft-current: #112233;'));
  assert.ok(css.includes('--devcraft-alpha-one: #445566;'));
  assert.ok(css.endsWith('}'));
  p.setHex('#abcdef');
  assert.ok(p.exportCssVars().includes('--devcraft-current: #abcdef;'));
});

test('DeveloperPortfolioColorPicker restoreSwatches drops invalid stored entries', () => {
  const p = new DeveloperPortfolioColorPicker({ initial: '#112233' });
  const kept = p.restoreSwatches([{ name: 'ok', hex: '#fff' }, { name: 'bad', hex: 'x' }, null, 5, { hex: '#000' }]);
  assert.equal(kept, 2);
  assert.equal(p.restoreSwatches('garbage'), 0);
  assert.equal(p.swatches.length, 2);
  assert.deepEqual(JSON.parse(p.serializeSwatches()), [{ name: 'ok', hex: '#ffffff' }, { name: 'Swatch 2', hex: '#000000' }]);
});

test('DeveloperPortfolioColorPicker notifies listeners and unsubscribes', () => {
  const p = new DeveloperPortfolioColorPicker({ initial: '#112233' });
  let calls = 0;
  const off = p.onChange(() => { calls += 1; });
  p.setHex('#ffffff');
  p.addSwatch('x', '#123456');
  assert.equal(calls, 2);
  off();
  p.setHex('#000000');
  assert.equal(calls, 2);
});

test('DeveloperPortfolioColorPicker contrast picks readable text', () => {
  const p = new DeveloperPortfolioColorPicker({ initial: '#ffffff' });
  assert.equal(p.contrast().level, 'AAA');
  p.setHex('#000000');
  assert.equal(p.contrast().text, '#ffffff');
});

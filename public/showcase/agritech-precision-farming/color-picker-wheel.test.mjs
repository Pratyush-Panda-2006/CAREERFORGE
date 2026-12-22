import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AgritechPrecisionFarmingColorPicker as Picker,
  AgritechPrecisionFarmingColorPickerPreset as Preset,
  clamp,
  hexToRgb,
  hslToRgb,
  luminance,
  normalizeHue,
  parseColor,
  readableOn,
  rgbToHex,
  rgbToHsl,
  slugify
} from './color-picker-wheel.js';

test('clamp and normalizeHue keep values in range', () => {
  assert.equal(clamp(-5, 0, 10), 0);
  assert.equal(clamp(50, 0, 10), 10);
  assert.equal(normalizeHue(360), 0);
  assert.equal(normalizeHue(-30), 330);
  assert.equal(normalizeHue(725), 5);
  assert.equal(normalizeHue('abc'), 0);
});

test('hslToRgb hits the primaries, black, white and grey', () => {
  assert.deepEqual(hslToRgb(0, 100, 50), [255, 0, 0]);
  assert.deepEqual(hslToRgb(120, 100, 50), [0, 255, 0]);
  assert.deepEqual(hslToRgb(240, 100, 50), [0, 0, 255]);
  assert.deepEqual(hslToRgb(60, 100, 50), [255, 255, 0]);
  assert.deepEqual(hslToRgb(180, 100, 50), [0, 255, 255]);
  assert.deepEqual(hslToRgb(300, 100, 50), [255, 0, 255]);
  assert.deepEqual(hslToRgb(200, 50, 0), [0, 0, 0]);
  assert.deepEqual(hslToRgb(200, 50, 100), [255, 255, 255]);
  assert.deepEqual(hslToRgb(10, 0, 50), [128, 128, 128]);
});

test('hslToRgb wraps hue and clamps saturation and lightness', () => {
  assert.deepEqual(hslToRgb(360, 100, 50), hslToRgb(0, 100, 50));
  assert.deepEqual(hslToRgb(-120, 100, 50), hslToRgb(240, 100, 50));
  assert.deepEqual(hslToRgb(0, 500, 50), hslToRgb(0, 100, 50));
  assert.deepEqual(hslToRgb(0, 100, -20), [0, 0, 0]);
  assert.deepEqual(hslToRgb(NaN, NaN, NaN), [0, 0, 0]);
});

test('rgbToHex pads, rounds and clamps', () => {
  assert.equal(rgbToHex(0, 0, 0), '#000000');
  assert.equal(rgbToHex(255, 255, 255), '#ffffff');
  assert.equal(rgbToHex(1, 2, 3), '#010203');
  assert.equal(rgbToHex(300, -4, 127.6), '#ff0080');
});

test('hexToRgb accepts 3 and 6 digit forms and rejects junk', () => {
  assert.deepEqual(hexToRgb('#ff8800'), [255, 136, 0]);
  assert.deepEqual(hexToRgb('FF8800'), [255, 136, 0]);
  assert.deepEqual(hexToRgb('#f80'), [255, 136, 0]);
  assert.deepEqual(hexToRgb('  #0284C7 '), [2, 132, 199]);
  for (const bad of ['', '#', '#12', '#12345', '#1234567', '#gggggg', 'blue', null, undefined, 42]) {
    assert.equal(hexToRgb(bad), null, String(bad));
  }
});

test('rgbToHsl inverts hslToRgb for a sweep of colours', () => {
  for (let h = 0; h < 360; h += 15) {
    for (const [s, l] of [[100, 50], [60, 30], [80, 70], [25, 45]]) {
      const rgb = hslToRgb(h, s, l);
      const [h2, s2, l2] = rgbToHsl(...rgb);
      const back = hslToRgb(h2, s2, l2);
      assert.deepEqual(back, rgb, `h=${h} s=${s} l=${l}`);
    }
  }
  assert.deepEqual(rgbToHsl(0, 0, 0), [0, 0, 0]);
  assert.deepEqual(rgbToHsl(255, 255, 255), [0, 0, 100]);
});

test('parseColor reads hex, rgb and hsl text', () => {
  assert.deepEqual(parseColor('#0284c7'), { mode: 'hex', rgb: [2, 132, 199] });
  assert.deepEqual(parseColor('rgb(10, 20, 30)'), { mode: 'rgb', rgb: [10, 20, 30] });
  assert.deepEqual(parseColor('10 20 30'), { mode: 'rgb', rgb: [10, 20, 30] });
  assert.deepEqual(parseColor('hsl(0, 100%, 50%)'), { mode: 'hsl', rgb: [255, 0, 0] });
  assert.deepEqual(parseColor('hsla(120, 100%, 50%, 0.5)'), { mode: 'hsl', rgb: [0, 255, 0] });
  for (const bad of ['', '   ', 'rgb(300, 0, 0)', 'rgb(1, 2)', 'hsl(10, 120%, 50%)', 'rgb(a, b, c)', 'hello', null]) {
    assert.equal(parseColor(bad), null, String(bad));
  }
});

test('slugify makes safe custom property names', () => {
  assert.equal(slugify('  Rotor Blue! '), 'rotor-blue');
  assert.equal(slugify('A  &  B'), 'a-b');
  assert.equal(slugify('###'), 'swatch');
  assert.equal(slugify(undefined), 'swatch');
});

test('luminance and readableOn choose a legible ink', () => {
  assert.equal(luminance(0, 0, 0), 0);
  assert.ok(Math.abs(luminance(255, 255, 255) - 1) < 1e-9);
  assert.equal(readableOn(255, 255, 255), '#0b0f14');
  assert.equal(readableOn(0, 0, 0), '#ffffff');
});

test('the picker starts on the default colour and the class exposes the converters', () => {
  const p = new Picker();
  assert.equal(p.hex, '#15803d');
  assert.equal(p.hslToRgb(0, 100, 50).join(), '255,0,0');
  assert.equal(p.rgbToHex(255, 0, 0), '#ff0000');
  assert.equal(p.hexToRgb('#00ff00').join(), '0,255,0');
});

test('setHex, setRgb and setHsl stay consistent with each other', () => {
  const p = new Picker();
  assert.equal(p.setHex('#336699'), true);
  assert.equal(p.hex, '#336699');
  assert.deepEqual(p.rgb, [51, 102, 153]);
  p.setRgb(200, 10, 90);
  assert.equal(p.hex, '#c80a5a');
  p.setHsl(120, 100, 50);
  assert.equal(p.hex, '#00ff00');
  assert.equal(p.setHex('nope'), false);
  assert.equal(p.hex, '#00ff00');
});

test('greys keep the hue the user was on', () => {
  const p = new Picker();
  p.setHsl(210, 60, 50);
  p.setRgb(128, 128, 128);
  assert.equal(p.h, 210);
  assert.equal(p.s, 0);
  p.setHex('#ffffff');
  assert.equal(p.h, 210);
});

test('setFromText applies valid text and ignores invalid text', () => {
  const p = new Picker();
  assert.equal(p.setFromText('hsl(200, 50%, 40%)'), true);
  assert.equal(p.hslText(), 'hsl(200, 50%, 40%)');
  assert.equal(p.setFromText('rgb(0, 0, 255)'), true);
  assert.equal(p.hex, '#0000ff');
  const before = p.hex;
  assert.equal(p.setFromText('rgb(999, 0, 0)'), false);
  assert.equal(p.hex, before);
});

test('canvas coordinates map to saturation and lightness and back', () => {
  const p = new Picker();
  p.setHue(100);
  p.setFromCanvas(0, 0);
  assert.deepEqual([p.s, p.l], [0, 100]);
  p.setFromCanvas(1, 1);
  assert.deepEqual([p.s, p.l], [100, 0]);
  p.setFromCanvas(0.5, 0.25);
  assert.deepEqual([p.s, p.l], [50, 75]);
  assert.deepEqual(p.canvasPosition(), { x: 0.5, y: 0.25 });
  p.setFromCanvas(9, -9);
  assert.deepEqual([p.s, p.l], [100, 100]);
  assert.equal(p.h, 100);
});

test('nudge moves by steps and stops at the edges', () => {
  const p = new Picker();
  p.setHsl(50, 99, 1);
  p.nudge(5, -5);
  assert.deepEqual([p.s, p.l], [100, 0]);
  p.nudge(-30, 10);
  assert.deepEqual([p.s, p.l], [70, 10]);
});

test('alpha only changes the rgb and hsl text, never the hex', () => {
  const p = new Picker();
  p.setHex('#ff0000');
  assert.equal(p.rgbText(), 'rgb(255, 0, 0)');
  p.setAlpha(0.5);
  assert.equal(p.rgbText(), 'rgba(255, 0, 0, 0.5)');
  assert.equal(p.hslText(), 'hsla(0, 100%, 50%, 0.5)');
  assert.equal(p.hexText(), '#ff0000');
  p.setAlpha(7);
  assert.equal(p.alpha, 1);
  p.setAlpha(-1);
  assert.equal(p.alpha, 0);
});

test('swatches: add, de-duplicate, limit, apply and remove', () => {
  const p = new Picker({ maxSwatches: 3 });
  const a = p.addSwatch('First', '#112233');
  assert.ok(a);
  assert.equal(p.addSwatch('Again', '#112233'), a);
  assert.equal(p.swatches.length, 1);
  assert.equal(p.addSwatch('Bad', 'zzz'), null);
  p.addSwatch('Second', '#445566');
  p.addSwatch('', '#778899');
  assert.equal(p.swatches[2].name, 'Swatch 3');
  assert.equal(p.addSwatch('Over', '#aabbcc'), null);
  assert.equal(p.swatches.length, 3);
  assert.equal(p.applySwatch(a), true);
  assert.equal(p.hex, '#112233');
  assert.equal(p.applySwatch('missing'), false);
  assert.equal(p.removeSwatch(a), true);
  assert.equal(p.removeSwatch(a), false);
  assert.equal(p.swatches.length, 2);
});

test('swatches returns copies so callers cannot corrupt the strip', () => {
  const p = new Picker();
  p.addSwatch('Keep', '#123456');
  p.swatches[0].hex = '#000000';
  assert.equal(p.swatches[0].hex, '#123456');
});

test('exportCssVars writes one custom property per saved swatch', () => {
  const p = new Picker({ prefix: 'terra' });
  p.addSwatch('Canopy Green', '#0284c7');
  p.addSwatch('Hot Spot!', '#F59E0B');
  assert.equal(
    p.exportCssVars(),
    `:root {\n  --terra-canopy-green: #0284c7;\n  --terra-hot-spot: #f59e0b;\n}`
  );
});

test('exportCssVars de-duplicates names and falls back to the current colour', () => {
  const p = new Picker({ prefix: 'x' });
  p.setHex('#ffffff');
  assert.equal(p.exportCssVars(), ':root {\n  --x-current: #ffffff;\n}');
  p.addSwatch('Same', '#111111');
  p.addSwatch('Same', '#222222');
  p.addSwatch('same', '#333333');
  const css = p.exportCssVars();
  assert.match(css, /--x-same: #111111;/);
  assert.match(css, /--x-same-2: #222222;/);
  assert.match(css, /--x-same-3: #333333;/);
});

test('export is deterministic', () => {
  const build = () => {
    const p = new Picker();
    Preset.forEach((s) => p.addSwatch(s.name, s.hex));
    return p.exportCssVars();
  };
  assert.equal(build(), build());
});

test('preset swatches are valid, unique and fit the default strip', () => {
  assert.ok(Preset.length >= 4 && Preset.length <= 12);
  const hexes = new Set();
  for (const s of Preset) {
    assert.ok(hexToRgb(s.hex), s.name);
    assert.ok(s.name.length > 0);
    hexes.add(s.hex.toLowerCase());
  }
  assert.equal(hexes.size, Preset.length);
});

test('a bad starting hex falls back to a safe colour', () => {
  const p = new Picker({ hex: 'not-a-colour' });
  assert.match(p.hex, /^#[0-9a-f]{6}$/);
});

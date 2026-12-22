import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { AutomotiveHypercarColorPicker } from './color-picker-wheel.js';

const here = dirname(fileURLToPath(import.meta.url));
const make = (opts) => new AutomotiveHypercarColorPicker(opts);

test('the page loads the files it names and keeps the picker controls', () => {
  const html = readFileSync(join(here, 'color-picker-wheel.html'), 'utf8');
  const script = html.match(/<script[^>]+src="\.\/([^"]+)"/);
  assert.ok(script, 'module script tag present');
  assert.equal(existsSync(join(here, script[1])), true);
  const sheet = html.match(/<link[^>]+href="([^"]+\.css)"/);
  assert.ok(sheet);
  assert.equal(existsSync(join(here, sheet[1])), true);
  for (const id of ['cp-canvas', 'cp-hue', 'cp-hex', 'cp-swatches', 'cp-export']) assert.match(html, new RegExp('id="' + id + '"'));
});

test('hslToRgb maps the primary and neutral colours', () => {
  const p = make();
  assert.deepEqual(p.hslToRgb(0, 100, 50), { r: 255, g: 0, b: 0 });
  assert.deepEqual(p.hslToRgb(120, 100, 50), { r: 0, g: 255, b: 0 });
  assert.deepEqual(p.hslToRgb(240, 100, 50), { r: 0, g: 0, b: 255 });
  assert.deepEqual(p.hslToRgb(0, 0, 0), { r: 0, g: 0, b: 0 });
  assert.deepEqual(p.hslToRgb(0, 0, 100), { r: 255, g: 255, b: 255 });
  assert.deepEqual(p.hslToRgb(200, 0, 50), { r: 128, g: 128, b: 128 });
});

test('hslToRgb wraps hue and clamps saturation and lightness', () => {
  const p = make();
  assert.deepEqual(p.hslToRgb(360, 100, 50), p.hslToRgb(0, 100, 50));
  assert.deepEqual(p.hslToRgb(-120, 100, 50), p.hslToRgb(240, 100, 50));
  assert.deepEqual(p.hslToRgb(0, 250, 50), p.hslToRgb(0, 100, 50));
  assert.deepEqual(p.hslToRgb(0, -5, 40), p.hslToRgb(0, 0, 40));
  assert.deepEqual(p.hslToRgb(0, 100, 400), { r: 255, g: 255, b: 255 });
});

test('hslToRgb survives junk input without NaN', () => {
  const p = make();
  for (const bad of [NaN, undefined, null, 'x', Infinity]) {
    const c = p.hslToRgb(bad, bad, bad);
    for (const v of Object.values(c)) assert.ok(Number.isInteger(v) && v >= 0 && v <= 255);
  }
});

test('rgbToHex pads, upper-cases, rounds and clamps', () => {
  const p = make();
  assert.equal(p.rgbToHex(0, 0, 0), '#000000');
  assert.equal(p.rgbToHex(255, 255, 255), '#FFFFFF');
  assert.equal(p.rgbToHex(1, 2, 3), '#010203');
  assert.equal(p.rgbToHex(254.6, 0.4, 16), '#FF0010');
  assert.equal(p.rgbToHex(-20, 300, 15), '#00FF0F');
  assert.equal(p.rgbToHex('x', undefined, null), '#000000');
});

test('hexToRgb reads 6 and 3 digit hex, with or without hash', () => {
  const p = make();
  assert.deepEqual(p.hexToRgb('#ff8000'), { r: 255, g: 128, b: 0 });
  assert.deepEqual(p.hexToRgb('FF8000'), { r: 255, g: 128, b: 0 });
  assert.deepEqual(p.hexToRgb('#f80'), { r: 255, g: 136, b: 0 });
  assert.deepEqual(p.hexToRgb('  #0a0b0c  '), { r: 10, g: 11, b: 12 });
});

test('hexToRgb returns null for anything that is not a hex colour', () => {
  const p = make();
  for (const bad of ['', '#', '#12', '#12345', '#1234567', '#gggggg', 'red', null, undefined, 42]) {
    assert.equal(p.hexToRgb(bad), null, String(bad));
  }
});

test('hex to rgb to hex round trips for every grey and sampled colours', () => {
  const p = make();
  for (let v = 0; v < 256; v += 5) {
    const hex = p.rgbToHex(v, v, v);
    const c = p.hexToRgb(hex);
    assert.equal(p.rgbToHex(c.r, c.g, c.b), hex);
  }
  for (const hex of ["#D40000","#111113","#CBD5E1","#22D3EE","#F59E0B"]) {
    const c = p.hexToRgb(hex);
    assert.equal(p.rgbToHex(c.r, c.g, c.b), hex);
  }
});

test('rgbToHsl is close to the inverse of hslToRgb', () => {
  const p = make();
  assert.deepEqual(p.rgbToHsl(255, 0, 0), { h: 0, s: 100, l: 50 });
  assert.deepEqual(p.rgbToHsl(0, 0, 255), { h: 240, s: 100, l: 50 });
  assert.deepEqual(p.rgbToHsl(0, 0, 0), { h: 0, s: 0, l: 0 });
  assert.deepEqual(p.rgbToHsl(255, 255, 255), { h: 0, s: 0, l: 100 });
  for (const [h, s, l] of [[10, 60, 40], [95, 80, 55], [200, 45, 30], [300, 90, 70], [350, 100, 20]]) {
    const c = p.hslToRgb(h, s, l);
    const back = p.rgbToHsl(c.r, c.g, c.b);
    assert.ok(Math.abs(back.h - h) <= 2 || Math.abs(back.h - h) >= 358, 'hue ' + h + ' vs ' + back.h);
    assert.ok(Math.abs(back.s - s) <= 3, 'sat');
    assert.ok(Math.abs(back.l - l) <= 1, 'light');
  }
});

test('setHex moves the picker and rejects bad text without changing it', () => {
  const p = make();
  assert.equal(p.setHex('#00ff00'), true);
  assert.deepEqual(p.hsl, { h: 120, s: 100, l: 50 });
  assert.equal(p.getHex(), '#00FF00');
  const before = { ...p.hsl };
  assert.equal(p.setHex('#nope'), false);
  assert.deepEqual(p.hsl, before);
});

test('setRgb keeps the hue for greys so the hue slider does not jump', () => {
  const p = make();
  p.setHsl(200, 70, 50);
  p.setRgb(128, 128, 128);
  assert.equal(p.hsl.h, 200);
  assert.equal(p.hsl.s, 0);
  p.setRgb(999, -4, 'x');
  assert.deepEqual(p.getRgb().r, 255);
  assert.deepEqual(p.getRgb().g, 0);
});

test('setHsl normalises hue and clamps the percents', () => {
  const p = make();
  assert.deepEqual(p.setHsl(725, 130, -3), { h: 5, s: 100, l: 0 });
  assert.deepEqual(p.setHsl(-30, 50.4, 50.6), { h: 330, s: 50, l: 51 });
});

test('alpha switches the css strings to rgba and hsla', () => {
  const p = make();
  p.setHsl(0, 100, 50);
  assert.equal(p.rgbString(), 'rgb(255, 0, 0)');
  assert.equal(p.hslString(), 'hsl(0, 100%, 50%)');
  p.setAlpha(40);
  assert.equal(p.alpha, 0.4);
  assert.equal(p.rgbString(), 'rgba(255, 0, 0, 0.4)');
  assert.equal(p.hslString(), 'hsla(0, 100%, 50%, 0.4)');
  assert.equal(p.setAlpha(500), 1);
  assert.equal(p.setAlpha(-1), 0);
});

test('readableOn chooses black on light colours and white on dark ones', () => {
  const p = make();
  assert.equal(p.readableOn('#FFFFFF'), '#000000');
  assert.equal(p.readableOn('#000000'), '#FFFFFF');
  assert.equal(p.readableOn('#FACC15'), '#000000');
  assert.equal(p.readableOn('#1E3A8A'), '#FFFFFF');
  assert.equal(p.readableOn('nonsense'), '#FFFFFF');
});

test('the picker starts with the Automotive Hypercar seed swatches in order', () => {
  const p = make();
  assert.deepEqual(p.swatches.map((s) => s.hex), ["#D40000","#111113","#CBD5E1","#22D3EE","#F59E0B"]);
  assert.deepEqual(p.swatches.map((s) => s.name), ["rosso-corsa","carbon-black","titanium","laguna-cyan","amber-stripe"]);
});

test('saveSwatch stores the current colour with a themed name', () => {
  const p = make({ seeds: [] });
  p.setHex('#123456');
  const sw = p.saveSwatch();
  assert.deepEqual(sw, { name: "brake-caliper", hex: '#123456' });
  p.setHex('#654321');
  assert.equal(p.saveSwatch().name, "racing-stripe");
});

test('saveSwatch refuses duplicates, invalid colours and a full strip', () => {
  const p = make({ seeds: [], maxSwatches: 2 });
  assert.ok(p.saveSwatch('#111111'));
  assert.equal(p.saveSwatch('#111111'), null);
  assert.equal(p.saveSwatch('#111'), null, 'short form of the same colour');
  assert.equal(p.saveSwatch('zzz'), null);
  assert.ok(p.saveSwatch('#222222'));
  assert.equal(p.saveSwatch('#333333'), null);
  assert.equal(p.swatches.length, 2);
});

test('swatch names stay unique even when a name is reused', () => {
  const p = make({ seeds: [] });
  const a = p.saveSwatch('#010101', 'Brand Main');
  const b = p.saveSwatch('#020202', 'brand main');
  assert.equal(a.name, 'brand-main');
  assert.equal(b.name, 'brand-main-2');
});

test('removeSwatch deletes by hex and reports whether it did', () => {
  const p = make();
  const n = p.swatches.length;
  assert.equal(p.removeSwatch("#d40000"), true);
  assert.equal(p.swatches.length, n - 1);
  assert.equal(p.removeSwatch("#D40000"), false);
  assert.equal(p.removeSwatch('bad'), false);
});

test('exportCssVars writes a :root block with the project prefix', () => {
  const p = make();
  const css = p.exportCssVars();
  const lines = css.split('\n');
  assert.equal(lines[0], ':root {');
  assert.equal(lines[lines.length - 1], '}');
  assert.equal(lines.length, 5 + 2);
  assert.equal(lines[1], '  --livery-rosso-corsa: #D40000;');
  assert.match(css, /^  --livery-[a-z0-9-]+: #[0-9A-F]{6};$/m);
});

test('exportCssVars is deterministic and handles an empty palette', () => {
  assert.equal(make().exportCssVars(), make().exportCssVars());
  assert.equal(make({ seeds: [] }).exportCssVars(), ':root {\n}');
});

test('exportCssVars follows removals and additions', () => {
  const p = make({ seeds: [] });
  p.saveSwatch('#0A0B0C', 'ink');
  p.saveSwatch('#FFEEDD', 'paper');
  assert.equal(p.exportCssVars(), ':root {\n  --livery-ink: #0A0B0C;\n  --livery-paper: #FFEEDD;\n}');
  p.removeSwatch('#0A0B0C');
  assert.equal(p.exportCssVars(), ':root {\n  --livery-paper: #FFEEDD;\n}');
});

test('a custom prefix is honoured', () => {
  const p = make({ seeds: [], prefix: 'brand' });
  p.saveSwatch('#abcdef', 'Accent');
  assert.equal(p.exportCssVars(), ':root {\n  --brand-accent: #ABCDEF;\n}');
});

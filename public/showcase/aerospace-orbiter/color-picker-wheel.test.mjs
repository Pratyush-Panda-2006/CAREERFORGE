import test from 'node:test';
import assert from 'node:assert/strict';
import { AerospaceOrbiterColorPicker, PRESETS, DEFAULT_HEX, MAX_SWATCHES } from './color-picker-wheel.js';

const make = (hex) => new AerospaceOrbiterColorPicker(hex);

test('hslToRgb primary and neutral colours', () => {
    const p = make();
    assert.deepEqual(p.hslToRgb(0, 100, 50), [255, 0, 0]);
    assert.deepEqual(p.hslToRgb(120, 100, 50), [0, 255, 0]);
    assert.deepEqual(p.hslToRgb(240, 100, 50), [0, 0, 255]);
    assert.deepEqual(p.hslToRgb(60, 100, 50), [255, 255, 0]);
    assert.deepEqual(p.hslToRgb(180, 100, 50), [0, 255, 255]);
    assert.deepEqual(p.hslToRgb(300, 100, 50), [255, 0, 255]);
    assert.deepEqual(p.hslToRgb(0, 0, 0), [0, 0, 0]);
    assert.deepEqual(p.hslToRgb(0, 0, 100), [255, 255, 255]);
    assert.deepEqual(p.hslToRgb(200, 0, 50), [128, 128, 128]);
});

test('hslToRgb wraps hue and clamps inputs', () => {
    const p = make();
    assert.deepEqual(p.hslToRgb(360, 100, 50), p.hslToRgb(0, 100, 50));
    assert.deepEqual(p.hslToRgb(-120, 100, 50), p.hslToRgb(240, 100, 50));
    assert.deepEqual(p.hslToRgb(720 + 60, 100, 50), p.hslToRgb(60, 100, 50));
    assert.deepEqual(p.hslToRgb(10, 250, 50), p.hslToRgb(10, 100, 50));
    assert.deepEqual(p.hslToRgb(10, -5, 50), p.hslToRgb(10, 0, 50));
    assert.deepEqual(p.hslToRgb(10, 50, 500), [255, 255, 255]);
    assert.deepEqual(p.hslToRgb(NaN, NaN, NaN), [0, 0, 0]);
});

test('rgbToHex pads, lowercases, clamps and rounds', () => {
    const p = make();
    assert.equal(p.rgbToHex(0, 0, 0), '#000000');
    assert.equal(p.rgbToHex(255, 255, 255), '#ffffff');
    assert.equal(p.rgbToHex(1, 2, 3), '#010203');
    assert.equal(p.rgbToHex(300, -4, 127.6), '#ff0080');
    assert.equal(p.rgbToHex(171, 205, 239), '#abcdef');
});

test('hexToRgb accepts 3 and 6 digit forms with or without hash', () => {
    const p = make();
    assert.deepEqual(p.hexToRgb('#38bdf8'), [56, 189, 248]);
    assert.deepEqual(p.hexToRgb('38BDF8'), [56, 189, 248]);
    assert.deepEqual(p.hexToRgb('#fff'), [255, 255, 255]);
    assert.deepEqual(p.hexToRgb('  #0a0 '), [0, 170, 0]);
});

test('hexToRgb rejects malformed input', () => {
    const p = make();
    for (const bad of ['', '#', '#12', '#12345', '#1234567', '#ggg', 'zzzzzz', null, undefined, 42, {}]) {
        assert.equal(p.hexToRgb(bad), null, String(bad));
    }
});

test('rgb to hsl round trips through hsl to rgb for many colours', () => {
    const p = make();
    for (let r = 0; r < 256; r += 51) {
        for (let g = 0; g < 256; g += 51) {
            for (let b = 0; b < 256; b += 51) {
                const [h, s, l] = p.rgbToHsl(r, g, b);
                assert.deepEqual(p.hslToRgb(h, s, l), [r, g, b], `${r},${g},${b}`);
            }
        }
    }
});

test('rgbToHsl known values and greys', () => {
    const p = make();
    assert.deepEqual(p.rgbToHsl(255, 0, 0), [0, 100, 50]);
    assert.deepEqual(p.rgbToHsl(0, 0, 255), [240, 100, 50]);
    assert.deepEqual(p.rgbToHsl(128, 128, 128).slice(0, 2), [0, 0]);
    assert.deepEqual(p.rgbToHsl(0, 0, 0), [0, 0, 0]);
    assert.deepEqual(p.rgbToHsl(255, 255, 255), [0, 0, 100]);
});

test('hex round trip for every preset', () => {
    const p = make();
    for (const { hex } of PRESETS) {
        assert.ok(p.setHex(hex), hex);
        assert.equal(p.getHex(), hex);
    }
});

test('constructor falls back to the default colour on bad input', () => {
    assert.equal(make('nope').getHex(), DEFAULT_HEX);
    assert.equal(make('#ff0000').getHex(), '#ff0000');
    assert.equal(make().getHex(), DEFAULT_HEX);
});

test('setHex keeps the hue when the colour is grey', () => {
    const p = make('#ff0000');
    p.setHsl(200, 60, 50);
    assert.equal(p.setHex('#808080'), true);
    assert.equal(Math.round(p.hue), 200);
    assert.equal(p.saturation, 0);
    assert.equal(p.getHex(), '#808080');
});

test('invalid setters leave state untouched', () => {
    const p = make('#38bdf8');
    const before = p.getHex();
    assert.equal(p.setHex('nope'), false);
    assert.equal(p.setHsl('x', 1, 1), false);
    assert.equal(p.setRgb(1, 'y', 3), false);
    assert.equal(p.getHex(), before);
});

test('setHsl wraps hue and clamps saturation and lightness', () => {
    const p = make();
    p.setHsl(-30, 150, -10);
    assert.equal(p.hue, 330);
    assert.equal(p.saturation, 100);
    assert.equal(p.lightness, 0);
});

test('string getters agree with the state', () => {
    const p = make('#38bdf8');
    assert.equal(p.getRgbString(), 'rgb(56, 189, 248)');
    assert.equal(p.getHslString(), 'hsl(198, 93%, 60%)');
    const grey = make('#ffffff');
    assert.equal(grey.getHslString(), 'hsl(0, 0%, 100%)');
});

test('parseRgbText and parseHslText', () => {
    const p = make();
    assert.deepEqual(p.parseRgbText('56, 189, 248'), [56, 189, 248]);
    assert.deepEqual(p.parseRgbText('rgb(1 2 3)'), [1, 2, 3]);
    assert.equal(p.parseRgbText('256, 0, 0'), null);
    assert.equal(p.parseRgbText('1, 2'), null);
    assert.equal(p.parseRgbText('a, b, c'), null);
    assert.deepEqual(p.parseHslText('199, 93%, 60%'), [199, 93, 60]);
    assert.deepEqual(p.parseHslText('hsl(10, 20%, 30%)'), [10, 20, 30]);
    assert.equal(p.parseHslText('361, 10, 10'), null);
    assert.equal(p.parseHslText('10, 101, 10'), null);
    assert.equal(p.parseHslText(''), null);
});

test('saveSwatch dedupes, moves duplicates to the front and caps the strip', () => {
    const p = make('#112233');
    p.saveSwatch();
    p.setHex('#445566');
    p.saveSwatch();
    p.setHex('#112233');
    p.saveSwatch();
    assert.deepEqual(p.swatches, ['#112233', '#445566']);
    for (let i = 0; i < MAX_SWATCHES + 5; i++) {
        p.setRgb(i * 10, 0, 0);
        p.saveSwatch();
    }
    assert.equal(p.swatches.length, MAX_SWATCHES);
    assert.equal(p.swatches[0], p.getHex());
});

test('removeSwatch and clearSwatches', () => {
    const p = make('#112233');
    p.saveSwatch();
    p.setHex('#445566');
    p.saveSwatch();
    assert.equal(p.removeSwatch(5), false);
    assert.equal(p.removeSwatch(-1), false);
    assert.equal(p.removeSwatch(0.5), false);
    assert.equal(p.removeSwatch(0), true);
    assert.deepEqual(p.swatches, ['#112233']);
    p.clearSwatches();
    assert.deepEqual(p.swatches, []);
});

test('exportCssVars with no swatches and with swatches', () => {
    const p = make('#112233');
    assert.equal(p.exportCssVars(), ':root {\n  /* no saved swatches */\n}');
    p.saveSwatch();
    p.setHex('#445566');
    p.saveSwatch();
    assert.equal(p.exportCssVars(), ':root {\n  --orbiter-1: #445566;\n  --orbiter-2: #112233;\n}');
});

test('exportCssVars honours a custom prefix and is deterministic', () => {
    const p = new AerospaceOrbiterColorPicker('#abcdef', { prefix: 'brand' });
    p.saveSwatch();
    const a = p.exportCssVars();
    assert.equal(a, ':root {\n  --brand-1: #abcdef;\n}');
    assert.equal(p.exportCssVars(), a);
});

test('instances do not share swatches', () => {
    const a = make('#111111');
    const b = make('#222222');
    a.saveSwatch();
    assert.deepEqual(b.swatches, []);
});

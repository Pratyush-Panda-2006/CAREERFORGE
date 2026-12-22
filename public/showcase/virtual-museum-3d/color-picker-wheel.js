// Virtual Museum 3D - interactive colour picker. Pure colour maths lives in the exported class
// so it can be unit tested in Node without a DOM.

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const toByte = (v) => clamp(Math.round(Number(v)), 0, 255);
const hex2 = (n) => toByte(n).toString(16).padStart(2, '0');

export const PRESETS = [{"name":"Gallery white","hex":"#f5f1e8"},{"name":"Renaissance red","hex":"#7f1d1d"},{"name":"Impressionist sage","hex":"#8aa58a"},{"name":"Spotlight warm","hex":"#fcd34d"},{"name":"Sculpture hall slate","hex":"#334155"},{"name":"Modern blush","hex":"#f9a8d4"}];
export const DEFAULT_HEX = "#ec4899";
export const CSS_PREFIX = "museum";
export const MAX_SWATCHES = 8;

export class VirtualMuseum3dColorPicker {
    constructor(initialHex = DEFAULT_HEX, options = {}) {
        this.prefix = options.prefix || CSS_PREFIX;
        this.maxSwatches = options.maxSwatches || MAX_SWATCHES;
        this.hue = 0;
        this.saturation = 0;
        this.lightness = 0;
        this.swatches = [];
        if (!this.setHex(initialHex)) this.setHex(DEFAULT_HEX);
    }

    /** h in degrees (wraps), s and l in percent (clamped). Returns [r, g, b] integers. */
    hslToRgb(h, s, l) {
        const hh = ((((Number(h) || 0) % 360) + 360) % 360);
        const ss = clamp(Number(s) || 0, 0, 100) / 100;
        const ll = clamp(Number(l) || 0, 0, 100) / 100;
        const c = (1 - Math.abs(2 * ll - 1)) * ss;
        const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
        const m = ll - c / 2;
        let r = 0, g = 0, b = 0;
        if (hh < 60) { r = c; g = x; }
        else if (hh < 120) { r = x; g = c; }
        else if (hh < 180) { g = c; b = x; }
        else if (hh < 240) { g = x; b = c; }
        else if (hh < 300) { r = x; b = c; }
        else { r = c; b = x; }
        return [toByte((r + m) * 255), toByte((g + m) * 255), toByte((b + m) * 255)];
    }

    /** Returns unrounded [h, s, l] (h 0-360, s and l 0-100). */
    rgbToHsl(r, g, b) {
        const rr = toByte(r) / 255, gg = toByte(g) / 255, bb = toByte(b) / 255;
        const max = Math.max(rr, gg, bb), min = Math.min(rr, gg, bb);
        const d = max - min;
        const l = (max + min) / 2;
        if (d === 0) return [0, 0, l * 100];
        const s = d / (1 - Math.abs(2 * l - 1));
        let h;
        if (max === rr) h = ((gg - bb) / d) % 6;
        else if (max === gg) h = (bb - rr) / d + 2;
        else h = (rr - gg) / d + 4;
        h = (h * 60 + 360) % 360;
        return [h, s * 100, l * 100];
    }

    /** Accepts rgb numbers (clamped, rounded). Returns lowercase "#rrggbb". */
    rgbToHex(r, g, b) {
        return '#' + hex2(r) + hex2(g) + hex2(b);
    }

    /** Accepts "#rgb", "rgb", "#rrggbb", "rrggbb". Returns [r, g, b] or null. */
    hexToRgb(hex) {
        if (typeof hex !== 'string') return null;
        let h = hex.trim().replace(/^#/, '');
        if (/^[0-9a-fA-F]{3}$/.test(h)) h = h.split('').map((c) => c + c).join('');
        if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
        return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
    }

    setHsl(h, s, l) {
        if (![h, s, l].every((v) => Number.isFinite(Number(v)))) return false;
        this.hue = (((Number(h) % 360) + 360) % 360);
        this.saturation = clamp(Number(s), 0, 100);
        this.lightness = clamp(Number(l), 0, 100);
        return true;
    }

    setRgb(r, g, b) {
        if (![r, g, b].every((v) => Number.isFinite(Number(v)))) return false;
        const [h, s, l] = this.rgbToHsl(r, g, b);
        // Greys have no hue of their own: keep the hue the user was on.
        this.hue = s === 0 ? this.hue : h;
        this.saturation = s;
        this.lightness = l;
        return true;
    }

    setHex(hex) {
        const rgb = this.hexToRgb(hex);
        if (!rgb) return false;
        return this.setRgb(...rgb);
    }

    /** Parses "r, g, b" or "rgb(r, g, b)". */
    parseRgbText(text) {
        const m = /^\s*(?:rgb\()?\s*(\d{1,3})\s*[ ,]\s*(\d{1,3})\s*[ ,]\s*(\d{1,3})\s*\)?\s*$/i.exec(String(text));
        if (!m) return null;
        const v = [Number(m[1]), Number(m[2]), Number(m[3])];
        return v.every((n) => n <= 255) ? v : null;
    }

    /** Parses "h, s%, l%" or "hsl(h, s%, l%)". */
    parseHslText(text) {
        const m = /^\s*(?:hsl\()?\s*(\d{1,3}(?:\.\d+)?)\s*(?:deg)?\s*[ ,]\s*(\d{1,3}(?:\.\d+)?)%?\s*[ ,]\s*(\d{1,3}(?:\.\d+)?)%?\s*\)?\s*$/i.exec(String(text));
        if (!m) return null;
        const v = [Number(m[1]), Number(m[2]), Number(m[3])];
        if (v[0] > 360 || v[1] > 100 || v[2] > 100) return null;
        return v;
    }

    getRgb() { return this.hslToRgb(this.hue, this.saturation, this.lightness); }
    getHex() { return this.rgbToHex(...this.getRgb()); }
    getRgbString() { const [r, g, b] = this.getRgb(); return `rgb(${r}, ${g}, ${b})`; }
    getHslString() {
        const [h, s, l] = this.getRgb().length ? this.rgbToHsl(...this.getRgb()) : [0, 0, 0];
        const hue = s === 0 ? Math.round(this.hue) : Math.round(h);
        return `hsl(${hue % 360}, ${Math.round(s)}%, ${Math.round(l)}%)`;
    }

    /** Saves the current colour at the front of the strip; duplicates move to the front. */
    saveSwatch() {
        const hex = this.getHex();
        this.swatches = [hex, ...this.swatches.filter((s) => s !== hex)].slice(0, this.maxSwatches);
        return this.swatches.slice();
    }

    removeSwatch(index) {
        if (!Number.isInteger(index) || index < 0 || index >= this.swatches.length) return false;
        this.swatches.splice(index, 1);
        return true;
    }

    clearSwatches() { this.swatches = []; }

    /** CSS custom properties for the saved swatches, in saved order. */
    exportCssVars() {
        if (this.swatches.length === 0) return ':root {\n  /* no saved swatches */\n}';
        const lines = this.swatches.map((hex, i) => `  --${this.prefix}-${i + 1}: ${hex};`);
        return ':root {\n' + lines.join('\n') + '\n}';
    }
}

/* ---------------- browser wiring ---------------- */
function init() {
    const picker = new VirtualMuseum3dColorPicker();
    const $ = (id) => document.getElementById(id);
    const canvas = $('sl-canvas');
    const ctx = canvas.getContext('2d');
    const thumb = $('sl-thumb');
    const hueSlider = $('hue-slider');
    const hexIn = $('hex-input'), rgbIn = $('rgb-input'), hslIn = $('hsl-input');
    const errorEl = $('input-error');
    const statusEl = $('status');

    function drawField() {
        const w = canvas.width, h = canvas.height;
        const img = ctx.createImageData(w, h);
        for (let y = 0; y < h; y++) {
            const l = 100 - (y / (h - 1)) * 100;
            for (let x = 0; x < w; x++) {
                const s = (x / (w - 1)) * 100;
                const [r, g, b] = picker.hslToRgb(picker.hue, s, l);
                const i = (y * w + x) * 4;
                img.data[i] = r; img.data[i + 1] = g; img.data[i + 2] = b; img.data[i + 3] = 255;
            }
        }
        ctx.putImageData(img, 0, 0);
    }

    function setError(msg) {
        errorEl.hidden = !msg;
        errorEl.textContent = msg || '';
        [hexIn, rgbIn, hslIn].forEach((el) => el.setAttribute('aria-invalid', msg ? 'true' : 'false'));
    }

    function render(redrawField = true) {
        const hex = picker.getHex();
        const root = document.documentElement.style;
        root.setProperty('--current', hex);
        if (redrawField) drawField();
        thumb.style.left = picker.saturation + '%';
        thumb.style.top = (100 - picker.lightness) + '%';
        hueSlider.value = Math.round(picker.hue);
        $('hue-output').textContent = Math.round(picker.hue);
        $('sl-readout').textContent = `Saturation ${Math.round(picker.saturation)}%, lightness ${Math.round(picker.lightness)}%`;
        if (document.activeElement !== hexIn) hexIn.value = hex;
        if (document.activeElement !== rgbIn) rgbIn.value = picker.getRgb().join(', ');
        if (document.activeElement !== hslIn) hslIn.value = picker.getHslString().replace(/^hsl\(|\)$/g, '');
        $('copy-hex').textContent = hex;
        $('copy-rgb').textContent = picker.getRgbString();
        $('copy-hsl').textContent = picker.getHslString();
        renderSwatches();
    }

    function renderSwatches() {
        const strip = $('swatch-strip');
        strip.textContent = '';
        picker.swatches.forEach((hex) => {
            const li = document.createElement('li');
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'swatch-btn';
            btn.style.background = hex;
            btn.setAttribute('aria-label', 'Load saved colour ' + hex);
            if (hex === picker.getHex()) btn.setAttribute('aria-current', 'true');
            btn.addEventListener('click', () => { picker.setHex(hex); setError(''); render(); });
            li.appendChild(btn);
            strip.appendChild(li);
        });
        $('empty-note').hidden = picker.swatches.length > 0;
        $('clear-btn').disabled = picker.swatches.length === 0;
    }

    function announce(msg) { statusEl.textContent = msg; }

    function pickAt(clientX, clientY) {
        const rect = canvas.getBoundingClientRect();
        const s = clamp(((clientX - rect.left) / rect.width) * 100, 0, 100);
        const l = clamp(100 - ((clientY - rect.top) / rect.height) * 100, 0, 100);
        picker.setHsl(picker.hue, s, l);
        setError('');
        render(false);
    }

    let dragging = false;
    canvas.addEventListener('pointerdown', (e) => {
        dragging = true;
        canvas.setPointerCapture(e.pointerId);
        canvas.focus();
        pickAt(e.clientX, e.clientY);
    });
    canvas.addEventListener('pointermove', (e) => { if (dragging) pickAt(e.clientX, e.clientY); });
    const stop = () => { dragging = false; };
    canvas.addEventListener('pointerup', stop);
    canvas.addEventListener('pointercancel', stop);

    canvas.addEventListener('keydown', (e) => {
        const step = e.shiftKey ? 10 : 1;
        let { saturation: s, lightness: l } = picker;
        if (e.key === 'ArrowLeft') s -= step;
        else if (e.key === 'ArrowRight') s += step;
        else if (e.key === 'ArrowUp') l += step;
        else if (e.key === 'ArrowDown') l -= step;
        else if (e.key === 'Home') s = 0;
        else if (e.key === 'End') s = 100;
        else return;
        e.preventDefault();
        picker.setHsl(picker.hue, s, l);
        setError('');
        render(false);
    });

    hueSlider.addEventListener('input', () => {
        picker.setHsl(Number(hueSlider.value), picker.saturation, picker.lightness);
        setError('');
        render();
    });

    hexIn.addEventListener('input', () => {
        const v = hexIn.value.trim();
        if (picker.hexToRgb(v) && picker.setHex(v)) { setError(''); render(); }
        else setError('Enter a hex colour such as ' + DEFAULT_HEX + ' or #fff.');
    });
    rgbIn.addEventListener('input', () => {
        const v = picker.parseRgbText(rgbIn.value);
        if (v && picker.setRgb(...v)) { setError(''); render(); }
        else setError('Enter RGB as three numbers from 0 to 255, for example 56, 189, 248.');
    });
    hslIn.addEventListener('input', () => {
        const v = picker.parseHslText(hslIn.value);
        if (v && picker.setHsl(...v)) { setError(''); render(); }
        else setError('Enter HSL as hue 0-360 then saturation and lightness 0-100, for example 199, 93%, 60%.');
    });
    [hexIn, rgbIn, hslIn].forEach((el) => el.addEventListener('blur', () => { setError(''); render(false); }));

    document.querySelectorAll('.preset-chip').forEach((chip) => {
        chip.addEventListener('click', () => { picker.setHex(chip.dataset.hex); setError(''); render(); announce('Loaded ' + chip.dataset.hex); });
    });

    document.querySelectorAll('.copy-pill').forEach((pill) => {
        pill.addEventListener('click', async () => {
            const text = pill.textContent;
            try { await navigator.clipboard.writeText(text); announce('Copied ' + text); }
            catch { announce('Copy is unavailable here. Select the value to copy it: ' + text); }
        });
    });

    $('save-btn').addEventListener('click', () => { picker.saveSwatch(); render(false); announce('Saved ' + picker.getHex()); });
    $('clear-btn').addEventListener('click', () => {
        picker.clearSwatches();
        $('export-box').hidden = true;
        render(false);
        announce('Saved colours cleared');
    });
    $('export-btn').addEventListener('click', async () => {
        const css = picker.exportCssVars();
        const box = $('export-box');
        box.textContent = css;
        box.hidden = false;
        try { await navigator.clipboard.writeText(css); announce('CSS variables exported and copied'); }
        catch { announce('CSS variables exported below'); }
    });

    render();
}

if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
}

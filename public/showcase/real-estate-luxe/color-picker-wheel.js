/**
 * Estate Luxe colour picker: saturation/lightness canvas, hue slider,
 * Hex / RGB / HSL conversion and CSS variable palette export.
 * The engine class is pure (no DOM) so it can be tested with node --test.
 */

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const toHex2 = (n) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');

export class RealEstateLuxeColorPicker {
  constructor(options = {}) {
    const opts = options || {};
    this.storage = opts.storage || null;
    this.storageKey = opts.storageKey || 'real-estate-luxe_color_picker_v1';
    this.prefix = opts.prefix || 'estate';
    this.maxSwatches = Number.isInteger(opts.maxSwatches) && opts.maxSwatches > 0 ? opts.maxSwatches : 12;
    this.swatches = [];
    this.nextId = 1;
    this.state = { h: 0, s: 0, l: 0, a: 1 };
    this.exactRgb = null; // set by hex/rgb input so a typed colour is never rounded through HSL
    if (!this.setHex(opts.initial || '#c9a227')) this.setHex('#c9a227');
    this.loadSwatches();
  }

  /** h in degrees, s and l in percent. Returns integer {r, g, b}. */
  hslToRgb(h, s, l) {
    const hue = ((((Number(h) || 0) % 360) + 360) % 360) / 360;
    const sat = clamp(Number(s) || 0, 0, 100) / 100;
    const lig = clamp(Number(l) || 0, 0, 100) / 100;
    if (sat === 0) {
      const v = Math.round(lig * 255);
      return { r: v, g: v, b: v };
    }
    const q = lig < 0.5 ? lig * (1 + sat) : lig + sat - lig * sat;
    const p = 2 * lig - q;
    const channel = (t) => {
      let x = t;
      if (x < 0) x += 1;
      if (x > 1) x -= 1;
      if (x < 1 / 6) return p + (q - p) * 6 * x;
      if (x < 1 / 2) return q;
      if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
      return p;
    };
    return {
      r: Math.round(channel(hue + 1 / 3) * 255),
      g: Math.round(channel(hue) * 255),
      b: Math.round(channel(hue - 1 / 3) * 255)
    };
  }

  /** Inverse of hslToRgb. Returns {h, s, l} with h in 0..359, s and l in 0..100 (integers). */
  rgbToHsl(r, g, b) {
    const rn = clamp(Number(r) || 0, 0, 255) / 255;
    const gn = clamp(Number(g) || 0, 0, 255) / 255;
    const bn = clamp(Number(b) || 0, 0, 255) / 255;
    const max = Math.max(rn, gn, bn);
    const min = Math.min(rn, gn, bn);
    const l = (max + min) / 2;
    const d = max - min;
    let h = 0;
    let s = 0;
    if (d !== 0) {
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
      else if (max === gn) h = (bn - rn) / d + 2;
      else h = (rn - gn) / d + 4;
      h *= 60;
    }
    return { h: Math.round(h) % 360, s: Math.round(s * 100), l: Math.round(l * 100) };
  }

  /** Lower-case hex. A fourth argument below 1 appends an alpha byte (#rrggbbaa). */
  rgbToHex(r, g, b, a = 1) {
    const base = '#' + toHex2(r) + toHex2(g) + toHex2(b);
    const alpha = clamp(Number(a), 0, 1);
    return alpha < 1 ? base + toHex2(alpha * 255) : base;
  }

  /** Accepts #rgb, #rgba, #rrggbb, #rrggbbaa (the # is optional). Returns null when invalid. */
  hexToRgb(hex) {
    if (typeof hex !== 'string') return null;
    let h = hex.trim().replace(/^#/, '');
    if (!/^[0-9a-fA-F]+$/.test(h)) return null;
    if (h.length === 3 || h.length === 4) h = h.split('').map((c) => c + c).join('');
    if (h.length !== 6 && h.length !== 8) return null;
    const a = h.length === 8 ? Math.round((parseInt(h.slice(6, 8), 16) / 255) * 100) / 100 : 1;
    return {
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16),
      a
    };
  }

  setHsl(h, s, l, a = this.state.a) {
    if (![h, s, l, a].every((v) => v !== '' && v !== null && Number.isFinite(Number(v)))) return false;
    this.exactRgb = null;
    this.state = {
      h: ((Math.round(Number(h)) % 360) + 360) % 360,
      s: clamp(Math.round(Number(s)), 0, 100),
      l: clamp(Math.round(Number(l)), 0, 100),
      a: Math.round(clamp(Number(a), 0, 1) * 100) / 100
    };
    return true;
  }

  setRgb(r, g, b, a = this.state.a) {
    if (![r, g, b, a].every((v) => v !== '' && v !== null && Number.isFinite(Number(v)))) return false;
    const hsl = this.rgbToHsl(r, g, b);
    // keep the current hue when the colour is grey, so the hue slider does not jump
    if (hsl.s === 0 || hsl.l === 0 || hsl.l === 100) hsl.h = this.state.h;
    const ok = this.setHsl(hsl.h, hsl.s, hsl.l, a);
    if (ok) this.exactRgb = { r: clamp(Math.round(Number(r)), 0, 255), g: clamp(Math.round(Number(g)), 0, 255), b: clamp(Math.round(Number(b)), 0, 255) };
    return ok;
  }

  setHex(hex) {
    const rgb = this.hexToRgb(hex);
    if (!rgb) return false;
    const hsl = this.rgbToHsl(rgb.r, rgb.g, rgb.b);
    if (hsl.s === 0 || hsl.l === 0 || hsl.l === 100) hsl.h = (this.state && this.state.h) || 0;
    const ok = this.setHsl(hsl.h, hsl.s, hsl.l, rgb.a);
    if (ok) this.exactRgb = { r: rgb.r, g: rgb.g, b: rgb.b };
    return ok;
  }

  getRgb() {
    if (this.exactRgb) return { ...this.exactRgb };
    return this.hslToRgb(this.state.h, this.state.s, this.state.l);
  }

  getHex() {
    const c = this.getRgb();
    return this.rgbToHex(c.r, c.g, c.b, this.state.a);
  }

  /** format: 'hex' | 'rgb' | 'hsl' */
  toCss(format = 'hex') {
    const { h, s, l, a } = this.state;
    const c = this.getRgb();
    if (format === 'rgb') {
      return a < 1 ? `rgba(${c.r}, ${c.g}, ${c.b}, ${a})` : `rgb(${c.r}, ${c.g}, ${c.b})`;
    }
    if (format === 'hsl') {
      return a < 1 ? `hsla(${h}, ${s}%, ${l}%, ${a})` : `hsl(${h}, ${s}%, ${l}%)`;
    }
    return this.getHex();
  }

  /** WCAG relative luminance of an {r, g, b} colour. */
  relativeLuminance(rgb) {
    const lin = (v) => {
      const c = clamp(Number(v) || 0, 0, 255) / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * lin(rgb.r) + 0.7152 * lin(rgb.g) + 0.0722 * lin(rgb.b);
  }

  /** Contrast ratio (1..21) between two hex colours, or null if either is invalid. */
  contrastRatio(hexA, hexB) {
    const a = this.hexToRgb(hexA);
    const b = this.hexToRgb(hexB);
    if (!a || !b) return null;
    const la = this.relativeLuminance(a);
    const lb = this.relativeLuminance(b);
    const hi = Math.max(la, lb);
    const lo = Math.min(la, lb);
    return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
  }

  /** Best readable text colour (#ffffff or #0b0b0b) on the current colour. */
  readableTextColor() {
    const own = this.rgbToHex(this.getRgb().r, this.getRgb().g, this.getRgb().b);
    const onWhite = this.contrastRatio(own, '#ffffff');
    const onDark = this.contrastRatio(own, '#0b0b0b');
    return onWhite >= onDark ? '#ffffff' : '#0b0b0b';
  }

  /** WCAG grade of a ratio for normal-size text. */
  gradeContrast(ratio) {
    if (ratio === null || !Number.isFinite(ratio)) return 'n/a';
    if (ratio >= 7) return 'AAA';
    if (ratio >= 4.5) return 'AA';
    if (ratio >= 3) return 'AA Large';
    return 'Fail';
  }

  slugify(name) {
    return String(name || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  /** Saves the current colour. Returns the swatch, the existing one for a duplicate, or null when full. */
  saveSwatch(name) {
    const hex = this.getHex();
    const existing = this.swatches.find((s) => s.hex === hex);
    if (existing) return existing;
    if (this.swatches.length >= this.maxSwatches) return null;
    const swatch = {
      id: this.nextId++,
      name: String(name || '').trim().slice(0, 32) || `Colour ${this.swatches.length + 1}`,
      hex
    };
    this.swatches.push(swatch);
    this.persist();
    return swatch;
  }

  removeSwatch(id) {
    const before = this.swatches.length;
    this.swatches = this.swatches.filter((s) => s.id !== id);
    if (this.swatches.length === before) return false;
    this.persist();
    return true;
  }

  clearSwatches() {
    this.swatches = [];
    this.persist();
  }

  applySwatch(id) {
    const swatch = this.swatches.find((s) => s.id === id);
    return swatch ? this.setHex(swatch.hex) : false;
  }

  /**
   * Builds a :root block with one custom property per saved swatch.
   * With no saved swatches the current colour is exported as the first token.
   */
  exportCssVars(prefix = this.prefix) {
    const safePrefix = this.slugify(prefix) || 'colour';
    const items = this.swatches.length ? this.swatches : [{ name: 'primary', hex: this.getHex() }];
    const used = new Map();
    const lines = items.map((item) => {
      const base = this.slugify(item.name) || 'colour';
      const count = (used.get(base) || 0) + 1;
      used.set(base, count);
      const token = count === 1 ? base : `${base}-${count}`;
      return `  --${safePrefix}-${token}: ${item.hex};`;
    });
    return `:root {\n${lines.join('\n')}\n}`;
  }

  persist() {
    if (!this.storage) return;
    try {
      this.storage.setItem(this.storageKey, JSON.stringify({ nextId: this.nextId, swatches: this.swatches }));
    } catch (err) {
      /* storage may be full or blocked; the picker keeps working in memory */
    }
  }

  loadSwatches() {
    if (!this.storage) return;
    try {
      const raw = this.storage.getItem(this.storageKey);
      if (!raw) return;
      const data = JSON.parse(raw);
      if (!data || !Array.isArray(data.swatches)) return;
      this.swatches = data.swatches
        .filter((s) => s && typeof s.hex === 'string' && this.hexToRgb(s.hex))
        .slice(0, this.maxSwatches)
        .map((s, i) => ({ id: Number.isInteger(s.id) ? s.id : i + 1, name: String(s.name || '').slice(0, 32) || `Colour ${i + 1}`, hex: s.hex.toLowerCase() }));
      this.nextId = this.swatches.reduce((m, s) => Math.max(m, s.id), 0) + 1;
    } catch (err) {
      this.swatches = [];
    }
  }
}

/* ---------------------------------------------------------------- UI */

function initUi() {
  const $ = (id) => document.getElementById(id);
  let storage = null;
  try { storage = window.localStorage; } catch (err) { storage = null; }
  const picker = new RealEstateLuxeColorPicker({ storage });

  const canvas = $('slCanvas');
  const ctx = canvas.getContext('2d');
  const marker = $('slMarker');
  const hueInput = $('hueRange');
  const alphaInput = $('alphaRange');
  const hexInput = $('hexInput');
  const rgbInputs = { r: $('rInput'), g: $('gInput'), b: $('bInput') };
  const hslInputs = { h: $('hInput'), s: $('sInput'), l: $('lInput') };
  const status = $('pickerStatus');
  const exportBox = $('exportOutput');
  const strip = $('swatchStrip');
  const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let lastHue = -1;

  function announce(msg) { status.textContent = msg; }

  function drawCanvas() {
    const { h } = picker.state;
    if (h === lastHue) return;
    lastHue = h;
    const w = canvas.width;
    const ht = canvas.height;
    const img = ctx.createImageData(w, ht);
    for (let y = 0; y < ht; y++) {
      const l = 100 - (y / (ht - 1)) * 100;
      for (let x = 0; x < w; x++) {
        const c = picker.hslToRgb(h, (x / (w - 1)) * 100, l);
        const i = (y * w + x) * 4;
        img.data[i] = c.r; img.data[i + 1] = c.g; img.data[i + 2] = c.b; img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  function renderSwatches() {
    strip.textContent = '';
    if (!picker.swatches.length) {
      const empty = document.createElement('p');
      empty.className = 'strip-empty';
      empty.textContent = 'The collection is empty. Save a finish to start the palette.';
      strip.appendChild(empty);
      return;
    }
    picker.swatches.forEach((sw) => {
      const item = document.createElement('div');
      item.className = 'strip-item';
      const use = document.createElement('button');
      use.type = 'button';
      use.className = 'strip-chip';
      use.style.setProperty('--chip', sw.hex);
      use.setAttribute('aria-label', `Use ${sw.name} ${sw.hex}`);
      use.title = `${sw.name} ${sw.hex}`;
      use.addEventListener('click', () => { picker.applySwatch(sw.id); render(); announce(`${sw.name} loaded, ${sw.hex}`); });
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'strip-remove';
      del.textContent = '\u00d7';
      del.setAttribute('aria-label', `Remove ${sw.name}`);
      del.addEventListener('click', () => { picker.removeSwatch(sw.id); renderSwatches(); renderExport(); announce(`${sw.name} removed`); });
      const label = document.createElement('span');
      label.className = 'strip-name';
      label.textContent = sw.name;
      item.append(use, del, label);
      strip.appendChild(item);
    });
  }

  function renderExport() {
    exportBox.value = picker.exportCssVars($('prefixInput').value);
  }

  function render(keep) {
    const { h, s, l, a } = picker.state;
    const rgb = picker.getRgb();
    drawCanvas();
    marker.style.left = `${s}%`;
    marker.style.top = `${100 - l}%`;
    canvas.setAttribute('aria-valuetext', `Saturation ${s} percent, lightness ${l} percent`);
    hueInput.value = h;
    alphaInput.value = Math.round(a * 100);
    $('hueOut').textContent = `${h}\u00b0`;
    $('alphaOut').textContent = `${Math.round(a * 100)}%`;
    if (keep !== 'hex') hexInput.value = picker.getHex();
    if (keep !== 'rgb') { rgbInputs.r.value = rgb.r; rgbInputs.g.value = rgb.g; rgbInputs.b.value = rgb.b; }
    if (keep !== 'hsl') { hslInputs.h.value = h; hslInputs.s.value = s; hslInputs.l.value = l; }
    document.documentElement.style.setProperty('--picked', picker.toCss('rgb'));
    document.documentElement.style.setProperty('--picked-solid', `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`);
    document.documentElement.style.setProperty('--picked-text', picker.readableTextColor());
    document.documentElement.style.setProperty('--hue', h);
    $('copyHex').textContent = picker.toCss('hex');
    $('copyRgb').textContent = picker.toCss('rgb');
    $('copyHsl').textContent = picker.toCss('hsl');
    const solid = picker.rgbToHex(rgb.r, rgb.g, rgb.b);
    const onLight = picker.contrastRatio(solid, '#ffffff');
    const onDark = picker.contrastRatio(solid, '#0b0b0b');
    $('contrastWhite').textContent = `${onLight}:1 ${picker.gradeContrast(onLight)}`;
    $('contrastDark').textContent = `${onDark}:1 ${picker.gradeContrast(onDark)}`;
  }

  function pickFromPointer(ev) {
    const rect = canvas.getBoundingClientRect();
    const x = clamp((ev.clientX - rect.left) / rect.width, 0, 1);
    const y = clamp((ev.clientY - rect.top) / rect.height, 0, 1);
    picker.setHsl(picker.state.h, x * 100, (1 - y) * 100);
    render();
  }

  canvas.addEventListener('pointerdown', (ev) => {
    canvas.setPointerCapture(ev.pointerId);
    canvas.dataset.dragging = 'true';
    canvas.focus();
    pickFromPointer(ev);
  });
  canvas.addEventListener('pointermove', (ev) => { if (canvas.dataset.dragging === 'true') pickFromPointer(ev); });
  const endDrag = () => { canvas.dataset.dragging = 'false'; };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('keydown', (ev) => {
    const step = ev.shiftKey ? 10 : 1;
    let { s, l } = picker.state;
    if (ev.key === 'ArrowRight') s += step;
    else if (ev.key === 'ArrowLeft') s -= step;
    else if (ev.key === 'ArrowUp') l += step;
    else if (ev.key === 'ArrowDown') l -= step;
    else if (ev.key === 'Home') s = 0;
    else if (ev.key === 'End') s = 100;
    else if (ev.key === 'PageUp') l = 100;
    else if (ev.key === 'PageDown') l = 0;
    else return;
    ev.preventDefault();
    picker.setHsl(picker.state.h, s, l);
    render();
  });

  hueInput.addEventListener('input', () => { picker.setHsl(Number(hueInput.value), picker.state.s, picker.state.l); render(); });
  alphaInput.addEventListener('input', () => { picker.setHsl(picker.state.h, picker.state.s, picker.state.l, Number(alphaInput.value) / 100); render(); });

  hexInput.addEventListener('input', () => {
    const ok = picker.setHex(hexInput.value);
    hexInput.setAttribute('aria-invalid', ok ? 'false' : 'true');
    if (ok) render('hex');
  });
  hexInput.addEventListener('blur', () => { hexInput.setAttribute('aria-invalid', 'false'); hexInput.value = picker.getHex(); });
  Object.values(rgbInputs).forEach((inp) => inp.addEventListener('input', () => {
    if (picker.setRgb(rgbInputs.r.value, rgbInputs.g.value, rgbInputs.b.value)) render('rgb');
  }));
  Object.values(hslInputs).forEach((inp) => inp.addEventListener('input', () => {
    if (picker.setHsl(hslInputs.h.value, hslInputs.s.value, hslInputs.l.value)) render('hsl');
  }));

  async function copyText(text, label) {
    try {
      await navigator.clipboard.writeText(text);
      announce(`${label} copied: ${text}`);
    } catch (err) {
      announce(`Copy is blocked here. Select the value manually: ${text}`);
    }
  }
  [['copyHex', 'Hex'], ['copyRgb', 'RGB'], ['copyHsl', 'HSL']].forEach(([id, label]) => {
    $(id).addEventListener('click', () => copyText($(id).textContent, label));
  });

  document.querySelectorAll('[data-preset]').forEach((btn) => btn.addEventListener('click', () => {
    picker.setHex(btn.dataset.preset);
    render();
    announce(`${btn.dataset.name} loaded, ${picker.getHex()}`);
  }));

  $('saveSwatch').addEventListener('click', () => {
    const name = $('swatchName').value;
    const sw = picker.saveSwatch(name);
    if (!sw) { announce('The swatch strip is full. Remove one first.'); return; }
    $('swatchName').value = '';
    renderSwatches(); renderExport();
    announce(`${sw.name} saved, ${sw.hex}`);
  });
  $('clearSwatches').addEventListener('click', () => { picker.clearSwatches(); renderSwatches(); renderExport(); announce('Swatch strip cleared'); });
  $('prefixInput').addEventListener('input', renderExport);
  $('copyExport').addEventListener('click', () => { renderExport(); copyText(exportBox.value, 'CSS variables'); });

  if (reduceMotion) document.documentElement.classList.add('reduce-motion');
  render();
  renderSwatches();
  renderExport();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initUi);
  else initUi();
}

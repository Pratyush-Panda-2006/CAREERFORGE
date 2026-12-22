/* DeveloperPortfolioColorPicker: zero-dependency colour picker with Hex / RGB / HSL conversion and CSS variable export (ES module). */
/* Colour engine: pure functions, no DOM, so everything below the "Picker model" heading is unit testable. */

export const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

const toNumber = (v) => {
  const n = typeof v === 'string' ? Number(v.trim()) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : 0;
};

/** Fold any hue (negative, above 360, fractional) into [0, 360). */
export const normalizeHue = (h) => ((toNumber(h) % 360) + 360) % 360;

/** h in degrees, s and l in percent (0-100). Returns integer channels 0-255. */
export function hslToRgb(h, s, l) {
  const hue = normalizeHue(h);
  const sat = clamp(toNumber(s), 0, 100) / 100;
  const lig = clamp(toNumber(l), 0, 100) / 100;
  const c = (1 - Math.abs(2 * lig - 1)) * sat;
  const hp = hue / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let r = 0;
  let g = 0;
  let b = 0;
  if (hp < 1) [r, g, b] = [c, x, 0];
  else if (hp < 2) [r, g, b] = [x, c, 0];
  else if (hp < 3) [r, g, b] = [0, c, x];
  else if (hp < 4) [r, g, b] = [0, x, c];
  else if (hp < 5) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const m = lig - c / 2;
  return {
    r: Math.round((r + m) * 255),
    g: Math.round((g + m) * 255),
    b: Math.round((b + m) * 255)
  };
}

/** Channels 0-255 in, { h: 0-360, s: 0-100, l: 0-100 } out (not rounded, so round trips are exact). */
export function rgbToHsl(r, g, b) {
  const rn = clamp(toNumber(r), 0, 255) / 255;
  const gn = clamp(toNumber(g), 0, 255) / 255;
  const bn = clamp(toNumber(b), 0, 255) / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  const l = (max + min) / 2;
  if (d === 0) return { h: 0, s: 0, l: l * 100 };
  const s = d / (1 - Math.abs(2 * l - 1));
  let h;
  if (max === rn) h = ((gn - bn) / d) % 6;
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return { h: normalizeHue(h * 60), s: s * 100, l: l * 100 };
}

const channelHex = (v) => Math.round(clamp(toNumber(v), 0, 255)).toString(16).padStart(2, '0');

export const rgbToHex = (r, g, b) => `#${channelHex(r)}${channelHex(g)}${channelHex(b)}`;

/** Accepts #rgb, rgb, #rrggbb, rrggbb (any case, surrounding spaces). Returns null when invalid. */
export function hexToRgb(hex) {
  if (typeof hex !== 'string') return null;
  let body = hex.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(body)) body = body.split('').map((ch) => ch + ch).join('');
  if (!/^[0-9a-f]{6}$/i.test(body)) return null;
  return {
    r: parseInt(body.slice(0, 2), 16),
    g: parseInt(body.slice(2, 4), 16),
    b: parseInt(body.slice(4, 6), 16)
  };
}

export const normalizeHex = (hex) => {
  const rgb = hexToRgb(hex);
  return rgb ? rgbToHex(rgb.r, rgb.g, rgb.b) : null;
};

export const formatRgb = ({ r, g, b }) => `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`;
export const formatHsl = ({ h, s, l }) => `hsl(${Math.round(normalizeHue(h)) % 360}, ${Math.round(s)}%, ${Math.round(l)}%)`;

const splitArgs = (text) => text.split(/[\s,/]+/).filter(Boolean);
const readNumber = (token) => {
  const m = /^(-?\d+(?:\.\d+)?|-?\.\d+)(%|deg)?$/i.exec(token);
  return m ? Number(m[1]) : null;
};

/** Parses "#f59e0b", "rgb(245, 158, 11)", "245 158 11", "hsl(38, 92%, 50%)". Returns { r, g, b } or null. */
export function parseColor(input) {
  if (typeof input !== 'string') return null;
  const text = input.trim();
  if (!text) return null;
  const fn = /^(rgb|hsl)a?\(\s*([^)]*)\)$/i.exec(text);
  if (fn) return parseChannels(fn[1].toLowerCase(), splitArgs(fn[2]));
  const hex = hexToRgb(text);
  if (hex) return hex;
  const parts = splitArgs(text);
  if (parts.length === 3) return parseChannels(parts.some((p) => p.includes('%')) ? 'hsl' : 'rgb', parts);
  return null;
}

function parseChannels(kind, tokens) {
  if (tokens.length < 3 || tokens.length > 4) return null;
  const nums = tokens.slice(0, 3).map(readNumber);
  if (nums.some((n) => n === null)) return null;
  if (kind === 'rgb') {
    if (nums.some((n) => n < 0 || n > 255)) return null;
    return { r: Math.round(nums[0]), g: Math.round(nums[1]), b: Math.round(nums[2]) };
  }
  if (nums[1] < 0 || nums[1] > 100 || nums[2] < 0 || nums[2] > 100) return null;
  return hslToRgb(nums[0], nums[1], nums[2]);
}

const linear = (v) => {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

export function relativeLuminance({ r, g, b }) {
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** WCAG contrast ratio between two hex colours (1 to 21), or null if either is invalid. */
export function contrastRatio(hexA, hexB) {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  if (!a || !b) return null;
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

export function wcagLevel(ratio) {
  if (ratio === null || ratio === undefined) return 'n/a';
  if (ratio >= 7) return 'AAA';
  if (ratio >= 4.5) return 'AA';
  if (ratio >= 3) return 'AA large';
  return 'Fail';
}

/** Dark or light text, whichever reads better on the given background hex. */
export function readableTextOn(hex, dark = '#0b0b10', light = '#ffffff') {
  const onDark = contrastRatio(hex, dark);
  const onLight = contrastRatio(hex, light);
  if (onDark === null || onLight === null) return light;
  return onDark >= onLight ? dark : light;
}

export function slugify(text) {
  return String(text ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

/** Builds a :root block. Duplicate or empty names get a stable numeric suffix. */
export function buildCssVars(swatches, { prefix = 'color', current = null, selector = ':root' } = {}) {
  const lines = [];
  const used = new Set();
  const safePrefix = slugify(prefix) || 'color';
  const push = (name, hex) => {
    let base = slugify(name) || `swatch-${used.size + 1}`;
    let candidate = base;
    let n = 2;
    while (used.has(candidate)) candidate = `${base}-${n++}`;
    used.add(candidate);
    lines.push(`  --${safePrefix}-${candidate}: ${hex};`);
  };
  if (current && normalizeHex(current)) push('current', normalizeHex(current));
  for (const swatch of swatches) {
    const hex = normalizeHex(swatch.hex);
    if (hex) push(swatch.name, hex);
  }
  return `${selector} {\n${lines.join('\n')}\n}`;
}

/* ---- Picker model ---- */

export class DeveloperPortfolioColorPicker {
  constructor(options = {}) {
    this.prefix = slugify(options.prefix || 'devcraft') || 'color';
    this.maxSwatches = Math.max(1, options.maxSwatches || 12);
    this.swatches = [];
    this.alpha = 1;
    this.h = 0;
    this.s = 0;
    this.l = 50;
    this.listeners = new Set();
    this._nextId = 1;
    this.setHex(options.initial || '#3fb950');
    (options.swatches || []).forEach((sw) => this.addSwatch(sw.name, sw.hex));
  }

  hslToRgb(h, s, l) { return hslToRgb(h, s, l); }
  rgbToHsl(r, g, b) { return rgbToHsl(r, g, b); }
  rgbToHex(r, g, b) { return rgbToHex(r, g, b); }
  hexToRgb(hex) { return hexToRgb(hex); }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  _emit() {
    this.listeners.forEach((fn) => fn(this));
  }

  get rgb() { return hslToRgb(this.h, this.s, this.l); }
  get hex() { const c = this.rgb; return rgbToHex(c.r, c.g, c.b); }
  get hsl() { return { h: this.h, s: this.s, l: this.l }; }

  setHsl(h, s, l) {
    this.h = normalizeHue(h);
    this.s = clamp(toNumber(s), 0, 100);
    this.l = clamp(toNumber(l), 0, 100);
    this._emit();
    return this;
  }

  /** Changing only the hue keeps saturation and lightness (a grey stays addressable). */
  setHue(h) { return this.setHsl(h, this.s, this.l); }

  setRgb(r, g, b) {
    const hsl = rgbToHsl(r, g, b);
    // A grey has no hue of its own: keep the hue the user was on so the slider does not jump.
    return this.setHsl(hsl.s === 0 ? this.h : hsl.h, hsl.s, hsl.l);
  }

  /** Returns false (and changes nothing) when the text is not a colour. */
  setFromText(text) {
    const rgb = parseColor(text);
    if (!rgb) return false;
    this.setRgb(rgb.r, rgb.g, rgb.b);
    return true;
  }

  setHex(hex) {
    const rgb = hexToRgb(hex);
    if (!rgb) return false;
    this.setRgb(rgb.r, rgb.g, rgb.b);
    return true;
  }

  setAlpha(alpha) {
    this.alpha = clamp(toNumber(alpha), 0, 1);
    this._emit();
    return this;
  }

  /** Moves saturation/lightness by a delta, as the keyboard and the pointer do. */
  nudge(dSat, dLight) {
    return this.setHsl(this.h, this.s + dSat, this.l + dLight);
  }

  cssRgba() {
    const { r, g, b } = this.rgb;
    return `rgba(${r}, ${g}, ${b}, ${Math.round(this.alpha * 100) / 100})`;
  }

  contrast() {
    const hex = this.hex;
    const ratio = contrastRatio(hex, readableTextOn(hex));
    return { ratio, level: wcagLevel(ratio), text: readableTextOn(hex) };
  }

  addSwatch(name, hex = this.hex) {
    const normalized = normalizeHex(hex);
    if (!normalized) return null;
    if (this.swatches.length >= this.maxSwatches) return null;
    if (this.swatches.some((sw) => sw.hex === normalized)) return null;
    const label = String(name ?? '').trim().slice(0, 32) || `Swatch ${this._nextId}`;
    const swatch = { id: `sw${this._nextId++}`, name: label, hex: normalized };
    this.swatches.push(swatch);
    this._emit();
    return swatch;
  }

  removeSwatch(id) {
    const before = this.swatches.length;
    this.swatches = this.swatches.filter((sw) => sw.id !== id);
    if (this.swatches.length === before) return false;
    this._emit();
    return true;
  }

  loadSwatch(id) {
    const swatch = this.swatches.find((sw) => sw.id === id);
    return swatch ? this.setHex(swatch.hex) : false;
  }

  clearSwatches() {
    this.swatches = [];
    this._emit();
  }

  /** One-click export: the current colour plus every saved swatch as CSS custom properties. */
  exportCssVars() {
    return buildCssVars(this.swatches, { prefix: this.prefix, current: this.hex });
  }

  /** Replaces swatches from stored data, dropping anything that is not a valid { name, hex }. */
  restoreSwatches(list) {
    if (!Array.isArray(list)) return 0;
    this.swatches = [];
    list.forEach((item) => {
      if (item && typeof item === 'object') this.addSwatch(item.name, item.hex);
    });
    return this.swatches.length;
  }

  serializeSwatches() {
    return JSON.stringify(this.swatches.map(({ name, hex }) => ({ name, hex })));
  }
}

/* ---- Browser wiring ---- */

const STORAGE_KEY = 'developer-portfolio-color-picker-swatches';

function readStored() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeStored(picker) {
  try {
    window.localStorage.setItem(STORAGE_KEY, picker.serializeSwatches());
  } catch {
    /* private mode or quota: swatches simply are not persisted */
  }
}

export function mountColorPicker(root, picker) {
  const $ = (role) => root.querySelector(`[data-role="${role}"]`);
  const el = {
    plane: $('plane'), canvas: $('canvas'), thumb: $('thumb'), hue: $('hue'), alpha: $('alpha'),
    hex: $('hex'), rgb: $('rgb'), hsl: $('hsl'), name: $('name'), save: $('save'), swatches: $('swatches'),
    export: $('export'), out: $('export-out'), copyExport: $('copy-export'), live: $('live'),
    contrast: $('contrast'), alphaOut: $('alpha-out'), count: $('count'), clear: $('clear')
  };
  const ctx = el.canvas.getContext ? el.canvas.getContext('2d') : null;
  let drawnHue = null;
  let liveTimer = 0;

  function announce(message) {
    el.live.textContent = '';
    window.clearTimeout(liveTimer);
    liveTimer = window.setTimeout(() => { el.live.textContent = message; }, 40);
  }

  function drawPlane() {
    if (!ctx || drawnHue === picker.h) return;
    drawnHue = picker.h;
    const w = el.canvas.width;
    const h = el.canvas.height;
    const image = ctx.createImageData(w, h);
    for (let y = 0; y < h; y += 1) {
      const l = 100 - (y / (h - 1)) * 100;
      for (let x = 0; x < w; x += 1) {
        const c = hslToRgb(picker.h, (x / (w - 1)) * 100, l);
        const i = (y * w + x) * 4;
        image.data[i] = c.r;
        image.data[i + 1] = c.g;
        image.data[i + 2] = c.b;
        image.data[i + 3] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);
  }

  function renderSwatches() {
    el.swatches.textContent = '';
    picker.swatches.forEach((sw) => {
      const li = document.createElement('li');
      li.className = 'cp-chip';
      const pick = document.createElement('button');
      pick.type = 'button';
      pick.className = 'cp-chip-pick';
      pick.dataset.id = sw.id;
      pick.style.setProperty('--chip', sw.hex);
      pick.setAttribute('aria-label', `Use ${sw.name}, ${sw.hex}`);
      pick.title = `${sw.name} ${sw.hex}`;
      const label = document.createElement('span');
      label.className = 'cp-chip-name';
      label.textContent = sw.name;
      const drop = document.createElement('button');
      drop.type = 'button';
      drop.className = 'cp-chip-drop';
      drop.dataset.drop = sw.id;
      drop.setAttribute('aria-label', `Remove ${sw.name}`);
      drop.textContent = '\u00d7';
      li.append(pick, label, drop);
      el.swatches.append(li);
    });
    el.count.textContent = `${picker.swatches.length} of ${picker.maxSwatches} saved`;
    el.clear.disabled = picker.swatches.length === 0;
  }

  function sync(skip) {
    const hex = picker.hex;
    const rgb = picker.rgb;
    const ctr = picker.contrast();
    root.style.setProperty('--cp-color', hex);
    root.style.setProperty('--cp-color-alpha', picker.cssRgba());
    root.style.setProperty('--cp-on-color', ctr.text);
    root.style.setProperty('--cp-hue', String(Math.round(picker.h)));
    root.style.setProperty('--cp-alpha-end', hex);
    el.thumb.style.left = `${picker.s}%`;
    el.thumb.style.top = `${100 - picker.l}%`;
    el.thumb.setAttribute('aria-valuenow', String(Math.round(picker.s)));
    el.thumb.setAttribute('aria-valuetext', `Saturation ${Math.round(picker.s)} percent, lightness ${Math.round(picker.l)} percent`);
    el.hue.value = String(Math.round(picker.h));
    el.hue.setAttribute('aria-valuetext', `${Math.round(picker.h)} degrees`);
    el.alpha.value = String(Math.round(picker.alpha * 100));
    el.alphaOut.textContent = `${Math.round(picker.alpha * 100)}%`;
    const values = { hex, rgb: formatRgb(rgb), hsl: formatHsl(picker.hsl) };
    ['hex', 'rgb', 'hsl'].forEach((key) => {
      if (skip === key) return;
      el[key].value = values[key];
      el[key].removeAttribute('aria-invalid');
    });
    const snippet = root.querySelector('[data-role="snippet-hex"]');
    if (snippet) snippet.textContent = `"${hex}"`;
    el.contrast.textContent = `${ctr.ratio.toFixed(1)}:1 ${ctr.level}`;
    drawPlane();
  }

  picker.onChange(() => sync());

  /* Pointer: drag on the plane with capture so leaving the canvas does not drop the drag. */
  function fromPointer(event) {
    const rect = el.plane.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const s = clamp(((event.clientX - rect.left) / rect.width) * 100, 0, 100);
    const l = clamp(100 - ((event.clientY - rect.top) / rect.height) * 100, 0, 100);
    picker.setHsl(picker.h, s, l);
  }
  el.plane.addEventListener('pointerdown', (event) => {
    if (event.button !== undefined && event.button !== 0) return;
    el.plane.setPointerCapture?.(event.pointerId);
    el.plane.dataset.drag = 'true';
    el.thumb.focus({ preventScroll: true });
    fromPointer(event);
    event.preventDefault();
  });
  el.plane.addEventListener('pointermove', (event) => {
    if (el.plane.dataset.drag === 'true') fromPointer(event);
  });
  const endDrag = (event) => {
    if (el.plane.dataset.drag !== 'true') return;
    delete el.plane.dataset.drag;
    el.plane.releasePointerCapture?.(event.pointerId);
  };
  el.plane.addEventListener('pointerup', endDrag);
  el.plane.addEventListener('pointercancel', endDrag);

  /* Keyboard on the thumb: arrows 1 step (Shift 10), PageUp/PageDown lightness 10, Home/End saturation. */
  el.thumb.addEventListener('keydown', (event) => {
    const step = event.shiftKey ? 10 : 1;
    const moves = {
      ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step],
      PageUp: [0, 10], PageDown: [0, -10], Home: [-100, 0], End: [100, 0]
    };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    picker.nudge(move[0], move[1]);
  });

  el.hue.addEventListener('input', () => picker.setHue(Number(el.hue.value)));
  el.alpha.addEventListener('input', () => picker.setAlpha(Number(el.alpha.value) / 100));

  ['hex', 'rgb', 'hsl'].forEach((key) => {
    el[key].addEventListener('input', () => {
      const text = el[key].value;
      const rgb = parseColor(text);
      if (!rgb) {
        el[key].setAttribute('aria-invalid', 'true');
        return;
      }
      el[key].removeAttribute('aria-invalid');
      picker.setRgb(rgb.r, rgb.g, rgb.b);
      sync(key);
    });
    el[key].addEventListener('blur', () => sync());
  });

  async function copyText(text, label) {
    try {
      await navigator.clipboard.writeText(text);
      announce(`${label} copied`);
    } catch {
      announce(`Copy is blocked here. Select the ${label} text and press Ctrl+C.`);
    }
  }
  root.querySelectorAll('[data-copy]').forEach((btn) => {
    btn.addEventListener('click', () => copyText(el[btn.dataset.copy].value, btn.dataset.copy.toUpperCase()));
  });

  function save() {
    const swatch = picker.addSwatch(el.name.value, picker.hex);
    if (!swatch) {
      announce(picker.swatches.length >= picker.maxSwatches
        ? `Strip is full, remove a swatch first (${picker.maxSwatches} max).`
        : `${picker.hex} is already saved.`);
      return;
    }
    el.name.value = '';
    writeStored(picker);
    renderSwatches();
    announce(`Saved ${swatch.name} ${swatch.hex}`);
  }
  el.save.addEventListener('click', save);
  el.name.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); save(); }
  });

  el.swatches.addEventListener('click', (event) => {
    const drop = event.target.closest('[data-drop]');
    if (drop) {
      const removed = picker.swatches.find((sw) => sw.id === drop.dataset.drop);
      picker.removeSwatch(drop.dataset.drop);
      writeStored(picker);
      renderSwatches();
      announce(`Removed ${removed ? removed.name : 'swatch'}`);
      el.save.focus();
      return;
    }
    const pick = event.target.closest('[data-id]');
    if (pick && picker.loadSwatch(pick.dataset.id)) announce(`Loaded ${picker.hex}`);
  });

  el.clear.addEventListener('click', () => {
    picker.clearSwatches();
    writeStored(picker);
    renderSwatches();
    announce('All swatches removed');
  });

  el.export.addEventListener('click', () => {
    const css = picker.exportCssVars();
    el.out.textContent = css;
    el.out.hidden = false;
    el.copyExport.hidden = false;
    copyText(css, 'CSS variables');
  });
  el.copyExport.addEventListener('click', () => copyText(picker.exportCssVars(), 'CSS variables'));

  const stored = readStored();
  if (stored) picker.restoreSwatches(stored);
  renderSwatches();
  sync();
  return { picker, el, announce, renderSwatches };
}

if (typeof document !== 'undefined') {
  const root = document.querySelector('[data-color-picker]');
  if (root) {
    const picker = new DeveloperPortfolioColorPicker({"initial":"#3fb950","prefix":"devcraft","swatches":[{"name":"Terminal green","hex":"#3fb950"},{"name":"Commit amber","hex":"#d29922"},{"name":"Link blue","hex":"#58a6ff"},{"name":"Error red","hex":"#f85149"}]});
    mountColorPicker(root, picker);
    window.DeveloperPortfolioColorPicker = picker;
  }
}

// TERRA-AGRI colour picker: pure colour maths and picker state live in the exported
// engine; the DOM wiring at the bottom only runs in a browser.

export const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

const num = (v, fallback = 0) => (Number.isFinite(Number(v)) ? Number(v) : fallback);

export function normalizeHue(h) {
  const n = num(h);
  return ((n % 360) + 360) % 360;
}

// h in degrees, s and l in percent (0-100). Returns [r, g, b] as integers 0-255.
export function hslToRgb(h, s, l) {
  const hue = normalizeHue(h);
  const sat = clamp(num(s), 0, 100) / 100;
  const lig = clamp(num(l), 0, 100) / 100;
  const a = sat * Math.min(lig, 1 - lig);
  const f = (n) => {
    const k = (n + hue / 30) % 12;
    return lig - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0), f(8), f(4)].map((v) => Math.round(clamp(v, 0, 1) * 255));
}

// Inverse of hslToRgb. Returns [h, s, l] with h in degrees and s, l in percent (not rounded).
export function rgbToHsl(r, g, b) {
  const R = clamp(num(r), 0, 255) / 255;
  const G = clamp(num(g), 0, 255) / 255;
  const B = clamp(num(b), 0, 255) / 255;
  const max = Math.max(R, G, B);
  const min = Math.min(R, G, B);
  const d = max - min;
  const l = (max + min) / 2;
  if (d === 0) return [0, 0, l * 100];
  const s = d / (1 - Math.abs(2 * l - 1));
  let h;
  if (max === R) h = ((G - B) / d) % 6;
  else if (max === G) h = (B - R) / d + 2;
  else h = (R - G) / d + 4;
  return [normalizeHue(h * 60), s * 100, l * 100];
}

const hex2 = (n) => Math.round(clamp(num(n), 0, 255)).toString(16).padStart(2, '0');

export function rgbToHex(r, g, b) {
  return `#${hex2(r)}${hex2(g)}${hex2(b)}`;
}

// Accepts "#abc", "abc", "#aabbcc", "aabbcc". Returns [r, g, b] or null.
export function hexToRgb(hex) {
  if (typeof hex !== 'string') return null;
  let t = hex.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(t)) t = t.split('').map((c) => c + c).join('');
  if (!/^[0-9a-f]{6}$/i.test(t)) return null;
  return [0, 2, 4].map((i) => parseInt(t.slice(i, i + 2), 16));
}

// Parses "#hex", "rgb(r, g, b)", "r g b", "hsl(h, s%, l%)" and returns {mode, rgb} or null.
export function parseColor(text) {
  if (typeof text !== 'string') return null;
  const t = text.trim();
  if (!t) return null;
  const hex = hexToRgb(t);
  if (hex) return { mode: 'hex', rgb: hex };
  const m = /^(rgb|hsl)a?\(?\s*([^)]*?)\s*\)?$/i.exec(t);
  const kind = m ? m[1].toLowerCase() : 'rgb';
  const body = m ? m[2] : t;
  const parts = body.split(/[\s,\/]+/).filter(Boolean).slice(0, 3);
  if (parts.length !== 3) return null;
  const values = parts.map((p) => (/^-?\d+(\.\d+)?%?$/.test(p) ? parseFloat(p) : NaN));
  if (values.some((v) => !Number.isFinite(v))) return null;
  if (kind === 'hsl') {
    if (values[1] < 0 || values[1] > 100 || values[2] < 0 || values[2] > 100) return null;
    return { mode: 'hsl', rgb: hslToRgb(values[0], values[1], values[2]) };
  }
  if (values.some((v) => v < 0 || v > 255)) return null;
  return { mode: 'rgb', rgb: values.map((v) => Math.round(v)) };
}

export function slugify(name) {
  const s = String(name ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return s || 'swatch';
}

// WCAG relative luminance and a readable text colour for a swatch label.
export function luminance(r, g, b) {
  const lin = (c) => {
    const v = clamp(num(c), 0, 255) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function readableOn(r, g, b) {
  return luminance(r, g, b) > 0.179 ? '#0b0f14' : '#ffffff';
}

export class AgritechPrecisionFarmingColorPicker {
  constructor(options = {}) {
    const { hex = '#15803d', prefix = 'terra', maxSwatches = 12 } = options;
    this.prefix = slugify(prefix);
    this.maxSwatches = Math.max(1, Math.floor(num(maxSwatches, 12)));
    this.alpha = 1;
    this.swatchList = [];
    this.h = 0;
    this.s = 0;
    this.l = 0;
    this.setHex(hex) || this.setHsl(200, 80, 45);
  }

  hslToRgb(h, s, l) { return hslToRgb(h, s, l); }
  rgbToHex(r, g, b) { return rgbToHex(r, g, b); }
  hexToRgb(hex) { return hexToRgb(hex); }

  setHsl(h, s, l) {
    this.h = normalizeHue(h);
    this.s = clamp(num(s), 0, 100);
    this.l = clamp(num(l), 0, 100);
    return this;
  }

  setRgb(r, g, b) {
    const [h, s, l] = rgbToHsl(r, g, b);
    // Greys and extremes carry no hue information: keep the hue the user was on.
    const keepHue = s === 0 || l === 0 || l === 100;
    return this.setHsl(keepHue ? this.h : h, s, l);
  }

  setHex(hex) {
    const rgb = hexToRgb(hex);
    if (!rgb) return false;
    this.setRgb(...rgb);
    return true;
  }

  // Applies any text the Hex, RGB or HSL box accepts. Returns false and changes nothing when invalid.
  setFromText(text) {
    const parsed = parseColor(text);
    if (!parsed) return false;
    if (parsed.mode === 'hsl') {
      const [h, s, l] = String(text).match(/-?\d+(?:\.\d+)?/g).map(Number);
      this.setHsl(h, s, l);
    } else {
      this.setRgb(...parsed.rgb);
    }
    return true;
  }

  setHue(h) { return this.setHsl(h, this.s, this.l); }

  setAlpha(a) {
    this.alpha = clamp(num(a, 1), 0, 1);
    return this;
  }

  // x and y are 0-1 positions on the canvas: x is saturation, y runs from lightness 100 (top) to 0 (bottom).
  setFromCanvas(x, y) {
    return this.setHsl(this.h, clamp(num(x), 0, 1) * 100, (1 - clamp(num(y), 0, 1)) * 100);
  }

  canvasPosition() {
    return { x: this.s / 100, y: 1 - this.l / 100 };
  }

  nudge(dSat, dLight) {
    return this.setHsl(this.h, this.s + dSat, this.l + dLight);
  }

  get rgb() { return hslToRgb(this.h, this.s, this.l); }
  get hex() { return rgbToHex(...this.rgb); }

  hexText() { return this.hex; }

  rgbText() {
    const [r, g, b] = this.rgb;
    return this.alpha < 1 ? `rgba(${r}, ${g}, ${b}, ${+this.alpha.toFixed(2)})` : `rgb(${r}, ${g}, ${b})`;
  }

  hslText() {
    const h = Math.round(this.h) % 360;
    const s = Math.round(this.s);
    const l = Math.round(this.l);
    return this.alpha < 1 ? `hsla(${h}, ${s}%, ${l}%, ${+this.alpha.toFixed(2)})` : `hsl(${h}, ${s}%, ${l}%)`;
  }

  // Saved swatches ------------------------------------------------------------------------------
  get swatches() { return this.swatchList.map((s) => ({ ...s })); }

  addSwatch(name, hex = this.hex) {
    const rgb = hexToRgb(hex);
    if (!rgb) return null;
    const normalized = rgbToHex(...rgb);
    const existing = this.swatchList.findIndex((s) => s.hex === normalized);
    if (existing !== -1) return this.swatchList[existing].id;
    if (this.swatchList.length >= this.maxSwatches) return null;
    const label = String(name ?? '').trim() || `Swatch ${this.swatchList.length + 1}`;
    const entry = { id: this.#nextId(), name: label, hex: normalized };
    this.swatchList.push(entry);
    return entry.id;
  }

  removeSwatch(id) {
    const before = this.swatchList.length;
    this.swatchList = this.swatchList.filter((s) => s.id !== id);
    return this.swatchList.length !== before;
  }

  applySwatch(id) {
    const found = this.swatchList.find((s) => s.id === id);
    return found ? this.setHex(found.hex) : false;
  }

  clearSwatches() { this.swatchList = []; }

  #idCounter = 0;
  #nextId() {
    this.#idCounter += 1;
    return `sw${this.#idCounter}`;
  }

  // One-click CSS custom property export of the saved strip (or the current colour when it is empty).
  exportCssVars() {
    const list = this.swatchList.length ? this.swatchList : [{ name: 'current', hex: this.hex }];
    const used = new Map();
    const lines = list.map(({ name, hex }) => {
      const base = `--${this.prefix}-${slugify(name)}`;
      const count = used.get(base) || 0;
      used.set(base, count + 1);
      return `  ${count ? `${base}-${count + 1}` : base}: ${hex};`;
    });
    return `:root {\n${lines.join('\n')}\n}`;
  }
}

export const AgritechPrecisionFarmingColorPickerPreset = Object.freeze([{"name":"Healthy Canopy","hex":"#15803d"},{"name":"Dry Soil","hex":"#a16207"},{"name":"Water Stress","hex":"#0ea5e9"},{"name":"Blight Alert","hex":"#b91c1c"},{"name":"Sprout Lime","hex":"#84cc16"}]);

// ---------------------------------------------------------------------------------------------
// Browser wiring
// ---------------------------------------------------------------------------------------------
export function initColorPicker(root = document) {
  const q = (sel) => root.querySelector(sel);
  const canvas = q('[data-sl-canvas]');
  if (!canvas || typeof canvas.getContext !== 'function') return null;
  const ctx = canvas.getContext('2d');
  const picker = new AgritechPrecisionFarmingColorPicker();
  AgritechPrecisionFarmingColorPickerPreset.forEach((p) => picker.addSwatch(p.name, p.hex));
  picker.setHex(AgritechPrecisionFarmingColorPickerPreset[0].hex);

  const el = {
    stage: q('[data-stage]'),
    marker: q('[data-marker]'),
    hue: q('[data-hue]'),
    alpha: q('[data-alpha]'),
    preview: q('[data-preview]'),
    previewName: q('[data-preview-name]'),
    hex: q('[data-field="hex"]'),
    rgb: q('[data-field="rgb"]'),
    hsl: q('[data-field="hsl"]'),
    strip: q('[data-strip]'),
    save: q('[data-save]'),
    exportBtn: q('[data-export]'),
    out: q('[data-out]'),
    live: q('[data-live]'),
    count: q('[data-count]'),
    contrast: q('[data-contrast]')
  };

  let drawnHue = null;
  function drawCanvas() {
    const hue = Math.round(picker.h);
    if (hue === drawnHue) return;
    drawnHue = hue;
    const { width, height } = canvas;
    const img = ctx.createImageData(width, height);
    for (let y = 0; y < height; y += 1) {
      const l = 100 - (y / (height - 1)) * 100;
      for (let x = 0; x < width; x += 1) {
        const [r, g, b] = hslToRgb(hue, (x / (width - 1)) * 100, l);
        const i = (y * width + x) * 4;
        img.data[i] = r; img.data[i + 1] = g; img.data[i + 2] = b; img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  let lastAnnounce = '';
  function render(skip) {
    drawCanvas();
    const pos = picker.canvasPosition();
    el.marker.style.left = `${pos.x * 100}%`;
    el.marker.style.top = `${pos.y * 100}%`;
    el.stage.setAttribute('aria-valuetext', `Saturation ${Math.round(picker.s)} percent, lightness ${Math.round(picker.l)} percent`);
    el.hue.value = String(Math.round(picker.h));
    el.hue.setAttribute('aria-valuetext', `${Math.round(picker.h)} degrees`);
    el.alpha.value = String(Math.round(picker.alpha * 100));
    el.alpha.setAttribute('aria-valuetext', `${Math.round(picker.alpha * 100)} percent opaque`);
    el.preview.style.setProperty('--picked', picker.rgbText());
    el.preview.style.setProperty('--picked-ink', readableOn(...picker.rgb));
    el.alpha.style.setProperty('--hue', String(Math.round(picker.h)));
    el.previewName.textContent = picker.hex.toUpperCase();
    if (skip !== 'hex') el.hex.value = picker.hexText();
    if (skip !== 'rgb') el.rgb.value = picker.rgbText();
    if (skip !== 'hsl') el.hsl.value = picker.hslText();
    [el.hex, el.rgb, el.hsl].forEach((f) => f.removeAttribute('aria-invalid'));
    const ratio = contrastAgainst(picker.rgb, [9, 10, 15]);
    el.contrast.textContent = `${ratio.toFixed(1)}:1 on the page background`;
    renderStrip();
    el.out.value = picker.exportCssVars();
    const summary = `${picker.hex.toUpperCase()}, ${picker.hslText()}`;
    if (summary !== lastAnnounce) {
      lastAnnounce = summary;
      clearTimeout(render.t);
      render.t = setTimeout(() => { el.live.textContent = `Colour ${summary}`; }, 250);
    }
  }

  function renderStrip() {
    el.strip.textContent = '';
    picker.swatches.forEach((s) => {
      const li = document.createElement('li');
      const pick = document.createElement('button');
      pick.type = 'button';
      pick.className = 'cp-chip';
      pick.style.setProperty('--chip', s.hex);
      pick.setAttribute('aria-label', `Use ${s.name}, ${s.hex}`);
      pick.setAttribute('aria-pressed', String(s.hex === picker.hex));
      pick.innerHTML = '<span class="cp-chip-dot" aria-hidden="true"></span>';
      const label = document.createElement('span');
      label.className = 'cp-chip-name';
      label.textContent = s.name;
      pick.append(label);
      pick.addEventListener('click', () => { picker.applySwatch(s.id); render(); });
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'cp-chip-del';
      del.textContent = '\u00d7';
      del.setAttribute('aria-label', `Remove ${s.name} from the strip`);
      del.addEventListener('click', () => {
        picker.removeSwatch(s.id);
        el.live.textContent = `${s.name} removed. ${picker.swatches.length} saved.`;
        render();
      });
      li.append(pick, del);
      el.strip.append(li);
    });
    el.count.textContent = `${picker.swatches.length} of ${picker.maxSwatches} saved`;
  }

  function contrastAgainst(a, b) {
    const la = luminance(...a);
    const lb = luminance(...b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  }

  // Pointer input on the canvas
  function fromPointer(ev) {
    const r = canvas.getBoundingClientRect();
    picker.setFromCanvas((ev.clientX - r.left) / r.width, (ev.clientY - r.top) / r.height);
    render();
  }
  let dragging = false;
  el.stage.addEventListener('pointerdown', (ev) => {
    dragging = true;
    el.stage.setPointerCapture?.(ev.pointerId);
    el.stage.focus();
    fromPointer(ev);
  });
  el.stage.addEventListener('pointermove', (ev) => { if (dragging) fromPointer(ev); });
  const stop = () => { dragging = false; };
  el.stage.addEventListener('pointerup', stop);
  el.stage.addEventListener('pointercancel', stop);
  el.stage.addEventListener('keydown', (ev) => {
    const step = ev.shiftKey ? 10 : 1;
    const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step], PageUp: [0, 10], PageDown: [0, -10], Home: [-100, 0], End: [100, 0] };
    const m = moves[ev.key];
    if (!m) return;
    ev.preventDefault();
    picker.nudge(m[0], m[1]);
    render();
  });

  el.hue.addEventListener('input', () => { picker.setHue(Number(el.hue.value)); render(); });
  el.alpha.addEventListener('input', () => { picker.setAlpha(Number(el.alpha.value) / 100); render(); });

  [['hex', el.hex], ['rgb', el.rgb], ['hsl', el.hsl]].forEach(([name, field]) => {
    field.addEventListener('input', () => {
      if (picker.setFromText(field.value)) render(name);
      else field.setAttribute('aria-invalid', 'true');
    });
    field.addEventListener('blur', () => render());
  });

  root.querySelectorAll('[data-copy]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const text = { hex: picker.hexText(), rgb: picker.rgbText(), hsl: picker.hslText() }[btn.dataset.copy];
      const ok = await copyText(text);
      el.live.textContent = ok ? `${text} copied` : `Copy blocked. Select the ${btn.dataset.copy} value and copy it by hand.`;
    });
  });

  el.save.addEventListener('click', () => {
    const before = picker.swatches.length;
    const id = picker.addSwatch(`Swatch ${before + 1}`, picker.hex);
    el.live.textContent = id === null ? 'The strip is full. Remove a swatch first.' : picker.swatches.length === before ? 'That colour is already saved.' : `${picker.hex.toUpperCase()} saved.`;
    render();
  });

  el.exportBtn.addEventListener('click', async () => {
    el.out.value = picker.exportCssVars();
    const ok = await copyText(el.out.value);
    el.live.textContent = ok ? 'CSS variables copied.' : 'Copy blocked. The variables are selected in the box, press Ctrl+C.';
    if (!ok) el.out.select();
  });

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  }

  render();
  return picker;
}

if (typeof document !== 'undefined') initColorPicker(document);

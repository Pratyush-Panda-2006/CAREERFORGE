/* supply-chain-logistics colour picker: engine (pure, testable) + page controller */

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const toNum = (v, fallback = 0) => {
  const n = typeof v === 'string' && v.trim() === '' ? NaN : Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const hex2 = (n) => clamp(Math.round(toNum(n)), 0, 255).toString(16).padStart(2, '0');

export const PRESETS = [
  {
    "name": "on-route",
    "label": "On route",
    "hex": "#14b8a6",
    "note": "Vessel or flight is on schedule"
  },
  {
    "name": "port-hold",
    "label": "Port hold",
    "hex": "#f59e0b",
    "note": "Berth congestion, delay expected"
  },
  {
    "name": "customs-flag",
    "label": "Customs flag",
    "hex": "#ef4444",
    "note": "Held for documentation review"
  },
  {
    "name": "cold-chain",
    "label": "Cold chain",
    "hex": "#38bdf8",
    "note": "Reefer container, temperature controlled"
  },
  {
    "name": "air-freight",
    "label": "Air freight",
    "hex": "#a78bfa",
    "note": "Priority air corridor"
  },
  {
    "name": "bonded",
    "label": "Bonded store",
    "hex": "#94a3b8",
    "note": "In bonded warehouse"
  }
];
export const DEFAULT_HEX = '#14b8a6';
export const MAX_SAVED = 8;

export class SupplyChainLogisticsColorPicker {
  constructor(options = {}) {
    this.prefix = options.prefix || 'freight';
    this.storageKey = options.storageKey || 'supply-chain-logistics:color-picker:v1';
    this.storage = options.storage || null;
    this.h = 0;
    this.s = 0;
    this.l = 0;
    this.a = 1;
    this.saved = [];
    this.setHex(options.hex || DEFAULT_HEX);
    if (this.storage) this.load();
  }

  /* ---- conversions (static helpers, also reachable on the instance) ---- */
  static hslToRgb(h, s, l) {
    const hue = ((toNum(h) % 360) + 360) % 360;
    const sat = clamp(toNum(s), 0, 100) / 100;
    const lig = clamp(toNum(l), 0, 100) / 100;
    const c = (1 - Math.abs(2 * lig - 1)) * sat;
    const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
    const m = lig - c / 2;
    let rgb;
    if (hue < 60) rgb = [c, x, 0];
    else if (hue < 120) rgb = [x, c, 0];
    else if (hue < 180) rgb = [0, c, x];
    else if (hue < 240) rgb = [0, x, c];
    else if (hue < 300) rgb = [x, 0, c];
    else rgb = [c, 0, x];
    return { r: Math.round((rgb[0] + m) * 255), g: Math.round((rgb[1] + m) * 255), b: Math.round((rgb[2] + m) * 255) };
  }

  static rgbToHsl(r, g, b) {
    const rn = clamp(toNum(r), 0, 255) / 255;
    const gn = clamp(toNum(g), 0, 255) / 255;
    const bn = clamp(toNum(b), 0, 255) / 255;
    const max = Math.max(rn, gn, bn);
    const min = Math.min(rn, gn, bn);
    const d = max - min;
    const l = (max + min) / 2;
    let h = 0;
    let s = 0;
    if (d !== 0) {
      s = d / (1 - Math.abs(2 * l - 1));
      if (max === rn) h = ((gn - bn) / d) % 6;
      else if (max === gn) h = (bn - rn) / d + 2;
      else h = (rn - gn) / d + 4;
      h = (h * 60 + 360) % 360;
    }
    return { h, s: s * 100, l: l * 100 };
  }

  static rgbToHex(r, g, b, a) {
    const alpha = a === undefined ? 1 : clamp(toNum(a, 1), 0, 1);
    return '#' + hex2(r) + hex2(g) + hex2(b) + (alpha < 1 ? hex2(alpha * 255) : '');
  }

  static hexToRgb(hex) {
    if (typeof hex !== 'string') return null;
    let h = hex.trim().replace(/^#/, '');
    if (/^[0-9a-f]{3}$/i.test(h)) h = h.split('').map((c) => c + c).join('');
    if (!/^[0-9a-f]{6}$/i.test(h)) return null;
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) };
  }

  static luminance(hex) {
    const rgb = SupplyChainLogisticsColorPicker.hexToRgb(hex);
    if (!rgb) return 0;
    const lin = (v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * lin(rgb.r) + 0.7152 * lin(rgb.g) + 0.0722 * lin(rgb.b);
  }

  static contrastRatio(hexA, hexB) {
    const a = SupplyChainLogisticsColorPicker.luminance(hexA);
    const b = SupplyChainLogisticsColorPicker.luminance(hexB);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  }

  hslToRgb(h, s, l) { return SupplyChainLogisticsColorPicker.hslToRgb(h, s, l); }
  rgbToHsl(r, g, b) { return SupplyChainLogisticsColorPicker.rgbToHsl(r, g, b); }
  rgbToHex(r, g, b, a) { return SupplyChainLogisticsColorPicker.rgbToHex(r, g, b, a); }
  hexToRgb(hex) { return SupplyChainLogisticsColorPicker.hexToRgb(hex); }

  /* ---- state ---- */
  get rgb() { return this.hslToRgb(this.h, this.s, this.l); }
  get hex() { const c = this.rgb; return this.rgbToHex(c.r, c.g, c.b); }
  get hexWithAlpha() { const c = this.rgb; return this.rgbToHex(c.r, c.g, c.b, this.a); }
  get rgbString() {
    const c = this.rgb;
    return this.a < 1 ? `rgba(${c.r}, ${c.g}, ${c.b}, ${+this.a.toFixed(2)})` : `rgb(${c.r}, ${c.g}, ${c.b})`;
  }
  get hslString() {
    const h = Math.round(this.h);
    const s = Math.round(this.s);
    const l = Math.round(this.l);
    return this.a < 1 ? `hsla(${h}, ${s}%, ${l}%, ${+this.a.toFixed(2)})` : `hsl(${h}, ${s}%, ${l}%)`;
  }

  setHsl(h, s, l) {
    this.h = ((toNum(h, this.h) % 360) + 360) % 360;
    this.s = clamp(toNum(s, this.s), 0, 100);
    this.l = clamp(toNum(l, this.l), 0, 100);
    return this.hex;
  }

  setRgb(r, g, b) {
    const hsl = this.rgbToHsl(r, g, b);
    // a grey has no hue of its own: keep the current hue so the slider does not jump
    const keepHue = hsl.s === 0 || hsl.l === 0 || hsl.l === 100;
    this.h = keepHue ? this.h : hsl.h;
    this.s = hsl.s;
    this.l = hsl.l;
    return this.hex;
  }

  setHex(hex) {
    const rgb = this.hexToRgb(hex);
    if (!rgb) return false;
    this.setRgb(rgb.r, rgb.g, rgb.b);
    return true;
  }

  setAlpha(a) {
    this.a = clamp(toNum(a, this.a), 0, 1);
    return this.a;
  }

  /* ---- saved swatches ---- */
  static slug(name) {
    return String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  }

  saveSwatch(name) {
    const hex = this.hexWithAlpha;
    if (this.saved.some((s) => s.hex === hex)) return { ok: false, reason: 'duplicate' };
    if (this.saved.length >= MAX_SAVED) return { ok: false, reason: 'full' };
    let slug = SupplyChainLogisticsColorPicker.slug(name) || 'custom';
    const base = slug;
    let n = 2;
    while (this.saved.some((s) => s.name === slug)) slug = `${base}-${n++}`;
    this.saved.push({ name: slug, hex });
    this.persist();
    return { ok: true, name: slug, hex };
  }

  removeSwatch(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.saved.length) return false;
    this.saved.splice(index, 1);
    this.persist();
    return true;
  }

  loadSwatch(index) {
    const s = this.saved[index];
    if (!s) return false;
    const base = s.hex.slice(0, 7);
    this.setHex(base);
    this.a = s.hex.length === 9 ? parseInt(s.hex.slice(7), 16) / 255 : 1;
    return true;
  }

  exportCssVars() {
    const list = this.saved.length ? this.saved : [{ name: 'current', hex: this.hexWithAlpha }];
    const lines = list.map((s) => `  --${this.prefix}-${s.name}: ${s.hex};`);
    return `:root {\n${lines.join('\n')}\n}`;
  }

  persist() {
    if (!this.storage) return;
    try { this.storage.setItem(this.storageKey, JSON.stringify(this.saved)); } catch (e) { /* storage unavailable */ }
  }

  load() {
    try {
      const raw = JSON.parse(this.storage.getItem(this.storageKey) || '[]');
      if (!Array.isArray(raw)) return;
      this.saved = raw
        .filter((s) => s && typeof s.name === 'string' && /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(s.hex))
        .slice(0, MAX_SAVED)
        .map((s) => ({ name: SupplyChainLogisticsColorPicker.slug(s.name) || 'custom', hex: s.hex.toLowerCase() }));
    } catch (e) {
      this.saved = [];
    }
  }
}

/* ---------------------------------------------------------------- page ---- */
function mount() {
  const $ = (id) => document.getElementById(id);
  let storage = null;
  try { storage = window.localStorage; } catch (e) { storage = null; }
  const picker = new SupplyChainLogisticsColorPicker({ storage });

  const canvas = $('cp-plane');
  const ctx = canvas.getContext('2d');
  const hue = $('cp-hue');
  const alpha = $('cp-alpha');
  const status = $('cp-status');
  const fields = {
    hex: $('cp-hex'), r: $('cp-r'), g: $('cp-g'), b: $('cp-b'), h: $('cp-h'), s: $('cp-s'), l: $('cp-l'),
  };
  const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let lastPlaneHue = -1;
  let draggingPlane = false;
  let statusTimer = 0;

  function say(msg) {
    status.textContent = msg;
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => { status.textContent = ''; }, 4000);
  }

  function drawPlane() {
    const w = canvas.width;
    const h = canvas.height;
    const img = ctx.createImageData(w, h);
    for (let y = 0; y < h; y++) {
      const light = 100 - (y / (h - 1)) * 100;
      for (let x = 0; x < w; x++) {
        const c = SupplyChainLogisticsColorPicker.hslToRgb(picker.h, (x / (w - 1)) * 100, light);
        const i = (y * w + x) * 4;
        img.data[i] = c.r; img.data[i + 1] = c.g; img.data[i + 2] = c.b; img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    lastPlaneHue = picker.h;
  }

  function render(skip) {
    if (Math.abs(picker.h - lastPlaneHue) > 0.01) drawPlane();
    const hex = picker.hex;
    const c = picker.rgb;
    const ink = SupplyChainLogisticsColorPicker.contrastRatio(hex, '#0b0f14') >= SupplyChainLogisticsColorPicker.contrastRatio(hex, '#ffffff') ? '#0b0f14' : '#ffffff';
    const root = document.documentElement.style;
    root.setProperty('--cp-color', picker.rgbString);
    root.setProperty('--cp-solid', hex);
    root.setProperty('--cp-ink', ink);
    root.setProperty('--cp-hue', String(Math.round(picker.h)));
    $('cp-cursor').style.left = picker.s + '%';
    $('cp-cursor').style.top = (100 - picker.l) + '%';
    canvas.setAttribute('aria-valuetext', `Saturation ${Math.round(picker.s)} percent, lightness ${Math.round(picker.l)} percent`);
    hue.value = String(Math.round(picker.h));
    alpha.value = String(Math.round(picker.a * 100));
    $('cp-alpha-out').textContent = Math.round(picker.a * 100) + '%';
    $('cp-hue-out').textContent = Math.round(picker.h) + '\u00b0';
    const vals = { hex, r: c.r, g: c.g, b: c.b, h: Math.round(picker.h), s: Math.round(picker.s), l: Math.round(picker.l) };
    Object.keys(fields).forEach((k) => {
      if (k !== skip) { fields[k].value = vals[k]; fields[k].removeAttribute('aria-invalid'); }
    });
    $('cp-pill-hex').textContent = picker.a < 1 ? picker.hexWithAlpha : hex;
    $('cp-pill-rgb').textContent = picker.rgbString;
    $('cp-pill-hsl').textContent = picker.hslString;
    const ratioDark = SupplyChainLogisticsColorPicker.contrastRatio(hex, '#0b0f14');
    const ratioLight = SupplyChainLogisticsColorPicker.contrastRatio(hex, '#ffffff');
    $('cp-contrast').textContent = `Contrast: ${ratioLight.toFixed(2)}:1 on white, ${ratioDark.toFixed(2)}:1 on ${'the dispatch board'} ${ratioDark >= 4.5 || ratioLight >= 4.5 ? '(AA text passes)' : '(below AA for body text)'}`;
    document.querySelectorAll('.cp-preset').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.hex === hex)));
    renderSaved();
    $('cp-export').value = picker.exportCssVars();
  }

  function renderSaved() {
    const strip = $('cp-saved');
    strip.textContent = '';
    if (!picker.saved.length) {
      const p = document.createElement('p');
      p.className = 'cp-empty';
      p.textContent = 'No saved swatches yet. Use "Save swatch" to keep a colour.';
      strip.appendChild(p);
    }
    picker.saved.forEach((s, i) => {
      const item = document.createElement('div');
      item.className = 'cp-saved-item';
      const pick = document.createElement('button');
      pick.type = 'button';
      pick.className = 'cp-chip';
      pick.style.setProperty('--chip', s.hex);
      pick.setAttribute('aria-label', `Load ${s.name} ${s.hex}`);
      pick.addEventListener('click', () => { picker.loadSwatch(i); render(); say(`Loaded ${s.name}`); });
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'cp-del';
      del.textContent = '\u00d7';
      del.setAttribute('aria-label', `Remove ${s.name}`);
      del.addEventListener('click', () => { picker.removeSwatch(i); render(); say(`Removed ${s.name}`); });
      const label = document.createElement('span');
      label.className = 'cp-chip-name';
      label.textContent = s.name;
      item.append(pick, del, label);
      strip.appendChild(item);
    });
    $('cp-count').textContent = `${picker.saved.length}/${MAX_SAVED}`;
  }

  /* plane: pointer + keyboard */
  function fromPointer(e) {
    const r = canvas.getBoundingClientRect();
    const x = clamp((e.clientX - r.left) / r.width, 0, 1);
    const y = clamp((e.clientY - r.top) / r.height, 0, 1);
    picker.setHsl(picker.h, x * 100, 100 - y * 100);
    render();
  }
  canvas.addEventListener('pointerdown', (e) => {
    draggingPlane = true;
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* synthetic pointer */ }
    canvas.focus();
    fromPointer(e);
  });
  canvas.addEventListener('pointermove', (e) => { if (draggingPlane) fromPointer(e); });
  const stopDrag = () => { draggingPlane = false; };
  canvas.addEventListener('pointerup', stopDrag);
  canvas.addEventListener('pointercancel', stopDrag);
  canvas.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 10 : 1;
    let { s, l } = picker;
    if (e.key === 'ArrowRight') s += step;
    else if (e.key === 'ArrowLeft') s -= step;
    else if (e.key === 'ArrowUp') l += step;
    else if (e.key === 'ArrowDown') l -= step;
    else if (e.key === 'Home') s = 0;
    else if (e.key === 'End') s = 100;
    else if (e.key === 'PageUp') l += 10;
    else if (e.key === 'PageDown') l -= 10;
    else return;
    e.preventDefault();
    picker.setHsl(picker.h, s, l);
    render();
  });

  hue.addEventListener('input', () => { picker.setHsl(hue.value, picker.s, picker.l); render(); });
  alpha.addEventListener('input', () => { picker.setAlpha(alpha.value / 100); render(); });

  /* text fields */
  function bindRgb(skip) {
    const r = fields.r.value; const g = fields.g.value; const b = fields.b.value;
    if ([r, g, b].some((v) => v.trim() === '' || !Number.isFinite(Number(v)))) { markBad(['r', 'g', 'b']); return; }
    picker.setRgb(r, g, b);
    render(skip);
  }
  function markBad(keys) { keys.forEach((k) => fields[k].setAttribute('aria-invalid', 'true')); }
  fields.hex.addEventListener('input', () => {
    if (picker.setHex(fields.hex.value)) render('hex'); else markBad(['hex']);
  });
  fields.hex.addEventListener('blur', () => render());
  ['r', 'g', 'b'].forEach((k) => fields[k].addEventListener('input', () => {
    if (fields[k].value.trim() === '') { markBad([k]); return; }
    bindRgb(k);
  }));
  ['h', 's', 'l'].forEach((k) => fields[k].addEventListener('input', () => {
    if (fields[k].value.trim() === '' || !Number.isFinite(Number(fields[k].value))) { markBad([k]); return; }
    picker.setHsl(fields.h.value, fields.s.value, fields.l.value);
    render(k);
  }));
  ['r', 'g', 'b', 'h', 's', 'l'].forEach((k) => fields[k].addEventListener('blur', () => render()));

  /* copy pills */
  async function copy(text, what) {
    try {
      await navigator.clipboard.writeText(text);
      say(`Copied ${what}: ${text}`);
    } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
      ta.remove();
      say(ok ? `Copied ${what}: ${text}` : `Copy blocked by the browser. Select the ${what} text manually.`);
    }
  }
  $('cp-pill-hex').addEventListener('click', () => copy($('cp-pill-hex').textContent, 'hex'));
  $('cp-pill-rgb').addEventListener('click', () => copy($('cp-pill-rgb').textContent, 'rgb'));
  $('cp-pill-hsl').addEventListener('click', () => copy($('cp-pill-hsl').textContent, 'hsl'));

  /* presets */
  const presetBox = $('cp-presets');
  PRESETS.forEach((p) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cp-preset';
    b.dataset.hex = p.hex;
    b.dataset.name = p.name;
    b.setAttribute('aria-pressed', 'false');
    b.title = p.note;
    const dot = document.createElement('span');
    dot.className = 'cp-dot';
    dot.style.background = p.hex;
    const txt = document.createElement('span');
    txt.textContent = p.label;
    b.append(dot, txt);
    b.addEventListener('click', () => { picker.setHex(p.hex); picker.setAlpha(1); render(); say(`${p.label}: ${p.note}`); });
    presetBox.appendChild(b);
  });

  /* saved + export */
  $('cp-save').addEventListener('click', () => {
    const active = document.querySelector('.cp-preset[aria-pressed="true"]');
    const res = picker.saveSwatch(active ? active.dataset.name : 'custom');
    if (res.ok) say(`Saved ${res.name} ${res.hex}`);
    else say(res.reason === 'full' ? `Swatch strip is full (${MAX_SAVED}). Remove one first.` : 'That colour is already saved.');
    render();
  });
  $('cp-clear').addEventListener('click', () => { picker.saved = []; picker.persist(); render(); say('Cleared saved swatches'); });
  $('cp-copy-css').addEventListener('click', () => copy(picker.exportCssVars(), 'CSS variables'));

  if (reduceMotion) document.documentElement.classList.add('cp-reduce');
  drawPlane();
  render();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
}

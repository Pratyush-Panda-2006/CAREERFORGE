// Podcast Audio Stream: Episode Artwork Colour Picker.
// Pure colour maths and palette state live in the exported class so they can be tested without a DOM.

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const num = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);
const hex2 = (n) => n.toString(16).padStart(2, '0').toUpperCase();

export class PodcastAudioStreamColorPicker {
  constructor(options = {}) {
    this.prefix = options.prefix || "pod";
    this.maxSwatches = options.maxSwatches || 12;
    this.nameBank = options.names || ["chapter-chip","guest-tag","trailer-glow","sponsor-bar","transcript-ink","queue-hover"];
    this.hsl = { h: 0, s: 0, l: 0 };
    this.rgb = { r: 0, g: 0, b: 0 };
    const start = options.start || {"h":330,"s":82,"l":60};
    this.setHsl(start.h, start.s, start.l);
    this.alpha = 1;
    this.swatches = [];
    const seeds = options.seeds === undefined ? [["studio-pink","#EC4899"],["midnight-mic","#09090B"],["waveform-violet","#A855F7"],["headphone-silver","#E4E4E7"],["on-air-red","#EF4444"]] : options.seeds;
    seeds.forEach(([name, hex]) => this.saveSwatch(hex, name));
  }

  /** h in degrees (wraps), s and l in percent (clamped). Returns integer {r, g, b}. */
  hslToRgb(h, s, l) {
    const hue = ((num(h) % 360) + 360) % 360;
    const sat = clamp(num(s), 0, 100) / 100;
    const lig = clamp(num(l), 0, 100) / 100;
    const k = (n) => (n + hue / 30) % 12;
    const a = sat * Math.min(lig, 1 - lig);
    const f = (n) => lig - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    return { r: Math.round(f(0) * 255), g: Math.round(f(8) * 255), b: Math.round(f(4) * 255) };
  }

  /** Inverse of hslToRgb, rounded to whole degrees and percents. */
  rgbToHsl(r, g, b) {
    const R = clamp(num(r), 0, 255) / 255;
    const G = clamp(num(g), 0, 255) / 255;
    const B = clamp(num(b), 0, 255) / 255;
    const max = Math.max(R, G, B);
    const min = Math.min(R, G, B);
    const d = max - min;
    const l = (max + min) / 2;
    let h = 0;
    let s = 0;
    if (d !== 0) {
      s = d / (1 - Math.abs(2 * l - 1));
      if (max === R) h = ((G - B) / d) % 6;
      else if (max === G) h = (B - R) / d + 2;
      else h = (R - G) / d + 4;
      h = (h * 60 + 360) % 360;
    }
    return { h: Math.round(h) % 360, s: Math.round(s * 100), l: Math.round(l * 100) };
  }

  /** Channels are rounded and clamped to 0-255. Returns "#RRGGBB". */
  rgbToHex(r, g, b) {
    const ch = (v) => clamp(Math.round(num(v)), 0, 255);
    return '#' + hex2(ch(r)) + hex2(ch(g)) + hex2(ch(b));
  }

  /** Accepts #RGB or #RRGGBB (the # is optional). Returns {r, g, b} or null when invalid. */
  hexToRgb(hex) {
    let clean = String(hex === undefined || hex === null ? '' : hex).trim().replace(/^#/, '');
    if (/^[0-9a-fA-F]{3}$/.test(clean)) clean = clean.split('').map((x) => x + x).join('');
    if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
    return { r: parseInt(clean.slice(0, 2), 16), g: parseInt(clean.slice(2, 4), 16), b: parseInt(clean.slice(4, 6), 16) };
  }

  getRgb() { return { ...this.rgb }; }
  getHex() { const c = this.getRgb(); return this.rgbToHex(c.r, c.g, c.b); }

  setHsl(h, s, l) {
    this.hsl = { h: ((Math.round(num(h)) % 360) + 360) % 360, s: clamp(Math.round(num(s)), 0, 100), l: clamp(Math.round(num(l)), 0, 100) };
    this.rgb = this.hslToRgb(this.hsl.h, this.hsl.s, this.hsl.l);
    return this.hsl;
  }

  setRgb(r, g, b) {
    const c = { r: clamp(Math.round(num(r)), 0, 255), g: clamp(Math.round(num(g)), 0, 255), b: clamp(Math.round(num(b)), 0, 255) };
    const next = this.rgbToHsl(c.r, c.g, c.b);
    // Greys have no hue of their own: keep the one the user had so the slider does not jump.
    if (next.s === 0) next.h = this.hsl.h;
    this.hsl = next;
    this.rgb = c; // keep the exact channels so a hex round trip never drifts
    return this.hsl;
  }

  /** Returns true when the text was a valid hex colour and the picker moved. */
  setHex(hex) {
    const c = this.hexToRgb(hex);
    if (!c) return false;
    this.setRgb(c.r, c.g, c.b);
    return true;
  }

  setAlpha(percent) { this.alpha = clamp(Math.round(num(percent)), 0, 100) / 100; return this.alpha; }

  rgbString() {
    const c = this.getRgb();
    return this.alpha < 1 ? `rgba(${c.r}, ${c.g}, ${c.b}, ${this.alpha})` : `rgb(${c.r}, ${c.g}, ${c.b})`;
  }

  hslString() {
    const { h, s, l } = this.hsl;
    return this.alpha < 1 ? `hsla(${h}, ${s}%, ${l}%, ${this.alpha})` : `hsl(${h}, ${s}%, ${l}%)`;
  }

  /** Black or white, whichever reads better on top of the given hex colour. */
  readableOn(hex) {
    const c = this.hexToRgb(hex) || { r: 0, g: 0, b: 0 };
    const lin = (v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); };
    const lum = 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
    return lum > 0.179 ? '#000000' : '#FFFFFF';
  }

  slug(text) {
    const s = String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    return s || 'swatch';
  }

  uniqueName(base) {
    const root = this.slug(base);
    let name = root;
    let i = 2;
    while (this.swatches.some((sw) => sw.name === name)) name = root + '-' + i++;
    return name;
  }

  /** Saves a colour (current one by default). Returns the swatch, or null when invalid, duplicate or the strip is full. */
  saveSwatch(hex = this.getHex(), name) {
    const c = this.hexToRgb(hex);
    if (!c) return null;
    const value = this.rgbToHex(c.r, c.g, c.b);
    if (this.swatches.length >= this.maxSwatches) return null;
    if (this.swatches.some((sw) => sw.hex === value)) return null;
    const base = name || this.nameBank[this.swatches.length % this.nameBank.length];
    const swatch = { name: this.uniqueName(base), hex: value };
    this.swatches.push(swatch);
    return swatch;
  }

  removeSwatch(hex) {
    const c = this.hexToRgb(hex);
    if (!c) return false;
    const value = this.rgbToHex(c.r, c.g, c.b);
    const before = this.swatches.length;
    this.swatches = this.swatches.filter((sw) => sw.hex !== value);
    return this.swatches.length < before;
  }

  /** Palette as a :root block of CSS custom properties, in saved order. */
  exportCssVars() {
    const lines = this.swatches.map((sw) => `  --${this.prefix}-${sw.name}: ${sw.hex};`);
    return [':root {', ...lines, '}'].join('\n');
  }
}

/* ---------- Browser wiring (skipped when imported by the tests) ---------- */
function mount(doc) {
  const $ = (id) => doc.getElementById(id);
  const picker = new PodcastAudioStreamColorPicker();
  const canvas = $('cp-canvas');
  const ctx = canvas.getContext('2d');
  const thumb = $('cp-thumb');
  const area = canvas.parentElement;
  const hint = $('cp-hint');
  const status = $('cp-status');
  const inputs = { hex: $('cp-hex'), r: $('cp-r'), g: $('cp-g'), b: $('cp-b'), h: $('cp-h'), s: $('cp-s'), l: $('cp-l') };
  let drawnHue = -1;

  const say = (text) => { status.textContent = text; };

  function drawArea() {
    if (drawnHue === picker.hsl.h) return;
    drawnHue = picker.hsl.h;
    const { width, height } = canvas;
    const img = ctx.createImageData(width, height);
    for (let y = 0; y < height; y++) {
      const l = 100 - (y / (height - 1)) * 100;
      for (let x = 0; x < width; x++) {
        const c = picker.hslToRgb(drawnHue, (x / (width - 1)) * 100, l);
        const i = (y * width + x) * 4;
        img.data[i] = c.r; img.data[i + 1] = c.g; img.data[i + 2] = c.b; img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  function renderSwatches() {
    const list = $('cp-swatches');
    list.textContent = '';
    if (!picker.swatches.length) {
      const li = doc.createElement('li');
      li.className = 'cp-empty';
      li.textContent = 'No swatches saved yet.';
      list.appendChild(li);
    }
    picker.swatches.forEach((sw) => {
      const li = doc.createElement('li');
      li.className = 'cp-sw';
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'cp-sw-btn';
      btn.setAttribute('aria-label', 'Load ' + sw.name + ' ' + sw.hex);
      btn.setAttribute('aria-pressed', String(sw.hex === picker.getHex()));
      btn.addEventListener('click', () => { picker.setHex(sw.hex); render(); say('Loaded ' + sw.name + ' ' + sw.hex); });
      const chip = doc.createElement('i');
      chip.style.background = sw.hex;
      const label = doc.createElement('b');
      label.textContent = sw.name;
      const code = doc.createElement('span');
      code.textContent = sw.hex;
      btn.append(chip, label, code);
      const del = doc.createElement('button');
      del.type = 'button';
      del.className = 'cp-sw-del';
      del.setAttribute('aria-label', 'Remove ' + sw.name);
      del.textContent = '\u00d7';
      del.addEventListener('click', () => {
        picker.removeSwatch(sw.hex);
        render();
        say('Removed ' + sw.name);
      });
      li.append(btn, del);
      list.appendChild(li);
    });
    $('cp-count').textContent = '(' + picker.swatches.length + ' of ' + picker.maxSwatches + ')';
    $('cp-save').disabled = picker.swatches.length >= picker.maxSwatches;
  }

  function render(skip) {
    const rgb = picker.getRgb();
    const hex = picker.getHex();
    const { h, s, l } = picker.hsl;
    drawArea();
    thumb.style.left = s + '%';
    thumb.style.top = (100 - l) + '%';
    thumb.setAttribute('aria-valuenow', String(s));
    thumb.setAttribute('aria-valuetext', 'Saturation ' + s + ' percent, lightness ' + l + ' percent');
    $('cp-hue').value = String(h);
    $('cp-hue-out').textContent = String(h);
    $('cp-alpha').value = String(Math.round(picker.alpha * 100));
    $('cp-alpha-out').textContent = String(Math.round(picker.alpha * 100));
    const values = { hex, r: rgb.r, g: rgb.g, b: rgb.b, h, s, l };
    Object.keys(inputs).forEach((key) => {
      if (inputs[key] !== skip) { inputs[key].value = String(values[key]); inputs[key].removeAttribute('aria-invalid'); }
    });
    const css = picker.alpha < 1 ? 'rgba(' + rgb.r + ',' + rgb.g + ',' + rgb.b + ',' + picker.alpha + ')' : hex;
    doc.documentElement.style.setProperty('--picked', css);
    $('cp-pill-hex').textContent = hex;
    $('cp-pill-rgb').textContent = picker.rgbString();
    $('cp-pill-hsl').textContent = picker.hslString();
    $('cp-export').value = picker.exportCssVars();
    hint.textContent = '';
    renderSwatches();
  }

  function fromPointer(event) {
    const rect = area.getBoundingClientRect();
    const x = clamp((event.clientX - rect.left) / rect.width, 0, 1);
    const y = clamp((event.clientY - rect.top) / rect.height, 0, 1);
    picker.setHsl(picker.hsl.h, x * 100, 100 - y * 100);
    render();
  }
  area.addEventListener('pointerdown', (event) => {
    if (event.button !== undefined && event.button > 0) return;
    area.setPointerCapture(event.pointerId);
    area.dataset.drag = '1';
    thumb.focus({ preventScroll: true });
    fromPointer(event);
  });
  area.addEventListener('pointermove', (event) => { if (area.dataset.drag) fromPointer(event); });
  const stop = () => { delete area.dataset.drag; };
  area.addEventListener('pointerup', stop);
  area.addEventListener('pointercancel', stop);

  thumb.addEventListener('keydown', (event) => {
    const step = event.shiftKey ? 10 : 1;
    let { h, s, l } = picker.hsl;
    switch (event.key) {
      case 'ArrowLeft': s -= step; break;
      case 'ArrowRight': s += step; break;
      case 'ArrowUp': l += step; break;
      case 'ArrowDown': l -= step; break;
      case 'Home': s = 0; break;
      case 'End': s = 100; break;
      case 'PageUp': l += 10; break;
      case 'PageDown': l -= 10; break;
      default: return;
    }
    event.preventDefault();
    picker.setHsl(h, s, l);
    render();
  });

  $('cp-hue').addEventListener('input', (event) => { picker.setHsl(event.target.value, picker.hsl.s, picker.hsl.l); render(); });
  $('cp-alpha').addEventListener('input', (event) => { picker.setAlpha(event.target.value); render(); });

  inputs.hex.addEventListener('input', () => {
    if (picker.setHex(inputs.hex.value)) render(inputs.hex);
    else { inputs.hex.setAttribute('aria-invalid', 'true'); hint.textContent = 'Enter a hex colour such as #RRGGBB or #RGB.'; }
  });
  inputs.hex.addEventListener('blur', () => render());
  ['r', 'g', 'b'].forEach((key) => {
    inputs[key].addEventListener('input', () => {
      if (inputs[key].value === '') return;
      picker.setRgb(inputs.r.value, inputs.g.value, inputs.b.value);
      render(inputs[key]);
    });
    inputs[key].addEventListener('blur', () => render());
  });
  ['h', 's', 'l'].forEach((key) => {
    inputs[key].addEventListener('input', () => {
      if (inputs[key].value === '') return;
      picker.setHsl(inputs.h.value, inputs.s.value, inputs.l.value);
      render(inputs[key]);
    });
    inputs[key].addEventListener('blur', () => render());
  });

  async function copy(text, label) {
    try {
      await navigator.clipboard.writeText(text);
      say('Copied ' + label + '.');
    } catch (err) {
      const ta = $('cp-export');
      if (text === ta.value) { ta.focus(); ta.select(); }
      say('Clipboard is blocked here. Select the text and copy it with Ctrl+C.');
    }
  }
  doc.querySelectorAll('.cp-pill').forEach((pill) => {
    pill.addEventListener('click', () => {
      const kind = pill.dataset.copy;
      const text = kind === 'hex' ? picker.getHex() : kind === 'rgb' ? picker.rgbString() : picker.hslString();
      copy(text, text);
    });
  });
  $('cp-copy-export').addEventListener('click', () => copy(picker.exportCssVars(), 'the CSS variables'));

  $('cp-save').addEventListener('click', () => {
    const sw = picker.saveSwatch();
    if (sw) say('Saved ' + sw.name + ' ' + sw.hex);
    else if (picker.swatches.length >= picker.maxSwatches) say('The swatch strip is full. Remove one first.');
    else say(picker.getHex() + ' is already saved.');
    render();
  });

  render();
  return picker;
}

if (typeof document !== 'undefined' && document.getElementById('cp-root')) {
  mount(document);
}

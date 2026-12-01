// Lumière Bistro split view: a recipe editor docked next to a live prep sheet.
// CulinaryBistroSplitPane owns the ratio, orientation and hidden pane. It only touches
// the page through the container and handle it is given, so the logic runs in Node too.

export const STORAGE_KEY = 'lumiere-split-layout';
export const ORIENTATIONS = ['horizontal', 'vertical'];
export const SNAP_POINTS = [30, 50, 70];

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const round2 = (value) => Math.round(value * 100) / 100;

// Percentage of the container in front of the pointer. Side by side panes ("horizontal")
// only care about x, stacked panes only about y.
export function ratioFromPointer(clientX, clientY, rect, orientation = 'horizontal') {
  const sideBySide = orientation === 'horizontal';
  const size = sideBySide ? rect.width : rect.height;
  if (!(size > 0)) return 50;
  const offset = sideBySide ? clientX - rect.left : clientY - rect.top;
  return (offset / size) * 100;
}

// Moves a ratio onto the nearest snap point if it is within `threshold` percent of one.
export function snapRatio(value, points = SNAP_POINTS, threshold = 4) {
  let snapped = value;
  let closest = threshold;
  for (const point of points) {
    const distance = Math.abs(point - value);
    if (distance <= closest) {
      snapped = point;
      closest = distance;
    }
  }
  return snapped;
}

const UNIT_ALIASES = {
  g: 'g', gram: 'g', grams: 'g',
  kg: 'kg',
  ml: 'ml',
  l: 'l', litre: 'l', litres: 'l', liter: 'l', liters: 'l',
  tsp: 'tsp', tbsp: 'tbsp',
  pinch: 'pinch', pinches: 'pinch'
};

// Reads "1", "1.5", "1,5", "1/2" or "1 1/2" at the start of a line.
function parseQuantity(text) {
  // The plain fraction has to be tried first, or "1/2" would be read as 1.
  const match = /^(\d+)\/(\d+)|^(\d+(?:[.,]\d+)?)(?:\s+(\d+)\/(\d+))?/.exec(text);
  if (!match) return null;
  let value;
  if (match[1]) {
    value = Number(match[1]) / Number(match[2]);
  } else {
    value = Number(match[3].replace(',', '.'));
    if (match[4]) value += Number(match[4]) / Number(match[5]);
  }
  if (!Number.isFinite(value) || value <= 0) return null;
  return { value, rest: text.slice(match[0].length).trim() };
}

// One recipe line: "320 g carnaroli rice" -> { quantity: 320, unit: 'g', name: 'carnaroli rice' }.
// Lines without a leading amount ("Salt to taste") are kept as notes and never scaled.
export function parseIngredient(line) {
  const text = String(line ?? '').trim();
  if (!text) return null;
  const amount = parseQuantity(text);
  if (!amount) return { quantity: null, unit: '', name: text };
  const [word = '', ...others] = amount.rest.split(/\s+/);
  const unit = UNIT_ALIASES[word.toLowerCase()];
  if (unit && others.length) return { quantity: amount.value, unit, name: others.join(' ') };
  return { quantity: amount.value, unit: '', name: amount.rest || 'item' };
}

// Grams and millilitres move up to kg and l once they pass 1000.
export function formatAmount(quantity, unit) {
  if (unit === 'g' && Math.round(quantity) >= 1000) return formatAmount(quantity / 1000, 'kg');
  if (unit === 'ml' && Math.round(quantity) >= 1000) return formatAmount(quantity / 1000, 'l');
  let shown;
  if (unit === 'g' || unit === 'ml') shown = String(Math.round(quantity));
  else if (unit === 'kg' || unit === 'l') shown = String(round2(quantity));
  else shown = String(Math.round(quantity * 4) / 4);
  return unit ? `${shown} ${unit}` : shown;
}

// Scales every measured line from `baseServes` to `covers` and totals the weighed and
// liquid items so the cook knows how much to pull from the walk-in.
export function scaleRecipe(text, baseServes, covers) {
  const base = Number(baseServes);
  const target = Number(covers);
  if (!(base > 0) || !(target > 0)) return { factor: null, lines: [], notes: [], totalGrams: 0, totalMl: 0 };
  const factor = target / base;
  const lines = [];
  const notes = [];
  let totalGrams = 0;
  let totalMl = 0;
  for (const raw of String(text ?? '').split('\n')) {
    const item = parseIngredient(raw);
    if (!item) continue;
    if (item.quantity === null) {
      notes.push(item.name);
      continue;
    }
    const scaled = item.quantity * factor;
    if (item.unit === 'g') totalGrams += scaled;
    if (item.unit === 'kg') totalGrams += scaled * 1000;
    if (item.unit === 'ml') totalMl += scaled;
    if (item.unit === 'l') totalMl += scaled * 1000;
    lines.push({ name: item.name, amount: formatAmount(scaled, item.unit), unit: item.unit, quantity: round2(scaled) });
  }
  return { factor: round2(factor), lines, notes, totalGrams: Math.round(totalGrams), totalMl: Math.round(totalMl) };
}

function browserStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export class CulinaryBistroSplitPane {
  constructor(container = null, options = {}) {
    this.container = container;
    this.handle = null;
    this.min = options.min ?? 15;
    this.max = options.max ?? 85;
    this.step = options.step ?? 5;
    this.bigStep = options.bigStep ?? 15;
    this.snapPoints = options.snapPoints ?? SNAP_POINTS;
    this.snapThreshold = options.snapThreshold ?? 4;
    this.labels = options.labels ?? ['First pane', 'Second pane'];
    this.storage = options.storage === undefined ? browserStorage() : options.storage;
    this.storageKey = options.storageKey ?? STORAGE_KEY;
    this.onChange = options.onChange ?? null;
    this.ratio = clamp(Number(options.ratio) || 50, this.min, this.max);
    this.orientation = ORIENTATIONS.includes(options.orientation) ? options.orientation : 'horizontal';
    this.hidden = null;
    this.compact = false;
    this.dragging = false;
  }

  // Small screens always stack the panes, whatever orientation was picked.
  get layout() {
    return this.compact ? 'vertical' : this.orientation;
  }

  // What the first pane really gets on screen: 0 or 100 while a pane is hidden.
  get visibleRatio() {
    if (this.hidden === 'first') return 0;
    if (this.hidden === 'second') return 100;
    return this.ratio;
  }

  setRatio(percentage, { snap = false } = {}) {
    const value = Number(percentage);
    if (percentage === null || percentage === '' || !Number.isFinite(value)) return this.ratio;
    let next = clamp(value, this.min, this.max);
    if (snap) next = clamp(snapRatio(next, this.snapPoints, this.snapThreshold), this.min, this.max);
    this.ratio = round2(next);
    this.hidden = null;
    this.apply();
    return this.ratio;
  }

  // Hides one pane. Asking for the pane that is already hidden shows it again.
  togglePane(which) {
    if (which !== 'first' && which !== 'second') return this.hidden;
    this.hidden = this.hidden === which ? null : which;
    this.apply();
    return this.hidden;
  }

  toggleOrientation() {
    this.orientation = this.orientation === 'horizontal' ? 'vertical' : 'horizontal';
    this.apply();
    return this.orientation;
  }

  setCompact(compact) {
    this.compact = Boolean(compact);
    this.apply();
  }

  resetLayout() {
    this.ratio = 50;
    this.hidden = null;
    this.apply();
  }

  // Window splitter keys. Returns true when the key did something.
  handleKey(key, { shift = false } = {}) {
    const size = shift ? this.bigStep : this.step;
    if (key === 'ArrowLeft' || key === 'ArrowUp') this.setRatio(this.visibleRatio - size);
    else if (key === 'ArrowRight' || key === 'ArrowDown') this.setRatio(this.visibleRatio + size);
    else if (key === 'Home') this.setRatio(this.min);
    else if (key === 'End') this.setRatio(this.max);
    else if (key === 'Enter') this.togglePane(this.hidden ?? 'first');
    else return false;
    return true;
  }

  // Turns the gutter into a draggable, focusable separator.
  initDrag(handle) {
    this.handle = handle;
    handle.setAttribute('role', 'separator');
    handle.setAttribute('tabindex', '0');
    handle.setAttribute('aria-valuemin', '0');
    handle.setAttribute('aria-valuemax', '100');

    const stop = () => {
      if (!this.dragging) return;
      this.dragging = false;
      this.container?.classList.remove('is-dragging');
      this.saveLayoutState();
    };

    handle.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || !this.container) return;
      event.preventDefault();
      handle.setPointerCapture?.(event.pointerId);
      handle.focus?.();
      this.dragging = true;
      this.container.classList.add('is-dragging');
    });
    handle.addEventListener('pointermove', (event) => {
      if (!this.dragging) return;
      const rect = this.container.getBoundingClientRect();
      // Shift drags freely, otherwise the bar snaps to 30, 50 and 70.
      this.setRatio(ratioFromPointer(event.clientX, event.clientY, rect, this.layout), { snap: !event.shiftKey });
    });
    handle.addEventListener('pointerup', stop);
    handle.addEventListener('pointercancel', stop);
    handle.addEventListener('lostpointercapture', stop);
    handle.addEventListener('keydown', (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (!this.handleKey(event.key, { shift: event.shiftKey })) return;
      event.preventDefault();
      this.saveLayoutState();
    });
    handle.addEventListener('dblclick', () => {
      this.resetLayout();
      this.saveLayoutState();
    });
    this.apply();
    return this;
  }

  saveLayoutState() {
    if (!this.storage) return false;
    try {
      this.storage.setItem(this.storageKey, JSON.stringify({ ratio: this.ratio, orientation: this.orientation, hidden: this.hidden }));
      return true;
    } catch {
      return false;
    }
  }

  // Reads a saved layout back. Missing or broken values keep their defaults.
  loadLayoutState() {
    if (!this.storage) return false;
    let saved;
    try {
      saved = JSON.parse(this.storage.getItem(this.storageKey));
    } catch {
      return false;
    }
    if (!saved || typeof saved !== 'object') return false;
    if (Number.isFinite(saved.ratio)) this.ratio = round2(clamp(saved.ratio, this.min, this.max));
    if (ORIENTATIONS.includes(saved.orientation)) this.orientation = saved.orientation;
    this.hidden = saved.hidden === 'first' || saved.hidden === 'second' ? saved.hidden : null;
    this.apply();
    return true;
  }

  apply() {
    const shown = this.visibleRatio;
    if (this.container) {
      this.container.style.setProperty('--split-ratio', String(shown));
      this.container.dataset.orientation = this.layout;
      this.container.dataset.hidden = this.hidden ?? 'none';
      this.container.querySelectorAll('[data-pane]').forEach((pane) => {
        pane.inert = pane.dataset.pane === this.hidden;
      });
    }
    if (this.handle) {
      const first = Math.round(shown);
      this.handle.setAttribute('aria-valuenow', String(first));
      this.handle.setAttribute('aria-valuetext', `${this.labels[0]} ${first}%, ${this.labels[1]} ${100 - first}%`);
      // Panes side by side are split by an upright bar, so the separator is vertical.
      this.handle.setAttribute('aria-orientation', this.layout === 'horizontal' ? 'vertical' : 'horizontal');
    }
    this.onChange?.(this);
  }
}

function initSplitPage() {
  const $ = (id) => document.getElementById(id);
  const container = $('split');
  if (!container) return;
  const narrow = window.matchMedia('(max-width: 640px)');
  const announce = (text) => { $('status').textContent = text; };

  const syncControls = (split) => {
    const first = Math.round(split.visibleRatio);
    $('readout').textContent = `${first} / ${100 - first}`;
    $('orientation').setAttribute('aria-checked', String(split.layout === 'vertical'));
    $('orientation').disabled = split.compact;
    $('narrow-note').hidden = !split.compact;
    $('show-first').setAttribute('aria-pressed', String(split.hidden !== 'first'));
    $('show-second').setAttribute('aria-pressed', String(split.hidden !== 'second'));
  };

  const split = new CulinaryBistroSplitPane(container, { labels: ['Recipe', 'Prep sheet'], onChange: syncControls });
  split.loadLayoutState();
  split.setCompact(narrow.matches);
  split.initDrag($('gutter'));
  narrow.addEventListener('change', () => split.setCompact(narrow.matches));

  $('orientation').addEventListener('click', () => {
    split.toggleOrientation();
    split.saveLayoutState();
    announce(split.orientation === 'vertical' ? 'Panes stacked.' : 'Panes side by side.');
  });
  $('reset').addEventListener('click', () => {
    split.resetLayout();
    split.saveLayoutState();
    announce('Split reset to 50 / 50.');
  });
  [['show-first', 'first', 'Recipe'], ['show-second', 'second', 'Prep sheet']].forEach(([id, which, name]) => {
    $(id).addEventListener('click', () => {
      const hidden = split.togglePane(which);
      split.saveLayoutState();
      announce(hidden === which ? `${name} pane hidden.` : `${name} pane shown.`);
    });
  });

  const renderPrep = () => {
    const result = scaleRecipe($('recipe').value, $('base-serves').value, $('covers').value);
    const list = $('prep-list');
    if (result.factor === null) {
      $('factor').textContent = '--';
      list.replaceChildren();
      $('prep-empty').textContent = 'Enter how many the recipe serves and how many covers to prep, both above zero.';
      $('prep-empty').hidden = false;
      $('total-weight').textContent = '--';
      $('total-liquid').textContent = '--';
      $('notes').hidden = true;
      return;
    }
    $('factor').textContent = `x${result.factor}`;
    list.replaceChildren(...result.lines.map((line) => {
      const item = document.createElement('li');
      const amount = document.createElement('span');
      amount.className = 'amount';
      amount.textContent = line.amount;
      const name = document.createElement('span');
      name.textContent = line.name;
      item.append(amount, name);
      return item;
    }));
    $('prep-empty').textContent = 'No measured ingredients yet. Start a line with an amount, like 200 g butter.';
    $('prep-empty').hidden = result.lines.length > 0;
    $('total-weight').textContent = result.totalGrams ? formatAmount(result.totalGrams, 'g') : '0 g';
    $('total-liquid').textContent = result.totalMl ? formatAmount(result.totalMl, 'ml') : '0 ml';
    $('notes').hidden = result.notes.length === 0;
    $('notes-list').replaceChildren(...result.notes.map((note) => {
      const item = document.createElement('li');
      item.textContent = note;
      return item;
    }));
  };
  ['recipe', 'base-serves', 'covers'].forEach((id) => $(id).addEventListener('input', renderPrep));
  renderPrep();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initSplitPage);
  else initSplitPage();
}

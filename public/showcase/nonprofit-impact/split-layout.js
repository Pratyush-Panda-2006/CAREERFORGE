// TerraInitia dual-view dock: a planting log on one side and its impact summary on the other.
// NonprofitImpactSplitPane holds the ratio, orientation and collapsed pane. It only touches the
// page through the container and handle it is given, so the logic runs in Node tests too.

export const STORAGE_KEY = 'terrainitia-split-layout';
export const ORIENTATIONS = ['horizontal', 'vertical'];
export const SNAP_POINTS = [25, 100 / 3, 50, 200 / 3, 75];

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const round2 = (value) => Math.round(value * 100) / 100;

// Percentage of the container that sits before the pointer. "horizontal" means the panes are
// side by side, so the x position decides; when stacked the y position does.
export function pointerToRatio(point, rect, orientation = 'horizontal') {
  const sideBySide = orientation === 'horizontal';
  const length = sideBySide ? rect.width : rect.height;
  if (!(length > 0)) return 50;
  const offset = sideBySide ? point.x - rect.left : point.y - rect.top;
  return (offset / length) * 100;
}

// Pulls a value onto the nearest snap point when it is within `threshold` percent of it.
export function snapToPoint(value, points = SNAP_POINTS, threshold = 2.5) {
  let nearest = value;
  let best = threshold;
  for (const point of points) {
    const distance = Math.abs(point - value);
    if (distance <= best) {
      nearest = point;
      best = distance;
    }
  }
  return nearest;
}

// Reads "date, site, species, planted, surviving" lines. Blank lines and lines that start
// with # are skipped. Bad lines are reported by line number instead of being dropped silently.
export function parsePlantingLog(text) {
  const entries = [];
  const problems = [];
  String(text ?? '').split(/\r?\n/).forEach((raw, index) => {
    const line = index + 1;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#')) return;
    const parts = trimmed.split(',').map((part) => part.trim());
    if (parts.length !== 5) {
      problems.push({ line, message: `expected 5 values, found ${parts.length}` });
      return;
    }
    const [date, site, species, plantedText, aliveText] = parts;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) {
      problems.push({ line, message: 'date should look like 2026-03-14' });
      return;
    }
    if (!site || !species) {
      problems.push({ line, message: 'site and species cannot be empty' });
      return;
    }
    const planted = Number(plantedText);
    const alive = Number(aliveText);
    if (!/^\d+$/.test(plantedText) || !/^\d+$/.test(aliveText)) {
      problems.push({ line, message: 'planted and surviving must be whole numbers' });
      return;
    }
    if (alive > planted) {
      problems.push({ line, message: 'surviving cannot be more than planted' });
      return;
    }
    entries.push({ line, date, site, species, planted, alive });
  });
  return { entries, problems };
}

export function summarizePlantings(entries) {
  const bySpecies = new Map();
  const sites = new Set();
  let planted = 0;
  let alive = 0;
  for (const entry of entries) {
    planted += entry.planted;
    alive += entry.alive;
    sites.add(entry.site.toLowerCase());
    const key = entry.species.toLowerCase();
    const row = bySpecies.get(key) ?? { name: entry.species, planted: 0, alive: 0 };
    row.planted += entry.planted;
    row.alive += entry.alive;
    bySpecies.set(key, row);
  }
  const rate = (a, p) => (p ? Math.round((a / p) * 1000) / 10 : 0);
  const species = [...bySpecies.values()]
    .map((row) => ({ ...row, survival: rate(row.alive, row.planted) }))
    .sort((a, b) => b.planted - a.planted || a.name.localeCompare(b.name));
  return { planted, alive, survival: rate(alive, planted), sites: sites.size, species };
}

function browserStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export class NonprofitImpactSplitPane {
  constructor(container = null, options = {}) {
    this.container = container;
    this.handle = null;
    this.min = options.min ?? 20;
    this.max = options.max ?? 80;
    this.step = options.step ?? 5;
    this.largeStep = options.largeStep ?? 10;
    this.snapPoints = options.snapPoints ?? SNAP_POINTS;
    this.snapThreshold = options.snapThreshold ?? 2.5;
    this.names = options.names ?? ['First pane', 'Second pane'];
    this.storage = options.storage === undefined ? browserStorage() : options.storage;
    this.storageKey = options.storageKey ?? STORAGE_KEY;
    this.onUpdate = options.onUpdate ?? null;
    this.ratio = round2(clamp(Number(options.ratio ?? 50) || 50, this.min, this.max));
    this.orientation = ORIENTATIONS.includes(options.orientation) ? options.orientation : 'horizontal';
    this.collapsed = null;
    this.compact = false;
    this.drag = null;
  }

  // Narrow screens always stack the panes; the saved choice comes back on a wider window.
  get layout() {
    return this.compact ? 'vertical' : this.orientation;
  }

  // Share of the first pane as drawn, so a collapsed pane counts as 0 or 100.
  get visibleRatio() {
    if (this.collapsed === 'first') return 0;
    if (this.collapsed === 'second') return 100;
    return this.ratio;
  }

  get isDragging() {
    return this.drag !== null;
  }

  setRatio(percentage, { snap = false } = {}) {
    const value = Number(percentage);
    if (percentage === null || percentage === '' || !Number.isFinite(value)) return this.ratio;
    let next = clamp(value, this.min, this.max);
    if (snap) next = clamp(snapToPoint(next, this.snapPoints, this.snapThreshold), this.min, this.max);
    this.ratio = round2(next);
    this.collapsed = null;
    this.update();
    return this.ratio;
  }

  toggleOrientation() {
    this.orientation = this.orientation === 'horizontal' ? 'vertical' : 'horizontal';
    this.update();
    return this.orientation;
  }

  // Collapsing the pane that is already collapsed restores the previous split.
  togglePane(which) {
    if (which !== 'first' && which !== 'second') return this.collapsed;
    this.collapsed = this.collapsed === which ? null : which;
    this.update();
    return this.collapsed;
  }

  setCompact(compact) {
    this.compact = Boolean(compact);
    this.update();
  }

  reset() {
    this.ratio = 50;
    this.collapsed = null;
    this.update();
  }

  // Keys from the WAI-ARIA window splitter pattern. Returns true when the key was handled.
  handleKey(key, { shift = false } = {}) {
    const size = shift ? this.largeStep : this.step;
    switch (key) {
      case 'ArrowLeft':
      case 'ArrowUp':
        this.setRatio(this.visibleRatio - size);
        return true;
      case 'ArrowRight':
      case 'ArrowDown':
        this.setRatio(this.visibleRatio + size);
        return true;
      case 'Home':
        this.setRatio(this.min);
        return true;
      case 'End':
        this.setRatio(this.max);
        return true;
      case 'Enter':
        this.togglePane(this.collapsed ?? 'first');
        return true;
      case 'Escape':
        return this.cancelDrag();
      default:
        return false;
    }
  }

  startDrag() {
    this.drag = { ratio: this.ratio, collapsed: this.collapsed };
    this.container?.classList.add('is-dragging');
  }

  dragTo(point, rect, { free = false } = {}) {
    if (!this.drag) return this.ratio;
    return this.setRatio(pointerToRatio(point, rect, this.layout), { snap: !free });
  }

  endDrag() {
    if (!this.drag) return false;
    this.drag = null;
    this.container?.classList.remove('is-dragging');
    this.saveLayoutState();
    return true;
  }

  // Escape while dragging puts the divider back where the drag started.
  cancelDrag() {
    if (!this.drag) return false;
    const { ratio, collapsed } = this.drag;
    this.drag = null;
    this.container?.classList.remove('is-dragging');
    this.ratio = ratio;
    this.collapsed = collapsed;
    this.update();
    return true;
  }

  initDrag(handle) {
    this.handle = handle;
    handle.setAttribute('role', 'separator');
    handle.setAttribute('tabindex', '0');
    handle.setAttribute('aria-valuemin', '0');
    handle.setAttribute('aria-valuemax', '100');

    handle.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || !this.container) return;
      event.preventDefault();
      handle.setPointerCapture?.(event.pointerId);
      handle.focus?.();
      this.startDrag();
    });
    handle.addEventListener('pointermove', (event) => {
      if (!this.drag) return;
      this.dragTo({ x: event.clientX, y: event.clientY }, this.container.getBoundingClientRect(), { free: event.shiftKey });
    });
    const finish = () => this.endDrag();
    handle.addEventListener('pointerup', finish);
    handle.addEventListener('pointercancel', finish);
    handle.addEventListener('lostpointercapture', finish);
    handle.addEventListener('keydown', (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const dragging = this.isDragging;
      if (!this.handleKey(event.key, { shift: event.shiftKey })) return;
      event.preventDefault();
      if (!dragging) this.saveLayoutState();
    });
    handle.addEventListener('dblclick', () => {
      this.reset();
      this.saveLayoutState();
    });
    this.update();
    return this;
  }

  saveLayoutState() {
    if (!this.storage) return false;
    try {
      const state = { ratio: this.ratio, orientation: this.orientation, collapsed: this.collapsed };
      this.storage.setItem(this.storageKey, JSON.stringify(state));
      return true;
    } catch {
      return false;
    }
  }

  // Restores a saved layout. Values that are missing or out of range fall back safely.
  loadLayoutState() {
    if (!this.storage) return false;
    let state;
    try {
      state = JSON.parse(this.storage.getItem(this.storageKey));
    } catch {
      return false;
    }
    if (!state || typeof state !== 'object') return false;
    if (Number.isFinite(state.ratio)) this.ratio = round2(clamp(state.ratio, this.min, this.max));
    if (ORIENTATIONS.includes(state.orientation)) this.orientation = state.orientation;
    this.collapsed = state.collapsed === 'first' || state.collapsed === 'second' ? state.collapsed : null;
    this.update();
    return true;
  }

  update() {
    const shown = this.visibleRatio;
    if (this.container) {
      this.container.style.setProperty('--split-first', String(shown));
      this.container.dataset.layout = this.layout;
      this.container.dataset.collapsed = this.collapsed ?? 'none';
      this.container.querySelectorAll('[data-pane]').forEach((pane) => {
        pane.inert = pane.dataset.pane === this.collapsed;
      });
    }
    if (this.handle) {
      const first = Math.round(shown);
      this.handle.setAttribute('aria-valuenow', String(first));
      this.handle.setAttribute('aria-valuetext', `${this.names[0]} ${first}%, ${this.names[1]} ${100 - first}%`);
      // Side by side panes are split by an upright bar, so the separator is vertical.
      this.handle.setAttribute('aria-orientation', this.layout === 'horizontal' ? 'vertical' : 'horizontal');
    }
    this.onUpdate?.(this);
  }
}

function initSplitPage() {
  const $ = (id) => document.getElementById(id);
  if (!$('dock')) return;
  const narrow = window.matchMedia('(max-width: 640px)');
  const announce = (text) => { $('dock-status').textContent = text; };

  const syncControls = (split) => {
    const first = Math.round(split.visibleRatio);
    $('dock-readout').textContent = `${first} / ${100 - first}`;
    $('dock-orientation').setAttribute('aria-checked', String(split.layout === 'vertical'));
    $('dock-orientation').disabled = split.compact;
    $('dock-narrow').hidden = !split.compact;
    $('hide-log').setAttribute('aria-pressed', String(split.collapsed === 'first'));
    $('hide-summary').setAttribute('aria-pressed', String(split.collapsed === 'second'));
  };

  const split = new NonprofitImpactSplitPane($('dock'), { names: ['Planting log', 'Impact summary'], onUpdate: syncControls });
  split.loadLayoutState();
  split.setCompact(narrow.matches);
  split.initDrag($('dock-gutter'));
  narrow.addEventListener('change', () => split.setCompact(narrow.matches));

  $('dock-orientation').addEventListener('click', () => {
    split.toggleOrientation();
    split.saveLayoutState();
    announce(split.orientation === 'vertical' ? 'Panes stacked.' : 'Panes side by side.');
  });
  $('dock-reset').addEventListener('click', () => {
    split.reset();
    split.saveLayoutState();
    announce('Split reset to 50 / 50.');
  });
  [['hide-log', 'first', 'Planting log'], ['hide-summary', 'second', 'Impact summary']].forEach(([id, which, name]) => {
    $(id).addEventListener('click', () => {
      const collapsed = split.togglePane(which);
      split.saveLayoutState();
      announce(collapsed === which ? `${name} hidden.` : `${name} shown.`);
    });
  });

  const renderSummary = () => {
    const { entries, problems } = parsePlantingLog($('planting-log').value);
    const totals = summarizePlantings(entries);
    $('total-planted').textContent = totals.planted.toLocaleString('en-US');
    $('total-alive').textContent = totals.alive.toLocaleString('en-US');
    $('total-survival').textContent = entries.length ? `${totals.survival}%` : '--';
    $('total-sites').textContent = String(totals.sites);

    const list = $('species-list');
    list.replaceChildren(...totals.species.map((row) => {
      const item = document.createElement('li');
      const name = document.createElement('span');
      name.className = 'species-name';
      name.textContent = row.name;
      const bar = document.createElement('span');
      bar.className = 'species-bar';
      bar.setAttribute('aria-hidden', 'true');
      const fill = document.createElement('span');
      fill.className = 'species-fill';
      fill.style.width = `${row.survival}%`;
      bar.append(fill);
      const figure = document.createElement('span');
      figure.className = 'species-figure';
      figure.textContent = `${row.alive} of ${row.planted} alive (${row.survival}%)`;
      item.append(name, bar, figure);
      return item;
    }));
    $('species-empty').hidden = totals.species.length > 0;

    const issues = $('log-problems');
    issues.replaceChildren(...problems.map((problem) => {
      const item = document.createElement('li');
      item.textContent = `Line ${problem.line}: ${problem.message}.`;
      return item;
    }));
    $('log-problems-box').hidden = problems.length === 0;
  };
  $('planting-log').addEventListener('input', renderSummary);
  renderSummary();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initSplitPage);
  else initSplitPage();
}

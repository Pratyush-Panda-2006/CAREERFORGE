// Resizable dual-view dock for VitalityAI: a habit log on one side and a live weekly overview on the other.
// HealthVitalitySplitPane keeps the ratio, orientation and collapsed pane, and only touches the page
// when it is handed a container, so the same class runs in Node tests.

export const STORAGE_KEY = 'vitality-ai-split-layout';
export const ORIENTATIONS = ['horizontal', 'vertical'];
export const SNAP_POINTS = [25, 100 / 3, 50, 200 / 3, 75];

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const round2 = (value) => Math.round(value * 100) / 100;
const round1 = (value) => Math.round(value * 10) / 10;

// Percent of the container (0 to 100) that sits before the pointer. "horizontal" means the
// panes are side by side, so only the x position counts; stacked panes use y.
export function ratioFromPointer(clientX, clientY, rect, orientation = 'horizontal') {
  const sideBySide = orientation === 'horizontal';
  const size = sideBySide ? rect.width : rect.height;
  if (!(size > 0)) return 50;
  return ((sideBySide ? clientX - rect.left : clientY - rect.top) / size) * 100;
}

// Moves a value onto the nearest snap point when it is within `threshold` percent of one.
export function snapRatio(value, points = SNAP_POINTS, threshold = 3) {
  let nearest = value;
  let distance = threshold;
  for (const point of points) {
    const gap = Math.abs(point - value);
    if (gap <= distance) {
      nearest = point;
      distance = gap;
    }
  }
  return nearest;
}

export const METRICS = {
  sleep: { label: 'Sleep', unit: 'h' },
  steps: { label: 'Steps', unit: '' },
  water: { label: 'Water', unit: 'glasses' }
};

// Reads lines like "Mon: sleep 7.5, steps 8200, water 6". Lines starting with # are comments.
// Only the numbers the person typed are summed up; nothing is judged or compared to a target.
export function parseHabitLog(text) {
  const days = [];
  const skipped = [];
  String(text ?? '').split(/\r?\n/).forEach((raw, index) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    const match = line.match(/^([^:]{1,24}):(.*)$/);
    const values = {};
    if (match) {
      for (const [, name, value] of match[2].matchAll(/\b(sleep|steps|water)\s*[=:]?\s*(\d+(?:\.\d+)?)/gi)) {
        values[name.toLowerCase()] = Number(value);
      }
    }
    if (!match || Object.keys(values).length === 0) {
      skipped.push(index + 1);
      return;
    }
    days.push({ label: match[1].trim(), values });
  });

  const metrics = {};
  for (const key of Object.keys(METRICS)) {
    const list = days.map((day) => day.values[key]).filter((value) => Number.isFinite(value));
    const total = list.reduce((sum, value) => sum + value, 0);
    metrics[key] = {
      count: list.length,
      total: round1(total),
      average: list.length ? round1(total / list.length) : null,
      min: list.length ? Math.min(...list) : null,
      max: list.length ? Math.max(...list) : null
    };
  }
  return { days, skipped, metrics };
}

function defaultStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export class HealthVitalitySplitPane {
  constructor(container = null, options = {}) {
    this.container = container;
    this.handle = null;
    this.min = options.min ?? 20;
    this.max = options.max ?? 80;
    this.step = options.step ?? 5;
    this.bigStep = options.bigStep ?? 10;
    this.snapPoints = options.snapPoints ?? SNAP_POINTS;
    this.snapThreshold = options.snapThreshold ?? 3;
    this.labels = options.labels ?? ['First pane', 'Second pane'];
    this.storage = options.storage === undefined ? defaultStorage() : options.storage;
    this.storageKey = options.storageKey ?? STORAGE_KEY;
    this.onChange = options.onChange ?? null;
    this.ratio = round2(clamp(Number(options.ratio ?? 50) || 50, this.min, this.max));
    this.orientation = ORIENTATIONS.includes(options.orientation) ? options.orientation : 'horizontal';
    this.collapsed = null;
    // Small screens always stack, whatever orientation was picked.
    this.compact = false;
    this.dragging = false;
  }

  get effectiveOrientation() {
    return this.compact ? 'vertical' : this.orientation;
  }

  // Share of the first pane as drawn: a collapsed pane counts as 0 or 100.
  get shownRatio() {
    if (this.collapsed === 'first') return 0;
    if (this.collapsed === 'second') return 100;
    return this.ratio;
  }

  setRatio(percentage, { snap = false } = {}) {
    const value = Number(percentage);
    if (percentage === null || percentage === '' || !Number.isFinite(value)) return this.ratio;
    let next = clamp(value, this.min, this.max);
    if (snap) next = clamp(snapRatio(next, this.snapPoints, this.snapThreshold), this.min, this.max);
    this.ratio = round2(next);
    this.collapsed = null;
    this.apply();
    return this.ratio;
  }

  // Collapsing the pane that is already collapsed brings the previous split back.
  collapse(which) {
    if (which !== 'first' && which !== 'second') return this.collapsed;
    this.collapsed = this.collapsed === which ? null : which;
    this.apply();
    return this.collapsed;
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

  reset() {
    this.ratio = 50;
    this.collapsed = null;
    this.apply();
  }

  // Window splitter keyboard pattern. Returns true when the key was handled.
  handleKey(key, { shift = false } = {}) {
    const size = shift ? this.bigStep : this.step;
    const moves = {
      ArrowLeft: -size,
      ArrowUp: -size,
      ArrowRight: size,
      ArrowDown: size
    };
    if (key in moves) {
      this.setRatio(this.shownRatio + moves[key]);
      return true;
    }
    if (key === 'Home' || key === 'End') {
      this.setRatio(key === 'Home' ? this.min : this.max);
      return true;
    }
    if (key === 'Enter') {
      this.collapse(this.collapsed ?? 'first');
      return true;
    }
    return false;
  }

  // Hooks pointer dragging, keyboard resizing and double click reset onto the gutter.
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
      // Shift turns snapping off for fine control.
      this.setRatio(ratioFromPointer(event.clientX, event.clientY, rect, this.effectiveOrientation), { snap: !event.shiftKey });
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) handle.addEventListener(type, stop);
    handle.addEventListener('keydown', (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (this.handleKey(event.key, { shift: event.shiftKey })) {
        event.preventDefault();
        this.saveLayoutState();
      }
    });
    handle.addEventListener('dblclick', () => {
      this.reset();
      this.saveLayoutState();
    });
    this.apply();
    return this;
  }

  saveLayoutState() {
    if (!this.storage) return false;
    try {
      this.storage.setItem(this.storageKey, JSON.stringify({
        ratio: this.ratio,
        orientation: this.orientation,
        collapsed: this.collapsed
      }));
      return true;
    } catch {
      return false;
    }
  }

  // Restores a saved layout. Anything missing or invalid keeps its current value.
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
    this.apply();
    return true;
  }

  apply() {
    const shown = this.shownRatio;
    if (this.container) {
      this.container.style.setProperty('--split-ratio', String(shown));
      this.container.dataset.orientation = this.effectiveOrientation;
      this.container.dataset.collapsed = this.collapsed ?? 'none';
      this.container.querySelectorAll('[data-pane]').forEach((pane) => {
        pane.inert = pane.dataset.pane === this.collapsed;
      });
    }
    if (this.handle) {
      const first = Math.round(shown);
      this.handle.setAttribute('aria-valuenow', String(first));
      this.handle.setAttribute('aria-valuetext', `${this.labels[0]} ${first}%, ${this.labels[1]} ${100 - first}%`);
      // Side by side panes are divided by an upright bar, so the separator is vertical.
      this.handle.setAttribute('aria-orientation', this.effectiveOrientation === 'horizontal' ? 'vertical' : 'horizontal');
    }
    this.onChange?.(this);
  }
}

function initSplitPage() {
  const $ = (id) => document.getElementById(id);
  const container = $('split');
  if (!container) return;
  const narrow = window.matchMedia('(max-width: 640px)');
  const announce = (text) => {
    $('status').textContent = text;
  };

  const syncControls = (split) => {
    const first = Math.round(split.shownRatio);
    $('readout').textContent = `${first} / ${100 - first}`;
    $('orientation').setAttribute('aria-checked', String(split.effectiveOrientation === 'vertical'));
    $('orientation').disabled = split.compact;
    $('narrow-note').hidden = !split.compact;
    // The label stays "Hide ..." and aria-pressed carries the state, as toggle buttons should.
    for (const which of ['first', 'second']) {
      $(`collapse-${which}`).setAttribute('aria-pressed', String(split.collapsed === which));
    }
  };

  const split = new HealthVitalitySplitPane(container, { labels: ['Habit log', 'Weekly overview'], onChange: syncControls });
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
    split.reset();
    split.saveLayoutState();
    announce('Split reset to 50 / 50.');
  });
  for (const which of ['first', 'second']) {
    const button = $(`collapse-${which}`);
    button.addEventListener('click', () => {
      const collapsed = split.collapse(which) === which;
      split.saveLayoutState();
      announce(`${button.dataset.name[0].toUpperCase()}${button.dataset.name.slice(1)} ${collapsed ? 'hidden' : 'shown'}.`);
    });
  }

  const formatValue = (key, value) => {
    if (value === null || value === undefined) return '–';
    return key === 'steps' ? Math.round(value).toLocaleString('en-US') : String(value);
  };

  const renderOverview = () => {
    const { days, skipped, metrics } = parseHabitLog($('habit-log').value);
    $('stat-days').textContent = String(days.length);
    for (const key of Object.keys(METRICS)) {
      const metric = metrics[key];
      const unit = METRICS[key].unit;
      $(`avg-${key}`).textContent = metric.average === null ? '–' : `${formatValue(key, metric.average)}${unit ? ` ${unit}` : ''}`;
      $(`range-${key}`).textContent = metric.count
        ? `${metric.count} ${metric.count === 1 ? 'entry' : 'entries'}, ${formatValue(key, metric.min)} to ${formatValue(key, metric.max)}`
        : 'no entries';
    }
    const rows = days.map((day) => {
      const row = document.createElement('tr');
      const head = document.createElement('th');
      head.scope = 'row';
      head.textContent = day.label;
      row.append(head, ...Object.keys(METRICS).map((key) => {
        const cell = document.createElement('td');
        cell.textContent = formatValue(key, day.values[key]);
        return cell;
      }));
      return row;
    });
    $('day-rows').replaceChildren(...rows);
    $('empty-note').hidden = days.length > 0;
    $('skipped-note').hidden = skipped.length === 0;
    $('skipped-lines').textContent = skipped.join(', ');
  };
  $('habit-log').addEventListener('input', renderOverview);
  renderOverview();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initSplitPage);
  else initSplitPage();
}

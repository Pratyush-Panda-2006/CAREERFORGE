// Resizable two-pane dock for GENOME-LAB. The class keeps the split ratio, orientation and
// collapsed pane, and only touches the page when it is given a container, so it can be tested in Node.

export const STORAGE_KEY = 'genome-lab-split-layout';
export const ORIENTATIONS = ['horizontal', 'vertical'];
export const SNAP_POINTS = [25, 100 / 3, 50, 200 / 3, 75];

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

// Share of the container (0 to 100) that sits before the pointer.
// "horizontal" means the panes sit side by side, so only the x position matters.
export function ratioFromPointer(clientX, clientY, rect, orientation = 'horizontal') {
  const across = orientation === 'horizontal';
  const size = across ? rect.width : rect.height;
  if (!(size > 0)) return 50;
  const offset = across ? clientX - rect.left : clientY - rect.top;
  return (offset / size) * 100;
}

// Pulls a ratio onto the closest snap point when it is within `threshold` percent of it.
export function snapRatio(value, points = SNAP_POINTS, threshold = 3) {
  let best = value;
  let gap = threshold;
  for (const point of points) {
    const distance = Math.abs(point - value);
    if (distance <= gap) {
      best = point;
      gap = distance;
    }
  }
  return best;
}

// Base counts, GC share and reverse complement for the analysis pane.
export function analyzeSequence(text) {
  const bases = String(text).toUpperCase().replace(/[\s\d]/g, '');
  const counts = { A: 0, C: 0, G: 0, T: 0, other: 0 };
  for (const base of bases) {
    if ('ACGT'.includes(base)) counts[base] += 1;
    else counts.other += 1;
  }
  const pairs = { A: 'T', T: 'A', C: 'G', G: 'C' };
  const gc = bases.length ? ((counts.G + counts.C) / bases.length) * 100 : 0;
  const reverseComplement = [...bases].reverse().map((base) => pairs[base] || 'N').join('');
  return { length: bases.length, counts, gc: Math.round(gc * 10) / 10, reverseComplement };
}

function defaultStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

const round = (value) => Math.round(value * 100) / 100;

export class BiotechGenomicsSplitPane {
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
    this.ratio = clamp(options.ratio ?? 50, this.min, this.max);
    this.orientation = ORIENTATIONS.includes(options.orientation) ? options.orientation : 'horizontal';
    this.collapsed = null;
    // Narrow screens stack the panes whatever the saved orientation is.
    this.compact = false;
    this.dragging = false;
  }

  get effectiveOrientation() {
    return this.compact ? 'vertical' : this.orientation;
  }

  // Size of the first pane as it is drawn, counting a collapsed pane as 0 or 100.
  get shownRatio() {
    if (this.collapsed === 'first') return 0;
    if (this.collapsed === 'second') return 100;
    return this.ratio;
  }

  setRatio(percentage, { snap = false } = {}) {
    const value = Number(percentage);
    if (!Number.isFinite(value)) return this.ratio;
    let next = clamp(value, this.min, this.max);
    if (snap) next = clamp(snapRatio(next, this.snapPoints, this.snapThreshold), this.min, this.max);
    this.ratio = round(next);
    this.collapsed = null;
    this.apply();
    return this.ratio;
  }

  // Collapsing the pane that is already collapsed brings the old split back.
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

  // Keyboard support from the window splitter pattern. Returns true when the key was used.
  handleKey(key, { shift = false } = {}) {
    const size = shift ? this.bigStep : this.step;
    switch (key) {
      case 'ArrowLeft':
      case 'ArrowUp':
        this.setRatio(this.shownRatio - size);
        return true;
      case 'ArrowRight':
      case 'ArrowDown':
        this.setRatio(this.shownRatio + size);
        return true;
      case 'Home':
        this.setRatio(this.min);
        return true;
      case 'End':
        this.setRatio(this.max);
        return true;
      case 'Enter':
        if (this.collapsed) this.collapse(this.collapsed);
        else this.collapse('first');
        return true;
      default:
        return false;
    }
  }

  // Wires pointer dragging, keyboard resizing and double click reset onto the gutter.
  initDrag(handle) {
    this.handle = handle;
    handle.setAttribute('role', 'separator');
    handle.setAttribute('tabindex', '0');
    handle.setAttribute('aria-valuemin', '0');
    handle.setAttribute('aria-valuemax', '100');

    const finish = () => {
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
      // Holding Shift turns snapping off for fine adjustments.
      this.setRatio(ratioFromPointer(event.clientX, event.clientY, rect, this.effectiveOrientation), { snap: !event.shiftKey });
    });
    handle.addEventListener('pointerup', finish);
    handle.addEventListener('pointercancel', finish);
    handle.addEventListener('lostpointercapture', finish);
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
      const state = { ratio: this.ratio, orientation: this.orientation, collapsed: this.collapsed };
      this.storage.setItem(this.storageKey, JSON.stringify(state));
      return true;
    } catch {
      return false;
    }
  }

  // Restores a saved layout. Anything missing or out of range keeps its current value.
  loadLayoutState() {
    if (!this.storage) return false;
    let state;
    try {
      state = JSON.parse(this.storage.getItem(this.storageKey));
    } catch {
      return false;
    }
    if (!state || typeof state !== 'object') return false;
    if (Number.isFinite(state.ratio)) this.ratio = round(clamp(state.ratio, this.min, this.max));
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
      // Side by side panes are split by an upright bar, so the separator itself is vertical.
      this.handle.setAttribute('aria-orientation', this.effectiveOrientation === 'horizontal' ? 'vertical' : 'horizontal');
    }
    this.onChange?.(this);
  }
}

if (typeof document !== 'undefined') {
  const $ = (id) => document.getElementById(id);
  const narrow = globalThis.matchMedia('(max-width: 640px)');
  const say = (text) => {
    $('status').textContent = text;
  };

  const sync = (split) => {
    const first = Math.round(split.shownRatio);
    $('readout').textContent = `${first} / ${100 - first}`;
    $('orientation').setAttribute('aria-checked', String(split.effectiveOrientation === 'vertical'));
    $('orientation').disabled = split.compact;
    $('narrow-note').hidden = !split.compact;
    $('toggle-first').setAttribute('aria-pressed', String(split.collapsed === 'first'));
    $('toggle-second').setAttribute('aria-pressed', String(split.collapsed === 'second'));
  };

  const split = new BiotechGenomicsSplitPane($('split'), { labels: ['Sequence', 'Analysis'], onChange: sync });
  split.loadLayoutState();
  split.setCompact(narrow.matches);
  split.initDrag($('gutter'));
  narrow.addEventListener('change', () => split.setCompact(narrow.matches));

  $('orientation').addEventListener('click', () => {
    split.toggleOrientation();
    split.saveLayoutState();
    say(split.orientation === 'vertical' ? 'Panes stacked.' : 'Panes side by side.');
  });
  $('reset').addEventListener('click', () => {
    split.reset();
    split.saveLayoutState();
    say('Split reset to 50 / 50.');
  });
  [['toggle-first', 'first', 'Sequence'], ['toggle-second', 'second', 'Analysis']].forEach(([id, which, name]) => {
    $(id).addEventListener('click', () => {
      const collapsed = split.collapse(which);
      split.saveLayoutState();
      say(collapsed === which ? `${name} pane hidden.` : `${name} pane shown.`);
    });
  });

  const renderAnalysis = () => {
    const result = analyzeSequence($('sequence').value);
    $('stat-length').textContent = `${result.length} bp`;
    $('stat-gc').textContent = `${result.gc}%`;
    for (const base of ['A', 'C', 'G', 'T']) {
      const share = result.length ? (result.counts[base] / result.length) * 100 : 0;
      $(`count-${base}`).textContent = String(result.counts[base]);
      $(`bar-${base}`).style.width = `${share}%`;
    }
    $('stat-other').hidden = result.counts.other === 0;
    $('count-other').textContent = String(result.counts.other);
    $('revcomp').textContent = result.reverseComplement || 'Nothing to show yet.';
  };
  $('sequence').addEventListener('input', renderAnalysis);
  renderAnalysis();
}

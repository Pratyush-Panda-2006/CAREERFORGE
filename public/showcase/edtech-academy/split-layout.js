/**
 * Edtech Academy - Split-pane study dock
 * Issue #4633 - NSoC '26
 * A resizable two-pane container (lesson reader on one side, study notes on the other) with a
 * draggable divider, orientation toggle, ratio snapping, collapsible panes and saved layout.
 * The class only touches the page through the container and handle it is given, so it runs in Node.
 */

export const LAYOUT_STORAGE_KEY = 'edtech-academy-split-layout';
export const NOTES_STORAGE_KEY = 'edtech-academy-split-notes';
export const ORIENTATIONS = ['horizontal', 'vertical'];
export const SNAP_RATIOS = [30, 40, 50, 60, 70];

export const clampRatio = (value, min, max) => Math.min(max, Math.max(min, value));
const tidy = (value) => Math.round(value * 100) / 100;

// Percentage of the container that sits before the pointer. "horizontal" means the panes sit
// side by side, so only the x position counts; "vertical" stacks them, so only y counts.
export function pointerToRatio(clientX, clientY, rect, orientation = 'horizontal') {
  const sideBySide = orientation === 'horizontal';
  const length = sideBySide ? rect.width : rect.height;
  if (!(length > 0)) return 50;
  const offset = sideBySide ? clientX - rect.left : clientY - rect.top;
  return (offset / length) * 100;
}

// Pulls a ratio onto the nearest snap point when it is within `threshold` percent of it.
export function snapToNearest(value, points = SNAP_RATIOS, threshold = 2.5) {
  let closest = value;
  let bestGap = threshold;
  for (const point of points) {
    const gap = Math.abs(point - value);
    if (gap <= bestGap) {
      closest = point;
      bestGap = gap;
    }
  }
  return closest;
}

// Key terms the notes pane looks for. Each one can be written a few ways.
export const LESSON_TERMS = [
  { id: 'prefill', label: 'Prefill', patterns: [/\bprefill/i, /\bpre-fill/i] },
  { id: 'decode', label: 'Decode step', patterns: [/\bdecod(e|es|ing)\b/i] },
  { id: 'kv-cache', label: 'KV cache', patterns: [/\bkv[\s-]?cache/i, /\bkey[\s-]value cache/i] },
  { id: 'paged', label: 'PagedAttention', patterns: [/\bpaged[\s-]?attention/i] },
  { id: 'batching', label: 'Continuous batching', patterns: [/\bcontinuous batch/i, /\bin-flight batch/i] },
  { id: 'quant', label: 'Quantization', patterns: [/\bquanti[sz]/i] }
];

// Word count, reading time and which key terms the notes already mention.
export function analyzeNotes(text, terms = LESSON_TERMS) {
  const source = String(text ?? '');
  const words = source.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu)?.length ?? 0;
  const covered = [];
  const missing = [];
  for (const term of terms) {
    (term.patterns.some((pattern) => pattern.test(source)) ? covered : missing).push(term.label);
  }
  return { words, readingMinutes: words ? Math.ceil(words / 200) : 0, covered, missing };
}

function browserStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export class EdtechAcademySplitPane {
  constructor(container = null, options = {}) {
    this.container = container;
    this.handle = null;
    this.minRatio = options.minRatio ?? 20;
    this.maxRatio = options.maxRatio ?? 80;
    this.keyStep = options.keyStep ?? 5;
    this.bigKeyStep = options.bigKeyStep ?? 10;
    this.snapPoints = options.snapPoints ?? SNAP_RATIOS;
    this.snapThreshold = options.snapThreshold ?? 2.5;
    this.paneNames = options.paneNames ?? ['First pane', 'Second pane'];
    this.storage = options.storage === undefined ? browserStorage() : options.storage;
    this.storageKey = options.storageKey ?? LAYOUT_STORAGE_KEY;
    this.onChange = options.onChange ?? null;
    this.ratio = clampRatio(Number(options.ratio ?? 50), this.minRatio, this.maxRatio);
    this.orientation = ORIENTATIONS.includes(options.orientation) ? options.orientation : 'horizontal';
    this.collapsed = null;
    this.forceStacked = false;
    this.dragging = false;
  }

  // Small screens always stack the panes, whatever orientation was picked.
  get activeOrientation() {
    return this.forceStacked ? 'vertical' : this.orientation;
  }

  // Share of the first pane as drawn, so a hidden pane counts as 0 or 100.
  get visibleRatio() {
    if (this.collapsed === 'first') return 0;
    if (this.collapsed === 'second') return 100;
    return this.ratio;
  }

  setRatio(percentage, { snap = false } = {}) {
    const value = Number(percentage);
    if (!Number.isFinite(value)) return this.ratio;
    let next = clampRatio(value, this.minRatio, this.maxRatio);
    if (snap) next = clampRatio(snapToNearest(next, this.snapPoints, this.snapThreshold), this.minRatio, this.maxRatio);
    this.ratio = tidy(next);
    this.collapsed = null;
    this.update();
    return this.ratio;
  }

  // Hides one pane. Asking for the pane that is already hidden brings the old split back.
  collapse(pane) {
    if (pane !== 'first' && pane !== 'second') return this.collapsed;
    this.collapsed = this.collapsed === pane ? null : pane;
    this.update();
    return this.collapsed;
  }

  toggleOrientation() {
    this.orientation = this.orientation === 'horizontal' ? 'vertical' : 'horizontal';
    this.update();
    return this.orientation;
  }

  setForceStacked(stacked) {
    this.forceStacked = Boolean(stacked);
    this.update();
  }

  reset() {
    this.ratio = 50;
    this.collapsed = null;
    this.update();
  }

  // Keyboard part of the window splitter pattern. Returns true when the key did something.
  handleKey(key, { shift = false } = {}) {
    const step = shift ? this.bigKeyStep : this.keyStep;
    if (key === 'ArrowLeft' || key === 'ArrowUp') this.setRatio(this.visibleRatio - step);
    else if (key === 'ArrowRight' || key === 'ArrowDown') this.setRatio(this.visibleRatio + step);
    else if (key === 'Home') this.setRatio(this.minRatio);
    else if (key === 'End') this.setRatio(this.maxRatio);
    else if (key === 'Enter') this.collapse(this.collapsed ?? 'first');
    else return false;
    return true;
  }

  // Turns `handle` into a focusable separator with pointer dragging, keys and double click reset.
  initDrag(handle) {
    this.handle = handle;
    handle.setAttribute('role', 'separator');
    handle.setAttribute('tabindex', '0');
    handle.setAttribute('aria-valuemin', '0');
    handle.setAttribute('aria-valuemax', '100');

    const stopDrag = () => {
      if (!this.dragging) return;
      this.dragging = false;
      this.container?.classList.remove('is-resizing');
      this.saveLayoutState();
    };

    handle.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || !this.container) return;
      event.preventDefault();
      handle.setPointerCapture?.(event.pointerId);
      handle.focus?.();
      this.dragging = true;
      this.container.classList.add('is-resizing');
    });

    handle.addEventListener('pointermove', (event) => {
      if (!this.dragging) return;
      const ratio = pointerToRatio(event.clientX, event.clientY, this.container.getBoundingClientRect(), this.activeOrientation);
      // Shift turns snapping off for fine adjustments.
      this.setRatio(ratio, { snap: !event.shiftKey });
    });

    handle.addEventListener('pointerup', stopDrag);
    handle.addEventListener('pointercancel', stopDrag);
    handle.addEventListener('lostpointercapture', stopDrag);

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

    this.update();
    return this;
  }

  saveLayoutState() {
    if (!this.storage) return false;
    try {
      this.storage.setItem(this.storageKey, JSON.stringify({ ratio: this.ratio, orientation: this.orientation, collapsed: this.collapsed }));
      return true;
    } catch {
      return false;
    }
  }

  // Restores a saved layout. Values that are missing or out of range are ignored or clamped.
  loadLayoutState() {
    if (!this.storage) return false;
    let saved;
    try {
      saved = JSON.parse(this.storage.getItem(this.storageKey));
    } catch {
      return false;
    }
    if (!saved || typeof saved !== 'object') return false;
    if (Number.isFinite(saved.ratio)) this.ratio = tidy(clampRatio(saved.ratio, this.minRatio, this.maxRatio));
    if (ORIENTATIONS.includes(saved.orientation)) this.orientation = saved.orientation;
    this.collapsed = saved.collapsed === 'first' || saved.collapsed === 'second' ? saved.collapsed : null;
    this.update();
    return true;
  }

  update() {
    const shown = this.visibleRatio;
    if (this.container) {
      this.container.style.setProperty('--split-ratio', String(shown));
      this.container.dataset.orientation = this.activeOrientation;
      this.container.dataset.collapsed = this.collapsed ?? 'none';
      // A hidden pane is inert, so Tab can't wander into it.
      this.container.querySelectorAll('[data-pane]').forEach((pane) => {
        pane.inert = pane.dataset.pane === this.collapsed;
      });
    }
    if (this.handle) {
      const first = Math.round(shown);
      this.handle.setAttribute('aria-valuenow', String(first));
      this.handle.setAttribute('aria-valuetext', `${this.paneNames[0]} ${first}%, ${this.paneNames[1]} ${100 - first}%`);
      // Panes side by side are split by an upright bar, so the separator itself is vertical.
      this.handle.setAttribute('aria-orientation', this.activeOrientation === 'horizontal' ? 'vertical' : 'horizontal');
    }
    this.onChange?.(this);
  }
}

function initSplitPage() {
  const $ = (id) => document.getElementById(id);
  const container = $('studyDock');
  if (!container) return;
  const narrow = window.matchMedia('(max-width: 640px)');
  const storage = browserStorage();
  const say = (text) => {
    $('dockStatus').textContent = text;
  };

  const syncControls = (split) => {
    const first = Math.round(split.visibleRatio);
    $('ratioReadout').textContent = `${first} / ${100 - first}`;
    $('orientationSwitch').setAttribute('aria-checked', String(split.activeOrientation === 'vertical'));
    $('orientationSwitch').disabled = split.forceStacked;
    $('stackNote').hidden = !split.forceStacked;
    $('toggleLesson').setAttribute('aria-pressed', String(split.collapsed === 'first'));
    $('toggleNotes').setAttribute('aria-pressed', String(split.collapsed === 'second'));
  };

  const split = new EdtechAcademySplitPane(container, { paneNames: ['Lesson', 'Notes'], storage, onChange: syncControls });
  split.loadLayoutState();
  split.setForceStacked(narrow.matches);
  split.initDrag($('dockDivider'));
  narrow.addEventListener('change', () => split.setForceStacked(narrow.matches));

  $('orientationSwitch').addEventListener('click', () => {
    split.toggleOrientation();
    split.saveLayoutState();
    say(split.orientation === 'vertical' ? 'Panes stacked.' : 'Panes side by side.');
  });

  $('resetSplit').addEventListener('click', () => {
    split.reset();
    split.saveLayoutState();
    say('Split reset to 50 / 50.');
  });

  [['toggleLesson', 'first', 'Lesson'], ['toggleNotes', 'second', 'Notes']].forEach(([id, pane, name]) => {
    $(id).addEventListener('click', () => {
      const hidden = split.collapse(pane) === pane;
      split.saveLayoutState();
      say(hidden ? `${name} pane hidden.` : `${name} pane shown.`);
    });
  });

  const notes = $('studyNotes');
  const renderNotes = () => {
    const result = analyzeNotes(notes.value);
    $('wordCount').textContent = String(result.words);
    $('readTime').textContent = result.words ? `${result.readingMinutes} min` : '0 min';
    $('termCount').textContent = `${result.covered.length} of ${LESSON_TERMS.length}`;
    $('termList').replaceChildren(...LESSON_TERMS.map((term) => {
      const item = document.createElement('li');
      const done = result.covered.includes(term.label);
      item.className = done ? 'is-covered' : '';
      item.textContent = term.label;
      const state = document.createElement('span');
      state.className = 'term-state';
      state.textContent = done ? 'In your notes' : 'Not yet';
      item.append(state);
      return item;
    }));
  };

  try {
    const saved = storage?.getItem(NOTES_STORAGE_KEY);
    if (saved) notes.value = saved;
  } catch {
    // Storage can be blocked; the notes still work for this visit.
  }

  let saveTimer = null;
  notes.addEventListener('input', () => {
    renderNotes();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        storage?.setItem(NOTES_STORAGE_KEY, notes.value);
      } catch {
        // Ignore quota or privacy mode errors.
      }
    }, 400);
  });
  renderNotes();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initSplitPage);
  else initSplitPage();
}

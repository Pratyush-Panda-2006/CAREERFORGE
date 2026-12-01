/**
 * Sonora script and preview dock.
 * Two resizable panes (narration script and a timing preview) with a draggable,
 * keyboard operable splitter that follows the ARIA window splitter pattern,
 * ratio snapping, side by side or stacked layout, collapsible panes and a
 * layout that is remembered in localStorage.
 */

export const STORAGE_KEY = 'sonora.split-layout.v1';
export const SNAP_POINTS = [30, 50, 70];
export const DEFAULTS = Object.freeze({ ratio: 50, orientation: 'horizontal', collapsed: null });
const ORIENTATIONS = ['horizontal', 'vertical'];
const PANES = ['first', 'second'];
const round2 = (value) => Math.round(value * 100) / 100;

// Pulls a value onto the nearest snap point when it is within the threshold.
export function snapRatio(value, points = SNAP_POINTS, threshold = 3) {
  let best = value;
  let distance = threshold;
  for (const point of points) {
    const gap = Math.abs(value - point);
    if (gap <= distance) {
      best = point;
      distance = gap;
    }
  }
  return best;
}

// Side by side panes read the pointer's x, stacked panes read its y. rect is the dock's content box;
// rect.gutter is the bar's thickness, which the panes do not share, so the bar's middle follows the pointer.
export function pointerToRatio(clientX, clientY, rect, orientation = 'horizontal') {
  const gutter = rect.gutter || 0;
  const size = (orientation === 'vertical' ? rect.height : rect.width) - gutter;
  if (!(size > 0)) return DEFAULTS.ratio;
  const offset = (orientation === 'vertical' ? clientY - rect.top : clientX - rect.left) - gutter / 2;
  return (offset / size) * 100;
}

export class AiVoiceStudioSplitPane {
  constructor(container, options = {}) {
    this.container = container || null;
    this.storage = options.storage === undefined ? globalThis.localStorage ?? null : options.storage;
    this.storageKey = options.storageKey || STORAGE_KEY;
    this.min = options.min ?? 20;
    this.max = options.max ?? 80;
    this.step = options.step ?? 5;
    this.fineStep = options.fineStep ?? 1;
    this.labels = options.labels || { first: 'Script', second: 'Preview' };
    this.onChange = options.onChange || null;
    this.ratio = DEFAULTS.ratio;
    this.orientation = DEFAULTS.orientation;
    this.collapsed = null;
    this.forceStacked = false;
    this.handle = null;
    this.dragging = false;
  }

  get effectiveOrientation() {
    return this.forceStacked ? 'vertical' : this.orientation;
  }

  // What the separator reports: the share of the first pane, 0 or 100 when one pane is hidden.
  get valueNow() {
    if (this.collapsed === 'first') return 0;
    if (this.collapsed === 'second') return 100;
    return Math.round(this.ratio);
  }

  setRatio(percentage, { snap = false } = {}) {
    const value = Number(percentage);
    if (!Number.isFinite(value)) return this.ratio;
    const target = snap ? snapRatio(value) : value;
    this.ratio = round2(Math.min(this.max, Math.max(this.min, target)));
    this.collapsed = null;
    this.apply();
    return this.ratio;
  }

  toggleOrientation(force) {
    this.orientation = ORIENTATIONS.includes(force) ? force : this.orientation === 'horizontal' ? 'vertical' : 'horizontal';
    this.apply();
    return this.orientation;
  }

  collapse(pane) {
    this.collapsed = PANES.includes(pane) ? pane : null;
    this.apply();
    return this.collapsed;
  }

  toggleCollapse(pane) {
    return this.collapse(this.collapsed === pane ? null : pane);
  }

  reset() {
    this.ratio = DEFAULTS.ratio;
    this.orientation = DEFAULTS.orientation;
    this.collapsed = null;
    this.apply();
  }

  // Window splitter keys. Returns true when the key was used.
  handleKey(key, { shift = false } = {}) {
    const amount = shift ? this.fineStep : this.step;
    const start = this.collapsed ? this.valueNow : this.ratio;
    switch (key) {
      case 'ArrowLeft':
      case 'ArrowUp':
        this.setRatio(Math.max(this.min, start - amount));
        return true;
      case 'ArrowRight':
      case 'ArrowDown':
        this.setRatio(Math.min(this.max, start + amount));
        return true;
      case 'Home':
        this.setRatio(this.min);
        return true;
      case 'End':
        this.setRatio(this.max);
        return true;
      case 'Enter':
        this.toggleCollapse('first');
        return true;
      default:
        return false;
    }
  }

  initDrag(handle) {
    this.handle = handle;
    handle.setAttribute('role', 'separator');
    handle.setAttribute('tabindex', '0');
    handle.setAttribute('aria-valuemin', '0');
    handle.setAttribute('aria-valuemax', '100');
    let pointerId = null;

    const moveTo = (event) => {
      const rect = this.trackRect();
      if (!rect) return;
      // Shift turns snapping off for exact placement.
      this.setRatio(pointerToRatio(event.clientX, event.clientY, rect, this.effectiveOrientation), { snap: !event.shiftKey });
    };
    const onDown = (event) => {
      if (event.button !== undefined && event.button !== 0) return;
      event.preventDefault();
      pointerId = event.pointerId;
      handle.setPointerCapture?.(pointerId);
      handle.focus?.();
      this.dragging = true;
      this.apply();
    };
    const onMove = (event) => {
      if (this.dragging && event.pointerId === pointerId) moveTo(event);
    };
    const onUp = (event) => {
      if (!this.dragging || event.pointerId !== pointerId) return;
      handle.releasePointerCapture?.(pointerId);
      pointerId = null;
      this.dragging = false;
      this.apply();
      this.saveLayoutState();
    };
    const onKey = (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (this.handleKey(event.key, { shift: event.shiftKey })) {
        event.preventDefault();
        this.saveLayoutState();
      }
    };
    const onDoubleClick = () => {
      this.setRatio(DEFAULTS.ratio);
      this.saveLayoutState();
    };

    handle.addEventListener('pointerdown', onDown);
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onUp);
    handle.addEventListener('keydown', onKey);
    handle.addEventListener('dblclick', onDoubleClick);
    this.apply();
    return () => {
      handle.removeEventListener('pointerdown', onDown);
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
      handle.removeEventListener('pointercancel', onUp);
      handle.removeEventListener('keydown', onKey);
      handle.removeEventListener('dblclick', onDoubleClick);
    };
  }

  // The dock's content box (inside its padding) plus the bar thickness.
  trackRect() {
    const box = this.container?.getBoundingClientRect?.();
    if (!box) return null;
    const style = this.container.nodeType === 1 && typeof getComputedStyle === 'function' ? getComputedStyle(this.container) : null;
    const pad = (side) => (style ? parseFloat(style[`padding${side}`]) || 0 : 0);
    const bar = this.handle?.getBoundingClientRect?.();
    return {
      left: box.left + pad('Left'),
      top: box.top + pad('Top'),
      width: box.width - pad('Left') - pad('Right'),
      height: box.height - pad('Top') - pad('Bottom'),
      gutter: bar ? (this.effectiveOrientation === 'vertical' ? bar.height : bar.width) : 0
    };
  }

  saveLayoutState() {
    const state = { ratio: this.ratio, orientation: this.orientation, collapsed: this.collapsed };
    try {
      this.storage?.setItem(this.storageKey, JSON.stringify(state));
      return state;
    } catch {
      return null; // Private mode or a full quota should not break the page.
    }
  }

  // Applies whatever saved fields are valid and ignores the rest. Returns true if anything was used.
  loadLayoutState() {
    let saved;
    try {
      saved = JSON.parse(this.storage?.getItem(this.storageKey) ?? 'null');
    } catch {
      return false;
    }
    if (!saved || typeof saved !== 'object') return false;
    let used = false;
    if (Number.isFinite(saved.ratio)) {
      this.ratio = round2(Math.min(this.max, Math.max(this.min, saved.ratio)));
      used = true;
    }
    if (ORIENTATIONS.includes(saved.orientation)) {
      this.orientation = saved.orientation;
      used = true;
    }
    if (saved.collapsed === null || PANES.includes(saved.collapsed)) {
      this.collapsed = saved.collapsed;
      used = true;
    }
    this.apply();
    return used;
  }

  describe() {
    if (this.collapsed === 'first') return `${this.labels.first} hidden`;
    if (this.collapsed === 'second') return `${this.labels.second} hidden`;
    return `${this.labels.first} ${Math.round(this.ratio)}%, ${this.labels.second} ${Math.round(100 - this.ratio)}%`;
  }

  apply() {
    const orientation = this.effectiveOrientation;
    const handle = this.handle;
    if (handle) {
      handle.setAttribute('aria-valuenow', String(this.valueNow));
      handle.setAttribute('aria-valuetext', this.describe());
      // Panes side by side are split by a vertical bar, stacked panes by a horizontal one.
      handle.setAttribute('aria-orientation', orientation === 'horizontal' ? 'vertical' : 'horizontal');
    }
    const box = this.container;
    if (box) {
      const first = this.collapsed === 'first' ? 0 : this.collapsed === 'second' ? 100 : this.ratio;
      box.style.setProperty('--first', String(first));
      box.style.setProperty('--second', String(100 - first));
      box.dataset.orientation = orientation;
      box.classList.toggle('is-dragging', this.dragging);
      const [paneA, paneB] = box.querySelectorAll(':scope > .pane');
      // A hidden pane is inert so Tab cannot wander into it.
      paneA?.toggleAttribute('inert', this.collapsed === 'first');
      paneB?.toggleAttribute('inert', this.collapsed === 'second');
      if (paneA) paneA.dataset.collapsed = String(this.collapsed === 'first');
      if (paneB) paneB.dataset.collapsed = String(this.collapsed === 'second');
    }
    this.onChange?.(this);
  }
}

// Rough narration timing for the preview pane. [pause] adds half a second, [pause 2s] adds two.
export function analyzeScript(text, wordsPerMinute = 150) {
  const wpm = Number(wordsPerMinute) > 0 ? Number(wordsPerMinute) : 150;
  const chunks = String(text || '')
    .split(/(?<=[.!?…])\s+|\n+/)
    .map((chunk) => chunk.trim())
    .filter(Boolean);
  const sentences = [];
  let pauses = 0;
  for (const chunk of chunks) {
    let pauseSeconds = 0;
    const spoken = chunk.replace(/\[pause(?:\s+(\d+(?:\.\d+)?)\s*s)?\]/gi, (match, seconds) => {
      pauses += 1;
      pauseSeconds += seconds ? Number(seconds) : 0.5;
      return ' ';
    }).replace(/\s+/g, ' ').trim();
    const words = (spoken.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) || []).length;
    if (!words && !pauseSeconds) continue;
    sentences.push({ text: spoken || '(pause)', words, pauseSeconds, seconds: round2((words / wpm) * 60 + pauseSeconds) });
  }
  const totalSeconds = round2(sentences.reduce((sum, s) => sum + s.seconds, 0));
  return { words: sentences.reduce((sum, s) => sum + s.words, 0), sentences, pauses, totalSeconds };
}

export function formatSeconds(seconds) {
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

const LONG_SENTENCE_WORDS = 30;

function initDock() {
  const dock = document.getElementById('dock');
  if (!dock) return;
  const $ = (id) => document.getElementById(id);
  const orientationSwitch = $('orientation');
  const hideScript = $('hide-script');
  const hidePreview = $('hide-preview');
  const narrowNote = $('narrow-note');
  const status = $('status');
  const narrow = window.matchMedia('(max-width: 640px)');

  const split = new AiVoiceStudioSplitPane(dock, {
    onChange: (pane) => {
      orientationSwitch.setAttribute('aria-checked', String(pane.orientation === 'vertical'));
      hideScript.setAttribute('aria-pressed', String(pane.collapsed === 'first'));
      hidePreview.setAttribute('aria-pressed', String(pane.collapsed === 'second'));
    }
  });
  split.initDrag($('gutter'));
  split.loadLayoutState();

  const syncNarrow = () => {
    split.forceStacked = narrow.matches;
    orientationSwitch.disabled = narrow.matches;
    narrowNote.hidden = !narrow.matches;
    split.apply();
  };
  syncNarrow();
  narrow.addEventListener('change', syncNarrow);

  const announce = (text) => { status.textContent = text; };
  orientationSwitch.addEventListener('click', () => {
    split.toggleOrientation();
    split.saveLayoutState();
    announce(split.orientation === 'vertical' ? 'Panes stacked.' : 'Panes side by side.');
  });
  hideScript.addEventListener('click', () => {
    split.toggleCollapse('first');
    split.saveLayoutState();
    announce(split.collapsed === 'first' ? 'Script pane hidden.' : 'Script pane shown.');
  });
  hidePreview.addEventListener('click', () => {
    split.toggleCollapse('second');
    split.saveLayoutState();
    announce(split.collapsed === 'second' ? 'Preview pane hidden.' : 'Preview pane shown.');
  });
  $('reset').addEventListener('click', () => {
    split.reset();
    split.saveLayoutState();
    announce('Layout reset to an even split.');
  });

  // Preview pane
  const script = $('script');
  const pace = $('pace');
  const segments = $('segments');
  const renderPreview = () => {
    const result = analyzeScript(script.value, Number(pace.value));
    $('stat-words').textContent = String(result.words);
    $('stat-lines').textContent = String(result.sentences.length);
    $('stat-pauses').textContent = String(result.pauses);
    $('stat-length').textContent = formatSeconds(result.totalSeconds);
    const longest = Math.max(1, ...result.sentences.map((s) => s.seconds));
    segments.replaceChildren(...result.sentences.map((sentence) => {
      const item = document.createElement('li');
      const bar = document.createElement('span');
      bar.className = 'bar';
      bar.style.setProperty('--size', String(sentence.seconds / longest));
      const line = document.createElement('span');
      line.className = 'line';
      line.textContent = sentence.text;
      const time = document.createElement('span');
      time.className = 'time';
      time.textContent = `${sentence.seconds.toFixed(1)} s`;
      item.append(bar, line, time);
      if (sentence.words > LONG_SENTENCE_WORDS) {
        item.classList.add('is-long');
        const flag = document.createElement('span');
        flag.className = 'flag';
        flag.textContent = `${sentence.words} words, hard to read in one breath`;
        item.append(flag);
      }
      return item;
    }));
    $('empty-note').hidden = result.sentences.length > 0;
  };
  script.addEventListener('input', renderPreview);
  pace.addEventListener('change', renderPreview);
  renderPreview();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initDock);
  else initDock();
}

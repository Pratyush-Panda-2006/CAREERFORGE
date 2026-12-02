// Show notes dual-view dock for Waveform. The split pane keeps the ratio, orientation and hidden
// pane in plain fields and only touches the page through the container and handle it is given,
// so everything here can be tested in Node.

export const STORAGE_KEY = 'waveform-split-layout';
export const ORIENTATIONS = ['horizontal', 'vertical'];
export const SNAP_POINTS = [25, 100 / 3, 50, 200 / 3, 75];

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const round2 = (value) => Math.round(value * 100) / 100;

// Share of the container (0 to 100) in front of the pointer. "horizontal" means the panes sit
// side by side, so only x matters there; stacked panes only care about y.
export function ratioFromPointer(clientX, clientY, rect, orientation = 'horizontal') {
  const sideBySide = orientation === 'horizontal';
  const size = sideBySide ? rect.width : rect.height;
  if (!(size > 0)) return 50;
  return ((sideBySide ? clientX - rect.left : clientY - rect.top) / size) * 100;
}

// Moves a ratio onto the nearest snap point when it is within `threshold` percent of one.
export function snapRatio(value, points = SNAP_POINTS, threshold = 3) {
  let best = value;
  let bestGap = threshold;
  for (const point of points) {
    const gap = Math.abs(point - value);
    if (gap <= bestGap) {
      best = point;
      bestGap = gap;
    }
  }
  return best;
}

// "4:05", "04:05" or "1:02:30" to seconds. Returns null for anything else.
export function parseTimestamp(text) {
  const match = /^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})$/.exec(String(text).trim());
  if (!match) return null;
  const [, h, m, s] = match;
  const hours = h === undefined ? 0 : Number(h);
  const minutes = Number(m);
  const seconds = Number(s);
  if (seconds > 59 || (h !== undefined && minutes > 59)) return null;
  return hours * 3600 + minutes * 60 + seconds;
}

export function formatTimestamp(total) {
  const value = Math.max(0, Math.floor(total));
  const hours = Math.floor(value / 3600);
  const minutes = Math.floor((value % 3600) / 60);
  const seconds = String(value % 60).padStart(2, '0');
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`;
}

// Shortest chapter most podcast and video apps accept.
export const MIN_CHAPTER_SECONDS = 10;

// Splits show notes into chapter lines ("12:30 Guest intro") and plain description text, works
// out how long each chapter runs, and lists the problems apps would reject the chapters for.
export function parseShowNotes(text, runtimeSeconds) {
  const chapters = [];
  const description = [];
  const warnings = [];
  String(text).split(/\r?\n/).forEach((line) => {
    const match = /^\s*((?:\d{1,2}:)?\d{1,2}:\d{2})\s+[-|:]?\s*(\S.*)$/.exec(line);
    const start = match ? parseTimestamp(match[1]) : null;
    if (match && start !== null) chapters.push({ start, title: match[2].trim(), label: match[1] });
    else if (line.trim()) description.push(line.trim());
  });

  const runtime = Number.isFinite(runtimeSeconds) && runtimeSeconds > 0 ? runtimeSeconds : null;
  chapters.forEach((chapter, i) => {
    const next = chapters[i + 1];
    const end = next ? next.start : runtime;
    chapter.length = end === null ? null : end - chapter.start;
    if (i > 0 && chapter.start <= chapters[i - 1].start) {
      warnings.push(`"${chapter.title}" at ${chapter.label} does not come after the chapter above it.`);
    } else if (runtime !== null && chapter.start >= runtime) {
      warnings.push(`"${chapter.title}" at ${chapter.label} starts after the episode ends.`);
    } else if (chapter.length !== null && chapter.length >= 0 && chapter.length < MIN_CHAPTER_SECONDS) {
      // A negative length means the next chapter is out of order, which gets its own warning.
      warnings.push(`"${chapter.title}" is shorter than ${MIN_CHAPTER_SECONDS} seconds.`);
    }
  });
  if (chapters.length && chapters[0].start !== 0) warnings.unshift('The first chapter should start at 0:00.');
  if (runtime === null) warnings.push('Add the episode runtime to see how long the last chapter runs.');

  const words = description.join(' ').split(/\s+/).filter(Boolean).length;
  return { chapters, description: description.join('\n'), words, warnings };
}

function browserStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export class PodcastAudioStreamSplitPane {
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
    this.storage = options.storage === undefined ? browserStorage() : options.storage;
    this.storageKey = options.storageKey ?? STORAGE_KEY;
    this.onChange = options.onChange ?? null;
    this.ratio = round2(clamp(Number(options.ratio ?? 50), this.min, this.max));
    this.orientation = ORIENTATIONS.includes(options.orientation) ? options.orientation : 'horizontal';
    this.collapsed = null;
    // Narrow screens always stack the panes, whatever orientation was picked.
    this.compact = false;
    this.dragging = false;
  }

  get effectiveOrientation() {
    return this.compact ? 'vertical' : this.orientation;
  }

  // Size of the first pane as drawn: 0 or 100 while one pane is hidden.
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

  // Hiding the pane that is already hidden brings the previous split back.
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

  // Keys from the WAI-ARIA window splitter pattern. Returns true when the key was handled.
  handleKey(key, { shift = false } = {}) {
    const size = shift ? this.bigStep : this.step;
    if (key === 'ArrowLeft' || key === 'ArrowUp') this.setRatio(this.shownRatio - size);
    else if (key === 'ArrowRight' || key === 'ArrowDown') this.setRatio(this.shownRatio + size);
    else if (key === 'Home') this.setRatio(this.min);
    else if (key === 'End') this.setRatio(this.max);
    else if (key === 'Enter') this.collapse(this.collapsed ?? 'first');
    else return false;
    return true;
  }

  // Turns `handle` into the draggable, focusable separator between the panes.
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
    handle.addEventListener('pointerup', stop);
    handle.addEventListener('pointercancel', stop);
    handle.addEventListener('lostpointercapture', stop);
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
      this.storage.setItem(this.storageKey, JSON.stringify({ ratio: this.ratio, orientation: this.orientation, collapsed: this.collapsed }));
      return true;
    } catch {
      return false;
    }
  }

  // Restores a saved layout. Missing or out of range values keep their current setting.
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
      // A hidden pane is inert so Tab cannot wander into it.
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

  const split = new PodcastAudioStreamSplitPane($('split'), { labels: ['Show notes', 'Preview'], onChange: sync });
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
  [['toggle-first', 'first', 'Show notes'], ['toggle-second', 'second', 'Preview']].forEach(([id, which, name]) => {
    $(id).addEventListener('click', () => {
      const hidden = split.collapse(which) === which;
      split.saveLayoutState();
      say(`${name} pane ${hidden ? 'hidden' : 'shown'}.`);
    });
  });

  const renderPreview = () => {
    const runtimeText = $('runtime').value.trim();
    const runtime = parseTimestamp(runtimeText);
    $('runtime-error').hidden = !runtimeText || runtime !== null;
    $('runtime').setAttribute('aria-invalid', String(Boolean(runtimeText) && runtime === null));
    const result = parseShowNotes($('notes').value, runtime ?? undefined);

    $('stat-chapters').textContent = String(result.chapters.length);
    $('stat-words').textContent = String(result.words);
    const longest = result.chapters.reduce((best, c) => (c.length !== null && c.length > (best?.length ?? -1) ? c : best), null);
    $('stat-longest').textContent = longest ? formatTimestamp(longest.length) : 'n/a';

    const total = runtime || Math.max(1, ...result.chapters.map((c) => c.start));
    $('chapters').replaceChildren(...result.chapters.map((chapter) => {
      const item = document.createElement('li');
      const time = document.createElement('span');
      time.className = 'time';
      time.textContent = formatTimestamp(chapter.start);
      const title = document.createElement('span');
      title.className = 'title';
      title.textContent = chapter.title;
      const length = document.createElement('span');
      length.className = 'length';
      length.textContent = chapter.length !== null && chapter.length > 0 ? formatTimestamp(chapter.length) : '';
      const bar = document.createElement('span');
      bar.className = 'bar';
      bar.setAttribute('aria-hidden', 'true');
      bar.style.setProperty('--share', `${clamp(((chapter.length ?? 0) / total) * 100, 0, 100)}%`);
      item.append(time, title, length, bar);
      return item;
    }));
    $('no-chapters').hidden = result.chapters.length > 0;
    $('description').textContent = result.description || 'No description text yet.';
    $('warnings').replaceChildren(...result.warnings.map((text) => {
      const item = document.createElement('li');
      item.textContent = text;
      return item;
    }));
    $('warnings-box').hidden = result.warnings.length === 0;
  };
  $('notes').addEventListener('input', renderPreview);
  $('runtime').addEventListener('input', renderPreview);
  renderPreview();
}

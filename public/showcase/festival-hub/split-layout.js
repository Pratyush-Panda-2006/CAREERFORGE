/**
 * Pulse Wave 2026 - Lineup dual-view dock
 * Two resizable panes: the festival lineup on one side and the selected set on the other.
 * FestivalHubSplitPane only keeps state (ratio, orientation, hidden pane) and writes it to
 * the container it is given, so the logic runs in Node tests without a DOM.
 */

export const STORAGE_KEY = 'pulse-wave-split-layout';
export const SNAP_POINTS = [25, 100 / 3, 50, 200 / 3, 75];
const ORIENTATIONS = ['horizontal', 'vertical'];
const PANES = ['first', 'second'];

// Same sets as the lineup grid on index.html. Times after midnight are written as 24:xx.
export const LINEUP = [
  { id: 'neon-apex', name: 'NEON APEX', stage: 'Main Stage', day: 'Oct 24', start: '21:00', end: '22:30', genre: 'Cyberpunk Synthwave' },
  { id: 'aura-matrix', name: 'AURA MATRIX', stage: 'Neon Arena', day: 'Oct 24', start: '19:30', end: '21:20', genre: 'Electro House & Laser Show' },
  { id: 'sub-zero', name: 'SUB ZERO BASS', stage: 'Bass Vault', day: 'Oct 24', start: '23:00', end: '24:30', genre: 'Sub-Bass Riddim & Dubstep' },
  { id: 'cyber-kinetic', name: 'CYBER KINETIC', stage: 'Main Stage', day: 'Oct 25', start: '22:30', end: '24:00', genre: 'Melodic Techno Live' },
  { id: 'synth-pulse', name: 'SYNTH PULSE', stage: 'Neon Arena', day: 'Oct 25', start: '21:15', end: '22:45', genre: 'Analog Modular & Chiptune' },
  { id: 'neural-collider', name: 'NEURAL COLLIDER', stage: 'Bass Vault', day: 'Oct 25', start: '20:45', end: '22:15', genre: 'Neurofunk Drum & Bass' },
  { id: 'solar-flare', name: 'SOLAR FLARE', stage: 'Main Stage', day: 'Oct 26', start: '20:00', end: '21:45', genre: 'Progressive Trance' },
  { id: 'hex-void', name: 'HEX VOID', stage: 'Neon Arena', day: 'Oct 26', start: '22:45', end: '24:15', genre: 'Industrial Darkwave EBM' },
  { id: 'quantum-drop', name: 'QUANTUM DROP', stage: 'Bass Vault', day: 'Oct 26', start: '21:30', end: '23:00', genre: 'Future Bass & Cyber Trap' }
];

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const round2 = (value) => Math.round(value * 100) / 100;

export function toMinutes(time) {
  const [hours, minutes] = String(time).split(':').map(Number);
  return hours * 60 + minutes;
}

// Shows 24:30 as 00:30 the way the lineup cards do.
export function clockLabel(time) {
  const total = toMinutes(time) % (24 * 60);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

export function setLength(set) {
  const minutes = toMinutes(set.end) - toMinutes(set.start);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours ? `${hours} h${rest ? ` ${rest} min` : ''}` : `${rest} min`;
}

// Other sets on the same night whose time overlaps this one, with the overlap in minutes.
export function findClashes(set, lineup = LINEUP) {
  const start = toMinutes(set.start);
  const end = toMinutes(set.end);
  return lineup
    .filter((other) => other.id !== set.id && other.day === set.day)
    .map((other) => ({ set: other, overlap: Math.min(end, toMinutes(other.end)) - Math.max(start, toMinutes(other.start)) }))
    .filter((entry) => entry.overlap > 0)
    .sort((a, b) => b.overlap - a.overlap);
}

// Share (0 to 100) of the container that lies before the pointer on the split axis.
export function pointerToRatio(point, rect, orientation = 'horizontal') {
  const sideBySide = orientation === 'horizontal';
  const size = sideBySide ? rect.width : rect.height;
  if (!(size > 0)) return 50;
  return ((sideBySide ? point.x - rect.left : point.y - rect.top) / size) * 100;
}

export function snapToPoint(value, points = SNAP_POINTS, threshold = 3) {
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

function browserStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export class FestivalHubSplitPane {
  constructor(container = null, options = {}) {
    this.container = container;
    this.handle = null;
    this.min = options.min ?? 20;
    this.max = options.max ?? 80;
    this.step = options.step ?? 5;
    this.bigStep = options.bigStep ?? 10;
    this.snapThreshold = options.snapThreshold ?? 3;
    this.names = options.names ?? ['First pane', 'Second pane'];
    this.storage = options.storage === undefined ? browserStorage() : options.storage;
    this.storageKey = options.storageKey ?? STORAGE_KEY;
    this.onChange = options.onChange ?? null;
    this.ratio = round2(clamp(Number(options.ratio ?? 50), this.min, this.max));
    this.orientation = ORIENTATIONS.includes(options.orientation) ? options.orientation : 'horizontal';
    this.hiddenPane = null;
    this.narrow = false;
    this.dragging = false;
  }

  // Phones always get stacked panes, whatever orientation was saved.
  get layout() {
    return this.narrow ? 'vertical' : this.orientation;
  }

  // First pane size as drawn: a hidden pane counts as 0 and the other one as 100.
  get visibleRatio() {
    if (this.hiddenPane === 'first') return 0;
    if (this.hiddenPane === 'second') return 100;
    return this.ratio;
  }

  setRatio(percentage, { snap = false } = {}) {
    let value = Number(percentage);
    if (!Number.isFinite(value)) return this.ratio;
    value = clamp(value, this.min, this.max);
    if (snap) value = clamp(snapToPoint(value, SNAP_POINTS, this.snapThreshold), this.min, this.max);
    this.ratio = round2(value);
    this.hiddenPane = null;
    this.apply();
    return this.ratio;
  }

  toggleOrientation() {
    this.orientation = this.orientation === 'horizontal' ? 'vertical' : 'horizontal';
    this.apply();
    return this.orientation;
  }

  // Hiding the pane that is already hidden shows it again with the old split.
  togglePane(which) {
    if (!PANES.includes(which)) return this.hiddenPane;
    this.hiddenPane = this.hiddenPane === which ? null : which;
    this.apply();
    return this.hiddenPane;
  }

  setNarrow(narrow) {
    this.narrow = Boolean(narrow);
    this.apply();
  }

  reset() {
    this.ratio = 50;
    this.hiddenPane = null;
    this.apply();
  }

  // Window splitter keys. Returns true when the key changed something.
  handleKey(key, { shift = false } = {}) {
    const amount = shift ? this.bigStep : this.step;
    if (key === 'ArrowLeft' || key === 'ArrowUp') this.setRatio(this.visibleRatio - amount);
    else if (key === 'ArrowRight' || key === 'ArrowDown') this.setRatio(this.visibleRatio + amount);
    else if (key === 'Home') this.setRatio(this.min);
    else if (key === 'End') this.setRatio(this.max);
    else if (key === 'Enter') this.togglePane(this.hiddenPane ?? 'first');
    else return false;
    return true;
  }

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
      const ratio = pointerToRatio({ x: event.clientX, y: event.clientY }, rect, this.layout);
      // Shift while dragging skips the snap points for a free position.
      this.setRatio(ratio, { snap: !event.shiftKey });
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
      this.reset();
      this.saveLayoutState();
    });
    this.apply();
    return this;
  }

  saveLayoutState() {
    if (!this.storage) return false;
    try {
      this.storage.setItem(this.storageKey, JSON.stringify({ ratio: this.ratio, orientation: this.orientation, hiddenPane: this.hiddenPane }));
      return true;
    } catch {
      return false;
    }
  }

  // Anything missing or out of range in the saved layout falls back to a safe value.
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
    this.hiddenPane = PANES.includes(saved.hiddenPane) ? saved.hiddenPane : null;
    this.apply();
    return true;
  }

  apply() {
    const ratio = this.visibleRatio;
    if (this.container) {
      this.container.style.setProperty('--split-ratio', String(ratio));
      this.container.dataset.orientation = this.layout;
      this.container.dataset.hidden = this.hiddenPane ?? 'none';
      // A hidden pane is out of the tab order and the accessibility tree.
      this.container.querySelectorAll('[data-pane]').forEach((pane) => {
        pane.inert = pane.dataset.pane === this.hiddenPane;
      });
    }
    if (this.handle) {
      const first = Math.round(ratio);
      this.handle.setAttribute('aria-valuenow', String(first));
      this.handle.setAttribute('aria-valuetext', `${this.names[0]} ${first}%, ${this.names[1]} ${100 - first}%`);
      // Panes side by side are split by an upright bar.
      this.handle.setAttribute('aria-orientation', this.layout === 'horizontal' ? 'vertical' : 'horizontal');
    }
    this.onChange?.(this);
  }
}

function initSplitPage() {
  const $ = (id) => document.getElementById(id);
  const container = $('splitDock');
  if (!container) return;
  const narrowQuery = window.matchMedia('(max-width: 640px)');
  const announce = (text) => { $('splitStatus').textContent = text; };

  const syncControls = (split) => {
    const first = Math.round(split.visibleRatio);
    $('splitReadout').textContent = `${first} / ${100 - first}`;
    $('orientationSwitch').setAttribute('aria-checked', String(split.layout === 'vertical'));
    $('orientationSwitch').disabled = split.narrow;
    $('narrowNote').hidden = !split.narrow;
    $('hideLineup').setAttribute('aria-pressed', String(split.hiddenPane === 'first'));
    $('hideDetails').setAttribute('aria-pressed', String(split.hiddenPane === 'second'));
  };

  const split = new FestivalHubSplitPane(container, { names: ['Lineup', 'Set details'], onChange: syncControls });
  split.loadLayoutState();
  split.setNarrow(narrowQuery.matches);
  split.initDrag($('splitGutter'));
  narrowQuery.addEventListener('change', () => split.setNarrow(narrowQuery.matches));

  $('orientationSwitch').addEventListener('click', () => {
    split.toggleOrientation();
    split.saveLayoutState();
    announce(split.orientation === 'vertical' ? 'Panes stacked.' : 'Panes side by side.');
  });
  $('resetSplit').addEventListener('click', () => {
    split.reset();
    split.saveLayoutState();
    announce('Split reset to 50 / 50.');
  });
  [['hideLineup', 'first', 'Lineup'], ['hideDetails', 'second', 'Set details']].forEach(([id, pane, name]) => {
    $(id).addEventListener('click', () => {
      const hidden = split.togglePane(pane);
      split.saveLayoutState();
      announce(hidden === pane ? `${name} pane hidden.` : `${name} pane shown.`);
    });
  });

  // Lineup list and the details preview.
  const list = $('lineupList');
  const dayFilter = $('dayFilter');
  let selectedId = LINEUP[0].id;

  const renderDetails = () => {
    const set = LINEUP.find((item) => item.id === selectedId);
    $('detailName').textContent = set.name;
    $('detailGenre').textContent = set.genre;
    $('detailStage').textContent = set.stage;
    $('detailWhen').textContent = `${set.day}, ${clockLabel(set.start)} to ${clockLabel(set.end)}`;
    $('detailLength').textContent = setLength(set);
    const clashes = findClashes(set);
    $('clashList').replaceChildren(...clashes.map(({ set: other, overlap }) => {
      const item = document.createElement('li');
      item.textContent = `${other.name} at ${other.stage}, ${clockLabel(other.start)} to ${clockLabel(other.end)} (${overlap} min overlap)`;
      return item;
    }));
    $('noClash').hidden = clashes.length > 0;
    const sameStage = LINEUP.filter((item) => item.stage === set.stage && item.id !== set.id);
    $('stageList').replaceChildren(...sameStage.map((item) => {
      const entry = document.createElement('li');
      entry.textContent = `${item.day}: ${item.name}, ${clockLabel(item.start)} to ${clockLabel(item.end)}`;
      return entry;
    }));
  };

  const renderList = () => {
    const day = dayFilter.value;
    const shown = LINEUP.filter((item) => day === 'all' || item.day === day)
      .sort((a, b) => a.day.localeCompare(b.day) || toMinutes(a.start) - toMinutes(b.start));
    list.replaceChildren(...shown.map((item) => {
      const li = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'set-button';
      button.dataset.id = item.id;
      button.setAttribute('aria-pressed', String(item.id === selectedId));
      const name = document.createElement('span');
      name.className = 'set-name';
      name.textContent = item.name;
      const meta = document.createElement('span');
      meta.className = 'set-meta';
      meta.textContent = `${item.stage} | ${item.day} | ${clockLabel(item.start)} to ${clockLabel(item.end)}`;
      button.append(name, meta);
      li.append(button);
      return li;
    }));
    $('lineupCount').textContent = `${shown.length} ${shown.length === 1 ? 'set' : 'sets'}`;
  };

  list.addEventListener('click', (event) => {
    const button = event.target.closest('.set-button');
    if (!button) return;
    selectedId = button.dataset.id;
    list.querySelectorAll('.set-button').forEach((item) => item.setAttribute('aria-pressed', String(item === button)));
    renderDetails();
    announce(`Showing ${LINEUP.find((item) => item.id === selectedId).name}.`);
  });
  dayFilter.addEventListener('change', renderList);

  renderList();
  renderDetails();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initSplitPage);
  else initSplitPage();
}

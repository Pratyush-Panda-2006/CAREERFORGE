// Aura Realm residence dual view: a gallery pane and a details pane with a draggable divider.
// LuxuryRealmsSplitPane holds the split state and only touches the DOM when it gets a dock
// element and a handle, so the logic runs in Node tests without a browser.

export const LAYOUT_KEY = 'aura-realm-split-layout';
export const ORIENTATIONS = ['horizontal', 'vertical'];
// Quarters, halves and the golden ratio. Dragging settles on these unless Shift is held.
export const SNAP_POINTS = [25, 38.2, 50, 61.8, 75];

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const twoDecimals = (value) => Math.round(value * 100) / 100;

// Percent of the dock that the first pane should take for a pointer at (x, y).
// "horizontal" means side by side, so only x counts. The divider's own size is taken out
// so the divider stays centred under the pointer.
export function pointerToPercent(x, y, rect, orientation = 'horizontal', gutter = 0) {
  const sideBySide = orientation === 'horizontal';
  const length = (sideBySide ? rect.width : rect.height) - gutter;
  if (!(length > 0)) return 50;
  const offset = (sideBySide ? x - rect.left : y - rect.top) - gutter / 2;
  return (offset / length) * 100;
}

// Moves value onto the nearest snap point if one is within tolerance, otherwise returns it as is.
export function snapToNearest(value, points = SNAP_POINTS, tolerance = 2.5) {
  let nearest = null;
  for (const point of points) {
    const distance = Math.abs(point - value);
    if (distance <= tolerance && (nearest === null || distance < Math.abs(nearest - value))) nearest = point;
  }
  return nearest ?? value;
}

function browserStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export class LuxuryRealmsSplitPane {
  constructor(dock = null, options = {}) {
    this.dock = dock;
    this.handle = null;
    this.min = options.min ?? 15;
    this.max = options.max ?? 85;
    this.step = options.step ?? 5;
    this.largeStep = options.largeStep ?? 10;
    this.snapPoints = options.snapPoints ?? SNAP_POINTS;
    this.snapTolerance = options.snapTolerance ?? 2.5;
    this.names = options.names ?? ['First pane', 'Second pane'];
    this.storage = options.storage === undefined ? browserStorage() : options.storage;
    this.storageKey = options.storageKey ?? LAYOUT_KEY;
    this.onUpdate = options.onUpdate ?? null;
    this.ratio = twoDecimals(clamp(options.ratio ?? 50, this.min, this.max));
    this.orientation = ORIENTATIONS.includes(options.orientation) ? options.orientation : 'horizontal';
    this.folded = null;
    this.stacked = false;
    this.drag = null;
  }

  // Small screens always stack the panes; the saved orientation comes back on a wider window.
  get layout() {
    return this.stacked ? 'vertical' : this.orientation;
  }

  // What the first pane actually gets on screen. A folded pane counts as 0 or 100.
  get visibleRatio() {
    if (this.folded === 'first') return 0;
    if (this.folded === 'second') return 100;
    return this.ratio;
  }

  get isDragging() {
    return this.drag !== null;
  }

  setRatio(percentage, { snap = false } = {}) {
    const value = Number(percentage);
    if (!Number.isFinite(value)) return this.ratio;
    let next = clamp(value, this.min, this.max);
    if (snap) next = clamp(snapToNearest(next, this.snapPoints, this.snapTolerance), this.min, this.max);
    this.ratio = twoDecimals(next);
    this.folded = null;
    this.render();
    return this.ratio;
  }

  resetRatio() {
    return this.setRatio(50);
  }

  // Folding the pane that is already folded opens it again at the old ratio.
  fold(which) {
    if (which !== 'first' && which !== 'second') return this.folded;
    this.folded = this.folded === which ? null : which;
    this.render();
    return this.folded;
  }

  toggleOrientation() {
    this.orientation = this.orientation === 'horizontal' ? 'vertical' : 'horizontal';
    this.render();
    return this.orientation;
  }

  setStacked(stacked) {
    this.stacked = Boolean(stacked);
    this.render();
  }

  // Window splitter keyboard model. Returns true when the key did something.
  handleKey(key, { shift = false } = {}) {
    const amount = shift ? this.largeStep : this.step;
    if (key === 'ArrowLeft' || key === 'ArrowUp') this.setRatio(Math.max(this.visibleRatio, this.min) - amount);
    else if (key === 'ArrowRight' || key === 'ArrowDown') this.setRatio(Math.min(this.visibleRatio, this.max) + amount);
    else if (key === 'Home') this.setRatio(this.min);
    else if (key === 'End') this.setRatio(this.max);
    else if (key === 'Enter') this.fold(this.folded ?? 'first');
    else return false;
    return true;
  }

  startDrag() {
    this.drag = { ratio: this.ratio, folded: this.folded };
    this.dock?.classList.add('is-dragging');
  }

  dragTo(x, y, rect, { free = false } = {}) {
    if (!this.drag) return this.ratio;
    const gutter = this.handle?.getBoundingClientRect ? this.gutterSize() : 0;
    return this.setRatio(pointerToPercent(x, y, rect, this.layout, gutter), { snap: !free });
  }

  // Ends a drag. Cancelling (Escape) puts back the split from before the drag started.
  endDrag({ cancel = false } = {}) {
    if (!this.drag) return false;
    const before = this.drag;
    this.drag = null;
    this.dock?.classList.remove('is-dragging');
    if (cancel) {
      this.ratio = before.ratio;
      this.folded = before.folded;
      this.render();
      return false;
    }
    this.saveLayoutState();
    return true;
  }

  gutterSize() {
    const box = this.handle.getBoundingClientRect();
    return this.layout === 'horizontal' ? box.width : box.height;
  }

  // Hooks pointer dragging, keyboard resizing and double click reset onto the divider.
  initDrag(handle) {
    this.handle = handle;
    handle.setAttribute('role', 'separator');
    handle.setAttribute('tabindex', '0');
    handle.setAttribute('aria-valuemin', '0');
    handle.setAttribute('aria-valuemax', '100');

    handle.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || !this.dock) return;
      event.preventDefault();
      handle.setPointerCapture?.(event.pointerId);
      handle.focus?.();
      this.startDrag();
    });
    handle.addEventListener('pointermove', (event) => {
      if (!this.drag) return;
      this.dragTo(event.clientX, event.clientY, this.dock.getBoundingClientRect(), { free: event.shiftKey });
    });
    const finish = () => this.endDrag();
    handle.addEventListener('pointerup', finish);
    handle.addEventListener('pointercancel', finish);
    handle.addEventListener('lostpointercapture', finish);
    handle.addEventListener('keydown', (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === 'Escape' && this.drag) {
        event.preventDefault();
        this.endDrag({ cancel: true });
        return;
      }
      if (this.handleKey(event.key, { shift: event.shiftKey })) {
        event.preventDefault();
        this.saveLayoutState();
      }
    });
    handle.addEventListener('dblclick', () => {
      this.resetRatio();
      this.saveLayoutState();
    });
    this.render();
    return this;
  }

  saveLayoutState() {
    if (!this.storage) return false;
    try {
      const state = { ratio: this.ratio, orientation: this.orientation, folded: this.folded };
      this.storage.setItem(this.storageKey, JSON.stringify(state));
      return true;
    } catch {
      return false;
    }
  }

  // Reads a saved layout back. Bad or missing values leave the current ones alone.
  restoreLayoutState() {
    if (!this.storage) return false;
    let saved;
    try {
      saved = JSON.parse(this.storage.getItem(this.storageKey));
    } catch {
      return false;
    }
    if (!saved || typeof saved !== 'object') return false;
    if (Number.isFinite(saved.ratio)) this.ratio = twoDecimals(clamp(saved.ratio, this.min, this.max));
    if (ORIENTATIONS.includes(saved.orientation)) this.orientation = saved.orientation;
    this.folded = saved.folded === 'first' || saved.folded === 'second' ? saved.folded : null;
    this.render();
    return true;
  }

  render() {
    const shown = this.visibleRatio;
    if (this.dock) {
      this.dock.style.setProperty('--ratio', String(shown));
      this.dock.dataset.orientation = this.layout;
      this.dock.dataset.folded = this.folded ?? 'none';
      for (const pane of this.dock.querySelectorAll('[data-pane]')) pane.inert = pane.dataset.pane === this.folded;
    }
    if (this.handle) {
      const first = Math.round(shown);
      this.handle.setAttribute('aria-valuenow', String(first));
      this.handle.setAttribute('aria-valuetext', `${this.names[0]} ${first}%, ${this.names[1]} ${100 - first}%`);
      // Panes side by side are split by an upright bar, so the separator is vertical.
      this.handle.setAttribute('aria-orientation', this.layout === 'horizontal' ? 'vertical' : 'horizontal');
    }
    this.onUpdate?.(this);
  }
}

// Residences and rooms shown in the panes. Names, sizes and nightly rates match the booking
// section on the Aura Realm main page (illustrative demo rates, nothing is booked here).
export const RESIDENCES = [
  {
    id: 'overwater',
    name: 'Overwater Horizon Villa',
    place: 'Maldives lagoon',
    summary: 'Suspended over turquoise water with direct reef access and a sunset master observatory.',
    facts: { Bedrooms: '4', 'Floor area': '650 m²', 'Nightly from': '$14,500', Butler: '24/7' },
    highlights: ['Direct lagoon access', '18 m glass-bottom pool', 'Sunset master observatory'],
    rooms: [
      { scene: 'lagoon', title: 'Lagoon deck', note: 'Steps straight down to the reef.' },
      { scene: 'pool', title: 'Glass-bottom pool', note: 'Eighteen metres over open water.' },
      { scene: 'suite', title: 'Master observatory', note: 'Sunset side, retractable roof.' },
      { scene: 'terrace', title: 'Infinity terrace', note: 'Breakfast served on the water.' }
    ]
  },
  {
    id: 'royal',
    name: 'Royal Atoll Pavilion Estate',
    place: 'Beachfront peninsula',
    summary: 'A secluded peninsula with a private wine cellar, an open-air wellness pavilion and a catamaran.',
    facts: { Bedrooms: '6', 'Floor area': '1,200 m²', 'Nightly from': '$28,000', Beach: 'Private' },
    highlights: ['Private white sand beach', 'Subterranean wine cellar', 'Private 42 ft catamaran'],
    rooms: [
      { scene: 'beach', title: 'White sand beach', note: 'Only reachable from the estate.' },
      { scene: 'cellar', title: 'Wine cellar', note: 'Below the main pavilion.' },
      { scene: 'suite', title: 'Pavilion suite', note: 'Opens onto the wellness lawn.' }
    ]
  },
  {
    id: 'coral',
    name: 'Presidential Coral Sanctuary',
    place: 'Full atoll buyout',
    summary: 'The whole atoll to yourself, with two helipads and a dining room under the sea.',
    facts: { Bedrooms: '9', 'Floor area': '2,400 m²', 'Nightly from': '$45,000', Helipads: '2' },
    highlights: ['Twin on-island helipads', 'Underwater dining room', 'Complete atoll exclusivity'],
    rooms: [
      { scene: 'helipad', title: 'North helipad', note: 'Where helicopter arrivals touch down.' },
      { scene: 'dining', title: 'Underwater dining', note: 'A table set below the reef.' },
      { scene: 'terrace', title: 'Sanctuary terrace', note: 'Faces the outer reef.' },
      { scene: 'lagoon', title: 'House reef', note: 'Snorkel trail from the main jetty.' }
    ]
  }
];

function initDualView() {
  const $ = (id) => document.getElementById(id);
  const dock = $('dock');
  if (!dock) return;
  const narrow = globalThis.matchMedia('(max-width: 640px)');
  const say = (text) => { $('status').textContent = text; };
  let residence = RESIDENCES[0];
  let roomIndex = 0;

  const sync = (split) => {
    const first = Math.round(split.visibleRatio);
    $('readout').textContent = `${first} / ${100 - first}`;
    $('orientation').setAttribute('aria-checked', String(split.layout === 'vertical'));
    $('orientation').disabled = split.stacked;
    $('narrow-note').hidden = !split.stacked;
    $('fold-gallery').setAttribute('aria-pressed', String(split.folded === 'first'));
    $('fold-details').setAttribute('aria-pressed', String(split.folded === 'second'));
  };

  const split = new LuxuryRealmsSplitPane(dock, { names: ['Gallery', 'Details'], onUpdate: sync });
  split.restoreLayoutState();
  split.setStacked(narrow.matches);
  split.initDrag($('divider'));
  narrow.addEventListener('change', () => split.setStacked(narrow.matches));

  $('orientation').addEventListener('click', () => {
    split.toggleOrientation();
    split.saveLayoutState();
    say(split.orientation === 'vertical' ? 'Gallery above details.' : 'Gallery and details side by side.');
  });
  $('reset').addEventListener('click', () => {
    split.resetRatio();
    split.saveLayoutState();
    say('Split back to 50 / 50.');
  });
  for (const [id, which, name] of [['fold-gallery', 'first', 'Gallery'], ['fold-details', 'second', 'Details']]) {
    $(id).addEventListener('click', () => {
      const folded = split.fold(which);
      split.saveLayoutState();
      say(folded === which ? `${name} folded away.` : `${name} shown again.`);
    });
  }

  const showRoom = (index) => {
    roomIndex = index;
    const room = residence.rooms[index];
    $('plate-art').dataset.scene = room.scene;
    $('plate-title').textContent = room.title;
    $('plate-note').textContent = room.note;
    $('plate-count').textContent = `${index + 1} of ${residence.rooms.length}`;
    $('thumbs').querySelectorAll('button').forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
  };

  const showResidence = (id) => {
    residence = RESIDENCES.find((item) => item.id === id) ?? RESIDENCES[0];
    $('residence-name').textContent = residence.name;
    $('residence-place').textContent = residence.place;
    $('residence-summary').textContent = residence.summary;
    $('facts').replaceChildren(...Object.entries(residence.facts).map(([term, value]) => {
      const row = document.createElement('div');
      const dt = document.createElement('dt');
      const dd = document.createElement('dd');
      dt.textContent = term;
      dd.textContent = value;
      row.append(dt, dd);
      return row;
    }));
    $('highlights').replaceChildren(...residence.highlights.map((text) => {
      const item = document.createElement('li');
      item.textContent = text;
      return item;
    }));
    $('thumbs').replaceChildren(...residence.rooms.map((room, i) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'thumb';
      button.dataset.scene = room.scene;
      button.setAttribute('aria-pressed', 'false');
      const label = document.createElement('span');
      label.textContent = room.title;
      button.append(label);
      button.addEventListener('click', () => showRoom(i));
      return button;
    }));
    showRoom(0);
  };

  $('residence').addEventListener('change', (event) => {
    showResidence(event.target.value);
    say(`Showing ${residence.name}.`);
  });
  $('thumbs').addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const count = residence.rooms.length;
    const next = (roomIndex + (event.key === 'ArrowRight' ? 1 : -1) + count) % count;
    showRoom(next);
    $('thumbs').querySelectorAll('button')[next].focus();
  });
  showResidence($('residence').value);
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initDualView);
  else initDualView();
}

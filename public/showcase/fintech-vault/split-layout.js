// Fintech Vault - Resizable split-pane dock.
// FintechVaultSplitPane keeps the ratio, orientation and collapsed pane, and only touches the
// DOM through the container and handle it is given, so the logic runs in Node tests.

export const STORAGE_KEY = 'fintech-vault-split-layout';
export const ORIENTATIONS = ['horizontal', 'vertical'];
export const SNAP_POINTS = [30, 50, 70];

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const round1 = (value) => Math.round(value * 10) / 10;

// Where the pointer sits inside the container, as a percent along the split axis.
// "horizontal" means the panes sit side by side, so only x matters.
export function pointerToRatio(point, rect, orientation = 'horizontal') {
  const sideBySide = orientation === 'horizontal';
  const length = sideBySide ? rect.width : rect.height;
  if (!(length > 0)) return 50;
  const offset = sideBySide ? point.x - rect.left : point.y - rect.top;
  return (offset / length) * 100;
}

// Moves a ratio onto the nearest snap point when it is within `distance` percent of one.
export function snapToPoint(value, points = SNAP_POINTS, distance = 4) {
  let best = value;
  let bestGap = distance;
  for (const point of points) {
    const gap = Math.abs(point - value);
    if (gap <= bestGap) {
      best = point;
      bestGap = gap;
    }
  }
  return best;
}

function browserStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export class FintechVaultSplitPane {
  constructor(container = null, options = {}) {
    this.container = container;
    this.handle = null;
    this.min = options.min ?? 15;
    this.max = options.max ?? 85;
    this.step = options.step ?? 5;
    this.bigStep = options.bigStep ?? 15;
    this.snapPoints = options.snapPoints ?? SNAP_POINTS;
    this.snapDistance = options.snapDistance ?? 4;
    this.names = options.names ?? ['First pane', 'Second pane'];
    this.storage = options.storage === undefined ? browserStorage() : options.storage;
    this.storageKey = options.storageKey ?? STORAGE_KEY;
    this.onChange = options.onChange ?? null;
    this.ratio = round1(clamp(Number(options.ratio ?? 50), this.min, this.max));
    this.orientation = ORIENTATIONS.includes(options.orientation) ? options.orientation : 'horizontal';
    this.collapsed = null;
    this.compact = false;
    this.dragging = false;
  }

  // Narrow screens always stack, whatever orientation the user picked.
  get activeOrientation() {
    return this.compact ? 'vertical' : this.orientation;
  }

  // Size of the first pane as drawn: 0 or 100 while a pane is hidden.
  get visibleRatio() {
    if (this.collapsed === 'first') return 0;
    if (this.collapsed === 'second') return 100;
    return this.ratio;
  }

  setRatio(percentage, { snap = false } = {}) {
    const value = Number(percentage);
    if (percentage === null || percentage === '' || !Number.isFinite(value)) return this.ratio;
    let next = clamp(value, this.min, this.max);
    if (snap) next = clamp(snapToPoint(next, this.snapPoints, this.snapDistance), this.min, this.max);
    this.ratio = round1(next);
    this.collapsed = null;
    this.render();
    return this.ratio;
  }

  toggleOrientation() {
    this.orientation = this.orientation === 'horizontal' ? 'vertical' : 'horizontal';
    this.render();
    return this.orientation;
  }

  // Hiding the pane that is already hidden brings back the previous split.
  collapse(which) {
    if (which !== 'first' && which !== 'second') return this.collapsed;
    this.collapsed = this.collapsed === which ? null : which;
    this.render();
    return this.collapsed;
  }

  setCompact(compact) {
    this.compact = Boolean(compact);
    this.render();
  }

  reset() {
    this.ratio = 50;
    this.collapsed = null;
    this.render();
  }

  // Window splitter keyboard pattern. Returns true when the key did something.
  handleKey(key, { shift = false } = {}) {
    const amount = shift ? this.bigStep : this.step;
    if (key === 'ArrowLeft' || key === 'ArrowUp') this.setRatio(this.visibleRatio - amount);
    else if (key === 'ArrowRight' || key === 'ArrowDown') this.setRatio(this.visibleRatio + amount);
    else if (key === 'Home') this.setRatio(this.min);
    else if (key === 'End') this.setRatio(this.max);
    else if (key === 'Enter') this.collapse(this.collapsed ?? 'first');
    else return false;
    return true;
  }

  // Turns `handle` into a focusable separator: pointer drag with snapping, keyboard resizing
  // and double click to reset. Every finished change is saved.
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
      const ratio = pointerToRatio({ x: event.clientX, y: event.clientY }, rect, this.activeOrientation);
      this.setRatio(ratio, { snap: !event.shiftKey });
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
    this.render();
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

  // Restores what it can from storage. Bad or missing values keep their current setting.
  loadLayoutState() {
    if (!this.storage) return false;
    let state;
    try {
      state = JSON.parse(this.storage.getItem(this.storageKey));
    } catch {
      return false;
    }
    if (!state || typeof state !== 'object') return false;
    if (Number.isFinite(state.ratio)) this.ratio = round1(clamp(state.ratio, this.min, this.max));
    if (ORIENTATIONS.includes(state.orientation)) this.orientation = state.orientation;
    this.collapsed = state.collapsed === 'first' || state.collapsed === 'second' ? state.collapsed : null;
    this.render();
    return true;
  }

  render() {
    const shown = this.visibleRatio;
    if (this.container) {
      this.container.style.setProperty('--split-ratio', String(shown));
      this.container.dataset.orientation = this.activeOrientation;
      this.container.dataset.collapsed = this.collapsed ?? 'none';
      // A hidden pane must not keep focusable content in the tab order.
      this.container.querySelectorAll('[data-pane]').forEach((pane) => {
        pane.inert = pane.dataset.pane === this.collapsed;
      });
    }
    if (this.handle) {
      const first = Math.round(shown);
      this.handle.setAttribute('aria-valuenow', String(first));
      this.handle.setAttribute('aria-valuetext', `${this.names[0]} ${first}%, ${this.names[1]} ${100 - first}%`);
      // Panes side by side are divided by an upright bar, so the separator itself is vertical.
      this.handle.setAttribute('aria-orientation', this.activeOrientation === 'horizontal' ? 'vertical' : 'horizontal');
    }
    this.onChange?.(this);
  }
}

// Sample statement for the demo panes. Amounts are in cents so totals add up exactly.
export const SAMPLE_TRANSACTIONS = [
  { id: 't1', date: '2026-11-02', name: 'Monthly pay (sample)', category: 'Income', method: 'Bank transfer', cents: 240000 },
  { id: 't2', date: '2026-11-03', name: 'Corner grocer', category: 'Groceries', method: 'Debit card', cents: -6420 },
  { id: 't3', date: '2026-11-05', name: 'Transit pass', category: 'Transport', method: 'Debit card', cents: -3000 },
  { id: 't4', date: '2026-11-08', name: 'Rent share', category: 'Housing', method: 'Bank transfer', cents: -85000 },
  { id: 't5', date: '2026-11-11', name: 'Farmers market', category: 'Groceries', method: 'Cash', cents: -2215 },
  { id: 't6', date: '2026-11-14', name: 'Phone plan', category: 'Bills', method: 'Direct debit', cents: -2500 },
  { id: 't7', date: '2026-11-18', name: 'Refund from bookshop', category: 'Income', method: 'Debit card', cents: 1899 },
  { id: 't8', date: '2026-11-21', name: 'Cinema night', category: 'Leisure', method: 'Debit card', cents: -1850 },
];

export function formatCents(cents) {
  const sign = cents < 0 ? '-' : cents > 0 ? '+' : '';
  const value = (Math.abs(cents) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${sign}$${value}`;
}

// Totals for the details pane. Spending per category is sorted biggest first.
export function summarizeTransactions(list) {
  let incoming = 0;
  let outgoing = 0;
  const byCategory = new Map();
  for (const tx of list) {
    if (tx.cents >= 0) {
      incoming += tx.cents;
    } else {
      outgoing += -tx.cents;
      byCategory.set(tx.category, (byCategory.get(tx.category) ?? 0) - tx.cents);
    }
  }
  const spending = [...byCategory].map(([category, cents]) => ({ category, cents })).sort((a, b) => b.cents - a.cents);
  return { incoming, outgoing, net: incoming - outgoing, spending };
}

function initPage() {
  const $ = (id) => document.getElementById(id);
  const container = $('split');
  if (!container) return;
  const narrow = globalThis.matchMedia?.('(max-width: 720px)');
  const say = (text) => {
    $('status').textContent = text;
  };

  const syncToolbar = (split) => {
    const first = Math.round(split.visibleRatio);
    $('readout').textContent = `${first} / ${100 - first}`;
    $('orientation').setAttribute('aria-checked', String(split.activeOrientation === 'vertical'));
    $('orientation').disabled = split.compact;
    $('narrow-note').hidden = !split.compact;
    $('toggle-first').setAttribute('aria-pressed', String(split.collapsed === 'first'));
    $('toggle-first').textContent = split.collapsed === 'first' ? 'Show statement' : 'Hide statement';
    $('toggle-second').setAttribute('aria-pressed', String(split.collapsed === 'second'));
    $('toggle-second').textContent = split.collapsed === 'second' ? 'Show details' : 'Hide details';
  };

  const split = new FintechVaultSplitPane(container, { names: ['Statement', 'Details'], onChange: syncToolbar });
  split.loadLayoutState();
  split.setCompact(Boolean(narrow?.matches));
  split.initDrag($('gutter'));
  narrow?.addEventListener?.('change', () => split.setCompact(narrow.matches));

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
  [['toggle-first', 'first', 'Statement'], ['toggle-second', 'second', 'Details']].forEach(([id, which, name]) => {
    $(id).addEventListener('click', () => {
      const hidden = split.collapse(which) === which;
      split.saveLayoutState();
      say(`${name} pane ${hidden ? 'hidden' : 'shown'}.`);
    });
  });

  // Statement and details content.
  const dateText = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  let selectedId = SAMPLE_TRANSACTIONS[0].id;

  const filter = $('category-filter');
  [...new Set(SAMPLE_TRANSACTIONS.map((tx) => tx.category))].sort().forEach((category) => {
    filter.append(new Option(category, category));
  });

  const shownTransactions = () => SAMPLE_TRANSACTIONS.filter((tx) => filter.value === 'all' || tx.category === filter.value);

  const renderDetails = () => {
    const tx = SAMPLE_TRANSACTIONS.find((item) => item.id === selectedId);
    $('detail-title').textContent = tx ? tx.name : 'Pick a transaction';
    $('detail-date').textContent = tx ? dateText(tx.date) : '--';
    $('detail-category').textContent = tx ? tx.category : '--';
    $('detail-amount').textContent = tx ? formatCents(tx.cents) : '--';
    $('detail-amount').className = tx ? (tx.cents < 0 ? 'is-out' : 'is-in') : '';
    $('detail-method').textContent = tx ? tx.method : '--';

    const summary = summarizeTransactions(shownTransactions());
    $('total-in').textContent = formatCents(summary.incoming);
    $('total-out').textContent = formatCents(-summary.outgoing);
    $('total-net').textContent = formatCents(summary.net);
    const largest = summary.spending[0]?.cents || 1;
    $('category-bars').replaceChildren(...summary.spending.map(({ category, cents }) => {
      const item = document.createElement('li');
      const label = document.createElement('span');
      label.textContent = category;
      const bar = document.createElement('span');
      bar.className = 'bar';
      bar.setAttribute('aria-hidden', 'true');
      const fill = document.createElement('span');
      fill.className = 'fill';
      fill.style.width = `${(cents / largest) * 100}%`;
      bar.append(fill);
      const value = document.createElement('span');
      value.className = 'bar-value';
      value.textContent = formatCents(-cents);
      item.append(label, bar, value);
      return item;
    }));
    if (!summary.spending.length) {
      const empty = document.createElement('li');
      empty.className = 'empty';
      empty.textContent = 'No spending in this view.';
      $('category-bars').append(empty);
    }
  };

  const renderList = () => {
    const rows = shownTransactions().map((tx) => {
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'tx-row';
      button.dataset.id = tx.id;
      button.setAttribute('aria-pressed', String(tx.id === selectedId));
      const name = document.createElement('span');
      name.className = 'tx-name';
      name.textContent = tx.name;
      const meta = document.createElement('span');
      meta.className = 'tx-meta';
      meta.textContent = `${dateText(tx.date)} · ${tx.category}`;
      const amount = document.createElement('span');
      amount.className = `tx-amount ${tx.cents < 0 ? 'is-out' : 'is-in'}`;
      amount.textContent = formatCents(tx.cents);
      button.append(name, meta, amount);
      item.append(button);
      return item;
    });
    $('tx-list').replaceChildren(...rows);
  };

  $('tx-list').addEventListener('click', (event) => {
    const row = event.target.closest('.tx-row');
    if (!row) return;
    selectedId = row.dataset.id;
    $('tx-list').querySelectorAll('.tx-row').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.id === selectedId));
    });
    renderDetails();
  });

  filter.addEventListener('change', () => {
    const shown = shownTransactions();
    if (!shown.some((tx) => tx.id === selectedId)) selectedId = shown[0]?.id ?? null;
    renderList();
    renderDetails();
    say(`${shown.length} sample ${shown.length === 1 ? 'entry' : 'entries'} shown.`);
  });

  renderList();
  renderDetails();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initPage);
  else initPage();
}

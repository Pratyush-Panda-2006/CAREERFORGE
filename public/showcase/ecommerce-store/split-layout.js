/**
 * Nexus Store - Split view compare dock
 * Issue #4572 - NSoC '26
 * A resizable two-pane container (one product preview per side) with a draggable divider,
 * orientation toggle, ratio snapping, collapsible panes and a saved layout. A small compare
 * helper marks which product wins on price, rating, reviews and stock.
 * The class only touches the page through the container and handle it is given, so it runs in Node.
 */

export const LAYOUT_STORAGE_KEY = 'ecommerce-store-split-layout';
export const PICKS_STORAGE_KEY = 'ecommerce-store-split-picks';
export const ORIENTATIONS = ['horizontal', 'vertical'];
export const SNAP_RATIOS = [30, 40, 50, 60, 70];

export const clampRatio = (value, min, max) => Math.min(max, Math.max(min, value));
const tidy = (value) => Math.round(value * 100) / 100;

// Share of the container (in percent) that sits before the pointer. "horizontal" means the
// panes sit side by side, so only x counts; "vertical" stacks them, so only y counts.
export function pointerToRatio(clientX, clientY, rect, orientation = 'horizontal') {
  const sideBySide = orientation === 'horizontal';
  const length = sideBySide ? rect.width : rect.height;
  if (!(length > 0)) return 50;
  const offset = sideBySide ? clientX - rect.left : clientY - rect.top;
  return (offset / length) * 100;
}

// Pulls a ratio onto the closest snap point when it is within `threshold` percent of it.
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

// Catalog entries from the main store page (script.js), trimmed to what the preview shows.
export const COMPARE_PRODUCTS = [
  { id: 'p1', name: 'CyberDeck Pro Mechanical', category: 'Keyboards', brand: 'Nexus Lab', price: 249, rating: 4.9, reviews: 72, connectivity: 'Tri-Mode Wireless', stock: 'In Stock', inStock: true,
    desc: 'Wireless split ergonomic keyboard with hot-swappable sockets, south-facing RGB, an OLED status screen and a CNC aluminium chassis.',
    specs: ['Tri-Mode: 2.4G / BT 5.2 / USB-C', '4,000 mAh Li-ion (200 hrs)', 'QMK & VIA fully programmable', 'Poron gasket acoustic mount'] },
  { id: 'p2', name: 'Acoustic Pulse ANC Headset', category: 'Audio', brand: 'Vortex Audio', price: 199, rating: 4.8, reviews: 46, connectivity: 'Wireless 2.4GHz', stock: 'Only 3 Left', inStock: true,
    desc: 'Active noise cancelling studio headphones with 50 mm beryllium drivers and a broadcast grade microphone.',
    specs: ['40dB hybrid active noise cancel', '55-hour continuous playback', 'Lossless 2.4GHz + dual BT 5.3', 'Built-in 32-bit quad DAC'] },
  { id: 'p3', name: 'Horizon 32" Curved OLED', category: 'Monitors', brand: 'Apex Vision', price: 899, rating: 4.9, reviews: 30, connectivity: 'USB-C / Wired', stock: 'In Stock', inStock: true,
    desc: '1800R curved 4K quantum-dot OLED at 240Hz with 0.03 ms response, 99% DCI-P3 and a 90W USB-C single cable dock.',
    specs: ['3840 x 2160 UHD @ 240Hz', '0.03ms (GtG) pixel response', '99% DCI-P3 & Delta E < 1', '90W USB-C + dual HDMI 2.1'] },
  { id: 'p4', name: 'Nexus Neo 65% Low-Profile', category: 'Keyboards', brand: 'Nexus Lab', price: 149, rating: 4.7, reviews: 54, connectivity: 'Bluetooth 5.3', stock: 'In Stock', inStock: true,
    desc: 'Ultra-thin mechanical keyboard with low-profile optical switches, PBT shine-through keycaps and an aluminium top.',
    specs: ['Bluetooth 5.3 low latency', '120h operating time', 'Ultra-slim 12mm profile', 'CNC anodized aluminium top'] },
  { id: 'p5', name: 'Vortex Reference Studio Monitors', category: 'Audio', brand: 'Vortex Audio', price: 349, rating: 4.6, reviews: 28, connectivity: 'USB-C / Wired', stock: 'In Stock', inStock: true,
    desc: 'Active bi-amplified studio reference speakers with DSP room correction and balanced TRS inputs.',
    specs: ['100W class-D bi-amplified', '38Hz to 24kHz flat response', 'Integrated 32-bit DSP room EQ', 'XLR, 1/4" TRS & USB-C DAC'] },
  { id: 'p6', name: 'Apex UltraWide 49" 240Hz', category: 'Monitors', brand: 'Apex Vision', price: 1199, rating: 4.9, reviews: 19, connectivity: 'USB-C / Wired', stock: 'Backorder', inStock: false,
    desc: 'Super ultrawide 32:9 dual QHD curved monitor with 1000R curvature and a built-in KVM switch.',
    specs: ['5120 x 1440 dual QHD @ 240Hz', '0.03ms GtG response time', 'Integrated USB-C KVM switch', 'Quantum dot mini-LED 1000 nits'] },
  { id: 'p7', name: 'HyperStream Studio Mic & Arm', category: 'Audio', brand: 'Nexus Lab', price: 179, rating: 4.5, reviews: 39, connectivity: 'USB-C / Wired', stock: 'In Stock', inStock: true,
    desc: '24-bit 192kHz broadcast condenser microphone with two polar patterns and a metal boom arm.',
    specs: ['24-bit / 192kHz studio recording', 'Cardioid & omnidirectional modes', 'Zero-latency 3.5mm headphone jack', 'Plug & play USB-C bus powered'] },
  { id: 'p8', name: 'Keychronix Ergo Alice Custom', category: 'Keyboards', brand: 'Keychronix', price: 289, rating: 4.8, reviews: 33, connectivity: 'Tri-Mode Wireless', stock: 'In Stock', inStock: true,
    desc: 'Ergonomic Alice layout keyboard with a rotary media knob, brass counterweight and gasket mount.',
    specs: ['Tri-Mode: 2.4GHz / BT 5.1 / USB-C', '2.4kg CNC brass weighted case', 'Programmable rotary media dial', 'VIA / QMK full key remapping'] }
];

const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

// Which side wins a numeric row: lower is better for price, higher for the rest.
const winner = (a, b, lowerIsBetter = false) => {
  if (a === b) return 'tie';
  return (a < b) === lowerIsBetter ? 'first' : 'second';
};

// Row by row comparison of two products. `better` is 'first', 'second', 'tie' or null (not ranked).
export function compareProducts(first, second) {
  if (!first || !second) return { rows: [], sameProduct: false, sameCategory: false, priceGap: 0 };
  const rows = [
    { key: 'price', label: 'Price', first: money.format(first.price), second: money.format(second.price), better: winner(first.price, second.price, true) },
    { key: 'rating', label: 'Rating', first: `${first.rating} / 5`, second: `${second.rating} / 5`, better: winner(first.rating, second.rating) },
    { key: 'reviews', label: 'Reviews', first: String(first.reviews), second: String(second.reviews), better: winner(first.reviews, second.reviews) },
    { key: 'stock', label: 'Stock', first: first.stock, second: second.stock, better: first.inStock === second.inStock ? 'tie' : first.inStock ? 'first' : 'second' },
    { key: 'connectivity', label: 'Connection', first: first.connectivity, second: second.connectivity, better: null },
    { key: 'brand', label: 'Brand', first: first.brand, second: second.brand, better: null }
  ];
  return {
    rows,
    sameProduct: first.id === second.id,
    sameCategory: first.category === second.category,
    priceGap: Math.abs(first.price - second.price)
  };
}

function browserStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export class EcommerceStoreSplitPane {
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

  // Narrow screens always stack the panes, whatever orientation was picked.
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

  // Hides one pane. Asking again for the pane that is already hidden brings the old split back.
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

  // Keyboard part of the WAI-ARIA window splitter pattern. Returns true when the key did something.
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

  // Restores a saved layout. Missing or out of range values are ignored or clamped.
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

const DEFAULT_PICKS = { first: 'p1', second: 'p8' };
const findProduct = (id) => COMPARE_PRODUCTS.find((product) => product.id === id) ?? null;

function renderPreview(target, product, comparison, side) {
  const doc = target.ownerDocument;
  const make = (tag, className, text) => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  const title = make('h3', 'product-title', product.name);
  const meta = make('p', 'product-meta', `${product.category} · ${product.brand}`);
  const desc = make('p', 'product-desc', product.desc);

  const table = make('dl', 'compare-rows');
  for (const row of comparison.rows) {
    const wins = row.better === side;
    const item = make('div', wins ? 'compare-row is-better' : 'compare-row');
    const value = make('dd', '', row[side]);
    if (wins) value.append(' ', make('span', 'better-badge', 'Better'));
    item.append(make('dt', '', row.label), value);
    table.append(item);
  }

  const specsHeading = make('h4', 'specs-heading', 'Key specs');
  const specs = make('ul', 'spec-list');
  product.specs.forEach((spec) => specs.append(make('li', '', spec)));

  target.replaceChildren(title, meta, table, desc, specsHeading, specs);
}

function initSplitPage() {
  const $ = (id) => document.getElementById(id);
  const container = $('compareDock');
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
    $('toggleFirst').setAttribute('aria-pressed', String(split.collapsed === 'first'));
    $('toggleSecond').setAttribute('aria-pressed', String(split.collapsed === 'second'));
  };

  const split = new EcommerceStoreSplitPane(container, { paneNames: ['Product A', 'Product B'], storage, onChange: syncControls });
  split.loadLayoutState();
  split.setForceStacked(narrow.matches);
  split.initDrag($('dockDivider'));
  narrow.addEventListener('change', () => split.setForceStacked(narrow.matches));

  // Product picks, restored from the last visit when they are still valid ids.
  const picks = { ...DEFAULT_PICKS };
  try {
    const saved = JSON.parse(storage?.getItem(PICKS_STORAGE_KEY) ?? 'null');
    if (findProduct(saved?.first)) picks.first = saved.first;
    if (findProduct(saved?.second)) picks.second = saved.second;
  } catch {
    // Storage can be blocked or hold junk; the defaults still work.
  }

  const selects = { first: $('firstSelect'), second: $('secondSelect') };
  Object.values(selects).forEach((select) => {
    select.replaceChildren(...COMPARE_PRODUCTS.map((product) => new Option(`${product.name} (${money.format(product.price)})`, product.id)));
  });

  const renderCompare = () => {
    const first = findProduct(picks.first);
    const second = findProduct(picks.second);
    const comparison = compareProducts(first, second);
    selects.first.value = first.id;
    selects.second.value = second.id;
    renderPreview($('firstPreview'), first, comparison, 'first');
    renderPreview($('secondPreview'), second, comparison, 'second');
    try {
      storage?.setItem(PICKS_STORAGE_KEY, JSON.stringify(picks));
    } catch {
      // Ignore quota or privacy mode errors.
    }
    return { first, second, comparison };
  };

  const describe = ({ first, second, comparison }) => {
    if (comparison.sameProduct) return `Both panes show ${first.name}.`;
    const cheaper = comparison.rows[0].better === 'tie' ? 'Same price' : `${comparison.rows[0].better === 'first' ? first.name : second.name} is ${money.format(comparison.priceGap)} cheaper`;
    const note = comparison.sameCategory ? '' : ' Different categories, so specs are not like for like.';
    return `Comparing ${first.name} with ${second.name}. ${cheaper}.${note}`;
  };

  Object.entries(selects).forEach(([side, select]) => {
    select.addEventListener('change', () => {
      picks[side] = select.value;
      say(describe(renderCompare()));
    });
  });

  $('swapProducts').addEventListener('click', () => {
    [picks.first, picks.second] = [picks.second, picks.first];
    say(`Swapped. ${describe(renderCompare())}`);
  });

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

  [['toggleFirst', 'first', 'Product A'], ['toggleSecond', 'second', 'Product B']].forEach(([id, pane, name]) => {
    $(id).addEventListener('click', () => {
      const hidden = split.collapse(pane) === pane;
      split.saveLayoutState();
      say(hidden ? `${name} pane hidden.` : `${name} pane shown.`);
    });
  });

  renderCompare();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initSplitPage);
  else initSplitPage();
}

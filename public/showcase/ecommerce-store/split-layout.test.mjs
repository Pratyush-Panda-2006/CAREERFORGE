import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COMPARE_PRODUCTS,
  EcommerceStoreSplitPane,
  LAYOUT_STORAGE_KEY,
  compareProducts,
  pointerToRatio,
  snapToNearest
} from './split-layout.js';

function memoryStorage(seed = {}) {
  const data = new Map(Object.entries(seed));
  return {
    data,
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value))
  };
}

// Just enough of an element for initDrag: attributes plus real event dispatch.
function fakeHandle() {
  const handle = new EventTarget();
  handle.attrs = {};
  handle.setAttribute = (name, value) => {
    handle.attrs[name] = String(value);
  };
  return handle;
}

// A container with two panes so update() can be checked without a browser.
function fakeContainer() {
  const props = {};
  const panes = [{ dataset: { pane: 'first' }, inert: false }, { dataset: { pane: 'second' }, inert: false }];
  const classes = new Set();
  return {
    props,
    panes,
    classes,
    dataset: {},
    style: { setProperty: (name, value) => { props[name] = value; } },
    classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c) },
    querySelectorAll: () => panes,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1200, height: 700 })
  };
}

function keyEvent(key, extra = {}) {
  const event = new Event('keydown', { cancelable: true });
  return Object.assign(event, { key, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, ...extra });
}

function pointerEvent(type, extra = {}) {
  return Object.assign(new Event(type, { cancelable: true }), { button: 0, pointerId: 1, clientX: 0, clientY: 0, shiftKey: false, ...extra });
}

const makePane = (options = {}) => new EcommerceStoreSplitPane(null, { storage: memoryStorage(), ...options });
const product = (id) => COMPARE_PRODUCTS.find((item) => item.id === id);

test('setRatio clamps to the 20 to 80 range and ignores junk', () => {
  const split = makePane();
  assert.equal(split.setRatio(5), 20);
  assert.equal(split.setRatio(140), 80);
  assert.equal(split.setRatio(62.345), 62.35);
  assert.equal(split.setRatio('half'), 62.35);
  assert.equal(split.setRatio(Number.NEGATIVE_INFINITY), 62.35);
});

test('snapping only pulls values that are close to a snap point', () => {
  assert.equal(snapToNearest(51.5), 50);
  assert.equal(snapToNearest(55), 55);
  assert.equal(snapToNearest(68.2), 70);
  assert.equal(snapToNearest(42, [40, 43], 3), 43);
  assert.equal(makePane().setRatio(58.4, { snap: true }), 60);
  assert.equal(makePane().setRatio(58.4), 58.4);
});

test('pointerToRatio reads x side by side and y when stacked', () => {
  const rect = { left: 100, top: 40, width: 1000, height: 500 };
  assert.equal(pointerToRatio(400, 0, rect, 'horizontal'), 30);
  assert.equal(pointerToRatio(0, 390, rect, 'vertical'), 70);
  assert.equal(pointerToRatio(9, 9, { left: 0, top: 0, width: 0, height: 0 }), 50);
});

test('arrow keys, Shift, Home and End move the divider', () => {
  const split = makePane();
  assert.equal(split.handleKey('ArrowRight'), true);
  assert.equal(split.ratio, 55);
  split.handleKey('ArrowRight', { shift: true });
  assert.equal(split.ratio, 65);
  split.handleKey('ArrowUp');
  split.handleKey('ArrowDown');
  assert.equal(split.ratio, 65);
  split.handleKey('Home');
  assert.equal(split.ratio, 20);
  split.handleKey('End');
  assert.equal(split.ratio, 80);
  assert.equal(split.handleKey('Tab'), false);
});

test('Enter hides product A and brings the old split back', () => {
  const split = makePane({ ratio: 40 });
  split.handleKey('Enter');
  assert.equal(split.collapsed, 'first');
  assert.equal(split.visibleRatio, 0);
  split.handleKey('Enter');
  assert.equal(split.collapsed, null);
  assert.equal(split.visibleRatio, 40);
});

test('an arrow key on a hidden pane reopens it from the edge', () => {
  const split = makePane({ ratio: 55 });
  assert.equal(split.collapse('first'), 'first');
  split.handleKey('ArrowRight');
  assert.equal(split.collapsed, null);
  assert.equal(split.ratio, 20);
  assert.equal(split.collapse('middle'), null);
});

test('toggleOrientation flips the layout and narrow screens always stack', () => {
  const split = makePane();
  assert.equal(split.toggleOrientation(), 'vertical');
  assert.equal(split.toggleOrientation(), 'horizontal');
  split.setForceStacked(true);
  assert.equal(split.orientation, 'horizontal');
  assert.equal(split.activeOrientation, 'vertical');
  split.setForceStacked(false);
  assert.equal(split.activeOrientation, 'horizontal');
});

test('update writes the ratio, orientation and inert panes onto the container', () => {
  const container = fakeContainer();
  const split = new EcommerceStoreSplitPane(container, { storage: null });
  split.setRatio(70);
  assert.equal(container.props['--split-ratio'], '70');
  assert.equal(container.dataset.orientation, 'horizontal');
  split.collapse('first');
  assert.equal(container.props['--split-ratio'], '0');
  assert.equal(container.dataset.collapsed, 'first');
  assert.deepEqual(container.panes.map((p) => p.inert), [true, false]);
  split.reset();
  assert.equal(container.props['--split-ratio'], '50');
  assert.deepEqual(container.panes.map((p) => p.inert), [false, false]);
});

test('saveLayoutState and loadLayoutState round trip through storage', () => {
  const storage = memoryStorage();
  const split = makePane({ storage });
  split.setRatio(35);
  split.toggleOrientation();
  split.collapse('second');
  assert.equal(split.saveLayoutState(), true);
  assert.deepEqual(JSON.parse(storage.data.get(LAYOUT_STORAGE_KEY)), { ratio: 35, orientation: 'vertical', collapsed: 'second' });

  const restored = makePane({ storage });
  assert.equal(restored.loadLayoutState(), true);
  assert.equal(restored.ratio, 35);
  assert.equal(restored.orientation, 'vertical');
  assert.equal(restored.collapsed, 'second');
});

test('broken saved data is ignored and storage errors do not throw', () => {
  const broken = makePane({ storage: memoryStorage({ [LAYOUT_STORAGE_KEY]: 'not json' }) });
  assert.equal(broken.loadLayoutState(), false);
  assert.equal(broken.ratio, 50);

  const odd = makePane({ storage: memoryStorage({ [LAYOUT_STORAGE_KEY]: '{"ratio":3,"orientation":"sideways","collapsed":"both"}' }) });
  assert.equal(odd.loadLayoutState(), true);
  assert.equal(odd.ratio, 20);
  assert.equal(odd.orientation, 'horizontal');
  assert.equal(odd.collapsed, null);

  assert.equal(makePane({ storage: memoryStorage() }).loadLayoutState(), false, 'nothing saved yet');
  const full = makePane({ storage: { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } } });
  assert.equal(full.saveLayoutState(), false);
  assert.equal(makePane({ storage: null }).saveLayoutState(), false);
});

test('initDrag sets up the separator role, aria values and keyboard', () => {
  const storage = memoryStorage();
  const handle = fakeHandle();
  const split = makePane({ storage, paneNames: ['Product A', 'Product B'] });
  split.initDrag(handle);
  assert.equal(handle.attrs.role, 'separator');
  assert.equal(handle.attrs.tabindex, '0');
  assert.equal(handle.attrs['aria-valuemin'], '0');
  assert.equal(handle.attrs['aria-valuemax'], '100');
  assert.equal(handle.attrs['aria-valuenow'], '50');
  assert.equal(handle.attrs['aria-orientation'], 'vertical');

  const press = keyEvent('ArrowRight', { shiftKey: true });
  handle.dispatchEvent(press);
  assert.equal(press.defaultPrevented, true);
  assert.equal(handle.attrs['aria-valuenow'], '60');
  assert.equal(handle.attrs['aria-valuetext'], 'Product A 60%, Product B 40%');
  assert.equal(JSON.parse(storage.data.get(LAYOUT_STORAGE_KEY)).ratio, 60);

  const withAlt = keyEvent('ArrowRight', { altKey: true });
  handle.dispatchEvent(withAlt);
  assert.equal(withAlt.defaultPrevented, false);
  assert.equal(split.ratio, 60);

  split.toggleOrientation();
  assert.equal(handle.attrs['aria-orientation'], 'horizontal');
  handle.dispatchEvent(new Event('dblclick'));
  assert.equal(handle.attrs['aria-valuenow'], '50');
});

test('pointer dragging snaps, Shift drags freely and release saves', () => {
  const storage = memoryStorage();
  const container = fakeContainer();
  const handle = fakeHandle();
  const split = new EcommerceStoreSplitPane(container, { storage });
  split.initDrag(handle);

  handle.dispatchEvent(pointerEvent('pointermove', { clientX: 900 }));
  assert.equal(split.ratio, 50, 'moving without pressing does nothing');

  handle.dispatchEvent(pointerEvent('pointerdown'));
  assert.equal(container.classes.has('is-resizing'), true);
  handle.dispatchEvent(pointerEvent('pointermove', { clientX: 822 }));
  assert.equal(split.ratio, 70, '68.5% snaps to 70');
  handle.dispatchEvent(pointerEvent('pointermove', { clientX: 822, shiftKey: true }));
  assert.equal(split.ratio, 68.5);
  handle.dispatchEvent(pointerEvent('pointerup'));
  assert.equal(container.classes.has('is-resizing'), false);
  assert.equal(JSON.parse(storage.data.get(LAYOUT_STORAGE_KEY)).ratio, 68.5);

  handle.dispatchEvent(pointerEvent('pointerdown', { button: 1 }));
  assert.equal(split.dragging, false, 'middle click does not start a drag');
});

test('compareProducts marks the cheaper, better rated and in stock side', () => {
  const result = compareProducts(product('p1'), product('p8'));
  const better = Object.fromEntries(result.rows.map((row) => [row.key, row.better]));
  assert.deepEqual(better, { price: 'first', rating: 'first', reviews: 'first', stock: 'tie', connectivity: null, brand: null });
  assert.equal(result.rows[0].first, '$249.00');
  assert.equal(result.rows[0].second, '$289.00');
  assert.equal(result.priceGap, 40);
  assert.equal(result.sameCategory, true);
  assert.equal(result.sameProduct, false);

  const monitors = compareProducts(product('p6'), product('p3'));
  const ranked = Object.fromEntries(monitors.rows.map((row) => [row.key, row.better]));
  assert.equal(ranked.price, 'second');
  assert.equal(ranked.rating, 'tie');
  assert.equal(ranked.stock, 'second', 'backorder loses to in stock');
  assert.equal(monitors.rows.find((row) => row.key === 'stock').first, 'Backorder');
});

test('compareProducts handles the same product, mixed categories and missing picks', () => {
  const same = compareProducts(product('p2'), product('p2'));
  assert.equal(same.sameProduct, true);
  assert.ok(same.rows.every((row) => row.better === 'tie' || row.better === null));
  assert.equal(compareProducts(product('p2'), product('p4')).sameCategory, false);
  assert.deepEqual(compareProducts(null, product('p4')), { rows: [], sameProduct: false, sameCategory: false, priceGap: 0 });
  assert.equal(new Set(COMPARE_PRODUCTS.map((item) => item.id)).size, 8);
  assert.ok(COMPARE_PRODUCTS.every((item) => item.specs.length === 4 && Number.isFinite(item.price)));
});

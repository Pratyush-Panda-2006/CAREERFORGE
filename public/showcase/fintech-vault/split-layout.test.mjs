import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  FintechVaultSplitPane,
  SAMPLE_TRANSACTIONS,
  STORAGE_KEY,
  formatCents,
  pointerToRatio,
  snapToPoint,
  summarizeTransactions,
} from './split-layout.js';

function memoryStorage(seed = {}) {
  const data = new Map(Object.entries(seed));
  return {
    data,
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
  };
}

// Just enough of an element for initDrag: attributes and real event dispatch.
function fakeHandle() {
  const handle = new EventTarget();
  handle.attrs = {};
  handle.setAttribute = (name, value) => {
    handle.attrs[name] = String(value);
  };
  return handle;
}

function keydown(key, mods = {}) {
  const event = new Event('keydown', { cancelable: true });
  return Object.assign(event, { key, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, ...mods });
}

const makePane = (options = {}) => new FintechVaultSplitPane(null, { storage: memoryStorage(), ...options });

describe('FintechVaultSplitPane', () => {
  it('setRatio clamps to the limits and ignores junk', () => {
    const split = makePane();
    assert.equal(split.setRatio(2), 15);
    assert.equal(split.setRatio(99), 85);
    assert.equal(split.setRatio(41.26), 41.3);
    assert.equal(split.setRatio('wide'), 41.3);
    assert.equal(split.setRatio(null), 41.3);
  });

  it('snaps only when close to a snap point', () => {
    assert.equal(snapToPoint(47), 50);
    assert.equal(snapToPoint(44), 44);
    assert.equal(snapToPoint(73.5), 70);
    assert.equal(snapToPoint(27), 30);
    assert.equal(makePane().setRatio(53, { snap: true }), 50);
    assert.equal(makePane().setRatio(53), 53);
  });

  it('pointerToRatio reads x side by side and y when stacked', () => {
    const rect = { left: 40, top: 100, width: 800, height: 400 };
    assert.equal(pointerToRatio({ x: 240, y: 0 }, rect, 'horizontal'), 25);
    assert.equal(pointerToRatio({ x: 0, y: 400 }, rect, 'vertical'), 75);
    assert.equal(pointerToRatio({ x: 5, y: 5 }, { left: 0, top: 0, width: 0, height: 0 }), 50);
  });

  it('arrow keys, Home and End resize from the keyboard', () => {
    const split = makePane();
    split.handleKey('ArrowRight');
    assert.equal(split.ratio, 55);
    split.handleKey('ArrowLeft', { shift: true });
    assert.equal(split.ratio, 40);
    split.handleKey('ArrowDown');
    split.handleKey('ArrowUp');
    assert.equal(split.ratio, 40);
    split.handleKey('End');
    assert.equal(split.ratio, 85);
    split.handleKey('Home');
    assert.equal(split.ratio, 15);
    assert.equal(split.handleKey('Tab'), false);
  });

  it('Enter hides the first pane and brings the old split back', () => {
    const split = makePane({ ratio: 35 });
    split.handleKey('Enter');
    assert.equal(split.collapsed, 'first');
    assert.equal(split.visibleRatio, 0);
    split.handleKey('Enter');
    assert.equal(split.collapsed, null);
    assert.equal(split.visibleRatio, 35);
  });

  it('an arrow key on a hidden pane opens it again from the edge', () => {
    const split = makePane({ ratio: 60 });
    assert.equal(split.collapse('second'), 'second');
    assert.equal(split.visibleRatio, 100);
    split.handleKey('ArrowLeft');
    assert.equal(split.collapsed, null);
    assert.equal(split.ratio, 85);
    assert.equal(split.collapse('both'), null);
  });

  it('toggleOrientation flips the layout and narrow screens always stack', () => {
    const split = makePane();
    assert.equal(split.toggleOrientation(), 'vertical');
    assert.equal(split.toggleOrientation(), 'horizontal');
    split.setCompact(true);
    assert.equal(split.orientation, 'horizontal', 'the saved choice is kept');
    assert.equal(split.activeOrientation, 'vertical');
  });

  it('saveLayoutState and loadLayoutState round trip', () => {
    const storage = memoryStorage();
    const split = makePane({ storage });
    split.setRatio(62.5);
    split.toggleOrientation();
    split.collapse('first');
    assert.equal(split.saveLayoutState(), true);
    assert.deepEqual(JSON.parse(storage.data.get(STORAGE_KEY)), { ratio: 62.5, orientation: 'vertical', collapsed: 'first' });

    const restored = makePane({ storage });
    assert.equal(restored.loadLayoutState(), true);
    assert.equal(restored.ratio, 62.5);
    assert.equal(restored.orientation, 'vertical');
    assert.equal(restored.collapsed, 'first');
  });

  it('ignores broken saved state and survives storage errors', () => {
    const broken = makePane({ storage: memoryStorage({ [STORAGE_KEY]: '{oops' }) });
    assert.equal(broken.loadLayoutState(), false);
    assert.equal(broken.ratio, 50);

    const odd = makePane({ storage: memoryStorage({ [STORAGE_KEY]: '{"ratio":99,"orientation":"diagonal","collapsed":"middle"}' }) });
    assert.equal(odd.loadLayoutState(), true);
    assert.equal(odd.ratio, 85);
    assert.equal(odd.orientation, 'horizontal');
    assert.equal(odd.collapsed, null);

    const full = makePane({ storage: { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } } });
    assert.equal(full.saveLayoutState(), false);
    assert.equal(makePane({ storage: null }).saveLayoutState(), false);
    assert.equal(makePane({ storage: null }).loadLayoutState(), false);
  });

  it('initDrag sets up an accessible separator that follows the keyboard', () => {
    const storage = memoryStorage();
    const handle = fakeHandle();
    const split = makePane({ storage, names: ['Statement', 'Details'] });
    split.initDrag(handle);
    assert.equal(handle.attrs.role, 'separator');
    assert.equal(handle.attrs.tabindex, '0');
    assert.equal(handle.attrs['aria-valuemin'], '0');
    assert.equal(handle.attrs['aria-valuemax'], '100');
    assert.equal(handle.attrs['aria-valuenow'], '50');
    assert.equal(handle.attrs['aria-orientation'], 'vertical');

    const event = keydown('ArrowRight', { shiftKey: true });
    handle.dispatchEvent(event);
    assert.equal(event.defaultPrevented, true);
    assert.equal(handle.attrs['aria-valuenow'], '65');
    assert.equal(handle.attrs['aria-valuetext'], 'Statement 65%, Details 35%');
    assert.equal(JSON.parse(storage.data.get(STORAGE_KEY)).ratio, 65);

    const withCtrl = keydown('ArrowRight', { ctrlKey: true });
    handle.dispatchEvent(withCtrl);
    assert.equal(withCtrl.defaultPrevented, false);
    assert.equal(split.ratio, 65);

    handle.dispatchEvent(keydown('Enter'));
    assert.equal(handle.attrs['aria-valuenow'], '0');
    split.toggleOrientation();
    assert.equal(handle.attrs['aria-orientation'], 'horizontal');
    handle.dispatchEvent(new Event('dblclick'));
    assert.equal(handle.attrs['aria-valuenow'], '50');
  });

  it('pointer dragging moves and snaps the split, then saves on release', () => {
    const storage = memoryStorage();
    const classes = new Set();
    const container = {
      style: { setProperty() {} },
      dataset: {},
      classList: { add: (name) => classes.add(name), remove: (name) => classes.delete(name) },
      querySelectorAll: () => [],
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 500 }),
    };
    const handle = fakeHandle();
    const split = new FintechVaultSplitPane(container, { storage });
    split.initDrag(handle);
    const pointer = (type, extra) => Object.assign(new Event(type, { cancelable: true }), { button: 0, pointerId: 1, shiftKey: false, ...extra });

    handle.dispatchEvent(pointer('pointerdown'));
    assert.equal(classes.has('is-dragging'), true);
    handle.dispatchEvent(pointer('pointermove', { clientX: 312, clientY: 0 }));
    assert.equal(split.ratio, 30, '31.2% snaps to 30');
    handle.dispatchEvent(pointer('pointermove', { clientX: 312, clientY: 0, shiftKey: true }));
    assert.equal(split.ratio, 31.2, 'Shift turns snapping off');
    assert.equal(storage.data.has(STORAGE_KEY), false);
    handle.dispatchEvent(pointer('pointerup'));
    assert.equal(classes.has('is-dragging'), false);
    assert.equal(JSON.parse(storage.data.get(STORAGE_KEY)).ratio, 31.2);
    assert.equal(container.dataset.orientation, 'horizontal');
  });
});

describe('statement helpers', () => {
  it('formatCents shows a sign and two decimals', () => {
    assert.equal(formatCents(240000), '+$2,400.00');
    assert.equal(formatCents(-6420), '-$64.20');
    assert.equal(formatCents(0), '$0.00');
  });

  it('summarizeTransactions totals money in and out and ranks spending', () => {
    const summary = summarizeTransactions([
      { category: 'Income', cents: 1000 },
      { category: 'Food', cents: -250 },
      { category: 'Bills', cents: -400 },
      { category: 'Food', cents: -300 },
    ]);
    assert.equal(summary.incoming, 1000);
    assert.equal(summary.outgoing, 950);
    assert.equal(summary.net, 50);
    assert.deepEqual(summary.spending, [{ category: 'Food', cents: 550 }, { category: 'Bills', cents: 400 }]);
    assert.deepEqual(summarizeTransactions([]), { incoming: 0, outgoing: 0, net: 0, spending: [] });
  });

  it('the sample statement has unique ids and whole-cent amounts', () => {
    assert.ok(SAMPLE_TRANSACTIONS.length >= 6);
    assert.equal(new Set(SAMPLE_TRANSACTIONS.map((tx) => tx.id)).size, SAMPLE_TRANSACTIONS.length);
    const summary = summarizeTransactions(SAMPLE_TRANSACTIONS);
    assert.equal(summary.net, summary.incoming - summary.outgoing);
    assert.ok(SAMPLE_TRANSACTIONS.every((tx) => Number.isInteger(tx.cents)));
  });
});

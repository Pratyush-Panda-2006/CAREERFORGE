import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HealthVitalitySplitPane, parseHabitLog, ratioFromPointer, snapRatio, STORAGE_KEY } from './split-layout.js';

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value))
  };
}

// Enough of an element for initDrag: attributes plus real event dispatch.
function fakeHandle() {
  const handle = new EventTarget();
  handle.attributes = {};
  handle.setAttribute = (name, value) => { handle.attributes[name] = String(value); };
  return handle;
}

function keydown(key, extra = {}) {
  const event = new Event('keydown', { cancelable: true });
  return Object.assign(event, { key, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, ...extra });
}

const pane = (options = {}) => new HealthVitalitySplitPane(null, { storage: memoryStorage(), ...options });

test('setRatio clamps to the min and max and ignores junk', () => {
  const split = pane();
  assert.equal(split.setRatio(3), 20);
  assert.equal(split.setRatio(99), 80);
  assert.equal(split.setRatio(61.236), 61.24);
  assert.equal(split.setRatio('abc'), 61.24);
  assert.equal(split.setRatio(null), 61.24);
  assert.equal(split.setRatio(''), 61.24);
});

test('snapRatio only pulls values near a snap point', () => {
  assert.equal(snapRatio(52), 50);
  assert.equal(snapRatio(44), 44);
  assert.ok(Math.abs(snapRatio(31) - 100 / 3) < 1e-9);
  assert.equal(snapRatio(77.9), 75);
  assert.equal(pane().setRatio(73, { snap: true }), 75);
  assert.equal(pane().setRatio(73), 73);
});

test('ratioFromPointer uses x side by side and y when stacked', () => {
  const rect = { left: 50, top: 100, width: 500, height: 400 };
  assert.equal(ratioFromPointer(175, 0, rect, 'horizontal'), 25);
  assert.equal(ratioFromPointer(0, 300, rect, 'vertical'), 50);
  assert.equal(ratioFromPointer(1, 1, { left: 0, top: 0, width: 0, height: 0 }), 50);
});

test('keyboard moves the split with arrows, Shift, Home and End', () => {
  const split = pane();
  split.handleKey('ArrowRight');
  assert.equal(split.ratio, 55);
  split.handleKey('ArrowUp', { shift: true });
  assert.equal(split.ratio, 45);
  split.handleKey('ArrowDown');
  assert.equal(split.ratio, 50);
  split.handleKey('Home');
  assert.equal(split.ratio, 20);
  split.handleKey('End');
  assert.equal(split.ratio, 80);
  assert.equal(split.handleKey('x'), false);
});

test('Enter hides the log and restores the previous split', () => {
  const split = pane({ ratio: 35 });
  split.handleKey('Enter');
  assert.equal(split.collapsed, 'first');
  assert.equal(split.shownRatio, 0);
  split.handleKey('Enter');
  assert.equal(split.collapsed, null);
  assert.equal(split.shownRatio, 35);
});

test('collapsing the second pane and pressing an arrow opens it again', () => {
  const split = pane({ ratio: 60 });
  assert.equal(split.collapse('second'), 'second');
  assert.equal(split.shownRatio, 100);
  split.handleKey('ArrowLeft');
  assert.equal(split.collapsed, null);
  assert.equal(split.ratio, 80);
  assert.equal(split.collapse('third'), null);
});

test('toggleOrientation flips and compact mode always stacks', () => {
  const split = pane();
  assert.equal(split.toggleOrientation(), 'vertical');
  assert.equal(split.toggleOrientation(), 'horizontal');
  split.setCompact(true);
  assert.equal(split.orientation, 'horizontal');
  assert.equal(split.effectiveOrientation, 'vertical');
  split.setCompact(false);
  assert.equal(split.effectiveOrientation, 'horizontal');
});

test('saveLayoutState and loadLayoutState round trip', () => {
  const storage = memoryStorage();
  const split = pane({ storage });
  split.setRatio(40);
  split.toggleOrientation();
  split.collapse('first');
  assert.equal(split.saveLayoutState(), true);
  assert.deepEqual(JSON.parse(storage.data.get(STORAGE_KEY)), { ratio: 40, orientation: 'vertical', collapsed: 'first' });

  const restored = pane({ storage });
  assert.equal(restored.loadLayoutState(), true);
  assert.equal(restored.ratio, 40);
  assert.equal(restored.orientation, 'vertical');
  assert.equal(restored.collapsed, 'first');
});

test('broken saved data is ignored and storage errors do not throw', () => {
  const broken = pane({ storage: memoryStorage({ [STORAGE_KEY]: '{oops' }) });
  assert.equal(broken.loadLayoutState(), false);
  assert.equal(broken.ratio, 50);

  const odd = pane({ storage: memoryStorage({ [STORAGE_KEY]: '{"ratio":97,"orientation":"sideways","collapsed":"all"}' }) });
  assert.equal(odd.loadLayoutState(), true);
  assert.equal(odd.ratio, 80);
  assert.equal(odd.orientation, 'horizontal');
  assert.equal(odd.collapsed, null);

  const full = pane({ storage: { getItem: () => null, setItem: () => { throw new Error('quota'); } } });
  assert.equal(full.saveLayoutState(), false);
  assert.equal(pane({ storage: null }).saveLayoutState(), false);
  assert.equal(pane({ storage: null }).loadLayoutState(), false);
});

test('initDrag turns the gutter into a keyboard separator with live aria values', () => {
  const storage = memoryStorage();
  const handle = fakeHandle();
  const split = pane({ storage, labels: ['Habit log', 'Weekly overview'] });
  split.initDrag(handle);
  assert.equal(handle.attributes.role, 'separator');
  assert.equal(handle.attributes.tabindex, '0');
  assert.equal(handle.attributes['aria-valuenow'], '50');
  assert.equal(handle.attributes['aria-orientation'], 'vertical');

  const event = keydown('ArrowLeft', { shiftKey: true });
  handle.dispatchEvent(event);
  assert.equal(event.defaultPrevented, true);
  assert.equal(handle.attributes['aria-valuenow'], '40');
  assert.equal(handle.attributes['aria-valuetext'], 'Habit log 40%, Weekly overview 60%');
  assert.equal(JSON.parse(storage.data.get(STORAGE_KEY)).ratio, 40);

  const withCtrl = keydown('ArrowLeft', { ctrlKey: true });
  handle.dispatchEvent(withCtrl);
  assert.equal(withCtrl.defaultPrevented, false);
  assert.equal(split.ratio, 40);

  split.toggleOrientation();
  assert.equal(handle.attributes['aria-orientation'], 'horizontal');
  handle.dispatchEvent(new Event('dblclick'));
  assert.equal(handle.attributes['aria-valuenow'], '50');
});

test('parseHabitLog reads days, skips comments and reports unreadable lines', () => {
  const log = [
    '# a comment',
    'Mon: sleep 7.5, steps 8200, water 6',
    'Tue: Steps=10000 water: 4',
    '',
    'just some words',
    'Wed: went for a swim',
    'Thu: sleep 6.5'
  ].join('\n');
  const { days, skipped, metrics } = parseHabitLog(log);
  assert.deepEqual(days.map((day) => day.label), ['Mon', 'Tue', 'Thu']);
  assert.deepEqual(days[1].values, { steps: 10000, water: 4 });
  assert.deepEqual(skipped, [5, 6]);
  assert.deepEqual(metrics.sleep, { count: 2, total: 14, average: 7, min: 6.5, max: 7.5 });
  assert.equal(metrics.steps.average, 9100);
  assert.equal(metrics.water.count, 2);
});

test('parseHabitLog handles an empty log', () => {
  const { days, skipped, metrics } = parseHabitLog('');
  assert.deepEqual(days, []);
  assert.deepEqual(skipped, []);
  assert.deepEqual(metrics.water, { count: 0, total: 0, average: null, min: null, max: null });
});

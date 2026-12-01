import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GamingEsportsHubSplitPane, pointerToRatio, SAMPLE_ROUNDS, snapToPoint, STORAGE_KEY, summarizeRound } from './split-layout.js';

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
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

const dock = (options = {}) => new GamingEsportsHubSplitPane(null, { storage: memoryStorage(), ...options });

test('setRatio clamps to the min and max and ignores junk', () => {
  const split = dock();
  assert.equal(split.setRatio(2), 20);
  assert.equal(split.setRatio(99), 80);
  assert.equal(split.setRatio(37.456), 37.46);
  assert.equal(split.setRatio('wide'), 37.46);
  assert.equal(split.setRatio(null), 37.46);
  assert.equal(split.setRatio('62'), 62);
});

test('snapping only pulls values that are close to a snap point', () => {
  assert.equal(snapToPoint(52), 50);
  assert.equal(snapToPoint(56), 56);
  assert.ok(Math.abs(snapToPoint(31) - 100 / 3) < 1e-9);
  assert.equal(snapToPoint(77), 75);
  assert.equal(dock().setRatio(73, { snap: true }), 75);
  assert.equal(dock().setRatio(73), 73);
});

test('pointerToRatio reads x side by side and y when stacked', () => {
  const rect = { left: 40, top: 100, width: 800, height: 400 };
  assert.equal(pointerToRatio(240, 0, rect, 'horizontal'), 25);
  assert.equal(pointerToRatio(0, 300, rect, 'vertical'), 50);
  assert.equal(pointerToRatio(5, 5, { left: 0, top: 0, width: 0, height: 0 }), 50);
});

test('arrow keys, Home and End resize from the keyboard', () => {
  const split = dock();
  assert.equal(split.handleKey('ArrowRight'), true);
  assert.equal(split.ratio, 55);
  split.handleKey('ArrowUp', { shift: true });
  assert.equal(split.ratio, 45);
  split.handleKey('ArrowDown');
  split.handleKey('ArrowLeft');
  assert.equal(split.ratio, 45);
  split.handleKey('End');
  assert.equal(split.ratio, 80);
  split.handleKey('Home');
  assert.equal(split.ratio, 20);
  assert.equal(split.handleKey('x'), false);
});

test('Enter hides the first pane and brings the old ratio back', () => {
  const split = dock({ ratio: 35 });
  split.handleKey('Enter');
  assert.equal(split.collapsed, 'first');
  assert.equal(split.visibleRatio, 0);
  split.handleKey('Enter');
  assert.equal(split.collapsed, null);
  assert.equal(split.visibleRatio, 35);
});

test('an arrow key on a collapsed pane opens it again from the edge', () => {
  const split = dock({ ratio: 40 });
  assert.equal(split.collapse('second'), 'second');
  assert.equal(split.visibleRatio, 100);
  split.handleKey('ArrowLeft');
  assert.equal(split.collapsed, null);
  assert.equal(split.ratio, 80);
  assert.equal(split.collapse('third'), null);
});

test('toggleOrientation flips the layout and compact mode always stacks', () => {
  const split = dock();
  assert.equal(split.toggleOrientation(), 'vertical');
  assert.equal(split.toggleOrientation(), 'horizontal');
  split.setCompact(true);
  assert.equal(split.orientation, 'horizontal');
  assert.equal(split.activeOrientation, 'vertical');
  split.setCompact(false);
  assert.equal(split.activeOrientation, 'horizontal');
});

test('saveLayoutState and loadLayoutState round trip', () => {
  const storage = memoryStorage();
  const split = dock({ storage });
  split.setRatio(66);
  split.toggleOrientation();
  split.collapse('first');
  assert.equal(split.saveLayoutState(), true);
  assert.deepEqual(JSON.parse(storage.data.get(STORAGE_KEY)), { ratio: 66, orientation: 'vertical', collapsed: 'first' });

  const restored = dock({ storage });
  assert.equal(restored.loadLayoutState(), true);
  assert.equal(restored.ratio, 66);
  assert.equal(restored.orientation, 'vertical');
  assert.equal(restored.collapsed, 'first');
});

test('broken saved data is ignored and storage errors do not throw', () => {
  const broken = dock({ storage: memoryStorage({ [STORAGE_KEY]: '{oops' }) });
  assert.equal(broken.loadLayoutState(), false);
  assert.equal(broken.ratio, 50);

  const odd = dock({ storage: memoryStorage({ [STORAGE_KEY]: '{"ratio":97,"orientation":"sideways","collapsed":"both"}' }) });
  assert.equal(odd.loadLayoutState(), true);
  assert.equal(odd.ratio, 80);
  assert.equal(odd.orientation, 'horizontal');
  assert.equal(odd.collapsed, null);

  assert.equal(dock({ storage: memoryStorage() }).loadLayoutState(), false, 'nothing saved yet');
  const full = dock({ storage: { getItem: () => null, setItem: () => { throw new Error('quota'); } } });
  assert.equal(full.saveLayoutState(), false);
  assert.equal(dock({ storage: null }).saveLayoutState(), false);
});

test('initDrag makes the handle a keyboard separator with live aria values', () => {
  const storage = memoryStorage();
  const handle = fakeHandle();
  const split = dock({ storage, names: ['Round timeline', 'Round breakdown'] });
  split.initDrag(handle);
  assert.equal(handle.attributes.role, 'separator');
  assert.equal(handle.attributes.tabindex, '0');
  assert.equal(handle.attributes['aria-valuemin'], '0');
  assert.equal(handle.attributes['aria-valuemax'], '100');
  assert.equal(handle.attributes['aria-valuenow'], '50');
  assert.equal(handle.attributes['aria-orientation'], 'vertical');

  const event = keydown('ArrowLeft', { shiftKey: true });
  handle.dispatchEvent(event);
  assert.equal(event.defaultPrevented, true);
  assert.equal(handle.attributes['aria-valuenow'], '40');
  assert.equal(handle.attributes['aria-valuetext'], 'Round timeline 40%, Round breakdown 60%');
  assert.equal(JSON.parse(storage.data.get(STORAGE_KEY)).ratio, 40);

  const modified = keydown('ArrowLeft', { metaKey: true });
  handle.dispatchEvent(modified);
  assert.equal(modified.defaultPrevented, false);
  assert.equal(split.ratio, 40);

  handle.dispatchEvent(keydown('Enter'));
  assert.equal(handle.attributes['aria-valuenow'], '0');
  split.toggleOrientation();
  assert.equal(handle.attributes['aria-orientation'], 'horizontal');
  handle.dispatchEvent(new Event('dblclick'));
  assert.equal(handle.attributes['aria-valuenow'], '50');
  assert.equal(split.collapsed, null);
});

test('onChange runs after every layout change', () => {
  const seen = [];
  const split = dock({ onChange: (pane) => seen.push(pane.visibleRatio) });
  split.setRatio(30);
  split.collapse('second');
  split.reset();
  assert.deepEqual(seen, [30, 100, 50]);
});

test('summarizeRound gives the running score, streak and credit gap', () => {
  const first = summarizeRound(SAMPLE_ROUNDS, 0);
  assert.equal(first.number, 1);
  assert.deepEqual(first.score, { cyber: 0, phantom: 1 });
  assert.equal(first.streak, 1);
  assert.equal(first.bankGap, 0);

  const fifth = summarizeRound(SAMPLE_ROUNDS, 4);
  assert.equal(fifth.winner, 'cyber');
  assert.deepEqual(fifth.score, { cyber: 3, phantom: 2 });
  assert.equal(fifth.streak, 3);
  assert.equal(fifth.bankGap, 2600);

  const last = summarizeRound(SAMPLE_ROUNDS, SAMPLE_ROUNDS.length - 1);
  assert.equal(last.score.cyber + last.score.phantom, SAMPLE_ROUNDS.length);
  assert.equal(summarizeRound(SAMPLE_ROUNDS, 99), null);
  assert.equal(summarizeRound(SAMPLE_ROUNDS, -1), null);
  assert.equal(summarizeRound(null, 0), null);
});

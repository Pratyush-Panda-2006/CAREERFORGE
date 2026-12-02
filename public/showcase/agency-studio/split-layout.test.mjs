import test from 'node:test';
import assert from 'node:assert/strict';
import { AgencyStudioSplitPane, LAYOUT_KEY, pointerToRatio, reviewHeroCopy, snapToPoint } from './split-layout.js';

function memoryStorage(seed = {}) {
  const data = new Map(Object.entries(seed));
  return {
    data,
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
  };
}

// Enough of an element for initDrag: attributes and real event dispatch.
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

const makePane = (options = {}) => new AgencyStudioSplitPane(null, { storage: memoryStorage(), ...options });

test('setRatio clamps to the min and max and ignores junk', () => {
  const split = makePane();
  assert.equal(split.setRatio(2), 20);
  assert.equal(split.setRatio(99), 80);
  assert.equal(split.setRatio(61.236), 61.24);
  assert.equal(split.setRatio('wide'), 61.24);
  assert.equal(split.setRatio(null), 61.24);
});

test('snapping only pulls ratios that are close to a snap point', () => {
  assert.equal(snapToPoint(52), 50);
  assert.equal(snapToPoint(46), 46);
  assert.ok(Math.abs(snapToPoint(65) - 200 / 3) < 1e-9);
  assert.equal(snapToPoint(77.4), 75);
  assert.equal(makePane().setRatio(27, { snap: true }), 25);
  assert.equal(makePane().setRatio(27), 27);
});

test('pointerToRatio uses x side by side and y when stacked', () => {
  const rect = { left: 40, top: 100, width: 800, height: 400 };
  assert.equal(pointerToRatio({ x: 240, y: 0 }, rect, 'horizontal'), 25);
  assert.equal(pointerToRatio({ x: 0, y: 400 }, rect, 'vertical'), 75);
  assert.equal(pointerToRatio({ x: 5, y: 5 }, { left: 0, top: 0, width: 0, height: 0 }), 50);
});

test('arrow keys, Shift, Home and End resize from the keyboard', () => {
  const split = makePane();
  split.handleKey('ArrowRight');
  assert.equal(split.ratio, 55);
  split.handleKey('ArrowLeft', { shift: true });
  assert.equal(split.ratio, 40);
  split.handleKey('ArrowDown');
  split.handleKey('ArrowUp');
  assert.equal(split.ratio, 40);
  split.handleKey('End');
  assert.equal(split.ratio, 80);
  split.handleKey('Home');
  assert.equal(split.ratio, 20);
  assert.equal(split.handleKey('Tab'), false);
});

test('Enter hides the brief and brings back the previous split', () => {
  const split = makePane({ ratio: 35 });
  split.handleKey('Enter');
  assert.equal(split.hidden, 'primary');
  assert.equal(split.visibleRatio, 0);
  split.handleKey('Enter');
  assert.equal(split.hidden, null);
  assert.equal(split.visibleRatio, 35);
});

test('hiding the preview and then pressing an arrow opens it again', () => {
  const split = makePane({ ratio: 60 });
  assert.equal(split.togglePane('secondary'), 'secondary');
  assert.equal(split.visibleRatio, 100);
  split.handleKey('ArrowLeft');
  assert.equal(split.hidden, null);
  assert.equal(split.ratio, 80);
  assert.equal(split.togglePane('sidebar'), null);
});

test('toggleOrientation flips the layout and narrow screens always stack', () => {
  const split = makePane();
  assert.equal(split.toggleOrientation(), 'vertical');
  assert.equal(split.toggleOrientation(), 'horizontal');
  split.setNarrow(true);
  assert.equal(split.orientation, 'horizontal');
  assert.equal(split.layout, 'vertical');
  split.setNarrow(false);
  assert.equal(split.layout, 'horizontal');
});

test('resetRatio goes back to the starting split', () => {
  const split = makePane({ ratio: 40 });
  split.setRatio(70);
  split.togglePane('primary');
  assert.equal(split.resetRatio(), 40);
  assert.equal(split.hidden, null);
});

test('saveLayoutState and loadLayoutState round trip', () => {
  const storage = memoryStorage();
  const split = makePane({ storage });
  split.setRatio(33);
  split.toggleOrientation();
  split.togglePane('secondary');
  assert.equal(split.saveLayoutState(), true);
  assert.deepEqual(JSON.parse(storage.data.get(LAYOUT_KEY)), { ratio: 33, orientation: 'vertical', hidden: 'secondary' });

  const restored = makePane({ storage });
  assert.equal(restored.loadLayoutState(), true);
  assert.equal(restored.ratio, 33);
  assert.equal(restored.orientation, 'vertical');
  assert.equal(restored.hidden, 'secondary');
});

test('broken saved data and storage errors are handled quietly', () => {
  const broken = makePane({ storage: memoryStorage({ [LAYOUT_KEY]: '{oops' }) });
  assert.equal(broken.loadLayoutState(), false);
  assert.equal(broken.ratio, 50);

  const odd = makePane({ storage: memoryStorage({ [LAYOUT_KEY]: '{"ratio":95,"orientation":"diagonal","hidden":"both"}' }) });
  assert.equal(odd.loadLayoutState(), true);
  assert.equal(odd.ratio, 80);
  assert.equal(odd.orientation, 'horizontal');
  assert.equal(odd.hidden, null);

  const full = makePane({ storage: { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } } });
  assert.equal(full.saveLayoutState(), false);
  assert.equal(makePane({ storage: null }).saveLayoutState(), false);
  assert.equal(makePane({ storage: null }).loadLayoutState(), false);
});

test('initDrag turns the handle into a keyboard separator with live values', () => {
  const storage = memoryStorage();
  const handle = fakeHandle();
  const split = makePane({ storage, names: ['Brief', 'Preview'] });
  split.initDrag(handle);
  assert.equal(handle.attrs.role, 'separator');
  assert.equal(handle.attrs.tabindex, '0');
  assert.equal(handle.attrs['aria-valuenow'], '50');
  assert.equal(handle.attrs['aria-orientation'], 'vertical');

  const right = keydown('ArrowRight', { shiftKey: true });
  handle.dispatchEvent(right);
  assert.equal(right.defaultPrevented, true);
  assert.equal(handle.attrs['aria-valuenow'], '65');
  assert.equal(handle.attrs['aria-valuetext'], 'Brief 65%, Preview 35%');
  assert.equal(JSON.parse(storage.data.get(LAYOUT_KEY)).ratio, 65);

  const withCtrl = keydown('ArrowRight', { ctrlKey: true });
  handle.dispatchEvent(withCtrl);
  assert.equal(withCtrl.defaultPrevented, false);
  assert.equal(split.ratio, 65);

  const letter = keydown('x');
  handle.dispatchEvent(letter);
  assert.equal(letter.defaultPrevented, false);

  split.toggleOrientation();
  assert.equal(handle.attrs['aria-orientation'], 'horizontal');
  handle.dispatchEvent(new Event('dblclick'));
  assert.equal(handle.attrs['aria-valuenow'], '50');
});

test('onChange runs after every change', () => {
  const seen = [];
  const split = makePane({ onChange: (pane) => seen.push(pane.visibleRatio) });
  split.setRatio(30);
  split.togglePane('primary');
  split.resetRatio();
  assert.deepEqual(seen, [30, 0, 50]);
});

test('reviewHeroCopy flags long, missing and shouty copy', () => {
  const good = reviewHeroCopy({ headline: 'Websites that load fast', subline: 'We build sites for B2B teams.', cta: 'Book a call' });
  assert.equal(good.passed, good.total);

  const bad = reviewHeroCopy({ headline: 'WE BUILD AMAZING WEBSITES', subline: '', cta: 'x'.repeat(30) });
  const byId = Object.fromEntries(bad.checks.map((check) => [check.id, check]));
  assert.equal(byId.headline.ok, true);
  assert.equal(byId.shouting.ok, false);
  assert.equal(byId.subline.ok, false);
  assert.equal(byId.subline.text, 'Add a subline.');
  assert.equal(byId.cta.ok, false);
  assert.match(byId.cta.text, /30 characters/);

  const long = reviewHeroCopy({ headline: 'a'.repeat(61), subline: 'word '.repeat(31), cta: 'Go' });
  assert.equal(long.checks[0].ok, false);
  assert.equal(long.checks[1].ok, false);
  assert.match(long.checks[1].text, /31 words/);
});

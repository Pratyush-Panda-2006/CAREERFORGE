import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  changelogLine,
  DeveloperPortfolioSplitPane,
  lintCommitMessage,
  ratioFromPointer,
  snapRatio,
  STORAGE_KEY,
} from './split-layout.js';

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
  };
}

// Just enough of an element for initDrag: attributes plus real event dispatch.
function fakeHandle() {
  const handle = new EventTarget();
  handle.attributes = {};
  handle.setAttribute = (name, value) => {
    handle.attributes[name] = String(value);
  };
  return handle;
}

// A container whose panes and style can be inspected after apply().
function fakeContainer() {
  const panes = [{ dataset: { pane: 'first' }, inert: false }, { dataset: { pane: 'second' }, inert: false }];
  const props = {};
  return {
    panes,
    props,
    dataset: {},
    style: { setProperty: (name, value) => { props[name] = value; } },
    querySelectorAll: () => panes,
  };
}

function key(name, extra = {}) {
  const event = new Event('keydown', { cancelable: true });
  return Object.assign(event, { key: name, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, ...extra });
}

const pane = (options = {}) => new DeveloperPortfolioSplitPane(null, { storage: memoryStorage(), ...options });

test('setRatio keeps the split between the min and max', () => {
  const split = pane();
  assert.equal(split.setRatio(2), 20);
  assert.equal(split.setRatio(99), 80);
  assert.equal(split.setRatio(61.236), 61.24);
  assert.equal(split.setRatio('wide'), 61.24);
  assert.equal(split.setRatio(null), 61.24);
  assert.equal(split.setRatio('40'), 40);
});

test('snapping only pulls values that sit close to a snap point', () => {
  assert.equal(snapRatio(52), 50);
  assert.equal(snapRatio(44), 44);
  assert.ok(Math.abs(snapRatio(31) - 100 / 3) < 1e-9);
  assert.equal(snapRatio(77), 75);
  assert.equal(pane().setRatio(27, { snap: true }), 25);
  assert.equal(pane().setRatio(27), 27);
});

test('ratioFromPointer reads x side by side and y when stacked', () => {
  const rect = { left: 40, top: 100, width: 800, height: 400 };
  assert.equal(ratioFromPointer(240, 0, rect, 'horizontal'), 25);
  assert.equal(ratioFromPointer(0, 300, rect, 'vertical'), 50);
  assert.equal(ratioFromPointer(5, 5, { left: 0, top: 0, width: 0, height: 0 }), 50);
});

test('arrow keys, Home and End move the split from the keyboard', () => {
  const split = pane();
  split.handleKey('ArrowRight');
  assert.equal(split.ratio, 55);
  split.handleKey('ArrowLeft', { shift: true });
  assert.equal(split.ratio, 45);
  split.handleKey('ArrowDown');
  split.handleKey('ArrowUp');
  assert.equal(split.ratio, 45);
  split.handleKey('End');
  assert.equal(split.ratio, 80);
  split.handleKey('Home');
  assert.equal(split.ratio, 20);
  assert.equal(split.handleKey('x'), false);
});

test('Enter collapses the editor and a second Enter brings the old split back', () => {
  const split = pane({ ratio: 35 });
  split.handleKey('Enter');
  assert.equal(split.collapsed, 'first');
  assert.equal(split.shownRatio, 0);
  split.handleKey('Enter');
  assert.equal(split.collapsed, null);
  assert.equal(split.shownRatio, 35);
});

test('an arrow key on a collapsed pane opens it again from the edge', () => {
  const split = pane({ ratio: 60 });
  assert.equal(split.collapse('second'), 'second');
  assert.equal(split.shownRatio, 100);
  split.handleKey('ArrowLeft');
  assert.equal(split.collapsed, null);
  assert.equal(split.ratio, 80);
  assert.equal(split.collapse('both'), null);
});

test('toggleOrientation flips the layout and narrow screens always stack', () => {
  const container = fakeContainer();
  const split = new DeveloperPortfolioSplitPane(container, { storage: null });
  assert.equal(split.toggleOrientation(), 'vertical');
  assert.equal(container.dataset.orientation, 'vertical');
  assert.equal(split.toggleOrientation(), 'horizontal');
  split.setCompact(true);
  assert.equal(split.orientation, 'horizontal');
  assert.equal(container.dataset.orientation, 'vertical');
});

test('apply writes the ratio to the container and makes a collapsed pane inert', () => {
  const container = fakeContainer();
  const split = new DeveloperPortfolioSplitPane(container, { storage: null });
  split.setRatio(30);
  assert.equal(container.props['--split-ratio'], '30');
  split.collapse('first');
  assert.equal(container.props['--split-ratio'], '0');
  assert.equal(container.dataset.collapsed, 'first');
  assert.deepEqual(container.panes.map((p) => p.inert), [true, false]);
  split.reset();
  assert.deepEqual(container.panes.map((p) => p.inert), [false, false]);
  assert.equal(container.props['--split-ratio'], '50');
});

test('saveLayoutState and loadLayoutState round trip through storage', () => {
  const storage = memoryStorage();
  const split = pane({ storage });
  split.setRatio(70);
  split.toggleOrientation();
  split.collapse('first');
  assert.equal(split.saveLayoutState(), true);
  assert.deepEqual(JSON.parse(storage.data.get(STORAGE_KEY)), { ratio: 70, orientation: 'vertical', collapsed: 'first' });

  const restored = pane({ storage });
  assert.equal(restored.loadLayoutState(), true);
  assert.equal(restored.ratio, 70);
  assert.equal(restored.orientation, 'vertical');
  assert.equal(restored.collapsed, 'first');
});

test('bad saved data is ignored and storage errors never throw', () => {
  const broken = pane({ storage: memoryStorage({ [STORAGE_KEY]: '{oops' }) });
  assert.equal(broken.loadLayoutState(), false);
  assert.equal(broken.ratio, 50);

  const odd = pane({ storage: memoryStorage({ [STORAGE_KEY]: '{"ratio":97,"orientation":"diagonal","collapsed":"third"}' }) });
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
  const split = pane({ storage, labels: ['Editor', 'Preview'] });
  split.initDrag(handle);
  assert.equal(handle.attributes.role, 'separator');
  assert.equal(handle.attributes.tabindex, '0');
  assert.equal(handle.attributes['aria-valuenow'], '50');
  assert.equal(handle.attributes['aria-orientation'], 'vertical');

  const event = key('ArrowLeft', { shiftKey: true });
  handle.dispatchEvent(event);
  assert.equal(event.defaultPrevented, true);
  assert.equal(handle.attributes['aria-valuenow'], '40');
  assert.equal(handle.attributes['aria-valuetext'], 'Editor 40%, Preview 60%');
  assert.equal(JSON.parse(storage.data.get(STORAGE_KEY)).ratio, 40);

  const ignored = key('ArrowLeft', { altKey: true });
  handle.dispatchEvent(ignored);
  assert.equal(ignored.defaultPrevented, false);
  assert.equal(split.ratio, 40);

  split.toggleOrientation();
  assert.equal(handle.attributes['aria-orientation'], 'horizontal');
  handle.dispatchEvent(new Event('dblclick'));
  assert.equal(handle.attributes['aria-valuenow'], '50');
});

test('lintCommitMessage parses a conventional commit with footers', () => {
  const result = lintCommitMessage(
    'feat(router)!: serve HTTP/3 behind a flag\n\nAdds a QUIC listener.\n\nBREAKING CHANGE: listen is a list now\nCloses #42',
  );
  assert.deepEqual(result.header, { type: 'feat', scope: 'router', subject: 'serve HTTP/3 behind a flag', breaking: true });
  assert.equal(result.body, 'Adds a QUIC listener.');
  assert.deepEqual(result.trailers, [['BREAKING CHANGE', 'listen is a list now'], ['Closes', '42']]);
  assert.deepEqual(result.issues, [42]);
  assert.equal(result.breaking, true);
  assert.deepEqual(result.problems, []);
  assert.equal(result.ok, true);
});

test('lintCommitMessage flags format errors and style warnings', () => {
  const levels = (text) => lintCommitMessage(text).problems.map((p) => p.level);
  assert.deepEqual(levels(''), ['error']);
  assert.deepEqual(levels('Fixed the thing'), ['error']);
  assert.deepEqual(levels('feature: add login'), ['error']);
  assert.deepEqual(levels('fix: Handle empty config.'), ['warning', 'warning']);
  assert.deepEqual(levels('fix: handle empty config\nno blank line here'), ['error']);
  const long = lintCommitMessage(`docs: ${'a'.repeat(80)}\n\n${'b'.repeat(90)}\nhttps://example.com/${'c'.repeat(80)}`);
  assert.deepEqual(long.problems.map((p) => p.message), [
    'The first line is 86 characters; keep it to 72.',
    'Line 3 is 90 characters; wrap the body at 72.',
  ]);
  assert.equal(long.ok, true, 'warnings alone do not fail the message');
});

test('changelogLine lists features, fixes and breaking changes only', () => {
  assert.equal(changelogLine(lintCommitMessage('feat(wasm): cache compiled modules')), 'Features: wasm: cache compiled modules');
  assert.equal(changelogLine(lintCommitMessage('fix: stop leaking sockets')), 'Bug fixes: stop leaking sockets');
  assert.equal(changelogLine(lintCommitMessage('chore: bump deps')), null);
  assert.equal(changelogLine(lintCommitMessage('chore!: drop Node 18')), 'Breaking changes: drop Node 18');
  assert.equal(changelogLine(lintCommitMessage('nonsense')), null);
});

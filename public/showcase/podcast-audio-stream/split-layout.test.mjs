import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  formatTimestamp,
  parseShowNotes,
  parseTimestamp,
  PodcastAudioStreamSplitPane,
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

// Enough of a DOM element for initDrag: attributes plus real event dispatch.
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

const pane = (options = {}) => new PodcastAudioStreamSplitPane(null, { storage: memoryStorage(), ...options });

test('setRatio clamps to the limits and ignores junk', () => {
  const split = pane();
  assert.equal(split.setRatio(2), 20);
  assert.equal(split.setRatio(99), 80);
  assert.equal(split.setRatio(61.236), 61.24);
  assert.equal(split.setRatio('wide'), 61.24);
  assert.equal(split.setRatio(null), 61.24);
  assert.equal(split.setRatio('35'), 35);
});

test('snapping only grabs values close to a snap point', () => {
  assert.equal(snapRatio(52), 50);
  assert.equal(snapRatio(44), 44);
  assert.ok(Math.abs(snapRatio(31) - 100 / 3) < 1e-9);
  assert.equal(snapRatio(77.5), 75);
  assert.equal(pane().setRatio(73, { snap: true }), 75);
  assert.equal(pane().setRatio(73), 73);
});

test('ratioFromPointer uses x side by side and y when stacked', () => {
  const rect = { left: 40, top: 100, width: 800, height: 400 };
  assert.equal(ratioFromPointer(240, 0, rect, 'horizontal'), 25);
  assert.equal(ratioFromPointer(0, 400, rect, 'vertical'), 75);
  assert.equal(ratioFromPointer(5, 5, { left: 0, top: 0, width: 0, height: 0 }), 50);
});

test('arrow keys, Home and End resize from the keyboard', () => {
  const split = pane();
  assert.equal(split.handleKey('ArrowRight'), true);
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
  assert.equal(split.handleKey('Tab'), false);
});

test('Enter hides the notes pane and a second Enter restores the old split', () => {
  const split = pane({ ratio: 35 });
  split.handleKey('Enter');
  assert.equal(split.collapsed, 'first');
  assert.equal(split.shownRatio, 0);
  split.handleKey('Enter');
  assert.equal(split.collapsed, null);
  assert.equal(split.shownRatio, 35);
});

test('an arrow key on a hidden pane brings it back', () => {
  const split = pane({ ratio: 40 });
  assert.equal(split.collapse('second'), 'second');
  assert.equal(split.shownRatio, 100);
  split.handleKey('ArrowLeft');
  assert.equal(split.collapsed, null);
  assert.equal(split.ratio, 80);
  assert.equal(split.collapse('both'), null);
});

test('toggleOrientation flips the layout and compact screens always stack', () => {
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
  split.setRatio(66);
  split.toggleOrientation();
  split.collapse('first');
  assert.equal(split.saveLayoutState(), true);
  assert.deepEqual(JSON.parse(storage.data.get(STORAGE_KEY)), { ratio: 66, orientation: 'vertical', collapsed: 'first' });

  const restored = pane({ storage });
  assert.equal(restored.loadLayoutState(), true);
  assert.equal(restored.ratio, 66);
  assert.equal(restored.orientation, 'vertical');
  assert.equal(restored.collapsed, 'first');
});

test('broken saved data is ignored and storage errors are swallowed', () => {
  const broken = pane({ storage: memoryStorage({ [STORAGE_KEY]: 'not json at all' }) });
  assert.equal(broken.loadLayoutState(), false);
  assert.equal(broken.ratio, 50);

  const odd = pane({ storage: memoryStorage({ [STORAGE_KEY]: '{"ratio":120,"orientation":"sideways","collapsed":"middle"}' }) });
  assert.equal(odd.loadLayoutState(), true);
  assert.equal(odd.ratio, 80);
  assert.equal(odd.orientation, 'horizontal');
  assert.equal(odd.collapsed, null);

  assert.equal(pane({ storage: memoryStorage() }).loadLayoutState(), false);
  const full = pane({ storage: { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } } });
  assert.equal(full.saveLayoutState(), false);
  assert.equal(pane({ storage: null }).saveLayoutState(), false);
});

test('initDrag turns the handle into a keyboard separator with live aria values', () => {
  const storage = memoryStorage();
  const handle = fakeHandle();
  const split = pane({ storage, labels: ['Show notes', 'Preview'] });
  split.initDrag(handle);
  assert.equal(handle.attributes.role, 'separator');
  assert.equal(handle.attributes.tabindex, '0');
  assert.equal(handle.attributes['aria-valuenow'], '50');
  assert.equal(handle.attributes['aria-orientation'], 'vertical');

  const press = keydown('ArrowLeft', { shiftKey: true });
  handle.dispatchEvent(press);
  assert.equal(press.defaultPrevented, true);
  assert.equal(handle.attributes['aria-valuenow'], '40');
  assert.equal(handle.attributes['aria-valuetext'], 'Show notes 40%, Preview 60%');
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

test('timestamps parse and format both ways', () => {
  assert.equal(parseTimestamp('0:00'), 0);
  assert.equal(parseTimestamp('04:05'), 245);
  assert.equal(parseTimestamp('1:02:30'), 3750);
  assert.equal(parseTimestamp(' 48:00 '), 2880);
  assert.equal(parseTimestamp('4:75'), null);
  assert.equal(parseTimestamp('1:75:00'), null);
  assert.equal(parseTimestamp('soon'), null);
  assert.equal(formatTimestamp(245), '4:05');
  assert.equal(formatTimestamp(3750), '1:02:30');
  assert.equal(formatTimestamp(-3), '0:00');
});

test('parseShowNotes splits chapters from description and works out lengths', () => {
  const notes = 'A chat about agent memory.\n\n00:00 Cold open\n02:15 - Memory\n14:40 | Planning\nThanks for listening!';
  const result = parseShowNotes(notes, 1800);
  assert.deepEqual(result.chapters.map((c) => [c.start, c.title, c.length]), [[0, 'Cold open', 135], [135, 'Memory', 745], [880, 'Planning', 920]]);
  assert.equal(result.description, 'A chat about agent memory.\nThanks for listening!');
  assert.equal(result.words, 8);
  assert.deepEqual(result.warnings, []);
});

test('parseShowNotes flags chapters apps would reject', () => {
  const result = parseShowNotes('01:00 Late start\n01:30 Too short\n01:35 Next up\n00:50 Out of order\n50:00 After the end', 2880);
  assert.deepEqual(result.warnings, [
    'The first chapter should start at 0:00.',
    '"Too short" is shorter than 10 seconds.',
    '"Out of order" at 00:50 does not come after the chapter above it.',
    '"After the end" at 50:00 starts after the episode ends.',
  ]);
  const noRuntime = parseShowNotes('0:00 Intro', undefined);
  assert.equal(noRuntime.chapters[0].length, null);
  assert.match(noRuntime.warnings.at(-1), /runtime/);
  assert.deepEqual(parseShowNotes('', 60), { chapters: [], description: '', words: 0, warnings: [] });
});

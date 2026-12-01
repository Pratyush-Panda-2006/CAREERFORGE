import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CulinaryBistroSplitPane,
  formatAmount,
  parseIngredient,
  ratioFromPointer,
  scaleRecipe,
  snapRatio,
  STORAGE_KEY
} from './split-layout.js';

function memoryStorage(seed = {}) {
  const data = new Map(Object.entries(seed));
  return {
    data,
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value))
  };
}

// A gutter stand-in: real event dispatch plus an attribute bag.
function fakeHandle() {
  const handle = new EventTarget();
  handle.attrs = {};
  handle.setAttribute = (name, value) => { handle.attrs[name] = String(value); };
  return handle;
}

function keydown(key, mods = {}) {
  const event = new Event('keydown', { cancelable: true });
  return Object.assign(event, { key, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, ...mods });
}

const makePane = (options = {}) => new CulinaryBistroSplitPane(null, { storage: memoryStorage(), ...options });

test('setRatio clamps to the min and max and ignores junk', () => {
  const split = makePane();
  assert.equal(split.setRatio(2), 15);
  assert.equal(split.setRatio(99), 85);
  assert.equal(split.setRatio(41.236), 41.24);
  assert.equal(split.setRatio('abc'), 41.24);
  assert.equal(split.setRatio(null), 41.24);
});

test('snapRatio only pulls values near 30, 50 or 70', () => {
  assert.equal(snapRatio(47), 50);
  assert.equal(snapRatio(44), 44);
  assert.equal(snapRatio(73.9), 70);
  assert.equal(snapRatio(27), 30);
  assert.equal(makePane().setRatio(52, { snap: true }), 50);
  assert.equal(makePane().setRatio(52), 52);
});

test('ratioFromPointer reads x side by side and y when stacked', () => {
  const rect = { left: 40, top: 100, width: 800, height: 400 };
  assert.equal(ratioFromPointer(240, 0, rect, 'horizontal'), 25);
  assert.equal(ratioFromPointer(0, 400, rect, 'vertical'), 75);
  assert.equal(ratioFromPointer(5, 5, { left: 0, top: 0, width: 0, height: 0 }), 50);
});

test('keyboard steps, big steps, Home and End', () => {
  const split = makePane();
  assert.equal(split.handleKey('ArrowRight'), true);
  assert.equal(split.ratio, 55);
  split.handleKey('ArrowUp', { shift: true });
  assert.equal(split.ratio, 40);
  split.handleKey('ArrowDown');
  split.handleKey('ArrowLeft');
  assert.equal(split.ratio, 40);
  split.handleKey('End');
  assert.equal(split.ratio, 85);
  split.handleKey('Home');
  assert.equal(split.ratio, 15);
  assert.equal(split.handleKey('Tab'), false);
});

test('Enter hides the recipe pane and brings the old split back', () => {
  const split = makePane({ ratio: 35 });
  split.handleKey('Enter');
  assert.equal(split.hidden, 'first');
  assert.equal(split.visibleRatio, 0);
  split.handleKey('Enter');
  assert.equal(split.hidden, null);
  assert.equal(split.visibleRatio, 35);
});

test('togglePane swaps which pane is hidden and arrows reopen it', () => {
  const split = makePane({ ratio: 60 });
  assert.equal(split.togglePane('second'), 'second');
  assert.equal(split.visibleRatio, 100);
  assert.equal(split.togglePane('first'), 'first');
  assert.equal(split.visibleRatio, 0);
  split.handleKey('ArrowRight');
  assert.equal(split.hidden, null);
  assert.equal(split.ratio, 15);
  assert.equal(split.togglePane('both'), null);
});

test('toggleOrientation flips the layout and compact mode always stacks', () => {
  const split = makePane();
  assert.equal(split.toggleOrientation(), 'vertical');
  assert.equal(split.toggleOrientation(), 'horizontal');
  split.setCompact(true);
  assert.equal(split.orientation, 'horizontal');
  assert.equal(split.layout, 'vertical');
});

test('saveLayoutState and loadLayoutState round trip', () => {
  const storage = memoryStorage();
  const split = makePane({ storage });
  split.setRatio(70);
  split.toggleOrientation();
  split.togglePane('first');
  assert.equal(split.saveLayoutState(), true);
  assert.deepEqual(JSON.parse(storage.data.get(STORAGE_KEY)), { ratio: 70, orientation: 'vertical', hidden: 'first' });

  const restored = makePane({ storage });
  assert.equal(restored.loadLayoutState(), true);
  assert.equal(restored.ratio, 70);
  assert.equal(restored.orientation, 'vertical');
  assert.equal(restored.hidden, 'first');
});

test('broken saved state is ignored and storage errors never throw', () => {
  assert.equal(makePane({ storage: memoryStorage({ [STORAGE_KEY]: 'not json' }) }).loadLayoutState(), false);
  const odd = makePane({ storage: memoryStorage({ [STORAGE_KEY]: '{"ratio":1,"orientation":"diagonal","hidden":"both"}' }) });
  assert.equal(odd.loadLayoutState(), true);
  assert.equal(odd.ratio, 15);
  assert.equal(odd.orientation, 'horizontal');
  assert.equal(odd.hidden, null);
  const full = makePane({ storage: { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } } });
  assert.equal(full.saveLayoutState(), false);
  assert.equal(makePane({ storage: null }).saveLayoutState(), false);
  assert.equal(makePane({ storage: null }).loadLayoutState(), false);
});

test('initDrag turns the gutter into a separator with live aria values', () => {
  const storage = memoryStorage();
  const handle = fakeHandle();
  const split = makePane({ storage, labels: ['Recipe', 'Prep sheet'] });
  split.initDrag(handle);
  assert.equal(handle.attrs.role, 'separator');
  assert.equal(handle.attrs.tabindex, '0');
  assert.equal(handle.attrs['aria-valuenow'], '50');
  assert.equal(handle.attrs['aria-orientation'], 'vertical');

  const press = keydown('ArrowLeft', { shiftKey: true });
  handle.dispatchEvent(press);
  assert.equal(press.defaultPrevented, true);
  assert.equal(handle.attrs['aria-valuenow'], '35');
  assert.equal(handle.attrs['aria-valuetext'], 'Recipe 35%, Prep sheet 65%');
  assert.equal(JSON.parse(storage.data.get(STORAGE_KEY)).ratio, 35);

  const withCtrl = keydown('ArrowLeft', { ctrlKey: true });
  handle.dispatchEvent(withCtrl);
  assert.equal(withCtrl.defaultPrevented, false);
  assert.equal(split.ratio, 35);

  split.toggleOrientation();
  assert.equal(handle.attrs['aria-orientation'], 'horizontal');
  handle.dispatchEvent(new Event('dblclick'));
  assert.equal(handle.attrs['aria-valuenow'], '50');
});

test('parseIngredient reads amounts, fractions and units', () => {
  assert.deepEqual(parseIngredient('320 g carnaroli rice'), { quantity: 320, unit: 'g', name: 'carnaroli rice' });
  assert.deepEqual(parseIngredient('1/2 tsp thyme'), { quantity: 0.5, unit: 'tsp', name: 'thyme' });
  assert.deepEqual(parseIngredient('1 1/2 Tbsp honey'), { quantity: 1.5, unit: 'tbsp', name: 'honey' });
  assert.deepEqual(parseIngredient('1,5 l stock'), { quantity: 1.5, unit: 'l', name: 'stock' });
  assert.deepEqual(parseIngredient('2 shallots'), { quantity: 2, unit: '', name: 'shallots' });
  assert.deepEqual(parseIngredient('Salt to taste'), { quantity: null, unit: '', name: 'Salt to taste' });
  assert.equal(parseIngredient('   '), null);
});

test('formatAmount promotes grams and millilitres and rounds counts to quarters', () => {
  assert.equal(formatAmount(1440, 'g'), '1.44 kg');
  assert.equal(formatAmount(999.6, 'g'), '1 kg');
  assert.equal(formatAmount(999.4, 'g'), '999 g');
  assert.equal(formatAmount(5400, 'ml'), '5.4 l');
  assert.equal(formatAmount(2.3, 'tsp'), '2.25 tsp');
  assert.equal(formatAmount(4.5, ''), '4.5');
});

test('scaleRecipe scales measured lines, keeps notes and totals weight and liquid', () => {
  const recipe = '320 g rice\n1.2 l stock\n120 ml wine\n2 shallots\n\nSalt to taste';
  const result = scaleRecipe(recipe, 4, 18);
  assert.equal(result.factor, 4.5);
  assert.deepEqual(result.lines.map((line) => line.amount), ['1.44 kg', '5.4 l', '540 ml', '9']);
  assert.deepEqual(result.notes, ['Salt to taste']);
  assert.equal(result.totalGrams, 1440);
  assert.equal(result.totalMl, 5940);
  assert.equal(scaleRecipe(recipe, 0, 10).factor, null);
  assert.equal(scaleRecipe(recipe, 4, '').factor, null);
});

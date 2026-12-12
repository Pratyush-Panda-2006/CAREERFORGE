import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHORD_WINDOW_MS,
  DEFAULT_ACTIONS,
  STORAGE_KEY,
  RealEstateLuxeKeyMapper,
  checkReserved,
  describeCombo,
  detectPlatform,
  displayCombo,
  formatCombo,
  normaliseCombo,
  relateCombos,
  EFFECTS,
  TILES,
  TILE_INITIAL,
  applyEffect
} from './keyboard-mapper.js';

const key = (value, mods = {}, code = '') => ({
  key: value,
  code,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  metaKey: false,
  ...mods
});

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: (name) => (map.has(name) ? map.get(name) : null),
    setItem: (name, value) => map.set(name, String(value)),
    removeItem: (name) => map.delete(name)
  };
}

const ACTIONS = [
  { id: 'one', label: 'Next photograph', hint: '', combo: 'Alt+1' },
  { id: 'two', label: 'Previous photograph', hint: '', combo: 'Alt+2' },
  { id: 'jump', label: 'Jump', hint: '', combo: 'G J' },
  { id: 'free', label: 'Save residence', hint: '', combo: null }
];

const make = (storage = memoryStorage()) => new RealEstateLuxeKeyMapper({ actions: ACTIONS, storage, platform: 'windows' });

test('formatCombo puts modifiers in Ctrl, Alt, Shift, Meta order whatever the event order', () => {
  assert.equal(formatCombo(key('k', { metaKey: true, shiftKey: true, altKey: true, ctrlKey: true })), 'Ctrl+Alt+Shift+Meta+K');
  assert.equal(formatCombo(key('K', { shiftKey: true, ctrlKey: true })), 'Ctrl+Shift+K');
  assert.equal(formatCombo(key('a')), 'A');
});

test('formatCombo normalises special keys and ignores bare modifiers', () => {
  assert.equal(formatCombo(key(' ')), 'Space');
  assert.equal(formatCombo(key('Esc')), 'Escape');
  assert.equal(formatCombo(key('ArrowUp', { altKey: true })), 'Alt+ArrowUp');
  assert.equal(formatCombo(key('/')), '/');
  assert.equal(formatCombo(key('Shift', { shiftKey: true })), '');
  assert.equal(formatCombo(key('Control', { ctrlKey: true })), '');
  assert.equal(formatCombo(key('Dead')), '');
});

test('formatCombo uses the physical key when Option rewrites a letter', () => {
  assert.equal(formatCombo(key('˚', { altKey: true }, 'KeyK')), 'Alt+K');
  assert.equal(formatCombo(key('!', { shiftKey: true }, 'Digit1')), 'Shift+1');
});

test('normaliseCombo accepts loose input and rejects junk', () => {
  assert.equal(normaliseCombo('shift+ctrl+k'), 'Ctrl+Shift+K');
  assert.equal(normaliseCombo('cmd+option+s'), 'Alt+Meta+S');
  assert.equal(normaliseCombo('g  c'), 'G C');
  assert.equal(normaliseCombo('Ctrl++'), 'Ctrl++');
  assert.equal(normaliseCombo('Ctrl+Ctrl+K'), null);
  assert.equal(normaliseCombo('Ctrl+'), null);
  assert.equal(normaliseCombo('A B C'), null);
  assert.equal(normaliseCombo(''), null);
  assert.equal(normaliseCombo(null), null);
});

test('display is platform aware and spoken text is readable', () => {
  assert.equal(displayCombo('Ctrl+Shift+K', 'windows'), 'Ctrl+Shift+K');
  assert.equal(displayCombo('Ctrl+Shift+K', 'mac'), '⌃⇧K');
  assert.equal(displayCombo('Meta+S', 'mac'), '⌘S');
  assert.equal(displayCombo('Meta+S', 'windows'), 'Win+S');
  assert.equal(displayCombo('G C', 'windows'), 'G then C');
  assert.equal(describeCombo('Alt+/', 'mac'), 'Option plus slash');
  assert.equal(detectPlatform({ platform: 'MacIntel' }), 'mac');
  assert.equal(detectPlatform({ userAgent: 'Mozilla/5.0 (Windows NT 10.0)' }), 'windows');
});

test('reserved shortcuts are blocked or warned about', () => {
  assert.equal(checkReserved('Ctrl+T').level, 'blocked');
  assert.equal(checkReserved('Alt+F4').level, 'blocked');
  assert.equal(checkReserved('Ctrl+S').level, 'warn');
  assert.equal(checkReserved('Meta+S').level, 'warn');
  assert.equal(checkReserved('F5').level, 'warn');
  assert.equal(checkReserved('Alt+Q'), null);
  assert.equal(checkReserved('G Ctrl+W').level, 'blocked');
});

test('assignBinding refuses blocked, navigation and invalid shortcuts, and warns for browser ones', () => {
  const mapper = make();
  assert.equal(mapper.assignBinding('free', 'Ctrl+T').reason, 'reserved');
  assert.equal(mapper.assignBinding('free', 'Escape').reason, 'navigation-key');
  assert.equal(mapper.assignBinding('free', 'Tab').reason, 'navigation-key');
  assert.equal(mapper.assignBinding('free', 'nonsense+').reason, 'invalid-combo');
  assert.equal(mapper.assignBinding('nope', 'Alt+9').reason, 'unknown-action');
  assert.equal(mapper.getBinding('free'), null);
  const warned = mapper.assignBinding('free', 'Ctrl+S');
  assert.equal(warned.ok, true);
  assert.equal(warned.warnings.length, 1);
  assert.equal(mapper.getBinding('free'), 'Ctrl+S');
});

test('detectConflicts finds exact collisions', () => {
  const mapper = make();
  const conflicts = mapper.detectConflicts('alt+1');
  assert.deepEqual(conflicts.map((item) => [item.type, item.actionId]), [['exact', 'one']]);
  assert.deepEqual(mapper.detectConflicts('Alt+1', 'one'), []);
  assert.deepEqual(mapper.detectConflicts('Alt+9'), []);
  assert.deepEqual(mapper.detectConflicts('not valid+'), []);
});

test('detectConflicts finds chord prefix conflicts in both directions', () => {
  const mapper = make();
  assert.equal(relateCombos('G', 'G J'), 'shadows');
  assert.equal(relateCombos('G J', 'G'), 'shadowed');
  assert.equal(relateCombos('G J', 'G K'), null);
  const shadows = mapper.detectConflicts('G');
  assert.deepEqual(shadows.map((item) => [item.type, item.actionId]), [['shadows', 'jump']]);
  const blocked = mapper.detectConflicts('Alt+1 X');
  assert.deepEqual(blocked.map((item) => [item.type, item.actionId]), [['shadowed', 'one']]);
});

test('assignBinding does not change anything while a conflict is unresolved', () => {
  const mapper = make();
  const result = mapper.assignBinding('free', 'Alt+1');
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'conflict');
  assert.match(result.message, /Next photograph/);
  assert.equal(mapper.getBinding('free'), null);
  assert.equal(mapper.getBinding('one'), 'Alt+1');
  assert.equal(mapper.assignBinding('free', 'G').reason, 'conflict');
});

test('swap exchanges two bindings and override unbinds the loser', () => {
  const mapper = make();
  const swapped = mapper.assignBinding('two', 'Alt+1', { resolve: 'swap' });
  assert.equal(swapped.ok, true);
  assert.equal(swapped.swapped, 'one');
  assert.equal(mapper.getBinding('two'), 'Alt+1');
  assert.equal(mapper.getBinding('one'), 'Alt+2');

  const unbound = make();
  const over = unbound.assignBinding('free', 'Alt+1', { resolve: 'override' });
  assert.deepEqual(over.overridden, ['one']);
  assert.equal(unbound.getBinding('one'), null);
  assert.equal(unbound.getBinding('free'), 'Alt+1');
  assert.deepEqual(unbound.allConflicts(), []);

  const prefix = make();
  assert.equal(prefix.assignBinding('free', 'G', { resolve: 'swap' }).reason, 'swap-unavailable');
  assert.deepEqual(prefix.assignBinding('free', 'G', { resolve: 'override' }).overridden, ['jump']);
});

test('swap hands the other action nothing when the first one had no shortcut', () => {
  const mapper = make();
  mapper.assignBinding('free', 'Alt+1', { resolve: 'swap' });
  assert.equal(mapper.getBinding('free'), 'Alt+1');
  assert.equal(mapper.getBinding('one'), null);
});

test('resetAction swaps back when another action holds the default, and resetDefaults restores all', () => {
  const mapper = make();
  mapper.assignBinding('two', 'Alt+1', { resolve: 'swap' });
  mapper.clearBinding('jump');
  const result = mapper.resetAction('one');
  assert.equal(result.swapped, 'two');
  assert.equal(mapper.getBinding('one'), 'Alt+1');
  assert.equal(mapper.getBinding('two'), 'Alt+2');
  mapper.assignBinding('free', 'Alt+7');
  mapper.resetDefaults();
  assert.deepEqual(mapper.bindings, { one: 'Alt+1', two: 'Alt+2', jump: 'G J', free: null });
  assert.equal(mapper.isCustom('one'), false);
});

test('recording state machine: record, commit, and escape cancels', () => {
  const mapper = make();
  assert.equal(mapper.recordKey(key('k')).status, 'idle');
  assert.equal(mapper.startRecording('free'), true);
  assert.equal(mapper.isRecording, true);
  assert.equal(mapper.recordKey(key('Alt', { altKey: true })).status, 'modifiers');
  const step = mapper.recordKey(key('7', { altKey: true }, 'Digit7'));
  assert.equal(step.status, 'recording');
  assert.equal(step.combo, 'Alt+7');
  const done = mapper.commitRecording();
  assert.equal(done.status, 'committed');
  assert.equal(done.result.ok, true);
  assert.equal(mapper.getBinding('free'), 'Alt+7');
  assert.equal(mapper.isRecording, false);

  mapper.startRecording('two');
  assert.equal(mapper.recordKey(key('Escape')).status, 'cancelled');
  assert.equal(mapper.isRecording, false);
  assert.equal(mapper.getBinding('two'), 'Alt+2');
  assert.equal(mapper.commitRecording().status, 'idle');
});

test('recording reports conflicts and reserved shortcuts live, and ignores Tab', () => {
  const mapper = make();
  mapper.startRecording('free');
  assert.equal(mapper.recordKey(key('Tab')).status, 'ignored');
  const hit = mapper.recordKey(key('1', { altKey: true }, 'Digit1'));
  assert.equal(hit.conflicts[0].actionId, 'one');
  mapper.cancelRecording();
  mapper.startRecording('free');
  assert.equal(mapper.recordKey(key('s', { ctrlKey: true }, 'KeyS')).reserved.level, 'warn');
});

test('a second key builds a two step shortcut and the third is never needed', () => {
  const mapper = make();
  mapper.startRecording('free');
  assert.equal(mapper.recordKey(key('x')).status, 'recording');
  const done = mapper.recordKey(key('y'));
  assert.equal(done.status, 'committed');
  assert.equal(done.combo, 'X Y');
  assert.equal(mapper.getBinding('free'), 'X Y');
});

test('a blocked shortcut recorded for real is refused and leaves the profile alone', () => {
  const mapper = make();
  mapper.startRecording('two');
  mapper.recordKey(key('t', { ctrlKey: true }, 'KeyT'));
  const done = mapper.commitRecording();
  assert.equal(done.result.ok, false);
  assert.equal(done.result.reason, 'reserved');
  assert.equal(mapper.getBinding('two'), 'Alt+2');
});

test('handleKey fires single and two step shortcuts and respects the chord window', () => {
  const mapper = make();
  assert.deepEqual(mapper.handleKey(key('1', { altKey: true }, 'Digit1'), 0), { status: 'fired', actionId: 'one', combo: 'Alt+1' });
  assert.equal(mapper.handleKey(key('g'), 100).status, 'pending');
  assert.deepEqual(mapper.handleKey(key('j'), 400), { status: 'fired', actionId: 'jump', combo: 'G J' });
  assert.equal(mapper.handleKey(key('g'), 1000).status, 'pending');
  assert.equal(mapper.handleKey(key('j'), 1000 + CHORD_WINDOW_MS + 50).status, 'none');
  assert.equal(mapper.handleKey(key('q'), 5000).status, 'none');
  mapper.startRecording('free');
  assert.equal(mapper.handleKey(key('1', { altKey: true }, 'Digit1')).status, 'recording');
});

test('profile persists, restores, and survives broken storage', () => {
  const storage = memoryStorage();
  const first = make(storage);
  first.assignBinding('free', 'Alt+7');
  first.clearBinding('two');
  assert.ok(storage.map.has(STORAGE_KEY));
  const second = make(storage);
  assert.equal(second.getBinding('free'), 'Alt+7');
  assert.equal(second.getBinding('two'), null);
  assert.equal(second.getBinding('one'), 'Alt+1');
  second.resetDefaults();
  assert.equal(make(storage).getBinding('free'), null);

  const broken = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('blocked'); },
    removeItem() { throw new Error('blocked'); }
  };
  const safe = make(broken);
  assert.equal(safe.assignBinding('free', 'Alt+8').ok, true);
  assert.equal(safe.saveProfile(), false);
  assert.equal(safe.getBinding('free'), 'Alt+8');
  assert.equal(new RealEstateLuxeKeyMapper({ actions: ACTIONS, storage: null, platform: 'windows' }).getBinding('one'), 'Alt+1');
});

test('junk, reserved and colliding saved profiles fall back to defaults', () => {
  const name = 'saved-profile';
  const build = (value) => new RealEstateLuxeKeyMapper({ actions: ACTIONS, storage: memoryStorage({ [name]: value }), storageKey: name, platform: 'windows' });
  assert.equal(build('{not json').getBinding('one'), 'Alt+1');
  assert.equal(build(JSON.stringify({ version: 99, bindings: {} })).getBinding('one'), 'Alt+1');
  assert.equal(build(JSON.stringify({ version: 1, bindings: { one: 'Ctrl+T' } })).getBinding('one'), 'Alt+1');
  assert.equal(build(JSON.stringify({ version: 1, bindings: { one: 'Escape', two: 42 } })).getBinding('two'), 'Alt+2');
  const clash = build(JSON.stringify({ version: 1, bindings: { one: 'Alt+5', two: 'Alt+5' } }));
  assert.equal(clash.getBinding('one'), 'Alt+1');
  assert.equal(clash.getBinding('two'), 'Alt+2');
  assert.equal(build(JSON.stringify({ version: 1, bindings: { one: 'alt+6', two: null } })).getBinding('one'), 'Alt+6');
});

test('the shipped defaults are valid, unique, conflict free and not reserved', () => {
  const mapper = new RealEstateLuxeKeyMapper({ storage: memoryStorage(), platform: 'windows' });
  const ids = DEFAULT_ACTIONS.map((action) => action.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const action of DEFAULT_ACTIONS) {
    assert.equal(normaliseCombo(action.combo), action.combo, `${action.id} default is canonical`);
    assert.equal(checkReserved(action.combo), null, `${action.id} default is not a browser shortcut`);
  }
  assert.deepEqual(mapper.allConflicts(), []);
  assert.equal(new RealEstateLuxeKeyMapper({ storage: memoryStorage() }).formatCombo(key('k', { ctrlKey: true })), 'Ctrl+K');
});

test('every default action has a practice effect, and every effect points at a real tile', () => {
  const tileIds = new Set(TILES.map((tile) => tile.id));
  assert.equal(tileIds.size, TILES.length);
  for (const action of DEFAULT_ACTIONS) {
    const effect = EFFECTS[action.id];
    assert.ok(effect, `${action.id} has an effect`);
    if (effect.op !== 'focus' && effect.op !== 'reset') assert.ok(tileIds.has(effect.tile), `${action.id} targets tile ${effect.tile}`);
    if (effect.op === 'reset') for (const tile of effect.tiles) assert.ok(tileIds.has(tile));
  }
  assert.deepEqual(Object.keys(EFFECTS).sort(), DEFAULT_ACTIONS.map((action) => action.id).sort());
  assert.ok(DEFAULT_ACTIONS.some((action) => action.combo.includes(' ')), 'at least one two step default');
});

test('applyEffect increments with a floor, toggles, cycles both ways, resets and never mutates its input', () => {
  const start = { n: 1, flag: 'Off', pick: 'a', other: 5 };
  Object.freeze(start);
  assert.equal(applyEffect(start, { op: 'inc', tile: 'n', step: 30 }).n, 31);
  assert.equal(applyEffect(start, { op: 'inc', tile: 'n', step: -5, min: 0 }).n, 0);
  assert.equal(applyEffect(start, { op: 'inc', tile: 'n' }).n, 2);
  assert.equal(applyEffect(start, { op: 'toggle', tile: 'flag' }).flag, 'On');
  assert.equal(applyEffect({ flag: 'On' }, { op: 'toggle', tile: 'flag' }).flag, 'Off');
  assert.equal(applyEffect({ v: 'Live' }, { op: 'toggle', tile: 'v', values: ['Live', 'Paused'] }).v, 'Paused');
  assert.equal(applyEffect(start, { op: 'set', tile: 'pick', value: 'z' }).pick, 'z');
  const values = ['a', 'b', 'c'];
  assert.equal(applyEffect(start, { op: 'cycle', tile: 'pick', values }).pick, 'b');
  assert.equal(applyEffect(start, { op: 'cycle', tile: 'pick', values, step: -1 }).pick, 'c');
  assert.equal(applyEffect({ pick: 'c' }, { op: 'cycle', tile: 'pick', values }).pick, 'a');
  assert.equal(applyEffect({ pick: 'unknown' }, { op: 'cycle', tile: 'pick', values }).pick, 'a');
  assert.deepEqual(applyEffect(start, { op: 'focus', target: 'x' }), start);
  const reset = applyEffect({ ...TILE_INITIAL, viewing: 'Requested' }, { op: 'reset', tiles: ['viewing'] });
  assert.equal(reset['viewing'], TILE_INITIAL['viewing']);
  assert.deepEqual(start, { n: 1, flag: 'Off', pick: 'a', other: 5 });
});

test('the practice effects are deterministic: the same presses give the same tiles', () => {
  const run = () => {
    let tiles = { ...TILE_INITIAL };
    for (const action of DEFAULT_ACTIONS) tiles = applyEffect(tiles, EFFECTS[action.id]);
    return tiles;
  };
  assert.deepEqual(run(), run());
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COPY,
  CHORD_WINDOW_MS,
  DEFAULT_ACTIONS,
  EFFECTS,
  STORAGE_KEY,
  TILES,
  TILE_INITIAL,
  applyEffect,
  StreamingCinemaHubKeyMapper,
  checkReserved,
  describeCombo,
  detectPlatform,
  displayCombo,
  formatCombo,
  normaliseCombo,
  relateCombos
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
  { id: 'one', label: 'Action one', hint: '', combo: 'Alt+1' },
  { id: 'two', label: 'Action two', hint: '', combo: 'Alt+2' },
  { id: 'jump', label: 'Jump', hint: '', combo: 'G J' },
  { id: 'free', label: 'Free', hint: '', combo: null }
];

const make = (storage = memoryStorage()) => new StreamingCinemaHubKeyMapper({ actions: ACTIONS, storage, platform: 'windows' });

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
  assert.match(result.message, /Action one/);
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
  assert.equal(new StreamingCinemaHubKeyMapper({ actions: ACTIONS, storage: null, platform: 'windows' }).getBinding('one'), 'Alt+1');
});

test('junk, reserved and colliding saved profiles fall back to defaults', () => {
  const name = 'saved-profile';
  const build = (value) => new StreamingCinemaHubKeyMapper({ actions: ACTIONS, storage: memoryStorage({ [name]: value }), storageKey: name, platform: 'windows' });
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
  const mapper = new StreamingCinemaHubKeyMapper({ storage: memoryStorage(), platform: 'windows' });
  const ids = DEFAULT_ACTIONS.map((action) => action.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const action of DEFAULT_ACTIONS) {
    assert.equal(normaliseCombo(action.combo), action.combo, `${action.id} default is canonical`);
    assert.equal(checkReserved(action.combo), null, `${action.id} default is not a browser shortcut`);
  }
  assert.deepEqual(mapper.allConflicts(), []);
  assert.equal(new StreamingCinemaHubKeyMapper({ storage: memoryStorage() }).formatCombo(key('k', { ctrlKey: true })), 'Ctrl+K');
});

test('CINE-STREAM ships 12 actions and the expected anchors', () => {
  assert.equal(DEFAULT_ACTIONS.length, 12);
  const ids = DEFAULT_ACTIONS.map((action) => action.id);
  for (const id of ['play','lobby','queue']) assert.ok(ids.includes(id), `missing ${id}`);
  assert.ok(DEFAULT_ACTIONS.some((action) => action.combo.includes(' ')), 'at least one two step default');
  assert.equal(STORAGE_KEY, 'streaming-cinema-hub-keymap-v1');
});

test('every stage effect points at a real action and a real tile', () => {
  const ids = new Set(DEFAULT_ACTIONS.map((action) => action.id));
  const tileIds = new Set(TILES.map((tile) => tile.id));
  for (const [actionId, effect] of Object.entries(EFFECTS)) {
    assert.ok(ids.has(actionId), `${actionId} is an action`);
    for (const step of [].concat(effect)) {
      if (step.op !== 'focus') assert.ok(tileIds.has(step.tile), `${actionId} targets ${step.tile}`);
    }
  }
  for (const id of ids) assert.ok(EFFECTS[id], `${id} has a stage effect`);
});

test('applyEffect is pure, clamps numbers and cycles values', () => {
  const start = { n: 2, flag: 'Off', mode: 'a', view: 'x' };
  const frozen = Object.freeze({ ...start });
  assert.deepEqual(applyEffect(frozen, { op: 'add', tile: 'n', by: 5, max: 6 }).n, 6);
  assert.deepEqual(applyEffect(frozen, { op: 'add', tile: 'n', by: -5, min: 0 }).n, 0);
  assert.equal(applyEffect(frozen, { op: 'add', tile: 'n', by: 1 }).n, 3);
  assert.equal(applyEffect(frozen, { op: 'toggle', tile: 'flag' }).flag, 'On');
  assert.equal(applyEffect({ ...frozen, flag: 'On' }, { op: 'toggle', tile: 'flag' }).flag, 'Off');
  assert.equal(applyEffect(frozen, { op: 'cycle', tile: 'mode', values: ['a', 'b', 'c'] }).mode, 'b');
  assert.equal(applyEffect({ mode: 'c' }, { op: 'cycle', tile: 'mode', values: ['a', 'b', 'c'] }).mode, 'a');
  assert.equal(applyEffect({ mode: 'zzz' }, { op: 'cycle', tile: 'mode', values: ['a', 'b'] }).mode, 'a');
  assert.equal(applyEffect(frozen, [{ op: 'set', tile: 'view', value: 'y' }, { op: 'add', tile: 'n', by: 1 }]).view, 'y');
  assert.deepEqual(applyEffect(frozen, { op: 'focus', target: 'box' }), start);
  assert.deepEqual(applyEffect(frozen, undefined), start);
  assert.deepEqual(frozen, start);
});

test('running every default shortcut through the engine and the stage is deterministic', () => {
  const run = () => {
    const mapper = new StreamingCinemaHubKeyMapper({ storage: memoryStorage(), platform: 'windows' });
    let tiles = { ...TILE_INITIAL };
    let now = 0;
    const fired = [];
    for (const action of DEFAULT_ACTIONS) {
      for (const step of action.combo.split(' ')) {
        const parts = step.split('+');
        const name = parts.pop();
        const event = key(name === 'Space' ? ' ' : name.length === 1 ? name.toLowerCase() : name, {
          ctrlKey: parts.includes('Ctrl'), altKey: parts.includes('Alt'), shiftKey: parts.includes('Shift'), metaKey: parts.includes('Meta')
        });
        now += 100;
        const outcome = mapper.handleKey(event, now);
        if (outcome.status === 'fired') {
          fired.push(outcome.actionId);
          tiles = applyEffect(tiles, EFFECTS[outcome.actionId]);
        }
      }
    }
    return { fired, tiles };
  };
  const first = run();
  assert.deepEqual(first.fired, DEFAULT_ACTIONS.map((action) => action.id));
  assert.deepEqual(run(), first);
  assert.notDeepEqual(first.tiles, TILE_INITIAL);
});

test('CINE-STREAM effects clamp, wrap, set and toggle against the real tiles', () => {
  const fromInitial = (id, times = 1) => {
    let tiles = { ...TILE_INITIAL };
    for (let i = 0; i < times; i += 1) tiles = applyEffect(tiles, EFFECTS[id]);
    return tiles;
  };
  assert.equal(fromInitial("seek-fwd", 1000).pos, 7200, 'seek-fwd stops at its maximum');
  assert.equal(fromInitial("vol-up", 1000).volume, 100, 'vol-up stops at its maximum');
  assert.equal(fromInitial("seek-back", 1000).pos, 0, 'seek-back stops at its minimum');
  assert.equal(fromInitial("vol-down", 1000).volume, 0, 'vol-down stops at its minimum');
  assert.equal(fromInitial("subs", 4).subs, "Off", 'subs wraps after a full lap');
  assert.equal(fromInitial("quality", 3).quality, "1080p", 'quality wraps after a full lap');
  assert.equal(fromInitial("lobby").view, "Lounge");
  assert.equal(fromInitial("queue").view, "Up next");
  assert.equal(fromInitial("play", 2).playing, TILE_INITIAL.playing, 'play toggles back');
  assert.equal(fromInitial("mute", 2).muted, TILE_INITIAL.muted, 'mute toggles back');
});

test('CINE-STREAM page copy is complete so no label renders as undefined', () => {
  for (const [name, value] of Object.entries(COPY)) {
    const text = typeof value === 'function' ? value(2) : value;
    assert.equal(typeof text, 'string', name);
    assert.ok(text.length > 3, name);
    assert.ok(!text.includes('undefined') && !text.includes('${'), name);
  }
  for (const action of DEFAULT_ACTIONS) assert.ok(action.label && action.hint, action.id);
});

test('CINE-STREAM refuses Ctrl+W on every action and keeps every default free of it', () => {
  const mapper = new StreamingCinemaHubKeyMapper({ storage: memoryStorage(), platform: 'windows' });
  for (const action of DEFAULT_ACTIONS) {
    const result = mapper.assignBinding(action.id, 'Ctrl+W');
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'reserved');
    assert.equal(mapper.getBinding(action.id), action.combo);
  }
});

test('CINE-STREAM resetDefaults after a full custom profile is byte-for-byte the shipped layout', () => {
  const storage = memoryStorage();
  const mapper = new StreamingCinemaHubKeyMapper({ storage, platform: 'windows' });
  DEFAULT_ACTIONS.forEach((action, index) => assert.equal(mapper.assignBinding(action.id, `${index < 9 ? 'Alt' : 'Ctrl+Alt'}+${(index % 9) + 1}`).ok, true));
  assert.equal(mapper.getBinding(DEFAULT_ACTIONS[0].id), 'Alt+1');
  mapper.resetDefaults();
  assert.deepEqual(mapper.bindings, Object.fromEntries(DEFAULT_ACTIONS.map((action) => [action.id, action.combo])));
  assert.equal(storage.map.has(STORAGE_KEY), false);
  assert.deepEqual(mapper.allConflicts(), []);
});

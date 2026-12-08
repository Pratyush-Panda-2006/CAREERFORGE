import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from './keyboard-mapper.js';

const { RoboticsAutomataKeyMapper: Mapper, DEFAULT_ACTIONS } = M;
const ev = (key, mods = {}, code = '') => ({ key, code, ctrlKey: !!mods.ctrl, altKey: !!mods.alt, shiftKey: !!mods.shift, metaKey: !!mods.meta });
const memory = () => {
  const data = new Map();
  return { data, getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)) };
};
const make = (extra = {}) => new Mapper({ storage: null, platform: 'windows', ...extra });
const A = (i) => DEFAULT_ACTIONS[i].id;
const act = (id, combo) => ({ id, label: id.toUpperCase(), group: 'g', hint: 'h', combo });

test('keyName normalises letters, named keys and modifiers', () => {
  assert.equal(M.keyName(ev('k')), 'K');
  assert.equal(M.keyName(ev('K', { shift: true })), 'K');
  assert.equal(M.keyName(ev(' ')), 'Space');
  assert.equal(M.keyName(ev('Esc')), 'Escape');
  assert.equal(M.keyName(ev('ArrowUp')), 'ArrowUp');
  assert.equal(M.keyName(ev('Control')), '');
  assert.equal(M.keyName(ev('Shift')), '');
  assert.equal(M.keyName(ev('Dead')), '');
  assert.equal(M.keyName(ev('Unidentified')), '');
  assert.equal(M.keyName(ev('')), '');
  assert.equal(M.keyName(null), '');
  assert.equal(M.keyName(ev('F5')), 'F5');
});

test('keyName falls back to the physical key when Shift or Alt change the character', () => {
  assert.equal(M.keyName(ev('!', { shift: true }, 'Digit1')), '1');
  assert.equal(M.keyName(ev('˚', { alt: true }, 'KeyK')), 'K');
  assert.equal(M.keyName(ev('}', { shift: true }, 'BracketRight')), ']');
  assert.equal(M.keyName(ev(']', {}, 'BracketRight')), ']');
});

test('chordFromEvent uses the fixed modifier order and ignores bare modifiers', () => {
  assert.equal(M.chordFromEvent(ev('k', { meta: true, shift: true, alt: true, ctrl: true })), 'Ctrl+Alt+Shift+Meta+K');
  assert.equal(M.chordFromEvent(ev('Control', { ctrl: true })), '');
  assert.equal(M.chordFromEvent(ev('a')), 'A');
  assert.deepEqual(M.heldModifiers(ev('x', { shift: true, ctrl: true })), ['Ctrl', 'Shift']);
});

test('canonicalChord and canonicalCombo accept aliases and reject nonsense', () => {
  assert.equal(M.canonicalChord('shift+ctrl+k'), 'Ctrl+Shift+K');
  assert.equal(M.canonicalChord('cmd+opt+up'), 'Alt+Meta+ArrowUp');
  assert.equal(M.canonicalChord('Ctrl++'), 'Ctrl++');
  assert.equal(M.canonicalChord('+'), '+');
  assert.equal(M.canonicalChord('Ctrl+'), null);
  assert.equal(M.canonicalChord('Ctrl+Ctrl+K'), null);
  assert.equal(M.canonicalChord('Ctrl+Shift'), null);
  assert.equal(M.canonicalChord(''), null);
  assert.equal(M.canonicalChord(7), null);
  assert.equal(M.canonicalCombo(' g   h '), 'G H');
  assert.equal(M.canonicalCombo('ctrl+k ctrl+s'), 'Ctrl+K Ctrl+S');
  assert.equal(M.canonicalCombo('a b c'), null);
  assert.equal(M.canonicalCombo(''), null);
  assert.equal(M.canonicalCombo(null), null);
  assert.deepEqual(M.comboSteps('G H'), ['G', 'H']);
  assert.deepEqual(M.comboSteps(null), []);
});

test('display, spoken form and platform detection', () => {
  assert.equal(M.displayCombo('ctrl+shift+k'), 'Ctrl+Shift+K');
  assert.equal(M.displayCombo('g h'), 'G then H');
  assert.equal(M.displayCombo('Meta+ArrowUp', 'windows'), 'Win+↑');
  assert.equal(M.displayCombo('Ctrl+Alt+Shift+Meta+K', 'mac'), '⌃⌥⇧⌘K');
  assert.equal(M.displayCombo('Enter', 'mac'), '↩');
  assert.equal(M.spokenCombo('Ctrl+Shift+K'), 'Control plus Shift plus K');
  assert.equal(M.spokenCombo('Alt+[', 'mac'), 'Option plus left bracket');
  assert.equal(M.spokenCombo('g h'), 'G then H');
  assert.deepEqual(M.stepLabels('Ctrl+K S'), [['Ctrl', 'K'], ['S']]);
  assert.equal(M.detectPlatform({ platform: 'MacIntel' }), 'mac');
  assert.equal(M.detectPlatform({ userAgent: 'Windows NT 10' }), 'windows');
  assert.equal(M.detectPlatform({}), 'windows');
});

test('classifyReserved refuses tab and window keys and warns about the rest', () => {
  assert.equal(M.classifyReserved('Ctrl+T').level, 'refuse');
  assert.equal(M.classifyReserved('Ctrl+W').level, 'refuse');
  assert.equal(M.classifyReserved('Alt+F4').level, 'refuse');
  assert.equal(M.classifyReserved('Ctrl+F').level, 'warn');
  assert.equal(M.classifyReserved('Meta+F').level, 'warn');
  assert.equal(M.classifyReserved('F5').level, 'warn');
  assert.equal(M.classifyReserved('Ctrl+K'), null);
  assert.equal(M.classifyReserved('nonsense+'), null);
  assert.equal(M.classifyReserved('G Ctrl+W').level, 'refuse');
  assert.equal(M.classifyReserved('Ctrl+F Ctrl+W').level, 'refuse');
  assert.equal(M.classifyReserved('G H'), null);
});

test('pathRelation compares whole sequences', () => {
  assert.equal(M.pathRelation('A', 'A'), 'same');
  assert.equal(M.pathRelation('G', 'G H'), 'covers');
  assert.equal(M.pathRelation('G H', 'G'), 'covered-by');
  assert.equal(M.pathRelation('G H', 'G J'), null);
  assert.equal(M.pathRelation('A', 'B'), null);
  assert.equal(M.pathRelation('G H', 'G H'), 'same');
});

test('the default actions are valid, unique and free of conflicts or refused keys', () => {
  const m = make();
  const ids = DEFAULT_ACTIONS.map((a) => a.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(m.activeConflicts(), []);
  for (const a of m.actions) {
    assert.equal(a.combo, M.canonicalCombo(a.combo));
    assert.notEqual(M.classifyReserved(a.combo)?.level, 'refuse', a.id);
    assert.ok(a.label && a.hint && a.group, a.id);
  }
  assert.equal(new Set(m.actions.map((a) => a.combo)).size, m.actions.length);
});

test('invalid default combos are rejected at construction', () => {
  assert.throws(() => new Mapper({ storage: null, actions: [act('x', 'Ctrl+')] }), TypeError);
});

test('formatCombo matches chordFromEvent', () => {
  assert.equal(make().formatCombo(ev('k', { ctrl: true, shift: true })), 'Ctrl+Shift+K');
});

test('assignBinding: simple assign, unchanged, invalid and unknown action', () => {
  const m = make();
  const r = m.assignBinding(A(0), 'ctrl+shift+k');
  assert.equal(r.ok, true);
  assert.equal(r.status, 'assigned');
  assert.equal(m.binding(A(0)), 'Ctrl+Shift+K');
  assert.equal(m.isCustom(A(0)), true);
  assert.equal(m.assignBinding(A(0), 'Ctrl+Shift+K').status, 'unchanged');
  assert.equal(m.assignBinding(A(0), 'Ctrl+').reason, 'invalid');
  assert.equal(m.assignBinding('nope', 'K').reason, 'unknown-action');
  assert.equal(m.isCustom('nope'), false);
});

test('assignBinding refuses Esc, Tab and refused browser keys without changing anything', () => {
  const m = make();
  const before = { ...m.bindings };
  for (const bad of ['Escape', 'Tab', 'Shift+Tab', 'G Escape']) assert.equal(m.assignBinding(A(0), bad).reason, 'navigation-key', bad);
  const t = m.assignBinding(A(0), 'Ctrl+T');
  assert.equal(t.ok, false);
  assert.equal(t.reason, 'reserved');
  assert.match(t.message, /opens a new tab/);
  assert.equal(m.assignBinding(A(0), 'ctrl+w').reason, 'reserved');
  assert.equal(m.assignBinding(A(0), 'G Ctrl+W').reason, 'reserved');
  assert.deepEqual(m.bindings, before);
});

test('assignBinding allows reserved warnings with a message', () => {
  const r = make().assignBinding(A(0), 'Ctrl+F');
  assert.equal(r.ok, true);
  assert.equal(r.warnings.length, 1);
  assert.match(r.message, /opens find in page/);
});

test('exact conflicts need a choice and change nothing until one is made', () => {
  const m = make();
  const other = m.binding(A(1));
  const r = m.assignBinding(A(0), other);
  assert.equal(r.ok, false);
  assert.equal(r.status, 'needs-choice');
  assert.equal(r.conflicts.length, 1);
  assert.equal(r.conflicts[0].relation, 'same');
  assert.equal(m.binding(A(0)), M.canonicalCombo(DEFAULT_ACTIONS[0].combo));
  assert.match(r.message, /already runs/);
  assert.equal(m.assignBinding(A(0), other, { resolve: 'nonsense' }).reason, 'bad-resolution');
});

test('swap trades the two shortcuts', () => {
  const m = make();
  const a = m.binding(A(0));
  const b = m.binding(A(1));
  const r = m.assignBinding(A(0), b, { resolve: 'swap' });
  assert.equal(r.swappedWith, A(1));
  assert.equal(m.binding(A(0)), b);
  assert.equal(m.binding(A(1)), a);
  assert.deepEqual(m.activeConflicts(), []);
});

test('swap hands over nothing when the first action was unbound', () => {
  const m = make();
  m.clearBinding(A(0));
  const r = m.assignBinding(A(0), m.binding(A(1)), { resolve: 'swap' });
  assert.equal(r.ok, true);
  assert.equal(m.binding(A(1)), null);
});

test('replace unbinds the other action', () => {
  const m = make();
  const b = m.binding(A(1));
  const r = m.assignBinding(A(0), b, { resolve: 'replace' });
  assert.deepEqual(r.unbound, [A(1)]);
  assert.equal(m.binding(A(1)), null);
  assert.equal(m.binding(A(0)), b);
  assert.match(r.message, /Unassigned/);
});

test('keep both leaves a reported conflict', () => {
  const m = make();
  const r = m.assignBinding(A(0), m.binding(A(1)), { resolve: 'both' });
  assert.equal(r.keptBoth, true);
  const pairs = m.activeConflicts();
  assert.equal(pairs.length, 1);
  assert.equal(pairs[0].relation, 'same');
  assert.deepEqual([pairs[0].first, pairs[0].second], [A(0), A(1)]);
});

test('swap is unavailable for prefix conflicts or several conflicts', () => {
  const m = make({ actions: [act('a', 'G'), act('b', 'H J'), act('c', 'H K')] });
  const r = m.assignBinding('a', 'H', { resolve: 'swap' });
  assert.equal(r.reason, 'swap-unavailable');
  assert.equal(m.binding('a'), 'G');
});

test('prefix conflicts are found in both directions', () => {
  const m = make({ actions: [act('go', 'G H'), act('grip', 'X'), act('two', 'Y Z'), act('f', 'F')] });
  assert.equal(m.detectConflicts('G', 'grip')[0].relation, 'covers');
  assert.equal(m.detectConflicts('Y Z', null)[0].relation, 'same');
  assert.equal(m.detectConflicts('F G', null)[0].relation, 'covered-by');
  assert.match(m.assignBinding('grip', 'G').message, /first step of GO/);
  assert.match(m.assignBinding('go', 'F G').message, /swallowed by F/);
  assert.equal(m.detectConflicts('bad+', null).length, 0);
});

test('detectConflicts ignores the action itself and unbound actions', () => {
  const m = make();
  assert.equal(m.detectConflicts(m.binding(A(0)), A(0)).length, 0);
  const second = m.binding(A(1));
  m.clearBinding(A(1));
  assert.equal(m.detectConflicts(second, null).length, 0);
});

test('clearBinding, resetAction and resetDefaults', () => {
  const m = make();
  assert.equal(m.clearBinding('nope'), false);
  m.assignBinding(A(0), 'Ctrl+Shift+K');
  assert.equal(m.resetAction(A(0)).status, 'reset');
  assert.equal(m.isCustom(A(0)), false);
  assert.equal(m.resetAction('nope').reason, 'unknown-action');
  const first = m.binding(A(0));
  m.assignBinding(A(1), first, { resolve: 'replace' });
  assert.equal(m.resetAction(A(0)).swappedWith, A(1));
  m.assignBinding(A(2), 'Ctrl+Shift+J');
  m.clearBinding(A(3));
  assert.deepEqual(m.resetDefaults(), m.defaultBindings());
  assert.equal(m.active, M.DEFAULT_PROFILE);
  assert.deepEqual(m.activeConflicts(), []);
});

test('profiles: save, load, update, delete and limits', () => {
  const m = make();
  assert.equal(m.saveProfile('   ').reason, 'name-empty');
  assert.equal(m.saveProfile('x'.repeat(M.MAX_PROFILE_NAME + 1)).reason, 'name-long');
  assert.equal(m.saveProfile('factory DEFAULT').reason, 'name-reserved');
  m.assignBinding(A(0), 'Ctrl+Shift+K');
  assert.equal(m.isModified(), true);
  const saved = m.saveProfile('  Left   handed ');
  assert.equal(saved.status, 'saved');
  assert.equal(saved.name, 'Left handed');
  assert.equal(m.active, 'Left handed');
  assert.equal(m.isModified(), false);
  m.resetDefaults();
  assert.equal(m.binding(A(0)), M.canonicalCombo(DEFAULT_ACTIONS[0].combo));
  assert.equal(m.loadProfile('Left handed').ok, true);
  assert.equal(m.binding(A(0)), 'Ctrl+Shift+K');
  assert.equal(m.saveProfile('left HANDED').status, 'updated');
  assert.deepEqual(m.profileNames(), [M.DEFAULT_PROFILE, 'Left handed']);
  assert.equal(m.loadProfile('nope').reason, 'no-profile');
  assert.equal(m.loadProfile(M.DEFAULT_PROFILE).ok, true);
  assert.equal(m.isModified(), false);
  assert.equal(m.deleteProfile(M.DEFAULT_PROFILE).reason, 'built-in');
  assert.equal(m.deleteProfile('nope').reason, 'no-profile');
  assert.equal(m.deleteProfile('Left handed').status, 'deleted');
  assert.deepEqual(m.profileNames(), [M.DEFAULT_PROFILE]);
  for (let i = 0; i < M.MAX_PROFILES; i += 1) assert.equal(m.saveProfile(`P${i}`).ok, true);
  assert.equal(m.saveProfile('One too many').reason, 'too-many');
  assert.equal(m.saveProfile('p0').status, 'updated');
});

test('deleting the active profile keeps the working keys', () => {
  const m = make();
  m.assignBinding(A(0), 'Ctrl+Shift+K');
  m.saveProfile('Mine');
  m.deleteProfile('Mine');
  assert.equal(m.active, M.DEFAULT_PROFILE);
  assert.equal(m.binding(A(0)), 'Ctrl+Shift+K');
  assert.equal(m.isModified(), true);
});

test('persistence round trip through storage', () => {
  const store = memory();
  const m = make({ storage: store });
  m.assignBinding(A(0), 'Ctrl+Shift+K');
  m.clearBinding(A(1));
  m.saveProfile('Mine');
  m.assignBinding(A(2), 'Ctrl+Shift+J');
  const again = make({ storage: store });
  assert.equal(again.binding(A(0)), 'Ctrl+Shift+K');
  assert.equal(again.binding(A(1)), null);
  assert.equal(again.binding(A(2)), 'Ctrl+Shift+J');
  assert.equal(again.active, 'Mine');
  assert.deepEqual(again.profileNames(), [M.DEFAULT_PROFILE, 'Mine']);
  assert.equal(again.isModified(), true);
  assert.equal(JSON.parse(store.data.get(M.STORAGE_KEY)).version, 1);
});

test('corrupt, foreign or hostile stored data falls back safely', () => {
  const bad = ['{not json', '[]', 'null', '"x"', JSON.stringify({ version: 99, bindings: {} })];
  for (const text of bad) {
    const store = memory();
    store.data.set(M.STORAGE_KEY, text);
    const m = make({ storage: store });
    assert.deepEqual(m.bindings, m.defaultBindings(), text);
  }
  const store = memory();
  store.data.set(M.STORAGE_KEY, JSON.stringify({
    version: 1,
    active: 'Ghost',
    bindings: { [A(0)]: 'ctrl+shift+k', [A(1)]: 'Ctrl+', [A(2)]: 5, ghost: 'Q', [A(3)]: null },
    profiles: { ok: { [A(0)]: 'F9' }, '': {}, [M.DEFAULT_PROFILE]: {}, ['x'.repeat(40)]: {}, bad: 7 }
  }));
  const m = make({ storage: store });
  assert.equal(m.binding(A(0)), 'Ctrl+Shift+K');
  assert.equal(m.binding(A(1)), M.canonicalCombo(DEFAULT_ACTIONS[1].combo));
  assert.equal(m.binding(A(2)), M.canonicalCombo(DEFAULT_ACTIONS[2].combo));
  assert.equal(m.binding(A(3)), null);
  assert.equal('ghost' in m.bindings, false);
  assert.equal(m.active, M.DEFAULT_PROFILE);
  assert.deepEqual(m.profileNames(), [M.DEFAULT_PROFILE, 'bad', 'ok']);
  assert.equal(m.profiles.bad[A(0)], M.canonicalCombo(DEFAULT_ACTIONS[0].combo));
});

test('storage that throws never breaks the mapper', () => {
  const angry = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('full'); } };
  const m = make({ storage: angry });
  assert.equal(m.storageOk, false);
  assert.equal(m.assignBinding(A(0), 'Ctrl+Shift+K').ok, true);
  assert.equal(m.binding(A(0)), 'Ctrl+Shift+K');
  const setOnly = { getItem: () => null, setItem() { throw new Error('quota'); } };
  const n = make({ storage: setOnly });
  assert.equal(n.assignBinding(A(0), 'Ctrl+Shift+K').ok, true);
  assert.equal(n.storageOk, false);
  assert.equal(make({ storage: null }).storageOk, false);
});

test('capture: modifiers, chord, second step, Tab, restart and Esc', () => {
  const m = make();
  assert.equal(m.captureKey(ev('k')).status, 'idle');
  assert.equal(m.beginCapture('nope'), false);
  assert.equal(m.beginCapture(A(0)), true);
  assert.equal(m.isCapturing, true);
  const held = m.captureKey(ev('Control', { ctrl: true }));
  assert.equal(held.status, 'modifiers');
  assert.deepEqual(held.held, ['Ctrl']);
  assert.equal(m.captureKey(ev('Tab')).status, 'ignored');
  const one = m.captureKey(ev('k', { ctrl: true, shift: true }));
  assert.equal(one.combo, 'Ctrl+Shift+K');
  assert.equal(one.ready, true);
  assert.equal(one.canAddStep, true);
  assert.equal(m.captureKey(ev('j')).combo, 'J');
  assert.equal(m.armSecondStep(), true);
  assert.equal(m.armSecondStep(), false);
  const two = m.captureKey(ev('u'));
  assert.equal(two.combo, 'J U');
  assert.equal(two.canAddStep, false);
  assert.equal(m.restartCapture(), true);
  assert.equal(m.commitCapture().status, 'empty');
  m.captureKey(ev('Escape'));
  assert.equal(m.isCapturing, false);
  assert.equal(m.restartCapture(), false);
  assert.equal(m.commitCapture().status, 'idle');
});

test('capture flags reserved keys, conflicts and navigation keys', () => {
  const m = make({ actions: [act('one', 'A'), act('two', 'B')] });
  m.beginCapture('one');
  const refused = m.captureKey(ev('w', { ctrl: true }));
  assert.equal(refused.ready, false);
  assert.equal(refused.reserved.level, 'refuse');
  assert.equal(m.commitCapture().ok, false);
  assert.equal(m.isCapturing, true);
  const warn = m.captureKey(ev('f', { ctrl: true }));
  assert.equal(warn.ready, true);
  assert.equal(warn.reserved.level, 'warn');
  assert.equal(m.captureKey(ev('b')).conflicts.length, 1);
  assert.equal(m.captureKey(ev('Tab', { shift: true })).status, 'ignored');
  assert.equal(m.captureKey(ev('Escape', { shift: true })).status, 'captured');
  assert.equal(m.captureKey(ev('Escape')).status, 'cancelled');
});

test('commitCapture applies a binding, honours a resolution and ends the capture', () => {
  const m = make({ actions: [act('one', 'A'), act('two', 'B')] });
  m.beginCapture('one');
  m.captureKey(ev('b'));
  assert.equal(m.commitCapture().status, 'needs-choice');
  assert.equal(m.isCapturing, true);
  const done = m.commitCapture('swap');
  assert.equal(done.ok, true);
  assert.equal(done.actionId, 'one');
  assert.equal(m.isCapturing, false);
  assert.equal(m.binding('two'), 'A');
  m.beginCapture('two');
  m.captureKey(ev('k', { ctrl: true, shift: true }));
  assert.equal(m.commitCapture().status, 'assigned');
  assert.equal(m.cancelCapture(), false);
});

test('resetDefaults cancels a running capture', () => {
  const m = make();
  m.beginCapture(A(0));
  m.resetDefaults();
  assert.equal(m.isCapturing, false);
});

test('handleKey fires single keys, ignores unbound keys and bare modifiers', () => {
  const m = make({ actions: [act('one', 'A'), act('two', 'Shift+B')] });
  const hit = m.handleKey(ev('a'), 0);
  assert.equal(hit.status, 'fired');
  assert.deepEqual(hit.actionIds, ['one']);
  assert.deepEqual(m.handleKey(ev('B', { shift: true }), 0).actionIds, ['two']);
  assert.equal(m.handleKey(ev('F9'), 0).status, 'none');
  assert.equal(m.handleKey(ev('Shift', { shift: true }), 0).status, 'none');
  m.beginCapture('one');
  assert.equal(m.handleKey(ev('a'), 0).status, 'capturing');
});

test('handleKey two step sequences, window expiry and mismatch recovery', () => {
  const m = make({ actions: [act('seq', 'G H'), act('solo', 'X')] });
  assert.equal(m.handleKey(ev('g'), 0).status, 'pending');
  assert.deepEqual(m.pendingSteps, ['G']);
  assert.deepEqual(m.handleKey(ev('h'), 500).actionIds, ['seq']);
  assert.deepEqual(m.pendingSteps, []);
  m.handleKey(ev('g'), 0);
  assert.equal(m.handleKey(ev('h'), M.SEQUENCE_WINDOW_MS + 1).status, 'none');
  m.handleKey(ev('g'), 0);
  assert.deepEqual(m.handleKey(ev('x'), 100).actionIds, ['solo']);
  m.handleKey(ev('g'), 0);
  assert.equal(m.handleKey(ev('g'), 100).status, 'pending');
});

test('handleKey fires every action of a kept-both shortcut and prefers the shorter chord', () => {
  const m = make({ actions: [act('one', 'A'), act('two', 'B')] });
  m.assignBinding('one', 'B', { resolve: 'both' });
  assert.deepEqual(m.handleKey(ev('b'), 0).actionIds.sort(), ['one', 'two']);
  const n = make({ actions: [act('short', 'G'), act('long', 'G H')] });
  assert.deepEqual(n.handleKey(ev('g'), 0).actionIds, ['short']);
  assert.equal(n.activeConflicts()[0].relation, 'covers');
});

test('activeConflicts reports prefix pairs and nothing for unbound actions', () => {
  const m = make({ actions: [act('a', 'G'), act('b', 'G H'), act('c', 'Q')] });
  assert.equal(m.activeConflicts().length, 1);
  m.clearBinding('a');
  assert.equal(m.activeConflicts().length, 0);
});

test('label shows Unassigned for empty bindings and follows the platform', () => {
  const m = make({ platform: 'mac' });
  assert.equal(m.label(null), 'Unassigned');
  assert.equal(m.label('Meta+K'), '⌘K');
  m.platform = 'windows';
  assert.equal(m.label('Meta+K'), 'Win+K');
});

/* ---- AUTOMATA arm model ---- */
const { initialArm, applyArmAction, forwardKinematics, armGeometry, LIMITS, JOG_STEP, MAX_WAYPOINTS, HOME_POSE } = M;

test('arm starts at the home pose with nothing stored', () => {
  const arm = initialArm();
  assert.equal(arm.base, HOME_POSE.base);
  assert.equal(arm.gripperOpen, true);
  assert.deepEqual(arm.waypoints, []);
  assert.equal(arm.eStop, false);
});

test('every default action has a handler', () => {
  for (const a of DEFAULT_ACTIONS) {
    const r = applyArmAction(initialArm(), a.id);
    assert.ok(typeof r.message === 'string' && !/Unknown/.test(r.message), a.id);
  }
  assert.match(applyArmAction(initialArm(), 'ghost').message, /Unknown action/);
});

test('jog actions step by five degrees and never mutate the input', () => {
  const arm = initialArm();
  const frozen = JSON.stringify(arm);
  assert.equal(applyArmAction(arm, 'base-right').arm.base, JOG_STEP);
  assert.equal(applyArmAction(arm, 'base-left').arm.base, -JOG_STEP);
  assert.equal(applyArmAction(arm, 'shoulder-up').arm.shoulder, HOME_POSE.shoulder + JOG_STEP);
  assert.equal(applyArmAction(arm, 'elbow-down').arm.elbow, HOME_POSE.elbow - JOG_STEP);
  assert.equal(JSON.stringify(arm), frozen);
});

test('joints stop at their limits and say so', () => {
  let arm = { ...initialArm(), shoulder: LIMITS.shoulder.max };
  const r = applyArmAction(arm, 'shoulder-up');
  assert.equal(r.blocked, true);
  assert.equal(r.arm.shoulder, LIMITS.shoulder.max);
  assert.match(r.message, /limit/);
  arm = { ...initialArm(), base: LIMITS.base.min };
  assert.equal(applyArmAction(arm, 'base-left').blocked, true);
  arm = { ...initialArm(), elbow: LIMITS.elbow.max - 5 };
  assert.equal(applyArmAction(arm, 'elbow-up').arm.elbow, LIMITS.elbow.max);
});

test('gripper toggles and home restores the pose', () => {
  let arm = applyArmAction(initialArm(), 'gripper').arm;
  assert.equal(arm.gripperOpen, false);
  arm = applyArmAction(arm, 'gripper').arm;
  assert.equal(arm.gripperOpen, true);
  arm = applyArmAction({ ...arm, base: 40, shoulder: 10, elbow: 20, gripperOpen: false, cursor: 2 }, 'home').arm;
  assert.deepEqual([arm.base, arm.shoulder, arm.elbow, arm.gripperOpen, arm.cursor], [0, 60, -90, true, -1]);
});

test('waypoints record, cycle, clear and cap at six', () => {
  let arm = initialArm();
  assert.equal(applyArmAction(arm, 'next-waypoint').blocked, true);
  arm = applyArmAction(arm, 'waypoint').arm;
  arm = applyArmAction(applyArmAction(arm, 'base-right').arm, 'waypoint').arm;
  assert.equal(arm.waypoints.length, 2);
  assert.equal(arm.cursor, 1);
  const first = applyArmAction(arm, 'next-waypoint');
  assert.equal(first.arm.cursor, 0);
  assert.equal(first.arm.base, 0);
  assert.match(first.message, /waypoint 1 of 2/);
  assert.equal(applyArmAction(first.arm, 'next-waypoint').arm.cursor, 1);
  for (let i = 0; i < 10; i += 1) arm = applyArmAction(arm, 'waypoint').arm;
  assert.equal(arm.waypoints.length, MAX_WAYPOINTS);
  assert.equal(applyArmAction(arm, 'waypoint').blocked, true);
  assert.deepEqual(applyArmAction(arm, 'clear-path').arm.waypoints, []);
});

test('emergency stop freezes motion until released', () => {
  let arm = applyArmAction(initialArm(), 'estop').arm;
  assert.equal(arm.eStop, true);
  for (const id of ['base-right', 'gripper', 'home', 'waypoint', 'next-waypoint', 'clear-path']) {
    const r = applyArmAction(arm, id);
    assert.equal(r.blocked, true, id);
    assert.equal(r.arm, arm);
  }
  arm = applyArmAction(arm, 'estop').arm;
  assert.equal(arm.eStop, false);
  assert.equal(applyArmAction(arm, 'base-right').blocked, false);
});

test('forward kinematics for known poses', () => {
  const home = forwardKinematics(initialArm());
  assert.ok(Math.abs(home.reach - (50 + 80 * Math.cos(-Math.PI / 6))) < 1e-9);
  assert.ok(Math.abs(home.height - (100 * Math.sin(Math.PI / 3) - 40)) < 1e-9);
  const straight = forwardKinematics({ ...initialArm(), shoulder: 0, elbow: 0 });
  assert.ok(Math.abs(straight.reach - 180) < 1e-9);
  assert.ok(Math.abs(straight.height) < 1e-9);
  const turned = forwardKinematics({ ...initialArm(), shoulder: 0, elbow: 0, base: 90 });
  assert.ok(Math.abs(turned.x) < 1e-9 && Math.abs(turned.y - 180) < 1e-9);
});

test('arm geometry keeps link lengths and jaw spread follows the gripper', () => {
  const open = armGeometry(initialArm());
  const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
  assert.ok(Math.abs(dist(open.origin, open.elbow) - 100) < 1e-6);
  assert.ok(Math.abs(dist(open.elbow, open.tip) - 80) < 1e-6);
  const closed = armGeometry({ ...initialArm(), gripperOpen: false });
  assert.ok(dist(open.jawA.from, open.jawB.from) > dist(closed.jawA.from, closed.jawB.from));
});


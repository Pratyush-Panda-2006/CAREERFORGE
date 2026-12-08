import test from 'node:test';
import assert from 'node:assert/strict';
import {
  QuantumForgeKeyMapper as Mapper,
  KeyRecorder,
  DEFAULT_ACTIONS,
  STORAGE_KEY,
  formatCombo,
  keyNameFromEvent,
  parseCombo,
  normalizeCombo,
  comboSteps,
  displayCombo,
  displayTokens,
  classifyReserved,
  createSequenceMatcher,
  detectPlatform
} from './keyboard-mapper.js';

const ev = (key, mods = {}, code = '') => ({ key, code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...mods });

const memoryStorage = () => {
  const data = new Map();
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k)
  };
};

test('module imports in node without a DOM', () => {
  assert.equal(typeof document, 'undefined');
  assert.ok(DEFAULT_ACTIONS.length >= 8);
});

test('formatCombo orders modifiers Ctrl, Alt, Shift, Meta', () => {
  assert.equal(formatCombo(ev('z', { metaKey: true, shiftKey: true, altKey: true, ctrlKey: true }, 'KeyZ')), 'Ctrl+Alt+Shift+Meta+Z');
  assert.equal(formatCombo(ev('Z', { shiftKey: true, ctrlKey: true }, 'KeyZ')), 'Ctrl+Shift+Z');
  assert.equal(formatCombo(ev('h', { altKey: true }, 'KeyH')), 'Alt+H');
});

test('formatCombo ignores modifier-only and dead key presses', () => {
  for (const k of ['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'Dead', 'Unidentified']) {
    assert.equal(formatCombo(ev(k, { ctrlKey: true })), '', k);
  }
  assert.equal(formatCombo(null), '');
  assert.equal(formatCombo(undefined), '');
  assert.equal(formatCombo({}), '');
});

test('formatCombo names special keys and uses code for letters and digits', () => {
  assert.equal(formatCombo(ev(' ', { ctrlKey: true }, 'Space')), 'Ctrl+Space');
  assert.equal(formatCombo(ev('ArrowUp', { altKey: true })), 'Alt+Up');
  assert.equal(formatCombo(ev('Escape')), 'Esc');
  assert.equal(formatCombo(ev('!', { shiftKey: true }, 'Digit1')), 'Shift+1');
  assert.equal(formatCombo(ev('F5')), 'F5');
  assert.equal(formatCombo(ev('f12', {})), 'F12');
  assert.equal(formatCombo(ev('+', { ctrlKey: true }, 'Equal')), 'Ctrl+Plus');
  assert.equal(formatCombo(ev('Enter', { ctrlKey: true })), 'Ctrl+Enter');
  assert.equal(keyNameFromEvent(ev('ü')), 'Ü');
});

test('parseCombo and normalizeCombo accept many spellings', () => {
  assert.equal(normalizeCombo('control+shift+z'), 'Ctrl+Shift+Z');
  assert.equal(normalizeCombo('Shift+Ctrl+Z'), 'Ctrl+Shift+Z');
  assert.equal(normalizeCombo('cmd+k'), 'Meta+K');
  assert.equal(normalizeCombo('Option+Up'), 'Alt+Up');
  assert.equal(normalizeCombo('  ctrl+k   ctrl+e '), 'Ctrl+K Ctrl+E');
  assert.equal(normalizeCombo('escape'), 'Esc');
  assert.equal(normalizeCombo('ctrl+f5'), 'Ctrl+F5');
});

test('invalid shortcuts are rejected', () => {
  for (const bad of ['', '   ', 'Ctrl+', '+K', 'Ctrl+Ctrl+K', 'Ctrl+Shift', 'Ctrl+K Ctrl+L Ctrl+M', 'Ctrl+K++', 'Foo+K', 'Ctrl+K L!', null, undefined, 5]) {
    assert.equal(normalizeCombo(bad), null, String(bad));
  }
  assert.equal(parseCombo('Ctrl+K').length, 1);
  assert.deepEqual(comboSteps('Ctrl+K Ctrl+E'), ['Ctrl+K', 'Ctrl+E']);
  assert.deepEqual(comboSteps('nope+'), []);
});

test('display is platform aware', () => {
  assert.equal(displayCombo('Ctrl+Shift+Z', 'win'), 'Ctrl + Shift + Z');
  assert.equal(displayCombo('Ctrl+Shift+Z', 'mac'), '⌃⇧Z');
  assert.equal(displayCombo('Meta+K', 'win'), 'Win + K');
  assert.equal(displayCombo('Meta+K', 'mac'), '⌘K');
  assert.equal(displayCombo('Ctrl+K Ctrl+E', 'win'), 'Ctrl + K then Ctrl + E');
  assert.equal(displayCombo('Alt+Up', 'mac'), '⌥↑');
  assert.deepEqual(displayTokens('Ctrl+Enter'), [['Ctrl', 'Enter']]);
  assert.equal(displayCombo('garbage+'), '');
  assert.deepEqual(displayTokens('Ctrl+Plus'), [['Ctrl', '+']]);
});

test('detectPlatform reads navigator-like objects', () => {
  assert.equal(detectPlatform({ platform: 'MacIntel' }), 'mac');
  assert.equal(detectPlatform({ platform: 'Win32' }), 'win');
  assert.equal(detectPlatform({ userAgentData: { platform: 'macOS' }, platform: '' }), 'mac');
  assert.equal(detectPlatform(null), 'win');
});

test('Ctrl+T and Ctrl+W are refused, other browser shortcuts only warn', () => {
  assert.equal(classifyReserved('Ctrl+T'), 'refused');
  assert.equal(classifyReserved('Ctrl+W'), 'refused');
  assert.equal(classifyReserved('Ctrl+K Ctrl+W'), 'refused');
  assert.equal(classifyReserved('Ctrl+S'), 'warn');
  assert.equal(classifyReserved('F5'), 'warn');
  assert.equal(classifyReserved('Ctrl+Shift+Z'), null);
  assert.equal(classifyReserved('nonsense+'), null);
});

test('assignBinding stores a normalised shortcut and reports no conflict', () => {
  const m = new Mapper();
  const r = m.assignBinding('add-hadamard', 'alt+shift+h');
  assert.equal(r.ok, true);
  assert.equal(m.getBinding('add-hadamard'), 'Alt+Shift+H');
  assert.deepEqual(r.warnings, []);
  assert.equal(m.list().find((a) => a.id === 'add-hadamard').isDefault, false);
});

test('assignBinding refuses reserved, invalid and unknown input without changing state', () => {
  const m = new Mapper();
  const before = JSON.stringify(m.list());
  assert.equal(m.assignBinding('add-hadamard', 'Ctrl+T').reason, 'reserved');
  assert.equal(m.assignBinding('add-hadamard', 'ctrl+w').reason, 'reserved');
  assert.equal(m.assignBinding('add-hadamard', 'Ctrl+').reason, 'invalid');
  assert.equal(m.assignBinding('nope', 'Ctrl+J').reason, 'unknown-action');
  assert.equal(JSON.stringify(m.list()), before);
});

test('warned shortcuts are assigned with a warning', () => {
  const m = new Mapper();
  const r = m.assignBinding('add-cnot', 'Ctrl+S');
  assert.equal(r.ok, true);
  assert.deepEqual(r.warnings, ['browser-shortcut']);
});

test('detectConflicts finds exact matches and ignores the action itself', () => {
  const m = new Mapper();
  const c = m.detectConflicts('ctrl+z');
  assert.equal(c.length, 1);
  assert.deepEqual([c[0].actionId, c[0].kind], ['undo-gate', 'exact']);
  assert.deepEqual(m.detectConflicts('Ctrl+Z', { ignore: 'undo-gate' }), []);
  assert.deepEqual(m.detectConflicts('Ctrl+Q'), []);
  assert.deepEqual(m.detectConflicts('bad+'), []);
});

test('detectConflicts finds sequence prefix collisions in both directions', () => {
  const m = new Mapper();
  // Ctrl+K is the first step of two existing sequences.
  const single = m.detectConflicts('Ctrl+K');
  assert.deepEqual(single.map((c) => c.kind), ['shadowed-by', 'shadowed-by']);
  assert.deepEqual(single.map((c) => c.actionId).sort(), ['clear-circuit', 'export-qasm']);
  // A new sequence whose first step is an existing single chord is shadowed by it.
  const seq = m.detectConflicts('Ctrl+B Ctrl+X');
  assert.deepEqual(seq.map((c) => [c.actionId, c.kind]), [['toggle-bloch', 'shadows']]);
  // Sequences that merely share a first step do not collide.
  assert.deepEqual(m.detectConflicts('Ctrl+K Ctrl+Q'), []);
  assert.equal(m.detectConflicts('Ctrl+K Ctrl+E')[0].kind, 'exact');
});

test('a conflict blocks assignment until a resolution is chosen', () => {
  const m = new Mapper();
  const r = m.assignBinding('add-cnot', 'Ctrl+Z');
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'conflict');
  assert.equal(r.conflicts[0].actionId, 'undo-gate');
  assert.equal(m.getBinding('add-cnot'), 'Alt+C');
  assert.equal(m.getBinding('undo-gate'), 'Ctrl+Z');
});

test('resolution replace unbinds the other action', () => {
  const m = new Mapper();
  const r = m.assignBinding('add-cnot', 'Ctrl+Z', { resolution: 'replace' });
  assert.equal(r.ok, true);
  assert.equal(m.getBinding('add-cnot'), 'Ctrl+Z');
  assert.equal(m.getBinding('undo-gate'), null);
  assert.equal(m.conflictReport().length, 0);
});

test('resolution swap gives the other action the old shortcut', () => {
  const m = new Mapper();
  const r = m.assignBinding('add-cnot', 'Ctrl+Z', { resolution: 'swap' });
  assert.equal(r.ok, true);
  assert.equal(m.getBinding('add-cnot'), 'Ctrl+Z');
  assert.equal(m.getBinding('undo-gate'), 'Alt+C');
});

test('swap is refused for prefix conflicts and for several conflicts', () => {
  const m = new Mapper();
  assert.equal(m.assignBinding('add-cnot', 'Ctrl+K', { resolution: 'swap' }).reason, 'cannot-swap');
  assert.equal(m.getBinding('add-cnot'), 'Alt+C');
});

test('resolution keep-both binds anyway and the report lists the clash', () => {
  const m = new Mapper();
  const r = m.assignBinding('add-cnot', 'Ctrl+Z', { resolution: 'keep-both' });
  assert.equal(r.ok, true);
  assert.equal(m.getBinding('undo-gate'), 'Ctrl+Z');
  const report = m.conflictReport();
  assert.equal(report.length, 1);
  assert.equal(report[0].kind, 'exact');
  assert.deepEqual(report[0].labels.sort(), ['Add CNOT gate', 'Undo last gate']);
});

test('prefix conflict with replace unbinds the sequences', () => {
  const m = new Mapper();
  const r = m.assignBinding('add-cnot', 'Ctrl+K', { resolution: 'replace' });
  assert.equal(r.ok, true);
  assert.equal(m.getBinding('export-qasm'), null);
  assert.equal(m.getBinding('clear-circuit'), null);
});

test('unknown resolution is rejected', () => {
  const m = new Mapper();
  assert.equal(m.assignBinding('add-cnot', 'Ctrl+Z', { resolution: 'merge' }).reason, 'bad-resolution');
});

test('rebinding the same shortcut is a no-op', () => {
  const m = new Mapper();
  const r = m.assignBinding('undo-gate', 'ctrl+z');
  assert.equal(r.ok, true);
  assert.equal(r.unchanged, true);
});

test('clearBinding and resetDefaults', () => {
  const m = new Mapper();
  assert.equal(m.clearBinding('undo-gate'), true);
  assert.equal(m.getBinding('undo-gate'), null);
  assert.equal(m.clearBinding('nope'), false);
  m.assignBinding('add-cnot', 'Alt+Q');
  const list = m.resetDefaults();
  assert.equal(m.getBinding('undo-gate'), 'Ctrl+Z');
  assert.equal(m.getBinding('add-cnot'), 'Alt+C');
  assert.ok(list.every((a) => a.isDefault));
});

test('bindings persist and load back through storage', () => {
  const storage = memoryStorage();
  const a = new Mapper({ storage });
  a.assignBinding('add-cnot', 'Alt+Q');
  a.clearBinding('toggle-bloch');
  assert.ok(storage.data.has(STORAGE_KEY));
  const b = new Mapper({ storage });
  assert.equal(b.load(), true);
  assert.equal(b.getBinding('add-cnot'), 'Alt+Q');
  assert.equal(b.getBinding('toggle-bloch'), null);
  assert.equal(b.getBinding('undo-gate'), 'Ctrl+Z');
  b.resetDefaults();
  assert.equal(storage.data.has(STORAGE_KEY), false);
});

test('saving with no changes removes the stored entry', () => {
  const storage = memoryStorage();
  const m = new Mapper({ storage });
  m.assignBinding('add-cnot', 'Alt+Q');
  m.assignBinding('add-cnot', 'Alt+C');
  assert.equal(storage.data.has(STORAGE_KEY), false);
});

test('load tolerates corrupt, unknown and refused data', () => {
  const storage = memoryStorage();
  storage.setItem(STORAGE_KEY, '{not json');
  assert.equal(new Mapper({ storage }).load(), false);
  storage.setItem(STORAGE_KEY, '[1,2]');
  assert.equal(new Mapper({ storage }).load(), false);
  storage.setItem(STORAGE_KEY, JSON.stringify({ ghost: 'Ctrl+J', 'add-cnot': 'Ctrl+T', 'add-pauli-x': 'junk+', 'undo-gate': 'Alt+U' }));
  const m = new Mapper({ storage });
  assert.equal(m.load(), true);
  assert.equal(m.getBinding('add-cnot'), 'Alt+C');
  assert.equal(m.getBinding('add-pauli-x'), 'Alt+X');
  assert.equal(m.getBinding('undo-gate'), 'Alt+U');
});

test('a throwing or missing storage never breaks the mapper', () => {
  const broken = {
    getItem() { throw new Error('denied'); },
    setItem() { throw new Error('quota'); },
    removeItem() { throw new Error('denied'); }
  };
  const m = new Mapper({ storage: broken });
  assert.equal(m.load(), false);
  assert.equal(m.assignBinding('add-cnot', 'Alt+Q').ok, true);
  assert.equal(m.save(), false);
  assert.doesNotThrow(() => m.resetDefaults());
  const none = new Mapper();
  assert.equal(none.save(), false);
  assert.equal(none.load(), false);
});

test('recorder captures a single chord and finishes', () => {
  const r = new KeyRecorder();
  assert.equal(r.state, 'idle');
  r.start('add-cnot');
  assert.equal(r.state, 'recording');
  const s1 = r.feed(ev('Control', { ctrlKey: true }));
  assert.equal(s1.state, 'recording');
  assert.deepEqual(s1.heldModifiers, ['Ctrl']);
  const s2 = r.feed(ev('q', { ctrlKey: true, shiftKey: true }, 'KeyQ'));
  assert.equal(s2.state, 'captured');
  assert.equal(s2.combo, 'Ctrl+Shift+Q');
  assert.equal(s2.done, true);
  // further keys are ignored once captured
  assert.equal(r.feed(ev('x', {}, 'KeyX')).combo, 'Ctrl+Shift+Q');
});

test('Esc cancels the recording and is never captured', () => {
  const r = new KeyRecorder();
  r.start('add-cnot');
  const s = r.feed(ev('Escape'));
  assert.equal(s.state, 'cancelled');
  assert.equal(s.combo, '');
  assert.equal(r.cancel().state, 'cancelled');
});

test('recorder ignores key repeat and null events', () => {
  const r = new KeyRecorder();
  r.start('add-cnot');
  assert.equal(r.feed({ ...ev('a', {}, 'KeyA'), repeat: true }).chords.length, 0);
  assert.equal(r.feed(null).state, 'recording');
  assert.equal(new KeyRecorder().feed(ev('a', {}, 'KeyA')).state, 'idle');
});

test('recorder captures a two-step sequence', () => {
  const r = new KeyRecorder();
  r.start('export-qasm', 2);
  assert.equal(r.feed(ev('k', { ctrlKey: true }, 'KeyK')).state, 'recording');
  const s = r.feed(ev('e', { ctrlKey: true }, 'KeyE'));
  assert.equal(s.state, 'captured');
  assert.equal(s.combo, 'Ctrl+K Ctrl+E');
  // Esc during the second step still cancels the whole recording
  r.start('export-qasm', 2);
  r.feed(ev('k', { ctrlKey: true }, 'KeyK'));
  assert.equal(r.feed(ev('Escape')).state, 'cancelled');
});

test('start resets previous state', () => {
  const r = new KeyRecorder();
  r.start('a');
  r.feed(ev('x', {}, 'KeyX'));
  const s = r.start('b', 7);
  assert.equal(s.chords.length, 0);
  assert.equal(s.target, 1);
  assert.equal(s.actionId, 'b');
});

test('recorded combos feed straight into assignBinding', () => {
  const m = new Mapper();
  const r = new KeyRecorder();
  r.start('add-cnot', 2);
  r.feed(ev('k', { ctrlKey: true }, 'KeyK'));
  r.feed(ev('c', { ctrlKey: true }, 'KeyC'));
  const res = m.assignBinding('add-cnot', r.combo);
  assert.equal(res.ok, true);
  assert.equal(m.getBinding('add-cnot'), 'Ctrl+K Ctrl+C');
});

test('sequence matcher resolves single chords and two-step shortcuts', () => {
  const m = new Mapper();
  const sm = createSequenceMatcher(m);
  assert.deepEqual(sm.feed('Alt+H'), { status: 'match', actionId: 'add-hadamard' });
  assert.equal(sm.feed('Ctrl+K').status, 'pending');
  assert.deepEqual(sm.pending, ['Ctrl+K']);
  assert.deepEqual(sm.feed('Ctrl+E'), { status: 'match', actionId: 'export-qasm' });
  assert.deepEqual(sm.pending, []);
  assert.equal(sm.feed('Ctrl+K').status, 'pending');
  assert.equal(sm.feed('Ctrl+Q').status, 'none');
  assert.equal(sm.feed('Ctrl+K').status, 'pending');
  assert.equal(sm.feed('Alt+X').actionId, 'add-pauli-x'); // wrong step restarts as a fresh chord
  assert.equal(sm.feed('').status, 'none');
  sm.feed('Ctrl+K');
  sm.reset();
  assert.deepEqual(sm.pending, []);
});

test('custom action lists and platform option are respected', () => {
  const m = new Mapper({ actions: [{ id: 'a', label: 'Alpha', binding: 'ctrl+a' }, { id: 'b', label: 'Beta' }], platform: 'mac' });
  assert.equal(m.getBinding('a'), 'Ctrl+A');
  assert.equal(m.getBinding('b'), null);
  assert.equal(m.display('Meta+A'), '⌘A');
  assert.equal(m.formatCombo(ev('a', { metaKey: true }, 'KeyA')), 'Meta+A');
  assert.equal(m.list().length, 2);
});

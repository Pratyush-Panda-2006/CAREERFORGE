import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AerospaceOrbiterKeyMapper, DEFAULT_ACTIONS, STORAGE_KEY, CHORD_WINDOW_MS,
  normaliseKey, formatCombo, parseStep, normaliseCombo, displayCombo, displayParts, describeCombo,
  checkReserved, relateCombos, isNavigationStep, detectPlatform
} from './keyboard-mapper.js';

const key = (k, mods = {}, code = '') => ({ key: k, code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...mods });

function memoryStorage(seed = {}) {
  const data = { ...seed };
  return {
    data,
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v); },
    removeItem: (k) => { delete data[k]; }
  };
}
const brokenStorage = () => ({
  getItem() { throw new Error('denied'); },
  setItem() { throw new Error('quota'); },
  removeItem() { throw new Error('denied'); }
});
const make = (opts = {}) => new AerospaceOrbiterKeyMapper({ storage: memoryStorage(), platform: 'windows', ...opts });

test('formatCombo orders modifiers Ctrl, Alt, Shift, Meta whatever the event order', () => {
  assert.equal(formatCombo(key('k', { metaKey: true, shiftKey: true, altKey: true, ctrlKey: true })), 'Ctrl+Alt+Shift+Meta+K');
  assert.equal(formatCombo(key('k', { shiftKey: true, ctrlKey: true })), 'Ctrl+Shift+K');
  assert.equal(formatCombo(key('x')), 'X');
});

test('formatCombo ignores bare modifiers and unusable keys', () => {
  for (const k of ['Control', 'Alt', 'Shift', 'Meta', 'AltGraph', 'Dead', 'Unidentified', '']) {
    assert.equal(formatCombo(key(k, { ctrlKey: true })), '', k);
  }
  assert.equal(formatCombo(null), '');
  assert.equal(formatCombo({}), '');
});

test('normaliseKey names space, escape, arrows and uses the physical key for Mac Option symbols', () => {
  assert.equal(normaliseKey(key(' ')), 'Space');
  assert.equal(normaliseKey(key('Esc')), 'Escape');
  assert.equal(normaliseKey(key('ArrowUp')), 'ArrowUp');
  assert.equal(normaliseKey(key('å', { altKey: true }, 'KeyA')), 'A');
  assert.equal(normaliseKey(key('!', { shiftKey: true }, 'Digit1')), '1');
  assert.equal(normaliseKey(key('F5')), 'F5');
});

test('parseStep and normaliseCombo canonicalise, reject junk and keep the plus key', () => {
  assert.deepEqual(parseStep('shift+ctrl+k'), { mods: ['Ctrl', 'Shift'], key: 'K' });
  assert.deepEqual(parseStep('Ctrl++'), { mods: ['Ctrl'], key: '+' });
  assert.equal(parseStep('Ctrl+Ctrl+K'), null);
  assert.equal(parseStep('Ctrl+Shift'), null);
  assert.equal(parseStep(''), null);
  assert.equal(parseStep(7), null);
  assert.equal(normaliseCombo('  g   c '), 'G C');
  assert.equal(normaliseCombo('cmd+k'), 'Meta+K');
  assert.equal(normaliseCombo('a b c'), null);
  assert.equal(normaliseCombo(''), null);
  assert.equal(normaliseCombo(null), null);
  assert.equal(normaliseCombo('ctrl+k bogus+'), null);
});

test('display respects the platform and spells out for screen readers', () => {
  assert.equal(displayCombo('Ctrl+Shift+K', 'windows'), 'Ctrl+Shift+K');
  assert.equal(displayCombo('Ctrl+Shift+K', 'mac'), '⌃⇧K');
  assert.equal(displayCombo('Meta+K', 'windows'), 'Win+K');
  assert.equal(displayCombo('Meta+K', 'mac'), '⌘K');
  assert.equal(displayCombo('G C'), 'G then C');
  assert.deepEqual(displayParts('Alt+ArrowUp', 'windows'), [['Alt', '↑']]);
  assert.equal(displayCombo('Alt+Enter', 'mac'), '⌥↩');
  assert.equal(describeCombo('Ctrl+Shift+K'), 'Control plus Shift plus K');
  assert.equal(describeCombo('Alt+M', 'mac'), 'Option plus M');
  assert.equal(describeCombo('G L'), 'G then L');
  assert.equal(describeCombo('/'), 'slash');
  assert.equal(displayCombo('nonsense nonsense nonsense'), '');
});

test('detectPlatform reads Mac and falls back to Windows', () => {
  assert.equal(detectPlatform({ platform: 'MacIntel', userAgent: '' }), 'mac');
  assert.equal(detectPlatform({ userAgentData: { platform: 'Windows' }, userAgent: 'Win64' }), 'windows');
  assert.equal(detectPlatform({}), 'windows');
});

test('checkReserved refuses Ctrl+T and Ctrl+W, warns on Ctrl+F, and passes ordinary combos', () => {
  assert.equal(checkReserved('Ctrl+T').level, 'blocked');
  assert.equal(checkReserved('Ctrl+W').level, 'blocked');
  assert.equal(checkReserved('Meta+W').level, 'blocked');
  assert.equal(checkReserved('Ctrl+F').level, 'warn');
  assert.equal(checkReserved('Meta+F').level, 'warn');
  assert.equal(checkReserved('F5').level, 'warn');
  assert.equal(checkReserved('Alt+L'), null);
  assert.equal(checkReserved('G C'), null);
  assert.equal(checkReserved('G Ctrl+W').level, 'blocked');
  assert.equal(checkReserved('nonsense nonsense nonsense'), null);
});

test('relateCombos covers exact, prefix and unrelated', () => {
  assert.equal(relateCombos('G C', 'G C'), 'exact');
  assert.equal(relateCombos('G', 'G C'), 'shadows');
  assert.equal(relateCombos('G C', 'G'), 'shadowed');
  assert.equal(relateCombos('G C', 'G L'), null);
  assert.equal(relateCombos('Alt+L', 'Alt+X'), null);
  assert.ok(isNavigationStep('Escape') && isNavigationStep('Tab') && isNavigationStep('Shift+Tab'));
  assert.ok(!isNavigationStep('Alt+Tab'));
});

test('defaults load without conflicts', () => {
  const m = make();
  assert.equal(m.actions.length, DEFAULT_ACTIONS.length);
  assert.deepEqual(m.currentClashes(), []);
  assert.equal(m.customCount(), 0);
  assert.equal(m.getBinding('comms'), 'G C');
  assert.equal(m.getBinding('nope'), null);
});

test('assignBinding stores a new combo, marks it custom and persists it', () => {
  const m = make();
  const r = m.assignBinding('arm', 'ctrl+shift+l');
  assert.equal(r.ok, true);
  assert.equal(m.getBinding('arm'), 'Ctrl+Shift+L');
  assert.equal(m.isCustom('arm'), true);
  assert.equal(m.customCount(), 1);
  assert.deepEqual(JSON.parse(m.storage.data[STORAGE_KEY]).bindings, { arm: 'Ctrl+Shift+L' });
});

test('assignBinding rejects unknown actions, invalid combos and navigation keys', () => {
  const m = make();
  assert.equal(m.assignBinding('warp', 'Alt+W').reason, 'unknown-action');
  assert.equal(m.assignBinding('arm', 'Ctrl+').reason, 'invalid-combo');
  assert.equal(m.assignBinding('arm', 'Escape').reason, 'navigation-key');
  assert.equal(m.assignBinding('arm', 'Tab').reason, 'navigation-key');
  assert.equal(m.assignBinding('arm', 'G Escape').reason, 'navigation-key');
  assert.equal(m.getBinding('arm'), 'Alt+L');
});

test('Ctrl+T and Ctrl+W are refused and nothing changes', () => {
  const m = make();
  for (const combo of ['Ctrl+T', 'Ctrl+W', 'G Ctrl+W']) {
    const r = m.assignBinding('arm', combo);
    assert.equal(r.ok, false, combo);
    assert.equal(r.reason, 'reserved');
  }
  assert.equal(m.getBinding('arm'), 'Alt+L');
});

test('Ctrl+F is accepted with a warning', () => {
  const m = make();
  const r = m.assignBinding('telemetry', 'Ctrl+F');
  assert.equal(r.ok, true);
  assert.equal(r.warnings.length, 1);
  assert.match(r.warnings[0], /find in page/);
});

test('assigning the same combo again is a no-op', () => {
  const m = make();
  const r = m.assignBinding('arm', 'alt+l');
  assert.equal(r.ok, true);
  assert.equal(r.unchanged, true);
  assert.equal(m.customCount(), 0);
});

test('detectConflicts finds exact collisions and excludes the asking action', () => {
  const m = make();
  const found = m.detectConflicts('Alt+X');
  assert.deepEqual(found.map((c) => [c.type, c.actionId]), [['exact', 'abort']]);
  assert.deepEqual(m.detectConflicts('Alt+X', 'abort'), []);
  assert.deepEqual(m.detectConflicts('Alt+Q'), []);
  assert.deepEqual(m.detectConflicts('garbage+'), []);
});

test('detectConflicts finds two step prefix collisions in both directions', () => {
  const m = make();
  const shadows = m.detectConflicts('G');
  assert.deepEqual(shadows.map((c) => c.type).sort(), ['shadows', 'shadows']);
  assert.deepEqual(m.detectConflicts('G C').map((c) => c.type), ['exact']);
  m.assignBinding('telemetry', 'N M');
  assert.deepEqual(m.detectConflicts('N').map((c) => [c.type, c.actionId]), [['shadows', 'telemetry']]);
  assert.deepEqual(m.detectConflicts('N M K'), []);
  m.assignBinding('camera', 'Alt+Q');
  assert.deepEqual(m.detectConflicts('Alt+Q W').map((c) => c.type), ['shadowed']);
});

test('a conflict is reported, not applied, without a resolution', () => {
  const m = make();
  const r = m.assignBinding('arm', 'Alt+X');
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'conflict');
  assert.match(r.message, /Abort countdown/);
  assert.equal(m.getBinding('arm'), 'Alt+L');
  assert.equal(m.getBinding('abort'), 'Alt+X');
});

test('swap exchanges the two bindings', () => {
  const m = make();
  const r = m.assignBinding('arm', 'Alt+X', { resolve: 'swap' });
  assert.equal(r.ok, true);
  assert.equal(m.getBinding('arm'), 'Alt+X');
  assert.equal(m.getBinding('abort'), 'Alt+L');
  assert.deepEqual(m.currentClashes(), []);
});

test('swap is refused for prefix conflicts and for several collisions', () => {
  const m = make();
  assert.equal(m.assignBinding('camera', 'G', { resolve: 'swap' }).reason, 'swap-unavailable');
  assert.equal(m.getBinding('camera'), 'V');
});

test('replace unbinds every colliding action', () => {
  const m = make();
  const r = m.assignBinding('camera', 'G', { resolve: 'replace' });
  assert.equal(r.ok, true);
  assert.deepEqual(r.displaced.sort(), ['comms', 'flightlog']);
  assert.equal(m.getBinding('comms'), null);
  assert.equal(m.getBinding('flightlog'), null);
  assert.equal(m.getBinding('camera'), 'G');
  assert.deepEqual(m.currentClashes(), []);
});

test('keep-both leaves a visible clash and an unknown resolution is rejected', () => {
  const m = make();
  assert.equal(m.assignBinding('arm', 'Alt+X', { resolve: 'keep-both' }).ok, true);
  assert.deepEqual(m.currentClashes(), [{ type: 'exact', first: 'arm', second: 'abort' }]);
  assert.equal(m.assignBinding('camera', 'Alt+X', { resolve: 'nuke' }).reason, 'bad-resolution');
});

test('clearBinding and resetBinding', () => {
  const m = make();
  assert.equal(m.clearBinding('arm').ok, true);
  assert.equal(m.getBinding('arm'), null);
  assert.equal(m.isCustom('arm'), true);
  assert.equal(m.resetBinding('arm').ok, true);
  assert.equal(m.getBinding('arm'), 'Alt+L');
  assert.equal(m.isCustom('arm'), false);
  assert.equal(m.clearBinding('zzz').ok, false);
  assert.equal(m.resetBinding('zzz').ok, false);
});

test('resetDefaults restores every binding and clears storage', () => {
  const m = make();
  m.assignBinding('arm', 'Alt+P');
  m.assignBinding('camera', 'G', { resolve: 'replace' });
  m.startRecording('arm');
  assert.equal(m.resetDefaults().ok, true);
  assert.equal(m.customCount(), 0);
  assert.equal(m.isRecording(), false);
  assert.equal(m.getBinding('comms'), 'G C');
  assert.equal(STORAGE_KEY in m.storage.data, false);
});

test('a saved profile reloads in a new mapper', () => {
  const storage = memoryStorage();
  const a = new AerospaceOrbiterKeyMapper({ storage, platform: 'windows' });
  a.assignBinding('arm', 'Ctrl+Shift+L');
  a.clearBinding('abort');
  const b = new AerospaceOrbiterKeyMapper({ storage, platform: 'windows' });
  assert.equal(b.getBinding('arm'), 'Ctrl+Shift+L');
  assert.equal(b.getBinding('abort'), null);
  assert.equal(b.getBinding('camera'), 'V');
});

test('corrupt, wrong version and hostile stored profiles are ignored safely', () => {
  const cases = ['not json', '{"version":2,"bindings":{}}', 'null', '[]', '{"version":1}',
    JSON.stringify({ version: 1, bindings: { arm: 'Ctrl+W', camera: 'Escape', nothing: 'Alt+Q', telemetry: 12, abort: '' } })];
  for (const raw of cases) {
    const m = new AerospaceOrbiterKeyMapper({ storage: memoryStorage({ [STORAGE_KEY]: raw }), platform: 'windows' });
    assert.equal(m.getBinding('arm'), 'Alt+L', raw);
    assert.equal(m.getBinding('camera'), 'V', raw);
    assert.equal(m.getBinding('telemetry'), 'T', raw);
  }
});

test('storage that throws never breaks the mapper', () => {
  const m = new AerospaceOrbiterKeyMapper({ storage: brokenStorage(), platform: 'windows' });
  assert.equal(m.assignBinding('arm', 'Alt+P').ok, true);
  assert.equal(m.getBinding('arm'), 'Alt+P');
  assert.equal(m.saveProfile(), false);
  assert.equal(m.resetDefaults().ok, true);
  const none = new AerospaceOrbiterKeyMapper({ storage: null, platform: 'windows' });
  assert.equal(none.assignBinding('arm', 'Alt+P').ok, true);
  assert.equal(none.loadProfile(), false);
});

test('recording: Escape cancels, bare modifiers and Tab are ignored, idle returns idle', () => {
  const m = make();
  assert.equal(m.recordKey(key('a')).type, 'idle');
  assert.equal(m.startRecording('arm').ok, true);
  assert.equal(m.isRecording(), true);
  assert.equal(m.recordKey(key('Shift', { shiftKey: true })).type, 'ignored');
  assert.equal(m.recordKey(key('Tab')).type, 'ignored');
  assert.equal(m.recordKey(key('Tab', { shiftKey: true })).type, 'ignored');
  assert.equal(m.recordedCombo(), '');
  assert.equal(m.recordKey(key('Escape')).type, 'cancel');
  assert.equal(m.isRecording(), false);
  assert.equal(m.getBinding('arm'), 'Alt+L');
  assert.equal(m.startRecording('zzz').ok, false);
});

test('recording a chord, then a second key inside the window makes a two step combo', () => {
  const m = make();
  m.startRecording('telemetry');
  assert.equal(m.recordKey(key('b'), 1000).combo, 'B');
  assert.equal(m.recordKey(key('t'), 1000 + CHORD_WINDOW_MS).combo, 'B T');
  assert.equal(m.recordKey(key('q'), 1500 + CHORD_WINDOW_MS).combo, 'Q');
  m.cancelRecording();
});

test('recording restarts after the chord window and caps at two steps', () => {
  const m = make();
  m.startRecording('telemetry');
  m.recordKey(key('a'), 0);
  assert.equal(m.recordKey(key('b'), CHORD_WINDOW_MS + 1).combo, 'B');
  m.recordKey(key('c'), CHORD_WINDOW_MS + 100);
  assert.equal(m.recordKey(key('d'), CHORD_WINDOW_MS + 200).combo, 'D');
});

test('commitRecording binds, reports conflicts and refuses an empty capture', () => {
  const m = make();
  m.startRecording('arm');
  assert.equal(m.commitRecording().reason, 'empty');
  m.recordKey(key('p', { altKey: true }), 0);
  const ok = m.commitRecording();
  assert.equal(ok.ok, true);
  assert.equal(m.getBinding('arm'), 'Alt+P');
  assert.equal(m.isRecording(), false);
  assert.equal(m.commitRecording().reason, 'not-recording');

  m.startRecording('camera');
  m.recordKey(key('x', { altKey: true }), 0);
  const clash = m.commitRecording();
  assert.equal(clash.reason, 'conflict');
  assert.equal(clash.attempted, 'Alt+X');
  assert.equal(m.isRecording(), true);
  const done = m.commitRecording({ resolve: 'swap' });
  assert.equal(done.ok, true);
  assert.equal(m.getBinding('abort'), 'V');
});

test('commitRecording refuses Ctrl+W and stays recording', () => {
  const m = make();
  m.startRecording('arm');
  m.recordKey(key('w', { ctrlKey: true }), 0);
  const r = m.commitRecording();
  assert.equal(r.reason, 'reserved');
  assert.equal(m.isRecording(), true);
});

test('dispatch fires single chords and ignores unknown ones', () => {
  const m = make();
  assert.deepEqual(m.dispatch('Alt+L', 0), { type: 'fire', actionId: 'arm', combo: 'Alt+L' });
  assert.equal(m.dispatch('Q', 0).type, 'none');
  assert.equal(m.dispatch('', 0).type, 'none');
});

test('dispatch resolves a two step sequence and times it out', () => {
  const m = make();
  assert.equal(m.dispatch('G', 100).type, 'pending');
  assert.equal(m.dispatch('C', 400).actionId, 'comms');
  assert.equal(m.dispatch('G', 1000).type, 'pending');
  assert.equal(m.dispatch('L', 1000 + CHORD_WINDOW_MS + 1).type, 'none');
  assert.equal(m.dispatch('G', 5000).type, 'pending');
  assert.equal(m.dispatch('L', 5100).actionId, 'flightlog');
});

test('a broken sequence falls back to the new key on its own', () => {
  const m = make();
  m.dispatch('G', 0);
  assert.deepEqual(m.dispatch('T', 100), { type: 'fire', actionId: 'telemetry', combo: 'T' });
  assert.deepEqual(m.pending, []);
});

test('with a shadowing keep-both binding the shorter combo fires first', () => {
  const m = make();
  m.assignBinding('camera', 'G', { resolve: 'keep-both' });
  assert.equal(m.dispatch('G', 0).actionId, 'camera');
});

test('behaviour is deterministic for the same input', () => {
  const run = () => {
    const m = make();
    m.assignBinding('arm', 'Alt+X', { resolve: 'swap' });
    return [m.dispatch('Alt+X', 0), m.dispatch('G', 10), m.dispatch('C', 20), JSON.stringify(m.bindings)];
  };
  assert.deepEqual(run(), run());
});

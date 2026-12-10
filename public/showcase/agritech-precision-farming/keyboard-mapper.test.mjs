import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AgritechPrecisionFarmingKeyMapper, chordFromEvent, normalizeChord, normalizeCombo, detectPlatform } from './keyboard-mapper.js';

function key(k, mods = {}, code = '') {
  return { key: k, code, ctrlKey: !!mods.ctrl, altKey: !!mods.alt, shiftKey: !!mods.shift, metaKey: !!mods.meta };
}

function memoryStorage(initial = {}) {
  const data = { ...initial };
  return {
    data,
    getItem: (name) => (name in data ? data[name] : null),
    setItem: (name, value) => { data[name] = String(value); },
    removeItem: (name) => { delete data[name]; }
  };
}

function build(platform = 'win', storage = null) {
  return new AgritechPrecisionFarmingKeyMapper({ platform, storage });
}

function firstSequenceAction(mapper) {
  return mapper.actions.find((action) => (mapper.getBinding(action.id) || '').includes(' '));
}

test('formatCombo writes modifiers in the canonical order whatever order they were pressed', () => {
  const mapper = build();
  assert.equal(mapper.formatCombo(key('k', { meta: true, shift: true, ctrl: true, alt: true }, 'KeyK')), 'Ctrl+Alt+Shift+Meta+K');
  assert.equal(mapper.formatCombo(key('K', { shift: true, ctrl: true }, 'KeyK')), 'Ctrl+Shift+K');
  assert.equal(mapper.formatCombo(key('j')), 'J');
});

test('formatCombo returns an empty string while only modifier keys are held', () => {
  const mapper = build();
  for (const name of ['Control', 'Shift', 'Alt', 'Meta', 'AltGraph']) assert.equal(mapper.formatCombo(key(name, { ctrl: true })), '');
  assert.equal(mapper.formatCombo(key('Dead')), '');
  assert.equal(mapper.formatCombo(key('Unidentified')), '');
  assert.equal(mapper.formatCombo(null), '');
});

test('formatCombo uses the physical key when Option/Alt rewrites the character', () => {
  assert.equal(chordFromEvent(key('˚', { alt: true }, 'KeyK')), 'Alt+K');
  assert.equal(chordFromEvent(key('!', { shift: true }, 'Digit1')), 'Shift+1');
  assert.equal(chordFromEvent(key('é', { ctrl: true }, 'KeyE')), 'Ctrl+E');
});

test('formatCombo names special keys and drops Shift for symbols that already carry it', () => {
  assert.equal(chordFromEvent(key(' ', { ctrl: true }, 'Space')), 'Ctrl+Space');
  assert.equal(chordFromEvent(key('ArrowUp', { alt: true, shift: true })), 'Alt+Shift+ArrowUp');
  assert.equal(chordFromEvent(key('f5')), 'F5');
  assert.equal(chordFromEvent(key('?', { shift: true }, 'Slash')), '?');
  assert.equal(chordFromEvent(key('+', { ctrl: true, shift: true }, 'Equal')), 'Ctrl++');
  assert.equal(chordFromEvent(key('Escape')), 'Escape');
});

test('normalizeCombo accepts aliases, spacing and case, and rejects malformed input', () => {
  assert.equal(normalizeChord('cmd + shift + k'), 'Shift+Meta+K');
  assert.equal(normalizeChord('Control+Option+left'), 'Ctrl+Alt+ArrowLeft');
  assert.equal(normalizeChord('Ctrl++'), 'Ctrl++');
  assert.equal(normalizeChord('esc'), 'Escape');
  assert.equal(normalizeChord('shift'), '');
  assert.equal(normalizeChord('Ctrl+'), '');
  assert.equal(normalizeChord('Hyper+K'), '');
  assert.equal(normalizeCombo('ctrl+k  ctrl+s'), 'Ctrl+K Ctrl+S');
  assert.equal(normalizeCombo('Ctrl+K Ctrl+S Ctrl+D'), '');
  assert.equal(normalizeCombo(''), '');
  assert.equal(normalizeCombo(null), '');
});

test('Mod resolves to Ctrl on Windows and Linux and to Cmd on macOS, and labels follow the platform', () => {
  const win = build('win');
  const mac = build('mac');
  assert.equal(win.resolveMod('Mod+K'), 'Ctrl+K');
  assert.equal(mac.resolveMod('Mod+K'), 'Meta+K');
  assert.equal(win.displayCombo('Ctrl+Shift+Meta+K'), 'Ctrl+Shift+Win+K');
  assert.equal(build('linux').displayCombo('Meta+K'), 'Super+K');
  assert.equal(mac.displayCombo('Ctrl+Alt+Shift+Meta+K'), '⌃⌥⇧⌘K');
  assert.deepEqual(win.displayTokens('Ctrl+K Ctrl+S'), [['Ctrl', 'K'], ['Ctrl', 'S']]);
  assert.equal(win.displayCombo('Ctrl+K Ctrl+S'), 'Ctrl+K, Ctrl+S');
  assert.equal(mac.displayCombo('ArrowLeft'), '←');
});

test('detectPlatform reads the navigator platform string', () => {
  assert.equal(detectPlatform({ platform: 'MacIntel' }), 'mac');
  assert.equal(detectPlatform({ platform: 'Win32' }), 'win');
  assert.equal(detectPlatform({ userAgentData: { platform: 'Linux' }, platform: '' }), 'linux');
  assert.equal(detectPlatform(null), 'linux');
});

test('the shipped defaults have no conflicts and no browser shortcuts on any platform', () => {
  for (const platform of ['win', 'mac', 'linux']) {
    const mapper = build(platform);
    assert.deepEqual(mapper.audit(), [], platform);
    for (const action of mapper.actions) {
      const binding = mapper.getBinding(action.id);
      assert.ok(binding, `${action.id} has a default`);
      const reserved = mapper.checkReserved(binding);
      assert.equal(reserved, null, `${action.id} default is not a browser shortcut`);
    }
  }
});

test('detectConflicts finds an exact duplicate and ignores the action being edited', () => {
  const mapper = build();
  const [a, b] = mapper.actions;
  const taken = mapper.getBinding(b.id);
  const conflicts = mapper.detectConflicts(taken, a.id);
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].actionId, b.id);
  assert.equal(conflicts[0].type, 'exact');
  assert.deepEqual(mapper.detectConflicts(taken, b.id), []);
  assert.deepEqual(mapper.detectConflicts('Ctrl+Alt+Shift+Meta+F9'), []);
  assert.deepEqual(mapper.detectConflicts(''), []);
});

test('detectConflicts reports chord-prefix conflicts in both directions', () => {
  const mapper = build();
  const sequence = firstSequenceAction(mapper);
  assert.ok(sequence, 'there is a default sequence binding');
  const [first, second] = mapper.getBinding(sequence.id).split(' ');
  const shadows = mapper.detectConflicts(first, 'nobody');
  assert.ok(shadows.some((c) => c.actionId === sequence.id && c.type === 'shadows-existing'));
  const longer = mapper.detectConflicts(`${first} ${second} ${second}`, 'nobody');
  assert.deepEqual(longer, []);
  mapper.maxSteps = 3;
  const extended = mapper.detectConflicts(`${first} ${second} ${second}`, 'nobody');
  assert.ok(extended.some((c) => c.actionId === sequence.id && c.type === 'shadowed-by-existing'));
  // Sibling sequences that only share a first step do not conflict.
  assert.deepEqual(mapper.detectConflicts(`${first} Ctrl+Alt+Shift+Meta+F9`, 'nobody'), []);
});

test('assignBinding refuses a conflicting chord and leaves every binding untouched', () => {
  const mapper = build();
  const [a, b] = mapper.actions;
  const before = mapper.getBindings();
  const result = mapper.assignBinding(a.id, mapper.getBinding(b.id));
  assert.equal(result.ok, false);
  assert.equal(result.status, 'conflict');
  assert.equal(result.conflicts[0].actionId, b.id);
  assert.match(result.message, /already used by/);
  assert.deepEqual(mapper.getBindings(), before);
});

test('assignBinding with swap exchanges the two bindings', () => {
  const mapper = build();
  const [a, b] = mapper.actions;
  const oldA = mapper.getBinding(a.id);
  const oldB = mapper.getBinding(b.id);
  const result = mapper.assignBinding(a.id, oldB, { swap: true });
  assert.equal(result.status, 'swapped');
  assert.equal(result.swappedWith, b.id);
  assert.equal(mapper.getBinding(a.id), oldB);
  assert.equal(mapper.getBinding(b.id), oldA);
  assert.deepEqual(mapper.audit(), []);
});

test('swap is refused for a prefix conflict, replace unbinds the other action', () => {
  const mapper = build();
  const sequence = firstSequenceAction(mapper);
  const other = mapper.actions.find((action) => action.id !== sequence.id && !(mapper.getBinding(action.id) || '').includes(' '));
  const first = mapper.getBinding(sequence.id).split(' ')[0];
  const refused = mapper.assignBinding(other.id, first, { swap: true });
  assert.equal(refused.ok, false);
  assert.equal(refused.status, 'conflict');
  const replaced = mapper.assignBinding(other.id, first, { replace: true });
  assert.equal(replaced.status, 'replaced');
  assert.equal(mapper.getBinding(sequence.id), null);
  assert.equal(mapper.getBinding(other.id), first);
});

test('allowConflict keeps both and audit() flags the pair', () => {
  const mapper = build();
  const [a, b] = mapper.actions;
  const result = mapper.assignBinding(a.id, mapper.getBinding(b.id), { allowConflict: true });
  assert.equal(result.ok, true);
  const audit = mapper.audit();
  assert.equal(audit.length, 1);
  assert.equal(audit[0].type, 'exact');
  assert.deepEqual([...mapper.conflictedActionIds()].sort(), [a.id, b.id].sort());
});

test('reserved and blocked browser shortcuts are warned about or refused', () => {
  const mapper = build();
  const a = mapper.actions[0];
  const blocked = mapper.assignBinding(a.id, 'Ctrl+W');
  assert.equal(blocked.status, 'blocked');
  assert.equal(mapper.assignBinding(a.id, 'Escape').status, 'blocked');
  assert.equal(build('mac').assignBinding(a.id, 'Meta+Q').status, 'blocked');
  const reserved = mapper.assignBinding(a.id, 'Ctrl+P');
  assert.equal(reserved.status, 'reserved');
  assert.match(reserved.message, /print/);
  assert.notEqual(mapper.getBinding(a.id), 'Ctrl+P');
  const allowed = mapper.assignBinding(a.id, 'Ctrl+P', { allowReserved: true });
  assert.equal(allowed.status, 'assigned');
  assert.ok(allowed.warnings.some((w) => w.code === 'reserved'));
  assert.equal(mapper.assignBinding(a.id, 'F5').status, 'reserved');
  assert.equal(mapper.checkReserved('Meta+R').level, 'browser');
});

test('bare printable keys get a warning but are allowed, unknown and invalid input is rejected', () => {
  const mapper = build();
  const a = mapper.actions[0];
  const bare = mapper.assignBinding(a.id, 'Ctrl+Alt+Shift+Meta+F9');
  assert.equal(bare.status, 'assigned');
  const plain = mapper.getWarnings('Q');
  assert.equal(plain[0].code, 'bare-key');
  assert.deepEqual(mapper.getWarnings('Ctrl+Q'), []);
  assert.equal(mapper.assignBinding('nope', 'Ctrl+Q').status, 'unknown-action');
  assert.equal(mapper.assignBinding(a.id, 'Ctrl+').status, 'invalid');
  assert.equal(mapper.assignBinding(a.id, mapper.getBinding(a.id)).status, 'unchanged');
});

test('unbind, resetAction and resetDefaults restore the shipped profile', () => {
  const mapper = build();
  const [a, b] = mapper.actions;
  const defaults = mapper.getBindings();
  mapper.assignBinding(a.id, 'Ctrl+Alt+Shift+Meta+F9');
  assert.equal(mapper.isCustom(a.id), true);
  mapper.unbind(b.id);
  assert.equal(mapper.getBinding(b.id), null);
  assert.equal(mapper.resetAction(a.id), true);
  assert.equal(mapper.isCustom(a.id), false);
  mapper.assignBinding(a.id, 'Ctrl+Alt+Shift+Meta+F8');
  assert.deepEqual(mapper.resetDefaults(), defaults);
  assert.equal(mapper.resetAction('nope'), false);
  assert.equal(mapper.unbind('nope'), false);
});

test('setPlatform moves default bindings to the new Mod key but keeps custom ones', () => {
  const mapper = build('win');
  const [a, b] = mapper.actions;
  mapper.assignBinding(a.id, 'Ctrl+Alt+Shift+Meta+F9');
  assert.equal(mapper.setPlatform('mac'), true);
  assert.equal(mapper.getBinding(a.id), 'Ctrl+Alt+Shift+Meta+F9');
  assert.equal(mapper.getBinding(b.id), build('mac').getBinding(b.id));
  assert.equal(mapper.setPlatform('mac'), false);
  assert.equal(mapper.setPlatform('beos'), false);
});

test('bindings persist through storage and survive a broken or hostile store', () => {
  const storage = memoryStorage();
  const first = build('win', storage);
  const [a, b] = first.actions;
  first.assignBinding(a.id, 'Ctrl+Alt+Shift+Meta+F9');
  first.unbind(b.id);
  const second = build('win', storage);
  assert.equal(second.getBinding(a.id), 'Ctrl+Alt+Shift+Meta+F9');
  assert.equal(second.getBinding(b.id), null);

  const corrupt = build('win', memoryStorage({ [first.storageKey]: '{not json' }));
  assert.deepEqual(corrupt.getBindings(), build('win').getBindings());

  const hostile = memoryStorage({ [first.storageKey]: JSON.stringify({ bindings: { [a.id]: 'Hyper+Q', ghost: 'Ctrl+Q', [b.id]: 42 } }) });
  const cleaned = build('win', hostile);
  assert.equal(cleaned.getBinding(a.id), build('win').getBinding(a.id));
  assert.equal(cleaned.getBinding(b.id), build('win').getBinding(b.id));

  const throwing = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('quota'); } };
  const safe = build('win', throwing);
  assert.equal(safe.assignBinding(a.id, 'Ctrl+Alt+Shift+Meta+F9').status, 'assigned');
  assert.equal(safe.save(), false);
});

test('recording: Escape cancels and leaves the binding alone', () => {
  const mapper = build();
  const a = mapper.actions[0];
  const before = mapper.getBinding(a.id);
  const events = [];
  mapper.subscribe((event) => events.push(event.type));
  assert.equal(mapper.startRecording(a.id), true);
  assert.equal(mapper.state, 'recording');
  assert.equal(mapper.handleKeyEvent(key('Shift', { shift: true })).type, 'modifiers');
  assert.equal(mapper.handleKeyEvent(key('Escape')).type, 'cancelled');
  assert.equal(mapper.state, 'idle');
  assert.equal(mapper.getBinding(a.id), before);
  assert.ok(events.includes('recording-cancel'));
  assert.equal(mapper.handleKeyEvent(key('k', { ctrl: true }, 'KeyK')).type, 'ignored');
  assert.equal(mapper.startRecording('nope'), false);
});

test('recording: a chord, then Enter, saves; Backspace removes a step; Tab is not captured', () => {
  const mapper = build();
  const a = mapper.actions[0];
  mapper.startRecording(a.id);
  assert.equal(mapper.handleKeyEvent(key('Tab')).type, 'ignored');
  assert.equal(mapper.handleKeyEvent(key('Enter')).type, 'hint');
  assert.equal(mapper.handleKeyEvent(key('F9', { ctrl: true, alt: true, shift: true, meta: true })).type, 'step');
  assert.equal(mapper.currentCombo(), 'Ctrl+Alt+Shift+Meta+F9');
  assert.equal(mapper.handleKeyEvent(key('Backspace')).type, 'step-removed');
  assert.equal(mapper.currentCombo(), '');
  mapper.handleKeyEvent(key('F9', { ctrl: true, alt: true, shift: true, meta: true }));
  const out = mapper.handleKeyEvent(key('Enter'));
  assert.equal(out.type, 'commit');
  assert.equal(out.result.status, 'assigned');
  assert.equal(mapper.state, 'idle');
  assert.equal(mapper.getBinding(a.id), 'Ctrl+Alt+Shift+Meta+F9');
});

test('recording: two steps auto-commit as a sequence', () => {
  const mapper = build();
  const a = mapper.actions[0];
  mapper.startRecording(a.id);
  assert.equal(mapper.handleKeyEvent(key('x', { ctrl: true, alt: true, meta: true }, 'KeyX')).type, 'step');
  const out = mapper.handleKeyEvent(key('y', { ctrl: true, alt: true, meta: true }, 'KeyY'));
  assert.equal(out.type, 'commit');
  assert.equal(mapper.getBinding(a.id), 'Ctrl+Alt+Meta+X Ctrl+Alt+Meta+Y');
});

test('recording: a conflict parks the recorder in pending and can be resolved by swap, replace, keep-both or cancel', () => {
  const run = (choice) => {
    const mapper = build();
    const [a, b] = mapper.actions;
    const target = mapper.getBinding(b.id);
    mapper.startRecording(a.id);
    const combo = target.split(' ');
    let outcome;
    for (const step of combo) {
      const parts = step.split('+');
      const k = parts[parts.length - 1];
      outcome = mapper.handleKeyEvent(key(k.length === 1 ? k.toLowerCase() : k, {
        ctrl: parts.includes('Ctrl'), alt: parts.includes('Alt'), shift: parts.includes('Shift'), meta: parts.includes('Meta')
      }, k.length === 1 && /[A-Z]/.test(k) ? `Key${k}` : ''));
    }
    if (outcome.type !== 'commit') outcome = mapper.handleKeyEvent(key('Enter'));
    assert.equal(outcome.result.status, 'conflict');
    assert.equal(mapper.state, 'pending');
    assert.equal(mapper.pending.conflicts[0].actionId, b.id);
    const res = mapper.resolvePending(choice);
    return { mapper, a, b, target, res };
  };
  const swap = run('swap');
  assert.equal(swap.res.status, 'swapped');
  assert.equal(swap.mapper.state, 'idle');
  assert.equal(swap.mapper.getBinding(swap.a.id), swap.target);
  const replace = run('replace');
  assert.equal(replace.mapper.getBinding(replace.b.id), null);
  const both = run('keep-both');
  assert.equal(both.mapper.audit().length, 1);
  const cancel = run('cancel');
  assert.equal(cancel.mapper.state, 'idle');
  assert.equal(cancel.mapper.getBinding(cancel.b.id), cancel.target);
  assert.equal(cancel.mapper.isCustom(cancel.a.id), false);
});

test('recording: a browser shortcut asks for confirmation, a blocked one is rejected', () => {
  const mapper = build();
  const a = mapper.actions[0];
  mapper.startRecording(a.id);
  mapper.handleKeyEvent(key('p', { ctrl: true }, 'KeyP'));
  const out = mapper.handleKeyEvent(key('Enter'));
  assert.equal(out.result.status, 'reserved');
  assert.equal(mapper.pending.kind, 'reserved');
  assert.equal(mapper.resolvePending('allow').status, 'assigned');
  assert.equal(mapper.getBinding(a.id), 'Ctrl+P');

  mapper.startRecording(a.id);
  mapper.handleKeyEvent(key('w', { ctrl: true }, 'KeyW'));
  const blocked = mapper.handleKeyEvent(key('Enter'));
  assert.equal(blocked.result.status, 'blocked');
  assert.equal(mapper.state, 'recording');
  assert.equal(mapper.currentCombo(), '');
  assert.equal(mapper.resolvePending('swap').status, 'invalid');
});

test('the matcher fires single chords and sequences, and times a half finished sequence out', () => {
  const mapper = build();
  const sequence = firstSequenceAction(mapper);
  const [one, two] = mapper.getBinding(sequence.id).split(' ');
  const matcher = mapper.createMatcher(1000);
  assert.deepEqual(matcher.feed(one, 0), { status: 'pending', combo: one });
  const hit = matcher.feed(two, 500);
  assert.equal(hit.status, 'match');
  assert.deepEqual(hit.actionIds, [sequence.id]);
  matcher.feed(one, 2000);
  assert.equal(matcher.feed(two, 4000).status === 'match', false);
  assert.equal(matcher.feed('Ctrl+Alt+Shift+Meta+F9', 5000).status, 'none');
  assert.equal(matcher.feed('', 6000).status, 'none');
  const single = mapper.actions.find((action) => !(mapper.getBinding(action.id) || '').includes(' ') && !mapper.detectConflicts(mapper.getBinding(action.id), action.id).length);
  assert.deepEqual(matcher.feed(mapper.getBinding(single.id), 7000).actionIds.includes(single.id), true);
});

test('every action has an id, label, group and description', () => {
  const mapper = build();
  const ids = new Set();
  for (const action of mapper.actions) {
    assert.ok(action.id && action.label && action.group && action.description, action.id);
    assert.ok(!ids.has(action.id), `duplicate ${action.id}`);
    ids.add(action.id);
  }
  assert.ok(mapper.actions.length >= 8);
});

test('agritech-precision-farming defaults map pan keys, layer toggles and a double-Z fit', () => {
  const mapper = build();
  assert.deepEqual(['pan-north', 'pan-west', 'pan-south', 'pan-east'].map((id) => mapper.getBinding(id)), ['W', 'A', 'S', 'D']);
  assert.equal(mapper.getBinding('fit-field'), 'Z Z');
  assert.equal(mapper.getBinding('launch-drone'), 'Shift+L');
  assert.equal(build('mac').getBinding('export-report'), 'Shift+Meta+E');
  assert.equal(mapper.getBinding('zoom-in'), '=');
});

test('a plus key press is recorded as the plus character, without a Shift prefix', () => {
  const mapper = build();
  assert.equal(mapper.formatCombo(key('+', { shift: true }, 'Equal')), '+');
  assert.equal(mapper.formatCombo(key('=', {}, 'Equal')), '=');
  assert.equal(mapper.assignBinding('zoom-in', '+').status, 'assigned');
  assert.equal(mapper.getBinding('zoom-in'), '+');
});

test('Z on its own shadows the double-Z fit, and WASD swaps keep the pan cluster conflict free', () => {
  const mapper = build();
  const shadow = mapper.assignBinding('drop-pin', 'Z');
  assert.equal(shadow.status, 'conflict');
  assert.equal(shadow.conflicts[0].actionId, 'fit-field');
  assert.equal(shadow.conflicts[0].type, 'shadows-existing');
  assert.equal(mapper.assignBinding('pan-north', 'ArrowUp').status, 'assigned');
  assert.equal(mapper.assignBinding('pan-south', 'ArrowUp', { swap: true }).status, 'swapped');
  assert.equal(mapper.getBinding('pan-north'), 'S');
  assert.deepEqual(mapper.audit(), []);
});

test('double-Z is matched as a sequence and a lone Z times out without firing', () => {
  const mapper = build();
  const matcher = mapper.createMatcher(1000);
  assert.equal(matcher.feed('Z', 0).status, 'pending');
  assert.deepEqual(matcher.feed('Z', 400).actionIds, ['fit-field']);
  matcher.feed('Z', 3000);
  assert.equal(matcher.feed('W', 6000).status, 'match');
});

test('recording the double-Z sequence takes two presses and then saves automatically', () => {
  const mapper = build();
  mapper.startRecording('drop-pin');
  assert.equal(mapper.handleKeyEvent(key('q', {}, 'KeyQ')).type, 'step');
  const done = mapper.handleKeyEvent(key('q', {}, 'KeyQ'));
  assert.equal(done.type, 'commit');
  assert.equal(mapper.getBinding('drop-pin'), 'Q Q');
});


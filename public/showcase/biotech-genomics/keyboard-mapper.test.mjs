import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTION_IDS,
  BiotechGenomicsKeyMapper,
  CHORD_WINDOW_MS,
  DEFAULT_ACTIONS,
  MAX_HISTORY,
  MAX_SEQUENCE,
  SAMPLE_SEQUENCE,
  STORAGE_KEY,
  applyAction,
  checkReserved,
  cleanSequence,
  codonToAmino,
  createWorkbench,
  describeBench,
  describeCombo,
  detectPlatform,
  displayCombo,
  findPamSites,
  formatCombo,
  gcContent,
  mutateAt,
  normaliseCombo,
  relateCombos,
  reverseComplement,
  transcribe,
  translate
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

const make = (storage = memoryStorage()) => new BiotechGenomicsKeyMapper({ actions: ACTIONS, storage, platform: 'windows' });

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
  assert.equal(new BiotechGenomicsKeyMapper({ actions: ACTIONS, storage: null, platform: 'windows' }).getBinding('one'), 'Alt+1');
});

test('junk, reserved and colliding saved profiles fall back to defaults', () => {
  const name = 'saved-profile';
  const build = (value) => new BiotechGenomicsKeyMapper({ actions: ACTIONS, storage: memoryStorage({ [name]: value }), storageKey: name, platform: 'windows' });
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
  const mapper = new BiotechGenomicsKeyMapper({ storage: memoryStorage(), platform: 'windows' });
  const ids = DEFAULT_ACTIONS.map((action) => action.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const action of DEFAULT_ACTIONS) {
    assert.equal(normaliseCombo(action.combo), action.combo, `${action.id} default is canonical`);
    assert.equal(checkReserved(action.combo), null, `${action.id} default is not a browser shortcut`);
  }
  assert.deepEqual(mapper.allConflicts(), []);
  assert.equal(new BiotechGenomicsKeyMapper({ storage: memoryStorage() }).formatCombo(key('k', { ctrlKey: true })), 'Ctrl+K');
});

test('GENOME-LAB ships 11 actions, two chords, and its own storage key', () => {
  assert.equal(DEFAULT_ACTIONS.length, 11);
  const ids = DEFAULT_ACTIONS.map((action) => action.id);
  for (const id of ['transcribe', 'translate', 'find-pam', 'mutate', 'view-align', 'view-crispr']) assert.ok(ids.includes(id), `missing ${id}`);
  assert.equal(DEFAULT_ACTIONS.filter((action) => action.combo.includes(' ')).length, 2);
  assert.equal(STORAGE_KEY, 'biotech-genomics-keymap-v1');
  assert.equal(ACTION_IDS.size, 11);
});

test('the issue API: formatCombo, assignBinding, detectConflicts and resetDefaults', () => {
  const mapper = new BiotechGenomicsKeyMapper({ storage: memoryStorage(), platform: 'windows' });
  assert.equal(mapper.formatCombo(key('t', { altKey: true })), 'Alt+T');
  assert.deepEqual(mapper.detectConflicts('Alt+T').map((c) => c.actionId), ['translate']);
  assert.equal(mapper.assignBinding('mutate', 'Alt+T').reason, 'conflict');
  const swapped = mapper.assignBinding('mutate', 'Alt+T', { resolve: 'swap' });
  assert.equal(swapped.ok, true);
  assert.equal(mapper.getBinding('mutate'), 'Alt+T');
  assert.equal(mapper.getBinding('translate'), 'M');
  assert.equal(mapper.isCustom('mutate'), true);
  mapper.resetDefaults();
  assert.equal(mapper.getBinding('mutate'), 'M');
  assert.equal(mapper.getBinding('translate'), 'Alt+T');
  assert.deepEqual(mapper.allConflicts(), []);
});

test('a single G would shadow both G chords, and G A cannot be reused', () => {
  const mapper = new BiotechGenomicsKeyMapper({ storage: memoryStorage(), platform: 'windows' });
  assert.deepEqual(mapper.detectConflicts('G').map((c) => c.type).sort(), ['shadows', 'shadows']);
  assert.equal(mapper.assignBinding('mutate', 'G A').reason, 'conflict');
  assert.equal(mapper.assignBinding('mutate', 'Ctrl+W').reason, 'reserved');
});

test('cleanSequence accepts U, spaces and lower case and reports what it dropped', () => {
  assert.deepEqual(cleanSequence('aug gcc'), { seq: 'ATGGCC', dropped: 0, truncated: false });
  assert.deepEqual(cleanSequence('AC-GT 12x'), { seq: 'ACGT', dropped: 4, truncated: false });
  assert.deepEqual(cleanSequence(''), { seq: '', dropped: 0, truncated: false });
  assert.deepEqual(cleanSequence(null), { seq: '', dropped: 0, truncated: false });
  const long = cleanSequence('A'.repeat(MAX_SEQUENCE + 10));
  assert.equal(long.seq.length, MAX_SEQUENCE);
  assert.equal(long.truncated, true);
});

test('reverse complement flips and complements, and is its own inverse', () => {
  assert.equal(reverseComplement('ATGC'), 'GCAT');
  assert.equal(reverseComplement(''), '');
  assert.equal(reverseComplement(reverseComplement(SAMPLE_SEQUENCE)), SAMPLE_SEQUENCE);
  assert.equal(reverseComplement('AAAA'), 'TTTT');
});

test('transcription swaps T for U and GC content is a fraction', () => {
  assert.equal(transcribe('ATGT'), 'AUGU');
  assert.equal(transcribe(''), '');
  assert.equal(gcContent('GGCC'), 1);
  assert.equal(gcContent('ATAT'), 0);
  assert.equal(gcContent('ATGC'), 0.5);
  assert.equal(gcContent(''), 0);
});

test('codon table covers start, stops and corners of the table', () => {
  assert.equal(codonToAmino('ATG'), 'M');
  assert.equal(codonToAmino('TAA'), '*');
  assert.equal(codonToAmino('TAG'), '*');
  assert.equal(codonToAmino('TGA'), '*');
  assert.equal(codonToAmino('TTT'), 'F');
  assert.equal(codonToAmino('GGG'), 'G');
  assert.equal(codonToAmino('TGG'), 'W');
  assert.equal(codonToAmino('AAA'), 'K');
  assert.equal(codonToAmino('GCC'), 'A');
  assert.equal(codonToAmino('AT'), '');
  assert.equal(codonToAmino('ATN'), '');
  assert.equal(codonToAmino(null), '');
  const stops = [...'TCAG'].flatMap((a) => [...'TCAG'].flatMap((b) => [...'TCAG'].map((c) => a + b + c))).filter((c) => codonToAmino(c) === '*');
  assert.deepEqual(stops.sort(), ['TAA', 'TAG', 'TGA']);
});

test('translate reads from the first ATG to the first stop', () => {
  assert.deepEqual(translate(SAMPLE_SEQUENCE), { protein: 'MAIVMGR', start: 0, stopped: true });
  assert.deepEqual(translate('CCATGAAATAAGGG'), { protein: 'MK', start: 2, stopped: true });
  assert.deepEqual(translate('ATGAAAGG'), { protein: 'MK', start: 0, stopped: false });
  assert.deepEqual(translate('CCCGGG'), { protein: '', start: -1, stopped: false });
  assert.deepEqual(translate(''), { protein: '', start: -1, stopped: false });
  assert.deepEqual(translate('ATG'), { protein: 'M', start: 0, stopped: false });
});

test('PAM scan finds overlapping NGG motifs and nothing in short input', () => {
  assert.deepEqual(findPamSites('AGGG'), [0, 1]);
  assert.deepEqual(findPamSites('TGGAAGG'), [0, 4]);
  assert.deepEqual(findPamSites('GG'), []);
  assert.deepEqual(findPamSites(''), []);
  assert.deepEqual(findPamSites('AAAA'), []);
  assert.ok(findPamSites(SAMPLE_SEQUENCE).length >= 3);
});

test('mutateAt moves to the next base, wraps indexes and tolerates empty input', () => {
  assert.equal(mutateAt('AAAA', 1), 'ACAA');
  assert.equal(mutateAt('ACGT', 3), 'ACGA');
  assert.equal(mutateAt('ACGT', 4), 'CCGT'); // wraps to index 0
  assert.equal(mutateAt('ACGT', -1), 'ACGA'); // negative wraps from the end
  assert.equal(mutateAt('ACGT', 'x'), 'CCGT');
  assert.equal(mutateAt('', 2), '');
  assert.equal(mutateAt('GATTACA', 2).length, 7);
});

test('applyAction is pure and handles every default action', () => {
  const start = Object.freeze({ ...createWorkbench(), history: Object.freeze([]) });
  for (const action of DEFAULT_ACTIONS) {
    const next = applyAction(start, action.id);
    assert.notEqual(next, start);
    assert.equal(start.seq, SAMPLE_SEQUENCE);
    assert.ok(typeof next.seq === 'string');
  }
  assert.equal(applyAction(start, 'transcribe').form, 'mRNA');
  assert.equal(applyAction(start, 'translate').form, 'Protein');
  assert.equal(applyAction(start, 'view-align').view, 'Alignment');
  assert.equal(applyAction(start, 'view-crispr').view, 'CRISPR');
  assert.equal(applyAction(start, 'find-pam').scanned, true);
  assert.deepEqual(applyAction(start, 'focus-seq').seq, start.seq);
  assert.equal(applyAction(start, 'no-such-action').seq, start.seq);
});

test('mutate, reverse complement and undo form a history', () => {
  let bench = createWorkbench();
  bench = applyAction(bench, 'mutate');
  assert.notEqual(bench.seq, SAMPLE_SEQUENCE);
  assert.equal(bench.mutations, 1);
  assert.equal(bench.seq.length, SAMPLE_SEQUENCE.length);
  bench = applyAction(bench, 'revcomp');
  assert.equal(bench.history.length, 2);
  bench = applyAction(bench, 'undo');
  bench = applyAction(bench, 'undo');
  assert.equal(bench.seq, SAMPLE_SEQUENCE);
  assert.equal(bench.history.length, 0);
  const none = applyAction(bench, 'undo');
  assert.equal(none.note, 'Nothing to undo.');
  assert.equal(none.seq, SAMPLE_SEQUENCE);
});

test('clear and reload keep history, and mutate on an empty bench explains itself', () => {
  let bench = applyAction(createWorkbench(), 'clear-seq');
  assert.equal(bench.seq, '');
  assert.match(applyAction(bench, 'mutate').note, /Load a sample gene/);
  assert.equal(applyAction(bench, 'mutate').mutations, 0);
  assert.equal(describeBench(bench).display, '');
  assert.equal(describeBench(bench).gc, 0);
  bench = applyAction(bench, 'reset-seq');
  assert.equal(bench.seq, SAMPLE_SEQUENCE);
  assert.equal(bench.mutations, 0);
  bench = applyAction(bench, 'undo');
  assert.equal(bench.seq, '');
});

test('history is capped', () => {
  let bench = createWorkbench();
  for (let i = 0; i < MAX_HISTORY + 15; i += 1) bench = applyAction(bench, 'mutate');
  assert.equal(bench.history.length, MAX_HISTORY);
});

test('translate warns when there is no start codon, and describeBench shapes the readout', () => {
  const noStart = applyAction(createWorkbench('CCCGGG'), 'translate');
  assert.match(noStart.note, /No ATG/);
  const d = describeBench(applyAction(createWorkbench(), 'find-pam'));
  assert.equal(d.length, SAMPLE_SEQUENCE.length);
  assert.equal(d.display, SAMPLE_SEQUENCE);
  assert.deepEqual(d.pamSites, findPamSites(SAMPLE_SEQUENCE));
  assert.equal(d.pamCount, d.pamSites.length);
  assert.equal(d.protein, 'MAIVMGR');
  assert.equal(d.stopped, true);
  assert.equal(describeBench(applyAction(createWorkbench(), 'translate')).display, 'MAIVMGR');
  assert.equal(describeBench(applyAction(createWorkbench(), 'transcribe')).display, SAMPLE_SEQUENCE.replace(/T/g, 'U'));
  assert.deepEqual(describeBench(applyAction(applyAction(createWorkbench(), 'find-pam'), 'transcribe')).pamSites, []);
});

test('running every default shortcut through the engine and the bench is deterministic', () => {
  const run = () => {
    const mapper = new BiotechGenomicsKeyMapper({ storage: memoryStorage(), platform: 'windows' });
    let bench = createWorkbench();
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
          bench = applyAction(bench, outcome.actionId);
        }
      }
    }
    return { fired, bench };
  };
  const first = run();
  assert.deepEqual(first.fired, DEFAULT_ACTIONS.map((action) => action.id));
  assert.deepEqual(run(), first);
  assert.equal(first.bench.view, 'CRISPR');
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DocsPortalTimeTravelStore,
  computeStateDiff,
  deepFreeze,
  cloneSerializableState,
} from './snapshot-time-travel.js';

describe('DocsPortalTimeTravelStore — Immutable Snapshot & Bidirectional Time-Travel', () => {
  it('enforces strict deep immutability on committed and returned snapshots', () => {
    const store = new DocsPortalTimeTravelStore();
    const mutableInput = {
      docId: 'intro',
      theme: 'dark',
      filters: { version: 'v2.4', tags: ['auth', 'sdk'] },
    };

    const snap = store.commitSnapshot(mutableInput, 'Initial Boot');

    // Mutating the original input object afterward must NOT alter the stored snapshot
    mutableInput.theme = 'light';
    mutableInput.filters.tags.push('mutated-externally');
    mutableInput.filters.version = 'v9.9';

    const stored = store.getCurrentSnapshot();
    assert.equal(stored.state.theme, 'dark');
    assert.deepEqual(stored.state.filters.tags, ['auth', 'sdk']);
    assert.equal(stored.state.filters.version, 'v2.4');

    // Stored snapshots and nested objects/arrays must be deeply frozen
    assert.equal(Object.isFrozen(snap), true);
    assert.equal(Object.isFrozen(snap.state), true);
    assert.equal(Object.isFrozen(snap.state.filters), true);
    assert.equal(Object.isFrozen(snap.state.filters.tags), true);
    assert.equal(Object.isFrozen(store.getHistory()), true);

    assert.throws(() => {
      snap.label = 'Tampered';
    }, TypeError);

    assert.throws(() => {
      snap.state.filters.version = 'tampered';
    }, TypeError);

    assert.throws(() => {
      snap.state.filters.tags.push('tampered');
    }, TypeError);
  });

  it('rejects non-serializable snapshot states (circular refs, functions, undefined, NaN)', () => {
    const store = new DocsPortalTimeTravelStore();

    assert.throws(() => store.commitSnapshot(undefined, 'Invalid'), TypeError);
    assert.throws(() => store.commitSnapshot({ fn: () => {} }, 'Fn'), TypeError);
    assert.throws(() => store.commitSnapshot({ bad: Number.NaN }, 'NaN'), TypeError);

    const circular = { name: 'loop' };
    circular.self = circular;
    assert.throws(() => store.commitSnapshot(circular, 'Circular'), TypeError);
    assert.equal(store.length, 0);
  });

  it('supports accurate stepTo, undo, redo, and boundary checks', () => {
    const store = new DocsPortalTimeTravelStore();
    store.commitSnapshot({ page: 'home', scrollY: 0 }, 'Frame 0');
    store.commitSnapshot({ page: 'auth', scrollY: 120 }, 'Frame 1');
    store.commitSnapshot({ page: 'hooks', scrollY: 360 }, 'Frame 2');
    store.commitSnapshot({ page: 'cli', scrollY: 640 }, 'Frame 3');

    assert.equal(store.length, 4);
    assert.equal(store.currentIndex, 3);
    assert.equal(store.canUndo, true);
    assert.equal(store.canRedo, false);
    assert.equal(store.redo(), null);

    // Step backward twice
    const s2 = store.undo();
    assert.equal(s2.index, 2);
    assert.equal(s2.state.page, 'hooks');
    assert.equal(store.currentIndex, 2);

    const s1 = store.undo();
    assert.equal(s1.index, 1);
    assert.equal(s1.state.page, 'auth');

    // Jump directly to frame 0, then frame 3, then frame 1
    const jumped0 = store.stepTo(0);
    assert.equal(jumped0.state.page, 'home');
    assert.equal(store.canUndo, false);
    assert.equal(store.undo(), null);

    const jumped3 = store.stepTo(3);
    assert.equal(jumped3.state.page, 'cli');
    assert.equal(store.canRedo, false);

    const jumped1 = store.stepTo(1);
    assert.equal(jumped1.state.page, 'auth');
    assert.equal(store.redo().state.page, 'hooks');

    // Out-of-bounds or invalid indices throw RangeError
    assert.throws(() => store.stepTo(-1), RangeError);
    assert.throws(() => store.stepTo(4), RangeError);
    assert.throws(() => store.stepTo(1.5), RangeError);
  });

  it('truncates future redo branch when committing from a past cursor index', () => {
    const store = new DocsPortalTimeTravelStore();
    store.commitSnapshot({ step: 0 }, 'S0');
    store.commitSnapshot({ step: 1 }, 'S1');
    store.commitSnapshot({ step: 2 }, 'S2');
    store.commitSnapshot({ step: 3 }, 'S3');

    store.toggleFrameBreakpoint(1);
    store.toggleFrameBreakpoint(3);

    store.stepTo(1);
    const branched = store.commitSnapshot({ step: 99 }, 'Branched S2');

    assert.equal(store.length, 3);
    assert.equal(store.currentIndex, 2);
    assert.equal(branched.index, 2);
    assert.equal(branched.state.step, 99);
    assert.equal(store.canRedo, false);
    assert.equal(store.hasFrameBreakpoint(1), true);
    assert.equal(store.hasFrameBreakpoint(3), false);
  });

  it('enforces maxSnapshots window and realigns frame indices & breakpoints', () => {
    const store = new DocsPortalTimeTravelStore({ maxSnapshots: 3 });
    store.commitSnapshot({ seq: 1 }, 'One');
    store.commitSnapshot({ seq: 2 }, 'Two');
    store.toggleFrameBreakpoint(1);
    store.commitSnapshot({ seq: 3 }, 'Three');
    store.commitSnapshot({ seq: 4 }, 'Four');

    assert.equal(store.length, 3);
    assert.equal(store.currentIndex, 2);
    assert.deepEqual(
      store.getHistory().map((s) => s.state.seq),
      [2, 3, 4]
    );
    assert.deepEqual(
      store.getHistory().map((s) => s.index),
      [0, 1, 2]
    );
    // Breakpoint originally at index 1 shifted to index 0 when frame 0 was evicted
    assert.equal(store.hasFrameBreakpoint(0), true);
    assert.equal(store.hasFrameBreakpoint(1), false);
  });

  it('computes recursive structural diffs across nested objects and arrays', () => {
    const prev = {
      docId: 'intro',
      theme: 'dark',
      filters: { version: 'v2', tags: ['a', 'b'] },
      legacyFlag: true,
    };
    const next = {
      docId: 'intro',
      theme: 'light',
      filters: { version: 'v2', tags: ['a', 'c', 'd'] },
      sidebarOpen: false,
    };

    const diff = computeStateDiff(prev, next);
    assert.equal(diff.unchanged, false);
    assert.deepEqual(diff.summary, { added: 2, removed: 1, modified: 2, total: 5 });

    const byPath = new Map(diff.entries.map((e) => [e.path, e]));
    assert.equal(byPath.get('theme').type, 'modified');
    assert.equal(byPath.get('theme').oldValue, 'dark');
    assert.equal(byPath.get('theme').newValue, 'light');
    assert.equal(byPath.get('filters.tags[1]').type, 'modified');
    assert.equal(byPath.get('filters.tags[2]').type, 'added');
    assert.equal(byPath.get('sidebarOpen').type, 'added');
    assert.equal(byPath.get('legacyFlag').type, 'removed');
  });

  it('evaluates frame and watch breakpoints accurately across bidirectional steps', () => {
    const store = new DocsPortalTimeTravelStore();
    store.commitSnapshot({ theme: 'dark', scrollY: 0, tags: ['core'] }, 'Boot');
    store.commitSnapshot({ theme: 'dark', scrollY: 250, tags: ['core', 'api'] }, 'Scroll');
    store.commitSnapshot({ theme: 'obsidian', scrollY: 600, tags: ['core', 'api'] }, 'Theme + Scroll');

    store.toggleFrameBreakpoint(1);
    const watch = store.addWatchBreakpoint({ path: 'theme', operator: 'changed' });
    store.addWatchBreakpoint({ path: 'scrollY', operator: 'gt', value: 500 });

    const hitsAt1 = store.evaluateBreakpoints(1);
    assert.equal(hitsAt1.length, 1);
    assert.equal(hitsAt1[0].kind, 'frame');

    const hitsAt2 = store.evaluateBreakpoints(2);
    assert.equal(hitsAt2.length, 2);
    assert.deepEqual(
      hitsAt2.map((h) => h.kind),
      ['watch', 'watch']
    );

    store.toggleWatchBreakpoint(watch.id);
    const hitsAfterDisable = store.evaluateBreakpoints(2);
    assert.equal(hitsAfterDisable.length, 1);
  });

  it('achieves lossless JSON exportHistory and importHistory parity', () => {
    const source = new DocsPortalTimeTravelStore({ maxSnapshots: 50 });
    source.commitSnapshot({ doc: 'a', nested: { count: 1 }, list: ['x'] }, 'Step A');
    source.commitSnapshot({ doc: 'b', nested: { count: 2 }, list: ['x', 'y'] }, 'Step B');
    source.commitSnapshot({ doc: 'c', nested: { count: 3 }, list: ['y'] }, 'Step C');

    source.toggleFrameBreakpoint(0);
    source.toggleFrameBreakpoint(2);
    source.addWatchBreakpoint({ path: 'nested.count', operator: 'equals', value: 2 });
    source.stepTo(1);

    const exportedJson = source.exportHistory();
    const target = new DocsPortalTimeTravelStore();
    const summary = target.importHistory(exportedJson);

    assert.equal(summary.count, 3);
    assert.equal(summary.currentIndex, 1);
    assert.equal(target.maxSnapshots, 50);
    assert.equal(target.currentIndex, source.currentIndex);
    assert.deepEqual(target.getCurrentState(), source.getCurrentState());
    assert.deepEqual(target.getHistory(), source.getHistory());
    assert.deepEqual(target.getBreakpoints().frames, source.getBreakpoints().frames);
    assert.equal(target.getBreakpoints().watches.length, 1);
    assert.equal(target.getBreakpoints().watches[0].path, 'nested.count');

    // Imported snapshots must also remain deeply frozen
    assert.equal(Object.isFrozen(target.getCurrentSnapshot()), true);
    assert.equal(Object.isFrozen(target.getCurrentSnapshot().state.nested), true);

    // Re-exporting from target matches source snapshots and breakpoints
    const reExported = JSON.parse(target.exportHistory());
    const originalParsed = JSON.parse(exportedJson);
    assert.deepEqual(reExported.snapshots, originalParsed.snapshots);
    assert.deepEqual(reExported.breakpoints, originalParsed.breakpoints);
    assert.equal(reExported.currentIndex, originalParsed.currentIndex);

    // Malformed import payloads throw TypeError
    assert.throws(() => target.importHistory('{"snapshots": "invalid"}'), TypeError);
    assert.throws(() => target.importHistory({ snapshots: [{ label: 'missing state' }] }), TypeError);
  });

  it('deepFreeze and cloneSerializableState handle primitives safely', () => {
    assert.equal(deepFreeze(42), 42);
    assert.equal(deepFreeze(null), null);
    assert.equal(cloneSerializableState('hello'), 'hello');
    assert.equal(cloneSerializableState(null), null);
  });
});

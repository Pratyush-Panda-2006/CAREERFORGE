import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { VrMetaverseHubTimeTravelStore, computeStateDiff } from './snapshot-time-travel.js';

describe('VrMetaverseHubTimeTravelStore (Issue #4185)', () => {
  it('enforces deep immutability of stored snapshots against input and output mutations', () => {
    const initial = {
      world: 'Neon Nexus',
      avatar: { name: 'Vanguard', position: { x: 0, y: 1.6, z: 0 }, inventory: ['blade', 'beacon'] },
      fps: 90
    };

    const store = new VrMetaverseHubTimeTravelStore(initial, { initialLabel: 'World Boot' });

    // 1. Mutating input object after commit must not mutate stored snapshot
    initial.world = 'Mutated World';
    initial.avatar.position.x = 999;
    initial.avatar.inventory.push('corrupted_item');

    const snap = store.getCurrentSnapshot();
    assert.equal(snap.state.world, 'Neon Nexus');
    assert.equal(snap.state.avatar.position.x, 0);
    assert.deepEqual(snap.state.avatar.inventory, ['blade', 'beacon']);

    // 2. Stored snapshots and internal structures are deeply frozen
    assert.equal(Object.isFrozen(store.history[0]), true);
    assert.equal(Object.isFrozen(store.history[0].state), true);
    assert.equal(Object.isFrozen(store.history[0].state.avatar), true);
    assert.equal(Object.isFrozen(store.history[0].state.avatar.inventory), true);

    assert.throws(() => {
      store.history[0].state.world = 'Illegal Mutation';
    }, TypeError);

    // 3. Mutating snapshot copy returned to caller does not leak into the store
    snap.state.avatar.name = 'HackedName';
    snap.state.avatar.inventory.push('leak');
    assert.equal(store.getCurrentState().avatar.name, 'Vanguard');
    assert.deepEqual(store.getCurrentState().avatar.inventory, ['blade', 'beacon']);
  });

  it('rejects non-serializable or circular state snapshots', () => {
    const store = new VrMetaverseHubTimeTravelStore();

    const circular = { name: 'citadel' };
    circular.loop = circular;

    assert.throws(() => store.commitSnapshot(circular, 'Circular'), TypeError);
    assert.throws(() => store.commitSnapshot({ render: () => {} }, 'Fn'), TypeError);
    assert.throws(() => store.commitSnapshot({ symbolVal: Symbol('meta') }, 'Symbol'), TypeError);
    assert.throws(() => store.commitSnapshot({ invalidNumber: NaN }, 'NaN'), TypeError);
    assert.throws(() => store.commitSnapshot({ infinite: Infinity }, 'Infinity'), TypeError);
    assert.throws(() => store.commitSnapshot(undefined, 'Undefined'), TypeError);
  });

  it('supports bidirectional undo/redo, stepTo index jumping, and clamping', () => {
    const store = new VrMetaverseHubTimeTravelStore();

    assert.equal(store.stepTo(0), null);
    assert.equal(store.undo(), null);
    assert.equal(store.redo(), null);
    assert.equal(store.canUndo(), false);
    assert.equal(store.canRedo(), false);

    store.commitSnapshot({ step: 0, room: 'Lobby' }, 'Frame 0');
    store.commitSnapshot({ step: 1, room: 'Arena' }, 'Frame 1');
    store.commitSnapshot({ step: 2, room: 'Skybox' }, 'Frame 2');
    store.commitSnapshot({ step: 3, room: 'Sanctuary' }, 'Frame 3');

    assert.equal(store.currentIndex, 3);
    assert.equal(store.getLength(), 4);
    assert.equal(store.canUndo(), true);
    assert.equal(store.canRedo(), false);

    // Undo traversal
    const u1 = store.undo();
    assert.equal(u1.state.step, 2);
    assert.equal(store.currentIndex, 2);
    assert.equal(store.canRedo(), true);

    const u2 = store.undo();
    assert.equal(u2.state.step, 1);
    assert.equal(store.currentIndex, 1);

    // Redo traversal
    const r1 = store.redo();
    assert.equal(r1.state.step, 2);
    assert.equal(store.currentIndex, 2);

    // Direct jump and clamping
    assert.equal(store.stepTo(0).state.step, 0);
    assert.equal(store.undo(), null);
    assert.equal(store.currentIndex, 0);

    assert.equal(store.stepTo(999).state.step, 3);
    assert.equal(store.redo(), null);
    assert.equal(store.currentIndex, 3);

    assert.equal(store.stepTo(-10).state.step, 0);
    assert.throws(() => store.stepTo('invalid'), TypeError);
  });

  it('truncates forward timeline branch when committing after stepping back', () => {
    const store = new VrMetaverseHubTimeTravelStore();
    store.commitSnapshot({ frame: 0 }, 'F0');
    store.commitSnapshot({ frame: 1 }, 'F1');
    store.commitSnapshot({ frame: 2 }, 'F2');
    store.commitSnapshot({ frame: 3 }, 'F3');

    store.stepTo(1);
    store.addBreakpoint(3);
    assert.deepEqual(store.getBreakpoints(), [3]);

    store.commitSnapshot({ frame: 99, realm: 'Alternate Branch' }, 'Branched F2');

    assert.equal(store.getLength(), 3);
    assert.equal(store.currentIndex, 2);
    assert.equal(store.getCurrentState().frame, 99);
    assert.equal(store.getCurrentSnapshot().label, 'Branched F2');
    // Breakpoint at former index 3 should be discarded
    assert.deepEqual(store.getBreakpoints(), []);
  });

  it('computes recursive property-level diffs accurately', () => {
    const s1 = {
      world: 'Neon Nexus',
      activeUsers: 45,
      weather: 'cyber-rain',
      avatar: { position: { x: 0, y: 1.6 }, inventory: ['scanner'] }
    };

    const s2 = {
      world: 'Neon Nexus',
      activeUsers: 80, // modified
      // weather removed
      realmSecurity: 'HIGH', // added
      avatar: { position: { x: 5, y: 1.6 }, inventory: ['scanner', 'keycard'] } // nested modified
    };

    const diff = computeStateDiff(s1, s2);
    assert.equal(diff.added, 2); // realmSecurity, avatar.inventory[1]
    assert.equal(diff.removed, 1); // weather
    assert.equal(diff.modified, 2); // activeUsers, avatar.position.x
    assert.equal(diff.total, 5);

    const store = new VrMetaverseHubTimeTravelStore(s1);
    store.commitSnapshot(s2, 'Step 2');
    const storeDiff = store.getDiffAt(1);
    assert.equal(storeDiff.total, 5);

    // Initial frame has empty baseline
    const genesisDiff = store.getDiffAt(0);
    assert.ok(genesisDiff.added > 0);
    assert.equal(genesisDiff.removed, 0);
  });

  it('evaluates breakpoints and property watch rules', () => {
    const store = new VrMetaverseHubTimeTravelStore();
    store.commitSnapshot({ room: 'Lobby', fps: 90 }, 'Boot');
    store.commitSnapshot({ room: 'Arena', fps: 75 }, 'Arena Entrance');
    store.commitSnapshot({ room: 'Void', fps: 30 }, 'Lag Spike');

    store.addBreakpoint(1);
    assert.equal(store.hasBreakpoint(1), true);
    assert.equal(store.hasBreakpoint(2), false);

    const bpEval = store.evaluateBreakpoint(1);
    assert.equal(bpEval.hit, true);
    assert.match(bpEval.reasons[0], /Frame #1 timeline breakpoint/);

    // Toggle breakpoint
    assert.equal(store.toggleBreakpoint(1), false);
    assert.equal(store.hasBreakpoint(1), false);
    assert.equal(store.toggleBreakpoint(1), true);
    assert.equal(store.hasBreakpoint(1), true);

    // Property watch rule
    store.addWatchRule('fps', 30);
    assert.equal(store.getWatchRules().length, 1);

    const watchEval = store.evaluateBreakpoint(2);
    assert.equal(watchEval.hit, true);
    assert.match(watchEval.reasons[0], /Watch hit: fps === 30/);

    store.removeWatchRule(0);
    assert.equal(store.getWatchRules().length, 0);
  });

  it('guarantees round-trip parity for exportHistory and importHistory', () => {
    const store = new VrMetaverseHubTimeTravelStore();
    store.commitSnapshot({ session: 'VR_ALPHA', latency: 12 }, 'Snapshot Alpha');
    store.commitSnapshot({ session: 'VR_BETA', latency: 15 }, 'Snapshot Beta');
    store.addBreakpoint(0);
    store.addWatchRule('latency', 15);
    store.stepTo(0);

    const exportedJson = store.exportHistory();
    assert.ok(typeof exportedJson === 'string');

    const parsed = JSON.parse(exportedJson);
    assert.equal(parsed.schema, 'vr-metaverse-hub-time-travel-v1');
    assert.equal(parsed.module, 'vr-metaverse-hub');
    assert.equal(parsed.snapshots.length, 2);
    assert.equal(parsed.currentIndex, 0);
    assert.deepEqual(parsed.breakpoints, [0]);

    // Restore into a fresh store
    const newStore = new VrMetaverseHubTimeTravelStore();
    const result = newStore.importHistory(exportedJson);

    assert.equal(result.count, 2);
    assert.equal(result.currentIndex, 0);
    assert.equal(newStore.getLength(), 2);
    assert.equal(newStore.currentIndex, 0);
    assert.deepEqual(newStore.getBreakpoints(), [0]);
    assert.equal(newStore.getWatchRules().length, 1);
    assert.equal(newStore.getCurrentState().session, 'VR_ALPHA');

    // Immutability verified on imported store
    assert.equal(Object.isFrozen(newStore.history[0]), true);
    assert.equal(Object.isFrozen(newStore.history[0].state), true);
    assert.throws(() => {
      newStore.history[0].state.session = 'Corrupted';
    }, TypeError);
  });

  it('handles snapshot capacity eviction and re-indexing with maxSnapshots', () => {
    const store = new VrMetaverseHubTimeTravelStore(null, { maxSnapshots: 3 });
    store.commitSnapshot({ val: 1 }, 'S1');
    store.commitSnapshot({ val: 2 }, 'S2');
    store.commitSnapshot({ val: 3 }, 'S3');
    store.addBreakpoint(2);

    assert.equal(store.getLength(), 3);
    assert.deepEqual(store.getBreakpoints(), [2]);

    // Exceed capacity: should drop oldest snapshot and shift indices
    store.commitSnapshot({ val: 4 }, 'S4');
    assert.equal(store.getLength(), 3);
    assert.equal(store.history[0].state.val, 2);
    assert.equal(store.history[0].index, 0);
    assert.equal(store.history[1].state.val, 3);
    assert.equal(store.history[1].index, 1);
    assert.equal(store.history[2].state.val, 4);
    assert.equal(store.history[2].index, 2);

    // Breakpoint that was at index 2 should now be at index 1
    assert.deepEqual(store.getBreakpoints(), [1]);
  });
});

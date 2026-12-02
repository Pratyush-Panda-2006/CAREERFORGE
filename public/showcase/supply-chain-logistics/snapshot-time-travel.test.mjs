import test, { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  SupplyChainLogisticsTimeTravelStore,
  computeStateDiff,
  resolvePropertyPath,
  isPlainObject,
  cloneSerializable,
  deepFreeze,
  REPLAY_SCHEMA
} from './snapshot-time-travel.js';

describe('SupplyChainLogisticsTimeTravelStore - Core Engine (Issue #4191)', () => {
  it('guarantees deep immutability of stored snapshots against input and output mutations', () => {
    const originalState = {
      consignmentId: 'LOG-TEST-001',
      carrier: 'Oceanic Express',
      temperatureC: 4.0,
      cargo: {
        category: 'Cold-Chain Pharma',
        containerIds: ['CONT-101', 'CONT-102']
      }
    };

    const store = new SupplyChainLogisticsTimeTravelStore();
    const snap = store.commitSnapshot(originalState, 'Initial Consignment');

    // 1. External mutations to input object must not affect stored snapshot
    originalState.temperatureC = 12.5;
    originalState.carrier = 'Compromised Carrier';
    originalState.cargo.containerIds.push('CONT-LEAKED');

    const storedSnap = store.getCurrentSnapshot();
    assert.equal(storedSnap.state.temperatureC, 4.0);
    assert.equal(storedSnap.state.carrier, 'Oceanic Express');
    assert.deepEqual(storedSnap.state.cargo.containerIds, ['CONT-101', 'CONT-102']);

    // 2. Direct internal history objects are deeply frozen
    assert.equal(Object.isFrozen(store.history[0]), true);
    assert.equal(Object.isFrozen(store.history[0].state), true);
    assert.equal(Object.isFrozen(store.history[0].state.cargo), true);
    assert.equal(Object.isFrozen(store.history[0].state.cargo.containerIds), true);

    // Attempting direct mutation on frozen internal state must throw in strict mode
    assert.throws(() => {
      store.history[0].state.temperatureC = 99.9;
    }, TypeError);

    // 3. Mutating snapshot copy returned by getCurrentSnapshot() must not corrupt the store
    storedSnap.state.temperatureC = 25.0;
    storedSnap.state.cargo.containerIds.push('CONT-EXTERNAL');

    const freshRead = store.getCurrentSnapshot();
    assert.equal(freshRead.state.temperatureC, 4.0);
    assert.deepEqual(freshRead.state.cargo.containerIds, ['CONT-101', 'CONT-102']);
  });

  it('rejects non-serializable and circular state structures', () => {
    const store = new SupplyChainLogisticsTimeTravelStore();

    // Circular object
    const circular = { id: 'CIRCULAR' };
    circular.loop = circular;
    assert.throws(() => store.commitSnapshot(circular, 'Circular'), TypeError);

    // Undefined, function, symbol, NaN, Infinity
    assert.throws(() => store.commitSnapshot(undefined, 'Undefined'), TypeError);
    assert.throws(() => store.commitSnapshot({ fn: () => {} }, 'Function'), TypeError);
    assert.throws(() => store.commitSnapshot({ sym: Symbol('sym') }, 'Symbol'), TypeError);
    assert.throws(() => store.commitSnapshot({ badNum: NaN }, 'NaN'), TypeError);
    assert.throws(() => store.commitSnapshot({ badNum: Infinity }, 'Infinity'), TypeError);
  });

  it('performs accurate bidirectional time-travel with stepTo, undo, redo, and clamping', () => {
    const store = new SupplyChainLogisticsTimeTravelStore();

    // Empty store guard
    assert.equal(store.stepTo(0), null);
    assert.equal(store.undo(), null);
    assert.equal(store.redo(), null);
    assert.equal(store.getCurrentSnapshot(), null);

    // Commit 4 states
    store.commitSnapshot({ waypoint: 0, status: 'DOCK_BERTH' }, 'Frame 0');
    store.commitSnapshot({ waypoint: 1, status: 'OPEN_SEA' }, 'Frame 1');
    store.commitSnapshot({ waypoint: 2, status: 'CUSTOMS_APPROACH' }, 'Frame 2');
    store.commitSnapshot({ waypoint: 3, status: 'DELIVERED' }, 'Frame 3');

    assert.equal(store.getLength(), 4);
    assert.equal(store.currentIndex, 3);
    assert.equal(store.getCurrentState().status, 'DELIVERED');

    // Undo traversal
    const u1 = store.undo();
    assert.equal(store.currentIndex, 2);
    assert.equal(u1.state.waypoint, 2);

    const u2 = store.undo();
    assert.equal(store.currentIndex, 1);
    assert.equal(u2.state.waypoint, 1);

    // Redo traversal
    const r1 = store.redo();
    assert.equal(store.currentIndex, 2);
    assert.equal(r1.state.waypoint, 2);

    // Direct jump with stepTo
    store.stepTo(0);
    assert.equal(store.currentIndex, 0);
    assert.equal(store.getCurrentState().waypoint, 0);

    // Undo at index 0 returns null and does not go negative
    assert.equal(store.undo(), null);
    assert.equal(store.currentIndex, 0);

    // Redo to end
    store.stepTo(3);
    assert.equal(store.currentIndex, 3);
    assert.equal(store.redo(), null);
    assert.equal(store.currentIndex, 3);

    // Out-of-bounds index clamping
    store.stepTo(-99);
    assert.equal(store.currentIndex, 0);

    store.stepTo(999);
    assert.equal(store.currentIndex, 3);

    // Invalid non-number parameter
    assert.throws(() => store.stepTo('invalid-index'), TypeError);
  });

  it('truncates future history branch and prunes future breakpoints when committing after backward scrub', () => {
    const store = new SupplyChainLogisticsTimeTravelStore();

    store.commitSnapshot({ seq: 0 }, 'Frame 0');
    store.commitSnapshot({ seq: 1 }, 'Frame 1');
    store.commitSnapshot({ seq: 2 }, 'Frame 2');
    store.commitSnapshot({ seq: 3 }, 'Frame 3');

    store.addBreakpoint(3);
    assert.equal(store.hasBreakpoint(3), true);

    // Scrub back to index 1
    store.stepTo(1);
    assert.equal(store.currentIndex, 1);

    // Commit new branch snapshot
    store.commitSnapshot({ seq: 99, status: 'BRANCHED' }, 'Branch Frame');

    assert.equal(store.getLength(), 3); // Frame 0, Frame 1, Branch Frame
    assert.equal(store.currentIndex, 2);
    assert.equal(store.getCurrentState().seq, 99);
    // Breakpoint at 3 was pruned
    assert.equal(store.hasBreakpoint(3), false);
  });

  it('preserves complete JSON export and import parity across snapshots, breakpoints, and cursor index', () => {
    const store1 = new SupplyChainLogisticsTimeTravelStore();
    store1.commitSnapshot({ route: 'NLRTM-SGSIN', speedKnots: 18.2 }, 'Departed');
    store1.commitSnapshot({ route: 'NLRTM-SGSIN', speedKnots: 20.4, hold: true }, 'Hold');
    store1.commitSnapshot({ route: 'NLRTM-SGSIN', speedKnots: 0.0, hold: false }, 'Arrived');
    store1.addBreakpoint(1);
    store1.addWatchRule('speedKnots', 20.4);
    store1.stepTo(1); // Playhead placed at frame 1

    const jsonExport = store1.exportHistory();
    assert.ok(typeof jsonExport === 'string');

    const parsed = JSON.parse(jsonExport);
    assert.equal(parsed.schema, REPLAY_SCHEMA);
    assert.equal(parsed.snapshotCount, 3);
    assert.equal(parsed.currentIndex, 1);
    assert.deepEqual(parsed.breakpoints, [1]);
    assert.equal(parsed.watchRules.length, 1);

    // Import into fresh store
    const store2 = new SupplyChainLogisticsTimeTravelStore();
    const success = store2.importHistory(jsonExport);
    assert.equal(success, true);
    assert.equal(store2.getLength(), 3);
    assert.equal(store2.currentIndex, 1);
    assert.equal(store2.hasBreakpoint(1), true);
    assert.equal(store2.watchRules.length, 1);

    const frame1 = store2.getCurrentSnapshot();
    assert.equal(frame1.label, 'Hold');
    assert.equal(frame1.state.speedKnots, 20.4);
    assert.equal(frame1.state.hold, true);
  });

  it('gracefully handles malformed JSON or corrupted schemas on importHistory', () => {
    const store = new SupplyChainLogisticsTimeTravelStore();
    store.commitSnapshot({ initial: true }, 'Init');

    assert.equal(store.importHistory('not valid json {{{{'), false);
    assert.equal(store.importHistory(null), false);
    assert.equal(store.importHistory({}), false);
    assert.equal(store.importHistory({ snapshots: [] }), false);
    assert.equal(store.importHistory({ snapshots: 'not an array' }), false);

    // Existing timeline remains intact
    assert.equal(store.getLength(), 1);
  });

  it('accurately computes object property diffs including added, removed, and modified properties', () => {
    const stateA = {
      consignmentId: 'LOG-100',
      status: 'PENDING',
      temperatureC: 4.2,
      tags: ['express', 'pharma'],
      vessel: { name: 'Titan', imo: '123' }
    };

    const stateB = {
      consignmentId: 'LOG-100', // Unchanged
      status: 'APPROVED',       // Modified
      // temperatureC removed
      tags: ['express', 'priority', 'pharma'], // Modified array
      vessel: { name: 'Titan', imo: '123', flag: 'Panama' }, // Added property
      etaEpoch: 1718000000000   // Added root property
    };

    const diff = computeStateDiff(stateA, stateB);
    assert.ok(diff.total > 0);
    assert.ok(diff.added >= 2);     // etaEpoch + vessel.flag
    assert.ok(diff.removed >= 1);   // temperatureC
    assert.ok(diff.modified >= 1);  // status

    // Test getDiffAgainstPrevious
    const store = new SupplyChainLogisticsTimeTravelStore();
    store.commitSnapshot(stateA, 'Frame A');
    assert.equal(store.getDiffAgainstPrevious().isRoot, true);

    store.commitSnapshot(stateB, 'Frame B');
    const stepDiff = store.getDiffAgainstPrevious();
    assert.equal(stepDiff.isRoot, false);
    assert.equal(stepDiff.total, diff.total);
  });

  it('evaluates breakpoints and conditional watch rules correctly', () => {
    const store = new SupplyChainLogisticsTimeTravelStore();
    store.commitSnapshot({ status: 'SAILING', temp: 4.0 }, 'Frame 0');
    store.commitSnapshot({ status: 'CUSTOMS_HOLD', temp: 4.2 }, 'Frame 1');
    store.commitSnapshot({ status: 'DISCHARGED', temp: 3.8 }, 'Frame 2');

    // Frame breakpoint
    store.addBreakpoint(2);
    assert.equal(store.checkBreakpointHit(0).hit, false);
    assert.equal(store.checkBreakpointHit(1).hit, false);
    const hit2 = store.checkBreakpointHit(2);
    assert.equal(hit2.hit, true);
    assert.equal(hit2.type, 'frame');

    // Watch rule
    const rule = store.addWatchRule('status', 'CUSTOMS_HOLD');
    assert.equal(rule.path, 'status');
    const hit1 = store.checkBreakpointHit(1);
    assert.equal(hit1.hit, true);
    assert.equal(hit1.type, 'watch');

    // Remove watch rule
    store.removeWatchRule(rule.id);
    assert.equal(store.checkBreakpointHit(1).hit, false);
  });

  it('notifies subscribers upon timeline events and supports unsubscribe', () => {
    const store = new SupplyChainLogisticsTimeTravelStore();
    const events = [];

    const unsubscribe = store.subscribe((evt) => {
      events.push(evt.event);
    });

    store.commitSnapshot({ a: 1 }, 'Snap 1');
    store.commitSnapshot({ a: 2 }, 'Snap 2');
    store.stepTo(0);
    store.toggleBreakpoint(0);

    assert.ok(events.includes('snapshot_committed'));
    assert.ok(events.includes('stepped'));
    assert.ok(events.includes('breakpoint_changed'));

    const countBeforeUnsub = events.length;
    unsubscribe();

    store.commitSnapshot({ a: 3 }, 'Snap 3');
    assert.equal(events.length, countBeforeUnsub);
  });

  it('manages playback start, pause, direction reversal, and boundary stops', () => {
    const store = new SupplyChainLogisticsTimeTravelStore();
    store.commitSnapshot({ step: 0 }, '0');
    store.commitSnapshot({ step: 1 }, '1');
    store.commitSnapshot({ step: 2 }, '2');

    assert.equal(store.isPlaying, false);

    store.play({ speedMs: 50, direction: 1 });
    assert.equal(store.isPlaying, true);
    assert.equal(store.playbackDirection, 1);

    store.pause();
    assert.equal(store.isPlaying, false);

    store.togglePlay({ speedMs: 50, direction: -1 });
    assert.equal(store.isPlaying, true);
    assert.equal(store.playbackDirection, -1);

    store.pause();
    assert.equal(store.isPlaying, false);
  });

  it('resolves nested property paths accurately', () => {
    const obj = {
      vessel: {
        engine: {
          rpm: 1200
        },
        waypoints: ['WP1', 'WP2']
      }
    };

    assert.deepEqual(resolvePropertyPath(obj, 'vessel.engine.rpm'), { found: true, value: 1200 });
    assert.deepEqual(resolvePropertyPath(obj, 'vessel.waypoints.0'), { found: true, value: 'WP1' });
    assert.deepEqual(resolvePropertyPath(obj, 'vessel.waypoints[1]'), { found: true, value: 'WP2' });
    assert.deepEqual(resolvePropertyPath(obj, 'vessel.missing.prop'), { found: false, value: undefined });
    assert.deepEqual(resolvePropertyPath(null, 'any.prop'), { found: false, value: undefined });
  });
});

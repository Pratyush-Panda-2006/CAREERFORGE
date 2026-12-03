import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { SaasLaunchpadTimeTravelStore, computeStateDiff } from './snapshot-time-travel.js';

describe('SaasLaunchpadTimeTravelStore (Issue #4065)', () => {
  it('enforces deep immutability of stored snapshots against input and output mutations', () => {
    const initial = {
      workspaceId: 'cloudpulse-prod',
      deployments: ['api-gateway'],
      cluster: { status: 'HEALTHY', nodes: [{ id: 'n1', region: 'us-east-1' }] }
    };

    const store = new SaasLaunchpadTimeTravelStore(initial, { initialLabel: 'Init' });

    // Mutating original input object after commit must not alter stored snapshot
    initial.workspaceId = 'mutated-workspace';
    initial.deployments.push('rogue-worker');
    initial.cluster.nodes[0].region = 'eu-central-1';

    const snap = store.getCurrentSnapshot();
    assert.equal(snap.state.workspaceId, 'cloudpulse-prod');
    assert.deepEqual(snap.state.deployments, ['api-gateway']);
    assert.equal(snap.state.cluster.nodes[0].region, 'us-east-1');

    // Internal stored snapshots and nested structures are deeply frozen
    assert.equal(Object.isFrozen(store.history[0]), true);
    assert.equal(Object.isFrozen(store.history[0].state), true);
    assert.equal(Object.isFrozen(store.history[0].state.deployments), true);
    assert.equal(Object.isFrozen(store.history[0].state.cluster.nodes[0]), true);
    assert.throws(() => {
      store.history[0].state.workspaceId = 'tampered';
    }, TypeError);

    // Mutating returned snapshot copy must not affect stored state
    snap.state.cluster.status = 'CORRUPTED';
    snap.state.deployments.push('injected-service');
    assert.equal(store.getCurrentState().cluster.status, 'HEALTHY');
    assert.deepEqual(store.getCurrentState().deployments, ['api-gateway']);
  });

  it('rejects non-serializable or circular state snapshots', () => {
    const store = new SaasLaunchpadTimeTravelStore();
    const circular = { name: 'cycle' };
    circular.self = circular;

    assert.throws(() => store.commitSnapshot(circular, 'Circular'), TypeError);
    assert.throws(() => store.commitSnapshot({ fn: () => {} }, 'Function'), TypeError);
    assert.throws(() => store.commitSnapshot({ val: Number.NaN }, 'NaN'), TypeError);
    assert.throws(() => store.commitSnapshot({ arr: [undefined] }, 'UndefinedArray'), TypeError);
    assert.throws(() => store.commitSnapshot(undefined, 'RootUndefined'), TypeError);
  });

  it('supports bidirectional undo/redo, stepTo index jumping, clamping, and branch truncation', () => {
    const store = new SaasLaunchpadTimeTravelStore();

    assert.equal(store.stepTo(0), null);
    assert.equal(store.undo(), null);
    assert.equal(store.redo(), null);

    store.commitSnapshot({ step: 0, nodes: 4 }, 'Frame 0');
    store.commitSnapshot({ step: 1, nodes: 8 }, 'Frame 1');
    store.commitSnapshot({ step: 2, nodes: 12 }, 'Frame 2');
    store.commitSnapshot({ step: 3, nodes: 16 }, 'Frame 3');

    assert.equal(store.currentIndex, 3);
    assert.equal(store.getLength(), 4);

    // Undo / Redo traversal
    const u1 = store.undo();
    assert.equal(u1.state.step, 2);
    assert.equal(store.currentIndex, 2);

    const u2 = store.undo();
    assert.equal(u2.state.step, 1);
    assert.equal(store.currentIndex, 1);

    const r1 = store.redo();
    assert.equal(r1.state.step, 2);
    assert.equal(store.currentIndex, 2);

    // Index jumping and boundary clamping
    assert.equal(store.stepTo(0).state.step, 0);
    assert.equal(store.undo(), null);
    assert.equal(store.currentIndex, 0);

    assert.equal(store.stepTo(999).state.step, 3);
    assert.equal(store.redo(), null);
    assert.equal(store.currentIndex, 3);

    assert.equal(store.stepTo(-10).state.step, 0);
    assert.throws(() => store.stepTo('invalid-index'), TypeError);
    assert.throws(() => store.stepTo(null), TypeError);
    assert.throws(() => store.stepTo(''), TypeError);
    assert.throws(() => store.stepTo(false), TypeError);

    // Branch truncation and breakpoint pruning when committing from past index
    store.stepTo(1);
    store.addBreakpoint(3);
    store.commitSnapshot({ step: 99, nodes: 32 }, 'Branch Frame');

    assert.equal(store.getLength(), 3);
    assert.equal(store.currentIndex, 2);
    assert.equal(store.getCurrentState().step, 99);
    assert.deepEqual(store.getBreakpoints(), []);
  });

  it('evicts oldest snapshots and shifts breakpoints when maxSnapshots is exceeded', () => {
    const store = new SaasLaunchpadTimeTravelStore(null, { maxSnapshots: 3 });
    store.commitSnapshot({ seq: 0 }, 'S0');
    store.commitSnapshot({ seq: 1 }, 'S1');
    store.commitSnapshot({ seq: 2 }, 'S2');
    store.addBreakpoint(0);
    store.addBreakpoint(2);

    store.commitSnapshot({ seq: 3 }, 'S3');

    assert.equal(store.getLength(), 3);
    assert.deepEqual(store.getHistory().map((s) => s.state.seq), [1, 2, 3]);
    assert.deepEqual(store.getHistory().map((s) => s.index), [0, 1, 2]);
    assert.deepEqual(store.getBreakpoints(), [1]);
  });

  it('computes recursive added, removed, and modified property diffs', () => {
    const prev = {
      status: 'SCALING',
      legacyFlag: true,
      billing: { plan: 'Growth', autoScaleCap: true },
      deployments: ['api-gateway']
    };
    const next = {
      status: 'DEGRADED',
      incidentFlag: 'P95_LATENCY_BREACH',
      billing: { plan: 'Enterprise', autoScaleCap: true },
      deployments: ['api-gateway', 'edge-cache']
    };

    const diff = computeStateDiff(prev, next);
    assert.equal(diff.added, 2); // incidentFlag, deployments[1]
    assert.equal(diff.removed, 1); // legacyFlag
    assert.equal(diff.modified, 2); // status, billing.plan
    assert.equal(diff.total, 5);

    const addedProp = diff.changes.find((c) => c.path === 'incidentFlag');
    assert.equal(addedProp.kind, 'added');
    assert.equal(addedProp.newValue, 'P95_LATENCY_BREACH');

    const removedProp = diff.changes.find((c) => c.path === 'legacyFlag');
    assert.equal(removedProp.kind, 'removed');
    assert.equal(removedProp.oldValue, true);

    const modifiedNested = diff.changes.find((c) => c.path === 'billing.plan');
    assert.equal(modifiedNested.kind, 'modified');
    assert.equal(modifiedNested.oldValue, 'Growth');
    assert.equal(modifiedNested.newValue, 'Enterprise');
  });

  it('evaluates frame breakpoints and watch expression breakpoints', () => {
    const store = new SaasLaunchpadTimeTravelStore(
      { cluster: { status: 'HEALTHY', nodes: 8 } },
      { initialLabel: 'Baseline' }
    );
    store.commitSnapshot({ cluster: { status: 'DEGRADED', nodes: 14 } }, 'Latency Breach');

    store.addBreakpoint(0);
    store.addWatchRule('cluster.status', 'DEGRADED');

    const bp0 = store.evaluateBreakpoint(0);
    assert.equal(bp0.hit, true);
    assert.ok(bp0.reasons.some((r) => r.includes('Frame #0 breakpoint')));

    const bp1 = store.evaluateBreakpoint(1);
    assert.equal(bp1.hit, true);
    assert.ok(bp1.reasons.some((r) => r.includes('cluster.status === "DEGRADED"')));

    assert.equal(store.toggleBreakpoint(0), false);
    assert.equal(store.evaluateBreakpoint(0).hit, false);
  });

  it('preserves full JSON export/import parity including cursor, breakpoints, watch rules, and immutability', () => {
    const source = new SaasLaunchpadTimeTravelStore(
      { cluster: { status: 'HEALTHY', nodes: 8 }, monthlySpendUsd: 2400 },
      { initialLabel: 'Baseline' }
    );
    source.commitSnapshot({ cluster: { status: 'SCALING', nodes: 14 }, monthlySpendUsd: 3150 }, 'Auto-Scale');
    source.commitSnapshot({ cluster: { status: 'DEGRADED', nodes: 14 }, monthlySpendUsd: 5400 }, 'Latency Breach');
    source.stepTo(1);
    source.addBreakpoint(2);
    source.addWatchRule('cluster.status', 'DEGRADED');

    const exportedJson = source.exportHistory();
    assert.equal(typeof exportedJson, 'string');

    const target = new SaasLaunchpadTimeTravelStore();
    const summary = target.importHistory(exportedJson);

    assert.equal(summary.count, 3);
    assert.equal(summary.currentIndex, 1);
    assert.equal(target.currentIndex, 1);
    assert.deepEqual(target.getHistory(), source.getHistory());
    assert.deepEqual(target.getCurrentState(), { cluster: { status: 'SCALING', nodes: 14 }, monthlySpendUsd: 3150 });
    assert.deepEqual(target.getBreakpoints(), [2]);
    assert.deepEqual(target.getWatchRules(), [{ path: 'cluster.status', expectedValue: 'DEGRADED' }]);

    // Imported snapshots must also remain deeply frozen
    assert.equal(Object.isFrozen(target.history[2].state), true);
    assert.throws(() => {
      target.history[2].state.monthlySpendUsd = 99999;
    }, TypeError);

    // Reject malformed payloads
    assert.throws(() => target.importHistory('{"invalid":true}'), /snapshots/);
  });

  it('notifies subscribers on commit, step, and clear, and supports unsubscribing', () => {
    const store = new SaasLaunchpadTimeTravelStore();
    const events = [];
    const unsubscribe = store.subscribe((event, payload) => {
      events.push({ event, index: payload.currentIndex, length: payload.length });
    });

    store.commitSnapshot({ step: 1 }, 'First');
    store.commitSnapshot({ step: 2 }, 'Second');
    store.stepTo(0);
    unsubscribe();
    store.clear();

    assert.deepEqual(events, [
      { event: 'commit', index: 0, length: 1 },
      { event: 'commit', index: 1, length: 2 },
      { event: 'step', index: 0, length: 2 }
    ]);
  });
});

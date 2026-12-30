import test from 'node:test';
import assert from 'node:assert/strict';
import { SaasLaunchpadTimeTravelStore } from './snapshot-time-travel.js';

test('snapshots are detached from input and deeply frozen', () => {
  const store = new SaasLaunchpadTimeTravelStore();
  const source = { service: { replicas: 2 }, regions: ['us-east-1'] };
  const state = store.commitSnapshot(source, 'Initial');
  source.service.replicas = 20;
  source.regions.push('eu-west-1');
  assert.deepEqual(state, { service: { replicas: 2 }, regions: ['us-east-1'] });
  assert.equal(Object.isFrozen(state.service), true);
  assert.equal(Object.isFrozen(state.regions), true);
  assert.throws(() => { state.service.replicas = 8; }, TypeError);
});

test('cursor jumps, undo, and redo navigate in both directions', () => {
  const store = new SaasLaunchpadTimeTravelStore();
  [1, 2, 3].forEach((value) => store.commitSnapshot({ value }, `Frame ${value}`));
  assert.deepEqual(store.stepTo(0), { value: 1 });
  assert.deepEqual(store.redo(), { value: 2 });
  assert.deepEqual(store.stepTo(2), { value: 3 });
  assert.deepEqual(store.undo(), { value: 2 });
  assert.equal(store.cursor, 1);
  assert.throws(() => store.stepTo(-1), RangeError);
  assert.throws(() => store.stepTo(3), RangeError);
});

test('new commits after rewind truncate the abandoned future', () => {
  const store = new SaasLaunchpadTimeTravelStore();
  ['draft', 'review', 'ready'].forEach((status) => store.commitSnapshot({ status }, status));
  store.stepTo(0);
  store.commitSnapshot({ status: 'revised' }, 'Revised draft');
  assert.deepEqual(store.frames.map((frame) => frame.label), ['draft', 'Revised draft']);
  assert.deepEqual(store.redo(), { status: 'revised' });
});

test('export and import preserve states, active cursor, labels, and breakpoint flags', () => {
  const store = new SaasLaunchpadTimeTravelStore();
  store.commitSnapshot({ value: 'a' }, 'A');
  store.commitSnapshot({ value: 'b' }, 'B');
  store.commitSnapshot({ value: 'c' }, 'C');
  store.toggleBreakpoint(1);
  store.stepTo(1);
  const restored = SaasLaunchpadTimeTravelStore.importHistory(store.exportHistory());
  assert.equal(restored.cursor, 1);
  assert.equal(restored.length, 3);
  assert.deepEqual(restored.currentState, { value: 'b' });
  assert.equal(restored.isBreakpoint(1), true);
  assert.equal(restored.exportHistory(), store.exportHistory());
});

test('breakpoint toggling is safe at invalid indices', () => {
  const store = new SaasLaunchpadTimeTravelStore();
  assert.equal(store.toggleBreakpoint(), false);
  store.commitSnapshot({ ok: true });
  assert.equal(store.toggleBreakpoint(), true);
  assert.equal(store.isBreakpoint(0), true);
  assert.equal(store.toggleBreakpoint(3), false);
});

test('non-serializable and malformed history input is rejected', () => {
  const store = new SaasLaunchpadTimeTravelStore();
  const cycle = {};
  cycle.self = cycle;
  assert.throws(() => store.commitSnapshot(cycle), TypeError);
  assert.throws(() => store.commitSnapshot(undefined), TypeError);
  assert.throws(() => SaasLaunchpadTimeTravelStore.importHistory('{invalid'), TypeError);
  assert.throws(() => SaasLaunchpadTimeTravelStore.importHistory({ version: 2, cursor: -1, frames: [] }), TypeError);
});

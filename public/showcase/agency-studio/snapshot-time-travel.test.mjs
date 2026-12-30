import test from 'node:test';
import assert from 'node:assert/strict';
import { AgencyStudioTimeTravelStore } from './snapshot-time-travel.js';

test('committed snapshots are detached and deeply immutable', () => {
  const store = new AgencyStudioTimeTravelStore();
  const source = { campaign: { budget: 5000 }, channels: ['email'] };
  const snapshot = store.commitSnapshot(source, 'Draft');
  source.campaign.budget = 9000;
  source.channels.push('social');
  assert.deepEqual(snapshot, { campaign: { budget: 5000 }, channels: ['email'] });
  assert.equal(Object.isFrozen(snapshot), true);
  assert.equal(Object.isFrozen(snapshot.campaign), true);
  assert.equal(Object.isFrozen(snapshot.channels), true);
  assert.throws(() => { snapshot.campaign.budget = 7000; }, TypeError);
});

test('stepTo, undo, and redo navigate to the expected frame', () => {
  const store = new AgencyStudioTimeTravelStore();
  [1, 2, 3].forEach((value) => store.commitSnapshot({ value }, `Frame ${value}`));
  assert.deepEqual(store.stepTo(0), { value: 1 });
  assert.deepEqual(store.redo(), { value: 2 });
  assert.deepEqual(store.stepTo(2), { value: 3 });
  assert.deepEqual(store.undo(), { value: 2 });
  assert.equal(store.cursor, 1);
  assert.throws(() => store.stepTo(-1), RangeError);
  assert.throws(() => store.stepTo(3), RangeError);
});

test('committing after rewinding truncates later frames', () => {
  const store = new AgencyStudioTimeTravelStore();
  ['draft', 'review', 'approved'].forEach((status) => store.commitSnapshot({ status }, status));
  store.stepTo(0);
  store.commitSnapshot({ status: 'reworked' }, 'Reworked');
  assert.deepEqual(store.frames.map((frame) => frame.label), ['draft', 'Reworked']);
  assert.deepEqual(store.redo(), { status: 'reworked' });
});

test('JSON export and import roundtrip frame data, cursor, and breakpoints', () => {
  const store = new AgencyStudioTimeTravelStore();
  store.commitSnapshot({ count: 1 }, 'One');
  store.commitSnapshot({ count: 2 }, 'Two');
  store.commitSnapshot({ count: 3 }, 'Three');
  store.toggleBreakpoint(1);
  store.stepTo(1);
  const restored = AgencyStudioTimeTravelStore.importHistory(store.exportHistory());
  assert.equal(restored.cursor, 1);
  assert.equal(restored.length, 3);
  assert.deepEqual(restored.currentState, { count: 2 });
  assert.equal(restored.isBreakpoint(1), true);
  assert.equal(restored.exportHistory(), store.exportHistory());
});

test('breakpoints toggle and invalid indices are safely ignored', () => {
  const store = new AgencyStudioTimeTravelStore();
  assert.equal(store.toggleBreakpoint(), false);
  store.commitSnapshot({ ready: true });
  assert.equal(store.toggleBreakpoint(0), true);
  assert.equal(store.isBreakpoint(0), true);
  assert.equal(store.toggleBreakpoint(2), false);
});

test('non-JSON values and malformed history are rejected', () => {
  const store = new AgencyStudioTimeTravelStore();
  const circular = {};
  circular.self = circular;
  assert.throws(() => store.commitSnapshot(circular), TypeError);
  assert.throws(() => store.commitSnapshot(undefined), TypeError);
  assert.throws(() => AgencyStudioTimeTravelStore.importHistory('{oops'), TypeError);
  assert.throws(() => AgencyStudioTimeTravelStore.importHistory({ version: 7, cursor: -1, frames: [] }), TypeError);
});

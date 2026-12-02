import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RenewableMicrogridTimeTravelStore } from './snapshot-time-travel.js';

test('RenewableMicrogridTimeTravelStore - clones state deeply to guarantee immutability', () => {
  const store = new RenewableMicrogridTimeTravelStore();
  const originalState = { count: 1, user: { name: 'Alpha' } };

  store.commitSnapshot('TEST_ACTION', originalState);
  originalState.count = 999;
  originalState.user.name = 'Hacked';

  const snapshot = store.getCurrentSnapshot();
  assert.strictEqual(snapshot.state.count, 1);
  assert.strictEqual(snapshot.state.user.name, 'Alpha');
});

test('RenewableMicrogridTimeTravelStore - clamps step indexing within bounds', () => {
  const store = new RenewableMicrogridTimeTravelStore();
  store.commitSnapshot('STEP_1', { val: 10 });
  store.commitSnapshot('STEP_2', { val: 20 });
  store.commitSnapshot('STEP_3', { val: 30 });

  const jumpNeg = store.stepTo(-5);
  assert.strictEqual(jumpNeg.index, 0);

  const jumpExcess = store.stepTo(99);
  assert.strictEqual(jumpExcess.index, 2);
});

test('RenewableMicrogridTimeTravelStore - undo and redo navigate correctly', () => {
  const store = new RenewableMicrogridTimeTravelStore();
  store.commitSnapshot('STEP_1', { val: 10 });
  store.commitSnapshot('STEP_2', { val: 20 });
  store.commitSnapshot('STEP_3', { val: 30 });

  // Start at step 3 (index 2)
  assert.strictEqual(store.currentIndex, 2);

  // Undo twice
  const undone1 = store.undo();
  assert.strictEqual(undone1.label, 'STEP_2');
  assert.strictEqual(store.currentIndex, 1);

  const undone2 = store.undo();
  assert.strictEqual(undone2.label, 'STEP_1');
  assert.strictEqual(store.currentIndex, 0);

  // Undo at beginning does nothing
  const undone3 = store.undo();
  assert.strictEqual(undone3, null);
  assert.strictEqual(store.currentIndex, 0);

  // Redo twice (from index 0 back toward index 2)
  const redone1 = store.redo();
  assert.strictEqual(redone1.label, 'STEP_2');
  assert.strictEqual(store.currentIndex, 1);

  const redone2 = store.redo();
  assert.strictEqual(redone2.label, 'STEP_3');
  assert.strictEqual(store.currentIndex, 2);

  // Redo at end does nothing
  const redone3 = store.redo();
  assert.strictEqual(redone3, null);
  assert.strictEqual(store.currentIndex, 2);
});

test('RenewableMicrogridTimeTravelStore - stepTo jumps to correct index', () => {
  const store = new RenewableMicrogridTimeTravelStore();
  store.commitSnapshot('STEP_A', { val: 1 });
  store.commitSnapshot('STEP_B', { val: 2 });
  store.commitSnapshot('STEP_C', { val: 3 });

  // Jump to middle
  const stepped = store.stepTo(1);
  assert.strictEqual(stepped.label, 'STEP_B');
  assert.strictEqual(store.currentIndex, 1);

  // Jump to last
  const steppedLast = store.stepTo(2);
  assert.strictEqual(steppedLast.label, 'STEP_C');
  assert.strictEqual(store.currentIndex, 2);

  // Jump beyond bounds clamps
  const steppedBeyond = store.stepTo(100);
  assert.strictEqual(steppedBeyond.index, 2);

  // Jump negative clamps to 0
  const steppedNeg = store.stepTo(-10);
  assert.strictEqual(steppedNeg.index, 0);
});

test('RenewableMicrogridTimeTravelStore - JSON export and import parity', () => {
  const store1 = new RenewableMicrogridTimeTravelStore();
  store1.commitSnapshot('ACT_1', { mode: 'active' });
  store1.commitSnapshot('ACT_2', { mode: 'paused' });
  store1.commitSnapshot('ACT_3', { mode: 'idle' });

  const json = store1.exportHistory();
  assert.ok(typeof json === 'string');
  assert.ok(json.length > 0);

  const store2 = new RenewableMicrogridTimeTravelStore();
  const imported = store2.importHistory(json);
  assert.strictEqual(imported, 3);

  // Verify snapshots match after import
  assert.strictEqual(store2.getCurrentSnapshot().label, 'ACT_3');
  assert.strictEqual(store2.snapshots[0].label, 'ACT_1');
  assert.strictEqual(store2.snapshots[1].label, 'ACT_2');
  assert.strictEqual(store2.snapshots[2].label, 'ACT_3');
});

test('RenewableMicrogridTimeTravelStore - import history with invalid format throws', () => {
  const store = new RenewableMicrogridTimeTravelStore();
  let threw = false;
  try {
    store.importHistory('not valid json');
  } catch (e) {
    threw = true;
  }
  assert.strictEqual(threw, true);
});

test('RenewableMicrogridTimeTravelStore - import history missing snapshots throws', () => {
  const store = new RenewableMicrogridTimeTravelStore();
  let threw = false;
  try {
    store.importHistory('{"foo": "bar"}');
  } catch (e) {
    threw = true;
  }
  assert.strictEqual(threw, true);
});

test('RenewableMicrogridTimeTravelStore - multiple commits truncate forward snapshots', () => {
  const store = new RenewableMicrogridTimeTravelStore();
  store.commitSnapshot('STEP_1', { val: 1 });
  store.commitSnapshot('STEP_2', { val: 2 });
  // currentIndex = 1

  store.commitSnapshot('STEP_3', { val: 3 });
  // Should truncate any after index 1, so only 3 snapshots total
  assert.strictEqual(store.snapshots.length, 3);
  assert.strictEqual(store.currentIndex, 2);

  // The old forward snapshots should be gone
  assert.strictEqual(store.snapshots[0].label, 'STEP_1');
  assert.strictEqual(store.snapshots[1].label, 'STEP_2');
  assert.strictEqual(store.snapshots[2].label, 'STEP_3');
});
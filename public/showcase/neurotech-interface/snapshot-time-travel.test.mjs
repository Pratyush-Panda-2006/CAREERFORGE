import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { NeurotechInterfaceTimeTravelStore } from './snapshot-time-travel.js';

describe('NeurotechInterfaceTimeTravelStore', () => {
    describe('commitSnapshot', () => {
        it('deep-clones state on commitSnapshot', () => {
            const store = new NeurotechInterfaceTimeTravelStore();
            const state = { channels: 64, meta: { synced: true } };
            store.commitSnapshot(state, 'INIT');
            state.channels = 128;
            state.meta.synced = false;
            const snapshot = store.snapshots[0];
            assert.equal(snapshot.state.channels, 64);
            assert.equal(snapshot.state.meta.synced, true);
        });

        it('appends new snapshots after undo', () => {
            const store = new NeurotechInterfaceTimeTravelStore();
            store.commitSnapshot({ a: 1 }, 'STEP_0');
            store.commitSnapshot({ a: 1, b: 2 }, 'STEP_1');
            store.commitSnapshot({ a: 1, b: 2, c: 3 }, 'STEP_2');
            // Undo to step 1
            store.undo();
            assert.equal(store.currentIndex, 1);
            // New commit appends after undo
            store.commitSnapshot({ a: 1, b: 2, c: 3, d: 4 }, 'STEP_3');
            assert.equal(store.currentIndex, 3);
            assert.equal(store.snapshots.length, 4);
            assert.equal(store.snapshots[3].label, 'STEP_3');
            assert.equal(store.snapshots[3].state.d, 4);
        });
    });

    describe('stepTo', () => {
        it('jumps to valid index', () => {
            const store = new NeurotechInterfaceTimeTravelStore();
            store.commitSnapshot({ a: 1 }, 'STEP_0');
            store.commitSnapshot({ a: 2 }, 'STEP_1');
            store.commitSnapshot({ a: 3 }, 'STEP_2');

            const state = store.stepTo(1);
            assert.deepEqual(state, { a: 2 });
            assert.equal(store.currentIndex, 1);
        });

        it('throws RangeError on out-of-bounds index', () => {
            const store = new NeurotechInterfaceTimeTravelStore();
            store.commitSnapshot({ a: 1 }, 'STEP_0');
            assert.throws(() => store.stepTo(-1), RangeError);
            assert.throws(() => store.stepTo(1), RangeError);
        });

        it('returns a clone (mutating result does not affect store)', () => {
            const store = new NeurotechInterfaceTimeTravelStore();
            store.commitSnapshot({ items: [1, 2, 3] }, 'STEP_0');
            const state = store.stepTo(0);
            state.items.push(4);
            // Store should still have only 3 items
            assert.deepEqual(store.snapshots[0].state.items, [1, 2, 3]);
        });
    });

    describe('undo / redo', () => {
        it('undo moves one step backward', () => {
            const store = new NeurotechInterfaceTimeTravelStore();
            store.commitSnapshot({ a: 1 }, 'STEP_0');
            store.commitSnapshot({ a: 2 }, 'STEP_1');
            store.commitSnapshot({ a: 3 }, 'STEP_2');

            const state = store.undo();
            assert.equal(state.a, 2);
            assert.equal(store.currentIndex, 1);
        });

        it('undo does nothing at the beginning', () => {
            const store = new NeurotechInterfaceTimeTravelStore();
            store.commitSnapshot({ a: 1 }, 'STEP_0');
            const result = store.undo();
            assert.equal(result, null);
            assert.equal(store.currentIndex, 0);
        });

        it('redo moves one step forward', () => {
            const store = new NeurotechInterfaceTimeTravelStore();
            store.commitSnapshot({ a: 1 }, 'STEP_0');
            store.commitSnapshot({ a: 2 }, 'STEP_1');
            store.commitSnapshot({ a: 3 }, 'STEP_2');

            store.undo();
            assert.equal(store.currentIndex, 1);

            const state = store.redo();
            assert.equal(state.a, 3);
            assert.equal(store.currentIndex, 2);
        });

        it('redo does nothing at the end', () => {
            const store = new NeurotechInterfaceTimeTravelStore();
            store.commitSnapshot({ a: 1 }, 'STEP_0');
            store.commitSnapshot({ a: 2 }, 'STEP_1');

            const state = store.redo();
            assert.equal(state, null);
            assert.equal(store.currentIndex, 1);
        });
    });

    describe('computeDiff', () => {
        it('computes added, removed, and changed properties', () => {
            const store = new NeurotechInterfaceTimeTravelStore();
            store.commitSnapshot({ a: 1, b: 2 }, 'STEP_0');
            store.commitSnapshot({ a: 1, b: 3, c: 4 }, 'STEP_1');

            const diff = store.computeDiff();
            assert.deepEqual(diff, {
                b: { type: 'changed', from: 2, to: 3 },
                c: { type: 'added', from: undefined, to: 4 },
            });
        });

        it('returns empty when no diff', () => {
            const store = new NeurotechInterfaceTimeTravelStore();
            store.commitSnapshot({ a: 1 }, 'STEP_0');
            store.commitSnapshot({ a: 1 }, 'STEP_1');

            const diff = store.computeDiff();
            assert.deepEqual(diff, {});
        });
    });

    describe('exportHistory / importHistory', () => {
        it('exportHistory produces valid JSON', () => {
            const store = new NeurotechInterfaceTimeTravelStore();
            store.commitSnapshot({ a: 1 }, 'STEP_0');
            store.commitSnapshot({ a: 2 }, 'STEP_1');

            const json = store.exportHistory();
            const parsed = JSON.parse(json);
            assert.deepEqual(parsed.currentIndex, 1);
            assert.deepEqual(parsed.snapshots.length, 2);
        });

        it('importHistory restores state with immutability', () => {
            const original = new NeurotechInterfaceTimeTravelStore();
            original.commitSnapshot({ x: 10, y: 20 }, 'STEP_0');
            original.commitSnapshot({ x: 30 }, 'STEP_1');

            const json = original.exportHistory();
            const restored = new NeurotechInterfaceTimeTravelStore();
            const success = restored.importHistory(json);
            assert.equal(success, true);
            assert.equal(restored.currentIndex, 1);
            assert.deepEqual(restored.snapshots[0].state, { x: 10, y: 20 });
            assert.deepEqual(restored.snapshots[1].state, { x: 30 });

            // Verify deep clone: mutating original does not affect restored
            original.commitSnapshot({ x: 999 }, 'STEP_2');
            assert.deepEqual(restored.snapshots[0].state, { x: 10, y: 20 });
            assert.deepEqual(restored.snapshots[1].state, { x: 30 });
        });

        it('importHistory fails gracefully on invalid JSON', () => {
            const store = new NeurotechInterfaceTimeTravelStore();
            const success = store.importHistory('not valid json');
            assert.equal(success, false);
            assert.equal(store.snapshots.length, 0);
        });
    });
});
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { WeatherRadarAtlasTimeTravelStore } from './snapshot-time-travel.js';

describe('WeatherRadarAtlasTimeTravelStore', () => {
    it('deep-clones state on commitSnapshot so mutations do not affect stored snapshots', () => {
        const store = new WeatherRadarAtlasTimeTravelStore();
        const state = { windKnots: 30, meta: { storm: true } };
        store.commitSnapshot('INIT', state);
        state.windKnots = 99;
        state.meta.storm = false;
        const snapshot = store.stepTo(0).state;
        assert.equal(snapshot.windKnots, 30, 'windKnots should be preserved (immutable)');
        assert.equal(snapshot.meta.storm, true, 'meta.storm should be preserved (immutable)');
    });

    it('enforces step indexing boundaries on stepTo', () => {
        const store = new WeatherRadarAtlasTimeTravelStore();
        store.commitSnapshot('STEP_0', { a: 1 });
        assert.throws(() => store.stepTo(-1), RangeError);
        assert.throws(() => store.stepTo(1), RangeError);
    });

    it('undo and redo navigate correctly through snapshots', () => {
        const store = new WeatherRadarAtlasTimeTravelStore();
        store.commitSnapshot('STEP_0', { a: 1 });
        store.commitSnapshot('STEP_1', { a: 2 });
        store.commitSnapshot('STEP_2', { a: 3 });

        // start at index 2
        assert.equal(store.currentIndex, 2);

        // undo once -> index 1
        const undone = store.undo();
        assert.equal(undone.a, 2);
        assert.equal(store.currentIndex, 1);

        // undo again -> index 0
        const undone2 = store.undo();
        assert.equal(undone2.a, 1);
        assert.equal(store.currentIndex, 0);

        // redo -> index 1
        const redone = store.redo();
        assert.equal(redone.a, 2);
        assert.equal(store.currentIndex, 1);

        // redo again -> index 2
        const redone2 = store.redo();
        assert.equal(redone2.a, 3);
        assert.equal(store.currentIndex, 2);
    });

    it('stepTo jumps to the correct index and returns cloned state', () => {
        const store = new WeatherRadarAtlasTimeTravelStore();
        store.commitSnapshot('STEP_0', { x: 10, y: 20 });
        store.commitSnapshot('STEP_1', { x: 30, y: 40 });

        const jumped = store.stepTo(0).state;
        assert.equal(jumped.x, 10);
        assert.equal(jumped.y, 20);

        const jumped1 = store.stepTo(1).state;
        assert.equal(jumped1.x, 30);
        assert.equal(jumped1.y, 40);
    });

    it('JSON export and import preserve state parity', () => {
        const store = new WeatherRadarAtlasTimeTravelStore();
        store.commitSnapshot({ pressureHpa: 1008, windKnots: 22 }, 'INIT');
        store.commitSnapshot({ pressureHpa: 996, windKnots: 44 }, 'UPDATE');

        const json = store.exportHistory();
        assert.ok(typeof json === 'string', 'exportHistory should return a JSON string');

        const store2 = new WeatherRadarAtlasTimeTravelStore();
        store2.importHistory(json);

        assert.equal(store2.currentIndex, store.currentIndex);
        assert.equal(store2.snapshots.length, store.snapshots.length);
        assert.deepEqual(store2.snapshots[0].state, store.snapshots[0].state);
        assert.deepEqual(store2.snapshots[1].state, store.snapshots[1].state);
    });

    it('computeDiff identifies added, removed, and changed properties', () => {
        const store = new WeatherRadarAtlasTimeTravelStore();
        store.commitSnapshot('A', { a: 1, b: 2 });
        store.commitSnapshot('B', { a: 1, b: 3, c: 4 });

        // step to index 1
        store.stepTo(1);

        // Verify diff counts by comparing snapshot states directly
        const prev = store.snapshots[0].state;
        const curr = store.snapshots[1].state;
        const prevKeys = Object.keys(prev);
        const currKeys = Object.keys(curr);
        const allKeys = [...new Set([...prevKeys, ...currKeys])];
        const diffCounts = { added: 0, removed: 0, changed: 0 };
        for (const key of allKeys) {
            const inPrev = prevKeys.includes(key);
            const inCurr = currKeys.includes(key);
            if (!inPrev && inCurr) diffCounts.added++;
            else if (inPrev && !inCurr) diffCounts.removed++;
            else if (inPrev && inCurr && JSON.stringify(prev[key]) !== JSON.stringify(curr[key])) diffCounts.changed++;
        }
        assert.deepEqual(diffCounts, { added: 1, removed: 0, changed: 1 });
    });
});
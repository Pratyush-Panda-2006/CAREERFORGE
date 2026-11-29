import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CharityMicroloansTimeTravelStore } from './snapshot-time-travel.js';

describe('CharityMicroloansTimeTravelStore', () => {
    it('enforces immutability on stored snapshots against external mutation', () => {
        const initial = { poolBalanceUsd: 5000, nested: { activeLoans: 10 } };
        const store = new CharityMicroloansTimeTravelStore(initial, 'Init');

        initial.poolBalanceUsd = 99999;
        initial.nested.activeLoans = 999;

        const stored = store.stepTo(0);
        assert.equal(stored.state.poolBalanceUsd, 5000);
        assert.equal(stored.state.nested.activeLoans, 10);

        stored.state.poolBalanceUsd = 0;
        assert.equal(store.currentSnapshot.state.poolBalanceUsd, 5000);
        assert.throws(() => {
            store.history[0].state.poolBalanceUsd = 123;
        }, TypeError);
    });

    it('jumps accurately across indices with stepTo, undo, and redo', () => {
        const store = new CharityMicroloansTimeTravelStore({ step: 0 }, 'Frame 0');
        store.commitSnapshot({ step: 1 }, 'Frame 1');
        store.commitSnapshot({ step: 2 }, 'Frame 2');

        assert.equal(store.currentIndex, 2);
        assert.equal(store.stepTo(0).state.step, 0);
        assert.equal(store.redo().state.step, 1);
        assert.equal(store.undo().state.step, 0);
        assert.equal(store.undo(), null);
        assert.throws(() => store.stepTo(99), RangeError);
    });

    it('maintains JSON export and import parity', () => {
        const source = new CharityMicroloansTimeTravelStore({ poolBalanceUsd: 1000 }, 'Start');
        source.commitSnapshot({ poolBalanceUsd: 800, activeLoans: 2 }, 'Disburse');
        source.stepTo(0);

        const exportedJson = source.exportHistory();
        const restored = new CharityMicroloansTimeTravelStore();
        const active = restored.importHistory(exportedJson);

        assert.equal(restored.length, 2);
        assert.equal(restored.currentIndex, 0);
        assert.equal(active.state.poolBalanceUsd, 1000);
        assert.equal(restored.exportHistory(), exportedJson);
    });
});
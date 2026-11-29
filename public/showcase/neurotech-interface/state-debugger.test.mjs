import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { NeurotechInterfaceStateDebugger } from './state-debugger.js';

describe('NeurotechInterfaceStateDebugger', () => {
    it('deep-clones state on recordSnapshot', () => {
        const dbg = new NeurotechInterfaceStateDebugger();
        const state = { channels: 64, meta: { synced: true } };
        dbg.recordSnapshot('INIT', state);
        state.channels = 128;
        state.meta.synced = false;
        assert.equal(dbg.jumpToStep(0).state.channels, 64);
        assert.equal(dbg.jumpToStep(0).state.meta.synced, true);
    });

    it('enforces step indexing boundaries', () => {
        const dbg = new NeurotechInterfaceStateDebugger();
        dbg.recordSnapshot('STEP_0', { a: 1 });
        assert.throws(() => dbg.jumpToStep(-1), RangeError);
        assert.throws(() => dbg.jumpToStep(1), RangeError);
    });

    it('computes accurate diffs between snapshots', () => {
        const dbg = new NeurotechInterfaceStateDebugger();
        const diff = dbg.computeDiff({ a: 1, b: 2 }, { a: 1, b: 3, c: 4 });
        assert.deepEqual(diff, {
            b: { type: 'changed', from: 2, to: 3 },
            c: { type: 'added', from: undefined, to: 4 },
        });
    });
});
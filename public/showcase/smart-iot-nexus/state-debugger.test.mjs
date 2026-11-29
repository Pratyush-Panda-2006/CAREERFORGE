import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { SmartIotNexusStateDebugger } from './state-debugger.js';

describe('SmartIotNexusStateDebugger', () => {
    it('deep-clones state on recordSnapshot', () => {
        const dbg = new SmartIotNexusStateDebugger();
        const state = { nodesOnline: 14, meta: { meshReady: true } };
        dbg.recordSnapshot('INIT', state);
        state.nodesOnline = 99;
        state.meta.meshReady = false;
        assert.equal(dbg.jumpToStep(0).state.nodesOnline, 14);
        assert.equal(dbg.jumpToStep(0).state.meta.meshReady, true);
    });

    it('enforces step indexing boundaries', () => {
        const dbg = new SmartIotNexusStateDebugger();
        dbg.recordSnapshot('STEP_0', { a: 1 });
        assert.throws(() => dbg.jumpToStep(-1), RangeError);
        assert.throws(() => dbg.jumpToStep(1), RangeError);
    });

    it('computes accurate diffs between snapshots', () => {
        const dbg = new SmartIotNexusStateDebugger();
        const diff = dbg.computeDiff({ a: 1, b: 2 }, { a: 1, b: 3, c: 4 });
        assert.deepEqual(diff, {
            b: { type: 'changed', from: 2, to: 3 },
            c: { type: 'added', from: undefined, to: 4 },
        });
    });
});
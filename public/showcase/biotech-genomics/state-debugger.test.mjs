import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BiotechGenomicsStateDebugger } from './state-debugger.js';

describe('BiotechGenomicsStateDebugger', () => {
    it('deep-clones state on recordSnapshot', () => {
        const dbg = new BiotechGenomicsStateDebugger();
        const state = { reads: 500, meta: { qcPassed: true } };
        dbg.recordSnapshot('INIT', state);
        state.reads = 9999;
        state.meta.qcPassed = false;
        assert.equal(dbg.jumpToStep(0).state.reads, 500);
        assert.equal(dbg.jumpToStep(0).state.meta.qcPassed, true);
    });

    it('enforces step indexing boundaries', () => {
        const dbg = new BiotechGenomicsStateDebugger();
        dbg.recordSnapshot('STEP_0', { a: 1 });
        assert.throws(() => dbg.jumpToStep(-1), RangeError);
        assert.throws(() => dbg.jumpToStep(1), RangeError);
    });

    it('computes accurate diffs between snapshots', () => {
        const dbg = new BiotechGenomicsStateDebugger();
        const diff = dbg.computeDiff({ a: 1, b: 2 }, { a: 1, b: 3, c: 4 });
        assert.deepEqual(diff, {
            b: { type: 'changed', from: 2, to: 3 },
            c: { type: 'added', from: undefined, to: 4 },
        });
    });
});
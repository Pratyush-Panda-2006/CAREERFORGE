import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { LegalSmartContractsStateDebugger } from './state-debugger.js';

describe('LegalSmartContractsStateDebugger', () => {
    it('deep-clones state on recordSnapshot', () => {
        const dbg = new LegalSmartContractsStateDebugger();
        const state = { escrowEth: 4.5, meta: { signed: true } };
        dbg.recordSnapshot('INIT', state);
        state.escrowEth = 0;
        state.meta.signed = false;
        assert.equal(dbg.jumpToStep(0).state.escrowEth, 4.5);
        assert.equal(dbg.jumpToStep(0).state.meta.signed, true);
    });

    it('enforces step indexing boundaries', () => {
        const dbg = new LegalSmartContractsStateDebugger();
        dbg.recordSnapshot('STEP_0', { a: 1 });
        assert.throws(() => dbg.jumpToStep(-1), RangeError);
        assert.throws(() => dbg.jumpToStep(1), RangeError);
    });

    it('computes accurate diffs between snapshots', () => {
        const dbg = new LegalSmartContractsStateDebugger();
        const diff = dbg.computeDiff({ a: 1, b: 2 }, { a: 1, b: 3, c: 4 });
        assert.deepEqual(diff, {
            b: { type: 'changed', from: 2, to: 3 },
            c: { type: 'added', from: undefined, to: 4 },
        });
    });
});
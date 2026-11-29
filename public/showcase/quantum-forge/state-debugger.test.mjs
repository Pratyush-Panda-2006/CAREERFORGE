import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { QuantumForgeStateDebugger } from './state-debugger.js';

describe('QuantumForgeStateDebugger', () => {
    it('deep-clones state on recordSnapshot', () => {
        const dbg = new QuantumForgeStateDebugger();
        const state = { qubits: 4, meta: { cooled: true } };
        dbg.recordSnapshot('INIT', state);
        state.qubits = 99;
        state.meta.cooled = false;
        assert.equal(dbg.jumpToStep(0).state.qubits, 4);
        assert.equal(dbg.jumpToStep(0).state.meta.cooled, true);
    });

    it('enforces step indexing boundaries', () => {
        const dbg = new QuantumForgeStateDebugger();
        dbg.recordSnapshot('STEP_0', { a: 1 });
        assert.throws(() => dbg.jumpToStep(-1), RangeError);
        assert.throws(() => dbg.jumpToStep(1), RangeError);
    });

    it('computes accurate diffs between snapshots', () => {
        const dbg = new QuantumForgeStateDebugger();
        const diff = dbg.computeDiff({ a: 1, b: 2 }, { a: 1, b: 3, c: 4 });
        assert.deepEqual(diff, {
            b: { type: 'changed', from: 2, to: 3 },
            c: { type: 'added', from: undefined, to: 4 },
        });
    });
});
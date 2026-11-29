import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { WeatherRadarAtlasStateDebugger } from './state-debugger.js';

describe('WeatherRadarAtlasStateDebugger', () => {
    it('deep-clones state on recordSnapshot', () => {
        const dbg = new WeatherRadarAtlasStateDebugger();
        const state = { windKnots: 30, meta: { storm: true } };
        dbg.recordSnapshot('INIT', state);
        state.windKnots = 99;
        state.meta.storm = false;
        assert.equal(dbg.jumpToStep(0).state.windKnots, 30);
        assert.equal(dbg.jumpToStep(0).state.meta.storm, true);
    });

    it('enforces step indexing boundaries', () => {
        const dbg = new WeatherRadarAtlasStateDebugger();
        dbg.recordSnapshot('STEP_0', { a: 1 });
        assert.throws(() => dbg.jumpToStep(-1), RangeError);
        assert.throws(() => dbg.jumpToStep(1), RangeError);
    });

    it('computes accurate diffs between snapshots', () => {
        const dbg = new WeatherRadarAtlasStateDebugger();
        const diff = dbg.computeDiff({ a: 1, b: 2 }, { a: 1, b: 3, c: 4 });
        assert.deepEqual(diff, {
            b: { type: 'changed', from: 2, to: 3 },
            c: { type: 'added', from: undefined, to: 4 },
        });
    });
});
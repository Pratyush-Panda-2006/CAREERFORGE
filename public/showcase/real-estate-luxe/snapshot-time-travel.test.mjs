import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { RealEstateLuxeTimeTravelStore } from './snapshot-time-travel.js';

describe('RealEstateLuxeTimeTravelStore (#4085)', () => {
  it('enforces deep immutability on stored snapshots and rejects undefined state', () => {
    const store = new RealEstateLuxeTimeTravelStore();
    const sourceState = {
      estateId: 'villa-aurelia-90210',
      priceRangeUsd: { min: 5000000, max: 18000000 },
      amenities: ['infinity-pool', 'helipad']
    };

    const committed = store.commitSnapshot(sourceState, 'Initial Estate View');

    // Mutate original source object after commit
    sourceState.priceRangeUsd.max = 99999999;
    sourceState.amenities.push('private-pier');

    // Mutate returned snapshot from commitSnapshot
    committed.state.amenities.push('wine-vault');

    // Mutate snapshot returned by getCurrentSnapshot & getHistory
    const current = store.getCurrentSnapshot();
    current.state.priceRangeUsd.min = 1;
    const history = store.getHistory();
    history[0].state.estateId = 'tampered';

    const verified = store.getCurrentSnapshot();
    assert.equal(verified.state.estateId, 'villa-aurelia-90210');
    assert.deepEqual(verified.state.priceRangeUsd, { min: 5000000, max: 18000000 });
    assert.deepEqual(verified.state.amenities, ['infinity-pool', 'helipad']);

    // Stored internal snapshot must be deeply frozen
    assert.equal(Object.isFrozen(store.history[0]), true);
    assert.equal(Object.isFrozen(store.history[0].state), true);
    assert.equal(Object.isFrozen(store.history[0].state.amenities), true);
    assert.throws(() => {
      store.history[0].state.estateId = 'mutated-directly';
    }, TypeError);

    assert.throws(() => {
      store.commitSnapshot(undefined, 'Invalid');
    }, TypeError);
  });

  it('supports accurate index jumping with stepTo, undo, redo, and branch truncation', () => {
    const store = new RealEstateLuxeTimeTravelStore();
    assert.equal(store.stepTo(0), null);
    assert.equal(store.undo(), null);
    assert.equal(store.redo(), null);

    store.commitSnapshot({ stage: 'BROWSING', market: 'Beverly Hills' }, 'Frame 0');
    store.commitSnapshot({ stage: 'SHORTLISTED', market: 'Malibu' }, 'Frame 1');
    store.commitSnapshot({ stage: 'ESCROW_LOCKED', market: 'Malibu' }, 'Frame 2');

    assert.equal(store.history.length, 3);
    assert.equal(store.currentIndex, 2);

    // Undo backward
    const back1 = store.undo();
    assert.equal(store.currentIndex, 1);
    assert.equal(back1.state.stage, 'SHORTLISTED');

    const back0 = store.undo();
    assert.equal(store.currentIndex, 0);
    assert.equal(back0.state.stage, 'BROWSING');

    // Clamp at lower bound
    const clampedLow = store.undo();
    assert.equal(store.currentIndex, 0);
    assert.equal(clampedLow.state.stage, 'BROWSING');

    // Redo forward
    const fwd1 = store.redo();
    assert.equal(store.currentIndex, 1);
    assert.equal(fwd1.state.stage, 'SHORTLISTED');

    // Direct jump and out-of-bounds clamping
    const jumped = store.stepTo(2);
    assert.equal(store.currentIndex, 2);
    assert.equal(jumped.state.stage, 'ESCROW_LOCKED');

    store.stepTo(999);
    assert.equal(store.currentIndex, 2);
    store.stepTo(-42);
    assert.equal(store.currentIndex, 0);

    // Committing from past truncates forward branch and stale breakpoints
    store.setBreakpoint(2);
    store.stepTo(1);
    store.commitSnapshot({ stage: 'COUNTER_OFFER', market: 'Bel Air' }, 'Branched Frame');

    assert.equal(store.history.length, 3);
    assert.equal(store.currentIndex, 2);
    assert.equal(store.getCurrentSnapshot().state.stage, 'COUNTER_OFFER');
    assert.equal(store.hasBreakpoint(2), false);
  });

  it('maintains JSON export and import parity including cursor index and breakpoints', () => {
    const sourceStore = new RealEstateLuxeTimeTravelStore(
      { market: 'Beverly Hills', offerUsd: 12000000 },
      { initialLabel: 'Genesis Offer' }
    );
    sourceStore.commitSnapshot({ market: 'Beverly Hills', offerUsd: 14500000 }, 'Revised Offer');
    sourceStore.commitSnapshot({ market: 'Malibu', offerUsd: 18000000, escrow: true }, 'Escrow');
    sourceStore.setBreakpoint(1);
    sourceStore.stepTo(1);

    const exportedJson = sourceStore.exportHistory();
    assert.equal(typeof exportedJson, 'string');

    const restoredStore = new RealEstateLuxeTimeTravelStore();
    const imported = restoredStore.importHistory(exportedJson);

    assert.equal(imported, true);
    assert.equal(restoredStore.history.length, 3);
    assert.equal(restoredStore.currentIndex, 1);
    assert.deepEqual(restoredStore.getBreakpoints(), [1]);
    assert.equal(restoredStore.getCurrentSnapshot().label, 'Revised Offer');
    assert.deepEqual(restoredStore.getCurrentSnapshot().state, {
      market: 'Beverly Hills',
      offerUsd: 14500000
    });
    assert.equal(restoredStore.exportHistory() !== '', true);

    // Rejects invalid JSON payloads without corrupting existing store
    assert.equal(restoredStore.importHistory('{invalid-json'), false);
    assert.equal(restoredStore.importHistory(JSON.stringify({ history: 'not-an-array' })), false);
    assert.equal(restoredStore.history.length, 3);
  });

  it('computes granular added, removed, and modified property diffs', () => {
    const store = new RealEstateLuxeTimeTravelStore();
    const prev = {
      market: 'Beverly Hills',
      filters: { minBeds: 4, waterfront: false },
      priorityHold: true
    };
    const next = {
      market: 'Malibu',
      filters: { minBeds: 5, waterfront: false },
      escrowDepositUsd: 1250000
    };

    const diffs = store.computeDiff(prev, next);
    assert.equal(diffs.length, 4);

    const marketDiff = diffs.find((d) => d.key === 'market');
    assert.deepEqual(marketDiff, {
      key: 'market',
      type: 'modified',
      oldValue: 'Beverly Hills',
      newValue: 'Malibu'
    });

    const bedsDiff = diffs.find((d) => d.key === 'filters.minBeds');
    assert.deepEqual(bedsDiff, {
      key: 'filters.minBeds',
      type: 'modified',
      oldValue: 4,
      newValue: 5
    });

    const addedDiff = diffs.find((d) => d.key === 'escrowDepositUsd');
    assert.deepEqual(addedDiff, {
      key: 'escrowDepositUsd',
      type: 'added',
      oldValue: undefined,
      newValue: 1250000
    });

    const removedDiff = diffs.find((d) => d.key === 'priorityHold');
    assert.deepEqual(removedDiff, {
      key: 'priorityHold',
      type: 'removed',
      oldValue: true,
      newValue: undefined
    });
  });

  it('supports bidirectional replay playback and pauses at configured breakpoints', async () => {
    const store = new RealEstateLuxeTimeTravelStore({ step: 0 });
    store.commitSnapshot({ step: 1 }, 'Step 1');
    store.commitSnapshot({ step: 2 }, 'Step 2');
    store.commitSnapshot({ step: 3 }, 'Step 3');

    store.setBreakpoint(2);
    store.stepTo(0);

    await new Promise((resolve) => {
      store.startReplay({
        direction: 1,
        intervalMs: 80,
        onBreakpoint: () => resolve()
      });
    });

    assert.equal(store.isPlaying, false);
    assert.equal(store.currentIndex, 2);

    // Reverse playback back toward index 0, pausing on breakpoint 1
    store.removeBreakpoint(2);
    store.setBreakpoint(1);
    store.stepTo(3);

    await new Promise((resolve) => {
      store.startReplay({
        direction: -1,
        intervalMs: 80,
        onBreakpoint: () => resolve()
      });
    });

    assert.equal(store.isPlaying, false);
    assert.equal(store.currentIndex, 1);
  });
});

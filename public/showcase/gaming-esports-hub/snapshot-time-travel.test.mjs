import test from 'node:test';
import assert from 'node:assert/strict';
import { GamingEsportsHubTimeTravelStore } from './snapshot-time-travel.js';

test('GamingEsportsHubTimeTravelStore - enforces deep immutability of stored snapshots', () => {
  const store = new GamingEsportsHubTimeTravelStore();
  const sourceState = {
    matchPhase: 'LIVE',
    score: { blue: 5, red: 3 },
    roster: ['Viper', 'Jett']
  };

  const committed = store.commitSnapshot(sourceState, 'Round 8');

  // Mutating original input object after commit must not alter stored history
  sourceState.matchPhase = 'TAMPERED';
  sourceState.score.blue = 99;
  sourceState.roster.push('Unauthorized');

  // Mutating returned commit value must not alter stored history
  committed.state.score.red = 77;
  committed.state.roster.pop();

  const current = store.getCurrentSnapshot();
  assert.equal(current.state.matchPhase, 'LIVE');
  assert.deepEqual(current.state.score, { blue: 5, red: 3 });
  assert.deepEqual(current.state.roster, ['Viper', 'Jett']);

  // Mutating snapshot read from getCurrentSnapshot must not alter stored history
  current.state.matchPhase = 'CORRUPTED';
  current.state.roster.push('Ghost');

  const reread = store.getCurrentSnapshot();
  assert.equal(reread.state.matchPhase, 'LIVE');
  assert.deepEqual(reread.state.roster, ['Viper', 'Jett']);

  // Internal history record must also resist direct property mutation
  assert.throws(() => {
    store.history[0].state.matchPhase = 'MUTATED';
  }, TypeError);
});

test('GamingEsportsHubTimeTravelStore - supports bidirectional undo, redo, stepTo clamping, and branch truncation', () => {
  const store = new GamingEsportsHubTimeTravelStore({ round: 0 });
  assert.equal(store.history.length, 1);
  assert.equal(store.currentIndex, 0);

  store.commitSnapshot({ round: 1 }, 'Round 1');
  store.commitSnapshot({ round: 2 }, 'Round 2');
  store.commitSnapshot({ round: 3 }, 'Round 3');

  assert.equal(store.history.length, 4);
  assert.equal(store.currentIndex, 3);

  // Bidirectional undo / redo
  const backOne = store.undo();
  assert.equal(store.currentIndex, 2);
  assert.equal(backOne.state.round, 2);

  const backTwo = store.undo();
  assert.equal(store.currentIndex, 1);
  assert.equal(backTwo.state.round, 1);

  const fwdOne = store.redo();
  assert.equal(store.currentIndex, 2);
  assert.equal(fwdOne.state.round, 2);

  // Direct jump and out-of-bounds clamping
  store.stepTo(0);
  assert.equal(store.currentIndex, 0);
  assert.equal(store.undo().state.round, 0);
  assert.equal(store.currentIndex, 0);

  store.stepTo(999);
  assert.equal(store.currentIndex, 3);
  assert.equal(store.redo().state.round, 3);
  assert.equal(store.currentIndex, 3);

  store.stepTo(-5);
  assert.equal(store.currentIndex, 0);

  // Committing from a historical frame truncates future timeline branch
  store.stepTo(1);
  store.commitSnapshot({ round: 99 }, 'Alternate Timeline');
  assert.equal(store.history.length, 3);
  assert.equal(store.currentIndex, 2);
  assert.equal(store.getCurrentSnapshot().label, 'Alternate Timeline');
  assert.equal(store.getCurrentSnapshot().state.round, 99);
});

test('GamingEsportsHubTimeTravelStore - preserves JSON export and import parity', () => {
  const store1 = new GamingEsportsHubTimeTravelStore({ map: 'Ascent', scoreBlue: 0 });
  store1.commitSnapshot({ map: 'Ascent', scoreBlue: 4 }, 'Halftime');
  store1.commitSnapshot({ map: 'Ascent', scoreBlue: 13 }, 'Victory');
  store1.toggleBreakpoint(1);
  store1.stepTo(1);

  const exported = store1.exportHistory();
  assert.equal(typeof exported, 'string');

  const store2 = new GamingEsportsHubTimeTravelStore();
  const imported = store2.importHistory(exported);

  assert.equal(imported, true);
  assert.equal(store2.history.length, 3);
  assert.equal(store2.currentIndex, 1);
  assert.equal(store2.hasBreakpoint(1), true);

  const active = store2.getCurrentSnapshot();
  assert.equal(active.label, 'Halftime');
  assert.deepEqual(active.state, { map: 'Ascent', scoreBlue: 4 });

  // Invalid import payloads must fail cleanly without throwing
  assert.equal(store2.importHistory('{not valid json'), false);
  assert.equal(store2.importHistory('{"history":"invalid"}'), false);
  assert.equal(store2.history.length, 3);
});

test('GamingEsportsHubTimeTravelStore - computes accurate property diffs and handles breakpoints during replay', async () => {
  const store = new GamingEsportsHubTimeTravelStore({ a: 1, b: { x: 10, y: 20 }, legacy: true });
  store.commitSnapshot({ a: 2, b: { y: 20, x: 10 }, addedProp: 'nitro' }, 'Updated Frame');

  const diffs = store.getDiffAgainstPrevious();
  assert.equal(diffs.length, 3);

  assert.deepEqual(
    diffs.find((d) => d.key === 'a'),
    { key: 'a', type: 'modified', oldVal: 1, newVal: 2 }
  );
  assert.deepEqual(
    diffs.find((d) => d.key === 'legacy'),
    { key: 'legacy', type: 'removed', oldVal: true, newVal: undefined }
  );
  assert.deepEqual(
    diffs.find((d) => d.key === 'addedProp'),
    { key: 'addedProp', type: 'added', oldVal: undefined, newVal: 'nitro' }
  );

  // Verify breakpoint pauses reverse replay automatically
  store.commitSnapshot({ a: 3, addedProp: 'overtime' }, 'Final Frame');
  store.toggleBreakpoint(1);

  let hitIndex = null;
  store.subscribe((event, payload) => {
    if (event === 'breakpoint_hit') {
      hitIndex = payload.index;
    }
  });

  await new Promise((resolve) => {
    store.startReplay(25, (_snap, meta) => {
      if (meta.breakpointHit || meta.completed) {
        resolve();
      }
    }, -1);
  });

  assert.equal(hitIndex, 1);
  assert.equal(store.currentIndex, 1);
  assert.equal(store.isPlaying, false);
});

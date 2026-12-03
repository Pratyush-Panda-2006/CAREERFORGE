import test from 'node:test';
import assert from 'node:assert/strict';
import { AgencyStudioTimeTravelStore } from './snapshot-time-travel.js';

test('AgencyStudioTimeTravelStore - guarantees deep immutability of stored snapshots', () => {
  const store = new AgencyStudioTimeTravelStore();
  const sourceState = {
    projectId: 'AETHERIA-Q4',
    budgetAllocatedUsd: 45000,
    deliverables: ['Wireframes', 'Design Tokens'],
    meta: { sprint: 2, lead: 'Maya' }
  };

  const committed = store.commitSnapshot(sourceState, 'Sprint 2 Kickoff');

  // Mutate original source object, committed return value, and history getter output
  sourceState.budgetAllocatedUsd = 999999;
  sourceState.deliverables.push('TAMPERED');
  sourceState.meta.sprint = 99;
  committed.state.budgetAllocatedUsd = -100;
  store.history[0].state.meta.lead = 'Intruder';

  const snap = store.getCurrentSnapshot();
  assert.equal(snap.state.budgetAllocatedUsd, 45000);
  assert.deepEqual(snap.state.deliverables, ['Wireframes', 'Design Tokens']);
  assert.equal(snap.state.meta.sprint, 2);
  assert.equal(snap.state.meta.lead, 'Maya');

  // Mutating object returned from getCurrentSnapshot() must not alter store history
  snap.state.budgetAllocatedUsd = 123;
  snap.state.deliverables.push('EXTRA');
  const reRead = store.getCurrentSnapshot();
  assert.equal(reRead.state.budgetAllocatedUsd, 45000);
  assert.deepEqual(reRead.state.deliverables, ['Wireframes', 'Design Tokens']);
});

test('AgencyStudioTimeTravelStore - rejects undefined and non-serializable states', () => {
  const store = new AgencyStudioTimeTravelStore();

  assert.throws(() => store.commitSnapshot(undefined, 'Invalid'), TypeError);
  assert.throws(() => store.commitSnapshot({ fn: () => {} }, 'Fn'), TypeError);

  const cyclic = { name: 'cycle' };
  cyclic.self = cyclic;
  assert.throws(() => store.commitSnapshot(cyclic, 'Cyclic'), TypeError);
});

test('AgencyStudioTimeTravelStore - stepTo, undo, redo, clamping, and branch truncation', () => {
  const store = new AgencyStudioTimeTravelStore();

  store.commitSnapshot({ phase: 'DISCOVERY', deliverablesDone: 1 }, 'Frame 0');
  store.commitSnapshot({ phase: 'WIREFRAMES', deliverablesDone: 2 }, 'Frame 1');
  store.commitSnapshot({ phase: 'VISUAL_SYSTEM', deliverablesDone: 4 }, 'Frame 2');

  assert.equal(store.history.length, 3);
  assert.equal(store.currentIndex, 2);
  assert.equal(store.getCurrentSnapshot().state.deliverablesDone, 4);

  // Bidirectional undo / redo
  const prev = store.undo();
  assert.equal(store.currentIndex, 1);
  assert.equal(prev.state.phase, 'WIREFRAMES');

  const earliest = store.undo();
  assert.equal(store.currentIndex, 0);
  assert.equal(earliest.state.phase, 'DISCOVERY');

  // Clamp at index 0
  store.undo();
  assert.equal(store.currentIndex, 0);

  const next = store.redo();
  assert.equal(store.currentIndex, 1);
  assert.equal(next.state.phase, 'WIREFRAMES');

  // Direct jump and out-of-bounds clamping
  store.stepTo(2);
  assert.equal(store.currentIndex, 2);
  assert.equal(store.getCurrentSnapshot().state.phase, 'VISUAL_SYSTEM');

  store.stepTo(999);
  assert.equal(store.currentIndex, 2);

  store.stepTo(-5);
  assert.equal(store.currentIndex, 0);

  // Redo clamp at end
  store.stepTo(2);
  store.redo();
  assert.equal(store.currentIndex, 2);

  // Committing from a past frame truncates future frames and out-of-range breakpoints
  store.toggleBreakpoint(2);
  store.stepTo(0);
  store.commitSnapshot({ phase: 'PROTOTYPE_QA', deliverablesDone: 3 }, 'Branched Revision');
  assert.equal(store.history.length, 2);
  assert.equal(store.currentIndex, 1);
  assert.equal(store.getCurrentSnapshot().state.phase, 'PROTOTYPE_QA');
  assert.equal(store.hasBreakpoint(2), false);
});

test('AgencyStudioTimeTravelStore - JSON exportHistory and importHistory parity', () => {
  const store1 = new AgencyStudioTimeTravelStore();
  store1.commitSnapshot({ phase: 'DISCOVERY', budgetAllocatedUsd: 35000 }, 'Kickoff');
  store1.commitSnapshot({ phase: 'WIREFRAMES', budgetAllocatedUsd: 42000 }, 'Wireframes');
  store1.commitSnapshot({ phase: 'PRODUCTION_DEPLOY', budgetAllocatedUsd: 62000 }, 'Launch');
  store1.toggleBreakpoint(1);
  store1.addWatchBreakpoint('budgetAllocatedUsd', '>', 50000);
  store1.stepTo(1);

  const jsonPayload = store1.exportHistory();
  assert.equal(typeof jsonPayload, 'string');
  const parsed = JSON.parse(jsonPayload);
  assert.equal(parsed.module, 'agency-studio');
  assert.equal(parsed.version, 1);

  const store2 = new AgencyStudioTimeTravelStore();
  const ok = store2.importHistory(jsonPayload);
  assert.equal(ok, true);
  assert.equal(store2.history.length, 3);
  assert.equal(store2.currentIndex, 1);
  assert.equal(store2.hasBreakpoint(1), true);
  assert.equal(store2.watchBreakpoints.length, 1);

  const restoredSnap = store2.getCurrentSnapshot();
  assert.equal(restoredSnap.label, 'Wireframes');
  assert.equal(restoredSnap.state.phase, 'WIREFRAMES');
  assert.equal(restoredSnap.state.budgetAllocatedUsd, 42000);

  // Reject malformed import payloads cleanly
  assert.equal(store2.importHistory('{not-json'), false);
  assert.equal(store2.importHistory(JSON.stringify({ wrong: [] })), false);
  assert.equal(store2.importHistory(null), false);
});

test('AgencyStudioTimeTravelStore - computes diffs and evaluates watchpoints', () => {
  const store = new AgencyStudioTimeTravelStore();
  store.commitSnapshot(
    { budgetAllocatedUsd: 35000, phase: 'DISCOVERY', legacyScopeFlag: true, tags: ['v1'] },
    'Init'
  );
  store.commitSnapshot(
    { budgetAllocatedUsd: 50000, phase: 'DISCOVERY', designTokensReady: true, tags: ['v1', 'tokens'] },
    'Scope Update'
  );

  const diffs = store.getDiffAgainstPrevious();
  assert.equal(diffs.length, 4);

  const modifiedBudget = diffs.find((d) => d.key === 'budgetAllocatedUsd');
  assert.equal(modifiedBudget.type, 'modified');
  assert.equal(modifiedBudget.oldVal, 35000);
  assert.equal(modifiedBudget.newVal, 50000);

  const modifiedTags = diffs.find((d) => d.key === 'tags');
  assert.equal(modifiedTags.type, 'modified');
  assert.deepEqual(modifiedTags.oldVal, ['v1']);
  assert.deepEqual(modifiedTags.newVal, ['v1', 'tokens']);

  const removed = diffs.find((d) => d.key === 'legacyScopeFlag');
  assert.equal(removed.type, 'removed');
  assert.equal(removed.oldVal, true);

  const added = diffs.find((d) => d.key === 'designTokensReady');
  assert.equal(added.type, 'added');
  assert.equal(added.newVal, true);

  const bp = store.addWatchBreakpoint('budgetAllocatedUsd', '>=', 50000);
  const hit = store.evaluateBreakpoints(1);
  assert.equal(hit.kind, 'watch');
  assert.equal(hit.key, 'budgetAllocatedUsd');

  assert.equal(store.removeWatchBreakpoint(bp.id), true);
  assert.equal(store.evaluateBreakpoints(1), null);
});

test('AgencyStudioTimeTravelStore - bidirectional playback pauses on breakpoint', async () => {
  const store = new AgencyStudioTimeTravelStore();
  const events = [];
  const unsubscribe = store.subscribe((evt) => events.push(evt));

  store.commitSnapshot({ step: 0, phase: 'DISCOVERY' }, 'F0');
  store.commitSnapshot({ step: 1, phase: 'WIREFRAMES' }, 'F1');
  store.commitSnapshot({ step: 2, phase: 'VISUAL_SYSTEM' }, 'F2');
  store.commitSnapshot({ step: 3, phase: 'PRODUCTION_DEPLOY' }, 'F3');

  // Backward playback from end should pause at frame 1 breakpoint
  store.toggleBreakpoint(1);
  await new Promise((resolve) => {
    store.startReplay(15, (_snap, hitBp) => {
      if (hitBp || !store.isPlaying) {
        resolve();
      }
    }, 'backward');
  });

  assert.equal(store.isPlaying, false);
  assert.equal(store.currentIndex, 1);
  assert.equal(store.lastHitBreakpoint.kind, 'frame');
  assert.equal(store.lastHitBreakpoint.index, 1);
  assert.ok(events.includes('breakpoint_hit'));

  // Clear frame breakpoint, add watchpoint, and test forward playback pause
  store.toggleBreakpoint(1);
  store.addWatchBreakpoint('phase', '===', 'VISUAL_SYSTEM');
  store.stepTo(0);

  await new Promise((resolve) => {
    store.startReplay(15, (_snap, hitBp) => {
      if (hitBp || !store.isPlaying) {
        resolve();
      }
    }, 'forward');
  });

  assert.equal(store.isPlaying, false);
  assert.equal(store.currentIndex, 2);
  assert.equal(store.lastHitBreakpoint.kind, 'watch');
  assert.equal(store.lastHitBreakpoint.key, 'phase');

  unsubscribe();
});

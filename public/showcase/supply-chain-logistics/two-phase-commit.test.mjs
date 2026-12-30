import test from 'node:test';
import assert from 'node:assert/strict';
import { SupplyChainLogisticsTwoPhaseCoordinator } from './two-phase-commit.js';

test('unanimous commit transitions coordinator and all participants to COMMITTED', () => {
  const coord = new SupplyChainLogisticsTwoPhaseCoordinator(['warehouse', 'customs', 'carrier']);
  const begin = coord.beginTransaction('tx-100', ['reserve:sku-1', 'clear:eu']);
  assert.equal(begin.txId, 'tx-100');
  assert.equal(begin.state, 'INIT');

  const prepare = coord.runPreparePhase();
  assert.equal(prepare.allReady, true);
  assert.equal(prepare.state, 'PREPARED');
  assert.deepEqual(prepare.votes, {
    warehouse: 'VOTE_COMMIT',
    customs: 'VOTE_COMMIT',
    carrier: 'VOTE_COMMIT',
  });

  const decision = coord.runCommitOrAbort();
  assert.equal(decision.decision, 'COMMIT');
  assert.equal(decision.state, 'COMMITTED');
  assert.equal(coord.state, 'COMMITTED');
  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, 'COMMITTED');
  }

  assert.deepEqual(
    coord.wal.map((entry) => entry.type),
    ['BEGIN', 'PREPARE_REQUEST', 'PREPARE_OK', 'COMMIT', 'COMMIT_END'],
  );
  assert.deepEqual(
    coord.wal.map((entry) => entry.seq),
    [1, 2, 3, 4, 5],
  );
});

test('single-participant abort forces atomic ABORT across all shards', () => {
  const coord = new SupplyChainLogisticsTwoPhaseCoordinator(['warehouse', 'customs', 'carrier']);
  coord.setParticipantVote('customs', 'ABORT');
  coord.beginTransaction('tx-101', ['reserve:container-7']);

  const prepare = coord.runPreparePhase();
  assert.equal(prepare.allReady, false);
  assert.equal(prepare.state, 'ABORT_PENDING');
  assert.equal(prepare.votes.warehouse, 'VOTE_COMMIT');
  assert.equal(prepare.votes.customs, 'VOTE_ABORT');
  assert.equal(prepare.votes.carrier, 'VOTE_COMMIT');

  const decision = coord.runCommitOrAbort();
  assert.equal(decision.decision, 'ABORT');
  assert.equal(coord.state, 'ABORTED');
  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, 'ABORTED');
  }
});

test('timeout participant aborts safely with TIMEOUT vote recorded', () => {
  const coord = new SupplyChainLogisticsTwoPhaseCoordinator(['warehouse', 'carrier']);
  coord.setParticipantVote('carrier', 'TIMEOUT');
  coord.beginTransaction('tx-102', ['assign:vessel-9']);

  const prepare = coord.runPreparePhase();
  assert.equal(prepare.allReady, false);
  assert.equal(prepare.state, 'ABORT_PENDING');
  assert.equal(prepare.votes.carrier, 'TIMEOUT');
  assert.equal(coord.participants.get('carrier').state, 'TIMEOUT');

  const decision = coord.runCommitOrAbort();
  assert.equal(decision.decision, 'ABORT');
  assert.equal(coord.state, 'ABORTED');
  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, 'ABORTED');
  }
});

test('WAL crash recovery deterministically applies presumed-abort before COMMIT and redo after COMMIT', () => {
  const coord = new SupplyChainLogisticsTwoPhaseCoordinator(['warehouse', 'customs']);

  // Crash while in-doubt (PREPARED, before COMMIT record is flushed to WAL)
  coord.beginTransaction('tx-200', ['reserve:pallet-1']);
  coord.runPreparePhase();
  coord.simulateCrash();
  assert.equal(coord.crashed, true);

  assert.throws(() => coord.beginTransaction('tx-201', ['noop']), /crashed/i);
  assert.throws(() => coord.runPreparePhase(), /crashed/i);
  assert.throws(() => coord.runCommitOrAbort(), /crashed/i);

  const recAbort = coord.recoverFromWal();
  assert.equal(recAbort.txId, 'tx-200');
  assert.equal(recAbort.recoveredState, 'ABORTED');
  assert.equal(recAbort.action, 'PRESUMED_ABORT_IN_DOUBT');
  assert.equal(coord.crashed, false);
  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, 'ABORTED');
  }

  // Repeated recovery remains deterministic
  const recAbortAgain = coord.recoverFromWal();
  assert.equal(recAbortAgain.recoveredState, 'ABORTED');

  // Crash after COMMIT decision is flushed -> redo COMMIT across fresh coordinator instance
  coord.beginTransaction('tx-201', ['dispatch:cargo-2']);
  coord.runPreparePhase();
  coord.runCommitOrAbort();
  const commitIdx = coord.wal.findIndex((e) => e.txId === 'tx-201' && e.type === 'COMMIT');
  const truncatedWal = coord.wal.slice(0, commitIdx + 1).map((e) => ({ ...e }));

  const restarted = new SupplyChainLogisticsTwoPhaseCoordinator(['warehouse', 'customs']);
  restarted.wal = truncatedWal;
  const recCommit = restarted.recoverFromWal();
  assert.equal(recCommit.txId, 'tx-201');
  assert.equal(recCommit.recoveredState, 'COMMITTED');
  assert.equal(recCommit.action, 'REDO_COMMIT');
  assert.equal(restarted.state, 'COMMITTED');
  assert.deepEqual(restarted.ops, ['dispatch:cargo-2']);
  for (const shard of restarted.participants.values()) {
    assert.equal(shard.state, 'COMMITTED');
  }
});

test('recovery isolates transactions and handles empty WAL safely', () => {
  const emptyCoord = new SupplyChainLogisticsTwoPhaseCoordinator(['s1', 's2']);
  assert.deepEqual(emptyCoord.recoverFromWal(), {
    recoveredState: 'INIT',
    txId: null,
    action: 'NO_ACTIVE_TX',
    replayedEntries: 0,
  });

  // Earlier committed tx-a must not cause later crashed tx-b to commit
  emptyCoord.beginTransaction('tx-a', ['op-a']);
  emptyCoord.runPreparePhase();
  emptyCoord.runCommitOrAbort();

  emptyCoord.beginTransaction('tx-b', ['op-b']);
  emptyCoord.runPreparePhase();
  emptyCoord.simulateCrash();

  const rec = emptyCoord.recoverFromWal();
  assert.equal(rec.txId, 'tx-b');
  assert.equal(rec.recoveredState, 'ABORTED');

  // Reusing an existing txId after commit scopes recovery to the latest BEGIN
  emptyCoord.beginTransaction('tx-a', ['op-a-retry']);
  emptyCoord.runPreparePhase();
  emptyCoord.simulateCrash();
  const recReused = emptyCoord.recoverFromWal();
  assert.equal(recReused.txId, 'tx-a');
  assert.equal(recReused.recoveredState, 'ABORTED');
  assert.deepEqual(emptyCoord.ops, ['op-a-retry']);
});

test('input validation and lifecycle transition guards prevent invalid states', () => {
  assert.throws(() => new SupplyChainLogisticsTwoPhaseCoordinator([]), /non-empty/i);
  assert.throws(() => new SupplyChainLogisticsTwoPhaseCoordinator(['s1', 's1']), /duplicate/i);

  const coord = new SupplyChainLogisticsTwoPhaseCoordinator(['s1', 's2']);
  assert.throws(() => coord.setParticipantVote('unknown', 'READY'), /unknown/i);
  assert.throws(() => coord.setParticipantVote('s1', 'MAYBE'), /invalid/i);
  assert.throws(() => coord.beginTransaction('   ', ['op']), /non-empty/i);
  assert.throws(() => coord.runPreparePhase(), /no active transaction/i);
  assert.throws(() => coord.runCommitOrAbort(), /no active transaction/i);

  coord.beginTransaction('tx-guard', 'single-op');
  coord.runPreparePhase();
  assert.throws(() => coord.runPreparePhase(), /cannot run prepare/i);
  coord.runCommitOrAbort();
  assert.throws(() => coord.runCommitOrAbort(), /already finalized/i);

  coord.reset();
  const snap = coord.getSnapshot();
  assert.equal(snap.state, 'INIT');
  assert.equal(snap.txId, null);
  assert.equal(snap.walLength, 0);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { NonprofitImpactTwoPhaseCoordinator } from './two-phase-commit.js';

test('unanimous commit transitions coordinator and all shards to COMMITTED with WAL-first ordering', () => {
  const coordinator = new NonprofitImpactTwoPhaseCoordinator([
    'grant-ledger',
    'reforestation-registry',
    'donor-escrow',
  ]);
  const began = coordinator.beginTransaction('impact-tx-1', [
    'pledge:500-trees',
    'verify:satellite-audit',
  ]);
  assert.equal(began.txId, 'impact-tx-1');
  assert.equal(began.state, 'INIT');
  assert.deepEqual(began.ops, ['pledge:500-trees', 'verify:satellite-audit']);

  const prepared = coordinator.runPreparePhase();
  assert.equal(prepared.allReady, true);
  assert.equal(prepared.state, 'PREPARED');
  assert.deepEqual(prepared.votes, {
    'grant-ledger': 'VOTE_COMMIT',
    'reforestation-registry': 'VOTE_COMMIT',
    'donor-escrow': 'VOTE_COMMIT',
  });

  const finalized = coordinator.runCommitOrAbort();
  assert.equal(finalized.decision, 'COMMIT');
  assert.equal(finalized.state, 'COMMITTED');
  assert.equal(coordinator.state, 'COMMITTED');
  assert.equal(coordinator.decision, 'COMMIT');

  for (const shard of coordinator.participants.values()) {
    assert.equal(shard.state, 'COMMITTED');
  }

  assert.deepEqual(
    coordinator.wal.map((entry) => entry.type),
    ['BEGIN', 'PREPARE_OK', 'COMMIT', 'COMMIT_END']
  );
  assert.deepEqual(
    coordinator.wal.map((entry) => entry.seq),
    [1, 2, 3, 4]
  );
});

test('single-participant abort enforces atomic ABORT across all shards including prepared ones', () => {
  const coordinator = new NonprofitImpactTwoPhaseCoordinator([
    'grant-ledger',
    'reforestation-registry',
    'donor-escrow',
  ]);
  coordinator.setParticipantVote('reforestation-registry', 'ABORT');
  coordinator.beginTransaction('impact-tx-2', ['disburse:amazon-parcel-14']);

  const prepared = coordinator.runPreparePhase();
  assert.equal(prepared.allReady, false);
  assert.equal(prepared.state, 'ABORT_PENDING');
  assert.equal(coordinator.participants.get('grant-ledger').state, 'PREPARED');
  assert.equal(coordinator.participants.get('reforestation-registry').state, 'ABORTED');
  assert.equal(coordinator.participants.get('donor-escrow').state, 'PREPARED');

  const finalized = coordinator.runCommitOrAbort();
  assert.equal(finalized.decision, 'ABORT');
  assert.equal(finalized.state, 'ABORTED');
  assert.equal(coordinator.state, 'ABORTED');
  assert.equal(coordinator.decision, 'ABORT');

  for (const shard of coordinator.participants.values()) {
    assert.equal(shard.state, 'ABORTED');
  }

  assert.deepEqual(
    coordinator.wal.map((entry) => entry.type),
    ['BEGIN', 'PREPARE_FAIL', 'ABORT', 'ABORT_END']
  );
});

test('timeout participant aborts safely without committing any shard', () => {
  const coordinator = new NonprofitImpactTwoPhaseCoordinator([
    'grant-ledger',
    'donor-escrow',
  ]);
  coordinator.setParticipantVote('donor-escrow', 'TIMEOUT');
  coordinator.beginTransaction('impact-tx-3', ['settle:donor-batch-88']);

  const prepared = coordinator.runPreparePhase();
  assert.equal(prepared.allReady, false);
  assert.equal(prepared.state, 'ABORT_PENDING');
  assert.equal(prepared.votes['donor-escrow'], 'TIMEOUT');
  assert.equal(coordinator.participants.get('donor-escrow').state, 'TIMEOUT');

  const finalized = coordinator.runCommitOrAbort();
  assert.equal(finalized.decision, 'ABORT');
  assert.equal(finalized.state, 'ABORTED');
  for (const shard of coordinator.participants.values()) {
    assert.equal(shard.state, 'ABORTED');
  }
});

test('WAL crash recovery is deterministic across empty, BEGIN, PREPARE, COMMIT, and ABORT points', () => {
  const coordinator = new NonprofitImpactTwoPhaseCoordinator(['s1', 's2']);

  // Empty WAL recovers to INIT
  const emptyRec = coordinator.recoverFromWal();
  assert.equal(emptyRec.recoveredState, 'INIT');
  assert.equal(emptyRec.txId, null);
  assert.equal(emptyRec.decision, null);
  assert.equal(emptyRec.replayedEntries, 0);

  // Crash after BEGIN (before Prepare) -> presumed ABORT
  coordinator.beginTransaction('impact-tx-4', ['op:a']);
  coordinator.simulateCrash();
  assert.throws(() => coordinator.runPreparePhase(), /crashed/i);
  const recAfterBegin = coordinator.recoverFromWal();
  assert.equal(recAfterBegin.recoveredState, 'ABORTED');
  assert.equal(recAfterBegin.txId, 'impact-tx-4');
  assert.equal(recAfterBegin.decision, 'ABORT');

  // Crash after PREPARE_OK (before COMMIT WAL record) -> presumed ABORT, idempotent replay count
  coordinator.beginTransaction('impact-tx-5', ['op:b']);
  coordinator.runPreparePhase();
  coordinator.simulateCrash();
  assert.throws(() => coordinator.runCommitOrAbort(), /crashed/i);
  const recBeforeCommit1 = coordinator.recoverFromWal();
  const recBeforeCommit2 = coordinator.recoverFromWal();
  assert.equal(recBeforeCommit1.recoveredState, 'ABORTED');
  assert.equal(recBeforeCommit2.recoveredState, 'ABORTED');
  assert.equal(recBeforeCommit1.replayedEntries, recBeforeCommit2.replayedEntries);
  for (const shard of coordinator.participants.values()) {
    assert.equal(shard.state, 'ABORTED');
  }

  // Crash after PREPARE_FAIL -> presumed ABORT
  coordinator.setParticipantVote('s2', 'ABORT');
  coordinator.beginTransaction('impact-tx-5b', ['op:b2']);
  coordinator.runPreparePhase();
  coordinator.simulateCrash();
  const recAfterPrepareFail = coordinator.recoverFromWal();
  assert.equal(recAfterPrepareFail.recoveredState, 'ABORTED');
  coordinator.setParticipantVote('s2', 'READY');

  // Crash after COMMIT record (even before COMMIT_END) -> deterministic COMMITTED
  coordinator.beginTransaction('impact-tx-6', ['op:c']);
  coordinator.runPreparePhase();
  coordinator.wal.push({ seq: coordinator.wal.length + 1, txId: 'impact-tx-6', type: 'COMMIT' });
  coordinator.simulateCrash();
  const recAfterCommit1 = coordinator.recoverFromWal();
  const recAfterCommit2 = coordinator.recoverFromWal();
  assert.equal(recAfterCommit1.recoveredState, 'COMMITTED');
  assert.equal(recAfterCommit2.recoveredState, 'COMMITTED');
  assert.equal(recAfterCommit1.replayedEntries, recAfterCommit2.replayedEntries);
  for (const shard of coordinator.participants.values()) {
    assert.equal(shard.state, 'COMMITTED');
  }

  // Crash after COMMIT_END -> deterministic COMMITTED
  coordinator.beginTransaction('impact-tx-7', ['op:d']);
  coordinator.runPreparePhase();
  coordinator.runCommitOrAbort();
  coordinator.simulateCrash();
  const recAfterCommitEnd = coordinator.recoverFromWal();
  assert.equal(recAfterCommitEnd.recoveredState, 'COMMITTED');
  for (const shard of coordinator.participants.values()) {
    assert.equal(shard.state, 'COMMITTED');
  }

  // Crash after ABORT record (before ABORT_END) -> deterministic ABORTED
  coordinator.beginTransaction('impact-tx-8', ['op:e']);
  coordinator.runPreparePhase();
  coordinator.wal.push({ seq: coordinator.wal.length + 1, txId: 'impact-tx-8', type: 'ABORT' });
  coordinator.simulateCrash();
  const recAfterAbort = coordinator.recoverFromWal();
  assert.equal(recAfterAbort.recoveredState, 'ABORTED');
  for (const shard of coordinator.participants.values()) {
    assert.equal(shard.state, 'ABORTED');
  }
});

test('reused transaction ID isolates recovery to latest BEGIN epoch and ABORT overrides conflicting COMMIT', () => {
  const coordinator = new NonprofitImpactTwoPhaseCoordinator(['s1', 's2']);

  coordinator.beginTransaction('reused-impact-tx', ['first-run']);
  coordinator.runPreparePhase();
  coordinator.runCommitOrAbort();
  assert.equal(coordinator.state, 'COMMITTED');

  coordinator.beginTransaction('reused-impact-tx', ['second-run']);
  coordinator.runPreparePhase();
  coordinator.simulateCrash();

  const rec = coordinator.recoverFromWal();
  assert.equal(rec.recoveredState, 'ABORTED');
  assert.deepEqual(coordinator.ops, ['second-run']);

  // Conflicting COMMIT + ABORT in same epoch fails safe to ABORTED
  coordinator.beginTransaction('conflict-tx', ['op:conflict']);
  coordinator.runPreparePhase();
  coordinator.wal.push({ seq: coordinator.wal.length + 1, txId: 'conflict-tx', type: 'COMMIT' });
  coordinator.wal.push({ seq: coordinator.wal.length + 1, txId: 'conflict-tx', type: 'ABORT' });
  coordinator.simulateCrash();
  assert.equal(coordinator.recoverFromWal().recoveredState, 'ABORTED');
});

test('enforces phase transition guards, input validation, immutability, crash idempotency, and reset', () => {
  assert.throws(() => new NonprofitImpactTwoPhaseCoordinator([]), /At least one/);
  assert.throws(() => new NonprofitImpactTwoPhaseCoordinator(['s1', 's1']), /Duplicate/);
  assert.throws(() => new NonprofitImpactTwoPhaseCoordinator(['   ']), /non-empty string/);

  const coordinator = new NonprofitImpactTwoPhaseCoordinator(['s1', 's2']);
  assert.throws(() => coordinator.setParticipantVote('unknown', 'READY'), /Unknown participant/);
  assert.throws(() => coordinator.setParticipantVote('s1', 'MAYBE'), /Invalid vote policy/);
  assert.equal(coordinator.setParticipantVote('s1', 'ready'), 'READY');
  assert.throws(() => coordinator.beginTransaction('   ', ['op']), /non-empty string/);
  assert.throws(() => coordinator.runPreparePhase(), /No active transaction/);
  assert.throws(() => coordinator.runCommitOrAbort(), /No active transaction/);

  // String payload normalization
  const strTx = coordinator.beginTransaction('tx-str', 'pledge:10, , audit:ok');
  assert.deepEqual(strTx.ops, ['pledge:10', 'audit:ok']);

  // Defensive copy of ops array
  const ops = ['op1'];
  coordinator.beginTransaction('tx-guard', ops);
  ops.push('mutated');
  assert.deepEqual(coordinator.ops, ['op1']);

  // Phase ordering guards and defensive copy of votes & snapshot
  assert.throws(() => coordinator.runCommitOrAbort(), /Cannot run commit\/abort/);
  const prep = coordinator.runPreparePhase();
  prep.votes.s1 = 'VOTE_ABORT';
  assert.equal(coordinator.lastVotes.s1, 'VOTE_COMMIT');
  assert.throws(() => coordinator.runPreparePhase(), /Cannot run prepare phase/);

  const snap = coordinator.getSnapshot();
  snap.ops.push('tampered');
  snap.participants[0].state = 'ABORTED';
  snap.wal[0].type = 'TAMPERED';
  assert.deepEqual(coordinator.ops, ['op1']);
  assert.equal(coordinator.participants.get('s1').state, 'PREPARED');
  assert.equal(coordinator.wal[0].type, 'BEGIN');

  // Double simulateCrash does not duplicate CRASH WAL record
  coordinator.simulateCrash();
  const walLengthAfterFirstCrash = coordinator.wal.length;
  coordinator.simulateCrash();
  assert.equal(coordinator.wal.length, walLengthAfterFirstCrash);
  assert.throws(() => coordinator.beginTransaction('tx-next', ['op2']), /crashed/i);

  // Reset restores clean INIT state and READY policies
  coordinator.setParticipantVote('s1', 'ABORT');
  coordinator.reset();
  assert.equal(coordinator.txId, null);
  assert.equal(coordinator.state, 'INIT');
  assert.equal(coordinator.decision, null);
  assert.equal(coordinator.crashed, false);
  assert.equal(coordinator.wal.length, 0);
  assert.equal(coordinator.participants.get('s1').votePolicy, 'READY');
  assert.equal(coordinator.participants.get('s1').state, 'INIT');
});

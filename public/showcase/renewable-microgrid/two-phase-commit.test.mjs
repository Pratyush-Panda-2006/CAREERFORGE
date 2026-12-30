import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PARTICIPANTS,
  RenewableMicrogridTwoPhaseCoordinator,
  STATES,
} from './two-phase-commit.js';

test('unanimous commit transitions coordinator and all participants to COMMITTED', () => {
  const coord = new RenewableMicrogridTwoPhaseCoordinator([
    'solar-pv-alpha',
    'wind-cluster-beta',
    'bess-storage-gamma',
  ]);

  const tx = coord.beginTransaction('tx-commit-1', ['solar:+15MW', 'wind:-10MW', 'bess:-5MW']);
  assert.equal(tx.txId, 'tx-commit-1');
  assert.equal(tx.state, STATES.INIT);

  const prep = coord.runPreparePhase();
  assert.equal(prep.allReady, true);
  assert.equal(prep.state, STATES.PREPARED);
  assert.deepEqual(prep.votes, {
    'solar-pv-alpha': 'VOTE_COMMIT',
    'wind-cluster-beta': 'VOTE_COMMIT',
    'bess-storage-gamma': 'VOTE_COMMIT',
  });
  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, STATES.PREPARED);
    assert.equal(shard.lastVote, 'VOTE_COMMIT');
  }

  const decision = coord.runCommitOrAbort();
  assert.equal(decision.decision, 'COMMIT');
  assert.equal(decision.state, STATES.COMMITTED);
  assert.equal(decision.alreadyDecided, false);
  assert.equal(coord.state, STATES.COMMITTED);
  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, STATES.COMMITTED);
  }

  assert.deepEqual(
    coord.wal.map((entry) => entry.type),
    ['BEGIN', 'PREPARE_OK', 'COMMIT', 'COMMIT_END']
  );
});

test('single-participant abort forces atomic ABORT across all shards', () => {
  const coord = new RenewableMicrogridTwoPhaseCoordinator(['s1', 's2', 's3']);
  coord.setParticipantVote('s2', 'ABORT');
  coord.beginTransaction('tx-abort-1', ['dispatch:12MW']);

  const prep = coord.runPreparePhase();
  assert.equal(prep.allReady, false);
  assert.equal(prep.state, STATES.ABORT_PENDING);
  assert.equal(prep.votes.s1, 'VOTE_COMMIT');
  assert.equal(prep.votes.s2, 'VOTE_ABORT');
  assert.equal(prep.votes.s3, 'VOTE_COMMIT');

  const res = coord.runCommitOrAbort();
  assert.equal(res.decision, 'ABORT');
  assert.equal(res.state, STATES.ABORTED);
  assert.equal(coord.state, STATES.ABORTED);
  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, STATES.ABORTED);
  }
  assert.deepEqual(
    coord.wal.map((entry) => entry.type),
    ['BEGIN', 'PREPARE_FAIL', 'ABORT', 'ABORT_END']
  );
});

test('timeout participant aborts safely without partial commit', () => {
  const coord = new RenewableMicrogridTwoPhaseCoordinator(['s1', 's2', 's3']);
  coord.setParticipantVote('s3', 'TIMEOUT');
  coord.beginTransaction('tx-timeout-1', ['bess:reserve']);

  const prep = coord.runPreparePhase();
  assert.equal(prep.allReady, false);
  assert.equal(prep.state, STATES.ABORT_PENDING);
  assert.equal(prep.votes.s3, 'TIMEOUT');
  assert.equal(coord.participants.get('s3').state, STATES.TIMEOUT);

  const res = coord.runCommitOrAbort();
  assert.equal(res.decision, 'ABORT');
  assert.equal(res.state, STATES.ABORTED);
  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, STATES.ABORTED);
  }
});

test('WAL crash recovery deterministically applies presumed abort and redo committed', () => {
  // 1. Crash in INIT before prepare -> presumed abort
  const coord = new RenewableMicrogridTwoPhaseCoordinator(['s1', 's2']);
  coord.beginTransaction('tx-crash-init', ['op-init']);
  coord.simulateCrash('power_loss');
  const recInit = coord.recoverFromWal();
  assert.equal(recInit.txId, 'tx-crash-init');
  assert.equal(recInit.recoveredState, STATES.ABORTED);
  assert.equal(recInit.rolledForward, false);
  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, STATES.ABORTED);
  }

  // 2. Crash after PREPARE_OK (before durable COMMIT) -> presumed abort
  coord.beginTransaction('tx-crash-prepared', ['op-prep']);
  coord.runPreparePhase();
  coord.simulateCrash('network_drop');
  const recPrepared = coord.recoverFromWal();
  assert.equal(recPrepared.txId, 'tx-crash-prepared');
  assert.equal(recPrepared.recoveredState, STATES.ABORTED);
  assert.equal(recPrepared.rolledForward, false);
  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, STATES.ABORTED);
  }

  // 3. Crash after durable COMMIT written to WAL, before shard ACKs -> deterministic roll-forward
  coord.beginTransaction('tx-crash-mid-commit', ['op-mid-commit']);
  coord.runPreparePhase();
  const midCrash = coord.runCommitOrAbort({ crashAfterWalDecision: true });
  assert.equal(midCrash.crashed, true);
  assert.equal(midCrash.participantsPendingAck, true);
  assert.equal(coord.crashed, true);
  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, STATES.PREPARED);
  }

  const recMidCommit = coord.recoverFromWal();
  assert.equal(recMidCommit.txId, 'tx-crash-mid-commit');
  assert.equal(recMidCommit.recoveredState, STATES.COMMITTED);
  assert.equal(recMidCommit.rolledForward, true);
  assert.equal(coord.crashed, false);
  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, STATES.COMMITTED);
  }

  // 4. Repeated recovery is deterministic and idempotent
  const walLengthBefore = coord.wal.length;
  const recRepeat = coord.recoverFromWal();
  assert.equal(recRepeat.recoveredState, STATES.COMMITTED);
  assert.equal(recRepeat.rolledForward, false);
  assert.equal(coord.wal.length, walLengthBefore);

  // 5. Cross-instance deterministic replay from serialized WAL snapshot
  const replayed = new RenewableMicrogridTwoPhaseCoordinator(['s1', 's2'], {
    wal: coord.getWalSnapshot(),
  });
  const recReplayed = replayed.recoverFromWal();
  assert.equal(recReplayed.txId, 'tx-crash-mid-commit');
  assert.equal(recReplayed.recoveredState, STATES.COMMITTED);
  assert.equal(replayed.state, STATES.COMMITTED);
  for (const shard of replayed.participants.values()) {
    assert.equal(shard.state, STATES.COMMITTED);
  }
});

test('recovery on empty WAL remains in INIT and crash guards block active phases', () => {
  const coord = new RenewableMicrogridTwoPhaseCoordinator(DEFAULT_PARTICIPANTS);
  const emptyRec = coord.recoverFromWal();
  assert.equal(emptyRec.recoveredState, STATES.INIT);
  assert.equal(emptyRec.txId, null);

  assert.throws(() => coord.runPreparePhase(), /No active transaction/);
  assert.throws(() => coord.runCommitOrAbort(), /No active transaction/);

  coord.beginTransaction('tx-guards', ['solar:+5MW']);
  coord.simulateCrash();
  assert.throws(() => coord.runPreparePhase(), /Coordinator crashed/);
  assert.throws(() => coord.runCommitOrAbort(), /Coordinator crashed/);
});

test('decision immutability, direct abort from INIT, and validation checks', () => {
  const coord = new RenewableMicrogridTwoPhaseCoordinator(['s1', 's2']);
  const mutableOps = ['op-a'];
  coord.beginTransaction('tx-idempotent', mutableOps);
  mutableOps.push('mutated-outside');

  // Snapshot and input mutations must not leak into internal WAL state
  const snap = coord.getWalSnapshot();
  snap[0].ops.push('tampered');
  assert.deepEqual(coord.wal[0].ops, ['op-a']);

  coord.runPreparePhase();
  assert.throws(() => coord.runPreparePhase(), /Cannot run prepare phase/);

  const firstDecision = coord.runCommitOrAbort();
  const secondDecision = coord.runCommitOrAbort();
  assert.equal(firstDecision.decision, 'COMMIT');
  assert.equal(secondDecision.decision, 'COMMIT');
  assert.equal(secondDecision.state, STATES.COMMITTED);
  assert.equal(secondDecision.alreadyDecided, true);

  // Calling commit/abort directly from INIT safely aborts via presumed-abort
  coord.beginTransaction('tx-init-abort', ['op-b']);
  const initAbort = coord.runCommitOrAbort();
  assert.equal(initAbort.decision, 'ABORT');
  assert.equal(initAbort.state, STATES.ABORTED);

  // Validation errors
  assert.throws(() => coord.beginTransaction('   '), /non-empty/);
  assert.throws(() => coord.setParticipantVote('unknown', 'READY'), /Unknown participant/);
  assert.throws(() => coord.setParticipantVote('s1', 'MAYBE'), /Invalid vote policy/);
});

test('reused txId recovery evaluates only the latest BEGIN epoch', () => {
  const coord = new RenewableMicrogridTwoPhaseCoordinator(['s1', 's2']);
  coord.beginTransaction('tx-reused', ['first-attempt']);
  coord.runPreparePhase();
  assert.equal(coord.runCommitOrAbort().state, STATES.COMMITTED);

  coord.beginTransaction('tx-reused', ['second-attempt']);
  coord.runPreparePhase();
  coord.simulateCrash('crash_before_second_commit');
  const rec = coord.recoverFromWal();
  assert.equal(rec.txId, 'tx-reused');
  assert.equal(rec.recoveredState, STATES.ABORTED);
  assert.deepEqual(coord.ops, ['second-attempt']);
});

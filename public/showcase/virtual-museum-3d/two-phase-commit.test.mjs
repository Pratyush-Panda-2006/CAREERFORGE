import test from 'node:test';
import assert from 'node:assert/strict';
import { VirtualMuseum3dTwoPhaseCoordinator } from './two-phase-commit.js';

test('unanimous commit transitions coordinator and all participants to COMMITTED', () => {
  const coord = new VirtualMuseum3dTwoPhaseCoordinator(['gallery-west', 'artifact-vault', 'catalog-index']);
  const begin = coord.beginTransaction('tx-commit-1', ['reserve:gallery-west', 'update:artifact-402']);
  assert.equal(begin.state, 'INIT');
  assert.equal(begin.txId, 'tx-commit-1');

  const prep = coord.runPreparePhase();
  assert.equal(prep.allReady, true);
  assert.equal(prep.state, 'PREPARED');
  assert.deepEqual(prep.votes, {
    'gallery-west': 'VOTE_COMMIT',
    'artifact-vault': 'VOTE_COMMIT',
    'catalog-index': 'VOTE_COMMIT',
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
    ['BEGIN', 'PREPARE_OK', 'COMMIT', 'COMMIT_END'],
  );
});

test('single-participant abort forces atomic ABORT across all shards', () => {
  const coord = new VirtualMuseum3dTwoPhaseCoordinator(['s1', 's2', 's3']);
  coord.setParticipantVote('s2', 'ABORT');
  coord.beginTransaction('tx-abort-1', ['update:exhibit-7']);

  const prep = coord.runPreparePhase();
  assert.equal(prep.allReady, false);
  assert.equal(prep.state, 'ABORT_PENDING');
  assert.equal(prep.votes.s1, 'VOTE_COMMIT');
  assert.equal(prep.votes.s2, 'VOTE_ABORT');
  assert.equal(prep.votes.s3, 'VOTE_COMMIT');

  const decision = coord.runCommitOrAbort();
  assert.equal(decision.decision, 'ABORT');
  assert.equal(decision.state, 'ABORTED');
  assert.equal(coord.state, 'ABORTED');

  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, 'ABORTED');
  }
});

test('timeout participant aborts safely without partial commits', () => {
  const coord = new VirtualMuseum3dTwoPhaseCoordinator(['s1', 's2', 's3']);
  coord.setParticipantVote('s3', 'TIMEOUT');
  coord.beginTransaction('tx-timeout-1', ['sync:lighting-rig']);

  const prep = coord.runPreparePhase();
  assert.equal(prep.allReady, false);
  assert.equal(prep.state, 'ABORT_PENDING');
  assert.equal(prep.votes.s3, 'TIMEOUT');
  assert.equal(coord.participants.get('s3').state, 'TIMEOUT');

  const decision = coord.runCommitOrAbort();
  assert.equal(decision.decision, 'ABORT');
  assert.equal(coord.state, 'ABORTED');

  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, 'ABORTED');
  }
});

test('WAL crash recovery deterministically recovers ABORTED before COMMIT and COMMITTED after COMMIT', () => {
  const coord = new VirtualMuseum3dTwoPhaseCoordinator(['s1', 's2']);

  // Empty WAL recovers cleanly to INIT
  assert.equal(coord.recoverFromWal().recoveredState, 'INIT');

  // Crash after PREPARE_OK but before COMMIT record -> presumed abort
  coord.beginTransaction('tx-rec-1', ['op1']);
  coord.runPreparePhase();
  coord.simulateCrash();
  assert.throws(() => coord.runCommitOrAbort(), /Coordinator crashed/);

  const recBeforeCommit = coord.recoverFromWal();
  assert.equal(recBeforeCommit.txId, 'tx-rec-1');
  assert.equal(recBeforeCommit.recoveredState, 'ABORTED');
  assert.equal(coord.state, 'ABORTED');
  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, 'ABORTED');
  }

  // Repeated recovery is idempotent and deterministic
  assert.equal(coord.recoverFromWal().recoveredState, 'ABORTED');

  // Crash after COMMIT decision record (even before COMMIT_END) -> COMMITTED
  coord.beginTransaction('tx-rec-2', ['op2']);
  coord.runPreparePhase();
  coord.wal.push({ seq: coord.wal.length + 1, txId: 'tx-rec-2', type: 'COMMIT' });
  coord.simulateCrash();

  const recAfterCommitRecord = coord.recoverFromWal();
  assert.equal(recAfterCommitRecord.txId, 'tx-rec-2');
  assert.equal(recAfterCommitRecord.recoveredState, 'COMMITTED');
  assert.equal(coord.state, 'COMMITTED');
  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, 'COMMITTED');
  }

  // Repeated recovery stays COMMITTED
  assert.equal(coord.recoverFromWal().recoveredState, 'COMMITTED');

  // Reusing the same txId in a new attempt isolates recovery to the latest BEGIN segment
  coord.beginTransaction('tx-rec-2', ['op2-retry']);
  coord.runPreparePhase();
  coord.simulateCrash();
  const recRetryAttempt = coord.recoverFromWal();
  assert.equal(recRetryAttempt.txId, 'tx-rec-2');
  assert.equal(recRetryAttempt.recoveredState, 'ABORTED');
});

test('validates inputs and enforces 2PC phase transition guards', () => {
  assert.throws(() => new VirtualMuseum3dTwoPhaseCoordinator([]), RangeError);
  assert.throws(() => new VirtualMuseum3dTwoPhaseCoordinator(['s1', 's1']), RangeError);

  const coord = new VirtualMuseum3dTwoPhaseCoordinator(['s1', 's2']);
  assert.throws(() => coord.runPreparePhase(), /No active transaction/);
  assert.throws(() => coord.runCommitOrAbort(), /No active transaction/);
  assert.throws(() => coord.setParticipantVote('missing', 'READY'), /Unknown participant/);
  assert.throws(() => coord.setParticipantVote('s1', 'MAYBE'), RangeError);
  assert.throws(() => coord.beginTransaction('   ', ['op']), /Transaction ID is required/);

  const ops = ['move:statue'];
  coord.beginTransaction('tx-guard-1', ops);
  ops.push('mutated-by-caller');
  assert.deepEqual(coord.ops, ['move:statue']);
  assert.throws(() => coord.runCommitOrAbort(), /Cannot finalize transaction/);

  coord.runPreparePhase();
  assert.throws(() => coord.runPreparePhase(), /Cannot run prepare phase/);

  coord.simulateCrash();
  assert.throws(() => coord.runPreparePhase(), /Coordinator crashed/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { EdtechAcademyTwoPhaseCoordinator } from './two-phase-commit.js';

test('unanimous commit transitions coordinator and all default shards to COMMITTED', () => {
  const coord = new EdtechAcademyTwoPhaseCoordinator();
  const begin = coord.beginTransaction('tx-enroll-1', [
    'reserve-seat:cohort-llm-2026:learner-1',
    'debit-credits:learner-1:450',
  ]);
  assert.equal(begin.txId, 'tx-enroll-1');
  assert.equal(begin.state, 'INIT');
  assert.equal(begin.ops.length, 2);

  const prep = coord.runPreparePhase();
  assert.equal(prep.allReady, true);
  assert.equal(prep.state, 'PREPARED');
  assert.deepEqual(prep.votes, {
    'enrollment-db': 'VOTE_COMMIT',
    'tuition-ledger': 'VOTE_COMMIT',
    'lab-provisioner': 'VOTE_COMMIT',
    'certificate-registry': 'VOTE_COMMIT',
  });
  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, 'PREPARED');
    assert.equal(shard.lockedOps.length, 2);
  }

  const decision = coord.runCommitOrAbort();
  assert.equal(decision.decision, 'COMMIT');
  assert.equal(decision.state, 'COMMITTED');
  assert.equal(coord.state, 'COMMITTED');

  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, 'COMMITTED');
    assert.equal(shard.lastAck, 'ACK_COMMIT');
    assert.deepEqual(shard.lockedOps, []);
  }

  assert.deepEqual(
    coord.wal.map((entry) => entry.type),
    ['BEGIN', 'PREPARE_OK', 'COMMIT', 'COMMIT_END'],
  );
});

test('single-participant abort forces atomic ABORT across all shards', () => {
  const coord = new EdtechAcademyTwoPhaseCoordinator(['enrollment-db', 'tuition-ledger', 'lab-provisioner']);
  coord.setParticipantVote('tuition-ledger', 'abort');
  coord.beginTransaction('tx-abort-1', ['enroll:cohort-rust']);

  const prep = coord.runPreparePhase();
  assert.equal(prep.allReady, false);
  assert.equal(prep.state, 'ABORT_PENDING');
  assert.equal(prep.votes['enrollment-db'], 'VOTE_COMMIT');
  assert.equal(prep.votes['tuition-ledger'], 'VOTE_ABORT');
  assert.equal(prep.votes['lab-provisioner'], 'VOTE_COMMIT');
  assert.equal(coord.participants.get('enrollment-db').state, 'PREPARED');
  assert.equal(coord.participants.get('tuition-ledger').state, 'ABORTED');

  const decision = coord.runCommitOrAbort();
  assert.equal(decision.decision, 'ABORT');
  assert.equal(decision.state, 'ABORTED');
  assert.equal(coord.state, 'ABORTED');

  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, 'ABORTED');
    assert.equal(shard.lastAck, 'ACK_ABORT');
    assert.deepEqual(shard.lockedOps, []);
  }

  assert.deepEqual(
    coord.wal.map((entry) => entry.type),
    ['BEGIN', 'PREPARE_FAIL', 'ABORT', 'ABORT_END'],
  );
});

test('timeout abort safety prevents partial commits across shards', () => {
  const coord = new EdtechAcademyTwoPhaseCoordinator(['s1', 's2', 's3']);
  coord.setParticipantVote('s3', 'TIMEOUT');
  coord.beginTransaction('tx-timeout-1', ['provision-lab:gpu-node-3']);

  const prep = coord.runPreparePhase();
  assert.equal(prep.allReady, false);
  assert.equal(prep.state, 'ABORT_PENDING');
  assert.equal(prep.votes.s1, 'VOTE_COMMIT');
  assert.equal(prep.votes.s2, 'VOTE_COMMIT');
  assert.equal(prep.votes.s3, 'TIMEOUT');
  assert.equal(coord.participants.get('s3').state, 'TIMEOUT');

  const decision = coord.runCommitOrAbort();
  assert.equal(decision.decision, 'ABORT');
  assert.equal(decision.state, 'ABORTED');
  assert.equal(coord.state, 'ABORTED');

  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, 'ABORTED');
    assert.equal(shard.lastAck, 'ACK_ABORT');
    assert.deepEqual(shard.lockedOps, []);
  }

  const abortEntry = coord.wal.find((entry) => entry.type === 'ABORT');
  assert.ok(abortEntry);
  assert.match(abortEntry.detail.reason, /s3:TIMEOUT/);
});

test('WAL crash recovery is deterministic, idempotent, and scoped to latest BEGIN segment', () => {
  const coord = new EdtechAcademyTwoPhaseCoordinator(['s1', 's2']);

  // 1. Empty WAL recovers cleanly to INIT
  const emptyRec = coord.recoverFromWal();
  assert.equal(emptyRec.recoveredState, 'INIT');
  assert.equal(emptyRec.txId, null);
  assert.equal(emptyRec.reason, 'EMPTY_WAL');

  // 2. Crash with empty WAL clears crash flag and stays INIT
  coord.simulateCrash();
  assert.equal(coord.crashed, true);
  assert.equal(coord.recoverFromWal().recoveredState, 'INIT');
  assert.equal(coord.crashed, false);

  // 3. Crash after BEGIN (before PREPARE) -> presumed ABORT
  coord.beginTransaction('tx-begin-crash', ['reserve:seat-1']);
  coord.simulateCrash();
  const recBegin = coord.recoverFromWal();
  assert.equal(recBegin.txId, 'tx-begin-crash');
  assert.equal(recBegin.recoveredState, 'ABORTED');
  assert.equal(recBegin.reason, 'INCOMPLETE_BEGIN_PRESUMED_ABORT');
  assert.equal(coord.crashed, false);

  // 4. Crash after PREPARE_OK (before COMMIT decision) -> presumed ABORT
  coord.beginTransaction('tx-prep-crash', ['reserve:seat-2']);
  coord.runPreparePhase();
  coord.simulateCrash();
  assert.throws(() => coord.runCommitOrAbort(), /Coordinator crashed/);
  assert.throws(() => coord.beginTransaction('tx-should-block', ['op']), /Coordinator crashed/);

  const recPrep = coord.recoverFromWal();
  assert.equal(recPrep.txId, 'tx-prep-crash');
  assert.equal(recPrep.recoveredState, 'ABORTED');
  assert.equal(recPrep.reason, 'NO_COMMIT_RECORD_PRESUMED_ABORT');
  assert.equal(recPrep.idempotent, false);
  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, 'ABORTED');
    assert.deepEqual(shard.lockedOps, []);
  }

  // Repeated recovery is strictly idempotent with zero new WAL records
  const walLenAfterAbortRec = coord.wal.length;
  const recPrepRepeat = coord.recoverFromWal();
  assert.equal(recPrepRepeat.recoveredState, 'ABORTED');
  assert.equal(recPrepRepeat.idempotent, true);
  assert.equal(coord.wal.length, walLenAfterAbortRec);

  // 5. Crash after PREPARE_FAIL (before ABORT decision) -> ABORTED
  coord.setParticipantVote('s2', 'ABORT');
  coord.beginTransaction('tx-prep-fail-crash', ['reserve:seat-3']);
  coord.runPreparePhase();
  coord.simulateCrash();
  const recPrepFail = coord.recoverFromWal();
  assert.equal(recPrepFail.recoveredState, 'ABORTED');
  assert.equal(recPrepFail.reason, 'PREPARE_FAILED_PRESUMED_ABORT');
  coord.setParticipantVote('s2', 'READY');

  // 6. Crash after durable COMMIT record (before COMMIT_END) -> redo COMMITTED
  coord.beginTransaction('tx-commit-crash', ['reserve:seat-4']);
  coord.runPreparePhase();
  coord.simulateCrash({ appendCommitRecord: true });

  // Corrupt in-memory state to prove recovery reads strictly from WAL
  coord.state = 'INIT';
  coord.participants.get('s1').state = 'ABORTED';

  const recCommit = coord.recoverFromWal();
  assert.equal(recCommit.txId, 'tx-commit-crash');
  assert.equal(recCommit.recoveredState, 'COMMITTED');
  assert.equal(recCommit.reason, 'REDO_COMMIT_FROM_WAL');
  assert.equal(coord.state, 'COMMITTED');
  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, 'COMMITTED');
    assert.equal(shard.lastAck, 'ACK_COMMIT');
  }

  const walLenAfterCommitRec = coord.wal.length;
  const recCommitRepeat = coord.recoverFromWal();
  assert.equal(recCommitRepeat.recoveredState, 'COMMITTED');
  assert.equal(recCommitRepeat.idempotent, true);
  assert.equal(coord.wal.length, walLenAfterCommitRec);

  // 7. Reusing the same txId isolates recovery to the latest BEGIN segment
  coord.beginTransaction('tx-commit-crash', ['retry-after-commit']);
  coord.runPreparePhase();
  coord.simulateCrash();
  const recRetry = coord.recoverFromWal();
  assert.equal(recRetry.txId, 'tx-commit-crash');
  assert.equal(recRetry.recoveredState, 'ABORTED');
  assert.equal(coord.state, 'ABORTED');

  // 8. Crash after direct manual ABORT record (before ABORT_END) -> ABORTED
  coord.beginTransaction('tx-direct-abort-wal', ['op-x']);
  coord.runPreparePhase();
  coord.wal.push({ seq: coord.wal.length + 1, txId: 'tx-direct-abort-wal', type: 'ABORT', detail: {} });
  coord.simulateCrash();
  const recDirectAbort = coord.recoverFromWal();
  assert.equal(recDirectAbort.recoveredState, 'ABORTED');
  assert.equal(recDirectAbort.reason, 'REDO_ABORT_FROM_WAL');
});

test('validates inputs, clones payload defensively, and enforces 2PC transition guards', () => {
  assert.throws(() => new EdtechAcademyTwoPhaseCoordinator([]), RangeError);
  assert.throws(() => new EdtechAcademyTwoPhaseCoordinator(['  ']), RangeError);
  assert.throws(() => new EdtechAcademyTwoPhaseCoordinator(['s1', 's1']), RangeError);

  const coord = new EdtechAcademyTwoPhaseCoordinator(['s1', 's2']);
  assert.throws(() => coord.runPreparePhase(), /No active transaction/);
  assert.throws(() => coord.runCommitOrAbort(), /No active transaction/);
  assert.throws(() => coord.setParticipantVote('unknown', 'READY'), /Unknown participant/);
  assert.throws(() => coord.setParticipantVote('s1', 'UNKNOWN_POLICY'), RangeError);
  assert.throws(() => coord.beginTransaction('   ', ['op']), /Transaction ID is required/);
  assert.throws(() => coord.simulateCrash({ appendCommitRecord: true }), /No active transaction/);

  const ops = ['debit:500'];
  coord.beginTransaction('tx-guards', ops);
  ops.push('external-mutation');
  assert.deepEqual(coord.ops, ['debit:500']);
  assert.throws(() => coord.runCommitOrAbort(), /Cannot finalize transaction/);
  assert.throws(() => coord.simulateCrash({ appendCommitRecord: true }), /Cannot append COMMIT/);

  coord.runPreparePhase();
  assert.throws(() => coord.runPreparePhase(), /Cannot run prepare phase/);

  // Snapshot immutability check
  const snap = coord.getSnapshot();
  snap.ops.push('mutated');
  snap.wal.push({ seq: 999, type: 'FAKE' });
  assert.deepEqual(coord.ops, ['debit:500']);
  assert.equal(coord.wal.length, 2);

  coord.simulateCrash();
  assert.throws(() => coord.runPreparePhase(), /Coordinator crashed/);
  assert.throws(() => coord.simulateCrash({ appendCommitRecord: true }), /already crashed/);

  // Reset restores healthy INIT state while preserving vote policies by default
  coord.setParticipantVote('s1', 'TIMEOUT');
  coord.reset();
  assert.equal(coord.crashed, false);
  assert.equal(coord.state, 'INIT');
  assert.equal(coord.wal.length, 0);
  assert.equal(coord.participants.get('s1').votePolicy, 'TIMEOUT');

  coord.reset({ preserveVotePolicies: false });
  assert.equal(coord.participants.get('s1').votePolicy, 'READY');
});

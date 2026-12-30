import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AgencyStudioTwoPhaseCoordinator,
  DEFAULT_SHARD_DEFS,
  parseOperationsPayload,
} from './two-phase-commit.js';

function createDeterministicClock(startIso = '2026-12-30T10:00:00.000Z') {
  let tick = 0;
  const base = Date.parse(startIso);
  return () => {
    const iso = new Date(base + tick * 1000).toISOString();
    tick += 1;
    return iso;
  };
}

test('unanimous commit transitions coordinator and all shards to COMMITTED', () => {
  const persistedSnapshots = [];
  const coord = new AgencyStudioTwoPhaseCoordinator(undefined, {
    clock: createDeterministicClock(),
    onPersist: (snapshot) => persistedSnapshots.push(snapshot),
  });

  const begin = coord.beginTransaction('tx-launch-1', [
    'publish-tokens:client-nova:v3.2',
    'activate-cms-release:landing-q4',
  ]);
  assert.equal(begin.txId, 'tx-launch-1');
  assert.equal(begin.state, 'INIT');
  assert.equal(begin.ops.length, 2);
  assert.equal(begin.walSeq, 1);

  const prep = coord.runPreparePhase();
  assert.equal(prep.allReady, true);
  assert.equal(prep.state, 'PREPARED');
  assert.deepEqual(prep.blockingShards, []);
  assert.deepEqual(prep.votes, {
    'design-tokens': 'VOTE_COMMIT',
    'cms-content': 'VOTE_COMMIT',
    'edge-cdn': 'VOTE_COMMIT',
    'billing-ledger': 'VOTE_COMMIT',
  });
  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, 'PREPARED');
    assert.equal(shard.lastVote, 'VOTE_COMMIT');
    assert.equal(shard.lockedOps.length, 2);
  }

  const final = coord.runCommitOrAbort();
  assert.equal(final.decision, 'COMMIT');
  assert.equal(final.state, 'COMMITTED');
  assert.equal(final.reason, 'UNANIMOUS_VOTE_COMMIT');
  assert.equal(coord.state, 'COMMITTED');
  assert.equal(coord.lastDecision, 'COMMIT');
  assert.equal(final.decisionWalSeq, 3);
  assert.equal(final.walSeq, 4);

  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, 'COMMITTED');
    assert.equal(shard.lastAck, 'ACK_COMMIT');
    assert.deepEqual(shard.lockedOps, []);
  }

  assert.deepEqual(
    coord.wal.map((entry) => entry.type),
    ['BEGIN', 'PREPARE_OK', 'COMMIT', 'COMMIT_END'],
  );
  assert.equal(persistedSnapshots.length, 4);
  assert.equal(DEFAULT_SHARD_DEFS.length, 4);
});

test('single-participant abort forces atomic ABORT across all shards', () => {
  const coord = new AgencyStudioTwoPhaseCoordinator(['design-tokens', 'cms-content', 'billing-ledger']);
  coord.setParticipantVote('billing-ledger', 'abort');
  coord.beginTransaction('tx-abort-1', ['record-invoice:inv-42']);

  const prep = coord.runPreparePhase();
  assert.equal(prep.allReady, false);
  assert.equal(prep.state, 'ABORT_PENDING');
  assert.deepEqual(prep.votes, {
    'design-tokens': 'VOTE_COMMIT',
    'cms-content': 'VOTE_COMMIT',
    'billing-ledger': 'VOTE_ABORT',
  });
  assert.deepEqual(prep.blockingShards, ['billing-ledger:VOTE_ABORT']);
  assert.equal(coord.participants.get('design-tokens').state, 'PREPARED');
  assert.equal(coord.participants.get('billing-ledger').state, 'ABORTED');

  const final = coord.runCommitOrAbort();
  assert.equal(final.decision, 'ABORT');
  assert.equal(final.state, 'ABORTED');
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
  const coord = new AgencyStudioTwoPhaseCoordinator(['design-tokens', 'edge-cdn', 'billing-ledger']);
  coord.beginTransaction('tx-timeout-1', ['promote-cdn:sha256-9a4e1c']);

  // Per-call override injects TIMEOUT without mutating stored READY policy.
  const prep = coord.runPreparePhase({ 'edge-cdn': 'TIMEOUT' });
  assert.equal(prep.allReady, false);
  assert.equal(prep.state, 'ABORT_PENDING');
  assert.equal(prep.votes['design-tokens'], 'VOTE_COMMIT');
  assert.equal(prep.votes['edge-cdn'], 'TIMEOUT');
  assert.equal(prep.votes['billing-ledger'], 'VOTE_COMMIT');
  assert.equal(coord.participants.get('edge-cdn').state, 'TIMEOUT');
  assert.equal(coord.participants.get('edge-cdn').votePolicy, 'READY');

  const final = coord.runCommitOrAbort();
  assert.equal(final.decision, 'ABORT');
  assert.equal(final.state, 'ABORTED');
  assert.match(final.reason, /edge-cdn:TIMEOUT/);

  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, 'ABORTED');
    assert.equal(shard.lastAck, 'ACK_ABORT');
    assert.deepEqual(shard.lockedOps, []);
  }

  const abortEntry = coord.wal.find((entry) => entry.type === 'ABORT');
  assert.ok(abortEntry);
  assert.match(abortEntry.detail.reason, /edge-cdn:TIMEOUT/);
});

test('WAL crash recovery is deterministic, idempotent, and scoped to latest BEGIN segment', () => {
  const clock = createDeterministicClock();
  const coord = new AgencyStudioTwoPhaseCoordinator(['s1', 's2'], { clock });

  // 1. Empty WAL recovers cleanly to INIT
  const emptyRec = coord.recoverFromWal();
  assert.equal(emptyRec.recoveredState, 'INIT');
  assert.equal(emptyRec.txId, null);
  assert.equal(emptyRec.reason, 'EMPTY_WAL');
  assert.equal(emptyRec.idempotent, true);

  // 2. Crash with empty WAL clears crashed flag and stays INIT
  coord.simulateCrash();
  assert.equal(coord.crashed, true);
  assert.equal(coord.recoverFromWal().recoveredState, 'INIT');
  assert.equal(coord.crashed, false);

  // 3. Crash after BEGIN (before PREPARE) -> presumed ABORT
  coord.beginTransaction('tx-begin-crash', ['publish-tokens']);
  coord.simulateCrash();
  const recBegin = coord.recoverFromWal();
  assert.equal(recBegin.txId, 'tx-begin-crash');
  assert.equal(recBegin.recoveredState, 'ABORTED');
  assert.equal(recBegin.reason, 'INCOMPLETE_BEGIN_PRESUMED_ABORT');
  assert.equal(recBegin.idempotent, false);
  assert.equal(recBegin.appendedRecords.length, 2);

  // 4. Crash after PREPARE_OK (no durable COMMIT) -> presumed ABORT
  coord.beginTransaction('tx-prep-crash', ['swap-hero']);
  coord.runPreparePhase();
  coord.simulateCrash();
  assert.throws(() => coord.runCommitOrAbort(), /Coordinator crashed/);
  assert.throws(() => coord.beginTransaction('tx-blocked', ['op']), /Coordinator crashed/);

  const recPrep = coord.recoverFromWal();
  assert.equal(recPrep.txId, 'tx-prep-crash');
  assert.equal(recPrep.recoveredState, 'ABORTED');
  assert.equal(recPrep.reason, 'NO_COMMIT_RECORD_PRESUMED_ABORT');
  assert.equal(recPrep.idempotent, false);
  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, 'ABORTED');
    assert.equal(shard.lastAck, 'ACK_ABORT');
    assert.deepEqual(shard.lockedOps, []);
  }

  // Re-running recovery on already-finalized WAL is strictly idempotent
  const walLenAfterAbort = coord.wal.length;
  const recPrepRepeat = coord.recoverFromWal();
  assert.equal(recPrepRepeat.recoveredState, 'ABORTED');
  assert.equal(recPrepRepeat.reason, 'ALREADY_ABORTED');
  assert.equal(recPrepRepeat.idempotent, true);
  assert.equal(coord.wal.length, walLenAfterAbort);

  // 5. Crash after PREPARE_FAIL (before ABORT record) -> presumed ABORT
  coord.setParticipantVote('s2', 'ABORT');
  coord.beginTransaction('tx-prep-fail-crash', ['purge-cdn']);
  coord.runPreparePhase();
  coord.simulateCrash();
  const recPrepFail = coord.recoverFromWal();
  assert.equal(recPrepFail.recoveredState, 'ABORTED');
  assert.equal(recPrepFail.reason, 'PREPARE_FAILED_PRESUMED_ABORT');
  coord.setParticipantVote('s2', 'READY');

  // 6. Crash after durable COMMIT record (before COMMIT_END) -> redo COMMITTED
  coord.beginTransaction('tx-commit-crash', ['release-v4']);
  coord.runPreparePhase();
  coord.simulateCrash({ appendCommitRecord: true });

  // Corrupt in-memory state to prove recovery derives strictly from WAL
  const durableWalCopy = structuredClone(coord.wal);
  coord.state = 'INIT';
  coord.participants.get('s1').state = 'ABORTED';

  const recCommit = coord.recoverFromWal();
  assert.equal(recCommit.txId, 'tx-commit-crash');
  assert.equal(recCommit.recoveredState, 'COMMITTED');
  assert.equal(recCommit.reason, 'REDO_COMMIT_FROM_WAL');
  assert.equal(recCommit.idempotent, false);
  assert.equal(coord.state, 'COMMITTED');
  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, 'COMMITTED');
    assert.equal(shard.lastAck, 'ACK_COMMIT');
  }

  // Independent fresh coordinator replaying exact same WAL matches deterministically
  const replica = new AgencyStudioTwoPhaseCoordinator(['s1', 's2'], { clock: createDeterministicClock() });
  const replicaRec = replica.recoverFromWal(durableWalCopy);
  assert.equal(replicaRec.recoveredState, 'COMMITTED');
  assert.equal(replicaRec.reason, 'REDO_COMMIT_FROM_WAL');
  assert.deepEqual(
    replica.getSnapshot().participants.map((s) => ({ id: s.id, state: s.state, lastAck: s.lastAck })),
    coord.getSnapshot().participants.map((s) => ({ id: s.id, state: s.state, lastAck: s.lastAck })),
  );

  // Repeated recovery after COMMIT_END is strictly idempotent
  const walLenAfterCommit = coord.wal.length;
  const recCommitRepeat = coord.recoverFromWal();
  assert.equal(recCommitRepeat.recoveredState, 'COMMITTED');
  assert.equal(recCommitRepeat.reason, 'ALREADY_COMMITTED');
  assert.equal(recCommitRepeat.idempotent, true);
  assert.equal(coord.wal.length, walLenAfterCommit);

  // 7. Reusing the same txId isolates recovery to the latest BEGIN segment
  coord.beginTransaction('tx-commit-crash', ['retry-after-commit']);
  coord.runPreparePhase();
  coord.simulateCrash();
  const recRetry = coord.recoverFromWal();
  assert.equal(recRetry.txId, 'tx-commit-crash');
  assert.equal(recRetry.recoveredState, 'ABORTED');
  assert.equal(recRetry.reason, 'NO_COMMIT_RECORD_PRESUMED_ABORT');

  // 8. Crash after durable ABORT record (before ABORT_END) -> redo ABORTED
  coord.setParticipantVote('s1', 'TIMEOUT');
  coord.beginTransaction('tx-abort-durable-crash', ['op-timeout']);
  coord.runPreparePhase();
  coord.simulateCrash({ appendAbortRecord: true });
  const recDurableAbort = coord.recoverFromWal();
  assert.equal(recDurableAbort.recoveredState, 'ABORTED');
  assert.equal(recDurableAbort.reason, 'REDO_ABORT_FROM_WAL');

  // 9. Non-empty WAL with no BEGIN record recovers safely to INIT
  const orphan = new AgencyStudioTwoPhaseCoordinator(['s1']);
  const recNoBegin = orphan.recoverFromWal([{ seq: 1, txId: 'orphan', type: 'PREPARE_OK', detail: {} }]);
  assert.equal(recNoBegin.recoveredState, 'INIT');
  assert.equal(recNoBegin.reason, 'NO_BEGIN_RECORD');
});

test('validates inputs, isolates cloned snapshots, and parses payloads strictly', () => {
  assert.throws(() => new AgencyStudioTwoPhaseCoordinator([]), RangeError);
  assert.throws(() => new AgencyStudioTwoPhaseCoordinator(['  ']), RangeError);
  assert.throws(() => new AgencyStudioTwoPhaseCoordinator(['s1', 's1']), RangeError);
  assert.throws(() => new AgencyStudioTwoPhaseCoordinator(['s1'], { wal: 'bad' }), RangeError);

  const coord = new AgencyStudioTwoPhaseCoordinator(['s1', 's2']);
  assert.throws(() => coord.runPreparePhase(), /No active transaction/);
  assert.throws(() => coord.runCommitOrAbort(), /No active transaction/);
  assert.throws(() => coord.setParticipantVote('unknown', 'READY'), /Unknown participant/);
  assert.throws(() => coord.setParticipantVote('s1', 'MAYBE'), RangeError);
  assert.throws(() => coord.beginTransaction('   ', ['op']), RangeError);
  assert.throws(() => coord.beginTransaction('tx-empty', []), RangeError);
  assert.throws(() => coord.simulateCrash({ appendCommitRecord: true }), /No active transaction/);
  assert.throws(() => coord.simulateCrash({ appendCommitRecord: true, appendAbortRecord: true }), RangeError);

  const ops = ['publish:v1'];
  coord.beginTransaction('tx-guards', ops);
  ops.push('mutated-externally');
  assert.deepEqual(coord.ops, ['publish:v1']);
  assert.throws(() => coord.runCommitOrAbort(), /Cannot finalize transaction/);
  assert.throws(() => coord.simulateCrash({ appendCommitRecord: true }), /must be PREPARED/);
  assert.throws(() => coord.simulateCrash({ appendAbortRecord: true }), /must be ABORT_PENDING/);
  assert.throws(() => coord.runPreparePhase({ ghost: 'READY' }), /Unknown participant/);

  coord.runPreparePhase();
  assert.throws(() => coord.runPreparePhase(), /Cannot run prepare phase/);
  assert.throws(() => coord.beginTransaction('tx-nested', ['op']), /in flight/);

  const snap = coord.getSnapshot();
  snap.ops.push('mutated');
  snap.wal.push({ seq: 999, type: 'FAKE' });
  assert.deepEqual(coord.ops, ['publish:v1']);
  assert.equal(coord.wal.length, 2);

  coord.simulateCrash();
  assert.throws(() => coord.runPreparePhase(), /Coordinator crashed/);
  assert.throws(() => coord.simulateCrash(), /already crashed/);

  coord.setParticipantVote('s1', 'TIMEOUT');
  coord.reset();
  assert.equal(coord.crashed, false);
  assert.equal(coord.state, 'INIT');
  assert.equal(coord.wal.length, 0);
  assert.equal(coord.participants.get('s1').votePolicy, 'TIMEOUT');

  coord.reset({ preserveVotePolicies: false });
  assert.equal(coord.participants.get('s1').votePolicy, 'READY');

  // Payload parser checks
  assert.deepEqual(parseOperationsPayload('["op-a", "op-b"]'), ['op-a', 'op-b']);
  assert.deepEqual(parseOperationsPayload('op-a\nop-b\n'), ['op-a', 'op-b']);
  assert.deepEqual(parseOperationsPayload('{"step":"deploy"}'), [{ step: 'deploy' }]);
  assert.throws(() => parseOperationsPayload('   '), RangeError);
  assert.throws(() => parseOperationsPayload('[invalid json'), SyntaxError);
});

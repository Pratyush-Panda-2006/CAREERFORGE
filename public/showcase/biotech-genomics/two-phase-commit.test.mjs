import test from 'node:test';
import assert from 'node:assert/strict';
import { BiotechGenomicsTwoPhaseCoordinator } from './two-phase-commit.js';

test('unanimous commit transitions coordinator and all shards to COMMITTED with WAL-first ordering', () => {
  const coordinator = new BiotechGenomicsTwoPhaseCoordinator([
    'genomics-primary',
    'variant-index',
    'biobank-replica',
  ]);
  const began = coordinator.beginTransaction('gen-tx-1', ['index:BRCA1', 'audit:checksum']);
  assert.equal(began.txId, 'gen-tx-1');
  assert.equal(began.state, 'INIT');

  const prepared = coordinator.runPreparePhase();
  assert.equal(prepared.allReady, true);
  assert.equal(prepared.state, 'PREPARED');
  assert.deepEqual(prepared.votes, {
    'genomics-primary': 'VOTE_COMMIT',
    'variant-index': 'VOTE_COMMIT',
    'biobank-replica': 'VOTE_COMMIT',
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
  const coordinator = new BiotechGenomicsTwoPhaseCoordinator([
    'genomics-primary',
    'variant-index',
    'biobank-replica',
  ]);
  coordinator.setParticipantVote('variant-index', 'ABORT');
  coordinator.beginTransaction('gen-tx-2', ['write:VCF-batch-9']);

  const prepared = coordinator.runPreparePhase();
  assert.equal(prepared.allReady, false);
  assert.equal(prepared.state, 'ABORT_PENDING');
  assert.equal(coordinator.participants.get('genomics-primary').state, 'PREPARED');
  assert.equal(coordinator.participants.get('variant-index').state, 'ABORTED');
  assert.equal(coordinator.participants.get('biobank-replica').state, 'PREPARED');

  const finalized = coordinator.runCommitOrAbort();
  assert.equal(finalized.decision, 'ABORT');
  assert.equal(finalized.state, 'ABORTED');
  assert.equal(coordinator.state, 'ABORTED');

  for (const shard of coordinator.participants.values()) {
    assert.equal(shard.state, 'ABORTED');
  }

  assert.deepEqual(
    coordinator.wal.map((entry) => entry.type),
    ['BEGIN', 'PREPARE_FAIL', 'ABORT', 'ABORT_END']
  );
});

test('timeout participant aborts safely without committing any shard', () => {
  const coordinator = new BiotechGenomicsTwoPhaseCoordinator([
    'genomics-primary',
    'biobank-replica',
  ]);
  coordinator.setParticipantVote('biobank-replica', 'TIMEOUT');
  coordinator.beginTransaction('gen-tx-3', ['replicate:chr17']);

  const prepared = coordinator.runPreparePhase();
  assert.equal(prepared.allReady, false);
  assert.equal(prepared.state, 'ABORT_PENDING');
  assert.equal(prepared.votes['biobank-replica'], 'TIMEOUT');
  assert.equal(coordinator.participants.get('biobank-replica').state, 'TIMEOUT');

  const finalized = coordinator.runCommitOrAbort();
  assert.equal(finalized.decision, 'ABORT');
  assert.equal(finalized.state, 'ABORTED');
  for (const shard of coordinator.participants.values()) {
    assert.equal(shard.state, 'ABORTED');
  }
});

test('WAL crash recovery is deterministic across BEGIN, PREPARE_OK, COMMIT, and COMMIT_END', () => {
  const coordinator = new BiotechGenomicsTwoPhaseCoordinator(['s1', 's2']);

  // Empty WAL recovers to INIT
  const emptyRec = coordinator.recoverFromWal();
  assert.equal(emptyRec.recoveredState, 'INIT');
  assert.equal(emptyRec.txId, null);

  // Crash after BEGIN (before Prepare) -> presumed ABORT
  coordinator.beginTransaction('gen-tx-4', ['op:a']);
  coordinator.simulateCrash();
  assert.throws(() => coordinator.runPreparePhase(), /crashed/i);
  const recAfterBegin = coordinator.recoverFromWal();
  assert.equal(recAfterBegin.recoveredState, 'ABORTED');
  assert.equal(recAfterBegin.txId, 'gen-tx-4');

  // Crash after PREPARE_OK (before COMMIT WAL record) -> presumed ABORT
  coordinator.beginTransaction('gen-tx-5', ['op:b']);
  coordinator.runPreparePhase();
  coordinator.simulateCrash();
  assert.throws(() => coordinator.runCommitOrAbort(), /crashed/i);
  const recBeforeCommit = coordinator.recoverFromWal();
  assert.equal(recBeforeCommit.recoveredState, 'ABORTED');
  assert.equal(coordinator.recoverFromWal().recoveredState, 'ABORTED');
  for (const shard of coordinator.participants.values()) {
    assert.equal(shard.state, 'ABORTED');
  }

  // Crash after COMMIT record (even before COMMIT_END) -> deterministic COMMITTED
  coordinator.beginTransaction('gen-tx-6', ['op:c']);
  coordinator.runPreparePhase();
  coordinator.wal.push({ seq: coordinator.wal.length + 1, txId: 'gen-tx-6', type: 'COMMIT' });
  coordinator.simulateCrash();
  const recAfterCommitRecord = coordinator.recoverFromWal();
  assert.equal(recAfterCommitRecord.recoveredState, 'COMMITTED');
  assert.equal(coordinator.recoverFromWal().recoveredState, 'COMMITTED');
  for (const shard of coordinator.participants.values()) {
    assert.equal(shard.state, 'COMMITTED');
  }

  // Crash after COMMIT_END -> deterministic COMMITTED
  coordinator.beginTransaction('gen-tx-7', ['op:d']);
  coordinator.runPreparePhase();
  coordinator.runCommitOrAbort();
  coordinator.simulateCrash();
  const recAfterCommitEnd = coordinator.recoverFromWal();
  assert.equal(recAfterCommitEnd.recoveredState, 'COMMITTED');
  for (const shard of coordinator.participants.values()) {
    assert.equal(shard.state, 'COMMITTED');
  }
});

test('reused transaction ID recovers from the latest BEGIN epoch without stale commit leakage', () => {
  const coordinator = new BiotechGenomicsTwoPhaseCoordinator(['s1', 's2']);

  coordinator.beginTransaction('reused-tx', ['first-run']);
  coordinator.runPreparePhase();
  coordinator.runCommitOrAbort();
  assert.equal(coordinator.state, 'COMMITTED');

  coordinator.beginTransaction('reused-tx', ['second-run']);
  coordinator.runPreparePhase();
  coordinator.simulateCrash();

  const rec = coordinator.recoverFromWal();
  assert.equal(rec.recoveredState, 'ABORTED');
  assert.deepEqual(coordinator.ops, ['second-run']);
});

test('enforces phase transition, input validation, and crash guards', () => {
  assert.throws(() => new BiotechGenomicsTwoPhaseCoordinator([]), /At least one/);
  assert.throws(() => new BiotechGenomicsTwoPhaseCoordinator(['s1', 's1']), /Duplicate/);

  const coordinator = new BiotechGenomicsTwoPhaseCoordinator(['s1', 's2']);
  assert.throws(() => coordinator.setParticipantVote('unknown', 'READY'), /Unknown participant/);
  assert.throws(() => coordinator.setParticipantVote('s1', 'MAYBE'), /Invalid vote policy/);
  assert.throws(() => coordinator.beginTransaction('   ', ['op']), /non-empty string/);
  assert.throws(() => coordinator.runPreparePhase(), /No active transaction/);
  assert.throws(() => coordinator.runCommitOrAbort(), /No active transaction/);

  const ops = ['op1'];
  coordinator.beginTransaction('tx-guard', ops);
  ops.push('mutated');
  assert.deepEqual(coordinator.ops, ['op1']);

  assert.throws(() => coordinator.runCommitOrAbort(), /Cannot run commit\/abort/);
  const prep = coordinator.runPreparePhase();
  prep.votes.s1 = 'VOTE_ABORT';
  assert.equal(coordinator.lastVotes.s1, 'VOTE_COMMIT');
  assert.throws(() => coordinator.runPreparePhase(), /Cannot run prepare phase/);

  coordinator.simulateCrash();
  assert.throws(() => coordinator.beginTransaction('tx-next', ['op2']), /crashed/i);
});

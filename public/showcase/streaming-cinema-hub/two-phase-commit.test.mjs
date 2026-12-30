import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PARTICIPANTS,
  StreamingCinemaHubTwoPhaseCoordinator,
} from './two-phase-commit.js';

test('unanimous commit transitions coordinator and all shards to COMMITTED with full WAL sequence', () => {
  const coord = new StreamingCinemaHubTwoPhaseCoordinator(DEFAULT_PARTICIPANTS);

  const beginRes = coord.beginTransaction('cine-tx-1001', [
    'UPDATE title_license=4K_HDR',
    'DEBIT ticket_credits=1',
    'PUBLISH watch_party_manifest=v42',
  ]);
  assert.equal(beginRes.txId, 'cine-tx-1001');
  assert.equal(beginRes.state, 'INIT');
  assert.equal(beginRes.ops.length, 3);

  const prep = coord.runPreparePhase();
  assert.equal(prep.allReady, true);
  assert.equal(prep.state, 'PREPARED');
  assert.deepEqual(prep.votes, {
    'catalog-shard': 'VOTE_COMMIT',
    'billing-shard': 'VOTE_COMMIT',
    'playback-cdn': 'VOTE_COMMIT',
  });
  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, 'PREPARED');
    assert.equal(shard.lastVote, 'VOTE_COMMIT');
  }

  const finalRes = coord.runCommitOrAbort();
  assert.equal(finalRes.decision, 'COMMIT');
  assert.equal(finalRes.state, 'COMMITTED');
  assert.equal(coord.state, 'COMMITTED');
  assert.equal(coord.decision, 'COMMIT');
  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, 'COMMITTED');
  }

  assert.deepEqual(
    coord.wal.map((entry) => entry.type),
    ['BEGIN', 'PREPARE_OK', 'COMMIT', 'COMMIT_END']
  );
  assert.deepEqual(
    coord.wal.map((entry) => entry.seq),
    [1, 2, 3, 4]
  );
});

test('single-participant abort forces atomic ABORT across all shards including ready voters', () => {
  const coord = new StreamingCinemaHubTwoPhaseCoordinator([
    'catalog-shard',
    'billing-shard',
    'playback-cdn',
  ]);
  coord.setParticipantVote('billing-shard', 'ABORT');

  coord.beginTransaction('cine-tx-1002', ['DEBIT ticket_credits=1']);
  const prep = coord.runPreparePhase();
  assert.equal(prep.allReady, false);
  assert.equal(prep.state, 'ABORT_PENDING');
  assert.equal(prep.votes['catalog-shard'], 'VOTE_COMMIT');
  assert.equal(prep.votes['billing-shard'], 'VOTE_ABORT');
  assert.equal(prep.votes['playback-cdn'], 'VOTE_COMMIT');

  const finalRes = coord.runCommitOrAbort();
  assert.equal(finalRes.decision, 'ABORT');
  assert.equal(finalRes.state, 'ABORTED');
  assert.equal(coord.state, 'ABORTED');
  assert.equal(coord.decision, 'ABORT');
  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, 'ABORTED');
  }

  assert.deepEqual(
    coord.wal.map((entry) => entry.type),
    ['BEGIN', 'PREPARE_FAIL', 'ABORT', 'ABORT_END']
  );
});

test('timeout participant aborts safely without committing ready shards', () => {
  const coord = new StreamingCinemaHubTwoPhaseCoordinator([
    'catalog-shard',
    'billing-shard',
    'playback-cdn',
  ]);
  coord.setParticipantVote('playback-cdn', 'TIMEOUT');

  coord.beginTransaction('cine-tx-1003', 'PUBLISH watch_party_manifest=v43');
  const prep = coord.runPreparePhase();
  assert.equal(prep.allReady, false);
  assert.equal(prep.state, 'ABORT_PENDING');
  assert.equal(prep.votes['playback-cdn'], 'TIMEOUT');
  assert.equal(coord.participants.get('playback-cdn').state, 'TIMEOUT');
  assert.equal(coord.participants.get('catalog-shard').state, 'PREPARED');

  const finalRes = coord.runCommitOrAbort();
  assert.equal(finalRes.decision, 'ABORT');
  assert.equal(finalRes.state, 'ABORTED');
  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, 'ABORTED');
  }
});

test('WAL crash recovery deterministically applies presumed abort and redo commit semantics', () => {
  const coord = new StreamingCinemaHubTwoPhaseCoordinator(['s1', 's2', 's3']);

  // Empty WAL recovers cleanly to INIT
  const emptyRecovery = coord.recoverFromWal();
  assert.equal(emptyRecovery.recoveredState, 'INIT');
  assert.equal(emptyRecovery.txId, null);
  assert.equal(emptyRecovery.replayedEntries, 0);

  // Crash after BEGIN (before PREPARE) -> ABORTED
  coord.beginTransaction('tx-begin-crash', ['op-begin']);
  coord.simulateCrash();
  assert.throws(() => coord.runPreparePhase(), /crashed/i);
  const recBegin = coord.recoverFromWal();
  assert.equal(recBegin.txId, 'tx-begin-crash');
  assert.equal(recBegin.recoveredState, 'ABORTED');
  assert.equal(coord.crashed, false);

  // Crash after PREPARE_OK (before COMMIT record flushed) -> presumed ABORTED
  coord.beginTransaction('tx-prepare-crash', ['op-prep']);
  coord.runPreparePhase();
  coord.simulateCrash();
  assert.throws(() => coord.runCommitOrAbort(), /crashed/i);
  const recPrep = coord.recoverFromWal();
  assert.equal(recPrep.txId, 'tx-prepare-crash');
  assert.equal(recPrep.recoveredState, 'ABORTED');
  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, 'ABORTED');
  }

  // Crash after COMMIT record (even before COMMIT_END) -> redo COMMITTED
  const partialCommitWal = [
    { seq: 1, txId: 'tx-partial-commit', type: 'BEGIN', ops: ['op-a'] },
    {
      seq: 2,
      txId: 'tx-partial-commit',
      type: 'PREPARE_OK',
      votes: { s1: 'VOTE_COMMIT', s2: 'VOTE_COMMIT', s3: 'VOTE_COMMIT' },
    },
    { seq: 3, txId: 'tx-partial-commit', type: 'COMMIT' },
    { seq: 4, txId: 'tx-partial-commit', type: 'CRASH' },
  ];
  const freshCoord = new StreamingCinemaHubTwoPhaseCoordinator(['s1', 's2', 's3']);
  const recPartialCommit = freshCoord.recoverFromWal(partialCommitWal);
  assert.equal(recPartialCommit.txId, 'tx-partial-commit');
  assert.equal(recPartialCommit.recoveredState, 'COMMITTED');
  assert.equal(freshCoord.decision, 'COMMIT');
  assert.deepEqual(freshCoord.ops, ['op-a']);
  for (const shard of freshCoord.participants.values()) {
    assert.equal(shard.state, 'COMMITTED');
    assert.equal(shard.lastVote, 'VOTE_COMMIT');
  }

  // Recovery is idempotent when invoked repeatedly
  const repeatRecovery = freshCoord.recoverFromWal();
  assert.equal(repeatRecovery.recoveredState, 'COMMITTED');
  assert.equal(repeatRecovery.txId, 'tx-partial-commit');

  // Crash after COMMIT_END -> COMMITTED, then subsequent uncommitted tx -> ABORTED (no state leak)
  coord.beginTransaction('tx-committed', ['op-commit']);
  coord.runPreparePhase();
  coord.runCommitOrAbort();
  coord.simulateCrash();
  assert.equal(coord.recoverFromWal().recoveredState, 'COMMITTED');

  coord.beginTransaction('tx-next-uncommitted', ['op-next']);
  coord.simulateCrash();
  const recNext = coord.recoverFromWal();
  assert.equal(recNext.txId, 'tx-next-uncommitted');
  assert.equal(recNext.recoveredState, 'ABORTED');
});

test('reusing a previously committed txId in a new crashed attempt recovers to ABORTED', () => {
  const coord = new StreamingCinemaHubTwoPhaseCoordinator(DEFAULT_PARTICIPANTS);
  coord.beginTransaction('cine-tx-reused', ['op-first']);
  coord.runPreparePhase();
  coord.runCommitOrAbort();
  assert.equal(coord.state, 'COMMITTED');

  // Re-begin same txId, then crash before COMMIT is logged
  coord.beginTransaction('cine-tx-reused', ['op-second']);
  coord.runPreparePhase();
  coord.simulateCrash();

  const rec = coord.recoverFromWal();
  assert.equal(rec.txId, 'cine-tx-reused');
  assert.equal(rec.recoveredState, 'ABORTED');
  assert.equal(rec.decision, 'ABORT');
  assert.deepEqual(coord.ops, ['op-second']);
  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, 'ABORTED');
  }
});

test('conflicting WAL entries containing both COMMIT and ABORT safely resolve to ABORTED', () => {
  const coord = new StreamingCinemaHubTwoPhaseCoordinator(['s1', 's2']);
  const conflictedWal = [
    { seq: 1, txId: 'tx-conflict', type: 'BEGIN', ops: ['op-1'] },
    { seq: 2, txId: 'tx-conflict', type: 'COMMIT' },
    { seq: 3, txId: 'tx-conflict', type: 'ABORT' },
  ];
  const rec = coord.recoverFromWal(conflictedWal);
  assert.equal(rec.recoveredState, 'ABORTED');
  assert.equal(rec.decision, 'ABORT');
});

test('enforces validation guards, phase ordering, and defensive state copying', () => {
  assert.throws(() => new StreamingCinemaHubTwoPhaseCoordinator([]), /at least one/i);
  assert.throws(() => new StreamingCinemaHubTwoPhaseCoordinator(['s1', 's1']), /duplicate/i);
  assert.throws(() => new StreamingCinemaHubTwoPhaseCoordinator(['   ']), /non-empty/i);

  const coord = new StreamingCinemaHubTwoPhaseCoordinator(['s1', 's2']);
  assert.throws(() => coord.setParticipantVote('missing', 'READY'), /unknown/i);
  assert.throws(() => coord.setParticipantVote('s1', 'MAYBE'), /invalid/i);
  assert.throws(() => coord.beginTransaction('   ', ['op']), /non-empty/i);
  assert.throws(() => coord.runPreparePhase(), /no active transaction/i);
  assert.throws(() => coord.runCommitOrAbort(), /no active transaction/i);

  const opsInput = ['UPDATE a=1'];
  const begun = coord.beginTransaction('tx-guard', opsInput);
  opsInput.push('MUTATED_EXTERNAL');
  begun.ops.push('MUTATED_RETURN');
  assert.deepEqual(coord.ops, ['UPDATE a=1']);
  assert.deepEqual(coord.wal[0].ops, ['UPDATE a=1']);

  assert.throws(() => coord.runCommitOrAbort(), /prepare phase/i);

  const prep = coord.runPreparePhase();
  prep.votes.s1 = 'TAMPERED';
  assert.equal(coord.lastVotes.s1, 'VOTE_COMMIT');
  assert.equal(coord.wal[1].votes.s1, 'VOTE_COMMIT');
  assert.throws(() => coord.runPreparePhase(), /cannot run prepare/i);

  coord.runCommitOrAbort();
  assert.throws(() => coord.runCommitOrAbort(), /cannot finalize/i);

  const snap = coord.getSnapshot();
  snap.ops.push('SNAP_MUTATION');
  snap.wal[0].type = 'CORRUPTED';
  assert.deepEqual(coord.ops, ['UPDATE a=1']);
  assert.equal(coord.wal[0].type, 'BEGIN');

  coord.reset();
  assert.equal(coord.txId, null);
  assert.equal(coord.state, 'INIT');
  assert.equal(coord.wal.length, 0);
});

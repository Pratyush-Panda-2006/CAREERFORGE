import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PARTICIPANTS,
  VrMetaverseHubTwoPhaseCoordinator,
} from './two-phase-commit.js';

test('unanimous commit transitions coordinator and all shards to COMMITTED with applied ops', () => {
  const coord = new VrMetaverseHubTwoPhaseCoordinator([
    'world-scene-shard',
    'avatar-ledger-shard',
    'spatial-audio-shard',
  ]);

  const begin = coord.beginTransaction('tx-commit-1', [
    'mint:relic-orbital-7',
    'sync:lobby-east',
  ]);
  assert.equal(begin.txId, 'tx-commit-1');
  assert.equal(begin.state, 'INIT');

  const prep = coord.runPreparePhase();
  assert.equal(prep.allReady, true);
  assert.equal(prep.state, 'PREPARED');
  assert.deepEqual(prep.votes, {
    'world-scene-shard': 'VOTE_COMMIT',
    'avatar-ledger-shard': 'VOTE_COMMIT',
    'spatial-audio-shard': 'VOTE_COMMIT',
  });

  const decision = coord.runCommitOrAbort();
  assert.equal(decision.decision, 'COMMIT');
  assert.equal(decision.state, 'COMMITTED');
  assert.equal(coord.state, 'COMMITTED');

  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, 'COMMITTED');
    assert.equal(shard.version, 1);
    assert.deepEqual(shard.appliedOps, ['mint:relic-orbital-7', 'sync:lobby-east']);
    assert.deepEqual(shard.preparedOps, []);
  }

  assert.deepEqual(
    coord.wal.map((entry) => entry.type),
    ['BEGIN', 'PREPARE_OK', 'COMMIT', 'COMMIT_END'],
  );
});

test('single-participant abort enforces atomic ABORT across all shards', () => {
  const coord = new VrMetaverseHubTwoPhaseCoordinator([
    'world-scene-shard',
    'avatar-ledger-shard',
    'spatial-audio-shard',
  ]);
  coord.setParticipantVote('avatar-ledger-shard', 'ABORT');

  coord.beginTransaction('tx-abort-1', 'transfer:avatar-neo->avatar-luna');
  const prep = coord.runPreparePhase();
  assert.equal(prep.allReady, false);
  assert.equal(prep.state, 'ABORT_PENDING');
  assert.equal(prep.votes['world-scene-shard'], 'VOTE_COMMIT');
  assert.equal(prep.votes['avatar-ledger-shard'], 'VOTE_ABORT');
  assert.equal(prep.votes['spatial-audio-shard'], 'VOTE_COMMIT');

  const decision = coord.runCommitOrAbort();
  assert.equal(decision.decision, 'ABORT');
  assert.equal(decision.state, 'ABORTED');

  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, 'ABORTED');
    assert.equal(shard.version, 0);
    assert.deepEqual(shard.appliedOps, []);
    assert.deepEqual(shard.preparedOps, []);
  }

  assert.deepEqual(
    coord.wal.map((entry) => entry.type),
    ['BEGIN', 'PREPARE_FAIL', 'ABORT', 'ABORT_END'],
  );
});

test('timeout vote aborts safely with presumed-abort atomicity', () => {
  const coord = new VrMetaverseHubTwoPhaseCoordinator(['shard-alpha', 'shard-beta']);
  coord.setParticipantVote('shard-beta', 'TIMEOUT');

  coord.beginTransaction('tx-timeout-1', ['spawn:stage-arena']);
  const prep = coord.runPreparePhase();
  assert.equal(prep.allReady, false);
  assert.equal(prep.votes['shard-alpha'], 'VOTE_COMMIT');
  assert.equal(prep.votes['shard-beta'], 'TIMEOUT');
  assert.equal(coord.participants.get('shard-beta').state, 'TIMEOUT');

  const res = coord.runCommitOrAbort();
  assert.equal(res.decision, 'ABORT');
  assert.equal(res.state, 'ABORTED');

  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, 'ABORTED');
    assert.equal(shard.version, 0);
    assert.deepEqual(shard.appliedOps, []);
  }
});

test('WAL crash recovery deterministically aborts before COMMIT record is durable', () => {
  const coord = new VrMetaverseHubTwoPhaseCoordinator(DEFAULT_PARTICIPANTS);

  // Crash right after BEGIN (INIT).
  coord.beginTransaction('tx-crash-init', ['op-init']);
  coord.simulateCrash();
  const initRec = coord.recoverFromWal();
  assert.equal(initRec.recoveredState, 'ABORTED');
  assert.equal(initRec.decision, 'ABORT');
  assert.equal(initRec.txId, 'tx-crash-init');
  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, 'ABORTED');
    assert.equal(shard.version, 0);
  }

  // Crash after PREPARE_OK before decision record is appended.
  coord.beginTransaction('tx-crash-prepared', ['op-prepared']);
  coord.runPreparePhase();
  coord.simulateCrash('POWER_LOSS');
  assert.throws(() => coord.runCommitOrAbort(), /crashed/i);

  const prepRec = coord.recoverFromWal();
  assert.equal(prepRec.recoveredState, 'ABORTED');
  assert.equal(prepRec.decision, 'ABORT');
  assert.equal(prepRec.txId, 'tx-crash-prepared');
  assert.equal(prepRec.alreadyFinalized, false);
  assert.equal(coord.crashed, false);

  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, 'ABORTED');
    assert.equal(shard.version, 0);
    assert.deepEqual(shard.appliedOps, []);
  }
});

test('WAL crash recovery deterministically finishes COMMIT on fresh coordinator and stays idempotent', () => {
  const primary = new VrMetaverseHubTwoPhaseCoordinator(DEFAULT_PARTICIPANTS);
  primary.beginTransaction('tx-committed-1', ['op-1']);
  primary.runPreparePhase();
  primary.runCommitOrAbort();

  // Crash mid-commit after COMMIT reaches WAL, before COMMIT_END or shard application.
  primary.beginTransaction('tx-mid-commit-2', ['op-2a', 'op-2b']);
  primary.runPreparePhase();
  primary.simulateCrashAfterCommitLog();

  const persistedWal = primary.getWalSnapshot();
  assert.equal(persistedWal.some((entry) => entry.type === 'COMMIT_END' && entry.txId === 'tx-mid-commit-2'), false);

  const restarted = new VrMetaverseHubTwoPhaseCoordinator(DEFAULT_PARTICIPANTS);
  const firstRecovery = restarted.recoverFromWal(persistedWal);
  assert.equal(firstRecovery.recoveredState, 'COMMITTED');
  assert.equal(firstRecovery.decision, 'COMMIT');
  assert.equal(firstRecovery.txId, 'tx-mid-commit-2');
  assert.equal(firstRecovery.alreadyFinalized, false);

  for (const shard of restarted.participants.values()) {
    assert.equal(shard.state, 'COMMITTED');
    assert.equal(shard.version, 2);
    assert.deepEqual(shard.appliedOps, ['op-1', 'op-2a', 'op-2b']);
  }

  // Re-running recovery must be completely idempotent (no duplicate appliedOps or versions).
  const secondRecovery = restarted.recoverFromWal();
  assert.equal(secondRecovery.recoveredState, 'COMMITTED');
  assert.equal(secondRecovery.txId, 'tx-mid-commit-2');
  for (const shard of restarted.participants.values()) {
    assert.equal(shard.version, 2);
    assert.deepEqual(shard.appliedOps, ['op-1', 'op-2a', 'op-2b']);
  }
});

test('empty WAL recovery safely resets to INIT and conflicting WAL prefers abort', () => {
  const emptyCoord = new VrMetaverseHubTwoPhaseCoordinator(['s1', 's2']);
  emptyCoord.simulateCrash();
  const emptyRec = emptyCoord.recoverFromWal();
  assert.equal(emptyRec.recoveredState, 'INIT');
  assert.equal(emptyRec.txId, null);
  assert.equal(emptyCoord.crashed, false);

  const conflictCoord = new VrMetaverseHubTwoPhaseCoordinator(['s1', 's2']);
  const conflictWal = [
    { seq: 1, txId: 'tx-conflict', type: 'BEGIN', ops: ['mut-1'] },
    { seq: 2, txId: 'tx-conflict', type: 'COMMIT' },
    { seq: 3, txId: 'tx-conflict', type: 'ABORT' },
  ];
  const conflictRec = conflictCoord.recoverFromWal(conflictWal);
  assert.equal(conflictRec.recoveredState, 'ABORTED');
  assert.equal(conflictRec.decision, 'ABORT');
  for (const shard of conflictCoord.participants.values()) {
    assert.equal(shard.state, 'ABORTED');
    assert.deepEqual(shard.appliedOps, []);
  }
});

test('state-machine guardrails and input validation prevent invalid transitions', () => {
  assert.throws(() => new VrMetaverseHubTwoPhaseCoordinator([]));
  assert.throws(() => new VrMetaverseHubTwoPhaseCoordinator(['s1', 's1']));

  const coord = new VrMetaverseHubTwoPhaseCoordinator(['s1', 's2']);
  assert.throws(() => coord.setParticipantVote('unknown', 'READY'));
  assert.throws(() => coord.setParticipantVote('s1', 'INVALID'));
  assert.throws(() => coord.beginTransaction('   '));
  assert.throws(() => coord.runPreparePhase());
  assert.throws(() => coord.runCommitOrAbort());

  coord.beginTransaction('tx-order', ['  op-a  ', '', 'op-b']);
  assert.throws(() => coord.runCommitOrAbort(), /Prepare/i);
  coord.runPreparePhase();
  assert.throws(() => coord.runPreparePhase(), /Cannot run Prepare/i);
  coord.runCommitOrAbort();
  assert.throws(() => coord.runCommitOrAbort(), /Cannot finalize/i);

  assert.deepEqual(coord.ops, ['op-a', 'op-b']);
});

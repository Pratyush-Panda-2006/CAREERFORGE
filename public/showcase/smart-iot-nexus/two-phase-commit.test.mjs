import test from 'node:test';
import assert from 'node:assert/strict';
import { SmartIotNexusTwoPhaseCoordinator } from './two-phase-commit.js';

test('unanimous commit transitions coordinator and all participant shards to COMMITTED', () => {
  const coord = new SmartIotNexusTwoPhaseCoordinator([
    'sensor-shard',
    'actuator-shard',
    'registry-shard',
  ]);

  const started = coord.beginTransaction('tx-commit-1', [
    'SET sensor:temp=75C',
    'ACTUATE fan=HIGH',
  ]);
  assert.equal(started.txId, 'tx-commit-1');
  assert.equal(started.state, 'INIT');

  const prepared = coord.runPreparePhase();
  assert.equal(prepared.allReady, true);
  assert.equal(prepared.state, 'PREPARED');
  assert.deepEqual(prepared.votes, {
    'sensor-shard': 'VOTE_COMMIT',
    'actuator-shard': 'VOTE_COMMIT',
    'registry-shard': 'VOTE_COMMIT',
  });
  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, 'PREPARED');
  }

  const decided = coord.runCommitOrAbort();
  assert.equal(decided.decision, 'COMMIT');
  assert.equal(decided.state, 'COMMITTED');
  assert.equal(coord.state, 'COMMITTED');
  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, 'COMMITTED');
  }

  assert.deepEqual(
    coord.wal.map((entry) => entry.type),
    ['BEGIN', 'PREPARE_OK', 'COMMIT', 'COMMIT_END'],
  );
  assert.deepEqual(
    coord.wal.map((entry) => entry.seq),
    [1, 2, 3, 4],
  );
});

test('single-participant abort forces atomic ABORT across all shards', () => {
  const coord = new SmartIotNexusTwoPhaseCoordinator(['s1', 's2', 's3']);
  coord.setParticipantVote('s2', 'ABORT');

  coord.beginTransaction('tx-abort-1', ['WRITE config:threshold=90']);
  const prepared = coord.runPreparePhase();
  assert.equal(prepared.allReady, false);
  assert.equal(prepared.state, 'ABORT_PENDING');
  assert.equal(prepared.votes.s1, 'VOTE_COMMIT');
  assert.equal(prepared.votes.s2, 'VOTE_ABORT');
  assert.equal(prepared.votes.s3, 'VOTE_COMMIT');

  const decided = coord.runCommitOrAbort();
  assert.equal(decided.decision, 'ABORT');
  assert.equal(decided.state, 'ABORTED');
  assert.equal(coord.state, 'ABORTED');

  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, 'ABORTED');
  }

  assert.deepEqual(
    coord.wal.map((entry) => entry.type),
    ['BEGIN', 'PREPARE_FAIL', 'ABORT', 'ABORT_END'],
  );
});

test('timeout abort safety prevents partial commit when any participant times out', () => {
  const coord = new SmartIotNexusTwoPhaseCoordinator(['edge-a', 'edge-b', 'edge-c']);
  coord.setParticipantVote('edge-b', 'TIMEOUT');

  coord.beginTransaction('tx-timeout-1', ['ACTUATE valve:main=SHUT']);
  const prepared = coord.runPreparePhase();
  assert.equal(prepared.allReady, false);
  assert.equal(prepared.state, 'ABORT_PENDING');
  assert.equal(prepared.votes['edge-b'], 'TIMEOUT');
  assert.equal(coord.participants.get('edge-b').state, 'TIMEOUT');
  assert.equal(coord.participants.get('edge-a').state, 'PREPARED');

  const decided = coord.runCommitOrAbort();
  assert.equal(decided.decision, 'ABORT');
  assert.equal(decided.state, 'ABORTED');

  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, 'ABORTED');
  }
});

test('WAL crash recovery deterministically applies presumed abort before COMMIT log', () => {
  const coord = new SmartIotNexusTwoPhaseCoordinator(['s1', 's2']);

  // Crash right after BEGIN (before Prepare).
  coord.beginTransaction('tx-crash-begin', ['op-1']);
  coord.simulateCrash('AFTER_BEGIN');
  assert.equal(coord.crashed, true);
  assert.equal(coord.state, 'CRASHED');
  const recAfterBegin = coord.recoverFromWal();
  assert.equal(recAfterBegin.txId, 'tx-crash-begin');
  assert.equal(recAfterBegin.recoveredState, 'ABORTED');
  assert.equal(recAfterBegin.action, 'UNDO_ABORT');
  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, 'ABORTED');
  }

  // Crash after PREPARE_OK (before COMMIT is written to WAL).
  coord.beginTransaction('tx-crash-prep', ['op-2']);
  coord.runPreparePhase();
  coord.simulateCrash('BEFORE_COMMIT_WAL');
  const recAfterPrepare = coord.recoverFromWal();
  assert.equal(recAfterPrepare.txId, 'tx-crash-prep');
  assert.equal(recAfterPrepare.recoveredState, 'ABORTED');
  assert.equal(recAfterPrepare.action, 'UNDO_ABORT');
  assert.equal(coord.state, 'ABORTED');
  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, 'ABORTED');
  }

  // Repeated recovery without a new crash must not append duplicate recovery entries.
  const walLengthBeforeRepeat = coord.wal.length;
  const repeatAfterPrepare = coord.recoverFromWal();
  assert.equal(repeatAfterPrepare.recoveredState, 'ABORTED');
  assert.equal(coord.wal.length, walLengthBeforeRepeat);
});

test('WAL crash recovery deterministically redoes COMMIT after durable COMMIT record', () => {
  const coord = new SmartIotNexusTwoPhaseCoordinator(['s1', 's2', 's3']);

  coord.beginTransaction('tx-crash-post-wal', ['UPDATE fw=4.2']);
  coord.runPreparePhase();
  const crashedResult = coord.runCommitOrAbort({ crashAfterWalLog: true });
  assert.equal(crashedResult.crashed, true);
  assert.equal(crashedResult.durableDecisionLogged, true);
  assert.equal(coord.state, 'CRASHED');

  // Participants remain in-doubt PREPARED until recovery replays durable COMMIT.
  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, 'PREPARED');
  }

  const walCopy = coord.wal.map((entry) => ({ ...entry }));
  const firstRecovery = coord.recoverFromWal();
  assert.equal(firstRecovery.txId, 'tx-crash-post-wal');
  assert.equal(firstRecovery.recoveredState, 'COMMITTED');
  assert.equal(firstRecovery.action, 'REDO_COMMIT');
  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, 'COMMITTED');
  }

  // Calling recoverFromWal again on the same coordinator stays deterministic.
  const secondRecovery = coord.recoverFromWal();
  assert.equal(secondRecovery.recoveredState, 'COMMITTED');
  assert.equal(secondRecovery.txId, 'tx-crash-post-wal');

  // Replaying the captured WAL on a brand-new coordinator instance produces identical state.
  const freshCoord = new SmartIotNexusTwoPhaseCoordinator(['s1', 's2', 's3']);
  const replayed = freshCoord.recoverFromWal(walCopy);
  assert.equal(replayed.recoveredState, 'COMMITTED');
  assert.equal(replayed.txId, 'tx-crash-post-wal');
  assert.equal(freshCoord.state, 'COMMITTED');
  assert.deepEqual(freshCoord.ops, ['UPDATE fw=4.2']);
  for (const shard of freshCoord.participants.values()) {
    assert.equal(shard.state, 'COMMITTED');
  }
});

test('WAL recovery handles empty logs, missing PREPARE_OK, and conflicting decision records safely', () => {
  const emptyCoord = new SmartIotNexusTwoPhaseCoordinator(['s1', 's2']);
  const emptyRecovery = emptyCoord.recoverFromWal();
  assert.equal(emptyRecovery.recoveredState, 'INIT');
  assert.equal(emptyRecovery.txId, null);
  assert.equal(emptyRecovery.action, 'NOOP');

  // COMMIT without PREPARE_OK must not commit.
  const forged = new SmartIotNexusTwoPhaseCoordinator(['s1', 's2']);
  const forgedRec = forged.recoverFromWal([
    { seq: 1, txId: 'tx-forged', type: 'BEGIN', ops: ['bad'], durable: true },
    { seq: 2, txId: 'tx-forged', type: 'COMMIT', durable: true },
  ]);
  assert.equal(forgedRec.recoveredState, 'ABORTED');

  // Conflicting ABORT + COMMIT resolves safely to ABORTED.
  const conflict = new SmartIotNexusTwoPhaseCoordinator(['s1', 's2']);
  const conflictRec = conflict.recoverFromWal([
    { seq: 1, txId: 'tx-conflict', type: 'BEGIN', ops: ['x'], durable: true },
    { seq: 2, txId: 'tx-conflict', type: 'PREPARE_OK', durable: true },
    { seq: 3, txId: 'tx-conflict', type: 'COMMIT', durable: true },
    { seq: 4, txId: 'tx-conflict', type: 'ABORT', durable: true },
  ]);
  assert.equal(conflictRec.recoveredState, 'ABORTED');
});

test('protocol guards reject invalid transitions, crashed operations, and bad inputs', () => {
  assert.throws(() => new SmartIotNexusTwoPhaseCoordinator([]));
  assert.throws(() => new SmartIotNexusTwoPhaseCoordinator(['dup', 'dup']));
  assert.throws(() => new SmartIotNexusTwoPhaseCoordinator(['__proto__']));

  const coord = new SmartIotNexusTwoPhaseCoordinator(['s1', 's2']);
  assert.throws(() => coord.runPreparePhase());
  assert.throws(() => coord.runCommitOrAbort());
  assert.throws(() => coord.beginTransaction('   ', ['op']));
  assert.throws(() => coord.setParticipantVote('missing', 'READY'));
  assert.throws(() => coord.setParticipantVote('s1', 'MAYBE'));

  coord.beginTransaction('tx-guard-1', ['op-1']);
  assert.throws(() => coord.runCommitOrAbort());

  coord.runPreparePhase();
  assert.throws(() => coord.runPreparePhase());

  coord.runCommitOrAbort();
  assert.throws(() => coord.runCommitOrAbort());

  coord.simulateCrash();
  assert.throws(() => coord.beginTransaction('tx-while-crashed', ['op']));
  assert.throws(() => coord.runPreparePhase());
  assert.throws(() => coord.runCommitOrAbort());

  coord.recoverFromWal();
  assert.equal(coord.crashed, false);
  assert.equal(coord.state, 'COMMITTED');
});

test('multi-transaction stats and reset behave consistently', () => {
  const coord = new SmartIotNexusTwoPhaseCoordinator(['s1', 's2']);

  coord.beginTransaction('tx-1', ['a']);
  coord.runPreparePhase();
  coord.runCommitOrAbort();

  coord.setParticipantVote('s2', 'ABORT');
  coord.beginTransaction('tx-2', ['b']);
  coord.runPreparePhase();
  coord.runCommitOrAbort();

  coord.setParticipantVote('s2', 'READY');
  coord.beginTransaction('tx-3', ['c']);
  coord.runPreparePhase();
  coord.simulateCrash();
  coord.recoverFromWal();

  assert.deepEqual(coord.getStats(), {
    totalTransactions: 3,
    committed: 1,
    aborted: 2,
    crashes: 1,
    recoveries: 1,
    walLength: 12,
  });

  coord.reset();
  assert.equal(coord.wal.length, 0);
  assert.equal(coord.state, 'INIT');
  assert.equal(coord.txId, null);
  assert.equal(coord.getStats().totalTransactions, 0);
});

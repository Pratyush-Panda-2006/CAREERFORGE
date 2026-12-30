import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AerospaceOrbiterTwoPhaseCoordinator,
  DEFAULT_PARTICIPANTS,
  STATES,
} from './two-phase-commit.js';

test('unanimous commit transitions coordinator and all shards to COMMITTED', () => {
  const coord = new AerospaceOrbiterTwoPhaseCoordinator([
    'propulsion-bus',
    'attitude-guidance',
    'telemetry-vault',
  ]);

  const tx = coord.beginTransaction('ORB-TX-1', [
    'propulsion-bus:burn(+14.2m/s)',
    'attitude-guidance:slew(+3.5deg)',
  ]);
  assert.equal(tx.txId, 'ORB-TX-1');
  assert.equal(tx.state, STATES.INIT);

  const prep = coord.runPreparePhase();
  assert.equal(prep.allReady, true);
  assert.equal(prep.state, STATES.PREPARED);
  assert.deepEqual(prep.votes, {
    'propulsion-bus': 'VOTE_COMMIT',
    'attitude-guidance': 'VOTE_COMMIT',
    'telemetry-vault': 'VOTE_COMMIT',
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

test('single-participant abort enforces atomic ABORT across all shards', () => {
  const coord = new AerospaceOrbiterTwoPhaseCoordinator(['s1', 's2', 's3']);
  coord.setParticipantVote('s2', 'ABORT');
  coord.beginTransaction('ORB-TX-ABORT', ['burn:delta-v']);

  const prep = coord.runPreparePhase();
  assert.equal(prep.allReady, false);
  assert.equal(prep.state, STATES.ABORT_PENDING);
  assert.equal(prep.votes.s1, 'VOTE_COMMIT');
  assert.equal(prep.votes.s2, 'VOTE_ABORT');
  assert.equal(prep.votes.s3, 'VOTE_COMMIT');

  const decision = coord.runCommitOrAbort();
  assert.equal(decision.decision, 'ABORT');
  assert.equal(decision.state, STATES.ABORTED);
  assert.equal(coord.state, STATES.ABORTED);
  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, STATES.ABORTED);
  }

  assert.deepEqual(
    coord.wal.map((entry) => entry.type),
    ['BEGIN', 'PREPARE_FAIL', 'ABORT', 'ABORT_END']
  );
});

test('timeout participant aborts safely without partial commits', () => {
  const coord = new AerospaceOrbiterTwoPhaseCoordinator(['s1', 's2', 's3']);
  coord.setParticipantVote('s3', 'TIMEOUT');
  coord.beginTransaction('ORB-TX-TIMEOUT', ['ephemeris:sync']);

  const prep = coord.runPreparePhase();
  assert.equal(prep.allReady, false);
  assert.equal(prep.state, STATES.ABORT_PENDING);
  assert.equal(prep.votes.s3, 'TIMEOUT');
  assert.equal(coord.participants.get('s3').state, STATES.TIMEOUT);

  const decision = coord.runCommitOrAbort();
  assert.equal(decision.decision, 'ABORT');
  assert.equal(decision.state, STATES.ABORTED);
  assert.equal(coord.state, STATES.ABORTED);
  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, STATES.ABORTED);
  }
});

test('WAL crash recovery deterministically applies presumed abort and roll-forward commit', () => {
  const coord = new AerospaceOrbiterTwoPhaseCoordinator(DEFAULT_PARTICIPANTS);

  // Empty WAL recovers cleanly to INIT
  const emptyRec = coord.recoverFromWal();
  assert.equal(emptyRec.txId, null);
  assert.equal(emptyRec.recoveredState, STATES.INIT);

  // Crash in INIT before prepare -> presumed ABORT
  coord.beginTransaction('ORB-TX-INIT-CRASH', ['op-init']);
  coord.simulateCrash('power_loss');
  const recInit = coord.recoverFromWal();
  assert.equal(recInit.txId, 'ORB-TX-INIT-CRASH');
  assert.equal(recInit.recoveredState, STATES.ABORTED);
  assert.equal(recInit.rolledForward, false);
  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, STATES.ABORTED);
  }

  // Crash after PREPARE_OK (before durable COMMIT) -> presumed ABORT
  coord.beginTransaction('ORB-TX-PREP-CRASH', ['op-prep']);
  coord.runPreparePhase();
  coord.simulateCrash('bus_brownout');
  assert.throws(() => coord.runCommitOrAbort(), /Coordinator crashed/);
  const recPrep = coord.recoverFromWal();
  assert.equal(recPrep.txId, 'ORB-TX-PREP-CRASH');
  assert.equal(recPrep.recoveredState, STATES.ABORTED);
  assert.equal(recPrep.rolledForward, false);
  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, STATES.ABORTED);
  }

  // Crash after durable COMMIT record written to WAL, before shard ACKs -> roll-forward COMMIT
  coord.beginTransaction('ORB-TX-MID-COMMIT', ['op-mid-commit']);
  coord.runPreparePhase();
  const midCrash = coord.runCommitOrAbort({ crashAfterWalDecision: true });
  assert.equal(midCrash.crashed, true);
  assert.equal(midCrash.participantsPendingAck, true);
  assert.equal(coord.crashed, true);
  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, STATES.PREPARED);
  }

  const recCommit = coord.recoverFromWal();
  assert.equal(recCommit.txId, 'ORB-TX-MID-COMMIT');
  assert.equal(recCommit.recoveredState, STATES.COMMITTED);
  assert.equal(recCommit.rolledForward, true);
  assert.equal(coord.crashed, false);
  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, STATES.COMMITTED);
  }

  // Repeated recovery is deterministic and idempotent
  const walLengthBefore = coord.wal.length;
  const recRepeat = coord.recoverFromWal();
  assert.equal(recRepeat.recoveredState, STATES.COMMITTED);
  assert.equal(recRepeat.rolledForward, false);
  assert.equal(coord.wal.length, walLengthBefore);

  // Cross-instance deterministic replay from serialized WAL snapshot
  const replayed = new AerospaceOrbiterTwoPhaseCoordinator(DEFAULT_PARTICIPANTS, {
    wal: coord.getWalSnapshot(),
  });
  const recReplay = replayed.recoverFromWal();
  assert.equal(recReplay.txId, 'ORB-TX-MID-COMMIT');
  assert.equal(recReplay.recoveredState, STATES.COMMITTED);
  assert.equal(replayed.state, STATES.COMMITTED);
  for (const shard of replayed.participants.values()) {
    assert.equal(shard.state, STATES.COMMITTED);
  }
});

test('reused txId isolates recovery to the latest BEGIN epoch', () => {
  const coord = new AerospaceOrbiterTwoPhaseCoordinator(['s1', 's2']);
  coord.beginTransaction('ORB-TX-REUSED', ['attempt-1']);
  coord.runPreparePhase();
  assert.equal(coord.runCommitOrAbort().state, STATES.COMMITTED);

  coord.beginTransaction('ORB-TX-REUSED', ['attempt-2']);
  coord.runPreparePhase();
  coord.simulateCrash('crash_on_retry');

  const rec = coord.recoverFromWal();
  assert.equal(rec.txId, 'ORB-TX-REUSED');
  assert.equal(rec.recoveredState, STATES.ABORTED);
  assert.deepEqual(coord.ops, ['attempt-2']);
});

test('enforces validation, snapshot immutability, and phase transition guards', () => {
  assert.throws(() => new AerospaceOrbiterTwoPhaseCoordinator([]), RangeError);
  assert.throws(() => new AerospaceOrbiterTwoPhaseCoordinator(['s1', 's1']), RangeError);
  assert.throws(() => new AerospaceOrbiterTwoPhaseCoordinator(['s1'], { wal: 'bad' }), RangeError);

  const coord = new AerospaceOrbiterTwoPhaseCoordinator(['s1', 's2']);
  assert.throws(() => coord.runPreparePhase(), /No active transaction/);
  assert.throws(() => coord.runCommitOrAbort(), /No active transaction/);
  assert.throws(() => coord.setParticipantVote('unknown', 'READY'), /Unknown participant/);
  assert.throws(() => coord.setParticipantVote('s1', 'MAYBE'), RangeError);
  assert.throws(() => coord.beginTransaction('   ', ['op']), /Transaction ID/);

  const mutableOps = ['thruster:prime'];
  coord.beginTransaction('ORB-TX-GUARD', mutableOps);
  mutableOps.push('caller-mutation');
  assert.deepEqual(coord.ops, ['thruster:prime']);

  const snap = coord.getWalSnapshot();
  snap[0].ops.push('tampered');
  assert.deepEqual(coord.wal[0].ops, ['thruster:prime']);

  coord.runPreparePhase();
  assert.throws(() => coord.runPreparePhase(), /Cannot run prepare phase/);

  const first = coord.runCommitOrAbort();
  const second = coord.runCommitOrAbort();
  assert.equal(first.decision, 'COMMIT');
  assert.equal(second.alreadyDecided, true);
  assert.equal(second.state, STATES.COMMITTED);

  // Direct finalization from INIT safely aborts via presumed-abort
  coord.beginTransaction('ORB-TX-INIT-ABORT', ['op-x']);
  const initAbort = coord.runCommitOrAbort();
  assert.equal(initAbort.decision, 'ABORT');
  assert.equal(initAbort.state, STATES.ABORTED);
});

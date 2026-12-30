import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AutomotiveHypercarTwoPhaseCoordinator,
  DEFAULT_PARTICIPANTS,
} from './two-phase-commit.js';

function createDeterministicClock(start = 1_700_000_000_000, step = 10) {
  let current = start;
  return () => {
    const value = current;
    current += step;
    return value;
  };
}

test('unanimous commit transitions coordinator and all default shards to COMMITTED with WAL-first order', () => {
  const clock = createDeterministicClock();
  const coordinator = new AutomotiveHypercarTwoPhaseCoordinator(DEFAULT_PARTICIPANTS, { now: clock });

  const inputOps = [
    'powertrain-ecu: set_drive_mode=track',
    'battery-bms: discharge_limit_kw=1420',
  ];
  const begin = coordinator.beginTransaction('apex-tx-001', inputOps);
  inputOps.push('mutated-after-begin');

  assert.equal(begin.txId, 'apex-tx-001');
  assert.equal(begin.state, 'INIT');
  assert.equal(begin.ops.length, 2);
  assert.equal(coordinator.ops.length, 2);

  const prepare = coordinator.runPreparePhase();
  assert.equal(prepare.allReady, true);
  assert.equal(prepare.state, 'PREPARED');
  assert.deepEqual(prepare.votes, {
    'powertrain-ecu': 'VOTE_COMMIT',
    'battery-bms': 'VOTE_COMMIT',
    'torque-vectoring': 'VOTE_COMMIT',
    'active-aero': 'VOTE_COMMIT',
  });
  for (const shard of coordinator.participants.values()) {
    assert.equal(shard.state, 'PREPARED');
  }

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
    ['BEGIN', 'PREPARE_OK', 'COMMIT', 'COMMIT_END'],
  );
  assert.deepEqual(
    coordinator.wal.map((entry) => entry.seq),
    [1, 2, 3, 4],
  );
  assert.equal(coordinator.wal[0].timestamp < coordinator.wal[3].timestamp, true);
});

test('single-participant abort enforces atomic ABORT across all shards including prepared ones', () => {
  const coordinator = new AutomotiveHypercarTwoPhaseCoordinator([
    'powertrain-ecu',
    'battery-bms',
    'torque-vectoring',
  ]);
  coordinator.setParticipantVote('battery-bms', 'ABORT');
  coordinator.beginTransaction('apex-tx-002', ['battery-bms: raise_voltage=920V']);

  const prepare = coordinator.runPreparePhase();
  assert.equal(prepare.allReady, false);
  assert.equal(prepare.state, 'ABORT_PENDING');
  assert.equal(prepare.votes['powertrain-ecu'], 'VOTE_COMMIT');
  assert.equal(prepare.votes['battery-bms'], 'VOTE_ABORT');
  assert.equal(prepare.votes['torque-vectoring'], 'VOTE_COMMIT');

  // Ready shards remain locked in PREPARED until Phase 2 releases them atomically.
  assert.equal(coordinator.participants.get('powertrain-ecu').state, 'PREPARED');
  assert.equal(coordinator.participants.get('battery-bms').state, 'ABORTED');
  assert.equal(coordinator.participants.get('torque-vectoring').state, 'PREPARED');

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
    ['BEGIN', 'PREPARE_FAIL', 'ABORT', 'ABORT_END'],
  );
});

test('timeout participant aborts safely with zero partial commits', () => {
  const coordinator = new AutomotiveHypercarTwoPhaseCoordinator([
    'powertrain-ecu',
    'active-aero',
    'torque-vectoring',
  ]);
  coordinator.setParticipantVote('active-aero', 'TIMEOUT');
  coordinator.beginTransaction('apex-tx-003', ['active-aero: deploy_airbrake=true']);

  const prepare = coordinator.runPreparePhase();
  assert.equal(prepare.allReady, false);
  assert.equal(prepare.state, 'ABORT_PENDING');
  assert.equal(prepare.votes['active-aero'], 'TIMEOUT');
  assert.equal(coordinator.participants.get('active-aero').state, 'TIMEOUT');
  assert.equal(coordinator.participants.get('powertrain-ecu').state, 'PREPARED');

  const finalized = coordinator.runCommitOrAbort();
  assert.equal(finalized.decision, 'ABORT');
  assert.equal(finalized.state, 'ABORTED');

  for (const shard of coordinator.participants.values()) {
    assert.equal(shard.state, 'ABORTED');
  }

  assert.deepEqual(
    coordinator.wal.map((entry) => entry.type),
    ['BEGIN', 'PREPARE_FAIL', 'ABORT', 'ABORT_END'],
  );
});

test('WAL crash recovery deterministically applies presumed abort and post-COMMIT roll-forward', () => {
  const shards = ['powertrain-ecu', 'battery-bms', 'active-aero'];
  const coordinator = new AutomotiveHypercarTwoPhaseCoordinator(shards, {
    now: createDeterministicClock(),
  });

  // 1. Empty WAL recovers cleanly to INIT.
  const emptyRec = coordinator.recoverFromWal();
  assert.equal(emptyRec.txId, null);
  assert.equal(emptyRec.recoveredState, 'INIT');
  assert.equal(emptyRec.replayedRecords, 0);

  // 2. Crash after BEGIN (no prepare, no commit) -> presumed ABORTED.
  coordinator.beginTransaction('tx-after-begin', ['op:check']);
  coordinator.simulateCrash('power loss');
  assert.throws(() => coordinator.runPreparePhase(), /crashed/i);
  const recAfterBegin = coordinator.recoverFromWal();
  assert.equal(recAfterBegin.txId, 'tx-after-begin');
  assert.equal(recAfterBegin.recoveredState, 'ABORTED');
  assert.equal(coordinator.state, 'ABORTED');

  // 3. Crash after PREPARE_OK (before COMMIT record) -> presumed ABORTED and idempotent.
  coordinator.beginTransaction('tx-before-commit', ['op:stage']);
  coordinator.runPreparePhase();
  const firstCrash = coordinator.simulateCrash('kernel panic');
  const secondCrash = coordinator.simulateCrash('duplicate crash');
  assert.equal(firstCrash.stateBeforeCrash, 'PREPARED');
  assert.equal(secondCrash.stateBeforeCrash, 'PREPARED');
  assert.throws(() => coordinator.runCommitOrAbort(), /crashed/i);

  const recBeforeCommit = coordinator.recoverFromWal();
  assert.equal(recBeforeCommit.txId, 'tx-before-commit');
  assert.equal(recBeforeCommit.recoveredState, 'ABORTED');
  assert.deepEqual(recBeforeCommit.appendedRecords, ['ABORT', 'ABORT_END']);
  for (const shard of coordinator.participants.values()) {
    assert.equal(shard.state, 'ABORTED');
  }

  const walLenAfterFirstRecovery = coordinator.wal.length;
  const repeatAbortRec = coordinator.recoverFromWal();
  assert.equal(repeatAbortRec.recoveredState, 'ABORTED');
  assert.deepEqual(repeatAbortRec.appendedRecords, []);
  assert.equal(coordinator.wal.length, walLenAfterFirstRecovery);

  // 4. Crash after PREPARE_FAIL -> ABORTED.
  coordinator.setParticipantVote('battery-bms', 'ABORT');
  coordinator.beginTransaction('tx-after-prep-fail', ['op:voltage']);
  coordinator.runPreparePhase();
  coordinator.simulateCrash('bus fault');
  const recAfterPrepFail = coordinator.recoverFromWal();
  assert.equal(recAfterPrepFail.recoveredState, 'ABORTED');
  coordinator.setParticipantVote('battery-bms', 'READY');

  // 5. Crash after durable COMMIT log (before COMMIT_END) -> roll forward to COMMITTED.
  coordinator.beginTransaction('tx-after-commit-log', ['op:boost']);
  coordinator.runPreparePhase();
  coordinator.crashAfterCommitLog();
  assert.equal(coordinator.state, 'CRASHED');

  // Hydrate a fresh replica from the crashed coordinator's WAL to verify determinism.
  const replica = new AutomotiveHypercarTwoPhaseCoordinator(shards, {
    now: createDeterministicClock(2_000_000_000_000),
  });
  replica.wal = structuredClone(coordinator.wal);

  const primaryRec = coordinator.recoverFromWal();
  const replicaRec = replica.recoverFromWal();
  assert.equal(primaryRec.txId, 'tx-after-commit-log');
  assert.equal(primaryRec.recoveredState, 'COMMITTED');
  assert.deepEqual(primaryRec.appendedRecords, ['COMMIT_END']);
  assert.equal(replicaRec.recoveredState, primaryRec.recoveredState);
  assert.equal(replicaRec.txId, primaryRec.txId);
  assert.deepEqual(replicaRec.appendedRecords, ['COMMIT_END']);
  assert.deepEqual(replica.ops, ['op:boost']);
  for (const shard of coordinator.participants.values()) {
    assert.equal(shard.state, 'COMMITTED');
  }
  for (const shard of replica.participants.values()) {
    assert.equal(shard.state, 'COMMITTED');
  }

  // Repeat recovery after COMMIT_END appends nothing.
  const walLenAfterCommitRec = coordinator.wal.length;
  const repeatCommitRec = coordinator.recoverFromWal();
  assert.equal(repeatCommitRec.recoveredState, 'COMMITTED');
  assert.deepEqual(repeatCommitRec.appendedRecords, []);
  assert.equal(coordinator.wal.length, walLenAfterCommitRec);

  // 6. Reusing the same txId isolates recovery to the latest BEGIN segment.
  coordinator.beginTransaction('tx-after-commit-log', ['op:retry-boost']);
  coordinator.runPreparePhase();
  coordinator.simulateCrash('retry crash before commit');
  const retryRec = coordinator.recoverFromWal();
  assert.equal(retryRec.txId, 'tx-after-commit-log');
  assert.equal(retryRec.recoveredState, 'ABORTED');
  assert.deepEqual(coordinator.ops, ['op:retry-boost']);
});

test('recovery handles manual WAL COMMIT entries without seq and preserves monotonic sequence', () => {
  const coordinator = new AutomotiveHypercarTwoPhaseCoordinator(['s1', 's2']);
  coordinator.beginTransaction('tx-manual-commit', [{ shard: 's1', set: 'aero=low-drag' }]);
  coordinator.runPreparePhase();
  coordinator.wal.push({ txId: 'tx-manual-commit', type: 'COMMIT' });
  coordinator.simulateCrash();

  const rec = coordinator.recoverFromWal();
  assert.equal(rec.recoveredState, 'COMMITTED');
  assert.deepEqual(coordinator.ops, [{ shard: 's1', set: 'aero=low-drag' }]);

  const seqs = coordinator.wal.map((entry) => entry.seq).filter((seq) => typeof seq === 'number');
  for (let i = 1; i < seqs.length; i += 1) {
    assert.ok(seqs[i] > seqs[i - 1], `Expected strictly increasing seq, got ${seqs}`);
  }
});

test('validation guardrails, conflicting WAL detection, defensive snapshots, and reset', () => {
  assert.throws(() => new AutomotiveHypercarTwoPhaseCoordinator([]), RangeError);
  assert.throws(() => new AutomotiveHypercarTwoPhaseCoordinator('invalid'), RangeError);
  assert.throws(() => new AutomotiveHypercarTwoPhaseCoordinator(['  ']), RangeError);
  assert.throws(() => new AutomotiveHypercarTwoPhaseCoordinator(['s1', 's1']), RangeError);

  const coordinator = new AutomotiveHypercarTwoPhaseCoordinator(['s1', 's2']);
  assert.throws(() => coordinator.setParticipantVote('missing', 'READY'), /Unknown participant/);
  assert.throws(() => coordinator.setParticipantVote('s1', 'MAYBE'), RangeError);
  assert.throws(() => coordinator.beginTransaction('   ', ['op']), /Transaction ID/);
  assert.throws(() => coordinator.runPreparePhase(), /No active transaction/);
  assert.throws(() => coordinator.runCommitOrAbort(), /No active transaction/);
  assert.throws(() => coordinator.crashAfterCommitLog(), /No active transaction/);

  coordinator.beginTransaction('tx-guard-1', ['op:1']);
  assert.throws(() => coordinator.runCommitOrAbort(), /Cannot run commit\/abort/);
  assert.throws(() => coordinator.crashAfterCommitLog(), /PREPARED/);

  coordinator.runPreparePhase();
  assert.throws(() => coordinator.runPreparePhase(), /Cannot run prepare/);

  // Defensive snapshot check
  const snap = coordinator.getSnapshot();
  snap.ops.push('tampered');
  snap.participants[0].state = 'ABORTED';
  assert.deepEqual(coordinator.ops, ['op:1']);
  assert.equal(coordinator.participants.get('s1').state, 'PREPARED');

  // Conflicting COMMIT and ABORT in the same WAL segment throws loudly
  coordinator.wal.push({ seq: 99, txId: 'tx-guard-1', type: 'COMMIT' });
  coordinator.wal.push({ seq: 100, txId: 'tx-guard-1', type: 'ABORT' });
  assert.throws(() => coordinator.recoverFromWal(), /Inconsistent WAL/);

  // Reset restores clean INIT state and READY vote policies
  coordinator.setParticipantVote('s2', 'TIMEOUT');
  coordinator.reset();
  assert.equal(coordinator.state, 'INIT');
  assert.equal(coordinator.txId, null);
  assert.equal(coordinator.wal.length, 0);
  assert.equal(coordinator.participants.get('s2').votePolicy, 'READY');
  assert.equal(coordinator.participants.get('s2').state, 'INIT');
});

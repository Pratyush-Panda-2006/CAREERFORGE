import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { WeatherRadarAtlasTwoPhaseCoordinator } from './two-phase-commit.js';

describe('WeatherRadarAtlasTwoPhaseCoordinator', () => {
  it('unanimous commit transitions coordinator and all participants to COMMITTED with ordered WAL', () => {
    const coordinator = new WeatherRadarAtlasTwoPhaseCoordinator([
      'doppler-nw',
      'doppler-se',
      'pressure-core',
    ]);

    const begin = coordinator.beginTransaction('tx-commit-1', [
      'UPDATE:doppler-nw:velocity=50kts',
      'WRITE:doppler-se:pressure=985hPa',
    ]);
    assert.equal(begin.state, 'INIT');
    assert.equal(coordinator.state, 'INIT');

    const prep = coordinator.runPreparePhase();
    assert.equal(prep.allReady, true);
    assert.equal(prep.state, 'PREPARED');
    assert.deepEqual(prep.votes, {
      'doppler-nw': 'VOTE_COMMIT',
      'doppler-se': 'VOTE_COMMIT',
      'pressure-core': 'VOTE_COMMIT',
    });

    const decision = coordinator.runCommitOrAbort();
    assert.equal(decision.decision, 'COMMIT');
    assert.equal(decision.state, 'COMMITTED');
    assert.equal(coordinator.state, 'COMMITTED');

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
  });

  it('single-participant abort forces atomic ABORT across all shards', () => {
    const coordinator = new WeatherRadarAtlasTwoPhaseCoordinator(['s1', 's2', 's3']);
    coordinator.setParticipantVote('s2', 'ABORT');

    coordinator.beginTransaction('tx-abort-1', ['op-radar-sync']);
    const prep = coordinator.runPreparePhase();
    assert.equal(prep.allReady, false);
    assert.equal(prep.state, 'ABORT_PENDING');
    assert.equal(prep.votes.s1, 'VOTE_COMMIT');
    assert.equal(prep.votes.s2, 'VOTE_ABORT');
    assert.equal(prep.votes.s3, 'VOTE_COMMIT');

    const res = coordinator.runCommitOrAbort();
    assert.equal(res.decision, 'ABORT');
    assert.equal(res.state, 'ABORTED');
    assert.equal(coordinator.state, 'ABORTED');

    for (const shard of coordinator.participants.values()) {
      assert.equal(shard.state, 'ABORTED');
    }

    assert.deepEqual(
      coordinator.wal.map((entry) => entry.type),
      ['BEGIN', 'PREPARE_FAIL', 'ABORT', 'ABORT_END'],
    );
  });

  it('timeout participant aborts safely without partial commit', () => {
    const coordinator = new WeatherRadarAtlasTwoPhaseCoordinator(['s1', 's2', 's3']);
    coordinator.setParticipantVote('s3', 'TIMEOUT');

    coordinator.beginTransaction('tx-timeout-1', ['op-barometer-write']);
    const prep = coordinator.runPreparePhase();
    assert.equal(prep.allReady, false);
    assert.equal(prep.votes.s3, 'TIMEOUT');
    assert.equal(coordinator.participants.get('s3').state, 'TIMEOUT');
    assert.equal(coordinator.participants.get('s1').state, 'PREPARED');

    const res = coordinator.runCommitOrAbort();
    assert.equal(res.decision, 'ABORT');
    assert.equal(coordinator.state, 'ABORTED');
    for (const shard of coordinator.participants.values()) {
      assert.equal(shard.state, 'ABORTED');
    }
  });

  it('WAL crash recovery deterministically applies presumed abort before commit and redo after commit', () => {
    const coordinator = new WeatherRadarAtlasTwoPhaseCoordinator(['s1', 's2']);

    // Crash immediately after BEGIN (before prepare)
    coordinator.beginTransaction('tx-crash-begin', ['op-1']);
    coordinator.simulateCrash();
    const recAfterBegin = coordinator.recoverFromWal();
    assert.equal(recAfterBegin.txId, 'tx-crash-begin');
    assert.equal(recAfterBegin.recoveredState, 'ABORTED');
    assert.equal(recAfterBegin.reason, 'PRESUMED_ABORT');
    assert.equal(coordinator.state, 'ABORTED');

    // Crash after PREPARE_OK (in-doubt window before durable COMMIT)
    coordinator.beginTransaction('tx-crash-prepared', ['op-2']);
    coordinator.runPreparePhase();
    coordinator.simulateCrash();
    const recBeforeCommit = coordinator.recoverFromWal();
    assert.equal(recBeforeCommit.txId, 'tx-crash-prepared');
    assert.equal(recBeforeCommit.recoveredState, 'ABORTED');
    assert.equal(recBeforeCommit.reason, 'PRESUMED_ABORT');
    for (const shard of coordinator.participants.values()) {
      assert.equal(shard.state, 'ABORTED');
    }

    // Crash after durable COMMIT and wipe volatile in-memory state
    coordinator.beginTransaction('tx-crash-committed', ['op-3']);
    coordinator.runPreparePhase();
    coordinator.runCommitOrAbort();
    coordinator.simulateCrash();
    coordinator.state = 'INIT';
    coordinator.participants.get('s1').state = 'INIT';
    coordinator.participants.get('s2').state = 'ABORTED';

    const recAfterCommit = coordinator.recoverFromWal();
    assert.equal(recAfterCommit.txId, 'tx-crash-committed');
    assert.equal(recAfterCommit.recoveredState, 'COMMITTED');
    assert.equal(recAfterCommit.reason, 'COMMIT_RECORD_FOUND');
    assert.equal(coordinator.state, 'COMMITTED');
    for (const shard of coordinator.participants.values()) {
      assert.equal(shard.state, 'COMMITTED');
    }

    // Recovery must be idempotent across repeated crash/recovery cycles
    coordinator.simulateCrash();
    const recAgain = coordinator.recoverFromWal();
    assert.equal(recAgain.recoveredState, 'COMMITTED');
    assert.equal(recAgain.txId, 'tx-crash-committed');
  });

  it('recovers empty WAL cleanly to INIT without throwing', () => {
    const coordinator = new WeatherRadarAtlasTwoPhaseCoordinator(['s1', 's2']);
    const rec = coordinator.recoverFromWal();
    assert.equal(rec.recoveredState, 'INIT');
    assert.equal(rec.txId, null);
    assert.equal(rec.reason, 'EMPTY_WAL');
    assert.equal(coordinator.state, 'INIT');
  });

  it('recovers incomplete COMMIT (without COMMIT_END) as COMMITTED', () => {
    const coordinator = new WeatherRadarAtlasTwoPhaseCoordinator(['s1', 's2']);
    coordinator.beginTransaction('tx-mid-commit', ['op-write']);
    coordinator.runPreparePhase();
    // Simulate durable COMMIT flushed just before crash (before COMMIT_END)
    coordinator.wal.push({
      seq: coordinator.wal.length + 1,
      txId: 'tx-mid-commit',
      type: 'COMMIT',
      timestamp: new Date().toISOString(),
    });
    coordinator.simulateCrash();

    const rec = coordinator.recoverFromWal();
    assert.equal(rec.recoveredState, 'COMMITTED');
    assert.equal(rec.hadEndRecord, false);
    for (const shard of coordinator.participants.values()) {
      assert.equal(shard.state, 'COMMITTED');
    }
  });

  it('isolates reused transaction IDs to the latest BEGIN record during recovery', () => {
    const coordinator = new WeatherRadarAtlasTwoPhaseCoordinator(['s1', 's2']);

    coordinator.beginTransaction('tx-reused', ['op-v1']);
    coordinator.runPreparePhase();
    coordinator.runCommitOrAbort();
    assert.equal(coordinator.state, 'COMMITTED');

    // Reuse same txId, crash before commit -> must NOT inherit previous COMMIT
    coordinator.beginTransaction('tx-reused', ['op-v2']);
    coordinator.runPreparePhase();
    coordinator.simulateCrash();

    const rec = coordinator.recoverFromWal();
    assert.equal(rec.recoveredState, 'ABORTED');
    assert.equal(rec.reason, 'PRESUMED_ABORT');
  });

  it('enforces lifecycle guards and validates participant inputs', () => {
    const coordinator = new WeatherRadarAtlasTwoPhaseCoordinator(['s1', 's2']);

    assert.throws(() => coordinator.runPreparePhase(), /No active transaction/);
    assert.throws(() => coordinator.runCommitOrAbort(), /No active transaction/);
    assert.throws(() => coordinator.beginTransaction('   '), /non-empty/);
    assert.throws(() => coordinator.setParticipantVote('missing', 'READY'), /Unknown participant/);
    assert.throws(() => coordinator.setParticipantVote('s1', 'MAYBE'), /Invalid vote policy/);

    coordinator.beginTransaction('tx-guard', ['op-1']);
    assert.throws(() => coordinator.runCommitOrAbort(), /Prepare phase must complete/);

    coordinator.runPreparePhase();
    assert.throws(() => coordinator.runPreparePhase(), /Cannot run prepare phase/);

    coordinator.simulateCrash();
    assert.throws(() => coordinator.beginTransaction('tx-blocked'), /crashed/i);
    assert.throws(() => coordinator.runCommitOrAbort(), /crashed/i);
  });

  it('detects corrupt WAL containing conflicting COMMIT and ABORT records', () => {
    const coordinator = new WeatherRadarAtlasTwoPhaseCoordinator(['s1', 's2']);
    coordinator.beginTransaction('tx-corrupt', ['op-x']);
    coordinator.wal.push(
      { seq: 2, txId: 'tx-corrupt', type: 'COMMIT', timestamp: new Date().toISOString() },
      { seq: 3, txId: 'tx-corrupt', type: 'ABORT', timestamp: new Date().toISOString() },
    );

    assert.throws(() => coordinator.recoverFromWal(), /conflicting COMMIT and ABORT/);
  });
});

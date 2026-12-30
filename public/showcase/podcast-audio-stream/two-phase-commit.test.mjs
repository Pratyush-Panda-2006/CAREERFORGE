import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PARTICIPANTS,
  PodcastAudioStreamTwoPhaseCoordinator,
} from './two-phase-commit.js';

test('unanimous commit transitions coordinator and all participants to COMMITTED', () => {
  const coord = new PodcastAudioStreamTwoPhaseCoordinator(DEFAULT_PARTICIPANTS);
  const begin = coord.beginTransaction('tx-ep-142', [
    'put:ep-142-master.m3u8',
    'upsert:ep-142-catalog',
    'purge:edge-manifest-142',
  ]);
  assert.equal(begin.state, 'INIT');
  assert.equal(begin.txId, 'tx-ep-142');
  assert.equal(begin.ops.length, 3);

  const prep = coord.runPreparePhase();
  assert.equal(prep.allReady, true);
  assert.equal(prep.state, 'PREPARED');
  assert.deepEqual(prep.votes, {
    'audio-chunk-store': 'VOTE_COMMIT',
    'episode-catalog': 'VOTE_COMMIT',
    'hls-manifest-edge': 'VOTE_COMMIT',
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
  assert.deepEqual(
    coord.wal.map((entry) => entry.seq),
    [1, 2, 3, 4],
  );
});

test('single-participant abort enforces atomic ABORT across all shards', () => {
  const coord = new PodcastAudioStreamTwoPhaseCoordinator(DEFAULT_PARTICIPANTS);
  coord.setParticipantVote('episode-catalog', 'ABORT');
  coord.beginTransaction('tx-abort-1', ['upsert:ep-143-catalog']);

  const prep = coord.runPreparePhase();
  assert.equal(prep.allReady, false);
  assert.equal(prep.state, 'ABORT_PENDING');
  assert.equal(prep.votes['audio-chunk-store'], 'VOTE_COMMIT');
  assert.equal(prep.votes['episode-catalog'], 'VOTE_ABORT');
  assert.equal(prep.votes['hls-manifest-edge'], 'VOTE_COMMIT');
  assert.equal(coord.participants.get('audio-chunk-store').state, 'PREPARED');
  assert.equal(coord.participants.get('episode-catalog').state, 'ABORTED');

  const decision = coord.runCommitOrAbort();
  assert.equal(decision.decision, 'ABORT');
  assert.equal(decision.state, 'ABORTED');
  assert.equal(coord.state, 'ABORTED');

  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, 'ABORTED');
  }

  assert.deepEqual(
    coord.wal.map((entry) => entry.type),
    ['BEGIN', 'PREPARE_FAIL', 'ABORT', 'ABORT_END'],
  );
});

test('timeout participant aborts safely without partial commits', () => {
  const coord = new PodcastAudioStreamTwoPhaseCoordinator(DEFAULT_PARTICIPANTS);
  coord.setParticipantVote('hls-manifest-edge', 'TIMEOUT');
  coord.beginTransaction('tx-timeout-1', ['purge:edge-manifest-144']);

  const prep = coord.runPreparePhase();
  assert.equal(prep.allReady, false);
  assert.equal(prep.state, 'ABORT_PENDING');
  assert.equal(prep.votes['hls-manifest-edge'], 'TIMEOUT');
  assert.equal(coord.participants.get('hls-manifest-edge').state, 'TIMEOUT');

  const decision = coord.runCommitOrAbort();
  assert.equal(decision.decision, 'ABORT');
  assert.equal(decision.state, 'ABORTED');
  assert.equal(coord.state, 'ABORTED');

  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, 'ABORTED');
  }
});

test('WAL crash recovery deterministically enforces presumed abort and replays durable commits', () => {
  const coord = new PodcastAudioStreamTwoPhaseCoordinator(DEFAULT_PARTICIPANTS);

  // Empty WAL recovers cleanly to INIT
  const emptyRec = coord.recoverFromWal();
  assert.equal(emptyRec.recoveredState, 'INIT');
  assert.equal(emptyRec.txId, null);
  assert.equal(emptyRec.walEntries, 0);

  // Crash right after BEGIN (before PREPARE) -> presumed ABORTED
  coord.beginTransaction('tx-rec-begin', ['put:chunk-01']);
  coord.simulateCrash();
  const recAfterBegin = coord.recoverFromWal();
  assert.equal(recAfterBegin.txId, 'tx-rec-begin');
  assert.equal(recAfterBegin.recoveredState, 'ABORTED');
  assert.equal(coord.state, 'ABORTED');
  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, 'ABORTED');
  }

  // Crash after PREPARE_OK but before COMMIT -> presumed ABORTED
  coord.beginTransaction('tx-rec-prepare', ['put:chunk-02']);
  coord.runPreparePhase();
  coord.simulateCrash();
  assert.throws(() => coord.runCommitOrAbort(), /Coordinator crashed/);
  assert.throws(() => coord.runPreparePhase(), /Coordinator crashed/);

  const recBeforeCommit = coord.recoverFromWal();
  assert.equal(recBeforeCommit.txId, 'tx-rec-prepare');
  assert.equal(recBeforeCommit.recoveredState, 'ABORTED');
  assert.equal(coord.state, 'ABORTED');
  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, 'ABORTED');
  }
  // Idempotent on repeated recovery
  assert.equal(coord.recoverFromWal().recoveredState, 'ABORTED');

  // Crash after durable COMMIT record (before COMMIT_END) -> COMMITTED
  coord.beginTransaction('tx-rec-commit', ['put:chunk-03', 'upsert:ep-145']);
  coord.runPreparePhase();
  coord.simulateMidCommitCrash();
  assert.equal(coord.crashed, true);

  const recAfterCommit = coord.recoverFromWal();
  assert.equal(recAfterCommit.txId, 'tx-rec-commit');
  assert.equal(recAfterCommit.recoveredState, 'COMMITTED');
  assert.equal(coord.state, 'COMMITTED');
  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, 'COMMITTED');
  }
  assert.equal(coord.recoverFromWal().recoveredState, 'COMMITTED');

  // Cross-instance recovery from persisted WAL snapshot restores exact state & payload
  const restarted = new PodcastAudioStreamTwoPhaseCoordinator(DEFAULT_PARTICIPANTS);
  restarted.wal = JSON.parse(JSON.stringify(coord.wal));
  const crossInstanceRec = restarted.recoverFromWal();
  assert.equal(crossInstanceRec.txId, 'tx-rec-commit');
  assert.equal(crossInstanceRec.recoveredState, 'COMMITTED');
  assert.deepEqual(restarted.ops, ['put:chunk-03', 'upsert:ep-145']);
  assert.equal(restarted.lastVotes['audio-chunk-store'], 'VOTE_COMMIT');
  for (const shard of restarted.participants.values()) {
    assert.equal(shard.state, 'COMMITTED');
    assert.equal(shard.lastVote, 'VOTE_COMMIT');
  }

  // Reusing the same txId isolates recovery to the latest BEGIN segment
  coord.beginTransaction('tx-rec-commit', ['retry:chunk-03']);
  coord.runPreparePhase();
  coord.simulateCrash();
  const retryRec = coord.recoverFromWal();
  assert.equal(retryRec.txId, 'tx-rec-commit');
  assert.equal(retryRec.recoveredState, 'ABORTED');
  assert.deepEqual(coord.ops, ['retry:chunk-03']);
  assert.equal(coord.state, 'ABORTED');
});

test('conflicting COMMIT and ABORT records in a segment recover safely to ABORTED', () => {
  const coord = new PodcastAudioStreamTwoPhaseCoordinator(['s1', 's2']);
  coord.beginTransaction('tx-conflict', ['op']);
  coord.runPreparePhase();
  coord.wal.push({ seq: coord.wal.length + 1, txId: 'tx-conflict', type: 'COMMIT' });
  coord.wal.push({ seq: coord.wal.length + 1, txId: 'tx-conflict', type: 'ABORT' });
  coord.simulateCrash();

  const rec = coord.recoverFromWal();
  assert.equal(rec.recoveredState, 'ABORTED');
  assert.equal(coord.state, 'ABORTED');
  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, 'ABORTED');
  }
});

test('validates inputs, state transitions, snapshot immutability, and reset', () => {
  assert.throws(() => new PodcastAudioStreamTwoPhaseCoordinator([]), RangeError);
  assert.throws(() => new PodcastAudioStreamTwoPhaseCoordinator(['  ']), RangeError);
  assert.throws(() => new PodcastAudioStreamTwoPhaseCoordinator(['s1', 's1']), RangeError);

  const coord = new PodcastAudioStreamTwoPhaseCoordinator(['s1', 's2']);
  assert.throws(() => coord.setParticipantVote('missing', 'READY'), /Unknown participant/);
  assert.throws(() => coord.setParticipantVote('s1', 'MAYBE'), RangeError);
  assert.throws(() => coord.beginTransaction('   ', ['op']), /Transaction ID is required/);
  assert.throws(() => coord.runPreparePhase(), /No active transaction/);
  assert.throws(() => coord.runCommitOrAbort(), /No active transaction/);
  assert.throws(() => coord.simulateMidCommitCrash(), /No active transaction/);

  coord.beginTransaction('tx-guards', 'single-op');
  assert.throws(() => coord.runCommitOrAbort(), /Cannot finalize transaction/);
  assert.throws(() => coord.simulateMidCommitCrash(), /Cannot simulate mid-commit crash/);

  coord.setParticipantVote('s1', 'abort');
  assert.equal(coord.participants.get('s1').votePolicy, 'ABORT');

  const snap = coord.getSnapshot();
  snap.ops.push('mutated');
  snap.participants[0].state = 'COMMITTED';
  assert.deepEqual(coord.ops, ['single-op']);
  assert.equal(coord.participants.get('s1').state, 'INIT');

  coord.runPreparePhase();
  assert.throws(() => coord.runPreparePhase(), /Cannot run prepare phase/);
  assert.throws(() => coord.simulateMidCommitCrash(), /Cannot simulate mid-commit crash/);

  coord.reset();
  assert.equal(coord.txId, null);
  assert.equal(coord.state, 'INIT');
  assert.equal(coord.crashed, false);
  assert.equal(coord.wal.length, 0);
  for (const shard of coord.participants.values()) {
    assert.equal(shard.state, 'INIT');
    assert.equal(shard.votePolicy, 'READY');
    assert.equal(shard.lastVote, null);
  }
});

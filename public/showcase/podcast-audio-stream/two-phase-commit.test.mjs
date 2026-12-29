import test from 'node:test';
import assert from 'node:assert/strict';
import { PodcastAudioStreamTwoPhaseCoordinator } from './two-phase-commit.js';

test('PodcastAudioStreamTwoPhaseCoordinator commits unanimously and aborts atomically on abort/timeout', () => {
  const c1 = new PodcastAudioStreamTwoPhaseCoordinator(['a', 'b', 'c']);
  c1.beginTransaction('tx1', ['op1']);
  assert.equal(c1.runPreparePhase().allCommit, true);
  assert.equal(c1.runCommitOrAbort().decision, 'COMMIT');
  assert.ok(c1.participants.every((p) => p.state === 'COMMITTED'));

  const c2 = new PodcastAudioStreamTwoPhaseCoordinator(['a', 'b']);
  c2.beginTransaction('tx2', ['op2']);
  c2.setParticipantVote('b', 'ABORT');
  assert.equal(c2.runPreparePhase().allCommit, false);
  assert.equal(c2.runCommitOrAbort().decision, 'ABORT');

  const c3 = new PodcastAudioStreamTwoPhaseCoordinator(['a', 'b']);
  c3.beginTransaction('tx3', ['op3']);
  c3.setParticipantVote('a', 'TIMEOUT');
  c3.runPreparePhase();
  assert.equal(c3.recoverFromWal().recoveredState, 'ABORTED');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { FitnessCrossfitProTwoPhaseCoordinator } from './two-phase-commit.js';

test('unanimous commit transitions all participants to COMMITTED', () => {
  const c = new FitnessCrossfitProTwoPhaseCoordinator(['s1', 's2', 's3']);
  c.beginTransaction('tx-1', ['op1']);
  const prep = c.runPreparePhase();
  assert.equal(prep.allReady, true);
  const res = c.runCommitOrAbort();
  assert.equal(res.decision, 'COMMIT');
  assert.equal(c.state, 'COMMITTED');
  for (const s of c.participants.values()) {
    assert.equal(s.state, 'COMMITTED');
  }
});

test('single-participant abort forces atomic ABORT', () => {
  const c = new FitnessCrossfitProTwoPhaseCoordinator(['s1', 's2', 's3']);
  c.setParticipantVote('s2', 'ABORT');
  c.beginTransaction('tx-2', ['op2']);
  const prep = c.runPreparePhase();
  assert.equal(prep.allReady, false);
  const res = c.runCommitOrAbort();
  assert.equal(res.decision, 'ABORT');
  assert.equal(c.state, 'ABORTED');
});

test('timeout participant aborts safely', () => {
  const c = new FitnessCrossfitProTwoPhaseCoordinator(['s1', 's2']);
  c.setParticipantVote('s1', 'TIMEOUT');
  c.beginTransaction('tx-3', ['op3']);
  const prep = c.runPreparePhase();
  assert.equal(prep.allReady, false);
  assert.equal(c.runCommitOrAbort().decision, 'ABORT');
});

test('WAL crash recovery deterministically recovers COMMITTED or ABORTED', () => {
  const c = new FitnessCrossfitProTwoPhaseCoordinator(['s1', 's2']);
  c.beginTransaction('tx-4', ['op4']);
  c.runPreparePhase();
  c.simulateCrash();
  const recBeforeCommit = c.recoverFromWal();
  assert.equal(recBeforeCommit.recoveredState, 'ABORTED');

  c.beginTransaction('tx-5', ['op5']);
  c.runPreparePhase();
  c.runCommitOrAbort();
  c.simulateCrash();
  const recAfterCommit = c.recoverFromWal();
  assert.equal(recAfterCommit.recoveredState, 'COMMITTED');
});

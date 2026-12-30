import test from 'node:test';
import assert from 'node:assert/strict';
import { SaasLaunchpadTwoPhaseCoordinator as Coordinator } from './two-phase-commit.js';

const ops = [{ deploymentId: 'APP-042', action: 'release', channel: 'production' }];

function begin() {
  const coordinator = new Coordinator();
  coordinator.beginTransaction('T1', ops);
  return coordinator;
}

function checkOutcome(coordinator, state) {
  assert.equal(coordinator.state, state);
  assert.deepEqual(coordinator.participants.map(p => p.state), [state, state, state]);
}

test('unanimous prepare precedes durable commit and completion', () => {
  const coordinator = begin();
  assert.equal(coordinator.runPreparePhase(), 'Prepared');
  checkOutcome(coordinator, 'Prepared');
  assert.equal(coordinator.runCommitOrAbort(), 'Commit');
  checkOutcome(coordinator, 'Committed');
  assert.deepEqual(coordinator.wal.map(e => e.type),
    ['BEGIN', 'PREPARE', 'VOTE', 'VOTE', 'VOTE', 'DECISION', 'COMPLETE']);
});

for (const failure of ['Abort', 'Timeout']) {
  test(failure + ' on any single shard aborts every participant', () => {
    for (let i = 0; i < 3; i++) {
      const coordinator = begin();
      const votes = ['Ready', 'Ready', 'Ready'];
      votes[i] = failure;
      coordinator.runPreparePhase(votes);
      assert.equal(coordinator.runCommitOrAbort(), 'Abort');
      checkOutcome(coordinator, 'Aborted');
    }
  });
}

test('every crash point replays deterministically and repeated recovery adds no records', () => {
  const coordinator = begin();
  coordinator.runPreparePhase();
  coordinator.runCommitOrAbort();
  for (let length = 1; length <= coordinator.wal.length; length++) {
    const prefix = coordinator.wal.slice(0, length);
    const expected = prefix.some(e => e.type === 'DECISION') ? 'Committed' : 'Aborted';
    const restored = new Coordinator(JSON.parse(JSON.stringify(prefix)));
    restored.recoverFromWal();
    checkOutcome(restored, expected);
    assert.deepEqual(restored.ops, ops);
    const snapshot = structuredClone(restored.wal);
    restored.recoverFromWal();
    checkOutcome(restored, expected);
    assert.deepEqual(restored.wal, snapshot);
  }
});

test('a durable abort survives a crash after an earlier commit', () => {
  const coordinator = begin();
  coordinator.runPreparePhase();
  coordinator.runCommitOrAbort();
  coordinator.beginTransaction('T2', ops);
  coordinator.runPreparePhase(['Ready', 'Timeout', 'Ready']);
  coordinator.runCommitOrAbort({ deferDelivery: true });
  const restored = new Coordinator(coordinator.wal);
  restored.recoverFromWal();
  assert.equal(restored.txId, 'T2');
  checkOutcome(restored, 'Aborted');
  assert.deepEqual(restored.wal.filter(e => e.type === 'DECISION').map(e => e.outcome),
    ['Commit', 'Abort']);
});

test('invalid transitions and missing votes cannot lead to commit', () => {
  const coordinator = begin();
  assert.throws(() => coordinator.runCommitOrAbort());
  assert.throws(() => coordinator.beginTransaction('T2', ops));
  assert.throws(() => coordinator.runPreparePhase(['Ready']));
  assert.equal(coordinator.wal.length, 1);
});

test('failed decision persistence leaves all shards prepared and recovery aborts', () => {
  let durable;
  const coordinator = new Coordinator([], records => {
    if (records.at(-1).type === 'DECISION') throw new Error('Storage full');
    durable = records;
  });
  coordinator.beginTransaction('T1', ops);
  coordinator.runPreparePhase();
  assert.throws(() => coordinator.runCommitOrAbort(), /Storage full/);
  checkOutcome(coordinator, 'Prepared');
  const restored = new Coordinator(durable);
  restored.recoverFromWal();
  checkOutcome(restored, 'Aborted');
});

test('a pending transaction must be recovered before the next transaction starts', () => {
  const first = begin();
  first.runPreparePhase();
  first.runCommitOrAbort({ deferDelivery: true });
  const restarted = new Coordinator(first.wal);
  assert.throws(() => restarted.beginTransaction('T2', ops), /recover/);
  restarted.recoverFromWal();
  checkOutcome(restarted, 'Committed');
  restarted.beginTransaction('T2', ops);
  restarted.runPreparePhase(['Ready', 'Ready', 'Abort']);
  restarted.runCommitOrAbort();
  checkOutcome(restarted, 'Aborted');
});

test('all 27 voting combinations recover the logged decision before delivery', () => {
  const choices = ['Ready', 'Abort', 'Timeout'];
  for (const build of choices) {
    for (const test of choices) {
      for (const release of choices) {
        const votes = [build, test, release];
        const original = begin();
        original.runPreparePhase(votes);
        original.runCommitOrAbort({ deferDelivery: true });
        const restarted = new Coordinator(JSON.parse(JSON.stringify(original.wal)));
        restarted.recoverFromWal();
        checkOutcome(restarted, votes.every(v => v === 'Ready') ? 'Committed' : 'Aborted');
        assert.deepEqual(restarted.participants.map(p => p.vote), votes);
        assert.equal(restarted.wal.filter(entry => entry.type === 'DECISION').length, 1);
      }
    }
  }
});

test('failure to persist completion cannot reverse a logged commit', () => {
  let durable;
  const coordinator = new Coordinator([], records => {
    if (records.at(-1).type === 'COMPLETE') throw new Error('Storage full');
    durable = structuredClone(records);
  });
  coordinator.beginTransaction('FINAL-1', ops);
  coordinator.runPreparePhase();
  assert.throws(() => coordinator.runCommitOrAbort(), /Storage full/);
  assert.equal(durable.at(-1).outcome, 'Commit');
  const restarted = new Coordinator(durable);
  restarted.recoverFromWal();
  restarted.recoverFromWal();
  checkOutcome(restarted, 'Committed');
  assert.equal(restarted.wal.filter(e => e.type === 'COMPLETE').length, 1);
});

test('the log preserves the original release request and all abort reasons across replay', () => {
  const payload = [{ deploymentId: 'APP-042', action: 'release', channel: 'production' }];
  const coordinator = new Coordinator();
  coordinator.beginTransaction('RELEASE-1', payload);
  payload[0].channel = 'staging';
  coordinator.runPreparePhase(['Abort', 'Ready', 'Timeout']);
  coordinator.runCommitOrAbort({ deferDelivery: true });
  const restarted = new Coordinator(coordinator.wal);
  restarted.recoverFromWal();
  checkOutcome(restarted, 'Aborted');
  assert.equal(restarted.ops[0].channel, 'production');
  const decision = restarted.wal.find(entry => entry.type === 'DECISION');
  assert.match(decision.reason, /Build · Abort/);
  assert.match(decision.reason, /Release · Timeout/);
});

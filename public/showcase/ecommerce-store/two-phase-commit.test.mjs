import assert from 'node:assert/strict';
import test from 'node:test';
import { EcommerceStoreTwoPhaseCoordinator } from './two-phase-commit.js';

const operations = [{ reserve: 'SKU-42', quantity: 1 }, 'authorize payment', 'create order'];

function begin(options) {
  const engine = new EcommerceStoreTwoPhaseCoordinator(options);
  engine.beginTransaction('checkout-42', operations);
  return engine;
}

function assertOutcome(engine, expected) {
  assert.equal(engine.state.decision, expected);
  assert.equal(engine.complete, true);
  assert.ok(engine.state.participants.every(p => p.state === (expected === 'COMMIT' ? 'Committed' : 'Aborted')));
  const records = engine.wal.filter(r => r.txId === engine.state.txId);
  const decisions = records.filter(r => r.type === 'COMMIT' || r.type === 'ABORT');
  assert.deepEqual(decisions.map(r => r.type), [expected]);
  const acked = records.filter(r => r.type === 'ACK');
  assert.deepEqual(acked.map(r => r.shard).sort(), ['Inventory', 'Orders', 'Payments']);
  assert.ok(acked.every(r => records.indexOf(r) > records.indexOf(decisions[0])));
}

test('unanimous Ready prepares every shard, records COMMIT, then delivers it', () => {
  const engine = begin();
  assert.equal(engine.runPreparePhase(), 'Prepared');
  assert.ok(engine.state.participants.every(p => p.state === 'Prepared'));
  assert.equal(engine.state.decision, null);
  assert.equal(engine.runCommitOrAbort({ deferDelivery: true }), 'COMMIT');
  assert.equal(engine.wal.at(-1).type, 'COMMIT');
  assert.ok(engine.state.participants.every(p => !p.acknowledged && p.state === 'Prepared'));
  engine.deliverDecision();
  assertOutcome(engine, 'COMMIT');
});

test('a single Abort rolls back even the Ready shards, regardless of voter position', () => {
  for (let i = 0; i < 3; i++) {
    const engine = begin();
    const votes = ['Ready', 'Ready', 'Ready'];
    votes[i] = 'Abort';
    assert.equal(engine.runPreparePhase(votes), 'Abort pending');
    assert.equal(engine.state.participants[i].state, 'Aborted');
    engine.runCommitOrAbort();
    assertOutcome(engine, 'ABORT');
  }
});

test('a timeout is a missing response and prevents commit', () => {
  const engine = begin();
  engine.runPreparePhase(['Ready', 'Timeout', 'Ready']);
  assert.equal(engine.state.participants[1].state, 'Init');
  assert.equal(engine.wal.filter(r => r.type === 'VOTE').length, 2);
  assert.ok(engine.wal.some(r => r.type === 'TIMEOUT' && r.shard === 'Payments'));
  engine.runCommitOrAbort();
  assertOutcome(engine, 'ABORT');
});

test('a fresh coordinator deterministically recovers every durable prefix, including partial delivery', () => {
  for (const vote of ['Ready', 'Abort', 'Timeout']) {
    const live = begin();
    live.runPreparePhase(['Ready', vote, 'Ready']);
    live.runCommitOrAbort();
    const log = live.wal;
    for (let length = 1; length <= log.length; length++) {
      const prefix = log.slice(0, length);
      const replay = () => {
        let saved = JSON.parse(JSON.stringify(prefix));
        const engine = new EcommerceStoreTwoPhaseCoordinator({ wal: saved, persist: next => { saved = next; } });
        const outcome = prefix.some(r => r.type === 'COMMIT') ? 'COMMIT' : 'ABORT';
        engine.recoverFromWal();
        assertOutcome(engine, outcome);
        assert.deepEqual(engine.state.ops, operations);
        assert.deepEqual(engine.wal.slice(0, length), prefix);
        assert.deepEqual(engine.wal, saved);
        const first = engine.state;
        const firstLog = engine.wal;
        engine.crash();
        assert.deepEqual(engine.recoverFromWal(), first);
        assert.deepEqual(engine.wal, firstLog);
        return firstLog;
      };
      assert.deepEqual(replay(), replay());
    }
  }
});

test('failed WAL writes cannot publish a decision or lose a durable decision', () => {
  for (const failedRecord of ['COMMIT', 'ACK']) {
    let saved = [];
    let fail = true;
    const engine = begin({ persist: next => {
      if (fail && next.at(-1).type === failedRecord) throw new Error('Storage full');
      saved = next;
    } });
    engine.runPreparePhase();
    assert.throws(() => engine.runCommitOrAbort(), /Storage full/);
    assert.equal(engine.offline, true);
    assert.deepEqual(engine.wal, saved);
    assert.ok(!saved.some(r => r.type === failedRecord));
    assert.throws(() => engine.runCommitOrAbort(), /Recover/);
    fail = false;
    engine.recoverFromWal();
    assertOutcome(engine, failedRecord === 'COMMIT' ? 'ABORT' : 'COMMIT');
  }
});

test('invalid inputs and out-of-order phases leave the WAL intact', () => {
  const engine = new EcommerceStoreTwoPhaseCoordinator();
  assert.throws(() => engine.runPreparePhase());
  assert.throws(() => engine.beginTransaction(' ', operations));
  assert.throws(() => engine.beginTransaction('TX', []));
  assert.deepEqual(engine.wal, []);
  engine.beginTransaction('TX', operations);
  const before = engine.wal;
  assert.throws(() => engine.beginTransaction('other', operations));
  assert.throws(() => engine.runPreparePhase(['Ready', 'Ready']));
  assert.throws(() => engine.runPreparePhase(['Ready', 'Later', 'Ready']));
  assert.throws(() => engine.runCommitOrAbort());
  assert.throws(() => engine.deliverDecision());
  assert.deepEqual(engine.wal, before);
  engine.crash();
  assert.equal(engine.state.txId, null);
  assert.throws(() => engine.beginTransaction('other', operations), /Recover/);
  assert.throws(() => engine.runPreparePhase(), /Recover/);
  assert.throws(() => engine.deliverDecision(), /Recover/);
  engine.recoverFromWal();
  assertOutcome(engine, 'ABORT');
});

test('recovery isolates consecutive transactions and preserves earlier records', () => {
  const engine = begin();
  engine.runPreparePhase();
  engine.runCommitOrAbort();
  const earlier = engine.wal;
  engine.runCommitOrAbort();
  assert.deepEqual(engine.wal, earlier);
  assert.throws(() => engine.beginTransaction(' checkout-42 ', operations), /new transaction ID/);
  const nextOps = [{ sku: 'B' }];
  engine.beginTransaction('checkout-43', nextOps);
  nextOps[0].sku = 'changed';
  engine.state.ops[0].sku = 'changed';
  engine.wal.at(-1).ops[0].sku = 'changed';
  engine.crash();
  engine.recoverFromWal();
  assert.equal(engine.state.txId, 'checkout-43');
  assert.deepEqual(engine.state.ops, [{ sku: 'B' }]);
  assert.deepEqual(engine.wal.slice(0, earlier.length), earlier);
  assertOutcome(engine, 'ABORT');
});

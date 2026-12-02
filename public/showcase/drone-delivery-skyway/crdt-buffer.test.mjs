import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { DroneDeliverySkywayCrdtBuffer, comparePositions } from './crdt-buffer.js';

function syncReplicas(target, ops) {
  for (const op of ops) {
    target.applyRemoteOp(structuredClone(op));
  }
}

describe('DroneDeliverySkywayCrdtBuffer — Concurrent Conflicting Insertions', () => {
  test('converges deterministically when two replicas insert concurrently at index 0', () => {
    const replicaA = new DroneDeliverySkywayCrdtBuffer('Client-A');
    const replicaB = new DroneDeliverySkywayCrdtBuffer('Client-B');

    const opA = replicaA.localInsert('X', 0);
    const opB = replicaB.localInsert('Y', 0);

    replicaA.applyRemoteOp(structuredClone(opB));
    replicaB.applyRemoteOp(structuredClone(opA));

    assert.equal(replicaA.getText(), replicaB.getText());
    assert.equal(replicaA.getText(), 'XY');
  });

  test('converges on multi-character concurrent insertions at identical mid-buffer index', () => {
    const replicaA = new DroneDeliverySkywayCrdtBuffer('Client-A');
    const replicaB = new DroneDeliverySkywayCrdtBuffer('Client-B');

    const seed = 'AC';
    for (let i = 0; i < seed.length; i += 1) {
      const op = replicaA.localInsert(seed[i], i);
      replicaB.applyRemoteOp(structuredClone(op));
    }

    const opsA = [
      replicaA.localInsert('1', 1),
      replicaA.localInsert('2', 2),
    ];
    const opsB = [
      replicaB.localInsert('8', 1),
      replicaB.localInsert('9', 2),
    ];

    syncReplicas(replicaA, opsB);
    syncReplicas(replicaB, opsA);

    assert.equal(replicaA.getText(), replicaB.getText());
    assert.equal(replicaA.getText().length, 6);
    assert.ok(replicaA.getText().startsWith('A'));
    assert.ok(replicaA.getText().endsWith('C'));
  });

  test('supports inserting strictly between two concurrently collided characters', () => {
    const replicaA = new DroneDeliverySkywayCrdtBuffer('Client-A');
    const replicaB = new DroneDeliverySkywayCrdtBuffer('Client-B');

    const opA = replicaA.localInsert('A', 0);
    const opB = replicaB.localInsert('B', 0);

    replicaA.applyRemoteOp(structuredClone(opB));
    replicaB.applyRemoteOp(structuredClone(opA));
    assert.equal(replicaA.getText(), 'AB');

    const midOp = replicaA.localInsert('-', 1);
    replicaB.applyRemoteOp(structuredClone(midOp));

    assert.equal(replicaA.getText(), 'A-B');
    assert.equal(replicaB.getText(), 'A-B');
    assert.ok(comparePositions(opA.pos, midOp.pos) < 0);
    assert.ok(comparePositions(midOp.pos, opB.pos) < 0);
  });
});

describe('DroneDeliverySkywayCrdtBuffer — Out-of-Order Operation Convergence', () => {
  test('converges when sequential inserts arrive in reverse or shuffled order', () => {
    const replicaA = new DroneDeliverySkywayCrdtBuffer('Client-A');
    const replicaB = new DroneDeliverySkywayCrdtBuffer('Client-B');
    const replicaC = new DroneDeliverySkywayCrdtBuffer('Client-C');

    const word = 'SKYWAY';
    const ops = [];
    for (let i = 0; i < word.length; i += 1) {
      ops.push(replicaA.localInsert(word[i], i));
    }

    syncReplicas(replicaB, [...ops].reverse());
    syncReplicas(replicaC, [ops[3], ops[5], ops[0], ops[4], ops[1], ops[2]]);

    assert.equal(replicaB.getText(), 'SKYWAY');
    assert.equal(replicaC.getText(), 'SKYWAY');
    assert.equal(replicaA.getText(), replicaB.getText());
    assert.equal(replicaB.getText(), replicaC.getText());
  });

  test('handles deep fractional index prepending at index 0 without precision loss', () => {
    const replicaA = new DroneDeliverySkywayCrdtBuffer('Client-A');
    const replicaB = new DroneDeliverySkywayCrdtBuffer('Client-B');

    const ops = [];
    const chars = 'ZYXWVUTSRQPONMLKJIHGFEDCBA';
    for (const ch of chars) {
      ops.push(replicaA.localInsert(ch, 0));
    }

    syncReplicas(replicaB, [...ops].reverse());

    const expected = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    assert.equal(replicaA.getText(), expected);
    assert.equal(replicaB.getText(), expected);
  });
});

describe('DroneDeliverySkywayCrdtBuffer — Delete-Insert Ordering & Idempotency', () => {
  test('converges when a delete operation arrives before its corresponding insert', () => {
    const replicaA = new DroneDeliverySkywayCrdtBuffer('Client-A');
    const replicaB = new DroneDeliverySkywayCrdtBuffer('Client-B');

    const insX = replicaA.localInsert('X', 0);
    const insY = replicaA.localInsert('Y', 1);
    const delX = replicaA.localDelete(0);

    replicaB.applyRemoteOp(structuredClone(delX));
    replicaB.applyRemoteOp(structuredClone(insY));
    replicaB.applyRemoteOp(structuredClone(insX));

    assert.equal(replicaA.getText(), 'Y');
    assert.equal(replicaB.getText(), 'Y');
  });

  test('converges on concurrent delete and insert at the same index regardless of sync order', () => {
    const origin = new DroneDeliverySkywayCrdtBuffer('Seed');
    const seedOps = [];
    for (const [idx, ch] of ['A', 'I', 'R'].entries()) {
      seedOps.push(origin.localInsert(ch, idx));
    }

    const replicaA = new DroneDeliverySkywayCrdtBuffer('Client-A');
    const replicaB = new DroneDeliverySkywayCrdtBuffer('Client-B');
    syncReplicas(replicaA, seedOps);
    syncReplicas(replicaB, seedOps);

    const delOp = replicaA.localDelete(1);
    const insOp = replicaB.localInsert('X', 1);

    replicaA.applyRemoteOp(structuredClone(insOp));
    replicaB.applyRemoteOp(structuredClone(delOp));

    assert.equal(replicaA.getText(), replicaB.getText());
    assert.equal(replicaA.getText(), 'AXR');
  });

  test('duplicate remote delivery is idempotent and invalid ops are rejected safely', () => {
    const replicaA = new DroneDeliverySkywayCrdtBuffer('Client-A');
    const replicaB = new DroneDeliverySkywayCrdtBuffer('Client-B');

    assert.equal(replicaA.localDelete(0), null);
    assert.equal(replicaA.localDelete(-1), null);
    assert.equal(replicaA.localInsert('', 0), null);
    assert.equal(replicaA.localInsert(null, 0), null);
    assert.equal(replicaB.applyRemoteOp(null), false);
    assert.equal(replicaB.applyRemoteOp({ type: 'insert', id: { clock: 1, siteId: 'X' }, pos: [] }), false);

    const ins = replicaA.localInsert('D', 0);
    assert.equal(replicaB.applyRemoteOp(structuredClone(ins)), true);
    assert.equal(replicaB.applyRemoteOp(structuredClone(ins)), false);
    assert.equal(replicaB.getText(), 'D');
  });
});

describe('DroneDeliverySkywayCrdtBuffer — Final Text Equivalence Across Replicas', () => {
  test('maintains final text equivalence across three replicas under arbitrary delivery permutations', () => {
    const rA = new DroneDeliverySkywayCrdtBuffer('Tower-A');
    const rB = new DroneDeliverySkywayCrdtBuffer('Dispatch-B');
    const rC = new DroneDeliverySkywayCrdtBuffer('Relay-C');

    const seed = 'LANE';
    const seedOps = [];
    for (let i = 0; i < seed.length; i += 1) {
      seedOps.push(rA.localInsert(seed[i], i));
    }
    syncReplicas(rB, seedOps);
    syncReplicas(rC, seedOps);

    const opsA = [rA.localInsert('-', 4), rA.localInsert('1', 5)];
    const opsB = [rB.localDelete(2), rB.localInsert('3', 2)];
    const opsC = [rC.localInsert('!', 4)];

    syncReplicas(rA, opsB);
    syncReplicas(rA, opsC);

    syncReplicas(rB, opsC);
    syncReplicas(rB, opsA);

    syncReplicas(rC, [...opsA].reverse());
    syncReplicas(rC, [...opsB].reverse());

    assert.equal(rA.getText(), rB.getText());
    assert.equal(rB.getText(), rC.getText());
    assert.ok(rA.getClock() > 0 && rB.getClock() > 0 && rC.getClock() > 0);
    assert.ok(rA.getOpLog().length > 0);
  });
});

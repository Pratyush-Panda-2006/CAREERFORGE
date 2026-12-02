import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { RoboticsAutomataCrdtBuffer } from './crdt-buffer.js';

function syncReplicas(source, target, ops) {
  for (const op of ops) {
    target.applyRemoteOp(structuredClone(op));
  }
}

describe('RoboticsAutomataCrdtBuffer — Concurrent Conflicting Insertions', () => {
  test('converges deterministically when two replicas insert at index 0 concurrently', () => {
    const replicaA = new RoboticsAutomataCrdtBuffer('Client-A');
    const replicaB = new RoboticsAutomataCrdtBuffer('Client-B');

    const opA = replicaA.localInsert('X', 0);
    const opB = replicaB.localInsert('Y', 0);

    replicaA.applyRemoteOp(structuredClone(opB));
    replicaB.applyRemoteOp(structuredClone(opA));

    assert.equal(replicaA.getText(), replicaB.getText());
    assert.equal(replicaA.getText(), 'XY');
  });

  test('converges on multi-character concurrent insertions at identical mid-buffer index', () => {
    const replicaA = new RoboticsAutomataCrdtBuffer('Client-A');
    const replicaB = new RoboticsAutomataCrdtBuffer('Client-B');

    const seed = 'AC';
    for (let i = 0; i < seed.length; i++) {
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

    syncReplicas(replicaA, replicaB, opsA);
    syncReplicas(replicaB, replicaA, opsB);

    assert.equal(replicaA.getText(), replicaB.getText());
    assert.equal(replicaA.getText().length, 6);
    assert.ok(replicaA.getText().startsWith('A'));
    assert.ok(replicaA.getText().endsWith('C'));
  });

  test('supports inserting strictly between two concurrently collided characters', () => {
    const replicaA = new RoboticsAutomataCrdtBuffer('Client-A');
    const replicaB = new RoboticsAutomataCrdtBuffer('Client-B');

    const opA = replicaA.localInsert('A', 0);
    const opB = replicaB.localInsert('B', 0);

    replicaA.applyRemoteOp(structuredClone(opB));
    replicaB.applyRemoteOp(structuredClone(opA));
    assert.equal(replicaA.getText(), 'AB');

    const midOp = replicaA.localInsert('-', 1);
    replicaB.applyRemoteOp(structuredClone(midOp));

    assert.equal(replicaA.getText(), 'A-B');
    assert.equal(replicaB.getText(), 'A-B');
  });
});

describe('RoboticsAutomataCrdtBuffer — Out-of-Order Operation Convergence', () => {
  test('converges when sequential dependent inserts arrive in reverse order', () => {
    const replicaA = new RoboticsAutomataCrdtBuffer('Client-A');
    const replicaB = new RoboticsAutomataCrdtBuffer('Client-B');
    const replicaC = new RoboticsAutomataCrdtBuffer('Client-C');

    const word = 'SERVO';
    const ops = [];
    for (let i = 0; i < word.length; i++) {
      ops.push(replicaA.localInsert(word[i], i));
    }

    // Deliver in reverse order to B, and shuffled order to C
    syncReplicas(replicaA, replicaB, [...ops].reverse());
    syncReplicas(replicaA, replicaC, [ops[2], ops[4], ops[0], ops[3], ops[1]]);

    assert.equal(replicaB.getText(), 'SERVO');
    assert.equal(replicaC.getText(), 'SERVO');
    assert.equal(replicaA.getText(), replicaB.getText());
    assert.equal(replicaB.getText(), replicaC.getText());
  });

  test('handles deep fractional index prepending at index 0 without precision loss', () => {
    const replicaA = new RoboticsAutomataCrdtBuffer('Client-A');
    const replicaB = new RoboticsAutomataCrdtBuffer('Client-B');

    const ops = [];
    const chars = 'ZYXWVUTSRQPONMLKJIHGFEDCBA';
    for (const ch of chars) {
      ops.push(replicaA.localInsert(ch, 0));
    }

    syncReplicas(replicaA, replicaB, [...ops].reverse());

    const expected = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    assert.equal(replicaA.getText(), expected);
    assert.equal(replicaB.getText(), expected);
  });
});

describe('RoboticsAutomataCrdtBuffer — Delete-Insert Ordering & Idempotency', () => {
  test('converges when a delete operation arrives before its corresponding insert', () => {
    const replicaA = new RoboticsAutomataCrdtBuffer('Client-A');
    const replicaB = new RoboticsAutomataCrdtBuffer('Client-B');

    const insX = replicaA.localInsert('X', 0);
    const insY = replicaA.localInsert('Y', 1);
    const delX = replicaA.localDelete(0);

    // Deliver delete BEFORE insert of 'X' on replica B
    replicaB.applyRemoteOp(structuredClone(delX));
    replicaB.applyRemoteOp(structuredClone(insY));
    replicaB.applyRemoteOp(structuredClone(insX));

    assert.equal(replicaA.getText(), 'Y');
    assert.equal(replicaB.getText(), 'Y');
  });

  test('converges on concurrent delete and insert at the same index regardless of sync order', () => {
    const seedOps = [];
    const origin = new RoboticsAutomataCrdtBuffer('Seed');
    for (const [idx, ch] of ['R', 'O', 'B'].entries()) {
      seedOps.push(origin.localInsert(ch, idx));
    }

    const replicaA = new RoboticsAutomataCrdtBuffer('Client-A');
    const replicaB = new RoboticsAutomataCrdtBuffer('Client-B');
    syncReplicas(origin, replicaA, seedOps);
    syncReplicas(origin, replicaB, seedOps);

    // Client A deletes 'O' at index 1; Client B inserts 'X' at index 1
    const delOp = replicaA.localDelete(1);
    const insOp = replicaB.localInsert('X', 1);

    replicaA.applyRemoteOp(structuredClone(insOp));
    replicaB.applyRemoteOp(structuredClone(delOp));

    assert.equal(replicaA.getText(), replicaB.getText());
    assert.equal(replicaA.getText(), 'RXB');
  });

  test('duplicate remote operation delivery is idempotent', () => {
    const replicaA = new RoboticsAutomataCrdtBuffer('Client-A');
    const replicaB = new RoboticsAutomataCrdtBuffer('Client-B');

    const ins = replicaA.localInsert('K', 0);
    assert.equal(replicaB.applyRemoteOp(structuredClone(ins)), true);
    assert.equal(replicaB.applyRemoteOp(structuredClone(ins)), false);
    assert.equal(replicaB.getText(), 'K');
  });
});

describe('RoboticsAutomataCrdtBuffer — Final Text Equivalence & Lamport Clocks', () => {
  test('maintains final text equivalence across three replicas with mixed edits and Lamport progression', () => {
    const rA = new RoboticsAutomataCrdtBuffer('Node-A');
    const rB = new RoboticsAutomataCrdtBuffer('Node-B');
    const rC = new RoboticsAutomataCrdtBuffer('Node-C');

    const seed = 'BOT';
    const seedOps = [];
    for (let i = 0; i < seed.length; i++) {
      seedOps.push(rA.localInsert(seed[i], i));
    }
    syncReplicas(rA, rB, seedOps);
    syncReplicas(rA, rC, seedOps);

    const opsA = [rA.localInsert('-', 3), rA.localInsert('1', 4)];
    const opsB = [rB.localDelete(1), rB.localInsert('0', 1)];
    const opsC = [rC.localInsert('!', 3)];

    // Different delivery orders on each replica
    syncReplicas(rB, rA, opsB);
    syncReplicas(rC, rA, opsC);

    syncReplicas(rC, rB, opsC);
    syncReplicas(rA, rB, opsA);

    syncReplicas(rA, rC, [...opsA].reverse());
    syncReplicas(rB, rC, [...opsB].reverse());

    assert.equal(rA.getText(), rB.getText());
    assert.equal(rB.getText(), rC.getText());
    assert.ok(rA.clock > 0 && rB.clock > 0 && rC.clock > 0);
  });
});

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { QuantumForgeCrdtBuffer, comparePositions } from './crdt-buffer.js';

function deliverOps(target, ops) {
  for (const op of ops) {
    target.applyRemoteOp(structuredClone(op));
  }
}

describe('QuantumForgeCrdtBuffer — Concurrent Conflicting Insertions', () => {
  test('converges deterministically when two replicas insert at index 0 concurrently', () => {
    const replicaA = new QuantumForgeCrdtBuffer('Client-A');
    const replicaB = new QuantumForgeCrdtBuffer('Client-B');

    const opA = replicaA.localInsert('Q', 0);
    const opB = replicaB.localInsert('Z', 0);

    replicaA.applyRemoteOp(structuredClone(opB));
    replicaB.applyRemoteOp(structuredClone(opA));

    assert.equal(replicaA.getText(), replicaB.getText());
    assert.equal(replicaA.getText(), 'QZ');
  });

  test('converges identically regardless of delivery order on concurrent mid-buffer insertions', () => {
    const seed = 'AC';
    const origin = new QuantumForgeCrdtBuffer('Seed');
    const seedOps = [...seed].map((ch, idx) => origin.localInsert(ch, idx));

    const replicaA = new QuantumForgeCrdtBuffer('Client-A');
    const replicaB = new QuantumForgeCrdtBuffer('Client-B');
    deliverOps(replicaA, seedOps);
    deliverOps(replicaB, seedOps);

    const opsA = [
      replicaA.localInsert('1', 1),
      replicaA.localInsert('2', 2),
    ];
    const opsB = [
      replicaB.localInsert('8', 1),
      replicaB.localInsert('9', 2),
    ];

    deliverOps(replicaA, opsB);
    deliverOps(replicaB, opsA);

    assert.equal(replicaA.getText(), replicaB.getText());
    assert.equal(replicaA.getText().length, 6);
    assert.ok(replicaA.getText().startsWith('A'));
    assert.ok(replicaA.getText().endsWith('C'));
  });

  test('allocates valid fractional positions strictly between concurrently collided characters', () => {
    const replicaA = new QuantumForgeCrdtBuffer('Client-A');
    const replicaB = new QuantumForgeCrdtBuffer('Client-B');

    const opA = replicaA.localInsert('H', 0);
    const opB = replicaB.localInsert('X', 0);

    replicaA.applyRemoteOp(structuredClone(opB));
    replicaB.applyRemoteOp(structuredClone(opA));
    assert.equal(replicaA.getText(), 'HX');

    const midOp = replicaA.localInsert('-', 1);
    assert.ok(comparePositions(opA.pos, midOp.pos) < 0);
    assert.ok(comparePositions(midOp.pos, opB.pos) < 0);

    replicaB.applyRemoteOp(structuredClone(midOp));
    assert.equal(replicaA.getText(), 'H-X');
    assert.equal(replicaB.getText(), 'H-X');
  });
});

describe('QuantumForgeCrdtBuffer — Out-of-Order Operation Convergence', () => {
  test('converges when sequential dependent inserts arrive in reverse and shuffled order', () => {
    const replicaA = new QuantumForgeCrdtBuffer('Client-A');
    const replicaB = new QuantumForgeCrdtBuffer('Client-B');
    const replicaC = new QuantumForgeCrdtBuffer('Client-C');

    const word = 'FORGE';
    const ops = [...word].map((ch, idx) => replicaA.localInsert(ch, idx));

    deliverOps(replicaB, [...ops].reverse());
    deliverOps(replicaC, [ops[3], ops[1], ops[4], ops[0], ops[2]]);

    assert.equal(replicaB.getText(), 'FORGE');
    assert.equal(replicaC.getText(), 'FORGE');
    assert.equal(replicaA.getText(), replicaB.getText());
    assert.equal(replicaB.getText(), replicaC.getText());
  });

  test('handles deep repeated prepending at index 0 without precision collapse', () => {
    const replicaA = new QuantumForgeCrdtBuffer('Client-A');
    const replicaB = new QuantumForgeCrdtBuffer('Client-B');

    const chars = 'ZYXWVUTSRQPONMLKJIHGFEDCBA';
    const ops = [...chars].map((ch) => replicaA.localInsert(ch, 0));

    deliverOps(replicaB, [...ops].reverse());

    const expected = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    assert.equal(replicaA.getText(), expected);
    assert.equal(replicaB.getText(), expected);
  });
});

describe('QuantumForgeCrdtBuffer — Delete-Insert Ordering & Idempotency', () => {
  test('applies tombstones cleanly when delete arrives before its corresponding insert', () => {
    const replicaA = new QuantumForgeCrdtBuffer('Client-A');
    const replicaB = new QuantumForgeCrdtBuffer('Client-B');

    const insX = replicaA.localInsert('X', 0);
    const insY = replicaA.localInsert('Y', 1);
    const delX = replicaA.localDelete(0);

    // Out-of-order delivery: delete of X arrives before insert of X
    replicaB.applyRemoteOp(structuredClone(delX));
    replicaB.applyRemoteOp(structuredClone(insY));
    replicaB.applyRemoteOp(structuredClone(insX));

    assert.equal(replicaA.getText(), 'Y');
    assert.equal(replicaB.getText(), 'Y');
  });

  test('converges on concurrent delete and insert at the same index under opposite delivery orders', () => {
    const origin = new QuantumForgeCrdtBuffer('Seed');
    const seedOps = ['Q', '0', 'H'].map((ch, idx) => origin.localInsert(ch, idx));

    const replicaA1 = new QuantumForgeCrdtBuffer('Client-A');
    const replicaB1 = new QuantumForgeCrdtBuffer('Client-B');
    deliverOps(replicaA1, seedOps);
    deliverOps(replicaB1, seedOps);

    const delOp = replicaA1.localDelete(1);
    const insOp = replicaB1.localInsert('1', 1);

    replicaA1.applyRemoteOp(structuredClone(insOp));
    replicaB1.applyRemoteOp(structuredClone(delOp));

    assert.equal(replicaA1.getText(), 'Q1H');
    assert.equal(replicaB1.getText(), 'Q1H');
  });

  test('ignores duplicate remote operations idempotently', () => {
    const replicaA = new QuantumForgeCrdtBuffer('Client-A');
    const replicaB = new QuantumForgeCrdtBuffer('Client-B');

    const ins = replicaA.localInsert('K', 0);
    assert.equal(replicaB.applyRemoteOp(structuredClone(ins)), true);
    assert.equal(replicaB.applyRemoteOp(structuredClone(ins)), false);
    assert.equal(replicaB.getText(), 'K');

    const del = replicaA.localDelete(0);
    assert.equal(replicaB.applyRemoteOp(structuredClone(del)), true);
    assert.equal(replicaB.applyRemoteOp(structuredClone(del)), false);
    assert.equal(replicaB.getText(), '');
  });
});

describe('QuantumForgeCrdtBuffer — Final Text Equivalence & Lamport Clocks', () => {
  test('maintains final text equivalence across three replicas under mixed operations and permutations', () => {
    const rA = new QuantumForgeCrdtBuffer('Node-A');
    const rB = new QuantumForgeCrdtBuffer('Node-B');
    const rC = new QuantumForgeCrdtBuffer('Node-C');

    const seedOps = [...'QUBIT'].map((ch, idx) => rA.localInsert(ch, idx));
    deliverOps(rB, seedOps);
    deliverOps(rC, seedOps);

    const opsA = [rA.localInsert('[', 5), rA.localInsert('0', 6), rA.localInsert(']', 7)];
    const opsB = [rB.localDelete(2), rB.localInsert('P', 2)];
    const opsC = [rC.localInsert('=', 5), rC.localInsert('X', 6)];

    deliverOps(rA, opsB);
    deliverOps(rA, opsC);

    deliverOps(rB, [...opsC].reverse());
    deliverOps(rB, [...opsA].reverse());

    deliverOps(rC, [...opsA].reverse());
    deliverOps(rC, [...opsB].reverse());

    assert.equal(rA.getText(), rB.getText());
    assert.equal(rB.getText(), rC.getText());
  });

  test('advances Lamport clock monotonically beyond max(local, remote) on remote ops', () => {
    const rA = new QuantumForgeCrdtBuffer('Node-A');
    const rB = new QuantumForgeCrdtBuffer('Node-B');

    rA.localInsert('A', 0);
    rA.localInsert('B', 1);
    const op3 = rA.localInsert('C', 2); // clock = 3

    assert.equal(rB.clock, 0);
    rB.applyRemoteOp(structuredClone(op3));
    assert.equal(rB.clock, 4);

    const localAfter = rB.localInsert('D', 1);
    assert.equal(localAfter.clock, 5);
  });

  test('handles invalid/out-of-bounds local operations safely without mutating state', () => {
    const r = new QuantumForgeCrdtBuffer('Node-A');
    assert.equal(r.localInsert('', 0), null);
    assert.equal(r.localInsert(null, 0), null);
    assert.equal(r.localDelete(0), null);
    assert.equal(r.localDelete(-1), null);
    assert.equal(r.applyRemoteOp(null), false);
    assert.equal(r.getText(), '');
    assert.equal(r.clock, 0);
  });
});

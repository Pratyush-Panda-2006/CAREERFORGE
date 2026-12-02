import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { PetAdoptionHavenCrdtBuffer } from './crdt-buffer.js';

function syncReplicas(target, ops) {
  for (const op of ops) {
    target.applyRemoteOp(structuredClone(op));
  }
}

describe('PetAdoptionHavenCrdtBuffer — Concurrent Conflicting Insertions', () => {
  test('converges deterministically when two replicas insert concurrently at index 0', () => {
    const replicaA = new PetAdoptionHavenCrdtBuffer('Client-A');
    const replicaB = new PetAdoptionHavenCrdtBuffer('Client-B');

    const opA = replicaA.localInsert('P', 0);
    const opB = replicaB.localInsert('Q', 0);

    replicaA.applyRemoteOp(structuredClone(opB));
    replicaB.applyRemoteOp(structuredClone(opA));

    assert.equal(replicaA.getText(), replicaB.getText());
    assert.equal(replicaA.getText(), 'PQ');
  });

  test('converges on multi-character concurrent insertions at identical mid-buffer index', () => {
    const replicaA = new PetAdoptionHavenCrdtBuffer('Client-A');
    const replicaB = new PetAdoptionHavenCrdtBuffer('Client-B');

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
    const replicaA = new PetAdoptionHavenCrdtBuffer('Client-A');
    const replicaB = new PetAdoptionHavenCrdtBuffer('Client-B');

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

describe('PetAdoptionHavenCrdtBuffer — Out-of-Order Operation Convergence', () => {
  test('converges when sequential inserts arrive in reverse or shuffled order', () => {
    const replicaA = new PetAdoptionHavenCrdtBuffer('Client-A');
    const replicaB = new PetAdoptionHavenCrdtBuffer('Client-B');
    const replicaC = new PetAdoptionHavenCrdtBuffer('Client-C');

    const word = 'PAWS!';
    const ops = [];
    for (let i = 0; i < word.length; i += 1) {
      ops.push(replicaA.localInsert(word[i], i));
    }

    syncReplicas(replicaB, [...ops].reverse());
    syncReplicas(replicaC, [ops[2], ops[4], ops[0], ops[3], ops[1]]);

    assert.equal(replicaB.getText(), 'PAWS!');
    assert.equal(replicaC.getText(), 'PAWS!');
    assert.equal(replicaA.getText(), replicaB.getText());
    assert.equal(replicaB.getText(), replicaC.getText());
  });

  test('handles deep fractional index prepending at index 0 without precision loss', () => {
    const replicaA = new PetAdoptionHavenCrdtBuffer('Client-A');
    const replicaB = new PetAdoptionHavenCrdtBuffer('Client-B');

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

describe('PetAdoptionHavenCrdtBuffer — Delete-Insert Ordering & Idempotency', () => {
  test('converges when a delete operation arrives before its corresponding insert', () => {
    const replicaA = new PetAdoptionHavenCrdtBuffer('Client-A');
    const replicaB = new PetAdoptionHavenCrdtBuffer('Client-B');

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
    const origin = new PetAdoptionHavenCrdtBuffer('Seed');
    const seedOps = [];
    for (const [idx, ch] of ['D', 'O', 'G'].entries()) {
      seedOps.push(origin.localInsert(ch, idx));
    }

    const replicaA = new PetAdoptionHavenCrdtBuffer('Client-A');
    const replicaB = new PetAdoptionHavenCrdtBuffer('Client-B');
    syncReplicas(replicaA, seedOps);
    syncReplicas(replicaB, seedOps);

    const delOp = replicaA.localDelete(1);
    const insOp = replicaB.localInsert('A', 1);

    replicaA.applyRemoteOp(structuredClone(insOp));
    replicaB.applyRemoteOp(structuredClone(delOp));

    assert.equal(replicaA.getText(), replicaB.getText());
    assert.equal(replicaA.getText(), 'DAG');
  });

  test('duplicate remote operation delivery is idempotent and invalid inputs are safely ignored', () => {
    const replicaA = new PetAdoptionHavenCrdtBuffer('Client-A');
    const replicaB = new PetAdoptionHavenCrdtBuffer('Client-B');

    assert.equal(replicaA.localDelete(0), null);
    assert.equal(replicaA.localDelete(-1), null);
    assert.equal(replicaA.localInsert('', 0), null);
    assert.equal(replicaA.localInsert(null, 0), null);
    assert.equal(replicaB.applyRemoteOp(null), false);
    assert.equal(replicaB.applyRemoteOp({ type: 'insert' }), false);

    const ins = replicaA.localInsert('L', 0);
    assert.equal(replicaB.applyRemoteOp(structuredClone(ins)), true);
    const clockAfterFirst = replicaB.getClock();
    assert.equal(replicaB.applyRemoteOp(structuredClone(ins)), false);
    assert.equal(replicaB.getClock(), clockAfterFirst);
    assert.equal(replicaB.getText(), 'L');
  });

  test('converges when two replicas concurrently delete the same character', () => {
    const origin = new PetAdoptionHavenCrdtBuffer('Seed');
    const seedOps = [
      origin.localInsert('C', 0),
      origin.localInsert('A', 1),
      origin.localInsert('T', 2),
    ];

    const replicaA = new PetAdoptionHavenCrdtBuffer('Client-A');
    const replicaB = new PetAdoptionHavenCrdtBuffer('Client-B');
    syncReplicas(replicaA, seedOps);
    syncReplicas(replicaB, seedOps);

    const delA = replicaA.localDelete(1);
    const delB = replicaB.localDelete(1);

    assert.equal(replicaA.applyRemoteOp(structuredClone(delB)), true);
    assert.equal(replicaB.applyRemoteOp(structuredClone(delA)), true);

    assert.equal(replicaA.getText(), 'CT');
    assert.equal(replicaB.getText(), 'CT');
  });
});

describe('PetAdoptionHavenCrdtBuffer — Final Text Equivalence Across Replicas', () => {
  test('maintains final text equivalence across three replicas under arbitrary delivery permutations', () => {
    const rA = new PetAdoptionHavenCrdtBuffer('Intake-A');
    const rB = new PetAdoptionHavenCrdtBuffer('Foster-B');
    const rC = new PetAdoptionHavenCrdtBuffer('Vet-C');

    const seed = 'LUNA';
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
    assert.ok(rA.clock > 0 && rB.clock > 0 && rC.clock > 0);
  });
});

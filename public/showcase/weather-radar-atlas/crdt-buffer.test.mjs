import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { WeatherRadarAtlasCrdtBuffer } from './crdt-buffer.js';

function syncReplicas(target, ops) {
  for (const op of ops) {
    target.applyRemoteOp(structuredClone(op));
  }
}

describe('WeatherRadarAtlasCrdtBuffer — Concurrent Conflicting Insertions', () => {
  test('converges deterministically when two replicas insert concurrently at index 0', () => {
    const replicaA = new WeatherRadarAtlasCrdtBuffer('Client-A');
    const replicaB = new WeatherRadarAtlasCrdtBuffer('Client-B');

    const opA = replicaA.localInsert('X', 0);
    const opB = replicaB.localInsert('Y', 0);

    replicaA.applyRemoteOp(structuredClone(opB));
    replicaB.applyRemoteOp(structuredClone(opA));

    assert.equal(replicaA.getText(), replicaB.getText());
    assert.equal(replicaA.getText(), 'XY');
  });

  test('converges on multi-character concurrent insertions at identical mid-buffer index', () => {
    const replicaA = new WeatherRadarAtlasCrdtBuffer('Client-A');
    const replicaB = new WeatherRadarAtlasCrdtBuffer('Client-B');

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
    const replicaA = new WeatherRadarAtlasCrdtBuffer('Client-A');
    const replicaB = new WeatherRadarAtlasCrdtBuffer('Client-B');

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

describe('WeatherRadarAtlasCrdtBuffer — Out-of-Order Operation Convergence', () => {
  test('converges when sequential inserts arrive in reverse or shuffled order', () => {
    const replicaA = new WeatherRadarAtlasCrdtBuffer('Client-A');
    const replicaB = new WeatherRadarAtlasCrdtBuffer('Client-B');
    const replicaC = new WeatherRadarAtlasCrdtBuffer('Client-C');

    const word = 'RADAR';
    const ops = [];
    for (let i = 0; i < word.length; i += 1) {
      ops.push(replicaA.localInsert(word[i], i));
    }

    syncReplicas(replicaB, [...ops].reverse());
    syncReplicas(replicaC, [ops[2], ops[4], ops[0], ops[3], ops[1]]);

    assert.equal(replicaB.getText(), 'RADAR');
    assert.equal(replicaC.getText(), 'RADAR');
    assert.equal(replicaA.getText(), replicaB.getText());
    assert.equal(replicaB.getText(), replicaC.getText());
  });

  test('handles deep fractional index prepending at index 0 without precision loss', () => {
    const replicaA = new WeatherRadarAtlasCrdtBuffer('Client-A');
    const replicaB = new WeatherRadarAtlasCrdtBuffer('Client-B');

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

describe('WeatherRadarAtlasCrdtBuffer — Delete-Insert Ordering & Idempotency', () => {
  test('converges when a delete operation arrives before its corresponding insert', () => {
    const replicaA = new WeatherRadarAtlasCrdtBuffer('Client-A');
    const replicaB = new WeatherRadarAtlasCrdtBuffer('Client-B');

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
    const origin = new WeatherRadarAtlasCrdtBuffer('Seed');
    const seedOps = [];
    for (const [idx, ch] of ['H', 'A', 'L'].entries()) {
      seedOps.push(origin.localInsert(ch, idx));
    }

    const replicaA = new WeatherRadarAtlasCrdtBuffer('Client-A');
    const replicaB = new WeatherRadarAtlasCrdtBuffer('Client-B');
    syncReplicas(replicaA, seedOps);
    syncReplicas(replicaB, seedOps);

    const delOp = replicaA.localDelete(1);
    const insOp = replicaB.localInsert('I', 1);

    replicaA.applyRemoteOp(structuredClone(insOp));
    replicaB.applyRemoteOp(structuredClone(delOp));

    assert.equal(replicaA.getText(), replicaB.getText());
    assert.equal(replicaA.getText(), 'HIL');
  });

  test('duplicate remote operation delivery is idempotent and invalid ops return null/false', () => {
    const replicaA = new WeatherRadarAtlasCrdtBuffer('Client-A');
    const replicaB = new WeatherRadarAtlasCrdtBuffer('Client-B');

    assert.equal(replicaA.localDelete(0), null);
    assert.equal(replicaA.localDelete(-1), null);
    assert.equal(replicaA.localInsert('', 0), null);
    assert.equal(replicaB.applyRemoteOp(null), false);
    assert.equal(replicaB.applyRemoteOp({ type: 'insert' }), false);

    const ins = replicaA.localInsert('Z', 0);
    assert.equal(replicaB.applyRemoteOp(structuredClone(ins)), true);
    assert.equal(replicaB.applyRemoteOp(structuredClone(ins)), false);
    assert.equal(replicaB.getText(), 'Z');
  });
});

describe('WeatherRadarAtlasCrdtBuffer — Final Text Equivalence Across Replicas', () => {
  test('maintains final text equivalence across three replicas under arbitrary delivery permutations', () => {
    const rA = new WeatherRadarAtlasCrdtBuffer('Station-A');
    const rB = new WeatherRadarAtlasCrdtBuffer('Station-B');
    const rC = new WeatherRadarAtlasCrdtBuffer('Station-C');

    const seed = 'CELL';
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

  test('advances Lamport logical clocks monotonically across local and remote operations', () => {
    const rA = new WeatherRadarAtlasCrdtBuffer('Client-A');
    const rB = new WeatherRadarAtlasCrdtBuffer('Client-B');

    const op1 = rA.localInsert('A', 0);
    const op2 = rA.localInsert('B', 1);
    const op3 = rA.localInsert('C', 2);
    assert.equal(rA.getClock(), 3);
    assert.equal(op1.clock, 1);
    assert.equal(op3.clock, 3);

    rB.applyRemoteOp(structuredClone(op3));
    assert.equal(rB.getClock(), 4);

    const opB = rB.localInsert('D', 1);
    assert.equal(opB.clock, 5);

    rA.applyRemoteOp(structuredClone(op2));
    rA.applyRemoteOp(structuredClone(opB));
    rB.applyRemoteOp(structuredClone(op1));
    rB.applyRemoteOp(structuredClone(op2));

    assert.equal(rA.getText(), rB.getText());
  });
});

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { LuxuryRealmsCrdtBuffer, comparePositions, formatPosition } from './crdt-buffer.js';

function deliverOps(replica, ops) {
  for (const op of ops) {
    replica.applyRemoteOp(structuredClone(op));
  }
}

function insertString(replica, text, startIndex = 0) {
  const ops = [];
  const chars = Array.from(text);
  for (let i = 0; i < chars.length; i++) {
    ops.push(replica.localInsert(chars[i], startIndex + i));
  }
  return ops;
}

describe('LuxuryRealmsCrdtBuffer — Concurrent Conflicting Insertions', () => {
  test('converges deterministically when two replicas insert concurrently at index 0', () => {
    const clientA = new LuxuryRealmsCrdtBuffer('Client-A');
    const clientB = new LuxuryRealmsCrdtBuffer('Client-B');

    const opA = clientA.localInsert('A', 0);
    const opB = clientB.localInsert('B', 0);

    clientA.applyRemoteOp(structuredClone(opB));
    clientB.applyRemoteOp(structuredClone(opA));

    assert.equal(clientA.getText(), clientB.getText());
    assert.equal(clientA.getText(), 'AB');
  });

  test('converges identically on concurrent multi-char insertions at the exact same mid-buffer index', () => {
    const seedReplica = new LuxuryRealmsCrdtBuffer('Seed');
    const seedOps = insertString(seedReplica, 'LUXURY', 0);

    const clientA = new LuxuryRealmsCrdtBuffer('Client-A');
    const clientB = new LuxuryRealmsCrdtBuffer('Client-B');
    deliverOps(clientA, seedOps);
    deliverOps(clientB, seedOps);

    const opsA = insertString(clientA, '[VIP]', 3);
    const opsB = insertString(clientB, '(JET)', 3);

    deliverOps(clientA, opsB);
    deliverOps(clientB, opsA);

    assert.equal(clientA.getText(), clientB.getText());
    const converged = clientA.getText();
    assert.equal(converged.length, 16);
    assert.ok(converged.startsWith('LUX'));
    assert.ok(converged.endsWith('URY'));

    // Both concurrent bursts preserve their internal relative order and converge identically
    const middle = converged.slice(3, -3);
    assert.match(middle, /\[.*V.*I.*P.*\]/);
    assert.match(middle, /\(.*J.*E.*T.*\)/);
  });

  test('allocates fractional position strictly between concurrently collided characters', () => {
    const clientA = new LuxuryRealmsCrdtBuffer('Client-A');
    const clientB = new LuxuryRealmsCrdtBuffer('Client-B');

    const opA = clientA.localInsert('L', 0);
    const opB = clientB.localInsert('R', 0);

    clientA.applyRemoteOp(structuredClone(opB));
    clientB.applyRemoteOp(structuredClone(opA));
    assert.equal(clientA.getText(), 'LR');

    const midOp = clientA.localInsert('-', 1);
    assert.ok(comparePositions(opA.pos, midOp.pos) < 0);
    assert.ok(comparePositions(midOp.pos, opB.pos) < 0);

    clientB.applyRemoteOp(structuredClone(midOp));
    assert.equal(clientA.getText(), 'L-R');
    assert.equal(clientB.getText(), 'L-R');
  });
});

describe('LuxuryRealmsCrdtBuffer — Out-of-Order Operation Convergence', () => {
  test('converges across three replicas under reverse and scrambled delivery orders', () => {
    const origin = new LuxuryRealmsCrdtBuffer('Client-A');
    const ops = insertString(origin, 'GENEVA-SUITE', 0);

    const replicaReverse = new LuxuryRealmsCrdtBuffer('Client-B');
    const replicaScrambled = new LuxuryRealmsCrdtBuffer('Client-C');

    deliverOps(replicaReverse, [...ops].reverse());

    const scrambled = [
      ops[5], ops[0], ops[11], ops[2], ops[8], ops[1],
      ops[9], ops[4], ops[10], ops[3], ops[7], ops[6]
    ];
    deliverOps(replicaScrambled, scrambled);

    assert.equal(replicaReverse.getText(), 'GENEVA-SUITE');
    assert.equal(replicaScrambled.getText(), 'GENEVA-SUITE');
    assert.equal(origin.getText(), replicaReverse.getText());
  });

  test('supports deep repeated prepending at index 0 and out-of-order replay without precision loss', () => {
    const clientA = new LuxuryRealmsCrdtBuffer('Client-A');
    const clientB = new LuxuryRealmsCrdtBuffer('Client-B');

    const alphabet = 'ZYXWVUTSRQPONMLKJIHGFEDCBA';
    const ops = [...alphabet].map((ch) => clientA.localInsert(ch, 0));

    deliverOps(clientB, [...ops].reverse());

    assert.equal(clientA.getText(), 'ABCDEFGHIJKLMNOPQRSTUVWXYZ');
    assert.equal(clientB.getText(), clientA.getText());
  });
});

describe('LuxuryRealmsCrdtBuffer — Delete-Insert Ordering & Idempotency', () => {
  test('preserves tombstone when delete operation arrives before insert operation', () => {
    const clientA = new LuxuryRealmsCrdtBuffer('Client-A');
    const clientB = new LuxuryRealmsCrdtBuffer('Client-B');

    const insA = clientA.localInsert('A', 0);
    const insB = clientA.localInsert('B', 1);
    const insC = clientA.localInsert('C', 2);
    const delB = clientA.localDelete(1);

    // Deliver delete of 'B' before insert of 'B'
    deliverOps(clientB, [insA, delB, insC, insB]);

    assert.equal(clientA.getText(), 'AC');
    assert.equal(clientB.getText(), 'AC');
    assert.equal(clientB.getAllNodes().length, 3);
  });

  test('handles concurrent delete and adjacent insertion deterministically across replicas', () => {
    const seed = new LuxuryRealmsCrdtBuffer('Seed');
    const seedOps = insertString(seed, 'PALACE', 0);

    const clientA = new LuxuryRealmsCrdtBuffer('Client-A');
    const clientB = new LuxuryRealmsCrdtBuffer('Client-B');
    deliverOps(clientA, seedOps);
    deliverOps(clientB, seedOps);

    // Client A deletes 'L' (index 2) and Client B inserts 'X' right after 'L' (index 3)
    const delOp = clientA.localDelete(2);
    const insOp = clientB.localInsert('X', 3);

    clientA.applyRemoteOp(structuredClone(insOp));
    clientB.applyRemoteOp(structuredClone(delOp));

    assert.equal(clientA.getText(), 'PAXACE');
    assert.equal(clientB.getText(), 'PAXACE');
  });

  test('handles concurrent double-delete and duplicate packet delivery idempotently', () => {
    const seed = new LuxuryRealmsCrdtBuffer('Seed');
    const seedOps = insertString(seed, 'JET', 0);

    const clientA = new LuxuryRealmsCrdtBuffer('Client-A');
    const clientB = new LuxuryRealmsCrdtBuffer('Client-B');
    deliverOps(clientA, seedOps);
    deliverOps(clientB, seedOps);

    const delA = clientA.localDelete(1); // deletes 'E'
    const delB = clientB.localDelete(1); // concurrently deletes 'E'

    assert.equal(clientA.applyRemoteOp(structuredClone(delB)), true);
    assert.equal(clientA.applyRemoteOp(structuredClone(delB)), false); // duplicate ignored
    assert.equal(clientB.applyRemoteOp(structuredClone(delA)), true);
    assert.equal(clientB.applyRemoteOp(structuredClone(seedOps[1])), false); // duplicate insert ignored

    assert.equal(clientA.getText(), 'JT');
    assert.equal(clientB.getText(), 'JT');
  });
});

describe('LuxuryRealmsCrdtBuffer — Lamport Clocks, Clamping & Validation', () => {
  test('advances Lamport logical timestamps strictly on local and remote events', () => {
    const clientA = new LuxuryRealmsCrdtBuffer('Client-A');
    const clientB = new LuxuryRealmsCrdtBuffer('Client-B');

    insertString(clientA, '1234', 0);
    assert.equal(clientA.getClock(), 4);

    const opB = clientB.localInsert('Z', 0);
    assert.equal(opB.clock, 1);

    // Client B receives op from Client A with clock 4 -> advances to max(1, 4) + 1 = 5
    const opA4 = clientA.localInsert('5', 4);
    assert.equal(opA4.clock, 5);
    clientB.applyRemoteOp(structuredClone(opA4));
    assert.equal(clientB.getClock(), 6);
  });

  test('clamps out-of-range indices cleanly and rejects malformed remote operations', () => {
    const buffer = new LuxuryRealmsCrdtBuffer('Client-A');
    assert.equal(buffer.localInsert('', 0), null);
    assert.equal(buffer.localDelete(0), null);

    buffer.localInsert('B', 99);
    buffer.localInsert('A', -5);
    assert.equal(buffer.getText(), 'AB');
    assert.equal(buffer.localDelete(10), null);
    assert.equal(buffer.localDelete(-1), null);

    assert.throws(() => buffer.applyRemoteOp(null), TypeError);
    assert.throws(() => buffer.applyRemoteOp({ type: 'noop' }), TypeError);
    assert.throws(() => buffer.applyRemoteOp({ type: 'insert', id: { siteId: 'X', clock: 1 }, char: 'Z', pos: [] }), TypeError);
    assert.match(formatPosition(buffer.getVisibleNodes()[0].pos), /^\[/);
  });
});

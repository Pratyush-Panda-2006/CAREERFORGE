import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { SupplyChainLogisticsCrdtBuffer } from './crdt-buffer.js';

function insertString(buffer, text, startIndex = 0) {
  const ops = [];
  for (let i = 0; i < text.length; i += 1) {
    ops.push(buffer.localInsert(text[i], startIndex + i));
  }
  return ops;
}

describe('SupplyChainLogisticsCrdtBuffer', () => {
  it('converges deterministically on concurrent conflicting insertions at identical indices', () => {
    const replicaA = new SupplyChainLogisticsCrdtBuffer('PORT-A');
    const replicaB = new SupplyChainLogisticsCrdtBuffer('HUB-B');

    const seedOps = insertString(replicaA, 'CARGO', 0);
    for (const op of seedOps) {
      replicaB.applyRemoteOp(op);
    }

    // Concurrent inserts at index 0 and index 5
    const opsA = [
      replicaA.localInsert('A', 0),
      replicaA.localInsert('1', 6)
    ];
    const opsB = [
      replicaB.localInsert('B', 0),
      replicaB.localInsert('2', 6)
    ];

    for (const op of opsA) replicaB.applyRemoteOp(op);
    for (const op of opsB) replicaA.applyRemoteOp(op);

    assert.equal(replicaA.getText(), replicaB.getText());
    assert.equal(replicaA.getText().length, 9);

    // Further insertion strictly between the two concurrent index-0 characters
    const opMidA = replicaA.localInsert('-', 1);
    replicaB.applyRemoteOp(opMidA);

    assert.equal(replicaA.getText(), replicaB.getText());
    assert.equal(replicaA.getText()[1], '-');
  });

  it('converges under out-of-order operation delivery and duplicate replays', () => {
    const replicaA = new SupplyChainLogisticsCrdtBuffer('PORT-A');
    const replicaB = new SupplyChainLogisticsCrdtBuffer('HUB-B');
    const replicaC = new SupplyChainLogisticsCrdtBuffer('CUSTOMS-C');

    const opsA = insertString(replicaA, 'ETA:04:00', 0);
    const opsB = insertString(replicaB, 'BERTH-12 ', 0);
    const opsC = insertString(replicaC, '[URGENT]', 0);

    const allOps = [...opsA, ...opsB, ...opsC];

    // Forward order on A, reversed on B, interleaved/shuffled on C
    for (const op of [...opsB, ...opsC]) replicaA.applyRemoteOp(op);
    for (const op of [...opsC, ...opsA].reverse()) replicaB.applyRemoteOp(op);

    const interleaved = [];
    const maxLen = Math.max(opsA.length, opsB.length);
    for (let i = maxLen - 1; i >= 0; i -= 1) {
      if (opsB[i]) interleaved.push(opsB[i]);
      if (opsA[i]) interleaved.push(opsA[i]);
    }
    for (const op of interleaved) replicaC.applyRemoteOp(op);

    // Replay duplicates to verify idempotency
    for (const op of allOps) {
      assert.equal(replicaA.applyRemoteOp(op), false);
    }

    assert.equal(replicaA.getText(), replicaB.getText());
    assert.equal(replicaB.getText(), replicaC.getText());
  });

  it('handles out-of-order delete-before-insert and concurrent delete-insert pairs', () => {
    const replicaA = new SupplyChainLogisticsCrdtBuffer('PORT-A');
    const replicaB = new SupplyChainLogisticsCrdtBuffer('HUB-B');

    const baseOps = insertString(replicaA, 'PORT-ALPHA', 0);
    for (const op of baseOps) replicaB.applyRemoteOp(op);

    // Replica A inserts 'X' then deletes it before syncing
    const insertX = replicaA.localInsert('X', 5);
    const deleteX = replicaA.localDelete(5);

    // Replica A also deletes 'P' (index 0), while Replica B concurrently inserts 'S-' at index 0
    const deleteP = replicaA.localDelete(0);
    const insertS = replicaB.localInsert('S', 0);
    const insertDash = replicaB.localInsert('-', 1);

    // Deliver deleteX BEFORE insertX on Replica B
    assert.equal(replicaB.applyRemoteOp(deleteX), true);
    assert.equal(replicaB.applyRemoteOp(insertX), true);
    assert.equal(replicaB.applyRemoteOp(deleteP), true);

    assert.equal(replicaA.applyRemoteOp(insertDash), true);
    assert.equal(replicaA.applyRemoteOp(insertS), true);

    assert.equal(replicaA.getText(), replicaB.getText());
    assert.equal(replicaA.getText(), 'S-ORT-ALPHA');
  });

  it('maintains final text equivalence across deep repeated fractional insertions', () => {
    const replicaA = new SupplyChainLogisticsCrdtBuffer('PORT-A');
    const replicaB = new SupplyChainLogisticsCrdtBuffer('HUB-B');

    const ops = [];
    // Insert 80 characters repeatedly at index 0 (worst-case fractional depth)
    for (let i = 0; i < 80; i += 1) {
      const ch = String.fromCharCode(65 + (i % 26));
      ops.push(replicaA.localInsert(ch, 0));
    }

    // Apply in reverse order on replicaB
    for (let i = ops.length - 1; i >= 0; i -= 1) {
      replicaB.applyRemoteOp(ops[i]);
    }

    assert.equal(replicaA.getText().length, 80);
    assert.equal(replicaA.getText(), replicaB.getText());
    assert.ok(replicaA.clock >= 80);
    assert.ok(replicaB.clock >= 80);
  });
});

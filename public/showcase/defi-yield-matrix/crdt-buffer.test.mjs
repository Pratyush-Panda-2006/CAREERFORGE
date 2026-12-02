import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DefiYieldMatrixCrdtBuffer } from './crdt-buffer.js';

function insertString(buffer, str, startIndex = 0) {
    const ops = [];
    for (let i = 0; i < str.length; i += 1) {
        const op = buffer.localInsert(str[i], startIndex + i);
        if (op) ops.push(op);
    }
    return ops;
}

describe('DefiYieldMatrixCrdtBuffer', () => {
    it('performs local insertions, deletions, index clamping, and Lamport clock ticks', () => {
        const buf = new DefiYieldMatrixCrdtBuffer('Client-A');

        assert.equal(buf.getText(), '');
        assert.equal(buf.getClock(), 0);
        assert.equal(buf.localDelete(0), null);
        assert.equal(buf.localInsert('', 0), null);

        insertString(buf, 'APY', 0);
        assert.equal(buf.getText(), 'APY');
        assert.equal(buf.getClock(), 3);

        // Out-of-range insert indices clamp to [0, length]
        buf.localInsert('$', -10);
        buf.localInsert('%', 999);
        assert.equal(buf.getText(), '$APY%');

        // Delete middle character 'P' at index 2
        const delOp = buf.localDelete(2);
        assert.ok(delOp);
        assert.equal(delOp.type, 'delete');
        assert.equal(buf.getText(), '$AY%');
        assert.equal(buf.localDelete(-1), null);
        assert.equal(buf.localDelete(4), null);
    });

    it('converges deterministically on concurrent conflicting insertions at identical indices', () => {
        const replicaA = new DefiYieldMatrixCrdtBuffer('Client-A');
        const replicaB = new DefiYieldMatrixCrdtBuffer('Client-B');

        // Seed shared base state
        const seedOps = insertString(replicaA, 'POOL:', 0);
        for (const op of seedOps) {
            replicaB.applyRemoteOp(op);
        }
        assert.equal(replicaA.getText(), 'POOL:');
        assert.equal(replicaB.getText(), 'POOL:');

        // Concurrent edits at identical index 5 (and index 0) without syncing
        const opsA = [
            ...insertString(replicaA, 'ETH', 5),
            replicaA.localInsert('!', 0),
        ];
        const opsB = [
            ...insertString(replicaB, 'BTC', 5),
            replicaB.localInsert('#', 0),
        ];

        assert.notEqual(replicaA.getText(), replicaB.getText());

        // Exchange operations in opposite arrival directions
        for (const op of opsB) replicaA.applyRemoteOp(op);
        for (const op of opsA) replicaB.applyRemoteOp(op);

        assert.equal(replicaA.getText(), replicaB.getText());
        assert.equal(replicaA.getText().length, 'POOL:'.length + 4 + 4);

        // Further edit right between concurrent characters must also converge
        const followA = replicaA.localInsert('-', 6);
        const followB = replicaB.localInsert('+', 7);
        replicaA.applyRemoteOp(followB);
        replicaB.applyRemoteOp(followA);

        assert.equal(replicaA.getText(), replicaB.getText());
    });

    it('converges identically under out-of-order operation delivery', () => {
        const source = new DefiYieldMatrixCrdtBuffer('Origin');
        const allOps = [
            ...insertString(source, 'YIELD', 0),
            ...insertString(source, 'DEFI-', 0),
            ...insertString(source, '-14%', 10),
            source.localInsert(':', 4),
            source.localDelete(6),
            ...insertString(source, 'APY', 6),
        ].filter(Boolean);

        const expectedText = source.getText();

        const replicaForward = new DefiYieldMatrixCrdtBuffer('Replica-1');
        const replicaReversed = new DefiYieldMatrixCrdtBuffer('Replica-2');
        const replicaInterleaved = new DefiYieldMatrixCrdtBuffer('Replica-3');

        for (const op of allOps) {
            replicaForward.applyRemoteOp(op);
        }

        for (let i = allOps.length - 1; i >= 0; i -= 1) {
            replicaReversed.applyRemoteOp(allOps[i]);
        }

        // Deterministic stride permutation (odd indices first, then even in reverse)
        const permuted = [
            ...allOps.filter((_, idx) => idx % 2 === 1),
            ...allOps.filter((_, idx) => idx % 2 === 0).reverse(),
        ];
        for (const op of permuted) {
            replicaInterleaved.applyRemoteOp(op);
        }

        assert.equal(replicaForward.getText(), expectedText);
        assert.equal(replicaReversed.getText(), expectedText);
        assert.equal(replicaInterleaved.getText(), expectedText);
    });

    it('preserves delete-insert ordering even when delete arrives before insert', () => {
        const replicaA = new DefiYieldMatrixCrdtBuffer('Client-A');
        const replicaB = new DefiYieldMatrixCrdtBuffer('Client-B');

        const insA = replicaA.localInsert('A', 0);
        const insB = replicaA.localInsert('B', 1);
        const insC = replicaA.localInsert('C', 2);
        const delB = replicaA.localDelete(1); // deletes 'B'
        const insX = replicaA.localInsert('X', 1); // inserts 'X' between 'A' and 'C'

        assert.equal(replicaA.getText(), 'AXC');

        // Deliver delete BEFORE the insert it targets, and deliver insX before insA/insC
        replicaB.applyRemoteOp(delB);
        replicaB.applyRemoteOp(insX);
        replicaB.applyRemoteOp(insC);
        replicaB.applyRemoteOp(insB);
        replicaB.applyRemoteOp(insA);

        assert.equal(replicaB.getText(), 'AXC');
        assert.equal(replicaA.getText(), replicaB.getText());
    });

    it('is idempotent on duplicate remote operations and updates Lamport clocks causally', () => {
        const replicaA = new DefiYieldMatrixCrdtBuffer('Client-A');
        const replicaB = new DefiYieldMatrixCrdtBuffer('Client-B');

        const op1 = replicaA.localInsert('U', 0);
        const op2 = replicaA.localInsert('S', 1);
        const op3 = replicaA.localInsert('D', 2);
        const del2 = replicaA.localDelete(1);

        assert.equal(replicaB.applyRemoteOp(op1), true);
        assert.equal(replicaB.applyRemoteOp(op2), true);
        assert.equal(replicaB.applyRemoteOp(op3), true);
        assert.equal(replicaB.applyRemoteOp(del2), true);

        const clockAfterFirstPass = replicaB.getClock();
        assert.ok(clockAfterFirstPass > replicaA.getClock());

        // Duplicate delivery should be ignored without altering text or clock
        assert.equal(replicaB.applyRemoteOp(op1), false);
        assert.equal(replicaB.applyRemoteOp(op2), false);
        assert.equal(replicaB.applyRemoteOp(del2), false);

        assert.equal(replicaB.getText(), 'UD');
        assert.equal(replicaB.getClock(), clockAfterFirstPass);
    });

    it('maintains final text equivalence across three replicas with deep fractional inserts', () => {
        const r1 = new DefiYieldMatrixCrdtBuffer('Vault-1');
        const r2 = new DefiYieldMatrixCrdtBuffer('Vault-2');
        const r3 = new DefiYieldMatrixCrdtBuffer('Vault-3');

        // Deep sequential prepends and appends to exercise multi-level fractional indexing
        const ops1 = [];
        for (let i = 0; i < 20; i += 1) {
            ops1.push(r1.localInsert(String.fromCharCode(65 + (i % 26)), 0));
        }
        const ops2 = insertString(r2, 'MATRIX', 0);
        const ops3 = insertString(r3, '012345', 0);

        const del1 = r1.localDelete(5);
        const del2 = r2.localDelete(2);
        const all = [...ops1, del1, ...ops2, del2, ...ops3];

        // Broadcast everything in different orders
        for (const op of all) r1.applyRemoteOp(op);
        for (const op of [...all].reverse()) r2.applyRemoteOp(op);
        const rotated = [...all.slice(11), ...all.slice(0, 11)];
        for (const op of rotated) r3.applyRemoteOp(op);

        assert.equal(r1.getText(), r2.getText());
        assert.equal(r2.getText(), r3.getText());
        assert.equal(r1.getText().length, 20 - 1 + 6 - 1 + 6);
    });
});

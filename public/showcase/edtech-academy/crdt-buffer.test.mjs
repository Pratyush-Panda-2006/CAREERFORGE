import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { EdtechAcademyCrdtBuffer } from './crdt-buffer.js';

function insertString(buffer, str, startIndex = 0) {
    const ops = [];
    for (let i = 0; i < str.length; i += 1) {
        const op = buffer.localInsert(str[i], startIndex + i);
        if (op) ops.push(op);
    }
    return ops;
}

describe('EdtechAcademyCrdtBuffer', () => {
    it('performs local insertions, deletions, index clamping, and Lamport clock ticks', () => {
        const buf = new EdtechAcademyCrdtBuffer('Client-A');

        assert.equal(buf.getText(), '');
        assert.equal(buf.getClock(), 0);
        assert.equal(buf.localDelete(0), null);
        assert.equal(buf.localInsert('', 0), null);
        assert.equal(buf.localInsert(null, 0), null);

        insertString(buf, 'LAB', 0);
        assert.equal(buf.getText(), 'LAB');
        assert.equal(buf.getClock(), 3);

        // Out-of-range insert indices clamp to [0, length]
        buf.localInsert('[', -10);
        buf.localInsert(']', 999);
        assert.equal(buf.getText(), '[LAB]');

        // Delete middle character 'A' at index 2
        const delOp = buf.localDelete(2);
        assert.ok(delOp);
        assert.equal(delOp.type, 'delete');
        assert.equal(buf.getText(), '[LB]');
        assert.equal(buf.localDelete(-1), null);
        assert.equal(buf.localDelete(4), null);

        const stats = buf.getStats();
        assert.equal(stats.visibleCount, 4);
        assert.equal(stats.tombstoneCount, 1);
        assert.equal(stats.totalNodes, 5);
    });

    it('converges deterministically on concurrent conflicting insertions at identical indices', () => {
        const replicaA = new EdtechAcademyCrdtBuffer('Client-A');
        const replicaB = new EdtechAcademyCrdtBuffer('Client-B');

        const seedOps = insertString(replicaA, 'UNIT:', 0);
        for (const op of seedOps) {
            replicaB.applyRemoteOp(op);
        }
        assert.equal(replicaA.getText(), 'UNIT:');
        assert.equal(replicaB.getText(), 'UNIT:');

        // Concurrent edits at identical index 5 and index 0 without syncing
        const opsA = [
            ...insertString(replicaA, 'CRDT', 5),
            replicaA.localInsert('!', 0),
        ];
        const opsB = [
            ...insertString(replicaB, 'RAFT', 5),
            replicaB.localInsert('#', 0),
        ];

        assert.notEqual(replicaA.getText(), replicaB.getText());

        // Exchange operations in opposite delivery directions
        for (const op of opsB) replicaA.applyRemoteOp(op);
        for (const op of opsA) replicaB.applyRemoteOp(op);

        assert.equal(replicaA.getText(), replicaB.getText());
        assert.equal(replicaA.getText().length, 'UNIT:'.length + 5 + 5);

        // Subsequent concurrent insertions right between previously conflicting characters
        const followA = replicaA.localInsert('-', 7);
        const followB = replicaB.localInsert('+', 8);
        replicaA.applyRemoteOp(followB);
        replicaB.applyRemoteOp(followA);

        assert.equal(replicaA.getText(), replicaB.getText());
    });

    it('converges identically under out-of-order operation delivery', () => {
        const source = new EdtechAcademyCrdtBuffer('Instructor');
        const allOps = [
            ...insertString(source, 'MODULE', 0),
            ...insertString(source, 'EDTECH-', 0),
            ...insertString(source, '-04', 13),
            source.localInsert(':', 6),
            source.localDelete(7),
            ...insertString(source, 'SYNC', 7),
        ].filter(Boolean);

        const expectedText = source.getText();

        const replicaForward = new EdtechAcademyCrdtBuffer('Replica-1');
        const replicaReversed = new EdtechAcademyCrdtBuffer('Replica-2');
        const replicaInterleaved = new EdtechAcademyCrdtBuffer('Replica-3');

        for (const op of allOps) {
            replicaForward.applyRemoteOp(op);
        }

        for (let i = allOps.length - 1; i >= 0; i -= 1) {
            replicaReversed.applyRemoteOp(allOps[i]);
        }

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
        const replicaA = new EdtechAcademyCrdtBuffer('Client-A');
        const replicaB = new EdtechAcademyCrdtBuffer('Client-B');

        const insA = replicaA.localInsert('A', 0);
        const insB = replicaA.localInsert('B', 1);
        const insC = replicaA.localInsert('C', 2);
        const delB = replicaA.localDelete(1); // deletes 'B'
        const insX = replicaA.localInsert('X', 1); // inserts 'X' between 'A' and 'C'

        assert.equal(replicaA.getText(), 'AXC');

        // Deliver delete BEFORE the insert it targets, and insX before insA/insC
        replicaB.applyRemoteOp(delB);
        replicaB.applyRemoteOp(insX);
        replicaB.applyRemoteOp(insC);
        replicaB.applyRemoteOp(insB);
        replicaB.applyRemoteOp(insA);

        assert.equal(replicaB.getText(), 'AXC');
        assert.equal(replicaA.getText(), replicaB.getText());
    });

    it('is idempotent on duplicate remote operations, rejects malformed ops, and advances Lamport clocks causally', () => {
        const replicaA = new EdtechAcademyCrdtBuffer('Client-A');
        const replicaB = new EdtechAcademyCrdtBuffer('Client-B');

        const op1 = replicaA.localInsert('L', 0);
        const op2 = replicaA.localInsert('A', 1);
        const op3 = replicaA.localInsert('B', 2);
        const del2 = replicaA.localDelete(1);

        assert.equal(replicaB.applyRemoteOp(op1), true);
        assert.equal(replicaB.applyRemoteOp(op2), true);
        assert.equal(replicaB.applyRemoteOp(op3), true);
        assert.equal(replicaB.applyRemoteOp(del2), true);

        const clockAfterFirstPass = replicaB.getClock();
        assert.ok(clockAfterFirstPass > replicaA.getClock());

        // Duplicate delivery is ignored without altering text or clock
        assert.equal(replicaB.applyRemoteOp(op1), false);
        assert.equal(replicaB.applyRemoteOp(op2), false);
        assert.equal(replicaB.applyRemoteOp(del2), false);

        // Malformed operations are rejected cleanly without mutating state
        assert.equal(replicaB.applyRemoteOp(null), false);
        assert.equal(replicaB.applyRemoteOp({ type: 'unknown' }), false);
        assert.equal(replicaB.applyRemoteOp({ type: 'insert', id: { clock: 99, siteId: 'X' } }), false);
        assert.equal(replicaB.applyRemoteOp({ type: 'delete', clock: 99, siteId: 'X' }), false);

        assert.equal(replicaB.getText(), 'LB');
        assert.equal(replicaB.getClock(), clockAfterFirstPass);
    });

    it('maintains final text equivalence across three replicas with deep fractional inserts', () => {
        const r1 = new EdtechAcademyCrdtBuffer('Mentor-1');
        const r2 = new EdtechAcademyCrdtBuffer('Learner-2');
        const r3 = new EdtechAcademyCrdtBuffer('Learner-3');

        const ops1 = [];
        for (let i = 0; i < 20; i += 1) {
            ops1.push(r1.localInsert(String.fromCharCode(65 + (i % 26)), 0));
        }
        const ops2 = insertString(r2, 'SYNAPSE', 0);
        const ops3 = insertString(r3, '012345', 0);

        const del1 = r1.localDelete(5);
        const del2 = r2.localDelete(2);
        const all = [...ops1, del1, ...ops2, del2, ...ops3];

        for (const op of all) r1.applyRemoteOp(op);
        for (const op of [...all].reverse()) r2.applyRemoteOp(op);
        const rotated = [...all.slice(11), ...all.slice(0, 11)];
        for (const op of rotated) r3.applyRemoteOp(op);

        assert.equal(r1.getText(), r2.getText());
        assert.equal(r2.getText(), r3.getText());
        assert.equal(r1.getText().length, 20 - 1 + 7 - 1 + 6);
    });
});

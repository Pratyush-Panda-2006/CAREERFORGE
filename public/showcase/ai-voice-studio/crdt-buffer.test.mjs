import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AiVoiceStudioCrdtBuffer } from './crdt-buffer.js';

function insertString(buffer, str, startIndex = 0) {
    const ops = [];
    for (let i = 0; i < str.length; i += 1) {
        const op = buffer.localInsert(str[i], startIndex + i);
        if (op) ops.push(op);
    }
    return ops;
}

describe('AiVoiceStudioCrdtBuffer', () => {
    it('performs local insertions, deletions, index clamping, and Lamport clock ticks', () => {
        const buf = new AiVoiceStudioCrdtBuffer('Client-A');

        assert.equal(buf.getText(), '');
        assert.equal(buf.getClock(), 0);
        assert.equal(buf.localDelete(0), null);
        assert.equal(buf.localInsert('', 0), null);
        assert.equal(buf.localInsert(null, 0), null);
        assert.equal(buf.localInsert(undefined, 0), null);

        insertString(buf, 'ARIA', 0);
        assert.equal(buf.getText(), 'ARIA');
        assert.equal(buf.getClock(), 4);

        // Out-of-range insert indices clamp to [0, length]
        buf.localInsert('[', -10);
        buf.localInsert(']', 999);
        assert.equal(buf.getText(), '[ARIA]');

        // Delete character 'R' at index 2
        const delOp = buf.localDelete(2);
        assert.ok(delOp);
        assert.equal(delOp.type, 'delete');
        assert.equal(buf.getText(), '[AIA]');
        assert.equal(buf.localDelete(-1), null);
        assert.equal(buf.localDelete(5), null);

        const stats = buf.getStats();
        assert.equal(stats.visibleCount, 5);
        assert.equal(stats.tombstoneCount, 1);
        assert.equal(stats.totalNodes, 6);
    });

    it('converges deterministically on concurrent conflicting insertions at identical indices', () => {
        const replicaA = new AiVoiceStudioCrdtBuffer('Client-A');
        const replicaB = new AiVoiceStudioCrdtBuffer('Client-B');

        const seedOps = insertString(replicaA, 'VOICE:', 0);
        for (const op of seedOps) {
            replicaB.applyRemoteOp(op);
        }
        assert.equal(replicaA.getText(), 'VOICE:');
        assert.equal(replicaB.getText(), 'VOICE:');

        // Concurrent conflicting edits at identical index 6 and index 0 before syncing
        const opsA = [
            ...insertString(replicaA, 'ARIA', 6),
            replicaA.localInsert('!', 0),
        ];
        const opsB = [
            ...insertString(replicaB, 'NOVA', 6),
            replicaB.localInsert('#', 0),
        ];

        assert.notEqual(replicaA.getText(), replicaB.getText());

        // Exchange operations in opposite directions
        for (const op of opsB) replicaA.applyRemoteOp(op);
        for (const op of opsA) replicaB.applyRemoteOp(op);

        assert.equal(replicaA.getText(), replicaB.getText());
        assert.equal(replicaA.getText().length, 'VOICE:'.length + 5 + 5);

        // Follow-up concurrent edits inside the newly merged region
        const followA = replicaA.localInsert('-', 8);
        const followB = replicaB.localInsert('+', 8);
        replicaA.applyRemoteOp(followB);
        replicaB.applyRemoteOp(followA);

        assert.equal(replicaA.getText(), replicaB.getText());
    });

    it('converges identically under out-of-order operation delivery', () => {
        const source = new AiVoiceStudioCrdtBuffer('Director');
        const allOps = [
            ...insertString(source, 'STUDIO', 0),
            ...insertString(source, 'SONORA-', 0),
            ...insertString(source, '-LIVE', 13),
            source.localInsert(':', 6),
            source.localDelete(7),
            ...insertString(source, 'SYNC', 7),
        ].filter(Boolean);

        const expectedText = source.getText();

        const replicaForward = new AiVoiceStudioCrdtBuffer('Replica-1');
        const replicaReversed = new AiVoiceStudioCrdtBuffer('Replica-2');
        const replicaInterleaved = new AiVoiceStudioCrdtBuffer('Replica-3');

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
        const replicaA = new AiVoiceStudioCrdtBuffer('Client-A');
        const replicaB = new AiVoiceStudioCrdtBuffer('Client-B');

        const insA = replicaA.localInsert('A', 0);
        const insB = replicaA.localInsert('B', 1);
        const insC = replicaA.localInsert('C', 2);
        const delB = replicaA.localDelete(1); // deletes 'B'
        const insX = replicaA.localInsert('X', 1); // inserts 'X' between 'A' and 'C'

        assert.equal(replicaA.getText(), 'AXC');

        // Deliver delete BEFORE its target insert, and insX before insA/insC
        replicaB.applyRemoteOp(delB);
        replicaB.applyRemoteOp(insX);
        replicaB.applyRemoteOp(insC);
        replicaB.applyRemoteOp(insB);
        replicaB.applyRemoteOp(insA);

        assert.equal(replicaB.getText(), 'AXC');
        assert.equal(replicaA.getText(), replicaB.getText());
    });

    it('converges when one replica deletes a character while another inserts adjacent to it', () => {
        const replicaA = new AiVoiceStudioCrdtBuffer('Client-A');
        const replicaB = new AiVoiceStudioCrdtBuffer('Client-B');

        const seed = insertString(replicaA, 'WAVE', 0);
        for (const op of seed) replicaB.applyRemoteOp(op);

        // Replica A deletes 'A' (index 1); concurrently Replica B inserts 'O' after 'A' (index 2)
        const delA = replicaA.localDelete(1);
        const insO = replicaB.localInsert('O', 2);

        replicaA.applyRemoteOp(insO);
        replicaB.applyRemoteOp(delA);

        assert.equal(replicaA.getText(), 'WOVE');
        assert.equal(replicaB.getText(), 'WOVE');
        assert.equal(replicaA.getText(), replicaB.getText());
    });

    it('is idempotent on duplicate remote operations, rejects malformed ops, and advances Lamport clocks causally', () => {
        const replicaA = new AiVoiceStudioCrdtBuffer('Client-A');
        const replicaB = new AiVoiceStudioCrdtBuffer('Client-B');

        const op1 = replicaA.localInsert('D', 0);
        const op2 = replicaA.localInsert('U', 1);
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
        assert.equal(
            replicaB.applyRemoteOp({
                type: 'insert',
                id: { clock: 0, siteId: 'X' },
                pos: [{ d: 100, c: 0, s: 'X' }],
                char: 'Z',
            }),
            false
        );

        assert.equal(replicaB.getText(), 'DB');
        assert.equal(replicaB.getClock(), clockAfterFirstPass);
    });

    it('maintains final text equivalence across three replicas with deep fractional inserts', () => {
        const r1 = new AiVoiceStudioCrdtBuffer('Director-1');
        const r2 = new AiVoiceStudioCrdtBuffer('Producer-2');
        const r3 = new AiVoiceStudioCrdtBuffer('Engineer-3');

        // Repeated inserts at index 0 exercise deep fractional segment allocation
        const ops1 = [];
        for (let i = 0; i < 24; i += 1) {
            ops1.push(r1.localInsert(String.fromCharCode(65 + (i % 26)), 0));
        }
        const ops2 = insertString(r2, 'SONORA', 0);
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
        assert.equal(r1.getText().length, 24 - 1 + 6 - 1 + 6);
    });
});

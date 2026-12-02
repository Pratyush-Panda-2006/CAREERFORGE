import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  StreamingCinemaHubCrdtBuffer,
  allocatePositionBetween,
  applyTextDiffToBuffer,
  comparePositions,
} from './crdt-buffer.js';

function insertString(buffer, str, startIndex) {
  const ops = [];
  const chars = Array.from(str);
  for (let i = 0; i < chars.length; i++) {
    const op = buffer.localInsert(chars[i], startIndex + i);
    if (op) ops.push(op);
  }
  return ops;
}

function deterministicShuffle(items, seed) {
  const arr = items.slice();
  let state = seed >>> 0;
  for (let i = arr.length - 1; i > 0; i--) {
    state = (1664525 * state + 1013904223) >>> 0;
    const j = state % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function syncOps(target, ops) {
  for (const op of ops) {
    target.applyRemoteOp(structuredClone(op));
  }
}

describe('StreamingCinemaHubCrdtBuffer — Core Operations', () => {
  test('supports localInsert, localDelete, and getText with boundary guards', () => {
    const buf = new StreamingCinemaHubCrdtBuffer('Client-A');

    insertString(buf, 'REEL-4K', 0);
    assert.equal(buf.getText(), 'REEL-4K');

    buf.localInsert('_HDR', 4);
    assert.equal(buf.getText(), 'REEL_-4K');

    const delOp = buf.localDelete(4);
    assert.ok(delOp);
    assert.equal(delOp.type, 'delete');
    assert.equal(buf.getText(), 'REEL-4K');

    // Out-of-bounds delete and empty insert are safe no-ops
    assert.equal(buf.localDelete(-1), null);
    assert.equal(buf.localDelete(99), null);
    assert.equal(buf.localInsert('', 0), null);
    assert.equal(buf.getText(), 'REEL-4K');
  });

  test('handles Unicode / emoji watch-party reactions as single code points', () => {
    const replicaA = new StreamingCinemaHubCrdtBuffer('Client-A');
    const replicaB = new StreamingCinemaHubCrdtBuffer('Client-B');

    const ops = insertString(replicaA, '🎬4K🍿', 0);
    syncOps(replicaB, ops);

    assert.equal(replicaA.getText(), '🎬4K🍿');
    assert.equal(replicaB.getText(), '🎬4K🍿');

    const delOp = replicaA.localDelete(1);
    syncOps(replicaB, [delOp]);

    assert.equal(replicaA.getText(), '🎬K🍿');
    assert.equal(replicaB.getText(), '🎬K🍿');
  });
});

describe('StreamingCinemaHubCrdtBuffer — Concurrent Conflicting Insertions', () => {
  test('converges deterministically when two replicas insert at index 0 concurrently', () => {
    const replicaA = new StreamingCinemaHubCrdtBuffer('Client-A');
    const replicaB = new StreamingCinemaHubCrdtBuffer('Client-B');

    const opA = replicaA.localInsert('X', 0);
    const opB = replicaB.localInsert('Y', 0);

    replicaA.applyRemoteOp(structuredClone(opB));
    replicaB.applyRemoteOp(structuredClone(opA));

    assert.equal(replicaA.getText(), replicaB.getText());
    assert.equal(replicaA.getText(), 'XY');
  });

  test('converges on multi-character concurrent insertions at identical mid-buffer index', () => {
    const replicaA = new StreamingCinemaHubCrdtBuffer('Client-A');
    const replicaB = new StreamingCinemaHubCrdtBuffer('Client-B');

    const baseOps = insertString(replicaA, 'CUE-01', 0);
    syncOps(replicaB, baseOps);
    assert.equal(replicaA.getText(), 'CUE-01');
    assert.equal(replicaB.getText(), 'CUE-01');

    // Both replicas insert concurrently at index 4 (between '-' and '0')
    const opsA = insertString(replicaA, 'DIRECTOR_', 4);
    const opsB = insertString(replicaB, 'AUDIENCE_', 4);

    assert.equal(replicaA.getText(), 'CUE-DIRECTOR_01');
    assert.equal(replicaB.getText(), 'CUE-AUDIENCE_01');

    syncOps(replicaA, opsB);
    syncOps(replicaB, opsA);

    assert.equal(replicaA.getText(), replicaB.getText());
    assert.equal(replicaA.getText().startsWith('CUE-'), true);
    assert.equal(replicaA.getText().endsWith('01'), true);
    assert.equal(
      replicaA.getText().length,
      'CUE-01'.length + 'DIRECTOR_'.length + 'AUDIENCE_'.length
    );
  });

  test('inserts strictly between two concurrently collided identical-index characters', () => {
    const replicaA = new StreamingCinemaHubCrdtBuffer('A');
    const replicaB = new StreamingCinemaHubCrdtBuffer('B');

    const opA = replicaA.localInsert('A', 0);
    const opB = replicaB.localInsert('B', 0);

    replicaA.applyRemoteOp(structuredClone(opB));
    replicaB.applyRemoteOp(structuredClone(opA));
    assert.equal(replicaA.getText(), 'AB');
    assert.equal(replicaB.getText(), 'AB');

    const midOp = replicaA.localInsert('-', 1);
    replicaB.applyRemoteOp(structuredClone(midOp));

    assert.equal(replicaA.getText(), 'A-B');
    assert.equal(replicaB.getText(), 'A-B');
  });
});

describe('StreamingCinemaHubCrdtBuffer — Out-of-Order Operation Convergence', () => {
  test('converges across 3 replicas under reversed and shuffled delivery orders', () => {
    const r1 = new StreamingCinemaHubCrdtBuffer('booth-1');
    const r2 = new StreamingCinemaHubCrdtBuffer('lounge-2');
    const r3 = new StreamingCinemaHubCrdtBuffer('critic-3');

    const seedOps = insertString(r1, 'PREMIERE_4K', 0);
    syncOps(r2, seedOps);
    syncOps(r3, seedOps);

    const ops1 = [
      ...insertString(r1, '[LIVE]', 0),
      r1.localDelete(9),
      ...insertString(r1, '!', r1.getText().length),
    ].filter(Boolean);

    const ops2 = [...insertString(r2, 'HDR:', 3), r2.localDelete(0)].filter(Boolean);

    const ops3 = [
      ...insertString(r3, '<DOLBY>', 5),
      ...insertString(r3, '_v2', r3.getText().length),
    ].filter(Boolean);

    const allOps = [...ops1, ...ops2, ...ops3];

    syncOps(r1, allOps.slice().reverse());
    syncOps(r2, deterministicShuffle(allOps, 42));
    syncOps(r3, deterministicShuffle(allOps, 1337));

    assert.equal(r1.getText(), r2.getText());
    assert.equal(r2.getText(), r3.getText());
    assert.ok(r1.getText().length > 0);
  });

  test('maintains strict ordering across 240 boundary prepends and mid-inserts', () => {
    const writer = new StreamingCinemaHubCrdtBuffer('writer');
    const mirror = new StreamingCinemaHubCrdtBuffer('mirror');
    const ops = [];

    let expected = '';
    for (let i = 0; i < 120; i++) {
      const ch = String.fromCharCode(65 + (i % 26));
      ops.push(writer.localInsert(ch, 0));
      expected = ch + expected;
    }

    for (let i = 0; i < 120; i++) {
      const ch = String.fromCharCode(97 + (i % 26));
      ops.push(writer.localInsert(ch, 1));
      expected = expected[0] + ch + expected.slice(1);
    }

    assert.equal(writer.getText(), expected);

    syncOps(mirror, deterministicShuffle(ops, 999));
    assert.equal(mirror.getText(), expected);

    // Verify allocatePositionBetween invariants including zero-digit right edge case
    const p1 = allocatePositionBetween(null, null, 'T', 1);
    const p2 = allocatePositionBetween(null, p1, 'T', 2);
    const p3 = allocatePositionBetween(p2, p1, 'T', 3);
    assert.ok(comparePositions(p2, p3) < 0);
    assert.ok(comparePositions(p3, p1) < 0);

    const leftEdge = [{ d: 100, seq: 1, site: 'A' }];
    const rightZeroSub = [
      { d: 100, seq: 1, site: 'A' },
      { d: 0, seq: 2, site: 'B' },
    ];
    const betweenZeroSub = allocatePositionBetween(leftEdge, rightZeroSub, 'C', 3);
    assert.ok(comparePositions(leftEdge, betweenZeroSub) < 0);
    assert.ok(comparePositions(betweenZeroSub, rightZeroSub) < 0);
  });
});

describe('StreamingCinemaHubCrdtBuffer — Delete-Insert Ordering & Idempotency', () => {
  test('delete arriving before insert never resurrects tombstoned character', () => {
    const sender = new StreamingCinemaHubCrdtBuffer('sender');
    const receiver = new StreamingCinemaHubCrdtBuffer('receiver');

    const opA = sender.localInsert('A', 0);
    const opB = sender.localInsert('B', 1);
    const opC = sender.localInsert('C', 2);
    const delB = sender.localDelete(1);

    assert.equal(sender.getText(), 'AC');

    // Deliver delB BEFORE opB on receiver
    receiver.applyRemoteOp(structuredClone(opA));
    receiver.applyRemoteOp(structuredClone(delB));
    receiver.applyRemoteOp(structuredClone(opC));
    receiver.applyRemoteOp(structuredClone(opB));

    assert.equal(receiver.getText(), 'AC');
    assert.equal(receiver.getText(), sender.getText());
    assert.equal(receiver.getTombstoneCount(), 1);
  });

  test('concurrent delete and adjacent insert converge regardless of arrival order', () => {
    const a1 = new StreamingCinemaHubCrdtBuffer('A');
    const b1 = new StreamingCinemaHubCrdtBuffer('B');
    const a2 = new StreamingCinemaHubCrdtBuffer('A');
    const b2 = new StreamingCinemaHubCrdtBuffer('B');

    const init = insertString(a1, 'FRAME', 0);
    syncOps(b1, init);
    syncOps(a2, init);
    syncOps(b2, init);

    // Replica A deletes 'R' (index 1) and inserts 'X' at index 1
    const delOp1 = a1.localDelete(1);
    const insOpA1 = a1.localInsert('X', 1);

    // Replica B inserts 'Y' at index 2 (after 'R') and also deletes 'R'
    const insOpB1 = b1.localInsert('Y', 2);
    const delOpB1 = b1.localDelete(1);

    // Replay identical edits on pair (a2, b2) with opposite remote delivery order
    const delOp2 = a2.localDelete(1);
    const insOpA2 = a2.localInsert('X', 1);
    const insOpB2 = b2.localInsert('Y', 2);
    const delOpB2 = b2.localDelete(1);

    // Order 1
    a1.applyRemoteOp(structuredClone(insOpB1));
    a1.applyRemoteOp(structuredClone(delOpB1));
    b1.applyRemoteOp(structuredClone(delOp1));
    b1.applyRemoteOp(structuredClone(insOpA1));

    // Order 2
    a2.applyRemoteOp(structuredClone(delOpB2));
    a2.applyRemoteOp(structuredClone(insOpB2));
    b2.applyRemoteOp(structuredClone(insOpA2));
    b2.applyRemoteOp(structuredClone(delOp2));

    assert.equal(a1.getText(), b1.getText());
    assert.equal(a2.getText(), b2.getText());
    assert.equal(a1.getText(), a2.getText());
    assert.equal(a1.getText(), 'FXYAME');
  });

  test('Lamport clock updates monotonically and duplicate or invalid ops are ignored', () => {
    const r1 = new StreamingCinemaHubCrdtBuffer('R1');
    const r2 = new StreamingCinemaHubCrdtBuffer('R2');

    const op1 = r1.localInsert('4', 0);
    const op2 = r1.localInsert('K', 1);
    assert.equal(r1.getLamportClock(), 2);

    assert.equal(r2.applyRemoteOp(structuredClone(op1)), true);
    assert.equal(r2.getLamportClock(), 2);

    assert.equal(r2.applyRemoteOp(structuredClone(op2)), true);
    assert.equal(r2.getLamportClock(), 3);

    // Duplicate and malformed operations must return false without mutating state
    assert.equal(r2.applyRemoteOp(structuredClone(op1)), false);
    assert.equal(r2.applyRemoteOp(structuredClone(op2)), false);
    assert.equal(r2.applyRemoteOp(null), false);
    assert.equal(r2.applyRemoteOp({ type: 'unknown' }), false);
    assert.equal(r2.getText(), '4K');
    assert.equal(r2.getLamportClock(), 3);
  });

  test('applyTextDiffToBuffer translates editor text edits into CRDT ops accurately', () => {
    const a = new StreamingCinemaHubCrdtBuffer('A');
    const b = new StreamingCinemaHubCrdtBuffer('B');

    const ops1 = applyTextDiffToBuffer(a, 'REEL-04: HDR');
    syncOps(b, ops1);
    assert.equal(b.getText(), 'REEL-04: HDR');

    const ops2 = applyTextDiffToBuffer(a, 'REEL-04: Dolby Vision');
    syncOps(b, ops2);
    assert.equal(a.getText(), 'REEL-04: Dolby Vision');
    assert.equal(b.getText(), 'REEL-04: Dolby Vision');
  });
});

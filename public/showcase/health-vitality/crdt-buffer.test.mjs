import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HealthVitalityCrdtBuffer,
  applyTextDiffToBuffer,
  allocatePositionBetween,
  comparePositions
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

test('basic localInsert, localDelete, and getText operations', () => {
  const buf = new HealthVitalityCrdtBuffer('replica-a');

  insertString(buf, 'VITALITY', 0);
  assert.equal(buf.getText(), 'VITALITY');

  // Insert in the middle
  buf.localInsert('-', 5);
  assert.equal(buf.getText(), 'VITAL-ITY');

  // Delete middle character
  const delOp = buf.localDelete(5);
  assert.ok(delOp);
  assert.equal(delOp.type, 'delete');
  assert.equal(buf.getText(), 'VITALITY');

  // Out-of-bounds delete and empty insert are safe no-ops
  assert.equal(buf.localDelete(-1), null);
  assert.equal(buf.localDelete(99), null);
  assert.equal(buf.localInsert('', 0), null);
  assert.equal(buf.getText(), 'VITALITY');
});

test('concurrent conflicting insertions at identical indices converge deterministically', () => {
  const replicaA = new HealthVitalityCrdtBuffer('Client-A');
  const replicaB = new HealthVitalityCrdtBuffer('Client-B');

  // Synchronize shared base text: "HRV-68"
  const baseOps = insertString(replicaA, 'HRV-68', 0);
  baseOps.forEach((op) => replicaB.applyRemoteOp(op));
  assert.equal(replicaA.getText(), 'HRV-68');
  assert.equal(replicaB.getText(), 'HRV-68');

  // Concurrent conflicting insertions at identical index 4 (between '-' and '6')
  const opsA = insertString(replicaA, 'CLINIC_', 4);
  const opsB = insertString(replicaB, 'SENSOR_', 4);

  assert.equal(replicaA.getText(), 'HRV-CLINIC_68');
  assert.equal(replicaB.getText(), 'HRV-SENSOR_68');

  // Exchange operations across replicas
  opsB.forEach((op) => replicaA.applyRemoteOp(op));
  opsA.forEach((op) => replicaB.applyRemoteOp(op));

  assert.equal(replicaA.getText(), replicaB.getText());
  assert.equal(replicaA.getText().startsWith('HRV-'), true);
  assert.equal(replicaA.getText().endsWith('68'), true);
  assert.equal(replicaA.getText().length, 'HRV-68'.length + 'CLINIC_'.length + 'SENSOR_'.length);
});

test('subsequent insertion strictly between two concurrently inserted identical-index chars succeeds', () => {
  const replicaA = new HealthVitalityCrdtBuffer('A');
  const replicaB = new HealthVitalityCrdtBuffer('B');

  // Both insert at index 0 on empty buffer (same midpoint digit, tie-broken by replicaId)
  const opA = replicaA.localInsert('X', 0);
  const opB = replicaB.localInsert('Y', 0);

  replicaA.applyRemoteOp(opB);
  replicaB.applyRemoteOp(opA);

  assert.equal(replicaA.getText(), replicaB.getText());
  assert.equal(replicaA.getText(), 'XY');

  // Insert 'Z' strictly between 'X' (index 0) and 'Y' (index 1)
  const opMid = replicaA.localInsert('Z', 1);
  replicaB.applyRemoteOp(opMid);

  assert.equal(replicaA.getText(), 'XZY');
  assert.equal(replicaB.getText(), 'XZY');
});

test('out-of-order operation delivery converges identically across multiple replicas', () => {
  const r1 = new HealthVitalityCrdtBuffer('node-1');
  const r2 = new HealthVitalityCrdtBuffer('node-2');
  const r3 = new HealthVitalityCrdtBuffer('node-3');

  const seedOps = insertString(r1, 'BIOMARKERS', 0);
  seedOps.forEach((op) => {
    r2.applyRemoteOp(op);
    r3.applyRemoteOp(op);
  });

  // Independent concurrent edits on all 3 replicas
  const ops1 = [
    ...insertString(r1, '[1]', 0),
    r1.localDelete(8),
    ...insertString(r1, '!', r1.getText().length)
  ].filter(Boolean);

  const ops2 = [
    ...insertString(r2, 'HR:', 3),
    r2.localDelete(0)
  ].filter(Boolean);

  const ops3 = [
    ...insertString(r3, '<VO2>', 5),
    ...insertString(r3, '_v2', r3.getText().length)
  ].filter(Boolean);

  const allOps = [...ops1, ...ops2, ...ops3];

  // Deliver in reversed order to r1, shuffled (seed 42) to r2, shuffled (seed 1337) to r3
  const order1 = allOps.slice().reverse();
  const order2 = deterministicShuffle(allOps, 42);
  const order3 = deterministicShuffle(allOps, 1337);

  order1.forEach((op) => r1.applyRemoteOp(op));
  order2.forEach((op) => r2.applyRemoteOp(op));
  order3.forEach((op) => r3.applyRemoteOp(op));

  assert.equal(r1.getText(), r2.getText());
  assert.equal(r2.getText(), r3.getText());
  assert.ok(r1.getText().length > 0);
});

test('delete-insert ordering: delete arriving before insert never resurrects tombstoned char', () => {
  const sender = new HealthVitalityCrdtBuffer('sender');
  const receiver = new HealthVitalityCrdtBuffer('receiver');

  const opA = sender.localInsert('A', 0);
  const opB = sender.localInsert('B', 1);
  const opC = sender.localInsert('C', 2);
  const delB = sender.localDelete(1); // deletes 'B'

  assert.equal(sender.getText(), 'AC');

  // Deliver delB BEFORE opB on receiver
  receiver.applyRemoteOp(opA);
  receiver.applyRemoteOp(delB);
  receiver.applyRemoteOp(opC);
  receiver.applyRemoteOp(opB);

  assert.equal(receiver.getText(), 'AC');
  assert.equal(receiver.getTombstoneCount(), 1);
});

test('concurrent delete and adjacent insert converge regardless of arrival order', () => {
  const a1 = new HealthVitalityCrdtBuffer('A');
  const b1 = new HealthVitalityCrdtBuffer('B');
  const a2 = new HealthVitalityCrdtBuffer('A');
  const b2 = new HealthVitalityCrdtBuffer('B');

  const init = insertString(a1, 'SLEEP', 0);
  init.forEach((op) => {
    b1.applyRemoteOp(op);
    a2.applyRemoteOp(op);
    b2.applyRemoteOp(op);
  });

  // Replica A deletes 'L' (index 1) and inserts 'X' at index 1
  const delOp1 = a1.localDelete(1);
  const insOpA1 = a1.localInsert('X', 1);

  // Replica B inserts 'Y' at index 2 (after 'L') and also deletes 'L'
  const insOpB1 = b1.localInsert('Y', 2);
  const delOpB1 = b1.localDelete(1);

  // Replay identical edits on pair (a2, b2) via different delivery order
  const delOp2 = a2.localDelete(1);
  const insOpA2 = a2.localInsert('X', 1);
  const insOpB2 = b2.localInsert('Y', 2);
  const delOpB2 = b2.localDelete(1);

  // Order 1: forward
  a1.applyRemoteOp(insOpB1);
  a1.applyRemoteOp(delOpB1);
  b1.applyRemoteOp(delOp1);
  b1.applyRemoteOp(insOpA1);

  // Order 2: reversed
  a2.applyRemoteOp(delOpB2);
  a2.applyRemoteOp(insOpB2);
  b2.applyRemoteOp(insOpA2);
  b2.applyRemoteOp(delOp2);

  assert.equal(a1.getText(), b1.getText());
  assert.equal(a2.getText(), b2.getText());
  assert.equal(a1.getText(), a2.getText());
  assert.equal(a1.getText(), 'SXYEEP');
});

test('Lamport clock updates monotonically and duplicate or invalid operations are ignored', () => {
  const r1 = new HealthVitalityCrdtBuffer('R1');
  const r2 = new HealthVitalityCrdtBuffer('R2');

  const op1 = r1.localInsert('H', 0);
  const op2 = r1.localInsert('I', 1);
  assert.equal(r1.getLamportClock(), 2);

  assert.equal(r2.applyRemoteOp(op1), true);
  assert.equal(r2.getLamportClock(), 2); // max(0, 1) + 1 = 2

  assert.equal(r2.applyRemoteOp(op2), true);
  assert.equal(r2.getLamportClock(), 3); // max(2, 2) + 1 = 3

  // Duplicate and malformed ops must return false and leave state untouched
  assert.equal(r2.applyRemoteOp(op1), false);
  assert.equal(r2.applyRemoteOp(op2), false);
  assert.equal(r2.applyRemoteOp(null), false);
  assert.equal(r2.applyRemoteOp({ type: 'unknown' }), false);
  assert.equal(r2.getText(), 'HI');
  assert.equal(r2.getLamportClock(), 3);
});

test('deep fractional indexing maintains strict ordering under 240 boundary inserts', () => {
  const writer = new HealthVitalityCrdtBuffer('writer');
  const mirror = new HealthVitalityCrdtBuffer('mirror');
  const ops = [];

  // 120 prepends at index 0 (stress left boundary)
  let expected = '';
  for (let i = 0; i < 120; i++) {
    const ch = String.fromCharCode(65 + (i % 26));
    ops.push(writer.localInsert(ch, 0));
    expected = ch + expected;
  }

  // 120 inserts strictly at index 1 (shrinking right-after-first boundary)
  for (let i = 0; i < 120; i++) {
    const ch = String.fromCharCode(97 + (i % 26));
    ops.push(writer.localInsert(ch, 1));
    expected = expected[0] + ch + expected.slice(1);
  }

  assert.equal(writer.getText(), expected);

  // Deliver in shuffled order to mirror
  const shuffled = deterministicShuffle(ops, 999);
  shuffled.forEach((op) => mirror.applyRemoteOp(op));

  assert.equal(mirror.getText(), expected);

  // Verify position helper monotonicity across adjacent boundary
  const p1 = allocatePositionBetween(null, null, 'T', 1);
  const p2 = allocatePositionBetween(null, p1, 'T', 2);
  const p3 = allocatePositionBetween(p2, p1, 'T', 3);
  assert.ok(comparePositions(p2, p3) < 0);
  assert.ok(comparePositions(p3, p1) < 0);
});

test('applyTextDiffToBuffer translates editor text replacements accurately', () => {
  const a = new HealthVitalityCrdtBuffer('A');
  const b = new HealthVitalityCrdtBuffer('B');

  const ops1 = applyTextDiffToBuffer(a, 'HRV: 68ms');
  ops1.forEach((op) => b.applyRemoteOp(op));
  assert.equal(b.getText(), 'HRV: 68ms');

  const ops2 = applyTextDiffToBuffer(a, 'HRV: 74ms (Optimal)');
  ops2.forEach((op) => b.applyRemoteOp(op));
  assert.equal(a.getText(), 'HRV: 74ms (Optimal)');
  assert.equal(b.getText(), 'HRV: 74ms (Optimal)');
});

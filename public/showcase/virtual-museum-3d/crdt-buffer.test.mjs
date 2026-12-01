import test from 'node:test';
import assert from 'node:assert/strict';
import {
  VirtualMuseum3dCrdtBuffer,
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
  const buf = new VirtualMuseum3dCrdtBuffer('Client-A');

  insertString(buf, 'LOUVRE', 0);
  assert.equal(buf.getText(), 'LOUVRE');

  buf.localInsert('-', 3);
  assert.equal(buf.getText(), 'LOU-VRE');

  const delOp = buf.localDelete(3);
  assert.ok(delOp);
  assert.equal(delOp.type, 'delete');
  assert.equal(buf.getText(), 'LOUVRE');

  // Out-of-bounds delete returns null and preserves text
  assert.equal(buf.localDelete(-1), null);
  assert.equal(buf.localDelete(99), null);
  assert.equal(buf.getText(), 'LOUVRE');

  // Empty or non-string insert is ignored safely
  assert.equal(buf.localInsert('', 0), null);
  assert.throws(() => buf.localInsert('A', Number.NaN), RangeError);
  assert.throws(() => buf.localDelete(Number.POSITIVE_INFINITY), RangeError);
});

test('concurrent conflicting insertions at identical indices converge deterministically', () => {
  const replicaA = new VirtualMuseum3dCrdtBuffer('Client-A');
  const replicaB = new VirtualMuseum3dCrdtBuffer('Client-B');

  const baseOps = insertString(replicaA, 'HALL-II', 0);
  baseOps.forEach((op) => replicaB.applyRemoteOp(op));
  assert.equal(replicaA.getText(), 'HALL-II');
  assert.equal(replicaB.getText(), 'HALL-II');

  // Concurrent conflicting insertions at identical index 5 (between '-' and 'I')
  const opsA = insertString(replicaA, 'NORTH_', 5);
  const opsB = insertString(replicaB, 'SOUTH_', 5);

  assert.equal(replicaA.getText(), 'HALL-NORTH_II');
  assert.equal(replicaB.getText(), 'HALL-SOUTH_II');

  // Exchange operations in both directions
  opsB.forEach((op) => replicaA.applyRemoteOp(op));
  opsA.forEach((op) => replicaB.applyRemoteOp(op));

  assert.equal(replicaA.getText(), replicaB.getText());
  assert.equal(replicaA.getText().startsWith('HALL-'), true);
  assert.equal(replicaA.getText().endsWith('II'), true);
  assert.equal(
    replicaA.getText().length,
    'HALL-II'.length + 'NORTH_'.length + 'SOUTH_'.length
  );
});

test('fractional position allocation succeeds strictly between concurrent identical-index ties', () => {
  const replicaA = new VirtualMuseum3dCrdtBuffer('Client-A');
  const replicaB = new VirtualMuseum3dCrdtBuffer('Client-B');

  const opA = replicaA.localInsert('A', 0);
  const opB = replicaB.localInsert('B', 0);

  replicaA.applyRemoteOp(opB);
  replicaB.applyRemoteOp(opA);

  assert.equal(replicaA.getText(), 'AB');
  assert.equal(replicaB.getText(), 'AB');

  // Insert strictly between 'A' and 'B' despite identical digit 32768
  const midOp = replicaA.localInsert('M', 1);
  assert.ok(midOp);
  replicaB.applyRemoteOp(midOp);

  assert.equal(replicaA.getText(), 'AMB');
  assert.equal(replicaB.getText(), 'AMB');

  // Verify strict ordering invariant directly
  const p1 = allocatePositionBetween(null, null, 'Client-A', 1);
  const p2 = allocatePositionBetween(null, null, 'Client-B', 1);
  const pMid = allocatePositionBetween(p1, p2, 'Client-A', 2);
  assert.equal(comparePositions(p1, pMid) < 0, true);
  assert.equal(comparePositions(pMid, p2) < 0, true);
});

test('out-of-order operation delivery converges identically across multiple replicas', () => {
  const r1 = new VirtualMuseum3dCrdtBuffer('Wing-1');
  const r2 = new VirtualMuseum3dCrdtBuffer('Wing-2');
  const r3 = new VirtualMuseum3dCrdtBuffer('Wing-3');

  const seedOps = insertString(r1, 'ARTIFACT_01', 0);
  seedOps.forEach((op) => {
    r2.applyRemoteOp(op);
    r3.applyRemoteOp(op);
  });

  const ops1 = [
    ...insertString(r1, '[A]', 0),
    r1.localDelete(11),
    ...insertString(r1, '!', r1.getText().length)
  ].filter(Boolean);

  const ops2 = [
    ...insertString(r2, 'MARBLE_', 9),
    r2.localDelete(0)
  ].filter(Boolean);

  const ops3 = [
    ...insertString(r3, '-VIP', r3.getText().length),
    r3.localDelete(3)
  ].filter(Boolean);

  const deliverTo1 = deterministicShuffle([...ops2, ...ops3], 101);
  const deliverTo2 = deterministicShuffle([...ops1, ...ops3], 202).reverse();
  const deliverTo3 = deterministicShuffle([...ops1, ...ops2], 303);

  deliverTo1.forEach((op) => r1.applyRemoteOp(op));
  deliverTo2.forEach((op) => r2.applyRemoteOp(op));
  deliverTo3.forEach((op) => r3.applyRemoteOp(op));

  assert.equal(r1.getText(), r2.getText());
  assert.equal(r2.getText(), r3.getText());
});

test('delete-insert ordering: delete arriving before insert still suppresses deleted character', () => {
  const sender = new VirtualMuseum3dCrdtBuffer('Curator-A');
  const receiver = new VirtualMuseum3dCrdtBuffer('Curator-B');

  const insX = sender.localInsert('X', 0);
  const insY = sender.localInsert('Y', 1);
  const delX = sender.localDelete(0);

  assert.equal(sender.getText(), 'Y');

  // Deliver delete BEFORE insert of 'X', and also reverse insert order
  assert.equal(receiver.applyRemoteOp(delX), true);
  assert.equal(receiver.applyRemoteOp(insY), true);
  assert.equal(receiver.applyRemoteOp(insX), true);

  assert.equal(receiver.getText(), 'Y');
  assert.equal(receiver.getText(), sender.getText());
  assert.equal(receiver.getTombstoneCount(), 1);
});

test('delete-insert ordering: concurrent delete and adjacent insert converge cleanly', () => {
  const replicaA = new VirtualMuseum3dCrdtBuffer('Client-A');
  const replicaB = new VirtualMuseum3dCrdtBuffer('Client-B');

  const initOps = insertString(replicaA, 'ABC', 0);
  initOps.forEach((op) => replicaB.applyRemoteOp(op));

  // Client A deletes 'B' (index 1); concurrently Client B inserts 'Z' right after 'B' (index 2)
  const opDelB = replicaA.localDelete(1);
  const opInsZ = replicaB.localInsert('Z', 2);

  assert.equal(replicaA.getText(), 'AC');
  assert.equal(replicaB.getText(), 'ABZC');

  replicaA.applyRemoteOp(opInsZ);
  replicaB.applyRemoteOp(opDelB);

  assert.equal(replicaA.getText(), 'AZC');
  assert.equal(replicaB.getText(), 'AZC');
});

test('idempotent duplicate operation delivery and concurrent identical deletes', () => {
  const replicaA = new VirtualMuseum3dCrdtBuffer('Client-A');
  const replicaB = new VirtualMuseum3dCrdtBuffer('Client-B');

  const initOps = insertString(replicaA, 'STATUE', 0);
  initOps.forEach((op) => replicaB.applyRemoteOp(op));

  const delA = replicaA.localDelete(2);
  const delB = replicaB.localDelete(2);

  // Apply remote deletes
  assert.equal(replicaA.applyRemoteOp(delB), true);
  assert.equal(replicaB.applyRemoteOp(delA), true);

  // Replaying duplicates must be ignored idempotently
  const clockBefore = replicaA.getLamportClock();
  assert.equal(replicaA.applyRemoteOp(delB), false);
  assert.equal(replicaA.applyRemoteOp(initOps[0]), false);
  assert.equal(replicaA.getLamportClock(), clockBefore);

  assert.equal(replicaA.getText(), 'STTUE');
  assert.equal(replicaB.getText(), 'STTUE');
});

test('Lamport timestamps advance monotonically past remote timestamps', () => {
  const slow = new VirtualMuseum3dCrdtBuffer('Slow');
  const fast = new VirtualMuseum3dCrdtBuffer('Fast');

  const fastOps = insertString(fast, 'RELIC', 0); // clock = 5
  assert.equal(fast.getLamportClock(), 5);

  const slowOp = slow.localInsert('0', 0); // clock = 1
  assert.equal(slow.getLamportClock(), 1);

  slow.applyRemoteOp(fastOps[4]); // remote ts = 5 -> max(1, 5) + 1 = 6
  assert.equal(slow.getLamportClock(), 6);

  fast.applyRemoteOp(slowOp); // remote ts = 1 -> max(5, 1) + 1 = 6
  assert.equal(fast.getLamportClock(), 6);
});

test('applyTextDiffToBuffer mirrors complex edits and converges across replicas', () => {
  const replicaA = new VirtualMuseum3dCrdtBuffer('Client-A');
  const replicaB = new VirtualMuseum3dCrdtBuffer('Client-B');

  const seed = applyTextDiffToBuffer(replicaA, 'Marble Bust 🏛️');
  seed.forEach((op) => replicaB.applyRemoteOp(op));
  assert.equal(replicaB.getText(), 'Marble Bust 🏛️');

  const opsA = applyTextDiffToBuffer(replicaA, 'Bronze Bust (180 BCE) 🏛️');
  const opsB = applyTextDiffToBuffer(replicaB, 'Marble Bust 🏛️ — Wing B');

  opsB.forEach((op) => replicaA.applyRemoteOp(op));
  opsA.forEach((op) => replicaB.applyRemoteOp(op));

  assert.equal(replicaA.getText(), replicaB.getText());
});

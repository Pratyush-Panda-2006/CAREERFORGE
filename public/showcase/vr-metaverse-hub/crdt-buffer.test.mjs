import test from 'node:test';
import assert from 'node:assert/strict';
import {
  VrMetaverseHubCrdtBuffer,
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
  const buf = new VrMetaverseHubCrdtBuffer('replica-a');

  insertString(buf, 'METASPACE', 0);
  assert.equal(buf.getText(), 'METASPACE');

  // Insert in the middle
  buf.localInsert('-', 4);
  assert.equal(buf.getText(), 'META-SPACE');

  // Delete middle character
  const delOp = buf.localDelete(4);
  assert.ok(delOp);
  assert.equal(delOp.type, 'delete');
  assert.equal(buf.getText(), 'METASPACE');

  // Out-of-bounds delete is a safe no-op
  assert.equal(buf.localDelete(-1), null);
  assert.equal(buf.localDelete(99), null);
  assert.equal(buf.getText(), 'METASPACE');
});

test('concurrent conflicting insertions at identical indices converge deterministically', () => {
  const replicaA = new VrMetaverseHubCrdtBuffer('Client-A');
  const replicaB = new VrMetaverseHubCrdtBuffer('Client-B');

  // Synchronize shared base text: "VR-HUB"
  const baseOps = insertString(replicaA, 'VR-HUB', 0);
  baseOps.forEach((op) => replicaB.applyRemoteOp(op));
  assert.equal(replicaA.getText(), 'VR-HUB');
  assert.equal(replicaB.getText(), 'VR-HUB');

  // Concurrent conflicting insertions at identical index 3 (between '-' and 'H')
  const opsA = insertString(replicaA, 'ALPHA_', 3);
  const opsB = insertString(replicaB, 'BETA_', 3);

  assert.equal(replicaA.getText(), 'VR-ALPHA_HUB');
  assert.equal(replicaB.getText(), 'VR-BETA_HUB');

  // Exchange operations across replicas
  opsB.forEach((op) => replicaA.applyRemoteOp(op));
  opsA.forEach((op) => replicaB.applyRemoteOp(op));

  assert.equal(replicaA.getText(), replicaB.getText());
  assert.equal(replicaA.getText().startsWith('VR-'), true);
  assert.equal(replicaA.getText().endsWith('HUB'), true);
  assert.equal(replicaA.getText().length, 'VR-HUB'.length + 'ALPHA_'.length + 'BETA_'.length);
});

test('subsequent insertion strictly between two concurrently inserted identical-index chars succeeds', () => {
  const replicaA = new VrMetaverseHubCrdtBuffer('A');
  const replicaB = new VrMetaverseHubCrdtBuffer('B');

  // Both insert at index 0 on empty buffer (same midpoint digit)
  const opA = replicaA.localInsert('X', 0);
  const opB = replicaB.localInsert('Y', 0);

  replicaA.applyRemoteOp(opB);
  replicaB.applyRemoteOp(opA);

  assert.equal(replicaA.getText(), replicaB.getText());
  assert.equal(replicaA.getText(), 'XY');

  // Now insert 'Z' strictly between 'X' (index 0) and 'Y' (index 1)
  const opMid = replicaA.localInsert('Z', 1);
  replicaB.applyRemoteOp(opMid);

  assert.equal(replicaA.getText(), 'XZY');
  assert.equal(replicaB.getText(), 'XZY');
});

test('out-of-order operation delivery converges identically across multiple replicas', () => {
  const r1 = new VrMetaverseHubCrdtBuffer('node-1');
  const r2 = new VrMetaverseHubCrdtBuffer('node-2');
  const r3 = new VrMetaverseHubCrdtBuffer('node-3');

  const seedOps = insertString(r1, 'SCENE_CORE', 0);
  seedOps.forEach((op) => {
    r2.applyRemoteOp(op);
    r3.applyRemoteOp(op);
  });

  // Independent concurrent edits on all 3 replicas
  const ops1 = [
    ...insertString(r1, '[1]', 0),
    r1.localDelete(8), // delete inside SCENE_CORE
    ...insertString(r1, '!', r1.getText().length)
  ].filter(Boolean);

  const ops2 = [
    ...insertString(r2, 'XR:', 6),
    r2.localDelete(0)
  ].filter(Boolean);

  const ops3 = [
    ...insertString(r3, '<META>', 5),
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
  const sender = new VrMetaverseHubCrdtBuffer('sender');
  const receiver = new VrMetaverseHubCrdtBuffer('receiver');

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
  const a1 = new VrMetaverseHubCrdtBuffer('A');
  const b1 = new VrMetaverseHubCrdtBuffer('B');
  const a2 = new VrMetaverseHubCrdtBuffer('A');
  const b2 = new VrMetaverseHubCrdtBuffer('B');

  const init = insertString(a1, 'PORTAL', 0);
  init.forEach((op) => {
    b1.applyRemoteOp(op);
    a2.applyRemoteOp(op);
    b2.applyRemoteOp(op);
  });

  // Replica A deletes 'O' (index 1) and inserts 'X' at index 1
  const delOp1 = a1.localDelete(1);
  const insOpA1 = a1.localInsert('X', 1);

  // Replica B inserts 'Y' at index 2 (after 'O') and also deletes 'O'
  const insOpB1 = b1.localInsert('Y', 2);
  const delOpB1 = b1.localDelete(1);

  // Replay identical edits on pair (a2, b2) via different delivery order
  const delOp2 = a2.localDelete(1);
  const insOpA2 = a2.localInsert('X', 1);
  const insOpB2 = b2.localInsert('Y', 2);
  const delOpB2 = b2.localDelete(1);

  // Order 1: A applies B ops forward; B applies A ops forward
  a1.applyRemoteOp(insOpB1);
  a1.applyRemoteOp(delOpB1);
  b1.applyRemoteOp(delOp1);
  b1.applyRemoteOp(insOpA1);

  // Order 2: Reverse order
  a2.applyRemoteOp(delOpB2);
  a2.applyRemoteOp(insOpB2);
  b2.applyRemoteOp(insOpA2);
  b2.applyRemoteOp(delOp2);

  assert.equal(a1.getText(), b1.getText());
  assert.equal(a2.getText(), b2.getText());
  assert.equal(a1.getText(), a2.getText());
  assert.equal(a1.getText(), 'PXYRTAL');
});

test('Lamport clock updates monotonically and duplicate operations are idempotent', () => {
  const r1 = new VrMetaverseHubCrdtBuffer('R1');
  const r2 = new VrMetaverseHubCrdtBuffer('R2');

  const op1 = r1.localInsert('H', 0);
  const op2 = r1.localInsert('I', 1);
  assert.equal(r1.getLamportClock(), 2);

  assert.equal(r2.applyRemoteOp(op1), true);
  assert.equal(r2.getLamportClock(), 2); // max(0, 1) + 1 = 2

  assert.equal(r2.applyRemoteOp(op2), true);
  assert.equal(r2.getLamportClock(), 3); // max(2, 2) + 1 = 3

  // Duplicate application must return false and not alter text or clock
  assert.equal(r2.applyRemoteOp(op1), false);
  assert.equal(r2.applyRemoteOp(op2), false);
  assert.equal(r2.getText(), 'HI');
  assert.equal(r2.getLamportClock(), 3);
});

test('deep fractional indexing maintains strict ordering under 200+ boundary inserts', () => {
  const writer = new VrMetaverseHubCrdtBuffer('writer');
  const mirror = new VrMetaverseHubCrdtBuffer('mirror');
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
  const a = new VrMetaverseHubCrdtBuffer('A');
  const b = new VrMetaverseHubCrdtBuffer('B');

  const ops1 = applyTextDiffToBuffer(a, 'Hello Metaverse');
  ops1.forEach((op) => b.applyRemoteOp(op));
  assert.equal(b.getText(), 'Hello Metaverse');

  const ops2 = applyTextDiffToBuffer(a, 'Hello VR Hub!');
  ops2.forEach((op) => b.applyRemoteOp(op));
  assert.equal(a.getText(), 'Hello VR Hub!');
  assert.equal(b.getText(), 'Hello VR Hub!');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CulinaryBistroCrdtBuffer,
  allocatePosition,
  comparePositions,
} from './crdt-buffer.js';

function createDeterministicRng(initialSeed = 4607) {
  let seed = initialSeed >>> 0;
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
}

function shuffleWithRng(items, rng) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

test('localInsert, localDelete, and getText maintain sequential text and clamp bounds safely', () => {
  const buf = new CulinaryBistroCrdtBuffer('A');

  assert.equal(buf.getText(), '');
  assert.equal(buf.localDelete(0), null);
  assert.equal(buf.localInsert('', 0), null);

  buf.localInsert('B', 0);
  buf.localInsert('S', 99);
  buf.localInsert('T', 99);
  buf.localInsert('I', 1);
  buf.localInsert('R', 4);
  buf.localInsert('O', 5);
  assert.equal(buf.getText(), 'BISTRO');
  assert.equal(buf.getClock(), 6);

  const delOp = buf.localDelete(2);
  assert.equal(delOp.type, 'delete');
  assert.equal(buf.getText(), 'BITRO');
  assert.equal(buf.localDelete(-1), null);
  assert.equal(buf.localDelete(10), null);
});

test('concurrent conflicting insertions at identical indices converge identically on both replicas', () => {
  const repA1 = new CulinaryBistroCrdtBuffer('Client-A');
  const repB1 = new CulinaryBistroCrdtBuffer('Client-B');
  const repA2 = new CulinaryBistroCrdtBuffer('Client-A');
  const repB2 = new CulinaryBistroCrdtBuffer('Client-B');

  const seedOps = [repA1.localInsert('A', 0), repA1.localInsert('C', 1)];
  for (const op of seedOps) {
    repB1.applyRemoteOp(op);
    repA2.applyRemoteOp(op);
    repB2.applyRemoteOp(op);
  }

  const opsA = [
    repA1.localInsert('1', 1),
    repA1.localInsert('2', 2),
  ];
  const opsB = [
    repB1.localInsert('X', 1),
    repB1.localInsert('Y', 2),
  ];

  for (const op of opsB) repA1.applyRemoteOp(op);
  for (const op of opsA) repB1.applyRemoteOp(op);

  const allOpsReversed = [...opsB, ...opsA].reverse();
  for (const op of allOpsReversed) {
    repA2.applyRemoteOp(op);
    repB2.applyRemoteOp(op);
  }

  assert.equal(repA1.getText(), repB1.getText());
  assert.equal(repA1.getText(), repA2.getText());
  assert.equal(repA2.getText(), repB2.getText());
  assert.equal(repA1.getText(), 'A1X2YC');

  const betweenIdx = repA1.getText().indexOf('X');
  const opBetween = repA1.localInsert('-', betweenIdx);
  repB1.applyRemoteOp(opBetween);
  assert.equal(repA1.getText(), 'A1-X2YC');
  assert.equal(repB1.getText(), 'A1-X2YC');
});

test('out-of-order operation delivery converges across replicas including delete-before-insert', () => {
  const repA = new CulinaryBistroCrdtBuffer('A');
  const repB = new CulinaryBistroCrdtBuffer('B');
  const repC = new CulinaryBistroCrdtBuffer('C');

  const ins1 = repA.localInsert('T', 0);
  const ins2 = repA.localInsert('X', 1);
  const ins3 = repA.localInsert('7', 2);
  const del2 = repA.localDelete(1);

  assert.equal(repA.getText(), 'T7');

  repB.applyRemoteOp(del2);
  assert.equal(repB.getText(), '');
  repB.applyRemoteOp(ins3);
  repB.applyRemoteOp(ins2);
  repB.applyRemoteOp(ins1);
  assert.equal(repB.getText(), 'T7');

  repC.applyRemoteOp(ins2);
  repC.applyRemoteOp(ins1);
  repC.applyRemoteOp(del2);
  // Duplicate delivery must be idempotent
  assert.equal(repC.applyRemoteOp(del2), false);
  assert.equal(repC.applyRemoteOp(ins2), false);
  repC.applyRemoteOp(ins3);
  assert.equal(repC.getText(), 'T7');
});

test('concurrent delete-insert ordering preserves inserts around deleted characters deterministically', () => {
  const repA = new CulinaryBistroCrdtBuffer('A');
  const repB = new CulinaryBistroCrdtBuffer('B');

  const seed = ['M', 'E', '-', '1'];
  seed.forEach((ch, idx) => {
    const op = repA.localInsert(ch, idx);
    repB.applyRemoteOp(op);
  });
  assert.equal(repA.getText(), 'ME-1');
  assert.equal(repB.getText(), 'ME-1');

  const aDel = repA.localDelete(2);
  const aIns = repA.localInsert('_', 2);

  const bIns = repB.localInsert('0', 2);
  const bDel = repB.localDelete(4);

  repA.applyRemoteOp(bDel);
  repA.applyRemoteOp(bIns);

  repB.applyRemoteOp(aDel);
  repB.applyRemoteOp(aIns);

  assert.equal(repA.getText(), repB.getText());
  assert.equal(repA.getText(), 'ME0_');
});

test('Lamport timestamps advance monotonically on local and remote operations', () => {
  const repA = new CulinaryBistroCrdtBuffer('A');
  const repB = new CulinaryBistroCrdtBuffer('B');

  const opA1 = repA.localInsert('W', 0);
  const opA2 = repA.localInsert('A', 1);
  const opA3 = repA.localInsert('G', 2);
  assert.equal(repA.getClock(), 3);

  const opB1 = repB.localInsert('Y', 0);
  assert.equal(opB1.id.clock, 1);

  repB.applyRemoteOp(opA3);
  assert.equal(repB.getClock(), 4);
  repB.applyRemoteOp(opA1);
  assert.equal(repB.getClock(), 5);
  repB.applyRemoteOp(opA2);
  assert.equal(repB.getClock(), 6);

  repA.applyRemoteOp(opB1);
  assert.equal(repA.getClock(), 4);
  assert.equal(repA.getText(), repB.getText());
});

test('randomized concurrent edits and shuffled delivery orders converge to identical text across replicas', () => {
  const rng = createDeterministicRng(4607);
  const repA = new CulinaryBistroCrdtBuffer('Client-A');
  const repB = new CulinaryBistroCrdtBuffer('Client-B');
  const repC = new CulinaryBistroCrdtBuffer('Client-C');

  const seed = 'LUMIERE';
  for (let i = 0; i < seed.length; i += 1) {
    const op = repA.localInsert(seed[i], i);
    repB.applyRemoteOp(op);
    repC.applyRemoteOp(op);
  }

  const opsA = [];
  const opsB = [];
  const opsC = [];
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';

  for (let step = 0; step < 30; step += 1) {
    for (const [replica, outbox] of [
      [repA, opsA],
      [repB, opsB],
      [repC, opsC],
    ]) {
      const len = replica.getText().length;
      if (len > 0 && rng() < 0.25) {
        const delIdx = Math.floor(rng() * len);
        const op = replica.localDelete(delIdx);
        if (op) outbox.push(op);
      } else {
        const insIdx = Math.floor(rng() * (len + 1));
        const ch = alphabet[Math.floor(rng() * alphabet.length)];
        const op = replica.localInsert(ch, insIdx);
        if (op) outbox.push(op);
      }
    }
  }

  for (const op of shuffleWithRng([...opsB, ...opsC], rng)) repA.applyRemoteOp(op);
  for (const op of shuffleWithRng([...opsA, ...opsC], rng)) repB.applyRemoteOp(op);
  for (const op of shuffleWithRng([...opsA, ...opsB], rng)) repC.applyRemoteOp(op);

  assert.equal(repA.getText(), repB.getText());
  assert.equal(repB.getText(), repC.getText());
  assert.ok(repA.getText().length > 0);
});

test('allocatePosition maintains strict ordering across repeated head/tail inserts and tight bounds', () => {
  const buf = new CulinaryBistroCrdtBuffer('S1');
  for (let i = 0; i < 40; i += 1) {
    buf.localInsert(String.fromCharCode(65 + (i % 26)), 0);
  }
  const nodes = buf.getVisibleNodes();
  assert.equal(nodes.length, 40);
  for (let i = 1; i < nodes.length; i += 1) {
    assert.ok(comparePositions(nodes[i - 1].pos, nodes[i].pos) < 0);
  }

  const zeroBound = [{ p: 0, s: 'B' }];
  const leftOfZero = allocatePosition(null, zeroBound, 'A');
  assert.ok(comparePositions(leftOfZero, zeroBound) < 0);

  const furtherLeft = allocatePosition(null, leftOfZero, 'C');
  assert.ok(comparePositions(furtherLeft, leftOfZero) < 0);

  const betweenTight = allocatePosition(leftOfZero, zeroBound, 'D');
  assert.ok(comparePositions(leftOfZero, betweenTight) < 0);
  assert.ok(comparePositions(betweenTight, zeroBound) < 0);
});

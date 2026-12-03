import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EcommerceStoreCrdtBuffer,
  allocatePosition,
  comparePositions,
  formatPosition,
} from './crdt-buffer.js';

function createDeterministicRng(initialSeed = 4576) {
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
  const buf = new EcommerceStoreCrdtBuffer('A');

  assert.equal(buf.getText(), '');
  assert.equal(buf.localDelete(0), null);
  assert.equal(buf.localInsert('', 0), null);

  buf.localInsert('N', 0);
  buf.localInsert('U', 99);
  buf.localInsert('S', 99);
  buf.localInsert('E', 1);
  buf.localInsert('X', 2);
  assert.equal(buf.getText(), 'NEXUS');
  assert.equal(buf.getClock(), 5);

  const delOp = buf.localDelete(2);
  assert.equal(delOp.type, 'delete');
  assert.equal(buf.getText(), 'NEUS');
  assert.equal(buf.localDelete(-1), null);
  assert.equal(buf.localDelete(10), null);
});

test('concurrent conflicting insertions at identical indices converge identically across replicas', () => {
  const repA1 = new EcommerceStoreCrdtBuffer('Client-A');
  const repB1 = new EcommerceStoreCrdtBuffer('Client-B');
  const repA2 = new EcommerceStoreCrdtBuffer('Client-A');
  const repB2 = new EcommerceStoreCrdtBuffer('Client-B');

  const seedOps = [repA1.localInsert('S', 0), repA1.localInsert('U', 1)];
  for (const op of seedOps) {
    repB1.applyRemoteOp(op);
    repA2.applyRemoteOp(op);
    repB2.applyRemoteOp(op);
  }

  const opsA = [
    repA1.localInsert('K', 1),
    repA1.localInsert('1', 2),
  ];
  const opsB = [
    repB1.localInsert('A', 1),
    repB1.localInsert('2', 2),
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
  assert.equal(repA1.getText(), 'SKA12U');

  const betweenIdx = repA1.getText().indexOf('A');
  const opBetween = repA1.localInsert('-', betweenIdx);
  repB1.applyRemoteOp(opBetween);
  assert.equal(repA1.getText(), 'SK-A12U');
  assert.equal(repB1.getText(), 'SK-A12U');
});

test('out-of-order operation delivery converges across replicas including delete-before-insert and duplicates', () => {
  const repA = new EcommerceStoreCrdtBuffer('A');
  const repB = new EcommerceStoreCrdtBuffer('B');
  const repC = new EcommerceStoreCrdtBuffer('C');

  const ins1 = repA.localInsert('N', 0);
  const ins2 = repA.localInsert('X', 1);
  const ins3 = repA.localInsert('9', 2);
  const del2 = repA.localDelete(1);

  assert.equal(repA.getText(), 'N9');

  // Deliver delete before inserts
  repB.applyRemoteOp(del2);
  assert.equal(repB.getText(), '');
  repB.applyRemoteOp(ins3);
  repB.applyRemoteOp(ins2);
  repB.applyRemoteOp(ins1);
  assert.equal(repB.getText(), 'N9');

  // Duplicate deliveries must be idempotent
  repC.applyRemoteOp(ins2);
  repC.applyRemoteOp(ins1);
  repC.applyRemoteOp(del2);
  assert.equal(repC.applyRemoteOp(del2), false);
  assert.equal(repC.applyRemoteOp(ins2), false);
  repC.applyRemoteOp(ins3);
  assert.equal(repC.getText(), 'N9');
});

test('concurrent delete-insert ordering preserves inserts around deleted characters deterministically', () => {
  const repA = new EcommerceStoreCrdtBuffer('A');
  const repB = new EcommerceStoreCrdtBuffer('B');

  const seed = ['S', 'K', '-', '1'];
  seed.forEach((ch, idx) => {
    const op = repA.localInsert(ch, idx);
    repB.applyRemoteOp(op);
  });
  assert.equal(repA.getText(), 'SK-1');
  assert.equal(repB.getText(), 'SK-1');

  const aDel = repA.localDelete(2);
  const aIns = repA.localInsert('_', 2);

  const bIns = repB.localInsert('0', 2);
  const bDel = repB.localDelete(4);

  repA.applyRemoteOp(bDel);
  repA.applyRemoteOp(bIns);

  repB.applyRemoteOp(aDel);
  repB.applyRemoteOp(aIns);

  assert.equal(repA.getText(), repB.getText());
  assert.equal(repA.getText(), 'SK0_');
});

test('Lamport timestamps advance monotonically on local and remote operations', () => {
  const repA = new EcommerceStoreCrdtBuffer('A');
  const repB = new EcommerceStoreCrdtBuffer('B');

  const opA1 = repA.localInsert('A', 0);
  const opA2 = repA.localInsert('B', 1);
  const opA3 = repA.localInsert('C', 2);
  assert.equal(repA.getClock(), 3);
  assert.equal(opA3.id.clock, 3);

  const opB1 = repB.localInsert('Z', 0);
  assert.equal(repB.getClock(), 1);
  assert.equal(opB1.id.clock, 1);

  repB.applyRemoteOp(opA3);
  assert.equal(repB.getClock(), 4);

  assert.equal(repB.applyRemoteOp(opA3), false);
  assert.equal(repB.getClock(), 4);

  repB.applyRemoteOp(opA1);
  repB.applyRemoteOp(opA2);
  assert.equal(repB.getClock(), 6);
});

test('fractional index allocator handles dense repeated prepends at index 0 and negative/zero bounds', () => {
  const repA = new EcommerceStoreCrdtBuffer('A');
  const repB = new EcommerceStoreCrdtBuffer('B');

  const ops = [];
  for (let i = 0; i < 60; i += 1) {
    const ch = String.fromCharCode(65 + (i % 26));
    ops.push(repA.localInsert(ch, 0));
  }

  const visible = repA.getVisibleNodes();
  for (let i = 1; i < visible.length; i += 1) {
    assert.equal(
      comparePositions(visible[i - 1].pos, visible[i].pos) < 0,
      true,
      `Expected pos[${i - 1}] < pos[${i}]`
    );
  }

  const left = [];
  const right = [{ p: 0, s: 'A' }, { p: 1, s: 'A' }];
  const mid = allocatePosition(left, right, 'B');
  assert.equal(comparePositions(left, mid) < 0, true);
  assert.equal(comparePositions(mid, right) < 0, true);

  // Zero right bound and chained prepends stay strictly ordered
  const zeroRight = [{ p: 0, s: 'A' }];
  const beforeZero = allocatePosition(null, zeroRight, 'B');
  assert.equal(comparePositions(beforeZero, zeroRight) < 0, true);
  const beforeNegative = allocatePosition(null, beforeZero, 'C');
  assert.equal(comparePositions(beforeNegative, beforeZero) < 0, true);
  const betweenNegative = allocatePosition(beforeNegative, beforeZero, 'D');
  assert.equal(comparePositions(beforeNegative, betweenNegative) < 0, true);
  assert.equal(comparePositions(betweenNegative, beforeZero) < 0, true);
  assert.equal(formatPosition(beforeZero).startsWith('0.'), true);

  for (const op of [...ops].reverse()) {
    repB.applyRemoteOp(op);
  }
  assert.equal(repB.getText(), repA.getText());
});

test('applyRemoteOp rejects malformed operations without mutating state', () => {
  const rep = new EcommerceStoreCrdtBuffer('A');
  assert.equal(rep.applyRemoteOp(null), false);
  assert.equal(rep.applyRemoteOp({ type: 'noop' }), false);
  assert.equal(rep.applyRemoteOp({ type: 'insert', id: null }), false);
  assert.equal(rep.applyRemoteOp({ type: 'delete', targetId: null }), false);
  assert.equal(rep.getClock(), 0);
  assert.equal(rep.getText(), '');
});

test('randomized 3-replica fuzz test converges identically under arbitrary operation permutations', () => {
  const rng = createDeterministicRng(20260457);
  const replicas = [
    new EcommerceStoreCrdtBuffer('Site-1'),
    new EcommerceStoreCrdtBuffer('Site-2'),
    new EcommerceStoreCrdtBuffer('Site-3'),
  ];
  const allOps = [];
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789$+-';

  for (let step = 0; step < 200; step += 1) {
    const rIdx = Math.floor(rng() * replicas.length);
    const replica = replicas[rIdx];
    const currentLen = replica.getText().length;

    if (currentLen > 0 && rng() < 0.3) {
      const delIdx = Math.floor(rng() * currentLen);
      const op = replica.localDelete(delIdx);
      if (op) allOps.push(op);
    } else {
      const insIdx = Math.floor(rng() * (currentLen + 1));
      const ch = alphabet[Math.floor(rng() * alphabet.length)];
      const op = replica.localInsert(ch, insIdx);
      if (op) allOps.push(op);
    }

    if (step % 30 === 29) {
      for (const target of replicas) {
        const shuffledBatch = shuffleWithRng(allOps, rng).slice(0, 25);
        for (const op of shuffledBatch) {
          target.applyRemoteOp(op);
        }
      }
    }
  }

  for (const replica of replicas) {
    const permuted = shuffleWithRng(allOps, rng);
    for (const op of permuted) {
      replica.applyRemoteOp(op);
    }
  }

  const text1 = replicas[0].getText();
  const text2 = replicas[1].getText();
  const text3 = replicas[2].getText();

  assert.ok(text1.length > 0);
  assert.equal(text1, text2);
  assert.equal(text2, text3);
});

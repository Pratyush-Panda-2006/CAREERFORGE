import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FestivalHubCrdtBuffer,
  allocatePosition,
  comparePositions,
} from './crdt-buffer.js';

function createDeterministicRng(initialSeed = 4586) {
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
  const buf = new FestivalHubCrdtBuffer('A');

  assert.equal(buf.getText(), '');
  assert.equal(buf.localDelete(0), null);
  assert.equal(buf.localInsert('', 0), null);
  assert.equal(buf.localInsert(null, 0), null);

  buf.localInsert('P', 0);
  buf.localInsert('L', 99);
  buf.localInsert('S', 99);
  buf.localInsert('E', 99);
  buf.localInsert('U', 1);
  assert.equal(buf.getText(), 'PULSE');
  assert.equal(buf.getClock(), 5);

  const delOp = buf.localDelete(2);
  assert.equal(delOp.type, 'delete');
  assert.equal(buf.getText(), 'PUSE');
  assert.equal(buf.getClock(), 6);
  assert.equal(buf.localDelete(-1), null);
  assert.equal(buf.localDelete(10), null);
});

test('concurrent conflicting insertions at identical indices converge identically across replicas', () => {
  const repA1 = new FestivalHubCrdtBuffer('Client-A');
  const repB1 = new FestivalHubCrdtBuffer('Client-B');
  const repA2 = new FestivalHubCrdtBuffer('Client-A');
  const repB2 = new FestivalHubCrdtBuffer('Client-B');

  const seedOps = [repA1.localInsert('S', 0), repA1.localInsert('T', 1)];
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

  const reversedAll = [...opsB, ...opsA].reverse();
  for (const op of reversedAll) {
    repA2.applyRemoteOp(op);
    repB2.applyRemoteOp(op);
  }

  assert.equal(repA1.getText(), repB1.getText());
  assert.equal(repA1.getText(), repA2.getText());
  assert.equal(repA2.getText(), repB2.getText());
  assert.equal(repA1.getText(), 'S1X2YT');

  const betweenIdx = repA1.getText().indexOf('X');
  const betweenOp = repA1.localInsert('-', betweenIdx);
  repB1.applyRemoteOp(betweenOp);
  assert.equal(repA1.getText(), 'S1-X2YT');
  assert.equal(repB1.getText(), 'S1-X2YT');
});

test('out-of-order operation delivery converges across replicas including delete-before-insert and duplicates', () => {
  const repA = new FestivalHubCrdtBuffer('A');
  const repB = new FestivalHubCrdtBuffer('B');
  const repC = new FestivalHubCrdtBuffer('C');

  const ins1 = repA.localInsert('F', 0);
  const ins2 = repA.localInsert('X', 1);
  const ins3 = repA.localInsert('9', 2);
  const del2 = repA.localDelete(1);

  assert.equal(repA.getText(), 'F9');

  // Delete arrives before its target insert on replica B
  assert.equal(repB.applyRemoteOp(del2), true);
  assert.equal(repB.getText(), '');
  assert.equal(repB.applyRemoteOp(ins3), true);
  assert.equal(repB.applyRemoteOp(ins2), true);
  assert.equal(repB.applyRemoteOp(ins1), true);
  assert.equal(repB.getText(), 'F9');

  // Duplicate operations are idempotent
  assert.equal(repB.applyRemoteOp(del2), false);
  assert.equal(repB.applyRemoteOp(ins2), false);

  // Interleaved and duplicated ops on replica C
  repC.applyRemoteOp(ins2);
  repC.applyRemoteOp(ins1);
  repC.applyRemoteOp(del2);
  repC.applyRemoteOp(del2);
  repC.applyRemoteOp(ins2);
  repC.applyRemoteOp(ins3);
  assert.equal(repC.getText(), 'F9');
});

test('delete-insert ordering resolves concurrent delete and adjacent inserts deterministically', () => {
  const repA = new FestivalHubCrdtBuffer('A');
  const repB = new FestivalHubCrdtBuffer('B');

  const seed = 'CUE';
  for (let i = 0; i < seed.length; i += 1) {
    repB.applyRemoteOp(repA.localInsert(seed[i], i));
  }
  repB.clock = repA.clock;

  // Replica A deletes 'U' (index 1) and inserts '0' before 'E'
  const delU = repA.localDelete(1);
  const ins0 = repA.localInsert('0', 1);

  // Concurrently, Replica B inserts '*' before 'U' and '!' after 'U'
  const insStar = repB.localInsert('*', 1);
  const insBang = repB.localInsert('!', 3);

  // Also test concurrent delete of the same character by both replicas
  const delUFromB = repB.localDelete(2);

  repA.applyRemoteOp(insBang);
  repA.applyRemoteOp(delUFromB);
  repA.applyRemoteOp(insStar);

  repB.applyRemoteOp(ins0);
  repB.applyRemoteOp(delU);

  assert.equal(repA.getText(), repB.getText());
  assert.equal(repA.getText(), 'C*0!E');
});

test('allocatePosition preserves strict ordering across deep nesting and repeated prepends', () => {
  let right = allocatePosition(null, null, 'A');
  for (let i = 0; i < 40; i += 1) {
    const left = allocatePosition(null, right, i % 2 === 0 ? 'A' : 'B');
    assert.equal(comparePositions(left, right), -1);
    right = left;
  }

  let leftBound = [{ p: 5000, s: 'A' }];
  const rightBound = [{ p: 5001, s: 'A' }];
  for (let i = 0; i < 20; i += 1) {
    const mid = allocatePosition(leftBound, rightBound, 'B');
    assert.equal(comparePositions(leftBound, mid), -1);
    assert.equal(comparePositions(mid, rightBound), -1);
    leftBound = mid;
  }
});

test('multi-replica randomized concurrent edits converge identically under shuffled delivery', () => {
  const rng = createDeterministicRng(4586);
  const replicas = [
    new FestivalHubCrdtBuffer('A'),
    new FestivalHubCrdtBuffer('B'),
    new FestivalHubCrdtBuffer('C'),
  ];
  const allOps = [];

  for (let step = 0; step < 90; step += 1) {
    const r = replicas[step % replicas.length];
    const currentLen = r.getText().length;
    if (currentLen === 0 || rng() < 0.72) {
      const idx = Math.floor(rng() * (currentLen + 1));
      const ch = String.fromCharCode(65 + (step % 26));
      const op = r.localInsert(ch, idx);
      if (op) allOps.push(op);
    } else {
      const idx = Math.floor(rng() * currentLen);
      const op = r.localDelete(idx);
      if (op) allOps.push(op);
    }
  }

  for (const replica of replicas) {
    const shuffled = shuffleWithRng(allOps, rng);
    for (const op of shuffled) {
      replica.applyRemoteOp(op);
    }
  }

  assert.equal(replicas[0].getText(), replicas[1].getText());
  assert.equal(replicas[1].getText(), replicas[2].getText());
  assert.ok(replicas[0].getText().length > 0);
});

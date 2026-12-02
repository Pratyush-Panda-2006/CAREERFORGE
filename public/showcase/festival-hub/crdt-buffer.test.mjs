import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FestivalHubCrdtBuffer,
  allocatePositionBetween,
  applyTextDiffToBuffer,
  comparePositions,
  formatPosition,
} from './crdt-buffer.js';

function createRng(seed = 4586) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function shuffleWithRng(items, rng) {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

test('localInsert, localDelete, and getText manage sequential Festival Hub buffer state safely', () => {
  const buf = new FestivalHubCrdtBuffer('Client-A');

  assert.equal(buf.getText(), '');
  assert.equal(buf.localDelete(0), null);
  assert.equal(buf.localInsert('', 0), null);
  assert.equal(buf.localInsert(null, 0), null);

  buf.localInsert('N', 0);
  buf.localInsert('O', 99);
  buf.localInsert('N', 99);
  buf.localInsert('E', 1);
  assert.equal(buf.getText(), 'NEON');
  assert.equal(buf.getLamportClock(), 4);

  const delOp = buf.localDelete(2);
  assert.equal(delOp.type, 'delete');
  assert.equal(buf.getText(), 'NEN');
  assert.equal(buf.getTombstoneCount(), 1);
  assert.equal(buf.localDelete(-1), null);
  assert.equal(buf.localDelete(10), null);
});

test('concurrent conflicting insertions at identical indices converge identically across replicas', () => {
  const repA1 = new FestivalHubCrdtBuffer('Client-A');
  const repB1 = new FestivalHubCrdtBuffer('Client-B');
  const repA2 = new FestivalHubCrdtBuffer('Client-A');
  const repB2 = new FestivalHubCrdtBuffer('Client-B');

  const seedOps = ['D', 'O', 'M', 'E'].map((ch, idx) => repA1.localInsert(ch, idx));
  for (const op of seedOps) {
    repB1.applyRemoteOp(op);
    repA2.applyRemoteOp(op);
    repB2.applyRemoteOp(op);
  }

  // Both clients concurrently insert at identical index 0 and mid-buffer index 2
  const opsA = [
    repA1.localInsert('[', 0),
    repA1.localInsert('A', 1),
    repA1.localInsert(']', 2),
    repA1.localInsert('1', 5),
  ];
  const opsB = [
    repB1.localInsert('(', 0),
    repB1.localInsert('B', 1),
    repB1.localInsert(')', 2),
    repB1.localInsert('2', 5),
  ];

  for (const op of opsB) repA1.applyRemoteOp(op);
  for (const op of opsA) repB1.applyRemoteOp(op);

  for (const op of [...opsB, ...opsA].reverse()) {
    repA2.applyRemoteOp(op);
    repB2.applyRemoteOp(op);
  }

  assert.equal(repA1.getText(), repB1.getText());
  assert.equal(repA1.getText(), repA2.getText());
  assert.equal(repA2.getText(), repB2.getText());
  assert.ok(repA1.getText().includes('DO'));
  assert.ok(repA1.getText().includes('ME'));
});

test('out-of-order operation delivery converges including delete-before-insert and duplicates', () => {
  const repA = new FestivalHubCrdtBuffer('Client-A');
  const repB = new FestivalHubCrdtBuffer('Client-B');
  const repC = new FestivalHubCrdtBuffer('Client-C');

  const ins1 = repA.localInsert('S', 0);
  const ins2 = repA.localInsert('X', 1);
  const ins3 = repA.localInsert('E', 2);
  const ins4 = repA.localInsert('T', 3);
  const del2 = repA.localDelete(1);

  assert.equal(repA.getText(), 'SET');

  // Replica B receives delete BEFORE any inserts, then inserts in reverse order
  assert.equal(repB.applyRemoteOp(del2), true);
  assert.equal(repB.getText(), '');
  assert.equal(repB.applyRemoteOp(ins4), true);
  assert.equal(repB.applyRemoteOp(ins3), true);
  assert.equal(repB.applyRemoteOp(ins2), true);
  assert.equal(repB.applyRemoteOp(ins1), true);
  assert.equal(repB.getText(), 'SET');

  // Replica C receives duplicates and shuffled ops
  repC.applyRemoteOp(ins2);
  repC.applyRemoteOp(ins1);
  repC.applyRemoteOp(del2);
  assert.equal(repC.applyRemoteOp(del2), false);
  assert.equal(repC.applyRemoteOp(ins2), false);
  repC.applyRemoteOp(ins4);
  repC.applyRemoteOp(ins3);
  assert.equal(repC.getText(), 'SET');
});

test('concurrent delete-insert ordering preserves inserts around deleted characters deterministically', () => {
  const repA = new FestivalHubCrdtBuffer('Client-A');
  const repB = new FestivalHubCrdtBuffer('Client-B');

  const seed = ['C', 'U', 'E', '-', '2', '1', '0'];
  seed.forEach((ch, idx) => {
    const op = repA.localInsert(ch, idx);
    repB.applyRemoteOp(op);
  });
  assert.equal(repA.getText(), 'CUE-210');
  assert.equal(repB.getText(), 'CUE-210');

  // Client A deletes '-' (index 3) and inserts ':' at index 3
  const aDelDash = repA.localDelete(3);
  const aInsColon = repA.localInsert(':', 3);

  // Concurrently, Client B inserts ' ' before '-' and replaces '0' with '5'
  const bInsSpace = repB.localInsert(' ', 3);
  const bDelZero = repB.localDelete(7);
  const bInsFive = repB.localInsert('5', 7);

  repA.applyRemoteOp(bInsSpace);
  repA.applyRemoteOp(bDelZero);
  repA.applyRemoteOp(bInsFive);

  repB.applyRemoteOp(aDelDash);
  repB.applyRemoteOp(aInsColon);

  assert.equal(repA.getText(), repB.getText());
  assert.equal(repA.getText(), 'CUE :215');
});

test('Lamport clocks advance monotonically across local and remote operations', () => {
  const repA = new FestivalHubCrdtBuffer('Client-A');
  const repB = new FestivalHubCrdtBuffer('Client-B');

  const opA1 = repA.localInsert('D', 0);
  const opA2 = repA.localInsert('M', 1);
  const opA3 = repA.localInsert('X', 2);
  assert.equal(repA.getLamportClock(), 3);
  assert.equal(opA3.timestamp, 3);

  const opB1 = repB.localInsert('Z', 0);
  assert.equal(repB.getLamportClock(), 1);
  assert.equal(opB1.timestamp, 1);

  assert.equal(repB.applyRemoteOp(opA3), true);
  assert.equal(repB.getLamportClock(), 4);

  // Duplicate operation is ignored without advancing clock
  assert.equal(repB.applyRemoteOp(opA3), false);
  assert.equal(repB.getLamportClock(), 4);

  repB.applyRemoteOp(opA1);
  repB.applyRemoteOp(opA2);
  assert.equal(repB.getLamportClock(), 6);
  assert.equal(repB.applyRemoteOp({ type: 'unknown' }), false);
  assert.equal(repB.applyRemoteOp({ type: 'insert', id: 'bad' }), false);
  assert.equal(repB.applyRemoteOp({ type: 'delete' }), false);
});

test('fractional index allocator preserves strict ordering under repeated index-0 splits', () => {
  const repA = new FestivalHubCrdtBuffer('Client-A');
  const repB = new FestivalHubCrdtBuffer('Client-B');

  const ops = [];
  for (let i = 0; i < 45; i++) {
    const ch = String.fromCharCode(65 + (i % 26));
    ops.push(repA.localInsert(ch, 0));
  }

  const nodes = repA.getNodes();
  for (let i = 1; i < nodes.length; i++) {
    assert.equal(
      comparePositions(nodes[i - 1].pos, nodes[i].pos) < 0,
      true,
      `Expected strict ascending fractional position at node ${i}`
    );
  }

  // Verify zero-padded right bound edge case
  const zeroRight = [{ d: 0, seq: 1, site: 'Client-A' }];
  const beforeZero = allocatePositionBetween(null, zeroRight, 'Client-B', 2);
  assert.equal(comparePositions(beforeZero, zeroRight) < 0, true);
  assert.ok(formatPosition(beforeZero).length > 2);

  for (const op of ops.slice().reverse()) {
    repB.applyRemoteOp(op);
  }
  assert.equal(repB.getText(), repA.getText());
});

test('applyTextDiffToBuffer synchronizes arbitrary textarea edits across replicas', () => {
  const repA = new FestivalHubCrdtBuffer('Client-A');
  const repB = new FestivalHubCrdtBuffer('Client-B');

  const ops1 = applyTextDiffToBuffer(repA, '21:00 DOME | LASERS');
  for (const op of ops1) repB.applyRemoteOp(op);
  assert.equal(repB.getText(), '21:00 DOME | LASERS');

  const ops2 = applyTextDiffToBuffer(repA, '21:15 DOME | LASERS + FOG');
  const ops3 = applyTextDiffToBuffer(repB, '[LIVE] 21:00 DOME | LASERS');

  for (const op of ops3) repA.applyRemoteOp(op);
  for (const op of ops2) repB.applyRemoteOp(op);

  assert.equal(repA.getText(), repB.getText());
  assert.equal(repA.getText(), '[LIVE] 21:15 DOME | LASERS + FOG');
});

test('randomized 3-replica fuzz test converges identically under arbitrary delivery permutations', () => {
  const rng = createRng(45862026);
  const replicas = [
    new FestivalHubCrdtBuffer('Node-A'),
    new FestivalHubCrdtBuffer('Node-B'),
    new FestivalHubCrdtBuffer('Node-C'),
  ];
  const allOps = [];
  const alphabet = 'PULSEWAVE2026#:|- ';

  for (let step = 0; step < 200; step++) {
    const replica = replicas[Math.floor(rng() * replicas.length)];
    const len = Array.from(replica.getText()).length;

    if (len > 0 && rng() < 0.32) {
      const delIdx = Math.floor(rng() * len);
      const op = replica.localDelete(delIdx);
      if (op) allOps.push(op);
    } else {
      const insIdx = Math.floor(rng() * (len + 1));
      const ch = alphabet[Math.floor(rng() * alphabet.length)];
      const op = replica.localInsert(ch, insIdx);
      if (op) allOps.push(op);
    }

    if (step % 25 === 24) {
      for (const target of replicas) {
        const subset = shuffleWithRng(allOps, rng).slice(0, 30);
        for (const op of subset) {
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

  const text0 = replicas[0].getText();
  const text1 = replicas[1].getText();
  const text2 = replicas[2].getText();

  assert.ok(text0.length > 0);
  assert.equal(text0, text1);
  assert.equal(text1, text2);
});

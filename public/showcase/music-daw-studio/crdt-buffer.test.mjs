import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MusicDawStudioCrdtBuffer,
  allocatePositionBetween,
  applyTextDiffToBuffer,
  comparePositions,
  formatPosition,
} from './crdt-buffer.js';

function createRng(seed = 4756) {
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

test('localInsert, localDelete, and getText manage sequential DAW buffer state safely', () => {
  const buf = new MusicDawStudioCrdtBuffer('Client-A');

  assert.equal(buf.getText(), '');
  assert.equal(buf.localDelete(0), null);
  assert.equal(buf.localInsert('', 0), null);
  assert.equal(buf.localInsert(null, 0), null);

  buf.localInsert('B', 0);
  buf.localInsert('A', 99);
  buf.localInsert('T', 99);
  buf.localInsert('E', 1);
  assert.equal(buf.getText(), 'BEAT');
  assert.equal(buf.getLamportClock(), 4);

  const delOp = buf.localDelete(2);
  assert.equal(delOp.type, 'delete');
  assert.equal(buf.getText(), 'BET');
  assert.equal(buf.getTombstoneCount(), 1);
  assert.equal(buf.localDelete(-1), null);
  assert.equal(buf.localDelete(10), null);
});

test('concurrent conflicting insertions at identical indices converge identically across replicas', () => {
  const repA1 = new MusicDawStudioCrdtBuffer('Client-A');
  const repB1 = new MusicDawStudioCrdtBuffer('Client-B');
  const repA2 = new MusicDawStudioCrdtBuffer('Client-A');
  const repB2 = new MusicDawStudioCrdtBuffer('Client-B');

  const seedOps = ['K', 'I', 'C', 'K'].map((ch, idx) => repA1.localInsert(ch, idx));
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

  // Forward cross-delivery
  for (const op of opsB) repA1.applyRemoteOp(op);
  for (const op of opsA) repB1.applyRemoteOp(op);

  // Reverse cross-delivery on a separate pair of replicas
  for (const op of [...opsB, ...opsA].reverse()) {
    repA2.applyRemoteOp(op);
    repB2.applyRemoteOp(op);
  }

  assert.equal(repA1.getText(), repB1.getText());
  assert.equal(repA1.getText(), repA2.getText());
  assert.equal(repA2.getText(), repB2.getText());
  assert.ok(repA1.getText().includes('KI'));
  assert.ok(repA1.getText().includes('CK'));
});

test('out-of-order operation delivery converges including delete-before-insert and duplicates', () => {
  const repA = new MusicDawStudioCrdtBuffer('Client-A');
  const repB = new MusicDawStudioCrdtBuffer('Client-B');
  const repC = new MusicDawStudioCrdtBuffer('Client-C');

  const ins1 = repA.localInsert('D', 0);
  const ins2 = repA.localInsert('X', 1);
  const ins3 = repA.localInsert('A', 2);
  const ins4 = repA.localInsert('W', 3);
  const del2 = repA.localDelete(1);

  assert.equal(repA.getText(), 'DAW');

  // Replica B receives delete BEFORE any inserts, then inserts in reverse order
  assert.equal(repB.applyRemoteOp(del2), true);
  assert.equal(repB.getText(), '');
  assert.equal(repB.applyRemoteOp(ins4), true);
  assert.equal(repB.applyRemoteOp(ins3), true);
  assert.equal(repB.applyRemoteOp(ins2), true);
  assert.equal(repB.applyRemoteOp(ins1), true);
  assert.equal(repB.getText(), 'DAW');

  // Replica C receives duplicates and shuffled ops
  repC.applyRemoteOp(ins2);
  repC.applyRemoteOp(ins1);
  repC.applyRemoteOp(del2);
  assert.equal(repC.applyRemoteOp(del2), false);
  assert.equal(repC.applyRemoteOp(ins2), false);
  repC.applyRemoteOp(ins4);
  repC.applyRemoteOp(ins3);
  assert.equal(repC.getText(), 'DAW');
});

test('concurrent delete-insert ordering preserves inserts around deleted characters deterministically', () => {
  const repA = new MusicDawStudioCrdtBuffer('Client-A');
  const repB = new MusicDawStudioCrdtBuffer('Client-B');

  const seed = ['B', 'P', 'M', '-', '1', '2', '0'];
  seed.forEach((ch, idx) => {
    const op = repA.localInsert(ch, idx);
    repB.applyRemoteOp(op);
  });
  assert.equal(repA.getText(), 'BPM-120');
  assert.equal(repB.getText(), 'BPM-120');

  // Client A deletes '-' (index 3) and inserts ':' at index 3
  const aDelDash = repA.localDelete(3);
  const aInsColon = repA.localInsert(':', 3);

  // Concurrently, Client B replaces '120' with '128' and inserts ' ' before '-'
  const bInsSpace = repB.localInsert(' ', 3);
  const bDelZero = repB.localDelete(7);
  const bInsEight = repB.localInsert('8', 7);

  repA.applyRemoteOp(bInsSpace);
  repA.applyRemoteOp(bDelZero);
  repA.applyRemoteOp(bInsEight);

  repB.applyRemoteOp(aDelDash);
  repB.applyRemoteOp(aInsColon);

  assert.equal(repA.getText(), repB.getText());
  assert.equal(repA.getText(), 'BPM :128');
});

test('Lamport clocks advance monotonically across local and remote operations', () => {
  const repA = new MusicDawStudioCrdtBuffer('Client-A');
  const repB = new MusicDawStudioCrdtBuffer('Client-B');

  const opA1 = repA.localInsert('S', 0);
  const opA2 = repA.localInsert('Y', 1);
  const opA3 = repA.localInsert('N', 2);
  assert.equal(repA.getLamportClock(), 3);
  assert.equal(opA3.timestamp, 3);

  const opB1 = repB.localInsert('X', 0);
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
});

test('fractional index allocator preserves strict ordering under repeated index-0 splits', () => {
  const repA = new MusicDawStudioCrdtBuffer('Client-A');
  const repB = new MusicDawStudioCrdtBuffer('Client-B');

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
  const repA = new MusicDawStudioCrdtBuffer('Client-A');
  const repB = new MusicDawStudioCrdtBuffer('Client-B');

  const ops1 = applyTextDiffToBuffer(repA, 'BPM 120 | KICK');
  for (const op of ops1) repB.applyRemoteOp(op);
  assert.equal(repB.getText(), 'BPM 120 | KICK');

  const ops2 = applyTextDiffToBuffer(repA, 'BPM 128 | KICK + SNARE');
  const ops3 = applyTextDiffToBuffer(repB, '[LIVE] BPM 120 | KICK');

  for (const op of ops3) repA.applyRemoteOp(op);
  for (const op of ops2) repB.applyRemoteOp(op);

  assert.equal(repA.getText(), repB.getText());
  assert.equal(repA.getText(), '[LIVE] BPM 128 | KICK + SNARE');
});

test('randomized 3-replica fuzz test converges identically under arbitrary delivery permutations', () => {
  const rng = createRng(47562026);
  const replicas = [
    new MusicDawStudioCrdtBuffer('Node-A'),
    new MusicDawStudioCrdtBuffer('Node-B'),
    new MusicDawStudioCrdtBuffer('Node-C'),
  ];
  const allOps = [];
  const alphabet = 'BEATFORGE0123456789#:|- ';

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

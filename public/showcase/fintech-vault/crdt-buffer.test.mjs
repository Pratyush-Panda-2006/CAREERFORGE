import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FintechVaultCrdtBuffer,
  allocatePosition,
  comparePositions,
} from './crdt-buffer.js';

function createDeterministicRng(initialSeed = 4617) {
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
  const buf = new FintechVaultCrdtBuffer('A');

  assert.equal(buf.getText(), '');
  assert.equal(buf.localDelete(0), null);
  assert.equal(buf.localInsert('', 0), null);

  buf.localInsert('V', 0);
  buf.localInsert('L', 99); // clamped to end
  buf.localInsert('T', 99);
  buf.localInsert('A', 1);
  buf.localInsert('U', 2);
  assert.equal(buf.getText(), 'VAULT');
  assert.equal(buf.getClock(), 5);

  const delOp = buf.localDelete(2); // removes 'U'
  assert.equal(delOp.type, 'delete');
  assert.equal(buf.getText(), 'VALT');
  assert.equal(buf.localDelete(-1), null);
  assert.equal(buf.localDelete(10), null);
});

test('concurrent conflicting insertions at identical indices converge identically on both replicas', () => {
  const repA1 = new FintechVaultCrdtBuffer('Client-A');
  const repB1 = new FintechVaultCrdtBuffer('Client-B');
  const repA2 = new FintechVaultCrdtBuffer('Client-A');
  const repB2 = new FintechVaultCrdtBuffer('Client-B');

  // Seed shared base text "AC"
  const seedOps = [repA1.localInsert('A', 0), repA1.localInsert('C', 1)];
  for (const op of seedOps) {
    repB1.applyRemoteOp(op);
    repA2.applyRemoteOp(op);
    repB2.applyRemoteOp(op);
  }

  // Concurrent conflicting insertions at identical index 1 on A and B
  const opsA = [
    repA1.localInsert('1', 1),
    repA1.localInsert('2', 2),
  ];
  const opsB = [
    repB1.localInsert('X', 1),
    repB1.localInsert('Y', 2),
  ];

  // Order 1: A receives B's ops, B receives A's ops
  for (const op of opsB) repA1.applyRemoteOp(op);
  for (const op of opsA) repB1.applyRemoteOp(op);

  // Order 2: Apply in reversed sequence on second pair of replicas
  const allOpsReversed = [...opsB, ...opsA].reverse();
  for (const op of allOpsReversed) {
    repA2.applyRemoteOp(op);
    repB2.applyRemoteOp(op);
  }

  assert.equal(repA1.getText(), repB1.getText());
  assert.equal(repA1.getText(), repA2.getText());
  assert.equal(repA2.getText(), repB2.getText());
  // Fractional positions: '1'=(6250,A), 'X'=(6250,B), '2'=(6875,A), 'Y'=(6875,B)
  assert.equal(repA1.getText(), 'A1X2YC');

  // Verify inserting strictly between two concurrently collided characters still works & converges
  const betweenIdx = repA1.getText().indexOf('X'); // right between '1' and 'X'
  const opBetween = repA1.localInsert('-', betweenIdx);
  repB1.applyRemoteOp(opBetween);
  assert.equal(repA1.getText(), 'A1-X2YC');
  assert.equal(repB1.getText(), 'A1-X2YC');
});

test('out-of-order operation delivery converges across replicas including delete-before-insert', () => {
  const repA = new FintechVaultCrdtBuffer('A');
  const repB = new FintechVaultCrdtBuffer('B');
  const repC = new FintechVaultCrdtBuffer('C');

  const ins1 = repA.localInsert('F', 0);
  const ins2 = repA.localInsert('X', 1);
  const ins3 = repA.localInsert('9', 2);
  const del2 = repA.localDelete(1); // deletes 'X'

  assert.equal(repA.getText(), 'F9');

  // Replica B receives delete BEFORE its corresponding insert, plus reversed inserts
  repB.applyRemoteOp(del2);
  assert.equal(repB.getText(), '');
  repB.applyRemoteOp(ins3);
  repB.applyRemoteOp(ins2);
  repB.applyRemoteOp(ins1);
  assert.equal(repB.getText(), 'F9');

  // Replica C receives duplicate and differently ordered ops (idempotency check)
  repC.applyRemoteOp(ins2);
  repC.applyRemoteOp(ins1);
  repC.applyRemoteOp(del2);
  repC.applyRemoteOp(del2); // duplicate delete
  repC.applyRemoteOp(ins2); // duplicate insert
  repC.applyRemoteOp(ins3);
  assert.equal(repC.getText(), 'F9');
});

test('concurrent delete-insert ordering preserves inserts around deleted characters deterministically', () => {
  const repA = new FintechVaultCrdtBuffer('A');
  const repB = new FintechVaultCrdtBuffer('B');

  const seed = ['T', 'X', '-', '1'];
  seed.forEach((ch, idx) => {
    const op = repA.localInsert(ch, idx);
    repB.applyRemoteOp(op);
  });
  assert.equal(repA.getText(), 'TX-1');
  assert.equal(repB.getText(), 'TX-1');

  // A deletes '-' at index 2 and inserts '_' in its place; B concurrently inserts '0' before '-' and deletes '1'
  const aDel = repA.localDelete(2);
  const aIns = repA.localInsert('_', 2);

  const bIns = repB.localInsert('0', 2);
  const bDel = repB.localDelete(4); // deletes '1'

  repA.applyRemoteOp(bDel);
  repA.applyRemoteOp(bIns);

  repB.applyRemoteOp(aDel);
  repB.applyRemoteOp(aIns);

  assert.equal(repA.getText(), repB.getText());
  // '0' inserted before '-' (midpoint of X..-) gets [8125]; '_' inserted after deleting '-' (midpoint of X..1) gets [8750]
  assert.equal(repA.getText(), 'TX0_');
});

test('Lamport timestamps advance monotonically on local and remote operations', () => {
  const repA = new FintechVaultCrdtBuffer('A');
  const repB = new FintechVaultCrdtBuffer('B');

  const opA1 = repA.localInsert('A', 0);
  const opA2 = repA.localInsert('B', 1);
  const opA3 = repA.localInsert('C', 2);
  assert.equal(repA.getClock(), 3);
  assert.equal(opA3.id.clock, 3);

  const opB1 = repB.localInsert('Z', 0);
  assert.equal(repB.getClock(), 1);
  assert.equal(opB1.id.clock, 1);

  // Applying opA3 (clock 3) on B (clock 1) must jump B's clock to max(1, 3) + 1 = 4
  repB.applyRemoteOp(opA3);
  assert.equal(repB.getClock(), 4);

  // Re-applying same op must not mutate clock
  assert.equal(repB.applyRemoteOp(opA3), false);
  assert.equal(repB.getClock(), 4);

  repB.applyRemoteOp(opA1);
  repB.applyRemoteOp(opA2);
  assert.equal(repB.getClock(), 6);
});

test('fractional index allocator handles dense repeated splits at index 0 without precision collapse', () => {
  const repA = new FintechVaultCrdtBuffer('A');
  const repB = new FintechVaultCrdtBuffer('B');

  // Repeatedly prepend 40 characters at index 0 to exhaust single-segment gaps and force multi-level positions
  const ops = [];
  for (let i = 0; i < 40; i += 1) {
    const ch = String.fromCharCode(65 + (i % 26));
    ops.push(repA.localInsert(ch, 0));
  }

  // Verify every adjacent fractional position is strictly increasing
  const visible = repA.getVisibleNodes();
  for (let i = 1; i < visible.length; i += 1) {
    assert.equal(
      comparePositions(visible[i - 1].pos, visible[i].pos) < 0,
      true,
      `Expected pos[${i - 1}] < pos[${i}]`
    );
  }

  // Test deeper allocation edge cases directly (including leading 0 segments)
  const left = [];
  const right = [{ p: 0, s: 'A' }, { p: 1, s: 'A' }];
  const mid = allocatePosition(left, right, 'B');
  assert.equal(comparePositions(left, mid) < 0, true);
  assert.equal(comparePositions(mid, right) < 0, true);

  // Deliver reversed ops to B and verify exact equivalence
  for (const op of [...ops].reverse()) {
    repB.applyRemoteOp(op);
  }
  assert.equal(repB.getText(), repA.getText());
});

test('randomized 3-replica fuzz test converges identically under arbitrary operation permutations', () => {
  const rng = createDeterministicRng(20260417);
  const replicas = [
    new FintechVaultCrdtBuffer('Site-1'),
    new FintechVaultCrdtBuffer('Site-2'),
    new FintechVaultCrdtBuffer('Site-3'),
  ];
  const allOps = [];
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789$+-';

  for (let step = 0; step < 180; step += 1) {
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

    // Periodically cross-pollinate partial shuffled batches
    if (step % 30 === 29) {
      for (const target of replicas) {
        const shuffledBatch = shuffleWithRng(allOps, rng).slice(0, 25);
        for (const op of shuffledBatch) {
          target.applyRemoteOp(op);
        }
      }
    }
  }

  // Final full sync with distinct random permutations per replica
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

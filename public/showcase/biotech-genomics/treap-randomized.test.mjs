import test from 'node:test';
import assert from 'node:assert/strict';
import { BiotechGenomicsTreap } from './treap-randomized.js';

function createSeededRng(seed = 123456789) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function assertTreapInvariants(treap, root = treap.root) {
  const result = treap.verifyInvariants(root);
  assert.equal(result.valid, true, `Invariant failure: ${result.errors.join('; ')}`);
  return result;
}

test('maintains BST, Max-Heap, and subtree-size invariants across inserts, updates, and deletions', () => {
  const treap = new BiotechGenomicsTreap();
  treap.insert(520, 90, 'TP53');
  treap.insert(140, 40, 'HBB');
  treap.insert(820, 85, 'KRAS');
  treap.insert(275, 70, 'CFTR');
  treap.insert(410, 60, 'BRCA1');
  treap.insert(685, 50, 'EGFR');

  assert.equal(treap.size, 6);
  assert.equal(treap.root.key, 520);
  assertTreapInvariants(treap);

  // Duplicate key updates priority while preserving existing label and unique size.
  const upd = treap.insert(275, 99);
  assert.equal(upd.updated, true);
  assert.equal(upd.label, 'CFTR');
  assert.equal(treap.size, 6);
  assert.equal(treap.root.key, 275);
  assertTreapInvariants(treap);

  // Erase root, interior node, leaf, and absent key.
  assert.equal(treap.erase(275), true);
  assert.equal(treap.size, 5);
  assertTreapInvariants(treap);

  assert.equal(treap.erase(9999), false);
  assert.equal(treap.size, 5);
  assertTreapInvariants(treap);

  for (const key of [685, 520, 140, 820, 410]) {
    assert.equal(treap.erase(key), true);
    assertTreapInvariants(treap);
  }
  assert.equal(treap.size, 0);
  assert.equal(treap.root, null);
});

test('supports Min-Heap mode and runtime heap mode switching', () => {
  const treap = new BiotechGenomicsTreap({ heapMode: 'min' });
  const samples = [
    [40, 50],
    [10, 12],
    [70, 30],
    [25, 4],
    [55, 19],
  ];
  for (const [k, p] of samples) treap.insert(k, p);

  assert.equal(treap.root.key, 25);
  assertTreapInvariants(treap);

  treap.setHeapMode('max');
  assert.equal(treap.root.key, 40);
  assert.equal(treap.size, 5);
  assertTreapInvariants(treap);
  assert.deepEqual(treap.inOrder().map((n) => n.key), [10, 25, 40, 55, 70]);
});

test('avoids floating-point epsilon hazards for tightly spaced and huge keys', () => {
  const treap = new BiotechGenomicsTreap({ rng: createSeededRng(42) });
  const keys = [1.0, 1.0 + 1e-12, 1.0 - 1e-12, -1e12, 0, 1e16, 1e16 + 4];
  for (const k of keys) treap.insert(k);

  assert.equal(treap.size, keys.length);
  assertTreapInvariants(treap);

  assert.equal(treap.erase(1.0), true);
  assert.equal(treap.find(1.0), null);
  assert.ok(treap.find(1.0 + 1e-12));
  assert.ok(treap.find(1.0 - 1e-12));
  assert.equal(treap.size, keys.length - 1);
  assertTreapInvariants(treap);
});

test('split and merge preserve roundtrip parity across all boundary positions', () => {
  const baseKeys = [5, 15, 25, 35, 45, 55];
  const thresholds = [-10, 5, 20, 25, 55, 100];

  for (const t of thresholds) {
    const treap = new BiotechGenomicsTreap({ rng: createSeededRng(777) });
    baseKeys.forEach((k, i) => treap.insert(k, (i * 17 + 11) % 97, `L${i}`));
    const before = treap.inOrder();

    const preview = treap.inspectSplit(t);
    const [left, right] = treap.split(t);

    const leftCheck = assertTreapInvariants(treap, left);
    const rightCheck = assertTreapInvariants(treap, right);

    const leftKeys = treap.inOrder(left).map((n) => n.key);
    const rightKeys = treap.inOrder(right).map((n) => n.key);

    assert.ok(leftKeys.every((k) => k <= t));
    assert.ok(rightKeys.every((k) => k > t));
    assert.equal(leftCheck.nodeCount, preview.leftCount);
    assert.equal(rightCheck.nodeCount, preview.rightCount);
    assert.equal(leftKeys.length + rightKeys.length, before.length);

    treap.root = treap.merge(left, right);
    assertTreapInvariants(treap);
    assert.deepEqual(treap.inOrder(), before);
  }
});

test('kthElement and rankOf satisfy exact order statistics including edge bounds', () => {
  const treap = new BiotechGenomicsTreap({ rng: createSeededRng(99) });
  assert.equal(treap.kthElement(1), null);

  const inserted = [90, 20, 70, 40, 10, 60, 30, 80, 50];
  for (const k of inserted) treap.insert(k);

  const sorted = [...inserted].sort((a, b) => a - b);
  for (let i = 0; i < sorted.length; i += 1) {
    assert.equal(treap.kthElement(i + 1), sorted[i]);
    assert.equal(treap.rankOf(sorted[i]), i + 1);
  }

  assert.equal(treap.kthElement(0), null);
  assert.equal(treap.kthElement(-3), null);
  assert.equal(treap.kthElement(sorted.length + 1), null);
  assert.equal(treap.kthElement(2.5), null);
  assert.equal(treap.kthElement(Number.NaN), null);
  assert.equal(treap.rankOf(999), null);

  treap.erase(40);
  treap.erase(10);
  assert.equal(treap.kthElement(1), 20);
  assert.equal(treap.kthElement(2), 30);
  assert.equal(treap.kthElement(3), 50);
  assert.equal(treap.rankOf(50), 3);
  assertTreapInvariants(treap);
});

test('handles randomized fuzz workload matching reference sorted map and logarithmic height', () => {
  const rng = createSeededRng(202604);
  const treap = new BiotechGenomicsTreap({ rng });
  const ref = new Map();

  for (let step = 0; step < 400; step += 1) {
    const key = Math.floor(rng() * 120);
    const op = rng();

    if (op < 0.6) {
      const priority = rng();
      treap.insert(key, priority);
      ref.set(key, priority);
    } else if (op < 0.85) {
      const removed = treap.erase(key);
      assert.equal(removed, ref.delete(key));
    } else {
      const [l, r] = treap.split(key);
      assertTreapInvariants(treap, l);
      assertTreapInvariants(treap, r);
      treap.root = treap.merge(l, r);
    }

    assertTreapInvariants(treap);
    const expectedKeys = [...ref.keys()].sort((a, b) => a - b);
    assert.deepEqual(treap.inOrder().map((n) => n.key), expectedKeys);
    if (expectedKeys.length > 0) {
      const rank = Math.floor(rng() * expectedKeys.length) + 1;
      assert.equal(treap.kthElement(rank), expectedKeys[rank - 1]);
    }
  }

  // Verify balanced expected height on 500 distinct insertions.
  const bulk = new BiotechGenomicsTreap({ rng: createSeededRng(314159) });
  for (let i = 0; i < 500; i += 1) bulk.insert(i);
  const stats = assertTreapInvariants(bulk);
  assert.equal(stats.nodeCount, 500);
  assert.ok(stats.height <= 30, `Expected logarithmic height for n=500, got ${stats.height}`);
});

test('validates inputs strictly', () => {
  assert.throws(() => new BiotechGenomicsTreap({ heapMode: 'median' }), RangeError);
  assert.throws(() => new BiotechGenomicsTreap({ rng: 'bad' }), TypeError);

  const treap = new BiotechGenomicsTreap();
  assert.throws(() => treap.insert(Number.NaN, 1), TypeError);
  assert.throws(() => treap.insert(10, Number.POSITIVE_INFINITY), TypeError);
  assert.throws(() => treap.insert('10', 1), TypeError);
  assert.throws(() => treap.erase(Number.NaN), TypeError);
  assert.throws(() => treap.split(Number.NEGATIVE_INFINITY), TypeError);
  assert.throws(() => treap.setHeapMode('avg'), RangeError);
});

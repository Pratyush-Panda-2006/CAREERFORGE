import test from 'node:test';
import assert from 'node:assert/strict';
import { SmartIotNexusTreap } from './treap-randomized.js';

function checkInvariants(node, heapType = 'max', minKey = -Infinity, maxKey = Infinity) {
  if (!node) return 0;
  assert.ok(node.key > minKey, `BST lower bound violated: ${node.key} <= ${minKey}`);
  assert.ok(node.key < maxKey, `BST upper bound violated: ${node.key} >= ${maxKey}`);

  if (node.left) {
    assert.ok(node.left.key < node.key);
    if (heapType === 'min') {
      assert.ok(node.left.priority >= node.priority);
    } else {
      assert.ok(node.left.priority <= node.priority);
    }
  }
  if (node.right) {
    assert.ok(node.right.key > node.key);
    if (heapType === 'min') {
      assert.ok(node.right.priority >= node.priority);
    } else {
      assert.ok(node.right.priority <= node.priority);
    }
  }

  const leftSz = checkInvariants(node.left, heapType, minKey, node.key);
  const rightSz = checkInvariants(node.right, heapType, node.key, maxKey);
  assert.equal(node.size, 1 + leftSz + rightSz, `Subtree size mismatch at key ${node.key}`);
  return node.size;
}

// Deterministic PRNG (Mulberry32) so stress tests are reproducible.
function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('SmartIotNexusTreap maintains max-heap + BST + size invariants across insert, update, and erase', () => {
  const t = new SmartIotNexusTreap();
  t.insert(30, 0.4);
  t.insert(10, 0.9);
  t.insert(50, 0.7);
  t.insert(20, 0.2);
  t.insert(40, 0.85);
  checkInvariants(t.root, 'max');
  assert.equal(t.size, 5);
  assert.equal(t.root.key, 10);
  assert.equal(t.validateInvariants().valid, true);

  // Duplicate key updates priority cleanly without creating duplicate nodes
  t.insert(20, 0.99);
  checkInvariants(t.root, 'max');
  assert.equal(t.size, 5);
  assert.equal(t.root.key, 20);
  assert.equal(t.find(20).priority, 0.99);

  // Erase root, interior node, missing key, then drain completely
  assert.equal(t.erase(20), true);
  checkInvariants(t.root, 'max');
  assert.equal(t.erase(999), false);
  assert.equal(t.size, 4);
  assert.equal(t.kthElement(2), 30);

  for (const k of [10, 30, 40, 50]) {
    assert.equal(t.erase(k), true);
    checkInvariants(t.root, 'max');
  }
  assert.equal(t.size, 0);
  assert.equal(t.root, null);
  assert.equal(t.height(), 0);
});

test('SmartIotNexusTreap supports min-heap mode and live heap mode switching', () => {
  const t = new SmartIotNexusTreap({ heapType: 'min' });
  t.insert(30, 0.4);
  t.insert(10, 0.9);
  t.insert(50, 0.1);
  t.insert(20, 0.2);
  checkInvariants(t.root, 'min');
  assert.equal(t.root.key, 50);
  assert.deepEqual(t.inOrder().map((n) => n.key), [10, 20, 30, 50]);

  t.setHeapType('max');
  checkInvariants(t.root, 'max');
  assert.equal(t.root.key, 10);
  assert.deepEqual(t.inOrder().map((n) => n.key), [10, 20, 30, 50]);
});

test('SmartIotNexusTreap handles split-merge roundtrip parity across all boundaries', () => {
  const initial = [
    [5, 0.31],
    [15, 0.88],
    [25, 0.54],
    [35, 0.72],
    [45, 0.19],
  ];
  const t = new SmartIotNexusTreap();
  for (const [k, p] of initial) t.insert(k, p);
  const expectedSnapshot = t.inOrder();

  for (const threshold of [-10, 5, 20, 25, 45, 100]) {
    const [left, right] = t.split(threshold);
    checkInvariants(left, 'max');
    checkInvariants(right, 'max');

    const leftKeys = t.inOrder(left).map((n) => n.key);
    const rightKeys = t.inOrder(right).map((n) => n.key);
    assert.ok(leftKeys.every((k) => k <= threshold));
    assert.ok(rightKeys.every((k) => k > threshold));
    assert.deepEqual([...leftKeys, ...rightKeys], [5, 15, 25, 35, 45]);

    t.root = t.merge(left, right);
    checkInvariants(t.root, 'max');
    assert.deepEqual(t.inOrder(), expectedSnapshot);
  }

  const empty = new SmartIotNexusTreap();
  assert.deepEqual(empty.split(10), [null, null]);
  assert.equal(empty.merge(null, null), null);
});

test('SmartIotNexusTreap avoids epsilon collision bugs on large and tiny-gap duplicate keys', () => {
  const t = new SmartIotNexusTreap();
  const base = 1e15;
  t.insert(base, 0.4);
  t.insert(base + 1, 0.8);
  t.insert(base, 0.9);
  assert.equal(t.size, 2);
  assert.equal(t.find(base).priority, 0.9);
  assert.equal(t.contains(base + 1), true);
  checkInvariants(t.root, 'max');

  assert.equal(t.erase(base), true);
  assert.equal(t.size, 1);
  assert.equal(t.kthElement(1), base + 1);

  const fine = new SmartIotNexusTreap();
  fine.insert(1, 0.5);
  fine.insert(1 + 1e-12, 0.7);
  fine.insert(1 - 1e-12, 0.3);
  assert.equal(fine.size, 3);
  checkInvariants(fine.root, 'max');
  assert.equal(fine.erase(1), true);
  assert.equal(fine.size, 2);
  assert.deepEqual(fine.inOrder().map((n) => n.key), [1 - 1e-12, 1 + 1e-12]);
});

test('SmartIotNexusTreap resolves k-th order statistics and rejects invalid inputs', () => {
  const t = new SmartIotNexusTreap();
  assert.equal(t.kthElement(1), null);

  for (const k of [40, 10, 60, 20, 50, 30]) {
    t.insert(k, k / 100);
  }
  assert.deepEqual(
    [1, 2, 3, 4, 5, 6].map((k) => t.kthElement(k)),
    [10, 20, 30, 40, 50, 60]
  );
  assert.equal(t.kthElement(0), null);
  assert.equal(t.kthElement(-2), null);
  assert.equal(t.kthElement(7), null);
  assert.equal(t.kthElement(1.5), null);
  assert.equal(t.kthElement(Number.NaN), null);

  assert.throws(() => t.insert(Number.NaN, 0.5), TypeError);
  assert.throws(() => t.insert(10, Number.POSITIVE_INFINITY), TypeError);
  assert.throws(() => t.split(Number.NaN), TypeError);
  assert.equal(t.erase(Number.NaN), false);
});

test('SmartIotNexusTreap matches sorted reference model over 500 randomized ops', () => {
  const rng = makeRng(0x51a72026);
  const t = new SmartIotNexusTreap();
  const ref = new Map(); // key -> priority

  for (let step = 0; step < 500; step += 1) {
    const roll = rng();
    const key = Math.floor(rng() * 120) - 20;

    if (roll < 0.52) {
      const priority = rng();
      t.insert(key, priority);
      ref.set(key, priority);
    } else if (roll < 0.78) {
      assert.equal(t.erase(key), ref.delete(key));
    } else if (roll < 0.9) {
      const [l, r] = t.split(key);
      checkInvariants(l, 'max');
      checkInvariants(r, 'max');
      t.root = t.merge(l, r);
    } else {
      const sorted = [...ref.keys()].sort((a, b) => a - b);
      const k = Math.floor(rng() * (sorted.length + 2));
      const expected = k >= 1 && k <= sorted.length ? sorted[k - 1] : null;
      assert.equal(t.kthElement(k), expected);
    }

    if (step % 25 === 0) {
      const check = t.validateInvariants();
      assert.equal(check.valid, true, check.reason ?? 'invariant failed');
      assert.equal(check.count, ref.size);
    }
  }

  const finalSorted = [...ref.entries()].sort((a, b) => a[0] - b[0]);
  assert.deepEqual(
    t.inOrder().map((n) => [n.key, n.priority]),
    finalSorted
  );
  checkInvariants(t.root, 'max');

  const layout = t.getTreeLayout();
  assert.equal(layout.nodes.length, ref.size);
  assert.equal(layout.edges.length, Math.max(0, ref.size - 1));
  for (let i = 1; i < layout.nodes.length; i += 1) {
    assert.ok(layout.nodes[i].x > layout.nodes[i - 1].x, 'Layout x coordinates must be strictly ordered');
  }

  const single = new SmartIotNexusTreap();
  single.insert(42, 0.5);
  const singleLayout = single.getTreeLayout();
  assert.equal(singleLayout.nodes[0].x, singleLayout.width / 2);
});

test('SmartIotNexusTreap maintains logarithmic height with 512 randomized keys', () => {
  const rng = makeRng(0xcafe107);
  const t = new SmartIotNexusTreap();
  for (let i = 0; i < 512; i += 1) {
    t.insert(i, rng());
  }
  assert.equal(t.size, 512);
  checkInvariants(t.root, 'max');
  assert.ok(t.height() < 32, `Expected balanced treap height < 32, got ${t.height()}`);
});

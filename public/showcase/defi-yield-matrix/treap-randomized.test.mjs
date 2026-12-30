import test from 'node:test';
import assert from 'node:assert/strict';
import { DefiYieldMatrixTreap } from './treap-randomized.js';

function createSeededRng(seed = 42) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function assertTreapInvariants(treap, root = treap.root, mode = treap.mode) {
  const report = treap.validateInvariants(root);
  assert.equal(
    report.valid,
    true,
    `Expected valid ${mode}-heap treap invariants, got: ${report.errors.join('; ')}`
  );

  const check = (node, minKey, maxKey) => {
    if (!node) return 0;
    assert.ok(node.key > minKey && node.key < maxKey, `BST violation at ${node.key}`);
    if (node.left) {
      if (mode === 'max') {
        assert.ok(node.left.priority <= node.priority, 'Max-heap violation on left child');
      } else {
        assert.ok(node.left.priority >= node.priority, 'Min-heap violation on left child');
      }
    }
    if (node.right) {
      if (mode === 'max') {
        assert.ok(node.right.priority <= node.priority, 'Max-heap violation on right child');
      } else {
        assert.ok(node.right.priority >= node.priority, 'Min-heap violation on right child');
      }
    }
    const sz = 1 + check(node.left, minKey, node.key) + check(node.right, node.key, maxKey);
    assert.equal(node.size, sz, `Subtree size mismatch at ${node.key}`);
    return sz;
  };

  check(root, -Infinity, Infinity);
}

test('DefiYieldMatrixTreap - max-heap BST, priority, size invariants, and k-th queries', () => {
  const t = new DefiYieldMatrixTreap();
  t.insert(30, 0.4);
  t.insert(10, 0.9);
  t.insert(50, 0.7);
  t.insert(20, 0.2);

  assertTreapInvariants(t);
  assert.equal(t.root.key, 10);
  assert.equal(t.size, 4);
  assert.equal(t.kthElement(1), 10);
  assert.equal(t.kthElement(2), 20);
  assert.equal(t.kthElement(3), 30);
  assert.equal(t.kthElement(4), 50);

  assert.equal(t.erase(20), true);
  assert.equal(t.size, 3);
  assertTreapInvariants(t);
  assert.equal(t.kthElement(2), 30);

  assert.equal(t.erase(999), false);
  assert.equal(t.erase(10), true);
  assertTreapInvariants(t);
  assert.deepEqual(t.inOrder().map((n) => n.key), [30, 50]);
});

test('DefiYieldMatrixTreap - min-heap mode and setMode re-heapification', () => {
  const t = new DefiYieldMatrixTreap({ mode: 'min' });
  t.insert(40, 0.8);
  t.insert(10, 0.1);
  t.insert(30, 0.5);
  t.insert(20, 0.3);

  assertTreapInvariants(t, t.root, 'min');
  assert.equal(t.root.key, 10);
  assert.deepEqual(t.inOrder().map((n) => n.key), [10, 20, 30, 40]);

  t.setMode('max');
  assertTreapInvariants(t, t.root, 'max');
  assert.equal(t.root.key, 40);
  assert.deepEqual(t.inOrder().map((n) => n.key), [10, 20, 30, 40]);

  t.setMode('min');
  assertTreapInvariants(t, t.root, 'min');
  assert.equal(t.root.key, 10);
});

test('DefiYieldMatrixTreap - split and merge roundtrip parity across boundary thresholds', () => {
  const initial = [
    { key: 5, priority: 0.31 },
    { key: 15, priority: 0.87 },
    { key: 25, priority: 0.54 },
    { key: 35, priority: 0.92 },
    { key: 45, priority: 0.18 }
  ];
  const thresholds = [-Infinity, 0, 5, 20, 25, 45, 100, Infinity];

  for (const threshold of thresholds) {
    const t = new DefiYieldMatrixTreap();
    for (const item of initial) t.insert(item.key, item.priority);

    const [left, right] = t.split(threshold);
    assert.equal(t.root, null);
    assertTreapInvariants(t, left);
    assertTreapInvariants(t, right);

    const leftKeys = t.inOrder(left).map((n) => n.key);
    const rightKeys = t.inOrder(right).map((n) => n.key);
    assert.ok(leftKeys.every((k) => k <= threshold));
    assert.ok(rightKeys.every((k) => k > threshold));
    assert.deepEqual([...leftKeys, ...rightKeys], [5, 15, 25, 35, 45]);

    t.root = t.merge(left, right);
    assertTreapInvariants(t);
    assert.deepEqual(
      t.inOrder().map((n) => ({ key: n.key, priority: n.priority })),
      initial
    );
  }
});

test('DefiYieldMatrixTreap - explicit node split leaves this.root untouched', () => {
  const t = new DefiYieldMatrixTreap();
  t.insert(10, 0.5);
  t.insert(20, 0.9);
  t.insert(30, 0.4);
  t.insert(40, 0.7);

  const [subL, subR] = t.split(35, t.root.right);
  assert.deepEqual(t.inOrder(subL).map((n) => n.key), [30]);
  assert.deepEqual(t.inOrder(subR).map((n) => n.key), [40]);
  assert.equal(t.root.key, 20);
  t.root.right = t.merge(subL, subR);
  assertTreapInvariants(t);
  assert.deepEqual(t.inOrder().map((n) => n.key), [10, 20, 30, 40]);
});

test('DefiYieldMatrixTreap - duplicate replacement and high-precision keys without epsilon collision', () => {
  const t = new DefiYieldMatrixTreap();
  t.insert(10, 0.2);
  t.insert(10, 0.95);
  assert.equal(t.size, 1);
  assert.equal(t.find(10).priority, 0.95);

  const tinyA = 1.000000000001;
  const tinyB = 1.000000000002;
  t.insert(tinyA, 0.4);
  t.insert(tinyB, 0.6);
  assert.equal(t.size, 3);
  assert.equal(t.kthElement(1), tinyA);
  assert.equal(t.kthElement(2), tinyB);
  t.erase(tinyA);
  assert.equal(t.contains(tinyA), false);
  assert.equal(t.contains(tinyB), true);

  const bigA = 1e16;
  const bigB = 1e16 + 2;
  t.insert(bigA, 0.3);
  t.insert(bigB, 0.7);
  assert.equal(t.contains(bigA), true);
  assert.equal(t.contains(bigB), true);
  t.erase(bigA);
  assert.equal(t.contains(bigA), false);
  assert.equal(t.contains(bigB), true);
  assertTreapInvariants(t);
});

test('DefiYieldMatrixTreap - kthElement bounds, rank, kthTrace, and empty treap', () => {
  const t = new DefiYieldMatrixTreap();
  assert.equal(t.kthElement(1), null);
  assert.equal(t.kthTrace(1), null);
  assert.equal(t.rank(10), 0);
  assert.equal(t.height, 0);

  for (const [k, p] of [[10, 0.2], [20, 0.8], [30, 0.5], [40, 0.3], [50, 0.9]]) {
    t.insert(k, p);
  }
  assert.equal(t.kthElement(0), null);
  assert.equal(t.kthElement(-2), null);
  assert.equal(t.kthElement(6), null);
  assert.equal(t.kthElement(2.5), null);
  assert.equal(t.kthElement(Number.NaN), null);
  assert.equal(t.rank(5), 0);
  assert.equal(t.rank(25), 2);
  assert.equal(t.rank(50), 5);

  const trace = t.kthTrace(3);
  assert.equal(trace.key, 30);
  assert.equal(trace.pathKeys.at(-1), 30);
  assert.equal(trace.pathKeys[0], t.root.key);
});

test('DefiYieldMatrixTreap - previewSplit is non-mutating and identifies cut edges', () => {
  const t = new DefiYieldMatrixTreap();
  for (const [k, p] of [[10, 0.3], [20, 0.9], [30, 0.5], [40, 0.7], [50, 0.2]]) {
    t.insert(k, p);
  }
  const before = t.inOrder();
  const preview = t.previewSplit(25);
  assert.deepEqual(preview.leftKeys, [10, 20]);
  assert.deepEqual(preview.rightKeys, [30, 40, 50]);
  assert.equal(preview.leftCount, 2);
  assert.equal(preview.rightCount, 3);
  assert.ok(preview.cutEdges.length >= 1);
  assert.deepEqual(t.inOrder(), before);
  assertTreapInvariants(t);
});

test('DefiYieldMatrixTreap - randomized stress test preserves invariants, parity, and balanced height', () => {
  const rng = createSeededRng(8007);
  const t = new DefiYieldMatrixTreap({ mode: 'max', rng });
  const oracle = new Map();

  for (let i = 0; i < 200; i++) {
    const key = Math.floor(rng() * 150) - 25;
    const priority = rng();
    t.insert(key, priority);
    oracle.set(key, priority);
    if (i % 20 === 0) assertTreapInvariants(t);
  }

  assertTreapInvariants(t);
  assert.equal(t.size, oracle.size);
  assert.ok(t.height <= Math.ceil(4 * Math.log2(t.size + 1)), `Height ${t.height} unexpectedly skewed for n=${t.size}`);

  const sortedKeys = Array.from(oracle.keys()).sort((a, b) => a - b);
  assert.deepEqual(t.inOrder().map((n) => n.key), sortedKeys);
  for (let k = 1; k <= sortedKeys.length; k++) {
    assert.equal(t.kthElement(k), sortedKeys[k - 1]);
  }

  // Split and merge roundtrip parity on randomized tree
  const splitKey = sortedKeys[Math.floor(sortedKeys.length / 2)];
  const [left, right] = t.split(splitKey);
  assertTreapInvariants(t, left);
  assertTreapInvariants(t, right);
  t.root = t.merge(left, right);
  assertTreapInvariants(t);
  assert.deepEqual(t.inOrder().map((n) => n.key), sortedKeys);

  // Erase half of keys randomly
  for (let i = 0; i < sortedKeys.length; i += 2) {
    assert.equal(t.erase(sortedKeys[i]), true);
    oracle.delete(sortedKeys[i]);
  }
  assertTreapInvariants(t);
  const remaining = Array.from(oracle.keys()).sort((a, b) => a - b);
  assert.deepEqual(t.inOrder().map((n) => n.key), remaining);
});

test('DefiYieldMatrixTreap - validation errors and validateInvariants corruption detection', () => {
  assert.throws(() => new DefiYieldMatrixTreap({ mode: 'invalid' }), RangeError);
  assert.throws(() => new DefiYieldMatrixTreap({ rng: 123 }), TypeError);

  const t = new DefiYieldMatrixTreap();
  assert.throws(() => t.insert(Number.NaN, 0.5), TypeError);
  assert.throws(() => t.insert(Number.POSITIVE_INFINITY, 0.5), TypeError);
  assert.throws(() => t.insert(10, Number.NaN), TypeError);
  assert.throws(() => t.setMode('median'), RangeError);

  t.insert(20, 0.8);
  t.insert(10, 0.4);
  t.root.left.size = 99;
  const badSize = t.validateInvariants();
  assert.equal(badSize.valid, false);
  assert.equal(badSize.sizeOk, false);
  t.root.left.size = 1;

  t.root.left.priority = 0.99;
  const badHeap = t.validateInvariants();
  assert.equal(badHeap.valid, false);
  assert.equal(badHeap.heapOk, false);
  t.root.left.priority = 0.4;

  t.root.left.key = 30;
  const badBst = t.validateInvariants();
  assert.equal(badBst.valid, false);
  assert.equal(badBst.bstOk, false);
});

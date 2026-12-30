import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RoboticsAutomataTreap,
  TreapNode,
  computeTreapLayout,
} from './treap-randomized.js';

function createSeededRng(seed = 1337) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

test('RoboticsAutomataTreap - maintains BST, max-heap, and subtree size invariants on insert', () => {
  const treap = new RoboticsAutomataTreap({ heapType: 'max', rng: createSeededRng(42) });
  const pairs = [
    [40, 20],
    [20, 80],
    [60, 50],
    [10, 15],
    [30, 95],
    [50, 65],
    [70, 40],
  ];

  for (const [k, p] of pairs) {
    treap.insert(k, p);
    const audit = treap.verifyInvariants();
    assert.equal(audit.valid, true, audit.errors.join('; '));
  }

  assert.equal(treap.size, pairs.length);
  assert.equal(treap.root.key, 30);
  assert.equal(treap.root.priority, 95);
  assert.deepEqual(treap.keys(), [10, 20, 30, 40, 50, 60, 70]);
});

test('RoboticsAutomataTreap - maintains min-heap invariant and rebuilds on setHeapType', () => {
  const treap = new RoboticsAutomataTreap({ heapType: 'min' });
  treap.insert(15, 50);
  treap.insert(25, 10);
  treap.insert(5, 90);
  treap.insert(35, 30);

  assert.equal(treap.verifyInvariants().valid, true);
  assert.equal(treap.root.key, 25);
  assert.equal(treap.root.priority, 10);

  treap.setHeapType('max');
  assert.equal(treap.verifyInvariants().valid, true);
  assert.equal(treap.root.key, 5);
  assert.equal(treap.root.priority, 90);
  assert.deepEqual(treap.keys(), [5, 15, 25, 35]);
});

test('RoboticsAutomataTreap - duplicate key insertion updates priority without breaking strict BST', () => {
  const treap = new RoboticsAutomataTreap();
  treap.insert(10, 20, 'old-label');
  treap.insert(20, 40, 'mid');
  treap.insert(30, 30, 'high');

  treap.insert(10, 99);
  assert.equal(treap.size, 3);
  assert.equal(treap.root.key, 10);
  assert.equal(treap.root.priority, 99);
  assert.equal(treap.find(10).value, 'old-label');
  assert.equal(treap.verifyInvariants().valid, true);
});

test('RoboticsAutomataTreap - erase removes keys and preserves all invariants', () => {
  const treap = new RoboticsAutomataTreap({ rng: createSeededRng(7) });
  const keys = [50, 20, 80, 10, 30, 70, 90, 25, 35];
  keys.forEach((k, idx) => treap.insert(k, (idx + 1) * 11));

  assert.equal(treap.erase(999), false);
  assert.equal(treap.size, keys.length);

  for (const k of [30, 50, 10, 90, 25]) {
    assert.equal(treap.erase(k), true);
    assert.equal(treap.has(k), false);
    const audit = treap.verifyInvariants();
    assert.equal(audit.valid, true, audit.errors.join('; '));
  }

  assert.deepEqual(treap.keys(), [20, 35, 70, 80]);
  assert.equal(treap.size, 4);
  assert.equal(treap.erase(30), false);
});

test('RoboticsAutomataTreap - split & merge roundtrip preserves exact keys, priorities, and invariants', () => {
  const treap = new RoboticsAutomataTreap({ rng: createSeededRng(2026) });
  const entries = [
    [12, 48200],
    [24, 83400],
    [38, 31500],
    [45, 96100],
    [52, 64900],
    [67, 77800],
    [74, 29400],
    [83, 54700],
    [91, 18600],
  ];
  entries.forEach(([k, p]) => treap.insert(k, p));

  const snapshotBefore = treap.toArray().map(({ key, priority, size }) => ({ key, priority, size }));

  for (const threshold of [-5, 12, 38, 50, 67, 91, 150]) {
    const { left, right } = treap.split(threshold);
    assert.equal(treap.verifyInvariants(left).valid, true);
    assert.equal(treap.verifyInvariants(right).valid, true);

    const leftKeys = treap.keys(left);
    const rightKeys = treap.keys(right);
    assert.ok(leftKeys.every((k) => k <= threshold));
    assert.ok(rightKeys.every((k) => k > threshold));
    assert.equal(TreapNode.sizeOf(left) + TreapNode.sizeOf(right), entries.length);

    // Original tree must remain uncorrupted by persistent-spine split
    assert.equal(treap.verifyInvariants().valid, true);
    assert.equal(treap.size, entries.length);

    const mergedRoot = treap.merge(left, right);
    assert.equal(treap.root, mergedRoot);
    assert.equal(treap.verifyInvariants().valid, true);
    assert.deepEqual(
      treap.toArray().map(({ key, priority, size }) => ({ key, priority, size })),
      snapshotBefore
    );
  }
});

test('RoboticsAutomataTreap - merge rejects overlapping or unordered partitions', () => {
  const leftTreap = new RoboticsAutomataTreap();
  leftTreap.insert(10, 50);
  leftTreap.insert(20, 40);

  const rightTreap = new RoboticsAutomataTreap();
  rightTreap.insert(20, 30);
  rightTreap.insert(30, 60);

  assert.throws(() => leftTreap.merge(leftTreap.root, rightTreap.root), RangeError);
  assert.throws(() => leftTreap.merge(rightTreap.root, leftTreap.root), RangeError);
});

test('RoboticsAutomataTreap - kthElement returns exact 1-indexed order statistics and null out-of-range', () => {
  const treap = new RoboticsAutomataTreap({ rng: createSeededRng(99) });
  assert.equal(treap.kthElement(1), null);

  const input = [42, 7, 19, 88, 3, 55, 19, 64, 12];
  const uniqueSorted = Array.from(new Set(input)).sort((a, b) => a - b);
  input.forEach((k) => treap.insert(k));

  assert.equal(treap.kthElement(0), null);
  assert.equal(treap.kthElement(-1), null);
  assert.equal(treap.kthElement(1.5), null);
  assert.equal(treap.kthElement(uniqueSorted.length + 1), null);

  for (let rank = 1; rank <= uniqueSorted.length; rank += 1) {
    assert.equal(treap.kthElement(rank), uniqueSorted[rank - 1]);
  }
});

test('RoboticsAutomataTreap - handles floating-point keys, negative keys, and invalid inputs', () => {
  const treap = new RoboticsAutomataTreap();
  treap.insert(-0, 10);
  treap.insert(-3.5, 25);
  treap.insert(1.25, 60);
  treap.insert(1.2501, 45);

  assert.ok(Object.is(treap.find(0).key, 0));
  assert.deepEqual(treap.keys(), [-3.5, 0, 1.25, 1.2501]);
  assert.equal(treap.kthElement(3), 1.25);

  const { left, right } = treap.split(1.25);
  assert.deepEqual(treap.keys(left), [-3.5, 0, 1.25]);
  assert.deepEqual(treap.keys(right), [1.2501]);
  treap.merge(left, right);
  assert.equal(treap.verifyInvariants().valid, true);

  assert.throws(() => treap.insert(Number.NaN, 1), TypeError);
  assert.throws(() => treap.insert(5, Infinity), TypeError);
  assert.throws(() => new RoboticsAutomataTreap({ heapType: 'invalid' }), RangeError);
  assert.throws(() => new RoboticsAutomataTreap({ rng: 'not-a-fn' }), TypeError);
});

test('RoboticsAutomataTreap - stress test across 200 randomized insert/erase/split/merge cycles (max & min heap)', () => {
  for (const heapType of ['max', 'min']) {
    const rng = createSeededRng(heapType === 'max' ? 314159 : 271828);
    const treap = new RoboticsAutomataTreap({ heapType, rng });
    const oracle = new Set();

    for (let step = 0; step < 200; step += 1) {
      const key = Math.floor(rng() * 120) - 60;
      if (rng() < 0.65) {
        treap.insert(key);
        oracle.add(key);
      } else {
        const removed = treap.erase(key);
        assert.equal(removed, oracle.delete(key));
      }

      if (step % 20 === 0) {
        const pivot = Math.floor(rng() * 120) - 60;
        const { left, right } = treap.split(pivot);
        assert.equal(treap.verifyInvariants(left).valid, true);
        assert.equal(treap.verifyInvariants(right).valid, true);
        treap.merge(left, right);
      }

      const expected = Array.from(oracle).sort((a, b) => a - b);
      assert.equal(treap.size, expected.length);
      assert.deepEqual(treap.keys(), expected);
      if (expected.length > 0) {
        const k = 1 + Math.floor(rng() * expected.length);
        assert.equal(treap.kthElement(k), expected[k - 1]);
      }
      const audit = treap.verifyInvariants();
      assert.equal(audit.valid, true, audit.errors.join('; '));
    }
  }
});

test('RoboticsAutomataTreap - merge accepts RoboticsAutomataTreap instances and null', () => {
  const left = new RoboticsAutomataTreap();
  left.insert(1, 50);
  left.insert(5, 30);

  const right = new RoboticsAutomataTreap();
  right.insert(10, 70);
  right.insert(20, 20);

  const target = new RoboticsAutomataTreap();
  target.merge(left, right);
  assert.deepEqual(target.keys(), [1, 5, 10, 20]);
  assert.equal(target.verifyInvariants().valid, true);

  target.merge(null, null);
  assert.equal(target.size, 0);
});

test('computeTreapLayout - produces unique non-overlapping coordinates for nodes and edges', () => {
  assert.equal(computeTreapLayout(null).nodes.length, 0);

  const treap = new RoboticsAutomataTreap({ rng: createSeededRng(55) });
  [50, 20, 70, 10, 30, 60, 80].forEach((k) => treap.insert(k));

  const layout = computeTreapLayout(treap.root);
  assert.equal(layout.nodes.length, 7);
  assert.equal(layout.edges.length, 6);

  const xs = layout.nodes.map((n) => n.x);
  assert.equal(new Set(xs).size, 7);
  assert.ok(layout.nodes.every((n) => n.x > 0 && n.x < layout.width && n.y > 0 && n.y < layout.height));
});

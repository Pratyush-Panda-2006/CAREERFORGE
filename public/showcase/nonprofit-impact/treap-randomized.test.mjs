import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEMO_GRANTS,
  NonprofitImpactTreap,
  TreapNode,
  createDemoTreap,
} from './treap-randomized.js';

function createSeededRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('empty treap maintains valid invariants and handles boundary queries', () => {
  const treap = new NonprofitImpactTreap();
  assert.equal(treap.size, 0);
  assert.equal(treap.height, 0);
  assert.equal(treap.find(120), null);
  assert.equal(treap.rank(120), null);
  assert.equal(treap.kthElement(0), null);
  assert.equal(treap.kthElement(1), null);
  assert.equal(treap.erase(120), false);
  assert.deepEqual(treap.toArray(), []);
  assert.deepEqual(treap.inorder(), []);
  assert.equal(treap.verifyInvariants().valid, true);

  const preview = treap.previewSplit(500);
  assert.deepEqual(preview, {
    threshold: 500,
    leftCount: 0,
    rightCount: 0,
    maxLeftKey: null,
    minRightKey: null,
    cutEdges: 0,
    pathSteps: 0,
  });

  const { left, right } = treap.split(10);
  assert.equal(left.size, 0);
  assert.equal(right.size, 0);
  assert.equal(treap.size, 0);
  assert.equal(left.verifyInvariants().valid, true);
  assert.equal(right.verifyInvariants().valid, true);

  treap.merge(left, right);
  assert.equal(treap.size, 0);
  assert.equal(treap.verifyInvariants().valid, true);
});

test('max-heap and min-heap invariants hold after sorted insertions', () => {
  for (const heapMode of ['max', 'min']) {
    const rng = createSeededRng(heapMode === 'max' ? 101 : 202);
    const treap = new NonprofitImpactTreap({ heapMode, rng });

    for (let key = 1; key <= 150; key += 1) {
      treap.insert(key);
    }

    const inv = treap.verifyInvariants();
    assert.equal(inv.valid, true, inv.errors.join('; '));
    assert.equal(inv.bstValid, true);
    assert.equal(inv.heapValid, true);
    assert.equal(inv.sizeValid, true);
    assert.equal(inv.count, 150);
    assert.equal(treap.size, 150);
    assert.ok(treap.height <= 24, `Expected logarithmic height, got ${treap.height}`);
  }
});

test('explicit priorities obey root placement, duplicate updates, zero/negative priority, and mode rebuild', () => {
  const treap = new NonprofitImpactTreap({ heapMode: 'max' });
  treap.insert(50, 20, 'Alpha');
  treap.insert(25, 80, 'Beta');
  treap.insert(75, 45, 'Gamma');
  assert.equal(treap.root.key, 25);
  assert.equal(treap.root.priority, 80);

  // Updating an existing key preserves label when omitted and promotes priority cleanly.
  const updateRes = treap.insert(75, 99);
  assert.equal(updateRes.updated, true);
  assert.equal(updateRes.label, 'Gamma');
  assert.equal(treap.size, 3);
  assert.equal(treap.root.key, 75);
  assert.equal(treap.root.priority, 99);
  assert.equal(treap.verifyInvariants().valid, true);

  // Explicit 0 and negative priorities are honored rather than randomized.
  treap.insert(10, 0, 'Zero');
  treap.insert(5, -15, 'Neg');
  assert.equal(treap.find(10).priority, 0);
  assert.equal(treap.find(5).priority, -15);
  assert.equal(treap.verifyInvariants().valid, true);

  treap.rebuildWithHeapMode('min');
  assert.equal(treap.root.key, 5);
  assert.equal(treap.root.priority, -15);
  assert.equal(treap.verifyInvariants().valid, true);
});

test('erase removes root, internal, leaf, and absent keys while preserving invariants', () => {
  const treap = createDemoTreap('max', createSeededRng(7));
  const initialKeys = DEMO_GRANTS.map((g) => g.key).sort((a, b) => a - b);

  assert.equal(treap.erase(99999), false);
  assert.equal(treap.size, initialKeys.length);

  const rootKey = treap.root.key;
  assert.equal(treap.erase(rootKey), true);
  assert.equal(treap.find(rootKey), null);
  assert.equal(treap.verifyInvariants().valid, true);

  for (const key of initialKeys) {
    if (key === rootKey) continue;
    assert.equal(treap.erase(key), true);
    const inv = treap.verifyInvariants();
    assert.equal(inv.valid, true, inv.errors.join('; '));
  }

  assert.equal(treap.size, 0);
  assert.equal(treap.root, null);
});

test('split and merge roundtrip parity holds in both max-heap and min-heap modes', () => {
  for (const heapMode of ['max', 'min']) {
    const treap = createDemoTreap(heapMode, createSeededRng(42));
    const snapshot = treap.toArray().map(({ key, priority, label }) => ({ key, priority, label }));

    for (const threshold of [-100, 120, 480, 500, 650, 980, 2000]) {
      const { left, right } = treap.split(threshold);
      assert.equal(treap.size, 0, 'Original wrapper should release ownership after split');

      assert.equal(left.verifyInvariants().valid, true);
      assert.equal(right.verifyInvariants().valid, true);
      assert.ok(left.toArray().every((e) => e.key <= threshold));
      assert.ok(right.toArray().every((e) => e.key > threshold));
      assert.equal(left.size + right.size, snapshot.length);

      const merged = treap.merge(left, right);
      assert.equal(merged, treap);
      assert.equal(left.size, 0);
      assert.equal(right.size, 0);
      assert.equal(treap.verifyInvariants().valid, true);

      const after = treap.toArray().map(({ key, priority, label }) => ({ key, priority, label }));
      assert.deepEqual(after, snapshot);
    }
  }
});

test('merge supports raw nodes, safe self-target aliasing, and rejects invalid partitions without mutating', () => {
  const t = new NonprofitImpactTreap({ heapMode: 'max' });
  const leftNode = new TreapNode(10, 50, 'L');
  const rightNode = new TreapNode(20, 80, 'R');
  t.merge(leftNode, rightNode);
  assert.equal(t.size, 2);
  assert.equal(t.root.key, 20);
  assert.equal(t.verifyInvariants().valid, true);

  // Calling t.merge(t, other) works safely without dropping t's existing nodes.
  const upper = new NonprofitImpactTreap({ heapMode: 'max' });
  upper.insert(30, 95, 'U');
  t.merge(t, upper);
  assert.equal(upper.size, 0);
  assert.equal(t.size, 3);
  assert.equal(t.root.key, 30);
  assert.equal(t.verifyInvariants().valid, true);

  // Invalid merges throw and leave existing treap intact.
  assert.throws(() => t.merge(new TreapNode(30, 10), new TreapNode(25, 20)), RangeError);
  assert.throws(() => t.merge(new TreapNode(15, 10), new TreapNode(15, 20)), RangeError);
  assert.equal(t.size, 3);

  const same = new TreapNode(5, 10);
  assert.throws(() => t.merge(same, same), RangeError);

  const minTreap = new NonprofitImpactTreap({ heapMode: 'min' });
  minTreap.insert(1, 5);
  assert.throws(() => t.merge(minTreap, null), RangeError);
  assert.equal(minTreap.size, 1);
  assert.equal(t.size, 3);
});

test('kthElement and rank stay exact across deletes and close floating-point keys', () => {
  const treap = new NonprofitImpactTreap({ heapMode: 'min', rng: createSeededRng(314) });
  const keys = [1.0000002, -42.5, 0, 1.0000001, 100.25, -100, 7.5, 1.0000003];

  for (let i = 0; i < keys.length; i += 1) {
    treap.insert(keys[i], (i * 19) % 53);
  }

  const sorted = [...keys].sort((a, b) => a - b);
  assert.equal(treap.verifyInvariants().valid, true);
  assert.equal(treap.kthElement(0), null);
  assert.equal(treap.kthElement(sorted.length + 1), null);
  assert.equal(treap.kthElement(1.5), null);
  assert.equal(treap.kthElement(NaN), null);

  for (let k = 1; k <= sorted.length; k += 1) {
    const entry = treap.kthElement(k);
    assert.equal(entry.key, sorted[k - 1]);
    assert.equal(treap.rank(entry.key), k);
  }

  treap.erase(1.0000002);
  const afterSorted = sorted.filter((x) => x !== 1.0000002);
  for (let k = 1; k <= afterSorted.length; k += 1) {
    assert.equal(treap.kthElement(k).key, afterSorted[k - 1]);
  }
});

test('previewSplit counts exact cross-boundary cut edges and descent steps non-destructively', () => {
  const treap = createDemoTreap('max', createSeededRng(9));
  const before = treap.toArray();

  // At τ=500, only edge 480 -> 740 crosses the boundary.
  const mid = treap.previewSplit(500);
  assert.equal(mid.leftCount, 4);
  assert.equal(mid.rightCount, 4);
  assert.equal(mid.maxLeftKey, 480);
  assert.equal(mid.minRightKey, 610);
  assert.equal(mid.cutEdges, 1);
  assert.equal(mid.pathSteps, 3);

  // At τ=650, both 480 -> 740 and 740 -> 610 cross the boundary.
  const crossTwo = treap.previewSplit(650);
  assert.equal(crossTwo.leftCount, 5);
  assert.equal(crossTwo.rightCount, 3);
  assert.equal(crossTwo.maxLeftKey, 610);
  assert.equal(crossTwo.minRightKey, 740);
  assert.equal(crossTwo.cutEdges, 2);

  // Outside range has zero cut edges.
  assert.equal(treap.previewSplit(0).cutEdges, 0);
  assert.equal(treap.previewSplit(2000).cutEdges, 0);
  assert.deepEqual(treap.toArray(), before);
});

test('verifyInvariants detects corrupted BST ordering, heap ordering, and subtree sizes', () => {
  const bstBroken = new NonprofitImpactTreap({ heapMode: 'max' });
  bstBroken.root = new TreapNode(10, 90);
  bstBroken.root.left = new TreapNode(20, 50);
  bstBroken.root.size = 2;
  const bstRes = bstBroken.verifyInvariants();
  assert.equal(bstRes.valid, false);
  assert.equal(bstRes.bstValid, false);

  const heapBroken = new NonprofitImpactTreap({ heapMode: 'max' });
  heapBroken.root = new TreapNode(10, 20);
  heapBroken.root.right = new TreapNode(20, 80);
  heapBroken.root.size = 2;
  const heapRes = heapBroken.verifyInvariants();
  assert.equal(heapRes.valid, false);
  assert.equal(heapRes.heapValid, false);

  const sizeBroken = new NonprofitImpactTreap({ heapMode: 'max' });
  sizeBroken.root = new TreapNode(10, 90);
  sizeBroken.root.right = new TreapNode(20, 40);
  sizeBroken.root.size = 99;
  const sizeRes = sizeBroken.verifyInvariants();
  assert.equal(sizeRes.valid, false);
  assert.equal(sizeRes.sizeValid, false);
});

test('randomized stress test preserves BST, heap, size, and order-statistic parity', () => {
  for (const heapMode of ['max', 'min']) {
    const rng = createSeededRng(heapMode === 'max' ? 2026 : 2027);
    const treap = new NonprofitImpactTreap({ heapMode, rng });
    const reference = new Map();

    for (let step = 0; step < 300; step += 1) {
      const roll = rng();
      const key = Math.floor(rng() * 120) - 20;

      if (roll < 0.55) {
        const priority = Math.floor(rng() * 1000);
        treap.insert(key, priority);
        reference.set(key, priority);
      } else if (roll < 0.8) {
        const removed = treap.erase(key);
        assert.equal(removed, reference.delete(key));
      } else {
        const { left, right } = treap.split(key);
        assert.equal(left.verifyInvariants().valid, true);
        assert.equal(right.verifyInvariants().valid, true);
        treap.merge(left, right);
      }

      const inv = treap.verifyInvariants();
      assert.equal(inv.valid, true, `${heapMode} step ${step}: ${inv.errors.join('; ')}`);
      assert.equal(treap.size, reference.size);

      if (step % 25 === 0 && reference.size > 0) {
        const sorted = [...reference.entries()].sort((a, b) => a[0] - b[0]);
        const probe = 1 + Math.floor(rng() * sorted.length);
        assert.equal(treap.kthElement(probe).key, sorted[probe - 1][0]);
        assert.equal(treap.kthElement(probe).priority, sorted[probe - 1][1]);
      }
    }
  }
});

test('computeLayout produces unique finite node coordinates and empty layout', () => {
  const emptyLayout = new NonprofitImpactTreap().computeLayout();
  assert.deepEqual(emptyLayout.nodes, []);
  assert.deepEqual(emptyLayout.edges, []);

  const treap = createDemoTreap('max', createSeededRng(55));
  const layout = treap.computeLayout();
  assert.equal(layout.nodes.length, DEMO_GRANTS.length);
  assert.equal(layout.edges.length, DEMO_GRANTS.length - 1);

  const uniqueXs = new Set(layout.nodes.map((n) => n.x));
  assert.equal(uniqueXs.size, layout.nodes.length, 'Inorder x coordinates must not overlap');
  assert.ok(layout.nodes.every((n) => Number.isFinite(n.x) && Number.isFinite(n.y)));
});

test('invalid constructor and method arguments throw explicit errors', () => {
  assert.throws(() => new NonprofitImpactTreap({ heapMode: 'median' }), RangeError);
  assert.throws(() => new NonprofitImpactTreap({ rng: 'bad' }), TypeError);

  const treap = new NonprofitImpactTreap();
  assert.throws(() => treap.insert(NaN, 10), TypeError);
  assert.throws(() => treap.insert(10, Infinity), TypeError);
  assert.throws(() => treap.erase(Infinity), TypeError);
  assert.throws(() => treap.split(NaN), TypeError);
  assert.throws(() => treap.find(undefined), TypeError);
  assert.throws(() => treap.rank(null), TypeError);
  assert.throws(() => treap.previewSplit(NaN), TypeError);
  assert.throws(() => treap.rebuildWithHeapMode('avl'), RangeError);
});

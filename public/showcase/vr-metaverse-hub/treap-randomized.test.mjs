import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEMO_SHARDS,
  TreapNode,
  VrMetaverseHubTreap,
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
  const treap = new VrMetaverseHubTreap();
  assert.equal(treap.size, 0);
  assert.equal(treap.height, 0);
  assert.equal(treap.find(42), null);
  assert.equal(treap.rank(42), null);
  assert.equal(treap.kthElement(0), null);
  assert.equal(treap.kthElement(1), null);
  assert.equal(treap.erase(42), false);
  assert.deepEqual(treap.toArray(), []);
  assert.equal(treap.verifyInvariants().valid, true);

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

test('max-heap and min-heap invariants hold after insertions including sorted keys', () => {
  for (const heapMode of ['max', 'min']) {
    const rng = createSeededRng(heapMode === 'max' ? 101 : 202);
    const treap = new VrMetaverseHubTreap({ heapMode, rng });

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

    // Randomized priorities should prevent degenerate O(n) chains on sorted input.
    assert.ok(treap.height <= 24, `Expected logarithmic height, got ${treap.height}`);
  }
});

test('explicit priorities obey exact root placement and duplicate key updates', () => {
  const maxTreap = new VrMetaverseHubTreap({ heapMode: 'max' });
  maxTreap.insert(50, 20, 'Alpha');
  maxTreap.insert(25, 80, 'Beta');
  maxTreap.insert(75, 45, 'Gamma');
  assert.equal(maxTreap.root.key, 25);
  assert.equal(maxTreap.root.priority, 80);

  // Updating an existing key preserves label when omitted and promotes priority cleanly.
  const updateRes = maxTreap.insert(75, 99);
  assert.equal(updateRes.updated, true);
  assert.equal(updateRes.label, 'Gamma');
  assert.equal(maxTreap.size, 3);
  assert.equal(maxTreap.root.key, 75);
  assert.equal(maxTreap.root.priority, 99);
  assert.equal(maxTreap.verifyInvariants().valid, true);

  // Priority 0 is respected rather than treated as missing.
  maxTreap.insert(10, 0, 'Zero');
  assert.equal(maxTreap.find(10).priority, 0);
  assert.equal(maxTreap.verifyInvariants().valid, true);

  // Rebuilding as min-heap places priority 0 at the root.
  maxTreap.rebuildWithHeapMode('min');
  assert.equal(maxTreap.root.key, 10);
  assert.equal(maxTreap.root.priority, 0);
  assert.equal(maxTreap.verifyInvariants().valid, true);
});

test('erase removes root, internal, leaf, and missing keys while preserving invariants', () => {
  const treap = createDemoTreap('max', createSeededRng(7));
  const initialKeys = DEMO_SHARDS.map((s) => s.key).sort((a, b) => a - b);

  assert.equal(treap.erase(99999), false);
  assert.equal(treap.size, initialKeys.length);

  // Remove current root first.
  const rootKey = treap.root.key;
  assert.equal(treap.erase(rootKey), true);
  assert.equal(treap.find(rootKey), null);
  assert.equal(treap.verifyInvariants().valid, true);

  // Remove remaining keys one by one.
  for (const key of initialKeys) {
    if (key === rootKey) continue;
    assert.equal(treap.erase(key), true);
    const inv = treap.verifyInvariants();
    assert.equal(inv.valid, true, inv.errors.join('; '));
  }

  assert.equal(treap.size, 0);
  assert.equal(treap.root, null);
});

test('split and merge roundtrip preserves exact entries, priorities, and invariants', () => {
  const rng = createSeededRng(42);
  const treap = createDemoTreap('max', rng);
  const snapshot = treap.toArray().map(({ key, priority, label }) => ({ key, priority, label }));

  for (const threshold of [-100, 120, 480, 500, 980, 2000]) {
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
});

test('merge accepts raw TreapNode roots and rejects invalid partitions or modes', () => {
  const t = new VrMetaverseHubTreap({ heapMode: 'max' });
  const leftNode = new TreapNode(10, 50, 'L');
  const rightNode = new TreapNode(20, 80, 'R');
  t.merge(leftNode, rightNode);
  assert.equal(t.size, 2);
  assert.equal(t.root.key, 20);
  assert.equal(t.verifyInvariants().valid, true);

  assert.throws(() => t.merge(new TreapNode(30, 10), new TreapNode(25, 20)), RangeError);
  assert.throws(() => t.merge(new TreapNode(15, 10), new TreapNode(15, 20)), RangeError);

  const same = new TreapNode(5, 10);
  assert.throws(() => t.merge(same, same), RangeError);

  const minTreap = new VrMetaverseHubTreap({ heapMode: 'min' });
  minTreap.insert(1, 5);
  assert.throws(() => t.merge(minTreap, null), RangeError);
});

test('kthElement and rank stay exact across inserts, deletions, and floating-point keys', () => {
  const treap = new VrMetaverseHubTreap({ heapMode: 'min', rng: createSeededRng(314) });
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

test('previewSplit counts partitions and cut edges non-destructively', () => {
  const treap = createDemoTreap('max', createSeededRng(9));
  const before = treap.toArray();
  const preview = treap.previewSplit(500);

  assert.equal(preview.leftCount, before.filter((e) => e.key <= 500).length);
  assert.equal(preview.rightCount, before.filter((e) => e.key > 500).length);
  assert.equal(preview.maxLeftKey, 480);
  assert.equal(preview.minRightKey, 610);
  assert.ok(preview.cutEdges >= 1);
  assert.deepEqual(treap.toArray(), before);
});

test('randomized operation stress test preserves BST, heap, size, and order-statistic parity', () => {
  const rng = createSeededRng(2026);
  const treap = new VrMetaverseHubTreap({ heapMode: 'max', rng });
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
    assert.equal(inv.valid, true, `Step ${step}: ${inv.errors.join('; ')}`);
    assert.equal(treap.size, reference.size);

    if (step % 25 === 0 && reference.size > 0) {
      const sorted = [...reference.entries()].sort((a, b) => a[0] - b[0]);
      const probe = 1 + Math.floor(rng() * sorted.length);
      assert.equal(treap.kthElement(probe).key, sorted[probe - 1][0]);
      assert.equal(treap.kthElement(probe).priority, sorted[probe - 1][1]);
    }
  }
});

test('computeLayout produces finite, unique node coordinates and valid edges', () => {
  const treap = createDemoTreap('max', createSeededRng(55));
  const layout = treap.computeLayout();
  assert.equal(layout.nodes.length, DEMO_SHARDS.length);
  assert.equal(layout.edges.length, DEMO_SHARDS.length - 1);

  const uniqueXs = new Set(layout.nodes.map((n) => n.x));
  assert.equal(uniqueXs.size, layout.nodes.length, 'Inorder x coordinates must not overlap');
});

test('invalid constructor and method arguments throw explicit errors', () => {
  assert.throws(() => new VrMetaverseHubTreap({ heapMode: 'median' }), RangeError);
  assert.throws(() => new VrMetaverseHubTreap({ rng: 'bad' }), TypeError);

  const treap = new VrMetaverseHubTreap();
  assert.throws(() => treap.insert(NaN, 10), TypeError);
  assert.throws(() => treap.insert(10, Infinity), TypeError);
  assert.throws(() => treap.erase(Infinity), TypeError);
  assert.throws(() => treap.split(NaN), TypeError);
  assert.throws(() => treap.find(undefined), TypeError);
  assert.throws(() => treap.rebuildWithHeapMode('avl'), RangeError);
});

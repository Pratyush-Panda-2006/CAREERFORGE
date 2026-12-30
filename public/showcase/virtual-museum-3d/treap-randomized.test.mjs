import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MUSEUM_ARTIFACT_PRESET,
  TreapNode,
  VirtualMuseum3dTreap,
} from './treap-randomized.js';

function createSeededRng(seed = 42) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state % 10000;
  };
}

function assertValidTreap(treap, expectedCount = undefined) {
  const report = treap.validate();
  assert.equal(report.valid, true, `Treap invariant violation: ${report.reasons.join('; ')}`);
  assert.equal(report.bstValid, true);
  assert.equal(report.heapValid, true);
  assert.equal(report.sizeValid, true);
  assert.equal(report.cycleDetected, false);
  if (expectedCount !== undefined) {
    assert.equal(treap.size, expectedCount);
    assert.equal(report.nodeCount, expectedCount);
  }
}

test('empty treap handles queries, erase, split, and merge safely', () => {
  const treap = new VirtualMuseum3dTreap();
  assert.equal(treap.size, 0);
  assert.equal(treap.height, 0);
  assert.equal(treap.kthElement(1), null);
  assert.equal(treap.kthNode(1), null);
  assert.equal(treap.find(10), null);
  assert.equal(treap.rankOf(10), null);
  assert.equal(treap.erase(10), false);
  assert.deepEqual(treap.rangeQuery(0, 100), []);
  assert.deepEqual(treap.split(50), [null, null]);
  assert.equal(treap.merge(null, null), null);
  assertValidTreap(treap, 0);
});

test('constructor and methods validate arguments cleanly', () => {
  assert.throws(() => new VirtualMuseum3dTreap({ heapMode: 'median' }), RangeError);
  assert.throws(() => new VirtualMuseum3dTreap({ rng: 'not-a-fn' }), TypeError);

  const treap = new VirtualMuseum3dTreap();
  assert.throws(() => treap.insert(NaN, 10), TypeError);
  assert.throws(() => treap.insert(10, Infinity), TypeError);
  assert.throws(() => treap.erase('10'), TypeError);
  assert.throws(() => treap.split(NaN), TypeError);
  assert.throws(() => treap.setHeapMode('invalid'), RangeError);
});

test('insert maintains strict BST, max-heap, min-heap, and subtree size invariants', () => {
  const maxTreap = new VirtualMuseum3dTreap({ heapMode: 'max' });
  for (const item of MUSEUM_ARTIFACT_PRESET) {
    maxTreap.insert(item.key, item.priority, item.label);
    assertValidTreap(maxTreap);
  }
  assert.equal(maxTreap.size, MUSEUM_ARTIFACT_PRESET.length);
  assert.equal(maxTreap.root.key, 500);
  assert.equal(maxTreap.root.priority, 95);
  assert.deepEqual(
    maxTreap.inorder().map((item) => item.key),
    [120, 260, 390, 500, 640, 780, 910, 1050]
  );

  const minTreap = new VirtualMuseum3dTreap({ heapMode: 'min' });
  for (const item of MUSEUM_ARTIFACT_PRESET) {
    minTreap.insert(item.key, item.priority, item.label);
    assertValidTreap(minTreap);
  }
  assert.equal(minTreap.size, MUSEUM_ARTIFACT_PRESET.length);
  assert.equal(minTreap.root.key, 910);
  assert.equal(minTreap.root.priority, 37);
});

test('insert assigns random priority when omitted or null and normalizes -0', () => {
  const treap = new VirtualMuseum3dTreap({ rng: createSeededRng(7) });
  const a = treap.insert(-0, null, 'Origin');
  const b = treap.insert(25, undefined, 'Vase');
  assert.equal(Object.is(a.key, 0), true);
  assert.equal(Number.isFinite(a.priority), true);
  assert.equal(Number.isFinite(b.priority), true);
  assertValidTreap(treap, 2);
});

test('duplicate key insert updates priority and preserves label when label is omitted', () => {
  const treap = new VirtualMuseum3dTreap({ heapMode: 'max' });
  treap.loadPreset(MUSEUM_ARTIFACT_PRESET);

  const updated = treap.insert(120, 99, undefined);
  assert.equal(updated.updated, true);
  assert.equal(treap.size, MUSEUM_ARTIFACT_PRESET.length);
  assert.equal(treap.root.key, 120);
  assert.equal(treap.root.priority, 99);
  assert.equal(treap.root.label, 'Golden Scarab');
  assertValidTreap(treap, MUSEUM_ARTIFACT_PRESET.length);

  const renamed = treap.insert(120, 15, 'Relocated Scarab');
  assert.equal(renamed.updated, true);
  assert.equal(treap.find(120).label, 'Relocated Scarab');
  assert.equal(treap.find(120).priority, 15);
  assertValidTreap(treap, MUSEUM_ARTIFACT_PRESET.length);
});

test('erase removes root, internal, leaf, and reports missing keys accurately', () => {
  const treap = new VirtualMuseum3dTreap({ heapMode: 'max' });
  treap.loadPreset(MUSEUM_ARTIFACT_PRESET);

  assert.equal(treap.erase(9999), false);
  assertValidTreap(treap, 8);

  // Erase root (500), internal node (260), leaf (120), then all remaining nodes.
  assert.equal(treap.erase(500), true);
  assert.equal(treap.find(500), null);
  assertValidTreap(treap, 7);

  assert.equal(treap.erase(260), true);
  assertValidTreap(treap, 6);

  assert.equal(treap.erase(120), true);
  assertValidTreap(treap, 5);

  for (const key of [390, 640, 780, 910, 1050]) {
    assert.equal(treap.erase(key), true);
    assertValidTreap(treap);
  }
  assert.equal(treap.size, 0);
  assert.equal(treap.root, null);
});

test('split partitions keys accurately and merge achieves full roundtrip parity', () => {
  const thresholds = [0, 120, 200, 390, 500, 780, 1050, 2000];

  for (const mode of ['max', 'min']) {
    for (const threshold of thresholds) {
      const treap = new VirtualMuseum3dTreap({ heapMode: mode });
      treap.loadPreset(MUSEUM_ARTIFACT_PRESET);
      const before = treap.inorder();

      const [left, right] = treap.split(threshold);
      const leftValidation = treap.validate(left);
      const rightValidation = treap.validate(right);
      assert.equal(leftValidation.valid, true, `Left invalid at T=${threshold} (${mode}): ${leftValidation.reasons}`);
      assert.equal(rightValidation.valid, true, `Right invalid at T=${threshold} (${mode}): ${rightValidation.reasons}`);

      const leftEntries = treap.inorder(left);
      const rightEntries = treap.inorder(right);
      assert.equal(leftEntries.length + rightEntries.length, before.length);
      assert.equal(leftEntries.every((e) => e.key <= threshold), true);
      assert.equal(rightEntries.every((e) => e.key > threshold), true);

      treap.root = treap.merge(left, right);
      assertValidTreap(treap, before.length);
      assert.deepEqual(treap.inorder(), before);
    }
  }
});

test('splitPreview is non-destructive and roundtripSplitMerge reports exact parity', () => {
  const treap = new VirtualMuseum3dTreap({ heapMode: 'max' });
  treap.loadPreset(MUSEUM_ARTIFACT_PRESET);
  const before = treap.inorder();

  const preview = treap.splitPreview(500);
  assert.deepEqual(preview.leftKeys, [120, 260, 390, 500]);
  assert.deepEqual(preview.rightKeys, [640, 780, 910, 1050]);
  assert.equal(preview.leftCount, 4);
  assert.equal(preview.rightCount, 4);
  assert.deepEqual(treap.inorder(), before);
  assertValidTreap(treap, before.length);

  const rt = treap.roundtripSplitMerge(640);
  assert.equal(rt.leftCount, 5);
  assert.equal(rt.rightCount, 3);
  assert.equal(rt.leftValid, true);
  assert.equal(rt.rightValid, true);
  assert.equal(rt.parity, true);
  assert.equal(rt.validation.valid, true);
  assert.deepEqual(treap.inorder(), before);
});

test('kthElement, kthNode, rankOf, and rangeQuery return exact order statistics', () => {
  const treap = new VirtualMuseum3dTreap({ heapMode: 'max' });
  treap.loadPreset(MUSEUM_ARTIFACT_PRESET);
  const sortedKeys = [120, 260, 390, 500, 640, 780, 910, 1050];

  sortedKeys.forEach((expectedKey, idx) => {
    const k = idx + 1;
    assert.equal(treap.kthElement(k), expectedKey);
    const nodeInfo = treap.kthNode(k);
    assert.equal(nodeInfo.key, expectedKey);
    assert.equal(nodeInfo.rank, k);
    assert.equal(nodeInfo.path[nodeInfo.path.length - 1], expectedKey);
    assert.equal(treap.rankOf(expectedKey), k);
  });

  assert.equal(treap.kthElement(0), null);
  assert.equal(treap.kthElement(-3), null);
  assert.equal(treap.kthElement(9), null);
  assert.equal(treap.kthElement(2.5), null);
  assert.equal(treap.kthElement(NaN), null);
  assert.equal(treap.rankOf(505), null);

  assert.deepEqual(
    treap.rangeQuery(260, 780).map((item) => item.key),
    [260, 390, 500, 640, 780]
  );
  assert.deepEqual(treap.rangeQuery(800, 200), []);
});

test('setHeapMode rebuilds tree cleanly while preserving all entries', () => {
  const treap = new VirtualMuseum3dTreap({ heapMode: 'max' });
  treap.loadPreset(MUSEUM_ARTIFACT_PRESET);
  const expectedEntries = treap.inorder().map(({ key, priority, label }) => ({ key, priority, label }));

  treap.setHeapMode('min');
  assert.equal(treap.heapMode, 'min');
  assert.equal(treap.root.priority, 37);
  assertValidTreap(treap, expectedEntries.length);
  assert.deepEqual(
    treap.inorder().map(({ key, priority, label }) => ({ key, priority, label })),
    expectedEntries
  );

  treap.setHeapMode('max');
  assert.equal(treap.root.priority, 95);
  assertValidTreap(treap, expectedEntries.length);
});

test('validate catches manually corrupted BST, heap, and size metadata', () => {
  const node = new TreapNode(10, 50, 'Root');
  node.left = new TreapNode(20, 80, 'Bad Left'); // violates BST & max-heap
  node.size = 99; // violates subtree size

  const treap = new VirtualMuseum3dTreap({ heapMode: 'max' });
  treap.root = node;
  const report = treap.validate();
  assert.equal(report.valid, false);
  assert.equal(report.bstValid, false);
  assert.equal(report.heapValid, false);
  assert.equal(report.sizeValid, false);
  assert.equal(report.reasons.length >= 3, true);
});

test('randomized stress test matches sorted Map oracle across inserts, erases, splits, merges, and kth queries', () => {
  const rng = createSeededRng(20260401);
  const treap = new VirtualMuseum3dTreap({ heapMode: 'max', rng });
  const oracle = new Map();

  for (let step = 0; step < 300; step += 1) {
    const key = Math.floor(rng() / 100) - 25; // integer keys in [-25, 74] for frequent duplicates
    const op = rng() % 10;

    if (op < 6) {
      const priority = rng();
      treap.insert(key, priority, `art-${step}`);
      oracle.set(key, { key, priority, label: `art-${step}` });
    } else if (op < 8) {
      assert.equal(treap.erase(key), oracle.delete(key));
    } else {
      const [left, right] = treap.split(key);
      assert.equal(treap.validate(left).valid, true);
      assert.equal(treap.validate(right).valid, true);
      treap.root = treap.merge(left, right);
    }

    assertValidTreap(treap, oracle.size);

    const sortedOracle = Array.from(oracle.values()).sort((a, b) => a.key - b.key);
    assert.deepEqual(
      treap.inorder().map((item) => item.key),
      sortedOracle.map((item) => item.key)
    );
    if (sortedOracle.length > 0) {
      const k = (step % sortedOracle.length) + 1;
      assert.equal(treap.kthElement(k), sortedOracle[k - 1].key);
      assert.equal(treap.rankOf(sortedOracle[k - 1].key), k);
    }
  }
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  AerospaceOrbiterTreap,
  ORBITAL_PRESETS,
  TreapNode,
  createSeededRng,
} from './treap-randomized.js';

function assertTreapHealthy(treap, expectedKeys = null) {
  const report = treap.validateInvariants();
  assert.equal(report.valid, true, `Invariant errors: ${report.errors.join('; ')}`);
  assert.equal(report.bstOk, true);
  assert.equal(report.heapOk, true);
  assert.equal(report.sizeOk, true);
  assert.equal(report.heightOk, true);

  if (expectedKeys !== null) {
    const sorted = [...expectedKeys].sort((a, b) => a - b);
    assert.deepEqual(treap.keys(), sorted);
    assert.equal(treap.size, sorted.length);
  }
}

describe('AerospaceOrbiterTreap', () => {
  it('initializes empty treap, validates options, and handles empty queries', () => {
    const treap = new AerospaceOrbiterTreap();
    assert.equal(treap.heapMode, 'max');
    assert.equal(treap.size, 0);
    assert.equal(treap.height, 0);
    assert.equal(treap.root, null);
    assert.equal(treap.find(10), null);
    assert.equal(treap.contains(10), false);
    assert.equal(treap.kthElement(1), null);
    assert.equal(treap.rankOf(10), null);
    assert.deepEqual(treap.keys(), []);
    assert.deepEqual(treap.searchPath(10), []);
    assert.deepEqual(treap.kthPath(1), []);
    assertTreapHealthy(treap, []);

    assert.throws(() => new AerospaceOrbiterTreap({ heapMode: 'median' }), RangeError);
    assert.throws(() => new AerospaceOrbiterTreap({ maxPriority: 0 }), RangeError);
    assert.throws(() => new AerospaceOrbiterTreap({ maxPriority: 1.5 }), RangeError);
    assert.throws(() => treap.insert(Number.NaN, 10), TypeError);
    assert.throws(() => treap.insert(10, Infinity), TypeError);
    assert.throws(() => treap.erase('bad'), TypeError);
    assert.throws(() => treap.split(undefined), TypeError);
  });

  it('maintains BST and max-heap invariants on insert and duplicate-key update', () => {
    const treap = new AerospaceOrbiterTreap({ heapMode: 'max' });
    const items = [
      [42, 86, 'LEO'],
      [18, 64, 'Solar'],
      [67, 78, 'Ka-Band'],
      [11, 35, 'IMU'],
      [29, 95, 'RootCandidate'],
      [54, 49, 'Thruster'],
      [83, 61, 'DSN'],
    ];

    for (const [key, priority, value] of items) {
      const res = treap.insert(key, priority, value);
      assert.equal(res.updated, false);
      assert.equal(res.key, key);
      assert.equal(res.priority, priority);
      assertTreapHealthy(treap);
    }

    assert.equal(treap.root.key, 29);
    assert.equal(treap.root.priority, 95);
    assertTreapHealthy(treap, items.map(([k]) => k));

    // Re-inserting an existing key updates its priority and restores heap order
    const update = treap.insert(11, 120);
    assert.equal(update.updated, true);
    assert.equal(update.value, 'IMU');
    assert.equal(treap.root.key, 11);
    assert.equal(treap.root.priority, 120);
    assert.equal(treap.size, items.length);
    assertTreapHealthy(treap, items.map(([k]) => k));
  });

  it('maintains min-heap invariants and supports live heap mode switching', () => {
    const treap = new AerospaceOrbiterTreap({ heapMode: 'min' });
    const entries = [
      [50, 40],
      [20, 12],
      [80, 75],
      [10, 5],
      [30, 28],
      [70, 19],
    ];

    for (const [k, p] of entries) {
      treap.insert(k, p);
      assertTreapHealthy(treap);
    }

    // Smallest priority (5) must sit at the root in min-heap mode
    assert.equal(treap.root.key, 10);
    assert.equal(treap.root.priority, 5);

    // Switch to max-heap — largest priority (75) must now be at the root
    treap.setHeapMode('max');
    assert.equal(treap.heapMode, 'max');
    assert.equal(treap.root.key, 80);
    assert.equal(treap.root.priority, 75);
    assertTreapHealthy(treap, entries.map(([k]) => k));

    // Invalid heap mode throws
    assert.throws(() => treap.setHeapMode('invalid'), RangeError);
  });

  it('auto-generates random priorities deterministically when seed is provided', () => {
    const t1 = new AerospaceOrbiterTreap({ seed: 202607987, maxPriority: 1000 });
    const t2 = new AerospaceOrbiterTreap({ seed: 202607987, maxPriority: 1000 });
    for (let k = 1; k <= 20; k += 1) {
      t1.insert(k);
      t2.insert(k);
    }
    assert.deepEqual(t1.inOrder(), t2.inOrder());
    assertTreapHealthy(t1);
    assertTreapHealthy(t2);
  });

  it('erases root, internal, leaf, and missing keys while preserving invariants', () => {
    const treap = new AerospaceOrbiterTreap({ heapMode: 'max' });
    for (const entry of ORBITAL_PRESETS.telemetry.entries) {
      treap.insert(entry.key, entry.priority, entry.value);
    }
    const remaining = new Set(ORBITAL_PRESETS.telemetry.entries.map((e) => e.key));

    // Missing key returns false and leaves tree untouched
    assert.equal(treap.erase(9999), false);
    assertTreapHealthy(treap, [...remaining]);

    // Erase current root first
    const rootKey = treap.root.key;
    assert.equal(treap.erase(rootKey), true);
    remaining.delete(rootKey);
    assert.equal(treap.contains(rootKey), false);
    assertTreapHealthy(treap, [...remaining]);

    // Erase all remaining keys one by one
    for (const key of [...remaining]) {
      assert.equal(treap.erase(key), true);
      remaining.delete(key);
      assertTreapHealthy(treap, [...remaining]);
    }
    assert.equal(treap.size, 0);
    assert.equal(treap.root, null);
  });

  it('preserves exact split-merge roundtrip parity across inclusive, exclusive, and edge thresholds', () => {
    const treap = new AerospaceOrbiterTreap({ heapMode: 'max' });
    for (const entry of ORBITAL_PRESETS.stress.entries) {
      treap.insert(entry.key, entry.priority, entry.value);
    }
    const originalEntries = treap.inOrder();
    const originalKeys = treap.keys();

    const thresholds = [-100, 5, 31, 50, 51, 95, 500];
    for (const threshold of thresholds) {
      for (const inclusive of [true, false]) {
        const { left, right } = treap.split(threshold, { inclusive });
        assertTreapHealthy(left);
        assertTreapHealthy(right);

        // Original treap must remain intact (non-destructive split)
        assert.deepEqual(treap.keys(), originalKeys);

        for (const k of left.keys()) {
          assert.ok(inclusive ? k <= threshold : k < threshold);
        }
        for (const k of right.keys()) {
          assert.ok(inclusive ? k > threshold : k >= threshold);
        }
        assert.equal(left.size + right.size, treap.size);

        // Instance merge roundtrip
        const mergedInstance = new AerospaceOrbiterTreap({ heapMode: 'max' });
        mergedInstance.merge(left, right);
        assertTreapHealthy(mergedInstance, originalKeys);
        assert.deepEqual(
          mergedInstance.inOrder().map(({ key, priority, value }) => ({ key, priority, value })),
          originalEntries.map(({ key, priority, value }) => ({ key, priority, value }))
        );

        // Static merge roundtrip using raw TreapNode roots
        const mergedStatic = AerospaceOrbiterTreap.merge(left.root, right.root, { heapMode: 'max' });
        assertTreapHealthy(mergedStatic, originalKeys);
      }
    }
  });

  it('rejects invalid merge ordering and mismatched heap modes', () => {
    const left = new AerospaceOrbiterTreap({ heapMode: 'max' });
    left.insert(10, 50);
    left.insert(20, 40);

    const overlapping = new AerospaceOrbiterTreap({ heapMode: 'max' });
    overlapping.insert(20, 70);
    overlapping.insert(30, 60);

    const target = new AerospaceOrbiterTreap({ heapMode: 'max' });
    assert.throws(() => target.merge(left, overlapping), RangeError);
    assert.throws(() => target.merge(overlapping, left), RangeError);

    const minRight = new AerospaceOrbiterTreap({ heapMode: 'min' });
    minRight.insert(40, 10);
    assert.throws(() => target.merge(left, minRight), RangeError);

    // Invalid argument types
    assert.throws(() => target.merge({ key: 1 }, null), TypeError);
    assert.throws(() => target.merge(null, 'bad'), TypeError);

    // Empty sides merge cleanly
    target.merge(left, null);
    assertTreapHealthy(target, [10, 20]);
    target.merge(null, minRight.root instanceof TreapNode ? minRight : null);
    assertTreapHealthy(target, [40]);
  });

  it('answers 1-indexed kthElement(k), rankOf(key), and path queries accurately', () => {
    const treap = new AerospaceOrbiterTreap({ heapMode: 'max' });
    for (const entry of ORBITAL_PRESETS.stress.entries) {
      treap.insert(entry.key, entry.priority, entry.value);
    }
    const sorted = treap.keys();

    for (let k = 1; k <= sorted.length; k += 1) {
      const node = treap.kthElement(k);
      assert.ok(node !== null);
      assert.equal(node.key, sorted[k - 1]);
      assert.equal(node.rank, k);
      assert.equal(treap.rankOf(node.key), k);

      const path = treap.kthPath(k);
      assert.equal(path[0], treap.root.key);
      assert.equal(path[path.length - 1], node.key);
      assert.deepEqual(path, treap.searchPath(node.key));
    }

    // Out-of-range and non-integer k return null
    assert.equal(treap.kthElement(0), null);
    assert.equal(treap.kthElement(-3), null);
    assert.equal(treap.kthElement(sorted.length + 1), null);
    assert.equal(treap.kthElement(1.5), null);
    assert.equal(treap.rankOf(-999), null);

    // Verify k-th parity after erasing several nodes
    treap.erase(5);
    treap.erase(50);
    treap.erase(95);
    const updatedSorted = treap.keys();
    assertTreapHealthy(treap, updatedSorted);
    for (let k = 1; k <= updatedSorted.length; k += 1) {
      assert.equal(treap.kthElement(k).key, updatedSorted[k - 1]);
    }
  });

  it('keeps height balanced on strictly sorted insertions (no BST degeneration)', () => {
    const n = 256;
    const treap = new AerospaceOrbiterTreap({
      heapMode: 'max',
      maxPriority: 1_000_000,
      seed: 424242,
    });
    for (let key = 1; key <= n; key += 1) {
      treap.insert(key);
    }
    const report = treap.validateInvariants();
    assert.equal(report.valid, true);
    assert.equal(report.nodeCount, n);
    // Ideal height is 9; expected treap height is ~2*ln(256) ≈ 11, well below degenerate 256
    assert.ok(report.height <= 32, `Expected balanced height <= 32, got ${report.height}`);
  });

  it('passes randomized fuzz testing across inserts, updates, erases, splits, merges, and kth queries', () => {
    for (const heapMode of ['max', 'min']) {
      const rand = createSeededRng(heapMode === 'max' ? 1337 : 7331);
      const treap = new AerospaceOrbiterTreap({
        heapMode,
        maxPriority: 10_000,
        rng: rand,
      });
      const reference = new Map();

      for (let step = 0; step < 300; step += 1) {
        const key = Math.floor(rand() * 80) - 20;
        const op = rand();

        if (op < 0.55) {
          const priority = Math.floor(rand() * 1000);
          treap.insert(key, priority, `V${step}`);
          reference.set(key, priority);
        } else if (op < 0.8) {
          const expectedRemoved = reference.delete(key);
          assert.equal(treap.erase(key), expectedRemoved);
        } else if (op < 0.92 && treap.size > 0) {
          const sortedRef = [...reference.keys()].sort((a, b) => a - b);
          const k = 1 + Math.floor(rand() * sortedRef.length);
          assert.equal(treap.kthElement(k).key, sortedRef[k - 1]);
          assert.equal(treap.rankOf(sortedRef[k - 1]), k);
        } else {
          const inclusive = rand() < 0.5;
          const { left, right } = treap.split(key, { inclusive });
          assertTreapHealthy(left);
          assertTreapHealthy(right);
          const recombined = AerospaceOrbiterTreap.merge(left, right, { heapMode });
          assertTreapHealthy(recombined, [...reference.keys()]);
        }

        assertTreapHealthy(treap, [...reference.keys()]);
      }
    }
  });

  it('computes non-overlapping layout coordinates and valid edges', () => {
    const treap = new AerospaceOrbiterTreap({ heapMode: 'max' });
    const emptyLayout = treap.toLayout();
    assert.equal(emptyLayout.nodes.length, 0);
    assert.equal(emptyLayout.edges.length, 0);

    for (const entry of ORBITAL_PRESETS.telemetry.entries) {
      treap.insert(entry.key, entry.priority, entry.value);
    }
    const layout = treap.toLayout();
    assert.equal(layout.nodes.length, treap.size);
    assert.equal(layout.edges.length, treap.size - 1);

    // In-order x coordinates must strictly increase so cards never overlap horizontally
    for (let i = 1; i < layout.nodes.length; i += 1) {
      assert.ok(layout.nodes[i].x > layout.nodes[i - 1].x);
      assert.ok(Number.isFinite(layout.nodes[i].y));
    }
  });
});

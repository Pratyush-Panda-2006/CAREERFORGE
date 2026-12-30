import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEMO_MARKERS,
  PodcastAudioStreamTreap,
  formatTimestamp,
} from './treap-randomized.js';

function createSeededRng(seed = 202607952) {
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
  const treap = new PodcastAudioStreamTreap();
  for (const marker of DEMO_MARKERS) {
    treap.insert(marker.key, marker.priority, marker.label);
  }

  assert.equal(treap.size, DEMO_MARKERS.length);
  assert.equal(treap.root.key, 680);
  assertTreapInvariants(treap);

  // Duplicate key updates priority while preserving existing cue label and unique node count.
  const upd = treap.insert(190, 99);
  assert.equal(upd.updated, true);
  assert.equal(upd.label, 'Host Intro');
  assert.equal(treap.size, DEMO_MARKERS.length);
  assert.equal(treap.root.key, 190);
  assertTreapInvariants(treap);

  // Erase explicit label override check + explicit null clearing.
  const clearedLabel = treap.insert(45, 70, null);
  assert.equal(clearedLabel.label, null);
  assert.equal(treap.find(45).label, null);

  // Erase root, interior, absent, and drain remaining nodes to empty.
  assert.equal(treap.erase(190), true);
  assert.equal(treap.size, DEMO_MARKERS.length - 1);
  assertTreapInvariants(treap);

  assert.equal(treap.erase(99999), false);
  assert.equal(treap.size, DEMO_MARKERS.length - 1);
  assertTreapInvariants(treap);

  for (const marker of DEMO_MARKERS) {
    if (marker.key === 190) continue;
    assert.equal(treap.erase(marker.key), true);
    assertTreapInvariants(treap);
  }
  assert.equal(treap.size, 0);
  assert.equal(treap.root, null);
});

test('supports Min-Heap mode and runtime heap mode switching', () => {
  const treap = new PodcastAudioStreamTreap({ heapMode: 'min' });
  const cues = [
    [120, 50, 'Intro'],
    [30, 12, 'Hook'],
    [240, 30, 'Topic A'],
    [75, 4, 'Thesis'],
    [180, 19, 'Demo'],
  ];
  for (const [k, p, label] of cues) treap.insert(k, p, label);

  assert.equal(treap.root.key, 75);
  assertTreapInvariants(treap);

  treap.setHeapMode('max');
  assert.equal(treap.root.key, 120);
  assert.equal(treap.size, cues.length);
  assert.deepEqual(treap.inOrder().map((n) => n.key), [30, 75, 120, 180, 240]);
  assertTreapInvariants(treap);
});

test('avoids floating-point epsilon hazards and normalizes negative zero', () => {
  const treap = new PodcastAudioStreamTreap({ rng: createSeededRng(42) });
  const keys = [1.0, 1.0 + 1e-12, 1.0 - 1e-12, -1e12, -0, 1e16, 1e16 + 4];
  for (const k of keys) treap.insert(k);

  assert.equal(treap.size, keys.length);
  assert.equal(Object.is(treap.find(0).key, 0), true);
  assertTreapInvariants(treap);

  assert.equal(treap.erase(1.0), true);
  assert.equal(treap.find(1.0), null);
  assert.ok(treap.find(1.0 + 1e-12));
  assert.ok(treap.find(1.0 - 1e-12));
  assert.equal(treap.size, keys.length - 1);
  assertTreapInvariants(treap);
});

test('split and merge satisfy roundtrip parity across all boundary positions in max and min modes', () => {
  const thresholds = [-10, 45, 500, 680, 2040, 5000];

  for (const heapMode of ['max', 'min']) {
    for (const threshold of thresholds) {
      const treap = new PodcastAudioStreamTreap({ heapMode, rng: createSeededRng(7952) });
      for (const marker of DEMO_MARKERS) {
        treap.insert(marker.key, marker.priority, marker.label);
      }
      const before = treap.inOrder();
      const preview = treap.inspectSplit(threshold);

      const [left, right] = treap.split(threshold);
      const leftCheck = assertTreapInvariants(treap, left);
      const rightCheck = assertTreapInvariants(treap, right);

      const leftKeys = treap.inOrder(left).map((n) => n.key);
      const rightKeys = treap.inOrder(right).map((n) => n.key);

      assert.ok(leftKeys.every((k) => k <= threshold));
      assert.ok(rightKeys.every((k) => k > threshold));
      assert.equal(leftCheck.nodeCount, preview.leftCount);
      assert.equal(rightCheck.nodeCount, preview.rightCount);
      assert.equal(leftKeys.length + rightKeys.length, before.length);

      treap.root = treap.merge(left, right);
      assertTreapInvariants(treap);
      assert.deepEqual(treap.inOrder(), before);
    }
  }
});

test('kthElement, kthNode, and rankOf return exact 1-indexed order statistics', () => {
  const treap = new PodcastAudioStreamTreap({ rng: createSeededRng(99) });
  assert.equal(treap.kthElement(1), null);
  assert.equal(treap.rankOf(45), null);

  const inserted = [900, 200, 700, 400, 100, 600, 300, 800, 500];
  for (const k of inserted) treap.insert(k, undefined, `M${k}`);

  const sorted = [...inserted].sort((a, b) => a - b);
  for (let i = 0; i < sorted.length; i += 1) {
    assert.equal(treap.kthElement(i + 1), sorted[i]);
    const info = treap.kthNode(i + 1);
    assert.equal(info.key, sorted[i]);
    assert.equal(info.rank, i + 1);
    assert.equal(info.label, `M${sorted[i]}`);
    assert.equal(treap.rankOf(sorted[i]), i + 1);
  }

  assert.equal(treap.kthElement(0), null);
  assert.equal(treap.kthElement(-2), null);
  assert.equal(treap.kthElement(sorted.length + 1), null);
  assert.equal(treap.kthElement(2.5), null);
  assert.equal(treap.kthElement(Number.NaN), null);
  assert.equal(treap.rankOf(999), null);

  assert.equal(treap.erase(400), true);
  assert.equal(treap.erase(100), true);
  assert.equal(treap.kthElement(1), 200);
  assert.equal(treap.kthElement(2), 300);
  assert.equal(treap.kthElement(3), 500);
  assert.equal(treap.rankOf(500), 3);
  assertTreapInvariants(treap);
});

test('passes randomized fuzz workload matching sorted Map reference and keeps logarithmic height', () => {
  const rng = createSeededRng(20261230);
  const treap = new PodcastAudioStreamTreap({ rng });
  const reference = new Map();

  for (let step = 0; step < 400; step += 1) {
    const key = Math.floor(rng() * 120);
    const roll = rng();

    if (roll < 0.6) {
      const priority = rng();
      treap.insert(key, priority);
      reference.set(key, priority);
    } else if (roll < 0.85) {
      assert.equal(treap.erase(key), reference.delete(key));
    } else {
      const [l, r] = treap.split(key);
      assertTreapInvariants(treap, l);
      assertTreapInvariants(treap, r);
      treap.root = treap.merge(l, r);
    }

    assertTreapInvariants(treap);
    const expectedKeys = [...reference.keys()].sort((a, b) => a - b);
    assert.deepEqual(treap.inOrder().map((n) => n.key), expectedKeys);
    if (expectedKeys.length > 0) {
      const rank = Math.floor(rng() * expectedKeys.length) + 1;
      assert.equal(treap.kthElement(rank), expectedKeys[rank - 1]);
    }
  }

  const bulk = new PodcastAudioStreamTreap({ rng: createSeededRng(314159) });
  for (let i = 0; i < 500; i += 1) bulk.insert(i);
  const stats = assertTreapInvariants(bulk);
  assert.equal(stats.nodeCount, 500);
  assert.ok(stats.height <= 30, `Expected logarithmic height for n=500, got ${stats.height}`);
});

test('handles equal priorities, empty merge, invalid inputs, and timestamp formatting', () => {
  const treap = new PodcastAudioStreamTreap();
  for (const k of [10, 20, 30, 40, 50]) {
    treap.insert(k, 50);
  }
  assertTreapInvariants(treap);
  assert.equal(treap.merge(null, null), null);
  assert.equal(treap.merge(treap.root, null), treap.root);
  assert.equal(treap.merge(null, treap.root), treap.root);

  assert.throws(() => new PodcastAudioStreamTreap({ heapMode: 'median' }), RangeError);
  assert.throws(() => new PodcastAudioStreamTreap({ rng: 'bad' }), TypeError);
  assert.throws(() => treap.insert(Number.NaN, 1), TypeError);
  assert.throws(() => treap.insert(10, Number.POSITIVE_INFINITY), TypeError);
  assert.throws(() => treap.insert('10', 1), TypeError);
  assert.throws(() => treap.erase(Number.NaN), TypeError);
  assert.throws(() => treap.split(Number.NEGATIVE_INFINITY), TypeError);
  assert.throws(() => treap.setHeapMode('avg'), RangeError);

  assert.equal(formatTimestamp(0), '00:00');
  assert.equal(formatTimestamp(45), '00:45');
  assert.equal(formatTimestamp(680), '11:20');
  assert.equal(formatTimestamp(3665), '1:01:05');
  assert.equal(formatTimestamp(12.5), '00:12.5');
  assert.equal(formatTimestamp(59.96), '01:00');
  assert.equal(formatTimestamp(-0.01), '00:00');
  assert.equal(formatTimestamp(-5), '-00:05');
  assert.equal(formatTimestamp(Number.NaN), '—');
});

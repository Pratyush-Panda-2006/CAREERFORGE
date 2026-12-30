import test from 'node:test';
import assert from 'node:assert/strict';
import { FestivalHubTreap, TreapNode, FESTIVAL_PRESET } from './treap-randomized.js';

function createSeededRng(seed = 202607897) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function assertInvariants(treap, root = treap.root) {
  const report = treap.verifyInvariants(root);
  assert.equal(report.valid, true, `Invariant error(s): ${report.errors.join('; ')}`);
  return report;
}

test('empty treap defaults and null-safe operations', () => {
  const treap = new FestivalHubTreap();
  assert.equal(treap.size, 0);
  assert.equal(treap.height, 0);
  assert.equal(treap.root, null);
  assert.equal(treap.find(42), null);
  assert.equal(treap.kthElement(1), null);
  assert.equal(treap.kthNode(1), null);
  assert.equal(treap.rankOf(42), -1);
  assert.equal(treap.rangeCount(0, 100), 0);
  assert.equal(treap.erase(42), false);
  assert.deepEqual(treap.split(50), [null, null]);
  assert.equal(treap.merge(null, null), null);
  assertInvariants(treap);
});

test('constructor and input validation reject invalid arguments', () => {
  assert.throws(() => new FestivalHubTreap({ heapMode: 'median' }), RangeError);
  assert.throws(() => new FestivalHubTreap({ rng: 123 }), TypeError);

  const treap = new FestivalHubTreap({ rng: () => Number.NaN });
  assert.throws(() => treap.insert(10), TypeError);
  assert.throws(() => treap.insert(Number.NaN, 50), TypeError);
  assert.throws(() => treap.insert(10, Number.POSITIVE_INFINITY), TypeError);
  assert.throws(() => treap.erase(Number.NEGATIVE_INFINITY), TypeError);
  assert.throws(() => treap.split(Number.NaN), TypeError);
  assert.throws(() => treap.find(Number.NaN), TypeError);
  assert.throws(() => treap.setHeapMode('invalid'), RangeError);
});

test('BST, Max-Heap, and subtree-size invariants hold through inserts, updates, and erases', () => {
  const treap = new FestivalHubTreap();
  for (const item of FESTIVAL_PRESET) {
    const res = treap.insert(item.key, item.priority, item.label);
    assert.equal(res.updated, false);
    assertInvariants(treap);
  }

  assert.equal(treap.size, FESTIVAL_PRESET.length);
  assert.equal(treap.root.key, 475);
  assert.equal(treap.root.priority, 96);

  // Updating priority preserves existing label and unique size.
  const upd = treap.insert(218, 99);
  assert.equal(upd.updated, true);
  assert.equal(upd.label, 'MAIN-VIP');
  assert.equal(treap.size, FESTIVAL_PRESET.length);
  assert.equal(treap.root.key, 218);
  assertInvariants(treap);

  // Replacing label explicitly updates it.
  const updLabel = treap.insert(218, 99, 'STAGE-0');
  assert.equal(updLabel.label, 'STAGE-0');

  // Erase root, interior, leaf, and absent keys.
  assert.equal(treap.erase(218), true);
  assert.equal(treap.size, FESTIVAL_PRESET.length - 1);
  assertInvariants(treap);

  assert.equal(treap.erase(99999), false);
  assert.equal(treap.size, FESTIVAL_PRESET.length - 1);
  assertInvariants(treap);

  for (const key of [475, 104, 960, 590, 712, 340, 845]) {
    assert.equal(treap.erase(key), true);
    assertInvariants(treap);
  }
  assert.equal(treap.size, 0);
  assert.equal(treap.root, null);
});

test('Min-Heap mode and runtime mode switching preserve entries and restore heap order', () => {
  const treap = new FestivalHubTreap({ heapMode: 'min' });
  for (const [k, p, lbl] of [
    [40, 55, 'A'],
    [10, 14, 'B'],
    [70, 32, 'C'],
    [25, 3, 'D'],
    [55, 19, 'E'],
  ]) {
    treap.insert(k, p, lbl);
  }

  assert.equal(treap.root.key, 25);
  assertInvariants(treap);

  // Switching to max-heap promotes priority 55 (key 40) without losing entries or inflating insert stats.
  const insertsBeforeSwitch = treap.stats.inserts;
  treap.setHeapMode('max');
  assert.equal(treap.stats.inserts, insertsBeforeSwitch);
  assert.equal(treap.root.key, 40);
  assert.equal(treap.size, 5);
  assert.deepEqual(treap.inOrder().map((n) => n.key), [10, 25, 40, 55, 70]);
  assertInvariants(treap);

  // Switching to the same mode is a safe no-op.
  assert.equal(treap.setHeapMode('max'), 'max');
  assertInvariants(treap);
});

test('exact key splitting avoids floating-point epsilon hazards and normalizes -0', () => {
  const treap = new FestivalHubTreap({ rng: createSeededRng(42) });
  const keys = [1.0, 1.0 + 1e-12, 1.0 - 1e-12, -1e12, -0, 1e16, 1e16 + 4];
  keys.forEach((k) => treap.insert(k));

  assert.equal(treap.size, keys.length);
  assert.ok(Object.is(treap.find(0).key, 0));
  assertInvariants(treap);

  assert.equal(treap.erase(1.0), true);
  assert.equal(treap.find(1.0), null);
  assert.ok(treap.find(1.0 + 1e-12));
  assert.ok(treap.find(1.0 - 1e-12));
  assert.equal(treap.size, keys.length - 1);
  assertInvariants(treap);
});

test('split and merge preserve roundtrip parity across every boundary position', () => {
  const keys = [10, 20, 30, 40, 50, 60];
  const thresholds = [-5, 10, 25, 30, 60, 999];

  for (const t of thresholds) {
    const treap = new FestivalHubTreap({ rng: createSeededRng(7897) });
    keys.forEach((k, idx) => treap.insert(k, (idx * 29 + 13) % 97, `SLOT-${idx}`));
    const snapshot = treap.inOrder();

    const preview = treap.inspectSplit(t);
    const [left, right] = treap.split(t);

    // Root is detached while split is live.
    assert.equal(treap.root, null);
    assert.equal(treap.size, 0);

    const leftCheck = assertInvariants(treap, left);
    const rightCheck = assertInvariants(treap, right);

    const leftKeys = treap.inOrder(left).map((n) => n.key);
    const rightKeys = treap.inOrder(right).map((n) => n.key);

    assert.ok(leftKeys.every((k) => k <= t));
    assert.ok(rightKeys.every((k) => k > t));
    assert.equal(leftCheck.nodeCount, preview.leftCount);
    assert.equal(rightCheck.nodeCount, preview.rightCount);
    assert.deepEqual(leftKeys, preview.leftKeys);
    assert.deepEqual(rightKeys, preview.rightKeys);
    assert.equal(leftKeys.length + rightKeys.length, snapshot.length);

    treap.root = treap.merge(left, right);
    assertInvariants(treap);
    assert.deepEqual(treap.inOrder(), snapshot);
  }
});

test('merge rejects overlapping or self-referential treaps', () => {
  const treap = new FestivalHubTreap();
  const a = new TreapNode(20, 50, 'A');
  const b = new TreapNode(10, 60, 'B');
  assert.throws(() => treap.merge(a, b), RangeError);
  assert.throws(() => treap.merge(a, new TreapNode(20, 40, 'DUP')), RangeError);
  assert.throws(() => treap.merge(a, a), RangeError);
});

test('kthElement, kthNode, rankOf, and rangeCount match sorted reference', () => {
  const treap = new FestivalHubTreap({ rng: createSeededRng(1337) });
  const keys = [90, 15, 65, 35, 5, 80, 45, 25, 75, 55];
  keys.forEach((k, i) => treap.insert(k, (i * 19 + 7) % 89, `P-${k}`));

  const sorted = [...keys].sort((a, b) => a - b);
  sorted.forEach((expectedKey, idx) => {
    const rank = idx + 1;
    assert.equal(treap.kthElement(rank), expectedKey);
    assert.equal(treap.kthNode(rank).rank, rank);
    assert.equal(treap.kthNode(rank).label, `P-${expectedKey}`);
    assert.equal(treap.rankOf(expectedKey), rank);
  });

  // Out-of-bounds and non-integer inputs return null / -1.
  for (const bad of [0, -1, sorted.length + 1, 1.5, Number.NaN, '1']) {
    assert.equal(treap.kthElement(bad), null);
    assert.equal(treap.kthNode(bad), null);
  }
  assert.equal(treap.rankOf(999), -1);

  assert.equal(treap.rangeCount(25, 75), 6);
  assert.equal(treap.rangeCount(5, 90), 10);
  assert.equal(treap.rangeCount(75, 25), 0);
  assert.equal(treap.rangeCount(100, 200), 0);
});

test('randomized differential fuzz test matches Map reference over 450 operations', () => {
  const rng = createSeededRng(9001);
  const treap = new FestivalHubTreap({ heapMode: 'max', rng });
  const ref = new Map();

  for (let step = 0; step < 450; step += 1) {
    const op = rng();
    const key = Math.floor(rng() * 140) - 20;

    if (op < 0.45) {
      const prio = Math.floor(rng() * 1000);
      const label = `F-${step}`;
      const res = treap.insert(key, prio, label);
      assert.equal(res.updated, ref.has(key));
      ref.set(key, { key, priority: prio, label });
    } else if (op < 0.72) {
      const removed = treap.erase(key);
      assert.equal(removed, ref.delete(key));
    } else if (op < 0.86) {
      const [left, right] = treap.split(key);
      assertInvariants(treap, left);
      assertInvariants(treap, right);
      assert.ok(treap.inOrder(left).every((n) => n.key <= key));
      assert.ok(treap.inOrder(right).every((n) => n.key > key));
      treap.root = treap.merge(left, right);
    } else if (op < 0.94 && ref.size > 0) {
      const sortedKeys = [...ref.keys()].sort((a, b) => a - b);
      const k = Math.floor(rng() * sortedKeys.length) + 1;
      assert.equal(treap.kthElement(k), sortedKeys[k - 1]);
      const lo = sortedKeys[0];
      const hi = sortedKeys[Math.floor(rng() * sortedKeys.length)];
      const expectedCount = sortedKeys.filter((x) => x >= lo && x <= hi).length;
      assert.equal(treap.rangeCount(lo, hi), expectedCount);
    } else {
      treap.setHeapMode(treap.heapMode === 'max' ? 'min' : 'max');
    }

    assertInvariants(treap);
    assert.equal(treap.size, ref.size);
    const expectedKeys = [...ref.keys()].sort((a, b) => a - b);
    assert.deepEqual(treap.inOrder().map((n) => n.key), expectedKeys);
  }
});

test('scale balance (1,500 random keys) stays O(log n) in both heap modes', () => {
  for (const mode of ['max', 'min']) {
    const rng = createSeededRng(mode === 'max' ? 5150 : 6260);
    const treap = new FestivalHubTreap({ heapMode: mode, rng });
    const n = 1500;

    for (let i = 1; i <= n; i += 1) {
      treap.insert(i);
    }

    const report = assertInvariants(treap);
    assert.equal(report.nodeCount, n);
    assert.ok(
      report.height < 4.5 * Math.log2(n),
      `Expected O(log n) height for n=${n} (${mode}-heap), got ${report.height}`,
    );
    assert.equal(treap.kthElement(1), 1);
    assert.equal(treap.kthElement(750), 750);
    assert.equal(treap.kthElement(n), n);
  }
});

test('iterative split, merge, and invariant audit avoid stack overflow on degenerate chains', () => {
  const treap = new FestivalHubTreap({ heapMode: 'max' });
  const n = 1200;
  for (let i = 1; i <= n; i += 1) {
    // Strictly decreasing priorities force a right-skewed chain of height n.
    treap.insert(i, n - i + 1);
  }

  const report = assertInvariants(treap);
  assert.equal(report.nodeCount, n);
  assert.equal(report.height, n);

  const [left, right] = treap.split(600);
  assert.equal(assertInvariants(treap, left).nodeCount, 600);
  assert.equal(assertInvariants(treap, right).nodeCount, 600);

  treap.root = treap.merge(left, right);
  assert.equal(assertInvariants(treap).nodeCount, n);
});

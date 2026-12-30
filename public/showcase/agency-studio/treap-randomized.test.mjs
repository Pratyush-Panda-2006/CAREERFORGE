import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AgencyStudioTreap,
  AGENCY_STUDIO_PRESETS,
  createSeededRng,
  snapshotsEqual,
} from './treap-randomized.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function assertValidTreap(treap, context = '') {
  const report = treap.validateInvariants();
  assert.equal(
    report.valid,
    true,
    `${context ? `${context}: ` : ''}Invariant failure(s): ${report.violations.join(' | ')}`
  );
  assert.equal(report.bstValid, true);
  assert.equal(report.heapValid, true);
  assert.equal(report.sizeValid, true);
  assert.equal(report.acyclic, true);
  assert.equal(report.count, treap.size);
  return report;
}

test('empty treap handles all queries, erase, kthElement, split, merge, and layout safely', () => {
  const treap = new AgencyStudioTreap();
  assert.equal(treap.size, 0);
  assert.equal(treap.isEmpty, true);
  assert.equal(treap.root, null);
  assert.equal(treap.height(), 0);
  assert.equal(treap.expectedHeight(), 0);
  assert.equal(treap.min(), null);
  assert.equal(treap.max(), null);
  assert.equal(treap.find(42), null);
  assert.equal(treap.has(42), false);
  assert.equal(treap.rankOf(42), -1);
  assert.equal(treap.rangeCount(0, 100), 0);
  assert.deepEqual(treap.rangeQuery(0, 100), []);
  assert.equal(treap.kthElement(0), null);
  assert.equal(treap.kthElement(1, { oneIndexed: true }), null);
  assert.equal(treap.erase(42), false);
  assert.deepEqual(treap.inOrder(), []);
  assert.deepEqual(treap.preOrder(), []);
  assert.equal(treap.computeLayout().nodes.length, 0);
  assertValidTreap(treap, 'empty');

  const { left, right } = treap.split(42);
  assert.equal(left.size, 0);
  assert.equal(right.size, 0);
  const merged = treap.merge(left, right);
  assert.equal(merged.size, 0);
  assertValidTreap(merged, 'merged empty');
});

test('max-heap treap preserves BST, heap, and size invariants across inserts, reprioritization, and deletions', () => {
  const treap = new AgencyStudioTreap({ heapMode: 'max' });
  for (const item of AGENCY_STUDIO_PRESETS) {
    const res = treap.insert(item.key, item.priority, item.value);
    assert.equal(res.inserted, true);
    assert.equal(res.updated, false);
    assertValidTreap(treap, `insert ${item.key}`);
  }

  assert.equal(treap.size, AGENCY_STUDIO_PRESETS.length);
  assert.equal(treap.root.key, 42);
  assert.equal(treap.root.priority, 94);
  assert.equal(treap.min().key, 11);
  assert.equal(treap.max().key, 84);

  // Explicit 0 and negative priorities must never fall back to random
  treap.insert(5, 0, 'Zero Priority Token');
  treap.insert(-12, -30, 'Negative Priority Token');
  assert.equal(treap.find(5).priority, 0);
  assert.equal(treap.find(-12).priority, -30);
  assertValidTreap(treap, 'zero and negative priorities');

  // Reprioritize existing key UP to root while preserving value when omitted
  const promote = treap.insert(11, 200);
  assert.equal(promote.inserted, false);
  assert.equal(promote.updated, true);
  assert.equal(treap.root.key, 11);
  assert.equal(treap.root.priority, 200);
  assert.equal(treap.root.value, 'Brand Type Scale');
  assertValidTreap(treap, 'promote to root');

  // Reprioritize root DOWN below other nodes
  const demote = treap.insert(11, 5);
  assert.equal(demote.updated, true);
  assert.notEqual(treap.root.key, 11);
  assert.equal(treap.find(11).priority, 5);
  assertValidTreap(treap, 'demote from root');

  // Erase root, interior node, leaf, and absent key
  const rootKey = treap.root.key;
  assert.equal(treap.erase(rootKey), true);
  assertValidTreap(treap, 'erase root');
  assert.equal(treap.erase(53), true);
  assertValidTreap(treap, 'erase interior');
  assert.equal(treap.erase(-12), true);
  assertValidTreap(treap, 'erase leaf');
  assert.equal(treap.erase(9999), false);
  assert.equal(treap.has(rootKey), false);
  assert.equal(treap.has(53), false);
  assert.equal(treap.has(-12), false);
  assert.equal(treap.size, AGENCY_STUDIO_PRESETS.length - 1);
});

test('min-heap treap enforces parent priority <= child priority and mode switching rebuilds cleanly', () => {
  const treap = new AgencyStudioTreap({ heapMode: 'min' });
  const pairs = [
    [10, 50],
    [20, 12],
    [30, 88],
    [40, 3],
    [50, 33],
    [60, 19],
    [70, 77],
  ];
  for (const [k, p] of pairs) {
    treap.insert(k, p, `n-${k}`);
    assertValidTreap(treap, `min insert ${k}`);
  }
  assert.equal(treap.root.key, 40);
  assert.equal(treap.root.priority, 3);

  treap.setHeapMode('max');
  assert.equal(treap.heapMode, 'max');
  assert.equal(treap.root.key, 30);
  assert.equal(treap.root.priority, 88);
  assert.equal(treap.size, pairs.length);
  assertValidTreap(treap, 'switched to max');

  treap.setHeapMode('min');
  assert.equal(treap.root.key, 40);
  assert.equal(treap.root.priority, 3);
  assertValidTreap(treap, 'switched back to min');
});

test('split and merge preserve BST/heap invariants and exact roundtrip parity across all boundaries', () => {
  for (const heapMode of ['max', 'min']) {
    const treap = new AgencyStudioTreap({ heapMode });
    for (const item of AGENCY_STUDIO_PRESETS) {
      treap.insert(item.key, item.priority, item.value);
    }
    const originalOrder = treap.inOrder();
    const originalSnapshot = treap.toSnapshot();
    const thresholds = [-10, 11, 18, 25, 42, 67, 84, 200];

    for (const inclusive of [false, true]) {
      for (const threshold of thresholds) {
        const { left, right } = treap.split(threshold, { inclusive });
        assertValidTreap(left, `${heapMode} left split(${threshold}, inc=${inclusive})`);
        assertValidTreap(right, `${heapMode} right split(${threshold}, inc=${inclusive})`);

        // Non-destructive guarantee on source treap
        assert.equal(treap.size, originalOrder.length);
        assert.equal(snapshotsEqual(treap.toSnapshot(), originalSnapshot), true);

        for (const entry of left.inOrder()) {
          assert.equal(inclusive ? entry.key <= threshold : entry.key < threshold, true);
        }
        for (const entry of right.inOrder()) {
          assert.equal(inclusive ? entry.key > threshold : entry.key >= threshold, true);
        }

        const merged = treap.merge(left, right);
        assertValidTreap(merged, `${heapMode} merged(${threshold}, inc=${inclusive})`);
        assert.deepEqual(merged.inOrder(), originalOrder);
        // Unique priorities guarantee unique Cartesian tree topology
        assert.equal(snapshotsEqual(merged.toSnapshot(), originalSnapshot), true);

        // Static merge wrapper produces identical result
        const staticMerged = AgencyStudioTreap.merge(left, right);
        assert.equal(snapshotsEqual(staticMerged.toSnapshot(), originalSnapshot), true);
      }
    }
  }
});

test('split-merge roundtrip remains valid and order-exact with duplicate priorities', () => {
  const treap = new AgencyStudioTreap({ heapMode: 'max' });
  const keys = [5, 10, 15, 20, 25, 30, 35];
  for (const k of keys) {
    treap.insert(k, 50, `tied-${k}`);
  }
  const originalOrder = treap.inOrder();
  const { left, right } = treap.split(20);
  assertValidTreap(left, 'tied left');
  assertValidTreap(right, 'tied right');

  const merged = treap.merge(left, right);
  assertValidTreap(merged, 'tied merged');
  assert.deepEqual(merged.inOrder(), originalOrder);
});

test('kthElement, kthElementWithPath, rankOf, and range queries match sorted oracle', () => {
  const treap = new AgencyStudioTreap({ heapMode: 'max', rng: createSeededRng(777) });
  const keys = [45, 12, 88, 3, 27, 64, 91, 19, 52, 73, 6, 39];
  for (const k of keys) {
    treap.insert(k, undefined, `item-${k}`);
  }
  const sorted = [...keys].sort((a, b) => a - b);

  for (let i = 0; i < sorted.length; i += 1) {
    const zeroHit = treap.kthElement(i);
    assert.equal(zeroHit.key, sorted[i]);
    assert.equal(zeroHit.index, i);
    assert.equal(zeroHit.rank, i + 1);

    const oneHit = treap.kthElement(i + 1, { oneIndexed: true });
    assert.equal(oneHit.key, sorted[i]);

    const trace = treap.kthElementWithPath(i);
    assert.equal(trace.found, true);
    assert.equal(trace.entry.key, sorted[i]);
    assert.equal(trace.path[trace.path.length - 1], sorted[i]);

    assert.equal(treap.rankOf(sorted[i]), i);
  }

  // Out-of-bounds and invalid ranks safely return null
  for (const badK of [-1, sorted.length, 1.5, NaN, Infinity, -Infinity, '2']) {
    assert.equal(treap.kthElement(badK), null);
  }
  assert.equal(treap.kthElement(0, { oneIndexed: true }), null);
  assert.equal(treap.kthElement(sorted.length + 1, { oneIndexed: true }), null);

  // Differential range count & query checks
  assert.equal(treap.rangeCount(19, 64), sorted.filter((x) => x >= 19 && x <= 64).length);
  assert.deepEqual(
    treap.rangeQuery(19, 64).map((x) => x.key),
    sorted.filter((x) => x >= 19 && x <= 64)
  );
  assert.equal(treap.rangeCount(80, 10), 0);
  assert.deepEqual(treap.rangeQuery(80, 10), []);

  // Delete several elements and re-verify k-th order statistics
  assert.equal(treap.erase(12), true);
  assert.equal(treap.erase(64), true);
  assert.equal(treap.erase(3), true);
  const remaining = sorted.filter((x) => ![12, 64, 3].includes(x));
  for (let i = 0; i < remaining.length; i += 1) {
    assert.equal(treap.kthElement(i).key, remaining[i]);
  }
  assertValidTreap(treap, 'after deletions');
});

test('input validation guards reject malformed keys, priorities, heapMode, and overlapping merge', () => {
  assert.throws(() => new AgencyStudioTreap({ heapMode: 'median' }), RangeError);
  assert.throws(() => new AgencyStudioTreap({ priorityRange: 1 }), RangeError);

  const treap = new AgencyStudioTreap();
  assert.throws(() => treap.insert(NaN, 10), TypeError);
  assert.throws(() => treap.insert(Infinity, 10), TypeError);
  assert.throws(() => treap.insert('42', 10), TypeError);
  assert.throws(() => treap.insert(null, 10), TypeError);
  assert.throws(() => treap.insert(10, NaN), TypeError);
  assert.throws(() => treap.insert(10, Infinity), TypeError);
  assert.throws(() => treap.split(NaN), TypeError);
  assert.equal(treap.erase(NaN), false);
  assert.equal(treap.erase(null), false);
  assert.equal(treap.has('42'), false);
  assert.equal(treap.find(undefined), null);

  const left = new AgencyStudioTreap({ heapMode: 'max' });
  const right = new AgencyStudioTreap({ heapMode: 'max' });
  left.insert(10, 50);
  left.insert(20, 40);
  right.insert(20, 30);
  assert.throws(() => treap.merge(left, right), RangeError);

  const minRight = new AgencyStudioTreap({ heapMode: 'min' });
  minRight.insert(30, 10);
  assert.throws(() => left.merge(left, minRight), RangeError);
});

test('randomized differential stress test maintains all invariants and logarithmic height', () => {
  const rng = createSeededRng(202607892);
  const treap = new AgencyStudioTreap({ heapMode: 'max', rng, priorityRange: 100000 });
  const oracle = new Map();

  for (let step = 0; step < 1200; step += 1) {
    const roll = rng();
    const key = Math.floor(rng() * 400) - 50;

    if (roll < 0.55) {
      const priority = Math.floor(rng() * 100000);
      const value = `v-${step}`;
      treap.insert(key, priority, value);
      oracle.set(key, { key, priority, value });
    } else if (roll < 0.8) {
      const erased = treap.erase(key);
      assert.equal(erased, oracle.delete(key));
    } else {
      const { left, right } = treap.split(key);
      const merged = treap.merge(left, right);
      assertValidTreap(merged, `stress split-merge step ${step}`);
      assert.deepEqual(
        merged.inOrder().map((e) => [e.key, e.priority, e.value]),
        treap.inOrder().map((e) => [e.key, e.priority, e.value])
      );
    }

    if (step % 100 === 0 || step === 1199) {
      assertValidTreap(treap, `stress step ${step}`);
      assert.equal(treap.size, oracle.size);
      const expectedSorted = [...oracle.values()].sort((a, b) => a.key - b.key);
      assert.deepEqual(
        treap.inOrder().map((e) => [e.key, e.priority, e.value]),
        expectedSorted.map((e) => [e.key, e.priority, e.value])
      );
      if (expectedSorted.length > 0) {
        const probe = Math.floor(rng() * expectedSorted.length);
        assert.equal(treap.kthElement(probe).key, expectedSorted[probe].key);
      }
    }
  }

  // Height stays within expected O(log n) bound on 500 random-priority keys
  const perfTreap = new AgencyStudioTreap({ heapMode: 'max', rng: createSeededRng(4242) });
  for (let i = 0; i < 500; i += 1) {
    perfTreap.insert(i, undefined, `p-${i}`);
  }
  const report = assertValidTreap(perfTreap, '500-node balance');
  assert.equal(report.height <= 4 * Math.log2(502), true, `Unexpectedly tall treap: ${report.height}`);

  // Layout produces finite non-overlapping coordinates for every node and edge
  const layout = perfTreap.computeLayout();
  assert.equal(layout.nodes.length, 500);
  assert.equal(layout.edges.length, 499);
  for (let i = 1; i < layout.nodes.length; i += 1) {
    assert.equal(layout.nodes[i].key > layout.nodes[i - 1].key, true);
    assert.equal(layout.nodes[i].x > layout.nodes[i - 1].x, true);
    assert.equal(Number.isFinite(layout.nodes[i].y), true);
  }
});

test('isolated showcase assets exist, wire up cleanly, and avoid unsafe DOM sinks', () => {
  const html = fs.readFileSync(path.join(__dirname, 'treap-randomized.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, 'treap-randomized.css'), 'utf8');
  const js = fs.readFileSync(path.join(__dirname, 'treap-randomized.js'), 'utf8');

  assert.match(html, /href="\.\/treap-randomized\.css"/);
  assert.match(html, /src="\.\/treap-randomized\.js"/);
  assert.match(html, /id="insert-key"/);
  assert.match(html, /id="erase-key"/);
  assert.match(html, /id="kth-input"/);
  assert.match(html, /id="split-key"/);
  assert.match(html, /id="treap-main-viz"/);

  assert.match(css, /\.node-key-badge/);
  assert.match(css, /\.node-prio-badge/);
  assert.match(css, /\.node-size-pill/);
  assert.match(css, /\.split-boundary-line/);

  assert.doesNotMatch(js, /\binnerHTML\b/);
  assert.doesNotMatch(js, /\bouterHTML\b/);
  assert.doesNotMatch(js, /\beval\s*\(/);
  assert.doesNotMatch(js, /\bnew\s+Function\b/);
});

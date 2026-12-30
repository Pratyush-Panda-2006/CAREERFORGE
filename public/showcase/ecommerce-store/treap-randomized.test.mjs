import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  EcommerceStoreTreap,
  ECOMMERCE_STORE_PRESETS,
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

test('empty treap handles queries, erase, kthElement, split, merge, and layout safely', () => {
  const treap = new EcommerceStoreTreap();
  assert.equal(treap.size, 0);
  assert.equal(treap.isEmpty, true);
  assert.equal(treap.root, null);
  assert.equal(treap.height(), 0);
  assert.equal(treap.expectedHeight(), 0);
  assert.equal(treap.min(), null);
  assert.equal(treap.max(), null);
  assert.equal(treap.find(420), null);
  assert.equal(treap.has(420), false);
  assert.equal(treap.rankOf(420), -1);
  assert.equal(treap.rangeCount(0, 1000), 0);
  assert.deepEqual(treap.rangeQuery(0, 1000), []);
  assert.equal(treap.kthElement(1), null);
  assert.equal(treap.kthElement(0, { oneIndexed: false }), null);
  assert.equal(treap.erase(420), false);
  assert.deepEqual(treap.inOrder(), []);
  assert.deepEqual(treap.preOrder(), []);
  assert.equal(treap.computeLayout().nodes.length, 0);
  assert.equal(treap.computeLayout({ splitThreshold: 420 }).splitX, null);
  assertValidTreap(treap, 'empty');

  const { left, right } = treap.split(420);
  assert.equal(left.size, 0);
  assert.equal(right.size, 0);
  const merged = treap.merge(left, right);
  assert.equal(merged.size, 0);
  assertValidTreap(merged, 'merged empty');
  assert.equal(treap.merge(null, null).size, 0);
});

test('max-heap treap enforces BST, heap, and size invariants across inserts, reprioritization, and deletes', () => {
  const treap = new EcommerceStoreTreap({ heapMode: 'max' });
  for (const item of ECOMMERCE_STORE_PRESETS) {
    const res = treap.insert(item.key, item.priority, item.value);
    assert.equal(res.inserted, true);
    assert.equal(res.updated, false);
    assertValidTreap(treap, `insert ${item.key}`);
  }

  assert.equal(treap.size, ECOMMERCE_STORE_PRESETS.length);
  assert.equal(treap.root.key, 420);
  assert.equal(treap.root.priority, 95);
  assert.equal(treap.min().key, 110);
  assert.equal(treap.max().key, 840);

  // Explicit zero and negative priorities must never fall back to random
  treap.insert(50, 0, 'Zero Priority SKU');
  treap.insert(-12, -30, 'Negative Priority SKU');
  assert.equal(treap.find(50).priority, 0);
  assert.equal(treap.find(-12).priority, -30);
  assertValidTreap(treap, 'zero and negative priorities');

  // Update label only without explicit priority preserves existing priority
  const labelUpdate = treap.insert(110, undefined, 'Keycap PBT Kit v2');
  assert.equal(labelUpdate.inserted, false);
  assert.equal(labelUpdate.updated, true);
  assert.equal(treap.find(110).priority, 49);
  assert.equal(treap.find(110).value, 'Keycap PBT Kit v2');
  assertValidTreap(treap, 'label-only update');

  // Promote existing key to root while preserving value when omitted
  const promote = treap.insert(110, 200);
  assert.equal(promote.inserted, false);
  assert.equal(promote.updated, true);
  assert.equal(treap.root.key, 110);
  assert.equal(treap.root.priority, 200);
  assert.equal(treap.root.value, 'Keycap PBT Kit v2');
  assertValidTreap(treap, 'promote to root');

  // Demote root below other nodes
  const demote = treap.insert(110, 5);
  assert.equal(demote.updated, true);
  assert.notEqual(treap.root.key, 110);
  assert.equal(treap.find(110).priority, 5);
  assertValidTreap(treap, 'demote from root');

  // Delete root, interior, leaf, and absent keys
  const rootKey = treap.root.key;
  assert.equal(treap.erase(rootKey), true);
  assertValidTreap(treap, 'erase root');
  assert.equal(treap.erase(530), true);
  assertValidTreap(treap, 'erase interior');
  assert.equal(treap.erase(-12), true);
  assertValidTreap(treap, 'erase leaf');
  assert.equal(treap.erase(99999), false);
  assert.equal(treap.has(rootKey), false);
  assert.equal(treap.has(530), false);
  assert.equal(treap.has(-12), false);
  assert.equal(treap.size, ECOMMERCE_STORE_PRESETS.length - 1);
});

test('min-heap treap enforces parent <= child priority and mode switch rebuilds cleanly', () => {
  const treap = new EcommerceStoreTreap({ heapMode: 'min' });
  const pairs = [
    [10, 50],
    [20, 12],
    [30, 88],
    [40, 3],
    [50, 33],
    [60, 19],
    [70, 7],
  ];
  for (const [k, p] of pairs) {
    treap.insert(k, p, `sku-${k}`);
    assertValidTreap(treap, `min insert ${k}`);
  }
  assert.equal(treap.root.key, 40);
  assert.equal(treap.root.priority, 3);

  treap.setHeapMode('max');
  assert.equal(treap.heapMode, 'max');
  assert.equal(treap.root.key, 30);
  assert.equal(treap.root.priority, 88);
  assertValidTreap(treap, 'switched to max');

  treap.setHeapMode('min');
  assert.equal(treap.root.key, 40);
  assert.equal(treap.root.priority, 3);
  assertValidTreap(treap, 'switched back to min');
});

test('randomized stress test maintains BST, heap, size invariants and Map parity', () => {
  const rng = createSeededRng(424242);
  const treap = new EcommerceStoreTreap({ heapMode: 'max', rng, priorityRange: 500 });
  const ref = new Map();

  for (let i = 0; i < 600; i += 1) {
    const key = Math.floor(rng() * 160) - 40;
    const roll = rng();

    if (roll < 0.35) {
      assert.equal(treap.erase(key), ref.delete(key));
    } else if (roll < 0.55 && ref.has(key)) {
      const nextP = Math.floor(rng() * 500);
      const res = treap.insert(key, nextP, `updated-${i}`);
      assert.equal(res.inserted, false);
      assert.equal(res.updated, true);
      ref.set(key, `updated-${i}`);
    } else {
      const res = treap.insert(key, undefined, `item-${i}`);
      assert.equal(res.inserted, !ref.has(key));
      ref.set(key, `item-${i}`);
    }

    if (i % 20 === 0 || i === 599) {
      assertValidTreap(treap, `stress step ${i}`);
      const sortedRef = [...ref.keys()].sort((a, b) => a - b);
      assert.deepEqual(treap.inOrder().map((e) => e.key), sortedRef);
      assert.equal(treap.size, ref.size);
    }
  }

  // Drain every node via root deletion
  while (!treap.isEmpty) {
    const rootKey = treap.root.key;
    assert.equal(treap.erase(rootKey), true);
    ref.delete(rootKey);
    assertValidTreap(treap, `drain ${rootKey}`);
  }
  assert.equal(ref.size, 0);
});

test('tied priorities produce canonical topology independent of insertion order', () => {
  const orders = [
    [10, 20, 30, 40, 50, 60],
    [60, 50, 40, 30, 20, 10],
    [30, 10, 50, 20, 60, 40],
    [40, 20, 60, 10, 30, 50],
  ];

  const snapshots = orders.map((order) => {
    const t = new EcommerceStoreTreap({ heapMode: 'max' });
    for (const key of order) {
      t.insert(key, 7, `k-${key}`);
    }
    assertValidTreap(t, `tied order ${order.join(',')}`);
    return t.toSnapshot();
  });

  for (let i = 1; i < snapshots.length; i += 1) {
    assert.equal(snapshotsEqual(snapshots[0], snapshots[i]), true);
  }
});

test('split and merge preserve exact roundtrip parity across every threshold including ties and decimals', () => {
  for (const mode of ['max', 'min']) {
    const treap = new EcommerceStoreTreap({ heapMode: mode });
    const entries = [
      [15, 7],
      [5, 7],
      [25, 19],
      [10, 3],
      [20.5, 7],
      [20.75, 12],
      [-4, 19],
      [35, 3],
    ];
    for (const [k, p] of entries) {
      treap.insert(k, p, `sku-${k}`);
    }
    assert.equal(treap.erase(10), true);

    const originalSnap = treap.toSnapshot();
    const expectedKeys = treap.inOrder().map((e) => e.key);
    const thresholds = [-10, -4, 0, 5, 15, 20.5, 20.6, 20.75, 25, 35, 100];

    for (const threshold of thresholds) {
      const { left, right } = treap.split(threshold);
      assertValidTreap(left, `${mode} split left @ ${threshold}`);
      assertValidTreap(right, `${mode} split right @ ${threshold}`);

      assert.deepEqual(
        left.inOrder().map((e) => e.key),
        expectedKeys.filter((k) => k <= threshold)
      );
      assert.deepEqual(
        right.inOrder().map((e) => e.key),
        expectedKeys.filter((k) => k > threshold)
      );

      // Original treap must remain unmutated (non-destructive split)
      assert.equal(snapshotsEqual(treap.toSnapshot(), originalSnap), true);

      // Rank equivalence across boundary
      expectedKeys.forEach((expectedKey, idx) => {
        const rank = idx + 1;
        const found =
          rank <= left.size
            ? left.kthElement(rank)
            : right.kthElement(rank - left.size);
        assert.equal(found.key, expectedKey);
      });

      // Merge must restore the exact canonical tree snapshot
      const merged = treap.merge(left, right);
      assertValidTreap(merged, `${mode} merged @ ${threshold}`);
      assert.equal(snapshotsEqual(merged.toSnapshot(), originalSnap), true);

      // Mutating partitions after merge must not affect merged result
      left.insert(-999, 100, 'isolated');
      assert.equal(merged.has(-999), false);
    }
  }
});

test('k-th order statistic queries match sorted keys across mutations and guard out-of-bounds ranks', () => {
  const rng = createSeededRng(987654);
  const treap = new EcommerceStoreTreap({ rng });

  for (let i = 0; i < 200; i += 1) {
    treap.insert(i * 2 - 50, undefined, `prod-${i}`);
  }
  assertValidTreap(treap, 'kth setup');

  const sorted = treap.inOrder().map((e) => e.key);
  for (let k = 1; k <= sorted.length; k += 1) {
    const hit = treap.kthElement(k);
    assert.ok(hit !== null);
    assert.equal(hit.key, sorted[k - 1]);
    assert.equal(hit.rank, k);
    assert.equal(treap.rankOf(hit.key), k);

    const zeroHit = treap.kthElement(k - 1, { oneIndexed: false });
    assert.equal(zeroHit.key, sorted[k - 1]);
  }

  for (const invalid of [0, -1, 1.5, NaN, Infinity, sorted.length + 1, '3']) {
    assert.equal(treap.kthElement(invalid), null);
  }

  // After deleting smallest and largest elements, ranks shift accurately
  assert.equal(treap.erase(-50), true);
  assert.equal(treap.erase(348), true);
  assert.equal(treap.kthElement(1).key, -48);
  assert.equal(treap.kthElement(treap.size).key, 346);
  assert.equal(treap.kthElement(treap.size + 1), null);
});

test('rangeQuery, rangeCount, clone independence, and computeLayout split metadata work accurately', () => {
  const treap = new EcommerceStoreTreap();
  for (const item of ECOMMERCE_STORE_PRESETS) {
    treap.insert(item.key, item.priority, item.value);
  }

  const range = treap.rangeQuery(200, 600);
  assert.deepEqual(range.map((e) => e.key), [290, 350, 420, 530]);
  assert.equal(treap.rangeCount(200, 600), 4);
  assert.equal(treap.rangeCount(600, 200), 0);
  assert.deepEqual(treap.rangeQuery(600, 200), []);

  const clone = treap.clone();
  clone.insert(999, 100, 'Clone Only');
  assert.equal(treap.has(999), false);
  assert.equal(clone.has(999), true);

  const layout = treap.computeLayout({ splitThreshold: 420 });
  assert.equal(layout.nodes.length, ECOMMERCE_STORE_PRESETS.length);
  assert.equal(layout.edges.length, ECOMMERCE_STORE_PRESETS.length - 1);
  assert.equal(typeof layout.splitX, 'number');

  const leftNodes = layout.nodes.filter((n) => n.partition === 'left');
  const rightNodes = layout.nodes.filter((n) => n.partition === 'right');
  assert.ok(leftNodes.every((n) => n.key <= 420));
  assert.ok(rightNodes.every((n) => n.key > 420));
  assert.ok(leftNodes[leftNodes.length - 1].x < layout.splitX);
  assert.ok(rightNodes[0].x > layout.splitX);
});

test('invalid arguments and incompatible/overlapping merges throw explicit errors', () => {
  assert.throws(() => new EcommerceStoreTreap({ heapMode: 'median' }), RangeError);
  assert.throws(() => new EcommerceStoreTreap({ rng: 42 }), TypeError);
  assert.throws(() => new EcommerceStoreTreap({ priorityRange: 0 }), RangeError);

  const maxTreap = new EcommerceStoreTreap({ heapMode: 'max' });
  assert.throws(() => maxTreap.insert(NaN, 10), TypeError);
  assert.throws(() => maxTreap.insert(undefined, 10), TypeError);
  assert.throws(() => maxTreap.insert(5, Infinity), TypeError);
  assert.throws(() => maxTreap.insert(5, 'high'), TypeError);

  maxTreap.insert(10, 50);
  maxTreap.insert(20, 40);

  const minTreap = new EcommerceStoreTreap({ heapMode: 'min' });
  minTreap.insert(30, 10);

  const overlapTreap = new EcommerceStoreTreap({ heapMode: 'max' });
  overlapTreap.insert(20, 30);
  overlapTreap.insert(30, 25);

  assert.throws(() => maxTreap.merge(maxTreap, minTreap), RangeError);
  assert.throws(() => maxTreap.merge(maxTreap, maxTreap), RangeError);
  assert.throws(() => maxTreap.merge(maxTreap, overlapTreap), RangeError);
  assert.throws(() => maxTreap.merge(/** @type {*} */ ({}), null), TypeError);
  assertValidTreap(maxTreap, 'after rejected calls');
});

test('companion HTML, CSS, and JS files satisfy isolated module contracts without unsafe HTML sinks', () => {
  const html = fs.readFileSync(path.join(__dirname, 'treap-randomized.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, 'treap-randomized.css'), 'utf8');
  const js = fs.readFileSync(path.join(__dirname, 'treap-randomized.js'), 'utf8');

  assert.match(html, /href="\.\/treap-randomized\.css"/);
  assert.match(html, /<script type="module" src="\.\/treap-randomized\.js"><\/script>/);
  assert.match(html, /id="treap-insert-btn"/);
  assert.match(html, /id="treap-erase-btn"/);
  assert.match(html, /id="treap-kth-btn"/);
  assert.match(html, /id="treap-split-btn"/);
  assert.match(html, /id="treap-merge-btn"/);
  assert.match(html, /id="treap-svg"/);

  assert.match(css, /\.badge-key-bg/);
  assert.match(css, /\.badge-pri-bg/);
  assert.match(css, /\.size-pill-bg/);
  assert.match(css, /\.split-boundary-line/);

  assert.match(js, /export class EcommerceStoreTreap/);
  assert.doesNotMatch(js, /\binnerHTML\b|\bouterHTML\b|\binsertAdjacentHTML\b|\bdocument\.write\b/);

  // Every DOM element ID referenced via el('...') in JS must exist in HTML
  const referencedIds = [...js.matchAll(/\bel\('([^']+)'\)/g)].map((m) => m[1]);
  assert.ok(referencedIds.length > 0);
  for (const id of referencedIds) {
    assert.match(html, new RegExp(`id="${id}"`), `Missing DOM element id="${id}" in HTML`);
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { CryptoExchangeProTreap, createSeededRng } from './treap-randomized.js';

function assertAllInvariants(treap) {
  const report = treap.validateInvariants();
  assert.equal(report.valid, true, `Invariant violation(s): ${report.violations.join('; ')}`);
  assert.equal(report.bstValid, true);
  assert.equal(report.heapValid, true);
  assert.equal(report.sizeValid, true);
  assert.equal(report.count, treap.size);
  return report;
}

test('empty treap handles queries, erase, kthElement, and split gracefully', () => {
  const treap = new CryptoExchangeProTreap();
  assert.equal(treap.size, 0);
  assert.equal(treap.isEmpty, true);
  assert.equal(treap.height(), 0);
  assert.equal(treap.min(), null);
  assert.equal(treap.max(), null);
  assert.equal(treap.find(100), null);
  assert.equal(treap.has(100), false);
  assert.equal(treap.rankOf(100), -1);
  assert.equal(treap.kthElement(0), null);
  assert.equal(treap.erase(100), false);
  assert.equal(treap.rangeCount(0, 100), 0);
  assert.deepEqual(treap.inOrder(), []);

  const { left, right } = treap.split(50);
  assert.equal(left.size, 0);
  assert.equal(right.size, 0);

  const merged = treap.merge(left, right);
  assert.equal(merged.size, 0);
  assertAllInvariants(merged);
});

test('max-heap treap preserves BST, heap, and size invariants across explicit inserts and erases', () => {
  const treap = new CryptoExchangeProTreap({ heapMode: 'max' });
  const entries = [
    [94100, 420],
    [94180, 780],
    [94250, 950],
    [94320, 610],
    [94400, 840],
    [94550, 890],
    [94620, 530],
    [94700, 710],
    [94820, 360],
  ];

  for (const [key, priority] of entries) {
    treap.insert(key, priority);
    assertAllInvariants(treap);
  }

  assert.equal(treap.size, entries.length);
  assert.equal(treap.root.key, 94250);
  assert.equal(treap.root.priority, 950);
  assert.equal(treap.min().key, 94100);
  assert.equal(treap.max().key, 94820);

  // Explicit priority 0 must not be ignored as falsy
  treap.insert(94050, 0);
  assert.equal(treap.find(94050).priority, 0);
  assertAllInvariants(treap);

  // Reprioritizing existing key moves it to the top when priority becomes max
  const upd = treap.insert(94820, 999);
  assert.equal(upd.updated, true);
  assert.equal(treap.root.key, 94820);
  assert.equal(treap.size, entries.length + 1);
  assertAllInvariants(treap);

  // Delete root, interior, leaf, and missing keys
  assert.equal(treap.erase(94820), true);
  assertAllInvariants(treap);
  assert.equal(treap.erase(94320), true);
  assertAllInvariants(treap);
  assert.equal(treap.erase(94050), true);
  assertAllInvariants(treap);
  assert.equal(treap.erase(999999), false);
  assert.equal(treap.size, entries.length - 2);
});

test('min-heap treap maintains parent priority <= child priority', () => {
  const treap = new CryptoExchangeProTreap({ heapMode: 'min' });
  const pairs = [
    [10, 50],
    [20, 12],
    [30, 88],
    [40, 5],
    [50, 33],
    [60, 19],
    [70, 77],
  ];

  for (const [k, p] of pairs) {
    treap.insert(k, p);
    assertAllInvariants(treap);
  }

  assert.equal(treap.root.key, 40);
  assert.equal(treap.root.priority, 5);
  assert.deepEqual(
    treap.inOrder().map((e) => e.key),
    [10, 20, 30, 40, 50, 60, 70]
  );

  // Split & merge preserve min-heap ordering too
  const { left, right } = treap.split(40);
  assertAllInvariants(left);
  assertAllInvariants(right);
  assert.equal(left.root.key, 20);
  assert.equal(right.root.key, 40);

  const merged = treap.merge(left, right);
  assertAllInvariants(merged);
  assert.equal(merged.root.key, 40);
  assert.deepEqual(merged.inOrder(), treap.inOrder());
});

test('split and merge preserve exact roundtrip parity across every boundary', () => {
  const rng = createSeededRng(1337);
  const treap = new CryptoExchangeProTreap({ heapMode: 'max', rng });
  for (let i = 0; i < 40; i++) {
    treap.insert(i * 5, undefined, `level-${i}`);
  }
  assertAllInvariants(treap);

  const baseline = treap.inOrder();
  const thresholds = [-100, 0, 1, 25, 50, 99, 100, 195, 500];

  for (const threshold of thresholds) {
    const { left, right } = treap.split(threshold);
    assertAllInvariants(left);
    assertAllInvariants(right);

    for (const item of left.inOrder()) {
      assert.ok(item.key < threshold, `Expected ${item.key} < ${threshold}`);
    }
    for (const item of right.inOrder()) {
      assert.ok(item.key >= threshold, `Expected ${item.key} >= ${threshold}`);
    }
    assert.equal(left.size + right.size, treap.size);

    const merged = treap.merge(left, right);
    assertAllInvariants(merged);
    assert.deepEqual(merged.inOrder(), baseline);
  }

  // Original treap remains unmodified because split is non-destructive
  assert.deepEqual(treap.inOrder(), baseline);
});

test('kthElement, rankOf, and rangeCount agree with sorted array across all positions', () => {
  const rng = createSeededRng(2026);
  const treap = new CryptoExchangeProTreap({ heapMode: 'max', rng });
  const keys = [42, 7, 19, 88, 3, 55, 61, 14, 92, 27, 73, 35, 68, 11, 49];

  for (const key of keys) {
    treap.insert(key);
  }
  assertAllInvariants(treap);

  const sorted = [...keys].sort((a, b) => a - b);
  for (let k = 0; k < sorted.length; k++) {
    const el = treap.kthElement(k);
    assert.ok(el !== null);
    assert.equal(el.key, sorted[k]);
    assert.equal(el.rank, k);
    assert.equal(treap.rankOf(sorted[k]), k);
  }

  assert.equal(treap.kthElement(-1), null);
  assert.equal(treap.kthElement(sorted.length), null);
  assert.equal(treap.kthElement(1.5), null);
  assert.equal(treap.rankOf(12345), -1);

  assert.equal(treap.rangeCount(14, 61), sorted.filter((k) => k >= 14 && k <= 61).length);
  assert.equal(treap.rangeCount(100, 10), 0);
  assert.equal(treap.rangeCount(-50, 200), sorted.length);
});

test('randomized stress test keeps height logarithmic and invariants intact', () => {
  const rng = createSeededRng(9001);
  const treap = new CryptoExchangeProTreap({ heapMode: 'max', rng });
  const reference = new Set();

  // Sequential + shuffled insertions (would degenerate a plain BST to height 250)
  for (let i = 0; i < 250; i++) {
    treap.insert(i);
    reference.add(i);
  }
  assertAllInvariants(treap);
  assert.equal(treap.size, 250);
  assert.ok(treap.height() <= 28, `Expected logarithmic height <= 28, got ${treap.height()}`);

  // Erase every odd key and insert new keys
  for (let i = 1; i < 250; i += 2) {
    assert.equal(treap.erase(i), true);
    reference.delete(i);
  }
  assertAllInvariants(treap);

  const expectedSorted = [...reference].sort((a, b) => a - b);
  assert.deepEqual(treap.inOrder().map((e) => e.key), expectedSorted);
  assert.equal(treap.kthElement(62).key, expectedSorted[62]);

  // Split, erase from left, merge back
  const { left, right } = treap.split(120);
  assertAllInvariants(left);
  assertAllInvariants(right);
  const merged = treap.merge(left, right);
  assertAllInvariants(merged);
  assert.deepEqual(merged.inOrder().map((e) => e.key), expectedSorted);
});

test('validation rejects invalid keys, mismatched heap modes, and overlapping merges', () => {
  assert.throws(() => new CryptoExchangeProTreap({ heapMode: 'median' }), RangeError);

  const maxTreap = new CryptoExchangeProTreap({ heapMode: 'max' });
  const minTreap = new CryptoExchangeProTreap({ heapMode: 'min' });

  assert.throws(() => maxTreap.insert(Number.NaN, 10), TypeError);
  assert.throws(() => maxTreap.insert(10, Number.POSITIVE_INFINITY), TypeError);
  assert.throws(() => maxTreap.merge(maxTreap, minTreap), RangeError);

  const left = new CryptoExchangeProTreap({ heapMode: 'max' });
  const right = new CryptoExchangeProTreap({ heapMode: 'max' });
  left.insert(50, 100);
  right.insert(50, 90);
  assert.throws(() => maxTreap.merge(left, right), RangeError);

  right.erase(50);
  right.insert(40, 90);
  assert.throws(() => maxTreap.merge(left, right), RangeError);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  LuxuryRealmsTreap,
  TreapNode,
  LUXURY_REALM_PRESETS,
  createSeededRng,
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

test('empty treap handles queries, erase, kthElement, split, and merge safely', () => {
  const treap = new LuxuryRealmsTreap();
  assert.equal(treap.size, 0);
  assert.equal(treap.isEmpty, true);
  assert.equal(treap.height(), 0);
  assert.equal(treap.expectedHeight(), 0);
  assert.equal(treap.min(), null);
  assert.equal(treap.max(), null);
  assert.equal(treap.find(100), null);
  assert.equal(treap.has(100), false);
  assert.equal(treap.rankOf(100), -1);
  assert.equal(treap.rangeCount(0, 500), 0);
  assert.equal(treap.kthElement(0), null);
  assert.equal(treap.kthElement(1, { oneIndexed: true }), null);
  assert.equal(treap.erase(100), false);
  assert.deepEqual(treap.inOrder(), []);
  assertValidTreap(treap, 'empty');

  const { left, right } = treap.split(42);
  assert.equal(left.size, 0);
  assert.equal(right.size, 0);

  const merged = treap.merge(left, right);
  assert.equal(merged.size, 0);
  assertValidTreap(merged, 'merged empty');
});

test('max-heap treap preserves BST, heap, and size invariants across insert, update, and erase', () => {
  const treap = new LuxuryRealmsTreap({ heapMode: 'max' });
  for (const preset of LUXURY_REALM_PRESETS) {
    const res = treap.insert(preset.key, preset.priority, preset.label);
    assert.equal(res.inserted, true);
    assert.equal(res.updated, false);
    assertValidTreap(treap, `after insert ${preset.key}`);
  }

  assert.equal(treap.size, LUXURY_REALM_PRESETS.length);
  assert.equal(treap.root.key, 690);
  assert.equal(treap.root.priority, 970);
  assert.equal(treap.min().key, 180);
  assert.equal(treap.max().key, 1050);

  // Explicit priority 0 and negative finite priority must be respected (not treated as falsy)
  treap.insert(50, 0, 'Zero Priority Entry');
  treap.insert(25, -15, 'Negative Priority Entry');
  assert.equal(treap.find(50).priority, 0);
  assert.equal(treap.find(25).priority, -15);
  assertValidTreap(treap, 'zero and negative priorities');

  // Reprioritizing existing key keeps label when value omitted and rebalances to root
  const updated = treap.insert(180, 1200);
  assert.equal(updated.inserted, false);
  assert.equal(updated.updated, true);
  assert.equal(treap.root.key, 180);
  assert.equal(treap.root.priority, 1200);
  assert.equal(treap.root.value, 'Kyoto Moss Ryokan');
  assertValidTreap(treap, 'after reprioritize to root');

  // Erase root, interior node, leaf, and absent key
  assert.equal(treap.erase(180), true);
  assertValidTreap(treap, 'erase root');
  assert.equal(treap.erase(600), true);
  assertValidTreap(treap, 'erase interior');
  assert.equal(treap.erase(25), true);
  assertValidTreap(treap, 'erase negative priority leaf');
  assert.equal(treap.erase(99999), false);
  assert.equal(treap.has(180), false);
  assert.equal(treap.has(600), false);
  assert.equal(treap.has(25), false);
  assert.equal(treap.size, LUXURY_REALM_PRESETS.length - 1);
});

test('min-heap treap enforces parent priority <= child priority across operations', () => {
  const treap = new LuxuryRealmsTreap({ heapMode: 'min' });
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
    assertValidTreap(treap, `min-heap insert ${k}`);
  }

  assert.equal(treap.root.key, 40);
  assert.equal(treap.root.priority, 5);

  const { left, right } = treap.split(40);
  assertValidTreap(left, 'min-heap split left');
  assertValidTreap(right, 'min-heap split right');
  assert.equal(left.root.key, 20);
  assert.equal(right.root.key, 40);

  const merged = treap.merge(left, right);
  assertValidTreap(merged, 'min-heap merge');
  assert.equal(merged.root.key, 40);
  assert.deepEqual(
    merged.inOrder().map((e) => e.key),
    [10, 20, 30, 40, 50, 60, 70]
  );
});

test('split and merge preserve roundtrip parity and remain non-destructive', () => {
  const treap = new LuxuryRealmsTreap({ heapMode: 'max', rng: createSeededRng(7977) });
  for (const item of LUXURY_REALM_PRESETS) {
    treap.insert(item.key, item.priority, item.label);
  }
  const originalEntries = treap.inOrder();
  const originalSnapshot = treap.toSnapshot();

  const thresholds = [-100, 180, 510, 550, 1050, 2000];
  for (const threshold of thresholds) {
    for (const inclusive of [false, true]) {
      const { left, right } = treap.split(threshold, { inclusive });
      assertValidTreap(left, `split(${threshold}, incl=${inclusive}) left`);
      assertValidTreap(right, `split(${threshold}, incl=${inclusive}) right`);

      for (const e of left.inOrder()) {
        assert.equal(inclusive ? e.key <= threshold : e.key < threshold, true);
      }
      for (const e of right.inOrder()) {
        assert.equal(inclusive ? e.key > threshold : e.key >= threshold, true);
      }
      assert.equal(left.size + right.size, treap.size);

      const merged = treap.merge(left, right);
      assertValidTreap(merged, `merge(${threshold}, incl=${inclusive})`);
      assert.deepEqual(
        merged.inOrder().map((e) => [e.key, e.priority, e.value]),
        originalEntries.map((e) => [e.key, e.priority, e.value])
      );
    }
  }

  // Original treap structure was never mutated by non-destructive split/merge
  assert.deepEqual(treap.toSnapshot(), originalSnapshot);
});

test('merge validates disjoint ordering, heap mode parity, and argument types', () => {
  const left = new LuxuryRealmsTreap({ heapMode: 'max' });
  const right = new LuxuryRealmsTreap({ heapMode: 'max' });
  left.insert(100, 50);
  left.insert(200, 80);
  right.insert(200, 40); // overlap at 200
  right.insert(300, 60);

  assert.throws(() => left.merge(left, right), RangeError);
  assert.throws(() => LuxuryRealmsTreap.merge(right, left), RangeError);

  const minTreap = new LuxuryRealmsTreap({ heapMode: 'min' });
  minTreap.insert(500, 10);
  assert.throws(() => left.merge(left, minTreap), RangeError);

  assert.throws(() => LuxuryRealmsTreap.merge('invalid', null), TypeError);
  assert.throws(() => LuxuryRealmsTreap.merge(null, {}), TypeError);
});

test('kthElement, rankOf, and rangeCount agree with sorted reference before and after erases', () => {
  const rng = createSeededRng(1337);
  const treap = new LuxuryRealmsTreap({ heapMode: 'max', rng });
  const keys = [75, 12, 99, 44, 6, 61, 83, 28, 53, 19, 91, 37];
  for (const k of keys) {
    treap.insert(k, undefined, `Realm-${k}`);
  }

  const verifyOrderStats = () => {
    const sorted = treap.inOrder().map((e) => e.key);
    for (let i = 0; i < sorted.length; i++) {
      const zeroIdx = treap.kthElement(i);
      const oneIdx = treap.kthElement(i + 1, { oneIndexed: true });
      assert.equal(zeroIdx.key, sorted[i]);
      assert.equal(zeroIdx.index, i);
      assert.equal(oneIdx.key, sorted[i]);
      assert.equal(treap.rankOf(sorted[i]), i);
    }
    assert.equal(treap.kthElement(-1), null);
    assert.equal(treap.kthElement(sorted.length), null);
    assert.equal(treap.kthElement(0, { oneIndexed: true }), null);
    assert.equal(treap.kthElement(sorted.length + 1, { oneIndexed: true }), null);
    assert.throws(() => treap.kthElement(1.5), TypeError);
    assert.equal(treap.rankOf(9999), -1);

    assert.equal(
      treap.rangeCount(20, 80),
      sorted.filter((k) => k >= 20 && k <= 80).length
    );
    assert.equal(treap.rangeCount(80, 20), 0);
  };

  verifyOrderStats();
  treap.erase(44);
  treap.erase(6);
  treap.erase(99);
  assertValidTreap(treap, 'after order stat erases');
  verifyOrderStats();
});

test('setHeapMode and reheapify preserve all entries and restore valid heap invariants', () => {
  const treap = new LuxuryRealmsTreap({ heapMode: 'max', rng: createSeededRng(555) });
  for (const item of LUXURY_REALM_PRESETS) {
    treap.insert(item.key, item.priority, item.label);
  }
  const expectedKeys = treap.inOrder().map((e) => e.key);

  treap.setHeapMode('min');
  assert.equal(treap.heapMode, 'min');
  assertValidTreap(treap, 'after switch to min-heap');
  assert.equal(treap.root.key, 940);
  assert.equal(treap.root.priority, 350);
  assert.deepEqual(treap.inOrder().map((e) => e.key), expectedKeys);

  treap.reheapify();
  assertValidTreap(treap, 'after reheapify');
  assert.deepEqual(treap.inOrder().map((e) => e.key), expectedKeys);

  treap.setHeapMode('max');
  assert.equal(treap.heapMode, 'max');
  assertValidTreap(treap, 'after switch back to max-heap');
  assert.deepEqual(treap.inOrder().map((e) => e.key), expectedKeys);
});

test('randomized stress test maintains all invariants across 500 mixed operations', () => {
  const rng = createSeededRng(202604);
  const treap = new LuxuryRealmsTreap({ heapMode: 'max', rng });
  const ref = new Map();

  for (let step = 0; step < 500; step++) {
    const roll = rng();
    const key = Math.floor(rng() * 120) - 20;

    if (roll < 0.55) {
      const priority = Math.floor(rng() * 10000);
      treap.insert(key, priority, `v${step}`);
      ref.set(key, priority);
    } else if (roll < 0.8) {
      const existed = ref.delete(key);
      assert.equal(treap.erase(key), existed);
    } else {
      const { left, right } = treap.split(key);
      assertValidTreap(left, `stress split left step ${step}`);
      assertValidTreap(right, `stress split right step ${step}`);
      const rejoined = treap.merge(left, right);
      assertValidTreap(rejoined, `stress merge step ${step}`);
      assert.equal(rejoined.size, ref.size);
    }

    assertValidTreap(treap, `stress step ${step}`);
    assert.equal(treap.size, ref.size);

    if (step % 25 === 0) {
      const sortedKeys = Array.from(ref.keys()).sort((a, b) => a - b);
      assert.deepEqual(treap.inOrder().map((e) => e.key), sortedKeys);
      if (sortedKeys.length > 0) {
        const idx = Math.floor(rng() * sortedKeys.length);
        assert.equal(treap.kthElement(idx).key, sortedKeys[idx]);
      }
    }
  }
});

test('ascending insertion of 1,000 keys stays logarithmically balanced', () => {
  const treap = new LuxuryRealmsTreap({ heapMode: 'max', rng: createSeededRng(9001) });
  for (let i = 1; i <= 1000; i++) {
    treap.insert(i);
  }
  const report = assertValidTreap(treap, '1000 ascending inserts');
  assert.equal(report.count, 1000);
  // Plain BST would have height 1000; randomized treap stays well under 3.5 * log2(1001) (~35)
  assert.ok(report.height < 35, `Expected balanced height < 35, got ${report.height}`);
});

test('validateInvariants catches corrupted BST, heap, or subtree size mutations', () => {
  const treap = new LuxuryRealmsTreap({ heapMode: 'max' });
  treap.insert(20, 100);
  treap.insert(10, 50);
  treap.insert(30, 60);

  // Corrupt subtree size
  treap.root.size = 99;
  const badSize = treap.validateInvariants();
  assert.equal(badSize.valid, false);
  assert.equal(badSize.sizeValid, false);
  treap.root.size = 3;

  // Corrupt heap priority
  treap.root.left.priority = 500;
  const badHeap = treap.validateInvariants();
  assert.equal(badHeap.valid, false);
  assert.equal(badHeap.heapValid, false);
  treap.root.left.priority = 50;

  // Corrupt BST ordering via direct TreapNode mutation
  treap.root.left = new TreapNode(999, 10);
  const badBst = treap.validateInvariants();
  assert.equal(badBst.valid, false);
  assert.equal(badBst.bstValid, false);
});

test('dedicated HTML wires isolated treap CSS, JS module, and required controls', () => {
  const html = fs.readFileSync(path.join(__dirname, 'treap-randomized.html'), 'utf8');
  assert.match(html, /href="\.\/treap-randomized\.css"/);
  assert.match(html, /src="\.\/treap-randomized\.js"/);
  assert.match(html, /id="insert-form"/);
  assert.match(html, /id="erase-btn"/);
  assert.match(html, /id="kth-form"/);
  assert.match(html, /id="split-input"/);
  assert.match(html, /id="merge-btn"/);
  assert.match(html, /id="tree-canvas"/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CybersecuritySentinelTreap,
  TreapNode,
  SENTINEL_THREAT_PRESETS,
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
  const treap = new CybersecuritySentinelTreap();
  assert.equal(treap.size, 0);
  assert.equal(treap.isEmpty, true);
  assert.equal(treap.height(), 0);
  assert.equal(treap.expectedHeight(), 0);
  assert.equal(treap.min(), null);
  assert.equal(treap.max(), null);
  assert.equal(treap.find(443), null);
  assert.equal(treap.has(443), false);
  assert.equal(treap.rankOf(443), -1);
  assert.equal(treap.rangeCount(0, 9999), 0);
  assert.equal(treap.kthElement(0), null);
  assert.equal(treap.kthElement(1, { oneIndexed: true }), null);
  assert.equal(treap.erase(443), false);
  assert.deepEqual(treap.inOrder(), []);
  assertValidTreap(treap, 'empty');

  const { left, right } = treap.split(443);
  assert.equal(left.size, 0);
  assert.equal(right.size, 0);

  const merged = treap.merge(left, right);
  assert.equal(merged.size, 0);
  assertValidTreap(merged, 'merged empty');
});

test('max-heap treap preserves BST, heap, and size invariants across insert, update, and erase', () => {
  const treap = new CybersecuritySentinelTreap({ heapMode: 'max' });
  for (const preset of SENTINEL_THREAT_PRESETS) {
    const res = treap.insert(preset.key, preset.priority, preset.value);
    assert.equal(res.inserted, true);
    assert.equal(res.updated, false);
    assertValidTreap(treap, `insert ${preset.key}`);
  }

  assert.equal(treap.size, SENTINEL_THREAT_PRESETS.length);
  assert.equal(treap.root.key, 443);
  assert.equal(treap.root.priority, 96);
  assert.equal(treap.min().key, 22);
  assert.equal(treap.max().key, 9200);

  // Explicit 0 and negative priorities must not be treated as missing/auto
  treap.insert(15, 0, 'Zero Priority Sensor');
  treap.insert(7, -25, 'Negative Priority Sensor');
  assert.equal(treap.find(15).priority, 0);
  assert.equal(treap.find(7).priority, -25);
  assertValidTreap(treap, 'zero and negative priorities');

  // Reprioritize existing key UP to root while preserving label when value omitted
  const promote = treap.insert(22, 150);
  assert.equal(promote.inserted, false);
  assert.equal(promote.updated, true);
  assert.equal(treap.root.key, 22);
  assert.equal(treap.root.priority, 150);
  assert.equal(treap.root.value, 'SSH Bastion · Auth Audit');
  assertValidTreap(treap, 'promote to root');

  // Reprioritize root DOWN below other nodes
  const demote = treap.insert(22, 10);
  assert.equal(demote.updated, true);
  assert.notEqual(treap.root.key, 22);
  assert.equal(treap.find(22).priority, 10);
  assertValidTreap(treap, 'demote from root');

  // Erase root, interior node, leaf, and absent key
  const rootKey = treap.root.key;
  assert.equal(treap.erase(rootKey), true);
  assertValidTreap(treap, 'erase root');
  assert.equal(treap.erase(5432), true);
  assertValidTreap(treap, 'erase interior');
  assert.equal(treap.erase(7), true);
  assertValidTreap(treap, 'erase negative leaf');
  assert.equal(treap.erase(65535), false);
  assert.equal(treap.has(rootKey), false);
  assert.equal(treap.has(5432), false);
  assert.equal(treap.has(7), false);
  assert.equal(treap.size, SENTINEL_THREAT_PRESETS.length - 1);
});

test('min-heap treap enforces parent priority <= child priority and mode switching', () => {
  const treap = new CybersecuritySentinelTreap({ heapMode: 'min' });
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
    treap.insert(k, p, `port-${k}`);
    assertValidTreap(treap, `min-heap insert ${k}`);
  }

  assert.equal(treap.root.key, 40);
  assert.equal(treap.root.priority, 5);

  treap.erase(40);
  assert.equal(treap.root.key, 20);
  assert.equal(treap.root.priority, 12);
  assertValidTreap(treap, 'min-heap erase root');

  // Switching to max-heap preserves all keys, priorities, and values
  const beforeKeys = treap.inOrder().map((n) => [n.key, n.priority, n.value]);
  treap.setHeapMode('max');
  assert.equal(treap.heapMode, 'max');
  assert.equal(treap.root.key, 30);
  assert.equal(treap.root.priority, 88);
  assert.deepEqual(
    treap.inOrder().map((n) => [n.key, n.priority, n.value]),
    beforeKeys
  );
  assertValidTreap(treap, 'after setHeapMode(max)');
});

test('split and merge preserve roundtrip parity and leave inputs untouched', () => {
  const treap = new CybersecuritySentinelTreap({ heapMode: 'max' });
  for (const preset of SENTINEL_THREAT_PRESETS) {
    treap.insert(preset.key, preset.priority, preset.value);
  }
  const snapshot = treap.inOrder();

  // Exclusive split at an existing key (443 goes to right)
  const excl = treap.split(443, { inclusive: false });
  assertValidTreap(excl.left, 'split exclusive left');
  assertValidTreap(excl.right, 'split exclusive right');
  assert.equal(excl.left.has(443), false);
  assert.equal(excl.right.has(443), true);
  assert.ok(excl.left.inOrder().every((n) => n.key < 443));
  assert.ok(excl.right.inOrder().every((n) => n.key >= 443));
  assert.equal(excl.left.size + excl.right.size, treap.size);

  // Original treap remains untouched
  assert.deepEqual(treap.inOrder(), snapshot);

  // Merge roundtrip parity (both instance and static merge)
  const merged = treap.merge(excl.left, excl.right);
  assertValidTreap(merged, 'merged exclusive');
  assert.deepEqual(merged.inOrder(), snapshot);

  const staticMerged = CybersecuritySentinelTreap.merge(excl.left, excl.right);
  assertValidTreap(staticMerged, 'static merged exclusive');
  assert.deepEqual(staticMerged.inOrder(), snapshot);

  // Inclusive split at 443 (443 goes to left)
  const incl = treap.split(443, { inclusive: true });
  assertValidTreap(incl.left, 'split inclusive left');
  assertValidTreap(incl.right, 'split inclusive right');
  assert.equal(incl.left.has(443), true);
  assert.equal(incl.right.has(443), false);
  assert.ok(incl.left.inOrder().every((n) => n.key <= 443));
  assert.ok(incl.right.inOrder().every((n) => n.key > 443));
  assert.deepEqual(treap.merge(incl.left, incl.right).inOrder(), snapshot);

  // Boundary splits below min and above max
  const allRight = treap.split(-100);
  assert.equal(allRight.left.size, 0);
  assert.equal(allRight.right.size, treap.size);
  assert.deepEqual(treap.merge(allRight.left, allRight.right).inOrder(), snapshot);

  const allLeft = treap.split(99999);
  assert.equal(allLeft.left.size, treap.size);
  assert.equal(allLeft.right.size, 0);
  assert.deepEqual(treap.merge(allLeft.left, allLeft.right).inOrder(), snapshot);
});

test('merge rejects overlapping key ranges and mismatched heap modes', () => {
  const left = new CybersecuritySentinelTreap({ heapMode: 'max' });
  const right = new CybersecuritySentinelTreap({ heapMode: 'max' });
  left.insert(10, 50);
  left.insert(30, 80);
  right.insert(25, 90);
  right.insert(40, 40);

  assert.throws(() => left.merge(left, right), RangeError);
  assert.throws(() => left.merge(right, left), RangeError);

  const minTreap = new CybersecuritySentinelTreap({ heapMode: 'min' });
  minTreap.insert(500, 1);
  assert.throws(() => left.merge(left, minTreap), RangeError);

  // Merging with null or raw TreapNode is supported when key-ordered
  const rawNode = new TreapNode(100, 99, 'raw');
  const mergedWithRaw = left.merge(left, rawNode);
  assertValidTreap(mergedWithRaw, 'merge with raw TreapNode');
  assert.equal(mergedWithRaw.size, 3);
  assert.equal(mergedWithRaw.max().key, 100);
});

test('kthElement, rankOf, and rangeCount match sorted reference array', () => {
  const rng = createSeededRng(202607972);
  const treap = new CybersecuritySentinelTreap({ heapMode: 'max', rng });
  const keys = [42, 7, 99, 13, 64, 1, 88, 25, 73, 50, 31, 120, -10];
  for (const k of keys) {
    treap.insert(k);
  }
  const sorted = [...keys].sort((a, b) => a - b);

  assert.equal(treap.kthElement(-1), null);
  assert.equal(treap.kthElement(sorted.length), null);
  assert.equal(treap.kthElement(1.5), null);
  assert.equal(treap.kthElement(0, { oneIndexed: true }), null);
  assert.equal(treap.kthElement(sorted.length + 1, { oneIndexed: true }), null);

  for (let i = 0; i < sorted.length; i++) {
    const zero = treap.kthElement(i);
    assert.equal(zero.key, sorted[i]);
    assert.equal(zero.rank, i);

    const one = treap.kthElement(i + 1, { oneIndexed: true });
    assert.equal(one.key, sorted[i]);
    assert.equal(one.rank, i + 1);

    assert.equal(treap.rankOf(sorted[i]), i);
  }

  assert.equal(treap.rankOf(9999), -1);
  assert.equal(treap.rangeCount(10, 80), sorted.filter((k) => k >= 10 && k <= 80).length);
  assert.equal(treap.rangeCount(80, 10), 0);
  assert.equal(treap.rangeCount(-100, 500), sorted.length);
  assertValidTreap(treap, 'after order queries');
});

test('randomized stress test maintains BST, heap, size invariants and balanced height', () => {
  const rng = createSeededRng(133742);
  const treap = new CybersecuritySentinelTreap({ heapMode: 'max', rng, maxPriority: 100000 });
  const ref = new Map();

  for (let step = 0; step < 300; step++) {
    const key = Math.floor(rng() * 180) - 40;
    const op = rng();

    if (op < 0.65) {
      const priority = Math.floor(rng() * 100000) - 500;
      treap.insert(key, priority, `ev-${step}`);
      ref.set(key, priority);
    } else if (op < 0.9) {
      const removed = treap.erase(key);
      assert.equal(removed, ref.delete(key));
    } else {
      const splitRes = treap.split(key, { inclusive: step % 2 === 0 });
      const merged = treap.merge(splitRes.left, splitRes.right);
      assertValidTreap(splitRes.left, `stress split L step ${step}`);
      assertValidTreap(splitRes.right, `stress split R step ${step}`);
      assertValidTreap(merged, `stress merge step ${step}`);
      assert.deepEqual(
        merged.inOrder().map((n) => n.key),
        treap.inOrder().map((n) => n.key)
      );
    }

    assertValidTreap(treap, `stress step ${step}`);
    assert.equal(treap.size, ref.size);
  }

  const sortedKeys = [...ref.keys()].sort((a, b) => a - b);
  assert.deepEqual(
    treap.inOrder().map((n) => n.key),
    sortedKeys
  );
  for (let i = 0; i < sortedKeys.length; i++) {
    assert.equal(treap.kthElement(i).key, sortedKeys[i]);
  }
  assert.ok(treap.height() <= Math.ceil(6 * Math.log2(treap.size + 2)));
});

test('validation rejects non-finite keys and invalid heap modes', () => {
  assert.throws(() => new CybersecuritySentinelTreap({ heapMode: 'median' }), TypeError);
  const treap = new CybersecuritySentinelTreap();
  assert.throws(() => treap.insert(NaN, 10), TypeError);
  assert.throws(() => treap.insert(10, Infinity), TypeError);
  assert.throws(() => treap.erase(-Infinity), TypeError);
  assert.throws(() => treap.split(NaN), TypeError);
  assert.throws(() => treap.find(NaN), TypeError);
});

test('clone, clear, randomizePriorities, and computeLayout work reliably', () => {
  const treap = new CybersecuritySentinelTreap({ heapMode: 'max', seed: 99 });
  for (const preset of SENTINEL_THREAT_PRESETS) {
    treap.insert(preset.key, preset.priority, preset.value);
  }

  const copy = treap.clone();
  copy.erase(443);
  assert.equal(treap.has(443), true);
  assert.equal(copy.has(443), false);
  assertValidTreap(treap, 'original after clone mutation');
  assertValidTreap(copy, 'clone after mutation');

  const layout = treap.computeLayout();
  assert.equal(layout.nodes.length, treap.size);
  assert.equal(layout.edges.length, treap.size - 1);

  treap.randomizePriorities();
  assert.equal(treap.size, SENTINEL_THREAT_PRESETS.length);
  assertValidTreap(treap, 'after randomizePriorities');

  treap.clear();
  assert.equal(treap.size, 0);
  assert.equal(treap.isEmpty, true);
});

test('dedicated showcase files exist and wire together without touching shared files', () => {
  const html = fs.readFileSync(path.join(__dirname, 'treap-randomized.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, 'treap-randomized.css'), 'utf8');
  const js = fs.readFileSync(path.join(__dirname, 'treap-randomized.js'), 'utf8');

  assert.match(html, /href="\.\/treap-randomized\.css"/);
  assert.match(html, /src="\.\/treap-randomized\.js"/);
  assert.match(html, /id="insert-form"/);
  assert.match(html, /id="kth-form"/);
  assert.match(html, /id="split-input"/);
  assert.match(html, /id="treap-canvas"/);

  assert.match(css, /\.node-badge-key/);
  assert.match(css, /\.node-badge-prio/);
  assert.match(css, /\.node-size-pill/);
  assert.match(css, /\.split-boundary-line/);

  assert.match(js, /export class CybersecuritySentinelTreap/);
});

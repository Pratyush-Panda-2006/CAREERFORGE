import test from 'node:test';
import assert from 'node:assert/strict';
import { SaasLaunchpadTreap as Treap } from './treap-randomized.js';

function verify(root, low = -Infinity, high = Infinity) {
  if (!root) return [];
  assert.ok(low < root.key && root.key < high);
  for (const child of [root.left, root.right]) {
    if (child) assert.ok(root.priority >= child.priority);
  }
  const keys = [...verify(root.left, low, root.key), root.key, ...verify(root.right, root.key, high)];
  assert.equal(root.size, keys.length);
  return keys;
}

test('mixed mutations preserve BST, max-heap and subtree sizes', () => {
  const tree = new Treap();
  const reference = new Set();
  for (let i = 0; i < 300; i++) {
    const key = (i * 37) % 101 - 50;
    if (i % 3 === 0) {
      assert.equal(tree.erase(key), reference.delete(key));
    } else {
      assert.equal(tree.insert(key, i % 17), !reference.has(key));
      reference.add(key);
    }
    assert.deepEqual(verify(tree.root), [...reference].sort((a, b) => a - b));
  }
  while (tree.root) {
    const key = tree.root.key;
    assert.ok(tree.erase(key));
    reference.delete(key);
    assert.deepEqual(verify(tree.root), [...reference].sort((a, b) => a - b));
  }
});

test('split and merge restore exact structure including ties and empty partitions', () => {
  const tree = new Treap();
  const keys = [-5, 0, 2, 7, 9];
  for (const key of keys) tree.insert(key, key % 2);
  const original = tree.root;
  for (const pivot of [-8, -5, 1, 2, 9, 10]) {
    const [left, right] = tree.split(pivot);
    assert.deepEqual(verify(left), keys.filter(k => k <= pivot));
    assert.deepEqual(verify(right), keys.filter(k => k > pivot));
    assert.deepEqual(tree.merge(left, right), original);
    assert.deepEqual(verify(tree.root), keys);
  }
});

test('random priorities and one-based rank queries match sorted keys', () => {
  const tree = new Treap();
  for (let i = 0; i < 1000; i++) tree.insert(i);
  assert.equal(tree.insert(2, 1000000), false);
  assert.equal(tree.size, 1000);
  verify(tree.root);
  for (let i = 1; i <= 1000; i++) assert.equal(tree.kthElement(i), i - 1);
  tree.erase(0);
  assert.equal(tree.kthElement(1), 1);
  for (const k of [0, -1, 1.5, 1000]) assert.equal(tree.kthElement(k), null);
});

test('empty operations and invalid merges leave the index intact', () => {
  const tree = new Treap();
  assert.deepEqual(tree.split(3), [null, null]);
  assert.equal(tree.merge(null, null), null);
  assert.equal(tree.kthElement(1), null);
  tree.insert(4, 0);
  assert.throws(() => tree.merge(tree.root, tree.root), RangeError);
  assert.throws(() => tree.insert(NaN), TypeError);
  assert.throws(() => tree.insert(5, Infinity), TypeError);
  assert.deepEqual(verify(tree.root), [4]);
});

test('rank lookup skips the left subtree and current key when descending right', () => {
  const tree = new Treap();
  for (const [key, priority] of [[4, 9], [2, 6], [8, 7], [6, 3]]) tree.insert(key, priority);
  const path = [];
  assert.equal(tree.kthElement(3, (...step) => path.push(step)), 6);
  assert.deepEqual(path, [[4, 3, 2], [8, 1, 2], [6, 1, 1]]);
});

test('threshold splits preserve decimal deployment times and independent partition roots', () => {
  const tree = new Treap();
  for (const value of [99.5, 30, 101, 99.75, 50]) tree.insert(value);
  const [lower, upper] = tree.split(99.5);
  tree.erase(30);
  tree.insert(45);
  assert.deepEqual(verify(lower), [30, 50, 99.5]);
  assert.deepEqual(verify(upper), [99.75, 101]);
  const restored = new Treap();
  restored.merge(lower, upper);
  assert.deepEqual(verify(restored.root), [30, 50, 99.5, 99.75, 101]);
  assert.equal(restored.kthElement(4), 99.75);
});

test('every split preserves ranks across the boundary after deletions', () => {
  const tree = new Treap();
  for (let i = 1; i <= 40; i++) tree.insert(i, (i * 13) % 41);
  for (let i = 3; i <= 40; i += 3) tree.erase(i);
  const expected = verify(tree.root);
  for (let threshold = 0; threshold <= 40; threshold++) {
    const [left, right] = tree.split(threshold);
    const lower = new Treap();
    const upper = new Treap();
    lower.merge(left, null);
    upper.merge(null, right);
    expected.forEach((value, i) => {
      const rank = i + 1;
      assert.equal(rank <= lower.size ? lower.kthElement(rank) :
        upper.kthElement(rank - lower.size), value);
    });
    assert.deepEqual(verify(tree.merge(left, right)), expected);
  }
});

test('tied priorities preserve deployment time ordering and duplicates cannot replace a deployment time', () => {
  const tree = new Treap();
  for (const key of [30, 10, 0, 20, -5]) tree.insert(key, 7);
  const original = tree.root;
  assert.equal(tree.insert(10, 99), false);
  assert.equal(tree.root, original);
  const [left, right] = tree.split(0);
  assert.deepEqual(verify(left), [-5, 0]);
  assert.deepEqual(verify(right), [10, 20, 30]);
  assert.deepEqual(tree.merge(left, right), original);
  assert.equal(tree.kthElement(2), 0);
});

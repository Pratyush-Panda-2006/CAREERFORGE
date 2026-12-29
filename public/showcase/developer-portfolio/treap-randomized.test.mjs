import test from 'node:test';
import assert from 'node:assert/strict';
import { DeveloperPortfolioTreap } from './treap-randomized.js';

function checkInvariants(node) {
  if (!node) return 0;
  let size = 1;
  if (node.left) {
    assert.ok(node.left.key <= node.key, 'BST left invariant');
    assert.ok(node.left.priority <= node.priority, 'Heap left invariant');
    size += checkInvariants(node.left);
  }
  if (node.right) {
    assert.ok(node.right.key >= node.key, 'BST right invariant');
    assert.ok(node.right.priority <= node.priority, 'Heap right invariant');
    size += checkInvariants(node.right);
  }
  assert.equal(node.size, size);
  return size;
}

test('DeveloperPortfolioTreap maintains BST/heap invariants, k-th order, and split-merge parity', () => {
  const t = new DeveloperPortfolioTreap();
  t.insert(30, 50);
  t.insert(10, 80);
  t.insert(20, 40);
  t.insert(50, 90);
  t.insert(40, 20);
  checkInvariants(t.root);
  assert.equal(t.kthElement(0), 10);
  assert.equal(t.kthElement(2), 30);
  assert.equal(t.kthElement(4), 50);
  t.erase(20);
  checkInvariants(t.root);
  assert.deepEqual(t.toSortedArray().map((n) => n.key), [10, 30, 40, 50]);
  const [l, r] = t.split(30);
  t.root = t.merge(l, r);
  checkInvariants(t.root);
  assert.deepEqual(t.toSortedArray().map((n) => n.key), [10, 30, 40, 50]);
});

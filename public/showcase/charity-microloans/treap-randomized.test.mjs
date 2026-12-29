import test from 'node:test';
import assert from 'node:assert/strict';
import { CharityMicroloansTreap } from './treap-randomized.js';

function checkInvariants(node) {
  if (!node) return;
  if (node.left) {
    assert.ok(node.left.key < node.key);
    assert.ok(node.left.priority <= node.priority);
    checkInvariants(node.left);
  }
  if (node.right) {
    assert.ok(node.right.key > node.key);
    assert.ok(node.right.priority <= node.priority);
    checkInvariants(node.right);
  }
}

test('BST + heap invariants and k-th order queries', () => {
  const t = new CharityMicroloansTreap();
  t.insert(30, 0.4);
  t.insert(10, 0.9);
  t.insert(50, 0.7);
  t.insert(20, 0.2);
  checkInvariants(t.root);
  assert.equal(t.kthElement(1), 10);
  assert.equal(t.kthElement(2), 20);
  assert.equal(t.kthElement(3), 30);
  assert.equal(t.kthElement(4), 50);
  t.erase(20);
  checkInvariants(t.root);
  assert.equal(t.kthElement(2), 30);
});

test('split and merge roundtrip parity', () => {
  const t = new CharityMicroloansTreap();
  for (const k of [5, 15, 25, 35, 45]) t.insert(k);
  const [l, r] = t.split(25);
  t.root = t.merge(l, r);
  assert.deepEqual(t.inOrder().map((n) => n.key), [5, 15, 25, 35, 45]);
});

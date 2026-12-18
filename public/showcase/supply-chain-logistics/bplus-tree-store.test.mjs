import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SupplyChainLogisticsBPlusTree } from './bplus-tree-store.js';

test('handles multi-level node splits and 1000+ key lookups accurately', () => {
  const tree = new SupplyChainLogisticsBPlusTree(4);
  for (let i = 1; i <= 1200; i += 1) {
    const k = (i * 37) % 1200;
    tree.insert(k, `val-${k}`);
  }
  assert.equal(tree.size, 1200);
  assert.ok(tree.getTreeLevels().length >= 4);
  for (let k = 0; k < 1200; k += 17) {
    assert.equal(tree.find(k), `val-${k}`);
  }
  assert.equal(tree.find(99999), null);
});

test('scans sorted leaf-chain slices inclusively', () => {
  const tree = new SupplyChainLogisticsBPlusTree(3);
  [40, 10, 20, 50, 30, 60].forEach((k) => tree.insert(k, k * 2));
  tree.insert(20, 999);
  assert.equal(tree.find(20), 999);
  assert.deepEqual(
    tree.rangeScan(15, 45).map((e) => [e.key, e.value]),
    [[20, 999], [30, 60], [40, 80]]
  );
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { CybersecuritySentinelBPlusTree } from './bplus-tree-store.js';

test('CybersecuritySentinelBPlusTree handles 1,000+ inserts, splits, exact lookups, and linked leaf range scans', () => {
  const tree = new CybersecuritySentinelBPlusTree(5);
  for (let i = 1; i <= 1200; i += 1) {
    tree.insert(i, `rec-${i}`);
  }
  assert.equal(tree.size, 1200);
  assert.ok(tree.getTreeLevels().length >= 3);
  assert.equal(tree.find(1), 'rec-1');
  assert.equal(tree.find(777), 'rec-777');
  assert.equal(tree.find(9999), undefined);

  const scan = tree.rangeScan(500, 504);
  assert.deepEqual(
    scan.map((r) => r.key),
    [500, 501, 502, 503, 504]
  );
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { CybersecuritySentinelMvccStore } from './mvcc-transactions.js';

test('CybersecuritySentinelMvccStore enforces snapshot isolation, prevents dirty reads, detects write conflicts, and GCs', () => {
  const mvcc = new CybersecuritySentinelMvccStore();
  const t0 = mvcc.begin();
  mvcc.write(t0, 'k1', 'v1');
  assert.equal(mvcc.commit(t0), true);

  const t1 = mvcc.begin();
  const t2 = mvcc.begin();

  mvcc.write(t1, 'k1', 'v2');
  assert.equal(mvcc.read(t2, 'k1'), 'v1');
  assert.equal(mvcc.commit(t1), true);

  assert.equal(mvcc.read(t2, 'k1'), 'v1');
  mvcc.write(t2, 'k1', 'v3-conflict');
  assert.equal(mvcc.commit(t2), false);

  const t3 = mvcc.begin();
  assert.equal(mvcc.read(t3, 'k1'), 'v2');
  mvcc.rollback(t3);
  assert.equal(mvcc.gc(), 1);
});

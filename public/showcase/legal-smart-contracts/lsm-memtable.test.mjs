import test from 'node:test';
import assert from 'node:assert/strict';
import { LegalSmartContractsLsmEngine } from './lsm-memtable.js';

test('LegalSmartContractsLsmEngine preserves newest-wins precedence, tombstones, WAL recovery, and compaction', () => {
  const lsm = new LegalSmartContractsLsmEngine(3);
  lsm.put('a', '1');
  lsm.put('b', '2');
  lsm.put('c', '3');
  assert.equal(lsm.sstables.length, 1);

  lsm.put('a', '1-new');
  assert.equal(lsm.get('a'), '1-new');
  lsm.delete('b');
  assert.equal(lsm.get('b'), undefined);

  lsm.flushMemTable();
  lsm.compactSSTables();
  assert.equal(lsm.sstables.length, 1);
  assert.equal(lsm.get('a'), '1-new');
  assert.equal(lsm.get('b'), undefined);

  lsm.memtable.clear();
  lsm.recoverFromWal();
  assert.equal(lsm.get('c'), '3');
});

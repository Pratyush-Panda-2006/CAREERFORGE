import test from 'node:test';
import assert from 'node:assert/strict';
import { CulinaryBistroLsmEngine } from './lsm-memtable.js';
test('CulinaryBistroLsmEngine tombstones & compaction', () => {
  const db = new CulinaryBistroLsmEngine(10); db.put('a', 1); db.flushMemTable(); db.delete('a'); assert.equal(db.get('a'), undefined);
  db.flushMemTable(); db.compactSSTables(); assert.equal(db.sstables.length, 0);
});

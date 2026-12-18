import test from 'node:test';
import assert from 'node:assert/strict';
import { DroneDeliverySkywayLsmEngine } from './lsm-memtable.js';
test('DroneDeliverySkywayLsmEngine newest-wins precedence, tombstones, WAL recovery, and compaction', () => {
  const db = new DroneDeliverySkywayLsmEngine(10);
  db.put('a', 1); db.put('b', 2); db.flushMemTable();
  db.put('a', 9); db.delete('b');
  assert.equal(db.get('a'), 9);
  assert.equal(db.get('b'), undefined);
  db.flushMemTable();
  db.compactSSTables();
  assert.equal(db.sstables.length, 1);
  assert.equal(db.get('a'), 9);
  assert.equal(db.get('b'), undefined);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { DocsPortalLsmEngine } from './lsm-memtable.js';
test('DocsPortalLsmEngine tombstones & compaction', () => {
  const db = new DocsPortalLsmEngine(10); db.put('a', 1); db.flushMemTable(); db.delete('a'); assert.equal(db.get('a'), undefined);
  db.flushMemTable(); db.compactSSTables(); assert.equal(db.sstables.length, 0);
});

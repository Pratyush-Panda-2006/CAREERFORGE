import test from 'node:test';
import assert from 'node:assert/strict';
import { EcommerceStoreLsmEngine, TOMBSTONE, seedDefaultWorkload } from './lsm-memtable.js';

test('newest-wins read precedence across MemTable and newer/older SSTables', () => {
  const db = new EcommerceStoreLsmEngine(10);

  db.put('sku:p1', 'v1-old');
  db.put('sku:p2', 'v2-old');
  db.flushMemTable(); // Older L0 SSTable

  db.put('sku:p1', 'v1-sstable-newer');
  db.put('sku:p3', 'v3-sstable');
  db.flushMemTable(); // Newer L0 SSTable (index 0)

  db.put('sku:p1', 'v1-memtable-latest'); // Active MemTable

  assert.equal(db.get('sku:p1'), 'v1-memtable-latest');
  assert.equal(db.get('sku:p2'), 'v2-old');
  assert.equal(db.get('sku:p3'), 'v3-sstable');
  assert.equal(db.get('sku:missing'), undefined);

  const trace = db.getWithTrace('sku:p1');
  assert.equal(trace.winningTier, 'MEMTABLE');
  assert.equal(trace.found, true);

  db.flushMemTable();
  const sstableTrace = db.getWithTrace('sku:p1');
  assert.equal(sstableTrace.winningTier, 'L0');
  assert.equal(sstableTrace.value, 'v1-memtable-latest');
});

test('tombstones mask older SSTable values across MemTable and L0 -> L1 -> L2 tiers', () => {
  const db = new EcommerceStoreLsmEngine(10);

  // Flush baseline to L1
  db.put('promo:vip', '20%-off');
  db.put('sku:keep', 'active');
  db.flushMemTable();
  db.compactLevel(0);

  // Delete in MemTable masks L1 value immediately
  db.delete('promo:vip');
  assert.equal(db.get('promo:vip'), undefined);
  assert.equal(db.memTable.get('promo:vip'), TOMBSTONE);

  const memTombstoneTrace = db.getWithTrace('promo:vip');
  assert.equal(memTombstoneTrace.tombstoneMasked, true);
  assert.equal(memTombstoneTrace.winningTier, 'MEMTABLE_TOMBSTONE');

  // Flush tombstone to L0 — still masks L1
  db.flushMemTable();
  assert.equal(db.get('promo:vip'), undefined);
  assert.equal(db.get('sku:keep'), 'active');

  // Re-inserting after a flushed tombstone resurrects the key with newer seq
  db.put('promo:vip', '25%-off');
  assert.equal(db.get('promo:vip'), '25%-off');
});

test('leveled compaction preserves tombstones when deeper tiers overlap and drops them when safe', () => {
  const db = new EcommerceStoreLsmEngine(10, { maxEntriesPerTable: 10, maxLevels: 3 });

  // Populate L2 with overlapping range [alpha .. zeta]
  db.put('alpha', 1);
  db.put('beta', 2);
  db.put('zeta', 6);
  db.flushMemTable();
  db.compactLevel(0); // L0 -> L1
  db.compactLevel(1); // L1 -> L2
  assert.equal(db.levels[2].length, 1);

  // Delete 'beta' in L0 and compact L0 -> L1; tombstone must stay in L1 because L2 covers 'beta'
  db.delete('beta');
  db.flushMemTable();
  const l0Res = db.compactLevel(0);
  assert.equal(l0Res.tombstonesPreserved, 1);
  assert.equal(db.get('beta'), undefined);

  // Delete 'zzz:outside' beyond L2 maxKey ('zeta') — safe to drop tombstone during L0 -> L1 compaction
  db.delete('zzz:outside');
  db.flushMemTable();
  const l0DropRes = db.compactLevel(0);
  assert.equal(l0DropRes.tombstonesDropped, 1);

  // Compact L1 -> L2 (bottom tier): 'beta' tombstone is purged and 'beta' disappears completely
  const l1Res = db.compactLevel(1);
  assert.equal(l1Res.tombstonesDropped, 1);
  assert.equal(db.get('beta'), undefined);
  assert.equal(db.get('alpha'), 1);
  assert.equal(db.get('zeta'), 6);
});

test('compactSSTables deduplicates multi-version keys and purges tombstones cleanly', () => {
  const db = new EcommerceStoreLsmEngine(3);

  db.put('k1', 'v1');
  db.put('k2', 'v2');
  db.put('k3', 'v3'); // Auto-flushes batch 1

  db.put('k1', 'v1-updated');
  db.delete('k2');
  db.put('k4', 'v4'); // Auto-flushes batch 2

  db.put('k1', 'v1-final');
  db.delete('k3');
  db.flushMemTable(); // Batch 3

  const summary = db.compactSSTables();
  assert.equal(summary.compacted, true);
  assert.equal(db.sstables.length, 1);
  assert.deepEqual(
    db.sstables[0].entries.map((e) => [e.key, e.val]),
    [
      ['k1', 'v1-final'],
      ['k4', 'v4'],
    ]
  );
  assert.equal(db.get('k1'), 'v1-final');
  assert.equal(db.get('k2'), undefined);
  assert.equal(db.get('k3'), undefined);
  assert.equal(db.get('k4'), 'v4');

  // Compacting when only tombstones exist drops all SSTables
  const tombOnly = new EcommerceStoreLsmEngine(10);
  tombOnly.put('ephemeral', 100);
  tombOnly.flushMemTable();
  tombOnly.delete('ephemeral');
  tombOnly.flushMemTable();
  const emptyRes = tombOnly.compactSSTables();
  assert.equal(emptyRes.entriesAfter, 0);
  assert.equal(tombOnly.sstables.length, 0);
  assert.equal(tombOnly.get('ephemeral'), undefined);
});

test('WAL recovery restores crashed MemTable incrementally and replays full WAL on cold disk', () => {
  const db = new EcommerceStoreLsmEngine(4);

  // Checkpointed to L0 SSTable
  db.put('sku:a', 'initial-a');
  db.put('sku:b', 'initial-b');
  db.flushMemTable();

  // Unflushed MemTable mutations prior to crash
  db.put('sku:a', 'updated-a');
  db.delete('sku:b');
  db.put('sku:c', 'new-c');

  // Crash loses volatile MemTable while L0 SSTables remain intact
  const crashReport = db.simulateCrash();
  assert.equal(crashReport.lostMemKeys, 3);
  assert.equal(db.memTable.size, 0);
  assert.equal(db.get('sku:a'), 'initial-a'); // Stale value exposed until WAL recovery

  const incRecovery = db.recoverFromWal();
  assert.equal(incRecovery.mode, 'incremental-unflushed');
  assert.equal(incRecovery.replayedCount, 3);
  assert.equal(db.get('sku:a'), 'updated-a');
  assert.equal(db.get('sku:b'), undefined);
  assert.equal(db.get('sku:c'), 'new-c');

  // Cold restart from exported WAL (no SSTables on disk)
  const coldEngine = EcommerceStoreLsmEngine.fromWal(db.wal, 4);
  assert.equal(coldEngine.get('sku:a'), 'updated-a');
  assert.equal(coldEngine.get('sku:b'), undefined);
  assert.equal(coldEngine.get('sku:c'), 'new-c');
});

test('auto-flush threshold, lexicographic sorting, range scan, and input validation', () => {
  const db = new EcommerceStoreLsmEngine(3);

  // Insert out-of-order keys; MemTable entries & flushed SSTables must be sorted
  db.put('sku:z', 30);
  db.put('sku:a', 10);
  assert.deepEqual(
    db.getSortedMemTableEntries().map((e) => e.key),
    ['sku:a', 'sku:z']
  );

  // Third distinct key reaches memLimit=3 and triggers auto-flush to L0
  const thirdPut = db.put('sku:m', 20);
  assert.equal(thirdPut.flushed, true);
  assert.equal(db.memTable.size, 0);
  assert.equal(db.levels[0].length, 1);
  assert.deepEqual(
    db.levels[0][0].entries.map((e) => e.key),
    ['sku:a', 'sku:m', 'sku:z']
  );

  db.put('sku:b', 15);
  db.delete('sku:m');
  assert.deepEqual(
    db.scan('sku:a', 'sku:z').map((r) => [r.key, r.val]),
    [
      ['sku:a', 10],
      ['sku:b', 15],
      ['sku:z', 30],
    ]
  );

  assert.throws(() => db.put('', 'bad'), TypeError);
  assert.throws(() => db.put('sku:x', undefined), TypeError);
  assert.throws(() => db.delete(null), TypeError);
  assert.throws(() => new EcommerceStoreLsmEngine(0), RangeError);
});

test('autoCompact merges L0 -> L1 into disjoint range-partitioned SSTables with fence pruning', () => {
  const db = new EcommerceStoreLsmEngine(2, {
    level0Limit: 3,
    maxEntriesPerTable: 3,
    maxLevels: 3,
    autoCompact: true,
  });

  // 6 puts => 3 auto-flushes => triggers autoCompact on L0 -> L1, split into 2 disjoint tables of size 3
  db.put('k01', 1);
  db.put('k02', 2);
  db.put('k03', 3);
  db.put('k04', 4);
  db.put('k05', 5);
  db.put('k06', 6);

  assert.equal(db.levels[0].length, 0);
  assert.equal(db.levels[1].length, 2);
  assert.equal(db.levels[1][0].minKey, 'k01');
  assert.equal(db.levels[1][0].maxKey, 'k03');
  assert.equal(db.levels[1][1].minKey, 'k04');
  assert.equal(db.levels[1][1].maxKey, 'k06');

  const trace = db.getWithTrace('k05');
  assert.equal(trace.value, 5);
  assert.equal(trace.winningTier, 'L1');
  assert.ok(trace.steps.some((s) => s.status === 'pruned' && s.tableId === db.levels[1][0].id));
});

test('full WAL replay restores state after SSTable disk wipe and seedDefaultWorkload initializes valid data', () => {
  const db = new EcommerceStoreLsmEngine(3);
  db.put('a', 'v1');
  db.put('b', 'v2');
  db.put('c', 'v3'); // Auto-flushed to L0
  db.delete('b');
  db.put('d', 'v4');

  db.simulateCrash({ wipeSSTables: true });
  assert.equal(db.sstables.length, 0);
  assert.equal(db.memTable.size, 0);

  const recovery = db.recoverFromWal();
  assert.equal(recovery.mode, 'full-wal');
  assert.equal(db.get('a'), 'v1');
  assert.equal(db.get('b'), undefined);
  assert.equal(db.get('c'), 'v3');
  assert.equal(db.get('d'), 'v4');

  const seeded = new EcommerceStoreLsmEngine(4);
  seedDefaultWorkload(seeded);
  assert.equal(seeded.get('cart:sess-4091'), '$448.00');
  assert.equal(seeded.get('price:horizon-oled'), '$849.00');
  assert.equal(seeded.get('promo:legacy-vip'), undefined);
  assert.ok(seeded.levels[0].length >= 1);
  assert.ok(seeded.levels[1].length >= 1);
});

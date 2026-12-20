import test from 'node:test';
import assert from 'node:assert/strict';
import { AgencyStudioLsmEngine, TOMBSTONE } from './lsm-memtable.js';

function createRng(seed = 202606220) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

test('constructor validates configuration parameters and initializes empty engine', () => {
  assert.throws(() => new AgencyStudioLsmEngine(0), RangeError);
  assert.throws(() => new AgencyStudioLsmEngine(-3), RangeError);
  assert.throws(() => new AgencyStudioLsmEngine(2.5), RangeError);
  assert.throws(() => new AgencyStudioLsmEngine(4, { level0Limit: 0 }), RangeError);
  assert.throws(() => new AgencyStudioLsmEngine(4, { maxEntriesPerTable: 0 }), RangeError);
  assert.throws(() => new AgencyStudioLsmEngine(4, { maxLevels: 1 }), RangeError);

  const db = new AgencyStudioLsmEngine(4);
  assert.equal(db.memLimit, 4);
  assert.equal(db.wal.length, 0);
  assert.equal(db.memTable.size, 0);
  assert.equal(db.sstables.length, 0);
  assert.equal(db.levels.length, 3);
});

test('input validation rejects invalid keys and undefined values while preserving falsy edge values', () => {
  const db = new AgencyStudioLsmEngine(10);

  for (const badKey of ['', null, undefined, 42, {}, []]) {
    assert.throws(() => db.put(badKey, 'v'), TypeError);
    assert.throws(() => db.delete(badKey), TypeError);
    assert.equal(db.get(badKey), undefined);
  }
  assert.throws(() => db.put('valid', undefined), TypeError);
  assert.equal(db.wal.length, 0);
  assert.equal(db.memTable.size, 0);

  // Falsy values (0, false, '', null) must NOT be confused with missing/tombstone
  db.put('zero', 0);
  db.put('flag', false);
  db.put('empty', '');
  db.put('nullable', null);
  db.put('obj', { tier: 'edge' });

  assert.equal(db.get('zero'), 0);
  assert.equal(db.get('flag'), false);
  assert.equal(db.get('empty'), '');
  assert.equal(db.get('nullable'), null);
  assert.deepEqual(db.get('obj'), { tier: 'edge' });

  db.flushMemTable();
  assert.equal(db.get('zero'), 0);
  assert.equal(db.get('flag'), false);
  assert.equal(db.get('empty'), '');
  assert.equal(db.get('nullable'), null);
});

test('MemTable flushes sorted entries into L0 SSTables and auto-flushes at memLimit', () => {
  const db = new AgencyStudioLsmEngine(3);
  assert.equal(db.flushMemTable(), null);

  db.put('zeta', 1);
  db.put('alpha', 2);
  assert.equal(db.memTable.size, 2);
  assert.equal(db.sstables.length, 0);

  // 3rd distinct key hits memLimit=3 -> triggers automatic flush
  const third = db.put('mid', 3);
  assert.equal(third.flushed, true);
  assert.equal(db.memTable.size, 0);
  assert.equal(db.sstables.length, 1);
  assert.equal(db.levels[0].length, 1);

  assert.deepEqual(
    db.sstables[0].map((e) => e.key),
    ['alpha', 'mid', 'zeta']
  );
  assert.equal(db.levels[0][0].minKey, 'alpha');
  assert.equal(db.levels[0][0].maxKey, 'zeta');
  assert.ok(db.wal.every((rec) => rec.flushed === true));
});

test('newest-wins read precedence across MemTable, multiple L0 tables, L1, and L2', () => {
  const db = new AgencyStudioLsmEngine(10);

  // Oldest flush -> push down to L2
  db.put('k', 'v1-l2');
  db.put('a', 'only-l2');
  db.flushMemTable();
  db.compactLevel(0);
  db.compactLevel(1);
  assert.equal(db.levels[2].length, 1);

  // Middle flush -> push to L1
  db.put('k', 'v2-l1');
  db.put('m', 'only-l1');
  db.flushMemTable();
  db.compactLevel(0);
  assert.equal(db.levels[1].length, 1);
  assert.equal(db.get('k'), 'v2-l1');

  // Newer L0 flush
  db.put('k', 'v3-l0-old');
  db.flushMemTable();
  db.put('k', 'v4-l0-new');
  db.flushMemTable();
  assert.equal(db.levels[0].length, 2);
  assert.equal(db.get('k'), 'v4-l0-new');

  // Hot MemTable update beats all SSTables
  db.put('k', 'v5-memtable');
  const memTrace = db.getWithTrace('k');
  assert.equal(memTrace.value, 'v5-memtable');
  assert.equal(memTrace.winningTier, 'MEMTABLE');

  // Flush MemTable and overwrite in MemTable again, verify older keys still resolve
  assert.equal(db.get('m'), 'only-l1');
  const l2Trace = db.getWithTrace('a');
  assert.equal(l2Trace.value, 'only-l2');
  assert.equal(l2Trace.winningTier, 'L2');
  assert.ok(l2Trace.steps.some((s) => s.status === 'pruned'));
});

test('tombstone deletion masking prevents stale resurrection across MemTable and leveled compaction', () => {
  const db = new AgencyStudioLsmEngine(10);

  // Seed key in L2
  db.put('secret', 'old-value');
  db.put('anchor', 'keep');
  db.flushMemTable();
  db.compactLevel(0);
  db.compactLevel(1);
  assert.equal(db.levels[2].length, 1);
  assert.equal(db.get('secret'), 'old-value');

  // Delete in MemTable masks L2 immediately
  db.delete('secret');
  assert.equal(db.memTable.get('secret'), TOMBSTONE);
  const memDeleteTrace = db.getWithTrace('secret');
  assert.equal(memDeleteTrace.value, undefined);
  assert.equal(memDeleteTrace.tombstoneMasked, true);
  assert.equal(memDeleteTrace.winningTier, 'MEMTABLE_TOMBSTONE');

  // Flush tombstone to L0 -> still masks L2
  db.flushMemTable();
  assert.equal(db.get('secret'), undefined);

  // Compact L0 -> L1 while L2 still holds 'secret': L1 MUST preserve the tombstone!
  const l0Compact = db.compactLevel(0);
  assert.equal(l0Compact.tombstonesPreserved, 1);
  assert.equal(l0Compact.tombstonesDropped, 0);
  assert.equal(db.get('secret'), undefined);
  assert.equal(db.get('anchor'), 'keep');

  // Compact L1 -> L2 (bottom-most level): tombstone safely dropped and 'secret' stays gone!
  const l1Compact = db.compactLevel(1);
  assert.equal(l1Compact.tombstonesDropped, 1);
  assert.equal(db.get('secret'), undefined);
  assert.equal(db.get('anchor'), 'keep');

  // Re-inserting a previously deleted key resurrects it cleanly
  db.put('secret', 'reborn');
  assert.equal(db.get('secret'), 'reborn');
});

test('WAL remains append-only and supports incremental and full crash recovery', () => {
  const db = new AgencyStudioLsmEngine(4);
  db.put('a', 1);
  db.put('b', 2);
  db.flushMemTable();

  db.put('a', 99);
  db.delete('b');
  db.put('c', 3);

  // Simulate volatile RAM loss (MemTable wiped, durable SSTables & WAL intact)
  const crashReport = db.simulateCrash();
  assert.equal(crashReport.lostMemKeys, 3);
  assert.equal(db.memTable.size, 0);
  assert.equal(db.get('a'), 1); // Stale SSTable visible before WAL replay!

  const rec = db.recoverFromWal();
  assert.equal(rec.mode, 'incremental-unflushed');
  assert.equal(rec.replayedCount, 3);
  assert.equal(db.get('a'), 99);
  assert.equal(db.get('b'), undefined);
  assert.equal(db.get('c'), 3);

  // Simulate total wipe of RAM + SSTables (disk loss) -> full WAL replay
  db.memTable.clear();
  db.sstables = [];
  const fullRec = db.recoverFromWal();
  assert.equal(fullRec.mode, 'full-wal');
  assert.equal(fullRec.replayedCount, 5);
  assert.equal(db.get('a'), 99);
  assert.equal(db.get('b'), undefined);
  assert.equal(db.get('c'), 3);

  // Static replay into a brand-new engine
  const cloned = AgencyStudioLsmEngine.fromWal(db.wal, 4);
  assert.equal(cloned.get('a'), 99);
  assert.equal(cloned.get('b'), undefined);
  assert.equal(cloned.get('c'), 3);
});

test('compactSSTables deduplicates overwrites, drops tombstones, and collapses empty runs', () => {
  const db = new AgencyStudioLsmEngine(10);

  // Case 1: Only deleted key -> compaction leaves 0 SSTables
  db.put('temp', 'val');
  db.flushMemTable();
  db.delete('temp');
  db.flushMemTable();
  const emptyRes = db.compactSSTables();
  assert.equal(emptyRes.compacted, true);
  assert.equal(emptyRes.entriesAfter, 0);
  assert.equal(emptyRes.tombstonesDropped, 1);
  assert.equal(db.sstables.length, 0);
  assert.equal(db.get('temp'), undefined);

  // Case 2: Multiple overwrites + deletes across flushes -> single deduplicated sorted SSTable
  db.put('c', 1);
  db.put('a', 10);
  db.put('b', 20);
  db.flushMemTable();

  db.put('a', 11);
  db.delete('b');
  db.flushMemTable();

  db.put('a', 12);
  db.put('d', 40);
  db.flushMemTable();

  assert.equal(db.sstables.length, 3);
  const res = db.compactSSTables();
  assert.equal(res.compacted, true);
  assert.equal(res.entriesBefore, 7);
  assert.equal(res.entriesAfter, 3);
  assert.equal(res.tombstonesDropped, 1);
  assert.equal(res.deduplicatedCount, 3);
  assert.equal(db.sstables.length, 1);
  assert.deepEqual(
    db.sstables[0].map((e) => ({ key: e.key, val: e.val, tombstone: e.tombstone })),
    [
      { key: 'a', val: 12, tombstone: false },
      { key: 'c', val: 1, tombstone: false },
      { key: 'd', val: 40, tombstone: false },
    ]
  );
  assert.equal(db.get('a'), 12);
  assert.equal(db.get('b'), undefined);
  assert.equal(db.get('c'), 1);
  assert.equal(db.get('d'), 40);
});

test('compactLevel preserves non-overlapping target SSTables and maintains disjoint sorted ranges', () => {
  const db = new AgencyStudioLsmEngine(10, { maxEntriesPerTable: 2 });

  // Create disjoint L1 SSTables covering [a..b] and [m..n] and [x..z]
  for (const key of ['a', 'b', 'm', 'n', 'x', 'z']) {
    db.put(key, `v1-${key}`);
  }
  db.flushMemTable();
  db.compactLevel(0);
  assert.equal(db.levels[1].length, 3);
  const untouchedRightId = db.levels[1][2].id;

  // Now flush L0 touching only [b..m] -> [x..z] in L1 must stay untouched!
  db.put('b', 'v2-b');
  db.put('k', 'v2-k');
  db.flushMemTable();
  db.compactLevel(0);

  assert.equal(db.levels[0].length, 0);
  const lastL1Table = db.levels[1][db.levels[1].length - 1];
  assert.equal(lastL1Table.id, untouchedRightId);
  assert.equal(db.get('b'), 'v2-b');
  assert.equal(db.get('k'), 'v2-k');
  assert.equal(db.get('x'), 'v1-x');

  // Verify strict non-overlapping invariant across L1 tables
  for (let i = 1; i < db.levels[1].length; i += 1) {
    assert.ok(db.levels[1][i - 1].maxKey < db.levels[1][i].minKey);
  }
});

test('autoCompact triggers leveled L0 -> L1 compaction when level0Limit is reached', () => {
  const db = new AgencyStudioLsmEngine(2, { level0Limit: 2, autoCompact: true });
  db.put('a', 1);
  db.put('b', 2); // flush #1 -> L0 has 1 table
  assert.equal(db.levels[0].length, 1);
  assert.equal(db.levels[1].length, 0);

  db.put('c', 3);
  db.put('a', 99); // flush #2 -> L0 hits level0Limit=2 -> auto compacts L0 -> L1
  assert.equal(db.levels[0].length, 0);
  assert.equal(db.levels[1].length, 1);
  assert.equal(db.get('a'), 99);
  assert.equal(db.get('b'), 2);
  assert.equal(db.get('c'), 3);
});

test('scan returns sorted live entries across MemTable and SSTables with newest-wins semantics', () => {
  const db = new AgencyStudioLsmEngine(10);
  db.put('k1', 'old1');
  db.put('k2', 'v2');
  db.put('k3', 'v3');
  db.put('k4', 'v4');
  db.flushMemTable();

  db.put('k1', 'new1');
  db.delete('k3');
  db.put('k2.5', 'mid');

  assert.deepEqual(
    db.scan('k1', 'k3.5').map((e) => [e.key, e.val]),
    [
      ['k1', 'new1'],
      ['k2', 'v2'],
      ['k2.5', 'mid'],
    ]
  );
});

test('snapshot returns defensive copies that cannot mutate internal engine state', () => {
  const db = new AgencyStudioLsmEngine(4);
  db.put('k1', 'v1');
  db.flushMemTable();
  db.put('k2', 'v2');

  const snap = db.snapshot();
  snap.wal.length = 0;
  snap.memTable[0].key = 'corrupted';
  snap.levels[0][0].entries[0].val = 'tampered';

  assert.equal(db.wal.length, 2);
  assert.equal(db.get('k1'), 'v1');
  assert.equal(db.get('k2'), 'v2');
});

test('differential oracle: 500 randomized ops across puts, deletes, flushes, compactions & WAL recovery match Map', () => {
  const rng = createRng(6220);
  const db = new AgencyStudioLsmEngine(4, {
    level0Limit: 2,
    maxEntriesPerTable: 3,
    autoCompact: false,
  });
  const oracle = new Map();
  const keyPool = Array.from({ length: 18 }, (_, i) => `key-${String(i).padStart(2, '0')}`);

  for (let step = 0; step < 500; step += 1) {
    const roll = rng();
    const key = keyPool[Math.floor(rng() * keyPool.length)];

    if (roll < 0.48) {
      const value = `val-${step}-${Math.floor(rng() * 100)}`;
      db.put(key, value);
      oracle.set(key, value);
    } else if (roll < 0.72) {
      db.delete(key);
      oracle.delete(key);
    } else if (roll < 0.8) {
      db.flushMemTable();
    } else if (roll < 0.86) {
      db.compactLevel(0);
    } else if (roll < 0.91) {
      db.compactLevel(1);
    } else if (roll < 0.95) {
      db.compactSSTables();
    } else {
      db.simulateCrash({ wipeSSTables: rng() < 0.25 });
      db.recoverFromWal();
    }

    // Verify point reads for every key in keyPool
    for (const probeKey of keyPool) {
      assert.equal(db.get(probeKey), oracle.get(probeKey), `Mismatch on ${probeKey} at step ${step}`);
    }

    // Verify sorted range scan matches oracle
    if (step % 25 === 0) {
      const expectedSorted = Array.from(oracle.entries())
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => [k, v]);
      const actualSorted = db.scan().map((e) => [e.key, e.val]);
      assert.deepEqual(actualSorted, expectedSorted, `Range scan mismatch at step ${step}`);
    }
  }
});

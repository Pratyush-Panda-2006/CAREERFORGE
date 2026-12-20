/**
 * E-Commerce Store (Nexus Store) — Log-Structured Merge-Tree (LSM) Storage Engine
 * Implements an append-only Write-Ahead Log (WAL), sorted in-memory MemTable,
 * immutable leveled SSTables (L0 -> L1 -> L2), tombstone deletion masking,
 * fence-pointer binary search reads, crash WAL recovery, and leveled compaction.
 */

export const TOMBSTONE = Symbol('TOMBSTONE');

function compareKeys(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function assertValidKey(key) {
  if (typeof key !== 'string' || key.length === 0) {
    throw new TypeError('Key must be a non-empty string.');
  }
}

function assertPositiveInt(value, name, min = 1) {
  if (!Number.isInteger(value) || value < min) {
    throw new RangeError(`${name} must be an integer >= ${min}.`);
  }
}

function rangesOverlap(minA, maxA, minB, maxB) {
  return minA <= maxB && minB <= maxA;
}

function binarySearchEntries(entries, key) {
  let lo = 0;
  let hi = entries.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const candidate = entries[mid].key;
    if (candidate === key) return entries[mid];
    if (candidate < key) lo = mid + 1;
    else hi = mid - 1;
  }
  return null;
}

function cloneEntry(entry) {
  return {
    key: entry.key,
    val: entry.tombstone ? undefined : entry.val,
    tombstone: Boolean(entry.tombstone),
    seq: entry.seq,
  };
}

function formatValuePreview(val, isTombstone = false) {
  if (isTombstone || val === TOMBSTONE) return 'TOMBSTONE';
  if (typeof val === 'string') return JSON.stringify(val);
  if (val === null) return 'null';
  if (typeof val === 'object') {
    try {
      return JSON.stringify(val);
    } catch {
      return String(val);
    }
  }
  return String(val);
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * In-memory Log-Structured Merge-Tree (LSM) storage engine simulator for E-Commerce Store.
 */
export class EcommerceStoreLsmEngine {
  #memSeq;

  /**
   * @param {number} [memLimit=4] Maximum MemTable entry count before automatic flush to L0
   * @param {{ level0Limit?: number, maxEntriesPerTable?: number, maxLevels?: number, autoCompact?: boolean }} [options]
   */
  constructor(memLimit = 4, options = {}) {
    assertPositiveInt(memLimit, 'memLimit', 1);
    const level0Limit = options.level0Limit ?? 3;
    const maxEntriesPerTable = options.maxEntriesPerTable ?? 6;
    const maxLevels = options.maxLevels ?? 3;

    assertPositiveInt(level0Limit, 'level0Limit', 1);
    assertPositiveInt(maxEntriesPerTable, 'maxEntriesPerTable', 1);
    assertPositiveInt(maxLevels, 'maxLevels', 2);

    this.memLimit = memLimit;
    this.level0Limit = level0Limit;
    this.maxEntriesPerTable = maxEntriesPerTable;
    this.maxLevels = maxLevels;
    this.autoCompact = Boolean(options.autoCompact);

    this.wal = [];
    this.memTable = new Map();
    this.#memSeq = new Map();
    this.levels = Array.from({ length: this.maxLevels }, () => []);
    this.sstables = [];

    this.seq = 0;
    this.tableSeq = 0;
    this.lastReadTrace = null;
    this.metrics = {
      writes: 0,
      deletes: 0,
      reads: 0,
      memTableHits: 0,
      sstableHits: 0,
      tombstoneHits: 0,
      misses: 0,
      flushes: 0,
      compactions: 0,
      keysCompacted: 0,
      tombstonesDropped: 0,
      walRecoveries: 0,
    };
  }

  /**
   * Replay a recorded WAL array into a fresh engine instance.
   */
  static fromWal(walRecords, memLimit = 4, options = {}) {
    if (!Array.isArray(walRecords)) {
      throw new TypeError('walRecords must be an array.');
    }
    const engine = new EcommerceStoreLsmEngine(memLimit, options);
    engine.recoverFromWal(walRecords);
    return engine;
  }

  /**
   * Reset all WAL, MemTable, SSTable levels, and engine telemetry counters.
   */
  reset(options = {}) {
    if (options.memLimit !== undefined) {
      assertPositiveInt(options.memLimit, 'memLimit', 1);
      this.memLimit = options.memLimit;
    }
    if (options.autoCompact !== undefined) {
      this.autoCompact = Boolean(options.autoCompact);
    }

    this.wal = [];
    this.memTable.clear();
    this.#memSeq.clear();
    this.levels = Array.from({ length: this.maxLevels }, () => []);
    this.sstables = [];
    this.seq = 0;
    this.tableSeq = 0;
    this.lastReadTrace = null;
    this.metrics = {
      writes: 0,
      deletes: 0,
      reads: 0,
      memTableHits: 0,
      sstableHits: 0,
      tombstoneHits: 0,
      misses: 0,
      flushes: 0,
      compactions: 0,
      keysCompacted: 0,
      tombstonesDropped: 0,
      walRecoveries: 0,
    };
  }

  /**
   * Append a PUT record to the WAL and update the active MemTable.
   * Automatically flushes to L0 if MemTable reaches `memLimit`.
   */
  put(key, val) {
    assertValidKey(key);
    if (val === undefined) {
      throw new TypeError('Value must not be undefined; use delete(key) to write a tombstone.');
    }

    this.seq += 1;
    this.wal.push({
      seq: this.seq,
      op: 'PUT',
      key,
      val,
      flushed: false,
    });
    this.memTable.set(key, val);
    this.#memSeq.set(key, this.seq);
    this.metrics.writes += 1;

    let flushedTable = null;
    if (this.memTable.size >= this.memLimit) {
      flushedTable = this.flushMemTable();
    }
    return { seq: this.seq, key, val, flushed: Boolean(flushedTable), flushedTable };
  }

  /**
   * Append a DEL record to the WAL and insert a TOMBSTONE into the MemTable.
   * Automatically flushes to L0 if MemTable reaches `memLimit`.
   */
  delete(key) {
    assertValidKey(key);

    this.seq += 1;
    this.wal.push({
      seq: this.seq,
      op: 'DEL',
      key,
      val: undefined,
      flushed: false,
    });
    this.memTable.set(key, TOMBSTONE);
    this.#memSeq.set(key, this.seq);
    this.metrics.deletes += 1;

    let flushedTable = null;
    if (this.memTable.size >= this.memLimit) {
      flushedTable = this.flushMemTable();
    }
    return { seq: this.seq, key, tombstone: true, flushed: Boolean(flushedTable), flushedTable };
  }

  /**
   * Read the newest version of `key` across MemTable and SSTable tiers.
   * Returns `undefined` when missing or masked by a newer tombstone.
   */
  get(key) {
    return this.getWithTrace(key).value;
  }

  /**
   * Read `key` while recording tier-by-tier lookup steps and fence-pointer pruning.
   */
  getWithTrace(key) {
    const trace = {
      key,
      found: false,
      tombstoneMasked: false,
      value: undefined,
      winningTier: 'MISS',
      winningTableId: null,
      winningSeq: null,
      steps: [],
    };

    if (typeof key !== 'string' || key.length === 0) {
      this.metrics.reads += 1;
      this.metrics.misses += 1;
      trace.steps.push({ tier: 'Input', status: 'miss', detail: 'Invalid or empty key' });
      this.lastReadTrace = trace;
      return trace;
    }

    if (this.memTable.has(key)) {
      const val = this.memTable.get(key);
      const seq = this.#memSeq.get(key) ?? null;
      this.metrics.reads += 1;
      if (val === TOMBSTONE) {
        this.metrics.tombstoneHits += 1;
        trace.tombstoneMasked = true;
        trace.winningTier = 'MEMTABLE_TOMBSTONE';
        trace.winningSeq = seq;
        trace.steps.push({
          tier: 'MemTable',
          status: 'tombstone',
          detail: `Tombstone in MemTable (seq #${seq ?? '?'}) — masks older SSTables`,
        });
      } else {
        this.metrics.memTableHits += 1;
        trace.found = true;
        trace.value = val;
        trace.winningTier = 'MEMTABLE';
        trace.winningSeq = seq;
        trace.steps.push({
          tier: 'MemTable',
          status: 'hit',
          detail: `Hit in MemTable (seq #${seq ?? '?'})`,
        });
      }
      this.lastReadTrace = trace;
      return trace;
    }

    trace.steps.push({ tier: 'MemTable', status: 'miss', detail: 'Key absent from MemTable' });

    for (let levelIdx = 0; levelIdx < this.levels.length; levelIdx += 1) {
      const tierTables = this.levels[levelIdx];
      for (const table of tierTables) {
        if (key < table.minKey || key > table.maxKey) {
          trace.steps.push({
            tier: `L${levelIdx}`,
            tableId: table.id,
            status: 'pruned',
            detail: `Pruned ${table.id} [${table.minKey} .. ${table.maxKey}]`,
          });
          continue;
        }

        const hit = binarySearchEntries(table.entries, key);
        if (hit) {
          this.metrics.reads += 1;
          trace.winningTableId = table.id;
          trace.winningSeq = hit.seq;
          if (hit.tombstone) {
            this.metrics.tombstoneHits += 1;
            trace.tombstoneMasked = true;
            trace.winningTier = `L${levelIdx}_TOMBSTONE`;
            trace.steps.push({
              tier: `L${levelIdx}`,
              tableId: table.id,
              status: 'tombstone',
              detail: `Tombstone in ${table.id} (seq #${hit.seq}) — masks older tiers`,
            });
          } else {
            this.metrics.sstableHits += 1;
            trace.found = true;
            trace.value = hit.val;
            trace.winningTier = `L${levelIdx}`;
            trace.steps.push({
              tier: `L${levelIdx}`,
              tableId: table.id,
              status: 'hit',
              detail: `Binary-search hit in ${table.id} (seq #${hit.seq})`,
            });
          }
          this.lastReadTrace = trace;
          return trace;
        }

        trace.steps.push({
          tier: `L${levelIdx}`,
          tableId: table.id,
          status: 'miss',
          detail: `Searched ${table.id} [${table.minKey} .. ${table.maxKey}] — absent`,
        });
      }
    }

    this.metrics.reads += 1;
    this.metrics.misses += 1;
    this.lastReadTrace = trace;
    return trace;
  }

  /**
   * Return current MemTable entries sorted lexicographically by key.
   */
  getSortedMemTableEntries() {
    return Array.from(this.memTable.entries())
      .sort(([a], [b]) => compareKeys(a, b))
      .map(([key, value]) => ({
        key,
        val: value === TOMBSTONE ? undefined : value,
        tombstone: value === TOMBSTONE,
        seq: this.#memSeq.get(key) ?? this.seq,
      }));
  }

  /**
   * Flush the active MemTable into an immutable sorted L0 SSTable.
   * Marks flushed WAL entries as checkpointed and clears the MemTable.
   */
  flushMemTable() {
    if (this.memTable.size === 0) return null;

    const sortedEntries = this.getSortedMemTableEntries();
    let maxFlushedSeq = 0;
    for (const entry of sortedEntries) {
      if (entry.seq > maxFlushedSeq) maxFlushedSeq = entry.seq;
    }

    const tableObj = this.#createSSTable(0, sortedEntries);
    this.levels[0].unshift(tableObj);

    for (const rec of this.wal) {
      if (!rec.flushed && (rec.seq === undefined || rec.seq <= maxFlushedSeq)) {
        rec.flushed = true;
      }
    }

    this.memTable.clear();
    this.#memSeq.clear();
    this.metrics.flushes += 1;
    this.#syncSSTables();

    if (this.autoCompact && this.levels[0].length >= this.level0Limit) {
      this.compactLevel(0);
    }

    return this.#cloneTableSummary(tableObj);
  }

  /**
   * Perform full compaction across all SSTable levels into a single deduplicated,
   * tombstone-purged sorted SSTable (or pass `{ level }` for targeted leveled compaction).
   */
  compactSSTables(options = {}) {
    if (options && Number.isInteger(options.level)) {
      return this.compactLevel(options.level);
    }

    const totalTablesBefore = this.sstables.length;
    if (totalTablesBefore === 0) {
      return {
        compacted: false,
        entriesBefore: 0,
        entriesAfter: 0,
        deduplicatedCount: 0,
        tombstonesDropped: 0,
        targetLevel: null,
      };
    }

    let entriesBefore = 0;
    const newestByKey = new Map();

    for (let lvl = 0; lvl < this.levels.length; lvl += 1) {
      for (const table of this.levels[lvl]) {
        for (const entry of table.entries) {
          entriesBefore += 1;
          const prev = newestByKey.get(entry.key);
          if (!prev || entry.seq > prev.seq) {
            newestByKey.set(entry.key, cloneEntry(entry));
          }
        }
      }
    }

    let tombstonesDropped = 0;
    const surviving = [];
    for (const entry of newestByKey.values()) {
      if (entry.tombstone) {
        tombstonesDropped += 1;
      } else {
        surviving.push(entry);
      }
    }
    surviving.sort((a, b) => compareKeys(a.key, b.key));

    const hadDeepLevelData = this.levels.slice(2).some((tier) => tier.length > 0);
    const targetLevel = hadDeepLevelData ? this.maxLevels - 1 : Math.min(1, this.maxLevels - 1);

    for (let lvl = 0; lvl < this.levels.length; lvl += 1) {
      this.levels[lvl] = [];
    }

    if (surviving.length > 0) {
      this.levels[targetLevel].push(this.#createSSTable(targetLevel, surviving));
    }

    const deduplicatedCount = entriesBefore - surviving.length - tombstonesDropped;
    this.metrics.compactions += 1;
    this.metrics.keysCompacted += Math.max(0, entriesBefore - surviving.length);
    this.metrics.tombstonesDropped += tombstonesDropped;
    this.#syncSSTables();

    return {
      compacted: true,
      entriesBefore,
      entriesAfter: surviving.length,
      deduplicatedCount: Math.max(0, deduplicatedCount),
      tombstonesDropped,
      targetLevel,
    };
  }

  /**
   * Compact all SSTables in `level` into overlapping range-partitioned SSTables in `level + 1`.
   * Preserves tombstones whenever deeper tiers (`level + 2 .. maxLevels - 1`) have overlapping ranges.
   */
  compactLevel(level = 0) {
    assertPositiveInt(level, 'level', 0);
    if (level >= this.maxLevels) {
      throw new RangeError(`level must be < ${this.maxLevels}.`);
    }

    const sourceTables = this.levels[level];
    if (sourceTables.length === 0) {
      return {
        compacted: false,
        sourceLevel: level,
        targetLevel: Math.min(level + 1, this.maxLevels - 1),
        entriesBefore: 0,
        entriesAfter: 0,
        tombstonesDropped: 0,
        tombstonesPreserved: 0,
        tablesCreated: 0,
      };
    }

    const isBottomLevel = level === this.maxLevels - 1;
    const targetLevel = isBottomLevel ? level : level + 1;

    let minSpan = sourceTables[0].minKey;
    let maxSpan = sourceTables[0].maxKey;
    for (const table of sourceTables) {
      if (table.minKey < minSpan) minSpan = table.minKey;
      if (table.maxKey > maxSpan) maxSpan = table.maxKey;
    }

    const overlappingTarget = [];
    const untouchedTarget = [];
    if (!isBottomLevel) {
      for (const table of this.levels[targetLevel]) {
        if (rangesOverlap(minSpan, maxSpan, table.minKey, table.maxKey)) {
          overlappingTarget.push(table);
        } else {
          untouchedTarget.push(table);
        }
      }
    }

    const mergeCandidates = isBottomLevel ? sourceTables : [...sourceTables, ...overlappingTarget];
    let entriesBefore = 0;
    const newestByKey = new Map();

    for (const table of mergeCandidates) {
      for (const entry of table.entries) {
        entriesBefore += 1;
        const prev = newestByKey.get(entry.key);
        if (!prev || entry.seq > prev.seq) {
          newestByKey.set(entry.key, cloneEntry(entry));
        }
      }
    }

    const deeperTiers = isBottomLevel ? [] : this.levels.slice(targetLevel + 1);
    let tombstonesDropped = 0;
    let tombstonesPreserved = 0;
    const mergedEntries = [];

    for (const entry of newestByKey.values()) {
      if (entry.tombstone) {
        const keyMayExistBelow = deeperTiers.some((tier) =>
          tier.some((t) => entry.key >= t.minKey && entry.key <= t.maxKey)
        );
        if (keyMayExistBelow) {
          tombstonesPreserved += 1;
          mergedEntries.push(entry);
        } else {
          tombstonesDropped += 1;
        }
      } else {
        mergedEntries.push(entry);
      }
    }

    mergedEntries.sort((a, b) => compareKeys(a.key, b.key));

    const newTargetTables = [];
    for (let i = 0; i < mergedEntries.length; i += this.maxEntriesPerTable) {
      const chunk = mergedEntries.slice(i, i + this.maxEntriesPerTable);
      newTargetTables.push(this.#createSSTable(targetLevel, chunk));
    }

    if (isBottomLevel) {
      this.levels[targetLevel] = newTargetTables;
    } else {
      this.levels[level] = [];
      this.levels[targetLevel] = [...untouchedTarget, ...newTargetTables].sort((a, b) =>
        compareKeys(a.minKey, b.minKey)
      );
    }

    this.metrics.compactions += 1;
    this.metrics.keysCompacted += Math.max(0, entriesBefore - mergedEntries.length);
    this.metrics.tombstonesDropped += tombstonesDropped;
    this.#syncSSTables();

    if (
      this.autoCompact &&
      !isBottomLevel &&
      targetLevel < this.maxLevels - 1 &&
      this.levels[targetLevel].length > this.level0Limit * (targetLevel + 1)
    ) {
      this.compactLevel(targetLevel);
    }

    return {
      compacted: true,
      sourceLevel: level,
      targetLevel,
      entriesBefore,
      entriesAfter: mergedEntries.length,
      tombstonesDropped,
      tombstonesPreserved,
      tablesCreated: newTargetTables.length,
    };
  }

  /**
   * Simulate an abrupt power/process loss by wiping the volatile MemTable
   * (preserving durable WAL and SSTables unless `wipeSSTables` is true).
   */
  simulateCrash({ wipeSSTables = false } = {}) {
    const lostMemKeys = this.memTable.size;
    this.memTable.clear();
    this.#memSeq.clear();
    this.lastReadTrace = null;

    if (wipeSSTables) {
      for (let i = 0; i < this.levels.length; i += 1) {
        this.levels[i] = [];
      }
      this.#syncSSTables();
    }

    return { lostMemKeys, walEntriesAvailable: this.wal.length, sstablesIntact: this.sstables.length };
  }

  /**
   * Replay WAL records to restore MemTable state after a crash.
   * When durable SSTables are intact, only unflushed tail records are replayed unless
   * `{ full: true }` or an explicit WAL array is provided.
   */
  recoverFromWal(walOrOptions = {}) {
    const explicitWal = Array.isArray(walOrOptions) ? walOrOptions : null;
    const options = explicitWal ? {} : walOrOptions || {};
    const sourceWal = explicitWal ?? this.wal;

    if (explicitWal) {
      this.wal = explicitWal.map((rec, idx) => ({
        seq: Number.isInteger(rec.seq) ? rec.seq : idx + 1,
        op: rec.op,
        key: rec.key,
        val: rec.op === 'PUT' ? rec.val : undefined,
        flushed: false,
      }));
    }

    const sstablesPresent = this.sstables.length > 0 && !options.full;
    if (!sstablesPresent) {
      for (let i = 0; i < this.levels.length; i += 1) {
        this.levels[i] = [];
      }
      this.#syncSSTables();
      for (const rec of this.wal) {
        if (rec) rec.flushed = false;
      }
    }

    this.memTable.clear();
    this.#memSeq.clear();

    const activeWal = explicitWal ? this.wal : sourceWal;
    const recordsToReplay = sstablesPresent
      ? activeWal.filter((rec) => !rec.flushed)
      : activeWal;

    let maxSeenSeq = this.seq;
    let replayedCount = 0;

    for (let i = 0; i < recordsToReplay.length; i += 1) {
      const rec = recordsToReplay[i];
      if (!rec || typeof rec.key !== 'string' || rec.key.length === 0) continue;
      const recSeq = Number.isInteger(rec.seq) ? rec.seq : ++maxSeenSeq;
      if (recSeq > maxSeenSeq) maxSeenSeq = recSeq;

      if (rec.op === 'PUT') {
        this.memTable.set(rec.key, rec.val);
        this.#memSeq.set(rec.key, recSeq);
        replayedCount += 1;
      } else if (rec.op === 'DEL') {
        this.memTable.set(rec.key, TOMBSTONE);
        this.#memSeq.set(rec.key, recSeq);
        replayedCount += 1;
      }

      if (this.memTable.size >= this.memLimit) {
        this.flushMemTable();
      }
    }

    this.seq = Math.max(this.seq, maxSeenSeq);
    this.metrics.walRecoveries += 1;

    return {
      replayedCount,
      mode: sstablesPresent ? 'incremental-unflushed' : 'full-wal',
      memTableSize: this.memTable.size,
      sstableCount: this.sstables.length,
    };
  }

  /**
   * Perform a sorted live-key range scan across MemTable and all SSTable tiers.
   */
  scan(startKey = '', endKey = '\uffff') {
    const newestByKey = new Map();

    for (const [key, val] of this.memTable.entries()) {
      if (key >= startKey && key <= endKey) {
        newestByKey.set(key, {
          key,
          val: val === TOMBSTONE ? undefined : val,
          tombstone: val === TOMBSTONE,
          seq: this.#memSeq.get(key) ?? this.seq,
        });
      }
    }

    for (let lvl = 0; lvl < this.levels.length; lvl += 1) {
      for (const table of this.levels[lvl]) {
        if (!rangesOverlap(startKey, endKey, table.minKey, table.maxKey)) continue;
        for (const entry of table.entries) {
          if (entry.key < startKey || entry.key > endKey) continue;
          const prev = newestByKey.get(entry.key);
          if (!prev || entry.seq > prev.seq) {
            newestByKey.set(entry.key, cloneEntry(entry));
          }
        }
      }
    }

    return Array.from(newestByKey.values())
      .filter((entry) => !entry.tombstone)
      .sort((a, b) => compareKeys(a.key, b.key))
      .map((entry) => ({ key: entry.key, val: entry.val, seq: entry.seq }));
  }

  /**
   * Return a defensive snapshot of the storage engine state for visualization or inspection.
   */
  getSnapshot() {
    const liveEntries = this.scan();
    const allNewest = new Map();

    for (const entry of this.getSortedMemTableEntries()) {
      allNewest.set(entry.key, entry);
    }
    for (let lvl = 0; lvl < this.levels.length; lvl += 1) {
      for (const table of this.levels[lvl]) {
        for (const entry of table.entries) {
          const prev = allNewest.get(entry.key);
          if (!prev || entry.seq > prev.seq) {
            allNewest.set(entry.key, entry);
          }
        }
      }
    }

    let tombstoneCount = 0;
    for (const entry of allNewest.values()) {
      if (entry.tombstone) tombstoneCount += 1;
    }

    return {
      memLimit: this.memLimit,
      level0Limit: this.level0Limit,
      maxEntriesPerTable: this.maxEntriesPerTable,
      maxLevels: this.maxLevels,
      autoCompact: this.autoCompact,
      seq: this.seq,
      memTable: this.getSortedMemTableEntries(),
      wal: this.wal.map((rec) => ({ ...rec })),
      levels: this.levels.map((tier) => tier.map((table) => this.#cloneTableSummary(table))),
      sstables: this.sstables.map((table) => this.#cloneTableSummary(table)),
      liveKeyCount: liveEntries.length,
      tombstoneCount,
      metrics: { ...this.metrics },
      lastReadTrace: this.lastReadTrace
        ? {
            ...this.lastReadTrace,
            steps: this.lastReadTrace.steps.map((s) => ({ ...s })),
          }
        : null,
    };
  }

  #createSSTable(level, sortedEntries) {
    this.tableSeq += 1;
    const entries = sortedEntries.map(cloneEntry);
    const tombstoneCount = entries.filter((e) => e.tombstone).length;
    return {
      id: `L${level}-SST-${String(this.tableSeq).padStart(3, '0')}`,
      level,
      createdSeq: this.tableSeq,
      minKey: entries[0].key,
      maxKey: entries[entries.length - 1].key,
      entries,
      size: entries.length,
      tombstoneCount,
    };
  }

  #cloneTableSummary(table) {
    return {
      id: table.id,
      level: table.level,
      createdSeq: table.createdSeq,
      minKey: table.minKey,
      maxKey: table.maxKey,
      size: table.size,
      tombstoneCount: table.tombstoneCount,
      entries: table.entries.map(cloneEntry),
    };
  }

  #syncSSTables() {
    this.sstables = this.levels.flat().map((table) => this.#cloneTableSummary(table));
  }
}

/**
 * Seed the simulator with realistic Nexus Store catalog, inventory, cart, and promo keys
 * demonstrating leveled SSTables, duplicate key overwrites, tombstones, and unflushed WAL records.
 */
export function seedDefaultWorkload(engine) {
  engine.reset();

  // Tier 1: Older baseline hardware catalog & inventory flushed to L1
  engine.put('cart:sess-4091', '$249.00');
  engine.put('price:cyberdeck-pro', '$249.00');
  engine.put('price:horizon-oled', '$899.00');
  engine.put('promo:legacy-vip', '15%-OFF');
  engine.flushMemTable();

  engine.put('sku:p1-cyberdeck', 'in-stock (42)');
  engine.put('sku:p2-acoustic', 'in-stock (18)');
  engine.put('sku:p3-horizon', 'low-stock (3)');
  engine.flushMemTable();
  engine.compactLevel(0);

  // Tier 2: Newer L0 updates + tombstone deletion waiting in L0
  engine.put('price:horizon-oled', '$849.00');
  engine.put('sku:p3-horizon', 'in-stock (25)');
  engine.delete('promo:legacy-vip');
  engine.flushMemTable();

  // Tier 3: Active MemTable + unflushed WAL tail
  engine.put('cart:sess-4091', '$448.00');
  engine.put('order:9042', 'packing');
  engine.put('sku:p4-nexus-neo', 'in-stock (64)');
}

function parseInputValue(rawValue) {
  const trimmed = rawValue.trim();
  if (trimmed === '') return '';
  if (trimmed === 'true') return true;
  if (trimmed === 'false') return false;
  if (trimmed === 'null') return null;
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
    const parsedNum = Number(trimmed);
    if (Number.isFinite(parsedNum)) return parsedNum;
  }
  return rawValue;
}

/**
 * Bind DOM controls and reactive visualizations for `lsm-memtable.html`.
 */
export function mountLsmVisualizer(root = document) {
  const container = root.querySelector('[data-lsm-store]') || root.body || root;
  const keyInput = root.getElementById('lsm-key');
  const valInput = root.getElementById('lsm-val');
  const writeForm = root.getElementById('lsm-write-form');
  const delBtn = root.getElementById('lsm-del-btn');
  const getBtn = root.getElementById('lsm-get-btn');
  const flushBtn = root.getElementById('lsm-flush-btn');
  const compactL0Btn = root.getElementById('lsm-compact-l0-btn');
  const compactL1Btn = root.getElementById('lsm-compact-l1-btn');
  const compactAllBtn = root.getElementById('lsm-compact-all-btn');
  const crashBtn = root.getElementById('lsm-crash-btn');
  const recoverBtn = root.getElementById('lsm-recover-btn');
  const seedBtn = root.getElementById('lsm-seed-btn');
  const resetBtn = root.getElementById('lsm-reset-btn');
  const memLimitSelect = root.getElementById('lsm-mem-limit');
  const autoCompactCheckbox = root.getElementById('lsm-auto-compact');

  const scanStartInput = root.getElementById('lsm-scan-start');
  const scanEndInput = root.getElementById('lsm-scan-end');
  const scanBtn = root.getElementById('lsm-scan-btn');
  const scanResultsEl = root.getElementById('lsm-scan-results');

  const statMemFillEl = root.getElementById('stat-mem-fill');
  const memProgressEl = root.getElementById('mem-progress-fill');
  const statMemSubEl = root.getElementById('stat-mem-sub');
  const statWalCountEl = root.getElementById('stat-wal-count');
  const statWalSubEl = root.getElementById('stat-wal-sub');
  const statSstableCountEl = root.getElementById('stat-sstable-count');
  const statSstableSubEl = root.getElementById('stat-sstable-sub');
  const statLiveKeysEl = root.getElementById('stat-live-keys');
  const statTombstoneSubEl = root.getElementById('stat-tombstone-sub');
  const statCompactedEl = root.getElementById('stat-compacted');
  const statCompactedSubEl = root.getElementById('stat-compacted-sub');
  const statLastReadEl = root.getElementById('stat-last-read');
  const statLastReadSubEl = root.getElementById('stat-last-read-sub');

  const statusEl = root.getElementById('lsm-status');
  const traceEl = root.getElementById('lsm-read-trace');
  const walListEl = root.getElementById('lsm-wal-list');
  const memListEl = root.getElementById('lsm-memtable-list');
  const tiersEl = root.getElementById('lsm-sstables-tiers');
  const walMetaEl = root.getElementById('wal-meta-badge');
  const memMetaEl = root.getElementById('mem-meta-badge');
  const sstMetaEl = root.getElementById('sst-meta-badge');

  const engine = new EcommerceStoreLsmEngine(4, {
    level0Limit: 3,
    maxEntriesPerTable: 6,
    maxLevels: 3,
    autoCompact: false,
  });
  seedDefaultWorkload(engine);

  let statusMessage = 'Catalog seeded: active MemTable (3/4), L0 delta, and L1 baseline SSTables ready.';
  let statusKind = 'info';
  let lastScanRows = engine.scan();

  function setStatus(message, kind = 'info') {
    statusMessage = message;
    statusKind = kind;
  }

  function renderTelemetry(snap) {
    const fillPct = Math.min(100, Math.round((snap.memTable.length / snap.memLimit) * 100));
    if (statMemFillEl) statMemFillEl.textContent = `${snap.memTable.length} / ${snap.memLimit}`;
    if (memProgressEl) memProgressEl.style.width = `${fillPct}%`;
    if (statMemSubEl) {
      statMemSubEl.textContent =
        snap.memTable.length === 0
          ? 'Empty — awaiting PUT / DEL'
          : `${snap.memLimit - snap.memTable.length} slot(s) before auto-flush`;
    }

    const unflushedCount = snap.wal.filter((r) => !r.flushed).length;
    const flushedCount = snap.wal.length - unflushedCount;
    if (statWalCountEl) statWalCountEl.textContent = String(snap.wal.length);
    if (statWalSubEl) {
      statWalSubEl.textContent = `${unflushedCount} unflushed · ${flushedCount} checkpointed`;
    }

    if (statSstableCountEl) statSstableCountEl.textContent = String(snap.sstables.length);
    if (statSstableSubEl) {
      statSstableSubEl.textContent = snap.levels.map((tier, idx) => `L${idx}:${tier.length}`).join(' ');
    }

    if (statLiveKeysEl) statLiveKeysEl.textContent = String(snap.liveKeyCount);
    if (statTombstoneSubEl) {
      statTombstoneSubEl.textContent = `${snap.tombstoneCount} active tombstone(s)`;
    }

    if (statCompactedEl) statCompactedEl.textContent = String(snap.metrics.keysCompacted);
    if (statCompactedSubEl) {
      statCompactedSubEl.textContent = `${snap.metrics.tombstonesDropped} tombstones purged · ${snap.metrics.compactions} run(s)`;
    }

    if (statLastReadEl && statLastReadSubEl) {
      if (!snap.lastReadTrace) {
        statLastReadEl.textContent = '—';
        statLastReadSubEl.textContent = 'Run GET lookup to inspect path';
      } else if (snap.lastReadTrace.found) {
        statLastReadEl.textContent = formatValuePreview(snap.lastReadTrace.value);
        statLastReadSubEl.textContent = `${snap.lastReadTrace.key} via ${snap.lastReadTrace.winningTier}`;
      } else if (snap.lastReadTrace.tombstoneMasked) {
        statLastReadEl.textContent = 'TOMBSTONE';
        statLastReadSubEl.textContent = `${snap.lastReadTrace.key} masked in ${snap.lastReadTrace.winningTier}`;
      } else {
        statLastReadEl.textContent = 'MISS';
        statLastReadSubEl.textContent = `${snap.lastReadTrace.key || '(invalid)'} not found`;
      }
    }
  }

  function renderWal(snap) {
    if (!walListEl) return;
    if (walMetaEl) {
      walMetaEl.textContent = `${snap.wal.length} RECORD${snap.wal.length === 1 ? '' : 'S'}`;
    }

    if (snap.wal.length === 0) {
      walListEl.innerHTML =
        '<div class="empty-state">WAL is empty. Write a key or seed the store workload.</div>';
      return;
    }

    const recentFirst = [...snap.wal].reverse();
    walListEl.innerHTML = recentFirst
      .map((rec) => {
        const isDel = rec.op === 'DEL';
        const valText = isDel ? 'TOMBSTONE' : formatValuePreview(rec.val);
        return `
          <div class="wal-entry ${rec.flushed ? 'is-flushed' : 'is-unflushed'} ${isDel ? 'is-del' : 'is-put'}">
            <span class="wal-seq">#${rec.seq}</span>
            <span class="op-pill ${isDel ? 'op-del' : 'op-put'}">${rec.op}</span>
            <code class="entry-key">${escapeHtml(rec.key)}</code>
            <code class="entry-val">${escapeHtml(valText)}</code>
            <span class="wal-state-badge ${rec.flushed ? 'state-flushed' : 'state-live'}">
              ${rec.flushed ? 'CHECKPOINTED' : 'UNFLUSHED'}
            </span>
          </div>
        `;
      })
      .join('');
  }

  function renderMemTable(snap) {
    if (!memListEl) return;
    if (memMetaEl) {
      memMetaEl.textContent = `${snap.memTable.length} / ${snap.memLimit} SORTED`;
    }

    if (snap.memTable.length === 0) {
      memListEl.innerHTML =
        '<div class="empty-state">MemTable is empty. New PUT/DEL writes accumulate here sorted by key.</div>';
      return;
    }

    const traceKey = snap.lastReadTrace?.key;
    const traceTier = snap.lastReadTrace?.winningTier;
    const memHit = traceTier === 'MEMTABLE' || traceTier === 'MEMTABLE_TOMBSTONE';

    memListEl.innerHTML = snap.memTable
      .map((entry) => {
        const highlighted = memHit && entry.key === traceKey ? 'is-highlighted' : '';
        return `
          <div class="mem-row ${entry.tombstone ? 'is-tombstone' : ''} ${highlighted}">
            <span class="mem-seq">seq #${entry.seq}</span>
            <code class="entry-key">${escapeHtml(entry.key)}</code>
            ${
              entry.tombstone
                ? '<span class="tombstone-badge">TOMBSTONE</span>'
                : `<code class="entry-val">${escapeHtml(formatValuePreview(entry.val))}</code>`
            }
          </div>
        `;
      })
      .join('');
  }

  function renderReadTrace(snap) {
    if (!traceEl) return;
    const trace = snap.lastReadTrace;
    if (!trace) {
      traceEl.innerHTML =
        '<div class="empty-state">Click <strong>GET (Lookup)</strong> to trace newest-wins precedence across MemTable &rarr; L0 &rarr; L1 &rarr; L2.</div>';
      return;
    }

    traceEl.innerHTML = trace.steps
      .map((step) => {
        return `
          <div class="trace-step trace-${escapeHtml(step.status)}">
            <span class="trace-tier">${escapeHtml(step.tier)}</span>
            <span class="trace-status">${escapeHtml(step.status.toUpperCase())}</span>
            <span class="trace-detail">${escapeHtml(step.detail)}</span>
          </div>
        `;
      })
      .join('');
  }

  function renderSSTables(snap) {
    if (!tiersEl) return;
    if (sstMetaEl) {
      sstMetaEl.textContent = `${snap.sstables.length} TABLE${snap.sstables.length === 1 ? '' : 'S'}`;
    }

    const trace = snap.lastReadTrace;
    const prunedIds = new Set(
      (trace?.steps || []).filter((s) => s.status === 'pruned' && s.tableId).map((s) => s.tableId)
    );
    const winningTableId = trace?.winningTableId || null;
    const winningKey = trace?.key || null;

    const tierMeta = [
      { title: 'Level 0 (L0) — Fresh MemTable Flushes', desc: 'Newest-first; overlapping key ranges allowed' },
      { title: 'Level 1 (L1) — Compacted Tier', desc: 'Non-overlapping range-partitioned SSTables' },
      { title: 'Level 2 (L2) — Cold Capacity Tier', desc: 'Deduplicated baseline; bottom tombstones purged' },
    ];

    tiersEl.innerHTML = snap.levels
      .map((tierTables, lvlIdx) => {
        const meta = tierMeta[lvlIdx] || {
          title: `Level ${lvlIdx} (L${lvlIdx})`,
          desc: 'Range-partitioned immutable SSTables',
        };
        const isL0OverLimit = lvlIdx === 0 && tierTables.length >= snap.level0Limit;

        const tablesMarkup =
          tierTables.length === 0
            ? '<div class="tier-empty">No SSTables in this tier.</div>'
            : `<div class="sstable-grid">${tierTables
                .map((table) => {
                  const isWinner = table.id === winningTableId;
                  const isPruned = prunedIds.has(table.id);
                  const stateClass = isWinner ? 'is-winner' : isPruned ? 'is-pruned' : '';

                  const rows = table.entries
                    .map((entry) => {
                      const entryHit = isWinner && entry.key === winningKey ? 'is-hit' : '';
                      return `
                        <div class="sst-row ${entry.tombstone ? 'is-tombstone' : ''} ${entryHit}">
                          <code class="entry-key">${escapeHtml(entry.key)}</code>
                          ${
                            entry.tombstone
                              ? '<span class="tombstone-badge">TOMBSTONE</span>'
                              : `<code class="entry-val">${escapeHtml(formatValuePreview(entry.val))}</code>`
                          }
                          <span class="entry-seq">#${entry.seq}</span>
                        </div>
                      `;
                    })
                    .join('');

                  return `
                    <article class="sstable-card ${stateClass}" data-table-id="${escapeHtml(table.id)}">
                      <header class="sstable-head">
                        <span class="sstable-id">${escapeHtml(table.id)}</span>
                        <span class="sstable-range">[${escapeHtml(table.minKey)} .. ${escapeHtml(table.maxKey)}]</span>
                      </header>
                      <div class="sstable-meta">
                        <span>${table.size} entry${table.size === 1 ? '' : ' entries'}</span>
                        ${
                          table.tombstoneCount > 0
                            ? `<span class="tombstone-count">${table.tombstoneCount} tombstone(s)</span>`
                            : '<span>0 tombstones</span>'
                        }
                      </div>
                      <div class="sstable-entries">${rows}</div>
                    </article>
                  `;
                })
                .join('')}</div>`;

        return `
          <section class="tier-block tier-l${lvlIdx} ${isL0OverLimit ? 'is-pressure' : ''}">
            <div class="tier-header">
              <div>
                <h3>${escapeHtml(meta.title)}</h3>
                <p>${escapeHtml(meta.desc)}</p>
              </div>
              <div class="tier-actions">
                <span class="tier-count">${tierTables.length} table(s)</span>
                ${
                  lvlIdx < snap.maxLevels - 1 && tierTables.length > 0
                    ? `<button type="button" class="btn btn-mini" data-compact-tier="${lvlIdx}">Compact L${lvlIdx} &rarr; L${lvlIdx + 1}</button>`
                    : ''
                }
              </div>
            </div>
            ${tablesMarkup}
          </section>
        `;
      })
      .join('');
  }

  function renderScanResults() {
    if (!scanResultsEl) return;
    if (lastScanRows.length === 0) {
      scanResultsEl.innerHTML = '<div class="empty-state">No live keys matched range scan.</div>';
      return;
    }

    scanResultsEl.innerHTML = lastScanRows
      .map(
        (row) => `
          <div class="scan-chip">
            <code>${escapeHtml(row.key)}</code>
            <span>=</span>
            <strong>${escapeHtml(formatValuePreview(row.val))}</strong>
          </div>
        `
      )
      .join('');
  }

  function refreshRangeScan() {
    const startKey = scanStartInput ? scanStartInput.value.trim() : '';
    const endKey = scanEndInput && scanEndInput.value.trim() ? scanEndInput.value.trim() : '\uffff';
    lastScanRows = engine.scan(startKey, endKey);
  }

  function renderAll() {
    const snap = engine.getSnapshot();
    renderTelemetry(snap);
    renderWal(snap);
    renderMemTable(snap);
    renderReadTrace(snap);
    renderSSTables(snap);
    renderScanResults();

    if (statusEl) {
      statusEl.textContent = statusMessage;
      statusEl.className = `status-banner status-${statusKind}`;
    }

    if (compactL0Btn) compactL0Btn.disabled = snap.levels[0].length === 0;
    if (compactL1Btn) compactL1Btn.disabled = snap.levels[1].length === 0;
    if (compactAllBtn) compactAllBtn.disabled = snap.sstables.length === 0;
    if (flushBtn) flushBtn.disabled = snap.memTable.length === 0;
  }

  writeForm?.addEventListener('submit', (event) => {
    event.preventDefault();
    const key = keyInput?.value.trim() ?? '';
    if (!key) {
      setStatus('Please enter a non-empty key before writing.', 'warn');
      renderAll();
      return;
    }
    const rawVal = valInput?.value ?? '';
    const parsedVal = parseInputValue(rawVal);
    const res = engine.put(key, parsedVal);
    refreshRangeScan();
    setStatus(
      res.flushed
        ? `PUT ${key} (seq #${res.seq}) reached MemLimit (${engine.memLimit}) and auto-flushed ${res.flushedTable.id} to L0.`
        : `PUT ${key} = ${formatValuePreview(parsedVal)} appended to WAL & MemTable (seq #${res.seq}).`,
      'ok'
    );
    renderAll();
  });

  delBtn?.addEventListener('click', () => {
    const key = keyInput?.value.trim() ?? '';
    if (!key) {
      setStatus('Please enter a non-empty key before deleting.', 'warn');
      renderAll();
      return;
    }
    const res = engine.delete(key);
    refreshRangeScan();
    setStatus(
      res.flushed
        ? `DEL ${key} tombstone (seq #${res.seq}) auto-flushed ${res.flushedTable.id} to L0.`
        : `DEL ${key} wrote tombstone marker to WAL & MemTable (seq #${res.seq}).`,
      'warn'
    );
    renderAll();
  });

  getBtn?.addEventListener('click', () => {
    const key = keyInput?.value.trim() ?? '';
    const trace = engine.getWithTrace(key);
    if (trace.found) {
      setStatus(`GET ${key} -> ${formatValuePreview(trace.value)} (hit in ${trace.winningTier}).`, 'ok');
    } else if (trace.tombstoneMasked) {
      setStatus(`GET ${key} -> undefined (masked by tombstone in ${trace.winningTier}).`, 'warn');
    } else {
      setStatus(`GET ${key || '(empty)'} -> undefined (not found across MemTable or SSTables).`, 'info');
    }
    renderAll();
  });

  flushBtn?.addEventListener('click', () => {
    const table = engine.flushMemTable();
    refreshRangeScan();
    if (!table) {
      setStatus('MemTable is empty; nothing to flush.', 'info');
    } else {
      setStatus(`Flushed MemTable to immutable L0 SSTable ${table.id} [${table.minKey} .. ${table.maxKey}].`, 'ok');
    }
    renderAll();
  });

  compactL0Btn?.addEventListener('click', () => {
    const res = engine.compactLevel(0);
    refreshRangeScan();
    setStatus(
      res.compacted
        ? `Compacted L0 -> L1: ${res.entriesBefore} -> ${res.entriesAfter} entries (${res.tombstonesDropped} tombstones dropped, ${res.tombstonesPreserved} preserved).`
        : 'L0 has no SSTables to compact.',
      res.compacted ? 'ok' : 'info'
    );
    renderAll();
  });

  compactL1Btn?.addEventListener('click', () => {
    const res = engine.compactLevel(1);
    refreshRangeScan();
    setStatus(
      res.compacted
        ? `Compacted L1 -> L2: ${res.entriesBefore} -> ${res.entriesAfter} entries (${res.tombstonesDropped} tombstones purged).`
        : 'L1 has no SSTables to compact.',
      res.compacted ? 'ok' : 'info'
    );
    renderAll();
  });

  compactAllBtn?.addEventListener('click', () => {
    const res = engine.compactSSTables();
    refreshRangeScan();
    setStatus(
      res.compacted
        ? `Full compaction complete: ${res.entriesBefore} -> ${res.entriesAfter} entries (${res.deduplicatedCount} duplicates, ${res.tombstonesDropped} tombstones purged).`
        : 'No SSTables present to compact.',
      res.compacted ? 'ok' : 'info'
    );
    renderAll();
  });

  tiersEl?.addEventListener('click', (event) => {
    const btn = event.target.closest?.('[data-compact-tier]');
    if (!btn) return;
    const tier = Number(btn.getAttribute('data-compact-tier'));
    const res = engine.compactLevel(tier);
    refreshRangeScan();
    setStatus(
      `Compacted L${tier} -> L${res.targetLevel}: ${res.entriesBefore} -> ${res.entriesAfter} entries.`,
      'ok'
    );
    renderAll();
  });

  crashBtn?.addEventListener('click', () => {
    const res = engine.simulateCrash({ wipeSSTables: false });
    refreshRangeScan();
    setStatus(
      `Simulated crash: cleared ${res.lostMemKeys} volatile MemTable key(s). ${res.walEntriesAvailable} WAL records & ${res.sstablesIntact} SSTable(s) remain intact.`,
      'danger'
    );
    renderAll();
  });

  recoverBtn?.addEventListener('click', () => {
    const res = engine.recoverFromWal();
    refreshRangeScan();
    setStatus(
      `WAL recovery (${res.mode}) replayed ${res.replayedCount} record(s); MemTable now holds ${res.memTableSize} key(s).`,
      'ok'
    );
    renderAll();
  });

  seedBtn?.addEventListener('click', () => {
    seedDefaultWorkload(engine);
    refreshRangeScan();
    setStatus('Store catalog & inventory workload re-seeded.', 'info');
    renderAll();
  });

  resetBtn?.addEventListener('click', () => {
    engine.reset();
    lastScanRows = [];
    setStatus('Storage engine reset (WAL, MemTable, and all SSTables cleared).', 'info');
    renderAll();
  });

  memLimitSelect?.addEventListener('change', () => {
    const nextLimit = Number(memLimitSelect.value);
    if (Number.isInteger(nextLimit) && nextLimit >= 1) {
      engine.memLimit = nextLimit;
      if (engine.memTable.size >= engine.memLimit) {
        engine.flushMemTable();
      }
      refreshRangeScan();
      setStatus(`MemTable flush threshold updated to ${nextLimit} entries.`, 'info');
      renderAll();
    }
  });

  autoCompactCheckbox?.addEventListener('change', () => {
    engine.autoCompact = Boolean(autoCompactCheckbox.checked);
    setStatus(
      engine.autoCompact
        ? `Auto-compaction enabled (triggers when L0 reaches ${engine.level0Limit} tables).`
        : 'Auto-compaction disabled (manual leveled compaction mode).',
      'info'
    );
    renderAll();
  });

  scanBtn?.addEventListener('click', () => {
    refreshRangeScan();
    setStatus(`Range scan returned ${lastScanRows.length} live sorted key(s).`, 'info');
    renderAll();
  });

  container?.addEventListener('click', (event) => {
    const presetBtn = event.target.closest?.('[data-preset-op]');
    if (!presetBtn) return;
    const op = presetBtn.getAttribute('data-preset-op');
    const presetKey = presetBtn.getAttribute('data-preset-key') || '';
    const presetVal = presetBtn.getAttribute('data-preset-val') || '';
    if (keyInput) keyInput.value = presetKey;
    if (valInput && op === 'PUT') valInput.value = presetVal;
    if (op === 'PUT') {
      const parsed = parseInputValue(presetVal);
      engine.put(presetKey, parsed);
      setStatus(`Preset PUT ${presetKey} = ${formatValuePreview(parsed)}.`, 'ok');
    } else if (op === 'DEL') {
      engine.delete(presetKey);
      setStatus(`Preset DEL ${presetKey} (tombstone written).`, 'warn');
    } else if (op === 'GET') {
      const trace = engine.getWithTrace(presetKey);
      setStatus(
        trace.found
          ? `Preset GET ${presetKey} -> ${formatValuePreview(trace.value)} (${trace.winningTier}).`
          : `Preset GET ${presetKey} -> undefined (${trace.winningTier}).`,
        trace.found ? 'ok' : 'warn'
      );
    }
    refreshRangeScan();
    renderAll();
  });

  renderAll();
  return { engine, renderAll };
}

if (typeof document !== 'undefined') {
  mountLsmVisualizer(document);
}

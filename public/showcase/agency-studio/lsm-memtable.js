/**
 * Agency Studio — Log-Structured Merge-Tree (LSM) Storage Engine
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

/**
 * In-memory Log-Structured Merge-Tree storage engine simulator.
 */
export class AgencyStudioLsmEngine {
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
    const engine = new AgencyStudioLsmEngine(memLimit, options);
    engine.recoverFromWal(walRecords);
    return engine;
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
   */
  get(key) {
    return this.getWithTrace(key).value;
  }

  /**
   * Read `key` while capturing tier-by-tier lookup diagnostics and fence-pointer pruning.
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
   * Simulate an abrupt memory loss by wiping the active MemTable (preserving WAL and SSTables).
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
   * When durable SSTables are intact, only unflushed tail records are replayed unless `{ full: true }`
   * or an explicit WAL array is passed.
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

    // If external caller wiped `db.sstables = []`, synchronize `this.levels` before full replay.
    const sstablesPresent = this.sstables.length > 0 && !options.full;
    if (!sstablesPresent) {
      for (let i = 0; i < this.levels.length; i += 1) {
        this.levels[i] = [];
      }
      this.#syncSSTables();
      for (const rec of sourceWal) {
        if (rec) rec.flushed = false;
      }
    }

    this.memTable.clear();
    this.#memSeq.clear();

    const recordsToReplay = sstablesPresent
      ? sourceWal.filter((rec) => !rec.flushed)
      : sourceWal;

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
   * Perform a sorted live-key range scan across MemTable and all SSTable levels.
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
   * Return a defensive snapshot of the entire storage engine state for visualization or testing.
   */
  snapshot() {
    const memRows = this.getSortedMemTableEntries().map((row) => ({
      ...row,
      preview: formatValuePreview(row.val, row.tombstone),
    }));

    const levels = this.levels.map((tier, levelIdx) =>
      tier.map((table) => this.#cloneTableSummary(table, levelIdx))
    );

    const liveEntries = this.scan('', '\uffff');
    const totalEntriesStored =
      memRows.length +
      levels.reduce((sum, tier) => sum + tier.reduce((tSum, t) => tSum + t.entries.length, 0), 0);
    const totalTombstonesStored =
      memRows.filter((r) => r.tombstone).length +
      levels.reduce((sum, tier) => sum + tier.reduce((tSum, t) => tSum + t.tombstoneCount, 0), 0);

    return {
      memLimit: this.memLimit,
      level0Limit: this.level0Limit,
      maxEntriesPerTable: this.maxEntriesPerTable,
      maxLevels: this.maxLevels,
      autoCompact: this.autoCompact,
      seq: this.seq,
      wal: this.wal.map((rec) => ({ ...rec })),
      unflushedWalCount: this.wal.filter((rec) => !rec.flushed).length,
      memTable: memRows,
      levels,
      liveEntries,
      totalTables: this.sstables.length,
      totalEntriesStored,
      totalTombstonesStored,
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
    let tombstoneCount = 0;
    for (const entry of entries) {
      if (entry.tombstone) tombstoneCount += 1;
    }
    return {
      id: `SST-${String(this.tableSeq).padStart(4, '0')}`,
      level,
      minKey: entries[0].key,
      maxKey: entries[entries.length - 1].key,
      entries,
      liveCount: entries.length - tombstoneCount,
      tombstoneCount,
      createdAtSeq: this.seq,
    };
  }

  #cloneTableSummary(table, level = table.level) {
    return {
      id: table.id,
      level,
      minKey: table.minKey,
      maxKey: table.maxKey,
      liveCount: table.liveCount,
      tombstoneCount: table.tombstoneCount,
      createdAtSeq: table.createdAtSeq,
      entries: table.entries.map(cloneEntry),
    };
  }

  #syncSSTables() {
    const flat = [];
    for (let lvl = 0; lvl < this.levels.length; lvl += 1) {
      for (const table of this.levels[lvl]) {
        flat.push(table.entries);
      }
    }
    this.sstables = flat;
  }
}

function createEl(tag, className, textContent) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (textContent !== undefined) el.textContent = textContent;
  return el;
}

function seedDemoWorkload(engine) {
  engine.put('user:101', 'alice@studio');
  engine.put('cfg:theme', 'obsidian');
  engine.put('cfg:region', 'us-east-1');
  engine.put('rate:api', 1200);
  // 4 writes above triggered first auto-flush to L0 (SST-0001)

  engine.put('user:101', 'alice-v2@studio');
  engine.delete('cfg:region');
  engine.put('job:42', 'rendering');
  engine.flushMemTable();
  // Second L0 SSTable (SST-0002) holds overwrite + tombstone

  engine.put('session:88', 'active');
  engine.put('job:42', 'completed');
  // Unflushed hot writes remain in MemTable + active WAL tail
}

function mountLsmStudio() {
  const root = document.querySelector('[data-lsm-studio]');
  if (!root) return;

  const byId = (id) => root.querySelector(`#${id}`);
  const memLimitSelect = byId('lsm-mem-limit');
  const autoCompactCheckbox = byId('lsm-auto-compact');
  const keyInput = byId('lsm-key');
  const valInput = byId('lsm-val');
  const statusEl = byId('lsm-status');

  let engine = new AgencyStudioLsmEngine(Number(memLimitSelect.value) || 4, {
    level0Limit: 3,
    maxEntriesPerTable: 6,
    autoCompact: autoCompactCheckbox.checked,
  });
  let highlightKey = null;

  seedDemoWorkload(engine);

  function setStatus(message, isError = false) {
    statusEl.setAttribute('role', isError ? 'alert' : 'status');
    statusEl.textContent = message;
  }

  function renderTelemetry(snap) {
    byId('stat-mem-fill').textContent = `${snap.memTable.length} / ${snap.memLimit}`;
    byId('stat-mem-sub').textContent =
      snap.memTable.length === 0 ? 'Buffer empty' : 'Sorted in-memory buffer';

    const pct = Math.min(100, Math.round((snap.memTable.length / snap.memLimit) * 100));
    byId('mem-progress-fill').style.width = `${pct}%`;

    byId('stat-wal-count').textContent = String(snap.wal.length);
    byId('stat-wal-sub').textContent = `${snap.unflushedWalCount} unflushed · ${
      snap.wal.length - snap.unflushedWalCount
    } flushed`;

    const tierSummary = snap.levels.map((tier, idx) => `L${idx}:${tier.length}`).join(' ');
    byId('stat-sstable-count').textContent = String(snap.totalTables);
    byId('stat-sstable-sub').textContent = tierSummary;

    byId('stat-live-keys').textContent = String(snap.liveEntries.length);
    byId('stat-tombstone-sub').textContent = `${snap.totalTombstonesStored} tombstone marker(s)`;

    byId('stat-compacted').textContent = String(snap.metrics.keysCompacted);
    byId('stat-compacted-sub').textContent = `${snap.metrics.tombstonesDropped} tombstones purged · ${snap.metrics.compactions} runs`;

    const trace = snap.lastReadTrace;
    if (!trace) {
      byId('stat-last-read').textContent = '—';
      byId('stat-last-read-sub').textContent = 'Run GET lookup to inspect path';
    } else {
      byId('stat-last-read').textContent = trace.winningTier;
      byId('stat-last-read-sub').textContent = trace.found
        ? `${trace.key} => ${formatValuePreview(trace.value)}`
        : trace.tombstoneMasked
          ? `${trace.key} masked by tombstone`
          : `${trace.key} not found`;
    }
  }

  function renderWal(snap) {
    const walList = byId('wal-list');
    byId('wal-badge-count').textContent = `${snap.wal.length} entries`;

    if (snap.wal.length === 0) {
      walList.replaceChildren(createEl('li', 'empty-state', 'WAL is empty. Write or delete a key to append records.'));
      return;
    }

    const items = [...snap.wal].reverse().map((rec) => {
      const li = createEl('li', `wal-entry ${rec.flushed ? 'is-flushed' : 'is-unflushed'}`);
      const seqSpan = createEl('span', 'wal-seq', `#${String(rec.seq).padStart(3, '0')}`);
      const opBadge = createEl(
        'span',
        `op-badge ${rec.op === 'DEL' ? 'op-del' : 'op-put'}`,
        rec.op
      );
      const kvText = createEl(
        'span',
        'wal-kv',
        rec.op === 'DEL' ? `${rec.key} → TOMBSTONE` : `${rec.key} = ${formatValuePreview(rec.val)}`
      );
      const stateBadge = createEl(
        'span',
        `wal-state ${rec.flushed ? 'state-flushed' : 'state-pending'}`,
        rec.flushed ? 'FLUSHED' : 'UNFLUSHED'
      );
      li.append(seqSpan, opBadge, kvText, stateBadge);
      return li;
    });
    walList.replaceChildren(...items);
  }

  function renderMemTable(snap) {
    const body = byId('memtable-body');
    byId('mem-badge-count').textContent = `${snap.memTable.length} / ${snap.memLimit} keys`;

    if (snap.memTable.length === 0) {
      const tr = document.createElement('tr');
      const td = createEl('td', 'empty-cell', 'MemTable empty — ready for new writes.');
      td.colSpan = 4;
      tr.append(td);
      body.replaceChildren(tr);
      return;
    }

    const rows = snap.memTable.map((row) => {
      const isHit =
        highlightKey === row.key && snap.lastReadTrace?.winningTier?.startsWith('MEMTABLE');
      const tr = createEl(
        'tr',
        `mem-row ${row.tombstone ? 'is-tombstone' : ''} ${isHit ? 'is-read-hit' : ''}`
      );
      tr.append(
        createEl('td', 'mono-key', row.key),
        createEl('td', 'mono-val', row.preview),
        createEl('td', 'mono-seq', `#${row.seq}`),
        (() => {
          const td = document.createElement('td');
          td.append(
            createEl(
              'span',
              `entry-badge ${row.tombstone ? 'tombstone-badge' : 'live-badge'}`,
              row.tombstone ? 'TOMBSTONE' : 'LIVE'
            )
          );
          return td;
        })()
      );
      return tr;
    });
    body.replaceChildren(...rows);
  }

  function renderLevels(snap) {
    const container = byId('sstables-container');
    const levelCards = snap.levels.map((tierTables, levelIdx) => {
      const tierEl = createEl('section', `sstable-tier tier-l${levelIdx}`);
      const tierHead = createEl('header', 'tier-header');
      const titleWrap = createEl('div', 'tier-title-wrap');
      const levelTag = createEl('span', `tier-badge tier-badge-l${levelIdx}`, `L${levelIdx}`);
      const tierTitle = createEl(
        'h3',
        'tier-name',
        levelIdx === 0
          ? 'Level 0 — Fresh MemTable Flushes (Overlapping)'
          : levelIdx === 1
            ? 'Level 1 — Range-Partitioned Sorted Runs'
            : `Level ${levelIdx} — Deep Compacted Cold Tier`
      );
      titleWrap.append(levelTag, tierTitle);

      const metaText =
        levelIdx === 0
          ? `${tierTables.length} / ${snap.level0Limit} tables`
          : `${tierTables.length} table(s)`;
      const tierCount = createEl('span', 'tier-meta', metaText);
      tierHead.append(titleWrap, tierCount);
      tierEl.append(tierHead);

      if (tierTables.length === 0) {
        tierEl.append(createEl('p', 'tier-empty', `No SSTables at L${levelIdx}.`));
        return tierEl;
      }

      const grid = createEl('div', 'sstable-grid');
      for (const table of tierTables) {
        const isWinningTable = snap.lastReadTrace?.winningTableId === table.id;
        const card = createEl('article', `sstable-card ${isWinningTable ? 'is-winning-table' : ''}`);
        const cardHead = createEl('div', 'sstable-card-head');
        cardHead.append(
          createEl('strong', 'sstable-id', table.id),
          createEl('span', 'sstable-range', `[${table.minKey} .. ${table.maxKey}]`)
        );

        const cardStats = createEl('div', 'sstable-stats');
        cardStats.append(createEl('span', 'sstable-stat', `${table.liveCount} live`));
        if (table.tombstoneCount > 0) {
          cardStats.append(
            createEl('span', 'entry-badge tombstone-badge', `${table.tombstoneCount} tomb`)
          );
        }

        const list = createEl('ul', 'sstable-entries');
        for (const entry of table.entries) {
          const li = createEl(
            'li',
            `sstable-entry ${entry.tombstone ? 'is-tombstone' : ''} ${
              isWinningTable && entry.key === highlightKey ? 'is-read-hit' : ''
            }`
          );
          li.append(
            createEl('span', 'mono-key', entry.key),
            createEl(
              'span',
              entry.tombstone ? 'entry-badge tombstone-badge' : 'mono-val',
              entry.tombstone ? 'TOMBSTONE' : formatValuePreview(entry.val)
            )
          );
          list.append(li);
        }

        card.append(cardHead, cardStats, list);
        grid.append(card);
      }

      tierEl.append(grid);
      return tierEl;
    });

    container.replaceChildren(...levelCards);
  }

  function renderReadTrace(snap) {
    const traceList = byId('read-trace-list');
    const trace = snap.lastReadTrace;
    if (!trace) {
      traceList.replaceChildren(
        createEl('li', 'empty-state', 'Enter a key and click GET to trace MemTable → L0 → L1 → L2.')
      );
      return;
    }

    const items = trace.steps.map((step) => {
      const li = createEl('li', `trace-step trace-${step.status}`);
      li.append(
        createEl('span', 'trace-tier', step.tier),
        createEl('span', 'trace-detail', step.detail)
      );
      return li;
    });
    traceList.replaceChildren(...items);
  }

  function renderLiveView(snap) {
    const container = byId('live-keyspace');
    byId('live-badge-count').textContent = `${snap.liveEntries.length} live keys`;
    if (snap.liveEntries.length === 0) {
      container.replaceChildren(createEl('span', 'empty-state', 'No active live keys.'));
      return;
    }

    const chips = snap.liveEntries.map((item) => {
      const chip = createEl('span', 'live-chip');
      chip.append(
        createEl('strong', 'mono-key', item.key),
        createEl('span', 'chip-sep', '='),
        createEl('span', 'mono-val', formatValuePreview(item.val))
      );
      return chip;
    });
    container.replaceChildren(...chips);
  }

  function render() {
    const snap = engine.snapshot();
    renderTelemetry(snap);
    renderWal(snap);
    renderMemTable(snap);
    renderLevels(snap);
    renderReadTrace(snap);
    renderLiveView(snap);
  }

  byId('lsm-write-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const key = keyInput.value.trim();
    const rawVal = valInput.value;
    try {
      const res = engine.put(key, rawVal);
      highlightKey = key;
      render();
      setStatus(
        res.flushed
          ? `PUT "${key}" appended to WAL (#${res.seq}); MemTable reached limit (${engine.memLimit}) and auto-flushed to ${res.flushedTable.id}.`
          : `PUT "${key}" = ${JSON.stringify(rawVal)} appended to WAL (#${res.seq}) and MemTable.`
      );
    } catch (error) {
      setStatus(error.message, true);
    }
  });

  byId('lsm-del-btn').addEventListener('click', () => {
    const key = keyInput.value.trim();
    try {
      const res = engine.delete(key);
      highlightKey = key;
      render();
      setStatus(
        res.flushed
          ? `DELETE "${key}" wrote TOMBSTONE (#${res.seq}) and triggered L0 flush (${res.flushedTable.id}).`
          : `DELETE "${key}" appended DEL to WAL (#${res.seq}) and masked key with TOMBSTONE in MemTable.`
      );
    } catch (error) {
      setStatus(error.message, true);
    }
  });

  byId('lsm-get-btn').addEventListener('click', () => {
    const key = keyInput.value.trim();
    if (!key) {
      setStatus('Enter a non-empty key to look up.', true);
      return;
    }
    highlightKey = key;
    const trace = engine.getWithTrace(key);
    render();
    if (trace.found) {
      setStatus(`GET "${key}" => ${formatValuePreview(trace.value)} (resolved at ${trace.winningTier}).`);
    } else if (trace.tombstoneMasked) {
      setStatus(`GET "${key}" => undefined (masked by TOMBSTONE at ${trace.winningTier}).`);
    } else {
      setStatus(`GET "${key}" => undefined (not found across MemTable or SSTables).`);
    }
  });

  byId('lsm-flush-btn').addEventListener('click', () => {
    const flushed = engine.flushMemTable();
    highlightKey = null;
    render();
    if (flushed) {
      setStatus(`Flushed ${flushed.entries.length} sorted entries into L0 table ${flushed.id} [${flushed.minKey} .. ${flushed.maxKey}].`);
    } else {
      setStatus('MemTable is empty — nothing to flush.', true);
    }
  });

  byId('lsm-compact-l0-btn').addEventListener('click', () => {
    const res = engine.compactLevel(0);
    highlightKey = null;
    render();
    if (res.compacted) {
      setStatus(
        `Compacted L0 → L1: ${res.entriesBefore} entries merged to ${res.entriesAfter} (${res.tombstonesDropped} tombstones purged, ${res.tombstonesPreserved} preserved).`
      );
    } else {
      setStatus('L0 has no SSTables to compact.', true);
    }
  });

  byId('lsm-compact-l1-btn').addEventListener('click', () => {
    const res = engine.compactLevel(1);
    highlightKey = null;
    render();
    if (res.compacted) {
      setStatus(
        `Compacted L1 → L2: ${res.entriesBefore} entries merged to ${res.entriesAfter} (${res.tombstonesDropped} tombstones purged).`
      );
    } else {
      setStatus('L1 has no SSTables to compact.', true);
    }
  });

  byId('lsm-compact-all-btn').addEventListener('click', () => {
    const res = engine.compactSSTables();
    highlightKey = null;
    render();
    if (res.compacted) {
      setStatus(
        `Full compaction complete: ${res.entriesBefore} entries reduced to ${res.entriesAfter} live keys (${res.deduplicatedCount} overwrites deduplicated, ${res.tombstonesDropped} tombstones dropped).`
      );
    } else {
      setStatus('No SSTables available to compact.', true);
    }
  });

  byId('lsm-crash-btn').addEventListener('click', () => {
    const res = engine.simulateCrash();
    highlightKey = null;
    render();
    setStatus(
      `Simulated crash: wiped ${res.lostMemKeys} key(s) from volatile MemTable. ${res.walEntriesAvailable} WAL records and ${res.sstablesIntact} durable SSTables remain.`,
      true
    );
  });

  byId('lsm-recover-btn').addEventListener('click', () => {
    const res = engine.recoverFromWal();
    highlightKey = null;
    render();
    setStatus(
      `WAL recovery (${res.mode}) replayed ${res.replayedCount} record(s); MemTable restored with ${res.memTableSize} key(s).`
    );
  });

  byId('lsm-seed-btn').addEventListener('click', () => {
    engine = new AgencyStudioLsmEngine(Number(memLimitSelect.value) || 4, {
      level0Limit: 3,
      maxEntriesPerTable: 6,
      autoCompact: autoCompactCheckbox.checked,
    });
    seedDemoWorkload(engine);
    highlightKey = null;
    render();
    setStatus('Loaded multi-flush demo workload with shadowed keys, tombstones, and unflushed WAL tail.');
  });

  byId('lsm-reset-btn').addEventListener('click', () => {
    engine = new AgencyStudioLsmEngine(Number(memLimitSelect.value) || 4, {
      level0Limit: 3,
      maxEntriesPerTable: 6,
      autoCompact: autoCompactCheckbox.checked,
    });
    highlightKey = null;
    render();
    setStatus('Reset LSM engine: WAL, MemTable, and all SSTable levels cleared.');
  });

  memLimitSelect.addEventListener('change', () => {
    const nextLimit = Number(memLimitSelect.value) || 4;
    engine.memLimit = nextLimit;
    if (engine.memTable.size >= engine.memLimit) {
      engine.flushMemTable();
    }
    render();
    setStatus(`MemTable flush threshold updated to ${nextLimit} keys.`);
  });

  autoCompactCheckbox.addEventListener('change', () => {
    engine.autoCompact = autoCompactCheckbox.checked;
    if (engine.autoCompact && engine.levels[0].length >= engine.level0Limit) {
      engine.compactLevel(0);
    }
    render();
    setStatus(`Auto-compaction ${engine.autoCompact ? 'enabled' : 'disabled'} (L0 limit = ${engine.level0Limit}).`);
  });

  render();
  setStatus('Demo workload loaded. Inspect WAL, sorted MemTable, and L0/L1/L2 SSTables.');
}

if (typeof document !== 'undefined') {
  mountLsmStudio();
}

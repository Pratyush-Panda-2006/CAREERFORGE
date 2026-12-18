const TOMBSTONE = Symbol('TOMBSTONE');

export class LegalSmartContractsLsmEngine {
  constructor(memtableLimit = 4) {
    this.memtableLimit = memtableLimit;
    this.wal = [];
    this.memtable = new Map();
    this.sstables = [];
  }

  put(key, val) {
    this.wal.push({ op: 'PUT', key, val });
    this.memtable.set(key, val);
    if (this.memtable.size >= this.memtableLimit) {
      this.flushMemTable();
    }
  }

  delete(key) {
    this.wal.push({ op: 'DEL', key });
    this.memtable.set(key, TOMBSTONE);
    if (this.memtable.size >= this.memtableLimit) {
      this.flushMemTable();
    }
  }

  get(key) {
    if (this.memtable.has(key)) {
      const val = this.memtable.get(key);
      return val === TOMBSTONE ? undefined : val;
    }
    for (let i = 0; i < this.sstables.length; i += 1) {
      const table = this.sstables[i];
      const entry = table.find((e) => e.key === key);
      if (entry) {
        return entry.tombstone ? undefined : entry.val;
      }
    }
    return undefined;
  }

  flushMemTable() {
    if (this.memtable.size === 0) return null;
    const sorted = [...this.memtable.entries()]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, val]) => ({
        key,
        val: val === TOMBSTONE ? undefined : val,
        tombstone: val === TOMBSTONE
      }));
    this.sstables.unshift(sorted);
    this.memtable.clear();
    return sorted;
  }

  compactSSTables() {
    if (this.sstables.length <= 1) return this.sstables.length;
    const merged = new Map();
    for (let i = 0; i < this.sstables.length; i += 1) {
      for (const entry of this.sstables[i]) {
        if (!merged.has(entry.key)) {
          merged.set(entry.key, entry);
        }
      }
    }
    const compacted = [...merged.values()]
      .filter((e) => !e.tombstone)
      .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    this.sstables = compacted.length > 0 ? [compacted] : [];
    return this.sstables.length;
  }

  recoverFromWal() {
    this.memtable.clear();
    for (const rec of this.wal) {
      if (rec.op === 'PUT') this.memtable.set(rec.key, rec.val);
      else if (rec.op === 'DEL') this.memtable.set(rec.key, TOMBSTONE);
    }
  }
}

if (typeof document !== 'undefined') {
  const lsm = new LegalSmartContractsLsmEngine(4);
  lsm.put('k1', 'v1');
  lsm.put('k2', 'v2');
  document.getElementById('lsm-stage').textContent = `WAL=${lsm.wal.length} | k1=${lsm.get('k1')}`;
}

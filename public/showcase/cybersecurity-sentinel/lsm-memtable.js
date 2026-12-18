const TOMBSTONE = Symbol('TOMBSTONE');
export class CybersecuritySentinelLsmEngine {
  constructor(memLimit = 4) {
    this.memLimit = memLimit;
    this.wal = [];
    this.memTable = new Map();
    this.sstables = [];
  }
  put(key, val) {
    this.wal.push({ op: 'PUT', key, val });
    this.memTable.set(key, val);
    if (this.memTable.size >= this.memLimit) this.flushMemTable();
  }
  delete(key) {
    this.wal.push({ op: 'DEL', key });
    this.memTable.set(key, TOMBSTONE);
    if (this.memTable.size >= this.memLimit) this.flushMemTable();
  }
  get(key) {
    if (this.memTable.has(key)) {
      const v = this.memTable.get(key);
      return v === TOMBSTONE ? undefined : v;
    }
    for (const table of this.sstables) {
      for (const entry of table) {
        if (entry.key === key) return entry.tombstone ? undefined : entry.val;
      }
    }
    return undefined;
  }
  flushMemTable() {
    if (this.memTable.size === 0) return;
    const sorted = Array.from(this.memTable.entries())
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, v]) => (v === TOMBSTONE ? { key, val: undefined, tombstone: true } : { key, val: v, tombstone: false }));
    this.sstables.unshift(sorted);
    this.memTable.clear();
  }
  compactSSTables() {
    if (this.sstables.length === 0) return;
    const merged = new Map();
    for (const table of this.sstables) {
      for (const entry of table) {
        if (!merged.has(entry.key)) merged.set(entry.key, entry);
      }
    }
    const compacted = Array.from(merged.values())
      .filter((e) => !e.tombstone)
      .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    this.sstables = compacted.length ? [compacted] : [];
  }
  recoverFromWal() {
    this.memTable.clear();
    for (const rec of this.wal) {
      if (rec.op === 'PUT') this.memTable.set(rec.key, rec.val);
      else if (rec.op === 'DEL') this.memTable.set(rec.key, TOMBSTONE);
    }
  }
}
if (typeof document !== 'undefined') {
  const lsm = new CybersecuritySentinelLsmEngine(4); lsm.put('k1', 'v1'); lsm.put('k2', 'v2');
  const view = document.getElementById('lsm-view'); const statusEl = document.getElementById('lsm-status');
  const render = (msg = '') => {
    view.textContent = JSON.stringify({ wal: lsm.wal, memKeys: Array.from(lsm.memTable.keys()), sstables: lsm.sstables }, null, 2);
    if (msg) statusEl.textContent = msg;
  };
  document.getElementById('put-btn').addEventListener('click', () => { lsm.put(document.getElementById('k-in').value, document.getElementById('v-in').value); render('Put ok'); });
  document.getElementById('del-btn').addEventListener('click', () => { lsm.delete(document.getElementById('k-in').value); render('Deleted'); });
  document.getElementById('flush-btn').addEventListener('click', () => { lsm.flushMemTable(); render('Flushed'); });
  document.getElementById('compact-btn').addEventListener('click', () => { lsm.compactSSTables(); render('Compacted'); });
  render();
}
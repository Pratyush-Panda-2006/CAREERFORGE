export class AgritechPrecisionFarmingMvccStore {
  constructor() {
    this.nextTs = 1;
    this.versions = new Map();
    this.txns = new Map();
  }

  /** Starts a new snapshot-isolated transaction with a monotonic start timestamp. */
  begin() {
    const txnId = this.nextTs++;
    const activeAtStart = new Set();
    for (const [id, txn] of this.txns.entries()) {
      if (txn.status === 'active') activeAtStart.add(id);
    }
    this.txns.set(txnId, {
      id: txnId,
      startTs: txnId,
      commitTs: null,
      status: 'active',
      activeAtStart,
      writeSet: new Map(),
    });
    return txnId;
  }

  /** Reads the latest committed version visible to txnId's snapshot or its own writeSet. */
  read(txnId, key) {
    const txn = this.txns.get(txnId);
    if (!txn || txn.status !== 'active') throw new Error(`Transaction ${txnId} is not active`);
    if (txn.writeSet.has(key)) return txn.writeSet.get(key);

    const chain = this.versions.get(key) ?? [];
    for (let i = chain.length - 1; i >= 0; i -= 1) {
      const ver = chain[i];
      if (ver.commitTs < txn.startTs && !txn.activeAtStart.has(ver.writerTxnId)) {
        return ver.value;
      }
    }
    return undefined;
  }

  /** Buffers a write inside txnId without exposing dirty state to concurrent readers. */
  write(txnId, key, value) {
    const txn = this.txns.get(txnId);
    if (!txn || txn.status !== 'active') throw new Error(`Transaction ${txnId} is not active`);
    txn.writeSet.set(key, value);
    return true;
  }

  /** Validates First-Committer-Wins write-write conflicts and atomically publishes versions. */
  commit(txnId) {
    const txn = this.txns.get(txnId);
    if (!txn || txn.status !== 'active') throw new Error(`Transaction ${txnId} is not active`);

    for (const key of txn.writeSet.keys()) {
      const chain = this.versions.get(key) ?? [];
      for (const ver of chain) {
        if (ver.commitTs > txn.startTs || (ver.commitTs > 0 && txn.activeAtStart.has(ver.writerTxnId))) {
          txn.status = 'aborted';
          txn.writeSet.clear();
          return { committed: false, conflictKey: key };
        }
      }
    }

    const commitTs = this.nextTs++;
    txn.commitTs = commitTs;
    txn.status = 'committed';

    for (const [key, value] of txn.writeSet.entries()) {
      if (!this.versions.has(key)) this.versions.set(key, []);
      this.versions.get(key).push({ value, commitTs, writerTxnId: txnId });
    }
    return { committed: true, commitTs };
  }

  /** Aborts an active transaction and discards all buffered writes. */
  rollback(txnId) {
    const txn = this.txns.get(txnId);
    if (!txn || txn.status !== 'active') return false;
    txn.status = 'aborted';
    txn.writeSet.clear();
    return true;
  }

  /** Collects obsolete versions strictly older than the oldest active snapshot. */
  garbageCollect() {
    let minActiveStart = Infinity;
    for (const txn of this.txns.values()) {
      if (txn.status === 'active' && txn.startTs < minActiveStart) {
        minActiveStart = txn.startTs;
      }
    }

    let removed = 0;
    for (const [key, chain] of this.versions.entries()) {
      if (chain.length <= 1) continue;
      let keepFloorIdx = -1;
      for (let i = 0; i < chain.length; i += 1) {
        if (chain[i].commitTs < minActiveStart) keepFloorIdx = i;
      }
      if (keepFloorIdx > 0) {
        removed += keepFloorIdx;
        this.versions.set(key, chain.slice(keepFloorIdx));
      }
    }
    return removed;
  }
}

if (typeof document !== 'undefined') {
  const store = new AgritechPrecisionFarmingMvccStore();
  const t0 = store.begin();
  store.write(t0, 'ledger:balance', 100);
  store.commit(t0);

  let txnA = store.begin();
  let txnB = store.begin();
  const $ = (id) => document.getElementById(id);

  const render = (msg = '') => {
    const aState = store.txns.get(txnA)?.status ?? 'none';
    const bState = store.txns.get(txnB)?.status ?? 'none';
    if ($('txn-a-status')) $('txn-a-status').textContent = `Txn #${txnA} (${aState})`;
    if ($('txn-b-status')) $('txn-b-status').textContent = `Txn #${txnB} (${bState})`;
    if ($('alert') && msg) $('alert').textContent = msg;
    if ($('chains')) {
      $('chains').replaceChildren(
        ...[...store.versions.entries()].map(([k, chain]) => {
          const li = document.createElement('li');
          li.textContent = `${k}: ${chain.map((v) => `[val=${v.value}, ts=${v.commitTs}]`).join(' -> ')}`;
          return li;
        })
      );
    }
  };

  $('a-read')?.addEventListener('click', () => {
    try { render(`Txn A read ledger:balance = ${store.read(txnA, 'ledger:balance')}`); }
    catch (e) { render(e.message); }
  });
  $('a-write')?.addEventListener('click', () => {
    try {
      store.write(txnA, 'ledger:balance', Number($('a-val').value));
      render(`Txn A buffered write: ${$('a-val').value}`);
    } catch (e) { render(e.message); }
  });
  $('a-commit')?.addEventListener('click', () => {
    try {
      const r = store.commit(txnA);
      render(r.committed ? `Txn A committed at ts=${r.commitTs}` : `Txn A ABORTED (conflict on ${r.conflictKey})`);
    } catch (e) { render(e.message); }
  });
  $('a-new')?.addEventListener('click', () => { txnA = store.begin(); render(`Started Txn A #${txnA}`); });

  $('b-read')?.addEventListener('click', () => {
    try { render(`Txn B read ledger:balance = ${store.read(txnB, 'ledger:balance')}`); }
    catch (e) { render(e.message); }
  });
  $('b-write')?.addEventListener('click', () => {
    try {
      store.write(txnB, 'ledger:balance', Number($('b-val').value));
      render(`Txn B buffered write: ${$('b-val').value}`);
    } catch (e) { render(e.message); }
  });
  $('b-commit')?.addEventListener('click', () => {
    try {
      const r = store.commit(txnB);
      render(r.committed ? `Txn B committed at ts=${r.commitTs}` : `Txn B ABORTED (conflict on ${r.conflictKey})`);
    } catch (e) { render(e.message); }
  });
  $('b-new')?.addEventListener('click', () => { txnB = store.begin(); render(`Started Txn B #${txnB}`); });

  render('Initialized ledger:balance = 100');
}

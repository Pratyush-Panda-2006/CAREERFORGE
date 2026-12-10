export class CybersecuritySentinelMvccStore {
  constructor() {
    this.nextTxnId = 1;
    this.commitSeq = 0;
    this.versions = new Map();
    this.txns = new Map();
  }

  begin() {
    const id = this.nextTxnId++;
    this.txns.set(id, {
      id,
      snapshotTs: this.commitSeq,
      status: 'ACTIVE',
      writeSet: new Map()
    });
    return id;
  }

  read(txnId, key) {
    const txn = this.txns.get(txnId);
    if (!txn || txn.status !== 'ACTIVE') {
      throw new Error(`Transaction ${txnId} is not active`);
    }
    if (txn.writeSet.has(key)) {
      return txn.writeSet.get(key);
    }
    const chain = this.versions.get(key) || [];
    for (let i = chain.length - 1; i >= 0; i -= 1) {
      if (chain[i].commitTs <= txn.snapshotTs) {
        return chain[i].value;
      }
    }
    return undefined;
  }

  write(txnId, key, value) {
    const txn = this.txns.get(txnId);
    if (!txn || txn.status !== 'ACTIVE') {
      throw new Error(`Transaction ${txnId} is not active`);
    }
    txn.writeSet.set(key, value);
    return true;
  }

  commit(txnId) {
    const txn = this.txns.get(txnId);
    if (!txn || txn.status !== 'ACTIVE') {
      return false;
    }
    for (const key of txn.writeSet.keys()) {
      const chain = this.versions.get(key) || [];
      const latest = chain[chain.length - 1];
      if (latest && latest.commitTs > txn.snapshotTs) {
        txn.status = 'ABORTED';
        return false;
      }
    }
    this.commitSeq += 1;
    const commitTs = this.commitSeq;
    for (const [key, value] of txn.writeSet.entries()) {
      if (!this.versions.has(key)) {
        this.versions.set(key, []);
      }
      this.versions.get(key).push({ commitTs, value, writerTxn: txnId });
    }
    txn.status = 'COMMITTED';
    return true;
  }

  rollback(txnId) {
    const txn = this.txns.get(txnId);
    if (!txn || txn.status !== 'ACTIVE') return false;
    txn.writeSet.clear();
    txn.status = 'ABORTED';
    return true;
  }

  gc(minActiveSnapshotTs = this.commitSeq) {
    let removed = 0;
    for (const [key, chain] of this.versions.entries()) {
      let keepFrom = 0;
      for (let i = chain.length - 1; i >= 0; i -= 1) {
        if (chain[i].commitTs <= minActiveSnapshotTs) {
          keepFrom = i;
          break;
        }
      }
      if (keepFrom > 0) {
        removed += keepFrom;
        this.versions.set(key, chain.slice(keepFrom));
      }
    }
    return removed;
  }
}

if (typeof document !== 'undefined') {
  const store = new CybersecuritySentinelMvccStore();
  const seed = store.begin();
  store.write(seed, 'balance', '100');
  store.commit(seed);

  const stageEl = document.getElementById('mv-stage');
  const logEl = document.getElementById('mv-log');
  const render = () => {
    document.getElementById('mv-ts').textContent = String(store.commitSeq);
    const active = [...store.txns.values()].filter((t) => t.status === 'ACTIVE').length;
    document.getElementById('mv-active').textContent = String(active);
    stageEl.innerHTML = [...store.versions.entries()]
      .map(
        ([k, chain]) =>
          `<div class="row"><span class="pill">${k}</span>${chain
            .map((v) => `<span class="pill hit">@ts${v.commitTs}=${v.value}</span>`)
            .join('')}</div>`
      )
      .join('');
  };

  document.getElementById('mv-begin')?.addEventListener('click', () => {
    const id = store.begin();
    document.getElementById('mv-txn').value = String(id);
    logEl.textContent = `Began Txn #${id}`;
    render();
  });
  document.getElementById('mv-read')?.addEventListener('click', () => {
    const id = Number(document.getElementById('mv-txn').value);
    const k = document.getElementById('mv-key').value;
    const val = store.read(id, k);
    document.getElementById('mv-res').textContent = String(val ?? 'undefined');
    logEl.textContent = `Txn #${id} read ${k} => ${val}`;
  });
  document.getElementById('mv-write')?.addEventListener('click', () => {
    const id = Number(document.getElementById('mv-txn').value);
    const k = document.getElementById('mv-key').value;
    const v = document.getElementById('mv-val').value;
    store.write(id, k, v);
    logEl.textContent = `Txn #${id} buffered write ${k}=${v}`;
  });
  document.getElementById('mv-commit')?.addEventListener('click', () => {
    const id = Number(document.getElementById('mv-txn').value);
    const ok = store.commit(id);
    document.getElementById('mv-res').textContent = ok ? 'COMMITTED' : 'CONFLICT ABORT';
    logEl.textContent = ok ? `Committed Txn #${id}` : `Aborted Txn #${id} due to write-write conflict`;
    render();
  });
  document.getElementById('mv-abort')?.addEventListener('click', () => {
    const id = Number(document.getElementById('mv-txn').value);
    store.rollback(id);
    logEl.textContent = `Rolled back Txn #${id}`;
    render();
  });
  render();
}

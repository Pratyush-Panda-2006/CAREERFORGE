export class FitnessCrossfitProTwoPhaseCoordinator {
  constructor(participants = ['shard-a', 'shard-b', 'shard-c']) {
    this.participants = new Map();
    for (const id of participants) {
      this.participants.set(id, { id, votePolicy: 'READY', state: 'INIT' });
    }
    this.wal = [];
    this.txId = null;
    this.ops = [];
    this.state = 'INIT';
    this.crashed = false;
  }

  setParticipantVote(id, policy) {
    const shard = this.participants.get(id);
    if (!shard) throw new Error(`Unknown participant: ${id}`);
    shard.votePolicy = policy;
  }

  beginTransaction(txId, ops = []) {
    this.txId = txId;
    this.ops = Array.isArray(ops) ? [...ops] : [ops];
    this.state = 'INIT';
    this.crashed = false;
    for (const shard of this.participants.values()) {
      shard.state = 'INIT';
    }
    this.wal.push({ seq: this.wal.length + 1, txId, type: 'BEGIN', ops: this.ops });
    return { txId, state: this.state };
  }

  runPreparePhase() {
    if (!this.txId) throw new Error('No active transaction');
    if (this.crashed) throw new Error('Coordinator crashed');
    this.state = 'PREPARING';
    const votes = {};
    let allReady = true;
    for (const [id, shard] of this.participants.entries()) {
      if (shard.votePolicy === 'READY') {
        shard.state = 'PREPARED';
        votes[id] = 'VOTE_COMMIT';
      } else if (shard.votePolicy === 'TIMEOUT') {
        shard.state = 'TIMEOUT';
        votes[id] = 'TIMEOUT';
        allReady = false;
      } else {
        shard.state = 'ABORTED';
        votes[id] = 'VOTE_ABORT';
        allReady = false;
      }
    }
    this.state = allReady ? 'PREPARED' : 'ABORT_PENDING';
    this.wal.push({
      seq: this.wal.length + 1,
      txId: this.txId,
      type: allReady ? 'PREPARE_OK' : 'PREPARE_FAIL',
      votes,
    });
    return { allReady, state: this.state, votes };
  }

  runCommitOrAbort() {
    if (!this.txId) throw new Error('No active transaction');
    if (this.crashed) throw new Error('Coordinator crashed');
    const shouldCommit = this.state === 'PREPARED';
    const decision = shouldCommit ? 'COMMIT' : 'ABORT';
    this.wal.push({ seq: this.wal.length + 1, txId: this.txId, type: decision });
    for (const shard of this.participants.values()) {
      shard.state = shouldCommit ? 'COMMITTED' : 'ABORTED';
    }
    this.state = shouldCommit ? 'COMMITTED' : 'ABORTED';
    this.wal.push({ seq: this.wal.length + 1, txId: this.txId, type: `${decision}_END` });
    return { decision, state: this.state };
  }

  simulateCrash() {
    this.crashed = true;
    this.wal.push({ seq: this.wal.length + 1, txId: this.txId, type: 'CRASH' });
  }

  recoverFromWal() {
    this.crashed = false;
    const latestTx = [...this.wal].reverse().find((e) => e.txId);
    if (!latestTx) {
      this.state = 'INIT';
      return { recoveredState: 'INIT', txId: null };
    }
    const txId = latestTx.txId;
    const entries = this.wal.filter((e) => e.txId === txId);
    const hasCommit = entries.some((e) => e.type === 'COMMIT');
    const hasAbort = entries.some((e) => e.type === 'ABORT');
    let finalState = 'ABORTED';
    if (hasCommit && !hasAbort) {
      finalState = 'COMMITTED';
    }
    for (const shard of this.participants.values()) {
      shard.state = finalState;
    }
    this.state = finalState;
    this.wal.push({ seq: this.wal.length + 1, txId, type: `RECOVERED_${finalState}` });
    return { recoveredState: finalState, txId };
  }
}

if (typeof document !== 'undefined') {
  const coord = new FitnessCrossfitProTwoPhaseCoordinator(['shard-a', 'shard-b', 'shard-c']);
  const txInput = document.getElementById('tx-id');
  const opsInput = document.getElementById('tx-ops');
  const coordStateEl = document.getElementById('coord-state');
  const shardsEl = document.getElementById('shards');
  const walEl = document.getElementById('wal-list');

  function render() {
    coordStateEl.textContent = coord.crashed ? `${coord.state} (CRASHED)` : coord.state;
    coordStateEl.className = `badge state-${coord.state.toLowerCase().includes('commit') ? 'committed' : coord.state.toLowerCase().includes('abort') ? 'aborted' : coord.state.toLowerCase().includes('prepar') ? 'prepared' : 'init'}`;

    const cards = [];
    for (const shard of coord.participants.values()) {
      const card = document.createElement('div');
      card.className = 'card';
      const title = document.createElement('div');
      title.textContent = `${shard.id}: ${shard.state}`;
      const sel = document.createElement('select');
      for (const optVal of ['READY', 'ABORT', 'TIMEOUT']) {
        const opt = document.createElement('option');
        opt.value = optVal;
        opt.textContent = optVal;
        if (shard.votePolicy === optVal) opt.selected = true;
        sel.appendChild(opt);
      }
      sel.addEventListener('change', () => {
        coord.setParticipantVote(shard.id, sel.value);
      });
      card.append(title, sel);
      cards.push(card);
    }
    shardsEl.replaceChildren(...cards);

    const items = coord.wal.map((entry) => {
      const li = document.createElement('li');
      li.textContent = `#${entry.seq} [${entry.txId ?? '-'}] ${entry.type}`;
      return li;
    });
    walEl.replaceChildren(...items);
  }

  document.getElementById('btn-begin')?.addEventListener('click', () => {
    coord.beginTransaction(txInput.value.trim() || 'tx-1001', opsInput.value.split(','));
    render();
  });
  document.getElementById('btn-prepare')?.addEventListener('click', () => {
    try { coord.runPreparePhase(); } catch { /* crashed */ }
    render();
  });
  document.getElementById('btn-decide')?.addEventListener('click', () => {
    try { coord.runCommitOrAbort(); } catch { /* crashed */ }
    render();
  });
  document.getElementById('btn-crash')?.addEventListener('click', () => {
    coord.simulateCrash();
    render();
  });
  document.getElementById('btn-recover')?.addEventListener('click', () => {
    coord.recoverFromWal();
    render();
  });
  render();
}

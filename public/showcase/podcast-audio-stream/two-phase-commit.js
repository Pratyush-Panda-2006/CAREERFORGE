export class PodcastAudioStreamTwoPhaseCoordinator {
  constructor(shards = ['shard-a', 'shard-b', 'shard-c']) {
    this.participants = shards.map((id) => ({ id, vote: 'READY', state: 'INIT' }));
    this.wal = [];
    this.txId = null;
    this.ops = [];
    this.state = 'IDLE';
  }
  beginTransaction(txId, ops = []) {
    this.txId = txId;
    this.ops = [...ops];
    this.state = 'INIT';
    this.participants.forEach((p) => { p.state = 'INIT'; });
    this.wal.push({ txId, phase: 'BEGIN', ops: [...this.ops] });
    return { txId, state: this.state };
  }
  setParticipantVote(id, vote) {
    const p = this.participants.find((s) => s.id === id);
    if (p) p.vote = vote;
  }
  runPreparePhase() {
    if (!this.txId) throw new Error('No active transaction');
    const votes = this.participants.map((p) => {
      if (p.vote === 'READY') {
        p.state = 'PREPARED';
        return { id: p.id, vote: 'VOTE_COMMIT' };
      }
      p.state = 'ABORTED';
      return { id: p.id, vote: p.vote === 'TIMEOUT' ? 'TIMEOUT' : 'VOTE_ABORT' };
    });
    const allCommit = votes.every((v) => v.vote === 'VOTE_COMMIT');
    this.state = allCommit ? 'PREPARED' : 'ABORTING';
    this.wal.push({ txId: this.txId, phase: 'PREPARE', allCommit, votes });
    return { allCommit, votes };
  }
  runCommitOrAbort() {
    if (!this.txId) throw new Error('No active transaction');
    const decision = this.state === 'PREPARED' ? 'COMMIT' : 'ABORT';
    this.state = decision === 'COMMIT' ? 'COMMITTED' : 'ABORTED';
    this.participants.forEach((p) => { p.state = this.state; });
    this.wal.push({ txId: this.txId, phase: decision });
    return { txId: this.txId, decision, state: this.state };
  }
  recoverFromWal() {
    const last = this.wal[this.wal.length - 1];
    if (!last) return { recoveredState: 'IDLE' };
    if (last.phase === 'COMMIT') {
      this.state = 'COMMITTED';
    } else if (last.phase === 'ABORT') {
      this.state = 'ABORTED';
    } else if (last.phase === 'PREPARE' && last.allCommit) {
      this.state = 'COMMITTED';
      this.wal.push({ txId: last.txId, phase: 'COMMIT', recovered: true });
    } else {
      this.state = 'ABORTED';
      this.wal.push({ txId: last.txId, phase: 'ABORT', recovered: true });
    }
    this.participants.forEach((p) => { p.state = this.state; });
    return { recoveredState: this.state, txId: last.txId };
  }
}

if (typeof document !== 'undefined') {
  const coord = new PodcastAudioStreamTwoPhaseCoordinator();
  const shardEl = document.getElementById('shard-list');
  const walEl = document.getElementById('wal-log');
  const render = () => {
    shardEl.replaceChildren(...coord.participants.map((p) => {
      const card = document.createElement('div');
      card.className = `shard-card ${p.state.toLowerCase()}`;
      const title = document.createElement('strong');
      title.textContent = `${p.id} · ${p.state}`;
      const sel = document.createElement('select');
      ['READY', 'ABORT', 'TIMEOUT'].forEach((v) => {
        const opt = document.createElement('option');
        opt.value = v;
        opt.textContent = v;
        if (p.vote === v) opt.selected = true;
        sel.appendChild(opt);
      });
      sel.addEventListener('change', () => coord.setParticipantVote(p.id, sel.value));
      card.append(title, sel);
      return card;
    }));
    walEl.replaceChildren(...coord.wal.map((entry) => {
      const li = document.createElement('li');
      li.textContent = JSON.stringify(entry);
      return li;
    }));
  };
  document.getElementById('btn-begin').addEventListener('click', () => {
    coord.beginTransaction(document.getElementById('tx-id').value.trim() || 'TX-101', ['write']);
    render();
  });
  document.getElementById('btn-prepare').addEventListener('click', () => {
    if (!coord.txId) coord.beginTransaction(document.getElementById('tx-id').value.trim() || 'TX-101', ['write']);
    coord.runPreparePhase();
    render();
  });
  document.getElementById('btn-decide').addEventListener('click', () => {
    if (!coord.txId) return;
    coord.runCommitOrAbort();
    render();
  });
  document.getElementById('btn-crash').addEventListener('click', () => {
    coord.recoverFromWal();
    render();
  });
  coord.beginTransaction('TX-101', ['write-segment']);
  render();
}

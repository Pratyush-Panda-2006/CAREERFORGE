const shards = ['Build', 'Test', 'Deploy'];
const choices = ['Ready', 'Abort', 'Timeout'];

export class DeveloperPortfolioTwoPhaseCoordinator {
  constructor(wal = [], persist = () => {}) {
    this.wal = structuredClone(wal);
    this.persist = persist;
    this.reset();
  }

  reset() {
    this.state = 'Init';
    this.txId = null;
    this.ops = null;
    this.decision = null;
    this.participants = shards.map(name => ({ name, vote: null, state: 'Init' }));
  }

  // The same reducer handles live events and replay. Publish only durable records.
  append(type, fields = {}) {
    const entry = { txId: this.txId, type, ...fields };
    const next = [...this.wal, entry];
    this.persist(next);
    this.wal = next;
    this.apply(entry);
  }

  apply(entry) {
    switch (entry.type) {
      case 'BEGIN':
        this.reset();
        this.txId = entry.txId;
        this.ops = structuredClone(entry.ops);
        break;
      case 'PREPARE':
        this.state = 'Preparing';
        break;
      case 'VOTE': {
        const participant = this.participants.find(p => p.name === entry.shard);
        participant.vote = entry.vote;
        participant.state = { Ready: 'Prepared', Abort: 'Aborted', Timeout: 'Init' }[entry.vote];
        if (this.participants.every(p => p.vote)) {
          this.state = this.unanimous() ? 'Prepared' : 'Abort pending';
        }
        break;
      }
      case 'DECISION':
        this.decision = entry.outcome;
        this.state = entry.outcome + ' pending delivery';
        break;
      case 'COMPLETE':
        this.state = this.decision === 'Commit' ? 'Committed' : 'Aborted';
        for (const participant of this.participants) participant.state = this.state;
        break;
    }
  }

  unanimous() {
    return this.participants.every(p => p.vote === 'Ready');
  }

  beginTransaction(txId, ops) {
    if (this.wal.length && this.wal.at(-1).type !== 'COMPLETE') throw new Error('Finish or recover the current transaction first.');
    if (typeof txId !== 'string' || !txId.trim() || this.wal.some(e => e.txId === txId.trim())) {
      throw new Error('Enter a unique transaction ID.');
    }
    if (!Array.isArray(ops) || !ops.length) throw new Error('Provide a non-empty JSON array of operations.');
    this.append('BEGIN', { txId: txId.trim(), ops: structuredClone(ops) });
  }

  get complete() {
    return ['Committed', 'Aborted'].includes(this.state);
  }

  runPreparePhase(votes = shards.map(() => 'Ready')) {
    if (!this.txId || this.state !== 'Init') throw new Error('Begin a new transaction first.');
    if (!Array.isArray(votes) || votes.length !== shards.length ||
        !shards.every((_, i) => choices.includes(votes[i]))) {
      throw new Error('Choose Ready, Abort or Timeout for each shard.');
    }
    this.append('PREPARE');
    shards.forEach((shard, i) => this.append('VOTE', { shard, vote: votes[i] }));
    return this.state;
  }

  runCommitOrAbort({ deferDelivery = false } = {}) {
    if (!['Prepared', 'Abort pending'].includes(this.state)) throw new Error('Prepare first.');
    const blockers = this.participants.filter(p => p.vote !== 'Ready');
    this.append('DECISION', {
      outcome: blockers.length ? 'Abort' : 'Commit',
      reason: blockers.length ? blockers.map(p => p.name + ' · ' + p.vote).join(', ') : 'All shards ready'
    });
    if (!deferDelivery) this.deliver();
    return this.decision;
  }

  deliver() {
    if (!this.decision) throw new Error('No durable decision.');
    if (!this.complete) this.append('COMPLETE');
    return this.state;
  }

  recoverFromWal() {
    this.reset();
    for (const entry of this.wal) this.apply(entry);
    // Presumed abort until a decision is durable, even after unanimous votes.
    if (this.txId && !this.decision) {
      this.append('DECISION', { outcome: 'Abort', recovery: true, reason: 'No decision before crash' });
    }
    if (this.decision) this.deliver();
    return this.state;
  }
}

function mount() {
  const get = id => document.getElementById(id);
  const key = 'developer-portfolio.2pc.v1';
  const read = () => JSON.parse(sessionStorage.getItem(key) || '[]');
  const create = () => new DeveloperPortfolioTwoPhaseCoordinator(read(), wal =>
    sessionStorage.setItem(key, JSON.stringify(wal)));
  let engine = create();
  let offline = engine.wal.length > 0 && engine.wal.at(-1).type !== 'COMPLETE';
  if (!offline) engine.recoverFromWal();
  const latest = engine.wal.findLast(entry => entry.type === 'BEGIN');
  if (latest) get('payload').value = JSON.stringify(latest.ops);

  const cards = shards.map(name => {
    const card = get('template').content.firstElementChild.cloneNode(true);
    card.querySelector('h3').textContent = name;
    const select = card.querySelector('select');
    select.setAttribute('aria-label', name + ' vote');
    for (const choice of choices) select.add(new Option(choice));
    get('shards').append(card);
    return card;
  });

  function render() {
    const idle = !offline && (!engine.txId || engine.complete);
    const voting = idle || (!offline && engine.state === 'Init');
    const state = offline ? 'Offline' : engine.state;
    get('status').textContent = state;
    get('transaction').textContent = engine.wal.at(-1)?.txId ?? 'New transaction';
    get('status').dataset.state = state;
    get('payload').disabled = !idle;
    get('crash').disabled = offline || idle;
    get('recover').disabled = !offline;
    get('replay').hidden = !offline;
    if (offline) {
      const last = engine.wal.at(-1);
      get('replay').textContent = last?.type === 'DECISION' ?
        'Recovery will deliver the logged decision (' + last.outcome + ') to all shards.' :
        'No decision was logged. Recovery will abort this transaction.';
    }
    get('next').disabled = offline;
    get('clear').disabled = offline || !engine.complete;
    get('next').textContent = idle ? 'Begin transaction' : voting ? '01 · Prepare' :
      engine.decision ? 'Deliver decision' : '02 · Log decision';
    cards.forEach((card, i) => {
      const participant = engine.participants[i];
      const badge = card.querySelector('output');
      badge.textContent = offline ? 'Unknown' : participant.state;
      badge.dataset.state = badge.textContent;
      const select = card.querySelector('select');
      select.disabled = !voting;
      const recorded = card.querySelector('small');
      recorded.textContent = participant.vote ? 'Recorded vote · ' + participant.vote : 'Awaiting vote';
      recorded.hidden = offline || !engine.txId || idle;
      if (participant.vote) select.value = participant.vote;
    });
    const log = get('log');
    log.replaceChildren();
    for (const entry of engine.wal) {
      const row = document.createElement('li');
      row.textContent = [entry.txId, entry.type, entry.shard, entry.vote, entry.outcome, entry.reason,
        entry.recovery && '(recovery)', entry.ops && JSON.stringify(entry.ops)].filter(Boolean).join(' · ');
      log.append(row);
    }
    get('count').textContent = engine.wal.length + (engine.wal.length === 1 ? ' record' : ' records');
    log.scrollTop = log.scrollHeight;
  }

  function action(id, handler) {
    get(id).onclick = () => {
      get('error').textContent = '';
      try {
        handler();
      } catch (error) {
        if (engine.state === 'Preparing') offline = true;
        get('error').textContent = error.message;
      }
      render();
    };
  }

  action('next', () => {
    if (!engine.txId || engine.complete) {
      const number = engine.wal.filter(e => e.type === 'BEGIN').length + 1;
      engine.beginTransaction('TX-' + number, JSON.parse(get('payload').value));
    } else if (engine.state === 'Init') {
      engine.runPreparePhase(cards.map(card => card.querySelector('select').value));
    } else if (!engine.decision) {
      engine.runCommitOrAbort({ deferDelivery: true });
    } else {
      engine.deliver();
    }
  });
  action('clear', () => {
    if (!engine.complete || offline) return;
    sessionStorage.removeItem(key);
    engine = create();
    get('payload').value = get('payload').defaultValue;
    for (const card of cards) card.querySelector('select').value = 'Ready';
  });
  action('crash', () => {
    engine = create();
    offline = true;
  });
  action('recover', () => {
    engine.recoverFromWal();
    offline = false;
  });
  render();
}

if (typeof document !== 'undefined' && document.getElementById('shards')) mount();

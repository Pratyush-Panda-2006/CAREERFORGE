const SHARDS = ['Inventory', 'Payments', 'Orders'];
const VOTES = ['Ready', 'Abort', 'Timeout'];
const STORAGE_KEY = 'ecommerce-store.two-phase-commit.v1';

function initialState() {
  return {
    txId: null, ops: [], phase: 'Init', decision: null,
    participants: SHARDS.map(name => ({ name, state: 'Init', vote: null, acknowledged: false })),
  };
}

// Live execution and WAL replay use the same transitions.
function applyRecord(state, record) {
  switch (record.type) {
    case 'BEGIN':
      return { ...initialState(), txId: record.txId, ops: record.ops };
    case 'PREPARE':
      state.phase = 'Preparing';
      break;
    case 'VOTE':
    case 'TIMEOUT': {
      const shard = state.participants.find(p => p.name === record.shard);
      shard.vote = record.type === 'TIMEOUT' ? 'Timeout' : record.vote;
      shard.state = { Ready: 'Prepared', Abort: 'Aborted', Timeout: 'Init' }[shard.vote];
      if (state.participants.every(p => p.vote !== null)) {
        state.phase = state.participants.every(p => p.vote === 'Ready') ? 'Prepared' : 'Abort pending';
      }
      break;
    }
    case 'COMMIT':
    case 'ABORT':
      state.decision = record.type;
      state.phase = record.type === 'COMMIT' ? 'Committed' : 'Aborted';
      break;
    case 'ACK': {
      const shard = state.participants.find(p => p.name === record.shard);
      shard.acknowledged = true;
      shard.state = state.phase;
      break;
    }
    default:
      throw new Error('Unknown WAL record.');
  }
  return state;
}

export class EcommerceStoreTwoPhaseCoordinator {
  #wal;
  #persist;
  #state = initialState();
  #offline = false;

  // persist(nextWal) must synchronously save all records or throw.
  constructor({ wal = [], persist = () => {} } = {}) {
    if (!Array.isArray(wal)) throw new Error('Expected a WAL record array.');
    this.#wal = structuredClone(wal);
    this.#persist = persist;
    if (wal.length) {
      this.#state = this.#wal.reduce(applyRecord, initialState());
      if (!this.complete) this.crash();
    }
  }

  get state() { return structuredClone(this.#state); }
  get wal() { return structuredClone(this.#wal); }
  get offline() { return this.#offline; }
  get complete() { return this.#state.participants.every(p => p.acknowledged); }

  #requireOnline() {
    if (this.#offline) throw new Error('Recover the coordinator from its WAL first.');
  }

  #append(type, fields = {}) {
    const record = { txId: this.#state.txId, type, ...fields };
    const next = [...this.#wal, record];
    try {
      this.#persist(structuredClone(next));
    } catch (error) {
      this.crash();
      throw error;
    }
    this.#wal = next;
    this.#state = applyRecord(this.#state, record);
  }

  beginTransaction(txId, ops) {
    this.#requireOnline();
    if (this.#state.txId && !this.complete) throw new Error('Finish the active transaction first.');
    if (typeof txId !== 'string' || !txId.trim()) throw new Error('Enter a transaction ID.');
    const id = txId.trim();
    if (this.#wal.some(r => r.txId === id)) throw new Error('Choose a new transaction ID.');
    if (!Array.isArray(ops) || !ops.length) throw new Error('Enter a non-empty JSON array of operations.');
    this.#append('BEGIN', { txId: id, ops: structuredClone(ops) });
  }

  // A timeout represents the coordinator's deadline expiring without a vote.
  runPreparePhase(votes = SHARDS.map(() => 'Ready')) {
    this.#requireOnline();
    if (!this.#state.txId || this.#state.phase !== 'Init') throw new Error('Begin a transaction first.');
    if (!Array.isArray(votes) || votes.length !== SHARDS.length || !SHARDS.every((_, i) => VOTES.includes(votes[i]))) {
      throw new Error('Choose Ready, Abort or Timeout for every shard.');
    }
    this.#append('PREPARE');
    SHARDS.forEach((shard, i) => {
      if (votes[i] === 'Timeout') this.#append('TIMEOUT', { shard });
      else this.#append('VOTE', { shard, vote: votes[i] });
    });
    return this.#state.phase;
  }

  runCommitOrAbort({ deferDelivery = false } = {}) {
    this.#requireOnline();
    const { phase, participants, decision } = this.#state;
    if (!decision) {
      if (!['Prepared', 'Abort pending'].includes(phase)) throw new Error('Collect shard votes first.');
      const veto = participants.find(p => p.vote !== 'Ready');
      if (veto) this.#append('ABORT', { reason: `${veto.name} · ${veto.vote}` });
      else this.#append('COMMIT', { reason: 'All shards voted Ready' });
    }
    if (!deferDelivery) this.deliverDecision();
    return this.#state.decision;
  }

  deliverDecision() {
    this.#requireOnline();
    if (!this.#state.decision) throw new Error('Record a decision first.');
    for (const participant of this.#state.participants) {
      if (!participant.acknowledged) this.#append('ACK', { shard: participant.name });
    }
  }

  crash() {
    this.#state = initialState();
    this.#offline = true;
  }

  recoverFromWal() {
    this.#state = this.#wal.reduce(applyRecord, initialState());
    this.#offline = false;
    if (!this.#state.txId) return this.state;
    // Presumed abort: even unanimous votes alone cannot authorize delivery.
    if (!this.#state.decision) this.#append('ABORT', { reason: 'Recovery before a durable decision' });
    this.deliverDecision();
    return this.state;
  }
}

function mountSimulator() {
  const byId = id => document.getElementById(id);
  const idInput = byId('tx-id');
  const opsInput = byId('ops');
  const advance = byId('advance');
  const interrupt = byId('interrupt');
  const message = byId('message');
  const defaultPayload = opsInput.value;
  let engine;
  try {
    const saved = sessionStorage.getItem(STORAGE_KEY);
    engine = new EcommerceStoreTwoPhaseCoordinator({
      wal: saved === null ? [] : JSON.parse(saved),
      persist: wal => sessionStorage.setItem(STORAGE_KEY, JSON.stringify(wal)),
    });
  } catch {
    byId('connection').textContent = 'WAL unavailable';
    byId('connection').classList.add('offline');
    message.textContent = 'The session WAL could not be opened. Check browser storage or start in a fresh tab.';
    message.classList.add('error');
    advance.disabled = true;
    return;
  }

  const cards = SHARDS.map(name => {
    const card = byId('shard-template').content.firstElementChild.cloneNode(true);
    card.querySelector('h3').textContent = name;
    card.querySelector('legend').textContent = name + ' vote';
    const group = card.querySelector('fieldset');
    for (const vote of VOTES) {
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = name;
      input.value = vote;
      input.checked = vote === 'Ready';
      const caption = document.createElement('span');
      caption.textContent = vote;
      label.append(input, caption);
      group.append(label);
    }
    byId('shards').append(card);
    return card;
  });

  // The journal stays readable while the coordinator's volatile state is offline.
  const visibleState = () => engine.offline ? engine.wal.reduce(applyRecord, initialState()) : engine.state;
  let draft = !engine.offline && !engine.state.txId;
  function restoreInputs() {
    const state = visibleState();
    if (!state.txId) return;
    idInput.value = state.txId;
    opsInput.value = JSON.stringify(state.ops, null, 2);
    state.participants.forEach((p, i) => {
      for (const input of cards[i].querySelectorAll('input')) input.checked = input.value === p.vote;
    });
  }

  function renderLog(wal) {
    const entries = document.createDocumentFragment();
    for (const [i, record] of wal.entries()) {
      const row = document.createElement('tr');
      row.dataset.type = record.type;
      let detail = record.reason ?? record.shard;
      if (record.type === 'BEGIN') detail = `${record.ops.length} checkout operation(s)`;
      if (record.type === 'PREPARE') detail = 'Request votes from every shard';
      if (record.type === 'VOTE') detail = record.shard + ' · ' + record.vote;
      if (record.type === 'TIMEOUT') detail = record.shard + ' · Vote deadline expired';
      for (const value of [String(i + 1).padStart(3, '0'), record.txId, record.type, detail]) {
        row.insertCell().textContent = value;
      }
      entries.append(row);
    }
    byId('records').replaceChildren(entries);
    byId('record-count').textContent = `${wal.length} record${wal.length === 1 ? '' : 's'}`;
    byId('empty-log').hidden = wal.length > 0;
  }

  function setStateBadge(badge, state) {
    badge.textContent = state;
    badge.dataset.state = state;
  }

  function render() {
    const state = draft ? initialState() : visibleState();
    const { offline } = engine;
    const stage = state.decision ? (engine.complete ? 3 : 2) : (state.phase === 'Init' ? 0 : 1);
    byId('connection').textContent = offline ? 'Coordinator offline' : 'Coordinator online';
    byId('connection').classList.toggle('offline', offline);
    setStateBadge(byId('coord-state'), offline ? 'Offline' : state.phase);
    const ackCount = state.participants.filter(p => p.acknowledged).length;
    byId('coord-detail').textContent = state.decision ? `${state.txId} · ${ackCount}/${SHARDS.length} ACKs` : state.txId ?? 'Awaiting transaction';
    document.querySelectorAll('.steps li').forEach((el, i) => {
      if (i === stage && !offline) el.setAttribute('aria-current', 'step');
      else el.removeAttribute('aria-current');
    });
    state.participants.forEach((p, i) => {
      setStateBadge(cards[i].querySelector('.state'), p.state);
      cards[i].querySelector('fieldset').disabled = offline || state.phase !== 'Init';
    });
    idInput.disabled = opsInput.disabled = !draft || offline;
    advance.disabled = offline;
    interrupt.disabled = !offline && (draft || engine.complete);
    interrupt.textContent = offline ? 'Recover from WAL' : 'Crash coordinator';
    if (draft) advance.textContent = 'Begin transaction';
    else if (engine.complete) advance.textContent = 'New transaction';
    else if (state.decision) advance.textContent = 'Deliver decision';
    else if (state.phase === 'Init') advance.textContent = 'Collect votes';
    else advance.textContent = 'Record decision';
    renderLog(engine.wal);
  }

  function act(action) {
    try {
      message.textContent = action();
      message.classList.remove('error');
    } catch (error) {
      message.textContent = error.message;
      message.classList.add('error');
    }
    render();
  }

  advance.addEventListener('click', () => act(() => {
    if (draft) {
      let ops;
      try { ops = JSON.parse(opsInput.value); }
      catch { throw new Error('Enter valid JSON in Operations.'); }
      engine.beginTransaction(idInput.value, ops);
      draft = false;
      return 'Transaction logged. Collect the votes to start phase one.';
    }
    if (engine.complete) {
      draft = true;
      const used = new Set(engine.wal.map(r => r.txId));
      let n = used.size + 1;
      do { idInput.value = 'TX-' + String(n++).padStart(4, '0'); } while (used.has(idInput.value));
      opsInput.value = defaultPayload;
      for (const card of cards) card.querySelector('input').checked = true;
      return 'Set the payload and votes for the next checkout.';
    }
    if (engine.state.decision) {
      engine.deliverDecision();
      return 'All three shards acknowledged ' + engine.state.decision + '.';
    }
    if (engine.state.phase === 'Init') {
      const votes = cards.map(card => card.querySelector('input:checked').value);
      engine.runPreparePhase(votes);
      return engine.state.phase === 'Prepared' ? 'All shards are prepared. Record the decision to make it durable.' : 'Unanimity failed. The coordinator must record an abort.';
    }
    const decision = engine.runCommitOrAbort({ deferDelivery: true });
    return decision + ' is durable. Deliver it or crash to test replay.';
  }));

  interrupt.addEventListener('click', () => act(() => {
    if (!engine.offline) {
      engine.crash();
      return 'Coordinator offline. The journal shows the last durable state.';
    }
    const state = engine.recoverFromWal();
    draft = !state.txId;
    restoreInputs();
    return state.txId ? `Recovered ${state.txId}. All shards are ${state.phase.toLowerCase()}.` : 'Recovered an empty WAL. Begin a transaction.';
  }));

  restoreInputs();
  if (engine.offline) message.textContent = 'An interrupted transaction was found. Recover from the WAL to finish it.';
  else if (engine.complete) message.textContent = 'All shards acknowledged the recorded decision.';
  render();
}

if (typeof document !== 'undefined' && document.getElementById('two-phase-lab')) mountSimulator();

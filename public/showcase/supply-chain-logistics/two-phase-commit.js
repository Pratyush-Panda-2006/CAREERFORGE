const VALID_VOTE_POLICIES = Object.freeze(['READY', 'ABORT', 'TIMEOUT']);
const DEFAULT_PARTICIPANTS = Object.freeze([
  'warehouse-hub',
  'customs-shard',
  'carrier-ledger',
]);

const SHARD_LABELS = new Map([
  ['warehouse-hub', 'Warehouse Inventory Allocation'],
  ['customs-shard', 'Customs Clearance & Manifest'],
  ['carrier-ledger', 'Intermodal Carrier Booking'],
]);

function normalizeOps(ops) {
  if (Array.isArray(ops)) {
    return ops
      .map((op) => (typeof op === 'string' ? op.trim() : op))
      .filter((op) => op !== '' && op !== null && op !== undefined);
  }
  if (typeof ops === 'string') {
    const trimmed = ops.trim();
    return trimmed ? [trimmed] : [];
  }
  if (ops === null || ops === undefined) {
    return [];
  }
  return [ops];
}

function getLatestTxSlice(wal, txId) {
  const txEntries = wal.filter((entry) => entry.txId === txId);
  let lastBeginIdx = -1;
  for (let i = txEntries.length - 1; i >= 0; i -= 1) {
    if (txEntries[i].type === 'BEGIN') {
      lastBeginIdx = i;
      break;
    }
  }
  return lastBeginIdx >= 0 ? txEntries.slice(lastBeginIdx) : txEntries;
}

export class SupplyChainLogisticsTwoPhaseCoordinator {
  constructor(participants = [...DEFAULT_PARTICIPANTS]) {
    if (!Array.isArray(participants) || participants.length === 0) {
      throw new Error('Participants must be a non-empty array of shard IDs');
    }

    this.participants = new Map();
    for (const rawId of participants) {
      if (typeof rawId !== 'string' || !rawId.trim()) {
        throw new Error('Each participant shard ID must be a non-empty string');
      }
      const id = rawId.trim();
      if (this.participants.has(id)) {
        throw new Error(`Duplicate participant shard ID: ${id}`);
      }
      this.participants.set(id, {
        id,
        votePolicy: 'READY',
        state: 'INIT',
        lastVote: null,
      });
    }

    this.wal = [];
    this.txId = null;
    this.ops = [];
    this.state = 'INIT';
    this.crashed = false;
    this.lastVotes = {};
  }

  #appendWal(type, extra = {}) {
    const entry = {
      seq: this.wal.length + 1,
      txId: this.txId,
      type,
      ...extra,
    };
    this.wal.push(entry);
    return entry;
  }

  setParticipantVote(id, policy) {
    const shard = this.participants.get(id);
    if (!shard) {
      throw new Error(`Unknown participant: ${id}`);
    }
    if (!VALID_VOTE_POLICIES.includes(policy)) {
      throw new Error(`Invalid vote policy "${policy}". Expected READY, ABORT, or TIMEOUT`);
    }
    shard.votePolicy = policy;
    return { id: shard.id, votePolicy: shard.votePolicy };
  }

  beginTransaction(txId, ops = []) {
    if (this.crashed) {
      throw new Error('Coordinator crashed — run recoverFromWal() before beginning a transaction');
    }
    if (typeof txId !== 'string' || !txId.trim()) {
      throw new Error('Transaction ID must be a non-empty string');
    }

    const cleanTxId = txId.trim();
    const cleanOps = normalizeOps(ops);

    this.txId = cleanTxId;
    this.ops = cleanOps;
    this.state = 'INIT';
    this.lastVotes = {};

    for (const shard of this.participants.values()) {
      shard.state = 'INIT';
      shard.lastVote = null;
    }

    this.#appendWal('BEGIN', { ops: [...cleanOps] });
    return { txId: this.txId, state: this.state, ops: [...this.ops] };
  }

  runPreparePhase() {
    if (!this.txId) {
      throw new Error('No active transaction');
    }
    if (this.crashed) {
      throw new Error('Coordinator crashed — run recoverFromWal() first');
    }
    if (this.state !== 'INIT') {
      throw new Error(`Cannot run prepare phase from state ${this.state}`);
    }

    this.state = 'PREPARING';
    this.#appendWal('PREPARE_REQUEST', {
      participants: Array.from(this.participants.keys()),
    });

    const voteEntries = [];
    let allReady = true;

    for (const [id, shard] of this.participants.entries()) {
      if (shard.votePolicy === 'READY') {
        shard.state = 'PREPARED';
        shard.lastVote = 'VOTE_COMMIT';
        voteEntries.push([id, 'VOTE_COMMIT']);
      } else if (shard.votePolicy === 'TIMEOUT') {
        shard.state = 'TIMEOUT';
        shard.lastVote = 'TIMEOUT';
        voteEntries.push([id, 'TIMEOUT']);
        allReady = false;
      } else {
        shard.state = 'ABORTED';
        shard.lastVote = 'VOTE_ABORT';
        voteEntries.push([id, 'VOTE_ABORT']);
        allReady = false;
      }
    }

    const votes = Object.fromEntries(voteEntries);
    this.lastVotes = { ...votes };
    this.state = allReady ? 'PREPARED' : 'ABORT_PENDING';

    this.#appendWal(allReady ? 'PREPARE_OK' : 'PREPARE_FAIL', {
      votes: { ...votes },
    });

    return { allReady, state: this.state, votes };
  }

  runCommitOrAbort() {
    if (!this.txId) {
      throw new Error('No active transaction');
    }
    if (this.crashed) {
      throw new Error('Coordinator crashed — run recoverFromWal() first');
    }
    if (this.state === 'COMMITTED' || this.state === 'ABORTED') {
      throw new Error(`Transaction ${this.txId} is already finalized as ${this.state}`);
    }

    const shouldCommit = this.state === 'PREPARED';
    const decision = shouldCommit ? 'COMMIT' : 'ABORT';
    const terminalState = shouldCommit ? 'COMMITTED' : 'ABORTED';

    // Write-ahead durability: persist the coordinator decision before mutating shards.
    this.#appendWal(decision);

    for (const shard of this.participants.values()) {
      shard.state = terminalState;
    }
    this.state = terminalState;

    this.#appendWal(`${decision}_END`);
    return { decision, state: this.state };
  }

  simulateCrash(detail = null) {
    this.crashed = true;
    const reason = detail ?? this.state;
    this.#appendWal('CRASH', { detail: reason });
    return { crashed: true, txId: this.txId, state: this.state, detail: reason };
  }

  recoverFromWal() {
    this.crashed = false;
    const latestTxEntry = [...this.wal].reverse().find((entry) => entry.txId !== null && entry.txId !== undefined);

    if (!latestTxEntry) {
      this.txId = null;
      this.ops = [];
      this.lastVotes = {};
      this.state = 'INIT';
      for (const shard of this.participants.values()) {
        shard.state = 'INIT';
        shard.lastVote = null;
      }
      return {
        recoveredState: 'INIT',
        txId: null,
        action: 'NO_ACTIVE_TX',
        replayedEntries: 0,
      };
    }

    const txId = latestTxEntry.txId;
    const entries = getLatestTxSlice(this.wal, txId);
    const beginEntry = entries.find((entry) => entry.type === 'BEGIN');
    const prepareEntry = [...entries].reverse().find(
      (entry) => entry.type === 'PREPARE_OK' || entry.type === 'PREPARE_FAIL',
    );
    const hasCommit = entries.some((entry) => entry.type === 'COMMIT');
    const hasAbort = entries.some((entry) => entry.type === 'ABORT');
    const hasPrepareOk = entries.some((entry) => entry.type === 'PREPARE_OK');

    let finalState = 'ABORTED';
    let action = 'PRESUMED_ABORT_UNPREPARED';

    if (hasCommit && !hasAbort) {
      finalState = 'COMMITTED';
      action = 'REDO_COMMIT';
    } else if (hasAbort) {
      finalState = 'ABORTED';
      action = 'REDO_ABORT';
    } else if (hasPrepareOk) {
      finalState = 'ABORTED';
      action = 'PRESUMED_ABORT_IN_DOUBT';
    }

    this.txId = txId;
    this.ops = Array.isArray(beginEntry?.ops) ? [...beginEntry.ops] : [];
    const recoveredVotes = prepareEntry?.votes ? Object.entries(prepareEntry.votes) : [];
    const voteMap = new Map(recoveredVotes);
    this.lastVotes = Object.fromEntries(recoveredVotes);

    for (const shard of this.participants.values()) {
      shard.state = finalState;
      shard.lastVote = voteMap.get(shard.id) ?? null;
    }
    this.state = finalState;

    this.#appendWal(`RECOVERED_${finalState}`, { reason: action });

    return {
      recoveredState: finalState,
      txId,
      action,
      replayedEntries: entries.length,
    };
  }

  reset() {
    this.wal = [];
    this.txId = null;
    this.ops = [];
    this.state = 'INIT';
    this.crashed = false;
    this.lastVotes = {};
    for (const shard of this.participants.values()) {
      shard.state = 'INIT';
      shard.lastVote = null;
      shard.votePolicy = 'READY';
    }
  }

  getSnapshot() {
    return {
      txId: this.txId,
      ops: [...this.ops],
      state: this.state,
      crashed: this.crashed,
      lastVotes: { ...this.lastVotes },
      participants: Array.from(this.participants.values()).map((shard) => ({ ...shard })),
      walLength: this.wal.length,
    };
  }
}

function stateToClassSuffix(state, crashed = false) {
  if (crashed) return 'crashed';
  switch (state) {
    case 'COMMITTED':
      return 'committed';
    case 'ABORTED':
    case 'ABORT_PENDING':
      return 'aborted';
    case 'PREPARED':
    case 'PREPARING':
      return 'prepared';
    case 'TIMEOUT':
      return 'timeout';
    default:
      return 'init';
  }
}

function walEventTone(type) {
  if (type === 'COMMIT' || type === 'COMMIT_END' || type === 'PREPARE_OK' || type === 'RECOVERED_COMMITTED') {
    return 'committed';
  }
  if (type === 'ABORT' || type === 'ABORT_END' || type === 'PREPARE_FAIL' || type === 'RECOVERED_ABORTED') {
    return 'aborted';
  }
  if (type === 'CRASH') {
    return 'crashed';
  }
  if (type === 'PREPARE_REQUEST') {
    return 'prepared';
  }
  return 'init';
}

function formatWalDetail(entry) {
  if (entry.type === 'BEGIN') {
    return entry.ops?.length ? `ops: ${entry.ops.join(' | ')}` : 'ops: (none)';
  }
  if (entry.type === 'PREPARE_REQUEST' && Array.isArray(entry.participants)) {
    return `sent PREPARE to ${entry.participants.join(', ')}`;
  }
  if ((entry.type === 'PREPARE_OK' || entry.type === 'PREPARE_FAIL') && entry.votes) {
    return Object.entries(entry.votes)
      .map(([id, vote]) => `${id}=${vote}`)
      .join(' · ');
  }
  if (entry.type === 'COMMIT') {
    return 'decision flushed to durable WAL before shard commit';
  }
  if (entry.type === 'ABORT') {
    return 'decision flushed to durable WAL before shard rollback';
  }
  if (entry.type === 'COMMIT_END' || entry.type === 'ABORT_END') {
    return 'all participant acknowledgments finalized';
  }
  if (entry.type === 'CRASH') {
    return `coordinator halted while in state ${entry.detail ?? 'UNKNOWN'}`;
  }
  if (entry.type === 'RECOVERED_COMMITTED' || entry.type === 'RECOVERED_ABORTED') {
    return `recovery policy: ${entry.reason ?? 'WAL_REPLAY'}`;
  }
  return '';
}

function parseOpsInput(raw) {
  return raw
    .split(/[\n,]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

if (typeof document !== 'undefined') {
  const coordinator = new SupplyChainLogisticsTwoPhaseCoordinator();
  let txCounter = 8032;

  const txInput = document.getElementById('tx-id');
  const opsInput = document.getElementById('tx-ops');
  const coordCardEl = document.getElementById('coordinator-card');
  const coordStateEl = document.getElementById('coord-state');
  const coordTxEl = document.getElementById('coord-tx-id');
  const coordOpsEl = document.getElementById('coord-ops-count');
  const coordWalEl = document.getElementById('coord-wal-count');
  const shardsEl = document.getElementById('shards');
  const walEl = document.getElementById('wal-list');
  const walEmptyEl = document.getElementById('wal-empty');
  const statusEl = document.getElementById('status-banner');
  const phaseNodes = {
    init: document.getElementById('phase-init'),
    prepare: document.getElementById('phase-prepare'),
    prepared: document.getElementById('phase-prepared'),
    decide: document.getElementById('phase-decide'),
  };
  const phaseArrows = {
    p1: document.getElementById('arrow-1'),
    p2: document.getElementById('arrow-2'),
    p3: document.getElementById('arrow-3'),
  };

  const btnBegin = document.getElementById('btn-begin');
  const btnPrepare = document.getElementById('btn-prepare');
  const btnDecide = document.getElementById('btn-decide');
  const btnCrash = document.getElementById('btn-crash');
  const btnRecover = document.getElementById('btn-recover');
  const btnReset = document.getElementById('btn-reset');

  function setStatus(message, tone = 'info') {
    if (!statusEl) return;
    statusEl.textContent = message;
    statusEl.className = `status-banner status-${tone}`;
  }

  function updatePhaseFlow() {
    const state = coordinator.state;
    const crashed = coordinator.crashed;
    const hasTx = Boolean(coordinator.txId);

    const setNode = (el, mode, labelText = null) => {
      if (!el) return;
      el.className = `phase-node phase-${mode}`;
      if (labelText !== null) {
        const label = el.querySelector('.phase-node-state');
        if (label) label.textContent = labelText;
      }
    };

    const setArrow = (el, mode) => {
      if (!el) return;
      el.className = `phase-arrow arrow-${mode}`;
    };

    setNode(phaseNodes.init, hasTx ? 'done' : 'active', hasTx ? 'LOGGED' : 'READY');
    setArrow(phaseArrows.p1, hasTx ? 'active' : 'idle');

    if (state === 'INIT') {
      setNode(phaseNodes.prepare, 'idle', 'PENDING');
      setArrow(phaseArrows.p2, 'idle');
      setNode(phaseNodes.prepared, 'idle', 'VOTE');
      setArrow(phaseArrows.p3, 'idle');
      setNode(phaseNodes.decide, crashed ? 'crashed' : 'idle', crashed ? 'CRASHED' : 'OUTCOME');
    } else if (state === 'PREPARED') {
      setNode(phaseNodes.prepare, 'done', 'ALL READY');
      setArrow(phaseArrows.p2, 'active');
      setNode(phaseNodes.prepared, crashed ? 'crashed' : 'prepared', crashed ? 'IN-DOUBT' : 'PREPARED');
      setArrow(phaseArrows.p3, crashed ? 'crashed' : 'idle');
      setNode(phaseNodes.decide, crashed ? 'crashed' : 'idle', crashed ? 'CRASHED' : 'COMMIT?');
    } else if (state === 'ABORT_PENDING') {
      setNode(phaseNodes.prepare, 'aborted', 'VOTE FAIL');
      setArrow(phaseArrows.p2, 'aborted');
      setNode(phaseNodes.prepared, crashed ? 'crashed' : 'aborted', crashed ? 'IN-DOUBT' : 'ABORT PENDING');
      setArrow(phaseArrows.p3, 'aborted');
      setNode(phaseNodes.decide, crashed ? 'crashed' : 'idle', crashed ? 'CRASHED' : 'ABORT?');
    } else if (state === 'COMMITTED') {
      setNode(phaseNodes.prepare, 'done', 'ALL READY');
      setArrow(phaseArrows.p2, 'committed');
      setNode(phaseNodes.prepared, 'done', 'PREPARED');
      setArrow(phaseArrows.p3, 'committed');
      setNode(phaseNodes.decide, crashed ? 'crashed' : 'committed', crashed ? 'CRASHED' : 'COMMITTED');
    } else if (state === 'ABORTED') {
      setNode(phaseNodes.prepare, 'done', 'COMPLETE');
      setArrow(phaseArrows.p2, 'aborted');
      setNode(phaseNodes.prepared, 'done', 'RESOLVED');
      setArrow(phaseArrows.p3, 'aborted');
      setNode(phaseNodes.decide, crashed ? 'crashed' : 'aborted', crashed ? 'CRASHED' : 'ABORTED');
    }
  }

  function renderShards() {
    if (!shardsEl) return;
    const cards = [];

    for (const shard of coordinator.participants.values()) {
      const suffix = stateToClassSuffix(shard.state, coordinator.crashed && shard.state === 'PREPARED');
      const card = document.createElement('article');
      card.className = `state-card shard-card is-${suffix}`;

      const top = document.createElement('div');
      top.className = 'card-header';

      const idWrap = document.createElement('div');
      const name = document.createElement('h3');
      name.className = 'shard-name mono';
      name.textContent = shard.id;
      const role = document.createElement('p');
      role.className = 'shard-role';
      role.textContent = SHARD_LABELS.get(shard.id) ?? 'Logistics Participant Shard';
      idWrap.append(name, role);

      const badge = document.createElement('span');
      badge.className = `state-badge state-${stateToClassSuffix(shard.state)}`;
      badge.textContent = shard.state;
      top.append(idWrap, badge);

      const meta = document.createElement('div');
      meta.className = 'shard-meta';
      const voteLabel = document.createElement('span');
      voteLabel.textContent = 'Last Vote: ';
      const voteValue = document.createElement('strong');
      voteValue.className = 'mono';
      voteValue.textContent = shard.lastVote ?? '—';
      meta.append(voteLabel, voteValue);

      const toggleLabel = document.createElement('div');
      toggleLabel.className = 'toggle-label';
      toggleLabel.textContent = 'Simulated Prepare Vote Policy';

      const toggleGroup = document.createElement('div');
      toggleGroup.className = 'vote-toggle-group';
      toggleGroup.setAttribute('role', 'group');
      toggleGroup.setAttribute('aria-label', `Vote policy for ${shard.id}`);

      const options = [
        { value: 'READY', label: 'Ready', tone: 'ready' },
        { value: 'ABORT', label: 'Abort', tone: 'abort' },
        { value: 'TIMEOUT', label: 'Timeout', tone: 'timeout' },
      ];

      for (const option of options) {
        const btn = document.createElement('button');
        btn.type = 'button';
        const isActive = shard.votePolicy === option.value;
        btn.className = `vote-btn vote-${option.tone}${isActive ? ' active' : ''}`;
        btn.textContent = option.label;
        btn.setAttribute('aria-pressed', String(isActive));
        btn.disabled = coordinator.crashed;
        btn.addEventListener('click', () => {
          coordinator.setParticipantVote(shard.id, option.value);
          setStatus(`Set ${shard.id} vote policy to ${option.value}.`, 'info');
          render();
        });
        toggleGroup.appendChild(btn);
      }

      card.append(top, meta, toggleLabel, toggleGroup);
      cards.push(card);
    }

    shardsEl.replaceChildren(...cards);
  }

  function renderWal() {
    if (!walEl) return;
    if (walEmptyEl) {
      walEmptyEl.hidden = coordinator.wal.length > 0;
    }

    const items = coordinator.wal.map((entry) => {
      const li = document.createElement('li');
      const tone = walEventTone(entry.type);
      li.className = `wal-entry wal-${tone}`;

      const seq = document.createElement('span');
      seq.className = 'wal-seq mono';
      seq.textContent = `#${String(entry.seq).padStart(2, '0')}`;

      const body = document.createElement('div');
      body.className = 'wal-body';

      const head = document.createElement('div');
      head.className = 'wal-head';

      const typeChip = document.createElement('span');
      typeChip.className = `wal-type mono state-${tone}`;
      typeChip.textContent = entry.type;

      const txChip = document.createElement('span');
      txChip.className = 'wal-tx mono';
      txChip.textContent = entry.txId ?? 'no-tx';

      head.append(typeChip, txChip);
      body.appendChild(head);

      const detailText = formatWalDetail(entry);
      if (detailText) {
        const detail = document.createElement('div');
        detail.className = 'wal-detail mono';
        detail.textContent = detailText;
        body.appendChild(detail);
      }

      li.append(seq, body);
      return li;
    });

    walEl.replaceChildren(...items);
  }

  function updateButtons() {
    const crashed = coordinator.crashed;
    const hasTx = Boolean(coordinator.txId);
    const state = coordinator.state;

    if (btnBegin) btnBegin.disabled = crashed;
    if (btnPrepare) btnPrepare.disabled = crashed || !hasTx || state !== 'INIT';
    if (btnDecide) btnDecide.disabled = crashed || !hasTx || (state !== 'PREPARED' && state !== 'ABORT_PENDING');
    if (btnCrash) btnCrash.disabled = crashed;
    if (btnRecover) {
      btnRecover.disabled = !crashed && coordinator.wal.length === 0;
      btnRecover.classList.toggle('btn-pulse', crashed);
    }
  }

  function render() {
    const suffix = stateToClassSuffix(coordinator.state, coordinator.crashed);
    if (coordCardEl) {
      coordCardEl.className = `state-card coordinator-card is-${suffix}`;
    }
    if (coordStateEl) {
      coordStateEl.textContent = coordinator.crashed ? `${coordinator.state} (CRASHED)` : coordinator.state;
      coordStateEl.className = `state-badge state-${suffix}`;
    }
    if (coordTxEl) coordTxEl.textContent = coordinator.txId ?? '—';
    if (coordOpsEl) coordOpsEl.textContent = String(coordinator.ops.length);
    if (coordWalEl) coordWalEl.textContent = String(coordinator.wal.length);

    updatePhaseFlow();
    renderShards();
    renderWal();
    updateButtons();
  }

  function handleBegin() {
    const txId = txInput?.value.trim() || `tx-freight-${txCounter++}`;
    if (txInput && !txInput.value.trim()) {
      txInput.value = txId;
    }
    const ops = parseOpsInput(opsInput?.value || '');
    try {
      const res = coordinator.beginTransaction(txId, ops);
      setStatus(`Transaction ${res.txId} started with ${res.ops.length} operation(s). Ready for Phase 1 Prepare.`, 'info');
    } catch (err) {
      setStatus(err.message, 'error');
    }
    render();
  }

  function handlePrepare() {
    try {
      const res = coordinator.runPreparePhase();
      if (res.allReady) {
        setStatus(`Phase 1 succeeded: all shards voted VOTE_COMMIT. Ready to persist COMMIT.`, 'ok');
      } else {
        setStatus(`Phase 1 failed: not all shards voted ready (${res.state}). Phase 2 will ABORT atomically.`, 'warn');
      }
    } catch (err) {
      setStatus(err.message, 'error');
    }
    render();
  }

  function handleDecide() {
    try {
      const res = coordinator.runCommitOrAbort();
      if (res.decision === 'COMMIT') {
        setStatus(`Phase 2 complete: COMMIT logged to WAL and applied across all shards.`, 'ok');
      } else {
        setStatus(`Phase 2 complete: ABORT logged to WAL and rolled back across all shards.`, 'warn');
      }
      if (txInput) {
        txInput.value = `tx-freight-${txCounter++}`;
      }
    } catch (err) {
      setStatus(err.message, 'error');
    }
    render();
  }

  function handleCrash() {
    const res = coordinator.simulateCrash();
    setStatus(`Coordinator crashed in state ${res.state}. Run Recover WAL to replay deterministically.`, 'error');
    render();
  }

  function handleRecover() {
    const res = coordinator.recoverFromWal();
    if (res.txId === null) {
      setStatus('WAL recovery complete: no active transactions found. Coordinator reset to INIT.', 'info');
    } else {
      const tone = res.recoveredState === 'COMMITTED' ? 'ok' : 'warn';
      setStatus(
        `Recovered ${res.txId} as ${res.recoveredState} (${res.action}, ${res.replayedEntries} WAL entries replayed).`,
        tone,
      );
      if (txInput) {
        txInput.value = `tx-freight-${txCounter++}`;
      }
    }
    render();
  }

  function handleReset() {
    coordinator.reset();
    txCounter = 8032;
    if (txInput) txInput.value = 'tx-freight-8031';
    if (opsInput) opsInput.value = 'reserve:container-M42, clear:customs-rotterdam, assign:carrier-northsea';
    setStatus('Simulator reset. Configure vote policies and click Begin Transaction.', 'info');
    render();
  }

  function runScenario(mode) {
    coordinator.reset();
    const id = `tx-freight-${txCounter++}`;
    if (txInput) txInput.value = id;

    if (mode === 'commit') {
      coordinator.beginTransaction(id, parseOpsInput(opsInput?.value || 'reserve:sku-101'));
      coordinator.runPreparePhase();
      coordinator.runCommitOrAbort();
      setStatus(`Scenario complete: ${id} achieved unanimous COMMIT across all shards.`, 'ok');
    } else if (mode === 'abort') {
      coordinator.setParticipantVote('customs-shard', 'ABORT');
      coordinator.beginTransaction(id, parseOpsInput(opsInput?.value || 'clear:customs-rotterdam'));
      coordinator.runPreparePhase();
      coordinator.runCommitOrAbort();
      setStatus(`Scenario complete: customs-shard voted ABORT, forcing atomic rollback of ${id}.`, 'warn');
    } else if (mode === 'timeout') {
      coordinator.setParticipantVote('carrier-ledger', 'TIMEOUT');
      coordinator.beginTransaction(id, parseOpsInput(opsInput?.value || 'assign:carrier-northsea'));
      coordinator.runPreparePhase();
      coordinator.runCommitOrAbort();
      setStatus(`Scenario complete: carrier-ledger timed out; ${id} aborted safely.`, 'warn');
    } else if (mode === 'crash') {
      coordinator.beginTransaction(id, parseOpsInput(opsInput?.value || 'reserve:container-M42'));
      coordinator.runPreparePhase();
      coordinator.simulateCrash();
      setStatus(`Scenario paused: ${id} crashed while in-doubt (PREPARED, no COMMIT in WAL). Click Recover WAL!`, 'error');
    }
    render();
  }

  btnBegin?.addEventListener('click', handleBegin);
  btnPrepare?.addEventListener('click', handlePrepare);
  btnDecide?.addEventListener('click', handleDecide);
  btnCrash?.addEventListener('click', handleCrash);
  btnRecover?.addEventListener('click', handleRecover);
  btnReset?.addEventListener('click', handleReset);

  document.getElementById('preset-commit')?.addEventListener('click', () => runScenario('commit'));
  document.getElementById('preset-abort')?.addEventListener('click', () => runScenario('abort'));
  document.getElementById('preset-timeout')?.addEventListener('click', () => runScenario('timeout'));
  document.getElementById('preset-crash')?.addEventListener('click', () => runScenario('crash'));

  render();
}

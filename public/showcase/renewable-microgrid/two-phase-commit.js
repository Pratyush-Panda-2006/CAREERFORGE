/**
 * SOLIS-GRID (Renewable Microgrid)
 * Distributed Two-Phase Commit (2PC) Coordinator & WAL Crash Recovery Engine
 *
 * Implements atomic transaction coordination across microgrid dispatch shards
 * with Write-Ahead Logging (WAL), presumed-abort safety, and deterministic
 * roll-forward/rollback recovery after coordinator crashes.
 */

export const DEFAULT_PARTICIPANTS = Object.freeze([
  'solar-pv-alpha',
  'wind-cluster-beta',
  'bess-storage-gamma',
]);

export const VOTE_POLICIES = Object.freeze(['READY', 'ABORT', 'TIMEOUT']);

export const STATES = Object.freeze({
  INIT: 'INIT',
  PREPARING: 'PREPARING',
  PREPARED: 'PREPARED',
  ABORT_PENDING: 'ABORT_PENDING',
  COMMITTED: 'COMMITTED',
  ABORTED: 'ABORTED',
  TIMEOUT: 'TIMEOUT',
});

const SHARD_LABELS = Object.freeze({
  'solar-pv-alpha': { title: 'Solar PV Array Alpha', capacity: '60 MW Inverter Bank' },
  'wind-cluster-beta': { title: 'Wind Cluster Beta', capacity: '45 MW Turbine Array' },
  'bess-storage-gamma': { title: 'BESS Storage Gamma', capacity: '50 MWh LiFePO4 Hub' },
  'hydro-dispatch-delta': { title: 'Hydro Dispatch Delta', capacity: '30 MW Pumped Hydro' },
});

function cloneValue(value) {
  if (typeof structuredClone === 'function') {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value));
}

function normalizeParticipants(participants) {
  const list = Array.isArray(participants) ? participants : DEFAULT_PARTICIPANTS;
  if (list.length === 0) {
    throw new Error('At least one participant shard is required');
  }
  const seen = new Set();
  const normalized = [];
  for (const raw of list) {
    const id = String(raw ?? '').trim();
    if (!id) throw new Error('Participant ID must be non-empty');
    if (seen.has(id)) throw new Error(`Duplicate participant ID: ${id}`);
    seen.add(id);
    normalized.push(id);
  }
  return normalized;
}

function normalizeOps(ops) {
  if (Array.isArray(ops)) {
    return ops
      .map((op) => (typeof op === 'string' ? op.trim() : cloneValue(op)))
      .filter((op) => op !== '' && op !== null && op !== undefined);
  }
  if (ops === null || ops === undefined) return [];
  if (typeof ops === 'string') {
    const trimmed = ops.trim();
    return trimmed ? [trimmed] : [];
  }
  return [cloneValue(ops)];
}

export class RenewableMicrogridTwoPhaseCoordinator {
  /**
   * @param {string[]} [participants=DEFAULT_PARTICIPANTS]
   * @param {Object} [options]
   * @param {Array<Object>} [options.wal] - Optional WAL snapshot for recovery replay
   */
  constructor(participants = DEFAULT_PARTICIPANTS, options = {}) {
    const ids = normalizeParticipants(participants);
    this.participants = new Map();
    for (const id of ids) {
      this.participants.set(id, {
        id,
        votePolicy: 'READY',
        state: STATES.INIT,
        lastVote: null,
      });
    }
    this.wal = Array.isArray(options.wal) ? cloneValue(options.wal) : [];
    this.txId = null;
    this.ops = [];
    this.state = STATES.INIT;
    this.crashed = false;
    this.lastDecision = null;
  }

  _appendWal(entry) {
    const record = {
      seq: this.wal.length + 1,
      ...cloneValue(entry),
    };
    this.wal.push(record);
    return record;
  }

  _requireActiveTransaction() {
    if (!this.txId) {
      throw new Error('No active transaction. Call beginTransaction() first.');
    }
    if (this.crashed) {
      throw new Error('Coordinator crashed. Call recoverFromWal() first.');
    }
  }

  /**
   * Configures how a participant shard will respond during Phase 1 (PREPARE).
   * @param {string} id
   * @param {'READY'|'ABORT'|'TIMEOUT'} policy
   */
  setParticipantVote(id, policy) {
    const shard = this.participants.get(id);
    if (!shard) {
      throw new Error(`Unknown participant: ${id}`);
    }
    const normalized = String(policy ?? '').trim().toUpperCase();
    if (!VOTE_POLICIES.includes(normalized)) {
      throw new Error(`Invalid vote policy "${policy}". Expected one of: ${VOTE_POLICIES.join(', ')}`);
    }
    shard.votePolicy = normalized;
    return { id: shard.id, votePolicy: shard.votePolicy };
  }

  /**
   * Begins a new distributed transaction and logs a BEGIN entry to the WAL.
   * @param {string} txId
   * @param {Array<string|Object>|string} [ops=[]]
   */
  beginTransaction(txId, ops = []) {
    const id = String(txId ?? '').trim();
    if (!id) {
      throw new Error('Transaction ID must be a non-empty string');
    }
    this.txId = id;
    this.ops = normalizeOps(ops);
    this.state = STATES.INIT;
    this.crashed = false;
    this.lastDecision = null;

    for (const shard of this.participants.values()) {
      shard.state = STATES.INIT;
      shard.lastVote = null;
    }

    this._appendWal({
      txId: this.txId,
      type: 'BEGIN',
      phase: STATES.INIT,
      ops: this.ops,
    });

    return {
      txId: this.txId,
      state: this.state,
      ops: cloneValue(this.ops),
    };
  }

  /**
   * Phase 1 (Prepare / Voting): polls every participant shard for readiness.
   * Transitions to PREPARED only on unanimous VOTE_COMMIT; otherwise ABORT_PENDING.
   */
  runPreparePhase() {
    this._requireActiveTransaction();
    if (this.state !== STATES.INIT) {
      throw new Error(`Cannot run prepare phase from state ${this.state}`);
    }

    this.state = STATES.PREPARING;
    const votes = {};
    let allReady = true;

    for (const [id, shard] of this.participants.entries()) {
      if (shard.votePolicy === 'READY') {
        shard.state = STATES.PREPARED;
        shard.lastVote = 'VOTE_COMMIT';
        votes[id] = 'VOTE_COMMIT';
      } else if (shard.votePolicy === 'TIMEOUT') {
        shard.state = STATES.TIMEOUT;
        shard.lastVote = 'TIMEOUT';
        votes[id] = 'TIMEOUT';
        allReady = false;
      } else {
        shard.state = STATES.ABORTED;
        shard.lastVote = 'VOTE_ABORT';
        votes[id] = 'VOTE_ABORT';
        allReady = false;
      }
    }

    this.state = allReady ? STATES.PREPARED : STATES.ABORT_PENDING;
    this._appendWal({
      txId: this.txId,
      type: allReady ? 'PREPARE_OK' : 'PREPARE_FAIL',
      phase: this.state,
      votes,
    });

    return {
      allReady,
      state: this.state,
      votes: { ...votes },
    };
  }

  /**
   * Phase 2 (Commit / Abort): writes the durable decision to the WAL before
   * broadcasting to all participant shards. Repeated calls on an already-decided
   * transaction are idempotent and preserve the committed/aborted decision.
   *
   * @param {Object} [options]
   * @param {boolean} [options.crashAfterWalDecision=false] - Simulate crash after WAL decision write, before shard ACKs
   */
  runCommitOrAbort(options = {}) {
    this._requireActiveTransaction();

    if (this.state === STATES.COMMITTED) {
      return { decision: 'COMMIT', state: STATES.COMMITTED, alreadyDecided: true };
    }
    if (this.state === STATES.ABORTED) {
      return { decision: 'ABORT', state: STATES.ABORTED, alreadyDecided: true };
    }

    const shouldCommit = this.state === STATES.PREPARED;
    const decision = shouldCommit ? 'COMMIT' : 'ABORT';
    const finalState = shouldCommit ? STATES.COMMITTED : STATES.ABORTED;

    this._appendWal({
      txId: this.txId,
      type: decision,
      phase: shouldCommit ? 'COMMITTING' : 'ABORTING',
    });
    this.lastDecision = decision;

    if (options.crashAfterWalDecision) {
      this.crashed = true;
      this._appendWal({
        txId: this.txId,
        type: 'CRASH',
        phase: this.state,
        reason: 'crash_after_wal_decision',
      });
      return {
        decision,
        state: this.state,
        crashed: true,
        participantsPendingAck: true,
      };
    }

    for (const shard of this.participants.values()) {
      shard.state = finalState;
    }
    this.state = finalState;

    this._appendWal({
      txId: this.txId,
      type: `${decision}_END`,
      phase: finalState,
    });

    return {
      decision,
      state: this.state,
      alreadyDecided: false,
    };
  }

  /**
   * Simulates an abrupt coordinator crash at the current protocol state.
   * @param {string} [reason='manual_crash']
   */
  simulateCrash(reason = 'manual_crash') {
    this.crashed = true;
    const phaseAtCrash = this.state;
    this._appendWal({
      txId: this.txId,
      type: 'CRASH',
      phase: phaseAtCrash,
      reason: String(reason || 'manual_crash'),
    });
    return {
      crashed: true,
      txId: this.txId,
      phaseAtCrash,
      reason: String(reason || 'manual_crash'),
    };
  }

  /**
   * Deterministically replays the WAL for the latest transaction:
   * - If a durable COMMIT record exists (without ABORT), rolls forward all shards to COMMITTED.
   * - Otherwise applies presumed-abort and rolls back all shards to ABORTED.
   */
  recoverFromWal() {
    this.crashed = false;

    const latestTxEntry = [...this.wal].reverse().find((entry) => Boolean(entry.txId));
    if (!latestTxEntry) {
      this.txId = null;
      this.ops = [];
      this.state = STATES.INIT;
      this.lastDecision = null;
      for (const shard of this.participants.values()) {
        shard.state = STATES.INIT;
        shard.lastVote = null;
      }
      return {
        recoveredState: STATES.INIT,
        txId: null,
        decision: null,
        replayedEntries: 0,
        rolledForward: false,
      };
    }

    const txId = latestTxEntry.txId;
    const allTxEntries = this.wal.filter((entry) => entry.txId === txId);
    const lastBeginIdx = allTxEntries.map((entry) => entry.type).lastIndexOf('BEGIN');
    const entries = lastBeginIdx >= 0 ? allTxEntries.slice(lastBeginIdx) : allTxEntries;
    const beginEntry = entries[0]?.type === 'BEGIN' ? entries[0] : null;
    const prepareEntry = [...entries]
      .reverse()
      .find((entry) => entry.type === 'PREPARE_OK' || entry.type === 'PREPARE_FAIL');

    const hasCommit = entries.some((entry) => entry.type === 'COMMIT');
    const hasAbort = entries.some((entry) => entry.type === 'ABORT');
    const hasCommitEnd = entries.some((entry) => entry.type === 'COMMIT_END');
    const hasAbortEnd = entries.some((entry) => entry.type === 'ABORT_END');

    const shouldCommit = hasCommit && !hasAbort;
    const finalState = shouldCommit ? STATES.COMMITTED : STATES.ABORTED;
    const decision = shouldCommit ? 'COMMIT' : 'ABORT';
    const rolledForward = shouldCommit && !hasCommitEnd;

    this.txId = txId;
    this.ops = beginEntry ? cloneValue(beginEntry.ops ?? []) : [];
    this.lastDecision = decision;

    for (const [id, shard] of this.participants.entries()) {
      shard.state = finalState;
      shard.lastVote = prepareEntry?.votes?.[id] ?? null;
    }
    this.state = finalState;

    const recoveredType = `RECOVERED_${finalState}`;
    if (shouldCommit && !hasCommitEnd) {
      this._appendWal({
        txId,
        type: 'COMMIT_END',
        phase: finalState,
        recovered: true,
      });
    } else if (!shouldCommit && !hasAbortEnd) {
      this._appendWal({
        txId,
        type: 'ABORT_END',
        phase: finalState,
        recovered: true,
      });
    }

    const lastEntry = entries[entries.length - 1];
    if (lastEntry?.type !== recoveredType) {
      this._appendWal({
        txId,
        type: recoveredType,
        phase: finalState,
        rule: shouldCommit ? 'redo-committed' : 'presumed-abort',
      });
    }

    return {
      recoveredState: finalState,
      txId,
      decision,
      replayedEntries: entries.length,
      rolledForward,
    };
  }

  /**
   * Returns a deep-cloned snapshot of the Write-Ahead Log.
   */
  getWalSnapshot() {
    return cloneValue(this.wal);
  }

  /**
   * Returns a serializable summary of the current coordinator and shard states.
   */
  getStateSummary() {
    const participants = Array.from(this.participants.values()).map((shard) => ({
      id: shard.id,
      votePolicy: shard.votePolicy,
      state: shard.state,
      lastVote: shard.lastVote,
    }));
    return {
      txId: this.txId,
      state: this.state,
      crashed: this.crashed,
      lastDecision: this.lastDecision,
      ops: cloneValue(this.ops),
      walLength: this.wal.length,
      participants,
    };
  }
}

function stateToClass(state) {
  switch (state) {
    case STATES.COMMITTED:
      return 'committed';
    case STATES.ABORTED:
    case STATES.ABORT_PENDING:
      return 'aborted';
    case STATES.PREPARED:
    case STATES.PREPARING:
      return 'prepared';
    case STATES.TIMEOUT:
      return 'timeout';
    default:
      return 'init';
  }
}

function walTypeToClass(type) {
  if (type === 'COMMIT' || type === 'COMMIT_END' || type === 'RECOVERED_COMMITTED') return 'committed';
  if (type === 'ABORT' || type === 'ABORT_END' || type === 'PREPARE_FAIL' || type === 'RECOVERED_ABORTED') return 'aborted';
  if (type === 'PREPARE_OK') return 'prepared';
  if (type === 'CRASH') return 'crashed';
  return 'init';
}

function formatWalDetail(entry) {
  if (entry.type === 'BEGIN') {
    const opsText = Array.isArray(entry.ops) && entry.ops.length > 0 ? entry.ops.join(', ') : '(no ops)';
    return `ops: ${opsText}`;
  }
  if (entry.type === 'PREPARE_OK' || entry.type === 'PREPARE_FAIL') {
    const pairs = Object.entries(entry.votes ?? {}).map(([k, v]) => `${k}=${v}`);
    return pairs.join(' · ');
  }
  if (entry.type === 'CRASH') {
    return `phase=${entry.phase ?? 'UNKNOWN'} · reason=${entry.reason ?? 'manual_crash'}`;
  }
  if (entry.type === 'RECOVERED_COMMITTED' || entry.type === 'RECOVERED_ABORTED') {
    return `recovery rule=${entry.rule ?? 'deterministic-wal-replay'}`;
  }
  if (entry.type === 'COMMIT_END' || entry.type === 'ABORT_END') {
    return entry.recovered ? 'finalized during WAL recovery replay' : 'all participant shards acknowledged';
  }
  if (entry.type === 'COMMIT') {
    return 'durable COMMIT decision flushed to WAL before shard broadcast';
  }
  if (entry.type === 'ABORT') {
    return 'durable ABORT decision flushed to WAL before shard broadcast';
  }
  return '';
}

function parseOpsInput(raw) {
  return String(raw ?? '')
    .split(/[,\n]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

if (typeof document !== 'undefined' && document.getElementById('coord-card')) {
  let txCounter = 1001;
  let coord = new RenewableMicrogridTwoPhaseCoordinator(DEFAULT_PARTICIPANTS);
  let lastMessage = 'Ready. Configure shard votes, then click Begin Transaction.';
  let lastMessageTone = 'neutral';

  const $ = (id) => document.getElementById(id);
  const txInput = $('tx-id');
  const opsInput = $('tx-ops');
  const coordCard = $('coord-card');
  const coordStateEl = $('coord-state');
  const coordTxEl = $('coord-tx');
  const coordDecisionEl = $('coord-decision');
  const shardsEl = $('shards');
  const walEl = $('wal-list');
  const walCountEl = $('wal-count');
  const statusBanner = $('status-banner');
  const metricTx = $('metric-tx');
  const metricPhase = $('metric-phase');
  const metricWal = $('metric-wal');
  const metricAtomicity = $('metric-atomicity');
  const phase1Arrow = $('arrow-phase-1');
  const phase2Arrow = $('arrow-phase-2');
  const walArrow = $('arrow-wal');

  const btnBegin = $('btn-begin');
  const btnPrepare = $('btn-prepare');
  const btnDecide = $('btn-decide');
  const btnCrash = $('btn-crash');
  const btnCrashCommit = $('btn-crash-commit');
  const btnRecover = $('btn-recover');
  const btnReset = $('btn-reset');

  function setStatus(message, tone = 'neutral') {
    lastMessage = message;
    lastMessageTone = tone;
  }

  function updateArrows() {
    const isPhase1 =
      coord.state === STATES.PREPARING ||
      coord.state === STATES.PREPARED ||
      coord.state === STATES.ABORT_PENDING;
    const isPhase2 = coord.state === STATES.COMMITTED || coord.state === STATES.ABORTED;
    const phase1Label = $('arrow-phase-1-label');
    const phase2Label = $('arrow-phase-2-label');
    const walLabel = $('arrow-wal-label');

    if (phase1Arrow) {
      phase1Arrow.className = 'phase-arrow-box';
      if (isPhase1) {
        phase1Arrow.classList.add(coord.state === STATES.PREPARED ? 'active-prepared' : 'active-aborted');
      }
      if (isPhase2) {
        phase1Arrow.classList.add('completed');
      }
    }
    if (phase1Label) {
      if (coord.state === STATES.PREPARED) phase1Label.textContent = 'VOTE_COMMIT (All Ready)';
      else if (coord.state === STATES.ABORT_PENDING) phase1Label.textContent = 'VOTE_ABORT / TIMEOUT';
      else phase1Label.textContent = 'PREPARE → / ← VOTE';
    }

    if (phase2Arrow) {
      phase2Arrow.className = 'phase-arrow-box';
      if (isPhase2) {
        phase2Arrow.classList.add(coord.state === STATES.COMMITTED ? 'active-committed' : 'active-aborted');
      } else if (coord.crashed && coord.lastDecision) {
        phase2Arrow.classList.add('active-crashed');
      }
    }
    if (phase2Label) {
      if (coord.state === STATES.COMMITTED) phase2Label.textContent = 'GLOBAL_COMMIT → / ← ACK';
      else if (coord.state === STATES.ABORTED) phase2Label.textContent = 'GLOBAL_ABORT → / ← ACK';
      else if (coord.crashed && coord.lastDecision) phase2Label.textContent = `${coord.lastDecision} PENDING ACK`;
      else phase2Label.textContent = 'COMMIT / ABORT →';
    }

    if (walArrow) {
      walArrow.className = 'phase-arrow-box wal-connector';
      if (coord.crashed) {
        walArrow.classList.add('active-crashed');
      } else if (coord.wal.some((e) => e.type.startsWith('RECOVERED_'))) {
        walArrow.classList.add('active-committed');
      } else if (coord.wal.length > 0) {
        walArrow.classList.add('active-prepared');
      }
    }
    if (walLabel) {
      if (coord.crashed) walLabel.textContent = 'CRASHED — REPLAY WAL';
      else if (coord.wal.length > 0) walLabel.textContent = `WAL DURABLE (${coord.wal.length})`;
      else walLabel.textContent = 'WAL STANDBY';
    }
  }

  function renderShards() {
    const cards = [];
    for (const shard of coord.participants.values()) {
      const stateCls = stateToClass(shard.state);
      const meta = SHARD_LABELS[shard.id] ?? { title: shard.id, capacity: 'Grid Dispatch Shard' };

      const card = document.createElement('article');
      card.className = `state-card shard-card is-${stateCls}`;
      card.setAttribute('data-shard', shard.id);

      const head = document.createElement('div');
      head.className = 'card-header';

      const titleWrap = document.createElement('div');
      const title = document.createElement('h4');
      title.textContent = meta.title;
      const idEl = document.createElement('div');
      idEl.className = 'shard-id mono';
      idEl.textContent = `${shard.id} · ${meta.capacity}`;
      titleWrap.append(title, idEl);

      const badge = document.createElement('span');
      badge.className = `badge state-${stateCls}`;
      badge.textContent = shard.state;

      head.append(titleWrap, badge);

      const voteRow = document.createElement('div');
      voteRow.className = 'vote-row';
      const voteLabel = document.createElement('span');
      voteLabel.className = 'muted-label';
      voteLabel.textContent = 'Vote Policy:';

      const toggleGroup = document.createElement('div');
      toggleGroup.className = 'vote-toggles';
      toggleGroup.setAttribute('role', 'group');
      toggleGroup.setAttribute('aria-label', `${shard.id} vote policy`);

      for (const policy of VOTE_POLICIES) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `vote-btn vote-${policy.toLowerCase()}`;
        btn.textContent = policy === 'READY' ? 'Ready' : policy === 'ABORT' ? 'Abort' : 'Timeout';
        const isActive = shard.votePolicy === policy;
        btn.setAttribute('aria-pressed', String(isActive));
        if (isActive) btn.classList.add('is-selected');
        btn.addEventListener('click', () => {
          coord.setParticipantVote(shard.id, policy);
          setStatus(`Set ${shard.id} vote policy to ${policy}.`, 'neutral');
          render();
        });
        toggleGroup.appendChild(btn);
      }

      voteRow.append(voteLabel, toggleGroup);

      const voteEcho = document.createElement('div');
      voteEcho.className = 'shard-meta mono';
      voteEcho.textContent = `Last Vote: ${shard.lastVote ?? 'PENDING'}`;

      card.append(head, voteRow, voteEcho);
      cards.push(card);
    }
    shardsEl.replaceChildren(...cards);
  }

  function renderWal() {
    if (walCountEl) {
      walCountEl.textContent = `${coord.wal.length} ${coord.wal.length === 1 ? 'entry' : 'entries'}`;
    }

    if (coord.wal.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'wal-empty';
      empty.textContent = 'WAL is empty. Begin a transaction to append the first durable BEGIN entry.';
      walEl.replaceChildren(empty);
      return;
    }

    const items = coord.wal.map((entry) => {
      const li = document.createElement('li');
      const cls = walTypeToClass(entry.type);
      li.className = `wal-entry wal-${cls}`;

      const top = document.createElement('div');
      top.className = 'wal-entry-top';

      const seq = document.createElement('span');
      seq.className = 'wal-seq mono';
      seq.textContent = `#${String(entry.seq).padStart(2, '0')}`;

      const typePill = document.createElement('span');
      typePill.className = `badge state-${cls}`;
      typePill.textContent = entry.type;

      const txBadge = document.createElement('span');
      txBadge.className = 'wal-tx mono';
      txBadge.textContent = entry.txId ?? 'no-tx';

      top.append(seq, typePill, txBadge);

      const detailText = formatWalDetail(entry);
      li.appendChild(top);
      if (detailText) {
        const detail = document.createElement('div');
        detail.className = 'wal-detail mono';
        detail.textContent = detailText;
        li.appendChild(detail);
      }
      return li;
    });

    walEl.replaceChildren(...items);
  }

  function render() {
    const coordCls = coord.crashed ? 'crashed' : stateToClass(coord.state);
    coordCard.className = `state-card coordinator-card is-${coordCls}`;
    coordStateEl.className = `badge state-${coordCls}`;
    coordStateEl.textContent = coord.crashed ? `${coord.state} (CRASHED)` : coord.state;
    coordTxEl.textContent = coord.txId ?? 'None';
    coordDecisionEl.textContent = coord.lastDecision ?? 'Undecided';

    if (statusBanner) {
      statusBanner.textContent = lastMessage;
      statusBanner.className = `status-banner tone-${lastMessageTone}`;
    }

    const shardStates = new Set(Array.from(coord.participants.values()).map((s) => s.state));
    const isAtomic = shardStates.size <= 1 && (shardStates.has(STATES.COMMITTED) || shardStates.has(STATES.ABORTED));
    if (metricTx) metricTx.textContent = coord.txId ?? '—';
    if (metricPhase) metricPhase.textContent = coord.crashed ? 'CRASHED' : coord.state;
    if (metricWal) metricWal.textContent = String(coord.wal.length);
    if (metricAtomicity) {
      if (coord.crashed && coord.lastDecision) metricAtomicity.textContent = 'IN-DOUBT';
      else if (isAtomic) metricAtomicity.textContent = shardStates.has(STATES.COMMITTED) ? 'ALL COMMIT' : 'ALL ABORT';
      else if (coord.state === STATES.INIT) metricAtomicity.textContent = 'IDLE';
      else metricAtomicity.textContent = 'PENDING';
    }

    const hasTx = Boolean(coord.txId);
    const canPrepare = hasTx && !coord.crashed && coord.state === STATES.INIT;
    const canDecide = hasTx && !coord.crashed && (coord.state === STATES.PREPARED || coord.state === STATES.ABORT_PENDING || coord.state === STATES.INIT);
    const canCrashCommit = hasTx && !coord.crashed && coord.state === STATES.PREPARED;

    if (btnPrepare) btnPrepare.disabled = !canPrepare;
    if (btnDecide) btnDecide.disabled = !canDecide;
    if (btnCrashCommit) btnCrashCommit.disabled = !canCrashCommit;
    if (btnCrash) btnCrash.disabled = coord.crashed;
    if (btnRecover) btnRecover.disabled = coord.wal.length === 0 && !coord.crashed;
    if (btnBegin) btnBegin.disabled = false;

    updateArrows();
    renderShards();
    renderWal();
  }

  function nextTxId() {
    const raw = txInput.value.trim();
    if (!raw || raw === coord.txId) {
      txCounter += 1;
      txInput.value = `grid-tx-${txCounter}`;
    }
    return txInput.value.trim();
  }

  btnBegin?.addEventListener('click', () => {
    const txId = txInput.value.trim() || `grid-tx-${txCounter++}`;
    const ops = parseOpsInput(opsInput.value);
    try {
      const res = coord.beginTransaction(txId, ops);
      setStatus(`Transaction ${res.txId} started with ${res.ops.length} operation(s). Run Phase 1 Prepare.`, 'info');
    } catch (err) {
      setStatus(err.message, 'error');
    }
    render();
  });

  btnPrepare?.addEventListener('click', () => {
    try {
      const res = coord.runPreparePhase();
      if (res.allReady) {
        setStatus(`Phase 1 succeeded: unanimous VOTE_COMMIT. Ready for Phase 2 Commit or Mid-Commit Crash.`, 'warn');
      } else {
        setStatus(`Phase 1 failed: at least one shard voted ABORT or TIMEOUT. Phase 2 will atomically ABORT.`, 'error');
      }
    } catch (err) {
      setStatus(err.message, 'error');
    }
    render();
  });

  btnDecide?.addEventListener('click', () => {
    try {
      const res = coord.runCommitOrAbort();
      if (res.decision === 'COMMIT') {
        setStatus(`Phase 2 complete: ${coord.txId} atomically COMMITTED across all participant shards.`, 'ok');
      } else {
        setStatus(`Phase 2 complete: ${coord.txId} atomically ABORTED across all participant shards.`, 'error');
      }
    } catch (err) {
      setStatus(err.message, 'error');
    }
    render();
  });

  btnCrash?.addEventListener('click', () => {
    const res = coord.simulateCrash('manual_coordinator_crash');
    setStatus(`Coordinator crashed during ${res.phaseAtCrash}. Click Recover from WAL to replay deterministically.`, 'error');
    render();
  });

  btnCrashCommit?.addEventListener('click', () => {
    try {
      const res = coord.runCommitOrAbort({ crashAfterWalDecision: true });
      setStatus(
        `Simulated mid-commit crash! WAL durably contains ${res.decision}, while shards await ACK. Click Recover from WAL to roll forward.`,
        'warn'
      );
    } catch (err) {
      setStatus(err.message, 'error');
    }
    render();
  });

  btnRecover?.addEventListener('click', () => {
    const res = coord.recoverFromWal();
    if (!res.txId) {
      setStatus('WAL has no transaction entries to recover; coordinator remains in INIT.', 'neutral');
    } else if (res.rolledForward) {
      setStatus(`WAL replay rolled ${res.txId} FORWARD to COMMITTED (durable COMMIT record found).`, 'ok');
    } else if (res.recoveredState === STATES.COMMITTED) {
      setStatus(`WAL replay confirmed ${res.txId} is durably COMMITTED across all shards.`, 'ok');
    } else {
      setStatus(`WAL replay aborted ${res.txId} via Presumed-Abort rule across all shards.`, 'error');
    }
    render();
  });

  btnReset?.addEventListener('click', () => {
    txCounter = 1001;
    txInput.value = `grid-tx-${txCounter}`;
    opsInput.value = 'solar-alpha:+15MW, wind-beta:-10MW, bess-gamma:-5MW';
    coord = new RenewableMicrogridTwoPhaseCoordinator(DEFAULT_PARTICIPANTS);
    setStatus('Simulator reset. WAL cleared and all shard vote policies set to READY.', 'neutral');
    render();
  });

  $('preset-commit')?.addEventListener('click', () => {
    const txId = nextTxId();
    coord.setParticipantVote('solar-pv-alpha', 'READY');
    coord.setParticipantVote('wind-cluster-beta', 'READY');
    coord.setParticipantVote('bess-storage-gamma', 'READY');
    coord.beginTransaction(txId, parseOpsInput(opsInput.value));
    coord.runPreparePhase();
    coord.runCommitOrAbort();
    setStatus(`Preset ran unanimous commit for ${txId}: all shards COMMITTED.`, 'ok');
    render();
  });

  $('preset-abort')?.addEventListener('click', () => {
    const txId = nextTxId();
    coord.setParticipantVote('solar-pv-alpha', 'READY');
    coord.setParticipantVote('wind-cluster-beta', 'ABORT');
    coord.setParticipantVote('bess-storage-gamma', 'READY');
    coord.beginTransaction(txId, parseOpsInput(opsInput.value));
    coord.runPreparePhase();
    coord.runCommitOrAbort();
    setStatus(`Preset ran single-shard abort for ${txId}: wind-cluster-beta aborted -> all shards ABORTED.`, 'error');
    render();
  });

  $('preset-timeout')?.addEventListener('click', () => {
    const txId = nextTxId();
    coord.setParticipantVote('solar-pv-alpha', 'READY');
    coord.setParticipantVote('wind-cluster-beta', 'READY');
    coord.setParticipantVote('bess-storage-gamma', 'TIMEOUT');
    coord.beginTransaction(txId, parseOpsInput(opsInput.value));
    coord.runPreparePhase();
    coord.runCommitOrAbort();
    setStatus(`Preset ran timeout safety for ${txId}: bess-storage-gamma timed out -> all shards ABORTED.`, 'error');
    render();
  });

  $('preset-crash-recovery')?.addEventListener('click', () => {
    const txId = nextTxId();
    coord.setParticipantVote('solar-pv-alpha', 'READY');
    coord.setParticipantVote('wind-cluster-beta', 'READY');
    coord.setParticipantVote('bess-storage-gamma', 'READY');
    coord.beginTransaction(txId, parseOpsInput(opsInput.value));
    coord.runPreparePhase();
    coord.runCommitOrAbort({ crashAfterWalDecision: true });
    setStatus(
      `Preset crashed ${txId} after durable WAL COMMIT before shard ACK. Click Recover from WAL to roll forward!`,
      'warn'
    );
    render();
  });

  render();
}

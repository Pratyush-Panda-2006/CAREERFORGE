export const STATES = Object.freeze({
  INIT: 'INIT',
  PREPARING: 'PREPARING',
  PREPARED: 'PREPARED',
  ABORT_PENDING: 'ABORT_PENDING',
  COMMITTED: 'COMMITTED',
  ABORTED: 'ABORTED',
  TIMEOUT: 'TIMEOUT',
});

export const VOTE_POLICIES = Object.freeze({
  READY: 'READY',
  ABORT: 'ABORT',
  TIMEOUT: 'TIMEOUT',
});

const VALID_VOTE_POLICIES = new Set(Object.values(VOTE_POLICIES));

export const DEFAULT_PARTICIPANTS = Object.freeze([
  'propulsion-bus',
  'attitude-guidance',
  'telemetry-vault',
]);

function cloneValue(value) {
  if (Array.isArray(value)) {
    return value.map((item) => cloneValue(item));
  }
  if (value && typeof value === 'object') {
    const copy = {};
    for (const [key, val] of Object.entries(value)) {
      copy[key] = cloneValue(val);
    }
    return copy;
  }
  return value;
}

function normalizeOps(ops) {
  if (Array.isArray(ops)) {
    return ops
      .map((op) => (typeof op === 'string' ? op.trim() : cloneValue(op)))
      .filter((op) => op !== '' && op !== null && op !== undefined);
  }
  if (ops === null || ops === undefined) {
    return [];
  }
  if (typeof ops === 'string') {
    const trimmed = ops.trim();
    return trimmed ? [trimmed] : [];
  }
  return [cloneValue(ops)];
}

export class AerospaceOrbiterTwoPhaseCoordinator {
  constructor(participants = DEFAULT_PARTICIPANTS, options = {}) {
    if (!Array.isArray(participants) || participants.length === 0) {
      throw new RangeError('At least one participant shard is required');
    }

    const opts = options && typeof options === 'object' ? options : {};
    if (opts.wal !== undefined && !Array.isArray(opts.wal)) {
      throw new RangeError('WAL snapshot must be an array');
    }

    this.participants = new Map();
    for (const rawId of participants) {
      const id = String(rawId ?? '').trim();
      if (!id) {
        throw new RangeError('Participant shard ID must be a non-empty string');
      }
      if (this.participants.has(id)) {
        throw new RangeError(`Duplicate participant shard ID: ${id}`);
      }
      this.participants.set(id, {
        id,
        votePolicy: VOTE_POLICIES.READY,
        state: STATES.INIT,
        lastVote: null,
      });
    }

    this.wal = opts.wal ? opts.wal.map((entry) => cloneValue(entry)) : [];
    this.txId = null;
    this.ops = [];
    this.state = STATES.INIT;
    this.crashed = false;
    this.crashReason = null;
    this.lastVotes = {};
    this.lastPhase = 'IDLE';
    this.recoveryCount = 0;
  }

  _appendWal(type, details = {}) {
    const entry = {
      seq: this.wal.length + 1,
      txId: this.txId,
      type,
      timestamp: new Date().toISOString(),
      ...cloneValue(details),
    };
    this.wal.push(entry);
    return cloneValue(entry);
  }

  setParticipantVote(id, policy) {
    const shard = this.participants.get(id);
    if (!shard) {
      throw new Error(`Unknown participant: ${id}`);
    }
    const normalized = String(policy ?? '').trim().toUpperCase();
    if (!VALID_VOTE_POLICIES.has(normalized)) {
      throw new RangeError(`Invalid vote policy: ${policy}`);
    }
    shard.votePolicy = normalized;
    return shard.votePolicy;
  }

  beginTransaction(txId, ops = []) {
    const normalizedTxId = String(txId ?? '').trim();
    if (!normalizedTxId) {
      throw new Error('Transaction ID must be a non-empty string');
    }

    this.txId = normalizedTxId;
    this.ops = normalizeOps(ops);
    this.state = STATES.INIT;
    this.crashed = false;
    this.crashReason = null;
    this.lastVotes = {};
    this.lastPhase = 'BEGIN';

    for (const shard of this.participants.values()) {
      shard.state = STATES.INIT;
      shard.lastVote = null;
    }

    this._appendWal('BEGIN', { ops: cloneValue(this.ops) });
    return {
      txId: this.txId,
      state: this.state,
      ops: cloneValue(this.ops),
    };
  }

  runPreparePhase() {
    if (!this.txId) {
      throw new Error('No active transaction');
    }
    if (this.crashed) {
      throw new Error('Coordinator crashed; run recoverFromWal() before continuing');
    }
    if (this.state !== STATES.INIT) {
      throw new Error(`Cannot run prepare phase from state ${this.state}`);
    }

    this.state = STATES.PREPARING;
    this.lastPhase = 'PREPARE';

    const votes = {};
    let allReady = true;

    for (const [id, shard] of this.participants.entries()) {
      if (shard.votePolicy === VOTE_POLICIES.READY) {
        shard.state = STATES.PREPARED;
        shard.lastVote = 'VOTE_COMMIT';
        votes[id] = 'VOTE_COMMIT';
      } else if (shard.votePolicy === VOTE_POLICIES.TIMEOUT) {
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

    this.lastVotes = { ...votes };
    this.state = allReady ? STATES.PREPARED : STATES.ABORT_PENDING;
    this._appendWal(allReady ? 'PREPARE_OK' : 'PREPARE_FAIL', { votes: { ...votes } });

    return {
      allReady,
      state: this.state,
      votes: { ...votes },
    };
  }

  runCommitOrAbort(options = {}) {
    if (!this.txId) {
      throw new Error('No active transaction');
    }
    if (this.crashed) {
      throw new Error('Coordinator crashed; run recoverFromWal() before continuing');
    }

    if (this.state === STATES.COMMITTED) {
      return {
        decision: 'COMMIT',
        state: STATES.COMMITTED,
        crashed: false,
        participantsPendingAck: false,
        alreadyDecided: true,
      };
    }
    if (this.state === STATES.ABORTED) {
      return {
        decision: 'ABORT',
        state: STATES.ABORTED,
        crashed: false,
        participantsPendingAck: false,
        alreadyDecided: true,
      };
    }

    if (
      this.state !== STATES.PREPARED &&
      this.state !== STATES.ABORT_PENDING &&
      this.state !== STATES.INIT
    ) {
      throw new Error(`Cannot finalize transaction from state ${this.state}`);
    }

    const opts = options && typeof options === 'object' ? options : {};
    const decision = this.state === STATES.PREPARED ? 'COMMIT' : 'ABORT';
    const targetState = decision === 'COMMIT' ? STATES.COMMITTED : STATES.ABORTED;
    const reason =
      this.state === STATES.INIT ? 'presumed_abort_from_init' : decision === 'COMMIT' ? 'unanimous_ready' : 'prepare_not_unanimous';

    // Write decision record durably to WAL before notifying participant shards.
    this._appendWal(decision, { reason });

    if (opts.crashAfterWalDecision) {
      this.simulateCrash(opts.crashReason || 'crash_after_wal_decision');
      return {
        decision,
        state: this.state,
        crashed: true,
        participantsPendingAck: true,
        alreadyDecided: false,
      };
    }

    for (const shard of this.participants.values()) {
      shard.state = targetState;
    }

    this.state = targetState;
    this.lastPhase = decision;
    this._appendWal(`${decision}_END`, { participants: Array.from(this.participants.keys()) });

    return {
      decision,
      state: this.state,
      crashed: false,
      participantsPendingAck: false,
      alreadyDecided: false,
    };
  }

  simulateCrash(reason = 'manual_fault') {
    const normalizedReason = String(reason ?? '').trim() || 'manual_fault';
    this.crashed = true;
    this.crashReason = normalizedReason;
    this.lastPhase = 'CRASHED';
    this._appendWal('CRASH', { reason: normalizedReason });
    return {
      crashed: true,
      reason: this.crashReason,
      txId: this.txId,
      stateBeforeCrash: this.state,
    };
  }

  recoverFromWal() {
    this.crashed = false;
    this.crashReason = null;

    let lastBeginIndex = -1;
    for (let i = this.wal.length - 1; i >= 0; i -= 1) {
      if (this.wal[i]?.type === 'BEGIN') {
        lastBeginIndex = i;
        break;
      }
    }

    if (lastBeginIndex === -1) {
      this.txId = null;
      this.ops = [];
      this.lastVotes = {};
      this.state = STATES.INIT;
      this.lastPhase = 'RECOVERED';
      for (const shard of this.participants.values()) {
        shard.state = STATES.INIT;
        shard.lastVote = null;
      }
      return {
        txId: null,
        recoveredState: STATES.INIT,
        rolledForward: false,
        hadCommitRecord: false,
        entriesScanned: this.wal.length,
      };
    }

    const beginEntry = this.wal[lastBeginIndex];
    const epochTxId = beginEntry.txId;
    const epoch = this.wal
      .slice(lastBeginIndex)
      .filter((entry) => entry && entry.txId === epochTxId);

    let hasCommit = false;
    let hasCommitEnd = false;
    let hasAbort = false;
    let hasAbortEnd = false;
    let reconstructedVotes = {};

    for (const entry of epoch) {
      if ((entry.type === 'PREPARE_OK' || entry.type === 'PREPARE_FAIL') && entry.votes && typeof entry.votes === 'object') {
        reconstructedVotes = { ...entry.votes };
      } else if (entry.type === 'COMMIT') {
        hasCommit = true;
      } else if (entry.type === 'COMMIT_END') {
        hasCommitEnd = true;
      } else if (entry.type === 'ABORT') {
        hasAbort = true;
      } else if (entry.type === 'ABORT_END') {
        hasAbortEnd = true;
      }
    }

    this.txId = epochTxId;
    this.ops = cloneValue(Array.isArray(beginEntry.ops) ? beginEntry.ops : []);
    this.lastVotes = { ...reconstructedVotes };

    let recoveredState;
    let rolledForward = false;

    if (hasCommit) {
      recoveredState = STATES.COMMITTED;
      if (!hasCommitEnd) {
        this._appendWal('COMMIT_END', {
          recovered: true,
          participants: Array.from(this.participants.keys()),
        });
        rolledForward = true;
      }
    } else {
      recoveredState = STATES.ABORTED;
      if (!hasAbort) {
        this._appendWal('ABORT', {
          reason: 'presumed_abort',
          recovered: true,
        });
      }
      if (!hasAbortEnd) {
        this._appendWal('ABORT_END', {
          recovered: true,
          participants: Array.from(this.participants.keys()),
        });
      }
    }

    this.state = recoveredState;
    this.lastPhase = 'RECOVERED';
    this.recoveryCount += 1;

    for (const [id, shard] of this.participants.entries()) {
      shard.state = recoveredState;
      shard.lastVote = Object.prototype.hasOwnProperty.call(reconstructedVotes, id)
        ? reconstructedVotes[id]
        : null;
    }

    return {
      txId: this.txId,
      recoveredState,
      rolledForward,
      hadCommitRecord: hasCommit,
      entriesScanned: epoch.length,
    };
  }

  getWalSnapshot() {
    return this.wal.map((entry) => cloneValue(entry));
  }

  getStateSnapshot() {
    return {
      txId: this.txId,
      ops: cloneValue(this.ops),
      state: this.state,
      crashed: this.crashed,
      crashReason: this.crashReason,
      lastPhase: this.lastPhase,
      recoveryCount: this.recoveryCount,
      walLength: this.wal.length,
      participants: Array.from(this.participants.values()).map((shard) => ({ ...shard })),
    };
  }
}

const SHARD_META = Object.freeze({
  'propulsion-bus': {
    label: 'Propulsion Bus',
    subsystem: 'Delta-V Thruster Array',
  },
  'attitude-guidance': {
    label: 'Attitude Guidance',
    subsystem: 'Reaction Wheel & Star Tracker',
  },
  'telemetry-vault': {
    label: 'Telemetry Vault',
    subsystem: 'Ephemeris & Black-Box Store',
  },
});

function formatWalDetails(entry) {
  if (Array.isArray(entry.ops)) {
    return entry.ops.length > 0 ? `ops: ${entry.ops.join(' | ')}` : 'ops: (none)';
  }
  if (entry.votes && typeof entry.votes === 'object') {
    return Object.entries(entry.votes)
      .map(([id, vote]) => `${id}=${vote}`)
      .join(' · ');
  }
  const parts = [];
  if (entry.reason) parts.push(`reason=${entry.reason}`);
  if (entry.recovered) parts.push('recovered=true');
  if (Array.isArray(entry.participants)) parts.push(`shards=${entry.participants.length}`);
  return parts.join(' · ') || 'state checkpoint recorded';
}

function createEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function stateToCssKey(state, crashed = false) {
  if (crashed) return 'crashed';
  switch (state) {
    case STATES.PREPARED:
      return 'prepared';
    case STATES.COMMITTED:
      return 'committed';
    case STATES.ABORTED:
      return 'aborted';
    case STATES.ABORT_PENDING:
      return 'abort-pending';
    case STATES.TIMEOUT:
      return 'timeout';
    case STATES.PREPARING:
      return 'preparing';
    default:
      return 'init';
  }
}

function formatStateLabel(state) {
  return String(state || STATES.INIT).replace(/_/g, ' ');
}

function initSimulatorUi() {
  const coordinator = new AerospaceOrbiterTwoPhaseCoordinator();

  const txIdInput = document.getElementById('tx-id-input');
  const txOpsInput = document.getElementById('tx-ops-input');
  const btnBegin = document.getElementById('btn-begin');
  const btnPrepare = document.getElementById('btn-prepare');
  const btnCommitAbort = document.getElementById('btn-commit-abort');
  const btnCrashMidCommit = document.getElementById('btn-crash-mid-commit');
  const btnCrash = document.getElementById('btn-crash');
  const btnRecover = document.getElementById('btn-recover');
  const btnReset = document.getElementById('btn-reset');
  const presetUnanimous = document.getElementById('preset-unanimous');
  const presetAbort = document.getElementById('preset-abort');
  const presetTimeout = document.getElementById('preset-timeout');

  const statusBanner = document.getElementById('status-banner');
  const coordinatorCard = document.getElementById('coordinator-card');
  const coordinatorStatePill = document.getElementById('coordinator-state-pill');
  const coordinatorTxId = document.getElementById('coordinator-tx-id');
  const coordinatorOpsCount = document.getElementById('coordinator-ops-count');
  const coordinatorPhase = document.getElementById('coordinator-phase');
  const coordinatorWalCount = document.getElementById('coordinator-wal-count');
  const coordinatorOpsList = document.getElementById('coordinator-ops-list');
  const participantGrid = document.getElementById('participant-grid');
  const walTimeline = document.getElementById('wal-timeline');
  const walCounter = document.getElementById('wal-counter');
  const metricRecoveries = document.getElementById('metric-recoveries');
  const arrowPrepare = document.getElementById('arrow-prepare');
  const arrowDecision = document.getElementById('arrow-decision');
  const arrowRecovery = document.getElementById('arrow-recovery');
  const stagePrepare = document.getElementById('stage-prepare');
  const stageDecision = document.getElementById('stage-decision');
  const stageRecovery = document.getElementById('stage-recovery');

  if (!participantGrid || !walTimeline || !coordinatorCard) {
    return;
  }

  let txSequence = 1043;

  function setStatus(message, tone = 'info') {
    if (!statusBanner) return;
    statusBanner.textContent = message;
    statusBanner.dataset.tone = tone;
  }

  function parseOpsInput() {
    const raw = txOpsInput?.value || '';
    return raw
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
  }

  function updatePhaseFlow(snapshot) {
    const resetEl = (el) => {
      if (!el) return;
      el.classList.remove('is-active', 'is-success', 'is-danger', 'is-warn');
    };
    [arrowPrepare, arrowDecision, arrowRecovery, stagePrepare, stageDecision, stageRecovery].forEach(resetEl);

    const hasPrepare = snapshot.walLength >= 2 && coordinator.wal.some((e) => e.txId === snapshot.txId && (e.type === 'PREPARE_OK' || e.type === 'PREPARE_FAIL'));
    const hasPrepareOk = coordinator.wal.some((e) => e.txId === snapshot.txId && e.type === 'PREPARE_OK');
    const hasPrepareFail = coordinator.wal.some((e) => e.txId === snapshot.txId && e.type === 'PREPARE_FAIL');

    if (snapshot.txId && snapshot.state === STATES.INIT && !snapshot.crashed) {
      stagePrepare?.classList.add('is-active');
    }

    if (hasPrepareOk) {
      arrowPrepare?.classList.add('is-success');
      stagePrepare?.classList.add('is-success');
    } else if (hasPrepareFail) {
      arrowPrepare?.classList.add('is-danger');
      stagePrepare?.classList.add('is-danger');
    }

    if (snapshot.state === STATES.PREPARED) {
      stageDecision?.classList.add('is-active');
    } else if (snapshot.state === STATES.ABORT_PENDING) {
      stageDecision?.classList.add('is-danger');
    }

    if (snapshot.state === STATES.COMMITTED) {
      arrowDecision?.classList.add('is-success');
      stageDecision?.classList.add('is-success');
    } else if (snapshot.state === STATES.ABORTED) {
      arrowDecision?.classList.add('is-danger');
      stageDecision?.classList.add('is-danger');
      if (!hasPrepare) {
        arrowPrepare?.classList.add('is-warn');
      }
    }

    if (snapshot.crashed) {
      arrowRecovery?.classList.add('is-warn');
      stageRecovery?.classList.add('is-warn');
    } else if (snapshot.lastPhase === 'RECOVERED') {
      arrowRecovery?.classList.add(snapshot.state === STATES.COMMITTED ? 'is-success' : 'is-warn');
      stageRecovery?.classList.add(snapshot.state === STATES.COMMITTED ? 'is-success' : 'is-warn');
    }
  }

  function renderCoordinator(snapshot) {
    const stateKey = stateToCssKey(snapshot.state, snapshot.crashed);
    coordinatorCard.dataset.state = stateKey;
    coordinatorStatePill.textContent = snapshot.crashed
      ? `CRASHED (${snapshot.crashReason || 'fault'})`
      : formatStateLabel(snapshot.state);
    coordinatorStatePill.dataset.state = stateKey;
    coordinatorTxId.textContent = snapshot.txId || 'None';
    coordinatorOpsCount.textContent = String(snapshot.ops.length);
    coordinatorPhase.textContent = snapshot.lastPhase;
    coordinatorWalCount.textContent = String(snapshot.walLength);
    if (metricRecoveries) metricRecoveries.textContent = String(snapshot.recoveryCount);

    coordinatorOpsList.replaceChildren();
    if (snapshot.ops.length === 0) {
      coordinatorOpsList.appendChild(createEl('span', 'op-chip muted', 'No active operations queued'));
    } else {
      for (const op of snapshot.ops) {
        coordinatorOpsList.appendChild(createEl('span', 'op-chip', String(op)));
      }
    }
  }

  function renderParticipants(snapshot) {
    participantGrid.replaceChildren();

    for (const shard of snapshot.participants) {
      const meta = SHARD_META[shard.id] || { label: shard.id, subsystem: 'Orbiter Shard' };
      const stateKey = stateToCssKey(shard.state, false);

      const card = createEl('article', 'state-card participant-card');
      card.dataset.state = stateKey;
      card.dataset.shardId = shard.id;

      const header = createEl('div', 'card-header');
      const titleWrap = createEl('div');
      titleWrap.appendChild(createEl('h3', 'card-title', meta.label));
      titleWrap.appendChild(createEl('p', 'card-subtitle', `${shard.id} · ${meta.subsystem}`));
      const pill = createEl('span', 'state-pill', formatStateLabel(shard.state));
      pill.dataset.state = stateKey;
      header.append(titleWrap, pill);

      const voteRow = createEl('div', 'vote-meta');
      voteRow.appendChild(createEl('span', 'meta-label', 'Last Vote'));
      voteRow.appendChild(createEl('strong', 'meta-value', shard.lastVote || 'PENDING'));

      const toggleGroup = createEl('div', 'vote-toggle-group');
      toggleGroup.setAttribute('role', 'group');
      toggleGroup.setAttribute('aria-label', `${meta.label} vote policy`);

      for (const policy of [VOTE_POLICIES.READY, VOTE_POLICIES.ABORT, VOTE_POLICIES.TIMEOUT]) {
        const btn = createEl('button', 'vote-btn', policy === 'READY' ? 'Ready' : policy === 'ABORT' ? 'Abort' : 'Timeout');
        btn.type = 'button';
        btn.dataset.policy = policy;
        btn.setAttribute('aria-pressed', String(shard.votePolicy === policy));
        if (shard.votePolicy === policy) {
          btn.classList.add('is-selected');
        }
        btn.addEventListener('click', () => {
          coordinator.setParticipantVote(shard.id, policy);
          setStatus(`Shard ${shard.id} vote policy set to ${policy}.`, policy === 'READY' ? 'info' : 'warn');
          render();
        });
        toggleGroup.appendChild(btn);
      }

      card.append(header, voteRow, toggleGroup);
      participantGrid.appendChild(card);
    }
  }

  function renderWal() {
    const entries = coordinator.getWalSnapshot();
    walCounter.textContent = `${entries.length} ${entries.length === 1 ? 'record' : 'records'}`;
    walTimeline.replaceChildren();

    if (entries.length === 0) {
      walTimeline.appendChild(
        createEl('li', 'wal-empty', 'Write-Ahead Log is empty. Begin a transaction to append a BEGIN record.')
      );
      return;
    }

    const ordered = [...entries].reverse();
    for (const entry of ordered) {
      const item = createEl('li', 'wal-entry');
      item.dataset.type = entry.type;

      const marker = createEl('span', 'wal-seq', `#${entry.seq}`);
      const body = createEl('div', 'wal-body');

      const top = createEl('div', 'wal-top');
      top.appendChild(createEl('span', 'wal-type', entry.type));
      top.appendChild(createEl('span', 'wal-tx', entry.txId || 'system'));
      const timeText = entry.timestamp ? entry.timestamp.slice(11, 23) : '';
      top.appendChild(createEl('time', 'wal-time', timeText));

      const detail = createEl('p', 'wal-detail', formatWalDetails(entry));
      body.append(top, detail);
      item.append(marker, body);
      walTimeline.appendChild(item);
    }
  }

  function updateButtons(snapshot) {
    const hasTx = Boolean(snapshot.txId);
    const isTerminal = snapshot.state === STATES.COMMITTED || snapshot.state === STATES.ABORTED;

    btnPrepare.disabled = !hasTx || snapshot.crashed || snapshot.state !== STATES.INIT;
    btnCommitAbort.disabled =
      !hasTx ||
      snapshot.crashed ||
      isTerminal ||
      (snapshot.state !== STATES.PREPARED && snapshot.state !== STATES.ABORT_PENDING && snapshot.state !== STATES.INIT);
    btnCrashMidCommit.disabled = !hasTx || snapshot.crashed || snapshot.state !== STATES.PREPARED;
    btnCrash.disabled = snapshot.crashed;
    btnRecover.disabled = !snapshot.crashed && snapshot.walLength === 0;
  }

  function render() {
    const snapshot = coordinator.getStateSnapshot();
    renderCoordinator(snapshot);
    renderParticipants(snapshot);
    renderWal();
    updatePhaseFlow(snapshot);
    updateButtons(snapshot);
  }

  btnBegin?.addEventListener('click', () => {
    try {
      const rawTx = txIdInput?.value.trim() || `ORB-TX-${txSequence++}`;
      const ops = parseOpsInput();
      coordinator.beginTransaction(rawTx, ops);
      setStatus(`Transaction ${rawTx} initialized (BEGIN written to WAL). Run Phase 1: Prepare.`, 'info');
      if (txIdInput) txIdInput.value = `ORB-TX-${txSequence++}`;
      render();
    } catch (err) {
      setStatus(err.message, 'danger');
    }
  });

  btnPrepare?.addEventListener('click', () => {
    try {
      const result = coordinator.runPreparePhase();
      if (result.allReady) {
        setStatus('Phase 1 complete: unanimous VOTE_COMMIT received (PREPARE_OK). Ready for Phase 2.', 'success');
      } else {
        setStatus('Phase 1 failed: abort or timeout detected (PREPARE_FAIL). Phase 2 will atomically abort.', 'danger');
      }
      render();
    } catch (err) {
      setStatus(err.message, 'danger');
    }
  });

  btnCommitAbort?.addEventListener('click', () => {
    try {
      const result = coordinator.runCommitOrAbort();
      if (result.decision === 'COMMIT') {
        setStatus(`Phase 2 complete: ${coordinator.txId} COMMITTED across all participant shards.`, 'success');
      } else {
        setStatus(`Phase 2 complete: ${coordinator.txId} atomically ABORTED across all participant shards.`, 'danger');
      }
      render();
    } catch (err) {
      setStatus(err.message, 'danger');
    }
  });

  btnCrashMidCommit?.addEventListener('click', () => {
    try {
      const result = coordinator.runCommitOrAbort({ crashAfterWalDecision: true });
      if (result.crashed) {
        setStatus(
          'COMMIT written durably to WAL, then coordinator crashed before shard ACKs! Click Recover from WAL to roll forward.',
          'warn'
        );
      }
      render();
    } catch (err) {
      setStatus(err.message, 'danger');
    }
  });

  btnCrash?.addEventListener('click', () => {
    coordinator.simulateCrash('manual_power_loss');
    setStatus('Coordinator crashed! Active phases are locked. Click Recover from WAL to restore deterministic state.', 'warn');
    render();
  });

  btnRecover?.addEventListener('click', () => {
    const recovery = coordinator.recoverFromWal();
    if (!recovery.txId) {
      setStatus('WAL recovery complete: empty log, coordinator remains in INIT.', 'info');
    } else if (recovery.recoveredState === STATES.COMMITTED) {
      setStatus(
        recovery.rolledForward
          ? `WAL recovery rolled forward ${recovery.txId} to COMMITTED (durable COMMIT record found).`
          : `WAL recovery confirmed ${recovery.txId} is COMMITTED (idempotent replay).`,
        'success'
      );
    } else {
      setStatus(
        `WAL recovery aborted ${recovery.txId} (presumed abort — no durable COMMIT record in latest epoch).`,
        'warn'
      );
    }
    render();
  });

  btnReset?.addEventListener('click', () => {
    coordinator.wal = [];
    coordinator.txId = null;
    coordinator.ops = [];
    coordinator.state = STATES.INIT;
    coordinator.crashed = false;
    coordinator.crashReason = null;
    coordinator.lastVotes = {};
    coordinator.lastPhase = 'IDLE';
    coordinator.recoveryCount = 0;
    for (const shard of coordinator.participants.values()) {
      shard.votePolicy = VOTE_POLICIES.READY;
      shard.state = STATES.INIT;
      shard.lastVote = null;
    }
    if (txIdInput) txIdInput.value = 'ORB-TX-1042';
    txSequence = 1043;
    setStatus('Simulator reset. Configure shard votes and start a new transaction.', 'info');
    render();
  });

  presetUnanimous?.addEventListener('click', () => {
    for (const id of coordinator.participants.keys()) coordinator.setParticipantVote(id, VOTE_POLICIES.READY);
    setStatus('Preset loaded: all shards set to READY (unanimous commit).', 'info');
    render();
  });

  presetAbort?.addEventListener('click', () => {
    coordinator.setParticipantVote('propulsion-bus', VOTE_POLICIES.READY);
    coordinator.setParticipantVote('attitude-guidance', VOTE_POLICIES.ABORT);
    coordinator.setParticipantVote('telemetry-vault', VOTE_POLICIES.READY);
    setStatus('Preset loaded: attitude-guidance set to ABORT (atomic abort).', 'warn');
    render();
  });

  presetTimeout?.addEventListener('click', () => {
    coordinator.setParticipantVote('propulsion-bus', VOTE_POLICIES.READY);
    coordinator.setParticipantVote('attitude-guidance', VOTE_POLICIES.READY);
    coordinator.setParticipantVote('telemetry-vault', VOTE_POLICIES.TIMEOUT);
    setStatus('Preset loaded: telemetry-vault set to TIMEOUT (timeout abort safety).', 'warn');
    render();
  });

  render();
}

if (typeof document !== 'undefined') {
  initSimulatorUi();
}

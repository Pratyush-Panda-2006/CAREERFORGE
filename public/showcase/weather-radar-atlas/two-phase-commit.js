export const VALID_VOTE_POLICIES = Object.freeze(['READY', 'ABORT', 'TIMEOUT']);
export const DEFAULT_PARTICIPANTS = Object.freeze(['doppler-nw', 'doppler-se', 'pressure-core']);

/**
 * Distributed Two-Phase Commit (2PC) coordinator with Write-Ahead Log (WAL)
 * crash recovery for Weather Radar Atlas participant shards.
 */
export class WeatherRadarAtlasTwoPhaseCoordinator {
  constructor(participants = DEFAULT_PARTICIPANTS) {
    if (!Array.isArray(participants) || participants.length === 0) {
      throw new Error('At least one participant shard is required');
    }

    this.participants = new Map();
    for (const rawId of participants) {
      const id = String(rawId ?? '').trim();
      if (!id) {
        throw new Error('Participant shard ID must be a non-empty string');
      }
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
    this.phase = 'IDLE';
    this.lastDecision = null;
    this.lastVotes = {};
    this.crashed = false;
  }

  setParticipantVote(id, policy) {
    const shard = this.participants.get(id);
    if (!shard) {
      throw new Error(`Unknown participant: ${id}`);
    }
    const normalized = String(policy ?? '').trim().toUpperCase();
    if (!VALID_VOTE_POLICIES.includes(normalized)) {
      throw new Error(`Invalid vote policy "${policy}". Expected one of: ${VALID_VOTE_POLICIES.join(', ')}`);
    }
    shard.votePolicy = normalized;
    return { id: shard.id, votePolicy: shard.votePolicy };
  }

  beginTransaction(txId, ops = []) {
    if (this.crashed) {
      throw new Error('Coordinator crashed; call recoverFromWal() before beginning a new transaction');
    }
    const normalizedTxId = String(txId ?? '').trim();
    if (!normalizedTxId) {
      throw new Error('Transaction ID must be a non-empty string');
    }

    const normalizedOps = Array.isArray(ops)
      ? [...ops]
      : ops == null
        ? []
        : [ops];

    this.txId = normalizedTxId;
    this.ops = normalizedOps;
    this.state = 'INIT';
    this.phase = 'BEGIN';
    this.lastDecision = null;
    this.lastVotes = {};

    for (const shard of this.participants.values()) {
      shard.state = 'INIT';
      shard.lastVote = null;
    }

    this._appendWal('BEGIN', {
      txId: normalizedTxId,
      ops: [...normalizedOps],
    });

    return {
      txId: this.txId,
      state: this.state,
      ops: [...this.ops],
    };
  }

  runPreparePhase() {
    if (this.crashed) {
      throw new Error('Coordinator crashed; call recoverFromWal() to resume');
    }
    if (!this.txId) {
      throw new Error('No active transaction');
    }
    if (this.state !== 'INIT') {
      throw new Error(`Cannot run prepare phase while transaction ${this.txId} is in state ${this.state}`);
    }

    this.state = 'PREPARING';
    this.phase = 'PREPARE';

    const votes = {};
    let allReady = true;

    for (const [id, shard] of this.participants.entries()) {
      if (shard.votePolicy === 'READY') {
        shard.state = 'PREPARED';
        shard.lastVote = 'VOTE_COMMIT';
        votes[id] = 'VOTE_COMMIT';
      } else if (shard.votePolicy === 'TIMEOUT') {
        shard.state = 'TIMEOUT';
        shard.lastVote = 'TIMEOUT';
        votes[id] = 'TIMEOUT';
        allReady = false;
      } else {
        shard.state = 'ABORTED';
        shard.lastVote = 'VOTE_ABORT';
        votes[id] = 'VOTE_ABORT';
        allReady = false;
      }
    }

    this.lastVotes = { ...votes };
    this.state = allReady ? 'PREPARED' : 'ABORT_PENDING';

    this._appendWal(allReady ? 'PREPARE_OK' : 'PREPARE_FAIL', {
      txId: this.txId,
      votes: { ...votes },
    });

    return {
      txId: this.txId,
      allReady,
      state: this.state,
      votes: { ...votes },
    };
  }

  runCommitOrAbort() {
    if (this.crashed) {
      throw new Error('Coordinator crashed; call recoverFromWal() to resume');
    }
    if (!this.txId) {
      throw new Error('No active transaction');
    }
    if (this.state === 'INIT' || this.state === 'PREPARING') {
      throw new Error(`Prepare phase must complete before commit or abort (current state: ${this.state})`);
    }
    if (this.state === 'COMMITTED' || this.state === 'ABORTED') {
      throw new Error(`Transaction ${this.txId} is already finalized as ${this.state}`);
    }

    const allParticipantsPrepared = Array.from(this.participants.values()).every(
      (shard) => shard.state === 'PREPARED' && shard.lastVote === 'VOTE_COMMIT',
    );
    const shouldCommit = this.state === 'PREPARED' && allParticipantsPrepared;
    const decision = shouldCommit ? 'COMMIT' : 'ABORT';
    const finalState = shouldCommit ? 'COMMITTED' : 'ABORTED';

    // Write-ahead durability: persist decision before mutating coordinator/shard state.
    this._appendWal(decision, { txId: this.txId });

    const participantStates = {};
    for (const [id, shard] of this.participants.entries()) {
      shard.state = finalState;
      participantStates[id] = finalState;
    }

    this.state = finalState;
    this.phase = decision;
    this.lastDecision = decision;

    this._appendWal(`${decision}_END`, { txId: this.txId });

    return {
      txId: this.txId,
      decision,
      state: this.state,
      participants: participantStates,
    };
  }

  simulateCrash() {
    if (this.crashed) {
      return {
        crashed: true,
        txId: this.txId,
        atState: this.state,
      };
    }

    const atState = this.state;
    this.crashed = true;
    this.phase = 'CRASHED';

    this._appendWal('CRASH', {
      txId: this.txId,
      atState,
    });

    return {
      crashed: true,
      txId: this.txId,
      atState,
    };
  }

  recoverFromWal() {
    this.crashed = false;

    const latestTxEntry = [...this.wal].reverse().find((entry) => Boolean(entry.txId));
    if (!latestTxEntry) {
      this.txId = null;
      this.ops = [];
      this.state = 'INIT';
      this.phase = 'IDLE';
      this.lastDecision = null;
      this.lastVotes = {};
      for (const shard of this.participants.values()) {
        shard.state = 'INIT';
        shard.lastVote = null;
      }
      return {
        recoveredState: 'INIT',
        txId: null,
        decision: null,
        reason: 'EMPTY_WAL',
        replayedEntries: 0,
      };
    }

    const txId = latestTxEntry.txId;
    const entries = this._getLatestTransactionEntries(txId);
    const hasCommit = entries.some((entry) => entry.type === 'COMMIT');
    const hasAbort = entries.some((entry) => entry.type === 'ABORT');

    if (hasCommit && hasAbort) {
      throw new Error(`Corrupt WAL for transaction ${txId}: conflicting COMMIT and ABORT records`);
    }

    const finalState = hasCommit ? 'COMMITTED' : 'ABORTED';
    const decision = hasCommit ? 'COMMIT' : 'ABORT';
    const reason = hasCommit
      ? 'COMMIT_RECORD_FOUND'
      : hasAbort
        ? 'ABORT_RECORD_FOUND'
        : 'PRESUMED_ABORT';
    const hadEndRecord = entries.some((entry) => entry.type === `${decision}_END`);

    const beginEntry = entries.find((entry) => entry.type === 'BEGIN');
    const prepareEntry = [...entries]
      .reverse()
      .find((entry) => entry.type === 'PREPARE_OK' || entry.type === 'PREPARE_FAIL');

    const recoveredOps = beginEntry && Array.isArray(beginEntry.ops) ? [...beginEntry.ops] : [];
    const recoveredVotes = prepareEntry?.votes ? { ...prepareEntry.votes } : {};

    this.txId = txId;
    this.ops = recoveredOps;
    this.lastVotes = recoveredVotes;
    this.state = finalState;
    this.phase = 'RECOVERY';
    this.lastDecision = decision;

    for (const [id, shard] of this.participants.entries()) {
      shard.state = finalState;
      shard.lastVote = recoveredVotes[id] ?? null;
    }

    this._appendWal(`RECOVERED_${finalState}`, {
      txId,
      reason,
      hadEndRecord,
    });

    return {
      recoveredState: finalState,
      txId,
      decision,
      reason,
      hadEndRecord,
      replayedEntries: entries.length,
    };
  }

  getSnapshot() {
    return {
      txId: this.txId,
      ops: [...this.ops],
      state: this.state,
      phase: this.phase,
      crashed: this.crashed,
      lastDecision: this.lastDecision,
      lastVotes: { ...this.lastVotes },
      participants: Array.from(this.participants.values()).map((shard) => ({ ...shard })),
      wal: this.wal.map((entry) => ({
        ...entry,
        ...(entry.ops ? { ops: [...entry.ops] } : {}),
        ...(entry.votes ? { votes: { ...entry.votes } } : {}),
      })),
    };
  }

  _getLatestTransactionEntries(txId) {
    let lastBeginIndex = -1;
    for (let i = this.wal.length - 1; i >= 0; i -= 1) {
      if (this.wal[i].txId === txId && this.wal[i].type === 'BEGIN') {
        lastBeginIndex = i;
        break;
      }
    }

    const slice = lastBeginIndex >= 0 ? this.wal.slice(lastBeginIndex) : this.wal;
    return slice.filter((entry) => entry.txId === txId);
  }

  _appendWal(type, details = {}) {
    const entry = {
      seq: this.wal.length + 1,
      txId: details.txId ?? null,
      type,
      timestamp: new Date().toISOString(),
      ...details,
    };
    this.wal.push(entry);
    return entry;
  }
}

function stateClassFor(state) {
  const value = String(state ?? '').toUpperCase();
  if (value === 'COMMITTED' || value === 'COMMIT') return 'state-committed';
  if (value === 'TIMEOUT') return 'state-timeout';
  if (value.includes('ABORT')) return 'state-aborted';
  if (value.includes('PREPAR')) return 'state-prepared';
  return 'state-init';
}

function parseOperations(raw) {
  return String(raw ?? '')
    .split(/[\n,]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function formatWalDetail(entry) {
  if (entry.type === 'BEGIN') {
    const count = entry.ops?.length ?? 0;
    return count > 0 ? `${count} op${count === 1 ? '' : 's'}: ${entry.ops.join(' | ')}` : 'No operations';
  }
  if (entry.type === 'PREPARE_OK' || entry.type === 'PREPARE_FAIL') {
    const pairs = Object.entries(entry.votes ?? {}).map(([id, vote]) => `${id}=${vote}`);
    return pairs.length > 0 ? pairs.join(', ') : 'No votes recorded';
  }
  if (entry.type === 'CRASH') {
    return `Interrupted at coordinator state ${entry.atState ?? 'UNKNOWN'}`;
  }
  if (entry.type.startsWith('RECOVERED_')) {
    const mode = entry.reason === 'PRESUMED_ABORT'
      ? 'Presumed abort (no durable COMMIT record)'
      : entry.reason === 'COMMIT_RECORD_FOUND'
        ? 'Replayed durable COMMIT record'
        : 'Replayed durable ABORT record';
    return `${mode}${entry.hadEndRecord ? ' (END present)' : ' (incomplete END)'}`;
  }
  if (entry.type === 'COMMIT') return 'Durable commit point persisted';
  if (entry.type === 'ABORT') return 'Durable abort decision persisted';
  if (entry.type === 'COMMIT_END') return 'All shards committed; tx finalized';
  if (entry.type === 'ABORT_END') return 'All shards aborted; tx finalized';
  return '';
}

function walStyleFor(type) {
  if (type === 'COMMIT' || type === 'COMMIT_END') {
    return { row: 'wal-commit', badge: 'type-commit' };
  }
  if (type === 'ABORT' || type === 'ABORT_END') {
    return { row: 'wal-abort', badge: 'type-abort' };
  }
  if (type === 'PREPARE_OK') {
    return { row: 'wal-prepare-ok', badge: 'type-prepare' };
  }
  if (type === 'PREPARE_FAIL') {
    return { row: 'wal-prepare-fail', badge: 'type-abort' };
  }
  if (type === 'CRASH') {
    return { row: 'wal-crash', badge: 'type-crash' };
  }
  if (type === 'RECOVERED_COMMITTED') {
    return { row: 'wal-recovered-committed', badge: 'type-recovery' };
  }
  if (type === 'RECOVERED_ABORTED') {
    return { row: 'wal-recovered-aborted', badge: 'type-recovery' };
  }
  return { row: 'wal-begin', badge: '' };
}

function formatTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toISOString().slice(11, 23);
}

function mountSimulator() {
  const txInput = document.getElementById('tx-id');
  const opsInput = document.getElementById('tx-ops');
  const shardsGrid = document.getElementById('shards-grid');
  const walTimeline = document.getElementById('wal-timeline');
  if (!txInput || !opsInput || !shardsGrid || !walTimeline) {
    return;
  }

  let coordinator = new WeatherRadarAtlasTwoPhaseCoordinator(DEFAULT_PARTICIPANTS);
  let txCounter = 1001;

  const btnBegin = document.getElementById('btn-begin');
  const btnPrepare = document.getElementById('btn-prepare');
  const btnDecide = document.getElementById('btn-decide');
  const btnCrash = document.getElementById('btn-crash');
  const btnRecover = document.getElementById('btn-recover');
  const btnReset = document.getElementById('btn-reset');
  const statusBanner = document.getElementById('status-banner');

  const metricTx = document.getElementById('metric-tx');
  const metricState = document.getElementById('metric-state');
  const metricWalCount = document.getElementById('metric-wal-count');
  const metricOutcomes = document.getElementById('metric-outcomes');

  const coordCard = document.getElementById('coord-card');
  const coordStateBadge = document.getElementById('coord-state-badge');
  const coordTxId = document.getElementById('coord-tx-id');
  const coordPhase = document.getElementById('coord-phase');
  const coordOpsPreview = document.getElementById('coord-ops-preview');
  const coordCrashTag = document.getElementById('coord-crash-tag');

  const arrowPhase1 = document.getElementById('arrow-phase-1');
  const arrowPhase1Sub = document.getElementById('arrow-phase-1-sub');
  const arrowPhase2 = document.getElementById('arrow-phase-2');
  const arrowPhase2Sub = document.getElementById('arrow-phase-2-sub');

  const outcomeCard = document.getElementById('outcome-card');
  const outcomeBadge = document.getElementById('outcome-badge');
  const outcomeSummary = document.getElementById('outcome-summary');

  const recoveryRail = document.getElementById('arrow-wal-recovery');
  const recoveryStatus = document.getElementById('recovery-status');

  function setStatus(message, tone = 'info') {
    statusBanner.textContent = message;
    statusBanner.className = tone === 'info' ? 'status-banner' : `status-banner tone-${tone}`;
  }

  function render() {
    const snap = coordinator.getSnapshot();
    const coordCls = stateClassFor(snap.state);

    const committedCount = snap.wal.filter((e) => e.type === 'COMMIT_END').length;
    const abortedCount = snap.wal.filter((e) => e.type === 'ABORT_END').length;

    metricTx.textContent = snap.txId ?? 'NONE';
    metricState.textContent = snap.crashed ? `${snap.state} (CRASHED)` : snap.state;
    metricWalCount.textContent = String(snap.wal.length);
    metricOutcomes.textContent = `${committedCount} / ${abortedCount}`;

    coordCard.className = `node-card coord-card ${coordCls}${snap.crashed ? ' is-crashed' : ''}`;
    coordStateBadge.className = `state-badge ${coordCls}`;
    coordStateBadge.textContent = snap.crashed ? 'CRASHED' : snap.state;
    coordTxId.textContent = snap.txId ?? '—';
    coordPhase.textContent = snap.phase;
    coordOpsPreview.textContent = `${snap.ops.length} op${snap.ops.length === 1 ? '' : 's'}`;
    coordCrashTag.hidden = !snap.crashed;

    // Phase transition arrows
    arrowPhase1.className = 'phase-arrow';
    arrowPhase2.className = 'phase-arrow';

    if (!snap.txId) {
      arrowPhase1Sub.textContent = 'Waiting for BEGIN';
      arrowPhase2Sub.textContent = 'Pending Prepare';
    } else if (snap.state === 'INIT') {
      arrowPhase1.classList.add('arrow-active');
      arrowPhase1Sub.textContent = 'Ready to send PREPARE';
      arrowPhase2Sub.textContent = 'Pending Prepare';
    } else if (snap.state === 'PREPARED') {
      arrowPhase1.classList.add('arrow-commit');
      arrowPhase1Sub.textContent = 'All shards VOTE_COMMIT';
      arrowPhase2.classList.add('arrow-active');
      arrowPhase2Sub.textContent = 'Ready to COMMIT';
    } else if (snap.state === 'ABORT_PENDING') {
      arrowPhase1.classList.add('arrow-abort');
      arrowPhase1Sub.textContent = 'Vote failure / timeout';
      arrowPhase2.classList.add('arrow-abort');
      arrowPhase2Sub.textContent = 'Must ABORT all';
    } else if (snap.state === 'COMMITTED') {
      arrowPhase1.classList.add('arrow-commit');
      arrowPhase1Sub.textContent = 'Unanimous VOTE_COMMIT';
      arrowPhase2.classList.add('arrow-commit');
      arrowPhase2Sub.textContent = 'GLOBAL_COMMIT';
    } else if (snap.state === 'ABORTED') {
      arrowPhase1.classList.add(
        Object.values(snap.lastVotes).every((v) => v === 'VOTE_COMMIT') && Object.keys(snap.lastVotes).length > 0
          ? 'arrow-commit'
          : 'arrow-abort',
      );
      arrowPhase1Sub.textContent = snap.phase === 'RECOVERY' ? 'Replayed from WAL' : 'Prepared check failed';
      arrowPhase2.classList.add('arrow-abort');
      arrowPhase2Sub.textContent = 'GLOBAL_ABORT';
    }

    // Outcome card
    outcomeCard.className = `node-card outcome-card ${coordCls}`;
    outcomeBadge.className = `state-badge ${coordCls}`;
    if (snap.state === 'COMMITTED') {
      outcomeBadge.textContent = 'COMMITTED';
      outcomeSummary.textContent =
        snap.phase === 'RECOVERY'
          ? `WAL recovery replayed a durable COMMIT record for ${snap.txId}; all shards converged to COMMITTED.`
          : `All ${snap.participants.length} radar shards committed ${snap.txId} atomically.`;
    } else if (snap.state === 'ABORTED') {
      outcomeBadge.textContent = 'ABORTED';
      outcomeSummary.textContent =
        snap.phase === 'RECOVERY'
          ? `WAL recovery converged ${snap.txId} to ABORTED (presumed abort or durable ABORT record).`
          : `Atomic rollback applied to all ${snap.participants.length} shards for ${snap.txId}.`;
    } else if (snap.state === 'PREPARED') {
      outcomeBadge.textContent = 'PREPARED';
      outcomeSummary.textContent = 'All shards locked and ready. Click "3. Commit / Abort" or simulate a crash before commit.';
    } else if (snap.state === 'ABORT_PENDING') {
      outcomeBadge.textContent = 'ABORT PENDING';
      outcomeSummary.textContent = 'At least one shard voted ABORT or timed out. Phase 2 will atomically abort all shards.';
    } else {
      outcomeBadge.textContent = 'INIT';
      outcomeSummary.textContent =
        'No decision logged yet. Unanimous VOTE_COMMIT commits; any VOTE_ABORT or TIMEOUT aborts all shards.';
    }

    // WAL recovery rail
    recoveryRail.className = 'recovery-rail';
    if (snap.crashed) {
      recoveryRail.classList.add('is-active');
      recoveryStatus.textContent =
        'Coordinator crashed! Click "Recover from WAL" to replay durable log records and resolve in-doubt state.';
    } else if (snap.phase === 'RECOVERY') {
      recoveryRail.classList.add('is-recovered');
      recoveryStatus.textContent =
        `Recovered ${snap.txId ?? 'empty WAL'} deterministically to ${snap.state}. All shards are synchronized.`;
    } else {
      recoveryStatus.textContent =
        'Presumed Abort: recovery replays WAL records for the latest transaction — COMMIT if a durable COMMIT record exists, otherwise ABORT.';
    }

    // Participant shard cards
    const shardCards = snap.participants.map((shard) => {
      const cls = stateClassFor(shard.state);
      const card = document.createElement('article');
      card.className = `node-card shard-card ${cls}`;

      const header = document.createElement('div');
      header.className = 'node-card-header';

      const role = document.createElement('span');
      role.className = 'node-role';
      role.textContent = 'Participant Shard';

      const badge = document.createElement('span');
      badge.className = `state-badge ${cls}`;
      badge.textContent = shard.state;
      header.append(role, badge);

      const title = document.createElement('h3');
      title.className = 'node-title mono';
      title.textContent = shard.id;

      const voteRow = document.createElement('div');
      voteRow.className = 'shard-vote-row';
      const voteLabel = document.createElement('span');
      voteLabel.textContent = 'Last vote:';
      const voteValue = document.createElement('strong');
      voteValue.className = 'mono';
      voteValue.textContent = shard.lastVote ?? '—';
      voteRow.append(voteLabel, voteValue);

      const toggleGroup = document.createElement('div');
      toggleGroup.className = 'vote-toggle-group';
      toggleGroup.setAttribute('role', 'group');
      toggleGroup.setAttribute('aria-label', `Vote policy for ${shard.id}`);

      for (const policy of VALID_VOTE_POLICIES) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `vote-btn${shard.votePolicy === policy ? ' is-selected' : ''}`;
        button.dataset.policy = policy;
        button.textContent = policy === 'READY' ? 'Ready' : policy === 'ABORT' ? 'Abort' : 'Timeout';
        button.setAttribute('aria-pressed', String(shard.votePolicy === policy));
        button.addEventListener('click', () => {
          coordinator.setParticipantVote(shard.id, policy);
          setStatus(`Set ${shard.id} vote policy to ${policy}.`, 'info');
          render();
        });
        toggleGroup.appendChild(button);
      }

      card.append(header, title, voteRow, toggleGroup);
      return card;
    });
    shardsGrid.replaceChildren(...shardCards);

    // WAL Timeline
    if (snap.wal.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'wal-empty';
      empty.textContent = 'WAL is empty. Begin a transaction to write the first durable log record.';
      walTimeline.replaceChildren(empty);
    } else {
      const items = snap.wal.map((entry) => {
        const style = walStyleFor(entry.type);
        const li = document.createElement('li');
        li.className = `wal-entry ${style.row}`;

        const seq = document.createElement('span');
        seq.className = 'wal-seq mono';
        seq.textContent = `#${entry.seq}`;

        const tx = document.createElement('span');
        tx.className = 'wal-tx mono';
        tx.textContent = entry.txId ?? '—';

        const type = document.createElement('span');
        type.className = `wal-type mono ${style.badge}`.trim();
        type.textContent = entry.type;

        const detail = document.createElement('span');
        detail.className = 'wal-detail';
        detail.textContent = formatWalDetail(entry);

        const time = document.createElement('span');
        time.className = 'wal-time mono';
        time.textContent = formatTime(entry.timestamp);

        li.append(seq, tx, type, detail, time);
        return li;
      });
      walTimeline.replaceChildren(...items);
    }

    // Button enablement aligned to protocol lifecycle
    const canBegin = !snap.crashed;
    const canPrepare = !snap.crashed && Boolean(snap.txId) && snap.state === 'INIT';
    const canDecide = !snap.crashed && Boolean(snap.txId) && (snap.state === 'PREPARED' || snap.state === 'ABORT_PENDING');

    btnBegin.disabled = !canBegin;
    btnPrepare.disabled = !canPrepare;
    btnDecide.disabled = !canDecide;
    btnCrash.disabled = snap.crashed;
    btnRecover.disabled = snap.wal.length === 0 && !snap.crashed;
  }

  btnBegin.addEventListener('click', () => {
    try {
      const current = coordinator.getSnapshot();
      let txId = txInput.value.trim();
      if (!txId || (current.txId === txId && (current.state === 'COMMITTED' || current.state === 'ABORTED'))) {
        txCounter += 1;
        txId = `doppler-tx-${txCounter}`;
        txInput.value = txId;
      }
      const ops = parseOperations(opsInput.value);
      const res = coordinator.beginTransaction(txId, ops);
      setStatus(`Transaction ${res.txId} started (${res.ops.length} ops). Ready for Phase 1 Prepare.`, 'info');
    } catch (err) {
      setStatus(err.message, 'error');
    }
    render();
  });

  btnPrepare.addEventListener('click', () => {
    try {
      const res = coordinator.runPreparePhase();
      if (res.allReady) {
        setStatus(`Phase 1 succeeded for ${res.txId}: all shards voted VOTE_COMMIT.`, 'warn');
      } else {
        setStatus(`Phase 1 failed for ${res.txId}: at least one shard aborted or timed out. Proceed to atomic ABORT.`, 'error');
      }
    } catch (err) {
      setStatus(err.message, 'error');
    }
    render();
  });

  btnDecide.addEventListener('click', () => {
    try {
      const res = coordinator.runCommitOrAbort();
      if (res.decision === 'COMMIT') {
        setStatus(`Phase 2 complete: ${res.txId} committed atomically across all shards.`, 'success');
      } else {
        setStatus(`Phase 2 complete: ${res.txId} aborted atomically across all shards.`, 'error');
      }
    } catch (err) {
      setStatus(err.message, 'error');
    }
    render();
  });

  btnCrash.addEventListener('click', () => {
    const res = coordinator.simulateCrash();
    setStatus(`Coordinator crashed at state ${res.atState}. Click "Recover from WAL" to replay durable log records.`, 'error');
    render();
  });

  btnRecover.addEventListener('click', () => {
    try {
      const res = coordinator.recoverFromWal();
      if (res.txId === null) {
        setStatus('WAL was empty; coordinator initialized cleanly in INIT state.', 'info');
      } else {
        setStatus(
          `WAL recovery complete for ${res.txId}: converged to ${res.recoveredState} (${res.reason}).`,
          res.recoveredState === 'COMMITTED' ? 'success' : 'warn',
        );
      }
    } catch (err) {
      setStatus(err.message, 'error');
    }
    render();
  });

  btnReset.addEventListener('click', () => {
    coordinator = new WeatherRadarAtlasTwoPhaseCoordinator(DEFAULT_PARTICIPANTS);
    txCounter = 1001;
    txInput.value = 'doppler-tx-1001';
    setStatus('Simulator reset. Configure vote policies and begin a new transaction.', 'info');
    render();
  });

  render();
}

if (typeof document !== 'undefined') {
  mountSimulator();
}

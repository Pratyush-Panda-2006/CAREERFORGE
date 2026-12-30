const VALID_VOTE_POLICIES = new Set(['READY', 'ABORT', 'TIMEOUT']);

export const DEFAULT_PARTICIPANTS = Object.freeze([
  'world-scene-shard',
  'avatar-ledger-shard',
  'spatial-audio-shard',
]);

function cloneValue(value) {
  if (Array.isArray(value)) {
    return value.map((item) => cloneValue(item));
  }
  if (value && typeof value === 'object') {
    const copy = {};
    for (const [key, entry] of Object.entries(value)) {
      copy[key] = cloneValue(entry);
    }
    return copy;
  }
  return value;
}

function normalizeOps(ops) {
  if (ops === undefined || ops === null) {
    return [];
  }
  if (typeof ops === 'string') {
    return ops
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
  }
  const list = Array.isArray(ops) ? ops : [ops];
  const normalized = [];
  for (const item of list) {
    if (typeof item === 'string') {
      const trimmed = item.trim();
      if (trimmed) normalized.push(trimmed);
    } else if (item !== undefined && item !== null) {
      normalized.push(cloneValue(item));
    }
  }
  return normalized;
}

function cloneWalEntry(entry) {
  return {
    ...cloneValue(entry),
    seq: Number(entry.seq),
    txId: entry.txId ?? null,
    type: String(entry.type),
  };
}

function formatOpLabel(op) {
  if (typeof op === 'string') return op;
  try {
    return JSON.stringify(op);
  } catch {
    return String(op);
  }
}

export class VrMetaverseHubTwoPhaseCoordinator {
  constructor(participants = DEFAULT_PARTICIPANTS) {
    if (!Array.isArray(participants) || participants.length === 0) {
      throw new Error('At least one participant shard is required');
    }
    this.participants = new Map();
    for (const rawId of participants) {
      const id = String(rawId).trim();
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
        preparedOps: [],
        appliedOps: [],
        version: 0,
      });
    }

    this.wal = [];
    this.txId = null;
    this.ops = [];
    this.state = 'INIT';
    this.decision = null;
    this.lastVotes = {};
    this.crashed = false;
  }

  _appendWal(txId, type, meta = {}) {
    const entry = {
      seq: this.wal.length + 1,
      txId: txId ?? null,
      type,
      ...cloneValue(meta),
    };
    this.wal.push(entry);
    return cloneWalEntry(entry);
  }

  setParticipantVote(id, policy) {
    const shard = this.participants.get(id);
    if (!shard) {
      throw new Error(`Unknown participant shard: ${id}`);
    }
    const normalized = String(policy ?? '').trim().toUpperCase();
    if (!VALID_VOTE_POLICIES.has(normalized)) {
      throw new Error(
        `Invalid vote policy "${policy}". Expected READY, ABORT, or TIMEOUT`,
      );
    }
    shard.votePolicy = normalized;
    return shard.votePolicy;
  }

  beginTransaction(txId, ops = []) {
    if (this.crashed) {
      throw new Error('Coordinator is crashed; call recoverFromWal() before starting a new transaction');
    }
    const normalizedTxId = typeof txId === 'string' ? txId.trim() : '';
    if (!normalizedTxId) {
      throw new Error('Transaction ID must be a non-empty string');
    }

    const normalizedOps = normalizeOps(ops);
    this.txId = normalizedTxId;
    this.ops = normalizedOps;
    this.state = 'INIT';
    this.decision = null;
    this.lastVotes = {};

    for (const shard of this.participants.values()) {
      shard.state = 'INIT';
      shard.lastVote = null;
      shard.preparedOps = [];
    }

    this._appendWal(this.txId, 'BEGIN', {
      phase: 'INIT',
      ops: cloneValue(this.ops),
    });

    return {
      txId: this.txId,
      state: this.state,
      ops: cloneValue(this.ops),
    };
  }

  runPreparePhase() {
    if (!this.txId) {
      throw new Error('No active transaction; call beginTransaction() first');
    }
    if (this.crashed) {
      throw new Error('Coordinator is crashed; call recoverFromWal() first');
    }
    if (this.state !== 'INIT') {
      throw new Error(
        `Cannot run Prepare phase from state "${this.state}". Start a new transaction with beginTransaction().`,
      );
    }

    this.state = 'PREPARING';
    const votes = {};
    let allReady = true;

    for (const [id, shard] of this.participants.entries()) {
      if (shard.votePolicy === 'READY') {
        shard.state = 'PREPARED';
        shard.lastVote = 'VOTE_COMMIT';
        shard.preparedOps = cloneValue(this.ops);
        votes[id] = 'VOTE_COMMIT';
      } else if (shard.votePolicy === 'TIMEOUT') {
        shard.state = 'TIMEOUT';
        shard.lastVote = 'TIMEOUT';
        shard.preparedOps = [];
        votes[id] = 'TIMEOUT';
        allReady = false;
      } else {
        shard.state = 'ABORTED';
        shard.lastVote = 'VOTE_ABORT';
        shard.preparedOps = [];
        votes[id] = 'VOTE_ABORT';
        allReady = false;
      }
    }

    this.lastVotes = { ...votes };
    this.state = allReady ? 'PREPARED' : 'ABORT_PENDING';

    this._appendWal(this.txId, allReady ? 'PREPARE_OK' : 'PREPARE_FAIL', {
      phase: 'PREPARE',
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
    if (!this.txId) {
      throw new Error('No active transaction; call beginTransaction() first');
    }
    if (this.crashed) {
      throw new Error('Coordinator is crashed; call recoverFromWal() first');
    }
    if (this.state !== 'PREPARED' && this.state !== 'ABORT_PENDING') {
      throw new Error(
        `Cannot finalize transaction from state "${this.state}". Run Prepare phase first.`,
      );
    }

    const unanimousVoteCommit =
      this.state === 'PREPARED' &&
      [...this.participants.keys()].every((id) => this.lastVotes[id] === 'VOTE_COMMIT');

    const decision = unanimousVoteCommit ? 'COMMIT' : 'ABORT';

    // WAL-first durability: persist the global decision BEFORE mutating participant states.
    this._appendWal(this.txId, decision, {
      phase: 'DECIDE',
      decision,
    });

    for (const shard of this.participants.values()) {
      if (unanimousVoteCommit) {
        shard.state = 'COMMITTED';
        shard.appliedOps.push(...cloneValue(shard.preparedOps));
        shard.preparedOps = [];
        shard.version += 1;
      } else {
        shard.state = 'ABORTED';
        shard.preparedOps = [];
      }
    }

    this.decision = decision;
    this.state = unanimousVoteCommit ? 'COMMITTED' : 'ABORTED';

    this._appendWal(this.txId, `${decision}_END`, {
      phase: 'DECIDE',
      decision,
    });

    return {
      txId: this.txId,
      decision,
      state: this.state,
      votes: { ...this.lastVotes },
    };
  }

  simulateCrash(reason = 'COORDINATOR_CRASH') {
    this.crashed = true;
    this._appendWal(this.txId, 'CRASH', {
      phase: this.state,
      reason: String(reason || 'COORDINATOR_CRASH'),
    });
    return {
      crashed: true,
      txId: this.txId,
      stateBeforeCrash: this.state,
    };
  }

  simulateCrashAfterCommitLog() {
    if (!this.txId) {
      throw new Error('No active transaction; call beginTransaction() first');
    }
    if (this.crashed) {
      throw new Error('Coordinator is already crashed; call recoverFromWal() first');
    }
    if (this.state !== 'PREPARED') {
      throw new Error(
        `Mid-commit crash requires PREPARED state (current: "${this.state}").`,
      );
    }

    // Durable COMMIT reaches WAL, then coordinator crashes before notifying shards or writing COMMIT_END.
    this._appendWal(this.txId, 'COMMIT', {
      phase: 'DECIDE',
      decision: 'COMMIT',
    });
    this.crashed = true;
    this._appendWal(this.txId, 'CRASH', {
      phase: 'DECIDE',
      reason: 'CRASH_AFTER_COMMIT_LOG',
    });

    return {
      crashed: true,
      txId: this.txId,
      durableDecision: 'COMMIT',
    };
  }

  recoverFromWal(walOverride = null) {
    if (walOverride !== null) {
      if (!Array.isArray(walOverride)) {
        throw new Error('walOverride must be an array of WAL entries');
      }
      this.wal = walOverride.map((entry) => cloneWalEntry(entry));
    }

    this.crashed = false;

    // Partition WAL entries into deterministic transaction segments.
    const segments = [];
    const latestByTx = new Map();

    for (const entry of this.wal) {
      if (!entry || !entry.txId) continue;

      let segment;
      if (entry.type === 'BEGIN' || !latestByTx.has(entry.txId)) {
        segment = {
          txId: entry.txId,
          ops: normalizeOps(entry.ops),
          votes: {},
          hasCommit: false,
          hasAbort: false,
          hasEnd: false,
          entryCount: 0,
        };
        segments.push(segment);
        latestByTx.set(entry.txId, segment);
      } else {
        segment = latestByTx.get(entry.txId);
      }

      segment.entryCount += 1;
      if (entry.type === 'BEGIN' && entry.ops !== undefined) {
        segment.ops = normalizeOps(entry.ops);
      } else if (
        (entry.type === 'PREPARE_OK' || entry.type === 'PREPARE_FAIL') &&
        entry.votes &&
        typeof entry.votes === 'object'
      ) {
        segment.votes = { ...entry.votes };
      } else if (entry.type === 'COMMIT') {
        segment.hasCommit = true;
      } else if (entry.type === 'ABORT') {
        segment.hasAbort = true;
      } else if (entry.type === 'COMMIT_END' || entry.type === 'ABORT_END') {
        segment.hasEnd = true;
      }
    }

    // Rebuild durable participant history from committed WAL segments for full idempotency.
    for (const shard of this.participants.values()) {
      shard.appliedOps = [];
      shard.preparedOps = [];
      shard.version = 0;
      shard.lastVote = null;
      shard.state = 'INIT';
    }

    if (segments.length === 0) {
      this.txId = null;
      this.ops = [];
      this.state = 'INIT';
      this.decision = null;
      this.lastVotes = {};
      return {
        recoveredState: 'INIT',
        decision: null,
        txId: null,
        alreadyFinalized: false,
        replayedEntries: 0,
      };
    }

    for (const segment of segments) {
      const committed = segment.hasCommit && !segment.hasAbort;
      if (committed) {
        for (const shard of this.participants.values()) {
          shard.appliedOps.push(...cloneValue(segment.ops));
          shard.version += 1;
        }
      }
    }

    const latestSegment = segments[segments.length - 1];
    // Presumed-abort rule: commit only when durable COMMIT exists with no conflicting ABORT.
    const shouldCommit = latestSegment.hasCommit && !latestSegment.hasAbort;
    const finalState = shouldCommit ? 'COMMITTED' : 'ABORTED';
    const decision = shouldCommit ? 'COMMIT' : 'ABORT';

    this.txId = latestSegment.txId;
    this.ops = cloneValue(latestSegment.ops);
    this.lastVotes = { ...latestSegment.votes };
    this.decision = decision;
    this.state = finalState;

    for (const [id, shard] of this.participants.entries()) {
      shard.state = finalState;
      shard.lastVote = latestSegment.votes[id] ?? null;
      shard.preparedOps = [];
    }

    this._appendWal(this.txId, `RECOVERED_${finalState}`, {
      phase: 'RECOVERY',
      decision,
      hadEndRecord: latestSegment.hasEnd,
    });

    return {
      recoveredState: finalState,
      decision,
      txId: this.txId,
      alreadyFinalized: latestSegment.hasEnd,
      replayedEntries: latestSegment.entryCount,
    };
  }

  getWalSnapshot() {
    return this.wal.map((entry) => cloneWalEntry(entry));
  }

  getSnapshot() {
    return {
      txId: this.txId,
      state: this.state,
      decision: this.decision,
      crashed: this.crashed,
      ops: cloneValue(this.ops),
      lastVotes: { ...this.lastVotes },
      participants: [...this.participants.values()].map((shard) => ({
        id: shard.id,
        votePolicy: shard.votePolicy,
        state: shard.state,
        lastVote: shard.lastVote,
        preparedOps: cloneValue(shard.preparedOps),
        appliedOps: cloneValue(shard.appliedOps),
        version: shard.version,
      })),
      walLength: this.wal.length,
    };
  }

  reset() {
    this.wal = [];
    this.txId = null;
    this.ops = [];
    this.state = 'INIT';
    this.decision = null;
    this.lastVotes = {};
    this.crashed = false;
    for (const shard of this.participants.values()) {
      shard.votePolicy = 'READY';
      shard.state = 'INIT';
      shard.lastVote = null;
      shard.preparedOps = [];
      shard.appliedOps = [];
      shard.version = 0;
    }
  }
}

function stateToCssClass(state, crashed = false) {
  if (crashed) return 'state-crashed';
  switch (state) {
    case 'PREPARING':
      return 'state-preparing';
    case 'PREPARED':
      return 'state-prepared';
    case 'COMMITTED':
      return 'state-committed';
    case 'ABORT_PENDING':
    case 'ABORTED':
      return 'state-aborted';
    case 'TIMEOUT':
      return 'state-timeout';
    default:
      return 'state-init';
  }
}

function walTypeToCssClass(type) {
  const normalized = String(type).toLowerCase().replaceAll('_', '-');
  return `wal-${normalized}`;
}

function formatWalDetail(entry) {
  const parts = [];
  if (entry.phase) parts.push(`phase=${entry.phase}`);
  if (Array.isArray(entry.ops) && entry.ops.length > 0) {
    parts.push(`ops=[${entry.ops.map(formatOpLabel).join(', ')}]`);
  }
  if (entry.votes && typeof entry.votes === 'object') {
    const summary = Object.entries(entry.votes)
      .map(([shard, vote]) => `${shard}:${vote}`)
      .join(' | ');
    if (summary) parts.push(summary);
  }
  if (entry.decision) parts.push(`decision=${entry.decision}`);
  if (entry.reason) parts.push(`reason=${entry.reason}`);
  if (entry.hadEndRecord !== undefined) {
    parts.push(`hadEnd=${entry.hadEndRecord}`);
  }
  return parts.join('  •  ');
}

function mountSimulator() {
  const root = document.getElementById('vr-tpc-root');
  if (!root) return;

  const coord = new VrMetaverseHubTwoPhaseCoordinator();

  const txIdInput = document.getElementById('tx-id-input');
  const txOpsInput = document.getElementById('tx-ops-input');
  const statusBanner = document.getElementById('status-banner');
  const activeTxLabel = document.getElementById('active-tx-label');
  const coordCard = document.getElementById('coordinator-card');
  const coordBadge = document.getElementById('coord-state-badge');
  const metricTxId = document.getElementById('metric-tx-id');
  const metricDecision = document.getElementById('metric-decision');
  const metricWalCount = document.getElementById('metric-wal-count');
  const metricHealth = document.getElementById('metric-health');
  const coordOpsList = document.getElementById('coord-ops-list');
  const shardsGrid = document.getElementById('shards-grid');
  const walTimeline = document.getElementById('wal-timeline');
  const walSummaryBadge = document.getElementById('wal-summary-badge');

  const btnBegin = document.getElementById('btn-begin');
  const btnPrepare = document.getElementById('btn-prepare');
  const btnDecide = document.getElementById('btn-decide');
  const btnCrash = document.getElementById('btn-crash');
  const btnCrashAfterCommit = document.getElementById('btn-crash-after-commit');
  const btnRecover = document.getElementById('btn-recover');
  const btnReset = document.getElementById('btn-reset');

  const stageInit = document.getElementById('stage-init');
  const stagePrepare = document.getElementById('stage-prepare');
  const stageDecide = document.getElementById('stage-decide');
  const stageRecover = document.getElementById('stage-recover');
  const arrowInitPrepare = document.getElementById('arrow-init-prepare');
  const arrowPrepareDecide = document.getElementById('arrow-prepare-decide');
  const arrowDecideRecover = document.getElementById('arrow-decide-recover');

  function setStatus(message, tone = 'info') {
    statusBanner.textContent = message;
    statusBanner.className = 'status-banner';
    if (tone === 'ok') statusBanner.classList.add('is-ok');
    else if (tone === 'warn') statusBanner.classList.add('is-warn');
    else if (tone === 'error') statusBanner.classList.add('is-error');
  }

  function updatePipeline(snapshot) {
    const resetStage = (el, base) => {
      el.className = base;
    };
    resetStage(stageInit, 'phase-node');
    resetStage(stagePrepare, 'phase-node');
    resetStage(stageDecide, 'phase-node');
    resetStage(stageRecover, 'phase-node phase-node-recovery');
    resetStage(arrowInitPrepare, 'phase-arrow');
    resetStage(arrowPrepareDecide, 'phase-arrow');
    resetStage(arrowDecideRecover, 'phase-arrow arrow-recovery');

    stageInit.classList.add('phase-active');
    if (!snapshot.txId) {
      return;
    }

    if (snapshot.state === 'PREPARED') {
      arrowInitPrepare.classList.add('arrow-prepared');
      stagePrepare.classList.add('phase-prepared');
      arrowPrepareDecide.classList.add('arrow-prepared');
    } else if (snapshot.state === 'ABORT_PENDING') {
      arrowInitPrepare.classList.add('arrow-aborted');
      stagePrepare.classList.add('phase-aborted');
      arrowPrepareDecide.classList.add('arrow-aborted');
    } else if (snapshot.state === 'COMMITTED') {
      arrowInitPrepare.classList.add('arrow-committed');
      stagePrepare.classList.add('phase-committed');
      arrowPrepareDecide.classList.add('arrow-committed');
      stageDecide.classList.add('phase-committed');
    } else if (snapshot.state === 'ABORTED') {
      arrowInitPrepare.classList.add('arrow-aborted');
      stagePrepare.classList.add('phase-aborted');
      arrowPrepareDecide.classList.add('arrow-aborted');
      stageDecide.classList.add('phase-aborted');
    }

    const lastWal = coord.wal[coord.wal.length - 1];
    if (snapshot.crashed) {
      arrowDecideRecover.classList.add('arrow-crashed');
      stageRecover.classList.add('phase-crashed');
    } else if (lastWal && lastWal.type === 'RECOVERED_COMMITTED') {
      arrowDecideRecover.classList.add('arrow-committed');
      stageRecover.classList.add('phase-committed');
    } else if (lastWal && lastWal.type === 'RECOVERED_ABORTED') {
      arrowDecideRecover.classList.add('arrow-aborted');
      stageRecover.classList.add('phase-aborted');
    }
  }

  function render() {
    const snap = coord.getSnapshot();
    const coordClass = stateToCssClass(snap.state, snap.crashed);

    coordCard.className = `state-card coordinator-card ${coordClass}`;
    coordBadge.className = `state-badge ${coordClass}`;
    coordBadge.textContent = snap.crashed ? 'CRASHED' : snap.state;

    activeTxLabel.textContent = `Active Tx: ${snap.txId ?? 'none'}`;
    metricTxId.textContent = snap.txId ?? '—';
    metricDecision.textContent = snap.decision ?? (snap.txId ? 'PENDING' : '—');
    metricWalCount.textContent = String(snap.walLength);
    metricHealth.textContent = snap.crashed ? 'OFFLINE' : 'ONLINE';

    if (snap.ops.length === 0) {
      const emptyOps = document.createElement('span');
      emptyOps.className = 'ops-empty';
      emptyOps.textContent = 'No operations staged';
      coordOpsList.replaceChildren(emptyOps);
    } else {
      const chips = snap.ops.map((op) => {
        const chip = document.createElement('span');
        chip.className = 'op-chip';
        chip.textContent = formatOpLabel(op);
        return chip;
      });
      coordOpsList.replaceChildren(...chips);
    }

    const shardCards = snap.participants.map((shard) => {
      const shardClass = stateToCssClass(shard.state, false);
      const card = document.createElement('article');
      card.className = `state-card shard-card ${shardClass}`;

      const top = document.createElement('div');
      top.className = 'card-top';

      const headingWrap = document.createElement('div');
      const role = document.createElement('span');
      role.className = 'role-label';
      role.textContent = 'Participant Shard';
      const title = document.createElement('h3');
      title.className = 'shard-title';
      title.textContent = shard.id;
      headingWrap.append(role, title);

      const badge = document.createElement('span');
      badge.className = `state-badge ${shardClass}`;
      badge.textContent = shard.state;
      top.append(headingWrap, badge);

      const meta = document.createElement('div');
      meta.className = 'shard-meta';

      const voteStat = document.createElement('div');
      voteStat.className = 'shard-stat';
      const voteLabel = document.createElement('span');
      voteLabel.textContent = 'Last Vote';
      const voteValue = document.createElement('strong');
      voteValue.textContent = shard.lastVote ?? '—';
      voteStat.append(voteLabel, voteValue);

      const versionStat = document.createElement('div');
      versionStat.className = 'shard-stat';
      const versionLabel = document.createElement('span');
      versionLabel.textContent = 'Version / Ops';
      const versionValue = document.createElement('strong');
      versionValue.textContent = `v${shard.version} (${shard.appliedOps.length})`;
      versionStat.append(versionLabel, versionValue);

      meta.append(voteStat, versionStat);

      const toggleGroup = document.createElement('div');
      toggleGroup.className = 'vote-toggle-group';
      toggleGroup.setAttribute('role', 'group');
      toggleGroup.setAttribute('aria-label', `Vote policy for ${shard.id}`);

      for (const policy of ['READY', 'ABORT', 'TIMEOUT']) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = shard.votePolicy === policy ? 'vote-btn is-selected' : 'vote-btn';
        btn.dataset.policy = policy;
        btn.textContent = policy === 'READY' ? 'Ready' : policy === 'ABORT' ? 'Abort' : 'Timeout';
        btn.setAttribute('aria-pressed', String(shard.votePolicy === policy));
        btn.addEventListener('click', () => {
          coord.setParticipantVote(shard.id, policy);
          setStatus(`Set ${shard.id} vote policy to ${policy}.`, 'info');
          render();
        });
        toggleGroup.appendChild(btn);
      }

      card.append(top, meta, toggleGroup);
      return card;
    });
    shardsGrid.replaceChildren(...shardCards);

    walSummaryBadge.textContent = `${snap.walLength} ${snap.walLength === 1 ? 'entry' : 'entries'}`;
    if (coord.wal.length === 0) {
      const emptyLi = document.createElement('li');
      emptyLi.className = 'wal-empty';
      emptyLi.textContent = 'WAL is empty. Start a transaction to append durable protocol entries.';
      walTimeline.replaceChildren(emptyLi);
    } else {
      const walItems = coord.wal.map((entry) => {
        const li = document.createElement('li');
        li.className = `wal-entry ${walTypeToCssClass(entry.type)}`;

        const left = document.createElement('div');
        left.className = 'wal-left';

        const seqSpan = document.createElement('span');
        seqSpan.className = 'wal-seq';
        seqSpan.textContent = `#${entry.seq}`;

        const txSpan = document.createElement('span');
        txSpan.className = 'wal-tx';
        txSpan.textContent = `[${entry.txId ?? 'system'}]`;

        const typeSpan = document.createElement('span');
        typeSpan.className = 'wal-type';
        typeSpan.textContent = entry.type;

        left.append(seqSpan, txSpan, typeSpan);

        const detailSpan = document.createElement('span');
        detailSpan.className = 'wal-detail';
        detailSpan.textContent = formatWalDetail(entry);

        li.append(left, detailSpan);
        return li;
      });
      walTimeline.replaceChildren(...walItems);
      walTimeline.scrollTop = walTimeline.scrollHeight;
    }

    btnBegin.disabled = snap.crashed;
    btnPrepare.disabled = snap.crashed || !snap.txId || snap.state !== 'INIT';
    btnDecide.disabled =
      snap.crashed || (snap.state !== 'PREPARED' && snap.state !== 'ABORT_PENDING');
    btnCrash.disabled = snap.crashed;
    btnCrashAfterCommit.disabled = snap.crashed || snap.state !== 'PREPARED';
    btnRecover.disabled = !snap.crashed && snap.walLength === 0;

    updatePipeline(snap);
  }

  for (const chip of document.querySelectorAll('[data-preset-id]')) {
    chip.addEventListener('click', () => {
      txIdInput.value = chip.dataset.presetId ?? 'tx-vr-1001';
      txOpsInput.value = chip.dataset.presetOps ?? '';
      setStatus(`Loaded preset payload "${txIdInput.value}". Click 1. Begin Tx to start.`, 'info');
    });
  }

  btnBegin.addEventListener('click', () => {
    try {
      const txId = txIdInput.value.trim();
      const result = coord.beginTransaction(txId, txOpsInput.value);
      setStatus(`Transaction ${result.txId} initialized (BEGIN logged to WAL). Run Prepare next.`, 'info');
      render();
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err), 'error');
    }
  });

  btnPrepare.addEventListener('click', () => {
    try {
      const res = coord.runPreparePhase();
      if (res.allReady) {
        setStatus(`Prepare OK: all shards voted VOTE_COMMIT. Ready for Phase 2 decision.`, 'warn');
      } else {
        setStatus(`Prepare FAILED: at least one shard aborted or timed out. Global ABORT pending.`, 'error');
      }
      render();
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err), 'error');
    }
  });

  btnDecide.addEventListener('click', () => {
    try {
      const res = coord.runCommitOrAbort();
      if (res.decision === 'COMMIT') {
        setStatus(`Transaction ${res.txId} COMMITTED atomically across all shards.`, 'ok');
      } else {
        setStatus(`Transaction ${res.txId} ABORTED atomically across all shards.`, 'error');
      }
      render();
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err), 'error');
    }
  });

  btnCrash.addEventListener('click', () => {
    const res = coord.simulateCrash('MANUAL_CRASH');
    setStatus(
      `Coordinator crashed while in state ${res.stateBeforeCrash}. Click "Recover from WAL" to replay.`,
      'error',
    );
    render();
  });

  btnCrashAfterCommit.addEventListener('click', () => {
    try {
      const res = coord.simulateCrashAfterCommitLog();
      setStatus(
        `Durable COMMIT written for ${res.txId}, then coordinator crashed before applying to shards. Recover to finish commit!`,
        'warn',
      );
      render();
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err), 'error');
    }
  });

  btnRecover.addEventListener('click', () => {
    const res = coord.recoverFromWal();
    if (!res.txId) {
      setStatus('WAL has no transactions to replay; coordinator restored to INIT.', 'info');
    } else if (res.recoveredState === 'COMMITTED') {
      setStatus(
        `WAL recovery deterministic outcome for ${res.txId}: COMMITTED (${res.replayedEntries} entries replayed).`,
        'ok',
      );
    } else {
      setStatus(
        `WAL recovery deterministic outcome for ${res.txId}: ABORTED (presumed-abort, ${res.replayedEntries} entries replayed).`,
        'warn',
      );
    }
    render();
  });

  btnReset.addEventListener('click', () => {
    coord.reset();
    setStatus('Simulator reset. WAL cleared and all shards returned to INIT.', 'info');
    render();
  });

  render();
}

if (typeof document !== 'undefined') {
  mountSimulator();
}

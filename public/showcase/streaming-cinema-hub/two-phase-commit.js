const VALID_POLICIES = new Set(['READY', 'ABORT', 'TIMEOUT']);

export const DEFAULT_PARTICIPANTS = Object.freeze([
  'catalog-shard',
  'billing-shard',
  'playback-cdn',
]);

const PARTICIPANT_META = {
  'catalog-shard': {
    label: 'Catalog Shard',
    role: '4K title licenses & watch-party metadata',
  },
  'billing-shard': {
    label: 'Billing Shard',
    role: 'Ticket credits & subscription entitlements',
  },
  'playback-cdn': {
    label: 'Playback CDN',
    role: 'Edge manifests & DRM session keys',
  },
};

function normalizeOps(ops) {
  if (Array.isArray(ops)) {
    return ops.map((op) => String(op).trim()).filter(Boolean);
  }
  if (typeof ops === 'string') {
    return ops
      .split(/[\n,;]+/)
      .map((op) => op.trim())
      .filter(Boolean);
  }
  return ops === undefined || ops === null ? [] : [String(ops).trim()].filter(Boolean);
}

function cloneWalEntry(entry) {
  const copy = { ...entry };
  if (Array.isArray(entry.ops)) {
    copy.ops = [...entry.ops];
  }
  if (entry.votes && typeof entry.votes === 'object') {
    copy.votes = { ...entry.votes };
  }
  return copy;
}

function stateToCssKey(state) {
  const normalized = String(state || 'INIT').toUpperCase();
  if (normalized === 'COMMITTED') return 'committed';
  if (normalized === 'ABORTED') return 'aborted';
  if (normalized === 'ABORT_PENDING') return 'abort-pending';
  if (normalized === 'TIMEOUT') return 'timeout';
  if (normalized === 'PREPARED' || normalized === 'PREPARING') return 'prepared';
  return 'init';
}

function walTypeToTone(type) {
  const upper = String(type || '').toUpperCase();
  if (upper === 'COMMIT' || upper === 'COMMIT_END' || upper === 'RECOVERED_COMMITTED') {
    return 'committed';
  }
  if (
    upper === 'ABORT' ||
    upper === 'ABORT_END' ||
    upper === 'PREPARE_FAIL' ||
    upper === 'RECOVERED_ABORTED'
  ) {
    return 'aborted';
  }
  if (upper === 'CRASH') return 'crashed';
  if (upper === 'PREPARE_OK') return 'prepared';
  return 'init';
}

export class StreamingCinemaHubTwoPhaseCoordinator {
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
    this.decision = null;
    this.lastVotes = {};
    this.crashed = false;
  }

  _appendWal(txId, type, meta = {}) {
    const entry = {
      seq: this.wal.length + 1,
      txId: txId ?? null,
      type,
      timestamp: new Date().toISOString(),
      ...meta,
    };
    this.wal.push(entry);
    return cloneWalEntry(entry);
  }

  setParticipantVote(id, policy) {
    const shard = this.participants.get(id);
    if (!shard) {
      throw new Error(`Unknown participant: ${id}`);
    }
    const normalized = String(policy ?? '').trim().toUpperCase();
    if (!VALID_POLICIES.has(normalized)) {
      throw new Error(`Invalid vote policy "${policy}". Expected READY, ABORT, or TIMEOUT`);
    }
    shard.votePolicy = normalized;
    return shard.votePolicy;
  }

  beginTransaction(txId, ops = []) {
    if (this.crashed) {
      throw new Error('Coordinator crashed; run recoverFromWal() first');
    }
    const normalizedTxId = typeof txId === 'string' ? txId.trim() : '';
    if (!normalizedTxId) {
      throw new Error('Transaction ID must be a non-empty string');
    }

    this.txId = normalizedTxId;
    this.ops = normalizeOps(ops);
    this.state = 'INIT';
    this.decision = null;
    this.lastVotes = {};

    for (const shard of this.participants.values()) {
      shard.state = 'INIT';
      shard.lastVote = null;
    }

    this._appendWal(this.txId, 'BEGIN', { ops: [...this.ops] });
    return { txId: this.txId, state: this.state, ops: [...this.ops] };
  }

  runPreparePhase() {
    if (!this.txId) {
      throw new Error('No active transaction; call beginTransaction() first');
    }
    if (this.crashed) {
      throw new Error('Coordinator crashed; run recoverFromWal() first');
    }
    if (this.state !== 'INIT') {
      throw new Error(`Cannot run prepare phase from state ${this.state}`);
    }

    this.state = 'PREPARING';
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
    this._appendWal(this.txId, allReady ? 'PREPARE_OK' : 'PREPARE_FAIL', {
      votes: { ...votes },
    });

    return { allReady, state: this.state, votes: { ...votes } };
  }

  runCommitOrAbort() {
    if (!this.txId) {
      throw new Error('No active transaction; call beginTransaction() first');
    }
    if (this.crashed) {
      throw new Error('Coordinator crashed; run recoverFromWal() first');
    }
    if (this.state !== 'PREPARED' && this.state !== 'ABORT_PENDING') {
      throw new Error(`Cannot finalize transaction from state ${this.state}; run prepare phase first`);
    }

    const shouldCommit = this.state === 'PREPARED';
    const decision = shouldCommit ? 'COMMIT' : 'ABORT';
    const finalState = shouldCommit ? 'COMMITTED' : 'ABORTED';

    // Persist decision record in the WAL before updating participant states.
    this._appendWal(this.txId, decision);

    for (const shard of this.participants.values()) {
      shard.state = finalState;
    }

    this.decision = decision;
    this.state = finalState;
    this._appendWal(this.txId, `${decision}_END`);

    return { decision, state: this.state };
  }

  simulateCrash() {
    this.crashed = true;
    this._appendWal(this.txId, 'CRASH');
    return { crashed: true, txId: this.txId, state: this.state };
  }

  recoverFromWal(walOverride) {
    if (walOverride !== undefined) {
      if (!Array.isArray(walOverride)) {
        throw new Error('WAL override must be an array of log entries');
      }
      this.wal = walOverride.map((entry) => cloneWalEntry(entry));
    }

    this.crashed = false;
    const latestWithTx = [...this.wal].reverse().find((entry) => Boolean(entry && entry.txId));

    if (!latestWithTx) {
      this.txId = null;
      this.ops = [];
      this.decision = null;
      this.lastVotes = {};
      this.state = 'INIT';
      for (const shard of this.participants.values()) {
        shard.state = 'INIT';
        shard.lastVote = null;
      }
      return {
        recoveredState: 'INIT',
        txId: null,
        decision: null,
        replayedEntries: 0,
      };
    }

    const txId = latestWithTx.txId;
    let latestBeginIndex = -1;
    for (let i = this.wal.length - 1; i >= 0; i -= 1) {
      const entry = this.wal[i];
      if (entry && entry.txId === txId && entry.type === 'BEGIN') {
        latestBeginIndex = i;
        break;
      }
    }
    const scopedWal = latestBeginIndex >= 0 ? this.wal.slice(latestBeginIndex) : this.wal;
    const txEntries = scopedWal.filter((entry) => entry && entry.txId === txId);
    const beginEntry = [...txEntries].reverse().find((entry) => entry.type === 'BEGIN');
    const prepareEntry = [...txEntries]
      .reverse()
      .find((entry) => entry.type === 'PREPARE_OK' || entry.type === 'PREPARE_FAIL');

    // Presumed Abort with Redo Commit: only an explicit COMMIT without ABORT rolls forward.
    const hasCommit = txEntries.some(
      (entry) => entry.type === 'COMMIT' || entry.type === 'COMMIT_END'
    );
    const hasAbort = txEntries.some(
      (entry) => entry.type === 'ABORT' || entry.type === 'ABORT_END'
    );
    const shouldCommit = hasCommit && !hasAbort;
    const finalState = shouldCommit ? 'COMMITTED' : 'ABORTED';
    const decision = shouldCommit ? 'COMMIT' : 'ABORT';

    this.txId = txId;
    this.ops = beginEntry && Array.isArray(beginEntry.ops) ? [...beginEntry.ops] : [];
    this.lastVotes =
      prepareEntry && prepareEntry.votes && typeof prepareEntry.votes === 'object'
        ? { ...prepareEntry.votes }
        : {};
    this.decision = decision;
    this.state = finalState;

    for (const [id, shard] of this.participants.entries()) {
      shard.state = finalState;
      shard.lastVote = Object.hasOwn(this.lastVotes, id) ? this.lastVotes[id] : null;
    }

    this._appendWal(txId, `RECOVERED_${finalState}`, { decision });
    return {
      recoveredState: finalState,
      txId,
      decision,
      replayedEntries: txEntries.length,
    };
  }

  getSnapshot() {
    return {
      txId: this.txId,
      ops: [...this.ops],
      state: this.state,
      decision: this.decision,
      crashed: this.crashed,
      lastVotes: { ...this.lastVotes },
      participants: Array.from(this.participants.values(), (shard) => ({ ...shard })),
      wal: this.wal.map((entry) => cloneWalEntry(entry)),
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
    }
  }
}

function mountCoordinatorUi() {
  const coord = new StreamingCinemaHubTwoPhaseCoordinator(DEFAULT_PARTICIPANTS);
  const txInput = document.getElementById('tx-id');
  const opsInput = document.getElementById('tx-ops');
  const statusBanner = document.getElementById('status-banner');
  const coordCard = document.getElementById('coord-card');
  const coordStateBadge = document.getElementById('coord-state-badge');
  const coordTxId = document.getElementById('coord-tx-id');
  const coordDecision = document.getElementById('coord-decision');
  const coordOpsCount = document.getElementById('coord-ops-count');
  const shardsGrid = document.getElementById('shards-grid');
  const walTimeline = document.getElementById('wal-timeline');
  const walCount = document.getElementById('wal-count');
  const btnBegin = document.getElementById('btn-begin');
  const btnPrepare = document.getElementById('btn-prepare');
  const btnDecide = document.getElementById('btn-decide');
  const btnCrash = document.getElementById('btn-crash');
  const btnRecover = document.getElementById('btn-recover');
  const btnReset = document.getElementById('btn-reset');
  const phaseNodes = {
    init: document.getElementById('phase-node-init'),
    prepare: document.getElementById('phase-node-prepare'),
    decide: document.getElementById('phase-node-decide'),
    recover: document.getElementById('phase-node-recover'),
  };
  const phaseArrows = {
    p1: document.getElementById('phase-arrow-1'),
    p2: document.getElementById('phase-arrow-2'),
    p3: document.getElementById('phase-arrow-3'),
  };

  if (!coordCard || !shardsGrid || !walTimeline) {
    return;
  }

  let txCounter = 1002;
  let lastNotice = {
    message: 'Ready. Configure participant votes and click "1. Begin TX" to log a new transaction.',
    tone: 'info',
  };

  function setNotice(message, tone = 'info') {
    lastNotice = { message, tone };
  }

  function updatePhaseFlow() {
    for (const node of Object.values(phaseNodes)) {
      if (node) node.classList.remove('is-active', 'is-complete', 'is-error', 'is-crashed');
    }
    for (const arrow of Object.values(phaseArrows)) {
      if (arrow) arrow.classList.remove('is-active', 'is-error', 'is-crashed');
    }

    let latestBeginIndex = -1;
    for (let i = coord.wal.length - 1; i >= 0; i -= 1) {
      const entry = coord.wal[i];
      if (entry && entry.txId === coord.txId && entry.type === 'BEGIN') {
        latestBeginIndex = i;
        break;
      }
    }
    const scopedWal = latestBeginIndex >= 0 ? coord.wal.slice(latestBeginIndex) : coord.wal;
    const hasRecovered = scopedWal.some(
      (entry) =>
        entry.txId === coord.txId &&
        (entry.type === 'RECOVERED_COMMITTED' || entry.type === 'RECOVERED_ABORTED')
    );

    if (coord.crashed) {
      phaseNodes.recover?.classList.add('is-crashed');
      phaseArrows.p3?.classList.add('is-crashed');
      if (coord.state === 'COMMITTED') {
        phaseNodes.init?.classList.add('is-complete');
        phaseNodes.prepare?.classList.add('is-complete');
        phaseNodes.decide?.classList.add('is-complete');
        phaseArrows.p1?.classList.add('is-active');
        phaseArrows.p2?.classList.add('is-active');
      } else if (coord.state === 'PREPARED' || coord.state === 'ABORT_PENDING') {
        phaseNodes.init?.classList.add('is-complete');
        phaseNodes.prepare?.classList.add(coord.state === 'PREPARED' ? 'is-complete' : 'is-error');
        phaseArrows.p1?.classList.add('is-active');
      } else if (coord.txId) {
        phaseNodes.init?.classList.add('is-active');
      }
      return;
    }

    if (!coord.txId) {
      phaseNodes.init?.classList.add('is-active');
      return;
    }

    if (coord.state === 'INIT') {
      phaseNodes.init?.classList.add('is-active');
      phaseArrows.p1?.classList.add('is-active');
      return;
    }

    phaseNodes.init?.classList.add('is-complete');
    phaseArrows.p1?.classList.add('is-active');

    if (coord.state === 'PREPARED') {
      phaseNodes.prepare?.classList.add('is-active');
      phaseArrows.p2?.classList.add('is-active');
      return;
    }

    if (coord.state === 'ABORT_PENDING') {
      phaseNodes.prepare?.classList.add('is-error');
      phaseArrows.p2?.classList.add('is-error');
      return;
    }

    if (coord.state === 'COMMITTED') {
      phaseNodes.prepare?.classList.add('is-complete');
      phaseNodes.decide?.classList.add('is-complete');
      phaseArrows.p2?.classList.add('is-active');
      if (hasRecovered) {
        phaseArrows.p3?.classList.add('is-active');
        phaseNodes.recover?.classList.add('is-complete');
      }
      return;
    }

    if (coord.state === 'ABORTED') {
      phaseNodes.prepare?.classList.add('is-error');
      phaseNodes.decide?.classList.add('is-error');
      phaseArrows.p2?.classList.add('is-error');
      if (hasRecovered) {
        phaseArrows.p3?.classList.add('is-error');
        phaseNodes.recover?.classList.add('is-error');
      }
    }
  }

  function renderShards() {
    const cards = [];
    for (const shard of coord.participants.values()) {
      const meta = PARTICIPANT_META[shard.id] ?? {
        label: shard.id,
        role: 'Distributed participant shard',
      };
      const cssState = stateToCssKey(shard.state);

      const card = document.createElement('article');
      card.className = `shard-card state-${cssState}`;
      card.dataset.shardId = shard.id;

      const header = document.createElement('div');
      header.className = 'shard-header';

      const titleWrap = document.createElement('div');
      const title = document.createElement('h3');
      title.className = 'shard-title';
      title.textContent = meta.label;
      const code = document.createElement('p');
      code.className = 'shard-id';
      code.textContent = shard.id;
      titleWrap.append(title, code);

      const badge = document.createElement('span');
      badge.className = `state-pill pill-${cssState}`;
      badge.textContent = shard.state;

      header.append(titleWrap, badge);

      const role = document.createElement('p');
      role.className = 'shard-role';
      role.textContent = meta.role;

      const voteRow = document.createElement('div');
      voteRow.className = 'shard-meta-row';
      const voteLabel = document.createElement('span');
      voteLabel.className = 'meta-label';
      voteLabel.textContent = 'Last Vote';
      const voteVal = document.createElement('span');
      voteVal.className = 'meta-value mono';
      voteVal.textContent = shard.lastVote ?? 'PENDING';
      voteRow.append(voteLabel, voteVal);

      const toggleLabel = document.createElement('div');
      toggleLabel.className = 'meta-label toggle-heading';
      toggleLabel.textContent = 'Vote Policy';

      const toggleGroup = document.createElement('div');
      toggleGroup.className = 'vote-toggle-group';
      toggleGroup.setAttribute('role', 'group');
      toggleGroup.setAttribute('aria-label', `${meta.label} vote policy`);

      const options = [
        { policy: 'READY', label: 'Ready' },
        { policy: 'ABORT', label: 'Abort' },
        { policy: 'TIMEOUT', label: 'Timeout' },
      ];

      for (const opt of options) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `vote-btn vote-${opt.policy.toLowerCase()}`;
        btn.textContent = opt.label;
        const active = shard.votePolicy === opt.policy;
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        if (active) btn.classList.add('is-selected');
        btn.addEventListener('click', () => {
          coord.setParticipantVote(shard.id, opt.policy);
          setNotice(`${meta.label} vote policy set to ${opt.label}.`, 'info');
          render();
        });
        toggleGroup.appendChild(btn);
      }

      card.append(header, role, voteRow, toggleLabel, toggleGroup);
      cards.push(card);
    }

    shardsGrid.replaceChildren(...cards);
  }

  function renderWal() {
    if (walCount) {
      walCount.textContent = `${coord.wal.length} ${coord.wal.length === 1 ? 'entry' : 'entries'}`;
    }

    if (coord.wal.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'wal-empty';
      empty.textContent = 'Write-Ahead Log is empty. Begin a transaction to append durable records.';
      walTimeline.replaceChildren(empty);
      return;
    }

    const items = [];
    for (const entry of [...coord.wal].reverse()) {
      const tone = walTypeToTone(entry.type);
      const li = document.createElement('li');
      li.className = `wal-entry wal-${tone}`;

      const head = document.createElement('div');
      head.className = 'wal-entry-head';

      const seq = document.createElement('span');
      seq.className = 'wal-seq mono';
      seq.textContent = `#${String(entry.seq).padStart(3, '0')}`;

      const typePill = document.createElement('span');
      typePill.className = `wal-type wal-type-${tone}`;
      typePill.textContent = entry.type;

      const tx = document.createElement('span');
      tx.className = 'wal-tx mono';
      tx.textContent = entry.txId ?? 'SYSTEM';

      const time = document.createElement('span');
      time.className = 'wal-time mono';
      time.textContent = entry.timestamp ? entry.timestamp.slice(11, 19) : '--:--:--';

      head.append(seq, typePill, tx, time);
      li.appendChild(head);

      const details = [];
      if (Array.isArray(entry.ops) && entry.ops.length > 0) {
        details.push(`ops: ${entry.ops.join(' | ')}`);
      }
      if (entry.votes && typeof entry.votes === 'object') {
        const formatted = Object.entries(entry.votes)
          .map(([id, vote]) => `${id}=${vote}`)
          .join(', ');
        if (formatted) details.push(`votes: ${formatted}`);
      }
      if (entry.decision) {
        details.push(`decision: ${entry.decision}`);
      }

      if (details.length > 0) {
        const detailEl = document.createElement('p');
        detailEl.className = 'wal-detail mono';
        detailEl.textContent = details.join(' · ');
        li.appendChild(detailEl);
      }

      items.push(li);
    }

    walTimeline.replaceChildren(...items);
  }

  function updateControls() {
    const canBegin = !coord.crashed;
    const canPrepare = !coord.crashed && Boolean(coord.txId) && coord.state === 'INIT';
    const canDecide =
      !coord.crashed &&
      Boolean(coord.txId) &&
      (coord.state === 'PREPARED' || coord.state === 'ABORT_PENDING');
    const canCrash = !coord.crashed;
    const canRecover = coord.crashed || coord.wal.length > 0;

    if (btnBegin) btnBegin.disabled = !canBegin;
    if (btnPrepare) btnPrepare.disabled = !canPrepare;
    if (btnDecide) btnDecide.disabled = !canDecide;
    if (btnCrash) btnCrash.disabled = !canCrash;
    if (btnRecover) btnRecover.disabled = !canRecover;
  }

  function render() {
    const cssState = stateToCssKey(coord.state);
    coordCard.className = `coordinator-card state-${cssState}${coord.crashed ? ' is-crashed' : ''}`;

    if (coordStateBadge) {
      coordStateBadge.className = `state-pill pill-${coord.crashed ? 'crashed' : cssState}`;
      coordStateBadge.textContent = coord.crashed ? `${coord.state} · CRASHED` : coord.state;
    }
    if (coordTxId) coordTxId.textContent = coord.txId ?? '—';
    if (coordDecision) coordDecision.textContent = coord.decision ?? 'PENDING';
    if (coordOpsCount) coordOpsCount.textContent = String(coord.ops.length);

    if (statusBanner) {
      statusBanner.className = `status-banner tone-${lastNotice.tone}`;
      statusBanner.textContent = lastNotice.message;
    }

    updatePhaseFlow();
    renderShards();
    renderWal();
    updateControls();
  }

  btnBegin?.addEventListener('click', () => {
    try {
      const candidateId = txInput?.value.trim() || `cine-tx-${txCounter++}`;
      if (txInput && !txInput.value.trim()) {
        txInput.value = candidateId;
      }
      const res = coord.beginTransaction(candidateId, opsInput?.value ?? '');
      setNotice(
        `Transaction ${res.txId} started with ${res.ops.length} operation(s). Run Phase 1 Prepare.`,
        'info'
      );
    } catch (err) {
      setNotice(err.message, 'error');
    }
    render();
  });

  btnPrepare?.addEventListener('click', () => {
    try {
      const res = coord.runPreparePhase();
      if (res.allReady) {
        setNotice(
          'Phase 1 complete: unanimous VOTE_COMMIT received. Safe to run Phase 2 Commit.',
          'success'
        );
      } else {
        setNotice(
          'Phase 1 failed: at least one shard voted ABORT or TIMED OUT. Phase 2 will execute atomic ABORT.',
          'error'
        );
      }
    } catch (err) {
      setNotice(err.message, 'error');
    }
    render();
  });

  btnDecide?.addEventListener('click', () => {
    try {
      const res = coord.runCommitOrAbort();
      setNotice(
        `Phase 2 finalized: ${res.decision} persisted to WAL; all participant shards are now ${res.state}.`,
        res.decision === 'COMMIT' ? 'success' : 'error'
      );
    } catch (err) {
      setNotice(err.message, 'error');
    }
    render();
  });

  btnCrash?.addEventListener('click', () => {
    const res = coord.simulateCrash();
    setNotice(
      `Coordinator crash simulated during ${res.state}. Operations are halted until WAL recovery runs.`,
      'crash'
    );
    render();
  });

  btnRecover?.addEventListener('click', () => {
    const res = coord.recoverFromWal();
    if (!res.txId) {
      setNotice('WAL is empty; coordinator recovered cleanly to INIT.', 'info');
    } else {
      setNotice(
        `WAL recovery complete for ${res.txId}: replayed ${res.replayedEntries} entries -> deterministic state ${res.recoveredState}.`,
        res.recoveredState === 'COMMITTED' ? 'success' : 'error'
      );
    }
    render();
  });

  btnReset?.addEventListener('click', () => {
    coord.reset();
    if (txInput) {
      txInput.value = `cine-tx-${txCounter++}`;
    }
    setNotice('Simulator reset to clean INIT state.', 'info');
    render();
  });

  document.getElementById('preset-commit')?.addEventListener('click', () => {
    for (const id of coord.participants.keys()) {
      coord.setParticipantVote(id, 'READY');
    }
    setNotice('Preset applied: all shards set to Ready (unanimous COMMIT path).', 'info');
    render();
  });

  document.getElementById('preset-abort')?.addEventListener('click', () => {
    coord.setParticipantVote('catalog-shard', 'READY');
    coord.setParticipantVote('billing-shard', 'ABORT');
    coord.setParticipantVote('playback-cdn', 'READY');
    setNotice('Preset applied: Billing Shard set to Abort (atomic ABORT path).', 'info');
    render();
  });

  document.getElementById('preset-timeout')?.addEventListener('click', () => {
    coord.setParticipantVote('catalog-shard', 'READY');
    coord.setParticipantVote('billing-shard', 'READY');
    coord.setParticipantVote('playback-cdn', 'TIMEOUT');
    setNotice('Preset applied: Playback CDN set to Timeout (timeout-safe ABORT path).', 'info');
    render();
  });

  render();
}

if (typeof document !== 'undefined') {
  mountCoordinatorUi();
}

const VALID_POLICIES = new Set(['READY', 'ABORT', 'TIMEOUT']);
const DEFAULT_PARTICIPANTS = ['grant-ledger', 'reforestation-registry', 'donor-escrow'];

function normalizeOps(ops) {
  if (Array.isArray(ops)) {
    return ops.map((op) => String(op).trim()).filter(Boolean);
  }
  if (typeof ops === 'string') {
    return ops.split(',').map((op) => op.trim()).filter(Boolean);
  }
  return ops === undefined || ops === null ? [] : [String(ops)];
}

export class NonprofitImpactTwoPhaseCoordinator {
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
      this.participants.set(id, { id, votePolicy: 'READY', state: 'INIT' });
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
      ...meta,
    };
    this.wal.push(entry);
    return entry;
  }

  setParticipantVote(id, policy) {
    const shard = this.participants.get(id);
    if (!shard) {
      throw new Error(`Unknown participant: ${id}`);
    }
    const normalized = String(policy).trim().toUpperCase();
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
    }
    this._appendWal(this.txId, 'BEGIN', { ops: [...this.ops] });
    return { txId: this.txId, state: this.state, ops: [...this.ops] };
  }

  runPreparePhase() {
    if (!this.txId) {
      throw new Error('No active transaction');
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
    this.lastVotes = { ...votes };
    this._appendWal(this.txId, allReady ? 'PREPARE_OK' : 'PREPARE_FAIL', {
      votes: { ...votes },
    });

    return { allReady, state: this.state, votes: { ...votes } };
  }

  runCommitOrAbort() {
    if (!this.txId) {
      throw new Error('No active transaction');
    }
    if (this.crashed) {
      throw new Error('Coordinator crashed; run recoverFromWal() first');
    }
    if (this.state !== 'PREPARED' && this.state !== 'ABORT_PENDING') {
      throw new Error(`Cannot run commit/abort phase from state ${this.state}`);
    }

    const voteValues = Object.values(this.lastVotes);
    const unanimousCommit =
      this.state === 'PREPARED' &&
      voteValues.length === this.participants.size &&
      voteValues.every((vote) => vote === 'VOTE_COMMIT');

    const decision = unanimousCommit ? 'COMMIT' : 'ABORT';
    const finalState = unanimousCommit ? 'COMMITTED' : 'ABORTED';

    // WAL-first durability invariant: persist the decision before applying it to shards.
    this._appendWal(this.txId, decision, { votes: { ...this.lastVotes } });
    for (const shard of this.participants.values()) {
      shard.state = finalState;
    }
    this.state = finalState;
    this.decision = decision;
    this._appendWal(this.txId, `${decision}_END`);

    return { decision, state: this.state };
  }

  simulateCrash() {
    if (this.crashed) {
      return { crashed: true, txId: this.txId, state: this.state };
    }
    this.crashed = true;
    this._appendWal(this.txId, 'CRASH', { lastState: this.state });
    return { crashed: true, txId: this.txId, state: this.state };
  }

  recoverFromWal() {
    this.crashed = false;
    const latestEntry = [...this.wal].reverse().find((entry) => entry.txId);
    if (!latestEntry) {
      this.txId = null;
      this.ops = [];
      this.state = 'INIT';
      this.decision = null;
      this.lastVotes = {};
      for (const shard of this.participants.values()) {
        shard.state = 'INIT';
      }
      return { recoveredState: 'INIT', txId: null, decision: null, replayedEntries: 0 };
    }

    const txId = latestEntry.txId;
    const allTxEntries = this.wal.filter((entry) => entry.txId === txId);
    let lastBeginIdx = -1;
    for (let i = allTxEntries.length - 1; i >= 0; i--) {
      if (allTxEntries[i].type === 'BEGIN') {
        lastBeginIdx = i;
        break;
      }
    }
    const epochEntries = lastBeginIdx >= 0 ? allTxEntries.slice(lastBeginIdx) : allTxEntries;
    const protocolEntries = epochEntries.filter((entry) => !entry.type.startsWith('RECOVERED_'));

    const beginEntry = protocolEntries.find((entry) => entry.type === 'BEGIN');
    const prepareEntry = [...protocolEntries]
      .reverse()
      .find((entry) => entry.type === 'PREPARE_OK' || entry.type === 'PREPARE_FAIL');
    const hasCommit = protocolEntries.some((entry) => entry.type === 'COMMIT');
    const hasAbort = protocolEntries.some((entry) => entry.type === 'ABORT');

    // Presumed-abort recovery: commit only if a COMMIT record exists without an ABORT record.
    const finalState = hasCommit && !hasAbort ? 'COMMITTED' : 'ABORTED';
    const decision = finalState === 'COMMITTED' ? 'COMMIT' : 'ABORT';

    this.txId = txId;
    this.ops = beginEntry && Array.isArray(beginEntry.ops) ? [...beginEntry.ops] : [];
    this.lastVotes = prepareEntry?.votes ? { ...prepareEntry.votes } : {};
    this.state = finalState;
    this.decision = decision;

    for (const shard of this.participants.values()) {
      shard.state = finalState;
    }

    this._appendWal(txId, `RECOVERED_${finalState}`, { replayedEntries: protocolEntries.length });

    return {
      recoveredState: finalState,
      txId,
      decision,
      replayedEntries: protocolEntries.length,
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
      shard.state = 'INIT';
      shard.votePolicy = 'READY';
    }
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
      wal: this.wal.map((entry) => ({
        ...entry,
        ...(entry.ops ? { ops: [...entry.ops] } : {}),
        ...(entry.votes ? { votes: { ...entry.votes } } : {}),
      })),
    };
  }
}

function stateToCssClass(state, crashed = false) {
  if (crashed) return 'state-crashed';
  if (state === 'COMMITTED') return 'state-committed';
  if (state === 'ABORTED' || state === 'ABORT_PENDING') return 'state-aborted';
  if (state === 'TIMEOUT') return 'state-timeout';
  if (state === 'PREPARED' || state === 'PREPARING') return 'state-prepared';
  return 'state-init';
}

function walCategoryClass(type) {
  if (type === 'COMMIT' || type === 'COMMIT_END') return 'type-commit';
  if (type === 'ABORT' || type === 'ABORT_END' || type === 'PREPARE_FAIL') return 'type-abort';
  if (type === 'CRASH') return 'type-crash';
  if (type === 'PREPARE_OK') return 'type-prepare';
  if (type.startsWith('RECOVERED_')) return 'type-recovered';
  return 'type-begin';
}

function formatWalDetail(entry) {
  if (entry.ops && entry.ops.length > 0) {
    return `ops: ${entry.ops.join(', ')}`;
  }
  if (entry.votes && Object.keys(entry.votes).length > 0) {
    return Object.entries(entry.votes)
      .map(([id, vote]) => `${id}=${vote}`)
      .join(' · ');
  }
  if (entry.lastState) {
    return `halted at ${entry.lastState}`;
  }
  if (typeof entry.replayedEntries === 'number') {
    return `replayed ${entry.replayedEntries} log record(s)`;
  }
  return '';
}

function mountSimulator() {
  const txInput = document.getElementById('tx-id');
  const opsInput = document.getElementById('tx-ops');
  const btnBegin = document.getElementById('btn-begin');
  const btnPrepare = document.getElementById('btn-prepare');
  const btnDecide = document.getElementById('btn-decide');
  const btnCrash = document.getElementById('btn-crash');
  const btnRecover = document.getElementById('btn-recover');
  const btnReset = document.getElementById('btn-reset');
  const feedbackEl = document.getElementById('action-feedback');
  const coordCardEl = document.getElementById('coord-card');
  const coordStateEl = document.getElementById('coord-state');
  const coordTxEl = document.getElementById('coord-tx');
  const coordDecisionEl = document.getElementById('coord-decision');
  const coordOpsEl = document.getElementById('coord-ops');
  const shardsGridEl = document.getElementById('shards-grid');
  const walCountEl = document.getElementById('wal-count');
  const walListEl = document.getElementById('wal-list');
  const stepInitEl = document.getElementById('step-init');
  const stepPrepareEl = document.getElementById('step-prepare');
  const stepDecideEl = document.getElementById('step-decide');
  const stepTerminalEl = document.getElementById('step-terminal');
  const terminalLabelEl = document.getElementById('terminal-label');
  const terminalDetailEl = document.getElementById('terminal-detail');
  const arrow1El = document.getElementById('arrow-1');
  const arrow2El = document.getElementById('arrow-2');
  const arrow3El = document.getElementById('arrow-3');
  const arrowRecoverEl = document.getElementById('arrow-recover');
  const recoveryStripEl = document.getElementById('recovery-strip');
  const recoveryMessageEl = document.getElementById('recovery-message');

  if (!shardsGridEl || !walListEl || !coordStateEl || !coordCardEl) {
    return;
  }

  const coordinator = new NonprofitImpactTwoPhaseCoordinator(DEFAULT_PARTICIPANTS);

  function setFeedback(message, tone = 'neutral') {
    if (!feedbackEl) return;
    feedbackEl.textContent = message;
    feedbackEl.className = 'feedback-text';
    if (tone === 'error') feedbackEl.classList.add('is-error');
    if (tone === 'ok') feedbackEl.classList.add('is-ok');
  }

  function updatePhaseFlow(snapshot) {
    const nodes = [stepInitEl, stepPrepareEl, stepDecideEl, stepTerminalEl];
    const arrows = [arrow1El, arrow2El, arrow3El];
    nodes.forEach((node) => {
      if (node) node.className = 'phase-node';
    });
    arrows.forEach((arrow) => {
      if (arrow) arrow.className = 'phase-arrow';
    });
    if (arrowRecoverEl) arrowRecoverEl.className = 'phase-arrow recovery-arrow';
    if (recoveryStripEl) recoveryStripEl.className = 'recovery-strip';

    const hasTx = Boolean(snapshot.txId);
    const hasRecovered = snapshot.wal.some(
      (entry) => entry.txId === snapshot.txId && entry.type.startsWith('RECOVERED_')
    );

    if (hasTx) {
      stepInitEl?.classList.add(snapshot.state === 'INIT' ? 'is-active' : 'is-done');
    }

    if (snapshot.state === 'PREPARED') {
      arrow1El?.classList.add('is-active');
      stepPrepareEl?.classList.add('is-warn');
      arrow2El?.classList.add('is-warn');
      stepDecideEl?.classList.add('is-active');
    } else if (snapshot.state === 'ABORT_PENDING') {
      arrow1El?.classList.add('is-error');
      stepPrepareEl?.classList.add('is-error');
      arrow2El?.classList.add('is-error');
      stepDecideEl?.classList.add('is-error');
    } else if (snapshot.state === 'COMMITTED') {
      arrow1El?.classList.add('is-active');
      stepPrepareEl?.classList.add('is-done');
      arrow2El?.classList.add('is-active');
      stepDecideEl?.classList.add('is-done');
      arrow3El?.classList.add('is-active');
      stepTerminalEl?.classList.add('is-done');
    } else if (snapshot.state === 'ABORTED') {
      arrow1El?.classList.add('is-error');
      stepPrepareEl?.classList.add('is-error');
      arrow2El?.classList.add('is-error');
      stepDecideEl?.classList.add('is-error');
      arrow3El?.classList.add('is-error');
      stepTerminalEl?.classList.add('is-error');
    }

    if (terminalLabelEl && terminalDetailEl) {
      if (snapshot.state === 'COMMITTED') {
        terminalLabelEl.textContent = 'COMMITTED';
        terminalDetailEl.textContent = 'All shards atomically committed';
      } else if (snapshot.state === 'ABORTED') {
        terminalLabelEl.textContent = 'ABORTED';
        terminalDetailEl.textContent = 'All shards rolled back safely';
      } else {
        terminalLabelEl.textContent = 'Pending Outcome';
        terminalDetailEl.textContent = 'Atomic shard finality';
      }
    }

    if (recoveryStripEl && recoveryMessageEl) {
      if (snapshot.crashed) {
        recoveryStripEl.classList.add('is-crashed');
        arrowRecoverEl?.classList.add('is-error');
        recoveryMessageEl.textContent =
          'Coordinator crashed. Click "Recover from WAL" to replay the log deterministically.';
      } else if (hasRecovered) {
        recoveryStripEl.classList.add('is-recovered');
        arrowRecoverEl?.classList.add('is-active');
        recoveryMessageEl.textContent = `Recovered ${snapshot.txId} to ${snapshot.state} via WAL replay.`;
      } else {
        recoveryMessageEl.textContent =
          'WAL Recovery Idle — Presumed-abort replays COMMIT if logged, otherwise ABORT.';
      }
    }
  }

  function render() {
    const snapshot = coordinator.getSnapshot();
    const coordCss = stateToCssClass(snapshot.state, snapshot.crashed);

    coordCardEl.className = `state-card coordinator-card ${coordCss}`;
    coordStateEl.className = `state-badge ${coordCss}`;
    coordStateEl.textContent = snapshot.crashed ? `${snapshot.state} (CRASHED)` : snapshot.state;

    if (coordTxEl) coordTxEl.textContent = snapshot.txId ?? '—';
    if (coordDecisionEl) coordDecisionEl.textContent = snapshot.decision ?? '—';
    if (coordOpsEl) {
      coordOpsEl.textContent = snapshot.ops.length
        ? snapshot.ops.join(', ')
        : 'No transaction started';
    }

    if (btnBegin) btnBegin.disabled = snapshot.crashed;
    if (btnPrepare) btnPrepare.disabled = snapshot.crashed || !snapshot.txId || snapshot.state !== 'INIT';
    if (btnDecide) {
      btnDecide.disabled =
        snapshot.crashed ||
        (snapshot.state !== 'PREPARED' && snapshot.state !== 'ABORT_PENDING');
    }
    if (btnCrash) btnCrash.disabled = snapshot.crashed;
    if (btnRecover) btnRecover.disabled = !snapshot.crashed && snapshot.wal.length === 0;

    const shardCards = snapshot.participants.map((shard) => {
      const cssClass = stateToCssClass(shard.state);
      const card = document.createElement('article');
      card.className = `state-card ${cssClass}`;

      const top = document.createElement('div');
      top.className = 'card-top';

      const headingWrap = document.createElement('div');
      const eyebrow = document.createElement('p');
      eyebrow.className = 'card-eyebrow';
      eyebrow.textContent = 'Participant Shard';
      const title = document.createElement('h3');
      title.textContent = shard.id;
      headingWrap.append(eyebrow, title);

      const badge = document.createElement('span');
      badge.className = `state-badge ${cssClass}`;
      badge.textContent = shard.state;
      top.append(headingWrap, badge);

      const meta = document.createElement('div');
      meta.className = 'shard-vote-meta';
      const policyLabel = document.createElement('span');
      policyLabel.textContent = `Vote Policy: ${shard.votePolicy}`;
      const lastVote = document.createElement('span');
      lastVote.className = 'mono';
      lastVote.textContent = snapshot.lastVotes[shard.id] ?? '—';
      meta.append(policyLabel, lastVote);

      const toggleGroup = document.createElement('div');
      toggleGroup.className = 'vote-toggle-group';
      toggleGroup.setAttribute('role', 'group');
      toggleGroup.setAttribute('aria-label', `${shard.id} vote policy`);

      for (const policy of ['READY', 'ABORT', 'TIMEOUT']) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `vote-btn${shard.votePolicy === policy ? ' is-selected' : ''}`;
        btn.dataset.policy = policy;
        btn.textContent = policy === 'READY' ? 'Ready' : policy === 'ABORT' ? 'Abort' : 'Timeout';
        btn.setAttribute('aria-pressed', String(shard.votePolicy === policy));
        btn.disabled = snapshot.crashed;
        btn.addEventListener('click', () => {
          coordinator.setParticipantVote(shard.id, policy);
          const suffix =
            snapshot.state === 'PREPARED' || snapshot.state === 'ABORT_PENDING'
              ? ' (applies on next Prepare phase)'
              : '';
          setFeedback(`Set ${shard.id} vote policy to ${policy}.${suffix}`);
          render();
        });
        toggleGroup.appendChild(btn);
      }

      card.append(top, meta, toggleGroup);
      return card;
    });
    shardsGridEl.replaceChildren(...shardCards);

    if (walCountEl) {
      walCountEl.textContent = `${snapshot.wal.length} ${snapshot.wal.length === 1 ? 'entry' : 'entries'}`;
    }

    if (snapshot.wal.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'wal-empty';
      empty.textContent = 'No WAL records yet. Begin a transaction to start logging.';
      walListEl.replaceChildren(empty);
    } else {
      const items = snapshot.wal.map((entry) => {
        const li = document.createElement('li');
        li.className = `wal-entry ${walCategoryClass(entry.type)}`;

        const seq = document.createElement('span');
        seq.className = 'wal-seq';
        seq.textContent = `#${entry.seq}`;

        const tx = document.createElement('span');
        tx.className = 'wal-tx';
        tx.textContent = `[${entry.txId ?? 'system'}]`;

        const type = document.createElement('span');
        type.className = 'wal-type';
        type.textContent = entry.type;

        li.append(seq, tx, type);

        const detailText = formatWalDetail(entry);
        if (detailText) {
          const detail = document.createElement('span');
          detail.className = 'wal-detail';
          detail.textContent = detailText;
          li.appendChild(detail);
        }
        return li;
      });
      walListEl.replaceChildren(...items);
    }

    updatePhaseFlow(snapshot);
  }

  btnBegin?.addEventListener('click', () => {
    try {
      const txId = txInput?.value.trim() || `impact-tx-${Date.now()}`;
      const ops = opsInput?.value ?? '';
      const result = coordinator.beginTransaction(txId, ops);
      setFeedback(`Started ${result.txId} (${result.ops.length} op(s)) and wrote BEGIN to WAL.`, 'ok');
    } catch (err) {
      setFeedback(err.message, 'error');
    }
    render();
  });

  btnPrepare?.addEventListener('click', () => {
    try {
      const result = coordinator.runPreparePhase();
      setFeedback(
        result.allReady
          ? 'All shards voted VOTE_COMMIT. Ready for Phase 2 COMMIT.'
          : 'At least one shard aborted or timed out. Ready for Phase 2 ABORT.',
        result.allReady ? 'ok' : 'error'
      );
    } catch (err) {
      setFeedback(err.message, 'error');
    }
    render();
  });

  btnDecide?.addEventListener('click', () => {
    try {
      const result = coordinator.runCommitOrAbort();
      setFeedback(
        `Coordinator finalized ${result.decision}; all participant shards moved to ${result.state}.`,
        result.decision === 'COMMIT' ? 'ok' : 'error'
      );
    } catch (err) {
      setFeedback(err.message, 'error');
    }
    render();
  });

  btnCrash?.addEventListener('click', () => {
    const result = coordinator.simulateCrash();
    setFeedback(`Simulated coordinator crash at state ${result.state}. WAL preserved.`, 'error');
    render();
  });

  btnRecover?.addEventListener('click', () => {
    const result = coordinator.recoverFromWal();
    setFeedback(
      result.txId
        ? `WAL recovery complete for ${result.txId}: ${result.recoveredState} (${result.replayedEntries} entry replay).`
        : 'WAL recovery complete: no transactions found; coordinator reset to INIT.',
      result.recoveredState === 'COMMITTED' ? 'ok' : 'neutral'
    );
    render();
  });

  btnReset?.addEventListener('click', () => {
    coordinator.reset();
    setFeedback('Simulator reset to clean INIT state.');
    render();
  });

  render();
}

if (typeof document !== 'undefined') {
  mountSimulator();
}

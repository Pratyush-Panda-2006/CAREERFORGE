const VALID_VOTE_POLICIES = new Set(['READY', 'ABORT', 'TIMEOUT']);

const DEFAULT_PARTICIPANTS = ['gallery-west', 'artifact-vault', 'catalog-index'];

export class VirtualMuseum3dTwoPhaseCoordinator {
  constructor(participants = DEFAULT_PARTICIPANTS) {
    if (!Array.isArray(participants) || participants.length === 0) {
      throw new RangeError('At least one participant shard is required');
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
    const normalizedTxId = typeof txId === 'string' ? txId.trim() : String(txId ?? '').trim();
    if (!normalizedTxId) {
      throw new Error('Transaction ID is required');
    }

    const normalizedOps = Array.isArray(ops)
      ? ops.map((op) => (typeof op === 'string' ? op.trim() : op)).filter((op) => op !== '')
      : ops === null || ops === undefined || ops === ''
        ? []
        : [typeof ops === 'string' ? ops.trim() : ops];

    this.txId = normalizedTxId;
    this.ops = [...normalizedOps];
    this.state = 'INIT';
    this.crashed = false;
    this.lastVotes = {};

    for (const shard of this.participants.values()) {
      shard.state = 'INIT';
      shard.lastVote = null;
    }

    this._appendWal('BEGIN', { ops: [...this.ops] });
    return { txId: this.txId, state: this.state, ops: [...this.ops] };
  }

  runPreparePhase() {
    if (!this.txId) {
      throw new Error('No active transaction');
    }
    if (this.crashed) {
      throw new Error('Coordinator crashed');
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
    this._appendWal(allReady ? 'PREPARE_OK' : 'PREPARE_FAIL', { votes: { ...votes } });
    return { allReady, state: this.state, votes };
  }

  runCommitOrAbort() {
    if (!this.txId) {
      throw new Error('No active transaction');
    }
    if (this.crashed) {
      throw new Error('Coordinator crashed');
    }
    if (this.state !== 'PREPARED' && this.state !== 'ABORT_PENDING') {
      throw new Error(`Cannot finalize transaction from state ${this.state}`);
    }

    const shouldCommit = this.state === 'PREPARED';
    const decision = shouldCommit ? 'COMMIT' : 'ABORT';

    // Write-ahead invariant: persist decision to WAL before mutating participant states.
    this._appendWal(decision);

    const terminalState = shouldCommit ? 'COMMITTED' : 'ABORTED';
    for (const shard of this.participants.values()) {
      shard.state = terminalState;
    }
    this.state = terminalState;
    this._appendWal(`${decision}_END`);

    return { decision, state: this.state };
  }

  simulateCrash() {
    this.crashed = true;
    this._appendWal('CRASH');
    return { crashed: true, txId: this.txId, state: this.state };
  }

  recoverFromWal() {
    this.crashed = false;

    const latestTxEntry = [...this.wal].reverse().find((entry) => Boolean(entry.txId));
    if (!latestTxEntry) {
      this.txId = null;
      this.ops = [];
      this.state = 'INIT';
      this.lastVotes = {};
      for (const shard of this.participants.values()) {
        shard.state = 'INIT';
        shard.lastVote = null;
      }
      return { recoveredState: 'INIT', txId: null, walEntries: 0 };
    }

    const txId = latestTxEntry.txId;
    let latestBeginIdx = -1;
    for (let i = this.wal.length - 1; i >= 0; i--) {
      if (this.wal[i].txId === txId && this.wal[i].type === 'BEGIN') {
        latestBeginIdx = i;
        break;
      }
    }

    const scopedEntries = this.wal
      .slice(latestBeginIdx >= 0 ? latestBeginIdx : 0)
      .filter((entry) => entry.txId === txId);

    const hasCommit = scopedEntries.some((entry) => entry.type === 'COMMIT');
    const hasAbort = scopedEntries.some((entry) => entry.type === 'ABORT');

    // Presumed-abort 2PC recovery: commit only if a durable COMMIT record exists without ABORT.
    const finalState = hasCommit && !hasAbort ? 'COMMITTED' : 'ABORTED';

    this.txId = txId;
    this.state = finalState;
    for (const shard of this.participants.values()) {
      shard.state = finalState;
    }

    this._appendWal(`RECOVERED_${finalState}`);
    return { recoveredState: finalState, txId, walEntries: scopedEntries.length };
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
      shard.votePolicy = 'READY';
      shard.lastVote = null;
    }
  }

  _appendWal(type, meta = {}) {
    const entry = {
      seq: this.wal.length + 1,
      txId: this.txId,
      type,
      ...meta,
    };
    this.wal.push(entry);
    return entry;
  }
}

function stateCssClass(state) {
  const lower = String(state ?? 'INIT').toLowerCase();
  if (lower.includes('commit')) return 'state-committed';
  if (lower.includes('abort')) return 'state-aborted';
  if (lower.includes('timeout')) return 'state-timeout';
  if (lower.includes('prepar')) return 'state-prepared';
  return 'state-init';
}

function walCssClass(type) {
  if (type === 'BEGIN') return 'wal-begin';
  if (type === 'PREPARE_OK') return 'wal-prepare-ok';
  if (type === 'PREPARE_FAIL') return 'wal-prepare-fail';
  if (type === 'COMMIT' || type === 'COMMIT_END') return 'wal-commit';
  if (type === 'ABORT' || type === 'ABORT_END') return 'wal-abort';
  if (type === 'CRASH') return 'wal-crash';
  if (type.startsWith('RECOVERED_')) return 'wal-recover';
  return '';
}

function formatWalDetail(entry) {
  if (Array.isArray(entry.ops)) {
    return entry.ops.length ? `ops: ${entry.ops.join(', ')}` : 'ops: (none)';
  }
  if (entry.votes && typeof entry.votes === 'object') {
    return Object.entries(entry.votes)
      .map(([shard, vote]) => `${shard}=${vote}`)
      .join(' · ');
  }
  if (entry.type === 'CRASH') return 'coordinator halted unexpectedly';
  if (entry.type === 'RECOVERED_COMMITTED') return 'COMMIT record found — replayed commit';
  if (entry.type === 'RECOVERED_ABORTED') return 'no durable COMMIT record — presumed abort';
  return '';
}

function describeCoordinatorState(coord) {
  if (coord.crashed) {
    return 'Coordinator crashed. Click Recover from WAL to replay the Write-Ahead Log.';
  }
  switch (coord.state) {
    case 'INIT':
      return coord.txId
        ? `Transaction ${coord.txId} logged BEGIN with ${coord.ops.length} op(s). Ready for Phase 1 Prepare.`
        : 'Waiting for Begin Tx to write the initial BEGIN record to the WAL.';
    case 'PREPARED':
      return 'All museum shards voted VOTE_COMMIT. Ready to persist GLOBAL COMMIT.';
    case 'ABORT_PENDING':
      return 'At least one shard aborted or timed out. Ready to persist GLOBAL ABORT.';
    case 'COMMITTED':
      return 'Transaction committed atomically across all museum participant shards.';
    case 'ABORTED':
      return 'Transaction aborted atomically across all museum participant shards.';
    default:
      return `Coordinator state: ${coord.state}`;
  }
}

if (typeof document !== 'undefined') {
  const txInput = document.getElementById('tx-id');
  const opsInput = document.getElementById('tx-ops');
  const btnBegin = document.getElementById('btn-begin');
  const btnPrepare = document.getElementById('btn-prepare');
  const btnDecide = document.getElementById('btn-decide');
  const btnCrash = document.getElementById('btn-crash');
  const btnRecover = document.getElementById('btn-recover');
  const btnReset = document.getElementById('btn-reset');
  const statusBanner = document.getElementById('status-banner');
  const coordCard = document.getElementById('coord-card');
  const coordTxEl = document.getElementById('coord-tx');
  const coordStateEl = document.getElementById('coord-state');
  const coordDetailEl = document.getElementById('coord-detail');
  const shardsEl = document.getElementById('shards');
  const walEl = document.getElementById('wal-list');
  const walCountEl = document.getElementById('wal-count');
  const phaseFlowEl = document.getElementById('phase-flow');
  const arrowPrepare = document.getElementById('arrow-prepare');
  const arrowCommit = document.getElementById('arrow-commit');
  const arrowAbort = document.getElementById('arrow-abort');
  const linkArrowLabel = document.getElementById('link-arrow-label');

  if (txInput && opsInput && coordCard && coordStateEl && shardsEl && walEl) {
    const coord = new VirtualMuseum3dTwoPhaseCoordinator(DEFAULT_PARTICIPANTS);
    const POLICIES = [
      { value: 'READY', label: 'Ready' },
      { value: 'ABORT', label: 'Abort' },
      { value: 'TIMEOUT', label: 'Timeout' },
    ];

    const setStatus = (message, tone = '') => {
      if (!statusBanner) return;
      statusBanner.textContent = message;
      statusBanner.className = tone ? `status-banner ${tone}` : 'status-banner';
    };

    const renderPhaseFlow = () => {
      if (!phaseFlowEl) return;
      const activePhase = coord.state === 'ABORT_PENDING' ? 'PREPARED' : coord.state;
      for (const node of phaseFlowEl.querySelectorAll('.phase-node')) {
        node.classList.toggle('is-current', node.dataset.phase === activePhase);
      }
      arrowPrepare?.classList.toggle(
        'is-active',
        ['PREPARED', 'ABORT_PENDING', 'COMMITTED', 'ABORTED'].includes(coord.state),
      );
      arrowCommit?.classList.toggle('is-active', coord.state === 'COMMITTED');
      arrowAbort?.classList.toggle(
        'is-active',
        coord.state === 'ABORT_PENDING' || coord.state === 'ABORTED',
      );
      if (linkArrowLabel) {
        if (coord.crashed) {
          linkArrowLabel.textContent = '✕ COORDINATOR OFFLINE';
          linkArrowLabel.classList.remove('is-active');
        } else if (coord.state === 'PREPARED' || coord.state === 'ABORT_PENDING') {
          linkArrowLabel.textContent = '↑ VOTES RECEIVED · READY FOR PHASE 2';
          linkArrowLabel.classList.add('is-active');
        } else if (coord.state === 'COMMITTED') {
          linkArrowLabel.textContent = '↓ GLOBAL_COMMIT BROADCAST';
          linkArrowLabel.classList.add('is-active');
        } else if (coord.state === 'ABORTED') {
          linkArrowLabel.textContent = '↓ GLOBAL_ABORT BROADCAST';
          linkArrowLabel.classList.add('is-active');
        } else {
          linkArrowLabel.textContent = '↓ PREPARE / DECISION ↑ VOTE';
          linkArrowLabel.classList.remove('is-active');
        }
      }
    };

    const render = () => {
      const cls = stateCssClass(coord.state);
      coordCard.className = `state-card coordinator-card ${cls}${coord.crashed ? ' is-crashed' : ''}`;
      if (coordTxEl) {
        coordTxEl.textContent = coord.txId || 'No Active Transaction';
      }
      coordStateEl.textContent = coord.crashed ? `${coord.state} · CRASHED` : coord.state;
      coordStateEl.className = `state-badge ${cls}`;
      if (coordDetailEl) {
        coordDetailEl.textContent = describeCoordinatorState(coord);
      }

      if (btnPrepare) {
        btnPrepare.disabled = !coord.txId || coord.crashed || coord.state !== 'INIT';
      }
      if (btnDecide) {
        btnDecide.disabled =
          !coord.txId ||
          coord.crashed ||
          (coord.state !== 'PREPARED' && coord.state !== 'ABORT_PENDING');
      }
      if (btnCrash) {
        btnCrash.disabled = coord.crashed;
      }
      if (btnRecover) {
        btnRecover.disabled = coord.wal.length === 0 && !coord.crashed;
      }

      renderPhaseFlow();

      const shardCards = [];
      for (const shard of coord.participants.values()) {
        const shardCls = stateCssClass(shard.state);
        const card = document.createElement('article');
        card.className = `state-card ${shardCls}`;

        const top = document.createElement('div');
        top.className = 'state-card-top';

        const headingWrap = document.createElement('div');
        const role = document.createElement('span');
        role.className = 'card-role';
        role.textContent = 'Participant Shard';
        const title = document.createElement('h3');
        title.textContent = shard.id;
        headingWrap.append(role, title);

        const badge = document.createElement('span');
        badge.className = `state-badge ${shardCls}`;
        badge.textContent = shard.state;
        top.append(headingWrap, badge);

        const voteLabel = document.createElement('span');
        voteLabel.className = 'vote-toggle-label';
        voteLabel.textContent = 'Vote policy';

        const toggleGroup = document.createElement('div');
        toggleGroup.className = 'vote-toggles';
        toggleGroup.setAttribute('role', 'group');
        toggleGroup.setAttribute('aria-label', `${shard.id} vote policy`);

        for (const policy of POLICIES) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.dataset.policy = policy.value;
          btn.textContent = policy.label;
          const isSelected = shard.votePolicy === policy.value;
          btn.className = `vote-btn${isSelected ? ' is-selected' : ''}`;
          btn.setAttribute('aria-pressed', String(isSelected));
          btn.addEventListener('click', () => {
            coord.setParticipantVote(shard.id, policy.value);
            setStatus(`Set ${shard.id} vote policy to ${policy.label}.`, 'is-warn');
            render();
          });
          toggleGroup.appendChild(btn);
        }

        const lastVote = document.createElement('p');
        lastVote.className = 'last-vote';
        lastVote.textContent = shard.lastVote ? `last vote: ${shard.lastVote}` : 'last vote: —';

        card.append(top, voteLabel, toggleGroup, lastVote);
        shardCards.push(card);
      }
      shardsEl.replaceChildren(...shardCards);

      if (walCountEl) {
        walCountEl.textContent = `${coord.wal.length} ${coord.wal.length === 1 ? 'entry' : 'entries'}`;
      }

      if (coord.wal.length === 0) {
        const empty = document.createElement('li');
        empty.className = 'wal-empty';
        empty.textContent = 'WAL is empty. Begin a transaction to append records.';
        walEl.replaceChildren(empty);
      } else {
        const items = coord.wal.map((entry) => {
          const li = document.createElement('li');
          li.className = `wal-entry ${walCssClass(entry.type)}`;

          const seq = document.createElement('span');
          seq.className = 'wal-seq';
          seq.textContent = `#${entry.seq}`;

          const body = document.createElement('div');
          body.className = 'wal-body';

          const meta = document.createElement('div');
          meta.className = 'wal-meta';

          const type = document.createElement('span');
          type.className = 'wal-type';
          type.textContent = entry.type;

          const tx = document.createElement('span');
          tx.className = 'wal-tx';
          tx.textContent = entry.txId ?? 'global';

          meta.append(type, tx);
          body.appendChild(meta);

          const detailText = formatWalDetail(entry);
          if (detailText) {
            const detail = document.createElement('span');
            detail.className = 'wal-detail';
            detail.textContent = detailText;
            body.appendChild(detail);
          }

          li.append(seq, body);
          return li;
        });
        walEl.replaceChildren(...items);
      }
    };

    const runAction = (action) => {
      try {
        action();
      } catch (err) {
        setStatus(err instanceof Error ? err.message : String(err), 'is-error');
      }
      render();
    };

    btnBegin?.addEventListener('click', () => {
      runAction(() => {
        const txId = txInput.value.trim() || 'tx-exhibit-101';
        const ops = opsInput.value.split(',');
        const res = coord.beginTransaction(txId, ops);
        setStatus(
          `Started ${res.txId} with ${res.ops.length} operation(s). Ready for Phase 1 Prepare.`,
          'is-ok',
        );
      });
    });

    btnPrepare?.addEventListener('click', () => {
      runAction(() => {
        const res = coord.runPreparePhase();
        if (res.allReady) {
          setStatus(
            'Phase 1 passed: all participant shards voted VOTE_COMMIT. Proceed to Commit / Abort.',
            'is-ok',
          );
        } else {
          setStatus(
            'Phase 1 failed: abort or timeout detected. Proceed to finalize atomic ABORT.',
            'is-warn',
          );
        }
      });
    });

    btnDecide?.addEventListener('click', () => {
      runAction(() => {
        const res = coord.runCommitOrAbort();
        setStatus(
          `Phase 2 complete: coordinator decided ${res.decision}; all shards are ${res.state}.`,
          res.decision === 'COMMIT' ? 'is-ok' : 'is-error',
        );
      });
    });

    btnCrash?.addEventListener('click', () => {
      runAction(() => {
        coord.simulateCrash();
        setStatus(
          'Coordinator crash simulated and logged to WAL. Click Recover from WAL to restore consistency.',
          'is-error',
        );
      });
    });

    btnRecover?.addEventListener('click', () => {
      runAction(() => {
        const res = coord.recoverFromWal();
        if (!res.txId) {
          setStatus('WAL contains no transaction entries. Coordinator remains in INIT.', '');
          return;
        }
        setStatus(
          `Recovered ${res.txId} to ${res.recoveredState} from ${res.walEntries} WAL record(s).`,
          res.recoveredState === 'COMMITTED' ? 'is-ok' : 'is-warn',
        );
      });
    });

    btnReset?.addEventListener('click', () => {
      coord.reset();
      setStatus(
        'Simulator reset. Configure shard vote policies and click Begin Tx to start.',
        '',
      );
      render();
    });

    render();
  }
}

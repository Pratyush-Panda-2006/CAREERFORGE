const VALID_VOTE_POLICIES = new Set(['READY', 'ABORT', 'TIMEOUT']);

export const DEFAULT_PARTICIPANTS = [
  'audio-chunk-store',
  'episode-catalog',
  'hls-manifest-edge',
];

const SHARD_DESCRIPTIONS = {
  'audio-chunk-store': 'Object storage holding AAC / Opus audio segments',
  'episode-catalog': 'Metadata & RSS feed index for published episodes',
  'hls-manifest-edge': 'CDN edge playlists (.m3u8) & chapter cues',
};

export class PodcastAudioStreamTwoPhaseCoordinator {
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

    // Write-ahead invariant: persist decision before mutating participant states.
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

  simulateMidCommitCrash() {
    if (!this.txId) {
      throw new Error('No active transaction');
    }
    if (this.crashed) {
      throw new Error('Coordinator crashed');
    }
    if (this.state !== 'PREPARED') {
      throw new Error(`Cannot simulate mid-commit crash from state ${this.state}`);
    }

    // Persist durable COMMIT record, then halt before notifying shards or writing COMMIT_END.
    this._appendWal('COMMIT');
    this.crashed = true;
    this._appendWal('CRASH', { reason: 'halted after WAL COMMIT before COMMIT_END' });
    return { crashed: true, txId: this.txId, state: this.state };
  }

  _inspectLatestWalSegment() {
    const latestTxEntry = [...this.wal].reverse().find((entry) => Boolean(entry.txId));
    if (!latestTxEntry) {
      return {
        txId: null,
        scopedEntries: [],
        beginEntry: null,
        prepareEntry: null,
        hasCommit: false,
        hasAbort: false,
        finalState: 'INIT',
      };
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

    const beginEntry = scopedEntries.find((entry) => entry.type === 'BEGIN') ?? null;
    const prepareEntry = [...scopedEntries]
      .reverse()
      .find((entry) => entry.type === 'PREPARE_OK' || entry.type === 'PREPARE_FAIL') ?? null;

    const hasCommit = scopedEntries.some((entry) => entry.type === 'COMMIT');
    const hasAbort = scopedEntries.some((entry) => entry.type === 'ABORT');

    // Presumed-abort 2PC recovery: replay COMMIT only when COMMIT is durable without ABORT.
    const finalState = hasCommit && !hasAbort ? 'COMMITTED' : 'ABORTED';

    return { txId, scopedEntries, beginEntry, prepareEntry, hasCommit, hasAbort, finalState };
  }

  recoverFromWal() {
    this.crashed = false;

    const segment = this._inspectLatestWalSegment();
    if (!segment.txId) {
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

    const { txId, scopedEntries, beginEntry, prepareEntry, finalState } = segment;
    const restoredOps = beginEntry && Array.isArray(beginEntry.ops) ? [...beginEntry.ops] : [];
    const restoredVotes =
      prepareEntry && prepareEntry.votes && typeof prepareEntry.votes === 'object'
        ? { ...prepareEntry.votes }
        : {};

    this.txId = txId;
    this.ops = restoredOps;
    this.lastVotes = restoredVotes;
    this.state = finalState;

    for (const [id, shard] of this.participants.entries()) {
      shard.state = finalState;
      shard.lastVote = Object.hasOwn(restoredVotes, id) ? restoredVotes[id] : null;
    }

    this._appendWal(`RECOVERED_${finalState}`);
    return { recoveredState: finalState, txId, walEntries: scopedEntries.length };
  }

  getSnapshot() {
    return {
      txId: this.txId,
      ops: [...this.ops],
      state: this.state,
      crashed: this.crashed,
      lastVotes: { ...this.lastVotes },
      participants: Array.from(this.participants.values(), (shard) => ({ ...shard })),
      walLength: this.wal.length,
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
  if (entry.type === 'CRASH') {
    return entry.reason ? entry.reason : 'coordinator halted unexpectedly';
  }
  if (entry.type === 'COMMIT') return 'durable GLOBAL_COMMIT decision flushed to WAL';
  if (entry.type === 'COMMIT_END') return 'all shards acknowledged COMMIT';
  if (entry.type === 'ABORT') return 'durable GLOBAL_ABORT decision flushed to WAL';
  if (entry.type === 'ABORT_END') return 'all shards acknowledged ABORT';
  if (entry.type === 'RECOVERED_COMMITTED') return 'COMMIT record found — replayed commit';
  if (entry.type === 'RECOVERED_ABORTED') return 'no durable COMMIT record — presumed abort';
  return '';
}

function describeCoordinatorState(coord) {
  if (coord.crashed) {
    return 'Coordinator halted. Click Recover from WAL to replay the Write-Ahead Log.';
  }
  switch (coord.state) {
    case 'INIT':
      return coord.txId
        ? `Transaction ${coord.txId} logged BEGIN with ${coord.ops.length} op(s). Ready for Phase 1 Prepare.`
        : 'Waiting for Begin Tx to write the initial BEGIN record to the WAL.';
    case 'PREPARED':
      return 'All podcast shards voted VOTE_COMMIT. Ready to persist GLOBAL_COMMIT (or test mid-commit crash).';
    case 'ABORT_PENDING':
      return 'At least one shard aborted or timed out. Ready to persist GLOBAL_ABORT.';
    case 'COMMITTED':
      return 'Transaction committed atomically across all podcast stream shards.';
    case 'ABORTED':
      return 'Transaction aborted atomically across all podcast stream shards.';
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
  const btnCrashMidCommit = document.getElementById('btn-crash-mid-commit');
  const btnRecover = document.getElementById('btn-recover');
  const btnReset = document.getElementById('btn-reset');
  const statusBanner = document.getElementById('status-banner');
  const metricTx = document.getElementById('metric-tx');
  const metricState = document.getElementById('metric-state');
  const metricShards = document.getElementById('metric-shards');
  const metricWal = document.getElementById('metric-wal');
  const coordCard = document.getElementById('coord-card');
  const coordTxEl = document.getElementById('coord-tx');
  const coordStateEl = document.getElementById('coord-state');
  const coordDetailEl = document.getElementById('coord-detail');
  const coordOpsEl = document.getElementById('coord-ops');
  const shardsEl = document.getElementById('shards');
  const walEl = document.getElementById('wal-list');
  const walCountEl = document.getElementById('wal-count');
  const phaseFlowEl = document.getElementById('phase-flow');
  const phasePreparedLabel = document.getElementById('phase-prepared-label');
  const arrowPrepare = document.getElementById('arrow-prepare');
  const arrowCommit = document.getElementById('arrow-commit');
  const arrowAbort = document.getElementById('arrow-abort');
  const linkArrowLabel = document.getElementById('link-arrow-label');
  const recoveryIndicator = document.getElementById('recovery-indicator');
  const recoveryIndicatorText = document.getElementById('recovery-indicator-text');

  if (txInput && opsInput && coordCard && coordStateEl && shardsEl && walEl) {
    const coord = new PodcastAudioStreamTwoPhaseCoordinator(DEFAULT_PARTICIPANTS);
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
      if (phasePreparedLabel) {
        phasePreparedLabel.textContent = coord.state === 'ABORT_PENDING' ? 'ABORT_PENDING' : 'PREPARED';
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
        linkArrowLabel.classList.remove('is-active', 'is-offline');
        if (coord.crashed) {
          linkArrowLabel.textContent = '✕ COORDINATOR OFFLINE';
          linkArrowLabel.classList.add('is-offline');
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
          linkArrowLabel.textContent = '↓ PREPARE / DECISION · ↑ VOTE';
        }
      }

      if (recoveryIndicator && recoveryIndicatorText) {
        recoveryIndicator.hidden = !coord.crashed;
        if (coord.crashed) {
          const segment = coord._inspectLatestWalSegment();
          if (!segment.txId) {
            recoveryIndicatorText.textContent =
              'CRASH DETECTED WITH NO TRANSACTION IN WAL — Recover from WAL will restore INIT.';
          } else if (segment.finalState === 'COMMITTED') {
            recoveryIndicatorText.textContent = `CRASH DETECTED AFTER WAL COMMIT (${segment.txId}) — Recover from WAL will replay COMMITTED.`;
          } else {
            recoveryIndicatorText.textContent = `CRASH DETECTED BEFORE WAL COMMIT (${segment.txId}) — Recover from WAL will enforce presumed ABORTED.`;
          }
        }
      }
    };

    const renderShards = () => {
      shardsEl.textContent = '';
      for (const shard of coord.participants.values()) {
        const card = document.createElement('article');
        card.className = `state-card shard-card ${stateCssClass(shard.state)}`;

        const top = document.createElement('div');
        top.className = 'state-card-top';

        const titleWrap = document.createElement('div');
        const role = document.createElement('span');
        role.className = 'card-role';
        role.textContent = 'Participant Shard';
        const title = document.createElement('h3');
        title.textContent = shard.id;
        titleWrap.append(role, title);

        const badge = document.createElement('span');
        badge.className = `state-badge ${stateCssClass(shard.state)}`;
        badge.textContent = shard.state;
        top.append(titleWrap, badge);

        const desc = document.createElement('p');
        desc.className = 'card-detail';
        desc.textContent = SHARD_DESCRIPTIONS[shard.id] ?? 'Distributed transaction participant shard';

        const meta = document.createElement('p');
        meta.className = 'shard-meta';
        meta.textContent = `Last vote: ${shard.lastVote ?? 'PENDING'}`;

        const group = document.createElement('div');
        group.className = 'vote-toggle-group';
        group.setAttribute('role', 'group');
        group.setAttribute('aria-label', `${shard.id} vote policy`);

        for (const policy of POLICIES) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'vote-btn';
          btn.dataset.shardId = shard.id;
          btn.dataset.policy = policy.value;
          btn.setAttribute('aria-pressed', String(shard.votePolicy === policy.value));
          btn.textContent = policy.label;
          btn.addEventListener('click', () => {
            coord.setParticipantVote(shard.id, policy.value);
            setStatus(`Set ${shard.id} vote policy to ${policy.value}.`, 'tone-warning');
            render();
          });
          group.append(btn);
        }

        card.append(top, desc, meta, group);
        shardsEl.append(card);
      }
    };

    const renderWal = () => {
      walEl.textContent = '';
      if (walCountEl) {
        const count = coord.wal.length;
        walCountEl.textContent = `${count} ${count === 1 ? 'entry' : 'entries'}`;
      }

      if (coord.wal.length === 0) {
        const empty = document.createElement('li');
        empty.className = 'wal-empty';
        empty.textContent = 'No WAL records written yet. Click Begin Tx to append a BEGIN record.';
        walEl.append(empty);
        return;
      }

      for (const entry of coord.wal) {
        const item = document.createElement('li');
        const cls = walCssClass(entry.type);
        item.className = cls ? `wal-entry ${cls}` : 'wal-entry';

        const head = document.createElement('div');
        head.className = 'wal-entry-head';

        const seqType = document.createElement('span');
        seqType.className = 'wal-type';
        seqType.textContent = `#${entry.seq} ${entry.type}`;

        const tx = document.createElement('span');
        tx.className = 'wal-tx';
        tx.textContent = entry.txId ?? 'no-tx';

        head.append(seqType, tx);

        const detailText = formatWalDetail(entry);
        item.append(head);
        if (detailText) {
          const detail = document.createElement('p');
          detail.className = 'wal-detail';
          detail.textContent = detailText;
          item.append(detail);
        }
        walEl.append(item);
      }
    };

    const updateButtons = () => {
      const hasTx = Boolean(coord.txId);
      if (btnPrepare) {
        btnPrepare.disabled = !hasTx || coord.crashed || coord.state !== 'INIT';
      }
      if (btnDecide) {
        btnDecide.disabled =
          !hasTx || coord.crashed || (coord.state !== 'PREPARED' && coord.state !== 'ABORT_PENDING');
      }
      if (btnCrash) {
        btnCrash.disabled = coord.crashed;
      }
      if (btnCrashMidCommit) {
        btnCrashMidCommit.disabled = !hasTx || coord.crashed || coord.state !== 'PREPARED';
      }
      if (btnRecover) {
        btnRecover.disabled = !coord.crashed && coord.wal.length === 0;
      }
    };

    const render = () => {
      const coordClass = stateCssClass(coord.state);
      coordCard.className = `state-card coordinator-card ${coordClass}${coord.crashed ? ' is-crashed' : ''}`;
      if (coordTxEl) {
        coordTxEl.textContent = coord.txId ?? 'No Active Transaction';
      }
      coordStateEl.className = `state-badge ${coord.crashed ? 'state-crashed' : coordClass}`;
      coordStateEl.textContent = coord.crashed ? 'CRASHED' : coord.state;
      if (coordDetailEl) {
        coordDetailEl.textContent = describeCoordinatorState(coord);
      }
      if (coordOpsEl) {
        coordOpsEl.textContent = coord.ops.length
          ? `Payload: ${coord.ops.join(', ')}`
          : 'Payload: (none)';
      }

      const readyCount = Array.from(coord.participants.values()).filter(
        (shard) => shard.votePolicy === 'READY',
      ).length;
      if (metricTx) metricTx.textContent = coord.txId ?? 'None';
      if (metricState) metricState.textContent = coord.crashed ? 'CRASHED' : coord.state;
      if (metricShards) metricShards.textContent = `${readyCount} / ${coord.participants.size} Ready`;
      if (metricWal) metricWal.textContent = String(coord.wal.length);

      renderPhaseFlow();
      renderShards();
      renderWal();
      updateButtons();
    };

    for (const chip of document.querySelectorAll('.preset-chip')) {
      chip.addEventListener('click', () => {
        txInput.value = chip.dataset.txId ?? '';
        opsInput.value = chip.dataset.txOps ?? '';
        setStatus(`Loaded preset "${chip.textContent.trim()}". Click Begin Tx to start.`);
      });
    }

    btnBegin?.addEventListener('click', () => {
      try {
        const ops = opsInput.value
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean);
        const result = coord.beginTransaction(txInput.value, ops);
        setStatus(`Started transaction ${result.txId} with ${result.ops.length} operation(s).`);
        render();
      } catch (err) {
        setStatus(err instanceof Error ? err.message : String(err), 'tone-error');
      }
    });

    btnPrepare?.addEventListener('click', () => {
      try {
        const result = coord.runPreparePhase();
        setStatus(
          result.allReady
            ? 'Phase 1 complete: all shards voted VOTE_COMMIT. Ready to commit.'
            : 'Phase 1 failed: abort or timeout detected. Ready to issue global ABORT.',
          result.allReady ? 'tone-success' : 'tone-warning',
        );
        render();
      } catch (err) {
        setStatus(err instanceof Error ? err.message : String(err), 'tone-error');
      }
    });

    btnDecide?.addEventListener('click', () => {
      try {
        const result = coord.runCommitOrAbort();
        setStatus(
          `Phase 2 finalized with GLOBAL_${result.decision}. All shards are now ${result.state}.`,
          result.decision === 'COMMIT' ? 'tone-success' : 'tone-error',
        );
        render();
      } catch (err) {
        setStatus(err instanceof Error ? err.message : String(err), 'tone-error');
      }
    });

    btnCrash?.addEventListener('click', () => {
      coord.simulateCrash();
      setStatus(
        'Coordinator crashed! Click Recover from WAL to replay the Write-Ahead Log.',
        'tone-error',
      );
      render();
    });

    btnCrashMidCommit?.addEventListener('click', () => {
      try {
        coord.simulateMidCommitCrash();
        setStatus(
          'COMMIT flushed to WAL, then coordinator crashed before COMMIT_END! Recover from WAL will replay COMMITTED.',
          'tone-warning',
        );
        render();
      } catch (err) {
        setStatus(err instanceof Error ? err.message : String(err), 'tone-error');
      }
    });

    btnRecover?.addEventListener('click', () => {
      const result = coord.recoverFromWal();
      setStatus(
        result.txId
          ? `Recovered ${result.txId} to ${result.recoveredState} from ${result.walEntries} scoped WAL record(s).`
          : 'WAL is empty — coordinator recovered cleanly to INIT.',
        result.recoveredState === 'COMMITTED' ? 'tone-success' : 'tone-recover',
      );
      render();
    });

    btnReset?.addEventListener('click', () => {
      coord.reset();
      setStatus('Simulator reset. Configure shard vote policies and click Begin Tx.');
      render();
    });

    render();
  }
}

export const VALID_VOTE_POLICIES = Object.freeze(['READY', 'ABORT', 'TIMEOUT']);

export const DEFAULT_PARTICIPANTS = Object.freeze([
  'powertrain-ecu',
  'battery-bms',
  'torque-vectoring',
  'active-aero',
]);

export const PARTICIPANT_METADATA = Object.freeze({
  'powertrain-ecu': Object.freeze({
    label: 'Powertrain ECU',
    subsystem: 'Tri-Motor Inverter',
  }),
  'battery-bms': Object.freeze({
    label: 'Battery BMS',
    subsystem: 'Solid-State Pack',
  }),
  'torque-vectoring': Object.freeze({
    label: 'Torque Vectoring',
    subsystem: 'AWD Diff Controller',
  }),
  'active-aero': Object.freeze({
    label: 'Active Aero',
    subsystem: 'Downforce Wing Rig',
  }),
});

export const DEFAULT_OPS = Object.freeze([
  'powertrain-ecu: set_drive_mode=track',
  'battery-bms: discharge_limit_kw=1420',
  'torque-vectoring: rear_bias_pct=62',
  'active-aero: rear_wing_deg=18',
]);

const VOTE_POLICY_SET = new Set(VALID_VOTE_POLICIES);

function cloneValue(value) {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (typeof structuredClone === 'function') {
    try {
      return structuredClone(value);
    } catch {
      return JSON.parse(JSON.stringify(value));
    }
  }
  return JSON.parse(JSON.stringify(value));
}

function normalizeOperations(ops) {
  if (ops === null || ops === undefined) {
    return [];
  }
  if (Array.isArray(ops)) {
    return ops
      .map((op) => (typeof op === 'string' ? op.trim() : cloneValue(op)))
      .filter((op) => op !== '' && op !== null && op !== undefined);
  }
  if (typeof ops === 'string') {
    const trimmed = ops.trim();
    return trimmed ? [trimmed] : [];
  }
  return [cloneValue(ops)];
}

/**
 * Distributed Two-Phase Commit (2PC) transaction coordinator with
 * Write-Ahead Log (WAL) durability and deterministic crash recovery
 * for Apex Zero Automotive Hypercar ECU shards.
 */
export class AutomotiveHypercarTwoPhaseCoordinator {
  constructor(participants = DEFAULT_PARTICIPANTS, options = {}) {
    if (!Array.isArray(participants) || participants.length === 0) {
      throw new RangeError('At least one participant shard is required');
    }

    const nowFn = typeof options?.now === 'function' ? options.now : () => Date.now();
    this._now = nowFn;

    this.participants = new Map();
    for (const rawId of participants) {
      const id = String(rawId ?? '').trim();
      if (!id) {
        throw new RangeError('Participant shard ID must be a non-empty string');
      }
      if (this.participants.has(id)) {
        throw new RangeError(`Duplicate participant shard ID: ${id}`);
      }
      const meta = PARTICIPANT_METADATA[id];
      this.participants.set(id, {
        id,
        label: meta ? meta.label : id,
        subsystem: meta ? meta.subsystem : 'ECU Shard',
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
    this.crashed = false;
    this.stateBeforeCrash = null;
    this.lastVotes = {};
    this.lastRecovery = null;
    this.phase = 'IDLE';
  }

  _nextSeq() {
    let maxSeq = this.wal.length;
    for (const entry of this.wal) {
      if (typeof entry?.seq === 'number' && Number.isFinite(entry.seq) && entry.seq > maxSeq) {
        maxSeq = entry.seq;
      }
    }
    return maxSeq + 1;
  }

  _appendWal(type, details = {}, txIdOverride = this.txId) {
    const entry = {
      seq: this._nextSeq(),
      txId: txIdOverride,
      type,
      timestamp: this._now(),
      details: cloneValue(details),
    };
    this.wal.push(entry);
    return entry;
  }

  _assertNotCrashed() {
    if (this.crashed) {
      throw new Error('Coordinator crashed — run recoverFromWal() before proceeding');
    }
  }

  setParticipantVote(id, policy) {
    const shard = this.participants.get(id);
    if (!shard) {
      throw new Error(`Unknown participant shard: ${id}`);
    }
    const normalized = String(policy ?? '').trim().toUpperCase();
    if (!VOTE_POLICY_SET.has(normalized)) {
      throw new RangeError(`Invalid vote policy "${policy}". Expected one of: READY, ABORT, TIMEOUT`);
    }
    shard.votePolicy = normalized;
    return shard.votePolicy;
  }

  beginTransaction(txId, ops = []) {
    const normalizedTxId = typeof txId === 'string' ? txId.trim() : String(txId ?? '').trim();
    if (!normalizedTxId) {
      throw new Error('Transaction ID is required');
    }

    const normalizedOps = normalizeOperations(ops);

    this.txId = normalizedTxId;
    this.ops = cloneValue(normalizedOps);
    this.state = 'INIT';
    this.decision = null;
    this.crashed = false;
    this.stateBeforeCrash = null;
    this.lastVotes = {};
    this.lastRecovery = null;
    this.phase = 'BEGIN';

    for (const shard of this.participants.values()) {
      shard.state = 'INIT';
      shard.lastVote = null;
    }

    this._appendWal('BEGIN', { ops: cloneValue(this.ops) }, this.txId);

    return {
      txId: this.txId,
      state: this.state,
      ops: cloneValue(this.ops),
    };
  }

  runPreparePhase() {
    if (!this.txId) {
      throw new Error('No active transaction. Call beginTransaction() first.');
    }
    this._assertNotCrashed();
    if (this.state !== 'INIT') {
      throw new Error(`Cannot run prepare phase from coordinator state "${this.state}"`);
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
    this._appendWal(allReady ? 'PREPARE_OK' : 'PREPARE_FAIL', { votes: { ...votes } }, this.txId);

    return {
      txId: this.txId,
      allReady,
      state: this.state,
      votes: { ...votes },
    };
  }

  runCommitOrAbort() {
    if (!this.txId) {
      throw new Error('No active transaction. Call beginTransaction() first.');
    }
    this._assertNotCrashed();
    if (this.state !== 'PREPARED' && this.state !== 'ABORT_PENDING') {
      throw new Error(`Cannot run commit/abort phase from coordinator state "${this.state}"`);
    }

    const decision = this.state === 'PREPARED' ? 'COMMIT' : 'ABORT';
    const terminalState = decision === 'COMMIT' ? 'COMMITTED' : 'ABORTED';
    const endRecord = decision === 'COMMIT' ? 'COMMIT_END' : 'ABORT_END';

    // Strict WAL-first rule: persist global decision BEFORE applying shard outcomes.
    this._appendWal(decision, { decision, participantCount: this.participants.size }, this.txId);

    const participantStates = {};
    for (const [id, shard] of this.participants.entries()) {
      shard.state = terminalState;
      participantStates[id] = terminalState;
    }

    this.state = terminalState;
    this.decision = decision;
    this.phase = decision;

    this._appendWal(endRecord, { outcome: terminalState }, this.txId);

    return {
      txId: this.txId,
      decision,
      state: this.state,
      participantStates,
    };
  }

  simulateCrash(reason = 'Simulated coordinator power loss') {
    if (this.crashed) {
      return {
        txId: this.txId,
        crashed: true,
        state: this.state,
        stateBeforeCrash: this.stateBeforeCrash,
      };
    }

    this.stateBeforeCrash = this.state;
    this.crashed = true;
    this.state = 'CRASHED';
    this.phase = 'CRASH';

    if (this.txId) {
      this._appendWal('CRASH', { reason, priorState: this.stateBeforeCrash }, this.txId);
    }

    return {
      txId: this.txId,
      crashed: true,
      state: this.state,
      stateBeforeCrash: this.stateBeforeCrash,
    };
  }

  /**
   * Simulates the classic 2PC durability window: coordinator persists the
   * global COMMIT decision to the WAL, then crashes before broadcasting
   * COMMIT or writing COMMIT_END. Recovery must deterministically roll forward.
   */
  crashAfterCommitLog() {
    if (!this.txId) {
      throw new Error('No active transaction. Call beginTransaction() first.');
    }
    this._assertNotCrashed();
    if (this.state !== 'PREPARED') {
      throw new Error('Crash after COMMIT log requires coordinator to be in PREPARED state');
    }

    this._appendWal(
      'COMMIT',
      { decision: 'COMMIT', participantCount: this.participants.size, note: 'Persisted before crash' },
      this.txId,
    );
    this.decision = 'COMMIT';
    return this.simulateCrash('Coordinator crashed after durable COMMIT log (pre-ACK)');
  }

  recoverFromWal() {
    if (!Array.isArray(this.wal) || this.wal.length === 0) {
      this.txId = null;
      this.ops = [];
      this.state = 'INIT';
      this.decision = null;
      this.crashed = false;
      this.stateBeforeCrash = null;
      this.lastVotes = {};
      this.phase = 'IDLE';

      for (const shard of this.participants.values()) {
        shard.state = 'INIT';
        shard.lastVote = null;
      }

      const result = {
        txId: null,
        recoveredState: 'INIT',
        decision: null,
        replayedRecords: 0,
        appendedRecords: [],
        reason: 'Empty WAL — initialized cleanly to INIT',
      };
      this.lastRecovery = result;
      return result;
    }

    let lastBeginIndex = -1;
    for (let i = this.wal.length - 1; i >= 0; i -= 1) {
      if (this.wal[i]?.type === 'BEGIN') {
        lastBeginIndex = i;
        break;
      }
    }

    const segmentStart = lastBeginIndex >= 0 ? lastBeginIndex : 0;
    const rawSegment = this.wal.slice(segmentStart);

    let targetTxId = rawSegment[0]?.txId ?? null;
    if (!targetTxId) {
      for (let i = rawSegment.length - 1; i >= 0; i -= 1) {
        if (rawSegment[i]?.txId) {
          targetTxId = rawSegment[i].txId;
          break;
        }
      }
    }

    const segment = targetTxId
      ? rawSegment.filter((entry) => entry?.txId === targetTxId)
      : rawSegment;

    let recoveredOps = [];
    let recoveredVotes = {};
    let hasCommit = false;
    let hasCommitEnd = false;
    let hasAbort = false;
    let hasAbortEnd = false;
    let hasPrepareFail = false;

    for (const entry of segment) {
      switch (entry?.type) {
        case 'BEGIN':
          recoveredOps = Array.isArray(entry.details?.ops)
            ? cloneValue(entry.details.ops)
            : [];
          break;
        case 'PREPARE_OK':
          if (entry.details?.votes && typeof entry.details.votes === 'object') {
            recoveredVotes = cloneValue(entry.details.votes);
          }
          break;
        case 'PREPARE_FAIL':
          hasPrepareFail = true;
          if (entry.details?.votes && typeof entry.details.votes === 'object') {
            recoveredVotes = cloneValue(entry.details.votes);
          }
          break;
        case 'COMMIT':
          hasCommit = true;
          break;
        case 'COMMIT_END':
          hasCommit = true;
          hasCommitEnd = true;
          break;
        case 'ABORT':
          hasAbort = true;
          break;
        case 'ABORT_END':
          hasAbort = true;
          hasAbortEnd = true;
          break;
        default:
          break;
      }
    }

    if (hasCommit && hasAbort) {
      throw new Error(
        `Inconsistent WAL segment for transaction "${targetTxId ?? 'unknown'}": found both COMMIT and ABORT records`,
      );
    }

    const appendedRecords = [];
    let recoveredState;
    let decision;
    let reason;

    if (hasCommit) {
      recoveredState = 'COMMITTED';
      decision = 'COMMIT';
      reason = hasCommitEnd
        ? 'Replayed completed COMMIT_END record — transaction remains COMMITTED'
        : 'Found durable COMMIT record without COMMIT_END — rolled forward to COMMITTED';
      if (!hasCommitEnd) {
        appendedRecords.push(
          this._appendWal('COMMIT_END', { outcome: 'COMMITTED', recovered: true }, targetTxId).type,
        );
      }
    } else if (hasAbort) {
      recoveredState = 'ABORTED';
      decision = 'ABORT';
      reason = hasAbortEnd
        ? 'Replayed completed ABORT_END record — transaction remains ABORTED'
        : 'Found durable ABORT record without ABORT_END — finalized ABORTED';
      if (!hasAbortEnd) {
        appendedRecords.push(
          this._appendWal('ABORT_END', { outcome: 'ABORTED', recovered: true }, targetTxId).type,
        );
      }
    } else {
      recoveredState = 'ABORTED';
      decision = 'ABORT';
      reason = hasPrepareFail
        ? 'PREPARE_FAIL logged without final decision — presumed abort enforced'
        : 'No durable COMMIT decision before crash — presumed abort enforced';
      appendedRecords.push(
        this._appendWal('ABORT', { decision: 'ABORT', recovered: true, reason }, targetTxId).type,
      );
      appendedRecords.push(
        this._appendWal('ABORT_END', { outcome: 'ABORTED', recovered: true }, targetTxId).type,
      );
    }

    this.txId = targetTxId;
    this.ops = recoveredOps;
    this.lastVotes = recoveredVotes;
    this.state = recoveredState;
    this.decision = decision;
    this.crashed = false;
    this.stateBeforeCrash = null;
    this.phase = decision;

    for (const [id, shard] of this.participants.entries()) {
      shard.state = recoveredState;
      shard.lastVote = Object.prototype.hasOwnProperty.call(recoveredVotes, id)
        ? recoveredVotes[id]
        : shard.lastVote;
    }

    const result = {
      txId: targetTxId,
      recoveredState,
      decision,
      replayedRecords: segment.length,
      appendedRecords,
      reason,
    };
    this.lastRecovery = result;
    return result;
  }

  reset() {
    this.wal = [];
    this.txId = null;
    this.ops = [];
    this.state = 'INIT';
    this.decision = null;
    this.crashed = false;
    this.stateBeforeCrash = null;
    this.lastVotes = {};
    this.lastRecovery = null;
    this.phase = 'IDLE';

    for (const shard of this.participants.values()) {
      shard.votePolicy = 'READY';
      shard.state = 'INIT';
      shard.lastVote = null;
    }
  }

  getSnapshot() {
    return {
      txId: this.txId,
      ops: cloneValue(this.ops),
      state: this.state,
      decision: this.decision,
      crashed: this.crashed,
      stateBeforeCrash: this.stateBeforeCrash,
      phase: this.phase,
      lastVotes: { ...this.lastVotes },
      lastRecovery: this.lastRecovery ? cloneValue(this.lastRecovery) : null,
      participants: Array.from(this.participants.values(), (shard) => ({ ...shard })),
      wal: cloneValue(this.wal),
    };
  }
}

/* ===== Browser UI Controller (guarded so Node unit tests never touch DOM) ===== */
if (typeof document !== 'undefined' && document.getElementById('tpc-app')) {
  const coordinator = new AutomotiveHypercarTwoPhaseCoordinator(DEFAULT_PARTICIPANTS);
  let txCounter = 1;

  const txIdInput = document.getElementById('tx-id-input');
  const txOpsInput = document.getElementById('tx-ops-input');
  const statusBanner = document.getElementById('status-banner');

  const btnBegin = document.getElementById('btn-begin');
  const btnPrepare = document.getElementById('btn-prepare');
  const btnFinalize = document.getElementById('btn-finalize');
  const btnCrash = document.getElementById('btn-crash');
  const btnCrashCommit = document.getElementById('btn-crash-commit');
  const btnRecover = document.getElementById('btn-recover');
  const btnReset = document.getElementById('btn-reset');

  const presetCommitBtn = document.getElementById('preset-commit-btn');
  const presetAbortBtn = document.getElementById('preset-abort-btn');
  const presetTimeoutBtn = document.getElementById('preset-timeout-btn');
  const presetCrashBtn = document.getElementById('preset-crash-btn');

  const metricTxId = document.getElementById('metric-txid');
  const metricState = document.getElementById('metric-state');
  const metricVotes = document.getElementById('metric-votes');
  const metricWalCount = document.getElementById('metric-wal-count');
  const metricDecision = document.getElementById('metric-decision');

  const coordinatorCard = document.getElementById('coordinator-card');
  const coordinatorStateBadge = document.getElementById('coordinator-state-badge');
  const coordinatorPhaseFlow = document.getElementById('coordinator-phase-flow');
  const coordinatorTxSummary = document.getElementById('coordinator-tx-summary');

  const phaseArrowsSvg = document.getElementById('phase-arrows-svg');
  const phaseArrowCaption = document.getElementById('phase-arrow-caption');
  const participantsGrid = document.getElementById('participants-grid');

  const walTimeline = document.getElementById('wal-timeline');
  const walEmptyState = document.getElementById('wal-empty-state');
  const walSummaryText = document.getElementById('wal-summary-text');

  const SVG_NS = 'http://www.w3.org/2000/svg';

  const makeEl = (tag, className, textContent) => {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (textContent !== undefined) el.textContent = textContent;
    return el;
  };

  const makeSvgEl = (tag, attrs = {}) => {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, String(v));
    }
    return el;
  };

  const setBanner = (message, tone = 'info') => {
    statusBanner.textContent = message;
    statusBanner.dataset.tone = tone;
  };

  const parseOpsFromInput = () => {
    const raw = txOpsInput.value.trim();
    if (!raw) return [];
    if (raw.startsWith('[')) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
    return raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
  };

  const nextTxId = (prefix = 'apex-tx') => {
    const id = `${prefix}-${String(txCounter).padStart(3, '0')}`;
    txCounter += 1;
    return id;
  };

  const stateToClass = (state) => `state-${String(state || 'INIT').toLowerCase()}`;

  const renderPhaseFlow = (snap) => {
    const steps = snap.state === 'ABORT_PENDING' || snap.state === 'ABORTED'
      ? ['INIT', 'ABORT_PENDING', 'ABORTED']
      : snap.state === 'CRASHED'
        ? ['INIT', snap.stateBeforeCrash || 'PREPARED', 'CRASHED']
        : ['INIT', 'PREPARED', 'COMMITTED'];

    coordinatorPhaseFlow.replaceChildren();
    steps.forEach((step, idx) => {
      const pill = makeEl('span', 'flow-pill', step);
      if (step === snap.state) {
        pill.classList.add('is-active', stateToClass(step));
      } else if (
        (snap.state === 'PREPARED' && step === 'INIT') ||
        (snap.state === 'COMMITTED' && step !== 'COMMITTED') ||
        (snap.state === 'ABORTED' && step !== 'ABORTED') ||
        (snap.state === 'ABORT_PENDING' && step === 'INIT') ||
        (snap.state === 'CRASHED' && step !== 'CRASHED')
      ) {
        pill.classList.add('is-complete');
      }
      coordinatorPhaseFlow.appendChild(pill);

      if (idx < steps.length - 1) {
        const arrow = makeEl('span', 'flow-arrow', '→');
        arrow.setAttribute('aria-hidden', 'true');
        coordinatorPhaseFlow.appendChild(arrow);
      }
    });
  };

  const renderPhaseArrows = (snap) => {
    phaseArrowsSvg.replaceChildren();

    const defs = makeSvgEl('defs');
    const markers = [
      ['arrow-idle', '#475569'],
      ['arrow-prepare', '#f59e0b'],
      ['arrow-commit', '#22c55e'],
      ['arrow-abort', '#ef4444'],
      ['arrow-timeout', '#a855f7'],
      ['arrow-crash', '#fb7185'],
    ];

    for (const [id, color] of markers) {
      const marker = makeSvgEl('marker', {
        id,
        viewBox: '0 0 10 10',
        refX: '8',
        refY: '5',
        markerWidth: '6',
        markerHeight: '6',
        orient: 'auto-start-reverse',
      });
      marker.appendChild(makeSvgEl('path', { d: 'M 0 0 L 10 5 L 0 10 z', fill: color }));
      defs.appendChild(marker);
    }
    phaseArrowsSvg.appendChild(defs);

    const width = 960;
    const hubX = width / 2;
    const hubY = 6;
    const targetY = 82;
    const count = snap.participants.length;
    const step = width / count;

    snap.participants.forEach((shard, idx) => {
      const targetX = step * idx + step / 2;
      const midY = 44;

      let tone = 'idle';
      let label = 'IDLE';
      if (snap.state === 'CRASHED') {
        tone = 'crash';
        label = 'LINK LOST';
      } else if (shard.state === 'COMMITTED') {
        tone = 'commit';
        label = 'COMMIT / ACK';
      } else if (shard.state === 'TIMEOUT') {
        tone = 'timeout';
        label = 'TIMEOUT';
      } else if (shard.state === 'ABORTED') {
        tone = 'abort';
        label = snap.state === 'ABORTED' ? 'ABORT / ACK' : 'VOTE_ABORT';
      } else if (shard.state === 'PREPARED') {
        tone = 'prepare';
        label = 'VOTE_COMMIT';
      } else if (snap.state === 'INIT' && snap.txId) {
        tone = 'prepare';
        label = 'READY TO PREPARE';
      }

      const d = `M ${hubX} ${hubY} C ${hubX} ${midY}, ${targetX} ${midY}, ${targetX} ${targetY}`;
      const path = makeSvgEl('path', {
        d,
        class: `phase-arrow-path arrow-${tone}`,
        'marker-end': `url(#arrow-${tone})`,
      });
      phaseArrowsSvg.appendChild(path);

      if (snap.phase !== 'IDLE') {
        const badgeX = targetX;
        const badgeY = 61;
        const pillW = Math.max(76, label.length * 6.4 + 14);
        const rect = makeSvgEl('rect', {
          x: badgeX - pillW / 2,
          y: badgeY - 10,
          width: pillW,
          height: 19,
          rx: 9,
          class: `arrow-label-bg arrow-bg-${tone}`,
        });
        const text = makeSvgEl('text', {
          x: badgeX,
          y: badgeY + 3,
          'text-anchor': 'middle',
          class: `arrow-label-text arrow-txt-${tone}`,
        });
        text.textContent = label;
        phaseArrowsSvg.appendChild(rect);
        phaseArrowsSvg.appendChild(text);
      }
    });

    const captions = {
      IDLE: 'Awaiting transaction BEGIN — configure ECU shard votes and start Phase 1.',
      BEGIN: 'Transaction logged in WAL. Trigger Phase 1: Prepare to poll participant shards.',
      PREPARE:
        snap.state === 'PREPARED'
          ? 'Phase 1 Complete: Unanimous VOTE_COMMIT received — ready for Phase 2 global COMMIT.'
          : 'Phase 1 Failed: At least one shard voted ABORT or timed out — Phase 2 must ABORT atomically.',
      COMMIT: 'Phase 2 Complete: Durable COMMIT persisted in WAL and committed across all ECU shards.',
      ABORT: 'Phase 2 Complete: Durable ABORT persisted in WAL and rolled back across all ECU shards.',
      CRASH: 'Coordinator offline! WAL retains durable state — run Recover from WAL to resolve deterministically.',
    };
    phaseArrowCaption.textContent = captions[snap.phase] || captions.IDLE;
  };

  const renderParticipants = (snap) => {
    participantsGrid.replaceChildren();

    for (const shard of snap.participants) {
      const card = makeEl('article', `participant-card ${stateToClass(shard.state)}`);
      card.dataset.shardId = shard.id;

      const header = makeEl('div', 'participant-card-header');
      const titleGroup = makeEl('div', 'participant-title-group');
      titleGroup.appendChild(makeEl('h3', 'participant-name', shard.label));
      titleGroup.appendChild(makeEl('p', 'participant-id', `${shard.id} · ${shard.subsystem}`));

      const statePill = makeEl('span', `state-pill ${stateToClass(shard.state)}`, shard.state);
      header.append(titleGroup, statePill);

      const metaRow = makeEl('div', 'participant-meta');
      const voteLabel = makeEl('span', 'meta-label', 'Last Vote');
      const voteValue = makeEl('strong', `meta-value vote-${String(shard.lastVote || 'none').toLowerCase()}`, shard.lastVote || '—');
      metaRow.append(voteLabel, voteValue);

      const toggleGroup = makeEl('div', 'vote-toggle-group');
      toggleGroup.setAttribute('role', 'group');
      toggleGroup.setAttribute('aria-label', `${shard.label} vote policy`);

      for (const policy of VALID_VOTE_POLICIES) {
        const displayLabel = policy === 'READY' ? 'Ready' : policy === 'ABORT' ? 'Abort' : 'Timeout';
        const btn = makeEl('button', `vote-toggle-btn policy-${policy.toLowerCase()}`, displayLabel);
        btn.type = 'button';
        const isActive = shard.votePolicy === policy;
        btn.classList.toggle('is-selected', isActive);
        btn.setAttribute('aria-pressed', String(isActive));
        btn.addEventListener('click', () => {
          try {
            coordinator.setParticipantVote(shard.id, policy);
            setBanner(`Set ${shard.label} (${shard.id}) next vote policy to ${displayLabel.toUpperCase()}.`, 'info');
            render();
          } catch (err) {
            setBanner(err.message, 'error');
          }
        });
        toggleGroup.appendChild(btn);
      }

      card.append(header, metaRow, toggleGroup);
      participantsGrid.appendChild(card);
    }
  };

  const renderWal = (snap) => {
    walTimeline.replaceChildren();
    walSummaryText.textContent = `${snap.wal.length} durable ${snap.wal.length === 1 ? 'record' : 'records'}`;

    if (snap.wal.length === 0) {
      walEmptyState.hidden = false;
      return;
    }
    walEmptyState.hidden = true;

    const entries = [...snap.wal].reverse();
    for (const entry of entries) {
      const item = makeEl('li', `wal-entry wal-type-${String(entry.type || 'unknown').toLowerCase()}`);

      const dot = makeEl('span', 'wal-seq-badge', `#${entry.seq}`);
      const content = makeEl('div', 'wal-entry-body');

      const topRow = makeEl('div', 'wal-entry-top');
      topRow.appendChild(makeEl('span', 'wal-type-badge', entry.type));
      topRow.appendChild(makeEl('span', 'wal-tx-badge', entry.txId || 'system'));
      const timeStr = typeof entry.timestamp === 'number'
        ? new Date(entry.timestamp).toISOString().slice(11, 23)
        : '—';
      topRow.appendChild(makeEl('time', 'wal-time', `${timeStr} UTC`));

      const detailPre = makeEl('code', 'wal-details', JSON.stringify(entry.details ?? {}));
      content.append(topRow, detailPre);

      item.append(dot, content);
      walTimeline.appendChild(item);
    }
  };

  const renderButtons = (snap) => {
    const hasTx = Boolean(snap.txId);
    const isCrashed = snap.crashed;
    const isInit = snap.state === 'INIT';
    const isPrepared = snap.state === 'PREPARED';
    const isAbortPending = snap.state === 'ABORT_PENDING';

    btnPrepare.disabled = !hasTx || isCrashed || !isInit;
    btnFinalize.disabled = !hasTx || isCrashed || (!isPrepared && !isAbortPending);
    btnFinalize.textContent = isAbortPending ? 'Phase 2: Abort All' : isPrepared ? 'Phase 2: Commit All' : 'Phase 2: Commit / Abort';
    btnCrash.disabled = isCrashed;
    btnCrashCommit.disabled = !hasTx || isCrashed || !isPrepared;
    btnRecover.disabled = !isCrashed && snap.wal.length === 0;
  };

  const render = () => {
    const snap = coordinator.getSnapshot();

    metricTxId.textContent = snap.txId || '—';
    metricState.textContent = snap.state;
    metricState.className = `metric-value ${stateToClass(snap.state)}`;
    const voteValues = Object.values(snap.lastVotes);
    const readyCount = voteValues.filter((v) => v === 'VOTE_COMMIT').length;
    metricVotes.textContent = voteValues.length
      ? `${readyCount} / ${snap.participants.length} READY`
      : `0 / ${snap.participants.length} POLLED`;
    metricWalCount.textContent = String(snap.wal.length);
    metricDecision.textContent = snap.decision || (snap.crashed ? 'PENDING RECOVERY' : 'NONE');

    coordinatorCard.className = `coordinator-card ${stateToClass(snap.state)}`;
    coordinatorStateBadge.className = `state-pill ${stateToClass(snap.state)}`;
    coordinatorStateBadge.textContent = snap.state;
    coordinatorTxSummary.textContent = snap.txId
      ? `TX ${snap.txId} · ${snap.ops.length} ${snap.ops.length === 1 ? 'operation' : 'operations'} staged`
      : 'No active transaction. Enter a payload and click Begin Transaction.';

    renderPhaseFlow(snap);
    renderPhaseArrows(snap);
    renderParticipants(snap);
    renderWal(snap);
    renderButtons(snap);
  };

  const handleAction = (fn, onSuccess) => {
    try {
      const result = fn();
      if (onSuccess) onSuccess(result);
      render();
    } catch (err) {
      setBanner(err.message, 'error');
      render();
    }
  };

  btnBegin.addEventListener('click', () => {
    handleAction(
      () => {
        const txId = txIdInput.value.trim() || nextTxId();
        txIdInput.value = txId;
        const ops = parseOpsFromInput();
        return coordinator.beginTransaction(txId, ops);
      },
      (res) => setBanner(`WAL BEGIN logged for ${res.txId} (${res.ops.length} ops). Ready for Phase 1 Prepare.`, 'info'),
    );
  });

  btnPrepare.addEventListener('click', () => {
    handleAction(
      () => coordinator.runPreparePhase(),
      (res) => {
        if (res.allReady) {
          setBanner(`Phase 1 PREPARE_OK: all shards voted VOTE_COMMIT. Proceed to Phase 2 Commit.`, 'warning');
        } else {
          setBanner(`Phase 1 PREPARE_FAIL: shard abort/timeout detected. Phase 2 must ABORT atomically.`, 'error');
        }
      },
    );
  });

  btnFinalize.addEventListener('click', () => {
    handleAction(
      () => coordinator.runCommitOrAbort(),
      (res) => {
        if (res.decision === 'COMMIT') {
          setBanner(`Phase 2 COMPLETE: ${res.txId} COMMITTED atomically across all ECU shards.`, 'success');
        } else {
          setBanner(`Phase 2 COMPLETE: ${res.txId} ABORTED atomically across all ECU shards.`, 'error');
        }
      },
    );
  });

  btnCrash.addEventListener('click', () => {
    handleAction(
      () => coordinator.simulateCrash('Operator triggered coordinator power loss'),
      (res) => setBanner(`Coordinator CRASHED from ${res.stateBeforeCrash}. Click "Recover from WAL" to replay deterministically.`, 'crash'),
    );
  });

  btnCrashCommit.addEventListener('click', () => {
    handleAction(
      () => coordinator.crashAfterCommitLog(),
      () => setBanner('Durable COMMIT persisted, then coordinator CRASHED pre-ACK. Recovery must roll forward to COMMITTED.', 'crash'),
    );
  });

  btnRecover.addEventListener('click', () => {
    handleAction(
      () => coordinator.recoverFromWal(),
      (res) => setBanner(`WAL Recovery -> ${res.recoveredState} (${res.replayedRecords} replayed). ${res.reason}`, res.recoveredState === 'COMMITTED' ? 'success' : 'warning'),
    );
  });

  btnReset.addEventListener('click', () => {
    coordinator.reset();
    txIdInput.value = nextTxId();
    txOpsInput.value = DEFAULT_OPS.join('\n');
    setBanner('Simulator reset cleanly to INIT state with all ECU shards set to READY.', 'info');
    render();
  });

  const applyPreset = (mode) => {
    coordinator.reset();
    txIdInput.value = nextTxId();
    txOpsInput.value = DEFAULT_OPS.join('\n');
    if (mode === 'abort') {
      coordinator.setParticipantVote('battery-bms', 'ABORT');
      coordinator.beginTransaction(txIdInput.value, parseOpsFromInput());
      coordinator.runPreparePhase();
      setBanner('Preset loaded: Battery BMS voted VOTE_ABORT. Run Phase 2 to verify atomic rollback.', 'warning');
    } else if (mode === 'timeout') {
      coordinator.setParticipantVote('active-aero', 'TIMEOUT');
      coordinator.beginTransaction(txIdInput.value, parseOpsFromInput());
      coordinator.runPreparePhase();
      setBanner('Preset loaded: Active Aero timed out in Phase 1. Run Phase 2 to enforce abort safety.', 'warning');
    } else if (mode === 'crash-commit') {
      coordinator.beginTransaction(txIdInput.value, parseOpsFromInput());
      coordinator.runPreparePhase();
      coordinator.crashAfterCommitLog();
      setBanner('Preset loaded: Coordinator crashed right after logging COMMIT. Recover from WAL to roll forward.', 'crash');
    } else {
      coordinator.beginTransaction(txIdInput.value, parseOpsFromInput());
      coordinator.runPreparePhase();
      setBanner('Preset loaded: All 4 ECU shards voted VOTE_COMMIT. Run Phase 2 to commit atomically.', 'info');
    }
    render();
  };

  presetCommitBtn.addEventListener('click', () => applyPreset('commit'));
  presetAbortBtn.addEventListener('click', () => applyPreset('abort'));
  presetTimeoutBtn.addEventListener('click', () => applyPreset('timeout'));
  presetCrashBtn.addEventListener('click', () => applyPreset('crash-commit'));

  txIdInput.value = nextTxId();
  txOpsInput.value = DEFAULT_OPS.join('\n');
  setBanner('Ready. Configure participant ECU votes and begin a distributed transaction.', 'info');
  render();
}

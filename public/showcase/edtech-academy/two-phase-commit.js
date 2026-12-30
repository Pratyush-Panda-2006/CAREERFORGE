const VALID_VOTE_POLICIES = new Set(['READY', 'ABORT', 'TIMEOUT']);

const DEFAULT_PARTICIPANT_DEFS = Object.freeze([
  Object.freeze({ id: 'enrollment-db', label: 'Enrollment DB', role: 'Cohort Seat Ledger' }),
  Object.freeze({ id: 'tuition-ledger', label: 'Tuition Ledger', role: 'Credits & Billing' }),
  Object.freeze({ id: 'lab-provisioner', label: 'Lab Provisioner', role: 'GPU Sandbox Cluster' }),
  Object.freeze({ id: 'certificate-registry', label: 'Certificate Registry', role: 'Credential Ledger' }),
]);

const DEFAULT_PARTICIPANTS = DEFAULT_PARTICIPANT_DEFS.map((item) => item.id);
const DEFAULT_DEF_BY_ID = new Map(DEFAULT_PARTICIPANT_DEFS.map((item) => [item.id, item]));

const SCENARIO_PRESETS = Object.freeze({
  enroll: Object.freeze({
    txId: 'tx-enroll-2026-01',
    ops: Object.freeze([
      'reserve-seat:cohort-llm-2026:learner-482',
      'debit-credits:learner-482:450',
      'provision-gpu-lab:sandbox-a100-07',
      'stage-certificate:syn-2026-482',
    ]),
  }),
  scholarship: Object.freeze({
    txId: 'tx-grant-2026-14',
    ops: Object.freeze([
      'reserve-seat:cohort-rust-ebpf:learner-119',
      'apply-scholarship:learner-119:100pct',
      'provision-gpu-lab:sandbox-cpu-12',
      'issue-grant-record:grant-2026-14',
    ]),
  }),
  'lab-reset': Object.freeze({
    txId: 'tx-lab-reset-2026-09',
    ops: Object.freeze([
      'lock-enrollment:cohort-llm-2026:learner-482',
      'credit-refund:learner-482:120',
      'reimage-sandbox:sandbox-a100-07',
      'revoke-temp-badge:syn-temp-09',
    ]),
  }),
});

function cloneValue(value) {
  if (Array.isArray(value)) {
    return value.map((item) => cloneValue(item));
  }
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = cloneValue(v);
    }
    return out;
  }
  return value;
}

function normalizeParticipantDescriptor(entry) {
  if (entry && typeof entry === 'object') {
    const id = String(entry.id ?? '').trim();
    if (!id) {
      throw new RangeError('Participant shard ID must be a non-empty string');
    }
    const fallback = DEFAULT_DEF_BY_ID.get(id);
    return {
      id,
      label: String(entry.label ?? fallback?.label ?? id).trim() || id,
      role: String(entry.role ?? fallback?.role ?? 'Participant Shard').trim() || 'Participant Shard',
    };
  }

  const id = String(entry ?? '').trim();
  if (!id) {
    throw new RangeError('Participant shard ID must be a non-empty string');
  }
  const fallback = DEFAULT_DEF_BY_ID.get(id);
  return {
    id,
    label: fallback?.label ?? id,
    role: fallback?.role ?? 'Participant Shard',
  };
}

function normalizeOps(ops) {
  if (Array.isArray(ops)) {
    return ops
      .map((op) => (typeof op === 'string' ? op.trim() : cloneValue(op)))
      .filter((op) => op !== '' && op !== null && op !== undefined);
  }
  if (ops === null || ops === undefined || ops === '') {
    return [];
  }
  if (typeof ops === 'string') {
    const trimmed = ops.trim();
    return trimmed ? [trimmed] : [];
  }
  return [cloneValue(ops)];
}

export class EdtechAcademyTwoPhaseCoordinator {
  constructor(participants = DEFAULT_PARTICIPANTS) {
    if (!Array.isArray(participants) || participants.length === 0) {
      throw new RangeError('At least one participant shard is required');
    }

    this.participants = new Map();
    for (const rawEntry of participants) {
      const desc = normalizeParticipantDescriptor(rawEntry);
      if (this.participants.has(desc.id)) {
        throw new RangeError(`Duplicate participant shard ID: ${desc.id}`);
      }
      this.participants.set(desc.id, {
        id: desc.id,
        label: desc.label,
        role: desc.role,
        votePolicy: 'READY',
        state: 'INIT',
        lastVote: null,
        lastAck: null,
        lockedOps: [],
      });
    }

    this.wal = [];
    this.txId = null;
    this.ops = [];
    this.state = 'INIT';
    this.crashed = false;
    this.lastVotes = {};
    this.lastDecision = null;
    this.lastPhase = 'IDLE';
    this.lastRecovery = null;
  }

  _appendWal(type, detail = {}, txIdOverride = null) {
    const entry = {
      seq: this.wal.length + 1,
      txId: txIdOverride ?? this.txId,
      type,
      timestamp: new Date().toISOString(),
      detail: cloneValue(detail),
    };
    this.wal.push(entry);
    return cloneValue(entry);
  }

  _resetParticipantsState() {
    for (const shard of this.participants.values()) {
      shard.state = 'INIT';
      shard.lastVote = null;
      shard.lastAck = null;
      shard.lockedOps = [];
    }
  }

  setParticipantVote(id, policy) {
    const shard = this.participants.get(id);
    if (!shard) {
      throw new Error(`Unknown participant shard: ${id}`);
    }
    const normalized = String(policy ?? '').trim().toUpperCase();
    if (!VALID_VOTE_POLICIES.has(normalized)) {
      throw new RangeError(`Invalid vote policy "${policy}". Expected READY, ABORT, or TIMEOUT.`);
    }
    shard.votePolicy = normalized;
    return shard.votePolicy;
  }

  beginTransaction(txId, ops = []) {
    if (this.crashed) {
      throw new Error('Coordinator crashed: run recoverFromWal() before starting a new transaction');
    }

    const normalizedTxId = typeof txId === 'string' ? txId.trim() : String(txId ?? '').trim();
    if (!normalizedTxId) {
      throw new Error('Transaction ID is required');
    }

    const normalizedOps = normalizeOps(ops);

    this.txId = normalizedTxId;
    this.ops = cloneValue(normalizedOps);
    this.state = 'INIT';
    this.lastVotes = {};
    this.lastDecision = null;
    this.lastPhase = 'BEGIN';
    this.lastRecovery = null;
    this._resetParticipantsState();

    this._appendWal('BEGIN', {
      ops: cloneValue(this.ops),
      participants: Array.from(this.participants.keys()),
    });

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
      throw new Error('Coordinator crashed: run recoverFromWal() before preparing');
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
        shard.lockedOps = cloneValue(this.ops);
        votes[id] = 'VOTE_COMMIT';
      } else if (shard.votePolicy === 'TIMEOUT') {
        shard.state = 'TIMEOUT';
        shard.lastVote = 'TIMEOUT';
        shard.lockedOps = [];
        votes[id] = 'TIMEOUT';
        allReady = false;
      } else {
        shard.state = 'ABORTED';
        shard.lastVote = 'VOTE_ABORT';
        shard.lockedOps = [];
        votes[id] = 'VOTE_ABORT';
        allReady = false;
      }
      shard.lastAck = null;
    }

    this.lastVotes = { ...votes };
    this.state = allReady ? 'PREPARED' : 'ABORT_PENDING';
    this.lastPhase = 'PREPARE';

    this._appendWal(allReady ? 'PREPARE_OK' : 'PREPARE_FAIL', {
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
      throw new Error('No active transaction');
    }
    if (this.crashed) {
      throw new Error('Coordinator crashed: run recoverFromWal() before finalizing');
    }
    if (this.state !== 'PREPARED' && this.state !== 'ABORT_PENDING') {
      throw new Error(`Cannot finalize transaction from state ${this.state}`);
    }

    const acks = {};
    const allVotesCommit = Array.from(this.participants.values()).every(
      (shard) => shard.lastVote === 'VOTE_COMMIT',
    );
    const shouldCommit = this.state === 'PREPARED' && allVotesCommit;

    if (shouldCommit) {
      this._appendWal('COMMIT', {
        decision: 'COMMIT',
        ops: cloneValue(this.ops),
      });

      for (const [id, shard] of this.participants.entries()) {
        shard.state = 'COMMITTED';
        shard.lastAck = 'ACK_COMMIT';
        shard.lockedOps = [];
        acks[id] = 'ACK_COMMIT';
      }

      this.state = 'COMMITTED';
      this.lastDecision = 'COMMIT';
      this.lastPhase = 'COMMIT';

      this._appendWal('COMMIT_END', {
        acks: { ...acks },
      });

      return {
        txId: this.txId,
        decision: 'COMMIT',
        state: this.state,
        acks: { ...acks },
      };
    }

    const abortSources = Object.entries(this.lastVotes)
      .filter(([, vote]) => vote !== 'VOTE_COMMIT')
      .map(([id, vote]) => `${id}:${vote}`);

    this._appendWal('ABORT', {
      decision: 'ABORT',
      reason: abortSources.length ? abortSources.join(', ') : 'VOTE_NOT_UNANIMOUS',
    });

    for (const [id, shard] of this.participants.entries()) {
      shard.state = 'ABORTED';
      shard.lastAck = 'ACK_ABORT';
      shard.lockedOps = [];
      acks[id] = 'ACK_ABORT';
    }

    this.state = 'ABORTED';
    this.lastDecision = 'ABORT';
    this.lastPhase = 'ABORT';

    this._appendWal('ABORT_END', {
      acks: { ...acks },
    });

    return {
      txId: this.txId,
      decision: 'ABORT',
      state: this.state,
      acks: { ...acks },
    };
  }

  simulateCrash(options = {}) {
    const appendCommitRecord = Boolean(options?.appendCommitRecord);
    const reason = String(options?.reason ?? 'SIMULATED_POWER_LOSS').trim() || 'SIMULATED_POWER_LOSS';

    if (appendCommitRecord) {
      if (!this.txId) {
        throw new Error('No active transaction');
      }
      if (this.crashed) {
        throw new Error('Coordinator is already crashed');
      }
      if (this.state !== 'PREPARED') {
        throw new Error(`Cannot append COMMIT decision record from state ${this.state}`);
      }
      this._appendWal('COMMIT', {
        decision: 'COMMIT',
        ops: cloneValue(this.ops),
        simulatedMidPhase: true,
      });
    }

    const preCrashState = this.state;
    this.crashed = true;
    this.lastPhase = 'CRASH';

    if (this.txId || this.wal.length > 0) {
      this._appendWal('CRASH', {
        preCrashState,
        reason: appendCommitRecord ? 'CRASH_AFTER_COMMIT_RECORD_BEFORE_ACK' : reason,
      });
    }

    return {
      crashed: true,
      txId: this.txId,
      preCrashState,
      appendCommitRecord,
      walLength: this.wal.length,
    };
  }

  recoverFromWal() {
    let latestBeginIndex = -1;
    for (let i = this.wal.length - 1; i >= 0; i -= 1) {
      if (this.wal[i]?.type === 'BEGIN' && this.wal[i]?.txId) {
        latestBeginIndex = i;
        break;
      }
    }

    if (latestBeginIndex === -1) {
      this.crashed = false;
      this.txId = null;
      this.ops = [];
      this.state = 'INIT';
      this.lastVotes = {};
      this.lastDecision = null;
      this.lastPhase = 'IDLE';
      this._resetParticipantsState();
      const summary = {
        txId: null,
        recoveredState: 'INIT',
        decision: null,
        reason: 'EMPTY_WAL',
        replayedEntries: 0,
        hadCrash: false,
        idempotent: false,
      };
      this.lastRecovery = { ...summary };
      return summary;
    }

    const beginEntry = this.wal[latestBeginIndex];
    const latestTxId = String(beginEntry.txId);
    const segment = [];
    for (let i = latestBeginIndex; i < this.wal.length; i += 1) {
      const entry = this.wal[i];
      if (entry && entry.txId === latestTxId) {
        segment.push(entry);
      }
    }

    let ops = cloneValue(beginEntry.detail?.ops ?? []);
    let votes = {};
    let hasPrepareOk = false;
    let hasPrepareFail = false;
    let hasCommit = false;
    let hasCommitEnd = false;
    let hasAbort = false;
    let hasAbortEnd = false;
    let hasCrash = false;

    for (const entry of segment) {
      switch (entry.type) {
        case 'BEGIN':
          ops = cloneValue(entry.detail?.ops ?? ops);
          break;
        case 'PREPARE_OK':
          hasPrepareOk = true;
          votes = cloneValue(entry.detail?.votes ?? votes);
          break;
        case 'PREPARE_FAIL':
          hasPrepareFail = true;
          votes = cloneValue(entry.detail?.votes ?? votes);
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
        case 'CRASH':
          hasCrash = true;
          break;
        default:
          break;
      }
    }

    let recoveredState;
    let decision;
    let reason;

    if (hasCommit) {
      recoveredState = 'COMMITTED';
      decision = 'COMMIT';
      reason = hasCommitEnd ? 'DURABLE_COMMIT_CONFIRMED' : 'REDO_COMMIT_FROM_WAL';
    } else if (hasAbort) {
      recoveredState = 'ABORTED';
      decision = 'ABORT';
      reason = hasAbortEnd ? 'DURABLE_ABORT_CONFIRMED' : 'REDO_ABORT_FROM_WAL';
    } else if (hasPrepareFail) {
      recoveredState = 'ABORTED';
      decision = 'ABORT';
      reason = 'PREPARE_FAILED_PRESUMED_ABORT';
    } else if (hasPrepareOk) {
      recoveredState = 'ABORTED';
      decision = 'ABORT';
      reason = 'NO_COMMIT_RECORD_PRESUMED_ABORT';
    } else {
      recoveredState = 'ABORTED';
      decision = 'ABORT';
      reason = 'INCOMPLETE_BEGIN_PRESUMED_ABORT';
    }

    this.txId = latestTxId;
    this.ops = cloneValue(ops);
    this.lastVotes = cloneValue(votes);
    this.state = recoveredState;
    this.lastDecision = decision;
    this.crashed = false;
    this.lastPhase = 'RECOVER';

    const acks = {};
    const ackLabel = recoveredState === 'COMMITTED' ? 'ACK_COMMIT' : 'ACK_ABORT';
    for (const [id, shard] of this.participants.entries()) {
      shard.state = recoveredState;
      shard.lastVote = votes[id] ?? null;
      shard.lastAck = ackLabel;
      shard.lockedOps = [];
      acks[id] = ackLabel;
    }

    let idempotent = false;
    if (recoveredState === 'COMMITTED') {
      if (hasCommitEnd) {
        idempotent = true;
      } else {
        this._appendWal('COMMIT_END', {
          recovered: true,
          reason,
          acks: { ...acks },
        }, latestTxId);
      }
    } else if (hasAbortEnd) {
      idempotent = true;
    } else {
      if (!hasAbort) {
        this._appendWal('ABORT', {
          decision: 'ABORT',
          recovered: true,
          reason,
        }, latestTxId);
      }
      this._appendWal('ABORT_END', {
        recovered: true,
        reason,
        acks: { ...acks },
      }, latestTxId);
    }

    const summary = {
      txId: latestTxId,
      recoveredState,
      decision,
      reason,
      replayedEntries: segment.length,
      hadCrash: hasCrash,
      idempotent,
    };
    this.lastRecovery = { ...summary };
    return summary;
  }

  reset(options = {}) {
    const preserveVotePolicies = options?.preserveVotePolicies !== false;
    this.wal = [];
    this.txId = null;
    this.ops = [];
    this.state = 'INIT';
    this.crashed = false;
    this.lastVotes = {};
    this.lastDecision = null;
    this.lastPhase = 'IDLE';
    this.lastRecovery = null;

    for (const shard of this.participants.values()) {
      shard.state = 'INIT';
      shard.lastVote = null;
      shard.lastAck = null;
      shard.lockedOps = [];
      if (!preserveVotePolicies) {
        shard.votePolicy = 'READY';
      }
    }
    return this.getSnapshot();
  }

  getSnapshot() {
    const committedTxIds = new Set();
    const abortedTxIds = new Set();
    let recoveriesCount = 0;

    for (const entry of this.wal) {
      if (entry.type === 'COMMIT_END' && entry.txId) {
        committedTxIds.add(entry.txId);
      } else if (entry.type === 'ABORT_END' && entry.txId) {
        abortedTxIds.add(entry.txId);
      }
      if (entry.detail?.recovered && (entry.type === 'COMMIT_END' || entry.type === 'ABORT_END')) {
        recoveriesCount += 1;
      }
    }

    return {
      txId: this.txId,
      ops: cloneValue(this.ops),
      state: this.state,
      displayState: this.crashed ? 'CRASHED' : this.state,
      crashed: this.crashed,
      lastVotes: cloneValue(this.lastVotes),
      lastDecision: this.lastDecision,
      lastPhase: this.lastPhase,
      lastRecovery: this.lastRecovery ? cloneValue(this.lastRecovery) : null,
      participants: Array.from(this.participants.values()).map((shard) => cloneValue(shard)),
      wal: cloneValue(this.wal),
      metrics: {
        walEntries: this.wal.length,
        committedCount: committedTxIds.size,
        abortedCount: abortedTxIds.size,
        recoveriesCount,
      },
    };
  }
}

function formatWalDetail(entry) {
  const detail = entry.detail ?? {};
  const parts = [];
  if (Array.isArray(detail.ops) && detail.ops.length > 0) {
    parts.push(`ops=[${detail.ops.join(', ')}]`);
  }
  if (detail.votes && typeof detail.votes === 'object') {
    const voteSummary = Object.entries(detail.votes)
      .map(([id, vote]) => `${id}:${vote}`)
      .join(' · ');
    if (voteSummary) parts.push(voteSummary);
  }
  if (detail.acks && typeof detail.acks === 'object') {
    const ackSummary = Object.entries(detail.acks)
      .map(([id, ack]) => `${id}:${ack}`)
      .join(' · ');
    if (ackSummary) parts.push(ackSummary);
  }
  if (detail.reason) {
    parts.push(`reason=${detail.reason}`);
  }
  if (detail.preCrashState) {
    parts.push(`preCrashState=${detail.preCrashState}`);
  }
  if (detail.simulatedMidPhase) {
    parts.push('flushed-before-power-loss');
  }
  if (detail.recovered) {
    parts.push('written-by-recovery');
  }
  return parts.join('  |  ') || '—';
}

function formatTimestamp(iso) {
  if (!iso) return '--:--:--';
  const match = String(iso).match(/T(\d{2}:\d{2}:\d{2}\.\d{3})/);
  return match ? match[1] : String(iso);
}

function humanizeRecoveryReason(reason) {
  switch (reason) {
    case 'EMPTY_WAL':
      return 'WAL is empty — coordinator restored cleanly to INIT.';
    case 'DURABLE_COMMIT_CONFIRMED':
      return 'COMMIT_END already durable in WAL — idempotent COMMITTED state confirmed.';
    case 'REDO_COMMIT_FROM_WAL':
      return 'Found durable COMMIT record without COMMIT_END — replayed forward to COMMITTED.';
    case 'DURABLE_ABORT_CONFIRMED':
      return 'ABORT_END already durable in WAL — idempotent ABORTED state confirmed.';
    case 'REDO_ABORT_FROM_WAL':
      return 'Found durable ABORT record without ABORT_END — finalized rollback to ABORTED.';
    case 'PREPARE_FAILED_PRESUMED_ABORT':
      return 'PREPARE_FAIL found with no decision — presumed abort applied across all shards.';
    case 'NO_COMMIT_RECORD_PRESUMED_ABORT':
      return 'Crash occurred after PREPARE_OK before COMMIT record — presumed abort guarantees safety.';
    case 'INCOMPLETE_BEGIN_PRESUMED_ABORT':
      return 'Only BEGIN record reached disk before crash — presumed abort rolled back cleanly.';
    default:
      return reason;
  }
}

function mountSimulator() {
  const txIdInput = document.getElementById('tx-id-input');
  const txOpsInput = document.getElementById('tx-ops-input');
  if (!txIdInput || !txOpsInput) return;

  const coord = new EdtechAcademyTwoPhaseCoordinator();
  let txCounter = 2;

  const btnBegin = document.getElementById('btn-begin');
  const btnPrepare = document.getElementById('btn-prepare');
  const btnFinalize = document.getElementById('btn-finalize');
  const btnCrash = document.getElementById('btn-crash');
  const btnCrashAfterCommit = document.getElementById('btn-crash-after-commit');
  const btnRecover = document.getElementById('btn-recover');
  const btnReset = document.getElementById('btn-reset');
  const statusBanner = document.getElementById('status-banner');

  const coordCard = document.getElementById('coordinator-card');
  const coordStateBadge = document.getElementById('coord-state-badge');
  const coordTxId = document.getElementById('coord-tx-id');
  const coordOpsCount = document.getElementById('coord-ops-count');
  const coordWalSeq = document.getElementById('coord-wal-seq');
  const coordDecision = document.getElementById('coord-decision');
  const coordDurability = document.getElementById('coord-durability');

  const arrowPrepare = document.getElementById('arrow-prepare');
  const arrowVote = document.getElementById('arrow-vote');
  const arrowDecision = document.getElementById('arrow-decision');
  const arrowAck = document.getElementById('arrow-ack');
  const phase1Badge = document.getElementById('phase-1-badge');
  const phase2Badge = document.getElementById('phase-2-badge');

  const participantsGrid = document.getElementById('participants-grid');
  const walTimeline = document.getElementById('wal-timeline');
  const metricEntries = document.getElementById('metric-entries');
  const metricCommitted = document.getElementById('metric-committed');
  const metricAborted = document.getElementById('metric-aborted');
  const metricRecoveries = document.getElementById('metric-recoveries');

  let bannerMessage = 'Configure participant vote policies, then click Begin Transaction to write the initial BEGIN record to the WAL.';
  let bannerTone = 'info';

  const setBanner = (message, tone = 'info') => {
    bannerMessage = message;
    bannerTone = tone;
  };

  const parseOpsInput = () =>
    txOpsInput.value
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);

  const setArrowState = (el, stateClass) => {
    if (!el) return;
    el.classList.remove(
      'is-active',
      'is-prepared',
      'is-committed',
      'is-aborted',
      'is-timeout',
      'is-crashed',
      'is-dim',
    );
    if (stateClass) {
      el.classList.add(stateClass);
    }
  };

  const renderArrows = (snap) => {
    const votes = Object.values(snap.lastVotes);
    const hasTimeout = votes.includes('TIMEOUT');
    const hasAbort = votes.includes('VOTE_ABORT');

    if (snap.crashed) {
      setArrowState(arrowPrepare, 'is-dim');
      setArrowState(arrowVote, 'is-dim');
      setArrowState(arrowDecision, 'is-crashed');
      setArrowState(arrowAck, 'is-crashed');
      phase1Badge.textContent = 'FROZEN';
      phase1Badge.className = 'phase-badge badge-crashed';
      phase2Badge.textContent = 'AWAITING WAL RECOVERY';
      phase2Badge.className = 'phase-badge badge-crashed';
      return;
    }

    if (snap.lastPhase === 'IDLE' || !snap.txId) {
      setArrowState(arrowPrepare, '');
      setArrowState(arrowVote, '');
      setArrowState(arrowDecision, '');
      setArrowState(arrowAck, '');
      phase1Badge.textContent = 'IDLE';
      phase1Badge.className = 'phase-badge';
      phase2Badge.textContent = 'IDLE';
      phase2Badge.className = 'phase-badge';
      return;
    }

    if (snap.state === 'INIT') {
      setArrowState(arrowPrepare, 'is-active');
      setArrowState(arrowVote, '');
      setArrowState(arrowDecision, '');
      setArrowState(arrowAck, '');
      phase1Badge.textContent = 'READY TO PREPARE';
      phase1Badge.className = 'phase-badge badge-prepared';
      phase2Badge.textContent = 'WAITING';
      phase2Badge.className = 'phase-badge';
      return;
    }

    if (snap.state === 'PREPARED') {
      setArrowState(arrowPrepare, 'is-prepared');
      setArrowState(arrowVote, 'is-committed');
      setArrowState(arrowDecision, 'is-active');
      setArrowState(arrowAck, '');
      phase1Badge.textContent = 'ALL VOTE_COMMIT';
      phase1Badge.className = 'phase-badge badge-committed';
      phase2Badge.textContent = 'READY TO COMMIT';
      phase2Badge.className = 'phase-badge badge-prepared';
      return;
    }

    if (snap.state === 'ABORT_PENDING') {
      setArrowState(arrowPrepare, 'is-prepared');
      setArrowState(arrowVote, hasTimeout && !hasAbort ? 'is-timeout' : 'is-aborted');
      setArrowState(arrowDecision, 'is-aborted');
      setArrowState(arrowAck, '');
      phase1Badge.textContent = hasTimeout && !hasAbort ? 'TIMEOUT DETECTED' : 'ABORT VOTE RECEIVED';
      phase1Badge.className = 'phase-badge badge-aborted';
      phase2Badge.textContent = 'READY TO ABORT';
      phase2Badge.className = 'phase-badge badge-aborted';
      return;
    }

    if (snap.state === 'COMMITTED') {
      setArrowState(arrowPrepare, 'is-committed');
      setArrowState(arrowVote, 'is-committed');
      setArrowState(arrowDecision, 'is-committed');
      setArrowState(arrowAck, 'is-committed');
      phase1Badge.textContent = snap.lastPhase === 'RECOVER' ? 'REPLAYED' : 'UNANIMOUS READY';
      phase1Badge.className = 'phase-badge badge-committed';
      phase2Badge.textContent = snap.lastPhase === 'RECOVER' ? 'REDO COMMITTED' : 'GLOBAL_COMMIT ACKED';
      phase2Badge.className = 'phase-badge badge-committed';
      return;
    }

    // ABORTED
    setArrowState(arrowPrepare, snap.lastPhase === 'RECOVER' ? 'is-dim' : 'is-prepared');
    setArrowState(arrowVote, hasTimeout ? 'is-timeout' : hasAbort ? 'is-aborted' : 'is-dim');
    setArrowState(arrowDecision, 'is-aborted');
    setArrowState(arrowAck, 'is-aborted');
    phase1Badge.textContent = snap.lastPhase === 'RECOVER' ? 'INCOMPLETE / REPLAYED' : 'ABORT TRIGGERED';
    phase1Badge.className = 'phase-badge badge-aborted';
    phase2Badge.textContent = snap.lastPhase === 'RECOVER' ? 'PRESUMED ABORT' : 'GLOBAL_ABORT ACKED';
    phase2Badge.className = 'phase-badge badge-aborted';
  };

  const renderParticipants = (snap) => {
    const cards = snap.participants.map((shard) => {
      const card = document.createElement('article');
      card.className = `shard-card state-${shard.state.toLowerCase()}`;
      card.dataset.shardId = shard.id;

      const head = document.createElement('div');
      head.className = 'shard-head';

      const titleWrap = document.createElement('div');
      const title = document.createElement('h3');
      title.className = 'shard-name';
      title.textContent = shard.label;
      const role = document.createElement('p');
      role.className = 'shard-role';
      role.textContent = `${shard.role} · ${shard.id}`;
      titleWrap.append(title, role);

      const statePill = document.createElement('span');
      statePill.className = `state-pill pill-${shard.state.toLowerCase()}`;
      statePill.textContent = shard.state;
      head.append(titleWrap, statePill);

      const meta = document.createElement('div');
      meta.className = 'shard-meta';

      const voteRow = document.createElement('div');
      voteRow.className = 'meta-kv';
      const voteKey = document.createElement('span');
      voteKey.textContent = 'Last Vote';
      const voteVal = document.createElement('code');
      voteVal.textContent = shard.lastVote ?? '—';
      voteRow.append(voteKey, voteVal);

      const ackRow = document.createElement('div');
      ackRow.className = 'meta-kv';
      const ackKey = document.createElement('span');
      ackKey.textContent = 'Last ACK';
      const ackVal = document.createElement('code');
      ackVal.textContent = shard.lastAck ?? '—';
      ackRow.append(ackKey, ackVal);

      const lockRow = document.createElement('div');
      lockRow.className = 'meta-kv';
      const lockKey = document.createElement('span');
      lockKey.textContent = 'Row Locks';
      const lockVal = document.createElement('code');
      lockVal.textContent = shard.lockedOps.length > 0 ? `HELD (${shard.lockedOps.length})` : 'RELEASED';
      lockRow.append(lockKey, lockVal);

      meta.append(voteRow, ackRow, lockRow);

      const toggleGroup = document.createElement('div');
      toggleGroup.className = 'vote-toggle-group';
      toggleGroup.setAttribute('role', 'group');
      toggleGroup.setAttribute('aria-label', `${shard.label} vote policy`);

      ['READY', 'ABORT', 'TIMEOUT'].forEach((policy) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `vote-btn vote-${policy.toLowerCase()}`;
        btn.textContent = policy === 'READY' ? 'Ready' : policy === 'ABORT' ? 'Abort' : 'Timeout';
        const isActive = shard.votePolicy === policy;
        btn.classList.toggle('is-selected', isActive);
        btn.setAttribute('aria-pressed', String(isActive));
        btn.addEventListener('click', () => {
          coord.setParticipantVote(shard.id, policy);
          setBanner(
            `Set ${shard.label} (${shard.id}) next prepare vote policy to ${policy}.`,
            policy === 'READY' ? 'info' : 'warn',
          );
          render();
        });
        toggleGroup.appendChild(btn);
      });

      const toggleLabel = document.createElement('div');
      toggleLabel.className = 'toggle-label';
      toggleLabel.textContent = 'Next Prepare Vote Policy';

      card.append(head, meta, toggleLabel, toggleGroup);
      return card;
    });

    participantsGrid.replaceChildren(...cards);
  };

  const renderWal = (snap) => {
    metricEntries.textContent = String(snap.metrics.walEntries);
    metricCommitted.textContent = String(snap.metrics.committedCount);
    metricAborted.textContent = String(snap.metrics.abortedCount);
    metricRecoveries.textContent = String(snap.metrics.recoveriesCount);

    if (snap.wal.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'wal-empty';
      empty.textContent = 'Write-Ahead Log is empty. Start a transaction to append the first durable BEGIN record.';
      walTimeline.replaceChildren(empty);
      return;
    }

    const items = [...snap.wal].reverse().map((entry) => {
      const row = document.createElement('li');
      row.className = `wal-entry wal-${entry.type.toLowerCase()}`;

      const marker = document.createElement('span');
      marker.className = 'wal-dot';
      marker.setAttribute('aria-hidden', 'true');

      const body = document.createElement('div');
      body.className = 'wal-body';

      const top = document.createElement('div');
      top.className = 'wal-top';

      const seq = document.createElement('code');
      seq.className = 'wal-seq';
      seq.textContent = `#${String(entry.seq).padStart(2, '0')}`;

      const typeBadge = document.createElement('span');
      typeBadge.className = `wal-type type-${entry.type.toLowerCase()}`;
      typeBadge.textContent = entry.type;

      const txTag = document.createElement('code');
      txTag.className = 'wal-tx';
      txTag.textContent = entry.txId ?? '—';

      const time = document.createElement('span');
      time.className = 'wal-time';
      time.textContent = formatTimestamp(entry.timestamp);

      top.append(seq, typeBadge, txTag, time);

      const detail = document.createElement('p');
      detail.className = 'wal-detail';
      detail.textContent = formatWalDetail(entry);

      body.append(top, detail);
      row.append(marker, body);
      return row;
    });

    walTimeline.replaceChildren(...items);
  };

  const render = () => {
    const snap = coord.getSnapshot();
    const displayKey = snap.displayState.toLowerCase();

    statusBanner.textContent = bannerMessage;
    statusBanner.className = `status-banner tone-${bannerTone}`;

    coordCard.className = `coordinator-card state-${displayKey}`;
    coordStateBadge.className = `state-pill pill-${displayKey}`;
    coordStateBadge.textContent = snap.displayState;
    coordTxId.textContent = snap.txId ?? '—';
    coordOpsCount.textContent = `${snap.ops.length} op${snap.ops.length === 1 ? '' : 's'}`;
    coordWalSeq.textContent = snap.wal.length ? `#${String(snap.wal.length).padStart(2, '0')}` : '—';
    coordDecision.textContent = snap.crashed ? 'SUSPENDED' : snap.lastDecision ?? 'PENDING';
    coordDurability.textContent = snap.crashed
      ? `Pre-crash: ${snap.state}`
      : snap.lastRecovery
        ? snap.lastRecovery.reason
        : 'WAL Synced';

    const canBegin = !snap.crashed && (snap.lastPhase === 'IDLE' || snap.state === 'COMMITTED' || snap.state === 'ABORTED' || snap.state === 'INIT');
    const canPrepare = !snap.crashed && Boolean(snap.txId) && snap.state === 'INIT';
    const canFinalize = !snap.crashed && (snap.state === 'PREPARED' || snap.state === 'ABORT_PENDING');
    const canCrashAfterCommit = !snap.crashed && snap.state === 'PREPARED';

    btnBegin.disabled = !canBegin;
    btnPrepare.disabled = !canPrepare;
    btnFinalize.disabled = !canFinalize;
    btnFinalize.textContent = snap.state === 'ABORT_PENDING' ? '3. Broadcast Abort' : '3. Commit / Abort';
    btnCrash.disabled = snap.crashed;
    btnCrashAfterCommit.disabled = !canCrashAfterCommit;
    btnRecover.disabled = !snap.crashed && snap.wal.length === 0;

    renderArrows(snap);
    renderParticipants(snap);
    renderWal(snap);
  };

  document.querySelectorAll('.preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const preset = SCENARIO_PRESETS[btn.dataset.preset];
      if (!preset) return;
      txIdInput.value = `${preset.txId.replace(/\d+$/, '')}${String(txCounter).padStart(2, '0')}`;
      txOpsInput.value = preset.ops.join('\n');
      txCounter += 1;
      setBanner(`Loaded preset payload "${btn.textContent.trim()}". Click Begin Transaction to start.`, 'info');
      render();
    });
  });

  btnBegin.addEventListener('click', () => {
    try {
      const ops = parseOpsInput();
      const result = coord.beginTransaction(txIdInput.value, ops);
      setBanner(`Transaction ${result.txId} begun with ${result.ops.length} operation(s). BEGIN record flushed to WAL.`, 'info');
    } catch (err) {
      setBanner(err.message, 'error');
    }
    render();
  });

  btnPrepare.addEventListener('click', () => {
    try {
      const result = coord.runPreparePhase();
      if (result.allReady) {
        setBanner(`Phase 1 complete: all ${coord.participants.size} shards voted VOTE_COMMIT. Locks held in PREPARED state — choose Commit or simulate a crash!`, 'warn');
      } else {
        setBanner(`Phase 1 failed: at least one shard voted ABORT or TIMEOUT. Coordinator entered ABORT_PENDING to protect atomicity.`, 'error');
      }
    } catch (err) {
      setBanner(err.message, 'error');
    }
    render();
  });

  btnFinalize.addEventListener('click', () => {
    try {
      const result = coord.runCommitOrAbort();
      if (result.decision === 'COMMIT') {
        setBanner(`Phase 2 complete: GLOBAL_COMMIT broadcast and acknowledged by all shards. ${result.txId} is durably COMMITTED.`, 'success');
      } else {
        setBanner(`Phase 2 complete: GLOBAL_ABORT broadcast across all shards — zero partial commits applied. ${result.txId} is ABORTED.`, 'error');
      }
    } catch (err) {
      setBanner(err.message, 'error');
    }
    render();
  });

  btnCrash.addEventListener('click', () => {
    try {
      const crash = coord.simulateCrash();
      setBanner(
        `Coordinator crashed from state ${crash.preCrashState}! All active commands halted. Run "Recover from WAL" to replay the durable log.`,
        'error',
      );
    } catch (err) {
      setBanner(err.message, 'error');
    }
    render();
  });

  btnCrashAfterCommit.addEventListener('click', () => {
    try {
      coord.simulateCrash({ appendCommitRecord: true });
      setBanner(
        'Flushed COMMIT decision record to WAL, then simulated power loss before sending ACKs! Run "Recover from WAL" to observe deterministic redo recovery to COMMITTED.',
        'warn',
      );
    } catch (err) {
      setBanner(err.message, 'error');
    }
    render();
  });

  btnRecover.addEventListener('click', () => {
    try {
      const recovery = coord.recoverFromWal();
      const tone = recovery.recoveredState === 'COMMITTED' ? 'success' : 'info';
      const suffix = recovery.idempotent ? ' (idempotent re-check — no new WAL entries written)' : '';
      setBanner(
        `Recovered ${recovery.txId ?? 'coordinator'} → ${recovery.recoveredState}. ${humanizeRecoveryReason(recovery.reason)}${suffix}`,
        tone,
      );
    } catch (err) {
      setBanner(err.message, 'error');
    }
    render();
  });

  btnReset.addEventListener('click', () => {
    coord.reset({ preserveVotePolicies: true });
    setBanner('Simulator reset. WAL cleared while keeping participant vote policies ready for the next run.', 'info');
    render();
  });

  render();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountSimulator, { once: true });
  } else {
    mountSimulator();
  }
}

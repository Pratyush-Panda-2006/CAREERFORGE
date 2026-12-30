/**
 * Aetheria Studio — Distributed Two-Phase Commit (2PC) & WAL Recovery Simulator
 * Isolated Showcase Module for CAREERFORGE (Issue #7896)
 *
 * Implements a strict 2PC transaction coordinator with:
 *  - Phase 1 (Prepare / Vote-Commit / Vote-Abort / Timeout)
 *  - Phase 2 (Atomic Commit / Abort with durable decision-before-broadcast)
 *  - Append-only Write-Ahead Log (WAL) and deterministic, idempotent crash recovery
 *  - Presumed-Abort semantics for incomplete transactions lacking a durable COMMIT
 */

export const VALID_VOTE_POLICIES = Object.freeze(['READY', 'ABORT', 'TIMEOUT']);

const VOTE_POLICY_SET = new Set(VALID_VOTE_POLICIES);

export const DEFAULT_SHARD_DEFS = Object.freeze([
  Object.freeze({
    id: 'design-tokens',
    label: 'Design Tokens',
    role: 'Brand System Store',
  }),
  Object.freeze({
    id: 'cms-content',
    label: 'CMS Content',
    role: 'Headless Copy & Media',
  }),
  Object.freeze({
    id: 'edge-cdn',
    label: 'Edge CDN',
    role: 'Global Asset Manifest',
  }),
  Object.freeze({
    id: 'billing-ledger',
    label: 'Billing Ledger',
    role: 'Milestone Invoice Log',
  }),
]);

const DEFAULT_PARTICIPANTS = DEFAULT_SHARD_DEFS.map((shard) => shard.id);
const DEFAULT_SHARD_BY_ID = new Map(DEFAULT_SHARD_DEFS.map((shard) => [shard.id, shard]));

export const SCENARIO_PRESETS = Object.freeze({
  launch: Object.freeze({
    txId: 'tx-launch-2026-01',
    ops: Object.freeze([
      'publish-tokens:client-nova:v3.2',
      'activate-cms-release:landing-2026-q4',
      'promote-cdn-manifest:sha256-9a4e1c',
      'record-invoice-milestone:inv-2026-104:4800',
    ]),
  }),
  rebrand: Object.freeze({
    txId: 'tx-rebrand-2026-08',
    ops: Object.freeze([
      'update-type-scale:space-grotesk-v4',
      'swap-hero-media:collection-obsidian',
      'purge-cdn-tags:brand-kit,nav-assets',
      'post-retainer-revision:acct-882:rev-8',
    ]),
  }),
  rollback: Object.freeze({
    txId: 'tx-rollback-2026-12',
    ops: Object.freeze([
      'restore-token-snapshot:client-nova:v3.1',
      'revert-cms-release:landing-2026-q3',
      'pin-cdn-manifest:sha256-4f2b0d',
      'issue-credit-memo:cm-2026-012:1200',
    ]),
  }),
});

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

function normalizeParticipantDescriptor(entry) {
  if (entry && typeof entry === 'object') {
    const id = String(entry.id ?? '').trim();
    if (!id) {
      throw new RangeError('Participant shard ID must be a non-empty string.');
    }
    const preset = DEFAULT_SHARD_BY_ID.get(id);
    return {
      id,
      label: String(entry.label ?? preset?.label ?? id).trim() || id,
      role: String(entry.role ?? preset?.role ?? 'Participant Shard').trim() || 'Participant Shard',
    };
  }

  const id = String(entry ?? '').trim();
  if (!id) {
    throw new RangeError('Participant shard ID must be a non-empty string.');
  }
  const preset = DEFAULT_SHARD_BY_ID.get(id);
  return {
    id,
    label: preset?.label ?? id,
    role: preset?.role ?? 'Participant Shard',
  };
}

function normalizeVotePolicy(vote) {
  if (typeof vote !== 'string') {
    throw new RangeError('Vote policy must be READY, ABORT, or TIMEOUT.');
  }
  const normalized = vote.trim().toUpperCase();
  if (!VOTE_POLICY_SET.has(normalized)) {
    throw new RangeError(`Invalid vote policy "${vote}". Expected READY, ABORT, or TIMEOUT.`);
  }
  return normalized;
}

function normalizeOps(ops) {
  if (Array.isArray(ops)) {
    const cleaned = ops
      .map((item) => (typeof item === 'string' ? item.trim() : cloneValue(item)))
      .filter((item) => item !== '' && item !== null && item !== undefined);
    if (cleaned.length === 0) {
      throw new RangeError('At least one transaction operation is required.');
    }
    return cleaned;
  }

  if (typeof ops === 'string') {
    const trimmed = ops.trim();
    if (!trimmed) {
      throw new RangeError('At least one transaction operation is required.');
    }
    return [trimmed];
  }

  if (ops && typeof ops === 'object') {
    return [cloneValue(ops)];
  }

  throw new RangeError('At least one transaction operation is required.');
}

/**
 * Parse a UI payload string into an operations array.
 * Accepts a JSON array, a JSON object, or newline-separated operation strings.
 * @param {string} raw
 * @returns {Array<string|object>}
 */
export function parseOperationsPayload(raw) {
  if (typeof raw !== 'string') {
    throw new RangeError('Transaction payload must be text.');
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new RangeError('Enter a JSON array or at least one operation line.');
  }

  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      throw new SyntaxError('Invalid JSON payload. Provide valid JSON or plain operation lines.');
    }
    if (Array.isArray(parsed)) {
      return normalizeOps(parsed);
    }
    if (parsed && typeof parsed === 'object') {
      return [parsed];
    }
    throw new RangeError('JSON payload must be an array or object.');
  }

  const lines = trimmed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  return normalizeOps(lines);
}

/**
 * Core Distributed Two-Phase Commit (2PC) Transaction Coordinator.
 */
export class AgencyStudioTwoPhaseCoordinator {
  /**
   * @param {Array<string|{id:string,label?:string,role?:string}>} [participants]
   * @param {{ clock?: () => string, wal?: Array<object>, onPersist?: (wal: Array<object>) => void }} [options]
   */
  constructor(participants = DEFAULT_PARTICIPANTS, options = {}) {
    if (!Array.isArray(participants) || participants.length === 0) {
      throw new RangeError('At least one participant shard is required.');
    }

    this.participants = new Map();
    for (const rawEntry of participants) {
      const descriptor = normalizeParticipantDescriptor(rawEntry);
      if (this.participants.has(descriptor.id)) {
        throw new RangeError(`Duplicate participant shard ID: ${descriptor.id}`);
      }
      this.participants.set(descriptor.id, {
        id: descriptor.id,
        label: descriptor.label,
        role: descriptor.role,
        votePolicy: 'READY',
        state: 'INIT',
        lastVote: null,
        lastAck: null,
        lockedOps: [],
      });
    }

    this._clock = typeof options.clock === 'function' ? options.clock : () => new Date().toISOString();
    this._onPersist = typeof options.onPersist === 'function' ? options.onPersist : null;

    if (options.wal !== undefined && !Array.isArray(options.wal)) {
      throw new RangeError('Initial WAL must be an array of log entries.');
    }

    this.wal = Array.isArray(options.wal) ? cloneValue(options.wal) : [];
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
      timestamp: this._clock(),
      detail: cloneValue(detail),
    };
    this.wal.push(entry);
    if (this._onPersist) {
      this._onPersist(cloneValue(this.wal));
    }
    return cloneValue(entry);
  }

  _resetParticipantRuntimeState() {
    for (const shard of this.participants.values()) {
      shard.state = 'INIT';
      shard.lastVote = null;
      shard.lastAck = null;
      shard.lockedOps = [];
    }
  }

  _assertNotCrashed() {
    if (this.crashed) {
      throw new Error('Coordinator crashed; call recoverFromWal() before resuming operations.');
    }
  }

  /**
   * Configure the simulated vote response for a participant shard.
   * @param {string} participantId
   * @param {'READY'|'ABORT'|'TIMEOUT'|string} vote
   * @returns {string}
   */
  setParticipantVote(participantId, vote) {
    const shard = this.participants.get(participantId);
    if (!shard) {
      throw new Error(`Unknown participant shard: ${participantId}`);
    }
    const normalized = normalizeVotePolicy(vote);
    shard.votePolicy = normalized;
    return normalized;
  }

  /**
   * Begin a new 2PC transaction and durably record BEGIN in the WAL.
   * @param {string} txId
   * @param {Array<string|object>|string|object} ops
   */
  beginTransaction(txId, ops) {
    this._assertNotCrashed();

    if (this.state === 'PREPARED' || this.state === 'ABORT_PENDING') {
      throw new Error(
        `Cannot begin a new transaction while ${this.txId} is in flight (${this.state}).`,
      );
    }

    if (typeof txId !== 'string' || !txId.trim()) {
      throw new RangeError('Transaction ID is required.');
    }

    const cleanTxId = txId.trim();
    const normalizedOps = normalizeOps(ops);

    this._resetParticipantRuntimeState();
    this.txId = cleanTxId;
    this.ops = normalizedOps;
    this.state = 'INIT';
    this.lastVotes = {};
    this.lastDecision = null;
    this.lastPhase = 'BEGIN';
    this.lastRecovery = null;

    const entry = this._appendWal('BEGIN', {
      ops: normalizedOps,
      participants: Array.from(this.participants.keys()),
    });

    return {
      txId: this.txId,
      state: this.state,
      ops: cloneValue(this.ops),
      walSeq: entry.seq,
    };
  }

  /**
   * Phase 1 (Prepare): solicit Prepare votes from all participant shards.
   * Optional voteOverrides maps shardId -> READY | ABORT | TIMEOUT without altering saved policies.
   * @param {Record<string, string>|null} [voteOverrides=null]
   */
  runPreparePhase(voteOverrides = null) {
    this._assertNotCrashed();

    if (!this.txId) {
      throw new Error('No active transaction. Call beginTransaction() first.');
    }
    if (this.state !== 'INIT') {
      throw new Error(`Cannot run prepare phase from state ${this.state}.`);
    }

    let validatedOverrides = null;
    if (voteOverrides !== null && voteOverrides !== undefined) {
      if (typeof voteOverrides !== 'object' || Array.isArray(voteOverrides)) {
        throw new RangeError('Vote overrides must be a plain object mapping shard IDs to votes.');
      }
      validatedOverrides = new Map();
      for (const [shardId, rawVote] of Object.entries(voteOverrides)) {
        if (!this.participants.has(shardId)) {
          throw new Error(`Unknown participant shard in vote overrides: ${shardId}`);
        }
        validatedOverrides.set(shardId, normalizeVotePolicy(rawVote));
      }
    }

    const votes = {};
    const blockingShards = [];
    let allReady = true;

    for (const shard of this.participants.values()) {
      const policy = validatedOverrides?.get(shard.id) ?? shard.votePolicy;
      if (policy === 'READY') {
        shard.state = 'PREPARED';
        shard.lastVote = 'VOTE_COMMIT';
        shard.lockedOps = cloneValue(this.ops);
        votes[shard.id] = 'VOTE_COMMIT';
      } else if (policy === 'ABORT') {
        shard.state = 'ABORTED';
        shard.lastVote = 'VOTE_ABORT';
        shard.lockedOps = [];
        votes[shard.id] = 'VOTE_ABORT';
        blockingShards.push(`${shard.id}:VOTE_ABORT`);
        allReady = false;
      } else {
        shard.state = 'TIMEOUT';
        shard.lastVote = 'TIMEOUT';
        shard.lockedOps = [];
        votes[shard.id] = 'TIMEOUT';
        blockingShards.push(`${shard.id}:TIMEOUT`);
        allReady = false;
      }
    }

    this.state = allReady ? 'PREPARED' : 'ABORT_PENDING';
    this.lastVotes = cloneValue(votes);
    this.lastPhase = 'PREPARE';

    const walType = allReady ? 'PREPARE_OK' : 'PREPARE_FAIL';
    const entry = this._appendWal(walType, {
      votes,
      blockingShards,
    });

    return {
      txId: this.txId,
      state: this.state,
      allReady,
      votes: cloneValue(votes),
      blockingShards,
      walSeq: entry.seq,
    };
  }

  /**
   * Phase 2 (Commit or Abort): force-write the coordinator decision to WAL
   * before broadcasting the decision to all participants and collecting ACKs.
   */
  runCommitOrAbort() {
    this._assertNotCrashed();

    if (!this.txId) {
      throw new Error('No active transaction. Call beginTransaction() first.');
    }
    if (this.state !== 'PREPARED' && this.state !== 'ABORT_PENDING') {
      throw new Error(`Cannot finalize transaction from state ${this.state}.`);
    }

    const shouldCommit = this.state === 'PREPARED';
    const decision = shouldCommit ? 'COMMIT' : 'ABORT';
    const blockingShards = Object.entries(this.lastVotes)
      .filter(([, vote]) => vote !== 'VOTE_COMMIT')
      .map(([shardId, vote]) => `${shardId}:${vote}`);
    const reason = shouldCommit
      ? 'UNANIMOUS_VOTE_COMMIT'
      : `BLOCKED_BY:${blockingShards.join(',') || 'UNKNOWN'}`;

    // Durable decision record MUST precede participant notifications.
    const decisionEntry = this._appendWal(decision, {
      reason,
      votes: this.lastVotes,
      ...(shouldCommit ? {} : { blockingShards }),
    });

    const targetState = shouldCommit ? 'COMMITTED' : 'ABORTED';
    const ackLabel = shouldCommit ? 'ACK_COMMIT' : 'ACK_ABORT';
    const acks = {};

    for (const shard of this.participants.values()) {
      shard.state = targetState;
      shard.lastAck = ackLabel;
      shard.lockedOps = [];
      acks[shard.id] = ackLabel;
    }

    const endType = shouldCommit ? 'COMMIT_END' : 'ABORT_END';
    const endEntry = this._appendWal(endType, { acks });

    this.state = targetState;
    this.lastDecision = decision;
    this.lastPhase = decision;

    return {
      txId: this.txId,
      decision,
      state: this.state,
      acks,
      reason,
      decisionWalSeq: decisionEntry.seq,
      walSeq: endEntry.seq,
    };
  }

  /**
   * Simulate an abrupt coordinator crash.
   * Optionally force-writes COMMIT or ABORT right before power loss to model
   * a crash between durable decision logging and Phase 2 broadcast.
   * @param {{ appendCommitRecord?: boolean, appendAbortRecord?: boolean }} [options]
   */
  simulateCrash(options = {}) {
    if (this.crashed) {
      throw new Error('Coordinator is already crashed.');
    }

    const { appendCommitRecord = false, appendAbortRecord = false } = options;
    if (appendCommitRecord && appendAbortRecord) {
      throw new RangeError('Cannot append both COMMIT and ABORT records during crash simulation.');
    }

    let appendedRecord = null;
    if (appendCommitRecord) {
      if (!this.txId) {
        throw new Error('No active transaction to commit before crash.');
      }
      if (this.state !== 'PREPARED') {
        throw new Error(`Cannot append COMMIT record from state ${this.state}; transaction must be PREPARED.`);
      }
      appendedRecord = this._appendWal('COMMIT', {
        reason: 'UNANIMOUS_VOTE_COMMIT',
        votes: this.lastVotes,
        crashedBeforeBroadcast: true,
      });
    } else if (appendAbortRecord) {
      if (!this.txId) {
        throw new Error('No active transaction to abort before crash.');
      }
      if (this.state !== 'ABORT_PENDING') {
        throw new Error(
          `Cannot append ABORT record from state ${this.state}; transaction must be ABORT_PENDING.`,
        );
      }
      const blockingShards = Object.entries(this.lastVotes)
        .filter(([, vote]) => vote !== 'VOTE_COMMIT')
        .map(([shardId, vote]) => `${shardId}:${vote}`);
      appendedRecord = this._appendWal('ABORT', {
        reason: `BLOCKED_BY:${blockingShards.join(',') || 'UNKNOWN'}`,
        votes: this.lastVotes,
        blockingShards,
        crashedBeforeBroadcast: true,
      });
    }

    const previousState = this.state;
    this.crashed = true;
    this.lastPhase = 'CRASHED';

    return {
      txId: this.txId,
      state: 'CRASHED',
      previousState,
      appendedRecord,
      walLength: this.wal.length,
    };
  }

  /**
   * Deterministically and idempotently recover coordinator and participant
   * state solely from the durable Write-Ahead Log (latest BEGIN segment).
   * @param {Array<object>} [externalWal]
   */
  recoverFromWal(externalWal) {
    if (externalWal !== undefined) {
      if (!Array.isArray(externalWal)) {
        throw new RangeError('External WAL must be an array of log entries.');
      }
      this.wal = cloneValue(externalWal);
      if (this._onPersist) {
        this._onPersist(cloneValue(this.wal));
      }
    }

    this.crashed = false;
    this.txId = null;
    this.ops = [];
    this.lastVotes = {};
    this.lastDecision = null;
    this._resetParticipantRuntimeState();

    if (this.wal.length === 0) {
      this.state = 'INIT';
      this.lastPhase = 'IDLE';
      const result = {
        txId: null,
        recoveredState: 'INIT',
        decision: null,
        reason: 'EMPTY_WAL',
        idempotent: true,
        appendedRecords: [],
      };
      this.lastRecovery = cloneValue(result);
      return result;
    }

    let lastBeginIndex = -1;
    for (let i = this.wal.length - 1; i >= 0; i -= 1) {
      if (this.wal[i]?.type === 'BEGIN') {
        lastBeginIndex = i;
        break;
      }
    }

    if (lastBeginIndex === -1) {
      this.state = 'INIT';
      this.lastPhase = 'IDLE';
      const result = {
        txId: null,
        recoveredState: 'INIT',
        decision: null,
        reason: 'NO_BEGIN_RECORD',
        idempotent: true,
        appendedRecords: [],
      };
      this.lastRecovery = cloneValue(result);
      return result;
    }

    const beginEntry = this.wal[lastBeginIndex];
    const txId = beginEntry.txId ?? null;
    const segment = this.wal
      .slice(lastBeginIndex)
      .filter((entry) => entry && entry.txId === txId);

    this.txId = txId;
    this.ops = cloneValue(Array.isArray(beginEntry.detail?.ops) ? beginEntry.detail.ops : []);

    let hasPrepareOk = false;
    let hasPrepareFail = false;
    let hasCommit = false;
    let hasCommitEnd = false;
    let hasAbort = false;
    let hasAbortEnd = false;

    for (const entry of segment) {
      switch (entry.type) {
        case 'PREPARE_OK':
          hasPrepareOk = true;
          if (entry.detail?.votes && typeof entry.detail.votes === 'object') {
            this.lastVotes = cloneValue(entry.detail.votes);
          }
          break;
        case 'PREPARE_FAIL':
          hasPrepareFail = true;
          if (entry.detail?.votes && typeof entry.detail.votes === 'object') {
            this.lastVotes = cloneValue(entry.detail.votes);
          }
          break;
        case 'COMMIT':
          hasCommit = true;
          break;
        case 'COMMIT_END':
          hasCommitEnd = true;
          break;
        case 'ABORT':
          hasAbort = true;
          break;
        case 'ABORT_END':
          hasAbortEnd = true;
          break;
        default:
          break;
      }
    }

    const appendedRecords = [];
    let recoveredState;
    let decision;
    let reason;
    let idempotent = false;

    if (hasCommit) {
      recoveredState = 'COMMITTED';
      decision = 'COMMIT';
      if (hasCommitEnd) {
        reason = 'ALREADY_COMMITTED';
        idempotent = true;
      } else {
        reason = 'REDO_COMMIT_FROM_WAL';
        const acks = {};
        for (const id of this.participants.keys()) {
          acks[id] = 'ACK_COMMIT';
        }
        appendedRecords.push(this._appendWal('COMMIT_END', { acks, recovered: true }, txId));
      }
    } else if (hasAbort) {
      recoveredState = 'ABORTED';
      decision = 'ABORT';
      if (hasAbortEnd) {
        reason = 'ALREADY_ABORTED';
        idempotent = true;
      } else {
        reason = 'REDO_ABORT_FROM_WAL';
        const acks = {};
        for (const id of this.participants.keys()) {
          acks[id] = 'ACK_ABORT';
        }
        appendedRecords.push(this._appendWal('ABORT_END', { acks, recovered: true }, txId));
      }
    } else {
      // Presumed Abort invariant: without a durable COMMIT decision, abort safely.
      recoveredState = 'ABORTED';
      decision = 'ABORT';
      if (hasPrepareFail) {
        reason = 'PREPARE_FAILED_PRESUMED_ABORT';
      } else if (hasPrepareOk) {
        reason = 'NO_COMMIT_RECORD_PRESUMED_ABORT';
      } else {
        reason = 'INCOMPLETE_BEGIN_PRESUMED_ABORT';
      }
      const acks = {};
      for (const id of this.participants.keys()) {
        acks[id] = 'ACK_ABORT';
      }
      appendedRecords.push(
        this._appendWal('ABORT', { reason, recovered: true, votes: this.lastVotes }, txId),
      );
      appendedRecords.push(
        this._appendWal('ABORT_END', { acks, recovered: true }, txId),
      );
    }

    const finalAck = decision === 'COMMIT' ? 'ACK_COMMIT' : 'ACK_ABORT';
    for (const shard of this.participants.values()) {
      shard.lastVote = this.lastVotes[shard.id] ?? null;
      shard.state = recoveredState;
      shard.lastAck = finalAck;
      shard.lockedOps = [];
    }

    this.state = recoveredState;
    this.lastDecision = decision;
    this.lastPhase = 'RECOVERED';

    const result = {
      txId,
      recoveredState,
      decision,
      reason,
      idempotent,
      appendedRecords,
    };
    this.lastRecovery = cloneValue(result);
    return result;
  }

  /**
   * Reset coordinator state and WAL. Vote policies are preserved by default.
   * @param {{ preserveVotePolicies?: boolean }} [options]
   */
  reset({ preserveVotePolicies = true } = {}) {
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

    if (this._onPersist) {
      this._onPersist([]);
    }
  }

  /**
   * Return a defensively cloned snapshot of the coordinator and all shards.
   */
  getSnapshot() {
    return {
      txId: this.txId,
      ops: cloneValue(this.ops),
      state: this.state,
      displayState: this.crashed ? 'CRASHED' : this.state,
      crashed: this.crashed,
      lastPhase: this.lastPhase,
      lastDecision: this.lastDecision,
      lastVotes: cloneValue(this.lastVotes),
      lastRecovery: cloneValue(this.lastRecovery),
      participants: Array.from(this.participants.values(), (shard) => cloneValue(shard)),
      wal: cloneValue(this.wal),
    };
  }
}

/* ============================================================================
 * Browser UI Controller (only activates when mounted inside the showcase HTML)
 * ============================================================================ */

function formatStateLabel(state) {
  switch (state) {
    case 'INIT':
      return 'Init';
    case 'PREPARED':
      return 'Prepared';
    case 'ABORT_PENDING':
      return 'Abort Pending';
    case 'COMMITTED':
      return 'Committed';
    case 'ABORTED':
      return 'Aborted';
    case 'TIMEOUT':
      return 'Timeout';
    case 'CRASHED':
      return 'Crashed';
    default:
      return String(state ?? 'Init');
  }
}

function summarizeWalDetail(entry) {
  const detail = entry.detail;
  if (!detail || typeof detail !== 'object') {
    return '';
  }

  const parts = [];
  if (Array.isArray(detail.ops) && detail.ops.length > 0) {
    parts.push(`ops: ${JSON.stringify(detail.ops)}`);
  }
  if (detail.votes && typeof detail.votes === 'object' && Object.keys(detail.votes).length > 0) {
    const voteSummary = Object.entries(detail.votes)
      .map(([id, vote]) => `${id}=${vote}`)
      .join(', ');
    parts.push(`votes: [${voteSummary}]`);
  }
  if (detail.reason) {
    parts.push(`reason: ${detail.reason}`);
  }
  if (detail.acks && typeof detail.acks === 'object') {
    const ackCount = Object.keys(detail.acks).length;
    parts.push(`acks: ${ackCount}/${ackCount}`);
  }
  if (detail.crashedBeforeBroadcast) {
    parts.push('power loss before Phase 2 broadcast');
  }
  if (detail.recovered) {
    parts.push('appended during WAL recovery');
  }
  return parts.join(' · ');
}

function formatWalTime(timestamp) {
  if (!timestamp || typeof timestamp !== 'string') return '';
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return timestamp;
  return date.toISOString().slice(11, 23) + 'Z';
}

function mountTwoPhaseSimulator() {
  const root = document.querySelector('[data-tpc-studio]');
  if (!root) return;

  const get = (id) => document.getElementById(id);
  const coordinator = new AgencyStudioTwoPhaseCoordinator();
  let walFilter = 'ALL';
  let statusMessage = 'Ready. Load a preset or enter a transaction payload, then begin Phase 1.';
  let statusTone = 'info';

  const els = {
    metricState: get('metric-coord-state'),
    metricStateSub: get('metric-coord-sub'),
    metricTx: get('metric-tx-id'),
    metricTxSub: get('metric-tx-sub'),
    metricVotes: get('metric-vote-tally'),
    metricVotesSub: get('metric-vote-sub'),
    metricWal: get('metric-wal-count'),
    metricWalSub: get('metric-wal-sub'),
    statusBanner: get('tpc-status-banner'),
    statusMsg: get('tpc-status-msg'),
    txIdInput: get('tx-id-input'),
    txOpsInput: get('tx-ops-input'),
    btnBegin: get('btn-begin'),
    btnPrepare: get('btn-prepare'),
    btnDecide: get('btn-decide'),
    btnRunFull: get('btn-run-full'),
    btnReset: get('btn-reset'),
    btnResetVotes: get('btn-reset-votes'),
    crashMode: get('crash-mode-select'),
    btnCrash: get('btn-crash'),
    btnRecover: get('btn-recover'),
    coordCard: get('coordinator-card'),
    coordStateBadge: get('coord-state-badge'),
    coordTxLabel: get('coord-tx-label'),
    coordPhaseLabel: get('coord-phase-label'),
    coordDecisionLabel: get('coord-decision-label'),
    coordOpsPreview: get('coord-ops-preview'),
    rpcRail: get('rpc-arrow-rail'),
    rpcPhase1Label: get('rpc-phase1-label'),
    rpcPhase2Label: get('rpc-phase2-label'),
    participantGrid: get('participant-grid'),
    shardTemplate: get('shard-card-template'),
    walFilterAll: get('wal-filter-all'),
    walFilterActive: get('wal-filter-active'),
    walCountPill: get('wal-count-pill'),
    walEmpty: get('wal-empty-state'),
    walTimeline: get('wal-timeline'),
    presetButtons: Array.from(document.querySelectorAll('[data-preset]')),
    stepInit: document.querySelector('[data-phase-step="INIT"]'),
    stepPrepare: document.querySelector('[data-phase-step="PREPARED"]'),
    stepFinal: document.querySelector('[data-phase-step="FINAL"]'),
    arrowPrepare: document.querySelector('[data-phase-arrow="PREPARE"]'),
    arrowDecide: document.querySelector('[data-phase-arrow="DECIDE"]'),
  };

  function setStatus(message, tone = 'info') {
    statusMessage = message;
    statusTone = tone;
  }

  function applyPreset(presetKey) {
    const preset = SCENARIO_PRESETS[presetKey];
    if (!preset) return;
    els.txIdInput.value = preset.txId;
    els.txOpsInput.value = JSON.stringify(preset.ops, null, 2);
    for (const btn of els.presetButtons) {
      btn.setAttribute('aria-pressed', btn.dataset.preset === presetKey ? 'true' : 'false');
    }
    setStatus(`Loaded "${presetKey}" payload (${preset.txId}). Click Begin Transaction to start.`, 'info');
    render();
  }

  // Build participant shard cards once using safe template cloning.
  const shardNodes = new Map();
  for (const shard of coordinator.participants.values()) {
    const fragment = els.shardTemplate.content.cloneNode(true);
    const card = fragment.querySelector('.shard-card');
    card.dataset.shardId = shard.id;
    card.querySelector('.shard-title').textContent = shard.label;
    card.querySelector('.shard-role').textContent = shard.role;
    card.querySelector('.shard-id').textContent = shard.id;

    const buttons = Array.from(card.querySelectorAll('.vote-toggle'));
    for (const btn of buttons) {
      btn.addEventListener('click', () => {
        try {
          const nextVote = coordinator.setParticipantVote(shard.id, btn.dataset.vote);
          setStatus(`Set ${shard.label} (${shard.id}) simulated vote policy to ${nextVote}.`, 'info');
        } catch (err) {
          setStatus(err.message, 'danger');
        }
        render();
      });
    }

    shardNodes.set(shard.id, {
      card,
      stateBadge: card.querySelector('.shard-state-badge'),
      voteButtons: buttons,
      lastVote: card.querySelector('.shard-last-vote'),
      lastAck: card.querySelector('.shard-last-ack'),
      lockCount: card.querySelector('.shard-lock-count'),
    });
    els.participantGrid.append(fragment);
  }

  function renderPhasePipeline(snap) {
    const display = snap.displayState;
    const isCrashed = snap.crashed;
    const isIdle = !snap.txId && !isCrashed;
    const isPreparedOrAbortPending = snap.state === 'PREPARED' || snap.state === 'ABORT_PENDING';
    const isFinal = snap.state === 'COMMITTED' || snap.state === 'ABORTED';

    els.stepInit.dataset.active = isIdle || snap.state === 'INIT' ? 'true' : 'false';
    els.stepInit.dataset.complete = snap.txId && !isCrashed ? 'true' : 'false';

    els.stepPrepare.dataset.active = isPreparedOrAbortPending ? 'true' : 'false';
    els.stepPrepare.dataset.complete = isFinal ? 'true' : 'false';
    els.stepPrepare.dataset.outcome =
      snap.state === 'ABORT_PENDING' ? 'abort' : snap.state === 'PREPARED' ? 'ready' : 'neutral';
    els.stepPrepare.querySelector('.step-title').textContent =
      snap.state === 'ABORT_PENDING' ? 'Abort Pending' : 'Prepared';

    els.stepFinal.dataset.active = isFinal || isCrashed ? 'true' : 'false';
    els.stepFinal.dataset.outcome = isCrashed
      ? 'crashed'
      : snap.state === 'COMMITTED'
        ? 'commit'
        : snap.state === 'ABORTED'
          ? 'abort'
          : 'neutral';
    els.stepFinal.querySelector('.step-title').textContent = isCrashed
      ? 'Crashed'
      : snap.state === 'COMMITTED'
        ? 'Committed'
        : snap.state === 'ABORTED'
          ? 'Aborted'
          : 'Commit / Abort';

    els.arrowPrepare.dataset.state =
      isCrashed
        ? 'crashed'
        : isPreparedOrAbortPending
          ? snap.state === 'ABORT_PENDING'
            ? 'abort'
            : 'active'
          : isFinal
            ? 'complete'
            : 'idle';

    els.arrowDecide.dataset.state = isCrashed
      ? 'crashed'
      : snap.state === 'COMMITTED'
        ? 'commit'
        : snap.state === 'ABORTED'
          ? 'abort'
          : isPreparedOrAbortPending
            ? 'pending'
            : 'idle';

    els.rpcRail.dataset.state = display;
    if (isCrashed) {
      els.rpcPhase1Label.textContent = 'RPC Link Interrupted (Coordinator Offline)';
      els.rpcPhase2Label.textContent = 'Run Recover from WAL to Reconcile Shards';
    } else if (snap.state === 'PREPARED') {
      els.rpcPhase1Label.textContent = 'Phase 1 Complete · Unanimous VOTE_COMMIT';
      els.rpcPhase2Label.textContent = 'Ready for Phase 2 · Broadcast COMMIT →';
    } else if (snap.state === 'ABORT_PENDING') {
      els.rpcPhase1Label.textContent = 'Phase 1 Blocked · Vote Abort / Timeout';
      els.rpcPhase2Label.textContent = 'Ready for Phase 2 · Broadcast ABORT →';
    } else if (snap.state === 'COMMITTED') {
      els.rpcPhase1Label.textContent = 'Phase 1 Complete · All Shards Prepared';
      els.rpcPhase2Label.textContent = 'Phase 2 Complete · COMMIT → ACK_COMMIT';
    } else if (snap.state === 'ABORTED') {
      els.rpcPhase1Label.textContent =
        snap.lastPhase === 'RECOVERED'
          ? 'Recovered via WAL · Presumed/Logged Abort'
          : 'Phase 1 / 2 Terminated Safely';
      els.rpcPhase2Label.textContent = 'Phase 2 Complete · ABORT → ACK_ABORT';
    } else {
      els.rpcPhase1Label.textContent = 'Phase 1 · PREPARE → / ← VOTE_COMMIT | ABORT | TIMEOUT';
      els.rpcPhase2Label.textContent = 'Phase 2 · COMMIT | ABORT → / ← ACK';
    }
  }

  function renderWal(snap) {
    const entries =
      walFilter === 'ACTIVE' && snap.txId
        ? snap.wal.filter((entry) => entry.txId === snap.txId)
        : snap.wal;

    els.walFilterAll.setAttribute('aria-pressed', walFilter === 'ALL' ? 'true' : 'false');
    els.walFilterActive.setAttribute('aria-pressed', walFilter === 'ACTIVE' ? 'true' : 'false');
    els.walCountPill.textContent = `${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}`;

    els.walTimeline.replaceChildren();
    els.walEmpty.hidden = entries.length > 0;

    for (const entry of entries) {
      const li = document.createElement('li');
      li.className = 'wal-item';
      li.dataset.type = entry.type;
      if (entry.detail?.recovered) {
        li.dataset.recovered = 'true';
      }

      const marker = document.createElement('span');
      marker.className = 'wal-seq';
      marker.textContent = `#${entry.seq}`;

      const body = document.createElement('div');
      body.className = 'wal-body';

      const top = document.createElement('div');
      top.className = 'wal-row-top';

      const typePill = document.createElement('span');
      typePill.className = 'wal-type-pill';
      typePill.dataset.type = entry.type;
      typePill.textContent = entry.type;

      const txBadge = document.createElement('span');
      txBadge.className = 'wal-tx-id';
      txBadge.textContent = entry.txId ?? '—';

      const time = document.createElement('time');
      time.className = 'wal-time';
      time.dateTime = entry.timestamp ?? '';
      time.textContent = formatWalTime(entry.timestamp);

      top.append(typePill, txBadge, time);

      const detailLine = document.createElement('p');
      detailLine.className = 'wal-detail';
      detailLine.textContent = summarizeWalDetail(entry) || 'Durable record flushed.';

      body.append(top, detailLine);
      li.append(marker, body);
      els.walTimeline.append(li);
    }
  }

  function render() {
    const snap = coordinator.getSnapshot();
    const display = snap.displayState;
    const isCrashed = snap.crashed;
    const canBegin = !isCrashed && (snap.state === 'INIT' || snap.state === 'COMMITTED' || snap.state === 'ABORTED');
    const canPrepare = !isCrashed && Boolean(snap.txId) && snap.state === 'INIT';
    const canDecide = !isCrashed && (snap.state === 'PREPARED' || snap.state === 'ABORT_PENDING');
    const canToggleVotes = !isCrashed && (!snap.txId || snap.state === 'INIT' || snap.state === 'COMMITTED' || snap.state === 'ABORTED');

    // Telemetry strip
    els.metricState.textContent = formatStateLabel(display);
    els.metricState.dataset.state = display;
    els.metricStateSub.textContent = isCrashed
      ? 'Offline — recovery required'
      : `Last phase: ${snap.lastPhase}`;

    els.metricTx.textContent = snap.txId ?? 'None';
    els.metricTxSub.textContent = snap.ops.length
      ? `${snap.ops.length} operation${snap.ops.length === 1 ? '' : 's'} in payload`
      : 'Awaiting Begin Transaction';

    const voteValues = Object.values(snap.lastVotes);
    const readyVotes = voteValues.filter((v) => v === 'VOTE_COMMIT').length;
    const totalShards = snap.participants.length;
    els.metricVotes.textContent =
      voteValues.length > 0 ? `${readyVotes} / ${totalShards} Ready` : `0 / ${totalShards} Voted`;
    els.metricVotesSub.textContent =
      voteValues.length > 0
        ? voteValues.every((v) => v === 'VOTE_COMMIT')
          ? 'Unanimous VOTE_COMMIT'
          : 'Abort / timeout detected'
        : 'Configure shard toggles below';

    els.metricWal.textContent = `${snap.wal.length} ${snap.wal.length === 1 ? 'Record' : 'Records'}`;
    els.metricWalSub.textContent = snap.lastRecovery
      ? `Last recovery: ${snap.lastRecovery.reason}`
      : 'Append-only durable log';

    // Status banner
    els.statusBanner.dataset.tone = statusTone;
    els.statusMsg.textContent = statusMessage;

    // Controls enablement
    els.btnBegin.disabled = !canBegin;
    els.btnPrepare.disabled = !canPrepare;
    els.btnDecide.disabled = !canDecide;
    els.btnDecide.textContent =
      snap.state === 'ABORT_PENDING' ? '3. Broadcast Abort' : '3. Commit / Abort';
    els.btnRunFull.disabled = !canBegin;
    els.btnCrash.disabled = isCrashed;
    els.btnRecover.disabled = !isCrashed;
    els.btnRecover.classList.toggle('is-alert', isCrashed);
    els.txIdInput.disabled = !canBegin;
    els.txOpsInput.disabled = !canBegin;

    const durableCommitOpt = els.crashMode.querySelector('option[value="durable-commit"]');
    const durableAbortOpt = els.crashMode.querySelector('option[value="durable-abort"]');
    durableCommitOpt.disabled = snap.state !== 'PREPARED';
    durableAbortOpt.disabled = snap.state !== 'ABORT_PENDING';
    if (els.crashMode.selectedOptions[0]?.disabled) {
      els.crashMode.value = 'current';
    }

    // Coordinator card
    els.coordCard.dataset.state = display;
    els.coordStateBadge.dataset.state = display;
    els.coordStateBadge.textContent = formatStateLabel(display);
    els.coordTxLabel.textContent = snap.txId ?? 'No active transaction';
    els.coordPhaseLabel.textContent = snap.lastPhase;
    els.coordDecisionLabel.textContent = snap.lastDecision ?? 'Pending';

    els.coordOpsPreview.replaceChildren();
    if (snap.ops.length === 0) {
      const emptyLi = document.createElement('li');
      emptyLi.className = 'ops-empty';
      emptyLi.textContent = 'No locked transaction payload yet.';
      els.coordOpsPreview.append(emptyLi);
    } else {
      for (const op of snap.ops) {
        const li = document.createElement('li');
        li.textContent = typeof op === 'string' ? op : JSON.stringify(op);
        els.coordOpsPreview.append(li);
      }
    }

    // Participant shard cards
    for (const shard of snap.participants) {
      const ui = shardNodes.get(shard.id);
      if (!ui) continue;
      const effectiveState = isCrashed ? 'INIT' : shard.state;
      ui.card.dataset.state = isCrashed ? 'CRASHED' : shard.state;
      ui.stateBadge.dataset.state = isCrashed ? 'CRASHED' : effectiveState;
      ui.stateBadge.textContent = isCrashed ? 'Awaiting Recovery' : formatStateLabel(shard.state);
      ui.lastVote.textContent = shard.lastVote ?? '—';
      ui.lastAck.textContent = shard.lastAck ?? '—';
      ui.lockCount.textContent = `${shard.lockedOps.length} locked`;

      for (const btn of ui.voteButtons) {
        const active = btn.dataset.vote === shard.votePolicy;
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        btn.disabled = !canToggleVotes;
      }
    }

    renderPhasePipeline(snap);
    renderWal(snap);
  }

  function runAction(handler, defaultTone = 'info') {
    try {
      const outcome = handler();
      if (outcome && typeof outcome === 'object' && outcome.message) {
        setStatus(outcome.message, outcome.tone ?? defaultTone);
      }
    } catch (err) {
      setStatus(err.message, 'danger');
    }
    render();
  }

  function readPayloadFromInputs() {
    const txId = els.txIdInput.value.trim();
    const ops = parseOperationsPayload(els.txOpsInput.value);
    return { txId, ops };
  }

  for (const btn of els.presetButtons) {
    btn.addEventListener('click', () => applyPreset(btn.dataset.preset));
  }

  els.btnBegin.addEventListener('click', () => {
    runAction(() => {
      const { txId, ops } = readPayloadFromInputs();
      const result = coordinator.beginTransaction(txId, ops);
      return {
        message: `BEGIN logged (#${result.walSeq}) for ${result.txId} with ${result.ops.length} op(s). Run Prepare Phase next.`,
        tone: 'info',
      };
    });
  });

  els.btnPrepare.addEventListener('click', () => {
    runAction(() => {
      const result = coordinator.runPreparePhase();
      if (result.allReady) {
        return {
          message: `Phase 1 PREPARE_OK (#${result.walSeq}): all shards voted VOTE_COMMIT. Ready to commit.`,
          tone: 'warning',
        };
      }
      return {
        message: `Phase 1 PREPARE_FAIL (#${result.walSeq}): blocked by ${result.blockingShards.join(', ')}. Atomic abort required.`,
        tone: 'danger',
      };
    });
  });

  els.btnDecide.addEventListener('click', () => {
    runAction(() => {
      const result = coordinator.runCommitOrAbort();
      if (result.decision === 'COMMIT') {
        return {
          message: `Phase 2 COMMIT complete (#${result.walSeq}): all shards acknowledged ACK_COMMIT.`,
          tone: 'success',
        };
      }
      return {
        message: `Phase 2 ABORT complete (#${result.walSeq}): rolled back atomically across all shards (${result.reason}).`,
        tone: 'danger',
      };
    });
  });

  els.btnRunFull.addEventListener('click', () => {
    runAction(() => {
      const { txId, ops } = readPayloadFromInputs();
      coordinator.beginTransaction(txId, ops);
      const prep = coordinator.runPreparePhase();
      const final = coordinator.runCommitOrAbort();
      if (final.decision === 'COMMIT') {
        return {
          message: `Full 2PC completed for ${txId}: unanimous VOTE_COMMIT → COMMITTED.`,
          tone: 'success',
        };
      }
      return {
        message: `Full 2PC aborted atomically for ${txId}: blocked by ${prep.blockingShards.join(', ')}.`,
        tone: 'danger',
      };
    });
  });

  els.btnCrash.addEventListener('click', () => {
    runAction(() => {
      const mode = els.crashMode.value;
      const crash = coordinator.simulateCrash({
        appendCommitRecord: mode === 'durable-commit',
        appendAbortRecord: mode === 'durable-abort',
      });
      const extra = crash.appendedRecord
        ? ` after force-writing ${crash.appendedRecord.type} (#${crash.appendedRecord.seq})`
        : '';
      return {
        message: `Coordinator crashed from ${crash.previousState}${extra}. Click "Recover from WAL" to replay deterministically.`,
        tone: 'danger',
      };
    });
  });

  els.btnRecover.addEventListener('click', () => {
    runAction(() => {
      const rec = coordinator.recoverFromWal();
      const tone = rec.recoveredState === 'COMMITTED' ? 'success' : rec.recoveredState === 'ABORTED' ? 'warning' : 'info';
      const suffix = rec.idempotent ? ' (idempotent replay, 0 new records)' : ` (+${rec.appendedRecords.length} WAL record(s))`;
      return {
        message: `WAL recovery complete → ${rec.recoveredState} [${rec.reason}]${suffix}.`,
        tone,
      };
    });
  });

  els.btnReset.addEventListener('click', () => {
    coordinator.reset({ preserveVotePolicies: true });
    setStatus('Coordinator and WAL cleared. Participant vote toggles preserved.', 'info');
    render();
  });

  els.btnResetVotes.addEventListener('click', () => {
    for (const id of coordinator.participants.keys()) {
      coordinator.setParticipantVote(id, 'READY');
    }
    setStatus('All participant shard vote policies reset to READY.', 'info');
    render();
  });

  els.walFilterAll.addEventListener('click', () => {
    walFilter = 'ALL';
    renderWal(coordinator.getSnapshot());
  });

  els.walFilterActive.addEventListener('click', () => {
    walFilter = 'ACTIVE';
    renderWal(coordinator.getSnapshot());
  });

  applyPreset('launch');
}

if (typeof document !== 'undefined' && document.querySelector('[data-tpc-studio]')) {
  mountTwoPhaseSimulator();
}

/**
 * Cybersecurity Sentinel — Distributed Two-Phase Commit (2PC) Coordinator
 * & Write-Ahead Log (WAL) Crash Recovery Simulator
 *
 * Isolated module for issue #7976. Exports the deterministic 2PC coordinator
 * engine for both browser execution and Node.js (`node:test`) unit testing.
 */

export const TX_STATES = Object.freeze({
  IDLE: 'IDLE',
  INIT: 'INIT',
  PREPARING: 'PREPARING',
  PREPARED: 'PREPARED',
  COMMITTING: 'COMMITTING',
  COMMITTED: 'COMMITTED',
  ABORTING: 'ABORTING',
  ABORTED: 'ABORTED',
  CRASHED: 'CRASHED'
});

export const PARTICIPANT_STATES = Object.freeze({
  INIT: 'INIT',
  PREPARED: 'PREPARED',
  COMMITTED: 'COMMITTED',
  ABORTED: 'ABORTED'
});

export const VOTE_MODES = Object.freeze({
  READY: 'READY',
  ABORT: 'ABORT',
  TIMEOUT: 'TIMEOUT'
});

export const CRASH_STAGES = Object.freeze({
  AUTO: 'AUTO',
  BEFORE_DECISION: 'BEFORE_DECISION',
  AFTER_DECISION: 'AFTER_DECISION',
  AFTER_PARTIAL_ACK: 'AFTER_PARTIAL_ACK'
});

export const WAL_TYPES = Object.freeze({
  BEGIN: 'BEGIN',
  PREPARE_SENT: 'PREPARE_SENT',
  VOTE_COMMIT: 'VOTE_COMMIT',
  VOTE_ABORT: 'VOTE_ABORT',
  VOTE_TIMEOUT: 'VOTE_TIMEOUT',
  DECISION_COMMIT: 'DECISION_COMMIT',
  DECISION_ABORT: 'DECISION_ABORT',
  PARTICIPANT_ACK: 'PARTICIPANT_ACK',
  COMPLETE: 'COMPLETE',
  COORDINATOR_CRASH: 'COORDINATOR_CRASH',
  RECOVERY_START: 'RECOVERY_START',
  RECOVERY_REPLAY: 'RECOVERY_REPLAY',
  RECOVERY_COMPLETE: 'RECOVERY_COMPLETE'
});

export const DEFAULT_SHARDS = Object.freeze([
  Object.freeze({ id: 'auth-vault', label: 'IAM Policy Shard', region: 'us-east-1' }),
  Object.freeze({ id: 'siem-ledger', label: 'Audit Log Shard', region: 'eu-central-1' }),
  Object.freeze({ id: 'waf-edge', label: 'Edge Firewall Shard', region: 'ap-south-1' }),
  Object.freeze({ id: 'kms-ring', label: 'Key Rotation Shard', region: 'us-west-2' })
]);

export const TX_PRESETS = Object.freeze([
  Object.freeze({
    id: 'contain-host',
    label: 'Isolate Host',
    txId: 'TX-SENTINEL-2041',
    ops: Object.freeze([
      { action: 'ISOLATE_ENDPOINT', target: 'ws-prod-42', policy: 'quarantine-strict' },
      { action: 'REVOKE_SESSION', target: 'svc-gateway-03', reason: 'c2-beacon' }
    ])
  }),
  Object.freeze({
    id: 'rotate-kms',
    label: 'Rotate KMS Keys',
    txId: 'TX-SENTINEL-2042',
    ops: Object.freeze([
      { action: 'ROTATE_KMS_KEY', target: 'zero-trust-root', epoch: 12 },
      { action: 'UPDATE_TRUST_BUNDLE', target: 'mtls-mesh', version: 'v4.8' }
    ])
  }),
  Object.freeze({
    id: 'push-waf',
    label: 'Deploy WAF Rule',
    txId: 'TX-SENTINEL-2043',
    ops: Object.freeze([
      { action: 'PUSH_WAF_RULE', target: 'CVE-2026-7976', mode: 'BLOCK' },
      { action: 'SINKHOLE_ASN', target: 'AS64512', ttlSec: 3600 }
    ])
  })
]);

const VALID_VOTE_MODES = new Set(Object.values(VOTE_MODES));
const VALID_CRASH_STAGES = new Set(Object.values(CRASH_STAGES));

function cloneValue(value) {
  if (typeof structuredClone === 'function') {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value));
}

function normalizeOps(ops) {
  if (typeof ops === 'string') {
    const trimmed = ops.trim();
    if (!trimmed) {
      throw new Error('Transaction payload (ops) must contain at least one operation.');
    }
    return [{ action: 'SECURITY_OP', detail: trimmed }];
  }

  if (Array.isArray(ops)) {
    const normalized = ops
      .filter((entry) => entry !== null && entry !== undefined)
      .map((entry) => {
        if (typeof entry === 'string') {
          const text = entry.trim();
          return text ? { action: 'SECURITY_OP', detail: text } : null;
        }
        if (typeof entry === 'object') {
          return cloneValue(entry);
        }
        return { action: 'SECURITY_OP', detail: String(entry) };
      })
      .filter(Boolean);

    if (normalized.length === 0) {
      throw new Error('Transaction payload (ops) must contain at least one valid operation.');
    }
    return normalized;
  }

  if (ops && typeof ops === 'object') {
    return [cloneValue(ops)];
  }

  throw new Error('Transaction payload (ops) must be a non-empty array, object, or string.');
}

function normalizeParticipants(participants) {
  const source = Array.isArray(participants) && participants.length > 0
    ? participants
    : DEFAULT_SHARDS;

  const seen = new Set();
  return source.map((item) => {
    const id = typeof item === 'string' ? item.trim() : String(item?.id || '').trim();
    if (!id) {
      throw new Error('Every participant shard must have a non-empty id.');
    }
    if (seen.has(id)) {
      throw new Error(`Duplicate participant shard id: "${id}".`);
    }
    seen.add(id);

    const voteMode = typeof item === 'object' && VALID_VOTE_MODES.has(item?.voteMode)
      ? item.voteMode
      : VOTE_MODES.READY;

    return {
      id,
      label: typeof item === 'object' && item?.label ? String(item.label) : id,
      region: typeof item === 'object' && item?.region ? String(item.region) : 'global',
      voteMode,
      state: PARTICIPANT_STATES.INIT,
      preparedTxId: null,
      lockedResources: [],
      committedOps: [],
      appliedTxIds: [],
      lastVote: null,
      lastMessage: 'Awaiting transaction',
      lastLatencyMs: 0
    };
  });
}

function deriveLatency(index, voteMode) {
  const base = 18 + index * 11;
  if (voteMode === VOTE_MODES.TIMEOUT) return 1500;
  if (voteMode === VOTE_MODES.ABORT) return base + 24;
  return base;
}

/**
 * Deterministic Two-Phase Commit (2PC) Coordinator with strict Write-Ahead Log
 * durability and crash recovery.
 */
export class CybersecuritySentinelTwoPhaseCoordinator {
  /**
   * @param {object} [options]
   * @param {Array<string|object>} [options.participants]
   * @param {() => string|number} [options.now]
   * @param {(snapshot: object) => void} [options.onUpdate]
   */
  constructor(options = {}) {
    this._now = typeof options.now === 'function' ? options.now : null;
    this._onUpdate = typeof options.onUpdate === 'function' ? options.onUpdate : null;
    this._initialParticipants = Array.isArray(options.participants) && options.participants.length > 0
      ? cloneValue(options.participants)
      : cloneValue(DEFAULT_SHARDS);

    this.reset();
  }

  /**
   * Reconstructs a fresh coordinator instance purely from an exported durable
   * WAL snapshot and shard definitions, proving deterministic crash recovery.
   */
  static fromWalSnapshot(walSnapshot, participants = DEFAULT_SHARDS, options = {}) {
    if (!Array.isArray(walSnapshot)) {
      throw new Error('WAL snapshot must be an array of log entries.');
    }

    const coordinator = new CybersecuritySentinelTwoPhaseCoordinator({
      participants,
      now: options.now,
      onUpdate: options.onUpdate
    });

    coordinator.wal = cloneValue(walSnapshot);
    coordinator._nextLsn = coordinator.wal.reduce((max, entry) => {
      const lsn = Number.isFinite(entry?.lsn) ? entry.lsn : 0;
      return Math.max(max, lsn);
    }, 0) + 1;
    coordinator.volatileMemory = null;
    coordinator.currentTx = null;
    coordinator.crashed = true;
    coordinator.coordinatorState = TX_STATES.CRASHED;
    coordinator.metrics.walEntries = coordinator.wal.length;
    coordinator.recoverFromWal();
    return coordinator;
  }

  /**
   * Resets the simulator back to clean initial state.
   */
  reset() {
    this.participants = normalizeParticipants(this._initialParticipants);
    this.coordinatorState = TX_STATES.IDLE;
    this.currentTx = null;
    this.volatileMemory = {
      activeTxId: null,
      phase: TX_STATES.IDLE,
      prepareVotes: {},
      prepareDecision: null,
      ackedShards: []
    };
    this.wal = [];
    this._nextLsn = 1;
    this._tick = 0;
    this.history = [];
    this.phaseArrows = [];
    this.crashed = false;
    this.crashStage = null;
    this.lastRecoverySummary = null;
    this.metrics = {
      totalTx: 0,
      committedTx: 0,
      abortedTx: 0,
      recoveries: 0,
      walEntries: 0
    };
    this._emit();
    return this.getStateSnapshot();
  }

  /**
   * Returns a participant shard by id.
   */
  getParticipant(participantId) {
    return this.participants.find((shard) => shard.id === participantId) || null;
  }

  /**
   * Updates the configured vote simulation mode (READY / ABORT / TIMEOUT) for a shard.
   */
  setParticipantVote(participantId, voteMode) {
    const mode = String(voteMode || '').toUpperCase();
    if (!VALID_VOTE_MODES.has(mode)) {
      throw new Error(`Invalid vote mode "${voteMode}". Expected READY, ABORT, or TIMEOUT.`);
    }
    const shard = this.getParticipant(participantId);
    if (!shard) {
      throw new Error(`Unknown participant shard: "${participantId}".`);
    }
    shard.voteMode = mode;
    this._emit();
    return cloneValue(shard);
  }

  /**
   * Phase 0: Begins a new distributed transaction and flushes BEGIN to the WAL.
   */
  beginTransaction(txId, ops) {
    this._assertNotCrashed('Cannot begin a new transaction while coordinator is crashed. Run recoverFromWal() first.');

    if (
      this.currentTx &&
      (this.coordinatorState === TX_STATES.INIT ||
        this.coordinatorState === TX_STATES.PREPARING ||
        this.coordinatorState === TX_STATES.PREPARED ||
        this.coordinatorState === TX_STATES.COMMITTING ||
        this.coordinatorState === TX_STATES.ABORTING)
    ) {
      throw new Error(
        `Transaction "${this.currentTx.txId}" is already in flight (${this.coordinatorState}). Finish or recover it first.`
      );
    }

    const cleanTxId = String(txId || '').trim();
    if (!cleanTxId) {
      throw new Error('Transaction id (txId) must be a non-empty string.');
    }

    const normalizedOps = normalizeOps(ops);
    const startedAt = this._timestamp();

    this.coordinatorState = TX_STATES.INIT;
    this.lastRecoverySummary = null;
    this.crashStage = null;

    this.currentTx = {
      txId: cleanTxId,
      ops: normalizedOps,
      state: TX_STATES.INIT,
      phase: 'INIT',
      decision: null,
      prepareDecision: null,
      votes: {},
      timedOutParticipants: [],
      abortedParticipants: [],
      ackedShards: [],
      startedAt,
      finishedAt: null,
      recovered: false
    };

    this.volatileMemory = {
      activeTxId: cleanTxId,
      phase: TX_STATES.INIT,
      prepareVotes: {},
      prepareDecision: null,
      ackedShards: []
    };

    for (const shard of this.participants) {
      shard.state = PARTICIPANT_STATES.INIT;
      shard.preparedTxId = null;
      shard.lockedResources = normalizedOps.map((op, idx) => op.target || op.action || `op-${idx + 1}`);
      shard.lastVote = null;
      shard.lastMessage = `Tx ${cleanTxId} initialized; awaiting PREPARE`;
      shard.lastLatencyMs = 0;
    }

    this.metrics.totalTx += 1;

    const walEntry = this._appendWal({
      txId: cleanTxId,
      type: WAL_TYPES.BEGIN,
      phase: 'INIT',
      actor: 'coordinator',
      detail: `Transaction begun with ${normalizedOps.length} operation(s) across ${this.participants.length} shard(s)`,
      ops: normalizedOps,
      participants: this.participants.map((shard) => shard.id)
    });

    this.phaseArrows = [
      {
        id: `init-${cleanTxId}`,
        phase: 'INIT',
        direction: 'outbound',
        from: 'coordinator',
        to: 'all-shards',
        label: `BEGIN ${cleanTxId}`,
        tone: 'init'
      }
    ];

    this._emit();
    return {
      ok: true,
      txId: cleanTxId,
      state: this.coordinatorState,
      ops: cloneValue(normalizedOps),
      participants: cloneValue(this.participants),
      walEntry: cloneValue(walEntry),
      phaseArrows: cloneValue(this.phaseArrows)
    };
  }

  /**
   * Phase 1: Broadcasts PREPARE to all participant shards and collects votes.
   * Every shard must vote VOTE_COMMIT (READY) for the transaction to be eligible to commit.
   */
  runPreparePhase() {
    this._assertNotCrashed('Cannot run prepare phase while coordinator is crashed. Run recoverFromWal() first.');
    if (!this.currentTx || this.coordinatorState !== TX_STATES.INIT) {
      throw new Error('Prepare phase requires an active transaction in INIT state.');
    }

    const tx = this.currentTx;
    this.coordinatorState = TX_STATES.PREPARING;
    tx.state = TX_STATES.PREPARING;
    tx.phase = 'PREPARE';

    const emittedWal = [];
    const arrows = [];

    emittedWal.push(
      this._appendWal({
        txId: tx.txId,
        type: WAL_TYPES.PREPARE_SENT,
        phase: 'PREPARE',
        actor: 'coordinator',
        detail: `Broadcast PREPARE to ${this.participants.length} participant shard(s)`,
        participants: this.participants.map((shard) => shard.id)
      })
    );

    arrows.push({
      id: `prep-out-${tx.txId}`,
      phase: 'PREPARE',
      direction: 'outbound',
      from: 'coordinator',
      to: 'all-shards',
      label: 'PREPARE →',
      tone: 'prepare'
    });

    const timedOutParticipants = [];
    const abortedParticipants = [];
    let allPrepared = true;

    this.participants.forEach((shard, index) => {
      const latencyMs = deriveLatency(index, shard.voteMode);
      shard.lastLatencyMs = latencyMs;

      if (shard.voteMode === VOTE_MODES.READY) {
        shard.state = PARTICIPANT_STATES.PREPARED;
        shard.preparedTxId = tx.txId;
        shard.lastVote = WAL_TYPES.VOTE_COMMIT;
        shard.lastMessage = `Prepared & locked for ${tx.txId} (${latencyMs}ms)`;
        tx.votes[shard.id] = WAL_TYPES.VOTE_COMMIT;

        emittedWal.push(
          this._appendWal({
            txId: tx.txId,
            type: WAL_TYPES.VOTE_COMMIT,
            phase: 'PREPARE',
            actor: shard.id,
            detail: `${shard.id} flushed undo/redo log and voted COMMIT`,
            vote: WAL_TYPES.VOTE_COMMIT
          })
        );

        arrows.push({
          id: `vote-${tx.txId}-${shard.id}`,
          phase: 'PREPARE',
          direction: 'inbound',
          from: shard.id,
          to: 'coordinator',
          label: `← ${shard.id}: VOTE_COMMIT`,
          tone: 'commit'
        });
      } else if (shard.voteMode === VOTE_MODES.ABORT) {
        allPrepared = false;
        abortedParticipants.push(shard.id);
        shard.state = PARTICIPANT_STATES.ABORTED;
        shard.preparedTxId = null;
        shard.lockedResources = [];
        shard.lastVote = WAL_TYPES.VOTE_ABORT;
        shard.lastMessage = `Voted ABORT — local validation failed (${latencyMs}ms)`;
        tx.votes[shard.id] = WAL_TYPES.VOTE_ABORT;

        emittedWal.push(
          this._appendWal({
            txId: tx.txId,
            type: WAL_TYPES.VOTE_ABORT,
            phase: 'PREPARE',
            actor: shard.id,
            detail: `${shard.id} rejected PREPARE and voted ABORT`,
            vote: WAL_TYPES.VOTE_ABORT
          })
        );

        arrows.push({
          id: `vote-${tx.txId}-${shard.id}`,
          phase: 'PREPARE',
          direction: 'inbound',
          from: shard.id,
          to: 'coordinator',
          label: `← ${shard.id}: VOTE_ABORT`,
          tone: 'abort'
        });
      } else {
        allPrepared = false;
        timedOutParticipants.push(shard.id);
        shard.state = PARTICIPANT_STATES.INIT;
        shard.preparedTxId = null;
        shard.lastVote = WAL_TYPES.VOTE_TIMEOUT;
        shard.lastMessage = `Timed out after ${latencyMs}ms — presumed abort`;
        tx.votes[shard.id] = WAL_TYPES.VOTE_TIMEOUT;

        emittedWal.push(
          this._appendWal({
            txId: tx.txId,
            type: WAL_TYPES.VOTE_TIMEOUT,
            phase: 'PREPARE',
            actor: shard.id,
            detail: `${shard.id} exceeded prepare deadline (${latencyMs}ms); treated as ABORT`,
            vote: WAL_TYPES.VOTE_TIMEOUT
          })
        );

        arrows.push({
          id: `vote-${tx.txId}-${shard.id}`,
          phase: 'PREPARE',
          direction: 'inbound',
          from: shard.id,
          to: 'coordinator',
          label: `← ${shard.id}: TIMEOUT`,
          tone: 'timeout'
        });
      }
    });

    const prepareDecision = allPrepared ? 'COMMIT' : 'ABORT';
    this.coordinatorState = TX_STATES.PREPARED;
    tx.state = TX_STATES.PREPARED;
    tx.prepareDecision = prepareDecision;
    tx.timedOutParticipants = timedOutParticipants;
    tx.abortedParticipants = abortedParticipants;

    this.volatileMemory = {
      activeTxId: tx.txId,
      phase: TX_STATES.PREPARED,
      prepareVotes: cloneValue(tx.votes),
      prepareDecision,
      ackedShards: []
    };

    this.phaseArrows = arrows;
    this._emit();

    return {
      ok: true,
      txId: tx.txId,
      state: this.coordinatorState,
      allPrepared,
      prepareDecision,
      votes: cloneValue(tx.votes),
      timedOutParticipants: [...timedOutParticipants],
      abortedParticipants: [...abortedParticipants],
      participants: cloneValue(this.participants),
      walEntries: cloneValue(emittedWal),
      phaseArrows: cloneValue(this.phaseArrows)
    };
  }

  /**
   * Phase 2: Writes the durable GLOBAL_COMMIT or GLOBAL_ABORT decision to WAL
   * strictly BEFORE broadcasting the decision and collecting participant ACKs.
   */
  runCommitOrAbort() {
    this._assertNotCrashed('Cannot run commit/abort phase while coordinator is crashed. Run recoverFromWal() first.');
    if (!this.currentTx || this.coordinatorState !== TX_STATES.PREPARED) {
      throw new Error('Commit/Abort phase requires a transaction that has completed runPreparePhase().');
    }

    const tx = this.currentTx;
    const unanimousCommit = this.participants.every(
      (shard) => tx.votes[shard.id] === WAL_TYPES.VOTE_COMMIT
    );
    const decision = unanimousCommit ? 'COMMIT' : 'ABORT';
    const decisionWalType = unanimousCommit ? WAL_TYPES.DECISION_COMMIT : WAL_TYPES.DECISION_ABORT;

    this.coordinatorState = unanimousCommit ? TX_STATES.COMMITTING : TX_STATES.ABORTING;
    tx.state = this.coordinatorState;
    tx.phase = 'DECISION';
    tx.decision = decision;

    const emittedWal = [];
    const arrows = [];

    // Strict WAL invariant: flush decision record before notifying any participant.
    emittedWal.push(
      this._appendWal({
        txId: tx.txId,
        type: decisionWalType,
        phase: 'DECISION',
        actor: 'coordinator',
        decision,
        detail: unanimousCommit
          ? `Unanimous VOTE_COMMIT received — flushed GLOBAL_COMMIT to WAL`
          : `Abort/timeout detected — flushed GLOBAL_ABORT to WAL for atomicity`,
        ops: tx.ops,
        participants: this.participants.map((shard) => shard.id)
      })
    );

    arrows.push({
      id: `dec-out-${tx.txId}`,
      phase: 'DECISION',
      direction: 'outbound',
      from: 'coordinator',
      to: 'all-shards',
      label: unanimousCommit ? 'GLOBAL_COMMIT →' : 'GLOBAL_ABORT →',
      tone: unanimousCommit ? 'commit' : 'abort'
    });

    for (const shard of this.participants) {
      if (unanimousCommit) {
        this._applyCommitToShard(shard, tx.txId, tx.ops);
      } else {
        this._applyAbortToShard(shard, tx.txId);
      }

      if (!tx.ackedShards.includes(shard.id)) {
        tx.ackedShards.push(shard.id);
      }

      emittedWal.push(
        this._appendWal({
          txId: tx.txId,
          type: WAL_TYPES.PARTICIPANT_ACK,
          phase: 'DECISION',
          actor: shard.id,
          decision,
          detail: unanimousCommit
            ? `${shard.id} applied ${tx.ops.length} op(s), released locks, sent ACK`
            : `${shard.id} rolled back & released locks, sent ACK`
        })
      );

      arrows.push({
        id: `ack-${tx.txId}-${shard.id}`,
        phase: 'DECISION',
        direction: 'inbound',
        from: shard.id,
        to: 'coordinator',
        label: `← ${shard.id}: ACK`,
        tone: unanimousCommit ? 'commit' : 'abort'
      });
    }

    const finalState = unanimousCommit ? TX_STATES.COMMITTED : TX_STATES.ABORTED;
    this.coordinatorState = finalState;
    tx.state = finalState;
    tx.phase = 'COMPLETE';
    tx.finishedAt = this._timestamp();

    emittedWal.push(
      this._appendWal({
        txId: tx.txId,
        type: WAL_TYPES.COMPLETE,
        phase: 'COMPLETE',
        actor: 'coordinator',
        decision,
        detail: `Transaction ${tx.txId} finalized as ${finalState} across all shards`
      })
    );

    this.volatileMemory = {
      activeTxId: tx.txId,
      phase: finalState,
      prepareVotes: cloneValue(tx.votes),
      prepareDecision: decision,
      ackedShards: [...tx.ackedShards]
    };

    if (unanimousCommit) {
      this.metrics.committedTx += 1;
    } else {
      this.metrics.abortedTx += 1;
    }

    this._recordHistory(tx);
    this.phaseArrows = arrows;
    this._emit();

    return {
      ok: true,
      txId: tx.txId,
      decision,
      state: finalState,
      participants: cloneValue(this.participants),
      walEntries: cloneValue(emittedWal),
      phaseArrows: cloneValue(this.phaseArrows)
    };
  }

  /**
   * Simulates an abrupt coordinator crash. Volatile memory is destroyed while
   * durable flushed WAL entries remain intact for recoverFromWal().
   *
   * @param {'AUTO'|'BEFORE_DECISION'|'AFTER_DECISION'|'AFTER_PARTIAL_ACK'} [stage='AUTO']
   */
  simulateCrash(stage = CRASH_STAGES.AUTO) {
    const requestedStage = String(stage || CRASH_STAGES.AUTO).toUpperCase();
    if (!VALID_CRASH_STAGES.has(requestedStage)) {
      throw new Error(`Invalid crash stage "${stage}".`);
    }

    if (this.crashed) {
      return {
        ok: true,
        alreadyCrashed: true,
        stage: this.crashStage,
        state: TX_STATES.CRASHED,
        walEntry: null
      };
    }

    let effectiveStage = requestedStage;
    const tx = this.currentTx;
    const emittedWal = [];

    if (effectiveStage === CRASH_STAGES.AUTO) {
      effectiveStage = CRASH_STAGES.BEFORE_DECISION;
    }

    // If requested to crash strictly after durable decision write, flush decision first
    // so recovery tests/demos can observe deterministic replay of COMMIT or ABORT.
    if (
      tx &&
      this.coordinatorState === TX_STATES.PREPARED &&
      (effectiveStage === CRASH_STAGES.AFTER_DECISION || effectiveStage === CRASH_STAGES.AFTER_PARTIAL_ACK)
    ) {
      const unanimousCommit = this.participants.every(
        (shard) => tx.votes[shard.id] === WAL_TYPES.VOTE_COMMIT
      );
      const decision = unanimousCommit ? 'COMMIT' : 'ABORT';
      const decisionWalType = unanimousCommit ? WAL_TYPES.DECISION_COMMIT : WAL_TYPES.DECISION_ABORT;

      emittedWal.push(
        this._appendWal({
          txId: tx.txId,
          type: decisionWalType,
          phase: 'DECISION',
          actor: 'coordinator',
          decision,
          detail: unanimousCommit
            ? `Flushed GLOBAL_COMMIT to WAL immediately prior to crash`
            : `Flushed GLOBAL_ABORT to WAL immediately prior to crash`,
          ops: tx.ops,
          participants: this.participants.map((shard) => shard.id)
        })
      );

      if (effectiveStage === CRASH_STAGES.AFTER_PARTIAL_ACK && this.participants.length > 0) {
        const firstShard = this.participants[0];
        if (unanimousCommit) {
          this._applyCommitToShard(firstShard, tx.txId, tx.ops);
        } else {
          this._applyAbortToShard(firstShard, tx.txId);
        }
        emittedWal.push(
          this._appendWal({
            txId: tx.txId,
            type: WAL_TYPES.PARTICIPANT_ACK,
            phase: 'DECISION',
            actor: firstShard.id,
            decision,
            detail: `${firstShard.id} ACKed ${decision} before coordinator lost power`
          })
        );
      }
    }

    const crashedTxId = tx ? tx.txId : null;

    // Destroy volatile coordinator memory completely.
    this.volatileMemory = null;
    this.currentTx = null;
    this.crashed = true;
    this.crashStage = effectiveStage;
    this.coordinatorState = TX_STATES.CRASHED;

    const crashEntry = this._appendWal({
      txId: crashedTxId || 'SYSTEM',
      type: WAL_TYPES.COORDINATOR_CRASH,
      phase: 'CRASH',
      actor: 'coordinator',
      detail: crashedTxId
        ? `Coordinator crashed (${effectiveStage}) during ${crashedTxId}; volatile state lost, WAL preserved`
        : `Coordinator crashed (${effectiveStage}); volatile state lost, WAL preserved`
    });
    emittedWal.push(crashEntry);

    this.phaseArrows = [
      {
        id: `crash-${this._nextLsn}`,
        phase: 'CRASH',
        direction: 'outbound',
        from: 'coordinator',
        to: 'all-shards',
        label: 'COORDINATOR CRASHED — WAL DURABLE',
        tone: 'crash'
      }
    ];

    this._emit();

    return {
      ok: true,
      alreadyCrashed: false,
      txId: crashedTxId,
      stage: effectiveStage,
      state: TX_STATES.CRASHED,
      walEntries: cloneValue(emittedWal),
      walEntry: cloneValue(crashEntry)
    };
  }

  /**
   * Deterministic Write-Ahead Log (WAL) recovery engine.
   * Reads strictly from durable WAL entries in LSN order:
   * - If an incomplete transaction has a flushed DECISION_COMMIT -> replay COMMIT idempotently.
   * - If an incomplete transaction has a flushed DECISION_ABORT -> replay ABORT idempotently.
   * - If an incomplete transaction has NO flushed decision -> Presumed Abort (flush DECISION_ABORT & rollback).
   */
  recoverFromWal() {
    const emittedWal = [];
    const arrows = [];

    const recoveryStart = this._appendWal({
      txId: 'SYSTEM',
      type: WAL_TYPES.RECOVERY_START,
      phase: 'RECOVERY',
      actor: 'coordinator',
      detail: `Scanning ${this.wal.length} durable WAL record(s) in ascending LSN order`
    });
    emittedWal.push(recoveryStart);

    // Reconstruct durable transaction table exclusively from WAL entries.
    const orderedEntries = [...this.wal].sort((a, b) => a.lsn - b.lsn);
    const txMap = new Map();
    const txOrder = [];

    for (const entry of orderedEntries) {
      if (!entry || !entry.txId || entry.txId === 'SYSTEM') continue;

      if (!txMap.has(entry.txId)) {
        txMap.set(entry.txId, {
          txId: entry.txId,
          ops: [],
          votes: {},
          participants: [],
          decision: null,
          ackedShards: new Set(),
          completed: false,
          startedAt: entry.timestamp
        });
        txOrder.push(entry.txId);
      }

      const rec = txMap.get(entry.txId);
      if (entry.type === WAL_TYPES.BEGIN) {
        if (Array.isArray(entry.ops)) rec.ops = cloneValue(entry.ops);
        if (Array.isArray(entry.participants)) rec.participants = [...entry.participants];
      } else if (
        entry.type === WAL_TYPES.VOTE_COMMIT ||
        entry.type === WAL_TYPES.VOTE_ABORT ||
        entry.type === WAL_TYPES.VOTE_TIMEOUT
      ) {
        rec.votes[entry.actor] = entry.type;
      } else if (entry.type === WAL_TYPES.DECISION_COMMIT) {
        rec.decision = 'COMMIT';
        if (Array.isArray(entry.ops) && rec.ops.length === 0) rec.ops = cloneValue(entry.ops);
      } else if (entry.type === WAL_TYPES.DECISION_ABORT) {
        rec.decision = 'ABORT';
      } else if (entry.type === WAL_TYPES.PARTICIPANT_ACK) {
        rec.ackedShards.add(entry.actor);
      } else if (entry.type === WAL_TYPES.COMPLETE) {
        rec.completed = true;
      }
    }

    // First ensure already-completed transactions are deterministically reflected in shard state
    // (important when reconstructing a fresh coordinator via fromWalSnapshot).
    let committedCount = 0;
    let abortedCount = 0;
    const rebuiltHistory = [];

    for (const id of txOrder) {
      const rec = txMap.get(id);
      if (!rec.completed) continue;

      if (rec.decision === 'COMMIT') {
        committedCount += 1;
        for (const shard of this.participants) {
          this._applyCommitToShard(shard, rec.txId, rec.ops);
        }
      } else {
        abortedCount += 1;
        for (const shard of this.participants) {
          this._applyAbortToShard(shard, rec.txId);
        }
      }

      rebuiltHistory.push({
        txId: rec.txId,
        decision: rec.decision || 'ABORT',
        state: rec.decision === 'COMMIT' ? TX_STATES.COMMITTED : TX_STATES.ABORTED,
        opsCount: rec.ops.length,
        recovered: false,
        timestamp: rec.startedAt
      });
    }

    // Find any incomplete transaction requiring recovery replay or presumed abort.
    const incompleteTxIds = txOrder.filter((id) => !txMap.get(id).completed);
    let recovered = false;
    let activeTxId = null;
    let resolution = 'NO_INFLIGHT_TX';
    let finalDecision = null;
    let finalState = txOrder.length > 0
      ? (txMap.get(txOrder[txOrder.length - 1]).decision === 'COMMIT' ? TX_STATES.COMMITTED : TX_STATES.ABORTED)
      : TX_STATES.IDLE;
    const replayedParticipants = [];

    for (const id of incompleteTxIds) {
      const rec = txMap.get(id);
      recovered = true;
      activeTxId = rec.txId;

      if (rec.decision === 'COMMIT') {
        resolution = 'REPLAY_COMMIT';
        finalDecision = 'COMMIT';
        finalState = TX_STATES.COMMITTED;
      } else if (rec.decision === 'ABORT') {
        resolution = 'REPLAY_ABORT';
        finalDecision = 'ABORT';
        finalState = TX_STATES.ABORTED;
      } else {
        // Classic 2PC Presumed Abort: without durable decision in WAL, abort safely.
        resolution = 'PRESUMED_ABORT';
        finalDecision = 'ABORT';
        finalState = TX_STATES.ABORTED;
        rec.decision = 'ABORT';

        emittedWal.push(
          this._appendWal({
            txId: rec.txId,
            type: WAL_TYPES.DECISION_ABORT,
            phase: 'RECOVERY',
            actor: 'coordinator',
            decision: 'ABORT',
            detail: `No durable decision found for ${rec.txId} — Presumed Abort flushed to WAL`
          })
        );
      }

      arrows.push({
        id: `rec-out-${rec.txId}`,
        phase: 'RECOVERY',
        direction: 'outbound',
        from: 'coordinator',
        to: 'all-shards',
        label: finalDecision === 'COMMIT' ? 'WAL REPLAY: COMMIT →' : 'WAL REPLAY: ABORT →',
        tone: 'recovery'
      });

      for (const shard of this.participants) {
        const alreadyAcked = rec.ackedShards.has(shard.id);
        if (finalDecision === 'COMMIT') {
          this._applyCommitToShard(shard, rec.txId, rec.ops);
        } else {
          this._applyAbortToShard(shard, rec.txId);
        }

        if (!alreadyAcked) {
          replayedParticipants.push(shard.id);
          rec.ackedShards.add(shard.id);
          emittedWal.push(
            this._appendWal({
              txId: rec.txId,
              type: WAL_TYPES.RECOVERY_REPLAY,
              phase: 'RECOVERY',
              actor: shard.id,
              decision: finalDecision,
              detail: finalDecision === 'COMMIT'
                ? `Replayed durable COMMIT on ${shard.id} (idempotent apply)`
                : `Replayed durable ABORT / rollback on ${shard.id}`
            })
          );

          arrows.push({
            id: `rec-ack-${rec.txId}-${shard.id}`,
            phase: 'RECOVERY',
            direction: 'inbound',
            from: shard.id,
            to: 'coordinator',
            label: `← ${shard.id}: REPLAY_ACK`,
            tone: 'recovery'
          });
        }
      }

      emittedWal.push(
        this._appendWal({
          txId: rec.txId,
          type: WAL_TYPES.COMPLETE,
          phase: 'COMPLETE',
          actor: 'coordinator',
          decision: finalDecision,
          recovered: true,
          detail: `Recovery finalized ${rec.txId} as ${finalState} (${resolution})`
        })
      );

      if (finalDecision === 'COMMIT') {
        committedCount += 1;
      } else {
        abortedCount += 1;
      }

      rebuiltHistory.push({
        txId: rec.txId,
        decision: finalDecision,
        state: finalState,
        opsCount: rec.ops.length,
        recovered: true,
        resolution,
        timestamp: this._timestamp()
      });

      this.currentTx = {
        txId: rec.txId,
        ops: cloneValue(rec.ops),
        state: finalState,
        phase: 'COMPLETE',
        decision: finalDecision,
        prepareDecision: finalDecision,
        votes: cloneValue(rec.votes),
        timedOutParticipants: Object.entries(rec.votes)
          .filter(([, vote]) => vote === WAL_TYPES.VOTE_TIMEOUT)
          .map(([idKey]) => idKey),
        abortedParticipants: Object.entries(rec.votes)
          .filter(([, vote]) => vote === WAL_TYPES.VOTE_ABORT)
          .map(([idKey]) => idKey),
        ackedShards: Array.from(rec.ackedShards),
        startedAt: rec.startedAt,
        finishedAt: this._timestamp(),
        recovered: true,
        resolution
      };
    }

    if (!recovered && txOrder.length > 0) {
      const lastRec = txMap.get(txOrder[txOrder.length - 1]);
      activeTxId = lastRec.txId;
      finalDecision = lastRec.decision;
      this.currentTx = {
        txId: lastRec.txId,
        ops: cloneValue(lastRec.ops),
        state: finalState,
        phase: 'COMPLETE',
        decision: lastRec.decision,
        prepareDecision: lastRec.decision,
        votes: cloneValue(lastRec.votes),
        timedOutParticipants: [],
        abortedParticipants: [],
        ackedShards: Array.from(lastRec.ackedShards),
        startedAt: lastRec.startedAt,
        finishedAt: this._timestamp(),
        recovered: false
      };
    } else if (!recovered) {
      this.currentTx = null;
    }

    this.crashed = false;
    this.crashStage = null;
    this.coordinatorState = finalState;
    this.history = rebuiltHistory;
    this.metrics.totalTx = txOrder.length;
    this.metrics.committedTx = committedCount;
    this.metrics.abortedTx = abortedCount;
    this.metrics.recoveries += 1;

    this.volatileMemory = {
      activeTxId,
      phase: finalState,
      prepareVotes: this.currentTx ? cloneValue(this.currentTx.votes) : {},
      prepareDecision: finalDecision,
      ackedShards: this.currentTx ? [...this.currentTx.ackedShards] : []
    };

    const recoveryComplete = this._appendWal({
      txId: activeTxId || 'SYSTEM',
      type: WAL_TYPES.RECOVERY_COMPLETE,
      phase: 'RECOVERY',
      actor: 'coordinator',
      decision: finalDecision,
      detail: recovered
        ? `Recovery finished: ${activeTxId} resolved via ${resolution} → ${finalState}`
        : `Recovery check finished: no incomplete transactions found (${finalState})`
    });
    emittedWal.push(recoveryComplete);

    if (arrows.length > 0) {
      this.phaseArrows = arrows;
    }

    this.lastRecoverySummary = {
      recovered,
      txId: activeTxId,
      resolution,
      decision: finalDecision,
      state: finalState,
      replayedParticipants: [...replayedParticipants]
    };

    this._emit();

    return {
      ok: true,
      recovered,
      txId: activeTxId,
      resolution,
      decision: finalDecision,
      state: finalState,
      replayedParticipants: [...replayedParticipants],
      participants: cloneValue(this.participants),
      walEntries: cloneValue(emittedWal),
      phaseArrows: cloneValue(this.phaseArrows)
    };
  }

  /**
   * Returns an immutable copy of the durable Write-Ahead Log.
   */
  getWalSnapshot() {
    return cloneValue(this.wal);
  }

  /**
   * Returns a full snapshot of coordinator, shard, arrow, WAL, and metrics state.
   */
  getStateSnapshot() {
    return {
      coordinatorState: this.coordinatorState,
      crashed: this.crashed,
      crashStage: this.crashStage,
      currentTx: this.currentTx ? cloneValue(this.currentTx) : null,
      participants: cloneValue(this.participants),
      wal: cloneValue(this.wal),
      history: cloneValue(this.history),
      phaseArrows: cloneValue(this.phaseArrows),
      lastRecoverySummary: this.lastRecoverySummary ? cloneValue(this.lastRecoverySummary) : null,
      metrics: cloneValue(this.metrics)
    };
  }

  _applyCommitToShard(shard, txId, ops) {
    if (!shard.appliedTxIds.includes(txId)) {
      const taggedOps = (ops || []).map((op) => ({
        txId,
        ...cloneValue(op)
      }));
      shard.committedOps.push(...taggedOps);
      shard.appliedTxIds.push(txId);
    }
    shard.state = PARTICIPANT_STATES.COMMITTED;
    shard.preparedTxId = null;
    shard.lockedResources = [];
    shard.lastMessage = `Committed ${txId} (${shard.committedOps.length} total ops)`;
  }

  _applyAbortToShard(shard, txId) {
    shard.state = PARTICIPANT_STATES.ABORTED;
    shard.preparedTxId = null;
    shard.lockedResources = [];
    shard.lastMessage = `Aborted ${txId}; locks released, 0 ops applied`;
  }

  _assertNotCrashed(message) {
    if (this.crashed || this.coordinatorState === TX_STATES.CRASHED) {
      throw new Error(message);
    }
  }

  _recordHistory(tx) {
    this.history.push({
      txId: tx.txId,
      decision: tx.decision,
      state: tx.state,
      opsCount: tx.ops.length,
      recovered: Boolean(tx.recovered),
      timestamp: tx.finishedAt || this._timestamp()
    });
  }

  _timestamp() {
    this._tick += 1;
    if (this._now) {
      return String(this._now());
    }
    return `T+${String(this._tick).padStart(4, '0')}`;
  }

  _appendWal(entry) {
    const lsn = this._nextLsn;
    this._nextLsn += 1;
    const record = {
      lsn,
      seq: lsn,
      txId: entry.txId,
      type: entry.type,
      phase: entry.phase,
      actor: entry.actor,
      detail: entry.detail,
      decision: entry.decision || null,
      vote: entry.vote || null,
      ops: entry.ops ? cloneValue(entry.ops) : null,
      participants: entry.participants ? [...entry.participants] : null,
      recovered: Boolean(entry.recovered),
      flushed: true,
      timestamp: this._timestamp()
    };
    this.wal.push(record);
    this.metrics.walEntries = this.wal.length;
    return record;
  }

  _emit() {
    if (this._onUpdate) {
      this._onUpdate(this.getStateSnapshot());
    }
  }
}

/* ==========================================================================
   Browser UI Controller (auto-initializes only when [data-2pc-lab] is present)
   ========================================================================== */

function parsePayloadInput(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    throw new Error('Enter at least one operation or JSON payload before starting a transaction.');
  }

  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    const parsed = JSON.parse(trimmed);
    return Array.isArray(parsed) ? parsed : [parsed];
  }

  return trimmed
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => ({ action: 'SECURITY_OP', detail: line }));
}

function createEl(tag, className, textContent) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (textContent !== undefined && textContent !== null) {
    el.textContent = String(textContent);
  }
  return el;
}

function stateBadgeClass(state) {
  const normalized = String(state || 'IDLE').toLowerCase();
  if (normalized === 'preparing') return 'state-init';
  if (normalized === 'committing') return 'state-prepared';
  if (normalized === 'aborting') return 'state-aborted';
  return `state-${normalized}`;
}

function walToneClass(type) {
  if (type === WAL_TYPES.DECISION_COMMIT || type === WAL_TYPES.VOTE_COMMIT) return 'wal-commit';
  if (type === WAL_TYPES.DECISION_ABORT || type === WAL_TYPES.VOTE_ABORT) return 'wal-abort';
  if (type === WAL_TYPES.VOTE_TIMEOUT) return 'wal-timeout';
  if (type === WAL_TYPES.COORDINATOR_CRASH) return 'wal-crash';
  if (
    type === WAL_TYPES.RECOVERY_START ||
    type === WAL_TYPES.RECOVERY_REPLAY ||
    type === WAL_TYPES.RECOVERY_COMPLETE
  ) {
    return 'wal-recovery';
  }
  return 'wal-neutral';
}

export function initSentinelTwoPhaseLab() {
  if (typeof document === 'undefined') return null;
  const root = document.querySelector('[data-2pc-lab]');
  if (!root) return null;

  const coordinator = new CybersecuritySentinelTwoPhaseCoordinator();
  let walFilter = 'ALL';
  let txCounter = 2044;

  const els = {
    txIdInput: document.getElementById('tx-id-input'),
    newTxIdBtn: document.getElementById('new-tx-id-btn'),
    payloadInput: document.getElementById('tx-payload-input'),
    presetContainer: document.getElementById('preset-buttons'),
    beginBtn: document.getElementById('begin-tx-btn'),
    prepareBtn: document.getElementById('prepare-btn'),
    commitAbortBtn: document.getElementById('commit-abort-btn'),
    runFullBtn: document.getElementById('run-full-btn'),
    crashStageSelect: document.getElementById('crash-stage-select'),
    crashBtn: document.getElementById('crash-btn'),
    recoverBtn: document.getElementById('recover-btn'),
    resetBtn: document.getElementById('reset-btn'),
    statusBanner: document.getElementById('status-banner'),
    metricState: document.getElementById('metric-coord-state'),
    metricTx: document.getElementById('metric-active-tx'),
    metricLsn: document.getElementById('metric-wal-lsn'),
    metricRecoveries: document.getElementById('metric-recoveries'),
    coordCard: document.getElementById('coordinator-card'),
    coordStateBadge: document.getElementById('coordinator-state-badge'),
    coordMeta: document.getElementById('coordinator-meta'),
    arrowsTrack: document.getElementById('phase-arrows-track'),
    shardsGrid: document.getElementById('shards-grid'),
    walTimeline: document.getElementById('wal-timeline'),
    walCountBadge: document.getElementById('wal-count-badge'),
    walFilters: document.getElementById('wal-filter-bar'),
    historyList: document.getElementById('tx-history-list')
  };

  function setStatus(message, tone = 'info') {
    if (!els.statusBanner) return;
    els.statusBanner.textContent = message;
    els.statusBanner.className = `status-banner status-${tone}`;
  }

  function renderCoordinator(snap) {
    if (els.metricState) {
      els.metricState.textContent = snap.coordinatorState;
      els.metricState.className = `chip-value ${stateBadgeClass(snap.coordinatorState)}`;
    }
    if (els.metricTx) {
      els.metricTx.textContent = snap.currentTx ? snap.currentTx.txId : 'NONE';
    }
    if (els.metricLsn) {
      const latestLsn = snap.wal.length > 0 ? snap.wal[snap.wal.length - 1].lsn : 0;
      els.metricLsn.textContent = `LSN #${latestLsn}`;
    }
    if (els.metricRecoveries) {
      els.metricRecoveries.textContent = String(snap.metrics.recoveries);
    }

    if (els.coordCard) {
      els.coordCard.className = `node-card coordinator-card ${stateBadgeClass(snap.coordinatorState)}`;
    }
    if (els.coordStateBadge) {
      els.coordStateBadge.textContent = snap.coordinatorState;
      els.coordStateBadge.className = `state-pill ${stateBadgeClass(snap.coordinatorState)}`;
    }
    if (els.coordMeta) {
      const lines = [];
      if (snap.crashed) {
        lines.push(`STATUS: Volatile memory lost (${snap.crashStage})`);
        lines.push(`DURABLE WAL: ${snap.wal.length} flushed record(s) intact`);
        lines.push('ACTION: Click "Recover from WAL" to restore determinism');
      } else if (snap.currentTx) {
        lines.push(`TX ID: ${snap.currentTx.txId}`);
        lines.push(`OPS: ${snap.currentTx.ops.length} payload operation(s)`);
        const decisionText = snap.currentTx.decision || snap.currentTx.prepareDecision || 'PENDING';
        lines.push(`DECISION: ${decisionText}`);
        if (snap.lastRecoverySummary && snap.lastRecoverySummary.recovered) {
          lines.push(`RECOVERY: ${snap.lastRecoverySummary.resolution}`);
        }
      } else {
        lines.push('TX ID: Awaiting beginTransaction()');
        lines.push(`SHARDS: ${snap.participants.length} registered participants`);
        lines.push('INVARIANT: All-or-nothing atomicity active');
      }

      const nodes = lines.map((text) => createEl('li', 'meta-line', text));
      els.coordMeta.replaceChildren(...nodes);
    }
  }

  function renderArrows(snap) {
    if (!els.arrowsTrack) return;
    if (snap.phaseArrows.length === 0) {
      const placeholder = createEl(
        'div',
        'arrow-empty',
        'Phase 1 (PREPARE / VOTES) and Phase 2 (GLOBAL_COMMIT / GLOBAL_ABORT / ACK) transitions appear here.'
      );
      els.arrowsTrack.replaceChildren(placeholder);
      return;
    }

    const items = snap.phaseArrows.map((arrow) => {
      const row = createEl('div', `phase-arrow arrow-${arrow.tone} dir-${arrow.direction}`);
      const phaseTag = createEl('span', 'arrow-phase-tag', arrow.phase);
      const line = createEl('span', 'arrow-shaft');
      const label = createEl('span', 'arrow-label', arrow.label);
      row.append(phaseTag, line, label);
      return row;
    });

    els.arrowsTrack.replaceChildren(...items);
  }

  function renderShards(snap) {
    if (!els.shardsGrid) return;

    const cards = snap.participants.map((shard) => {
      const card = createEl('article', `node-card shard-card ${stateBadgeClass(shard.state)}`);
      card.setAttribute('data-shard-id', shard.id);

      const header = createEl('div', 'card-top');
      const titleWrap = createEl('div', 'shard-title-wrap');
      titleWrap.append(
        createEl('h3', 'card-title', shard.id),
        createEl('span', 'shard-subtitle', `${shard.label} · ${shard.region}`)
      );
      const pill = createEl('span', `state-pill ${stateBadgeClass(shard.state)}`, shard.state);
      header.append(titleWrap, pill);

      const voteGroup = createEl('div', 'vote-toggle-group');
      voteGroup.setAttribute('role', 'radiogroup');
      voteGroup.setAttribute('aria-label', `${shard.id} vote behavior`);

      const modes = [
        { value: VOTE_MODES.READY, label: 'Ready' },
        { value: VOTE_MODES.ABORT, label: 'Abort' },
        { value: VOTE_MODES.TIMEOUT, label: 'Timeout' }
      ];

      modes.forEach(({ value, label }) => {
        const isActive = shard.voteMode === value;
        const btn = createEl(
          'button',
          `vote-pill vote-mode-${value.toLowerCase()}${isActive ? ' is-active' : ''}`,
          label
        );
        btn.type = 'button';
        btn.setAttribute('role', 'radio');
        btn.setAttribute('aria-checked', String(isActive));
        btn.addEventListener('click', () => {
          coordinator.setParticipantVote(shard.id, value);
          setStatus(`Shard "${shard.id}" vote mode set to ${value}.`, 'info');
          render();
        });
        voteGroup.append(btn);
      });

      const details = createEl('dl', 'shard-details');
      const addRow = (k, v) => {
        const row = createEl('div', 'detail-row');
        row.append(createEl('dt', null, k), createEl('dd', null, v));
        details.append(row);
      };
      addRow('Last Vote', shard.lastVote || '—');
      addRow('Lock State', shard.lockedResources.length > 0 ? `${shard.lockedResources.length} locked` : 'Released');
      addRow('Committed Ops', String(shard.committedOps.length));
      addRow('Latency', shard.lastLatencyMs > 0 ? `${shard.lastLatencyMs} ms` : '—');

      const message = createEl('p', 'shard-message', shard.lastMessage);

      card.append(header, voteGroup, details, message);
      return card;
    });

    els.shardsGrid.replaceChildren(...cards);
  }

  function renderWal(snap) {
    if (!els.walTimeline) return;
    if (els.walCountBadge) {
      els.walCountBadge.textContent = `${snap.wal.length} entries`;
    }

    const filtered = snap.wal.filter((entry) => {
      if (walFilter === 'ALL') return true;
      if (walFilter === 'DECISIONS') {
        return entry.type === WAL_TYPES.DECISION_COMMIT || entry.type === WAL_TYPES.DECISION_ABORT || entry.type === WAL_TYPES.COMPLETE;
      }
      if (walFilter === 'VOTES') {
        return entry.type === WAL_TYPES.VOTE_COMMIT || entry.type === WAL_TYPES.VOTE_ABORT || entry.type === WAL_TYPES.VOTE_TIMEOUT;
      }
      if (walFilter === 'RECOVERY') {
        return (
          entry.type === WAL_TYPES.COORDINATOR_CRASH ||
          entry.type === WAL_TYPES.RECOVERY_START ||
          entry.type === WAL_TYPES.RECOVERY_REPLAY ||
          entry.type === WAL_TYPES.RECOVERY_COMPLETE ||
          entry.recovered
        );
      }
      return true;
    });

    if (filtered.length === 0) {
      const empty = createEl(
        'li',
        'wal-empty',
        snap.wal.length === 0
          ? 'WAL is empty. Begin a transaction to append durable records.'
          : `No WAL entries match filter "${walFilter}".`
      );
      els.walTimeline.replaceChildren(empty);
      return;
    }

    const items = filtered.map((entry) => {
      const li = createEl('li', `wal-entry ${walToneClass(entry.type)}`);
      const marker = createEl('span', 'wal-lsn-badge', `LSN ${entry.lsn}`);
      const body = createEl('div', 'wal-entry-body');

      const top = createEl('div', 'wal-entry-top');
      top.append(
        createEl('span', 'wal-type-chip', entry.type),
        createEl('span', 'wal-meta-chip', entry.txId),
        createEl('span', 'wal-meta-chip actor-chip', entry.actor),
        createEl('span', 'wal-timestamp', `${entry.timestamp} · FSYNC`)
      );

      const desc = createEl('p', 'wal-detail', entry.detail);
      body.append(top, desc);
      li.append(marker, body);
      return li;
    });

    els.walTimeline.replaceChildren(...items);
  }

  function renderHistory(snap) {
    if (!els.historyList) return;
    if (snap.history.length === 0) {
      els.historyList.replaceChildren(createEl('li', 'history-empty', 'No finalized transactions yet.'));
      return;
    }

    const items = [...snap.history].reverse().map((item) => {
      const li = createEl('li', `history-item ${stateBadgeClass(item.state)}`);
      const badge = createEl('span', `state-pill ${stateBadgeClass(item.state)}`, item.state);
      const text = createEl(
        'span',
        'history-summary',
        `${item.txId} · ${item.opsCount} op(s)${item.recovered ? ' · recovered via WAL' : ''}`
      );
      const ts = createEl('span', 'history-time', item.timestamp);
      li.append(badge, text, ts);
      return li;
    });

    els.historyList.replaceChildren(...items);
  }

  function syncButtons(snap) {
    const isInFlight =
      snap.coordinatorState === TX_STATES.INIT ||
      snap.coordinatorState === TX_STATES.PREPARING ||
      snap.coordinatorState === TX_STATES.PREPARED ||
      snap.coordinatorState === TX_STATES.COMMITTING ||
      snap.coordinatorState === TX_STATES.ABORTING;

    if (els.beginBtn) els.beginBtn.disabled = snap.crashed || isInFlight;
    if (els.prepareBtn) els.prepareBtn.disabled = snap.crashed || snap.coordinatorState !== TX_STATES.INIT;
    if (els.commitAbortBtn) els.commitAbortBtn.disabled = snap.crashed || snap.coordinatorState !== TX_STATES.PREPARED;
    if (els.runFullBtn) els.runFullBtn.disabled = snap.crashed || isInFlight;
    if (els.crashBtn) els.crashBtn.disabled = snap.crashed;
    if (els.recoverBtn) els.recoverBtn.disabled = !snap.crashed;
  }

  function render() {
    const snap = coordinator.getStateSnapshot();
    renderCoordinator(snap);
    renderArrows(snap);
    renderShards(snap);
    renderWal(snap);
    renderHistory(snap);
    syncButtons(snap);
  }

  function handleBegin() {
    try {
      const txId = els.txIdInput ? els.txIdInput.value.trim() : '';
      const ops = parsePayloadInput(els.payloadInput ? els.payloadInput.value : '');
      const res = coordinator.beginTransaction(txId, ops);
      setStatus(`Began ${res.txId} with ${res.ops.length} operation(s). Ready for Phase 1 (PREPARE).`, 'info');
      render();
      return true;
    } catch (err) {
      setStatus(err.message, 'error');
      return false;
    }
  }

  function handlePrepare() {
    try {
      const res = coordinator.runPreparePhase();
      if (res.allPrepared) {
        setStatus(
          `Phase 1 complete for ${res.txId}: unanimous VOTE_COMMIT. Proceed to Commit or simulate a crash.`,
          'success'
        );
      } else {
        setStatus(
          `Phase 1 complete for ${res.txId}: abort triggered (aborts: ${res.abortedParticipants.length}, timeouts: ${res.timedOutParticipants.length}). Phase 2 will execute GLOBAL_ABORT.`,
          'warning'
        );
      }
      render();
      return true;
    } catch (err) {
      setStatus(err.message, 'error');
      return false;
    }
  }

  function handleCommitAbort() {
    try {
      const res = coordinator.runCommitOrAbort();
      setStatus(
        `Phase 2 complete for ${res.txId}: ${res.decision} finalized atomically across all ${res.participants.length} shards.`,
        res.decision === 'COMMIT' ? 'success' : 'warning'
      );
      if (els.txIdInput) {
        els.txIdInput.value = `TX-SENTINEL-${txCounter++}`;
      }
      render();
      return true;
    } catch (err) {
      setStatus(err.message, 'error');
      return false;
    }
  }

  if (els.presetContainer) {
    const presetButtons = TX_PRESETS.map((preset) => {
      const btn = createEl('button', 'preset-chip', preset.label);
      btn.type = 'button';
      btn.addEventListener('click', () => {
        if (els.txIdInput) els.txIdInput.value = preset.txId;
        if (els.payloadInput) els.payloadInput.value = JSON.stringify(preset.ops, null, 2);
        setStatus(`Loaded preset "${preset.label}" (${preset.txId}).`, 'info');
      });
      return btn;
    });
    els.presetContainer.replaceChildren(...presetButtons);
  }

  if (els.newTxIdBtn) {
    els.newTxIdBtn.addEventListener('click', () => {
      if (els.txIdInput) els.txIdInput.value = `TX-SENTINEL-${txCounter++}`;
    });
  }

  if (els.beginBtn) els.beginBtn.addEventListener('click', handleBegin);
  if (els.prepareBtn) els.prepareBtn.addEventListener('click', handlePrepare);
  if (els.commitAbortBtn) els.commitAbortBtn.addEventListener('click', handleCommitAbort);

  if (els.runFullBtn) {
    els.runFullBtn.addEventListener('click', () => {
      if (handleBegin() && handlePrepare()) {
        handleCommitAbort();
      }
    });
  }

  if (els.crashBtn) {
    els.crashBtn.addEventListener('click', () => {
      try {
        const stage = els.crashStageSelect ? els.crashStageSelect.value : CRASH_STAGES.BEFORE_DECISION;
        const res = coordinator.simulateCrash(stage);
        setStatus(
          `Coordinator CRASHED (${res.stage}). Volatile memory wiped — run "Recover from WAL" to replay durable state.`,
          'error'
        );
        render();
      } catch (err) {
        setStatus(err.message, 'error');
      }
    });
  }

  if (els.recoverBtn) {
    els.recoverBtn.addEventListener('click', () => {
      try {
        const res = coordinator.recoverFromWal();
        setStatus(
          res.recovered
            ? `WAL recovery completed for ${res.txId}: resolved via ${res.resolution} → ${res.state}.`
            : `WAL recovery scan completed: no incomplete transactions (${res.state}).`,
          res.state === TX_STATES.COMMITTED ? 'success' : 'warning'
        );
        render();
      } catch (err) {
        setStatus(err.message, 'error');
      }
    });
  }

  if (els.resetBtn) {
    els.resetBtn.addEventListener('click', () => {
      coordinator.reset();
      if (els.txIdInput) els.txIdInput.value = TX_PRESETS[0].txId;
      if (els.payloadInput) els.payloadInput.value = JSON.stringify(TX_PRESETS[0].ops, null, 2);
      setStatus('Simulator reset to clean initial state.', 'info');
      render();
    });
  }

  if (els.walFilters) {
    els.walFilters.querySelectorAll('[data-wal-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        walFilter = btn.getAttribute('data-wal-filter') || 'ALL';
        els.walFilters.querySelectorAll('[data-wal-filter]').forEach((el) => {
          el.classList.toggle('is-active', el === btn);
          el.setAttribute('aria-pressed', String(el === btn));
        });
        renderWal(coordinator.getStateSnapshot());
      });
    });
  }

  if (els.txIdInput && !els.txIdInput.value) {
    els.txIdInput.value = TX_PRESETS[0].txId;
  }
  if (els.payloadInput && !els.payloadInput.value) {
    els.payloadInput.value = JSON.stringify(TX_PRESETS[0].ops, null, 2);
  }

  render();
  setStatus('Ready. Configure shard vote modes, then begin a distributed 2PC transaction.', 'info');
  return coordinator;
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initSentinelTwoPhaseLab);
  } else {
    initSentinelTwoPhaseLab();
  }
}

/**
 * Festival Hub (Pulse Wave 2026) — Single-Decree Paxos Consensus Simulator
 * Isolated Showcase Module for CAREERFORGE (Issue #6231)
 *
 * Models Lamport Single-Decree Paxos (Synod) across Tokyo Cyber Dome acceptors:
 *  - Phase 1a (Prepare) / Phase 1b (Promise & Preemption NACK)
 *  - Phase 2a (Accept)  / Phase 2b (Accepted & Preemption NACK)
 *  - Highest-accepted-ballot value adoption & quorum intersection safety
 *  - Majority quorum gating and node offline/partition resilience
 */

const MAX_RPC_LOG_ENTRIES = 400;

/**
 * Compute majority quorum threshold for a cluster of N acceptors.
 * @param {number} acceptorCount
 * @returns {number}
 */
export function computeMajorityQuorum(acceptorCount) {
  if (!Number.isInteger(acceptorCount) || acceptorCount < 1) {
    throw new RangeError(`Acceptor count must be a positive integer (received ${acceptorCount}).`);
  }
  return Math.floor(acceptorCount / 2) + 1;
}

/**
 * Core Single-Decree Paxos cluster state machine.
 */
export class FestivalHubPaxosCluster {
  /**
   * @param {number} [acceptorCount=5]
   * @param {{ labels?: string[] }} [options={}]
   */
  constructor(acceptorCount = 5, options = {}) {
    this.labels = Array.isArray(options.labels) ? options.labels.slice() : null;
    this.reset(acceptorCount);
  }

  /**
   * Reset cluster state with optional new acceptor count.
   * @param {number} [acceptorCount=this.acceptorCount]
   */
  reset(acceptorCount = this.acceptorCount) {
    const count = acceptorCount ?? 5;
    this.quorumSize = computeMajorityQuorum(count);
    this.acceptorCount = count;
    this.acceptors = Array.from({ length: count }, (_, id) => ({
      id,
      label: this.labels?.[id] ?? `Dome-Acc-${id}`,
      online: true,
      promisedN: 0,
      acceptedN: 0,
      acceptedValue: null,
      lastEvent: 'IDLE',
      lastProposalId: null,
      lastBallot: 0,
    }));
    this.proposers = new Map();
    this.currentProposal = null;
    this.chosenValue = null;
    this.chosenMeta = null;
    this.decidedRounds = [];
    this.rpcLog = [];
    this._rpcSeq = 0;
  }

  /**
   * Resolve acceptor record by numeric index or id.
   * @param {number} id
   * @returns {object | null}
   */
  _findAcceptor(id) {
    if (!Number.isInteger(id)) return null;
    if (id >= 0 && id < this.acceptors.length && this.acceptors[id]?.id === id) {
      return this.acceptors[id];
    }
    return this.acceptors.find((acc) => acc.id === id) ?? null;
  }

  /**
   * Append a structured event to the RPC message timeline log.
   * @param {object} entry
   */
  _appendRpc(entry) {
    this._rpcSeq += 1;
    this.rpcLog.push({
      seq: this._rpcSeq,
      phase: entry.phase,
      type: entry.type,
      from: entry.from,
      to: entry.to,
      n: entry.n ?? null,
      value: entry.value ?? null,
      promisedN: entry.promisedN ?? null,
      acceptedN: entry.acceptedN ?? null,
      acceptedValue: entry.acceptedValue ?? null,
      ok: Boolean(entry.ok),
      detail: entry.detail ?? '',
    });
    if (this.rpcLog.length > MAX_RPC_LOG_ENTRIES) {
      this.rpcLog.splice(0, this.rpcLog.length - MAX_RPC_LOG_ENTRIES);
    }
  }

  /**
   * Toggle an acceptor node between online and offline (partitioned) state.
   * @param {number} id
   * @returns {boolean} New online status, or false if node does not exist
   */
  toggleAcceptorOnline(id) {
    const acceptor = this._findAcceptor(id);
    if (!acceptor) return false;
    acceptor.online = !acceptor.online;
    acceptor.lastEvent = acceptor.online ? 'ONLINE' : 'OFFLINE';
    this._appendRpc({
      phase: 'SYS',
      type: acceptor.online ? 'NODE_ONLINE' : 'NODE_OFFLINE',
      from: acceptor.label,
      to: 'CLUSTER',
      ok: acceptor.online,
      detail: acceptor.online
        ? `${acceptor.label} rejoined cluster quorum mesh`
        : `${acceptor.label} partitioned offline (drops incoming RPCs)`,
    });
    return acceptor.online;
  }

  /**
   * Explicitly set an acceptor's online/offline status.
   * @param {number} id
   * @param {boolean} online
   * @returns {boolean}
   */
  setAcceptorOnline(id, online) {
    const acceptor = this._findAcceptor(id);
    if (!acceptor) return false;
    const nextState = Boolean(online);
    if (acceptor.online !== nextState) {
      return this.toggleAcceptorOnline(id);
    }
    return acceptor.online;
  }

  /**
   * Count currently reachable acceptors.
   * @returns {number}
   */
  getOnlineCount() {
    return this.acceptors.reduce((sum, acc) => sum + (acc.online ? 1 : 0), 0);
  }

  /**
   * Phase 1a -> Phase 1b: Broadcast Prepare(n) from a Proposer to Acceptors.
   * Acceptors with promisedN < n record promise n and reply with any previously
   * accepted (acceptedN, acceptedValue). Acceptors with promisedN >= n reply NACK.
   *
   * @param {string} proposerId
   * @param {number} n
   * @param {*} value
   * @param {{ autoDeliverPromises?: boolean, targetAcceptorIds?: number[] }} [options={}]
   * @returns {Array<object>} Promise and NACK responses from reachable acceptors
   */
  prepare(proposerId, n, value, options = {}) {
    if (typeof proposerId !== 'string' || proposerId.trim() === '') {
      throw new TypeError('proposerId must be a non-empty string.');
    }
    if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) {
      throw new RangeError(`Proposal number n must be a positive finite number (received ${n}).`);
    }
    if (value === undefined || value === null) {
      throw new TypeError('Proposed value must not be null or undefined.');
    }

    const cleanId = proposerId.trim();
    const targetIds = Array.isArray(options.targetAcceptorIds)
      ? new Set(options.targetAcceptorIds)
      : null;
    const autoDeliverPromises = options.autoDeliverPromises !== false;

    const proposal = {
      proposerId: cleanId,
      n,
      originalValue: value,
      valueToPropose: value,
      highestAcceptedN: 0,
      adoptedFromAcceptorId: null,
      promises: [],
      prepareRejections: [],
      acceptAcks: [],
      acceptRejections: [],
      phase: 'PREPARE_SENT',
      decided: false,
    };

    this.proposers.set(cleanId, proposal);
    this.currentProposal = proposal;

    const targetLabels = this.acceptors
      .filter((acc) => !targetIds || targetIds.has(acc.id))
      .map((acc) => acc.label);

    this._appendRpc({
      phase: '1a',
      type: 'PREPARE',
      from: cleanId,
      to: targetIds ? targetLabels.join(', ') : `ALL (${this.acceptorCount})`,
      n,
      value,
      ok: true,
      detail: `Prepare(n=${n}) broadcast for candidate "${String(value)}"`,
    });

    const responses = [];

    for (const acc of this.acceptors) {
      if (targetIds && !targetIds.has(acc.id)) continue;

      if (!acc.online) {
        this._appendRpc({
          phase: '1a',
          type: 'OFFLINE_DROP',
          from: cleanId,
          to: acc.label,
          n,
          ok: false,
          detail: `Prepare(n=${n}) dropped — ${acc.label} is offline`,
        });
        continue;
      }

      if (n > acc.promisedN) {
        acc.promisedN = n;
        acc.lastEvent = 'PROMISED';
        acc.lastProposalId = cleanId;
        acc.lastBallot = n;

        const promise = {
          ok: true,
          proposerId: cleanId,
          acceptorId: acc.id,
          n,
          promisedN: n,
          acceptedN: acc.acceptedN,
          acceptedValue: acc.acceptedValue,
        };
        responses.push(promise);

        if (autoDeliverPromises) {
          this.receivePromise(acc.id, promise, cleanId);
        } else {
          this._appendRpc({
            phase: '1b',
            type: 'PROMISE_PENDING',
            from: acc.label,
            to: cleanId,
            n,
            promisedN: acc.promisedN,
            acceptedN: acc.acceptedN,
            acceptedValue: acc.acceptedValue,
            ok: true,
            detail: `Promise queued from ${acc.label} (acceptedN=${acc.acceptedN})`,
          });
        }
      } else {
        acc.lastEvent = 'NACK_PREPARE';
        acc.lastProposalId = cleanId;
        acc.lastBallot = n;

        const nack = {
          ok: false,
          proposerId: cleanId,
          acceptorId: acc.id,
          n,
          promisedN: acc.promisedN,
          acceptedN: acc.acceptedN,
          acceptedValue: acc.acceptedValue,
          reason: 'PREEMPTED',
        };
        responses.push(nack);
        proposal.prepareRejections.push(nack);

        this._appendRpc({
          phase: '1b',
          type: 'PROMISE_REJECT',
          from: acc.label,
          to: cleanId,
          n,
          promisedN: acc.promisedN,
          acceptedN: acc.acceptedN,
          acceptedValue: acc.acceptedValue,
          ok: false,
          detail: `NACK Prepare(n=${n}) — ${acc.label} already promised higher n=${acc.promisedN}`,
        });
      }
    }

    if (proposal.promises.length >= this.quorumSize) {
      proposal.phase = 'PROMISE_QUORUM';
    } else if (proposal.prepareRejections.length > 0) {
      proposal.phase = 'PREEMPTED';
    } else {
      proposal.phase = 'PROMISE_BLOCKED';
    }

    return responses;
  }

  /**
   * Phase 1b handler: Process a Promise response at the Proposer.
   * Enforces single-promise-per-acceptor deduplication, stale-ballot filtering,
   * and adoption of the value associated with the highest acceptedN seen.
   *
   * @param {number} acceptorId
   * @param {{ ok: boolean, acceptorId?: number, proposerId?: string, n?: number, acceptedN: number, acceptedValue: * }} promise
   * @param {string} [proposerId]
   * @returns {boolean} True if promise is valid and processed
   */
  receivePromise(acceptorId, promise, proposerId = undefined) {
    const resolvedId = proposerId ?? promise?.proposerId;
    const proposal = resolvedId ? this.proposers.get(resolvedId) : this.currentProposal;
    if (!proposal || !promise || !promise.ok) return false;

    if (promise.n !== undefined && promise.n !== proposal.n) {
      return false;
    }

    const accId = Number.isInteger(acceptorId) ? acceptorId : promise.acceptorId;
    if (!Number.isInteger(accId)) return false;

    const normalized = {
      ok: true,
      proposerId: proposal.proposerId,
      acceptorId: accId,
      n: promise.n ?? proposal.n,
      promisedN: promise.promisedN ?? proposal.n,
      acceptedN: Number.isFinite(promise.acceptedN) ? promise.acceptedN : 0,
      acceptedValue: promise.acceptedValue ?? null,
    };

    const existingIdx = proposal.promises.findIndex((p) => p.acceptorId === accId);
    let adoptedThisStep = false;

    if (existingIdx !== -1) {
      const existing = proposal.promises[existingIdx];
      if (
        normalized.acceptedN > existing.acceptedN &&
        normalized.acceptedValue !== null &&
        normalized.acceptedValue !== undefined
      ) {
        proposal.promises[existingIdx] = normalized;
      } else {
        return true;
      }
    } else {
      proposal.promises.push(normalized);
    }

    if (
      normalized.acceptedN > proposal.highestAcceptedN &&
      normalized.acceptedValue !== null &&
      normalized.acceptedValue !== undefined
    ) {
      proposal.highestAcceptedN = normalized.acceptedN;
      proposal.valueToPropose = normalized.acceptedValue;
      proposal.adoptedFromAcceptorId = accId;
      adoptedThisStep = true;
    }

    if (proposal.promises.length >= this.quorumSize && !proposal.decided) {
      proposal.phase = 'PROMISE_QUORUM';
    }

    const acc = this._findAcceptor(accId);
    const fromLabel = acc ? acc.label : `Dome-Acc-${accId}`;
    const hasPrior = normalized.acceptedN > 0 && normalized.acceptedValue !== null;
    const detail = adoptedThisStep
      ? `Promise(n=${proposal.n}) carries prior (n=${normalized.acceptedN}, "${String(normalized.acceptedValue)}") -> ADOPTED`
      : hasPrior
        ? `Promise(n=${proposal.n}) reports prior (n=${normalized.acceptedN}, "${String(normalized.acceptedValue)}")`
        : `Promise(n=${proposal.n}) granted with no prior accepted value`;

    this._appendRpc({
      phase: '1b',
      type: 'PROMISE',
      from: fromLabel,
      to: proposal.proposerId,
      n: proposal.n,
      promisedN: normalized.promisedN,
      acceptedN: normalized.acceptedN,
      acceptedValue: normalized.acceptedValue,
      ok: true,
      detail,
    });

    return true;
  }

  /**
   * Phase 2a -> Phase 2b: Broadcast Accept(n, v*) if the proposer holds a majority
   * quorum of Phase 1b promises. Acceptors accept iff n >= promisedN.
   *
   * @param {string | { proposerId?: string, targetAcceptorIds?: number[], incremental?: boolean }} [proposerIdOrOptions]
   * @returns {{
   *   accepted: boolean,
   *   chosenValue: *,
   *   proposerId: string | null,
   *   n: number | null,
   *   proposedValue: *,
   *   adoptedPriorValue: boolean,
   *   acceptedCount: number,
   *   rejectedCount: number,
   *   quorumSize: number,
   *   acks: Array<object>,
   *   nacks: Array<object>,
   *   reason: string
   * }}
   */
  proposeAccept(proposerIdOrOptions = undefined) {
    let targetProposerId;
    let options = {};

    if (typeof proposerIdOrOptions === 'string') {
      targetProposerId = proposerIdOrOptions;
    } else if (proposerIdOrOptions && typeof proposerIdOrOptions === 'object') {
      options = proposerIdOrOptions;
      targetProposerId = options.proposerId;
    }

    const proposal = targetProposerId
      ? this.proposers.get(targetProposerId)
      : this.currentProposal;

    if (!proposal) {
      return {
        accepted: false,
        chosenValue: this.chosenValue,
        proposerId: null,
        n: null,
        proposedValue: null,
        adoptedPriorValue: false,
        acceptedCount: 0,
        rejectedCount: 0,
        quorumSize: this.quorumSize,
        acks: [],
        nacks: [],
        reason: 'NO_ACTIVE_PROPOSAL',
      };
    }

    this.currentProposal = proposal;
    const adoptedPrior = proposal.highestAcceptedN > 0;

    if (proposal.promises.length < this.quorumSize) {
      proposal.phase = proposal.prepareRejections.length > 0 ? 'PREEMPTED' : 'PROMISE_BLOCKED';
      this._appendRpc({
        phase: '2a',
        type: 'ACCEPT_ABORTED',
        from: proposal.proposerId,
        to: 'CLUSTER',
        n: proposal.n,
        value: proposal.valueToPropose,
        ok: false,
        detail: `Phase 2a blocked: ${proposal.promises.length}/${this.quorumSize} promises collected`,
      });
      return {
        accepted: false,
        chosenValue: this.chosenValue,
        proposerId: proposal.proposerId,
        n: proposal.n,
        proposedValue: proposal.valueToPropose,
        adoptedPriorValue: adoptedPrior,
        acceptedCount: 0,
        rejectedCount: 0,
        quorumSize: this.quorumSize,
        acks: [],
        nacks: [],
        reason: 'INSUFFICIENT_PROMISES',
      };
    }

    const targetIds = Array.isArray(options.targetAcceptorIds)
      ? new Set(options.targetAcceptorIds)
      : null;
    const incremental = Boolean(options.incremental || targetIds);

    const targetLabels = this.acceptors
      .filter((acc) => !targetIds || targetIds.has(acc.id))
      .map((acc) => acc.label);

    this._appendRpc({
      phase: '2a',
      type: 'ACCEPT',
      from: proposal.proposerId,
      to: targetIds ? targetLabels.join(', ') : `ALL (${this.acceptorCount})`,
      n: proposal.n,
      value: proposal.valueToPropose,
      ok: true,
      detail: adoptedPrior
        ? `Accept(n=${proposal.n}, "${String(proposal.valueToPropose)}") using ADOPTED prior value`
        : `Accept(n=${proposal.n}, "${String(proposal.valueToPropose)}")`,
    });

    const acksThisWave = [];
    const nacksThisWave = [];

    for (const acc of this.acceptors) {
      if (targetIds && !targetIds.has(acc.id)) continue;

      if (!acc.online) {
        this._appendRpc({
          phase: '2a',
          type: 'OFFLINE_DROP',
          from: proposal.proposerId,
          to: acc.label,
          n: proposal.n,
          value: proposal.valueToPropose,
          ok: false,
          detail: `Accept(n=${proposal.n}) dropped — ${acc.label} is offline`,
        });
        continue;
      }

      if (proposal.n >= acc.promisedN) {
        acc.promisedN = proposal.n;
        acc.acceptedN = proposal.n;
        acc.acceptedValue = proposal.valueToPropose;
        acc.lastEvent = 'ACCEPTED';
        acc.lastProposalId = proposal.proposerId;
        acc.lastBallot = proposal.n;

        const ack = {
          ok: true,
          proposerId: proposal.proposerId,
          acceptorId: acc.id,
          n: proposal.n,
          acceptedValue: acc.acceptedValue,
        };
        acksThisWave.push(ack);

        this._appendRpc({
          phase: '2b',
          type: 'ACCEPTED',
          from: acc.label,
          to: proposal.proposerId,
          n: proposal.n,
          value: acc.acceptedValue,
          acceptedN: acc.acceptedN,
          acceptedValue: acc.acceptedValue,
          ok: true,
          detail: `Accepted(n=${proposal.n}, "${String(acc.acceptedValue)}") persisted on ${acc.label}`,
        });
      } else {
        acc.lastEvent = 'NACK_ACCEPT';
        acc.lastProposalId = proposal.proposerId;
        acc.lastBallot = proposal.n;

        const nack = {
          ok: false,
          proposerId: proposal.proposerId,
          acceptorId: acc.id,
          n: proposal.n,
          promisedN: acc.promisedN,
          reason: 'PREEMPTED',
        };
        nacksThisWave.push(nack);

        this._appendRpc({
          phase: '2b',
          type: 'ACCEPT_REJECT',
          from: acc.label,
          to: proposal.proposerId,
          n: proposal.n,
          promisedN: acc.promisedN,
          ok: false,
          detail: `NACK Accept(n=${proposal.n}) — ${acc.label} promised higher n=${acc.promisedN}`,
        });
      }
    }

    if (incremental) {
      for (const ack of acksThisWave) {
        if (!proposal.acceptAcks.some((a) => a.acceptorId === ack.acceptorId)) {
          proposal.acceptAcks.push(ack);
        }
      }
      for (const nack of nacksThisWave) {
        if (!proposal.acceptRejections.some((r) => r.acceptorId === nack.acceptorId)) {
          proposal.acceptRejections.push(nack);
        }
      }
    } else {
      proposal.acceptAcks = acksThisWave;
      proposal.acceptRejections = nacksThisWave;
    }

    const totalAccepted = proposal.acceptAcks.length;
    const totalRejected = proposal.acceptRejections.length;

    if (totalAccepted >= this.quorumSize) {
      this.chosenValue = proposal.valueToPropose;
      proposal.decided = true;
      proposal.phase = 'CHOSEN';
      this.chosenMeta = {
        proposerId: proposal.proposerId,
        n: proposal.n,
        value: this.chosenValue,
        ackCount: totalAccepted,
        quorumSize: this.quorumSize,
        adoptedPriorValue: adoptedPrior,
      };
      if (
        !this.decidedRounds.some(
          (round) => round.proposerId === proposal.proposerId && round.n === proposal.n,
        )
      ) {
        this.decidedRounds.push({
          proposerId: proposal.proposerId,
          n: proposal.n,
          value: this.chosenValue,
          ackCount: totalAccepted,
        });
      }

      return {
        accepted: true,
        chosenValue: this.chosenValue,
        proposerId: proposal.proposerId,
        n: proposal.n,
        proposedValue: proposal.valueToPropose,
        adoptedPriorValue: adoptedPrior,
        acceptedCount: totalAccepted,
        rejectedCount: totalRejected,
        quorumSize: this.quorumSize,
        acks: proposal.acceptAcks.slice(),
        nacks: proposal.acceptRejections.slice(),
        reason: 'QUORUM_CHOSEN',
      };
    }

    proposal.phase = totalRejected > 0 ? 'PREEMPTED' : 'ACCEPT_BLOCKED';
    return {
      accepted: false,
      chosenValue: this.chosenValue,
      proposerId: proposal.proposerId,
      n: proposal.n,
      proposedValue: proposal.valueToPropose,
      adoptedPriorValue: adoptedPrior,
      acceptedCount: totalAccepted,
      rejectedCount: totalRejected,
      quorumSize: this.quorumSize,
      acks: proposal.acceptAcks.slice(),
      nacks: proposal.acceptRejections.slice(),
      reason: totalRejected > 0 ? 'PREEMPTED' : 'INSUFFICIENT_ACCEPT_QUORUM',
    };
  }

  /**
   * Return the consensus-decided value, or null if no proposal has reached majority quorum.
   * @returns {*}
   */
  getChosenValue() {
    return this.chosenValue;
  }

  /**
   * Verify single-decree Paxos safety: at most one distinct value can ever be chosen.
   * @returns {{ safe: boolean, decidedCount: number, uniqueValues: Array }}
   */
  verifySafetyInvariant() {
    const uniqueValues = Array.from(new Set(this.decidedRounds.map((round) => round.value)));
    return {
      safe: uniqueValues.length <= 1,
      decidedCount: this.decidedRounds.length,
      uniqueValues,
    };
  }

  /**
   * Return a cloned snapshot of cluster state for rendering or auditing.
   * @returns {object}
   */
  getSnapshot() {
    return {
      acceptorCount: this.acceptorCount,
      quorumSize: this.quorumSize,
      onlineCount: this.getOnlineCount(),
      chosenValue: this.chosenValue,
      chosenMeta: this.chosenMeta ? { ...this.chosenMeta } : null,
      currentProposal: this.currentProposal ? { ...this.currentProposal } : null,
      acceptors: this.acceptors.map((acc) => ({ ...acc })),
      proposers: Array.from(this.proposers.values()).map((prop) => ({
        ...prop,
        promises: prop.promises.slice(),
        prepareRejections: prop.prepareRejections.slice(),
        acceptAcks: prop.acceptAcks.slice(),
        acceptRejections: prop.acceptRejections.slice(),
      })),
      rpcLog: this.rpcLog.slice(),
      safety: this.verifySafetyInvariant(),
    };
  }
}

/* -------------------------------------------------------------------------- */
/* Browser Simulation Controller (Pulse Wave 2026 UI)                         */
/* -------------------------------------------------------------------------- */

const PHASE_LABELS = {
  IDLE: 'IDLE',
  PREPARE_SENT: '1a PREPARE SENT',
  PROMISE_QUORUM: '1b PROMISE QUORUM',
  PROMISE_BLOCKED: '1b QUORUM BLOCKED',
  PREEMPTED: 'PREEMPTED (NACK)',
  ACCEPT_BLOCKED: '2b QUORUM BLOCKED',
  CHOSEN: '2b DECREE CHOSEN',
};

const ACCEPTOR_STATUS_META = {
  IDLE: { text: 'READY', cls: 'badge-neutral' },
  ONLINE: { text: 'ONLINE', cls: 'badge-neutral' },
  OFFLINE: { text: 'OFFLINE', cls: 'badge-offline' },
  PROMISED: { text: '1b PROMISED', cls: 'badge-phase1' },
  ACCEPTED: { text: '2b ACCEPTED', cls: 'badge-phase2' },
  NACK_PREPARE: { text: '1b NACKED', cls: 'badge-nack' },
  NACK_ACCEPT: { text: '2b NACKED', cls: 'badge-nack' },
};

const RPC_BADGE_MAP = {
  PREPARE: { text: '1a PREPARE', cls: 'rpc-1a' },
  PROMISE: { text: '1b PROMISE', cls: 'rpc-1b' },
  PROMISE_PENDING: { text: '1b QUEUED', cls: 'rpc-1b' },
  PROMISE_REJECT: { text: '1b NACK', cls: 'rpc-nack' },
  ACCEPT: { text: '2a ACCEPT', cls: 'rpc-2a' },
  ACCEPTED: { text: '2b ACCEPTED', cls: 'rpc-2b' },
  ACCEPT_REJECT: { text: '2b NACK', cls: 'rpc-nack' },
  ACCEPT_ABORTED: { text: '2a BLOCKED', cls: 'rpc-nack' },
  OFFLINE_DROP: { text: 'DROPPED', cls: 'rpc-offline' },
  NODE_ONLINE: { text: 'NODE UP', cls: 'rpc-sys' },
  NODE_OFFLINE: { text: 'NODE DOWN', cls: 'rpc-offline' },
};

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

/**
 * Mount the interactive Paxos consensus simulator UI if running in a browser DOM.
 */
export function mountPaxosSimulatorUI() {
  if (typeof document === 'undefined') return null;

  const root = document.getElementById('paxos-app');
  if (!root) return null;

  const cluster = new FestivalHubPaxosCluster(5);
  let activeLogFilter = 'all';
  let lastBannerMessage =
    'Cluster initialized with 5 Tokyo Cyber Dome acceptors (majority quorum = 3). Trigger Phase 1a or run a competing scenario.';

  const refs = {
    clusterSize: document.getElementById('cluster-size'),
    resetBtn: document.getElementById('reset-cluster-btn'),
    clearLogBtn: document.getElementById('clear-log-btn'),
    onlineStat: document.getElementById('stat-online'),
    quorumStat: document.getElementById('stat-quorum'),
    chosenStat: document.getElementById('stat-chosen'),
    safetyStat: document.getElementById('stat-safety'),
    banner: document.getElementById('sim-banner'),
    acceptorGrid: document.getElementById('acceptor-grid'),
    rpcLogList: document.getElementById('rpc-log-list'),
    rpcCount: document.getElementById('rpc-count'),
    duelBtn: document.getElementById('duel-btn'),
    presetsRow: document.getElementById('decree-presets'),
    filterButtons: Array.from(document.querySelectorAll('[data-log-filter]')),
    scenarioButtons: Array.from(document.querySelectorAll('[data-scenario]')),
    proposers: {
      P1: {
        card: document.getElementById('proposer-card-p1'),
        nInput: document.getElementById('p1-n'),
        valInput: document.getElementById('p1-val'),
        prepBtn: document.getElementById('p1-prepare-btn'),
        accBtn: document.getElementById('p1-accept-btn'),
        runBtn: document.getElementById('p1-run-btn'),
        phaseBadge: document.getElementById('p1-phase-badge'),
        effectiveVal: document.getElementById('p1-effective-val'),
        adoptedBadge: document.getElementById('p1-adopted-badge'),
        promiseText: document.getElementById('p1-promise-meter-text'),
        promiseFill: document.getElementById('p1-promise-meter-fill'),
        promiseMeter: document.getElementById('p1-promise-meter'),
        acceptText: document.getElementById('p1-accept-meter-text'),
        acceptFill: document.getElementById('p1-accept-meter-fill'),
        acceptMeter: document.getElementById('p1-accept-meter'),
      },
      P2: {
        card: document.getElementById('proposer-card-p2'),
        nInput: document.getElementById('p2-n'),
        valInput: document.getElementById('p2-val'),
        prepBtn: document.getElementById('p2-prepare-btn'),
        accBtn: document.getElementById('p2-accept-btn'),
        runBtn: document.getElementById('p2-run-btn'),
        phaseBadge: document.getElementById('p2-phase-badge'),
        effectiveVal: document.getElementById('p2-effective-val'),
        adoptedBadge: document.getElementById('p2-adopted-badge'),
        promiseText: document.getElementById('p2-promise-meter-text'),
        promiseFill: document.getElementById('p2-promise-meter-fill'),
        promiseMeter: document.getElementById('p2-promise-meter'),
        acceptText: document.getElementById('p2-accept-meter-text'),
        acceptFill: document.getElementById('p2-accept-meter-fill'),
        acceptMeter: document.getElementById('p2-accept-meter'),
      },
    },
  };

  function highestSeenBallot(snapshot) {
    let maxN = 0;
    for (const acc of snapshot.acceptors) {
      if (acc.promisedN > maxN) maxN = acc.promisedN;
    }
    for (const prop of snapshot.proposers) {
      if (prop.n > maxN) maxN = prop.n;
    }
    return maxN;
  }

  function readProposerInputs(proposerId) {
    const ui = refs.proposers[proposerId];
    const rawN = Number(ui.nInput.value);
    const n = Number.isFinite(rawN) && rawN >= 1 ? Math.floor(rawN) : 1;
    ui.nInput.value = String(n);

    const rawVal = ui.valInput.value.trim();
    const val = rawVal || (proposerId === 'P1' ? 'MAIN_STAGE: NEON_APEX' : 'NEON_ARENA: CYBER_PULSE');
    ui.valInput.value = val;
    return { n, val };
  }

  function renderProposerCard(proposerId, snapshot) {
    const ui = refs.proposers[proposerId];
    const state = snapshot.proposers.find((p) => p.proposerId === proposerId) ?? null;
    const quorum = snapshot.quorumSize;

    const phase = state ? state.phase : 'IDLE';
    const isActive = snapshot.currentProposal?.proposerId === proposerId;
    ui.card.classList.toggle('is-active', Boolean(isActive));
    ui.card.dataset.phase = phase;

    ui.phaseBadge.textContent = PHASE_LABELS[phase] ?? phase;
    ui.phaseBadge.className = `phase-badge phase-badge--${phase.toLowerCase()}`;

    const adopted = Boolean(state && state.highestAcceptedN > 0);
    ui.adoptedBadge.hidden = !adopted;
    if (adopted) {
      ui.adoptedBadge.textContent = `ADOPTED FROM n=${state.highestAcceptedN}`;
    }

    ui.effectiveVal.textContent = state ? String(state.valueToPropose) : 'Awaiting Phase 1a';

    const promiseCount = state ? state.promises.length : 0;
    const acceptCount = state ? state.acceptAcks.length : 0;

    const promisePct = Math.min(100, Math.round((promiseCount / quorum) * 100));
    const acceptPct = Math.min(100, Math.round((acceptCount / quorum) * 100));

    ui.promiseText.textContent = `${promiseCount} / ${quorum} quorum`;
    ui.promiseFill.style.width = `${promisePct}%`;
    ui.promiseMeter.classList.toggle('is-quorum', promiseCount >= quorum);
    ui.promiseMeter.setAttribute('aria-valuenow', String(promiseCount));
    ui.promiseMeter.setAttribute('aria-valuemax', String(quorum));

    ui.acceptText.textContent = `${acceptCount} / ${quorum} quorum`;
    ui.acceptFill.style.width = `${acceptPct}%`;
    ui.acceptMeter.classList.toggle('is-quorum', acceptCount >= quorum);
    ui.acceptMeter.setAttribute('aria-valuenow', String(acceptCount));
    ui.acceptMeter.setAttribute('aria-valuemax', String(quorum));

    const canAccept = Boolean(state && state.promises.length >= quorum);
    ui.accBtn.disabled = !canAccept;
  }

  function renderAcceptors(snapshot) {
    const cards = snapshot.acceptors.map((acc) => {
      const card = el('article', 'acceptor-card');
      card.dataset.acceptorId = String(acc.id);
      card.dataset.online = String(acc.online);

      const statusKey = acc.online ? acc.lastEvent : 'OFFLINE';
      const statusMeta = ACCEPTOR_STATUS_META[statusKey] ?? ACCEPTOR_STATUS_META.IDLE;
      card.classList.add(acc.online ? 'is-online' : 'is-offline');
      if (acc.online && acc.lastEvent === 'ACCEPTED') card.classList.add('is-accepted');
      else if (acc.online && acc.lastEvent === 'PROMISED') card.classList.add('is-promised');
      else if (acc.online && (acc.lastEvent === 'NACK_PREPARE' || acc.lastEvent === 'NACK_ACCEPT')) {
        card.classList.add('is-nacked');
      }

      const head = el('div', 'acceptor-card__head');
      const titleGroup = el('div', 'acceptor-title-group');
      titleGroup.append(
        el('strong', 'acceptor-name', acc.label),
        el('span', 'acceptor-sub', `Node #${acc.id} · ${acc.online ? 'Mesh Connected' : 'Partitioned'}`),
      );

      const badge = el('span', `state-badge ${statusMeta.cls}`, statusMeta.text);
      head.append(titleGroup, badge);

      const metrics = el('dl', 'acceptor-metrics');
      const appendMetric = (labelText, valueText, highlightClass = '') => {
        const row = el('div', 'metric-row');
        row.append(
          el('dt', '', labelText),
          el('dd', highlightClass, valueText),
        );
        metrics.append(row);
      };

      appendMetric('promisedN', acc.promisedN > 0 ? `n = ${acc.promisedN}` : '0');
      appendMetric('acceptedN', acc.acceptedN > 0 ? `n = ${acc.acceptedN}` : '0');
      appendMetric(
        'acceptedValue',
        acc.acceptedValue !== null ? String(acc.acceptedValue) : '—',
        acc.acceptedValue !== null ? 'metric-value--decree' : '',
      );

      const toggleBtn = el(
        'button',
        `btn-node-toggle ${acc.online ? 'is-online' : 'is-offline'}`,
        acc.online ? 'Take Offline' : 'Bring Online',
      );
      toggleBtn.type = 'button';
      toggleBtn.setAttribute('aria-pressed', String(!acc.online));
      toggleBtn.dataset.toggleId = String(acc.id);

      card.append(head, metrics, toggleBtn);
      return card;
    });

    refs.acceptorGrid.replaceChildren(...cards);
  }

  function matchesFilter(entry) {
    if (activeLogFilter === 'all') return true;
    if (activeLogFilter === 'phase1') return entry.phase === '1a' || entry.phase === '1b';
    if (activeLogFilter === 'phase2') return entry.phase === '2a' || entry.phase === '2b';
    if (activeLogFilter === 'alerts') return !entry.ok;
    return true;
  }

  function renderRpcLog(snapshot) {
    const filtered = snapshot.rpcLog.filter(matchesFilter).slice().reverse();
    refs.rpcCount.textContent = `${filtered.length} events`;

    if (filtered.length === 0) {
      refs.rpcLogList.replaceChildren(
        el('li', 'rpc-empty', 'No RPC traffic matches this filter yet. Run Phase 1a Prepare to inspect protocol messages.'),
      );
      return;
    }

    const items = filtered.map((entry) => {
      const li = el('li', `rpc-item ${entry.ok ? 'is-ok' : 'is-alert'}`);
      const badgeMeta = RPC_BADGE_MAP[entry.type] ?? { text: entry.type, cls: 'rpc-sys' };

      const left = el('div', 'rpc-item__meta');
      left.append(
        el('span', 'rpc-seq', `#${String(entry.seq).padStart(3, '0')}`),
        el('span', `rpc-badge ${badgeMeta.cls}`, badgeMeta.text),
        el('span', 'rpc-route', `${entry.from} -> ${entry.to}`),
      );

      const detail = el('p', 'rpc-item__detail', entry.detail);
      li.append(left, detail);
      return li;
    });

    refs.rpcLogList.replaceChildren(...items);
  }

  function render(bannerOverride = null) {
    if (bannerOverride) lastBannerMessage = bannerOverride;
    const snapshot = cluster.getSnapshot();

    refs.onlineStat.textContent = `${snapshot.onlineCount} / ${snapshot.acceptorCount}`;
    refs.quorumStat.textContent = `${snapshot.quorumSize} of ${snapshot.acceptorCount}`;
    refs.chosenStat.textContent =
      snapshot.chosenValue !== null ? String(snapshot.chosenValue) : 'UNDECIDED';
    refs.chosenStat.classList.toggle('is-decided', snapshot.chosenValue !== null);

    refs.safetyStat.textContent = snapshot.safety.safe ? 'INVARIANT SAFE' : 'VIOLATION';
    refs.safetyStat.classList.toggle('is-safe', snapshot.safety.safe);

    refs.banner.textContent = lastBannerMessage;

    renderProposerCard('P1', snapshot);
    renderProposerCard('P2', snapshot);
    renderAcceptors(snapshot);
    renderRpcLog(snapshot);
  }

  function runPrepare(proposerId) {
    const { n, val } = readProposerInputs(proposerId);
    const responses = cluster.prepare(proposerId, n, val);
    const okCount = responses.filter((r) => r.ok).length;
    const nackCount = responses.filter((r) => !r.ok).length;
    const prop = cluster.proposers.get(proposerId);

    if (prop.highestAcceptedN > 0) {
      render(
        `${proposerId} Phase 1b gathered ${okCount}/${cluster.quorumSize} promises and ADOPTED prior value "${prop.valueToPropose}" from n=${prop.highestAcceptedN}.`,
      );
    } else if (okCount >= cluster.quorumSize) {
      render(
        `${proposerId} Phase 1b reached majority quorum (${okCount}/${cluster.quorumSize} promises) for n=${n}. Ready for Phase 2a Accept.`,
      );
    } else if (nackCount > 0) {
      render(
        `${proposerId} Phase 1a (n=${n}) was PREEMPTED by ${nackCount} acceptor(s) holding a higher promised ballot.`,
      );
    } else {
      render(
        `${proposerId} Phase 1a (n=${n}) stalled: only ${okCount}/${cluster.quorumSize} promises reachable (split/minority quorum).`,
      );
    }
  }

  function runAccept(proposerId) {
    const result = cluster.proposeAccept(proposerId);
    if (result.accepted) {
      const adoptNote = result.adoptedPriorValue ? ' (adopted prior accepted value)' : '';
      render(
        `CONSENSUS REACHED: ${proposerId} (n=${result.n}) committed "${result.chosenValue}" with ${result.acceptedCount}/${result.quorumSize} acceptances${adoptNote}.`,
      );
    } else if (result.reason === 'PREEMPTED') {
      render(
        `${proposerId} Phase 2a (n=${result.n}) PREEMPTED: acceptors rejected stale ballot (${result.acceptedCount}/${result.quorumSize} acks).`,
      );
    } else {
      render(
        `${proposerId} Phase 2a blocked (${result.reason}): ${result.acceptedCount}/${result.quorumSize} acceptances. Chosen value remains ${result.chosenValue ?? 'UNDECIDED'}.`,
      );
    }
  }

  function runFullRound(proposerId) {
    const { n, val } = readProposerInputs(proposerId);
    cluster.prepare(proposerId, n, val);
    runAccept(proposerId);
  }

  function runScenario(name) {
    const size = Number(refs.clusterSize.value) || 5;
    cluster.reset(size);

    if (name === 'happy') {
      refs.proposers.P1.nInput.value = '1';
      refs.proposers.P1.valInput.value = 'MAIN_STAGE: NEON_APEX_21:00';
      cluster.prepare('P1', 1, 'MAIN_STAGE: NEON_APEX_21:00');
      const res = cluster.proposeAccept('P1');
      render(`Scenario [Happy Path]: P1 committed "${res.chosenValue}" across ${res.acceptedCount}/${res.quorumSize} online nodes.`);
      return;
    }

    if (name === 'preemption') {
      refs.proposers.P1.nInput.value = '1';
      refs.proposers.P1.valInput.value = 'MAIN_STAGE: NEON_APEX_21:00';
      refs.proposers.P2.nInput.value = '2';
      refs.proposers.P2.valInput.value = 'NEON_ARENA: CYBER_PULSE_21:30';
      cluster.prepare('P1', 1, 'MAIN_STAGE: NEON_APEX_21:00');
      cluster.prepare('P2', 2, 'NEON_ARENA: CYBER_PULSE_21:30');
      const p1Res = cluster.proposeAccept('P1');
      const p2Res = cluster.proposeAccept('P2');
      render(
        `Scenario [Preemption]: P1(n=1) rejected (${p1Res.reason}), while P2(n=2) committed "${p2Res.chosenValue}" cleanly.`,
      );
      return;
    }

    if (name === 'adoption') {
      refs.proposers.P1.nInput.value = '1';
      refs.proposers.P1.valInput.value = 'LASER_SYNC: DOME_OVERDRIVE';
      refs.proposers.P2.nInput.value = '2';
      refs.proposers.P2.valInput.value = 'STAGE_ALT: BACKUP_SET';

      cluster.prepare('P1', 1, 'LASER_SYNC: DOME_OVERDRIVE');
      cluster.proposeAccept('P1');

      // Partition first (quorumSize - 1) nodes offline while preserving a majority quorum
      const offlineCount = cluster.acceptorCount - cluster.quorumSize;
      for (let i = 0; i < offlineCount; i += 1) {
        cluster.setAcceptorOnline(i, false);
      }

      cluster.prepare('P2', 2, 'STAGE_ALT: BACKUP_SET');
      const p2Res = cluster.proposeAccept('P2');
      render(
        `Scenario [Prior Value Adoption]: ${offlineCount} node(s) offline, yet P2's majority quorum overlapped an acceptor holding "${p2Res.chosenValue}" and safely adopted it instead of "STAGE_ALT: BACKUP_SET".`,
      );
      return;
    }

    if (name === 'split-quorum') {
      refs.proposers.P1.nInput.value = '1';
      refs.proposers.P1.valInput.value = 'SPLIT_TEST_DECREE';
      const keepOnline = Math.max(1, cluster.quorumSize - 1);
      for (let i = keepOnline; i < cluster.acceptorCount; i += 1) {
        cluster.setAcceptorOnline(i, false);
      }
      cluster.prepare('P1', 1, 'SPLIT_TEST_DECREE');
      const res = cluster.proposeAccept('P1');
      render(
        `Scenario [Split-Quorum Safety]: Only ${keepOnline}/${cluster.quorumSize} nodes online (minority). Proposal blocked; chosen value remains ${res.chosenValue ?? 'UNDECIDED'}.`,
      );
    }
  }

  for (const id of ['P1', 'P2']) {
    const ui = refs.proposers[id];
    ui.prepBtn.addEventListener('click', () => runPrepare(id));
    ui.accBtn.addEventListener('click', () => runAccept(id));
    ui.runBtn.addEventListener('click', () => runFullRound(id));
  }

  refs.duelBtn?.addEventListener('click', () => {
    const p1 = readProposerInputs('P1');
    const p2 = readProposerInputs('P2');
    const base = highestSeenBallot(cluster.getSnapshot());
    const n1 = Math.max(p1.n, base + 1);
    const n2 = Math.max(p2.n, n1 + 1);
    refs.proposers.P1.nInput.value = String(n1);
    refs.proposers.P2.nInput.value = String(n2);

    cluster.prepare('P1', n1, p1.val);
    cluster.prepare('P2', n2, p2.val);
    const p1Result = cluster.proposeAccept('P1');
    const p2Result = cluster.proposeAccept('P2');
    render(
      `Competing Duel: P1(n=${n1}) failed (${p1Result.reason}); P2(n=${n2}) ${p2Result.accepted ? `committed "${p2Result.chosenValue}"` : `blocked (${p2Result.reason})`}.`,
    );
  });

  refs.acceptorGrid.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-toggle-id]');
    if (!btn) return;
    const nodeId = Number(btn.dataset.toggleId);
    const isNowOnline = cluster.toggleAcceptorOnline(nodeId);
    render(
      `Dome-Acc-${nodeId} is now ${isNowOnline ? 'ONLINE' : 'OFFLINE'}. Reachable nodes: ${cluster.getOnlineCount()} / ${cluster.acceptorCount} (need ${cluster.quorumSize} for quorum).`,
    );
  });

  refs.clusterSize?.addEventListener('change', () => {
    const nextSize = Number(refs.clusterSize.value) || 5;
    cluster.reset(nextSize);
    render(`Reconfigured cluster to ${nextSize} acceptors (majority quorum = ${cluster.quorumSize}).`);
  });

  refs.resetBtn?.addEventListener('click', () => {
    const size = Number(refs.clusterSize.value) || 5;
    cluster.reset(size);
    refs.proposers.P1.nInput.value = '1';
    refs.proposers.P2.nInput.value = '2';
    render(`Cluster reset to ${size} online acceptors (quorum = ${cluster.quorumSize}).`);
  });

  refs.clearLogBtn?.addEventListener('click', () => {
    cluster.rpcLog = [];
    render('Cleared RPC message timeline log (acceptor & proposer states preserved).');
  });

  refs.presetsRow?.addEventListener('click', (event) => {
    const chip = event.target.closest('[data-decree]');
    if (!chip) return;
    const targetId = chip.dataset.target === 'P2' ? 'P2' : 'P1';
    refs.proposers[targetId].valInput.value = chip.dataset.decree;
    render(`Loaded decree "${chip.dataset.decree}" into ${targetId}.`);
  });

  for (const btn of refs.filterButtons) {
    btn.addEventListener('click', () => {
      activeLogFilter = btn.dataset.logFilter || 'all';
      for (const b of refs.filterButtons) {
        const active = b === btn;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-pressed', String(active));
      }
      render();
    });
  }

  for (const btn of refs.scenarioButtons) {
    btn.addEventListener('click', () => {
      runScenario(btn.dataset.scenario);
    });
  }

  render();
  return cluster;
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => mountPaxosSimulatorUI());
  } else {
    mountPaxosSimulatorUI();
  }
}

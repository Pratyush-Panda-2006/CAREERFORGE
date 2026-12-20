/**
 * Aetheria Studio — Single-Decree Paxos Consensus Simulator
 * Isolated Showcase Module for CAREERFORGE (Issue #6219)
 *
 * Implements Lamport Single-Decree Paxos (Synod) across edge studio acceptors:
 *  - Phase 1a (Prepare) / Phase 1b (Promise & Preemption NACK)
 *  - Phase 2a (Accept)  / Phase 2b (Accepted & Preemption NACK)
 *  - Highest-accepted-ballot value adoption & quorum intersection safety
 *  - Majority quorum gating and node offline / split-quorum resilience
 */

const MAX_RPC_LOG_ENTRIES = 400;

/**
 * Compute majority quorum threshold for a cluster of N acceptors.
 * @param {number} acceptorCount
 * @returns {number}
 */
export function computeMajorityQuorum(acceptorCount) {
  if (!Number.isInteger(acceptorCount) || acceptorCount < 1) {
    throw new RangeError(
      `Acceptor count must be a positive integer (received ${acceptorCount}).`,
    );
  }
  return Math.floor(acceptorCount / 2) + 1;
}

/**
 * Core Single-Decree Paxos cluster state machine.
 */
export class AgencyStudioPaxosCluster {
  /**
   * @param {number} [acceptorCount=5]
   * @param {{ labels?: string[], maxRpcLog?: number }} [options={}]
   */
  constructor(acceptorCount = 5, options = {}) {
    this.labels = Array.isArray(options.labels) ? options.labels.slice() : null;
    this.maxRpcLog =
      Number.isInteger(options.maxRpcLog) && options.maxRpcLog > 0
        ? options.maxRpcLog
        : MAX_RPC_LOG_ENTRIES;
    this.reset(acceptorCount);
  }

  /**
   * Reset cluster state with an optional new acceptor count.
   * @param {number} [acceptorCount=this.acceptorCount]
   */
  reset(acceptorCount = this.acceptorCount) {
    const count = acceptorCount ?? 5;
    this.quorumSize = computeMajorityQuorum(count);
    this.acceptorCount = count;
    this.acceptors = Array.from({ length: count }, (_, id) => ({
      id,
      label: this.labels?.[id] ?? `Studio-Acc-${id}`,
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
   * Resolve acceptor record by numeric id.
   * @param {number} id
   * @returns {object | null}
   */
  _findAcceptor(id) {
    if (!Number.isInteger(id) || id < 0 || id >= this.acceptorCount) {
      return null;
    }
    if (this.acceptors[id]?.id === id) {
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
    if (this.rpcLog.length > this.maxRpcLog) {
      this.rpcLog.splice(0, this.rpcLog.length - this.maxRpcLog);
    }
  }

  /**
   * Toggle an acceptor node between online and offline (partitioned) state.
   * @param {number} id
   * @returns {boolean} New online state, or false if node does not exist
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
        ? `${acceptor.label} rejoined studio quorum mesh`
        : `${acceptor.label} partitioned offline (drops incoming RPCs)`,
    });
    return acceptor.online;
  }

  /**
   * Explicitly set an acceptor's online/offline status.
   * @param {number} id
   * @param {boolean} online
   * @returns {boolean} Resulting online status, or false if node does not exist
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
      throw new RangeError(
        `Proposal number n must be a positive finite number (received ${n}).`,
      );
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
    } else if (autoDeliverPromises) {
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
   * @param {{ ok: boolean, acceptorId?: number, proposerId?: string, n?: number, promisedN?: number, acceptedN: number, acceptedValue: * }} promise
   * @param {string} [proposerId]
   * @returns {boolean} True if the promise is valid and processed
   */
  receivePromise(acceptorId, promise, proposerId = undefined) {
    const resolvedId = proposerId ?? promise?.proposerId;
    const proposal = resolvedId
      ? this.proposers.get(resolvedId)
      : this.currentProposal;
    if (!proposal || !promise || !promise.ok) return false;

    if (promise.n !== undefined && promise.n !== proposal.n) {
      return false;
    }

    const accId = Number.isInteger(acceptorId) ? acceptorId : promise.acceptorId;
    const acc = this._findAcceptor(accId);
    if (!acc) return false;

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

    const hasPrior =
      normalized.acceptedN > 0 && normalized.acceptedValue !== null;
    const detail = adoptedThisStep
      ? `Promise(n=${proposal.n}) carries prior (n=${normalized.acceptedN}, "${String(normalized.acceptedValue)}") -> ADOPTED`
      : hasPrior
        ? `Promise(n=${proposal.n}) reports prior (n=${normalized.acceptedN}, "${String(normalized.acceptedValue)}")`
        : `Promise(n=${proposal.n}) granted with no prior accepted value`;

    this._appendRpc({
      phase: '1b',
      type: 'PROMISE',
      from: acc.label,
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
    } else if (
      proposerIdOrOptions &&
      typeof proposerIdOrOptions === 'object'
    ) {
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
      proposal.phase =
        proposal.prepareRejections.length > 0 ? 'PREEMPTED' : 'PROMISE_BLOCKED';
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
        proposal.acceptRejections = proposal.acceptRejections.filter(
          (r) => r.acceptorId !== ack.acceptorId,
        );
        const existingIdx = proposal.acceptAcks.findIndex(
          (a) => a.acceptorId === ack.acceptorId,
        );
        if (existingIdx === -1) {
          proposal.acceptAcks.push(ack);
        } else {
          proposal.acceptAcks[existingIdx] = ack;
        }
      }
      for (const nack of nacksThisWave) {
        proposal.acceptAcks = proposal.acceptAcks.filter(
          (a) => a.acceptorId !== nack.acceptorId,
        );
        const existingIdx = proposal.acceptRejections.findIndex(
          (r) => r.acceptorId === nack.acceptorId,
        );
        if (existingIdx === -1) {
          proposal.acceptRejections.push(nack);
        } else {
          proposal.acceptRejections[existingIdx] = nack;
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
          (round) =>
            round.proposerId === proposal.proposerId && round.n === proposal.n,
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
    const uniqueValues = Array.from(
      new Set(this.decidedRounds.map((round) => round.value)),
    );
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

/* ============================================================================
 * Browser UI Controller — Aetheria Studio Paxos Consensus Workbench
 * ========================================================================== */

function escapeHtml(raw) {
  return String(raw)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function getPhaseBadgeMeta(entry) {
  if (entry.type === 'OFFLINE_DROP') {
    return { label: 'DROP', cls: 'badge-drop' };
  }
  if (entry.phase === '1a') {
    return { label: '1a · PREPARE', cls: 'badge-1a' };
  }
  if (entry.phase === '1b') {
    return entry.ok
      ? { label: '1b · PROMISE', cls: 'badge-1b' }
      : { label: '1b · NACK', cls: 'badge-nack' };
  }
  if (entry.phase === '2a') {
    return entry.ok
      ? { label: '2a · ACCEPT', cls: 'badge-2a' }
      : { label: '2a · ABORT', cls: 'badge-nack' };
  }
  if (entry.phase === '2b') {
    return entry.ok
      ? { label: '2b · ACCEPTED', cls: 'badge-2b' }
      : { label: '2b · NACK', cls: 'badge-nack' };
  }
  return { label: 'SYS', cls: 'badge-sys' };
}

function getProposerPhaseMeta(phase) {
  switch (phase) {
    case 'PREPARE_SENT':
      return { label: 'PREPARE SENT', cls: 'state-prepare' };
    case 'PROMISE_QUORUM':
      return { label: 'PROMISE QUORUM', cls: 'state-promise' };
    case 'CHOSEN':
      return { label: 'CHOSEN', cls: 'state-chosen' };
    case 'PREEMPTED':
      return { label: 'PREEMPTED', cls: 'state-preempted' };
    case 'PROMISE_BLOCKED':
    case 'ACCEPT_BLOCKED':
      return { label: 'QUORUM BLOCKED', cls: 'state-blocked' };
    default:
      return { label: 'IDLE', cls: 'state-idle' };
  }
}

export function mountPaxosSimulator() {
  const root = document.querySelector('[data-paxos-studio]');
  if (!root) return null;

  const byId = (id) => document.getElementById(id);

  const clusterSizeSelect = byId('paxos-cluster-size');
  const statusBanner = byId('paxos-status-banner');
  const statusMsg = byId('paxos-status-msg');
  const metricTopology = byId('metric-topology');
  const metricQuorumSub = byId('metric-quorum-sub');
  const metricOnline = byId('metric-online');
  const metricOnlineSub = byId('metric-online-sub');
  const metricChosen = byId('metric-chosen');
  const metricChosenSub = byId('metric-chosen-sub');
  const metricSafety = byId('metric-safety');
  const metricSafetySub = byId('metric-safety-sub');

  const proposerGrid = byId('proposer-grid');
  const acceptorGrid = byId('acceptor-grid');
  const rpcLogList = byId('rpc-log-list');
  const rpcCountBadge = byId('rpc-count-badge');
  const logFilterSelect = byId('rpc-filter');

  const p1BallotInput = byId('p1-ballot');
  const p1ValueInput = byId('p1-value');
  const p2BallotInput = byId('p2-ballot');
  const p2ValueInput = byId('p2-value');

  let cluster = new AgencyStudioPaxosCluster(Number(clusterSizeSelect.value) || 5);
  let activeFilter = 'ALL';

  const setBanner = (text, tone = 'info') => {
    statusMsg.textContent = text;
    statusBanner.dataset.tone = tone;
  };

  const renderProposers = (snap) => {
    const configs = [
      {
        id: 'P1',
        role: 'Primary Proposer',
        ballot: Number(p1BallotInput.value) || 1,
        candidate: p1ValueInput.value.trim() || 'RELEASE:BrandKit-v4',
      },
      {
        id: 'P2',
        role: 'Competing Proposer',
        ballot: Number(p2BallotInput.value) || 2,
        candidate: p2ValueInput.value.trim() || 'CANARY:MeshEngine-v9',
      },
    ];

    proposerGrid.innerHTML = configs
      .map((cfg) => {
        const state = snap.proposers.find((p) => p.proposerId === cfg.id) ?? null;
        const phaseMeta = getProposerPhaseMeta(state?.phase ?? 'IDLE');
        const promiseCount = state ? state.promises.length : 0;
        const acceptCount = state ? state.acceptAcks.length : 0;
        const promisePct = Math.min(
          100,
          Math.round((promiseCount / snap.quorumSize) * 100),
        );
        const acceptPct = Math.min(
          100,
          Math.round((acceptCount / snap.quorumSize) * 100),
        );
        const adopted = state && state.highestAcceptedN > 0;
        const displayBallot = state ? state.n : cfg.ballot;
        const displayValue = state ? state.valueToPropose : cfg.candidate;
        const isActive = snap.currentProposal?.proposerId === cfg.id;

        return `
          <article class="node-card proposer-card ${isActive ? 'is-active' : ''}" data-proposer="${escapeHtml(cfg.id)}">
            <div class="card-head">
              <div>
                <span class="node-kicker">${escapeHtml(cfg.role)}</span>
                <h3>Proposer ${escapeHtml(cfg.id)}</h3>
              </div>
              <span class="state-pill ${phaseMeta.cls}">${escapeHtml(phaseMeta.label)}</span>
            </div>

            <div class="node-meta-grid">
              <div class="meta-cell">
                <span>Ballot (n)</span>
                <strong>#${displayBallot}</strong>
              </div>
              <div class="meta-cell">
                <span>Value (v*)</span>
                <strong class="mono-val" title="${escapeHtml(String(displayValue))}">${escapeHtml(String(displayValue))}</strong>
              </div>
            </div>

            ${
              adopted
                ? `<div class="adoption-note">Adopted prior accepted value from <strong>Studio-Acc-${state.adoptedFromAcceptorId}</strong> (n=${state.highestAcceptedN})</div>`
                : ''
            }

            <div class="meter-stack">
              <div class="meter-row">
                <div class="meter-labels">
                  <span>Phase 1b Promises</span>
                  <span class="mono-val">${promiseCount} / ${snap.quorumSize}</span>
                </div>
                <div class="quorum-meter" role="progressbar" aria-valuenow="${promiseCount}" aria-valuemin="0" aria-valuemax="${snap.quorumSize}">
                  <div class="quorum-fill fill-phase1 ${promiseCount >= snap.quorumSize ? 'quorum-met' : ''}" style="width: ${promisePct}%"></div>
                </div>
              </div>

              <div class="meter-row">
                <div class="meter-labels">
                  <span>Phase 2b Accepted</span>
                  <span class="mono-val">${acceptCount} / ${snap.quorumSize}</span>
                </div>
                <div class="quorum-meter" role="progressbar" aria-valuenow="${acceptCount}" aria-valuemin="0" aria-valuemax="${snap.quorumSize}">
                  <div class="quorum-fill fill-phase2 ${acceptCount >= snap.quorumSize ? 'quorum-met' : ''}" style="width: ${acceptPct}%"></div>
                </div>
              </div>
            </div>
          </article>
        `;
      })
      .join('');
  };

  const renderAcceptors = (snap) => {
    acceptorGrid.innerHTML = snap.acceptors
      .map((acc) => {
        const statusClass = !acc.online
          ? 'is-offline'
          : acc.acceptedN > 0
            ? 'is-accepted'
            : acc.promisedN > 0
              ? 'is-promised'
              : 'is-idle';

        const eventTag = !acc.online ? 'OFFLINE' : acc.lastEvent;
        const nackClass =
          acc.lastEvent === 'NACK_PREPARE' || acc.lastEvent === 'NACK_ACCEPT'
            ? 'event-nack'
            : acc.acceptedN > 0
              ? 'event-accepted'
              : acc.promisedN > 0
                ? 'event-promised'
                : 'event-idle';

        return `
          <article class="node-card acceptor-card ${statusClass}" data-acceptor-id="${acc.id}">
            <div class="card-head">
              <div>
                <span class="node-kicker">Acceptor #${acc.id}</span>
                <h3>${escapeHtml(acc.label)}</h3>
              </div>
              <button
                type="button"
                class="toggle-node-btn ${acc.online ? 'online' : 'offline'}"
                data-toggle-acc="${acc.id}"
                aria-pressed="${acc.online ? 'true' : 'false'}"
              >
                ${acc.online ? 'Online' : 'Offline'}
              </button>
            </div>

            <div class="node-meta-grid">
              <div class="meta-cell">
                <span>Promised n</span>
                <strong class="mono-val">${acc.promisedN}</strong>
              </div>
              <div class="meta-cell">
                <span>Accepted n</span>
                <strong class="mono-val">${acc.acceptedN}</strong>
              </div>
            </div>

            <div class="acceptor-value-box">
              <span>Persisted Decree</span>
              <code class="${acc.acceptedValue !== null ? 'has-val' : ''}">
                ${acc.acceptedValue !== null ? escapeHtml(String(acc.acceptedValue)) : '— empty —'}
              </code>
            </div>

            <div class="acceptor-foot">
              <span class="event-chip ${!acc.online ? 'event-offline' : nackClass}">${escapeHtml(eventTag)}</span>
              <span class="last-prop">${acc.lastProposalId ? `${escapeHtml(acc.lastProposalId)} · n=${acc.lastBallot}` : 'No RPCs yet'}</span>
            </div>
          </article>
        `;
      })
      .join('');
  };

  const renderRpcLog = (snap) => {
    const filtered = snap.rpcLog.filter((entry) => {
      if (activeFilter === 'PHASE1') return entry.phase === '1a' || entry.phase === '1b';
      if (activeFilter === 'PHASE2') return entry.phase === '2a' || entry.phase === '2b';
      if (activeFilter === 'NACK') {
        return !entry.ok || entry.type === 'OFFLINE_DROP';
      }
      if (activeFilter === 'SYS') return entry.phase === 'SYS';
      return true;
    });

    rpcCountBadge.textContent = `${filtered.length} / ${snap.rpcLog.length} events`;

    if (filtered.length === 0) {
      rpcLogList.innerHTML =
        '<li class="rpc-empty">No RPC messages match this filter yet. Trigger Phase 1a Prepare or a scenario preset above.</li>';
      return;
    }

    rpcLogList.innerHTML = filtered
      .slice()
      .reverse()
      .map((entry) => {
        const badge = getPhaseBadgeMeta(entry);
        return `
          <li class="rpc-item ${entry.ok ? 'is-ok' : 'is-warn'}">
            <span class="rpc-seq">#${entry.seq}</span>
            <span class="phase-badge ${badge.cls}">${escapeHtml(badge.label)}</span>
            <span class="rpc-route">${escapeHtml(entry.from)} &rarr; ${escapeHtml(entry.to)}</span>
            <span class="rpc-detail">${escapeHtml(entry.detail)}</span>
          </li>
        `;
      })
      .join('');
  };

  const render = () => {
    const snap = cluster.getSnapshot();

    metricTopology.textContent = `${snap.acceptorCount} Acceptors`;
    metricQuorumSub.textContent = `Majority quorum: ${snap.quorumSize} / ${snap.acceptorCount}`;

    metricOnline.textContent = `${snap.onlineCount} / ${snap.acceptorCount}`;
    const hasQuorumOnline = snap.onlineCount >= snap.quorumSize;
    metricOnlineSub.textContent = hasQuorumOnline
      ? 'Quorum reachable'
      : 'Below quorum — writes blocked';
    metricOnline.dataset.quorumOk = hasQuorumOnline ? 'true' : 'false';

    if (snap.chosenValue !== null) {
      metricChosen.textContent = String(snap.chosenValue);
      metricChosen.dataset.chosen = 'true';
      metricChosenSub.textContent = snap.chosenMeta
        ? `Committed by ${snap.chosenMeta.proposerId} (n=${snap.chosenMeta.n}, ${snap.chosenMeta.ackCount}/${snap.acceptorCount} acks)`
        : 'Consensus locked';
    } else {
      metricChosen.textContent = 'UNDECIDED';
      metricChosen.dataset.chosen = 'false';
      metricChosenSub.textContent = 'Run Phase 1a + Phase 2a to reach consensus';
    }

    metricSafety.textContent = snap.safety.safe ? 'SAFE' : 'VIOLATION';
    metricSafety.dataset.safe = snap.safety.safe ? 'true' : 'false';
    metricSafetySub.textContent = `${snap.safety.decidedCount} committed wave(s) · ${snap.safety.uniqueValues.length} unique value(s)`;

    renderProposers(snap);
    renderAcceptors(snap);
    renderRpcLog(snap);
  };

  const readBallot = (inputEl, fallback) => {
    const n = Number(inputEl.value);
    if (!Number.isFinite(n) || n <= 0) {
      setBanner(`Ballot number must be a positive number (using ${fallback}).`, 'warn');
      inputEl.value = String(fallback);
      return fallback;
    }
    return n;
  };

  const readValue = (inputEl, fallback) => {
    const val = inputEl.value.trim();
    if (!val) {
      inputEl.value = fallback;
      return fallback;
    }
    return val;
  };

  const runPrepare = (proposerId, ballotInput, valueInput, fallbackN, fallbackVal) => {
    const n = readBallot(ballotInput, fallbackN);
    const val = readValue(valueInput, fallbackVal);
    const responses = cluster.prepare(proposerId, n, val);
    const proposal = cluster.proposers.get(proposerId);
    const okCount = responses.filter((r) => r.ok).length;
    const nackCount = responses.filter((r) => !r.ok).length;

    render();

    if (proposal && proposal.promises.length >= cluster.quorumSize) {
      const adoptedNote =
        proposal.highestAcceptedN > 0
          ? ` Adopted prior value "${String(proposal.valueToPropose)}" from n=${proposal.highestAcceptedN}.`
          : '';
      setBanner(
        `${proposerId} Phase 1b Promise Quorum reached (${proposal.promises.length}/${cluster.quorumSize}) at ballot n=${n}.${adoptedNote}`,
        'ok',
      );
    } else if (nackCount > 0) {
      setBanner(
        `${proposerId} Phase 1a Prepare(n=${n}) preempted by ${nackCount} acceptor(s) holding a higher promise.`,
        'warn',
      );
    } else {
      setBanner(
        `${proposerId} Phase 1a Prepare(n=${n}) received only ${okCount}/${cluster.quorumSize} promises (offline nodes prevent quorum).`,
        'warn',
      );
    }
  };

  const runAccept = (proposerId) => {
    const res = cluster.proposeAccept(proposerId);
    render();

    if (res.accepted) {
      const adoptedMsg = res.adoptedPriorValue ? ' (via adopted prior decree)' : '';
      setBanner(
        `Consensus reached! ${proposerId} committed "${String(res.chosenValue)}" at n=${res.n} with ${res.acceptedCount}/${cluster.acceptorCount} accepts${adoptedMsg}.`,
        'ok',
      );
    } else if (res.reason === 'NO_ACTIVE_PROPOSAL') {
      setBanner(`${proposerId} has not run Phase 1a Prepare yet.`, 'warn');
    } else if (res.reason === 'INSUFFICIENT_PROMISES') {
      setBanner(
        `${proposerId} Phase 2a aborted: needs ${res.quorumSize} promises before proposing Accept.`,
        'warn',
      );
    } else if (res.reason === 'PREEMPTED') {
      setBanner(
        `${proposerId} Phase 2a Accept(n=${res.n}) rejected by ${res.rejectedCount} acceptor(s) promised to a higher ballot.`,
        'warn',
      );
    } else {
      setBanner(
        `${proposerId} Phase 2a fell short of quorum (${res.acceptedCount}/${res.quorumSize} accepts).`,
        'warn',
      );
    }
  };

  const runFullRound = (proposerId, ballotInput, valueInput, fallbackN, fallbackVal) => {
    const n = readBallot(ballotInput, fallbackN);
    const val = readValue(valueInput, fallbackVal);
    cluster.prepare(proposerId, n, val);
    runAccept(proposerId);
  };

  byId('p1-prepare-btn').addEventListener('click', () =>
    runPrepare('P1', p1BallotInput, p1ValueInput, 1, 'RELEASE:BrandKit-v4'),
  );
  byId('p1-accept-btn').addEventListener('click', () => runAccept('P1'));
  byId('p1-round-btn').addEventListener('click', () =>
    runFullRound('P1', p1BallotInput, p1ValueInput, 1, 'RELEASE:BrandKit-v4'),
  );

  byId('p2-prepare-btn').addEventListener('click', () =>
    runPrepare('P2', p2BallotInput, p2ValueInput, 2, 'CANARY:MeshEngine-v9'),
  );
  byId('p2-accept-btn').addEventListener('click', () => runAccept('P2'));
  byId('p2-round-btn').addEventListener('click', () =>
    runFullRound('P2', p2BallotInput, p2ValueInput, 2, 'CANARY:MeshEngine-v9'),
  );

  acceptorGrid.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-toggle-acc]');
    if (!btn) return;
    const id = Number(btn.dataset.toggleAcc);
    const online = cluster.toggleAcceptorOnline(id);
    render();
    setBanner(
      `Studio-Acc-${id} is now ${online ? 'ONLINE' : 'OFFLINE'} (${cluster.getOnlineCount()}/${cluster.acceptorCount} reachable).`,
      online ? 'info' : 'warn',
    );
  });

  byId('btn-partition-minority').addEventListener('click', () => {
    const minority = Math.floor(cluster.acceptorCount / 2);
    for (let i = 0; i < cluster.acceptorCount; i++) {
      cluster.setAcceptorOnline(i, i >= minority);
    }
    render();
    setBanner(
      `Partitioned minority (${minority} node(s) offline). Remaining ${cluster.getOnlineCount()} still form majority quorum (${cluster.quorumSize}).`,
      'info',
    );
  });

  byId('btn-split-quorum').addEventListener('click', () => {
    const quorum = cluster.quorumSize;
    for (let i = 0; i < cluster.acceptorCount; i++) {
      cluster.setAcceptorOnline(i, i >= quorum);
    }
    render();
    setBanner(
      `Split quorum: ${quorum} node(s) offline, only ${cluster.getOnlineCount()} reachable (< ${quorum}). Safety holds: no decree can commit.`,
      'warn',
    );
  });

  byId('btn-heal-all').addEventListener('click', () => {
    for (let i = 0; i < cluster.acceptorCount; i++) {
      cluster.setAcceptorOnline(i, true);
    }
    render();
    setBanner(
      `All ${cluster.acceptorCount} acceptors healed and online.`,
      'ok',
    );
  });

  byId('btn-reset-cluster').addEventListener('click', () => {
    cluster = new AgencyStudioPaxosCluster(Number(clusterSizeSelect.value) || 5);
    p1BallotInput.value = '1';
    p2BallotInput.value = '2';
    render();
    setBanner('Cluster reset to clean single-decree state.', 'info');
  });

  clusterSizeSelect.addEventListener('change', () => {
    cluster = new AgencyStudioPaxosCluster(Number(clusterSizeSelect.value) || 5);
    render();
    setBanner(
      `Resized cluster to ${cluster.acceptorCount} acceptors (majority quorum = ${cluster.quorumSize}).`,
      'info',
    );
  });

  logFilterSelect.addEventListener('change', () => {
    activeFilter = logFilterSelect.value;
    renderRpcLog(cluster.getSnapshot());
  });

  /* One-Click Scenario Presets */
  byId('scenario-happy').addEventListener('click', () => {
    cluster.reset(Number(clusterSizeSelect.value) || 5);
    p1BallotInput.value = '1';
    p1ValueInput.value = 'RELEASE:BrandKit-v4';
    cluster.prepare('P1', 1, 'RELEASE:BrandKit-v4');
    cluster.proposeAccept('P1');
    render();
    setBanner(
      `Scenario [Majority Quorum]: P1 proposed n=1 and committed "${cluster.getChosenValue()}".`,
      'ok',
    );
  });

  byId('scenario-preempt').addEventListener('click', () => {
    cluster.reset(Number(clusterSizeSelect.value) || 5);
    p1BallotInput.value = '1';
    p1ValueInput.value = 'RELEASE:BrandKit-v4';
    p2BallotInput.value = '2';
    p2ValueInput.value = 'CANARY:MeshEngine-v9';
    cluster.prepare('P1', 1, 'RELEASE:BrandKit-v4');
    cluster.prepare('P2', 2, 'CANARY:MeshEngine-v9');
    cluster.proposeAccept('P1');
    cluster.proposeAccept('P2');
    render();
    setBanner(
      `Scenario [Competing Preemption]: P2 (n=2) preempted P1 (n=1); P1 Accept NACKed while P2 chose "${cluster.getChosenValue()}".`,
      'ok',
    );
  });

  byId('scenario-adoption').addEventListener('click', () => {
    cluster.reset(Number(clusterSizeSelect.value) || 5);
    p1BallotInput.value = '1';
    p1ValueInput.value = 'RELEASE:BrandKit-v4';
    p2BallotInput.value = '2';
    p2ValueInput.value = 'OVERRIDE:Fallback-v1';
    cluster.prepare('P1', 1, 'RELEASE:BrandKit-v4');
    cluster.proposeAccept('P1');

    const minority = Math.floor(cluster.acceptorCount / 2);
    for (let i = 0; i < minority; i++) {
      cluster.setAcceptorOnline(i, false);
    }

    cluster.prepare('P2', 2, 'OVERRIDE:Fallback-v1');
    const res = cluster.proposeAccept('P2');
    render();
    setBanner(
      `Scenario [Prior Value Adoption]: P2 proposed "OVERRIDE:Fallback-v1" at n=2, but adopted prior decree "${res.chosenValue}" across surviving quorum!`,
      'ok',
    );
  });

  byId('scenario-split').addEventListener('click', () => {
    cluster.reset(Number(clusterSizeSelect.value) || 5);
    p1BallotInput.value = '1';
    p1ValueInput.value = 'PARTIAL:Alpha-v1';
    p2BallotInput.value = '2';
    p2ValueInput.value = 'COMMIT:Beta-v2';

    const size = cluster.acceptorCount;
    const minorityTargets = size >= 5 ? [0, 1] : [0];
    const majorityTargets = Array.from({ length: size }, (_, i) => i).filter(
      (i) => !minorityTargets.includes(i),
    );

    cluster.prepare('P1', 1, 'PARTIAL:Alpha-v1');
    cluster.proposeAccept({
      proposerId: 'P1',
      targetAcceptorIds: minorityTargets,
    });
    cluster.prepare('P2', 2, 'COMMIT:Beta-v2', {
      targetAcceptorIds: majorityTargets,
    });
    cluster.proposeAccept({
      proposerId: 'P2',
      targetAcceptorIds: majorityTargets,
    });
    cluster.proposeAccept({
      proposerId: 'P1',
      targetAcceptorIds: [majorityTargets[0]],
    });

    render();
    setBanner(
      `Scenario [Split-Quorum Safety]: P1 only reached minority (${minorityTargets.length}); P2 committed "${cluster.getChosenValue()}" on disjoint majority and blocked late P1 RPCs.`,
      'ok',
    );
  });

  render();
  setBanner(
    'Cluster ready. Trigger Phase 1a Prepare, toggle node partitions, or launch a competing proposal scenario.',
    'info',
  );
  return {
    getCluster: () => cluster,
    render,
  };
}

if (typeof document !== 'undefined') {
  mountPaxosSimulator();
}

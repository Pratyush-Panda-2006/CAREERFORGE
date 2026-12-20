/**
 * Nexus Store (E-Commerce Store) — Single-Decree Paxos Consensus Simulator
 * Isolated Showcase Module for CAREERFORGE (Issue #6207)
 *
 * Implements Lamport Single-Decree Paxos (Synod) across replicated store nodes:
 *  - Phase 1a (Prepare) / Phase 1b (Promise & Preemption NACK)
 *  - Phase 2a (Accept)  / Phase 2b (Accepted & Preemption NACK)
 *  - Highest-accepted-ballot value adoption & majority quorum intersection safety
 *  - Node offline/partition resilience and structured RPC message timeline log
 */

const MAX_RPC_LOG_ENTRIES = 400;

export const ECOMMERCE_ACCEPTOR_PROFILES = Object.freeze([
  { label: 'Store-Acc-0', region: 'us-east-1' },
  { label: 'Store-Acc-1', region: 'us-west-2' },
  { label: 'Store-Acc-2', region: 'eu-west-1' },
  { label: 'Store-Acc-3', region: 'ap-south-1' },
  { label: 'Store-Acc-4', region: 'ca-central-1' },
  { label: 'Store-Acc-5', region: 'eu-central-1' },
  { label: 'Store-Acc-6', region: 'ap-northeast-1' },
]);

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

function cloneValue(value) {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (typeof structuredClone === 'function') {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value));
}

function formatDecree(value) {
  if (typeof value === 'string') {
    return `"${value}"`;
  }
  if (value === null || value === undefined || typeof value !== 'object') {
    return String(value);
  }
  return JSON.stringify(value);
}

/**
 * Core Single-Decree Paxos consensus cluster for E-Commerce Store decrees.
 */
export class EcommerceStorePaxosCluster {
  /**
   * @param {number} [acceptorCount=5]
   * @param {{ labels?: string[], regions?: string[], maxRpcLog?: number }} [options={}]
   */
  constructor(acceptorCount = 5, options = {}) {
    this.labels = Array.isArray(options.labels) ? options.labels.slice() : null;
    this.regions = Array.isArray(options.regions) ? options.regions.slice() : null;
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
    this.acceptors = Array.from({ length: count }, (_, id) => {
      const profile = ECOMMERCE_ACCEPTOR_PROFILES[id];
      return {
        id,
        label: this.labels?.[id] ?? profile?.label ?? `Store-Acc-${id}`,
        region: this.regions?.[id] ?? profile?.region ?? `zone-${id + 1}`,
        online: true,
        promisedN: 0,
        acceptedN: 0,
        acceptedValue: null,
        lastEvent: 'IDLE',
        lastProposalId: null,
        lastBallot: 0,
      };
    });
    this.proposers = new Map();
    this.currentProposal = null;
    this.chosenValue = null;
    this.chosenMeta = null;
    this.decidedRounds = [];
    this.rpcLog = [];
    this._rpcSeq = 0;
  }

  /**
   * Resolve an acceptor record by numeric id.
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
   * Append a structured entry to the RPC message timeline log.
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
      value: entry.value !== undefined ? cloneValue(entry.value) : null,
      promisedN: entry.promisedN ?? null,
      acceptedN: entry.acceptedN ?? null,
      acceptedValue:
        entry.acceptedValue !== undefined ? cloneValue(entry.acceptedValue) : null,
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
        ? `${acceptor.label} (${acceptor.region}) rejoined store quorum mesh`
        : `${acceptor.label} (${acceptor.region}) partitioned offline (drops incoming RPCs)`,
    });
    return acceptor.online;
  }

  /**
   * Explicitly set an acceptor node's online status.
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
   * Phase 1a -> Phase 1b: Broadcast Prepare(n) from a proposer to acceptors.
   * Acceptors promise iff n > promisedN and return any previously accepted (n_a, v_a).
   *
   * @param {string} proposerId
   * @param {number} n Positive ballot number
   * @param {*} value Candidate decree value
   * @param {{ autoDeliverPromises?: boolean, targetAcceptorIds?: number[] }} [options={}]
   * @returns {Array<object>} Phase 1b Promise/NACK responses from reachable targeted acceptors
   */
  prepare(proposerId, n, value, options = {}) {
    if (typeof proposerId !== 'string' || proposerId.trim().length === 0) {
      throw new TypeError('proposerId must be a non-empty string.');
    }
    if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) {
      throw new RangeError(`Proposal ballot n must be a positive finite number (received ${n}).`);
    }
    if (value === undefined || value === null) {
      throw new TypeError('Proposal value must not be null or undefined.');
    }

    const cleanId = proposerId.trim();
    const autoDeliverPromises = options.autoDeliverPromises !== false;
    const targetIds = Array.isArray(options.targetAcceptorIds)
      ? new Set(options.targetAcceptorIds)
      : null;

    const proposal = {
      proposerId: cleanId,
      n,
      originalValue: cloneValue(value),
      valueToPropose: cloneValue(value),
      highestAcceptedN: 0,
      adoptedFromAcceptorId: null,
      promises: [],
      prepareRejections: [],
      acceptAcks: [],
      acceptRejections: [],
      phase: 'PREPARING',
      phase2Started: false,
      decided: false,
    };

    this.proposers.set(cleanId, proposal);
    this.currentProposal = proposal;

    const targeted = this.acceptors.filter((acc) => !targetIds || targetIds.has(acc.id));
    this._appendRpc({
      phase: '1a',
      type: 'PREPARE',
      from: cleanId,
      to: targetIds
        ? targeted.map((acc) => acc.label).join(', ')
        : `ALL (${this.acceptorCount})`,
      n,
      value,
      ok: true,
      detail: `Prepare(n=${n}, candidate=${formatDecree(value)}) broadcast`,
    });

    const responses = [];
    for (const acc of targeted) {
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
          acceptedValue: cloneValue(acc.acceptedValue),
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
            detail: `Promise(n=${n}) queued from ${acc.label} (acceptedN=${acc.acceptedN})`,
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
          acceptedValue: cloneValue(acc.acceptedValue),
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

    this._refreshProposalPhase(proposal, autoDeliverPromises);
    return responses;
  }

  _refreshProposalPhase(proposal, promisesDelivered = true) {
    if (proposal.decided) {
      proposal.phase = 'DECIDED';
      return;
    }
    if (proposal.promises.length >= this.quorumSize) {
      proposal.phase = 'PROMISE_QUORUM';
      return;
    }
    if (proposal.prepareRejections.length > 0) {
      proposal.phase = 'PREEMPTED';
      return;
    }
    proposal.phase = promisesDelivered ? 'PROMISE_BLOCKED' : 'PREPARING';
  }

  /**
   * Phase 1b handler: Process an Acceptor Promise at the Proposer.
   * Deduplicates promises by acceptorId, ignores stale-ballot responses, and
   * adopts the value associated with the highest acceptedN received.
   *
   * @param {number} acceptorId
   * @param {{ ok: boolean, acceptorId?: number, proposerId?: string, n?: number, promisedN?: number, acceptedN: number, acceptedValue: * }} promise
   * @param {string} [proposerId]
   * @returns {boolean} True when the promise is valid and accepted by the proposer
   */
  receivePromise(acceptorId, promise, proposerId = undefined) {
    const resolvedId = proposerId ?? promise?.proposerId;
    const proposal = resolvedId
      ? this.proposers.get(resolvedId)
      : this.currentProposal;
    if (!proposal || !promise || !promise.ok) {
      return false;
    }

    if (promise.n !== undefined && promise.n !== proposal.n) {
      return false;
    }

    const accId = Number.isInteger(acceptorId) ? acceptorId : promise.acceptorId;
    const acc = this._findAcceptor(accId);
    if (!acc) {
      return false;
    }

    const normalized = {
      ok: true,
      proposerId: proposal.proposerId,
      acceptorId: accId,
      n: promise.n ?? proposal.n,
      promisedN: promise.promisedN ?? proposal.n,
      acceptedN:
        typeof promise.acceptedN === 'number' && Number.isFinite(promise.acceptedN)
          ? promise.acceptedN
          : 0,
      acceptedValue:
        promise.acceptedValue !== undefined ? cloneValue(promise.acceptedValue) : null,
    };

    const existingIdx = proposal.promises.findIndex((p) => p.acceptorId === accId);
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

    let adoptedThisStep = false;
    if (
      !proposal.phase2Started &&
      normalized.acceptedN > proposal.highestAcceptedN &&
      normalized.acceptedValue !== null &&
      normalized.acceptedValue !== undefined
    ) {
      proposal.highestAcceptedN = normalized.acceptedN;
      proposal.valueToPropose = cloneValue(normalized.acceptedValue);
      proposal.adoptedFromAcceptorId = accId;
      adoptedThisStep = true;
    }

    if (proposal.promises.length >= this.quorumSize && !proposal.decided) {
      proposal.phase = 'PROMISE_QUORUM';
    }

    const hasPrior =
      normalized.acceptedN > 0 &&
      normalized.acceptedValue !== null &&
      normalized.acceptedValue !== undefined;

    let detail = `Promise(n=${proposal.n}) granted with no prior accepted value`;
    if (adoptedThisStep) {
      detail = `Promise(n=${proposal.n}) carries prior (n=${normalized.acceptedN}, ${formatDecree(normalized.acceptedValue)}) -> ADOPTED`;
    } else if (hasPrior) {
      detail = `Promise(n=${proposal.n}) reports prior (n=${normalized.acceptedN}, ${formatDecree(normalized.acceptedValue)})`;
    }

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
   * Phase 2a -> Phase 2b: Broadcast Accept(n, v*) if a majority quorum of promises
   * has been collected. Acceptors accept iff n >= promisedN.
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
        chosenValue: cloneValue(this.chosenValue),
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
        chosenValue: cloneValue(this.chosenValue),
        proposerId: proposal.proposerId,
        n: proposal.n,
        proposedValue: cloneValue(proposal.valueToPropose),
        adoptedPriorValue: adoptedPrior,
        acceptedCount: 0,
        rejectedCount: 0,
        quorumSize: this.quorumSize,
        acks: [],
        nacks: [],
        reason: 'INSUFFICIENT_PROMISES',
      };
    }

    proposal.phase2Started = true;
    const targetIds = Array.isArray(options.targetAcceptorIds)
      ? new Set(options.targetAcceptorIds)
      : null;
    const incremental = Boolean(options.incremental || targetIds);
    const targeted = this.acceptors.filter((acc) => !targetIds || targetIds.has(acc.id));

    this._appendRpc({
      phase: '2a',
      type: 'ACCEPT',
      from: proposal.proposerId,
      to: targetIds
        ? targeted.map((acc) => acc.label).join(', ')
        : `ALL (${this.acceptorCount})`,
      n: proposal.n,
      value: proposal.valueToPropose,
      ok: true,
      detail: adoptedPrior
        ? `Accept(n=${proposal.n}, ${formatDecree(proposal.valueToPropose)}) using ADOPTED prior value`
        : `Accept(n=${proposal.n}, ${formatDecree(proposal.valueToPropose)})`,
    });

    const acksThisWave = [];
    const nacksThisWave = [];

    for (const acc of targeted) {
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
        acc.acceptedValue = cloneValue(proposal.valueToPropose);
        acc.lastEvent = 'ACCEPTED';
        acc.lastProposalId = proposal.proposerId;
        acc.lastBallot = proposal.n;

        const ack = {
          ok: true,
          proposerId: proposal.proposerId,
          acceptorId: acc.id,
          n: proposal.n,
          acceptedValue: cloneValue(acc.acceptedValue),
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
          detail: `Accepted(n=${proposal.n}, ${formatDecree(acc.acceptedValue)}) persisted on ${acc.label}`,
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
      this._mergeWaveOutcomes(proposal, acksThisWave, nacksThisWave);
    } else {
      proposal.acceptAcks = acksThisWave;
      proposal.acceptRejections = nacksThisWave;
    }

    const acceptedCount = proposal.acceptAcks.length;
    const rejectedCount = proposal.acceptRejections.length;

    if (acceptedCount >= this.quorumSize) {
      proposal.decided = true;
      proposal.phase = 'DECIDED';

      if (this.chosenMeta === null) {
        this.chosenValue = cloneValue(proposal.valueToPropose);
        this.chosenMeta = {
          proposerId: proposal.proposerId,
          n: proposal.n,
          acceptedCount,
          adoptedPriorValue: adoptedPrior,
        };
      }

      const alreadyRecorded = this.decidedRounds.some(
        (round) => round.proposerId === proposal.proposerId && round.n === proposal.n,
      );
      if (!alreadyRecorded) {
        this.decidedRounds.push({
          proposerId: proposal.proposerId,
          n: proposal.n,
          chosenValue: cloneValue(proposal.valueToPropose),
          acceptedCount,
          adoptedPriorValue: adoptedPrior,
        });
      }

      return {
        accepted: true,
        chosenValue: cloneValue(this.chosenValue),
        proposerId: proposal.proposerId,
        n: proposal.n,
        proposedValue: cloneValue(proposal.valueToPropose),
        adoptedPriorValue: adoptedPrior,
        acceptedCount,
        rejectedCount,
        quorumSize: this.quorumSize,
        acks: proposal.acceptAcks.map((a) => ({ ...a })),
        nacks: proposal.acceptRejections.map((r) => ({ ...r })),
        reason: 'QUORUM_ACCEPTED',
      };
    }

    const reason = rejectedCount > 0 ? 'PREEMPTED' : 'INSUFFICIENT_ACCEPT_QUORUM';
    proposal.phase = rejectedCount > 0 ? 'PREEMPTED' : 'ACCEPT_BLOCKED';

    return {
      accepted: false,
      chosenValue: cloneValue(this.chosenValue),
      proposerId: proposal.proposerId,
      n: proposal.n,
      proposedValue: cloneValue(proposal.valueToPropose),
      adoptedPriorValue: adoptedPrior,
      acceptedCount,
      rejectedCount,
      quorumSize: this.quorumSize,
      acks: proposal.acceptAcks.map((a) => ({ ...a })),
      nacks: proposal.acceptRejections.map((r) => ({ ...r })),
      reason,
    };
  }

  _mergeWaveOutcomes(proposal, acksThisWave, nacksThisWave) {
    for (const ack of acksThisWave) {
      proposal.acceptRejections = proposal.acceptRejections.filter(
        (r) => r.acceptorId !== ack.acceptorId,
      );
      const idx = proposal.acceptAcks.findIndex((a) => a.acceptorId === ack.acceptorId);
      if (idx === -1) {
        proposal.acceptAcks.push(ack);
      } else {
        proposal.acceptAcks[idx] = ack;
      }
    }
    for (const nack of nacksThisWave) {
      proposal.acceptAcks = proposal.acceptAcks.filter(
        (a) => a.acceptorId !== nack.acceptorId,
      );
      const idx = proposal.acceptRejections.findIndex(
        (r) => r.acceptorId === nack.acceptorId,
      );
      if (idx === -1) {
        proposal.acceptRejections.push(nack);
      } else {
        proposal.acceptRejections[idx] = nack;
      }
    }
  }

  /**
   * Return the consensus chosen value (null while undecided).
   * @returns {*}
   */
  getChosenValue() {
    return cloneValue(this.chosenValue);
  }

  /**
   * Verify Paxos single-decree safety invariant: at most one distinct value can
   * ever be chosen across all committed quorum rounds.
   * @returns {{ safe: boolean, uniqueValues: Array<*>, decidedRounds: Array<object> }}
   */
  verifySafetyInvariant() {
    const uniqueValues = [];
    for (const round of this.decidedRounds) {
      if (!uniqueValues.some((val) => Object.is(val, round.chosenValue))) {
        uniqueValues.push(cloneValue(round.chosenValue));
      }
    }
    return {
      safe: uniqueValues.length <= 1,
      uniqueValues,
      decidedRounds: this.decidedRounds.map((round) => ({
        ...round,
        chosenValue: cloneValue(round.chosenValue),
      })),
    };
  }

  /**
   * Clear the RPC timeline log without mutating Paxos consensus state.
   * @returns {number}
   */
  clearRpcLog() {
    this.rpcLog = [];
    return 0;
  }

  /**
   * Return an immutable snapshot of cluster topology, proposers, acceptors, and RPC log.
   * @returns {object}
   */
  getSnapshot() {
    const safety = this.verifySafetyInvariant();
    return {
      acceptorCount: this.acceptorCount,
      quorumSize: this.quorumSize,
      onlineCount: this.getOnlineCount(),
      hasChosenValue: this.chosenMeta !== null,
      chosenValue: cloneValue(this.chosenValue),
      chosenMeta: this.chosenMeta ? { ...this.chosenMeta } : null,
      currentProposerId: this.currentProposal?.proposerId ?? null,
      safety,
      acceptors: this.acceptors.map((acc) => ({
        ...acc,
        acceptedValue: cloneValue(acc.acceptedValue),
      })),
      proposers: Array.from(this.proposers.values()).map((prop) => ({
        proposerId: prop.proposerId,
        n: prop.n,
        originalValue: cloneValue(prop.originalValue),
        valueToPropose: cloneValue(prop.valueToPropose),
        highestAcceptedN: prop.highestAcceptedN,
        adoptedFromAcceptorId: prop.adoptedFromAcceptorId,
        promiseCount: prop.promises.length,
        prepareRejectionCount: prop.prepareRejections.length,
        acceptAckCount: prop.acceptAcks.length,
        acceptRejectionCount: prop.acceptRejections.length,
        phase: prop.phase,
        decided: prop.decided,
      })),
      rpcLog: this.rpcLog.map((entry) => ({
        ...entry,
        value: cloneValue(entry.value),
        acceptedValue: cloneValue(entry.acceptedValue),
      })),
    };
  }
}

/* -------------------------------------------------------------------------- */
/* Browser UI Controller — Nexus Store Paxos Consensus Dashboard              */
/* -------------------------------------------------------------------------- */

function el(tag, className = '', text = null) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== null && text !== undefined) node.textContent = String(text);
  return node;
}

function formatDisplayValue(val) {
  if (val === null || val === undefined) return 'NONE';
  if (typeof val === 'string') return val;
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  return JSON.stringify(val);
}

const PHASE_BADGE_MAP = Object.freeze({
  PREPARE: { label: '1a PREPARE', cls: 'badge-1a' },
  PROMISE: { label: '1b PROMISE', cls: 'badge-1b' },
  PROMISE_PENDING: { label: '1b QUEUED', cls: 'badge-1b' },
  PROMISE_REJECT: { label: '1b NACK', cls: 'badge-nack' },
  ACCEPT: { label: '2a ACCEPT', cls: 'badge-2a' },
  ACCEPTED: { label: '2b ACCEPTED', cls: 'badge-2b' },
  ACCEPT_REJECT: { label: '2b NACK', cls: 'badge-nack' },
  ACCEPT_ABORTED: { label: '2a ABORT', cls: 'badge-nack' },
  OFFLINE_DROP: { label: 'DROP', cls: 'badge-drop' },
  NODE_ONLINE: { label: 'SYS UP', cls: 'badge-sys-up' },
  NODE_OFFLINE: { label: 'SYS DOWN', cls: 'badge-sys-down' },
});

const PROPOSER_PHASE_LABEL = Object.freeze({
  PREPARING: { label: 'PREPARING', cls: 'phase-prep' },
  PROMISE_QUORUM: { label: 'PROMISE QUORUM', cls: 'phase-promise' },
  PROMISE_BLOCKED: { label: 'PROMISE BLOCKED', cls: 'phase-blocked' },
  ACCEPT_BLOCKED: { label: 'ACCEPT BLOCKED', cls: 'phase-blocked' },
  PREEMPTED: { label: 'PREEMPTED', cls: 'phase-nack' },
  DECIDED: { label: 'DECIDED', cls: 'phase-decided' },
});

export function mountPaxosSimulator(root = document) {
  const shell = root.querySelector('[data-paxos-store]');
  if (!shell) return null;

  const cluster = new EcommerceStorePaxosCluster(5);
  let activeLogFilter = 'all';

  const refs = {
    topology: root.getElementById('metric-topology'),
    quorumSub: root.getElementById('metric-quorum-sub'),
    online: root.getElementById('metric-online'),
    onlineSub: root.getElementById('metric-online-sub'),
    onlineMeter: root.getElementById('metric-online-meter'),
    chosen: root.getElementById('metric-chosen'),
    chosenSub: root.getElementById('metric-chosen-sub'),
    safety: root.getElementById('metric-safety'),
    safetySub: root.getElementById('metric-safety-sub'),
    statusBanner: root.getElementById('paxos-status-banner'),
    statusMsg: root.getElementById('paxos-status-msg'),
    p1Ballot: root.getElementById('p1-ballot'),
    p1Value: root.getElementById('p1-value'),
    p2Ballot: root.getElementById('p2-ballot'),
    p2Value: root.getElementById('p2-value'),
    clusterSize: root.getElementById('cluster-size-select'),
    proposerGrid: root.getElementById('proposer-grid'),
    acceptorGrid: root.getElementById('acceptor-grid'),
    rpcLogList: root.getElementById('rpc-log-list'),
    rpcCountBadge: root.getElementById('rpc-count-badge'),
  };

  function setStatus(tone, message) {
    if (refs.statusBanner) {
      refs.statusBanner.dataset.tone = tone;
    }
    if (refs.statusMsg) {
      refs.statusMsg.textContent = message;
    }
  }

  function renderTelemetry(snap) {
    const quorumOk = snap.onlineCount >= snap.quorumSize;
    if (refs.topology) {
      refs.topology.textContent = `${snap.acceptorCount} Acceptors`;
    }
    if (refs.quorumSub) {
      refs.quorumSub.textContent = `Majority quorum: ${snap.quorumSize} / ${snap.acceptorCount}`;
    }
    if (refs.online) {
      refs.online.textContent = `${snap.onlineCount} / ${snap.acceptorCount}`;
      refs.online.dataset.quorumOk = String(quorumOk);
    }
    if (refs.onlineSub) {
      refs.onlineSub.textContent = quorumOk
        ? 'Quorum reachable'
        : `Partitioned — need ${snap.quorumSize} online`;
    }
    if (refs.onlineMeter) {
      const pct = Math.round((snap.onlineCount / snap.acceptorCount) * 100);
      refs.onlineMeter.style.width = `${pct}%`;
      refs.onlineMeter.dataset.quorumOk = String(quorumOk);
    }
    if (refs.chosen) {
      refs.chosen.textContent = snap.hasChosenValue
        ? formatDisplayValue(snap.chosenValue)
        : 'UNDECIDED';
      refs.chosen.dataset.chosen = String(snap.hasChosenValue);
    }
    if (refs.chosenSub) {
      refs.chosenSub.textContent = snap.hasChosenValue
        ? `Committed by ${snap.chosenMeta.proposerId} @ n=${snap.chosenMeta.n}${snap.chosenMeta.adoptedPriorValue ? ' (adopted)' : ''}`
        : 'Run Phase 1a + Phase 2a to reach consensus';
    }
    if (refs.safety) {
      refs.safety.textContent = snap.safety.safe ? 'SAFE' : 'VIOLATION';
      refs.safety.dataset.safe = String(snap.safety.safe);
    }
    if (refs.safetySub) {
      refs.safetySub.textContent = `${snap.safety.decidedRounds.length} committed round(s) · ${snap.safety.uniqueValues.length} unique value(s)`;
    }
  }

  function buildMeterRow(label, count, target, fillClass) {
    const wrap = el('div', 'meter-block');
    const head = el('div', 'meter-head');
    head.append(el('span', 'meter-label', label));
    head.append(
      el(
        'span',
        `meter-count ${count >= target ? 'met' : ''}`,
        `${count} / ${target} quorum`,
      ),
    );
    const track = el('div', 'meter-track');
    const fill = el('div', `meter-fill ${fillClass} ${count >= target ? 'met' : ''}`);
    const pct = Math.min(100, Math.round((count / target) * 100));
    fill.style.width = `${pct}%`;
    track.append(fill);
    wrap.append(head, track);
    return wrap;
  }

  function renderProposers(snap) {
    if (!refs.proposerGrid) return;
    refs.proposerGrid.replaceChildren();

    if (snap.proposers.length === 0) {
      const empty = el(
        'div',
        'empty-state',
        'No active proposals yet. Trigger Phase 1a Prepare from Proposer P1 or P2, or select a scenario preset.',
      );
      refs.proposerGrid.append(empty);
      return;
    }

    for (const prop of snap.proposers) {
      const card = el(
        'article',
        `proposer-state-card ${prop.proposerId === snap.currentProposerId ? 'is-current' : ''}`,
      );
      card.dataset.proposerId = prop.proposerId;

      const top = el('div', 'state-card-head');
      const titleWrap = el('div', 'state-title-wrap');
      titleWrap.append(el('span', 'proposer-id-pill', prop.proposerId));
      titleWrap.append(el('span', 'ballot-pill', `Ballot n=${prop.n}`));
      const phaseMeta = PROPOSER_PHASE_LABEL[prop.phase] ?? {
        label: prop.phase,
        cls: 'phase-prep',
      };
      top.append(titleWrap, el('span', `phase-badge ${phaseMeta.cls}`, phaseMeta.label));

      const values = el('div', 'proposer-values');
      const origRow = el('div', 'kv-row');
      origRow.append(
        el('span', 'kv-key', 'Requested'),
        el('code', 'kv-val', formatDisplayValue(prop.originalValue)),
      );
      const propRow = el('div', 'kv-row');
      propRow.append(
        el('span', 'kv-key', 'Phase 2a Value'),
        el(
          'code',
          `kv-val ${prop.highestAcceptedN > 0 ? 'adopted-val' : ''}`,
          formatDisplayValue(prop.valueToPropose),
        ),
      );
      values.append(origRow, propRow);

      if (prop.highestAcceptedN > 0) {
        const adoptTag = el(
          'div',
          'adoption-notice',
          `Adopted prior accepted value from Acc-${prop.adoptedFromAcceptorId ?? '?'} (acceptedN=${prop.highestAcceptedN})`,
        );
        values.append(adoptTag);
      }

      const meters = el('div', 'proposer-meters');
      meters.append(
        buildMeterRow('Phase 1b Promises', prop.promiseCount, snap.quorumSize, 'fill-p1'),
        buildMeterRow('Phase 2b Accepted', prop.acceptAckCount, snap.quorumSize, 'fill-p2'),
      );

      const foot = el('div', 'state-card-foot');
      foot.append(
        el('span', 'foot-stat', `1b NACKs: ${prop.prepareRejectionCount}`),
        el('span', 'foot-stat', `2b NACKs: ${prop.acceptRejectionCount}`),
      );

      card.append(top, values, meters, foot);
      refs.proposerGrid.append(card);
    }
  }

  function renderAcceptors(snap) {
    if (!refs.acceptorGrid) return;
    refs.acceptorGrid.replaceChildren();

    for (const acc of snap.acceptors) {
      const card = el(
        'article',
        `acceptor-card ${acc.online ? 'is-online' : 'is-offline'}`,
      );
      card.dataset.acceptorId = String(acc.id);

      const head = el('div', 'acc-head');
      const idGroup = el('div', 'acc-id-group');
      idGroup.append(el('strong', 'acc-name', acc.label));
      idGroup.append(el('span', 'acc-region', acc.region));

      const toggleBtn = el(
        'button',
        `acc-toggle-btn ${acc.online ? 'btn-online' : 'btn-offline'}`,
        acc.online ? 'ONLINE' : 'OFFLINE',
      );
      toggleBtn.type = 'button';
      toggleBtn.dataset.toggleAcceptor = String(acc.id);
      toggleBtn.setAttribute(
        'aria-label',
        `Toggle ${acc.label} ${acc.online ? 'offline' : 'online'}`,
      );
      toggleBtn.setAttribute('aria-pressed', String(acc.online));

      head.append(idGroup, toggleBtn);

      const stats = el('div', 'acc-state-grid');
      const pCell = el('div', 'acc-cell');
      pCell.append(
        el('span', 'cell-label', 'promisedN'),
        el('strong', 'cell-value', String(acc.promisedN)),
      );
      const aCell = el('div', 'acc-cell');
      aCell.append(
        el('span', 'cell-label', 'acceptedN'),
        el('strong', 'cell-value', String(acc.acceptedN)),
      );
      stats.append(pCell, aCell);

      const valRow = el('div', 'acc-val-row');
      valRow.append(
        el('span', 'cell-label', 'acceptedValue'),
        el(
          'code',
          `acc-accepted-val ${acc.acceptedValue !== null ? 'has-val' : ''}`,
          formatDisplayValue(acc.acceptedValue),
        ),
      );

      const foot = el('div', 'acc-foot');
      const evtText = acc.lastProposalId
        ? `${acc.lastEvent} (${acc.lastProposalId} · n=${acc.lastBallot})`
        : acc.lastEvent;
      foot.append(el('span', `acc-event evt-${acc.lastEvent.toLowerCase()}`, evtText));

      card.append(head, stats, valRow, foot);
      refs.acceptorGrid.append(card);
    }
  }

  function matchesFilter(entry) {
    if (activeLogFilter === 'all') return true;
    if (activeLogFilter === 'p1') return entry.phase === '1a' || entry.phase === '1b';
    if (activeLogFilter === 'p2') return entry.phase === '2a' || entry.phase === '2b';
    if (activeLogFilter === 'nack') return !entry.ok;
    if (activeLogFilter === 'sys') return entry.phase === 'SYS';
    return true;
  }

  function renderRpcLog(snap) {
    if (!refs.rpcLogList) return;
    const filtered = snap.rpcLog.filter(matchesFilter);

    if (refs.rpcCountBadge) {
      refs.rpcCountBadge.textContent = `${filtered.length} / ${snap.rpcLog.length} events`;
    }

    refs.rpcLogList.replaceChildren();
    if (filtered.length === 0) {
      refs.rpcLogList.append(
        el('div', 'empty-state', 'No RPC events match the current filter.'),
      );
      return;
    }

    for (let i = filtered.length - 1; i >= 0; i -= 1) {
      const entry = filtered[i];
      const row = el('div', `rpc-row ${entry.ok ? 'rpc-ok' : 'rpc-fail'}`);
      const seq = el('span', 'rpc-seq', `#${String(entry.seq).padStart(3, '0')}`);

      const badgeMeta = PHASE_BADGE_MAP[entry.type] ?? {
        label: `${entry.phase} ${entry.type}`,
        cls: 'badge-sys-up',
      };
      const badge = el('span', `rpc-badge ${badgeMeta.cls}`, badgeMeta.label);
      const route = el('span', 'rpc-route', `${entry.from} -> ${entry.to}`);
      const detail = el('span', 'rpc-detail', entry.detail);

      row.append(seq, badge, route, detail);
      refs.rpcLogList.append(row);
    }
  }

  function render() {
    const snap = cluster.getSnapshot();
    renderTelemetry(snap);
    renderProposers(snap);
    renderAcceptors(snap);
    renderRpcLog(snap);
  }

  function readProposerInputs(proposerId) {
    const ballotInput = proposerId === 'P1' ? refs.p1Ballot : refs.p2Ballot;
    const valueInput = proposerId === 'P1' ? refs.p1Value : refs.p2Value;
    const n = Number(ballotInput?.value);
    const val = (valueInput?.value ?? '').trim();
    if (!Number.isFinite(n) || n <= 0) {
      setStatus('error', `${proposerId}: Ballot number n must be a positive number.`);
      return null;
    }
    if (!val) {
      setStatus('error', `${proposerId}: Decree value cannot be empty.`);
      return null;
    }
    return { n, val };
  }

  function runPrepare(proposerId) {
    const input = readProposerInputs(proposerId);
    if (!input) return;
    const responses = cluster.prepare(proposerId, input.n, input.val);
    const prop = cluster.proposers.get(proposerId);
    const okCount = responses.filter((r) => r.ok).length;
    if (prop && prop.promises.length >= cluster.quorumSize) {
      const adoptedNote =
        prop.highestAcceptedN > 0
          ? ` — adopted prior decree ${formatDisplayValue(prop.valueToPropose)}`
          : '';
      setStatus(
        'ok',
        `${proposerId} Phase 1b quorum met (${prop.promises.length}/${cluster.quorumSize} promises at n=${input.n})${adoptedNote}.`,
      );
    } else {
      setStatus(
        'warn',
        `${proposerId} Phase 1b blocked (${okCount}/${cluster.quorumSize} promises at n=${input.n}); check NACKs or offline nodes.`,
      );
    }
    render();
  }

  function runAccept(proposerId) {
    const res = cluster.proposeAccept(proposerId);
    if (res.accepted) {
      setStatus(
        'ok',
        `Consensus reached! ${proposerId} committed ${formatDisplayValue(res.chosenValue)} (${res.acceptedCount}/${res.quorumSize} acceptors @ n=${res.n}).`,
      );
    } else if (res.reason === 'NO_ACTIVE_PROPOSAL') {
      setStatus('warn', `${proposerId} has not run Phase 1a Prepare yet.`);
    } else if (res.reason === 'PREEMPTED') {
      setStatus(
        'error',
        `${proposerId} Phase 2a preempted (${res.rejectedCount} NACKs at n=${res.n}). Increase ballot n above promisedN.`,
      );
    } else {
      setStatus(
        'warn',
        `${proposerId} Phase 2a did not reach quorum (${res.reason}).`,
      );
    }
    render();
  }

  function runFullRound(proposerId) {
    const input = readProposerInputs(proposerId);
    if (!input) return;
    cluster.prepare(proposerId, input.n, input.val);
    runAccept(proposerId);
  }

  function bindProposerButtons(proposerId, prefix) {
    root.getElementById(`${prefix}-prepare-btn`)?.addEventListener('click', () => {
      runPrepare(proposerId);
    });
    root.getElementById(`${prefix}-accept-btn`)?.addEventListener('click', () => {
      runAccept(proposerId);
    });
    root.getElementById(`${prefix}-round-btn`)?.addEventListener('click', () => {
      runFullRound(proposerId);
    });
  }

  bindProposerButtons('P1', 'p1');
  bindProposerButtons('P2', 'p2');

  refs.acceptorGrid?.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-toggle-acceptor]');
    const card = event.target.closest('[data-acceptor-id]');
    const rawId = btn?.dataset.toggleAcceptor ?? card?.dataset.acceptorId;
    if (rawId === undefined) return;
    const id = Number(rawId);
    const nextOnline = cluster.toggleAcceptorOnline(id);
    const label = cluster.acceptors[id]?.label ?? `Acc-${id}`;
    setStatus(
      nextOnline ? 'info' : 'warn',
      `${label} is now ${nextOnline ? 'ONLINE' : 'OFFLINE'} (${cluster.getOnlineCount()}/${cluster.acceptorCount} reachable).`,
    );
    render();
  });

  refs.clusterSize?.addEventListener('change', () => {
    const count = Number(refs.clusterSize.value) || 5;
    cluster.reset(count);
    setStatus(
      'info',
      `Cluster reinitialized with ${count} store acceptors (majority quorum: ${cluster.quorumSize}).`,
    );
    render();
  });

  root.getElementById('reset-cluster-btn')?.addEventListener('click', () => {
    const count = Number(refs.clusterSize?.value) || cluster.acceptorCount;
    cluster.reset(count);
    if (refs.p1Ballot) refs.p1Ballot.value = '1';
    if (refs.p2Ballot) refs.p2Ballot.value = '2';
    setStatus('info', `Cluster reset (${count} acceptors, quorum ${cluster.quorumSize}).`);
    render();
  });

  root.getElementById('restore-all-btn')?.addEventListener('click', () => {
    for (let i = 0; i < cluster.acceptorCount; i += 1) {
      cluster.setAcceptorOnline(i, true);
    }
    setStatus('ok', `All ${cluster.acceptorCount} acceptors restored online.`);
    render();
  });

  root.getElementById('minority-offline-btn')?.addEventListener('click', () => {
    const maxOffline = cluster.acceptorCount - cluster.quorumSize;
    for (let i = 0; i < cluster.acceptorCount; i += 1) {
      cluster.setAcceptorOnline(i, i >= maxOffline);
    }
    setStatus(
      'info',
      `Took minority (${maxOffline}) offline — ${cluster.getOnlineCount()}/${cluster.acceptorCount} online still meets quorum (${cluster.quorumSize}).`,
    );
    render();
  });

  root.getElementById('split-quorum-btn')?.addEventListener('click', () => {
    const offlineCount = cluster.quorumSize;
    for (let i = 0; i < cluster.acceptorCount; i += 1) {
      cluster.setAcceptorOnline(i, i >= offlineCount);
    }
    setStatus(
      'warn',
      `Split-quorum partition active: only ${cluster.getOnlineCount()}/${cluster.acceptorCount} online (< quorum ${cluster.quorumSize}). Consensus safely blocked.`,
    );
    render();
  });

  root.getElementById('scenario-preempt-btn')?.addEventListener('click', () => {
    const count = Number(refs.clusterSize?.value) || 5;
    cluster.reset(count);
    const p1Val = refs.p1Value?.value.trim() || 'CHECKOUT:ORDER-8821-COMMIT';
    const p2Val = refs.p2Value?.value.trim() || 'INVENTORY:SKU-409-RESERVE';
    if (refs.p1Ballot) refs.p1Ballot.value = '1';
    if (refs.p2Ballot) refs.p2Ballot.value = '2';

    cluster.prepare('P1', 1, p1Val);
    cluster.prepare('P2', 2, p2Val);
    const p1Res = cluster.proposeAccept('P1');
    const p2Res = cluster.proposeAccept('P2');

    setStatus(
      'ok',
      `Preemption demo: P1 (n=1) rejected (${p1Res.reason}); P2 (n=2) committed ${formatDisplayValue(p2Res.chosenValue)}.`,
    );
    render();
  });

  root.getElementById('scenario-adopt-btn')?.addEventListener('click', () => {
    const count = Number(refs.clusterSize?.value) || 5;
    cluster.reset(count);
    const p1Val = refs.p1Value?.value.trim() || 'CHECKOUT:ORDER-8821-COMMIT';
    const p2Val = refs.p2Value?.value.trim() || 'PRICING:OVERRIDE-FLASH-50';
    if (refs.p1Ballot) refs.p1Ballot.value = '1';
    if (refs.p2Ballot) refs.p2Ballot.value = '2';

    const maxOffline = cluster.acceptorCount - cluster.quorumSize;
    for (let i = cluster.quorumSize; i < cluster.acceptorCount; i += 1) {
      cluster.setAcceptorOnline(i, false);
    }
    cluster.prepare('P1', 1, p1Val);
    cluster.proposeAccept('P1');

    for (let i = 0; i < cluster.acceptorCount; i += 1) {
      cluster.setAcceptorOnline(i, i >= maxOffline);
    }
    cluster.prepare('P2', 2, p2Val);
    const res = cluster.proposeAccept('P2');

    setStatus(
      'ok',
      `Prior-value adoption demo: P2 proposed ${formatDisplayValue(p2Val)} at n=2, discovered accepted ${formatDisplayValue(res.chosenValue)} across overlapping quorum, and adopted it.`,
    );
    render();
  });

  root.getElementById('clear-log-btn')?.addEventListener('click', () => {
    cluster.clearRpcLog();
    render();
  });

  root.querySelectorAll('[data-log-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeLogFilter = btn.dataset.logFilter || 'all';
      root.querySelectorAll('[data-log-filter]').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      renderRpcLog(cluster.getSnapshot());
    });
  });

  setStatus(
    'info',
    `Store Paxos cluster ready: ${cluster.acceptorCount} acceptors online (majority quorum ${cluster.quorumSize}).`,
  );
  render();
  return { cluster, render };
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      mountPaxosSimulator(document);
    });
  } else {
    mountPaxosSimulator(document);
  }
}

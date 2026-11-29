/**
 * Real Estate Luxe — Distributed Raft Consensus & Leader Election State Machine
 * Isolated module for Vanguard Estates Distributed Property Escrow & Deed Ledger.
 */

export const NODE_STATES = Object.freeze({
  FOLLOWER: 'Follower',
  CANDIDATE: 'Candidate',
  LEADER: 'Leader',
});

export const RPC_TYPES = Object.freeze({
  REQUEST_VOTE: 'RequestVote',
  REQUEST_VOTE_RESPONSE: 'RequestVoteResponse',
  APPEND_ENTRIES: 'AppendEntries',
  APPEND_ENTRIES_RESPONSE: 'AppendEntriesResponse',
  HEARTBEAT: 'Heartbeat',
});

const VAULT_LABELS = [
  'Beverly Hills Vault',
  'Aspen Vault',
  'Côte d\'Azur Vault',
  'Manhattan Vault',
  'Geneva Vault',
];

/**
 * Deterministic-friendly PRNG fallback or Math.random wrapper for election timeouts.
 */
function defaultRandomRange(min, max, rng = Math.random) {
  return Math.floor(rng() * (max - min + 1)) + min;
}

export class RealEstateLuxeRaftCluster {
  /**
   * @param {Object} [options]
   * @param {number} [options.nodeCount=5] - Number of nodes in cluster (3 or 5 recommended)
   * @param {number} [options.minElectionTimeout=1800] - Minimum randomized election timeout (ms)
   * @param {number} [options.maxElectionTimeout=3400] - Maximum randomized election timeout (ms)
   * @param {number} [options.heartbeatInterval=550] - Leader heartbeat interval (ms)
   * @param {Function} [options.rng=Math.random] - Optional RNG function for deterministic tests
   */
  constructor(options = {}) {
    const nodeCount = Number.isInteger(options.nodeCount) && options.nodeCount >= 3
      ? options.nodeCount
      : 5;

    this.minElectionTimeout = options.minElectionTimeout ?? 1800;
    this.maxElectionTimeout = options.maxElectionTimeout ?? 3400;
    this.heartbeatInterval = options.heartbeatInterval ?? 550;
    this.rng = typeof options.rng === 'function' ? options.rng : Math.random;

    this.currentTerm = 0;
    this.partitioned = false;
    this.partitionGroups = [new Set(), new Set()];
    this.rpcLog = [];
    this.eventLog = [];
    this.appliedCommands = [];
    this.tickCount = 0;
    this._seq = 0;
    this._listeners = new Set();

    this.nodes = [];
    this._initNodes(nodeCount);
  }

  _initNodes(nodeCount) {
    this.nodes = [];
    for (let i = 0; i < nodeCount; i += 1) {
      const id = `node-${i + 1}`;
      this.nodes.push({
        id,
        name: VAULT_LABELS[i] || `Escrow Node ${i + 1}`,
        shortName: `N${i + 1}`,
        state: NODE_STATES.FOLLOWER,
        alive: true,
        currentTerm: 0,
        votedFor: null,
        votesReceived: new Set(),
        log: [],
        commitIndex: 0,
        lastApplied: 0,
        nextIndex: {},
        matchIndex: {},
        electionTimeout: this._nextElectionTimeout(),
        electionElapsed: 0,
        heartbeatElapsed: 0,
        partitionGroup: 0,
      });
    }
    this._recordEvent('Cluster initialized', `${nodeCount}-node Raft vault cluster online (quorum ${this.getMajorityQuorum()}).`);
  }

  _nextElectionTimeout() {
    return defaultRandomRange(this.minElectionTimeout, this.maxElectionTimeout, this.rng);
  }

  /**
   * Majority quorum size based on total configured cluster nodes.
   * @returns {number}
   */
  getMajorityQuorum() {
    return Math.floor(this.nodes.length / 2) + 1;
  }

  /**
   * Look up a node by id.
   * @param {string} nodeId
   * @returns {Object|undefined}
   */
  getNode(nodeId) {
    return this.nodes.find((n) => n.id === nodeId);
  }

  /**
   * Return the highest-term alive Leader, or null if none exists.
   * @returns {Object|null}
   */
  getLeader() {
    const leaders = this.nodes.filter((n) => n.alive && n.state === NODE_STATES.LEADER);
    if (leaders.length === 0) return null;
    leaders.sort((a, b) => b.currentTerm - a.currentTerm);
    return leaders[0];
  }

  /**
   * Subscribe to cluster state mutations (used by UI).
   * @param {Function} fn
   * @returns {Function} unsubscribe
   */
  subscribe(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  _emit(detail = {}) {
    for (const fn of this._listeners) {
      fn(this, detail);
    }
  }

  _recordRpc(type, fromId, toId, term, payload = {}) {
    this._seq += 1;
    const msg = {
      seq: this._seq,
      type,
      from: fromId,
      to: toId,
      term,
      delivered: this.canCommunicate(fromId, toId),
      ...payload,
    };
    this.rpcLog.unshift(msg);
    if (this.rpcLog.length > 60) {
      this.rpcLog.length = 60;
    }
    return msg;
  }

  _recordEvent(title, detail) {
    this._seq += 1;
    this.eventLog.unshift({
      seq: this._seq,
      term: this.currentTerm,
      title,
      detail,
    });
    if (this.eventLog.length > 40) {
      this.eventLog.length = 40;
    }
  }

  /**
   * Check whether two nodes can exchange RPCs under current failure & partition state.
   * @param {string} fromId
   * @param {string} toId
   * @returns {boolean}
   */
  canCommunicate(fromId, toId) {
    const a = this.getNode(fromId);
    const b = this.getNode(toId);
    if (!a || !b || !a.alive || !b.alive) return false;
    if (!this.partitioned) return true;
    return a.partitionGroup === b.partitionGroup;
  }

  /**
   * Toggle or set a network partition isolating a minority set of nodes into Group 1
   * and the remaining nodes into Group 0.
   * @param {boolean} [forceState]
   * @param {string[]} [minorityIds]
   * @returns {boolean} new partition state
   */
  togglePartition(forceState, minorityIds) {
    const nextState = typeof forceState === 'boolean' ? forceState : !this.partitioned;
    this.partitioned = nextState;
    this.partitionGroups = [new Set(), new Set()];

    if (!nextState) {
      for (const node of this.nodes) {
        node.partitionGroup = 0;
        this.partitionGroups[0].add(node.id);
      }
      this._recordEvent('Network healed', 'All reachable nodes rejoined partition group A.');
      this._emit({ action: 'partition_healed' });
      return false;
    }

    const isolated = new Set(
      Array.isArray(minorityIds) && minorityIds.length > 0
        ? minorityIds
        : this._defaultMinorityIds(),
    );

    for (const node of this.nodes) {
      const group = isolated.has(node.id) ? 1 : 0;
      node.partitionGroup = group;
      this.partitionGroups[group].add(node.id);
    }

    const groupBList = [...this.partitionGroups[1]].join(', ');
    this._recordEvent('Network partitioned', `Isolated [${groupBList}] from majority quorum.`);
    this._emit({ action: 'partitioned', isolated: [...this.partitionGroups[1]] });
    return true;
  }

  _defaultMinorityIds() {
    const leader = this.getLeader();
    const minoritySize = Math.floor(this.nodes.length / 2);
    const ids = [];
    if (leader) ids.push(leader.id);
    for (const node of this.nodes) {
      if (ids.length >= minoritySize) break;
      if (!ids.includes(node.id)) ids.push(node.id);
    }
    return ids;
  }

  /**
   * Reinitialize cluster with 3 or 5 nodes.
   * @param {number} nodeCount
   */
  resetCluster(nodeCount = this.nodes.length) {
    this.currentTerm = 0;
    this.partitioned = false;
    this.partitionGroups = [new Set(), new Set()];
    this.rpcLog = [];
    this.eventLog = [];
    this.appliedCommands = [];
    this.tickCount = 0;
    this._initNodes(nodeCount);
    this._emit({ action: 'reset', nodeCount });
  }

  _getLastLogInfo(node) {
    if (node.log.length === 0) {
      return { index: 0, term: 0 };
    }
    const last = node.log[node.log.length - 1];
    return { index: last.index, term: last.term };
  }

  _isCandidateLogUpToDate(candidateLastIndex, candidateLastTerm, voterNode) {
    const voterLast = this._getLastLogInfo(voterNode);
    if (candidateLastTerm !== voterLast.term) {
      return candidateLastTerm > voterLast.term;
    }
    return candidateLastIndex >= voterLast.index;
  }

  _stepDownToFollower(node, newTerm) {
    const prevState = node.state;
    node.currentTerm = newTerm;
    node.state = NODE_STATES.FOLLOWER;
    node.votedFor = null;
    node.votesReceived = new Set();
    node.electionElapsed = 0;
    node.electionTimeout = this._nextElectionTimeout();
    this.currentTerm = Math.max(this.currentTerm, newTerm);
    if (prevState === NODE_STATES.LEADER) {
      this._recordEvent('Leader stepped down', `${node.id} observed higher term T${newTerm} and reverted to Follower.`);
    }
  }

  /**
   * Handle an incoming RequestVote RPC at a peer node.
   * @private
   */
  _handleRequestVote(voter, candidateId, term, lastLogIndex, lastLogTerm) {
    if (!voter.alive) {
      return { term: voter.currentTerm, voteGranted: false, dropped: true };
    }

    if (term < voter.currentTerm) {
      return { term: voter.currentTerm, voteGranted: false, dropped: false };
    }

    if (term > voter.currentTerm) {
      this._stepDownToFollower(voter, term);
    }

    const canVoteForCandidate = voter.votedFor === null || voter.votedFor === candidateId;
    const logIsUpToDate = this._isCandidateLogUpToDate(lastLogIndex, lastLogTerm, voter);

    if (canVoteForCandidate && logIsUpToDate) {
      voter.votedFor = candidateId;
      voter.electionElapsed = 0;
      voter.electionTimeout = this._nextElectionTimeout();
      return { term: voter.currentTerm, voteGranted: true, dropped: false };
    }

    return { term: voter.currentTerm, voteGranted: false, dropped: false };
  }

  /**
   * Start a leader election from a specific node.
   * Models term increment, self-vote, RequestVote RPC exchange, and quorum check.
   *
   * @param {string} nodeId
   * @returns {{
   *   elected: boolean,
   *   splitVote: boolean,
   *   term: number,
   *   votes: number,
   *   quorum: number,
   *   leaderId: string|null,
   *   rpcs: Array,
   *   reason?: string
   * }}
   */
  startElection(nodeId) {
    const candidate = this.getNode(nodeId);
    const quorum = this.getMajorityQuorum();

    if (!candidate) {
      return { elected: false, splitVote: false, term: this.currentTerm, votes: 0, quorum, leaderId: null, rpcs: [], reason: 'unknown_node' };
    }
    if (!candidate.alive) {
      return { elected: false, splitVote: false, term: candidate.currentTerm, votes: 0, quorum, leaderId: null, rpcs: [], reason: 'node_offline' };
    }

    // Transition to Candidate & increment term
    candidate.currentTerm += 1;
    candidate.state = NODE_STATES.CANDIDATE;
    candidate.votedFor = candidate.id;
    candidate.votesReceived = new Set([candidate.id]);
    candidate.electionElapsed = 0;
    candidate.electionTimeout = this._nextElectionTimeout();
    this.currentTerm = Math.max(this.currentTerm, candidate.currentTerm);

    const electionTerm = candidate.currentTerm;
    const { index: lastLogIndex, term: lastLogTerm } = this._getLastLogInfo(candidate);
    const rpcs = [];

    this._recordEvent('Election started', `${candidate.id} became Candidate in term T${electionTerm}.`);

    for (const peer of this.nodes) {
      if (peer.id === candidate.id) continue;

      const reqRpc = this._recordRpc(RPC_TYPES.REQUEST_VOTE, candidate.id, peer.id, electionTerm, {
        lastLogIndex,
        lastLogTerm,
      });
      rpcs.push(reqRpc);

      if (!this.canCommunicate(candidate.id, peer.id)) {
        continue;
      }

      const reply = this._handleRequestVote(peer, candidate.id, electionTerm, lastLogIndex, lastLogTerm);
      const resRpc = this._recordRpc(RPC_TYPES.REQUEST_VOTE_RESPONSE, peer.id, candidate.id, reply.term, {
        voteGranted: reply.voteGranted,
      });
      rpcs.push(resRpc);

      if (reply.term > candidate.currentTerm) {
        this._stepDownToFollower(candidate, reply.term);
        this._emit({ action: 'election_aborted', nodeId: candidate.id, rpcs });
        return {
          elected: false,
          splitVote: false,
          term: candidate.currentTerm,
          votes: candidate.votesReceived.size,
          quorum,
          leaderId: null,
          rpcs,
          reason: 'higher_term_discovered',
        };
      }

      if (reply.voteGranted && candidate.state === NODE_STATES.CANDIDATE) {
        candidate.votesReceived.add(peer.id);
      }
    }

    if (candidate.state === NODE_STATES.CANDIDATE && candidate.votesReceived.size >= quorum) {
      this._promoteToLeader(candidate);
      const hbResult = this.sendHeartbeats(candidate.id);
      rpcs.push(...hbResult.rpcs);
      this._emit({ action: 'leader_elected', leaderId: candidate.id, term: candidate.currentTerm, rpcs });
      return {
        elected: true,
        splitVote: false,
        term: candidate.currentTerm,
        votes: candidate.votesReceived.size,
        quorum,
        leaderId: candidate.id,
        rpcs,
      };
    }

    this._recordEvent(
      'Election inconclusive',
      `${candidate.id} won ${candidate.votesReceived.size}/${quorum} votes in T${electionTerm} (split or partitioned).`,
    );
    this._emit({ action: 'election_inconclusive', nodeId: candidate.id, rpcs });

    return {
      elected: false,
      splitVote: true,
      term: electionTerm,
      votes: candidate.votesReceived.size,
      quorum,
      leaderId: null,
      rpcs,
      reason: 'quorum_not_reached',
    };
  }

  /**
   * Simulate concurrent elections across multiple candidates in the same term (split vote modeling).
   * Each listed candidate increments to the shared next term and votes for itself before RequestVote RPCs exchange.
   *
   * @param {string[]} candidateIds
   * @returns {{
   *   splitVote: boolean,
   *   term: number,
   *   leaderId: string|null,
   *   tallies: Object<string, number>,
   *   quorum: number,
   *   rpcs: Array
   * }}
   */
  startConcurrentElections(candidateIds) {
    const aliveCandidates = candidateIds
      .map((id) => this.getNode(id))
      .filter((n) => n && n.alive);

    const quorum = this.getMajorityQuorum();
    if (aliveCandidates.length === 0) {
      return { splitVote: false, term: this.currentTerm, leaderId: null, tallies: {}, quorum, rpcs: [] };
    }

    const nextTerm = Math.max(this.currentTerm, ...aliveCandidates.map((n) => n.currentTerm)) + 1;
    this.currentTerm = nextTerm;

    for (const cand of aliveCandidates) {
      cand.currentTerm = nextTerm;
      cand.state = NODE_STATES.CANDIDATE;
      cand.votedFor = cand.id;
      cand.votesReceived = new Set([cand.id]);
      cand.electionElapsed = 0;
      cand.electionTimeout = this._nextElectionTimeout();
    }

    this._recordEvent(
      'Concurrent election (split vote contention)',
      `${aliveCandidates.map((c) => c.id).join(' & ')} entered Candidate state simultaneously in T${nextTerm}.`,
    );

    const rpcs = [];
    // Round-robin RequestVote distribution across remaining undecided followers
    const candidateCount = aliveCandidates.length;
    let peerRound = 0;

    for (const peer of this.nodes) {
      if (aliveCandidates.some((c) => c.id === peer.id)) {
        // Candidates already voted for themselves; peer candidates reject each other
        for (const cand of aliveCandidates) {
          if (cand.id === peer.id) continue;
          const { index, term } = this._getLastLogInfo(cand);
          rpcs.push(this._recordRpc(RPC_TYPES.REQUEST_VOTE, cand.id, peer.id, nextTerm, { lastLogIndex: index, lastLogTerm: term }));
          if (this.canCommunicate(cand.id, peer.id)) {
            const reply = this._handleRequestVote(peer, cand.id, nextTerm, index, term);
            rpcs.push(this._recordRpc(RPC_TYPES.REQUEST_VOTE_RESPONSE, peer.id, cand.id, reply.term, { voteGranted: reply.voteGranted }));
          }
        }
        continue;
      }

      // Alternate which candidate reaches each undecided follower first
      const orderedCandidates = [
        ...aliveCandidates.slice(peerRound % candidateCount),
        ...aliveCandidates.slice(0, peerRound % candidateCount),
      ];
      peerRound += 1;

      for (const cand of orderedCandidates) {
        const { index, term } = this._getLastLogInfo(cand);
        rpcs.push(this._recordRpc(RPC_TYPES.REQUEST_VOTE, cand.id, peer.id, nextTerm, { lastLogIndex: index, lastLogTerm: term }));
        if (!this.canCommunicate(cand.id, peer.id)) continue;

        const reply = this._handleRequestVote(peer, cand.id, nextTerm, index, term);
        rpcs.push(this._recordRpc(RPC_TYPES.REQUEST_VOTE_RESPONSE, peer.id, cand.id, reply.term, { voteGranted: reply.voteGranted }));
        if (reply.voteGranted) {
          cand.votesReceived.add(peer.id);
        }
      }
    }

    const tallies = {};
    let winner = null;
    for (const cand of aliveCandidates) {
      tallies[cand.id] = cand.votesReceived.size;
      if (cand.votesReceived.size >= quorum && !winner) {
        winner = cand;
      }
    }

    if (winner) {
      this._promoteToLeader(winner);
      const hb = this.sendHeartbeats(winner.id);
      rpcs.push(...hb.rpcs);
      this._emit({ action: 'leader_elected', leaderId: winner.id, term: nextTerm, rpcs });
      return { splitVote: false, term: nextTerm, leaderId: winner.id, tallies, quorum, rpcs };
    }

    this._recordEvent(
      'Split vote occurred',
      `No candidate reached quorum (${quorum}) in T${nextTerm}. Randomized timers reset.`,
    );
    this._emit({ action: 'split_vote', term: nextTerm, tallies, rpcs });
    return { splitVote: true, term: nextTerm, leaderId: null, tallies, quorum, rpcs };
  }

  _promoteToLeader(node) {
    // Any stale leader in an earlier term cannot stay leader once higher term is established
    for (const other of this.nodes) {
      if (other.id !== node.id && other.state === NODE_STATES.LEADER && other.currentTerm < node.currentTerm) {
        this._stepDownToFollower(other, node.currentTerm);
      }
    }

    node.state = NODE_STATES.LEADER;
    node.heartbeatElapsed = 0;
    const lastIndex = node.log.length;
    for (const peer of this.nodes) {
      node.nextIndex[peer.id] = lastIndex + 1;
      node.matchIndex[peer.id] = peer.id === node.id ? lastIndex : 0;
    }

    this._recordEvent('Leader elected', `${node.id} (${node.name}) elected Leader for term T${node.currentTerm}.`);
  }

  /**
   * Handle AppendEntries (heartbeat or log entries) at a follower node.
   * @private
   */
  _handleAppendEntries(follower, leaderId, term, prevLogIndex, prevLogTerm, entries, leaderCommit) {
    if (!follower.alive) {
      return { term: follower.currentTerm, success: false, matchIndex: 0, dropped: true };
    }

    if (term < follower.currentTerm) {
      return { term: follower.currentTerm, success: false, matchIndex: follower.log.length, dropped: false };
    }

    if (term > follower.currentTerm || follower.state !== NODE_STATES.FOLLOWER) {
      this._stepDownToFollower(follower, term);
    } else {
      follower.electionElapsed = 0;
      follower.electionTimeout = this._nextElectionTimeout();
    }

    // Log consistency check at prevLogIndex
    if (prevLogIndex > 0) {
      const prevEntry = follower.log[prevLogIndex - 1];
      if (!prevEntry || prevEntry.term !== prevLogTerm) {
        return { term: follower.currentTerm, success: false, matchIndex: follower.log.length, dropped: false };
      }
    }

    // Append/overwrite conflicting entries
    if (entries.length > 0) {
      let insertAt = prevLogIndex;
      for (const entry of entries) {
        const existing = follower.log[insertAt];
        if (existing && existing.term !== entry.term) {
          follower.log.length = insertAt;
          follower.log.push({ ...entry });
        } else if (!existing) {
          follower.log.push({ ...entry });
        }
        insertAt += 1;
      }
    }

    if (leaderCommit > follower.commitIndex) {
      follower.commitIndex = Math.min(leaderCommit, follower.log.length);
      this._applyCommittedEntries(follower);
    }

    return {
      term: follower.currentTerm,
      success: true,
      matchIndex: follower.log.length,
      dropped: false,
    };
  }

  _applyCommittedEntries(node) {
    for (let i = 0; i < node.commitIndex; i += 1) {
      const entry = node.log[i];
      if (entry) {
        entry.committed = true;
      }
    }
    while (node.lastApplied < node.commitIndex) {
      node.lastApplied += 1;
      const entry = node.log[node.lastApplied - 1];
      if (entry && node.state === NODE_STATES.LEADER) {
        const alreadyApplied = this.appliedCommands.some((item) => item.index === entry.index && item.term === entry.term);
        if (!alreadyApplied) {
          this.appliedCommands.push({
            index: entry.index,
            term: entry.term,
            command: entry.command,
          });
        }
      }
    }
  }

  /**
   * Send heartbeats (and any pending log entries) from the active Leader to all reachable peers.
   *
   * @param {string} [explicitLeaderId]
   * @returns {{ sent: boolean, leaderId: string|null, term: number, acks: number, rpcs: Array }}
   */
  sendHeartbeats(explicitLeaderId) {
    const leader = explicitLeaderId ? this.getNode(explicitLeaderId) : this.getLeader();
    if (!leader || !leader.alive || leader.state !== NODE_STATES.LEADER) {
      return { sent: false, leaderId: null, term: this.currentTerm, acks: 0, rpcs: [] };
    }

    leader.heartbeatElapsed = 0;
    const rpcs = [];
    let acks = 1; // Leader counts itself

    for (const peer of this.nodes) {
      if (peer.id === leader.id) continue;

      const nextIdx = leader.nextIndex[peer.id] ?? leader.log.length + 1;
      const prevLogIndex = Math.max(0, nextIdx - 1);
      const prevLogTerm = prevLogIndex > 0 && leader.log[prevLogIndex - 1]
        ? leader.log[prevLogIndex - 1].term
        : 0;
      const entriesToSend = leader.log.slice(prevLogIndex).map((e) => ({ ...e }));
      const rpcType = entriesToSend.length > 0 ? RPC_TYPES.APPEND_ENTRIES : RPC_TYPES.HEARTBEAT;

      rpcs.push(this._recordRpc(rpcType, leader.id, peer.id, leader.currentTerm, {
        entriesCount: entriesToSend.length,
        commitIndex: leader.commitIndex,
      }));

      if (!this.canCommunicate(leader.id, peer.id)) {
        continue;
      }

      const reply = this._handleAppendEntries(
        peer,
        leader.id,
        leader.currentTerm,
        prevLogIndex,
        prevLogTerm,
        entriesToSend,
        leader.commitIndex,
      );

      rpcs.push(this._recordRpc(RPC_TYPES.APPEND_ENTRIES_RESPONSE, peer.id, leader.id, reply.term, {
        success: reply.success,
        matchIndex: reply.matchIndex,
      }));

      if (reply.term > leader.currentTerm) {
        this._stepDownToFollower(leader, reply.term);
        this._emit({ action: 'leader_stepped_down', leaderId: leader.id, rpcs });
        return { sent: false, leaderId: null, term: leader.currentTerm, acks: 0, rpcs };
      }

      if (reply.success) {
        leader.matchIndex[peer.id] = reply.matchIndex;
        leader.nextIndex[peer.id] = reply.matchIndex + 1;
        acks += 1;
      } else if (nextIdx > 1) {
        leader.nextIndex[peer.id] = nextIdx - 1;
      }
    }

    const prevCommit = leader.commitIndex;
    this._advanceCommitIndex(leader);
    if (leader.commitIndex > prevCommit) {
      this._propagateCommitIndex(leader);
    }
    this._emit({ action: 'heartbeat', leaderId: leader.id, acks, rpcs });

    return {
      sent: true,
      leaderId: leader.id,
      term: leader.currentTerm,
      acks,
      rpcs,
    };
  }

  _advanceCommitIndex(leader) {
    const quorum = this.getMajorityQuorum();
    for (let n = leader.log.length; n > leader.commitIndex; n -= 1) {
      const entry = leader.log[n - 1];
      if (!entry || entry.term !== leader.currentTerm) continue;

      let replicatedCount = 1; // Leader itself
      for (const peer of this.nodes) {
        if (peer.id === leader.id) continue;
        if ((leader.matchIndex[peer.id] ?? 0) >= n) {
          replicatedCount += 1;
        }
      }

      if (replicatedCount >= quorum) {
        leader.commitIndex = n;
        this._applyCommittedEntries(leader);
        break;
      }
    }
  }

  _propagateCommitIndex(leader) {
    for (const peer of this.nodes) {
      if (peer.id === leader.id || !this.canCommunicate(leader.id, peer.id)) continue;
      this._handleAppendEntries(
        peer,
        leader.id,
        leader.currentTerm,
        peer.log.length,
        peer.log.length > 0 ? peer.log[peer.log.length - 1].term : 0,
        [],
        leader.commitIndex,
      );
    }
  }

  /**
   * Propose and replicate a state machine command via the current Leader.
   * Commits only when a majority quorum acknowledges replication.
   *
   * @param {string} command
   * @returns {{
   *   ok: boolean,
   *   committed: boolean,
   *   leaderId: string|null,
   *   term: number,
   *   entry: Object|null,
   *   acks: number,
   *   quorum: number,
   *   commitIndex: number,
   *   rpcs: Array,
   *   reason?: string
   * }}
   */
  replicateLog(command) {
    const cleanCommand = typeof command === 'string' ? command.trim() : '';
    const quorum = this.getMajorityQuorum();
    const leader = this.getLeader();

    if (!cleanCommand) {
      return {
        ok: false,
        committed: false,
        leaderId: leader?.id ?? null,
        term: this.currentTerm,
        entry: null,
        acks: 0,
        quorum,
        commitIndex: leader?.commitIndex ?? 0,
        rpcs: [],
        reason: 'empty_command',
      };
    }

    if (!leader) {
      this._recordEvent('Replication rejected', `No active Leader to accept "${cleanCommand}".`);
      return {
        ok: false,
        committed: false,
        leaderId: null,
        term: this.currentTerm,
        entry: null,
        acks: 0,
        quorum,
        commitIndex: 0,
        rpcs: [],
        reason: 'no_leader',
      };
    }

    const entry = {
      index: leader.log.length + 1,
      term: leader.currentTerm,
      command: cleanCommand,
      committed: false,
    };

    leader.log.push(entry);
    leader.matchIndex[leader.id] = entry.index;
    leader.nextIndex[leader.id] = entry.index + 1;

    const rpcs = [];
    let acks = 1;

    for (const peer of this.nodes) {
      if (peer.id === leader.id) continue;

      let success = false;
      let attempts = 0;

      // Catch up lagging follower logs via nextIndex decrement if needed
      while (attempts <= leader.log.length) {
        attempts += 1;
        const nextIdx = leader.nextIndex[peer.id] ?? 1;
        const prevLogIndex = Math.max(0, nextIdx - 1);
        const prevLogTerm = prevLogIndex > 0 && leader.log[prevLogIndex - 1]
          ? leader.log[prevLogIndex - 1].term
          : 0;
        const entriesToSend = leader.log.slice(prevLogIndex).map((e) => ({ ...e }));

        rpcs.push(this._recordRpc(RPC_TYPES.APPEND_ENTRIES, leader.id, peer.id, leader.currentTerm, {
          entriesCount: entriesToSend.length,
          commitIndex: leader.commitIndex,
          command: cleanCommand,
        }));

        if (!this.canCommunicate(leader.id, peer.id)) {
          break;
        }

        const reply = this._handleAppendEntries(
          peer,
          leader.id,
          leader.currentTerm,
          prevLogIndex,
          prevLogTerm,
          entriesToSend,
          leader.commitIndex,
        );

        rpcs.push(this._recordRpc(RPC_TYPES.APPEND_ENTRIES_RESPONSE, peer.id, leader.id, reply.term, {
          success: reply.success,
          matchIndex: reply.matchIndex,
        }));

        if (reply.term > leader.currentTerm) {
          this._stepDownToFollower(leader, reply.term);
          this._emit({ action: 'replication_aborted', leaderId: leader.id, rpcs });
          return {
            ok: false,
            committed: false,
            leaderId: null,
            term: leader.currentTerm,
            entry,
            acks: 0,
            quorum,
            commitIndex: 0,
            rpcs,
            reason: 'leader_deposed',
          };
        }

        if (reply.success) {
          leader.matchIndex[peer.id] = reply.matchIndex;
          leader.nextIndex[peer.id] = reply.matchIndex + 1;
          success = true;
          break;
        }

        leader.nextIndex[peer.id] = Math.max(1, nextIdx - 1);
        if (nextIdx <= 1) break;
      }

      if (success) acks += 1;
    }

    const prevCommit = leader.commitIndex;
    this._advanceCommitIndex(leader);
    const committed = leader.commitIndex >= entry.index && entry.committed;

    // Broadcast updated commitIndex to reachable peers so their logs visibly commit immediately
    if (leader.commitIndex > prevCommit) {
      this._propagateCommitIndex(leader);
      this._recordEvent(
        'Log entry committed',
        `#${entry.index} "${cleanCommand}" committed (${acks}/${this.nodes.length} nodes acked, quorum ${quorum}).`,
      );
    } else {
      this._recordEvent(
        'Log entry pending quorum',
        `#${entry.index} "${cleanCommand}" appended on ${leader.id} (${acks}/${quorum} acks — uncommitted).`,
      );
    }

    this._emit({ action: 'replicate_log', entry, committed, acks, rpcs });

    return {
      ok: true,
      committed,
      leaderId: leader.id,
      term: leader.currentTerm,
      entry: { ...entry },
      acks,
      quorum,
      commitIndex: leader.commitIndex,
      rpcs,
    };
  }

  /**
   * Simulate node crash / failure. If the Leader fails, leader role is cleared
   * and surviving nodes will hold a new election on timeout or manual trigger.
   *
   * @param {string} nodeId
   * @returns {{
   *   failed: boolean,
   *   nodeId: string,
   *   wasLeader: boolean,
   *   aliveCount: number,
   *   quorumPossible: boolean
   * }}
   */
  handleNodeFailure(nodeId) {
    const node = this.getNode(nodeId);
    if (!node) {
      return { failed: false, nodeId, wasLeader: false, aliveCount: this.nodes.filter((n) => n.alive).length, quorumPossible: false };
    }

    const wasLeader = node.state === NODE_STATES.LEADER;
    node.alive = false;
    node.state = NODE_STATES.FOLLOWER;
    node.votesReceived = new Set();
    node.electionElapsed = 0;
    node.heartbeatElapsed = 0;

    const aliveCount = this.nodes.filter((n) => n.alive).length;
    const quorumPossible = aliveCount >= this.getMajorityQuorum();

    this._recordEvent(
      wasLeader ? 'Leader crashed' : 'Node failed',
      `${node.id} (${node.name}) went offline. Alive: ${aliveCount}/${this.nodes.length}.`,
    );
    this._emit({ action: 'node_failed', nodeId: node.id, wasLeader });

    return {
      failed: true,
      nodeId: node.id,
      wasLeader,
      aliveCount,
      quorumPossible,
    };
  }

  /**
   * Bring an offline node back online as a Follower.
   * @param {string} nodeId
   * @returns {boolean}
   */
  recoverNode(nodeId) {
    const node = this.getNode(nodeId);
    if (!node || node.alive) return false;

    node.alive = true;
    node.state = NODE_STATES.FOLLOWER;
    node.votedFor = null;
    node.votesReceived = new Set();
    node.electionElapsed = 0;
    node.electionTimeout = this._nextElectionTimeout();

    this._recordEvent('Node recovered', `${node.id} (${node.name}) rejoined cluster as Follower at T${node.currentTerm}.`);
    this._emit({ action: 'node_recovered', nodeId: node.id });
    return true;
  }

  /**
   * Advance simulated cluster clock by `deltaMs` milliseconds.
   * Triggers leader heartbeats or election timeouts on followers/candidates.
   *
   * @param {number} [deltaMs=150]
   * @returns {{ electionsTriggered: string[], heartbeatsSent: number, leaderId: string|null }}
   */
  tick(deltaMs = 150) {
    this.tickCount += 1;
    const electionsTriggered = [];
    let heartbeatsSent = 0;

    // 1. Leaders send periodic heartbeats
    const activeLeaders = this.nodes.filter((n) => n.alive && n.state === NODE_STATES.LEADER);
    for (const leader of activeLeaders) {
      leader.heartbeatElapsed += deltaMs;
      if (leader.heartbeatElapsed >= this.heartbeatInterval) {
        this.sendHeartbeats(leader.id);
        heartbeatsSent += 1;
      }
    }

    // 2. Followers and Candidates advance election timers
    const timedOutNodes = [];
    for (const node of this.nodes) {
      if (!node.alive || node.state === NODE_STATES.LEADER) continue;
      node.electionElapsed += deltaMs;
      if (node.electionElapsed >= node.electionTimeout) {
        timedOutNodes.push(node);
      }
    }

    if (timedOutNodes.length > 1) {
      // Simultaneous timer expiration models split-vote contention
      const ids = timedOutNodes.map((n) => n.id);
      this.startConcurrentElections(ids);
      electionsTriggered.push(...ids);
    } else if (timedOutNodes.length === 1) {
      this.startElection(timedOutNodes[0].id);
      electionsTriggered.push(timedOutNodes[0].id);
    }

    this._emit({ action: 'tick', deltaMs, electionsTriggered, heartbeatsSent });

    return {
      electionsTriggered,
      heartbeatsSent,
      leaderId: this.getLeader()?.id ?? null,
    };
  }

  /**
   * Export serializable snapshot of cluster state for inspection or UI rendering.
   */
  getSnapshot() {
    const leader = this.getLeader();
    return {
      currentTerm: this.currentTerm,
      quorum: this.getMajorityQuorum(),
      leaderId: leader ? leader.id : null,
      partitioned: this.partitioned,
      nodes: this.nodes.map((n) => ({
        id: n.id,
        name: n.name,
        shortName: n.shortName,
        state: n.state,
        alive: n.alive,
        currentTerm: n.currentTerm,
        votedFor: n.votedFor,
        votesCount: n.votesReceived.size,
        commitIndex: n.commitIndex,
        logLength: n.log.length,
        electionTimeout: n.electionTimeout,
        electionElapsed: n.electionElapsed,
        partitionGroup: n.partitionGroup,
      })),
    };
  }
}

/* -------------------------------------------------------------------------- */
/* Browser UI Controller (only activates when mounted in raft-consensus.html) */
/* -------------------------------------------------------------------------- */

const NODE_COORDS_3 = [
  { x: 50, y: 20 },
  { x: 20, y: 76 },
  { x: 80, y: 76 },
];

const NODE_COORDS_5 = [
  { x: 50, y: 15 },
  { x: 84, y: 39 },
  { x: 71, y: 80 },
  { x: 29, y: 80 },
  { x: 16, y: 39 },
];

function getNodeCoords(count) {
  if (count === 3) return NODE_COORDS_3;
  if (count === 5) return NODE_COORDS_5;
  return Array.from({ length: count }, (_, idx) => {
    const angle = (Math.PI * 2 * idx) / count - Math.PI / 2;
    return {
      x: 50 + Math.cos(angle) * 35,
      y: 50 + Math.sin(angle) * 35,
    };
  });
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function initRaftConsensusUI(root = typeof document !== 'undefined' ? document : null) {
  if (!root) return null;
  const stageEl = root.getElementById('clusterStage');
  if (!stageEl) return null;

  const cluster = new RealEstateLuxeRaftCluster({ nodeCount: 5 });

  const dom = {
    stage: stageEl,
    edgesSvg: root.getElementById('clusterEdges'),
    packetsLayer: root.getElementById('packetLayer'),
    nodesLayer: root.getElementById('nodesLayer'),
    partitionDivider: root.getElementById('partitionDivider'),
    termCounter: root.getElementById('termCounter'),
    leaderBadge: root.getElementById('leaderBadge'),
    quorumBadge: root.getElementById('quorumBadge'),
    partitionStatus: root.getElementById('partitionStatus'),
    clusterSizeSelect: root.getElementById('clusterSizeSelect'),
    btnToggleRun: root.getElementById('btnToggleRun'),
    btnStepTick: root.getElementById('btnStepTick'),
    btnTriggerElection: root.getElementById('btnTriggerElection'),
    btnSendHeartbeat: root.getElementById('btnSendHeartbeat'),
    btnKillLeader: root.getElementById('btnKillLeader'),
    btnPartitionToggle: root.getElementById('btnPartitionToggle'),
    btnResetCluster: root.getElementById('btnResetCluster'),
    commandInput: root.getElementById('commandInput'),
    btnReplicate: root.getElementById('btnReplicate'),
    presetButtons: root.querySelectorAll('.preset-cmd-btn'),
    logMatrix: root.getElementById('logMatrix'),
    rpcFeed: root.getElementById('rpcFeed'),
    eventFeed: root.getElementById('eventFeed'),
  };

  let running = true;
  let timerId = null;

  function packetClassForRpc(rpc) {
    if (rpc.type === RPC_TYPES.REQUEST_VOTE) return 'packet-vote-req';
    if (rpc.type === RPC_TYPES.REQUEST_VOTE_RESPONSE) {
      return rpc.voteGranted ? 'packet-vote-yes' : 'packet-vote-no';
    }
    if (rpc.type === RPC_TYPES.APPEND_ENTRIES_RESPONSE) return 'packet-ack';
    return 'packet-heartbeat';
  }

  function packetLabelForRpc(rpc) {
    if (rpc.type === RPC_TYPES.REQUEST_VOTE) return 'RV';
    if (rpc.type === RPC_TYPES.REQUEST_VOTE_RESPONSE) return rpc.voteGranted ? '✓' : '✕';
    if (rpc.type === RPC_TYPES.APPEND_ENTRIES) return 'AE';
    if (rpc.type === RPC_TYPES.APPEND_ENTRIES_RESPONSE) return 'ACK';
    return 'HB';
  }

  function spawnPackets(rpcs) {
    if (!Array.isArray(rpcs) || rpcs.length === 0 || !dom.packetsLayer) return;
    const coords = getNodeCoords(cluster.nodes.length);
    const indexById = new Map(cluster.nodes.map((n, idx) => [n.id, idx]));

    // Cap simultaneous animations per burst so UI stays crisp
    const batch = rpcs.slice(0, 10);
    for (const rpc of batch) {
      const fromIdx = indexById.get(rpc.from);
      const toIdx = indexById.get(rpc.to);
      if (fromIdx === undefined || toIdx === undefined) continue;

      const from = coords[fromIdx];
      const to = coords[toIdx];
      const pkt = root.createElement('div');
      pkt.className = `rpc-packet ${packetClassForRpc(rpc)}${rpc.delivered ? '' : ' packet-dropped'}`;
      pkt.textContent = packetLabelForRpc(rpc);
      pkt.style.setProperty('--from-x', `${from.x}%`);
      pkt.style.setProperty('--from-y', `${from.y}%`);
      pkt.style.setProperty('--to-x', `${to.x}%`);
      pkt.style.setProperty('--to-y', `${to.y}%`);
      dom.packetsLayer.appendChild(pkt);
      pkt.addEventListener('animationend', () => pkt.remove(), { once: true });
      setTimeout(() => {
        if (pkt.parentNode) pkt.remove();
      }, 900);
    }
  }

  function renderEdges() {
    if (!dom.edgesSvg) return;
    const coords = getNodeCoords(cluster.nodes.length);
    const lines = [];
    for (let i = 0; i < cluster.nodes.length; i += 1) {
      for (let j = i + 1; j < cluster.nodes.length; j += 1) {
        const a = cluster.nodes[i];
        const b = cluster.nodes[j];
        const linked = cluster.canCommunicate(a.id, b.id);
        const cls = linked ? 'cluster-edge edge-active' : 'cluster-edge edge-severed';
        lines.push(
          `<line x1="${coords[i].x}%" y1="${coords[i].y}%" x2="${coords[j].x}%" y2="${coords[j].y}%" class="${cls}" />`,
        );
      }
    }
    dom.edgesSvg.innerHTML = lines.join('');
  }

  function renderNodes() {
    if (!dom.nodesLayer) return;
    const coords = getNodeCoords(cluster.nodes.length);
    dom.nodesLayer.innerHTML = cluster.nodes.map((node, idx) => {
      const pos = coords[idx];
      const stateClass = !node.alive
        ? 'state-offline'
        : node.state === NODE_STATES.LEADER
          ? 'state-leader'
          : node.state === NODE_STATES.CANDIDATE
            ? 'state-candidate'
            : 'state-follower';
      const statusLabel = node.alive ? node.state : 'Offline';
      const timerPct = !node.alive
        ? 0
        : node.state === NODE_STATES.LEADER
          ? Math.min(100, Math.round((node.heartbeatElapsed / cluster.heartbeatInterval) * 100))
          : Math.min(100, Math.round((node.electionElapsed / node.electionTimeout) * 100));

      const partitionChip = cluster.partitioned
        ? `<span class="partition-chip group-${node.partitionGroup}">Grp ${node.partitionGroup === 0 ? 'A' : 'B'}</span>`
        : '';

      return `
        <article class="node-card ${stateClass}" style="left:${pos.x}%;top:${pos.y}%;" data-node-id="${node.id}">
          <div class="node-card-top">
            <span class="node-id">${node.shortName} · ${escapeHtml(node.id)}</span>
            ${partitionChip}
            <span class="node-state-badge">${statusLabel}</span>
          </div>
          <div class="node-vault-name">${escapeHtml(node.name)}</div>
          <div class="node-stats">
            <span>Term: <strong>T${node.currentTerm}</strong></span>
            <span>Log: <strong>${node.log.length}</strong> (C:${node.commitIndex})</span>
            <span>Vote: <strong>${node.votedFor ? escapeHtml(node.votedFor) : '—'}</strong></span>
          </div>
          <div class="node-timer-track" title="${node.state === NODE_STATES.LEADER ? 'Heartbeat interval' : `Election timeout (${node.electionTimeout}ms)`}">
            <div class="node-timer-fill" style="width:${timerPct}%"></div>
          </div>
          <div class="node-actions">
            <button type="button" class="node-btn-elect" data-action="elect" data-node="${node.id}" ${!node.alive || node.state === NODE_STATES.LEADER ? 'disabled' : ''}>Elect</button>
            <button type="button" class="node-btn-kill ${node.alive ? '' : 'is-recover'}" data-action="${node.alive ? 'kill' : 'recover'}" data-node="${node.id}">
              ${node.alive ? 'Kill Node' : 'Recover'}
            </button>
          </div>
        </article>
      `;
    }).join('');
  }

  function renderTelemetry() {
    const leader = cluster.getLeader();
    if (dom.termCounter) dom.termCounter.textContent = `T${cluster.currentTerm}`;
    if (dom.leaderBadge) {
      dom.leaderBadge.textContent = leader ? `${leader.id} (${leader.name})` : 'No Leader (Election Pending)';
      dom.leaderBadge.className = leader ? 'hud-value is-leader' : 'hud-value is-alert';
    }
    if (dom.quorumBadge) {
      const alive = cluster.nodes.filter((n) => n.alive).length;
      dom.quorumBadge.textContent = `${cluster.getMajorityQuorum()} of ${cluster.nodes.length} (${alive} alive)`;
    }
    if (dom.partitionStatus) {
      dom.partitionStatus.textContent = cluster.partitioned ? 'Split Partition Active' : 'Healthy Mesh';
      dom.partitionStatus.className = cluster.partitioned ? 'hud-value is-alert' : 'hud-value is-ok';
    }
    if (dom.partitionDivider) {
      dom.partitionDivider.classList.toggle('is-active', cluster.partitioned);
    }
    if (dom.btnPartitionToggle) {
      dom.btnPartitionToggle.textContent = cluster.partitioned ? 'Heal Network Partition' : 'Partition Network';
      dom.btnPartitionToggle.setAttribute('aria-pressed', String(cluster.partitioned));
    }
    if (dom.btnKillLeader) {
      dom.btnKillLeader.disabled = !leader;
    }
    if (dom.btnSendHeartbeat) {
      dom.btnSendHeartbeat.disabled = !leader;
    }
  }

  function renderLogMatrix() {
    if (!dom.logMatrix) return;
    const maxLen = Math.max(1, ...cluster.nodes.map((n) => n.log.length));

    dom.logMatrix.innerHTML = cluster.nodes.map((node) => {
      const cells = [];
      for (let i = 0; i < maxLen; i += 1) {
        const entry = node.log[i];
        if (!entry) {
          cells.push('<div class="log-slot log-empty">Empty</div>');
        } else {
          const isCommitted = i + 1 <= node.commitIndex || entry.committed;
          cells.push(`
            <div class="log-slot ${isCommitted ? 'log-committed' : 'log-uncommitted'}">
              <span class="slot-meta">#${entry.index} · T${entry.term} · ${isCommitted ? 'COMMITTED' : 'PENDING'}</span>
              <span class="slot-cmd">${escapeHtml(entry.command)}</span>
            </div>
          `);
        }
      }
      return `
        <div class="log-row ${node.alive ? '' : 'is-offline'}">
          <div class="log-node-label">
            <strong>${escapeHtml(node.id)}</strong>
            <span>${node.alive ? node.state : 'Offline'} · C:${node.commitIndex}</span>
          </div>
          <div class="log-slots">${cells.join('')}</div>
        </div>
      `;
    }).join('');
  }

  function renderFeeds() {
    if (dom.rpcFeed) {
      dom.rpcFeed.innerHTML = cluster.rpcLog.slice(0, 14).map((rpc) => `
        <li class="${rpc.delivered ? '' : 'is-dropped'}">
          <span class="rpc-type">${escapeHtml(rpc.type)}</span>
          <span class="rpc-route">${escapeHtml(rpc.from)} → ${escapeHtml(rpc.to)}</span>
          <span class="rpc-meta">T${rpc.term}${rpc.delivered ? '' : ' (dropped)'}</span>
        </li>
      `).join('');
    }
    if (dom.eventFeed) {
      dom.eventFeed.innerHTML = cluster.eventLog.slice(0, 10).map((ev) => `
        <li>
          <span class="ev-title">[T${ev.term}] ${escapeHtml(ev.title)}</span>
          <span class="ev-detail">${escapeHtml(ev.detail)}</span>
        </li>
      `).join('');
    }
  }

  function renderAll(_, detail = {}) {
    renderEdges();
    renderNodes();
    renderTelemetry();
    renderLogMatrix();
    renderFeeds();
    if (detail.rpcs) {
      spawnPackets(detail.rpcs);
    }
  }

  cluster.subscribe(renderAll);

  // Wire controls
  dom.nodesLayer?.addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-action]');
    if (!btn) return;
    const { action, node } = btn.dataset;
    if (action === 'kill') cluster.handleNodeFailure(node);
    if (action === 'recover') cluster.recoverNode(node);
    if (action === 'elect') cluster.startElection(node);
  });

  dom.clusterSizeSelect?.addEventListener('change', (e) => {
    const count = Number(e.target.value) === 3 ? 3 : 5;
    cluster.resetCluster(count);
  });

  dom.btnToggleRun?.addEventListener('click', () => {
    running = !running;
    dom.btnToggleRun.textContent = running ? 'Pause Simulation' : 'Resume Simulation';
    dom.btnToggleRun.setAttribute('aria-pressed', String(running));
  });

  dom.btnStepTick?.addEventListener('click', () => {
    cluster.tick(350);
  });

  dom.btnTriggerElection?.addEventListener('click', () => {
    const candidate = cluster.nodes.find((n) => n.alive && n.state !== NODE_STATES.LEADER)
      || cluster.nodes.find((n) => n.alive);
    if (candidate) cluster.startElection(candidate.id);
  });

  dom.btnSendHeartbeat?.addEventListener('click', () => {
    cluster.sendHeartbeats();
  });

  dom.btnKillLeader?.addEventListener('click', () => {
    const leader = cluster.getLeader();
    if (leader) cluster.handleNodeFailure(leader.id);
  });

  dom.btnPartitionToggle?.addEventListener('click', () => {
    cluster.togglePartition();
  });

  dom.btnResetCluster?.addEventListener('click', () => {
    cluster.resetCluster(cluster.nodes.length);
  });

  dom.btnReplicate?.addEventListener('click', () => {
    const val = dom.commandInput?.value || '';
    const res = cluster.replicateLog(val);
    if (res.ok && dom.commandInput) {
      dom.commandInput.value = '';
    }
  });

  dom.presetButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const cmd = btn.getAttribute('data-command') || '';
      if (dom.commandInput) dom.commandInput.value = cmd;
      cluster.replicateLog(cmd);
    });
  });

  // Initial render + run initial election on load so cluster is live
  cluster.startElection('node-1');

  timerId = setInterval(() => {
    if (running) {
      cluster.tick(180);
    }
  }, 180);

  return {
    cluster,
    destroy() {
      if (timerId) clearInterval(timerId);
    },
  };
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => initRaftConsensusUI(document));
  } else {
    initRaftConsensusUI(document);
  }
}

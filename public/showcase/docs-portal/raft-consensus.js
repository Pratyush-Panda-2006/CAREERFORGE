/**
 * DocsPortal Distributed Raft Consensus & Leader Election Engine
 *
 * Models a multi-node Raft cluster with:
 * - Follower, Candidate, and Leader state transitions
 * - Randomized election timeouts and heartbeat intervals
 * - RequestVote RPC exchanges with Raft §5.4.1 log up-to-date checks
 * - AppendEntries RPC heartbeats, log consistency checks, and majority commit cycles
 * - Node crash/recovery and network partition simulation
 */

export const RAFT_STATES = Object.freeze({
  FOLLOWER: 'Follower',
  CANDIDATE: 'Candidate',
  LEADER: 'Leader',
});

const DEFAULT_ELECTION_MIN_MS = 150;
const DEFAULT_ELECTION_MAX_MS = 300;
const DEFAULT_HEARTBEAT_INTERVAL_MS = 50;
const MAX_EVENT_HISTORY = 80;

/**
 * Generates a randomized integer timeout in [min, max].
 * @param {number} min
 * @param {number} max
 * @param {function(): number} rng
 * @returns {number}
 */
function randomTimeout(min, max, rng) {
  return Math.floor(min + rng() * (max - min + 1));
}

/**
 * Represents a single Raft node in the cluster.
 */
export class DocsPortalRaftNode {
  /**
   * @param {Object} opts
   * @param {string} opts.id
   * @param {number} opts.electionTimeoutMs
   */
  constructor({ id, electionTimeoutMs }) {
    this.id = id;
    this.state = RAFT_STATES.FOLLOWER;
    this.currentTerm = 0;
    this.votedFor = null;
    this.log = [];
    this.commitIndex = 0;
    this.lastApplied = 0;
    this.alive = true;
    this.partitionGroup = 0;
    this.electionTimeoutMs = electionTimeoutMs;
    this.electionElapsedMs = 0;
    this.heartbeatElapsedMs = 0;
    this.votesReceived = new Set();
    this.nextIndex = {};
    this.matchIndex = {};
  }

  /**
   * Returns a safe, serializable snapshot of the node state.
   */
  toSnapshot() {
    return {
      id: this.id,
      state: this.state,
      currentTerm: this.currentTerm,
      votedFor: this.votedFor,
      alive: this.alive,
      partitionGroup: this.partitionGroup,
      commitIndex: this.commitIndex,
      lastApplied: this.lastApplied,
      electionTimeoutMs: this.electionTimeoutMs,
      electionElapsedMs: this.electionElapsedMs,
      votesCount: this.votesReceived.size,
      log: this.log.map((entry) => ({ ...entry })),
    };
  }
}

/**
 * Simulated multi-node Raft consensus cluster for DocsPortal.
 */
export class DocsPortalRaftCluster {
  /**
   * @param {number|Object} [nodeCountOrOptions=5] - Number of nodes (3..9) or options object
   * @param {Object} [extraOptions={}]
   */
  constructor(nodeCountOrOptions = 5, extraOptions = {}) {
    const opts =
      typeof nodeCountOrOptions === 'number'
        ? { nodeCount: nodeCountOrOptions, ...extraOptions }
        : { ...(nodeCountOrOptions || {}) };

    const {
      nodeCount = 5,
      electionTimeoutMin = DEFAULT_ELECTION_MIN_MS,
      electionTimeoutMax = DEFAULT_ELECTION_MAX_MS,
      heartbeatIntervalMs = DEFAULT_HEARTBEAT_INTERVAL_MS,
      rng = Math.random,
      onEvent = null,
      onRpc = null,
    } = opts;

    if (!Number.isInteger(nodeCount) || nodeCount < 3 || nodeCount > 9) {
      throw new RangeError('Cluster nodeCount must be an integer between 3 and 9.');
    }
    if (electionTimeoutMin <= 0 || electionTimeoutMax < electionTimeoutMin) {
      throw new RangeError('Invalid election timeout bounds.');
    }
    if (heartbeatIntervalMs <= 0) {
      throw new RangeError('heartbeatIntervalMs must be positive.');
    }

    this.nodeCount = nodeCount;
    this.electionTimeoutMin = electionTimeoutMin;
    this.electionTimeoutMax = electionTimeoutMax;
    this.heartbeatIntervalMs = heartbeatIntervalMs;
    this._rng = rng;
    this._onEvent = typeof onEvent === 'function' ? onEvent : null;
    this._onRpc = typeof onRpc === 'function' ? onRpc : null;

    this.currentTerm = 0;
    this.leaderId = null;
    this.totalTicksMs = 0;
    this.eventLog = [];
    this.rpcHistory = [];

    this.nodes = Array.from({ length: nodeCount }, (_, idx) => {
      const id = `node-${idx + 1}`;
      return new DocsPortalRaftNode({
        id,
        electionTimeoutMs: this._nextElectionTimeout(),
      });
    });

    this._recordEvent('cluster_init', {
      message: `Initialized ${nodeCount}-node Raft cluster (quorum = ${this.getMajorityQuorum()})`,
      term: 0,
    });
  }

  /**
   * Majority quorum size for total cluster membership: floor(N / 2) + 1.
   * @returns {number}
   */
  getMajorityQuorum() {
    return Math.floor(this.nodes.length / 2) + 1;
  }

  /**
   * Look up a node by ID.
   * @param {string} nodeId
   * @returns {DocsPortalRaftNode}
   */
  getNode(nodeId) {
    const node = this.nodes.find((n) => n.id === nodeId);
    if (!node) {
      throw new Error(`Unknown Raft node: ${nodeId}`);
    }
    return node;
  }

  /**
   * Returns the current alive leader node, or null if none exists.
   * @returns {DocsPortalRaftNode|null}
   */
  getLeader() {
    if (this.leaderId) {
      const candidate = this.nodes.find(
        (n) => n.id === this.leaderId && n.alive && n.state === RAFT_STATES.LEADER
      );
      if (candidate) return candidate;
    }
    const leaders = this.nodes
      .filter((n) => n.alive && n.state === RAFT_STATES.LEADER)
      .sort((a, b) => b.currentTerm - a.currentTerm);
    const active = leaders[0] || null;
    this.leaderId = active ? active.id : null;
    return active;
  }

  /**
   * Determines whether two nodes can exchange RPCs (both alive and in the same partition).
   * @param {string} fromId
   * @param {string} toId
   * @returns {boolean}
   */
  canCommunicate(fromId, toId) {
    const from = this.getNode(fromId);
    const to = this.getNode(toId);
    return from.alive && to.alive && from.partitionGroup === to.partitionGroup;
  }

  /**
   * Starts a leader election for the specified node.
   * Transitions the node to Candidate, increments its term, votes for self,
   * and broadcasts RequestVote RPCs to reachable peers.
   *
   * @param {string} nodeId
   * @param {Object} [options={}]
   * @param {boolean} [options.broadcast=true] - Whether to immediately deliver RequestVote RPCs
   * @returns {Object} Election outcome summary
   */
  startElection(nodeId, { broadcast = true } = {}) {
    const candidate = this.getNode(nodeId);
    if (!candidate.alive) {
      this._recordEvent('election_blocked', {
        nodeId,
        term: candidate.currentTerm,
        message: `${nodeId} is offline and cannot start an election`,
      });
      return {
        ok: false,
        elected: false,
        nodeId,
        term: candidate.currentTerm,
        votes: 0,
        quorum: this.getMajorityQuorum(),
        reason: 'Node is offline',
      };
    }

    if (this.leaderId === candidate.id && candidate.state === RAFT_STATES.LEADER) {
      this.leaderId = null;
    }

    candidate.currentTerm += 1;
    candidate.state = RAFT_STATES.CANDIDATE;
    candidate.votedFor = candidate.id;
    candidate.votesReceived = new Set([candidate.id]);
    candidate.electionElapsedMs = 0;
    candidate.electionTimeoutMs = this._nextElectionTimeout();

    if (candidate.currentTerm > this.currentTerm) {
      this.currentTerm = candidate.currentTerm;
    }

    this._recordEvent('election_started', {
      nodeId: candidate.id,
      term: candidate.currentTerm,
      message: `${candidate.id} started election for Term ${candidate.currentTerm}`,
    });

    if (broadcast) {
      this._broadcastRequestVotes(candidate);
    }

    const elected = candidate.state === RAFT_STATES.LEADER;
    return {
      ok: true,
      elected,
      nodeId: candidate.id,
      term: candidate.currentTerm,
      votes: candidate.votesReceived.size,
      quorum: this.getMajorityQuorum(),
    };
  }

  /**
   * Runs simultaneous elections for multiple nodes in the same term,
   * modeling concurrent election timeouts that can cause a Raft split vote.
   *
   * @param {string[]} nodeIds
   * @returns {Object} Combined election round summary
   */
  runSimultaneousElections(nodeIds) {
    if (!Array.isArray(nodeIds) || nodeIds.length === 0) {
      throw new TypeError('nodeIds must be a non-empty array of node IDs.');
    }

    const candidates = [];
    for (const id of nodeIds) {
      const node = this.getNode(id);
      if (!node.alive) continue;
      this.startElection(id, { broadcast: false });
      candidates.push(node);
    }

    // Interleave RequestVote RPCs so simultaneous candidates compete across
    // different followers first (modeling staggered network propagation).
    const candidateIds = new Set(candidates.map((c) => c.id));
    const followers = this.nodes.filter((n) => !candidateIds.has(n.id));
    const deliveredPairs = new Set();

    // First wave: stagger each candidate's initial follower RPC
    for (let cIdx = 0; cIdx < candidates.length; cIdx += 1) {
      const candidate = candidates[cIdx];
      if (followers.length > 0 && candidate.state === RAFT_STATES.CANDIDATE) {
        const peer = followers[cIdx % followers.length];
        deliveredPairs.add(`${candidate.id}->${peer.id}`);
        this._requestVoteFromPeer(candidate, peer);
      }
    }

    // Remaining waves: deliver any remaining RequestVote RPCs round-robin
    const peersByCandidate = candidates.map((c) =>
      this.nodes.filter((n) => n.id !== c.id)
    );
    const maxPeers = this.nodes.length - 1;

    for (let round = 0; round < maxPeers; round += 1) {
      for (let cIdx = 0; cIdx < candidates.length; cIdx += 1) {
        const candidate = candidates[cIdx];
        if (candidate.state !== RAFT_STATES.CANDIDATE) continue;
        const peer = peersByCandidate[cIdx][round];
        if (!peer) continue;
        const key = `${candidate.id}->${peer.id}`;
        if (deliveredPairs.has(key)) continue;
        deliveredPairs.add(key);
        this._requestVoteFromPeer(candidate, peer);
      }
    }

    const leader = this.getLeader();
    return {
      term: this.currentTerm,
      leaderId: leader ? leader.id : null,
      splitVote: !leader,
      candidates: candidates.map((c) => ({
        id: c.id,
        state: c.state,
        term: c.currentTerm,
        votes: c.votesReceived.size,
      })),
    };
  }

  /**
   * Broadcasts AppendEntries heartbeats (and missing log entries / commitIndex)
   * from the active leader to all peers.
   *
   * @returns {Object} Heartbeat cycle summary
   */
  sendHeartbeats() {
    const leader = this.getLeader();
    if (!leader) {
      return {
        ok: false,
        leaderId: null,
        term: this.currentTerm,
        sent: 0,
        acks: 0,
        dropped: 0,
        steppedDown: false,
      };
    }

    leader.heartbeatElapsedMs = 0;
    let sent = 0;
    let acks = 1; // Leader counts itself
    let dropped = 0;
    let steppedDown = false;

    for (const peer of this.nodes) {
      if (peer.id === leader.id) continue;

      if (!this.canCommunicate(leader.id, peer.id)) {
        dropped += 1;
        this._emitRpc({
          type: 'AppendEntries',
          from: leader.id,
          to: peer.id,
          term: leader.currentTerm,
          delivered: false,
          success: false,
          reason: !peer.alive ? 'node_down' : 'partitioned',
        });
        continue;
      }

      sent += 1;
      const result = this._deliverAppendEntries(leader, peer);
      if (result.higherTerm) {
        steppedDown = true;
        break;
      }
      if (result.success) {
        acks += 1;
      }
    }

    if (!steppedDown && leader.state === RAFT_STATES.LEADER) {
      const advanced = this._advanceLeaderCommitIndex(leader);
      if (advanced) {
        // Propagate updated commitIndex to reachable peers
        for (const peer of this.nodes) {
          if (peer.id !== leader.id && this.canCommunicate(leader.id, peer.id)) {
            this._syncFollowerCommit(leader, peer);
          }
        }
      }
    }

    return {
      ok: !steppedDown,
      leaderId: steppedDown ? null : leader.id,
      term: this.currentTerm,
      sent,
      acks,
      dropped,
      steppedDown,
      commitIndex: leader.commitIndex,
    };
  }

  /**
   * Appends a command to the active leader's log and replicates it across the cluster.
   * Advances commitIndex only when a majority quorum acknowledges the entry.
   *
   * @param {string} command
   * @returns {Object} Replication result
   */
  replicateLog(command) {
    const leader = this.getLeader();
    if (!leader) {
      this._recordEvent('replicate_rejected', {
        term: this.currentTerm,
        message: 'Cannot replicate log: no active leader elected',
      });
      return {
        ok: false,
        committed: false,
        reason: 'No active leader elected',
        entry: null,
        acks: 0,
        quorum: this.getMajorityQuorum(),
      };
    }

    const normalized = typeof command === 'string' ? command.trim() : String(command ?? '').trim();
    if (!normalized) {
      return {
        ok: false,
        committed: false,
        reason: 'Command cannot be empty',
        entry: null,
        acks: 0,
        quorum: this.getMajorityQuorum(),
      };
    }

    const entry = {
      index: leader.log.length + 1,
      term: leader.currentTerm,
      command: normalized,
      committed: false,
    };

    leader.log.push(entry);
    leader.matchIndex[leader.id] = leader.log.length;
    leader.nextIndex[leader.id] = leader.log.length + 1;

    this._recordEvent('log_appended', {
      nodeId: leader.id,
      term: leader.currentTerm,
      index: entry.index,
      message: `${leader.id} appended log #${entry.index} "${normalized}" (Term ${leader.currentTerm})`,
    });

    const hb = this.sendHeartbeats();
    const updatedEntry = leader.log[entry.index - 1];
    const committed = Boolean(updatedEntry && updatedEntry.committed);

    if (committed) {
      this._recordEvent('log_committed', {
        nodeId: leader.id,
        term: leader.currentTerm,
        index: entry.index,
        message: `Log #${entry.index} "${normalized}" committed (${hb.acks}/${this.nodes.length} nodes)`,
      });
    } else {
      this._recordEvent('log_pending', {
        nodeId: leader.id,
        term: leader.currentTerm,
        index: entry.index,
        message: `Log #${entry.index} "${normalized}" uncommitted (${hb.acks}/${this.getMajorityQuorum()} quorum needed)`,
      });
    }

    return {
      ok: true,
      committed,
      entry: updatedEntry ? { ...updatedEntry } : null,
      term: leader.currentTerm,
      index: entry.index,
      acks: hb.acks,
      quorum: this.getMajorityQuorum(),
    };
  }

  /**
   * Simulates a node crash/failure. If the failed node is the current leader,
   * the cluster loses its leader until a surviving follower times out and wins an election.
   *
   * @param {string} nodeId
   * @returns {Object} Failure handling summary
   */
  handleNodeFailure(nodeId) {
    const node = this.getNode(nodeId);
    if (!node.alive) {
      return { ok: false, nodeId: node.id, wasLeader: false, reason: 'Node already offline' };
    }

    const wasLeader = node.state === RAFT_STATES.LEADER || this.leaderId === node.id;
    node.alive = false;
    node.state = RAFT_STATES.FOLLOWER;
    node.votesReceived.clear();
    node.electionElapsedMs = 0;
    node.heartbeatElapsedMs = 0;

    if (wasLeader) {
      this.leaderId = null;
    }

    this._recordEvent('node_failed', {
      nodeId: node.id,
      term: node.currentTerm,
      wasLeader,
      message: wasLeader
        ? `Leader ${node.id} crashed in Term ${node.currentTerm} — awaiting follower election timeout`
        : `Node ${node.id} crashed`,
    });

    return { ok: true, nodeId: node.id, wasLeader };
  }

  /**
   * Recovers a previously failed node back to Follower state.
   *
   * @param {string} nodeId
   * @returns {Object} Recovery summary
   */
  recoverNode(nodeId) {
    const node = this.getNode(nodeId);
    if (node.alive) {
      return { ok: false, nodeId: node.id, reason: 'Node is already online' };
    }

    node.alive = true;
    node.state = RAFT_STATES.FOLLOWER;
    node.votesReceived.clear();
    node.electionElapsedMs = 0;
    node.electionTimeoutMs = this._nextElectionTimeout();

    this._recordEvent('node_recovered', {
      nodeId: node.id,
      term: node.currentTerm,
      message: `Node ${node.id} recovered as Follower (Term ${node.currentTerm})`,
    });

    // Sync immediately if an active reachable leader exists
    const leader = this.getLeader();
    if (leader && this.canCommunicate(leader.id, node.id)) {
      this._deliverAppendEntries(leader, node);
    }

    return { ok: true, nodeId: node.id };
  }

  /**
   * Toggles network isolation for a single node (moves between partition group 0 and 1).
   *
   * @param {string} nodeId
   * @returns {Object} Partition state
   */
  toggleNodePartition(nodeId) {
    const node = this.getNode(nodeId);
    node.partitionGroup = node.partitionGroup === 0 ? 1 : 0;
    const isolated = node.partitionGroup !== 0;

    this._recordEvent('network_partition', {
      nodeId: node.id,
      isolated,
      term: this.currentTerm,
      message: isolated
        ? `Network partition: ${node.id} isolated into minority partition`
        : `Network healed for ${node.id} (rejoined main partition)`,
    });

    return { nodeId: node.id, partitionGroup: node.partitionGroup, isolated };
  }

  /**
   * Partitions the cluster into two groups: specified IDs in partitionGroup 1,
   * and all remaining nodes in partitionGroup 0.
   *
   * @param {string[]} isolatedIds
   */
  partitionNetwork(isolatedIds) {
    const isolatedSet = new Set(isolatedIds);
    for (const node of this.nodes) {
      node.partitionGroup = isolatedSet.has(node.id) ? 1 : 0;
    }

    this._recordEvent('network_partition', {
      isolatedIds: [...isolatedSet],
      term: this.currentTerm,
      message: `Network partitioned: [${[...isolatedSet].join(', ')}] isolated from main cluster`,
    });
  }

  /**
   * Heals all network partitions so every node is in partitionGroup 0.
   */
  healPartition() {
    for (const node of this.nodes) {
      node.partitionGroup = 0;
    }

    this._recordEvent('network_healed', {
      term: this.currentTerm,
      message: 'Network partition healed — all nodes can communicate',
    });

    const leader = this.getLeader();
    if (leader) {
      this.sendHeartbeats();
    }
  }

  /**
   * Advances simulation time by deltaMs, firing heartbeats and randomized election timeouts.
   *
   * @param {number} deltaMs
   * @returns {Object} Step summary
   */
  tick(deltaMs) {
    if (typeof deltaMs !== 'number' || deltaMs < 0) {
      throw new RangeError('deltaMs must be a non-negative number.');
    }

    this.totalTicksMs += deltaMs;

    const leader = this.getLeader();
    if (leader) {
      leader.heartbeatElapsedMs += deltaMs;
      if (leader.heartbeatElapsedMs >= this.heartbeatIntervalMs) {
        this.sendHeartbeats();
      }
    }

    const timedOutIds = [];
    for (const node of this.nodes) {
      if (!node.alive || node.state === RAFT_STATES.LEADER) continue;
      node.electionElapsedMs += deltaMs;
      if (node.electionElapsedMs >= node.electionTimeoutMs) {
        timedOutIds.push(node.id);
      }
    }

    if (timedOutIds.length === 1) {
      this.startElection(timedOutIds[0]);
    } else if (timedOutIds.length > 1) {
      this.runSimultaneousElections(timedOutIds);
    }

    return {
      totalTicksMs: this.totalTicksMs,
      currentTerm: this.currentTerm,
      leaderId: this.leaderId,
      timedOutIds,
    };
  }

  /**
   * Resets the cluster to a clean initial state (optionally changing node count).
   *
   * @param {number} [newNodeCount=this.nodeCount]
   */
  reset(newNodeCount = this.nodeCount) {
    if (!Number.isInteger(newNodeCount) || newNodeCount < 3 || newNodeCount > 9) {
      throw new RangeError('Cluster nodeCount must be an integer between 3 and 9.');
    }
    this.nodeCount = newNodeCount;
    this.currentTerm = 0;
    this.leaderId = null;
    this.totalTicksMs = 0;
    this.eventLog = [];
    this.rpcHistory = [];
    this.nodes = Array.from({ length: newNodeCount }, (_, idx) => {
      return new DocsPortalRaftNode({
        id: `node-${idx + 1}`,
        electionTimeoutMs: this._nextElectionTimeout(),
      });
    });

    this._recordEvent('cluster_reset', {
      message: `Cluster reset to ${newNodeCount} Followers (Term 0, quorum = ${this.getMajorityQuorum()})`,
      term: 0,
    });
  }

  /**
   * Returns a full snapshot of cluster and node states.
   */
  getSnapshot() {
    return {
      nodeCount: this.nodeCount,
      quorum: this.getMajorityQuorum(),
      currentTerm: this.currentTerm,
      leaderId: this.leaderId,
      totalTicksMs: this.totalTicksMs,
      nodes: this.nodes.map((n) => n.toSnapshot()),
      eventLog: [...this.eventLog],
    };
  }

  // -------------------------------------------------------------------------
  // Internal Raft protocol helpers
  // -------------------------------------------------------------------------

  _nextElectionTimeout() {
    return randomTimeout(this.electionTimeoutMin, this.electionTimeoutMax, this._rng);
  }

  _broadcastRequestVotes(candidate) {
    for (const peer of this.nodes) {
      if (peer.id === candidate.id) continue;
      if (candidate.state !== RAFT_STATES.CANDIDATE) break;
      this._requestVoteFromPeer(candidate, peer);
    }
  }

  _requestVoteFromPeer(candidate, peer) {
    if (candidate.state !== RAFT_STATES.CANDIDATE) return;

    if (!this.canCommunicate(candidate.id, peer.id)) {
      this._emitRpc({
        type: 'RequestVote',
        from: candidate.id,
        to: peer.id,
        term: candidate.currentTerm,
        delivered: false,
        voteGranted: false,
        reason: !peer.alive ? 'node_down' : 'partitioned',
      });
      return;
    }

    const reply = this._handleRequestVote(candidate, peer);
    this._emitRpc({
      type: 'RequestVote',
      from: candidate.id,
      to: peer.id,
      term: candidate.currentTerm,
      delivered: true,
      voteGranted: reply.voteGranted,
    });

    if (reply.term > candidate.currentTerm) {
      this._stepDown(candidate, reply.term);
      return;
    }

    if (reply.voteGranted) {
      candidate.votesReceived.add(peer.id);
      this._emitRpc({
        type: 'VoteGranted',
        from: peer.id,
        to: candidate.id,
        term: candidate.currentTerm,
        delivered: true,
        voteGranted: true,
      });

      if (candidate.votesReceived.size >= this.getMajorityQuorum()) {
        this._becomeLeader(candidate);
      }
    }
  }

  _handleRequestVote(candidate, peer) {
    if (candidate.currentTerm < peer.currentTerm) {
      return { term: peer.currentTerm, voteGranted: false };
    }

    if (candidate.currentTerm > peer.currentTerm) {
      this._stepDown(peer, candidate.currentTerm);
    }

    const canVote = peer.votedFor === null || peer.votedFor === candidate.id;
    const logUpToDate = this._isCandidateLogUpToDate(candidate, peer);

    if (canVote && logUpToDate) {
      peer.votedFor = candidate.id;
      peer.electionElapsedMs = 0;
      return { term: peer.currentTerm, voteGranted: true };
    }

    return { term: peer.currentTerm, voteGranted: false };
  }

  _isCandidateLogUpToDate(candidate, peer) {
    const peerLastTerm = peer.log.length > 0 ? peer.log[peer.log.length - 1].term : 0;
    const candLastTerm = candidate.log.length > 0 ? candidate.log[candidate.log.length - 1].term : 0;
    if (candLastTerm !== peerLastTerm) {
      return candLastTerm > peerLastTerm;
    }
    return candidate.log.length >= peer.log.length;
  }

  _stepDown(node, newTerm) {
    const wasLeader = node.state === RAFT_STATES.LEADER || this.leaderId === node.id;
    node.currentTerm = newTerm;
    node.state = RAFT_STATES.FOLLOWER;
    node.votedFor = null;
    node.votesReceived.clear();
    node.electionElapsedMs = 0;

    if (newTerm > this.currentTerm) {
      this.currentTerm = newTerm;
    }
    if (wasLeader && this.leaderId === node.id) {
      this.leaderId = null;
    }
  }

  _becomeLeader(candidate) {
    candidate.state = RAFT_STATES.LEADER;
    candidate.heartbeatElapsedMs = 0;
    this.leaderId = candidate.id;
    this.currentTerm = Math.max(this.currentTerm, candidate.currentTerm);

    for (const peer of this.nodes) {
      candidate.nextIndex[peer.id] = candidate.log.length + 1;
      candidate.matchIndex[peer.id] = peer.id === candidate.id ? candidate.log.length : 0;
    }

    this._recordEvent('leader_elected', {
      nodeId: candidate.id,
      term: candidate.currentTerm,
      votes: candidate.votesReceived.size,
      quorum: this.getMajorityQuorum(),
      message: `${candidate.id} elected Leader for Term ${candidate.currentTerm} (${candidate.votesReceived.size}/${this.nodes.length} votes)`,
    });

    this.sendHeartbeats();
  }

  _deliverAppendEntries(leader, peer) {
    if (peer.currentTerm > leader.currentTerm) {
      this._stepDown(leader, peer.currentTerm);
      this._emitRpc({
        type: 'AppendEntries',
        from: leader.id,
        to: peer.id,
        term: leader.currentTerm,
        delivered: true,
        success: false,
        higherTerm: true,
      });
      return { success: false, higherTerm: true };
    }

    if (peer.currentTerm < leader.currentTerm) {
      peer.currentTerm = leader.currentTerm;
      peer.votedFor = null;
    }
    if (peer.state !== RAFT_STATES.FOLLOWER) {
      peer.state = RAFT_STATES.FOLLOWER;
      peer.votesReceived.clear();
    }
    peer.electionElapsedMs = 0;

    // Back off nextIndex on log mismatch to reconcile stale followers after partitions
    let nextIdx = leader.nextIndex[peer.id] ?? leader.log.length + 1;
    nextIdx = Math.min(nextIdx, leader.log.length + 1);

    while (nextIdx > 1) {
      const prevIdx = nextIdx - 1;
      const leaderPrev = leader.log[prevIdx - 1];
      const peerPrev = peer.log[prevIdx - 1];
      if (peerPrev && leaderPrev && peerPrev.term === leaderPrev.term) {
        break;
      }
      nextIdx -= 1;
    }

    const startIdx = nextIdx - 1;
    // Truncate conflicting uncommitted entries and append leader entries
    if (peer.log.length > startIdx) {
      peer.log = peer.log.slice(0, startIdx);
    }
    for (let i = startIdx; i < leader.log.length; i += 1) {
      peer.log.push({ ...leader.log[i], committed: false });
    }

    leader.nextIndex[peer.id] = leader.log.length + 1;
    leader.matchIndex[peer.id] = peer.log.length;

    this._syncFollowerCommit(leader, peer);

    this._emitRpc({
      type: 'AppendEntries',
      from: leader.id,
      to: peer.id,
      term: leader.currentTerm,
      entriesCount: Math.max(0, leader.log.length - startIdx),
      delivered: true,
      success: true,
    });

    return { success: true, higherTerm: false };
  }

  _syncFollowerCommit(leader, peer) {
    if (leader.commitIndex > peer.commitIndex) {
      peer.commitIndex = Math.min(leader.commitIndex, peer.log.length);
    }
    for (let i = 0; i < peer.log.length; i += 1) {
      peer.log[i].committed = i + 1 <= peer.commitIndex;
    }
    peer.lastApplied = peer.commitIndex;
  }

  _advanceLeaderCommitIndex(leader) {
    const quorum = this.getMajorityQuorum();
    let newCommitIndex = leader.commitIndex;

    for (let n = leader.log.length; n > leader.commitIndex; n -= 1) {
      if (leader.log[n - 1].term !== leader.currentTerm) continue;
      let replicatedCount = 1; // Leader itself
      for (const peer of this.nodes) {
        if (peer.id !== leader.id && (leader.matchIndex[peer.id] || 0) >= n) {
          replicatedCount += 1;
        }
      }
      if (replicatedCount >= quorum) {
        newCommitIndex = n;
        break;
      }
    }

    if (newCommitIndex > leader.commitIndex) {
      leader.commitIndex = newCommitIndex;
      for (let i = 0; i < leader.log.length; i += 1) {
        leader.log[i].committed = i + 1 <= leader.commitIndex;
      }
      leader.lastApplied = leader.commitIndex;
      return true;
    }
    return false;
  }

  _recordEvent(type, payload) {
    const entry = {
      id: this.eventLog.length + 1,
      type,
      timestampMs: this.totalTicksMs,
      ...payload,
    };
    this.eventLog.unshift(entry);
    if (this.eventLog.length > MAX_EVENT_HISTORY) {
      this.eventLog.length = MAX_EVENT_HISTORY;
    }
    if (this._onEvent) {
      this._onEvent(entry);
    }
  }

  _emitRpc(rpc) {
    const packet = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      ...rpc,
    };
    this.rpcHistory.unshift(packet);
    if (this.rpcHistory.length > MAX_EVENT_HISTORY) {
      this.rpcHistory.length = MAX_EVENT_HISTORY;
    }
    if (this._onRpc) {
      this._onRpc(packet);
    }
  }
}

// ---------------------------------------------------------------------------
// Browser UI Controller (guarded for Node.js module imports)
// ---------------------------------------------------------------------------

function initRaftVisualizer() {
  const clusterDiagram = document.getElementById('clusterDiagram');
  if (!clusterDiagram) return;

  const nodeCountSelect = document.getElementById('nodeCountSelect');
  const termCounterEl = document.getElementById('termCounter');
  const leaderBadgeEl = document.getElementById('leaderBadge');
  const quorumBadgeEl = document.getElementById('quorumBadge');
  const commitIndexEl = document.getElementById('commitIndexBadge');
  const selectedNodeSelect = document.getElementById('selectedNodeSelect');
  const killNodeBtn = document.getElementById('killNodeBtn');
  const partitionToggleBtn = document.getElementById('partitionToggleBtn');
  const healPartitionBtn = document.getElementById('healPartitionBtn');
  const triggerElectionBtn = document.getElementById('triggerElectionBtn');
  const sendHeartbeatBtn = document.getElementById('sendHeartbeatBtn');
  const splitVoteBtn = document.getElementById('splitVoteBtn');
  const autoTickToggleBtn = document.getElementById('autoTickToggleBtn');
  const resetClusterBtn = document.getElementById('resetClusterBtn');
  const logForm = document.getElementById('logReplicationForm');
  const logCommandInput = document.getElementById('logCommandInput');
  const logViewerEl = document.getElementById('logReplicationViewer');
  const eventTimelineEl = document.getElementById('eventTimeline');
  const packetLayerEl = document.getElementById('packetLayer');

  let autoTickEnabled = true;
  let tickTimer = null;

  const cluster = new DocsPortalRaftCluster(Number(nodeCountSelect?.value || 5), {
    electionTimeoutMin: 1800,
    electionTimeoutMax: 3400,
    heartbeatIntervalMs: 650,
    onRpc: (packet) => animatePacket(packet),
  });

  function getSelectedNodeId() {
    return selectedNodeSelect?.value || cluster.nodes[0]?.id;
  }

  function populateNodeSelector() {
    if (!selectedNodeSelect) return;
    const prev = selectedNodeSelect.value;
    selectedNodeSelect.innerHTML = '';
    for (const node of cluster.nodes) {
      const opt = document.createElement('option');
      opt.value = node.id;
      opt.textContent = node.id.toUpperCase();
      selectedNodeSelect.appendChild(opt);
    }
    if (cluster.nodes.some((n) => n.id === prev)) {
      selectedNodeSelect.value = prev;
    }
  }

  function computeNodePositions(count) {
    const cx = 50;
    const cy = 50;
    const radius = count === 3 ? 31 : 35;
    return Array.from({ length: count }, (_, idx) => {
      const angle = (-Math.PI / 2) + (2 * Math.PI * idx) / count;
      return {
        x: cx + radius * Math.cos(angle),
        y: cy + radius * Math.sin(angle),
      };
    });
  }

  function animatePacket(packet) {
    if (!packetLayerEl) return;
    const fromIdx = cluster.nodes.findIndex((n) => n.id === packet.from);
    const toIdx = cluster.nodes.findIndex((n) => n.id === packet.to);
    if (fromIdx === -1 || toIdx === -1) return;

    const positions = computeNodePositions(cluster.nodes.length);
    const start = positions[fromIdx];
    const end = positions[toIdx];

    const dot = document.createElement('div');
    const kindClass =
      packet.type === 'RequestVote'
        ? 'packet-vote-req'
        : packet.type === 'VoteGranted'
          ? 'packet-vote-ack'
          : 'packet-append';

    dot.className = `rpc-packet ${kindClass}${packet.delivered ? '' : ' packet-dropped'}`;
    dot.style.setProperty('--start-x', `${start.x}%`);
    dot.style.setProperty('--start-y', `${start.y}%`);
    dot.style.setProperty('--end-x', `${end.x}%`);
    dot.style.setProperty('--end-y', `${end.y}%`);
    dot.title = `${packet.type} (${packet.from} → ${packet.to}, T${packet.term})`;

    const label = document.createElement('span');
    label.className = 'rpc-packet-label';
    label.textContent =
      packet.type === 'RequestVote'
        ? 'RV'
        : packet.type === 'VoteGranted'
          ? 'OK'
          : 'AE';
    dot.appendChild(label);

    packetLayerEl.appendChild(dot);
    setTimeout(() => {
      dot.remove();
    }, 620);
  }

  function render() {
    const snapshot = cluster.getSnapshot();
    const leader = cluster.getLeader();
    const selected = cluster.getNode(getSelectedNodeId());

    if (termCounterEl) termCounterEl.textContent = String(snapshot.currentTerm);
    if (leaderBadgeEl) {
      leaderBadgeEl.textContent = leader ? leader.id.toUpperCase() : 'No Leader';
      leaderBadgeEl.dataset.hasLeader = leader ? 'true' : 'false';
    }
    if (quorumBadgeEl) {
      quorumBadgeEl.textContent = `${snapshot.quorum} / ${snapshot.nodeCount}`;
    }
    if (commitIndexEl) {
      commitIndexEl.textContent = String(leader ? leader.commitIndex : 0);
    }

    if (killNodeBtn) {
      killNodeBtn.textContent = selected.alive ? `Kill ${selected.id}` : `Revive ${selected.id}`;
      killNodeBtn.dataset.alive = String(selected.alive);
    }
    if (partitionToggleBtn) {
      const isolated = selected.partitionGroup !== 0;
      partitionToggleBtn.textContent = isolated
        ? `Reconnect ${selected.id}`
        : `Partition ${selected.id}`;
      partitionToggleBtn.setAttribute('aria-pressed', String(isolated));
    }

    renderClusterNodes(snapshot);
    renderLogViewer(snapshot);
    renderEventTimeline(snapshot);
  }

  function renderClusterNodes(snapshot) {
    const existingCards = clusterDiagram.querySelectorAll('.raft-node-card');
    const positions = computeNodePositions(snapshot.nodes.length);

    if (existingCards.length !== snapshot.nodes.length) {
      existingCards.forEach((el) => el.remove());
      snapshot.nodes.forEach((node, idx) => {
        const card = document.createElement('article');
        card.className = 'raft-node-card';
        card.dataset.nodeId = node.id;
        card.tabIndex = 0;
        card.style.left = `${positions[idx].x}%`;
        card.style.top = `${positions[idx].y}%`;
        card.addEventListener('click', () => {
          if (selectedNodeSelect) {
            selectedNodeSelect.value = node.id;
            render();
          }
        });
        card.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            if (selectedNodeSelect) {
              selectedNodeSelect.value = node.id;
              render();
            }
          }
        });
        clusterDiagram.appendChild(card);
      });
    }

    const cards = clusterDiagram.querySelectorAll('.raft-node-card');
    snapshot.nodes.forEach((node, idx) => {
      const card = cards[idx];
      if (!card) return;
      const stateSlug = node.state.toLowerCase();
      const isSelected = node.id === getSelectedNodeId();
      const progressPct = Math.min(100, Math.round((node.electionElapsedMs / node.electionTimeoutMs) * 100));

      card.className = [
        'raft-node-card',
        `state-${stateSlug}`,
        node.alive ? 'node-alive' : 'node-dead',
        node.partitionGroup !== 0 ? 'node-partitioned' : '',
        isSelected ? 'node-selected' : '',
      ]
        .filter(Boolean)
        .join(' ');

      card.innerHTML = `
        <div class="node-header">
          <span class="node-id">${node.id.toUpperCase()}</span>
          <span class="node-role-pill">${node.alive ? node.state : 'Offline'}</span>
        </div>
        <div class="node-meta">
          <span>Term <strong>${node.currentTerm}</strong></span>
          <span>Log <strong>${node.log.length}</strong></span>
          <span>Commit <strong>${node.commitIndex}</strong></span>
        </div>
        <div class="node-submeta">
          <span>Vote: ${node.votedFor ? node.votedFor.replace('node-', 'N') : '—'}</span>
          ${node.partitionGroup !== 0 ? '<span class="partition-tag">Partitioned</span>' : ''}
        </div>
        <div class="timeout-track" aria-hidden="true">
          <div class="timeout-fill" style="width: ${node.state === RAFT_STATES.LEADER || !node.alive ? 0 : progressPct}%"></div>
        </div>
      `;
    });
  }

  function renderLogViewer(snapshot) {
    if (!logViewerEl) return;
    logViewerEl.innerHTML = '';

    for (const node of snapshot.nodes) {
      const row = document.createElement('div');
      row.className = `log-node-row${node.alive ? '' : ' is-offline'}${node.partitionGroup !== 0 ? ' is-partitioned' : ''}`;

      const label = document.createElement('div');
      label.className = 'log-node-label';
      label.innerHTML = `
        <span class="log-node-name">${node.id.toUpperCase()}</span>
        <span class="log-node-state state-badge-${node.state.toLowerCase()}">${node.alive ? node.state : 'Down'}</span>
      `;
      row.appendChild(label);

      const strip = document.createElement('div');
      strip.className = 'log-entries-strip';

      if (node.log.length === 0) {
        const empty = document.createElement('span');
        empty.className = 'log-empty';
        empty.textContent = 'Empty log';
        strip.appendChild(empty);
      } else {
        for (const entry of node.log) {
          const chip = document.createElement('span');
          chip.className = `log-entry-chip ${entry.committed ? 'is-committed' : 'is-uncommitted'}`;
          chip.title = `Index ${entry.index} · Term ${entry.term} · ${entry.committed ? 'Committed' : 'Uncommitted'}`;
          chip.innerHTML = `<small>#${entry.index} T${entry.term}</small><code>${escapeHtml(entry.command)}</code>`;
          strip.appendChild(chip);
        }
      }

      row.appendChild(strip);
      logViewerEl.appendChild(row);
    }
  }

  function renderEventTimeline(snapshot) {
    if (!eventTimelineEl) return;
    eventTimelineEl.innerHTML = '';
    const items = snapshot.eventLog.slice(0, 14);
    for (const ev of items) {
      const li = document.createElement('li');
      li.className = `event-item event-${ev.type}`;
      li.innerHTML = `<span class="event-term">T${ev.term ?? 0}</span><span class="event-msg">${escapeHtml(ev.message)}</span>`;
      eventTimelineEl.appendChild(li);
    }
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // Event listeners
  nodeCountSelect?.addEventListener('change', () => {
    cluster.reset(Number(nodeCountSelect.value));
    populateNodeSelector();
    render();
  });

  selectedNodeSelect?.addEventListener('change', () => render());

  killNodeBtn?.addEventListener('click', () => {
    const targetId = getSelectedNodeId();
    const target = cluster.getNode(targetId);
    if (target.alive) {
      cluster.handleNodeFailure(targetId);
    } else {
      cluster.recoverNode(targetId);
    }
    render();
  });

  partitionToggleBtn?.addEventListener('click', () => {
    cluster.toggleNodePartition(getSelectedNodeId());
    render();
  });

  healPartitionBtn?.addEventListener('click', () => {
    cluster.healPartition();
    render();
  });

  triggerElectionBtn?.addEventListener('click', () => {
    cluster.startElection(getSelectedNodeId());
    render();
  });

  sendHeartbeatBtn?.addEventListener('click', () => {
    cluster.sendHeartbeats();
    render();
  });

  splitVoteBtn?.addEventListener('click', () => {
    const alive = cluster.nodes.filter((n) => n.alive).slice(0, 2).map((n) => n.id);
    if (alive.length >= 2) {
      cluster.runSimultaneousElections(alive);
    }
    render();
  });

  autoTickToggleBtn?.addEventListener('click', () => {
    autoTickEnabled = !autoTickEnabled;
    autoTickToggleBtn.textContent = autoTickEnabled ? 'Pause Clock' : 'Resume Clock';
    autoTickToggleBtn.setAttribute('aria-pressed', String(autoTickEnabled));
  });

  resetClusterBtn?.addEventListener('click', () => {
    cluster.reset(Number(nodeCountSelect?.value || cluster.nodeCount));
    populateNodeSelector();
    render();
  });

  logForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const command = logCommandInput?.value || '';
    const res = cluster.replicateLog(command);
    if (res.ok && logCommandInput) {
      logCommandInput.value = '';
    }
    render();
  });

  populateNodeSelector();
  // Elect an initial leader for immediate interactive exploration
  cluster.startElection('node-1');
  render();

  tickTimer = setInterval(() => {
    if (!autoTickEnabled) return;
    cluster.tick(120);
    render();
  }, 120);

  window.addEventListener('beforeunload', () => {
    if (tickTimer) clearInterval(tickTimer);
  });
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initRaftVisualizer);
  } else {
    initRaftVisualizer();
  }
}

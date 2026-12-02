/**
 * VR Metaverse Hub - Distributed Raft Consensus & Leader Election State Machine
 * Issue #4186 - NSoC '26 Level 3 Core Engine Feature
 *
 * Implements a simulated multi-node Raft consensus cluster engine modeling:
 * - Leader, Follower, and Candidate states
 * - Randomized heartbeat election timeouts
 * - RequestVote & AppendEntries RPC exchanges
 * - Split vote scenarios and term increments
 * - Network partitions and leader replacement upon failure
 * - Majority-quorum log replication and commit cycles
 */

export const NODE_STATES = Object.freeze({
  FOLLOWER: 'Follower',
  CANDIDATE: 'Candidate',
  LEADER: 'Leader'
});

export const METAVERSE_REALM_NAMES = [
  'Oasis Core (Alpha)',
  'Cyber Plaza (Beta)',
  'Neon Grid (Gamma)',
  'Vortex Arena (Delta)',
  'Quantum Nexus (Epsilon)',
  'Holodeck Prime (Zeta)',
  'Starlight Spire (Eta)'
];

export class VrMetaverseHubRaftCluster {
  /**
   * @param {Object} [options]
   * @param {number} [options.nodeCount=5] - Number of nodes in cluster (e.g. 3 or 5).
   * @param {number} [options.minElectionTimeout=150] - Minimum election timeout in ms.
   * @param {number} [options.maxElectionTimeout=300] - Maximum election timeout in ms.
   * @param {number} [options.heartbeatInterval=50] - Leader heartbeat broadcast interval in ms.
   * @param {() => number} [options.randomFn=Math.random] - Deterministic PRNG for testing.
   */
  constructor(options = {}) {
    const {
      nodeCount = 5,
      minElectionTimeout = 150,
      maxElectionTimeout = 300,
      heartbeatInterval = 50,
      randomFn = Math.random
    } = options;

    if (!Number.isInteger(nodeCount) || nodeCount < 1) {
      throw new RangeError('Cluster nodeCount must be a positive integer.');
    }
    if (minElectionTimeout <= 0 || maxElectionTimeout < minElectionTimeout) {
      throw new Error('Invalid election timeout bounds.');
    }

    this.nodeCount = nodeCount;
    this.minElectionTimeout = minElectionTimeout;
    this.maxElectionTimeout = maxElectionTimeout;
    this.heartbeatInterval = heartbeatInterval;
    this.randomFn = randomFn;

    this.partitioned = false;
    this.rpcHistory = [];
    this.packetSequence = 0;
    this.elapsedHeartbeatTimer = 0;

    this.nodes = Array.from({ length: nodeCount }, (_, idx) => ({
      id: `node-${idx + 1}`,
      realmName: METAVERSE_REALM_NAMES[idx] || `Spatial Pod ${idx + 1}`,
      state: NODE_STATES.FOLLOWER,
      alive: true,
      partitionGroup: 0,
      currentTerm: 0,
      votedFor: null,
      votesReceived: new Set(),
      log: [],
      commitIndex: 0,
      nextIndex: {},
      matchIndex: {},
      electionTimeout: this._randomElectionTimeout(),
      elapsedSinceHeartbeat: 0
    }));
  }

  /**
   * Calculates the strict majority quorum threshold for consensus.
   * @returns {number} Strict majority (e.g. 2 for 3 nodes, 3 for 5 nodes).
   */
  getQuorumSize() {
    return Math.floor(this.nodes.length / 2) + 1;
  }

  /**
   * Returns the maximum term currently observed across all cluster nodes.
   * @returns {number}
   */
  getCurrentTerm() {
    return this.nodes.reduce((max, node) => Math.max(max, node.currentTerm), 0);
  }

  /**
   * Finds a cluster node by its unique ID.
   * @param {string} nodeId
   * @returns {Object} Node record
   */
  getNode(nodeId) {
    const node = this.nodes.find((n) => n.id === nodeId);
    if (!node) {
      throw new Error(`Node not found with ID: ${nodeId}`);
    }
    return node;
  }

  /**
   * Returns the active alive Leader, or null if no valid leader exists.
   * In a split/partitioned state, resolves to the alive leader with highest term.
   * @returns {Object|null}
   */
  getLeader() {
    const leaders = this.nodes.filter((n) => n.alive && n.state === NODE_STATES.LEADER);
    if (leaders.length === 0) return null;
    leaders.sort((a, b) => b.currentTerm - a.currentTerm);
    return leaders[0];
  }

  /**
   * Returns all alive leaders (can be multiple during unhealed network partitions).
   * @returns {Array<Object>}
   */
  getLeaders() {
    return this.nodes.filter((n) => n.alive && n.state === NODE_STATES.LEADER);
  }

  _randomElectionTimeout() {
    const span = this.maxElectionTimeout - this.minElectionTimeout;
    return Math.round(this.minElectionTimeout + this.randomFn() * span);
  }

  _canCommunicate(nodeA, nodeB) {
    if (!nodeA.alive || !nodeB.alive) return false;
    if (nodeA.id === nodeB.id) return true;
    return nodeA.partitionGroup === nodeB.partitionGroup;
  }

  _recordRpc(packet) {
    const entry = {
      seq: ++this.packetSequence,
      timestamp: new Date().toISOString(),
      ...packet
    };
    this.rpcHistory.push(entry);
    if (this.rpcHistory.length > 250) {
      this.rpcHistory.shift();
    }
    return entry;
  }

  _stepDownToFollower(node, newTerm) {
    if (newTerm > node.currentTerm) {
      node.currentTerm = newTerm;
      node.votedFor = null;
    }
    node.state = NODE_STATES.FOLLOWER;
    node.votesReceived.clear();
  }

  _isLogUpToDate(candidate, voter) {
    const candidateLastTerm = candidate.log.length > 0 ? candidate.log[candidate.log.length - 1].term : 0;
    const candidateLastIndex = candidate.log.length;
    const voterLastTerm = voter.log.length > 0 ? voter.log[voter.log.length - 1].term : 0;
    const voterLastIndex = voter.log.length;

    if (candidateLastTerm !== voterLastTerm) {
      return candidateLastTerm > voterLastTerm;
    }
    return candidateLastIndex >= voterLastIndex;
  }

  _becomeLeader(candidate) {
    candidate.state = NODE_STATES.LEADER;
    candidate.elapsedSinceHeartbeat = 0;
    const nextIdx = candidate.log.length + 1;
    for (const peer of this.nodes) {
      if (peer.id !== candidate.id) {
        candidate.nextIndex[peer.id] = nextIdx;
        candidate.matchIndex[peer.id] = 0;
      }
    }
  }

  _handleRequestVote(candidate, voter) {
    if (candidate.currentTerm < voter.currentTerm) {
      return { voteGranted: false, reason: 'TERM_TOO_LOW', term: voter.currentTerm };
    }

    if (candidate.currentTerm > voter.currentTerm) {
      this._stepDownToFollower(voter, candidate.currentTerm);
    }

    const canVote = voter.votedFor === null || voter.votedFor === candidate.id;
    const logOk = this._isLogUpToDate(candidate, voter);

    if (canVote && logOk) {
      voter.votedFor = candidate.id;
      voter.elapsedSinceHeartbeat = 0;
      return { voteGranted: true, term: voter.currentTerm };
    }

    const reason = !canVote ? 'ALREADY_VOTED' : 'LOG_NOT_CURRENT';
    return { voteGranted: false, reason, term: voter.currentTerm };
  }

  _sendHeartbeatsFromLeader(leader) {
    const packets = [];
    const quorum = this.getQuorumSize();

    for (const peer of this.nodes) {
      if (peer.id === leader.id) continue;
      if (!this._canCommunicate(leader, peer)) {
        packets.push(
          this._recordRpc({
            type: 'AppendEntries',
            from: leader.id,
            to: peer.id,
            term: leader.currentTerm,
            entriesCount: 0,
            delivered: false,
            success: false,
            detail: 'Dropped (offline or partitioned)'
          })
        );
        continue;
      }

      const aeResult = this._replicateToPeer(leader, peer);
      packets.push(
        this._recordRpc({
          type: 'AppendEntries',
          from: leader.id,
          to: peer.id,
          term: leader.currentTerm,
          delivered: true,
          success: aeResult.success,
          entriesCount: aeResult.entriesSent,
          detail: aeResult.success
            ? aeResult.entriesSent > 0
              ? `Replicated ${aeResult.entriesSent} entry(s)`
              : 'Heartbeat ACK'
            : `Rejected (term ${aeResult.term})`
        })
      );

      if (aeResult.term > leader.currentTerm) {
        this._stepDownToFollower(leader, aeResult.term);
        return { success: false, steppedDown: true, packets };
      }
    }

    // Advance leader commitIndex for current-term entries replicated on a majority
    for (let idx = leader.commitIndex + 1; idx <= leader.log.length; idx++) {
      const entry = leader.log[idx - 1];
      if (!entry || entry.term !== leader.currentTerm) continue;

      let ackCount = 1; // leader itself
      for (const peer of this.nodes) {
        if (peer.id !== leader.id && (leader.matchIndex[peer.id] || 0) >= idx) {
          ackCount += 1;
        }
      }

      if (ackCount >= quorum) {
        leader.commitIndex = idx;
        entry.committed = true;
      }
    }

    // Propagate updated commitIndex to reachable peers
    for (const peer of this.nodes) {
      if (peer.id === leader.id || !this._canCommunicate(leader, peer)) continue;
      const newPeerCommit = Math.min(leader.commitIndex, peer.log.length);
      if (newPeerCommit > peer.commitIndex) {
        peer.commitIndex = newPeerCommit;
        for (let i = 0; i < peer.commitIndex; i++) {
          peer.log[i].committed = true;
        }
      }
    }

    return {
      success: true,
      steppedDown: false,
      leaderId: leader.id,
      term: leader.currentTerm,
      packets
    };
  }

  _replicateToPeer(leader, peer) {
    if (peer.currentTerm > leader.currentTerm) {
      return { term: peer.currentTerm, success: false, entriesSent: 0 };
    }

    if (peer.currentTerm < leader.currentTerm || peer.state !== NODE_STATES.FOLLOWER) {
      this._stepDownToFollower(peer, leader.currentTerm);
    }

    peer.elapsedSinceHeartbeat = 0;
    peer.electionTimeout = this._randomElectionTimeout();

    let nextIdx = leader.nextIndex[peer.id] ?? leader.log.length + 1;
    let prevLogIndex = nextIdx - 1;

    // Backtrack nextIndex if follower log conflicts with leader log
    while (prevLogIndex > 0) {
      const peerPrevTerm = peer.log[prevLogIndex - 1]?.term ?? 0;
      const leaderPrevTerm = leader.log[prevLogIndex - 1]?.term ?? 0;
      if (peer.log.length >= prevLogIndex && peerPrevTerm === leaderPrevTerm) {
        break;
      }
      nextIdx -= 1;
      prevLogIndex = nextIdx - 1;
    }

    // Truncate conflicting uncommitted entries on peer
    if (peer.log.length > prevLogIndex) {
      peer.log = peer.log.slice(0, prevLogIndex);
    }

    const entriesToSend = leader.log.slice(prevLogIndex).map((e) => ({ ...e, committed: false }));
    for (const entry of entriesToSend) {
      peer.log.push(entry);
    }

    leader.matchIndex[peer.id] = peer.log.length;
    leader.nextIndex[peer.id] = peer.log.length + 1;

    const peerCommit = Math.min(leader.commitIndex, peer.log.length);
    if (peerCommit > peer.commitIndex) {
      peer.commitIndex = peerCommit;
      for (let i = 0; i < peer.commitIndex; i++) {
        peer.log[i].committed = true;
      }
    }

    return {
      term: peer.currentTerm,
      success: true,
      entriesSent: entriesToSend.length
    };
  }

  /**
   * Starts an election for the specified node.
   * Increments the term, switches state to Candidate, requests votes from peers,
   * and transitions to Leader if majority quorum is achieved.
   * @param {string} nodeId
   * @returns {Object} Election outcome
   */
  startElection(nodeId) {
    const candidate = this.getNode(nodeId);
    const quorum = this.getQuorumSize();

    if (!candidate.alive) {
      return {
        elected: false,
        reason: 'NODE_OFFLINE',
        nodeId,
        term: candidate.currentTerm,
        votes: 0,
        quorum,
        packets: []
      };
    }

    candidate.currentTerm += 1;
    candidate.state = NODE_STATES.CANDIDATE;
    candidate.votedFor = candidate.id;
    candidate.votesReceived = new Set([candidate.id]);
    candidate.elapsedSinceHeartbeat = 0;
    candidate.electionTimeout = this._randomElectionTimeout();

    const packets = [];

    for (const peer of this.nodes) {
      if (peer.id === candidate.id) continue;

      if (!this._canCommunicate(candidate, peer)) {
        packets.push(
          this._recordRpc({
            type: 'RequestVote',
            from: candidate.id,
            to: peer.id,
            term: candidate.currentTerm,
            delivered: false,
            granted: false,
            detail: 'Vote request dropped (offline or partitioned)'
          })
        );
        continue;
      }

      const voteResult = this._handleRequestVote(candidate, peer);
      packets.push(
        this._recordRpc({
          type: 'RequestVote',
          from: candidate.id,
          to: peer.id,
          term: candidate.currentTerm,
          delivered: true,
          granted: voteResult.voteGranted,
          detail: voteResult.voteGranted ? 'Vote Granted' : voteResult.reason
        })
      );

      if (voteResult.term > candidate.currentTerm) {
        this._stepDownToFollower(candidate, voteResult.term);
        return {
          elected: false,
          splitVote: false,
          steppedDown: true,
          nodeId: candidate.id,
          term: candidate.currentTerm,
          votes: candidate.votesReceived.size,
          quorum,
          packets
        };
      }

      if (voteResult.voteGranted) {
        candidate.votesReceived.add(peer.id);
      }
    }

    const elected = candidate.state === NODE_STATES.CANDIDATE && candidate.votesReceived.size >= quorum;
    if (elected) {
      this._becomeLeader(candidate);
      const hb = this._sendHeartbeatsFromLeader(candidate);
      packets.push(...hb.packets);
    }

    return {
      elected,
      splitVote: !elected && candidate.votesReceived.size < quorum,
      nodeId: candidate.id,
      leaderId: elected ? candidate.id : null,
      term: candidate.currentTerm,
      votes: candidate.votesReceived.size,
      quorum,
      packets
    };
  }

  /**
   * Broadcasts heartbeats from the active cluster leader(s).
   * Resets follower election timeouts and synchronizes log replication commits.
   * @returns {Object} Heartbeat broadcast result
   */
  sendHeartbeats() {
    const leaders = this.getLeaders();
    if (leaders.length === 0) {
      return {
        success: false,
        reason: 'NO_LEADER',
        packets: [],
        deliveredCount: 0
      };
    }

    const allPackets = [];
    let overallSuccess = true;

    for (const leader of leaders) {
      if (!leader.alive || leader.state !== NODE_STATES.LEADER) continue;
      const hb = this._sendHeartbeatsFromLeader(leader);
      allPackets.push(...hb.packets);
      if (!hb.success) overallSuccess = false;
    }

    return {
      success: overallSuccess,
      packets: allPackets,
      leaderId: leaders[0]?.id || null,
      term: leaders[0]?.currentTerm || 0,
      deliveredCount: allPackets.filter((p) => p.delivered).length
    };
  }

  /**
   * Replicates a state machine command across cluster nodes.
   * Appends to leader log and commits if acknowledged by majority quorum.
   * @param {string} command - State machine instruction or metaverse action
   * @returns {Object} Replication result
   */
  replicateLog(command) {
    const trimmed = typeof command === 'string' ? command.trim() : String(command ?? '');
    if (!trimmed) {
      return {
        success: false,
        committed: false,
        reason: 'EMPTY_COMMAND',
        packets: []
      };
    }

    const leader = this.getLeader();
    if (!leader) {
      return {
        success: false,
        committed: false,
        reason: 'NO_LEADER',
        packets: []
      };
    }

    const entry = {
      index: leader.log.length + 1,
      term: leader.currentTerm,
      command: trimmed,
      committed: false,
      timestamp: Date.now()
    };
    leader.log.push(entry);

    const hbResult = this._sendHeartbeatsFromLeader(leader);
    const committed = leader.commitIndex >= entry.index;

    let replicatedCount = 1;
    for (const peer of this.nodes) {
      if (peer.id !== leader.id && (leader.matchIndex[peer.id] || 0) >= entry.index) {
        replicatedCount += 1;
      }
    }

    return {
      success: true,
      committed,
      leaderId: leader.id,
      term: leader.currentTerm,
      entry: { ...entry, committed },
      commitIndex: leader.commitIndex,
      replicatedCount,
      quorum: this.getQuorumSize(),
      packets: hbResult.packets
    };
  }

  /**
   * Simulates a node crash or failure.
   * If the failed node is the leader, clears leader status.
   * @param {string} nodeId
   * @returns {Object} Node status
   */
  handleNodeFailure(nodeId) {
    const node = this.getNode(nodeId);
    const wasLeader = node.state === NODE_STATES.LEADER;

    node.alive = false;
    node.state = NODE_STATES.FOLLOWER;
    node.votesReceived.clear();

    this._recordRpc({
      type: 'NodeFailure',
      from: nodeId,
      to: 'cluster',
      term: node.currentTerm,
      delivered: true,
      detail: `Node ${nodeId} dropped offline${wasLeader ? ' (Was Leader)' : ''}`
    });

    return {
      nodeId,
      alive: false,
      wasLeader
    };
  }

  /**
   * Recovers an offline node, restoring communication and follower state.
   * @param {string} nodeId
   * @returns {Object}
   */
  recoverNode(nodeId) {
    const node = this.getNode(nodeId);
    node.alive = true;
    node.state = NODE_STATES.FOLLOWER;
    node.votedFor = null;
    node.votesReceived.clear();
    node.elapsedSinceHeartbeat = 0;
    node.electionTimeout = this._randomElectionTimeout();

    this._recordRpc({
      type: 'NodeRecovery',
      from: nodeId,
      to: 'cluster',
      term: node.currentTerm,
      delivered: true,
      detail: `Node ${nodeId} recovered and rejoined mesh as Follower`
    });

    return {
      nodeId,
      alive: true
    };
  }

  /**
   * Configures a network partition between majority and minority groups.
   * @param {boolean} enabled
   * @param {Array<string>} [minorityNodeIds=['node-1', 'node-2']]
   */
  setPartition(enabled, minorityNodeIds = ['node-1', 'node-2']) {
    this.partitioned = Boolean(enabled);
    const minoritySet = new Set(minorityNodeIds);

    for (const node of this.nodes) {
      if (!this.partitioned) {
        node.partitionGroup = 0;
      } else {
        node.partitionGroup = minoritySet.has(node.id) ? 1 : 0;
      }
    }

    this._recordRpc({
      type: 'NetworkPartition',
      from: 'network',
      to: 'mesh',
      term: this.getCurrentTerm(),
      delivered: true,
      detail: this.partitioned
        ? `Network partitioned: Minority [${minorityNodeIds.join(', ')}] isolated`
        : 'Network partition healed into unified mesh'
    });
  }

  /**
   * Toggles the network partition on or off.
   * @param {Array<string>} [minorityNodeIds]
   * @returns {boolean} New partitioned state
   */
  togglePartition(minorityNodeIds) {
    this.setPartition(!this.partitioned, minorityNodeIds);
    return this.partitioned;
  }

  /**
   * Simulates simultaneous election timeouts across multiple candidate nodes,
   * splitting votes so no candidate achieves a majority quorum.
   * @param {Array<string>} candidateIds
   * @returns {Object} Split vote result
   */
  triggerSimultaneousElections(candidateIds) {
    const term = this.getCurrentTerm() + 1;
    const candidates = candidateIds.map((id) => this.getNode(id)).filter((n) => n.alive);
    const quorum = this.getQuorumSize();
    const packets = [];

    // All candidates increment to the new term and vote for themselves
    for (const c of candidates) {
      c.currentTerm = term;
      c.state = NODE_STATES.CANDIDATE;
      c.votedFor = c.id;
      c.votesReceived = new Set([c.id]);
      c.elapsedSinceHeartbeat = 0;
      c.electionTimeout = this._randomElectionTimeout();
    }

    // Peers distribute votes or abstain because term is identical and each candidate already voted for self
    const nonCandidates = this.nodes.filter((n) => n.alive && !candidates.some((c) => c.id === n.id));
    for (let i = 0; i < nonCandidates.length; i++) {
      const voter = nonCandidates[i];
      voter.currentTerm = term;
      const targetCandidate = candidates[i % candidates.length];
      voter.votedFor = targetCandidate.id;
      targetCandidate.votesReceived.add(voter.id);

      packets.push(
        this._recordRpc({
          type: 'RequestVote',
          from: targetCandidate.id,
          to: voter.id,
          term,
          delivered: true,
          granted: true,
          detail: 'Split Vote Distributed'
        })
      );
    }

    // Verify none has quorum
    const anyElected = candidates.some((c) => c.votesReceived.size >= quorum);

    return {
      elected: anyElected,
      splitVote: !anyElected,
      leaderId: null,
      term,
      quorum,
      candidates: candidates.map((c) => ({ id: c.id, votes: c.votesReceived.size })),
      packets
    };
  }

  /**
   * Advances simulated time by deltaMs.
   * Checks heartbeat intervals for leaders and election timeouts for followers/candidates.
   * @param {number} deltaMs
   * @returns {Object}
   */
  tick(deltaMs = 50) {
    const packets = [];
    const electionsTriggered = [];
    let heartbeatSent = false;

    // Leader heartbeat timer
    const leader = this.getLeader();
    if (leader) {
      this.elapsedHeartbeatTimer += deltaMs;
      if (this.elapsedHeartbeatTimer >= this.heartbeatInterval) {
        this.elapsedHeartbeatTimer = 0;
        const hb = this.sendHeartbeats();
        packets.push(...hb.packets);
        heartbeatSent = true;
      }
    }

    // Followers & Candidates election timeout check
    for (const node of this.nodes) {
      if (!node.alive) continue;
      if (node.state === NODE_STATES.LEADER) continue;

      node.elapsedSinceHeartbeat += deltaMs;
      if (node.elapsedSinceHeartbeat >= node.electionTimeout) {
        node.elapsedSinceHeartbeat = 0;
        node.electionTimeout = this._randomElectionTimeout();
        electionsTriggered.push(node.id);
        const election = this.startElection(node.id);
        packets.push(...election.packets);
      }
    }

    return {
      deltaMs,
      electionsTriggered,
      heartbeatSent,
      packets
    };
  }

  /**
   * Returns a snapshot of cluster state suitable for UI rendering or telemetry.
   * @returns {Object}
   */
  getStateSnapshot() {
    const leader = this.getLeader();
    return {
      nodeCount: this.nodes.length,
      quorumSize: this.getQuorumSize(),
      currentTerm: this.getCurrentTerm(),
      leaderId: leader ? leader.id : null,
      partitioned: this.partitioned,
      nodes: this.nodes.map((n) => ({
        id: n.id,
        realmName: n.realmName,
        state: n.state,
        alive: n.alive,
        partitionGroup: n.partitionGroup,
        currentTerm: n.currentTerm,
        votedFor: n.votedFor,
        commitIndex: n.commitIndex,
        logLength: n.log.length,
        log: [...n.log],
        elapsedSinceHeartbeat: n.elapsedSinceHeartbeat,
        electionTimeout: n.electionTimeout
      })),
      recentRpc: [...this.rpcHistory].slice(-30)
    };
  }
}

// ---------------------------------------------------------------------------
// Browser UI Interactive Driver
// ---------------------------------------------------------------------------
if (typeof document !== 'undefined') {
  const initUi = () => {
    let cluster = new VrMetaverseHubRaftCluster({ nodeCount: 5 });
    let autoTimer = null;

    // Element references
    const clusterGridEl = document.getElementById('cluster-nodes');
    const termCounterEl = document.getElementById('term-counter');
    const leaderBadgeEl = document.getElementById('leader-badge');
    const quorumBadgeEl = document.getElementById('quorum-badge');
    const partitionStatusEl = document.getElementById('partition-status');
    const packetLayerEl = document.getElementById('packet-layer');
    const logViewerEl = document.getElementById('log-replication-viewer');
    const rpcLogEl = document.getElementById('rpc-event-log');

    const toggleSimBtn = document.getElementById('toggle-sim-btn');
    const stepTickBtn = document.getElementById('step-tick-btn');
    const sendHeartbeatBtn = document.getElementById('send-heartbeat-btn');
    const splitVoteBtn = document.getElementById('split-vote-btn');
    const partitionToggleBtn = document.getElementById('partition-toggle-btn');
    const commandInput = document.getElementById('command-input');
    const replicateCmdBtn = document.getElementById('replicate-cmd-btn');
    const clusterSizeSelect = document.getElementById('cluster-size-select');
    const resetClusterBtn = document.getElementById('reset-cluster-btn');

    function animatePackets(packets = []) {
      if (!packetLayerEl) return;
      const deliverable = packets.filter((p) => p.delivered && p.from && p.to && p.from !== p.to && p.to !== 'cluster' && p.to !== 'mesh');
      if (deliverable.length === 0) return;

      deliverable.slice(0, 6).forEach((pkt, index) => {
        setTimeout(() => {
          const fromCard = document.querySelector(`.node-card[data-node-id="${pkt.from}"]`);
          const toCard = document.querySelector(`.node-card[data-node-id="${pkt.to}"]`);
          if (!fromCard || !toCard) return;

          const fromRect = fromCard.getBoundingClientRect();
          const toRect = toCard.getBoundingClientRect();
          const layerRect = packetLayerEl.getBoundingClientRect();

          const startX = fromRect.left + fromRect.width / 2 - layerRect.left;
          const startY = fromRect.top + fromRect.height / 2 - layerRect.top;
          const endX = toRect.left + toRect.width / 2 - layerRect.left;
          const endY = toRect.top + toRect.height / 2 - layerRect.top;

          const packetEl = document.createElement('div');
          const isVote = pkt.type === 'RequestVote';
          packetEl.className = `packet-dot ${isVote ? 'packet-vote' : 'packet-hb'}`;
          packetEl.style.left = `${startX}px`;
          packetEl.style.top = `${startY}px`;

          packetLayerEl.appendChild(packetEl);

          // Force reflow and transition
          requestAnimationFrame(() => {
            packetEl.style.transform = `translate(${endX - startX}px, ${endY - startY}px)`;
            packetEl.style.opacity = '1';
          });

          setTimeout(() => {
            if (packetEl.parentNode) packetEl.parentNode.removeChild(packetEl);
          }, 700);
        }, index * 40);
      });
    }

    function renderRpcLog() {
      if (!rpcLogEl) return;
      rpcLogEl.replaceChildren();

      const history = cluster.rpcHistory.slice(-25).reverse();
      if (history.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'empty-stream';
        empty.textContent = 'No RPC transmissions yet.';
        rpcLogEl.appendChild(empty);
        return;
      }

      for (const item of history) {
        const row = document.createElement('div');
        const isVote = item.type === 'RequestVote';
        const isAppend = item.type === 'AppendEntries';
        row.className = `rpc-row ${isVote ? 'rpc-vote' : isAppend ? 'rpc-append' : 'rpc-system'}`;

        const head = document.createElement('div');
        head.className = 'rpc-head';
        head.innerHTML = `
          <span class="rpc-badge ${item.type.toLowerCase()}">${item.type}</span>
          <span class="rpc-route">${item.from} &rarr; ${item.to}</span>
          <span class="rpc-term">Term ${item.term ?? '—'}</span>
        `;

        const detail = document.createElement('div');
        detail.className = 'rpc-detail';
        detail.textContent = `${item.delivered ? '✓' : '✗'} ${item.detail || ''}`;

        row.append(head, detail);
        rpcLogEl.appendChild(row);
      }
    }

    function renderLogViewer(snapshot) {
      if (!logViewerEl) return;
      logViewerEl.replaceChildren();

      for (const node of snapshot.nodes) {
        const row = document.createElement('div');
        row.className = `log-row ${node.alive ? '' : 'dead'}`;

        const header = document.createElement('div');
        header.className = 'log-node-meta';
        header.innerHTML = `
          <span class="log-node-id">${node.id.toUpperCase()}</span>
          <span class="log-commit-badge">Commit: ${node.commitIndex}</span>
        `;
        row.appendChild(header);

        const strips = document.createElement('div');
        strips.className = 'log-entries-strip';

        if (node.log.length === 0) {
          const empty = document.createElement('span');
          empty.className = 'log-empty';
          empty.textContent = 'Empty log';
          strips.appendChild(empty);
        } else {
          for (const entry of node.log) {
            const cell = document.createElement('span');
            cell.className = `log-cell ${entry.committed ? 'committed' : 'uncommitted'}`;
            cell.textContent = `#${entry.index} [T${entry.term}] ${entry.command}`;
            strips.appendChild(cell);
          }
        }

        row.appendChild(strips);
        logViewerEl.appendChild(row);
      }
    }

    function render() {
      const snapshot = cluster.getStateSnapshot();

      if (termCounterEl) termCounterEl.textContent = String(snapshot.currentTerm);
      if (leaderBadgeEl) leaderBadgeEl.textContent = snapshot.leaderId ? snapshot.leaderId.toUpperCase() : 'NONE';
      if (quorumBadgeEl) quorumBadgeEl.textContent = `${snapshot.quorumSize} / ${snapshot.nodeCount}`;
      if (partitionStatusEl) {
        partitionStatusEl.textContent = snapshot.partitioned ? 'PARTITIONED' : 'HEALTHY MESH';
        partitionStatusEl.className = `stat-value ${snapshot.partitioned ? 'status-danger' : 'status-ok'}`;
      }
      if (partitionToggleBtn) {
        partitionToggleBtn.textContent = snapshot.partitioned ? 'Heal Network Partition' : 'Partition Network';
        partitionToggleBtn.classList.toggle('active-partition', snapshot.partitioned);
      }

      if (clusterGridEl) {
        clusterGridEl.dataset.count = String(snapshot.nodeCount);
        clusterGridEl.replaceChildren();

        for (const node of snapshot.nodes) {
          const stateClass = node.state.toLowerCase();
          const card = document.createElement('article');
          card.className = `node-card ${stateClass}${node.alive ? '' : ' dead'}${
            snapshot.partitioned && node.partitionGroup === 1 ? ' partitioned-minority' : ''
          }`;
          card.dataset.nodeId = node.id;

          const top = document.createElement('div');
          top.className = 'node-card-header';

          const titleGroup = document.createElement('div');
          titleGroup.className = 'node-title-group';
          const title = document.createElement('span');
          title.className = 'node-id';
          title.textContent = node.id.toUpperCase();
          const realm = document.createElement('span');
          realm.className = 'node-realm';
          realm.textContent = node.realmName;
          titleGroup.append(title, realm);

          const role = document.createElement('span');
          role.className = `role-pill ${stateClass}`;
          role.textContent = node.alive ? node.state.toUpperCase() : 'OFFLINE';
          top.append(titleGroup, role);

          const meta = document.createElement('div');
          meta.className = 'node-meta';
          const metaLines = [
            `Term: ${node.currentTerm}`,
            `Voted For: ${node.votedFor ? node.votedFor.toUpperCase() : '—'}`,
            `Commit Idx: ${node.commitIndex}`,
            `Mesh Status: ${snapshot.partitioned ? (node.partitionGroup === 1 ? 'Minority' : 'Majority') : 'Unified'}`
          ];
          for (const line of metaLines) {
            const span = document.createElement('span');
            span.textContent = line;
            meta.appendChild(span);
          }

          const progressWrap = document.createElement('div');
          progressWrap.className = 'timeout-bar-wrap';
          const progressFill = document.createElement('div');
          progressFill.className = 'timeout-bar-fill';
          const pct =
            node.state === NODE_STATES.LEADER || !node.alive
              ? 0
              : Math.min(100, Math.round((node.elapsedSinceHeartbeat / node.electionTimeout) * 100));
          progressFill.style.width = `${pct}%`;
          progressWrap.appendChild(progressFill);

          const actions = document.createElement('div');
          actions.className = 'node-actions';

          const electBtn = document.createElement('button');
          electBtn.className = 'mini-btn elect-btn';
          electBtn.textContent = 'Start Election';
          electBtn.disabled = !node.alive;
          electBtn.addEventListener('click', () => {
            const res = cluster.startElection(node.id);
            render();
            animatePackets(res.packets);
          });

          const killBtn = document.createElement('button');
          killBtn.className = `mini-btn ${node.alive ? 'danger-btn' : 'success-btn'}`;
          killBtn.textContent = node.alive ? 'Kill Node' : 'Revive Node';
          killBtn.addEventListener('click', () => {
            if (node.alive) {
              cluster.handleNodeFailure(node.id);
            } else {
              cluster.recoverNode(node.id);
            }
            render();
          });

          actions.append(electBtn, killBtn);
          card.append(top, meta, progressWrap, actions);
          clusterGridEl.appendChild(card);
        }
      }

      renderLogViewer(snapshot);
      renderRpcLog();
    }

    function stopSimulation() {
      if (autoTimer) {
        clearInterval(autoTimer);
        autoTimer = null;
      }
      if (toggleSimBtn) toggleSimBtn.textContent = 'Start Auto Simulation';
    }

    // Attach listeners
    if (toggleSimBtn) {
      toggleSimBtn.addEventListener('click', () => {
        if (autoTimer) {
          stopSimulation();
          return;
        }
        toggleSimBtn.textContent = 'Pause Simulation';
        autoTimer = setInterval(() => {
          const res = cluster.tick(25);
          render();
          if (res.packets.length > 0) animatePackets(res.packets);
        }, 200);
      });
    }

    if (stepTickBtn) {
      stepTickBtn.addEventListener('click', () => {
        const res = cluster.tick(60);
        render();
        animatePackets(res.packets);
      });
    }

    if (sendHeartbeatBtn) {
      sendHeartbeatBtn.addEventListener('click', () => {
        const res = cluster.sendHeartbeats();
        render();
        animatePackets(res.packets);
      });
    }

    if (splitVoteBtn) {
      splitVoteBtn.addEventListener('click', () => {
        const ids = cluster.nodes.slice(0, Math.min(3, cluster.nodes.length)).map((n) => n.id);
        const res = cluster.triggerSimultaneousElections(ids);
        render();
        animatePackets(res.packets);
      });
    }

    if (partitionToggleBtn) {
      partitionToggleBtn.addEventListener('click', () => {
        cluster.togglePartition();
        render();
      });
    }

    if (replicateCmdBtn && commandInput) {
      const submitCommand = () => {
        const cmd = commandInput.value.trim() || `SPATIAL_SYNC realm=CyberPlaza seq=${Math.floor(Math.random() * 9999)}`;
        const res = cluster.replicateLog(cmd);
        if (res.success) {
          commandInput.value = '';
        }
        render();
        animatePackets(res.packets);
      };
      replicateCmdBtn.addEventListener('click', submitCommand);
      commandInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') submitCommand();
      });
    }

    if (clusterSizeSelect) {
      clusterSizeSelect.addEventListener('change', () => {
        stopSimulation();
        const count = Number(clusterSizeSelect.value) || 5;
        cluster = new VrMetaverseHubRaftCluster({ nodeCount: count });
        render();
      });
    }

    if (resetClusterBtn) {
      resetClusterBtn.addEventListener('click', () => {
        stopSimulation();
        const count = clusterSizeSelect ? Number(clusterSizeSelect.value) || 5 : 5;
        cluster = new VrMetaverseHubRaftCluster({ nodeCount: count });
        render();
      });
    }

    // Initial render
    render();
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initUi);
  } else {
    initUi();
  }
}

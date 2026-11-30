/**
 * Renewable Microgrid - Distributed Raft Consensus & Leader Election State Machine
 *
 * Simulates a fault-tolerant multi-node microgrid control cluster (Solar, Wind, BESS, Hydro, Biomass)
 * executing Raft consensus: Leader/Follower/Candidate roles, randomized heartbeat/election timeouts,
 * RequestVote RPC exchanges, AppendEntries log replication, majority quorum, network partitions,
 * and automated leader failover.
 */

export const NodeRole = {
  LEADER: 'leader',
  FOLLOWER: 'follower',
  CANDIDATE: 'candidate'
};

export const NodeStatus = {
  ONLINE: 'online',
  FAILED: 'failed'
};

export const RPC_TYPES = {
  REQUEST_VOTE: 'REQUEST_VOTE',
  REQUEST_VOTE_REPLY: 'REQUEST_VOTE_REPLY',
  APPEND_ENTRIES: 'APPEND_ENTRIES',
  APPEND_ENTRIES_REPLY: 'APPEND_ENTRIES_REPLY'
};

export class RenewableMicrogridRaftCluster {
  /**
   * @param {Object} [options]
   * @param {number} [options.nodeCount=5] - Number of nodes in cluster (e.g. 3 or 5)
   * @param {Array<Object>} [options.customNodes] - Explicit node configurations
   * @param {number} [options.minElectionTimeout=150] - Minimum election timeout (ms)
   * @param {number} [options.maxElectionTimeout=300] - Maximum election timeout (ms)
   * @param {number} [options.heartbeatInterval=60] - Leader heartbeat broadcast interval (ms)
   */
  constructor(options = {}) {
    this.minElectionTimeout = options.minElectionTimeout || 150;
    this.maxElectionTimeout = options.maxElectionTimeout || 300;
    this.heartbeatInterval = options.heartbeatInterval || 60;
    this.messageLatency = options.messageLatency || 0; // Simulated latency ms (0 for sync testing)

    // Event listeners
    this.listeners = {
      stateChange: [],
      rpc: [],
      commit: [],
      election: [],
      heartbeat: [],
      log: []
    };

    // Network partitions: Array of Sets of nodeIds. If empty, all nodes communicate.
    this.partitions = [];

    // Global state machine / applied state of microgrid
    this.stateMachine = [];

    // Node definitions
    const defaultMicrogridAssets = [
      { id: 'node-1', name: 'Substation Alpha (Solar PV Array)', powerType: 'Solar PV 60MW' },
      { id: 'node-2', name: 'Relay Beta (Wind Turbine Cluster)', powerType: 'Wind Turbines 45MW' },
      { id: 'node-3', name: 'Central BESS Hub (LiFePO4 Storage)', powerType: 'Battery Storage 50MWh' },
      { id: 'node-4', name: 'Hydro Dispatch Station Delta', powerType: 'Hydro Electric 30MW' },
      { id: 'node-5', name: 'Biomass Cogeneration Relay Epsilon', powerType: 'Biomass Cogen 15MW' }
    ];

    const count = options.nodeCount || 5;
    const assets = options.customNodes || defaultMicrogridAssets.slice(0, count);

    this.nodes = new Map();

    for (let i = 0; i < count; i++) {
      const asset = assets[i] || {
        id: `node-${i + 1}`,
        name: `Grid Node #${i + 1}`,
        powerType: 'Distributed Generation'
      };

      const node = {
        id: asset.id,
        name: asset.name,
        powerType: asset.powerType,
        status: NodeStatus.ONLINE,
        role: NodeRole.FOLLOWER,
        currentTerm: 0,
        votedFor: null,
        votesReceived: new Set(),
        leaderId: null,

        // Raft Log: 1-indexed conceptually. Each entry: { index: number, term: number, command: any }
        log: [],
        commitIndex: 0,
        lastApplied: 0,

        // Leader volatile state
        nextIndex: {},
        matchIndex: {},

        // Timer tracking
        electionTimeout: this._randomElectionTimeout(),
        timeSinceLastHeartbeat: 0,
        heartbeatTimer: 0
      };

      this.nodes.set(node.id, node);
    }
  }

  // --- Event Handling ---

  on(event, callback) {
    if (this.listeners[event]) {
      this.listeners[event].push(callback);
    }
    return () => this.off(event, callback);
  }

  off(event, callback) {
    if (this.listeners[event]) {
      this.listeners[event] = this.listeners[event].filter(cb => cb !== callback);
    }
  }

  _emit(event, data) {
    if (this.listeners[event]) {
      for (const cb of this.listeners[event]) {
        try {
          cb(data);
        } catch (err) {
          console.error(`Error in Raft event listener [${event}]:`, err);
        }
      }
    }
  }

  // --- Helper Methods ---

  _randomElectionTimeout() {
    return Math.floor(
      this.minElectionTimeout + Math.random() * (this.maxElectionTimeout - this.minElectionTimeout)
    );
  }

  getMajorityQuorum(subsetCount = null) {
    const total = subsetCount !== null ? subsetCount : this.nodes.size;
    return Math.floor(total / 2) + 1;
  }

  getAliveNodes() {
    return Array.from(this.nodes.values()).filter(n => n.status === NodeStatus.ONLINE);
  }

  getNode(nodeId) {
    return this.nodes.get(nodeId);
  }

  getNodes() {
    return Array.from(this.nodes.values());
  }

  getLeader() {
    let activeLeader = null;
    for (const node of this.nodes.values()) {
      if (node.status === NodeStatus.ONLINE && node.role === NodeRole.LEADER) {
        if (!activeLeader || node.currentTerm > activeLeader.currentTerm) {
          activeLeader = node;
        }
      }
    }
    return activeLeader;
  }

  canCommunicate(fromId, toId) {
    const fromNode = this.nodes.get(fromId);
    const toNode = this.nodes.get(toId);

    if (!fromNode || !toNode) return false;
    if (fromNode.status !== NodeStatus.ONLINE || toNode.status !== NodeStatus.ONLINE) {
      return false;
    }

    if (this.partitions.length === 0) {
      return true;
    }

    // Check if both nodes belong to the same partition
    for (const part of this.partitions) {
      if (part.has(fromId) && part.has(toId)) {
        return true;
      }
    }

    return false;
  }

  setPartition(partitions) {
    // Array of arrays/Sets of node IDs, e.g. [['node-1', 'node-2'], ['node-3', 'node-4', 'node-5']]
    if (!partitions || partitions.length === 0) {
      this.partitions = [];
    } else {
      this.partitions = partitions.map(p => new Set(p));
    }
    this._emit('stateChange', { type: 'PARTITION_UPDATED', partitions: this.partitions });
  }

  clearPartitions() {
    this.partitions = [];
    this._emit('stateChange', { type: 'PARTITION_CLEARED' });
  }

  _getLastLogInfo(node) {
    if (node.log.length === 0) {
      return { index: 0, term: 0 };
    }
    const last = node.log[node.log.length - 1];
    return { index: last.index, term: last.term };
  }

  // --- Step / Simulation Clock ---

  /**
   * Advances cluster time by deltaTimeMs and triggers timeout transitions.
   * Useful for both automated simulation loops and deterministic step-by-step unit testing.
   * @param {number} deltaTimeMs
   */
  stepTime(deltaTimeMs) {
    for (const node of this.nodes.values()) {
      if (node.status !== NodeStatus.ONLINE) continue;

      if (node.role === NodeRole.LEADER) {
        node.heartbeatTimer += deltaTimeMs;
        if (node.heartbeatTimer >= this.heartbeatInterval) {
          node.heartbeatTimer = 0;
          this.sendHeartbeats(node.id);
        }
      } else {
        node.timeSinceLastHeartbeat += deltaTimeMs;
        if (node.timeSinceLastHeartbeat >= node.electionTimeout) {
          // Election timeout elapsed, initiate election
          this.startElection(node.id);
        }
      }
    }
  }

  // --- Core Raft Operations ---

  /**
   * Starts a leader election for the specified node.
   * @param {string} nodeId
   * @returns {Object} Election outcome summary
   */
  startElection(nodeId) {
    const candidate = this.nodes.get(nodeId);
    if (!candidate || candidate.status !== NodeStatus.ONLINE) {
      return { won: false, votes: 0, term: 0, error: 'Node offline or invalid' };
    }

    // Transition to Candidate state
    candidate.role = NodeRole.CANDIDATE;
    candidate.currentTerm += 1;
    candidate.votedFor = candidate.id;
    candidate.votesReceived = new Set([candidate.id]);
    candidate.timeSinceLastHeartbeat = 0;
    candidate.electionTimeout = this._randomElectionTimeout();
    candidate.leaderId = null;

    this._emit('election', {
      type: 'ELECTION_STARTED',
      candidateId: candidate.id,
      term: candidate.currentTerm
    });

    const lastLog = this._getLastLogInfo(candidate);
    const majorityQuorum = this.getMajorityQuorum();

    // Broadcast RequestVote RPCs to all peers
    for (const peer of this.nodes.values()) {
      if (peer.id === candidate.id) continue;

      if (!this.canCommunicate(candidate.id, peer.id)) {
        continue;
      }

      this._emit('rpc', {
        type: RPC_TYPES.REQUEST_VOTE,
        from: candidate.id,
        to: peer.id,
        term: candidate.currentTerm,
        lastLogIndex: lastLog.index,
        lastLogTerm: lastLog.term
      });

      const reply = this._handleRequestVoteRPC(peer.id, {
        candidateId: candidate.id,
        term: candidate.currentTerm,
        lastLogIndex: lastLog.index,
        lastLogTerm: lastLog.term
      });

      this._emit('rpc', {
        type: RPC_TYPES.REQUEST_VOTE_REPLY,
        from: peer.id,
        to: candidate.id,
        term: reply.term,
        voteGranted: reply.voteGranted
      });

      // If reply has higher term, step down to follower
      if (reply.term > candidate.currentTerm) {
        candidate.currentTerm = reply.term;
        candidate.role = NodeRole.FOLLOWER;
        candidate.votedFor = null;
        candidate.votesReceived.clear();
        this._emit('stateChange', {
          type: 'STEP_DOWN',
          nodeId: candidate.id,
          role: NodeRole.FOLLOWER,
          term: candidate.currentTerm
        });
        return { won: false, votes: candidate.votesReceived.size, term: candidate.currentTerm };
      }

      // If vote was granted and candidate is still in this term
      if (candidate.role === NodeRole.CANDIDATE && reply.term === candidate.currentTerm && reply.voteGranted) {
        candidate.votesReceived.add(peer.id);
      }
    }

    // Check if candidate secured majority quorum
    if (candidate.role === NodeRole.CANDIDATE && candidate.votesReceived.size >= majorityQuorum) {
      candidate.role = NodeRole.LEADER;
      candidate.leaderId = candidate.id;

      // Initialize leader volatile state
      const nextIdx = candidate.log.length + 1;
      for (const peer of this.nodes.values()) {
        candidate.nextIndex[peer.id] = nextIdx;
        candidate.matchIndex[peer.id] = 0;
      }

      this._emit('stateChange', {
        type: 'LEADER_ELECTED',
        leaderId: candidate.id,
        term: candidate.currentTerm,
        votes: candidate.votesReceived.size
      });

      // Send initial heartbeat to assert authority
      this.sendHeartbeats(candidate.id);

      return {
        won: true,
        leaderId: candidate.id,
        votes: candidate.votesReceived.size,
        term: candidate.currentTerm
      };
    }

    // Split vote or failed to get quorum
    return {
      won: false,
      leaderId: null,
      votes: candidate.votesReceived.size,
      term: candidate.currentTerm
    };
  }

  /**
   * Internal RequestVote RPC handler on voter node
   */
  _handleRequestVoteRPC(voterId, args) {
    const voter = this.nodes.get(voterId);
    if (!voter || voter.status !== NodeStatus.ONLINE) {
      return { voteGranted: false, term: voter ? voter.currentTerm : 0 };
    }

    // Rule 1: If term < currentTerm -> reject
    if (args.term < voter.currentTerm) {
      return { voteGranted: false, term: voter.currentTerm };
    }

    // Rule 2: If term > currentTerm -> update term and revert to follower
    if (args.term > voter.currentTerm) {
      voter.currentTerm = args.term;
      voter.role = NodeRole.FOLLOWER;
      voter.votedFor = null;
      voter.leaderId = null;
    }

    // Rule 3: Check vote availability & log completeness
    const voterLastLog = this._getLastLogInfo(voter);
    const logIsUpToDate =
      args.lastLogTerm > voterLastLog.term ||
      (args.lastLogTerm === voterLastLog.term && args.lastLogIndex >= voterLastLog.index);

    const canVote = (voter.votedFor === null || voter.votedFor === args.candidateId) && logIsUpToDate;

    if (canVote) {
      voter.votedFor = args.candidateId;
      voter.timeSinceLastHeartbeat = 0; // Reset election timer upon granting vote
      return { voteGranted: true, term: voter.currentTerm };
    }

    return { voteGranted: false, term: voter.currentTerm };
  }

  /**
   * Sends heartbeat (empty AppendEntries) from leader to peers.
   * @param {string} [leaderId] - Optional specific leader ID, defaults to current active leader
   * @returns {Array<Object>} Delivery summary
   */
  sendHeartbeats(leaderId = null) {
    const leader = leaderId ? this.nodes.get(leaderId) : this.getLeader();
    if (!leader || leader.status !== NodeStatus.ONLINE || leader.role !== NodeRole.LEADER) {
      return [];
    }

    const results = [];
    const leaderLastLog = this._getLastLogInfo(leader);

    for (const peer of this.nodes.values()) {
      if (peer.id === leader.id) continue;

      if (!this.canCommunicate(leader.id, peer.id)) {
        continue;
      }

      const prevIndex = (leader.nextIndex[peer.id] || (leaderLastLog.index + 1)) - 1;
      const prevTerm = prevIndex > 0 && prevIndex <= leader.log.length
        ? leader.log[prevIndex - 1].term
        : 0;

      // For heartbeat, entries are empty (unless synchronizing missing logs)
      const entriesToSend = leader.log.slice(prevIndex);

      this._emit('rpc', {
        type: RPC_TYPES.APPEND_ENTRIES,
        from: leader.id,
        to: peer.id,
        term: leader.currentTerm,
        isHeartbeat: entriesToSend.length === 0
      });

      const reply = this._handleAppendEntriesRPC(peer.id, {
        leaderId: leader.id,
        term: leader.currentTerm,
        prevLogIndex: prevIndex,
        prevLogTerm: prevTerm,
        entries: entriesToSend,
        leaderCommit: leader.commitIndex
      });

      this._emit('rpc', {
        type: RPC_TYPES.APPEND_ENTRIES_REPLY,
        from: peer.id,
        to: leader.id,
        term: reply.term,
        success: reply.success
      });

      if (reply.term > leader.currentTerm) {
        leader.currentTerm = reply.term;
        leader.role = NodeRole.FOLLOWER;
        leader.votedFor = null;
        this._emit('stateChange', {
          type: 'STEP_DOWN',
          nodeId: leader.id,
          role: NodeRole.FOLLOWER,
          term: leader.currentTerm
        });
        return results;
      }

      if (reply.success) {
        if (entriesToSend.length > 0) {
          leader.nextIndex[peer.id] = prevIndex + entriesToSend.length + 1;
          leader.matchIndex[peer.id] = prevIndex + entriesToSend.length;
        }
      } else {
        // Decrement nextIndex and retry on next heartbeat/cycle
        if (leader.nextIndex[peer.id] > 1) {
          leader.nextIndex[peer.id] -= 1;
        }
      }

      results.push({ peerId: peer.id, ...reply });
    }

    this._emit('heartbeat', {
      leaderId: leader.id,
      term: leader.currentTerm,
      timestamp: Date.now(),
      sentTo: results.map(r => r.peerId)
    });

    return results;
  }

  /**
   * Internal AppendEntries RPC handler on follower node
   */
  _handleAppendEntriesRPC(followerId, args) {
    const follower = this.nodes.get(followerId);
    if (!follower || follower.status !== NodeStatus.ONLINE) {
      return { success: false, term: follower ? follower.currentTerm : 0 };
    }

    // Rule 1: Reply false if term < currentTerm
    if (args.term < follower.currentTerm) {
      return { success: false, term: follower.currentTerm };
    }

    // Rule 2: If term > currentTerm or candidate saw valid leader, become follower
    if (args.term > follower.currentTerm || follower.role === NodeRole.CANDIDATE) {
      follower.currentTerm = args.term;
      follower.role = NodeRole.FOLLOWER;
      follower.votedFor = null;
    }

    follower.leaderId = args.leaderId;
    follower.timeSinceLastHeartbeat = 0; // Reset election timer

    // Rule 3: Reply false if log doesn't contain entry at prevLogIndex matching prevLogTerm
    if (args.prevLogIndex > 0) {
      if (follower.log.length < args.prevLogIndex) {
        return { success: false, term: follower.currentTerm, matchIndex: follower.log.length };
      }
      const existingEntry = follower.log[args.prevLogIndex - 1];
      if (existingEntry && existingEntry.term !== args.prevLogTerm) {
        // Delete conflicting entry and everything after it
        follower.log = follower.log.slice(0, args.prevLogIndex - 1);
        return { success: false, term: follower.currentTerm, matchIndex: follower.log.length };
      }
    }

    // Rule 4: Append any new entries not already in the log
    if (args.entries && args.entries.length > 0) {
      let insertIdx = args.prevLogIndex;
      for (const entry of args.entries) {
        if (insertIdx < follower.log.length) {
          if (follower.log[insertIdx].term !== entry.term) {
            follower.log = follower.log.slice(0, insertIdx);
            follower.log.push(entry);
          }
        } else {
          follower.log.push(entry);
        }
        insertIdx++;
      }
    }

    // Rule 5: If leaderCommit > commitIndex, update commitIndex
    if (args.leaderCommit > follower.commitIndex) {
      const prevCommit = follower.commitIndex;
      follower.commitIndex = Math.min(args.leaderCommit, follower.log.length);
      if (follower.commitIndex > prevCommit) {
        this._applyLogEntries(follower);
      }
    }

    return {
      success: true,
      term: follower.currentTerm,
      matchIndex: follower.log.length
    };
  }

  /**
   * Replicates a microgrid dispatch or control command across the cluster.
   * @param {Object|string} command - E.g. { type: 'DISPATCH_BESS', mw: 25 }
   * @param {string} [leaderId=null] - Optional specific leader ID, defaults to current highest-term active leader
   * @returns {Object} Replication result with commit status
   */
  replicateLog(command, leaderId = null) {
    const leader = leaderId ? this.nodes.get(leaderId) : this.getLeader();
    if (!leader || leader.status !== NodeStatus.ONLINE || leader.role !== NodeRole.LEADER) {
      return {
        success: false,
        committed: false,
        error: 'No active leader in cluster to receive commands'
      };
    }

    const newIndex = leader.log.length + 1;
    const logEntry = {
      index: newIndex,
      term: leader.currentTerm,
      command: command,
      timestamp: Date.now()
    };

    // Append to leader's local log
    leader.log.push(logEntry);
    leader.matchIndex[leader.id] = newIndex;

    this._emit('log', {
      type: 'LOG_APPENDED',
      nodeId: leader.id,
      entry: logEntry
    });

    const majorityQuorum = this.getMajorityQuorum();
    let matchCount = 1; // Leader itself matches
    const acks = [leader.id];

    // Replicate entry to peers
    for (const peer of this.nodes.values()) {
      if (peer.id === leader.id) continue;

      if (!this.canCommunicate(leader.id, peer.id)) {
        continue;
      }

      const prevIndex = newIndex - 1;
      const prevTerm = prevIndex > 0 ? leader.log[prevIndex - 1].term : 0;

      const reply = this._handleAppendEntriesRPC(peer.id, {
        leaderId: leader.id,
        term: leader.currentTerm,
        prevLogIndex: prevIndex,
        prevLogTerm: prevTerm,
        entries: [logEntry],
        leaderCommit: leader.commitIndex
      });

      if (reply.success) {
        leader.nextIndex[peer.id] = newIndex + 1;
        leader.matchIndex[peer.id] = newIndex;
        matchCount++;
        acks.push(peer.id);
      }
    }

    // Check if entry is committed by majority
    let isCommitted = false;
    if (matchCount >= majorityQuorum) {
      isCommitted = true;
      leader.commitIndex = newIndex;
      this._applyLogEntries(leader);

      // Notify followers of new commitIndex on subsequent heartbeat
      for (const peer of this.nodes.values()) {
        if (peer.id === leader.id || !this.canCommunicate(leader.id, peer.id)) continue;
        peer.commitIndex = Math.min(leader.commitIndex, peer.log.length);
        this._applyLogEntries(peer);
      }

      this._emit('commit', {
        index: newIndex,
        term: leader.currentTerm,
        command: command,
        quorum: matchCount,
        requiredQuorum: majorityQuorum
      });
    }

    return {
      success: true,
      entry: logEntry,
      committed: isCommitted,
      acks,
      quorumAchieved: matchCount,
      requiredQuorum: majorityQuorum
    };
  }

  /**
   * Applies committed entries to node state machine
   */
  _applyLogEntries(node) {
    while (node.commitIndex > node.lastApplied) {
      node.lastApplied++;
      const entry = node.log[node.lastApplied - 1];
      if (entry) {
        this.stateMachine.push({
          nodeId: node.id,
          appliedIndex: node.lastApplied,
          command: entry.command,
          term: entry.term
        });
      }
    }
  }

  /**
   * Simulates a node failure or crash (e.g. power inverter blackout, sensor fault).
   * If the leader crashes, followers will detect heartbeat loss and initiate leader replacement.
   * @param {string} nodeId
   * @returns {Object} Node failure details
   */
  handleNodeFailure(nodeId) {
    const node = this.nodes.get(nodeId);
    if (!node) {
      return { success: false, error: 'Node not found' };
    }

    const wasLeader = node.role === NodeRole.LEADER;
    node.status = NodeStatus.FAILED;
    node.role = NodeRole.FOLLOWER;
    node.leaderId = null;
    node.votedFor = null;
    node.votesReceived.clear();
    node.timeSinceLastHeartbeat = 0;

    this._emit('stateChange', {
      type: 'NODE_FAILED',
      nodeId: node.id,
      wasLeader
    });

    return {
      success: true,
      nodeId: node.id,
      wasLeader,
      remainingAliveCount: this.getAliveNodes().length
    };
  }

  /**
   * Recovers a failed node back to online status.
   * @param {string} nodeId
   */
  recoverNode(nodeId) {
    const node = this.nodes.get(nodeId);
    if (!node) return null;

    node.status = NodeStatus.ONLINE;
    node.role = NodeRole.FOLLOWER;
    node.votedFor = null;
    node.votesReceived.clear();
    node.timeSinceLastHeartbeat = 0;
    node.electionTimeout = this._randomElectionTimeout();

    this._emit('stateChange', {
      type: 'NODE_RECOVERED',
      nodeId: node.id
    });

    return node;
  }

  /**
   * Resets entire cluster to pristine initial state
   */
  resetCluster() {
    this.partitions = [];
    this.stateMachine = [];

    for (const node of this.nodes.values()) {
      node.status = NodeStatus.ONLINE;
      node.role = NodeRole.FOLLOWER;
      node.currentTerm = 0;
      node.votedFor = null;
      node.votesReceived.clear();
      node.leaderId = null;
      node.log = [];
      node.commitIndex = 0;
      node.lastApplied = 0;
      node.nextIndex = {};
      node.matchIndex = {};
      node.timeSinceLastHeartbeat = 0;
      node.electionTimeout = this._randomElectionTimeout();
    }

    this._emit('stateChange', { type: 'CLUSTER_RESET' });
  }

  /**
   * Diagnostic snapshot of the entire cluster state
   */
  getClusterSnapshot() {
    return {
      majorityQuorum: this.getMajorityQuorum(),
      nodes: Array.from(this.nodes.values()).map(n => ({
        id: n.id,
        name: n.name,
        powerType: n.powerType,
        status: n.status,
        role: n.role,
        currentTerm: n.currentTerm,
        votedFor: n.votedFor,
        leaderId: n.leaderId,
        logLength: n.log.length,
        commitIndex: n.commitIndex,
        log: [...n.log]
      })),
      partitions: this.partitions.map(p => Array.from(p)),
      stateMachineEntries: this.stateMachine.length
    };
  }
}

// Browser UI Controller
if (typeof document !== 'undefined') {
  const initUI = () => {
    const nodesGrid = document.getElementById('clusterNodesGrid');
    if (!nodesGrid) return; // Not on the Raft page

    let nodeCount = 5;
    let cluster = new RenewableMicrogridRaftCluster({ nodeCount });
    let autoSimTimer = null;
    let autoSimActive = false;

    // DOM Elements
    const metricTerm = document.getElementById('metricTerm');
    const metricLeader = document.getElementById('metricLeader');
    const metricQuorum = document.getElementById('metricQuorum');
    const metricAlive = document.getElementById('metricAlive');
    const metricCommitted = document.getElementById('metricCommitted');
    const selectClusterSize = document.getElementById('selectClusterSize');
    const selectPartition = document.getElementById('selectPartition');
    const btnAutoSim = document.getElementById('btnAutoSim');
    const btnStepSim = document.getElementById('btnStepSim');
    const btnResetCluster = document.getElementById('btnResetCluster');
    const selectCommandPreset = document.getElementById('selectCommandPreset');
    const btnDispatchCommand = document.getElementById('btnDispatchCommand');
    const btnTriggerElection = document.getElementById('btnTriggerElection');
    const btnSendHeartbeats = document.getElementById('btnSendHeartbeats');
    const busStatusText = document.getElementById('busStatusText');
    const packetStreamTrack = document.getElementById('packetStreamTrack');
    const logTableBody = document.getElementById('logTableBody');
    const eventLogBox = document.getElementById('eventLogBox');
    const btnClearLogs = document.getElementById('btnClearLogs');

    // Logging helper
    const logEvent = (tag, message, tagClass = 'tag-commit') => {
      if (!eventLogBox) return;
      const now = new Date();
      const timeStr = `[${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}]`;
      const line = document.createElement('div');
      line.className = 'event-line';

      const timeSpan = document.createElement('span');
      timeSpan.className = 'event-time';
      timeSpan.textContent = timeStr;

      const tagSpan = document.createElement('span');
      tagSpan.className = `event-tag ${tagClass}`;
      tagSpan.textContent = tag;

      const textNode = document.createTextNode(` ${message}`);

      line.append(timeSpan, tagSpan, textNode);
      eventLogBox.prepend(line);

      // Keep max 60 log lines
      while (eventLogBox.children.length > 60) {
        eventLogBox.removeChild(eventLogBox.lastChild);
      }
    };

    // Packet Animation helper
    const spawnPacketPill = (type, from, to, isHeartbeat = false) => {
      if (!packetStreamTrack) return;
      if (packetStreamTrack.children.length > 8) {
        packetStreamTrack.removeChild(packetStreamTrack.firstChild);
      }

      let typeClass = 'packet-heartbeat';
      let icon = '💓';

      if (type.includes('VOTE')) {
        typeClass = 'packet-vote';
        icon = '🗳️';
      } else if (!isHeartbeat) {
        typeClass = 'packet-log';
        icon = '📦';
      }

      const pill = document.createElement('div');
      pill.className = `packet-pill ${typeClass}`;
      pill.textContent = `${icon} ${from} ➔ ${to} (${type})`;

      packetStreamTrack.appendChild(pill);
      if (busStatusText) {
        busStatusText.textContent = `Transmitting ${type} from ${from} to ${to}`;
      }

      setTimeout(() => {
        pill.remove();
        if (packetStreamTrack.children.length === 0 && busStatusText) {
          busStatusText.textContent = 'Idle';
        }
      }, 2200);
    };

    // Update Telemetry Metrics Bar
    const updateMetrics = () => {
      const leader = cluster.getLeader();
      const aliveNodes = cluster.getAliveNodes();
      const quorum = cluster.getMajorityQuorum();

      let maxTerm = 0;
      let maxCommitted = 0;
      for (const node of cluster.nodes.values()) {
        if (node.currentTerm > maxTerm) maxTerm = node.currentTerm;
        if (node.commitIndex > maxCommitted) maxCommitted = node.commitIndex;
      }

      if (metricTerm) metricTerm.textContent = maxTerm;
      if (metricLeader) {
        metricLeader.textContent = leader ? leader.id : 'None (No Leader)';
        metricLeader.style.color = leader ? 'var(--leader-gold)' : 'var(--text-muted)';
      }
      if (metricQuorum) metricQuorum.textContent = `${quorum} / ${cluster.nodes.size}`;
      if (metricAlive) metricAlive.textContent = `${aliveNodes.length} / ${cluster.nodes.size}`;
      if (metricCommitted) metricCommitted.textContent = maxCommitted;
    };

    // Render Log Replication Table
    const updateLogTable = () => {
      if (!logTableBody) return;
      const leader = cluster.getLeader() || Array.from(cluster.nodes.values())[0];
      if (!leader || leader.log.length === 0) {
        logTableBody.innerHTML = `
          <tr>
            <td colspan="5" style="text-align: center; color: var(--text-muted); padding: 1.5rem;">
              No log entries replicated yet. Click "Replicate Log Command" to propose an entry.
            </td>
          </tr>
        `;
        return;
      }

      logTableBody.innerHTML = '';
      leader.log.forEach((entry) => {
        const tr = document.createElement('tr');

        // Check which alive nodes have replicated this entry
        const acks = [];
        for (const n of cluster.nodes.values()) {
          if (n.status === NodeStatus.ONLINE && n.log.some(l => l.index === entry.index && l.term === entry.term)) {
            acks.push(n.id);
          }
        }

        const isCommitted = entry.index <= leader.commitIndex;
        const statusBadge = isCommitted
          ? '<span class="commit-badge commit-committed">COMMITTED</span>'
          : '<span class="commit-badge commit-pending">REPLICATING</span>';

        const cmdText = typeof entry.command === 'object'
          ? (entry.command.type || JSON.stringify(entry.command))
          : String(entry.command);

        tr.innerHTML = `
          <td><strong>#${entry.index}</strong></td>
          <td>Term ${entry.term}</td>
          <td><code>${cmdText}</code></td>
          <td>${statusBadge}</td>
          <td><span style="color: #38bdf8;">${acks.join(', ')}</span> (${acks.length}/${cluster.getMajorityQuorum()})</td>
        `;
        logTableBody.appendChild(tr);
      });
    };

    // Render Cluster Node Cards
    const renderNodes = () => {
      if (!nodesGrid) return;
      nodesGrid.innerHTML = '';

      for (const node of cluster.nodes.values()) {
        const card = document.createElement('div');
        const isLeader = node.role === NodeRole.LEADER && node.status === NodeStatus.ONLINE;
        const isFollower = node.role === NodeRole.FOLLOWER && node.status === NodeStatus.ONLINE;
        const isCandidate = node.role === NodeRole.CANDIDATE && node.status === NodeStatus.ONLINE;
        const isFailed = node.status === NodeStatus.FAILED;

        let stateClass = 'state-follower';
        let roleBadgeClass = 'badge-follower';
        let roleText = 'Follower';

        if (isFailed) {
          stateClass = 'state-failed';
          roleBadgeClass = 'badge-failed';
          roleText = 'Offline';
        } else if (isLeader) {
          stateClass = 'state-leader';
          roleBadgeClass = 'badge-leader';
          roleText = 'Leader';
        } else if (isCandidate) {
          stateClass = 'state-candidate';
          roleBadgeClass = 'badge-candidate';
          roleText = 'Candidate';
        }

        card.className = `node-card ${stateClass}`;
        card.id = `card-${node.id}`;

        const header = document.createElement('div');
        header.className = 'node-header';

        const titleGroup = document.createElement('div');
        titleGroup.className = 'node-title-group';

        const h3 = document.createElement('h3');
        h3.textContent = node.name;

        const subtext = document.createElement('span');
        subtext.className = 'node-subtext';
        subtext.textContent = `${node.id} • ${node.powerType}`;

        titleGroup.append(h3, subtext);

        const badge = document.createElement('span');
        badge.className = `node-role-badge ${roleBadgeClass}`;
        badge.textContent = roleText;

        header.append(titleGroup, badge);

        const statsGrid = document.createElement('div');
        statsGrid.className = 'node-stats-grid';

        statsGrid.innerHTML = `
          <div class="stat-item">
            <span class="stat-name">Term</span>
            <span class="stat-value">${node.currentTerm}</span>
          </div>
          <div class="stat-item">
            <span class="stat-name">Voted For</span>
            <span class="stat-value">${node.votedFor || 'None'}</span>
          </div>
          <div class="stat-item">
            <span class="stat-name">Log Entries</span>
            <span class="stat-value">${node.log.length}</span>
          </div>
          <div class="stat-item">
            <span class="stat-name">Commit Index</span>
            <span class="stat-value">${node.commitIndex}</span>
          </div>
        `;

        const actions = document.createElement('div');
        actions.className = 'node-actions';

        const btnKill = document.createElement('button');
        if (isFailed) {
          btnKill.className = 'btn btn-success';
          btnKill.textContent = '↺ Revive Node';
          btnKill.addEventListener('click', () => {
            cluster.recoverNode(node.id);
            logEvent('RECOVER', `Node ${node.id} revived back online as Follower.`, 'tag-commit');
            updateUI();
          });
        } else {
          btnKill.className = 'btn btn-danger';
          btnKill.textContent = '✕ Kill Node';
          btnKill.addEventListener('click', () => {
            cluster.handleNodeFailure(node.id);
            logEvent('FAILURE', `Node ${node.id} failed / dropped offline!`, 'tag-fail');
            updateUI();
          });
        }

        const btnElect = document.createElement('button');
        btnElect.className = 'btn';
        btnElect.textContent = '🗳️ Elect';
        btnElect.disabled = isFailed;
        btnElect.addEventListener('click', () => {
          logEvent('ELECTION', `Manual election triggered for ${node.id}...`, 'tag-election');
          const outcome = cluster.startElection(node.id);
          if (outcome.won) {
            logEvent('LEADER', `Node ${node.id} won election with ${outcome.votes} votes in Term ${outcome.term}!`, 'tag-leader');
          } else {
            logEvent('SPLIT_VOTE', `Node ${node.id} failed to get majority (${outcome.votes} votes).`, 'tag-fail');
          }
          updateUI();
        });

        actions.append(btnKill, btnElect);
        card.append(header, statsGrid, actions);
        nodesGrid.appendChild(card);
      }
    };

    const updateUI = () => {
      renderNodes();
      updateMetrics();
      updateLogTable();
    };

    // Bind Raft Cluster Events
    const setupClusterEvents = () => {
      cluster.on('stateChange', (evt) => {
        if (evt.type === 'LEADER_ELECTED') {
          logEvent('LEADER', `Leader elected: ${evt.leaderId} in Term ${evt.term} with ${evt.votes} votes.`, 'tag-leader');
        } else if (evt.type === 'STEP_DOWN') {
          logEvent('STEP_DOWN', `Node ${evt.nodeId} stepped down to Follower in Term ${evt.term}.`, 'tag-heartbeat');
        }
        updateUI();
      });

      cluster.on('election', (evt) => {
        logEvent('ELECTION', `Candidate ${evt.candidateId} started election for Term ${evt.term}.`, 'tag-election');
        updateUI();
      });

      cluster.on('heartbeat', (evt) => {
        updateUI();
      });

      cluster.on('rpc', (rpc) => {
        spawnPacketPill(rpc.type, rpc.from, rpc.to, rpc.isHeartbeat);
      });

      cluster.on('commit', (evt) => {
        const cmdName = typeof evt.command === 'object' ? evt.command.type : evt.command;
        logEvent('COMMIT', `Log Entry #${evt.index} committed by quorum (${evt.quorum}/${evt.requiredQuorum}): ${cmdName}`, 'tag-commit');
        updateUI();
      });
    };

    setupClusterEvents();

    // Event Handlers for UI Buttons

    // Cluster size selection
    selectClusterSize?.addEventListener('change', (e) => {
      nodeCount = parseInt(e.target.value, 10);
      cluster = new RenewableMicrogridRaftCluster({ nodeCount });
      setupClusterEvents();
      logEvent('SYSTEM', `Cluster reconfigured to ${nodeCount} nodes.`, 'tag-commit');
      updateUI();
    });

    // Partition selector
    selectPartition?.addEventListener('change', (e) => {
      const mode = e.target.value;
      if (mode === 'none') {
        cluster.clearPartitions();
        logEvent('PARTITION', 'Network healed. All nodes fully connected.', 'tag-commit');
      } else if (mode === 'split_2_3') {
        cluster.setPartition([
          ['node-1', 'node-2'],
          ['node-3', 'node-4', 'node-5']
        ]);
        logEvent('PARTITION', 'Network split: [node-1, node-2] vs [node-3, node-4, node-5]', 'tag-fail');
      } else if (mode === 'isolate_leader') {
        const leader = cluster.getLeader();
        if (leader) {
          const others = Array.from(cluster.nodes.keys()).filter(id => id !== leader.id);
          cluster.setPartition([[leader.id], others]);
          logEvent('PARTITION', `Isolated current leader ${leader.id} from cluster.`, 'tag-fail');
        } else {
          logEvent('PARTITION', 'No active leader to isolate.', 'tag-fail');
        }
      } else if (mode === 'isolate_node1') {
        const others = Array.from(cluster.nodes.keys()).filter(id => id !== 'node-1');
        cluster.setPartition([['node-1'], others]);
        logEvent('PARTITION', 'Isolated node-1 from rest of cluster.', 'tag-fail');
      }
      updateUI();
    });

    // Auto Simulation toggle
    btnAutoSim?.addEventListener('click', () => {
      autoSimActive = !autoSimActive;
      if (autoSimActive) {
        btnAutoSim.textContent = '⏸ Pause Simulation';
        btnAutoSim.className = 'btn btn-warning';
        logEvent('SIMULATION', 'Continuous simulation started (tick 80ms).', 'tag-commit');
        autoSimTimer = setInterval(() => {
          cluster.stepTime(80);
          updateUI();
        }, 80);
      } else {
        btnAutoSim.textContent = '▶ Auto Simulate';
        btnAutoSim.className = 'btn btn-primary';
        clearInterval(autoSimTimer);
        autoSimTimer = null;
        logEvent('SIMULATION', 'Simulation paused.', 'tag-heartbeat');
      }
    });

    // Step simulation
    btnStepSim?.addEventListener('click', () => {
      cluster.stepTime(100);
      logEvent('SIMULATION', 'Stepped simulation clock by +100ms.', 'tag-heartbeat');
      updateUI();
    });

    // Reset cluster
    btnResetCluster?.addEventListener('click', () => {
      cluster.resetCluster();
      if (selectPartition) selectPartition.value = 'none';
      logEvent('RESET', 'Cluster state, terms, and logs reset to initial state.', 'tag-commit');
      updateUI();
    });

    // Replicate Log Command
    btnDispatchCommand?.addEventListener('click', () => {
      const preset = selectCommandPreset?.value || 'DISPATCH_BESS_35MW';
      const leader = cluster.getLeader();
      if (!leader) {
        logEvent('ERROR', 'Cannot replicate command: No leader currently elected in cluster!', 'tag-fail');
        alert('Cannot replicate command: No leader currently elected in cluster! Elect a leader or start simulation first.');
        return;
      }

      const cmd = {
        type: preset,
        source: 'Microgrid Energy Management System',
        dispatchedAt: new Date().toISOString()
      };

      const outcome = cluster.replicateLog(cmd);
      if (outcome.committed) {
        logEvent('REPLICATE', `Command [${preset}] committed across ${outcome.acks.length} nodes.`, 'tag-leader');
      } else {
        logEvent('REPLICATE', `Command [${preset}] appended but failed quorum commit (${outcome.quorumAchieved}/${outcome.requiredQuorum})!`, 'tag-fail');
      }
      updateUI();
    });

    // Quick Trigger Election
    btnTriggerElection?.addEventListener('click', () => {
      const alive = cluster.getAliveNodes();
      if (alive.length === 0) {
        alert('No alive nodes to trigger election!');
        return;
      }
      const candidate = alive[Math.floor(Math.random() * alive.length)];
      logEvent('ELECTION', `Triggering random election on ${candidate.id}...`, 'tag-election');
      cluster.startElection(candidate.id);
      updateUI();
    });

    // Quick Send Heartbeats
    btnSendHeartbeats?.addEventListener('click', () => {
      const leader = cluster.getLeader();
      if (!leader) {
        logEvent('HEARTBEAT', 'No leader available to send heartbeats.', 'tag-fail');
        return;
      }
      const res = cluster.sendHeartbeats(leader.id);
      logEvent('HEARTBEAT', `Leader ${leader.id} sent heartbeats to ${res.length} peers.`, 'tag-heartbeat');
      updateUI();
    });

    // Clear event logs
    btnClearLogs?.addEventListener('click', () => {
      if (eventLogBox) eventLogBox.innerHTML = '';
      logEvent('SYSTEM', 'Log output cleared.', 'tag-commit');
    });

    // Initial render
    updateUI();

    // Automatically trigger initial election on node-1 for nice UX
    setTimeout(() => {
      if (!cluster.getLeader()) {
        cluster.startElection('node-1');
        updateUI();
      }
    }, 400);
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initUI);
  } else {
    initUI();
  }
}

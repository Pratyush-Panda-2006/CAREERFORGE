/**
 * Core Raft state machine logic - DOM-independent for unit testing.
 * Models Leader, Follower, and Candidate states, randomized heartbeat
 * election timeouts, vote request RPC exchanges, and log replication commit cycles.
 */

/**
 * RaftCore - Pure Raft consensus state machine.
 * No DOM dependencies: can be tested with node:test in any environment.
 */
export class RaftCore {
  /**
   * @param {Object} options
   * @param {Array<string>} options.nodeIds - List of node IDs in the cluster (3 or 5 nodes)
   */
  constructor(options = {}) {
    this.nodeIds = options.nodeIds || ['node-1', 'node-2', 'node-3'];
    this.term = 0;
    this.votedFor = null;
    this.log = []; // array of { term, index, command }
    this.commitIndex = 0;
    this.lastApplied = 0;

    // Per-node state tracking
    this.nodes = {};
    this.nodeStates = {}; // 'follower' | 'candidate' | 'leader'
    this.nodeTimeouts = {};

    // Cluster control
    this.isRunning = false;
    this.isPartitioned = false;

    // Initialize node states
    this.nodeIds.forEach((nodeId) => {
      this.nodes[nodeId] = {
        id: nodeId,
        state: 'follower',
        currentTerm: 0,
        votedFor: null,
        log: [],
      };
      this.nodeStates[nodeId] = 'follower';
    });
  }

  /**
   * Start the raft core loop.
   */
  start() {
    this.isRunning = true;
    this.nodeIds.forEach((nodeId) => {
      this.startElectionTimeout(nodeId);
    });

    // Start heartbeat interval for leader
    this.heartbeatInterval = setInterval(() => {
      this.sendHeartbeats();
    }, 150); // min heartbeat timeout
  }

  stop() {
    this.isRunning = false;
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = null;
    }
  }

  startElectionTimeout(nodeId) {
    const timeoutMs = this._randomTimeout(200, 500);

    this.nodeTimeouts[nodeId] = setTimeout(() => {
      if (!this.isRunning) return;
      this._triggerElection(nodeId);
    }, timeoutMs);
  }

  _randomTimeout(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
  }

  _triggerElection(nodeId) {
    // Reset all other node timeouts
    this.nodeIds.forEach((id) => {
      if (id !== nodeId && this.nodeTimeouts[id]) {
        clearTimeout(this.nodeTimeouts[id]);
        this.nodeTimeouts[id] = null;
      }
    });

    // Node becomes candidate
    this.nodeStates[nodeId] = 'candidate';
    this.term++;
    this.votedFor = nodeId;

    // Vote self
    this.nodes[nodeId].votedFor = nodeId;
    this.nodes[nodeId].currentTerm = this.term;

    // Request votes from all other nodes
    this._requestVotesFromAll(nodeId);

    // Start new election timeout for this candidate
    this.startElectionTimeout(nodeId);
  }

  _requestVotesFromAll(candidateId) {
    const votes = { [candidateId]: 1 }; // vote for self
    let granted = 1;
    let denied = 0;

    this.nodeIds.forEach((voterId) => {
      if (voterId === candidateId) return;
      if (!this.nodes[voterId]) return; // Skip deleted nodes

      // Simulate RPC requestVote(voterId, candidate)
      const grantedResult = this._simulateRequestVote(voterId, candidateId);
      if (grantedResult) {
        votes[voterId] = 1;
        granted++;
      } else {
        denied++;
      }
    });

    this._handleVoteResult(votes, granted, denied);
  }

  _simulateRequestVote(voterId, candidateId) {
    // Split vote logic: if voter already voted in this term for someone else, deny
    const voter = this.nodes[voterId];
    if (voter.votedFor && voter.votedFor !== candidateId && voter.currentTerm === this.term) {
      // Split vote: deny
      return false;
    }

    // Otherwise grant vote
    voter.votedFor = candidateId;
    voter.currentTerm = this.term;
    return true;
  }

  _handleVoteResult(votes, granted, denied) {
    const majority = Math.floor(this.nodeIds.length / 2) + 1;

    if (granted >= majority) {
      // Become leader! Find which node got the votes
      const winningNodeId = Object.keys(votes).find((k) => votes[k] === 1);
      if (winningNodeId) {
        this._setNodeState(winningNodeId, 'leader');
      }
    } else {
      // Split vote or no majority -> remain candidate, step down
      // Reset votedFor for any candidate nodes
      this.nodeIds.forEach((id) => {
        if (this.nodeStates[id] === 'candidate') {
          this.nodes[id].votedFor = null;
          this.nodeStates[id] = 'follower';
        }
      });
    }
  }

  _setNodeState(nodeId, state) {
    const oldState = this.nodeStates[nodeId];
    this.nodeStates[nodeId] = state;

    const node = this.nodes[nodeId];
    if (node) {
      node.state = state;
    }

    // If becoming leader, reset other nodes to follower
    if (state === 'leader' && oldState !== 'leader') {
      this.nodeIds.forEach((id) => {
        if (id !== nodeId && this.nodes[id]) {
          this._setNodeState(id, 'follower');
          this.nodes[id].votedFor = null;
          this.nodes[id].currentTerm = this.term;
        }
      });
    }
  }

  /** ---------------------------------------------------------
   *  Raft RPC Methods
   *  --------------------------------------------------------- */

  startElection(nodeId) {
    // Manually trigger an election from the given node
    if (!this.nodes[nodeId]) {
      console.error(`Unknown node ID: ${nodeId}`);
      return;
    }
    this._triggerElection(nodeId);
  }

  sendHeartbeats() {
    if (!this.isRunning) return;

    const leaderId = this._getLeaderId();
    if (!leaderId) return;

    const leader = this.nodes[leaderId];

    // Send heartbeat to all other nodes (simulate AppendEntries)
    this.nodeIds.forEach((followerId) => {
      if (followerId === leaderId) return;

      this._simulateAppendEntries(leaderId, followerId);
    });

    // Increment commit index if there are log entries
    if (this.log.length > 0) {
      this.commitIndex = Math.min(this.commitIndex + 1, this.log.length);
      this.lastApplied = Math.min(this.lastApplied + 1, this.log.length);
    }

    return this.term;
  }

  _simulateAppendEntries(leaderId, followerId) {
    const follower = this.nodes[followerId];
    const leaderTerm = this.term;

    // If follower's term is greater, step down
    if (follower.currentTerm > leaderTerm) {
      this._setNodeState(followerId, 'follower');
      follower.currentTerm = this.term;
    }

    // Replicate log entries from leader
    const entriesToReplicate = this.log.slice(this.lastApplied);
    entriesToReplicate.forEach((entry) => {
      // Check if follower already has this entry
      const alreadyHas = follower.log.some(
        (e) => e.term === entry.term && e.index === entry.index
      );
      if (!alreadyHas) {
        follower.log.push(entry);
      }
    });

    // Update follower's term if leader has higher term
    if (leaderTerm > follower.currentTerm) {
      follower.currentTerm = leaderTerm;
    }
  }

  replicateLog(command) {
    const leaderId = this._getLeaderId();
    if (!leaderId) {
      return null; // Only the leader can replicate log entries
    }

    const entry = {
      term: this.term,
      index: this.log.length + 1,
      command,
    };

    this.log.push(entry);

    // Immediately replicate to all followers
    this.nodeIds.forEach((nodeId) => {
      if (nodeId !== leaderId) {
        this._simulateAppendEntries(leaderId, nodeId);
      }
    });

    return entry;
  }

  handleNodeFailure(nodeId) {
    if (nodeId === 'kill') {
      // Kill a random non-leader node for demo purposes
      const aliveNodes = this.nodeIds.filter((id) => id !== this._getLeaderId());
      if (aliveNodes.length > 0) {
        const victim = aliveNodes[0];
        this._nodeKilled(victim);
      }
      return;
    }
    this._nodeKilled(nodeId);
  }

  _nodeKilled(nodeId) {
    // Check if the node being killed is the current leader BEFORE removing it
    const wasLeader = (nodeId === this._getLeaderId());

    // Remove node from cluster
    if (this.nodes[nodeId]) {
      delete this.nodes[nodeId];
    }
    delete this.nodeStates[nodeId];
    delete this.nodeTimeouts[nodeId];

    // If killed node was leader, trigger new election
    if (wasLeader) {
      this._triggerNewElectionAfterLeaderLoss();
    }
  }

  _triggerNewElectionAfterLeaderLoss() {
    // Clear heartbeat interval
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = null;
    }

    // All remaining nodes become followers, start new election
    this.nodeIds.forEach((nodeId) => {
      if (this.nodes[nodeId]) {
        this._setNodeState(nodeId, 'follower');
        this.nodes[nodeId].votedFor = null;
        this.nodes[nodeId].currentTerm = this.term;
      }
    });

    // Trigger first election among remaining nodes
    const remainingNodes = this.nodeIds.filter((id) => this.nodes[id]);
    if (remainingNodes.length > 0) {
      const firstNode = remainingNodes[0];
      setTimeout(() => this._triggerElection(firstNode), this._randomTimeout(200, 500));
    }
  }

  _getLeaderId() {
    const leaderNode = this.nodeIds.find((id) => this.nodeStates[id] === 'leader');
    return leaderNode || null;
  }

  _isLeader() {
    return this._getLeaderId() !== null;
  }

  /** ---------------------------------------------------------
   *  Getters for test assertions
   *  --------------------------------------------------------- */

  getTerm() {
    return this.term;
  }

  getNodeState(nodeId) {
    return this.nodeStates[nodeId] || 'unknown';
  }

  getNodeVotedFor(nodeId) {
    return this.nodes[nodeId]?.votedFor || null;
  }

  getLog() {
    return [...this.log];
  }

  getCommitIndex() {
    return this.commitIndex;
  }

  getLastApplied() {
    return this.lastApplied;
  }

  getNodeLog(nodeId) {
    return this.nodes[nodeId]?.log || [];
  }
}
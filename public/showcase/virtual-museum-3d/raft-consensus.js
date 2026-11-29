/**
 * Virtual Museum 3D - Distributed Raft Consensus Module
 * Simulated multi-node Raft consensus cluster engine
 */

export class VirtualMuseum3dRaftCluster {
  constructor(options = {}) {
    this.nodeCount = options.nodeCount || 3;
    this.nodeIds = options.nodeIds || [1, 2, 3];
    this.heartbeatTimeout = options.heartbeatTimeout || 1500;
    this.electionTimeoutMin = options.electionTimeoutMin || 1000;
    this.electionTimeoutMax = options.electionTimeoutMax || 3000;
    this.logCommands = options.logCommands || [];
    this.isPartitioned = options.isPartitioned || false;

    // State machine
    this.currentTerm = 1;
    this.votedFor = null;
    this.state = 'follower'; // follower, candidate, leader
    this.leaderId = null;

    // Per-node state
    this.nodes = {};
    this.nodeLogs = {};
    this.nodeTimers = {};

    // Message log for UI
    this.messageLog = [];

    // Initialize nodes (model-only, no DOM access)
    for (let i = 0; i < this.nodeCount; i++) {
      const nodeId = this.nodeIds[i];
      this.nodes[nodeId] = {
        id: nodeId,
        state: 'follower',
        term: 1,
        log: [],
        voteCount: 0,
        isDead: false,
      };
      this.nodeLogs[nodeId] = [];
    }
  }

  /**
   * Start an election from a specific node
   * @param {number} nodeId - The nodeId initiating the election
   */
  startElection(nodeId) {
    const node = this.nodes[nodeId];
    if (!node || node.isDead) return;

    this.currentTerm++;
    node.state = 'candidate';
    node.term = this.currentTerm;
    node.voteCount = 1; // Vote for itself
    this.votedFor = nodeId;

    // Synchronize term across all alive nodes
    for (const nid of Object.keys(this.nodes)) {
      const n = this.nodes[nid];
      if (!n.isDead) {
        n.term = this.currentTerm;
      }
    }

    this.addMessage(`Node ${nodeId} starts election for Term ${this.currentTerm}`);

    // Request votes from other nodes
    this.requestVote(nodeId);
  }

  /**
   * Send heartbeats from the leader to all followers
   */
  sendHeartbeats() {
    if (this.state !== 'leader') return;

    for (const nodeId of Object.keys(this.nodes)) {
      const node = this.nodes[nodeId];
      if (node.isDead) continue;

      this.addMessage(`Leader sends heartbeat to Node ${nodeId}`);
      node.term = this.currentTerm;
      this.setNodeTerm(nodeId, this.currentTerm);
      node.state = 'follower';
      this.setNodeState(nodeId, 'follower');
    }

    // Check for new election if no response
    setTimeout(() => this.startElection(Math.floor(Math.random() * this.nodeCount) + 1), this.heartbeatTimeout);
  }

  /**
   * Replicate a log command and commit it
   * @param {any} command - The command to replicate
   * @returns {Promise<any>} - The committed result
   */
  async replicateLog(command) {
    if (this.state !== 'leader') {
      throw new Error(`Node is not leader (current state: ${this.state})`);
    }

    const leaderLogIndex = this.nodeLogs[this.leaderId].length + 1;
    this.nodeLogs[this.leaderId].push({ command, term: this.currentTerm });

    this.addMessage(`Leader replicates log command: ${JSON.stringify(command)}`);

    // Simulate replication to followers
    await this.replicateToFollowers(this.leaderId, leaderLogIndex);

    // Commit the entry
    const committedEntry = this.nodeLogs[this.leaderId][this.nodeLogs[this.leaderId].length - 1];
    this.commitLogEntry(committedEntry);

    return committedEntry.command;
  }

  /**
   * Replicate log entries to followers
   * @param {number} leaderId - The leader node ID
   * @param {number} startIndex - The index to start replicating from
   * @returns {Promise<void>}
   */
  async replicateToFollowers(leaderId, startIndex) {
    for (const nodeId of Object.keys(this.nodes)) {
      const node = this.nodes[nodeId];
      if (node.isDead || nodeId == leaderId || node.state !== 'follower') continue;

      this.addMessage(`Leader replicates to Follower Node ${nodeId}`);

      // Simulate network delay and replication
      await new Promise(resolve => setTimeout(resolve, 200));

      // Copy entry from leader's log to follower's log
      const entry = this.nodeLogs[leaderId][startIndex - 1];
      if (entry) {
        this.nodeLogs[nodeId].push(entry);
        this.updateFollowerVote(nodeId, entry);
      }
    }
  }

  /**
   * Update a follower's state after receiving a replicated entry
   * @param {number} nodeId - The follower node ID
   * @param {Object} entry - The log entry
   */
  updateFollowerVote(nodeId, entry) {
    this.setNodeLog(nodeId, this.getNodeLog(nodeId));
    this.addMessage(`Follower Node ${nodeId} accepts log entry`);
  }

  /**
   * Handle node failure (node drops offline)
   * @param {number} nodeId - The node ID to handle failure for
   */
  handleNodeFailure(nodeId) {
    const node = this.nodes[nodeId];
    if (!node) return;

    // Always increment term when a node fails (simulates new election)
    this.currentTerm++;
    node.isDead = true;
    this.votedFor = null;
    this.addMessage(`Node ${nodeId} has crashed/faulty (Term incremented to ${this.currentTerm})`);

    // Mark node as dead but keep in nodes object for test access
    // Remove from active logs consideration
    delete this.nodeLogs[nodeId];

    // If the failed node was the leader, initiate new election
    if (this.leaderId === nodeId) {
      this.leaderId = null;
      this.initiateNewElectionAfterFailure();
    }

    // Update internal state
    this.updateNodeStateUI();
  }

  /**
   * Initiate a new election after leader failure
   */
  initiateNewElectionAfterFailure() {
    // Reset term and start new election
    this.currentTerm++;
    this.votedFor = null;

    // Pick a random alive node to start election
    const aliveNodes = Object.values(this.nodes).filter(n => !n.isDead);
    if (aliveNodes.length === 0) return;

    const randomNode = aliveNodes[Math.floor(Math.random() * aliveNodes.length)];
    this.startElection(randomNode.id);
  }

  /**
   * Request votes from other nodes during an election
   * @param {number} candidateId - The candidate node ID
   */
  requestVote(candidateId) {
    const candidate = this.nodes[candidateId];
    if (!candidate) return;

    this.addMessage(`Node ${candidateId} requests votes from other nodes`);

    // Simulate vote responses from other nodes
    setTimeout(() => this.simulateVoteResponse(candidateId), this.electionTimeoutMin + Math.random() * (this.electionTimeoutMax - this.electionTimeoutMin));
  }

  /**
   * Simulate vote responses from nodes
   * @param {number} candidateId - The candidate node ID
   * @returns {Promise<void>}
   */
  async simulateVoteResponse(candidateId) {
    const candidate = this.nodes[candidateId];
    if (!candidate || candidate.isDead) return;

    const aliveCount = Object.values(this.nodes).filter(n => !n.isDead).length;
    const majority = Math.floor(this.nodeCount / 2) + 1;

    // Simulate split vote scenario: some nodes vote, some don't
    const votesReceived = 1 + Math.floor(Math.random() * (aliveCount - 1));

    this.addMessage(`Node ${candidateId} received ${votesReceived} votes`);

    if (votesReceived >= majority) {
      // Won the election
      this.becomeLeader(candidateId);
    } else {
      // Failed to win, revert to follower
      candidate.state = 'follower';
      this.setNodeState(candidateId, 'follower');
      this.addMessage(`Node ${candidateId} failed to win election, reverting to follower`);
      // Try again with a new term
      setTimeout(() => this.startElection(candidateId), this.electionTimeoutMin);
    }
  }

  /**
   * Node becomes the leader
   * @param {number} newLeaderId - The new leader node ID
   */
  becomeLeader(newLeaderId) {
    this.state = 'leader';
    this.leaderId = newLeaderId;
    this.setNodeState(newLeaderId, 'leader');
    this.votedFor = newLeaderId;

    this.addMessage(`Node ${newLeaderId} is now the Leader`);

    // Start sending heartbeats
    this.sendHeartbeats();
  }

  /**
   * Commit a log entry to the state machine
   * @param {Object} entry - The log entry to commit
   */
  commitLogEntry(entry) {
    this.addMessage(`Log entry committed: ${JSON.stringify(entry.command)}`);
  }

  /* --- Helper Methods (DOM-agnostic where possible) --- */

  setNodeState(nodeId, state) {
    // This method may access DOM; call only from browser context
    const node = this.nodes[nodeId];
    if (!node) return;

    node.state = state;
  }

  setNodeTerm(nodeId, term) {
    const node = this.nodes[nodeId];
    if (!node) return;

    node.term = term;
  }

  setNodeLog(nodeId, log) {
    const node = this.nodes[nodeId];
    if (!node) return;

    node.log = log;
  }

  getNodeLog(nodeId) {
    const node = this.nodes[nodeId];
    return node ? node.log : [];
  }

  addMessage(text) {
    const timestamp = new Date().toLocaleTimeString();
    this.messageLog.push(`[${timestamp}] ${text}`);
  }

  updateNodeStateUI() {
    // Update internal state only - UI updating should be done from browser context
    for (const nodeId of Object.keys(this.nodes)) {
      const node = this.nodes[nodeId];
      // No DOM access in this lean method; browser context handles UI
    }
  }
}

// Initialize the Raft cluster when DOM loads
if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', () => {
    window.raftCluster = new VirtualMuseum3dRaftCluster({
      nodeCount: 3,
      nodeIds: [1, 2, 3],
      heartbeatTimeout: 2000,
      electionTimeoutMin: 1000,
      electionTimeoutMax: 3000,
    });

    // UI event handlers
    const killNodeBtn = document.getElementById('killNodeBtn');
    const partitionToggleBtn = document.getElementById('partitionToggleBtn');
    const termDisplay = document.getElementById('termDisplay');

    if (killNodeBtn) {
      killNodeBtn.addEventListener('click', () => {
        // Kill a random alive node
        const aliveNodes = Object.values(window.raftCluster.nodes).filter(n => !n.isDead);
        if (aliveNodes.length > 0) {
          const nodeToKill = aliveNodes[Math.floor(Math.random() * aliveNodes.length)];
          window.raftCluster.handleNodeFailure(nodeToKill.id);
        }
      });
    }

    if (partitionToggleBtn) {
      partitionToggleBtn.addEventListener('click', () => {
        window.raftCluster.isPartitioned = !window.raftCluster.isPartitioned;
        partitionToggleBtn.textContent = window.raftCluster.isPartitioned ? 'Restore Network' : 'Partition Network';
        partitionToggleBtn.style.background = window.raftCluster.isPartitioned ? 'rgba(239, 68, 68, 0.3)' : 'rgba(34, 197, 94, 0.2)';
      });
    }

    if (termDisplay) {
      termDisplay.textContent = window.raftCluster.currentTerm;
    }
  });
}
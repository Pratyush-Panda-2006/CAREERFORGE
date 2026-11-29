/**
 * CharityMicroloansRaftNode
 * Represents a single node in the Raft cluster.
 * Each node transitions between Follower, Candidate, and Leader states.
 */
export class CharityMicroloansRaftNode {
  constructor(id, cluster) {
    this.id = id;
    this.cluster = cluster;
    this.state = 'follower'; // follower, candidate, leader
    this.term = cluster.term;
    this.votedFor = cluster.votedFor;
    this.log = [...cluster.log];
    this.commitIndex = cluster.commitIndex;
    this.lastApplied = cluster.lastApplied;

    // Election timeout for this node
    this.electionTimeout = null;
    this.isFailed = false;
  }

  /**
   * Set the node's state and handle state transition logic.
   * @param {string} newState - The new state ('follower', 'candidate', 'leader').
   */
  setState(newState) {
    const oldState = this.state;
    this.state = newState;

    // Update cluster references
    if (newState === 'leader') {
      this.cluster.leaderId = this.id;
      this.cluster.term = this.term;
      this.cluster.votedFor = this.id;
    }

    // Emit state change event on the cluster
    if (this.cluster.onStateChange) {
      this.cluster.onStateChange(this.id, oldState, newState);
    }
  }

  /**
   * Start an election for this node.
   * Transition from Follower or Candidate to Candidate, request votes.
   */
  startElection() {
    // If already leader and no one challenged, keep being leader
    if (this.state === 'leader') return;

    this.term++;
    this.state = 'candidate';
    this.votedFor = this.id;
    this.voteCount = 1; // vote for self
    this.log = []; // fresh candidate starts with empty campaign log conceptually

    // Update cluster term
    this.cluster.term = this.term;
    this.cluster.votedFor = this.id;

    // Request votes from all other nodes
    Object.values(this.cluster.nodes).forEach(other => {
      if (other.id !== this.id && !other.isFailed) {
        other.receiveRequestVote(this.id, this.term, this.log);
      }
    });

    // Start election timeout for this node (randomized)
    const timeout = this.cluster.heartbeatTimeout + Math.random() * 500;
    this.electionTimeout = setTimeout(() => {
      if (this.state === 'candidate' && this.voteCount < Math.floor(this.cluster.nodeCount / 2) + 1) {
        // Timeout without winning: go back to follower
        this.setState('follower');
        this.startElection(); // retry election
      }
    }, timeout);
  }

  /**
   * Receive a RequestVote RPC from a candidate.
   * @param {string} candidateId - The ID of the candidate requesting a vote.
   * @param {number} term - The term of the candidate.
   * @param {Array} log - The candidate's log entries.
   * @returns {boolean} True if the vote was granted.
   */
  receiveRequestVote(candidateId, term, log) {
    let voteGranted = false;

    if (term > this.term) {
      // Outdated term: step down
      this.setState('follower');
      this.term = term;
    }

    if (term === this.term && (this.votedFor === null || this.votedFor === candidateId)) {
      // Check log consistency: candidate's log must be at least as up-to-date as ours
      const ourLastTerm = this.log.length > 0 ? this.log[this.log.length - 1].term : 0;
      const candidateLastTerm = log.length > 0 ? log[log.length - 1].term : 0;
      const ourLastIndex = this.log.length;
      const candidateLastIndex = log.length;

      if (candidateLastTerm > ourLastTerm || (candidateLastTerm === ourLastTerm && candidateLastIndex >= ourLastIndex)) {
        // Grant vote
        this.votedFor = candidateId;
        this.cluster.votedFor = candidateId;
        voteGranted = true;

        // If we granted our vote, transition to supporter of candidate
        // In a real implementation, we'd track this more carefully
        if (this.state === 'candidate') {
          this.voteCount = this.cluster.nodeCount; // simplified
        }
      }
    }

    return voteGranted;
  }

  /**
   * Receive an AppendEntries (heartbeat) RPC from the leader.
   * @param {string} leaderId - The ID of the leader sending the heartbeat.
   * @param {number} term - The term of the leader.
   * @param {Array} log - The leader's log entries.
   * @param {number} leaderCommitIndex - The leader's commit index.
   */
  receiveAppendEntries(leaderId, term, log, leaderCommitIndex) {
    // If we're candidate and receive valid heartbeat, step down to follower
    if (this.state === 'candidate') {
      if (term > this.term) {
        this.setState('follower');
        this.term = term;
      }
      // If same term but we received heartbeat, we lost the election
      // Stay as candidate but vote for the sender implicitly
    }

    if (term > this.term) {
      this.setState('follower');
      this.term = term;
    }

    // Reset election timeout on receiving valid heartbeat
    // (The timeout will be restarted when heartbeat interval fires)
    if (this.electionTimeout) {
      clearTimeout(this.electionTimeout);
      this.electionTimeout = null;
      // Restart with new randomized timeout
      const newTimeout = this.cluster.heartbeatTimeout + Math.random() * 500;
      this.electionTimeout = setTimeout(() => {
        this.startElection();
      }, newTimeout);
    }

    // Update commit index if leader has greater commit index
    if (leaderCommitIndex > this.commitIndex) {
      this.commitIndex = Math.min(leaderCommitIndex, this.log.length);
      this.lastApplied = Math.min(leaderCommitIndex, this.log.length);
    }
  }

  /**
   * Mark this node as failed (simulating a crash/partition).
   */
  markFailed() {
    this.isFailed = true;
    this.state = 'follower';
    this.votedFor = null;

    if (this.electionTimeout) {
      clearTimeout(this.electionTimeout);
      this.electionTimeout = null;
    }
  }
}

/**
 * CharityMicroloansRaftCluster
 * Distributed Raft consensus engine simulating Leader, Follower, and Candidate states,
 * randomized heartbeat election timeouts, vote request RPC exchanges, and log replication
 * commit cycles for the Charity Microloans showcase.
 *
 * Design notes:
 * - Each node maintains its own term and state.
 * - Elections are triggered on heartbeat timeout expiration.
 * - A candidate wins an election by receiving votes from a majority of nodes.
 * - The leader sends periodic heartbeats (AppendEntries RPCs) to maintain authority.
 * - Log replication: commands are replicated to followers; commit index advances when
 *   a majority of nodes have the command in their logs.
 */
export class CharityMicroloansRaftCluster {
  constructor(options = {}) {
    this.nodeCount = options.nodeCount || 3;
    this.nodes = {};
    this.term = 0;
    this.votedFor = null;
    this.leaderId = null;
    this.log = []; // array of { command, term }
    this.commitIndex = 0;
    this.lastApplied = 0;
    this.heartbeatTimeout = options.heartbeatTimeout !== undefined
      ? options.heartbeatTimeout
      : 1500;
    this.electionTimeouts = [];
    this.isRunning = false;
    this.nodeFailures = new Set();

    // Initialize nodes
    for (let i = 0; i < this.nodeCount; i++) {
      const nodeId = `node-${i}`;
      this.nodes[nodeId] = new CharityMicroloansRaftNode(nodeId, this);
    }

    // Start with all nodes as Followers
    Object.values(this.nodes).forEach(node => node.setState('follower'));
  }

  /**
   * Start the Raft cluster: begin heartbeat timer and election timers for each node.
   */
  start() {
    if (this.isRunning) return;
    this.isRunning = true;

    // Start heartbeat interval
    this.heartbeatInterval = setInterval(() => this.sendHeartbeats(), this.heartbeatTimeout);

    // Start election timeout for each node (randomized)
    Object.values(this.nodes).forEach(node => {
      const timeout = this.heartbeatTimeout + Math.random() * 500; // jitter
      this.electionTimeouts.set(node.id, setTimeout(() => {
        node.startElection();
      }, timeout));
    });

    this.updateUI();
  }

  /**
   * Stop the Raft cluster.
   */
  stop() {
    if (!this.isRunning) return;
    this.isRunning = false;
    clearInterval(this.heartbeatInterval);
    this.electionTimeouts.forEach(t => clearTimeout(t));
    this.electionTimeouts.clear();
    this.updateUI();
  }

  /**
   * Manually start an election for a specific node.
   * @param {string} nodeId - The ID of the node to start the election from.
   */
  startElection(nodeId) {
    if (!this.isRunning) return;
    const node = this.nodes[nodeId];
    if (!node) return;

    node.startElection();
    this.electionTimeouts.delete(nodeId);
    // Schedule next election timeout for this node
    const timeout = this.heartbeatTimeout + Math.random() * 500;
    this.electionTimeouts.set(nodeId, setTimeout(() => {
      node.startElection();
    }, timeout));
    this.updateUI();
  }

  /**
   * Send heartbeats (AppendEntries RPCs) from the current leader to all followers.
   * If no leader, this is a no-op (elections will handle it).
   */
  sendHeartbeats() {
    const leader = Object.values(this.nodes).find(n => n.state === 'leader');
    if (!leader) return;

    // Send AppendEntries RPC to all other nodes
    Object.values(this.nodes).forEach(node => {
      if (node.id !== leader.id) {
        node.receiveAppendEntries(leader.id, this.term, this.log, leader.commitIndex);
      }
    });

    // Check if we lost leadership (heartbeat received from another leader)
    // This is handled in the node's receiveAppendEntries method.

    this.updateUI();
  }

  /**
   * Replicate a log command to the cluster.
   * @param {string} command - The command/log entry to replicate.
   * @returns {Promise<string>} The node ID of the leader that committed the entry.
   */
  async replicateLog(command) {
    // If we don't have a leader, start an election first
    let leader = Object.values(this.nodes).find(n => n.state === 'leader');
    if (!leader) {
      // Start election by triggering the first node
      const firstNode = Object.values(this.nodes)[0];
      firstNode.startElection();
      await this.waitForLeader(2000);
      leader = Object.values(this.nodes).find(n => n.state === 'leader');
      if (!leader) return 'no-leader';
    }

    // Add command to local log
    this.log.push({ command, term: this.term });
    const entryIndex = this.log.length - 1;

    // Simulate replication: the leader replicates to followers
    // In a real Raft implementation, this involves AppendEntries RPCs.
    // Here we simulate a commit by checking majority.
    await this.simulateReplication(command);

    this.updateUI();
    return leader.id;
  }

  /**
   * Simulate the log replication commit cycle.
   * A command is committed when a majority of nodes have it in their logs.
   * @param {string} command - The command to commit.
   * @returns {Promise<void>}
   * @private
   */
  async simulateReplication(command) {
    // For simulation: advance commit index when log has enough entries
    // Majority quorum: more than half of nodes
    const majority = Math.floor(this.nodeCount / 2) + 1;

    // Simulate that the leader replicates to all nodes quickly
    // In reality this would be via AppendEntries RPCs with success/failure
    let replicatedCount = 1; // leader always has it

    // Check if enough nodes have replicated (simulate success for all)
    // In a real implementation, each node would respond with success/failure
    for (let i = 1; i < this.nodeCount && replicatedCount < majority; i++) {
      // Simulate random replication success
      const success = Math.random() > 0.2; // 80% success rate
      if (success) {
        replicatedCount++;
      }
    }

    // Advance commit index if we have majority
    if (replicatedCount >= majority && this.commitIndex < this.log.length) {
      this.commitIndex++;
      this.lastApplied = this.commitIndex;
    }
  }

  /**
   * Wait for a leader to emerge (polling helper).
   * @param {number} timeoutMs - Maximum time to wait in milliseconds.
   * @returns {Promise<boolean)} True if a leader was found within the timeout.
   * @private
   */
  async waitForLeader(timeoutMs) {
    return new Promise(resolve => {
      const check = () => {
        const leader = Object.values(this.nodes).find(n => n.state === 'leader');
        if (leader) {
          resolve(true);
        } else {
          setTimeout(check, 100);
        }
      };
      setTimeout(() => resolve(false), timeoutMs);
      check();
    });
  }

  /**
   * Handle node failure: mark a node as failed and trigger re-election if needed.
   * @param {string} nodeId - The ID of the node to fail.
   */
  handleNodeFailure(nodeId) {
    this.nodeFailures.add(nodeId);

    // Remove the failed node's election timeout
    if (this.electionTimeouts.has(nodeId)) {
      clearTimeout(this.electionTimeouts.get(nodeId));
      this.electionTimeouts.delete(nodeId);
    }

    // Mark node as failed in UI
    const node = this.nodes[nodeId];
    if (node) {
      node.markFailed();
    }

    // If the failed node was the leader, trigger new election
    if (node && node.state === 'leader') {
      this.forceNewElection();
    }

    this.updateUI();
  }

  /**
   * Force a new election because the current leader failed.
   */
  forceNewElection() {
    // Reset all nodes to follower state
    Object.values(this.nodes).forEach(node => node.setState('follower'));
    this.votedFor = null;
    this.term++;
    this.leaderId = null;

    // Start elections for all remaining nodes
    Object.values(this.nodes).forEach(node => {
      const timeout = this.heartbeatTimeout + Math.random() * 500;
      this.electionTimeouts.set(node.id, setTimeout(() => {
        node.startElection();
      }, timeout));
    });
  }

  /**
   * Update the UI statistics display.
   */
  updateUI() {
    // Term counter
    document.getElementById('term-counter').textContent = this.term;

    // Leader status
    const leader = Object.values(this.nodes).find(n => n.state === 'leader');
    document.getElementById('leader-status').textContent = leader ? leader.id : 'None';

    // Voted for
    document.getElementById('voted-for').textContent = this.votedFor || '—';

    // Log entries
    document.getElementById('log-entries').textContent = this.log.length;
  }
}
/**
 * Neurotech Interface - Distributed Raft Consensus Cluster Engine
 * Models Leader, Follower, and Candidate states with randomized heartbeat
 * election timeouts, vote request RPC exchanges, and log replication commit cycles.
 */

export class NeurotechInterfaceRaftCluster {
  /**
   * @param {Object} options
   * @param {number} options.nodeId - This node's ID (1-indexed)
   * @param {number} options.totalNodes - Total number of nodes in the cluster
   * @param {Object} options.elements - DOM element references
   */
  constructor({ nodeId, totalNodes = 3, elements }) {
    if (nodeId < 1 || nodeId > totalNodes) {
      throw new Error(`Invalid nodeId ${nodeId}: must be between 1 and ${totalNodes}`);
    }

    this.nodeId = nodeId;
    this.totalNodes = totalNodes;
    this.elements = elements;

    // Raft state
    this.currentTerm = 0;
    this.votedFor = null;
    this.state = 'follower'; // follower, candidate, leader

    // Election timing
    this.electionTimeout = null;
    this.heartbeatInterval = null;
    this.electionTimeoutMs = this._randomElectionTimeout();

  // Log storage: array of { command, term }
    this.log = [];

    // Cluster state: track each node's term and state
    this.cluster = new Map(); // nodeId -> { term, state }

    // Initialize cluster nodes
    for (let i = 1; i <= totalNodes; i++) {
      this.cluster.set(i, { term: 0, state: 'follower' });
    }

    // Set this node's initial state
    this.cluster.set(nodeId, { term: 0, state: 'follower' });

    // Initialize DOM
    this._initDom();

    // Bind methods
    this._onPartitionToggle = this._onPartitionToggle.bind(this);
    this._onResetClick = this._onResetClick.bind(this);
  }

  /**
   * Generate a random election timeout between 150-300ms for simulation speed
   * @returns {number} timeout in milliseconds
   * @private
   */
  _randomElectionTimeout() {
    return 150 + Math.random() * 150; // 150-300ms
  }

  /**
   * Initialize DOM event listeners and initial state rendering
   * @private
   */
  _initDom() {
    const partitionToggle = this.elements.partitionToggle;
    const resetBtn = this.elements.resetBtn;

    if (partitionToggle) {
      partitionToggle.addEventListener('click', this._onPartitionToggle);
    }

    if (resetBtn) {
      resetBtn.addEventListener('click', this._onResetClick);
    }

    // Initial render
    this._render();
  }

  /**
   * Start the Raft cluster: begin elections, send heartbeats
   * @returns {void}
   */
  start() {
    this._startElectionTimeout();
    this._render();
  }

  /**
   * Start an election timeout for this node
   * @private
   */
  _startElectionTimeout() {
    clearTimeout(this.electionTimeout);
    this.electionTimeout = setTimeout(() => {
      this._becomeCandidate();
    }, this.electionTimeoutMs);
  }

  /**
   * Clear the election timeout
   * @private
   */
  _clearElectionTimeout() {
    clearTimeout(this.electionTimeout);
    this.electionTimeout = null;
  }

  /**
   * Randomize election timeout when transitioning states
   * @private
   */
  _randomizeTimeout() {
    this.electionTimeoutMs = this._randomElectionTimeout();
  }

  /**
   * Transition this node to Candidate state and start vote request RPC
   * @returns {void}
   * @private
   */
  _becomeCandidate() {
    if (this.state === 'leader') return;

    this.state = 'candidate';
    this.currentTerm++;
    this.votedFor = this.nodeId;
    this._randomizeTimeout();

    // Request votes from all other nodes
    this._requestVotes();

    this._render();
  }

  /**
   * Send vote request RPCs to all other cluster nodes (simulated)
   * @returns {void}
   * @private
   */
  _requestVotes() {
    const votedFor = this.votedFor;
    const term = this.currentTerm;

    for (let i = 1; i <= this.totalNodes; i++) {
      if (i !== this.nodeId) {
        // Simulate RPC response after a brief delay
        setTimeout(() => {
          this._handleVoteResponse(i, term, votedFor);
        }, 50 + Math.random() * 100); // 50-150ms delay
      }
    }

    // Update UI after a short delay to show vote requests in flight
    setTimeout(() => {
      this._render();
    }, 100);
  }

  /**
   * Handle a vote response from another node
   * @param {number} fromNodeId - The node that responded
   * @param {number} term - The term of the vote request
   * @param {number} requestedVoteFor - The candidate requesting vote
   * @returns {void}
   * @private
   */
  _handleVoteResponse(fromNodeId, term, requestedVoteFor) {
    // If response is from a newer term, step down
    if (term > this.currentTerm) {
      this.currentTerm = term;
      this.state = 'follower';
      this.votedFor = null;
      this._randomizeTimeout();
      this._render();
      return;
    }

    // If we're still in the same term and still candidate
    if (this.state === 'candidate' && this.currentTerm === term) {
      // Check if we already voted for this node or if it's requesting our vote
      const fromNodeData = this.cluster.get(fromNodeId);
      if (fromNodeData.term === term && fromNodeData.state === 'follower') {
        // Simulate follower granting vote
        this._grantVote(fromNodeId);
      }
    }
  }

  /**
   * Simulate a follower granting its vote to a candidate
   * @param {number} fromNodeId - The follower node ID granting vote
   * @returns {void}
   * @private
   */
  _grantVote(fromNodeId) {
    // If we haven't already received a majority, keep going
    // If we get votes from majority, become leader
    const votesReceived = this._countVotesFor(this.votedFor) || 1;

    if (votesReceived >= this._majority()) {
      this._becomeLeader();
    }
  }

  /**
   * Transition this node to Leader state and send heartbeats
   * @returns {void}
   * @private
   */
  _becomeLeader() {
    this.state = 'leader';
    this._clearElectionTimeout();
    this._startHeartbeatInterval();

    this._render();
  }

  /**
   * Start sending periodic heartbeats as Leader
   * @private
   */
  _startHeartbeatInterval() {
    clearInterval(this.heartbeatInterval);
    this._sendHeartbeat();
    this.heartbeatInterval = setInterval(() => this._sendHeartbeat(), 100); // 100ms heartbeat interval
  }

  /**
   * Send a heartbeat RPC to all other nodes (simulated)
   * @private
   */
  _sendHeartbeat() {
    const term = this.currentTerm;

    for (let i = 1; i <= this.totalNodes; i++) {
      if (i !== this.nodeId) {
        setTimeout(() => {
          this._handleHeartbeatResponse(i, term);
        }, 10 + Math.random() * 20); // 10-30ms delay
      }
    }

    // Update UI
    this._render();
  }

  /**
   * Handle heartbeat response from another node
   * @param {number} fromNodeId - The responding node
   * @param {number} term - Current term
   * @returns {void}
   * @private
   */
  _handleHeartbeatResponse(fromNodeId, term) {
    // If follower sees newer term, step down
    if (term > this.currentTerm) {
      this.currentTerm = term;
      this.state = 'follower';
      this.votedFor = null;
      this._clearHeartbeatInterval();
      this._startElectionTimeout();
      this._render();
    }
  }

  /**
   * Clear the heartbeat interval
   * @private
   */
  _clearHeartbeatInterval() {
    clearInterval(this.heartbeatInterval);
    this.heartbeatInterval = null;
  }

  /**
   * Replicate a log command to the cluster (Leader method)
   * @param {string} command - The log command to replicate
   * @returns {Promise<Object>} - Result with success status and index
   */
  async replicateLog(command) {
    if (this.state !== 'leader') {
      throw new Error(`Cannot replicate log: not leader (current state: ${this.state})`);
    }

    const index = this.log.length + 1;
    const entry = { command, term: this.currentTerm };
    this.log.push(entry);

    // Simulate replicating to follower nodes
    await this._replicateToFollowers(entry, index);

    this._render();

    return {
      success: true,
      index,
      term: this.currentTerm,
      command
    };
  }

  /**
   * Simulate replicating log entry to follower nodes
   * @param {Object} entry - The log entry to replicate
   * @param {number} index - The log index
   * @private
   */
  _replicateToFollowers(entry, index) {
    return new Promise((resolve) => {
      // Simulate replication to each follower with slight delay
      const replicationPromises = [];

      for (let i = 1; i <= this.totalNodes; i++) {
        if (i !== this.nodeId) {
          const delay = 20 + Math.random() * 30; // 20-50ms
          const promise = new Promise((resolve) => {
            setTimeout(() => {
              // Simulate successful replication
              this._onLogReplicated(i, entry, index);
              resolve();
            }, delay);
          });
          replicationPromises.push(promise);
        }
      }

      Promise.allSettled(replicationPromises).then(resolve);
    });
  }

  /**
   * Handle log replication acknowledgment from a follower
   * @param {number} fromNodeId - The follower node
   * @param {Object} entry - The log entry
   * @param {number} index - The log index
   * @private
   */
  _onLogReplicated(fromNodeId, entry, index) {
    // In a full implementation, we'd track matchIndex and nextIndex
    // For this simulation, we just acknowledge the replication
    this._render();
  }

  /**
   * Handle node failure (simulate kill or network partition)
   * @param {number} nodeId - The node ID to fail
   * @returns {void}
   */
  handleNodeFailure(nodeId) {
    const nodeData = this.cluster.get(nodeId);
    if (!nodeData) return;

    // Mark node as failed
    nodeData.state = 'failed';
    this.cluster.set(nodeId, nodeData);

    // If the failed node is the leader, trigger new election
    if (nodeData.state === 'failed' && this.state === 'leader' && nodeId === this.nodeId) {
      this._clearHeartbeatInterval();
      this._startElectionTimeout();
    }

    // If this node is failing and it's the leader, step down
    if (nodeId === this.nodeId && this.state === 'leader') {
      this.state = 'follower';
      this._clearHeartbeatInterval();
      this._startElectionTimeout();
    }

    this._render();
  }

  /**
   * Toggle network partition simulation
   * @private
   * @returns {void}
   */
  _onPartitionToggle() {
    // Simulate network partition by randomly making some nodes unreachable
    const aliveNodes = Array.from(this.cluster.keys()).filter(
      id => this.cluster.get(id).state !== 'failed'
    );

    if (aliveNodes.length > 0) {
      // Randomly partition: make half the nodes "unreachable"
      const partitionCount = Math.max(1, Math.floor(aliveNodes.length / 2));
      const partitionedNodes = new Set();
      for (let i = 0; i < partitionCount; i++) {
        const randomIdx = Math.floor(Math.random() * aliveNodes.length);
        const nodeId = aliveNodes[randomIdx];
        partitionedNodes.add(nodeId);
        const nodeData = this.cluster.get(nodeId);
        if (nodeData) {
          nodeData.state = 'partitioned';
          this.cluster.set(nodeId, nodeData);
        }
      }
    }

    this._render();
  }

  /**
   * Reset the cluster to initial state
   * @private
   * @returns {void}
   */
  _onResetClick() {
    this.currentTerm = 0;
    this.votedFor = null;
    this.state = 'follower';
    this.log = [];

    for (let i = 1; i <= this.totalNodes; i++) {
      this.cluster.set(i, { term: 0, state: 'follower' });
    }

    this._clearElectionTimeout();
    this._clearHeartbeatInterval();

    this._render();
  }

  /**
   * Count votes received for a specific candidate in this term
   * @param {number} candidateId - The candidate ID to count votes for
   * @returns {number} vote count
   * @private
   */
  _countVotesFor(candidateId) {
    let count = 0;
    for (let i = 1; i <= this.totalNodes; i++) {
      const nodeData = this.cluster.get(i);
      if (nodeData && nodeData.term === this.currentTerm && nodeData.state === 'follower') {
        // In a real implementation, we'd track who voted for whom
        // For simulation, assume followers will vote for the candidate if not voted elsewhere
        count++;
      }
    }
    return count;
  }

  /**
   * Calculate majority quorum
   * @returns {number} majority count
   * @private
   */
  _majority() {
    return Math.floor(this.totalNodes / 2) + 1;
  }

  /**
   * Render the current state to the DOM
   * @returns {void}
   * @private
   */
  _render() {
    // Update term counter
    const termElem = this.elements.currentTerm;
    if (termElem) {
      termElem.textContent = this.currentTerm;
    }

    // Update voted for
    const votedForElem = this.elements.votedFor;
    if (votedForElem) {
      if (this.votedFor) {
        votedForElem.textContent = `Voted For: ${this.votedFor}`;
      } else {
        votedForElem.textContent = 'Voted For: —';
      }
    }

    // Update quorum status
    const quorumElem = this.elements.quorumStatus;
    if (quorumElem) {
      const majority = this._majority();
      if (this.state === 'leader') {
        quorumElem.textContent = `Quorum: Leader active (${this._countVotesFor(this.nodeId)} votes)`;
        quorumElem.style.color = '#ffd700';
      } else {
        quorumElem.textContent = `Quorum: ${this._countVotesFor(this.nodeId) || 0}/${this._majority()} votes needed`;
        if (quorumElem.style) {
          quorumElem.style.color = '#00e5ff';
        }
      }
    }

    // Update node cards
    this._renderNodeCards();

    // Update log viewer
    this._renderLog();
  }

  /**
   * Render node state cards
   * @returns {void}
   * @private
   */
  _renderNodeCards() {
    const nodesContainer = this.elements.nodesContainer;
    if (!nodesContainer) return;

    nodesContainer.innerHTML = '';

    for (let i = 1; i <= this.totalNodes; i++) {
      const nodeData = this.cluster.get(i);
      const isThisNode = i === this.nodeId;
      const state = nodeData ? nodeData.state : 'follower';
      const term = nodeData ? nodeData.term : 0;

      const card = typeof document !== 'undefined' ? document.createElement('div') : { className: '', style: {}, dataset: {}, innerHTML: '', appendChild: () => {}, childNodes: [] };
      card.className = `node-card ${state}`;
      if (card.dataset) {
        card.dataset.nodeId = String(i);
      }

      // Add leader/follower/candidate specific classes for extra styling
      const cardClassList = card.classList;
      if (cardClassList) {
        if (state === 'leader') {
          cardClassList.add('leader');
        } else if (state === 'candidate') {
          cardClassList.add('candidate');
        } else {
          cardClassList.add('follower');
        }
      }

      // Determine label text
      let label = `Node ${i}`;
      if (isThisNode) {
        label += ' (You)';
      }

      card.innerHTML = `
        <div class="node-visual"></div>
        <div class="node-id">${label}</div>
        <div class="node-term">Term: <span class="node-term-value">${term}</span></div>
        <div class="node-state-badge ${state}">${state}</div>
        <div class="node-label">${i}</div>
      `;

      // Add click handler for this node (simulate killing it)
      const cardElem = card;
      if (!isThisNode && cardElem.addEventListener) {
        cardElem.addEventListener('click', () => this.handleNodeFailure(i));
      }

      nodesContainer.appendChild(card);
    }
  }

  /**
   * Render the log replication viewer
   * @returns {void}
   * @private
   */
  _renderLog() {
    const logList = this.elements.logList;
    if (!logList) return;

    if (this.log.length === 0) {
      logList.innerHTML = '<p class="empty-log">No log entries yet</p>';
      return;
    }

    logList.innerHTML = this.log.map((entry, index) => `
      <li>
        <span>idx:${index + 1} cmd:"${entry.command}" term:${entry.term}</span>
        <span class="sent">✓</span>
      </li>
    `).join('');
  }
}
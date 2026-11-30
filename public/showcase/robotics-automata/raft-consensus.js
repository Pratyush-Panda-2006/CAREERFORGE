/**
 * RoboticsAutomataRaftCluster
 * Distributed Raft Consensus & Leader Election State Machine
 * Simulates multi-node Raft cluster with Leader, Follower, and Candidate states,
 * randomized heartbeat election timeouts, vote request RPC exchanges,
 * and log replication commit cycles.
 */
export class RoboticsAutomataRaftCluster {
  /**
   * @param {Object} options
   * @param {number} options.nodeCount - Number of nodes (3 or 5)
   * @param {string[]} options.nodeIds - Unique node identifiers
   * @param {Object} [options.config] - Configuration overrides
   */
  constructor(options = {}) {
    const defaultConfig = {
      nodeCount: options.nodeCount || 3,
      nodeIds: options.nodeIds || ['node-1', 'node-2', 'node-3'],
      electionTimeoutMin: 1500,
      electionTimeoutMax: 3000,
      heartbeatInterval: 200,
      maxTerm: Number.MAX_SAFE_INTEGER,
    };
    this.config = { ...defaultConfig, ...options.config };

    // Validate node count
    if (this.config.nodeCount !== 3 && this.config.nodeCount !== 5) {
      console.warn(`Unsupported node count ${this.config.nodeCount}, defaulting to 3`);
      this.config.nodeCount = 3;
    }

    // Node states: 'follower' | 'candidate' | 'leader'
    this.nodes = {};

    // Cluster state
    this.currentTerm = 0;
    this.votedFor = null;
    this.leaderId = null;

    // Log replication
    this.log = []; // array of { command, term, index }
    this.commitIndex = 0;
    this.lastApplied = 0;

    // Runtime controls
    this.isRunning = false;
    this.isPartitioned = false;
    this.electionTimeouts = {};
    this.heartbeatTimers = {};

    // Initialize nodes
    for (const nodeId of this.config.nodeIds) {
      this.nodes[nodeId] = {
        id: nodeId,
        state: 'follower',
        term: 0,
        voteReceived: false,
        lastHeartbeat: 0,
        logIndex: 0,
      };
    }

    // UI references (set during render)
    this.elements = {
      termCounter: null,
      leaderId: null,
      votedFor: null,
      startBtn: null,
      killBtn: null,
      partitionBtn: null,
      resetBtn: null,
      nodeCards: {},
    };
  }

  /** -------------------------------------------------------
   *  Core Raft Operations
   *  ------------------------------------------------------- */

  startCluster() {
    this.isRunning = true;
    this.currentTerm = 1;
    this.votedFor = null;
    this.leaderId = null;
    this.log = [];
    this.commitIndex = 0;
    this.lastApplied = 0;

    // Reset all nodes to followers
    for (const nodeId of Object.keys(this.nodes)) {
      this.nodes[nodeId].state = 'follower';
      this.nodes[nodeId].term = this.currentTerm;
      this.nodes[nodeId].voteReceived = false;
      this.nodes[nodeId].lastHeartbeat = Date.now();
    }

    // Start one node as leader initially (node-1)
    const firstNodeId = this.config.nodeIds[0];
    this.nodes[firstNodeId].state = 'leader';
    this.leaderId = firstNodeId;
    this.nodes[firstNodeId].term = this.currentTerm;

    this.updateUI();
    this.startHeartbeatTimer();
  }

  resetCluster() {
    this.isRunning = false;
    this.stopAllTimers();

    // Reset all nodes
    for (const nodeId of Object.keys(this.nodes)) {
      this.nodes[nodeId].state = 'follower';
      this.nodes[nodeId].term = 0;
      this.nodes[nodeId].voteReceived = false;
      this.nodes[nodeId].lastHeartbeat = 0;
      this.nodes[nodeId].logIndex = 0;
    }

    this.currentTerm = 0;
    this.votedFor = null;
    this.leaderId = null;
    this.log = [];
    this.commitIndex = 0;
    this.lastApplied = 0;
  }

  handleNodeFailure(nodeId) {
    if (!this.nodes[nodeId]) {
      console.error(`Unknown node: ${nodeId}`);
      return;
    }

    // If the failed node is the leader, trigger a new election
    if (this.leaderId === nodeId && this.isRunning) {
      this.leaderId = null;
      this.triggerElection();
    }

    // Mark node as failed (remove from active cluster)
    this.nodes[nodeId].state = 'failed';
    this.removeNodeFromGrid(nodeId);

    // If we lose quorum, hold a new election
    this.checkQuorum();

    this.updateUI();
  }

  togglePartition() {
    this.isPartitioned = !this.isPartitioned;
    if (this.isPartitioned && this.isRunning) {
      // Remove leader, trigger split-brain scenario
      if (this.leaderId) {
        this.nodes[this.leaderId].state = 'follower';
        this.leaderId = null;
        this.triggerElection();
      }
    } else {
      // Partition heals - restart with original leader if possible
      this.startCluster();
    }
    this.updateUI();
  }

  /** -------------------------------------------------------
   *  Election Operations
   *  ------------------------------------------------------- */

  startElection(nodeId) {
    const node = this.nodes[nodeId];
    if (!node) return;

    node.state = 'candidate';
    node.term = (node.term || 0) + 1;
    node.voteReceived = true; // Candidate votes for itself
    this.currentTerm = node.term;
    this.votedFor = nodeId;

    // Request votes from all other nodes
    this.requestVotes(nodeId);

    this.updateUI();
  }

  requestVotes(candidateId) {
    const candidate = this.nodes[candidateId];
    if (!candidate) return;

    let granted = 0;
    let denied = 0;

    for (const targetId of this.config.nodeIds) {
      if (targetId === candidateId) {
        granted++; // Candidate votes for itself
        continue;
      }

      const target = this.nodes[targetId];
      if (!target) continue;

      // Simulate RPC: RequestVote(target, candidate)
      const voteGranted = this.simulateRequestVote(target, candidate);

      if (voteGranted) {
        granted++;
        target.voteReceived = true;
        // Transition to follower if term is up to date
        if (target.term < this.currentTerm) {
          target.term = this.currentTerm;
          target.state = 'follower';
        }
      } else {
        denied++;
        // If recipient has greater term, step down
        if (target.term > this.currentTerm) {
          this.currentTerm = target.term;
          this.votedFor = null;
          this.leaderId = null;
          candidate.state = 'follower';
          this.updateUI();
          return;
        }
      }
    }

    // Check if we have majority
    const majority = Math.floor(this.config.nodeCount / 2) + 1;
    if (granted >= majority && this.isRunning) {
      this.becomeLeader(candidateId);
    } else if (this.isRunning) {
      // Continue waiting - in a real system we'd retry; here we just log
      console.log(`Vote request from ${candidateId}: ${granted}/${majority} granted, ${denied} denied`);
    }
  }

  simulateRequestVote(target, candidate) {
    // Randomized: grant vote with some probability based on terms
    // If target already voted this term and it's not the candidate, deny
    if (target.voteReceived && target.id !== candidate.id) {
      return false;
    }

    // If target's term is greater, deny
    if (target.term > candidate.term) {
      return false;
    }

    // Simulate network partition effect
    if (this.isPartitioned) {
      // During partition, half the nodes deny, half grant
      return Math.random() > 0.5;
    }

    // Normal: grant vote
    target.voteReceived = true;
    return true;
  }

  triggerElection() {
    // Wake up all followers and start an election
    for (const nodeId of this.config.nodeIds) {
      const node = this.nodes[nodeId];
      if (node.state === 'follower') {
        this.startElection(nodeId);
        break; // Start first election
      }
    }
  }

  becomeLeader(candidateId) {
    const node = this.nodes[candidateId];
    node.state = 'leader';
    this.leaderId = candidateId;
    this.currentTerm = node.term;
    this.votedFor = candidateId;

    // Reset election timer for this leader
    this.resetElectionTimer();

    // Start sending heartbeats
    this.startHeartbeatTimer();

    console.log(`Node ${candidateId} became Leader in term ${this.currentTerm}`);
    this.updateUI();
  }

  /** -------------------------------------------------------
   *  Heartbeat & Replication Operations
   *  ------------------------------------------------------- */

  sendHeartbeats() {
    if (!this.isRunning || this.leaderId === null) return;

    const leader = this.nodes[this.leaderId];
    if (leader.state !== 'leader') return;

    // Send heartbeat to all other nodes
    for (const nodeId of this.config.nodeIds) {
      if (nodeId === this.leaderId) continue;

      const target = this.nodes[nodeId];
      if (!target) continue;

      // Simulate AppendEntries RPC
      const success = this.simulateAppendEntries(leader, target);

      if (success) {
        // Replicate log entry
        this.replicateLogInternal(nodeId, this.log[0]?.command);
        target.lastHeartbeat = Date.now();
        target.state = 'follower';
        target.term = this.currentTerm;
      } else {
        // Heartbeat failed - node might have become candidate
        target.state = 'candidate';
        this.triggerElection();
      }
    }

    // Schedule next heartbeat
    this.scheduleNextHeartbeat();
  }

  simulateAppendEntries(leader, target) {
    // If partition is active, simulate sporadic failure
    if (this.isPartitioned && Math.random() > 0.3) {
      return false;
    }

    // Normal: append succeeds
    if (target.state === 'follower' || target.state === 'candidate') {
      return true;
    }
    return false;
  }

  replicateLog(command) {
    if (!this.isRunning || this.leaderId === null) return;

    const leader = this.nodes[this.leaderId];
    if (leader.state !== 'leader') return;

    // Add command to leader's log
    const newEntry = {
      command,
      term: this.currentTerm,
      index: this.log.length + 1,
    };
    this.log.push(newEntry);

    // Replicate to followers via AppendEntries
    this.replicateToFollowers(newEntry);

    this.updateUI();
  }

  replicateLogInternal(targetNodeId, command) {
    // Called when a follower receives a heartbeat/appendentries
    const entry = {
      command,
      term: this.currentTerm,
      index: this.log.length + 1,
    };
    // In a full implementation, we'd track per-follower log consistency
    // For simulation, just add to shared log
    this.log.push(entry);
    this.updateUI();
  }

  replicateToFollowers(entry) {
    if (!this.isRunning) return;

    let replicated = 0;
    for (const nodeId of this.config.nodeIds) {
      if (nodeId === this.leaderId) {
        replicated++; // Leader counts itself
        continue;
      }
      const target = this.nodes[nodeId];
      if (!target) continue;

      // Simulate replication - majority must acknowledge
      if (this.simulateReplicationAck(target, entry)) {
        replicated++;
      }
    }

    // Check if we have majority commit
    const majority = Math.floor(this.config.nodeCount / 2) + 1;
    if (replicated >= majority) {
      this.commitIndex = entry.index;
      this.lastApplied = entry.index;
      // Emit log committed event
      this.dispatchLogCommitted(entry);
    }
  }

  simulateReplicationAck(target, entry) {
    // Follower acknowledges if term matches and not partitioned
    if (this.isPartitioned && Math.random() > 0.5) {
      return false;
    }
    if (target.term === entry.term) {
      return true;
    }
    return false;
  }

  dispatchLogCommitted(entry) {
    const event = new CustomEvent('logcommitted', {
      detail: { entry, term: this.currentTerm, index: entry.index },
    });
    // Dispatch to any listeners (guard for node.js environment without DOM)
    if (typeof document !== 'undefined') {
      document.dispatchEvent(event);
    }
    this.updateUI();
  }

  /** -------------------------------------------------------
   *  Node Failure Handling
   *  ------------------------------------------------------- */

  handleNodeFailure(nodeId) {
    if (!this.nodes[nodeId]) {
      console.error(`Unknown node: ${nodeId}`);
      return;
    }

    // If the failed node is the leader, trigger a new election
    if (this.leaderId === nodeId && this.isRunning) {
      this.leaderId = null;
      this.triggerElection();
    }

    // Mark node as failed
    this.nodes[nodeId].state = 'failed';

    // Remove from UI grid
    this.removeNodeFromGrid(nodeId);

    // Check if we still have quorum
    this.checkQuorum();

    this.updateUI();
  }

  checkQuorum() {
    const activeNodes = Object.values(this.nodes).filter(
      n => n.state !== 'failed'
    ).length;

    const majority = Math.floor(this.config.nodeCount / 2) + 1;

    if (activeNodes < majority) {
      // Lost quorum - new election will be triggered when nodes recover
      console.warn(`Quorum lost: ${activeNodes}/${this.config.nodeCount} active nodes`);
      if (this.isRunning) {
        this.triggerElection();
      }
    }
  }

  removeNodeFromGrid(nodeId) {
    // Helper to visually remove node from DOM
    const card = this.elements.nodeCards[nodeId];
    if (card && card.parentNode) {
      card.parentNode.removeChild(card);
    }
  }

  /** -------------------------------------------------------
   *  Heartbeat Timer Management
   *  ------------------------------------------------------- */

  startHeartbeatTimer() {
    this.stopAllTimers();

    // Schedule heartbeat
    this.heartbeatTimers.leader = setTimeout(() => {
      this.sendHeartbeats();
    }, this.config.heartbeatInterval);

    // Schedule randomized election timeout for followers
    this.heartbeatTimers.election = setTimeout(() => {
      this.triggerElectionFromTimeout();
    }, this.randomElectionTimeout());
  }

  stopAllTimers() {
    if (this.heartbeatTimers.leader) {
      clearTimeout(this.heartbeatTimers.leader);
      delete this.heartbeatTimers.leader;
    }
    if (this.heartbeatTimers.election) {
      clearTimeout(this.heartbeatTimers.election);
      delete this.heartbeatTimers.election;
    }
    // Clear any other potential timers by resetting the objects
    this.heartbeatTimers = {};
  }

  resetElectionTimer() {
    this.stopAllTimers();
    this.startHeartbeatTimer();
  }

  randomElectionTimeout() {
    // Randomized timeout between min and max
    const min = this.config.electionTimeoutMin;
    const max = this.config.electionTimeoutMax;
    return Math.floor(Math.random() * (max - min + 1)) + min;
  }

  triggerElectionFromTimeout() {
    // Pick a follower to start the election
    const followers = Object.values(this.nodes).filter(
      n => n.state === 'follower' && n.id !== this.leaderId
    );

    if (followers.length > 0) {
      const randomFollower = followers[Math.floor(Math.random() * followers.length)];
      this.startElection(randomFollower.id);
    }
  }

  /** -------------------------------------------------------
   *  UI Rendering
   *  ------------------------------------------------------- */

  render(container) {
    // Create root container if needed
    const root = document.createElement('div');
    root.className = 'raft-app';
    root.innerHTML = this.htmlTemplate();
    container.appendChild(root);

    // Store element references
    this.elements = {
      termCounter: root.querySelector('#term-counter'),
      leaderId: root.querySelector('#leader-id'),
      votedFor: root.querySelector('#voted-for'),
      startBtn: root.querySelector('#start-btn'),
      killBtn: root.querySelector('#kill-btn'),
      partitionBtn: root.querySelector('#partition-btn'),
      resetBtn: root.querySelector('#reset-btn'),
      nodeCards: {},
    };

    // Render node cards
    const nodeGrid = root.querySelector('.node-grid');
    if (nodeGrid) {
      let index = 0;
      for (const nodeId of this.config.nodeIds) {
        const node = this.nodes[nodeId];
        const card = document.createElement('div');
        card.className = `node-card ${node.state}`;
        card.id = `node-${nodeId}`;
        card.innerHTML = `
          <div class="node-label">${node.label || nodeId}</div>
          <div class="node-state">${node.state.toUpperCase()}</div>
          <div class="node-term">T:${node.term}</div>
        `;
        nodeGrid.appendChild(card);
        this.elements.nodeCards[nodeId] = card;

        // Store label for reference
        node.label = nodeId;
      }
    }

    // Set up event listeners
    this.setupEventListeners();

    this.updateUI();
    return root;
  }

  htmlTemplate() {
    return `
      <div class="raft-controls">
        <div class="raft-panel">
          <h3>Cluster Nodes</h3>
          <div class="node-grid"></div>
        </div>
        <div class="raft-panel">
          <h3>Controls</h3>
          <button id="start-btn" class="btn btn-primary">Start Cluster</button>
          <button id="kill-btn" class="btn btn-danger">Kill Node</button>
          <button id="partition-btn" class="btn">Toggle Partition</button>
          <button id="reset-btn" class="btn">Reset</button>
        </div>
      </div>
      <div class="raft-stats">
        <div class="stat-item">
          <span class="stat-label">Current Term</span>
          <span class="stat-value" id="term-counter">0</span>
        </div>
        <div class="stat-item">
          <span class="stat-label">Voted For</span>
          <span class="stat-value" id="voted-for">—</span>
        </div>
        <div class="stat-item">
          <span class="stat-label">Leader</span>
          <span class="stat-value" id="leader-id">—</span>
        </div>
      </div>
    `;
  }

  setupEventListeners() {
    if (this.elements.startBtn) {
      this.elements.startBtn.addEventListener('click', () => this.startCluster());
    }
    if (elements.killBtn) {
      this.elements.killBtn.addEventListener('click', () => {
        // Kill a random follower/candidate node
        const activeNodes = Object.values(this.nodes).filter(
          n => n.state !== 'failed' && n.state !== 'leader'
        );
        if (activeNodes.length > 0) {
          const victim = activeNodes[Math.floor(Math.random() * activeNodes.length)];
          this.handleNodeFailure(victim.id);
        }
      });
    }
    if (this.elements.partitionBtn) {
      this.elements.partitionBtn.addEventListener('click', () => this.togglePartition());
    }
    if (this.elements.resetBtn) {
      this.elements.resetBtn.addEventListener('click', () => this.resetCluster());
    }
  }

  /** -------------------------------------------------------
   *  UI Update
   *  ------------------------------------------------------- */

  updateUI() {
    // Update term counter
    if (this.elements.termCounter) {
      this.elements.termCounter.textContent = this.currentTerm;
    }

    // Update leader ID
    if (this.elements.leaderId) {
      this.elements.leaderId.textContent = this.leaderId || '—';
    }

    // Update voted for
    if (this.elements.votedFor) {
      this.elements.votedFor.textContent = this.votedFor || '—';
    }

    // Update node cards
    for (const nodeId of this.config.nodeIds) {
      const card = this.elements.nodeCards[nodeId];
      if (!card) continue;

      const node = this.nodes[nodeId];

      // Remove all state classes
      card.classList.remove('leader', 'follower', 'candidate', 'failed');

      // Apply correct state class
      if (node.state === 'leader') {
        card.classList.add('leader');
        this.elements.leaderId.textContent = node.id;
      } else if (node.state === 'follower') {
        card.classList.add('follower');
      } else if (node.state === 'candidate') {
        card.classList.add('candidate');
      } else if (node.state === 'failed') {
        card.classList.add('failed');
        card.style.borderColor = '#ef4444';
      }

      // Update term display
      const termEl = card.querySelector('.node-term');
      if (termEl) {
        termEl.textContent = `T:${node.term}`;
      }
    }
  }
}
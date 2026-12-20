/**
 * StreamingCinemaHubGossipCluster
 * Epidemic gossip protocol simulator for decentralized cluster state dissemination.
 * Models push/pull/push-pull state dissemination across cluster nodes with fanout,
 * packet loss, and convergence round telemetry.
 */
export class StreamingCinemaHubGossipCluster {
  /**
   * Constructor for the gossip cluster simulator.
   * @param {Object} options - Configuration options.
   * @param {number} options.numNodes - Number of cluster nodes (2-20 recommended).
   * @param {number} options.fanout - Number of peer contacts per round per node (1-5).
   * @param {number} options.packetLossProb - Probability of packet loss per gossip message [0,1].
   */
  constructor(options = {}) {
    this.numNodes = Math.max(2, Math.min(20, options.numNodes ?? 6));
    this.fanout = Math.max(1, Math.min(5, options.fanout ?? 3));
    this.packetLossProb = Math.max(0, Math.min(1, options.packetLossProb ?? 0.1));
    this.round = 0;
    // Each node: { [key]: { version, value } | null }
    // version is a numeric monotonic counter; value is the data payload
    this.nodes = new Array(this.numNodes).fill(null).map(() => ({}));
    // Track which nodes are partitioned (cannot send or receive gossip)
    this.partitioned = new Set();
    // Convergence history: array of { round, convergenceRatio, stateSummaries } per round
    this.convergenceHistory = [];
    // Track injected states: { key: { version, value, sourceNode } }
    this.globalState = {};
    // Node IDs
    this.nodeIds = Array.from({ length: this.numNodes }, (_, i) => `node-${i + 1}`);
  }

  /**
   * Initialize node IDs and reset cluster state.
   * @param {Array<string>|null} ids - Optional custom node IDs.
   * @returns {Array<string>} The node ID array.
   */
  initNodeIds(ids = null) {
    if (Array.isArray(ids) && ids.length > 0) {
      this.nodeIds = ids.slice();
      this.numNodes = this.nodeIds.length;
    } else {
      this.nodeIds = Array.from({ length: this.numNodes }, (_, i) => `node-${i + 1}`);
    }
    this.round = 0;
    // Reset nodes and clear state
    this.nodes = new Array(this.numNodes)
      .fill(null)
      .map(() => ({}));
    this.partitioned = new Set();
    this.convergenceHistory = [];
    this.globalState = {};
    return this.nodeIds;
  }

  /**
   * Inject state into a specific node with a key, value, and version.
   * Monotonic version wins: if the injected version is >= existing, it replaces.
   * @param {string} nodeId - The node ID to inject into.
   * @param {string} key - The state key.
   * @param {any} value - The state value.
   * @param {number} version - The version number (higher wins).
   * @returns {boolean} True if state was injected, false if rejected (lower version).
   */
  injectState(nodeId, key, value, version) {
    const nodeIndex = this._getNodeIndex(nodeId);
    if (nodeIndex === -1) {
      throw new Error(`Node ${nodeId} not found in cluster`);
    }

    const nodeState = this.nodes[nodeIndex];
    const existing = nodeState[key];

    // Monotonic version wins: higher version replaces lower or equal
    if (existing && existing.version >= version) {
      return false; // existing version is newer/equal, reject
    }

    // Inject the new state
    nodeState[key] = { version, value };
    // Also update global state tracking
    if (!this.globalState[key] || this.globalState[key].version < version) {
      this.globalState[key] = { version, value, sourceNode: nodeId };
    }
    return true;
  }

  /**
   * Advance one gossip round.
   * Each non-partitioned node contacts `fanout` random peers and gossips its state.
   * Packet loss may drop individual messages.
   * After the round, compute and record convergence ratio.
   * @returns {number} The convergence ratio for this round (0 to 1).
   */
  stepRound() {
    // Execute the gossip round first: peer-to-peer state dissemination
    this._executeGossipRound();

    this.round++;
    const convergenceRatio = this._computeConvergenceRatio();

    this.convergenceHistory.push({
      round: this.round,
      convergenceRatio,
      stateSummaries: this._summarizeStatePerNode()
    });

    return convergenceRatio;
  }

  /**
   * Get the current convergence ratio computed from current cluster state.
   * @returns {number} Convergence ratio between 0 and 1.
   */
  getConvergenceRatio() {
    return this._computeConvergenceRatio();
  }

  /**
   * Compute fraction of (node, key) pairs holding the latest global version.
   * @returns {number} Convergence ratio between 0 and 1.
   * @private
   */
  _computeConvergenceRatio() {
    const stateVersions = this._collectAllStateVersions();
    const totalPossibleEntries = this.numNodes * stateVersions.size;
    if (totalPossibleEntries === 0) return 0;

    let convergedEntries = 0;
    for (const [key, maxVersion] of stateVersions.entries()) {
      for (let i = 0; i < this.numNodes; i++) {
        if (this.nodes[i][key]?.version === maxVersion) {
          convergedEntries++;
        }
      }
    }
    return convergedEntries / totalPossibleEntries;
  }

  /**
   * Toggle partition status for a node (blocks/instates it from gossip).
   * @param {string} nodeId - The node ID to toggle partition for.
   * @returns {boolean} The new partition state.
   */
  toggleNodePartition(nodeId) {
    const nodeIndex = this._getNodeIndex(nodeId);
    if (nodeIndex === -1) {
      throw new Error(`Node ${nodeId} not found in cluster`);
    }
    if (this.partitioned.has(nodeId)) {
      this.partitioned.delete(nodeId);
      return false; // now unpartitioned
    } else {
      this.partitioned.add(nodeId);
      return true; // now partitioned
    }
  }

  /**
   * Get the current round number.
   * @returns {number} Current round.
   */
  getCurrentRound() {
    return this.round;
  }

  /**
   * Get convergence history.
   * @returns {Array<Object>} Array of {round, convergenceRatio, stateSummaries}.
   */
  getConvergenceHistory() {
    return this.convergenceHistory.slice();
  }

  /**
   * Get state summary per node as an array of {nodeId, keys}.
   * @returns {Array<Object>} Per-node state summaries.
   */
  _summarizeStatePerNode() {
    return this.nodeIds.map((id, i) => ({
      nodeId: id,
      keys: Object.keys(this.nodes[i])
    }));
  }

  /**
   * Collect all state versions across the cluster for a given key.
   * @returns {Map<string, number>} Map of key -> max version seen.
   */
  _collectAllStateVersions() {
    const versions = new Map();
    for (let i = 0; i < this.numNodes; i++) {
      const nodeKeys = Object.keys(this.nodes[i]);
      for (const key of nodeKeys) {
        const v = this.nodes[i][key].version;
        const existing = versions.get(key);
        if (existing === undefined || v > existing) {
          versions.set(key, v);
        }
      }
    }
    return versions;
  }

  /**
   * Get node index from node ID.
   * @param {string} nodeId - The node ID.
   * @returns {number} Index or -1 if not found.
   */
  _getNodeIndex(nodeId) {
    return this.nodeIds.indexOf(nodeId);
  }

  /**
   * Simulate one round of gossip exchange.
   * For each non-partitioned node, it randomly selects `fanout` peers and
   * attempts to gossip its state. Packet loss or partitioning may drop contacts.
   * This is the core mutation step.
   * @private
   */
  _executeGossipRound() {
    for (let senderIdx = 0; senderIdx < this.numNodes; senderIdx++) {
      if (this.partitioned.has(this.nodeIds[senderIdx])) {
        continue; // partitioned nodes don't gossip
      }

      // Select `fanout` distinct random peer indices (excluding self)
      const peerIndices = this._selectRandomPeers(senderIdx, this.fanout);
      const senderState = this.nodes[senderIdx];

      for (const peerIdx of peerIndices) {
        if (this.partitioned.has(this.nodeIds[peerIdx])) {
          continue; // partitioned peers cannot send or receive gossip
        }

        // Simulate packet loss
        if (Math.random() < this.packetLossProb) {
          continue; // message dropped
        }

        const peerState = this.nodes[peerIdx];

        // Push: for each key in sender's state, adopt if peer's version is lower
        for (const key of Object.keys(senderState)) {
          const senderVersion = senderState[key].version;
          const existing = peerState[key];

          // Monotonic version win: sender version > existing version -> adopt
          if (!existing || senderVersion > existing.version) {
            peerState[key] = { version: senderVersion, value: senderState[key].value };
          }
        }

        // Pull: peer shares its state back with sender (symmetric)
        for (const key of Object.keys(peerState)) {
          const peerVersion = peerState[key].version;
          const existing = senderState[key];

          if (!existing || peerVersion > existing.version) {
            senderState[key] = { version: peerVersion, value: peerState[key].value };
          }
        }
      }
    }
  }

  /**
   * Select `count` random peer indices, excluding self and avoiding duplicates.
   * @param {number} senderIdx - The sender's node index.
   * @param {number} count - Number of peers to select.
   * @returns {number[]} Array of distinct peer indices.
   * @private
   */
  _selectRandomPeers(senderIdx, count) {
    const available = [];
    for (let i = 0; i < this.numNodes; i++) {
      if (i !== senderIdx) {
        available.push(i);
      }
    }
    // Fisher-Yates shuffle partial
    for (let i = available.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [available[i], available[j]] = [available[j], available[i]];
    }
    return available.slice(0, Math.min(count, available.length));
  }
}
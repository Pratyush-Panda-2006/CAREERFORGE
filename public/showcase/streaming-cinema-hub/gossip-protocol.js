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
    this.numNodes = Math.max(2, Math.min(20, options.numNodes || 6));
    this.fanout = Math.max(1, Math.min(5, options.fanout || 3));
    this.packetLossProb = Math.max(0, Math.min(1, options.packetLossProb || 0.1));
    this.round = 0;
    // Each node: { [key]: { version, value } | null }
    // version is a numeric monontonic counter; value is the data payload
    this.nodes = new Array(this.numNodes).fill().map(() => ({}));
    // Track which nodes are partitioned (cannot receive gossip)
    this.partitioned = new Set();
    // Convergence history: array of convergence ratios per round
    this.convergenceHistory = [];
    // Track injected states: { key: { version, value, sourceNode } }
    this.globalState = {};
    // Node IDs
    this.nodeIds = null;
  }

  /**
   * Initialize node IDs and set one node as the initial state holder.
   * @param {Array<string>|null} ids - Optional custom node IDs.
   * @returns {Array<string>} The node ID array.
   */
  initNodeIds(ids = null) {
    if (ids !== null) {
      this.nodeIds = ids.slice();
    } else {
      this.nodeIds = Array.from({ length: this.numNodes }, (_, i) => `node-${i + 1}`);
    }
    // Reset nodes and clear state
    this.nodes = new Array(this.numNodes)
      .fill()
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
    const stateVersions = this._collectAllStateVersions();
    const totalPossibleEntries = this.numNodes * Object.keys(stateVersions).length;
    let totalEntries = 0;

    // For each key version we track, count how many nodes have it
    // A node "has" a key if its local state contains that key with any version
    const allKeys = new Set();
    for (let i = 0; i < this.numNodes; i++) {
      const nodeKeys = Object.keys(this.nodes[i]);
      allKeys.add(...nodeKeys);
    }

    // Count how many nodes have each key
    let nodesWithKeyCount = 0;
    for (const key of allKeys) {
      let found = 0;
      for (let i = 0; i < this.numNodes; i++) {
        if (key in this.nodes[i]) {
          found++;
        }
      }
      // A key is "converged" if all nodes have it
      if (found === this.numNodes) {
        nodesWithKeyCount++;
      }
    }

    // Convergence ratio = fraction of keys that have fully converged across all nodes
    const numKeys = allKeys.size;
    const convergenceRatio = numKeys > 0 ? nodesWithKeyCount / numKeys : 0;

    this.convergenceHistory.push({
      round: this.round,
      convergenceRatio,
      stateSummaries: this._summarizeStatePerNode()
    });

    // If fully converged, we could stop, but we just record and continue
    return convergenceRatio;
  }

  /**
   * Get the current convergence ratio (last recorded, or compute from current state).
   * @returns {number} Convergence ratio between 0 and 1.
   */
  getConvergenceRatio() {
    if (this.convergenceHistory.length > 0) {
      return this.convergenceHistory[this.convergenceHistory.length - 1].convergenceRatio;
    }
    // Compute on the fly: fraction of keys that are present on all nodes
    const allKeys = new Set();
    for (let i = 0; i < this.numNodes; i++) {
      const nodeKeys = Object.keys(this.nodes[i]);
      allKeys.add(...nodeKeys);
    }
    if (allKeys.size === 0) return 0;
    let convergedKeys = 0;
    for (const key of allKeys) {
      let found = 0;
      for (let i = 0; i < this.numNodes; i++) {
        if (key in this.nodes[i]) {
          found++;
        }
      }
      if (found === this.numNodes) {
        convergedKeys++;
      }
    }
    return convergedKeys / allKeys.size;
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
        if (!existing || v > existing) {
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
    if (this.nodeIds === null) {
      // fallback: derive from "node-X" pattern
      const match = nodeId.match(/node-(\d+)/i);
      if (match) {
        return parseInt(match[1], 10) - 1;
      }
      return -1;
    }
    return this.nodeIds.indexOf(nodeId);
  }

  /**
   * Simulate one round of gossip exchange.
   * For each non-partitioned node, it randomly selects `fanout` peers and
   * attempts to gossip its state. Packet loss may drop messages.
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
        // Simulate packet loss
        if (Math.random() < this.packetLossProb) {
          continue; // message dropped
        }

        const peerState = this.nodes[peerIdx];

        // Gossip: for each key in sender's state, attempt to adopt if peer's version is lower
        for (const key of Object.keys(senderState)) {
          const senderVersion = senderState[key].version;
          const existing = peerState[key];

          // Monotonic version win: sender version > existing version → adopt
          if (!existing || senderVersion > existing.version) {
            peerState[key] = { version: senderVersion, value: senderState[key].value };
          } else if (senderVersion === existing.version && !this._sameValue(senderState[key], this.nodes[peerIdx][key])) {
            // Same version but different value; adopt with slight randomness or keep existing
            // For simplicity, keep existing to avoid flapping
          }
        }

        // Also gossip in pull mode: peer shares with sender (symmetric)
        // Pull: peer sends its state to sender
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

  /**
   * Compare two value objects for deep equality (simplified).
   * @param {any} a - First value.
   * @param {any} b - Second value.
   * @returns {boolean} True if deeply equal.
   * @private
   */
  _sameValue(a, b) {
    if (a === b) return true;
    if (typeof a !== typeof b) return false;
    if (typeof a === 'object' && a !== null && b !== null) {
      const keysA = Object.keys(a).sort();
      const keysB = Object.keys(b).sort();
      if (keysA.join(',') !== keysB.join(',')) return false;
      for (const k of keysA) {
        if (a[k] !== b[k]) return false;
      }
      return true;
    }
    return false;
  }
}
/**
 * TravelOdysseyGossipCluster — Epidemic Gossip Protocol Simulator
 * Models push/pull/push-pull state dissemination across cluster nodes
 * with fanout configuration, packet loss, monotonic version resolution,
 * and convergence round telemetry.
 */
export class TravelOdysseyGossipCluster {
  /**
   * Constructor for the gossip cluster simulator.
   * @param {number} clusterSize - Number of nodes in the cluster
   * @param {number} fanout - Number of neighbors each node gossips to per round
   * @param {number} [packetLossRate=0.1] - Probability of a gossip message being dropped (0-1)
   */
  constructor(clusterSize = 5, fanout = 2, packetLossRate = 0.1) {
    this.clusterSize = clusterSize;
    this.fanout = fanout;
    this.packetLossRate = packetLossRate;

    // Each node: { online: true, state: { key: value, version: number }, partitioned: false }
    this.nodes = new Map();
    for (let i = 0; i < clusterSize; i++) {
      this.nodes.set(i, {
        online: true,
        partitioned: false,
        state: { key: null, value: null, version: 0 },
      });
    }

    // Track convergence history: [{ round, convergenceRatio }]
    this.convergenceHistory = [];

    // Current round counter
    this.currentRound = 0;
  }

  /**
   * Inject state into a specific node.
   * @param {number} nodeId - Node identifier (0-indexed)
   * @param {string} key - State key
   * @param {any} value - State value
   * @param {number} version - Initial version number
   * @returns {boolean} - True if state was injected successfully
   */
  injectState(nodeId, key, value, version) {
    if (nodeId < 0 || nodeId >= this.clusterSize) {
      return false;
    }
    const node = this.nodes.get(nodeId);
    if (!node) {
      return false;
    }
    // Monotonic version: only update if the new version is higher
    if (version > node.state.version) {
      node.state = { key, value, version };
      return true;
    }
    return false;
  }

  /**
   * Execute one round of gossip protocol.
   * Each online, non-partitioned node selects `fanout` random neighbors
   * and attempts to push its state to them. Neighbors may pull the state too.
   * Monotonic version wins: higher version overwrites lower version.
   * Packet loss is applied probabilistically.
   */
  stepRound() {
    this.currentRound += 1;

    // Collect gossip attempts for synchronous update avoidance
    const gossipUpdates = new Map(); // nodeId -> { version, key, value }

    for (const [nodeId, node] of this.nodes) {
      if (!node.online || node.partitioned) {
        continue;
      }

      // Select fanout random distinct neighbors (exclude self)
      const neighborIds = this._getRandomNeighbors(nodeId, this.fanout);

      for (const neighborId of neighborIds) {
        const neighbor = this.nodes.get(neighborId);
        if (!neighbor || !neighbor.online || neighbor.partitioned) {
          continue;
        }

        // Simulate packet loss
        if (Math.random() < this.packetLossRate) {
          continue;
        }

        // Gossip: share state between node and neighbor
        // Monotonic version wins — higher version overwrites
        const senderVersion = node.state.version;
        const receiverVersion = neighbor.state.version;

        if (senderVersion > receiverVersion) {
          // Node's state is newer; neighbor adopts it
          gossipUpdates.set(neighborId, { version: senderVersion, key: node.state.key, value: node.state.value });
        } else if (receiverVersion > senderVersion) {
          // Neighbor's state is newer; node adopts it
          gossipUpdates.set(nodeId, { version: receiverVersion, key: neighbor.state.key, value: neighbor.state.value });
        }
        // If versions are equal, no change (existing state preserved)
      }
    }

    // Apply all collected updates
    for (const [nodeId, update] of gossipUpdates) {
      const node = this.nodes.get(nodeId);
      if (node) {
        // Only apply if the update's version is strictly greater
        // (defensive: ensure no stale overwrite from multiple concurrent gossips)
        if (update.version > node.state.version) {
          node.state = { key: update.key, value: update.value, version: update.version };
        }
      }
    }

    // Record convergence ratio after this round
    const ratio = this.getConvergenceRatio();
    this.convergenceHistory.push({ round: this.currentRound, convergenceRatio: ratio });
    // Keep history bounded to prevent memory growth (last 100 rounds)
    if (this.convergenceHistory.length > 100) {
      this.convergenceHistory = this.convergenceHistory.slice(-100);
    }

    return ratio;
  }

  /**
   * Get the current convergence ratio — fraction of nodes that share the
   * most-common (latest) state version.
   * @returns {number} - Ratio in [0, 1], where 1 = fully converged
   */
  getConvergenceRatio() {
    if (this.clusterSize === 0) return 1;

    // Collect all node state versions
    const versionCounts = new Map();
    for (const node of this.nodes.values()) {
      const v = node.state.version;
      versionCounts.set(v, (versionCounts.get(v) || 0) + 1);
    }

    // Find the most common version count
    let maxCount = 0;
    for (const count of versionCounts.values()) {
      if (count > maxCount) {
        maxCount = count;
      }
    }

    return this.clusterSize > 0 ? maxCount / this.clusterSize : 1;
  }

  /**
   * Toggle partition status for a specific node.
   * When partitioned, a node cannot send or receive gossip messages.
   * @param {number} nodeId - Node identifier (0-indexed)
   * @returns {boolean} - The new partitioned state
   */
  toggleNodePartition(nodeId) {
    if (nodeId < 0 || nodeId >= this.clusterSize) {
      return false;
    }
    const node = this.nodes.get(nodeId);
    if (!node) {
      return false;
    }
    node.partitioned = !node.partitioned;
    return node.partitioned;
  }

  /**
   * Get the internal state of all nodes for rendering/display.
   * @returns {Array} - Array of node state objects
   */
  getNodeStates() {
    return Array.from(this.nodes.values());
  }

  /**
   * Get the current round number.
   * @returns {number}
   */
  getCurrentRound() {
    return this.currentRound;
  }

  /**
   * Select `count` random neighbor IDs for a given node, excluding itself
   * and ensuring no duplicates.
   * @param {number} excludeId - Node ID to exclude (the node itself)
   * @param {number} count - Number of random neighbors to select
   * @returns {number[]} - Array of neighbor node IDs
   * @private
   */
  _getRandomNeighbors(excludeId, count) {
    const allIds = Array.from({ length: this.clusterSize }, (_, i) => i);
    // Remove the excluded node
    const available = allIds.filter((id) => id !== excludeId);

    if (available.length === 0 || count <= 0) {
      return [];
    }

    // Shuffle and pick `count` (or fewer if fewer available)
    for (let i = available.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [available[i], available[j]] = [available[j], available[i]];
    }

    return available.slice(0, Math.min(count, available.length));
  }
}
/**
 * Epidemic Gossip Protocol Cluster State Dissemination Simulator
 * Health Vitality — Level 3 Advanced Core Engine
 *
 * Models push/pull/push-pull state dissemination across cluster nodes
 * with fanout configuration, packet loss, and convergence round telemetry.
 *
 * Key design:
 * - Monotonic version wins: higher version always replaces lower version
 * - Each round, every infected node gossips to `fanout` random neighbors
 * - Packet loss is modeled per-gossip with configurable loss probability
 * - Convergence ratio = nodes with the max version / total nodes
 * - Partitioned nodes are excluded from gossip but recover when toggled back
 */

export class HealthVitalityGossipCluster {
  /**
   * Create a gossip cluster.
   * @param {number} size - Number of cluster nodes (default 8)
   * @param {Object} [options] - Configuration options
   * @param {number} [options.fanout=2] - Number of random neighbors each node gossips to per round
   * @param {number} [options.lossProb=0.1] - Probability of packet loss per gossip transmission (0-1)
   */
  constructor(size = 8, options = {}) {
    this.size = Math.max(2, size);
    this.fanout = Math.max(1, Math.min(this.size - 1, options.fanout ?? 2));
    this.lossProb = Math.max(0, Math.min(1, options.lossProb ?? 0.1));
    this.maxVersion = options.maxVersion ?? 0;
    this.roundCounter = 0;

    // Node state: id -> { id, version, stateKey, stateValue, online, partitioned }
    this.nodes = new Map();
    for (let i = 0; i < this.size; i++) {
      this.nodes.set(i, {
        id: i,
        version: 0,
        stateKey: null,
        stateValue: null,
        online: true,
        partitioned: false,
      });
    }

    // Start with node 0 infected (version 1)
    this.nodes.get(0).version = 1;
    this.nodes.get(0).stateKey = 'health-vitality';
    this.nodes.get(0).stateValue = 'initial-state';
    this.maxVersion = 1;
  }

  /**
   * Inject state into a specific node with a given key, value, and version.
   * If the injected version is higher than the node's current version,
   * the node's state is updated and the node becomes "infected".
   *
   * @param {number} nodeId - Node identifier
   * @param {string} key - State key
   * @param {*} value - State value
   * @param {number} version - Protocol version (monotonic: higher wins)
   * @returns {boolean} true if state was injected (version was higher), false otherwise
   */
  injectState(nodeId, key, value, version) {
    const node = this.nodes.get(nodeId);
    if (!node) return false;

    const injectedHigher = version > node.version;
    if (injectedHigher) {
      node.version = version;
      node.stateKey = key;
      node.stateValue = value;
      // Update maxVersion if this new version exceeds it
      if (version > this.maxVersion) {
        this.maxVersion = version;
      }
    }
    return injectedHigher;
  }

  /**
   * Advance one round of gossip dissemination.
   * Each non-partitioned node with the max version selects `fanout` random
   * neighbors and attempts to gossip its state. Packet loss is applied per
   * transmission. Monotonic version win rule: higher version always wins;
   * equal version retains the existing state (no downgrade).
   *
   * @returns {Object} Round result { rounds: number, convergenceRatio: number, infectedCount: number }
   */
  stepRound() {
    this.roundCounter++;

    // Collect current infected (non-partitioned nodes with the max version)
    const infectedNodes = [];
    for (const [, node] of this.nodes) {
      if (!node.partitioned && node.version === this.maxVersion) {
        infectedNodes.push(node);
      }
    }

    // For each infected node, gossip to fanout random neighbors
    for (const gossiper of infectedNodes) {
      // Select fanout distinct random neighbors (exclude self and partitioned)
      const candidates = [];
      for (const [, node] of this.nodes) {
        if (!node.partitioned && node.id !== gossiper.id) {
          candidates.push(node.id);
        }
      }
      // Shuffle and pick fanout
      const shuffled = this._shuffle(candidates);
      const targets = shuffled.slice(0, this.fanout);

      for (const targetId of targets) {
        // Apply packet loss
        if (Math.random() < this.lossProb) {
          continue; // packet lost, skip
        }

        const target = this.nodes.get(targetId);
        if (!target) continue;

        // Monotonic version win: higher version replaces lower
        // Equal version: no change (prevent downgrade)
        if (gossiper.version > target.version) {
          target.version = gossiper.version;
          target.stateKey = gossiper.stateKey;
          target.stateValue = gossiper.stateValue;
          // Update maxVersion if needed
          if (gossiper.version > this.maxVersion) {
            this.maxVersion = gossiper.version;
          }
        }
        // If gossiper.version < target.target: target already has higher version, no downgrade
        // If equal: retain existing, no downgrade
      }
    }

    // After the round, recompute convergence state
    this._updateConvergenceState();
    return this._roundResult();
  }

  /**
   * Get the current convergence ratio: fraction of non-partitioned nodes
   * that have the max version. When all nodes are partitioned, returns 0.
   * @returns {number} Ratio in [0, 1], where 1.0 means full convergence
   *                  among operable (non-partitioned) nodes.
   */
  getConvergenceRatio() {
    // Count only non-partitioned nodes with the max version
    let infectedCount = 0;
    let operableCount = 0;
    for (const [, node] of this.nodes) {
      if (node.partitioned) continue;
      operableCount++;
      if (node.version === this.maxVersion) {
        infectedCount++;
      }
    }
    if (operableCount === 0) return 0;
    return infectedCount / operableCount;
  }

  /**
   * Toggle a node's partition status. When partitioned, the node does not
   * participate in gossip (cannot send or receive) until toggled back online.
   *
   * @param {number} nodeId - Node identifier
   * @returns {boolean} The new partitioned state (true = partitioned, false = online)
   */
  toggleNodePartition(nodeId) {
    const node = this.nodes.get(nodeId);
    if (!node) return false;

    node.partitioned = !node.partitioned;
    return node.partitioned;
  }

  // ---- internal helpers ----

  _shuffle(array) {
    // Fisher-Yates shuffle
    const copy = [...array];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  _updateConvergenceState() {
    // Recompute maxVersion across non-partitioned nodes only.
    // When all nodes are partitioned, maxVersion should be 0 so that
    // getConvergenceRatio() returns 0 (no dissemination possible).
    let computedMax = 0;
    for (const [, node] of this.nodes) {
      if (!node.partitioned && node.version > computedMax) {
        computedMax = node.version;
      }
    }
    this.maxVersion = computedMax;
  }

  _roundResult() {
    const infectedCount = Array.from(this.nodes.values()).filter(
      (n) => n.version === this.maxVersion
    ).length;
    const convergenceRatio = this.getConvergenceRatio();
    return {
      rounds: this.roundCounter,
      convergenceRatio,
      infectedCount,
    };
  }
}

/* Global bootstrap when running in a browser context */
if (typeof document !== 'undefined') {
  window.HealthVitalityGossipCluster = HealthVitalityGossipCluster;
}
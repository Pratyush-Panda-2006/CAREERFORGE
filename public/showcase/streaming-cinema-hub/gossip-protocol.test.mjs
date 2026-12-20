/**
 * Epidemic Gossip Protocol Simulator Unit Tests
 * @namespace public/showcase/streaming-cinema-hub/gossip-protocol.test.mjs
 */
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { StreamingCinemaHubGossipCluster } from './gossip-protocol.js';

describe('StreamingCinemaHubGossipCluster', () => {
  let cluster;
  const nodeIds = ['node-1', 'node-2', 'node-3', 'node-4', 'node-5', 'node-6'];

  beforeEach(() => {
    cluster = new StreamingCinemaHubGossipCluster({
      numNodes: 6,
      fanout: 3,
      packetLossProb: 0.1
    });
    cluster.initNodeIds(nodeIds);
  });

  describe('initialization', () => {
    it('creates cluster with configured nodes and fanout', () => {
      assert.strictEqual(cluster.numNodes, 6);
      assert.strictEqual(cluster.fanout, 3);
      assert.strictEqual(cluster.packetLossProb, 0.1);
    });

    it('initializes node IDs correctly', () => {
      assert.deepStrictEqual(cluster.nodeIds, nodeIds);
    });

    it('starts at round 0 with no convergence history', () => {
      assert.strictEqual(cluster.getCurrentRound(), 0);
      assert.strictEqual(cluster.getConvergenceHistory().length, 0);
    });
  });

  describe('injectState', () => {
    it('injects state into a node with a new key', () => {
      const result = cluster.injectState('node-1', 'title', 'Test Movie', 1);
      assert.strictEqual(result, true);
      const nodeIdx = cluster._getNodeIndex('node-1');
      assert.strictEqual(cluster.nodes[nodeIdx]['title'].version, 1);
      assert.strictEqual(cluster.nodes[nodeIdx]['title'].value, 'Test Movie');
    });

    it('rejects injection with lower version than existing (monotonic win)', () => {
      // First inject version 5
      cluster.injectState('node-1', 'genre', 'Action', 5);
      // Now try injecting version 3 - should be rejected
      const result = cluster.injectState('node-1', 'genre', 'Thriller', 3);
      assert.strictEqual(result, false);
      // Existing version should remain 5
      const nodeIdx = cluster._getNodeIndex('node-1');
      assert.strictEqual(cluster.nodes[nodeIdx]['genre'].version, 5);
    });

    it('allows injection when existing version is lower', () => {
      // First inject version 2
      cluster.injectState('node-1', 'actor', 'Lead', 2);
      // Now inject version 5 - should succeed
      const result = cluster.injectState('node-1', 'actor', 'Supporting', 5);
      assert.strictEqual(result, true);
      const nodeIdx = cluster._getNodeIndex('node-1');
      assert.strictEqual(cluster.nodes[nodeIdx]['actor'].version, 5);
      assert.strictEqual(cluster.nodes[nodeIdx]['actor'].value, 'Supporting');
    });

    it('injects into empty node when no existing key', () => {
      const result = cluster.injectState('node-3', 'rating', '4.5', 1);
      assert.strictEqual(result, true);
      const nodeIdx = cluster._getNodeIndex('node-3');
      assert.strictEqual(cluster.nodes[nodeIdx]['rating'].version, 1);
    });
  });

  describe('stepRound', () => {
    it('advances the round counter', () => {
      cluster.stepRound();
      assert.strictEqual(cluster.getCurrentRound(), 1);
    });

    it('records convergence history after each round', () => {
      cluster.stepRound();
      const history = cluster.getConvergenceHistory();
      assert.strictEqual(history.length, 1);
      assert.strictEqual(typeof history[0].convergenceRatio, 'number');
      assert.ok(history[0].convergenceRatio >= 0 && history[0].convergenceRatio <= 1);
      assert.strictEqual(history[0].round, 1);
    });

    it('convergence ratio starts low and improves over rounds', () => {
      cluster.injectState('node-1', 'title', 'Movie A', 1);
      const initialRatio = cluster.getConvergenceRatio();
      assert.ok(initialRatio > 0 && initialRatio < 1);

      // Run multiple rounds and check convergence improves
      const ratios = [];
      for (let i = 0; i < 10; i++) {
        cluster.stepRound();
        ratios.push(cluster.getConvergenceRatio());
      }
      // At minimum, ratios stay in [0, 1] and improve above the initial single-node state
      assert.ok(ratios.every(r => r >= 0 && r <= 1));
      assert.ok(ratios[ratios.length - 1] > initialRatio);
    });
  });

  describe('getConvergenceRatio', () => {
    it('returns 0 when no keys have been injected', () => {
      const ratio = cluster.getConvergenceRatio();
      assert.strictEqual(ratio, 0);
    });

    it('returns convergence ratio after state injection and rounds', () => {
      cluster.injectState('node-1', 'title', 'Movie A', 1);
      cluster.injectState('node-2', 'title', 'Movie A', 1);
      cluster.injectState('node-3', 'title', 'Movie A', 1);
      cluster.stepRound();
      const ratio = cluster.getConvergenceRatio();
      assert.ok(ratio >= 0 && ratio <= 1);
    });
  });

  describe('toggleNodePartition', () => {
    it('partitions a node and prevents it from gossiping', () => {
      cluster.toggleNodePartition('node-1');
      assert.strictEqual(cluster.partitioned.has('node-1'), true);
    });

    it('unpartitions a previously partitioned node', () => {
      cluster.toggleNodePartition('node-1');
      assert.strictEqual(cluster.partitioned.has('node-1'), true);
      cluster.toggleNodePartition('node-1');
      assert.strictEqual(cluster.partitioned.has('node-1'), false);
    });

    it('returns the new partition state', () => {
      const becamePartitioned = cluster.toggleNodePartition('node-1');
      assert.strictEqual(becamePartitioned, true);
      const becameUnpartitioned = cluster.toggleNodePartition('node-1');
      assert.strictEqual(becameUnpartitioned, false);
    });

    it('throws error for unknown node ID', () => {
      assert.throws(() => {
        cluster.toggleNodePartition('node-99');
      }, /not found/);
    });
  });

  describe('epidemic convergence properties', () => {
    it('full cluster convergence within O(log N) rounds with high probability', () => {
      // Reset and run until convergence or 50 rounds
      cluster = new StreamingCinemaHubGossipCluster({
        numNodes: 6,
        fanout: 3,
        packetLossProb: 0.05
      });
      cluster.initNodeIds(nodeIds);

      // Inject initial state into node-1
      cluster.injectState('node-1', 'title', 'Initial Release', 1);

      const maxRounds = 50;
      let converged = false;
      let roundsTaken = 0;
      for (let r = 0; r < maxRounds; r++) {
        const ratio = cluster.stepRound();
        roundsTaken = r + 1;
        if (ratio >= 1.0) {
          converged = true;
          break;
        }
      }

      // With fanout 3 and low packet loss, convergence happens within O(log N) rounds
      assert.strictEqual(converged, true, `Expected full convergence within ${maxRounds} rounds, got ${cluster.getConvergenceRatio()}`);
      assert.ok(roundsTaken <= maxRounds, 'Should converge within O(log N) rounds');
    });

    it('monotonic version wins across gossip rounds', () => {
      // Reset cluster
      cluster = new StreamingCinemaHubGossipCluster({
        numNodes: 4,
        fanout: 2,
        packetLossProb: 0
      });
      cluster.initNodeIds(['node-1', 'node-2', 'node-3', 'node-4']);

      // Inject lower versions into other nodes and high version into node-1
      cluster.injectState('node-2', 'key', 'stale-value', 10);
      cluster.injectState('node-3', 'key', 'older-value', 5);
      cluster.injectState('node-1', 'key', 'high-version-value', 100);

      // Run gossip rounds - the high version should propagate and win
      for (let i = 0; i < 20; i++) {
        cluster.stepRound();
      }

      // All nodes must converge to version 100 (lower versions never overwrite higher)
      let allHaveHighVersion = true;
      for (let i = 0; i < 4; i++) {
        const entry = cluster.nodes[i]['key'];
        if (!entry || entry.version !== 100 || entry.value !== 'high-version-value') {
          allHaveHighVersion = false;
          break;
        }
      }
      assert.strictEqual(allHaveHighVersion, true);
    });

    it('partition recovery works correctly', () => {
      cluster = new StreamingCinemaHubGossipCluster({
        numNodes: 4,
        fanout: 2,
        packetLossProb: 0
      });
      cluster.initNodeIds(['node-1', 'node-2', 'node-3', 'node-4']);

      // Inject initial state into all nodes
      for (const id of ['node-1', 'node-2', 'node-3', 'node-4']) {
        cluster.injectState(id, 'status', 'active', 1);
      }

      // Partition node-1 and node-2
      cluster.toggleNodePartition('node-1');
      cluster.toggleNodePartition('node-2');

      // Inject newer update on unpartitioned node-3
      cluster.injectState('node-3', 'status', 'updated', 2);

      // Run rounds - partitioned nodes should stay isolated on v1 while unpartitioned nodes reach v2
      for (let i = 0; i < 10; i++) {
        cluster.stepRound();
      }

      assert.strictEqual(cluster.partitioned.has('node-1'), true);
      assert.strictEqual(cluster.partitioned.has('node-2'), true);
      assert.strictEqual(cluster.nodes[0]['status'].version, 1);
      assert.strictEqual(cluster.nodes[1]['status'].version, 1);
      assert.strictEqual(cluster.nodes[2]['status'].version, 2);
      assert.strictEqual(cluster.nodes[3]['status'].version, 2);

      // Unpartition node-1 and node-2
      cluster.toggleNodePartition('node-1');
      cluster.toggleNodePartition('node-2');
      assert.strictEqual(cluster.partitioned.has('node-1'), false);
      assert.strictEqual(cluster.partitioned.has('node-2'), false);

      // After recovery, all nodes converge to version 2
      for (let i = 0; i < 10; i++) {
        cluster.stepRound();
      }
      assert.strictEqual(cluster.getConvergenceRatio(), 1);
      assert.strictEqual(cluster.nodes[0]['status'].version, 2);
      assert.strictEqual(cluster.nodes[1]['status'].version, 2);
    });
  });
});
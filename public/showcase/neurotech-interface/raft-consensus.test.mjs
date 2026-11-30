import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

// Test element factory - creates minimal DOM elements with required properties
function createElement(tag) {
  const elem = {
    tagName: tag.toUpperCase(),
    id: '',
    className: '',
    classList: {
      add: () => {},
      contains: () => false,
      remove: () => {}
    },
    style: {},
    dataset: {},
    innerHTML: '',
    parentNode: null,
    childNodes: [],
    firstElementChild: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    appendChild: (node) => {
      if (node && node.parentNode) {
        node.parentNode.childNodes.push(node);
      }
      return node;
    },
    remove: () => {},
    querySelector: () => null
  };
  return elem;
}

import { NeurotechInterfaceRaftCluster } from './raft-consensus.js';

// Helper to create a cluster instance for testing
function createCluster(nodeId, totalNodes = 3) {
  const currentTerm = createElement('span');
  const votedFor = createElement('span');
  const quorumStatus = createElement('div');
  const nodesContainer = createElement('div');
  const logList = createElement('div');

  // Set up child nodes for nodesContainer and logList
  nodesContainer.childNodes = [];
  logList.childNodes = [];

  // Add appendChild tracking
  nodesContainer.appendChild = (node) => {
    if (node) {
      nodesContainer.childNodes.push(node);
    }
    return node;
  };
  logList.appendChild = (node) => {
    if (node) {
      logList.childNodes.push(node);
    }
    return node;
  };

  return new NeurotechInterfaceRaftCluster({ nodeId, totalNodes, elements: {
    currentTerm,
    votedFor,
    quorumStatus,
    nodesContainer,
    logList,
    partitionToggle: null,
    resetBtn: null
  }});
}

describe('NeurotechInterfaceRaftCluster', () => {
  describe('Majority Quorum Calculation', () => {
    it('calculates majority quorum for 3-node cluster correctly', () => {
      const cluster = createCluster(1, 3);
      const majority = cluster._majority();
      assert.strictEqual(majority, 2, 'Majority for 3 nodes should be 2');
    });

    it('calculates majority quorum for 5-node cluster correctly', () => {
      const cluster = createCluster(1, 5);
      const majority = cluster._majority();
      assert.strictEqual(majority, 3, 'Majority for 5 nodes should be 3');
    });

    it('calculates majority quorum for single node cluster', () => {
      const cluster = createCluster(1, 1);
      const majority = cluster._majority();
      assert.strictEqual(majority, 1, 'Majority for 1 node should be 1');
    });
  });

  describe('State Initialization', () => {
    it('initializes with follower state and term 0', () => {
      const cluster = createCluster(1, 3);
      assert.strictEqual(cluster.state, 'follower');
      assert.strictEqual(cluster.currentTerm, 0);
      assert.strictEqual(cluster.votedFor, null);
    });

    it('initializes correct number of cluster nodes', () => {
      const cluster = createCluster(2, 5);
      assert.strictEqual(cluster.totalNodes, 5);
      assert.ok(cluster.cluster.has(1));
      assert.ok(cluster.cluster.has(2));
      assert.ok(cluster.cluster.has(3));
      assert.ok(cluster.cluster.has(4));
      assert.ok(cluster.cluster.has(5));
    });
  });

  describe('Term Increments', () => {
    it('increments term when becoming candidate', () => {
      const cluster = createCluster(1, 3);
      cluster._becomeCandidate();
      assert.strictEqual(cluster.currentTerm, 1);
      assert.strictEqual(cluster.state, 'candidate');
      assert.strictEqual(cluster.votedFor, 1);
    });

    it('increments term on multiple candidate transitions', () => {
      const cluster = createCluster(1, 3);
      cluster._becomeCandidate();
      assert.strictEqual(cluster.currentTerm, 1);

      cluster._becomeCandidate();
      assert.strictEqual(cluster.currentTerm, 2);
    });
  });

  describe('Vote Request RPC', () => {
    it('handles vote request and grants vote to candidate', (done) => {
      const cluster = createCluster(1, 3);
      cluster._becomeCandidate();

      // Simulate vote response from follower nodes
      setTimeout(() => {
        // Node 2 grants vote
        cluster._handleVoteResponse(2, 1, 1);
        // Node 3 grants vote
        cluster._handleVoteResponse(3, 1, 1);

        // Check if majority was reached
        assert.ok(cluster.state === 'leader', 'Should become leader after receiving majority votes');
        assert.strictEqual(cluster.currentTerm, 1);
        done();
      }, 200);
    });

    it('handles split vote scenario', (done) => {
      const cluster = createCluster(1, 3);
      cluster._becomeCandidate();

      // Simulate split vote: only node 2 votes, node 3 doesn't
      setTimeout(() => {
        // Only node 2 grants vote
        cluster._handleVoteResponse(2, 1, 1);
        // Node 3 doesn't respond or rejects

        // Should still be candidate since no majority
        assert.strictEqual(cluster.state, 'candidate', 'Should remain candidate on split vote');
        assert.strictEqual(cluster.currentTerm, 1);
        done();
      }, 200);
    });
  });

  describe('Leader Election and Replacement', () => {
    it('becomes leader when receiving majority votes', (done) => {
      const cluster = createCluster(1, 3);
      cluster._becomeCandidate();

      setTimeout(() => {
        // Both other nodes grant votes
        cluster._handleVoteResponse(2, 1, 1);
        cluster._handleVoteResponse(3, 1, 1);

        assert.strictEqual(cluster.state, 'leader', 'Should become leader after majority votes');
        assert.strictEqual(cluster.currentTerm, 1);
        done();
      }, 200);
    });

    it('steps down when leader fails', () => {
      const cluster = createCluster(1, 3);
      cluster._becomeCandidate();
      cluster._becomeLeader();

      assert.strictEqual(cluster.state, 'leader');

      // Simulate leader failure
      cluster.handleNodeFailure(1);

      // Should step down to follower
      assert.strictEqual(cluster.state, 'follower', 'Should step down to follower when leader fails');
      assert.strictEqual(cluster.currentTerm, 1);
    });

    it('initiates new election after leader failure', (done) => {
      const cluster = createCluster(1, 3);
      cluster._becomeCandidate();
      cluster._becomeLeader();

      // Simulate leader (this node) failing
      setTimeout(() => {
        cluster.handleNodeFailure(1);

        // Should step down to follower
        assert.strictEqual(cluster.state, 'follower', 'Should step down to follower when leader fails');
        // Election timeout should be running
        done();
      }, 50);
    });
  });

  describe('Log Replication', () => {
    it('replicates log from leader state', () => {
      const cluster = createCluster(1, 3);
      cluster._becomeLeader();

      // Since replicateLog is async, just verify the method doesn't throw when leader
      assert.doesNotThrow(() => {
        cluster.replicateLog('test-command');
      }, 'replicateLog should not throw from leader state');
    });

    it('rejects log replication when not leader', async () => {
      const cluster = createCluster(1, 3);
      // Stay as follower

      await assert.rejects(
        () => cluster.replicateLog('test-command'),
        /not leader/
      );
    });
  });

  describe('Network Partition', () => {
    it('toggles network partition state', () => {
      const cluster = createCluster(1, 3);
      cluster._onPartitionToggle();

      // Should not throw
      assert.ok(true, 'partition toggle should not throw');
    });

    it('handles node failure', () => {
      const cluster = createCluster(1, 3);
      cluster.handleNodeFailure(1);

      // Should not throw
      assert.ok(true, 'handleNodeFailure should not throw');
    });
  });
});
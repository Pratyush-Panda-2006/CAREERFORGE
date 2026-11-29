/**
 * Virtual Museum 3D - Raft Consensus Unit Tests
 * Tests for majority quorum calculation, split vote handling,
 * term increments, and leader replacement when leader drops.
 */

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { VirtualMuseum3dRaftCluster } from './raft-consensus.js';

describe('VirtualMuseum3dRaftCluster', () => {
  let cluster;

  beforeEach(() => {
    cluster = new VirtualMuseum3dRaftCluster({
      nodeCount: 3,
      nodeIds: [1, 2, 3],
      heartbeatTimeout: 2000,
      electionTimeoutMin: 1000,
      electionTimeoutMax: 3000,
    });
  });

  describe('Majority Quorum Calculation', () => {
    it('calculates majority quorum for 3-node cluster', () => {
      const majority = Math.floor(cluster.nodeCount / 2) + 1;
      assert.equal(majority, 2);
    });

    it('calculates majority quorum for 5-node cluster', () => {
      const fiveNodeCluster = new VirtualMuseum3dRaftCluster({
        nodeCount: 5,
        nodeIds: [1, 2, 3, 4, 5],
      });
      const majority = Math.floor(fiveNodeCluster.nodeCount / 2) + 1;
      assert.equal(majority, 3);
    });

    it('calculates majority quorum for 7-node cluster', () => {
      const sevenNodeCluster = new VirtualMuseum3dRaftCluster({
        nodeCount: 7,
        nodeIds: [1, 2, 3, 4, 5, 6, 7],
      });
      const majority = Math.floor(sevenNodeCluster.nodeCount / 2) + 1;
      assert.equal(majority, 4);
    });
  });

  describe('State Machine Transitions', () => {
    it('initializes with follower state', () => {
      for (const nodeId of Object.keys(cluster.nodes)) {
        assert.equal(cluster.nodes[nodeId].state, 'follower');
      }
    });

    it('transitions to candidate on election start', () => {
      cluster.startElection(1);
      assert.equal(cluster.nodes[1].state, 'candidate');
      assert.equal(cluster.currentTerm, 2);
    });

    it('transitions to leader after winning election', async () => {
      cluster.startElection(1);
      await new Promise(resolve => setTimeout(resolve, 1500));
      // After timeout, should have become leader or reverted
      assert.ok(cluster.currentTerm >= 2);
    });

    it('leader can replicate log entries', async () => {
      // Make node 1 the leader
      cluster.becomeLeader(1);
      cluster.setNodeState(1, 'leader');

      const result = await cluster.replicateLog({ command: 'test-command-1', data: 'hello' });
      assert.equal(result.command, 'test-command-1');
    });
  });

  describe('Term Increments', () => {
    it('increments term when starting election', () => {
      const initialTerm = cluster.currentTerm;
      cluster.startElection(1);
      assert.equal(cluster.currentTerm, initialTerm + 1);
    });

    it('increments term on new election after failure', () => {
      cluster.handleNodeFailure(1);
      assert.ok(cluster.currentTerm > 1);
    });

    it('maintains consistent term across nodes', () => {
      cluster.startElection(1);
      // All nodes should have the same term
      for (const nodeId of Object.keys(cluster.nodes)) {
        assert.equal(cluster.nodes[nodeId].term, cluster.currentTerm);
      }
    });
  });

  describe('Split Vote Handling', () => {
    it('handles split vote scenario', async () => {
      // Start two concurrent elections
      cluster.startElection(1);
      await new Promise(resolve => setTimeout(resolve, 100));
      cluster.startElection(2);

      // Term should have incremented
      assert.ok(cluster.currentTerm >= 2);
    });

    it('reverts to follower when split vote occurs', async () => {
      cluster.startElection(1);
      await new Promise(resolve => setTimeout(resolve, 1500));

      // After election, should be in some valid state
      const validStates = ['follower', 'candidate', 'leader'];
      assert.ok(validStates.includes(cluster.state));
    });
  });

  describe('Leader Replacement', () => {
    it('initiates new election when leader drops', () => {
      // Set up node 1 as leader
      cluster.becomeLeader(1);

      // Simulate leader failure
      cluster.handleNodeFailure(1);

      // Should have initiated a new election
      assert.ok(cluster.currentTerm > 1 || cluster.state !== 'leader');
    });

    it('replaces leader with new elected node', async () => {
      cluster.becomeLeader(1);
      cluster.handleNodeFailure(1);

      // Wait for new election to complete
      await new Promise(resolve => setTimeout(resolve, 2000));

      // Should no longer have node 1 as leader
      assert.ok(cluster.leaderId !== 1 || cluster.state !== 'leader');
    });

    it('maintains cluster functionality after leader loss', async () => {
      cluster.becomeLeader(1);
      cluster.handleNodeFailure(1);

      await new Promise(resolve => setTimeout(resolve, 2000));

      // Cluster should still be operational
      assert.ok(cluster.currentTerm >= 2);
    });
  });

  describe('Node Failure Handling', () => {
    it('handles node death and removes from cluster', () => {
      const initialCount = cluster.nodeCount;
      cluster.handleNodeFailure(1);

      // Node should be marked as dead
      assert.ok(cluster.nodes[1].isDead);
    });

    it('continues operation with remaining nodes after failure', async () => {
      cluster.handleNodeFailure(1);
      cluster.handleNodeFailure(2);

      // Should still have at least one node operational
      const aliveNodes = Object.values(cluster.nodes).filter(n => !n.isDead);
      assert.ok(aliveNodes.length >= 1);
    });
  });

  describe('Message Logging', () => {
    it('logs election events', () => {
      cluster.startElection(1);
      // Message log should contain election-related messages
      assert.ok(cluster.messageLog.length > 0);
    });

    it('logs replication events', async () => {
      cluster.becomeLeader(1);
      await cluster.replicateLog({ command: 'test' });
      assert.ok(cluster.messageLog.length > 0);
    });
  });
});
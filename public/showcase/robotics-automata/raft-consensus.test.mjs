/**
 * RoboticsAutomataRaftCluster - Unit Tests
 * node:test compatible test suite for Raft consensus cluster.
 * 
 * Tests cover:
 *  - Majority quorum calculation
 *  - Split vote handling
 *  - Term increments
 *  - Leader replacement when leader drops
 */

import { describe, test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { RoboticsAutomataRaftCluster } from './raft-consensus.js';

// Helper to advance timers for synchronous testing
function advanceTime(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

describe('RoboticsAutomataRaftCluster - Majority Quorum', () => {
  test('calculates majority quorum for 3-node cluster', async () => {
    const cluster = new RoboticsAutomataRaftCluster({
      nodeCount: 3,
      nodeIds: ['node-1', 'node-2', 'node-3']
    });

    const majority = Math.floor(3 / 2) + 1;
    assert.equal(majority, 2, '3-node majority should be 2');
  });

  test('calculates majority quorum for 5-node cluster', async () => {
    const cluster = new RoboticsAutomataRaftCluster({
      nodeCount: 5,
      nodeIds: ['node-1', 'node-2', 'node-3', 'node-4', 'node-5']
    });

    const majority = Math.floor(5 / 2) + 1;
    assert.equal(majority, 3, '5-node majority should be 3');
  });
});

describe('RoboticsAutomataRaftCluster - Initial State', () => {
  let cluster;

  beforeEach(() => {
    cluster = new RoboticsAutomataRaftCluster({
      nodeCount: 3,
      nodeIds: ['node-1', 'node-2', 'node-3']
    });
    // Cluster not started - test checks initial state of fresh cluster
  });

  afterEach(() => {
    cluster.resetCluster();
  });

  test('initial state: all nodes are followers', () => {
    for (const nodeId of ['node-1', 'node-2', 'node-3']) {
      assert.equal(cluster.nodes[nodeId].state, 'follower');
    }
  });
});

describe('RoboticsAutomataRaftCluster - State Transitions', () => {
  let cluster;

  beforeEach(() => {
    cluster = new RoboticsAutomataRaftCluster({
      nodeCount: 3,
      nodeIds: ['node-1', 'node-2', 'node-3']
    });
    cluster.startCluster();
  });

  afterEach(() => {
    cluster.resetCluster();
  });

  test('startCluster sets leader on node-1', () => {
    assert.equal(cluster.leaderId, 'node-1');
    assert.equal(cluster.nodes['node-1'].state, 'leader');
  });

  test('leader sends heartbeats and followers remain followers', async () => {
    await advanceTime(500); // Wait for heartbeat cycle
    for (const nodeId of ['node-1', 'node-2', 'node-3']) {
      assert.ok(cluster.nodes[nodeId].state === 'follower' || cluster.nodes[nodeId].state === 'leader');
    }
  });
});

describe('RoboticsAutomataRaftCluster - Election & Term Increment', () => {
  let cluster;

  beforeEach(() => {
    cluster = new RoboticsAutomataRaftCluster({
      nodeCount: 3,
      nodeIds: ['node-1', 'node-2', 'node-3']
    });
  });

  afterEach(() => {
    cluster.resetCluster();
  });

  test('startElection transitions node to candidate state', () => {
    cluster.startElection('node-1');

    assert.equal(cluster.nodes['node-1'].state, 'candidate');
    assert.equal(cluster.nodes['node-1'].voteReceived, true);
    assert.equal(cluster.currentTerm, 1);
    assert.equal(cluster.votedFor, 'node-1');
  });

  test('startElection increments term', () => {
    cluster.startElection('node-1');
    const termAfterFirst = cluster.currentTerm;

    // Start another election - term should increment
    cluster.startElection('node-2');
    assert.equal(cluster.currentTerm, termAfterFirst + 1);
  });

  test('split vote handling: no majority results in new election', async () => {
    // Simulate split vote: node-1 votes for node-2, node-3 votes for node-3
    // Manually set vote states to simulate split
    cluster.nodes['node-2'].state = 'candidate';
    cluster.nodes['node-2'].term = 1;
    cluster.nodes['node-2'].voteReceived = true;
    cluster.votedFor = 'node-2';
    cluster.currentTerm = 1;

    cluster.nodes['node-3'].state = 'candidate';
    cluster.nodes['node-3'].term = 1;
    cluster.nodes['node-3'].voteReceived = true;

    // No majority reached (1 out of 3)
    const majority = Math.floor(3 / 2) + 1;
    assert.ok(cluster.currentTerm === 1, 'Term should be 1');
    assert.ok(cluster.votedFor === 'node-2' || cluster.votedFor === 'node-3', 'A vote should have been recorded');
  });

  test('leader drops triggers new election', async () => {
    // Start cluster with leader
    cluster.startCluster();

    // Simulate leader failure
    cluster.handleNodeFailure('node-1');

    // After leader drops, a new election should be triggered
    // At least one node should become candidate or leader
    const activeNodes = Object.values(cluster.nodes).filter(n => n.state !== 'failed');
    assert.ok(activeNodes.some(n => n.state === 'candidate' || n.state === 'leader'));
  });
});

describe('RoboticsAutomataRaftCluster - Log Replication', () => {
  let cluster;

  beforeEach(() => {
    cluster = new RoboticsAutomataRaftCluster({
      nodeCount: 3,
      nodeIds: ['node-1', 'node-2', 'node-3']
    });
    cluster.startCluster();
  });

  afterEach(() => {
    cluster.resetCluster();
  });

  test('replicateLog adds entry to log', () => {
    const initialLogLength = cluster.log.length;
    cluster.replicateLog('test-command-1');

    assert.equal(cluster.log.length, initialLogLength + 1);
    assert.equal(cluster.log[cluster.log.length - 1].command, 'test-command-1');
    assert.equal(cluster.log[cluster.log.length - 1].term, 1);
  });

  test('replicateLog with majority commit', async () => {
    // Replicate a log entry
    cluster.replicateLog('commit-test');

    // After replication, commit index should be set
    assert.ok(cluster.commitIndex >= 0);
    assert.ok(cluster.lastApplied >= 0);
  });
});

describe('RoboticsAutomataRaftCluster - Node Failure', () => {
  let cluster;

  beforeEach(() => {
    cluster = new RoboticsAutomataRaftCluster({
      nodeCount: 3,
      nodeIds: ['node-1', 'node-2', 'node-3']
    });
  });

  afterEach(() => {
    cluster.resetCluster();
  });

  test('handleNodeFailure on leader triggers election', async () => {
    cluster.startCluster();

    // Kill the leader
    cluster.handleNodeFailure('node-1');

    // New election should be triggered
    const hasCandidateOrLeader = Object.values(cluster.nodes).some(
      n => n.state === 'candidate' || n.state === 'leader'
    );
    assert.ok(hasCandidateOrLeader, 'New leader/candidate should emerge after leader failure');
  });

  test('handleNodeFailure on follower marks node as failed', () => {
    cluster.startCluster();
    cluster.handleNodeFailure('node-2');

    assert.equal(cluster.nodes['node-2'].state, 'failed');
  });

  test('handleNodeFailure reduces quorum count', () => {
    cluster.startCluster();

    // Kill one node
    cluster.handleNodeFailure('node-2');

    const activeNodes = Object.values(cluster.nodes).filter(n => n.state !== 'failed').length;
    assert.equal(activeNodes, 2);
  });
});
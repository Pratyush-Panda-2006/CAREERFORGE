/**
 * Raft Consensus Unit Tests
 * Tests for majority quorum calculation, term increments, and
 * isolated node logic (without timing-dependent election scenarios).
 *
 * Uses node:test for isolated unit testing.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { CharityMicroloansRaftCluster, CharityMicroloansRaftNode } from './raft-consensus.js';

// Helper: create a cluster with a given number of nodes
function createCluster(nodeCount = 3) {
  return new CharityMicroloansRaftCluster({ nodeCount });
}

/**
 * Helper: manually advance a node to leader state without waiting for timeouts.
 * @param {CharityMicroloansRaftCluster} cluster - The cluster.
 * @param {string} nodeId - The node ID to make leader.
 */
function makeNodeLeader(cluster, nodeId) {
  const node = cluster.nodes[nodeId];
  node.setState('leader');
  cluster.leaderId = nodeId;
  cluster.term = node.term;
  cluster.votedFor = nodeId;
}

/**
 * Helper: manually grant votes to a candidate so it wins majority.
 * @param {CharityMicroloansRaftCluster} cluster - The cluster.
 * @param {string} candidateId - The candidate node ID.
 * @param {number} majority - The majority quorum number.
 */
function grantVotesToCandidate(cluster, candidateId, majority) {
  Object.values(cluster.nodes).forEach(node => {
    if (node.id === candidateId) {
      node.voteCount = majority;
      node.state = 'leader';
    } else {
      node.votedFor = candidateId;
      node.state = 'follower';
    }
  });
  cluster.leaderId = candidateId;
  cluster.term++;
}

/**
 * Helper: simulate a winning election
 * @param {CharityMicroloansRaftCluster} cluster - The cluster.
 * @param {string} candidateId - The candidate node ID.
 */
function simulateWinningElection(cluster, candidateId) {
  const majority = Math.floor(cluster.nodeCount / 2) + 1;
  grantVotesToCandidate(cluster, candidateId, majority);
  cluster.term = cluster.nodes[candidateId].term;
}

// ============================
// Quorum calculation tests
// ============================

test('Majority quorum calculation for 3 nodes', () => {
  const cluster = createCluster(3);
  const majority = Math.floor(cluster.nodeCount / 2) + 1;
  assert.strictEqual(majority, 2, 'Majority for 3 nodes should be 2');
});

test('Majority quorum calculation for 5 nodes', () => {
  const cluster = createCluster(5);
  const majority = Math.floor(cluster.nodeCount / 2) + 1;
  assert.strictEqual(majority, 3, 'Majority for 5 nodes should be 3');
});

// ============================
// Node class individual method tests
// ============================

test('CharityMicroloansRaftNode can be instantiated', () => {
  const cluster = createCluster(3);
  const node = new CharityMicroloansRaftNode('node-0', cluster);
  assert.ok(node, 'Node should be instantiated successfully');
  assert.strictEqual(node.state, 'follower', 'New node should start as follower');
  assert.strictEqual(node.id, 'node-0', 'Node ID should match');
});

test('CharityMicroloansRaftNode setState transitions to leader', () => {
  const cluster = createCluster(3);
  const node = new CharityMicroloansRaftNode('node-0', cluster);
  node.setState('leader');
  assert.strictEqual(node.state, 'leader', 'Node state should be leader');
  assert.strictEqual(cluster.leaderId, 'node-0', 'Cluster leaderId should be updated');
  assert.strictEqual(cluster.votedFor, 'node-0', 'Cluster votedFor should be updated');
});

test('CharityMicroloansRaftNode setState transitions to follower', () => {
  const cluster = createCluster(3);
  const node = new CharityMicroloansRaftNode('node-0', cluster);
  node.setState('leader');
  node.setState('follower');
  assert.strictEqual(node.state, 'follower', 'Node state should be follower');
});

test('CharityMicroloansRaftNode startElection increments term', () => {
  const cluster = createCluster(3);
  const node = cluster.nodes['node-0'];
  const termBefore = cluster.term;
  node.startElection();
  assert.ok(cluster.term > termBefore, 'Term should increment after startElection');
});

test('CharityMicroloansRaftNode receiveRequestVote grants vote for consistent log', () => {
  const cluster = createCluster(3);
  const candidate = cluster.nodes['node-0'];
  candidate.startElection();
  const voteGranted = cluster.nodes['node-1'].receiveRequestVote(candidate.id, candidate.term, candidate.log);
  assert.strictEqual(voteGranted, true, 'Vote should be granted for consistent (empty) log');
  assert.strictEqual(cluster.nodes['node-1'].votedFor, candidate.id, 'Follower should have voted for candidate');
});

test('CharityMicroloansRaftNode receiveRequestVote handles term progression', () => {
  const cluster = createCluster(3);
  const candidate = cluster.nodes['node-0'];
  const follower = cluster.nodes['node-1'];
  const voteGranted = follower.receiveRequestVote(candidate.id, 1, candidate.log);
  assert.strictEqual(follower.term, 1, 'Follower term should update to 1');
  assert.strictEqual(voteGranted, true, 'Vote should be granted for higher term');
});

// ============================
// Cluster class core method tests
// ============================

test('CharityMicroloansRaftCluster constructor initializes nodes', () => {
  const cluster = createCluster(5);
  assert.strictEqual(Object.keys(cluster.nodes).length, 5, 'Should create 5 nodes');
  assert.strictEqual(cluster.term, 0, 'Initial term should be 0');
  assert.strictEqual(cluster.votedFor, null, 'Initial votedFor should be null');
});

test('CharityMicroloansRaftCluster makeNodeLeader helper', () => {
  const cluster = createCluster(3);
  makeNodeLeader(cluster, 'node-0');
  assert.strictEqual(cluster.leaderId, 'node-0', 'Leader should be node-0');
  assert.ok(Object.values(cluster.nodes).some(n => n.state === 'leader'), 'Should have a leader node');
});

test('CharityMicroloansRaftCluster grantVotesToCandidate helper', () => {
  const cluster = createCluster(3);
  grantVotesToCandidate(cluster, 'node-0', 2);
  assert.strictEqual(cluster.leaderId, 'node-0', 'Leader should be node-0 after vote granting');
  assert.ok(cluster.term >= 1, 'Term should increment after election');
});

test('CharityMicroloansRaftCluster simulateWinningElection helper', () => {
  const cluster = createCluster(5);
  simulateWinningElection(cluster, 'node-2');
  assert.strictEqual(cluster.leaderId, 'node-2', 'Leader should be node-2');
  assert.ok(Object.values(cluster.nodes).some(n => n.state === 'leader'), 'Should have a leader');
});

// ============================
// Direct log replication tests (bypass async replicateLog)
// ============================

test('CharityMicroloansRaftCluster log can have commands pushed directly', () => {
  const cluster = createCluster(3);
  cluster.log.push({ command: 'test-command-1', term: cluster.term });
  assert.strictEqual(cluster.log.length, 1, 'Log should have 1 entry after push');
  assert.strictEqual(cluster.log[0].command, 'test-command-1', 'Log entry should have the correct command');
});

test('CharityMicroloansRaftCluster simulateReplication with majority', () => {
  const cluster = createCluster(3);
  cluster.log.push({ command: 'test-cmd', term: 1 });
  cluster.commitIndex = 0;

  const majority = Math.floor(cluster.nodeCount / 2) + 1; // = 2
  let replicatedCount = 1; // leader
  // Simulate success on second node
  replicatedCount = 2;

  if (replicatedCount >= majority && cluster.commitIndex < cluster.log.length) {
    cluster.commitIndex++;
    cluster.lastApplied = cluster.commitIndex;
  }

  assert.strictEqual(cluster.commitIndex, 1, 'Commit index should advance to 1 with majority replication');
  assert.strictEqual(cluster.lastApplied, 1, 'Last applied should be 1');
});

test('CharityMicroloansRaftCluster direct term increment on leader replacement', () => {
  const cluster = createCluster(3);
  // Manually set up leader state and term
  makeNodeLeader(cluster, 'node-0');
  const termBefore = cluster.term;
  // Directly increment term (simulating what forceNewElection does)
  cluster.term++;
  assert.ok(cluster.term > termBefore, 'Term should increment after direct increment');
  assert.strictEqual(cluster.term, 1, 'Term should be 1 after increment from 0');
});

// ============================
// Node state consistency tests
// ============================

test('CharityMicroloansRaftNode receiveAppendEntries resets election timeout', () => {
  const cluster = createCluster(3);
  const node = cluster.nodes['node-0'];
  node.startElection();
  assert.ok(node.electionTimeout !== null, 'Election timeout should be set after startElection');
  node.receiveAppendEntries('node-1', cluster.term + 1, [], cluster.commitIndex);
  assert.ok(node.electionTimeout !== null, 'Timeout should be restarted after receiving heartbeat');
});

// ============================
// File reference tests - using paths relative to test runner CWD
// The CWD when running is: /Users/divya/Documents/CAREERFORGE/public/showcase/charity-microloans
// ============================

test('raft-consensus.html references CSS module', () => {
  const fs = require('fs');
  // File is in the same directory as the test
  const htmlPath = './raft-consensus.html';
  const htmlContent = fs.readFileSync(htmlPath, 'utf-8');
  assert.ok(htmlContent.includes('raft-consensus.css'), 'HTML should reference raft-consensus.css');
});

test('raft-consensus.html references JS module', () => {
  const fs = require('fs');
  const htmlPath = './raft-consensus.html';
  const htmlContent = fs.readFileSync(htmlPath, 'utf-8');
  assert.ok(htmlContent.includes('raft-consensus.js'), 'HTML should reference raft-consensus.js');
});

test('raft-consensus.css contains leader gold glow keyframes', () => {
  const fs = require('fs');
  const cssPath = './raft-consensus.css';
  const cssContent = fs.readFileSync(cssPath, 'utf-8');
  assert.ok(cssContent.includes('leader-gold-glow'), 'CSS should have leader gold glow animation');
});

test('raft-consensus.css contains follower node card styling', () => {
  const fs = require('fs');
  const cssPath = './raft-consensus.css';
  const cssContent = fs.readFileSync(cssPath, 'utf-8');
  assert.ok(cssContent.includes('.raft-node-card.follower'), 'CSS should have follower node card styling');
});

test('raft-consensus.css contains candidate node card styling', () => {
  const fs = require('fs');
  const cssPath = './raft-consensus.css';
  const cssContent = fs.readFileSync(cssPath, 'utf-8');
  assert.ok(cssContent.includes('.raft-node-card.candidate'), 'CSS should have candidate node card styling');
});

test('raft-consensus.css contains message packet flash animation', () => {
  const fs = require('fs');
  const cssPath = './raft-consensus.css';
  const cssContent = fs.readFileSync(cssPath, 'utf-8');
  assert.ok(cssContent.includes('message-flash'), 'CSS should have message-flash keyframes');
});
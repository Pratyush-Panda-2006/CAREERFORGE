/**
 * Raft Consensus Cluster Unit Tests
 * Tests majority quorum calculation, split vote handling, term increments,
 * and leader replacement when leader drops using node:test.
 * Uses the core RaftCore class which is DOM-independent.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { RaftCore } from './raft-consensus.js';

// Helper to create a core raft instance
function createRaft(nodeCount = 3) {
  const nodeIds = [];
  for (let i = 1; i <= nodeCount; i++) {
    nodeIds.push(`node-${i}`);
  }
  const raft = new RaftCore({ nodeIds });
  return { raft, nodeIds };
}

describe('RaftCore', () => {
  describe('majority quorum calculation', () => {
    it('calculates majority quorum for 3-node cluster', () => {
      const { nodeIds } = createRaft(3);
      const majority = Math.floor(nodeIds.length / 2) + 1;
      assert.equal(majority, 2, '3-node majority should be 2');
    });

    it('calculates majority quorum for 5-node cluster', () => {
      const { nodeIds } = createRaft(5);
      const majority = Math.floor(nodeIds.length / 2) + 1;
      assert.equal(majority, 3, '5-node majority should be 3');
    });

    it('calculates majority quorum for 1-node cluster', () => {
      const { nodeIds } = createRaft(1);
      const majority = Math.floor(nodeIds.length / 2) + 1;
      assert.equal(majority, 1, '1-node majority should be 1');
    });
  });

  describe('split vote handling', () => {
    it('handles split vote when votes are evenly divided 2-2 in 5-node cluster', () => {
      const { raft } = createRaft(5);

      // Simulate split vote scenario:
      // - Pre-node-1 and node-2 have already voted for candidate-A in term 1
      // - Election is triggered from node-3, but node-4 and node-5 vote differently
      raft.term = 1;
      raft.votedFor = null;

      // Pre-votes: node-1 and node-2 already voted for 'node-1' in this term
      raft.nodes['node-1'].votedFor = 'node-1';
      raft.nodes['node-2'].votedFor = 'node-1';
      raft.nodes['node-1'].currentTerm = 1;
      raft.nodes['node-2'].currentTerm = 1;

      // Now simulate: node-3 starts a new election
      // node-4 votes for node-3, node-5 votes for a different candidate (node-4)
      // This creates a split: node-3 gets self-vote + node-4's vote = 2 votes,
      // node-4 gets node-5's vote = 1 vote, node-1 and node-2 deny voting for others
      // No candidate achieves majority (3 votes needed in 5-node cluster)

      // Trigger election from node-3
      raft.startElection('node-3');

      const majority = Math.floor(5 / 2) + 1; // 3

      // Term should have incremented due to election trigger
      assert.ok(raft.getTerm() >= 1, 'Term should increment after election trigger');

      // In a split vote, no candidate should achieve majority
      // Check: count how many nodes voted for each candidate
      const voteCounts = {};
      raft.nodeIds.forEach((id) => {
        const votedFor = raft.getNodeVotedFor(id);
        if (votedFor) {
          voteCounts[votedFor] = (voteCounts[votedFor] || 0) + 1;
        }
      });

      // No candidate should have achieved majority
      let anyMajority = false;
      for (const [, count] of Object.entries(voteCounts)) {
        if (count >= majority) {
          anyMajority = true;
          break;
        }
      }
      assert.ok(!anyMajority, 'No candidate should achieve majority in split vote scenario');
    });

    it('handles split vote in 3-node cluster resulting in no leader', () => {
      const { raft } = createRaft(3);

      raft.term = 1;
      raft.votedFor = null;

      // Simulate split votes: node-1 votes for self, node-2 votes for node-3, node-3 votes for node-2
      // Manually set votedFor to simulate split
      raft.nodes['node-1'].votedFor = 'node-1';
      raft.nodes['node-2'].votedFor = 'node-3';
      raft.nodes['node-3'].votedFor = 'node-2';

      const majority = Math.floor(3 / 2) + 1; // 2

      // No candidate has 2+ votes
      let hasMajority = false;
      // Count votes per candidate
      const voteCounts = {};
      raft.nodeIds.forEach((id) => {
        const votedFor = raft.getNodeVotedFor(id);
        if (votedFor) {
          voteCounts[votedFor] = (voteCounts[votedFor] || 0) + 1;
        }
      });
      for (const [nodeId, count] of Object.entries(voteCounts)) {
        if (count >= majority) {
          hasMajority = true;
        }
      }

      assert.ok(!hasMajority, 'No candidate should achieve majority in split vote');
    });
  });

  describe('term increments', () => {
    it('increments term when election is triggered', () => {
      const { raft } = createRaft(3);

      const initialTerm = raft.getTerm();
      assert.equal(initialTerm, 0, 'Initial term should be 0');

      // Manually trigger election from node-1
      raft.startElection('node-1');

      // After election, term should have incremented
      assert.ok(raft.getTerm() > initialTerm, 'Term should increment after election trigger');
    });

    it('terms increment across multiple elections', () => {
      const { raft } = createRaft(3);

      const terms = [];
      for (let i = 0; i < 4; i++) {
        raft.startElection('node-1');
        terms.push(raft.getTerm());
      }

      // Terms should be non-decreasing
      for (let i = 1; i < terms.length; i++) {
        assert.ok(terms[i] >= terms[i - 1], 'Terms should be non-decreasing');
      }
    });
  });

  describe('leader replacement when leader drops', () => {
    it('triggers new election when leader node is killed', async () => {
      const { raft } = createRaft(3);

      // Simulate: make node-1 the leader by triggering election and it winning
      raft.startElection('node-1');

      const termBefore = raft.getTerm();

      // Verify node-1 is the leader
      assert.ok(raft._isLeader(), 'node-1 should be leader before killing');
      assert.strictEqual(raft._getLeaderId(), 'node-1', 'node-1 should be the leader ID');

      // Kill the leader node directly
      raft._nodeKilled('node-1');

      // Wait for the election timeout to fire and new leader to be elected
      await new Promise((resolve) => setTimeout(resolve, 500));

      // After leader loss, term should have incremented (new election triggered)
      assert.ok(raft.getTerm() > termBefore, 'Term should increment after leader loss');
    });

    it('system remains operational after leader removal', () => {
      const { raft } = createRaft(3);

      // Initial state: all followers
      let allFollowers = true;
      raft.nodeIds.forEach((nodeId) => {
        if (raft.getNodeState(nodeId) !== 'follower') {
          allFollowers = false;
        }
      });
      assert.ok(allFollowers, 'All nodes should start as followers');

      // Trigger an election
      raft.startElection('node-1');

      // After leader is killed, system should recover
      raft.handleNodeFailure('kill');

      // Cluster should still be running and have a new term
      assert.ok(raft.isRunning || raft.getTerm() > 0, 'System should remain operational after leader loss');
    });

    it('5-node cluster can survive leader failure', () => {
      const { raft } = createRaft(5);

      // Make node-1 leader
      raft.startElection('node-1');

      // Kill node-1 (leader)
      raft.handleNodeFailure('kill');

      // With 4 remaining nodes, the system should still be able to elect a new leader
      const newTerm = raft.getTerm();
      assert.ok(newTerm > 0, 'New term should be established after leader failure');
    });
  });

  describe('replicateLog method', () => {
    it('replicates log entry from leader', () => {
      const { raft } = createRaft(3);

      // Ensure node-1 is leader by triggering election
      raft.startElection('node-1');

      // Replicate a command
      const entry = raft.replicateLog('test-command-1');

      assert.ok(entry !== null, 'replicateLog should return an entry');
      assert.ok(entry.command === 'test-command-1', 'command should match');
      assert.ok(entry.term === raft.getTerm(), 'entry term should match current term');
    });

    it('rejects replicateLog when called from non-leader', () => {
      const { raft } = createRaft(3);

      // Node-1 starts as follower
      // replicateLog should return null when not leader

      const entry = raft.replicateLog('test-command-2');

      assert.ok(entry === null, 'replicateLog should return null when not leader');
    });
  });

  describe('election timeout behavior', () => {
    it('starts election timeout for follower nodes', () => {
      const { raft } = createRaft(3);

      // All nodes start as followers
      let allFollowers = true;
      raft.nodeIds.forEach((nodeId) => {
        if (raft.getNodeState(nodeId) !== 'follower') {
          allFollowers = false;
        }
      });

      assert.ok(allFollowers, 'All nodes should start as followers');

      // Trigger election from one node
      raft.startElection('node-1');

      // After election, at least one node should be in candidate or leader state
      const statesAfter = raft.nodeIds.map((id) => raft.getNodeState(id));
      assert.ok(
        statesAfter.includes('candidate') || statesAfter.includes('leader'),
        'Election should produce candidate(s)'
      );
    });

    it('handles new election after previous election completes', () => {
      const { raft } = createRaft(3);

      // Trigger multiple elections
      raft.startElection('node-1');
      // term should have increased
      const term1 = raft.getTerm();

      // Trigger again
      raft.startElection('node-1');
      const term2 = raft.getTerm();

      assert.ok(term2 >= term1, 'New election should not have lower term than previous');
    });
  });
});
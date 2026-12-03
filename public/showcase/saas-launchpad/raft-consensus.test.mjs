import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SaasLaunchpadRaftCluster,
  NODE_STATES
} from './raft-consensus.js';

function seededRng(values) {
  let idx = 0;
  return () => {
    const val = values[idx % values.length];
    idx++;
    return val;
  };
}

test('majority quorum calculation matches floor(N/2) + 1 across cluster sizes', () => {
  const c3 = new SaasLaunchpadRaftCluster({ nodeCount: 3 });
  assert.equal(c3.quorumSize, 2);
  assert.equal(c3.getMajorityCount(), 2);

  const c5 = new SaasLaunchpadRaftCluster({ nodeCount: 5 });
  assert.equal(c5.quorumSize, 3);
  assert.equal(c5.getMajorityCount(), 3);

  const c7 = new SaasLaunchpadRaftCluster({ nodeCount: 7 });
  assert.equal(c7.quorumSize, 4);
  assert.equal(c7.getMajorityCount(), 4);

  // Killing nodes must NOT shrink the quorum requirement (prevents split-brain)
  c5.handleNodeFailure('node-4');
  c5.handleNodeFailure('node-5');
  assert.equal(c5.getMajorityCount(), 3);

  // Killing one more leaves only 2 alive nodes (< 3 quorum), so election cannot succeed
  c5.handleNodeFailure('node-3');
  const failedElection = c5.startElection('node-1');
  assert.equal(failedElection.started, true);
  assert.equal(failedElection.elected, false);
  assert.equal(failedElection.votes, 2);
  assert.equal(c5.getLeader(), null);
});

test('term increments on election and propagates higher terms across peers', () => {
  const cluster = new SaasLaunchpadRaftCluster({ nodeCount: 5 });
  assert.equal(cluster.getCurrentTerm(), 0);

  const res1 = cluster.startElection('node-1');
  assert.equal(res1.elected, true);
  assert.equal(res1.term, 1);
  assert.equal(cluster.getCurrentTerm(), 1);

  let votesForNode1 = 0;
  for (const node of cluster.getNodes()) {
    assert.equal(node.currentTerm, 1);
    if (node.id === 'node-1') {
      assert.equal(node.state, NODE_STATES.LEADER);
      assert.equal(node.votedFor, 'node-1');
      votesForNode1++;
    } else {
      assert.equal(node.state, NODE_STATES.FOLLOWER);
      if (node.votedFor === 'node-1') votesForNode1++;
    }
  }
  assert(votesForNode1 >= cluster.quorumSize, 'Winning leader must have received at least quorum votes');

  // Starting another election increments term again and replaces leader cleanly
  const res2 = cluster.startElection('node-2');
  assert.equal(res2.elected, true);
  assert.equal(res2.term, 2);
  assert.equal(cluster.getCurrentTerm(), 2);
  assert.equal(cluster.getNode('node-2').state, NODE_STATES.LEADER);
  assert.equal(cluster.getNode('node-1').state, NODE_STATES.FOLLOWER);
});

test('split vote handling keeps cluster leaderless until a higher-term election wins', () => {
  const cluster = new SaasLaunchpadRaftCluster({ nodeCount: 5 });

  // 3 simultaneous candidates on a 5-node cluster split the 5 votes (2, 2, 1 < quorum 3)
  const split = cluster.startSimultaneousElections(['node-1', 'node-2', 'node-3']);
  assert.equal(split.splitVote, true);
  assert.equal(split.leaderId, null);
  assert.equal(cluster.getLeader(), null);
  assert.equal(cluster.getCurrentTerm(), 1);

  for (const c of split.candidates) {
    assert.equal(c.state, NODE_STATES.CANDIDATE);
    assert.equal(c.term, 1);
    assert(c.votes < cluster.quorumSize, `Expected candidate ${c.id} votes (${c.votes}) < quorum (${cluster.quorumSize})`);
  }

  // Next election in term 2 resolves the split vote
  const resolved = cluster.startElection('node-2');
  assert.equal(resolved.elected, true);
  assert.equal(resolved.term, 2);
  assert.equal(cluster.getLeader()?.id, 'node-2');
});

test('leader replacement occurs in a higher term when active leader drops', () => {
  // Deterministic timeouts: node-1 times out earliest at 150ms, node-2 at 180ms, others >= 240ms
  const cluster = new SaasLaunchpadRaftCluster({
    nodeCount: 5,
    minElectionTimeout: 150,
    maxElectionTimeout: 300,
    heartbeatInterval: 50,
    rng: seededRng([0.0, 0.2, 0.6, 0.8, 0.9, 0.1, 0.5, 0.7, 0.9])
  });

  // Advance until node-1 times out and wins term 1
  for (let i = 0; i < 6; i++) {
    cluster.tick(30);
  }
  const initialLeader = cluster.getLeader();
  assert.ok(initialLeader, 'Expected an initial leader to be elected via timeout');
  assert.equal(initialLeader.id, 'node-1');
  assert.equal(initialLeader.currentTerm, 1);

  // Drop the active leader
  const dropResult = cluster.handleNodeFailure(initialLeader.id);
  assert.equal(dropResult.wasLeader, true);
  assert.equal(dropResult.alive, false);
  assert.equal(cluster.getNode(initialLeader.id).state, NODE_STATES.OFFLINE);
  assert.equal(cluster.getLeader(), null);

  // Advance simulation clock until a surviving follower times out and replaces the leader
  let replacementLeader = null;
  for (let i = 0; i < 15 && !replacementLeader; i++) {
    cluster.tick(30);
    replacementLeader = cluster.getLeader();
  }

  assert.ok(replacementLeader, 'Expected a surviving node to win replacement election');
  assert.notEqual(replacementLeader.id, initialLeader.id);
  assert.equal(replacementLeader.state, NODE_STATES.LEADER);
  assert(replacementLeader.currentTerm > initialLeader.currentTerm, 'Replacement leader must have higher term');
});

test('network partition blocks minority leader election and reconciles stale leader upon heal', () => {
  const cluster = new SaasLaunchpadRaftCluster({ nodeCount: 5 });
  assert.equal(cluster.startElection('node-1').elected, true); // term 1 leader

  // Isolate [node-1, node-2] into minority partition; [node-3, node-4, node-5] hold majority
  cluster.partitionNodes(['node-1', 'node-2']);

  // Minority cannot elect node-2 (only 2 votes < 3)
  const minorityElection = cluster.startElection('node-2');
  assert.equal(minorityElection.elected, false);
  assert.equal(minorityElection.votes, 2);

  // Majority elects node-3 in term 3
  const majorityElection = cluster.startElection('node-3');
  assert.equal(majorityElection.elected, true);
  assert.equal(majorityElection.votes, 3);
  assert.equal(cluster.getNode('node-3').state, NODE_STATES.LEADER);

  // Heal partition and send heartbeats -> stale node-1 steps down to Follower at term 3
  cluster.healPartition();
  cluster.sendHeartbeats();

  const leaders = cluster.getLeaders();
  assert.equal(leaders.length, 1);
  assert.equal(leaders[0].id, 'node-3');
  assert.equal(cluster.getNode('node-1').state, NODE_STATES.FOLLOWER);
  assert.equal(cluster.getNode('node-1').currentTerm, majorityElection.term);
});

test('log replication commits only with majority quorum and repairs lagging followers', () => {
  const cluster = new SaasLaunchpadRaftCluster({ nodeCount: 5 });

  // Cannot replicate without an elected leader
  const noLeaderRes = cluster.replicateLog('INIT cluster');
  assert.equal(noLeaderRes.accepted, false);
  assert.equal(noLeaderRes.committed, false);

  cluster.startElection('node-1');

  // Replicate with full cluster healthy -> committed across all 5 nodes
  const rep1 = cluster.replicateLog('SET tier=enterprise');
  assert.equal(rep1.accepted, true);
  assert.equal(rep1.committed, true);
  assert.equal(rep1.commitIndex, 1);
  assert.equal(rep1.replicatedCount, 5);
  for (const node of cluster.getNodes()) {
    assert.equal(node.log.length, 1);
    assert.equal(node.commitIndex, 1);
    assert.equal(node.log[0].command, 'SET tier=enterprise');
  }

  // Fail 2 nodes (3 alive = exact quorum of 3) -> replication still commits
  cluster.handleNodeFailure('node-4');
  cluster.handleNodeFailure('node-5');
  const rep2 = cluster.replicateLog('DEPLOY v2.0');
  assert.equal(rep2.accepted, true);
  assert.equal(rep2.committed, true);
  assert.equal(rep2.replicatedCount, 3);
  assert.equal(rep2.commitIndex, 2);
  assert.equal(cluster.getNode('node-4').log.length, 1);

  // Recover node-4 and send heartbeats -> missing entry #2 is repaired and committed
  cluster.recoverNode('node-4');
  cluster.sendHeartbeats();
  assert.equal(cluster.getNode('node-4').log.length, 2);
  assert.equal(cluster.getNode('node-4').log[1].command, 'DEPLOY v2.0');
  assert.equal(cluster.getNode('node-4').commitIndex, 2);

  // Drop 3 nodes (only 2 alive < quorum 3) -> entry stays uncommitted
  cluster.handleNodeFailure('node-3');
  cluster.handleNodeFailure('node-4');
  const rep3 = cluster.replicateLog('UNCOMMITTED_WRITE');
  assert.equal(rep3.accepted, true);
  assert.equal(rep3.committed, false);
  assert.equal(rep3.replicatedCount, 2);
  assert.equal(rep3.commitIndex, 2);
});

test('healthy leader heartbeats prevent spurious follower elections', () => {
  const cluster = new SaasLaunchpadRaftCluster({
    nodeCount: 3,
    minElectionTimeout: 150,
    maxElectionTimeout: 200,
    heartbeatInterval: 40,
    rng: () => 0.0
  });

  cluster.startElection('node-1');
  const termBefore = cluster.getCurrentTerm();

  // Run 10 ticks of 30ms (300ms > maxElectionTimeout); heartbeats every 40ms keep term stable
  for (let i = 0; i < 10; i++) {
    cluster.tick(30);
  }

  assert.equal(cluster.getCurrentTerm(), termBefore);
  assert.equal(cluster.getLeader()?.id, 'node-1');
});

test('validates constructor options, node IDs, and command payloads', () => {
  assert.throws(() => new SaasLaunchpadRaftCluster({ nodeCount: 2 }), RangeError);
  assert.throws(() => new SaasLaunchpadRaftCluster({ heartbeatInterval: 200, minElectionTimeout: 150 }), RangeError);

  const cluster = new SaasLaunchpadRaftCluster({ nodeCount: 3 });
  assert.throws(() => cluster.startElection('node-99'), RangeError);
  assert.throws(() => cluster.handleNodeFailure('unknown'), RangeError);
  assert.throws(() => cluster.replicateLog('   '), TypeError);
  assert.throws(() => cluster.tick(0), RangeError);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { DocsPortalRaftCluster, RAFT_STATES } from './raft-consensus.js';

/**
 * Deterministic pseudo-random generator for reproducible timeout testing.
 */
function createSeededRng(seed = 42) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

test('majority quorum calculation for 3, 5, and 7 node clusters and invalid counts', () => {
  const cluster3 = new DocsPortalRaftCluster(3);
  const cluster5 = new DocsPortalRaftCluster(5);
  const cluster7 = new DocsPortalRaftCluster(7);

  assert.equal(cluster3.getMajorityQuorum(), 2);
  assert.equal(cluster5.getMajorityQuorum(), 3);
  assert.equal(cluster7.getMajorityQuorum(), 4);

  assert.throws(() => new DocsPortalRaftCluster(2), RangeError);
  assert.throws(() => new DocsPortalRaftCluster(10), RangeError);
  assert.throws(() => new DocsPortalRaftCluster(3.5), RangeError);
});

test('cluster initializes all nodes as Followers in Term 0 and increments terms on elections', () => {
  const cluster = new DocsPortalRaftCluster(3, { rng: createSeededRng(7) });

  assert.equal(cluster.currentTerm, 0);
  assert.equal(cluster.getLeader(), null);
  for (const node of cluster.nodes) {
    assert.equal(node.state, RAFT_STATES.FOLLOWER);
    assert.equal(node.currentTerm, 0);
    assert.equal(node.votedFor, null);
  }

  const res1 = cluster.startElection('node-1');
  assert.equal(res1.ok, true);
  assert.equal(res1.elected, true);
  assert.equal(res1.term, 1);
  assert.equal(cluster.currentTerm, 1);
  assert.equal(cluster.getLeader()?.id, 'node-1');

  // New election on another node increments term to 2 and replaces leader
  const res2 = cluster.startElection('node-2');
  assert.equal(res2.ok, true);
  assert.equal(res2.elected, true);
  assert.equal(res2.term, 2);
  assert.equal(cluster.currentTerm, 2);
  assert.equal(cluster.getLeader()?.id, 'node-2');
  assert.equal(cluster.getNode('node-1').state, RAFT_STATES.FOLLOWER);
  assert.equal(cluster.getNode('node-1').currentTerm, 2);
});

test('stale leader steps down when sendHeartbeats discovers a higher term', () => {
  const cluster = new DocsPortalRaftCluster(3, { rng: createSeededRng(11) });
  cluster.startElection('node-1');
  assert.equal(cluster.getLeader()?.id, 'node-1');

  // Simulate node-2 advancing to a higher term (e.g. after partition heal)
  const node2 = cluster.getNode('node-2');
  node2.currentTerm = 5;

  const hb = cluster.sendHeartbeats();
  assert.equal(hb.steppedDown, true);
  assert.equal(cluster.getLeader(), null);
  assert.equal(cluster.getNode('node-1').state, RAFT_STATES.FOLLOWER);
  assert.equal(cluster.getNode('node-1').currentTerm, 5);
  assert.equal(cluster.currentTerm, 5);
});

test('split vote handling prevents premature election and resolves on randomized timeout', () => {
  const cluster = new DocsPortalRaftCluster(5, {
    rng: createSeededRng(99),
    electionTimeoutMin: 150,
    electionTimeoutMax: 300,
    heartbeatIntervalMs: 50,
  });

  // 3 simultaneous candidates in a 5-node cluster split votes 2-2-1 (< quorum 3)
  const split = cluster.runSimultaneousElections(['node-1', 'node-2', 'node-3']);
  assert.equal(split.splitVote, true);
  assert.equal(split.term, 1);
  assert.equal(split.leaderId, null);
  assert.equal(cluster.getLeader(), null);

  for (const cand of split.candidates) {
    assert.equal(cand.state, RAFT_STATES.CANDIDATE);
    assert.ok(cand.votes < cluster.getMajorityQuorum());
  }

  // Advance simulation clock in small increments so one randomized timeout wins
  let elected = null;
  for (let i = 0; i < 20; i += 1) {
    cluster.tick(25);
    elected = cluster.getLeader();
    if (elected) break;
  }

  assert.ok(elected, 'A single leader should emerge after randomized election timeouts');
  assert.ok(cluster.currentTerm >= 2, 'Term should increment for the follow-up election');
});

test('leader replacement occurs cleanly when active leader crashes via handleNodeFailure', () => {
  const cluster = new DocsPortalRaftCluster(5, {
    rng: createSeededRng(123),
    electionTimeoutMin: 150,
    electionTimeoutMax: 300,
    heartbeatIntervalMs: 50,
  });

  cluster.startElection('node-1');
  assert.equal(cluster.getLeader()?.id, 'node-1');
  const initialTerm = cluster.currentTerm;

  const failure = cluster.handleNodeFailure('node-1');
  assert.equal(failure.ok, true);
  assert.equal(failure.wasLeader, true);
  assert.equal(cluster.getNode('node-1').alive, false);
  assert.equal(cluster.getLeader(), null);

  // Advance simulation clock until a surviving follower times out and wins election
  let newLeader = null;
  for (let i = 0; i < 20; i += 1) {
    cluster.tick(25);
    newLeader = cluster.getLeader();
    if (newLeader) break;
  }

  assert.ok(newLeader, 'Surviving nodes must elect a replacement leader');
  assert.notEqual(newLeader.id, 'node-1');
  assert.ok(newLeader.currentTerm > initialTerm, 'Replacement leader must have higher term');

  const hb = cluster.sendHeartbeats();
  assert.equal(hb.ok, true);
  assert.equal(hb.acks, 4); // 4 surviving nodes ack
  assert.equal(hb.dropped, 1); // 1 crashed node dropped
});

test('log replication commits on majority quorum and rejects/pauses under minority partition', () => {
  const cluster = new DocsPortalRaftCluster(5, { rng: createSeededRng(5) });

  // Without leader, replicateLog returns ok: false
  const noLeaderRes = cluster.replicateLog('SET init = true');
  assert.equal(noLeaderRes.ok, false);
  assert.equal(noLeaderRes.committed, false);

  // Elect node-1 as leader in Term 1
  cluster.startElection('node-1');
  const rep1 = cluster.replicateLog('SET api.rate = 100');
  assert.equal(rep1.ok, true);
  assert.equal(rep1.committed, true);
  assert.equal(rep1.index, 1);
  assert.equal(rep1.acks, 5);
  assert.equal(cluster.getNode('node-3').commitIndex, 1);

  // Partition node-1 and node-2 into minority; node-3, node-4, node-5 in majority
  cluster.partitionNetwork(['node-1', 'node-2']);

  // Minority leader cannot reach quorum (2 < 3), so entry #2 stays uncommitted
  const minorityRep = cluster.replicateLog('SET minority.write = stale');
  assert.equal(minorityRep.ok, true);
  assert.equal(minorityRep.committed, false);
  assert.equal(minorityRep.acks, 2);
  assert.equal(cluster.getNode('node-1').commitIndex, 1);

  // Majority partition elects node-3 in Term 2 and commits a new entry at index 2
  const majorityElection = cluster.startElection('node-3');
  assert.equal(majorityElection.elected, true);
  assert.equal(cluster.getLeader()?.id, 'node-3');

  const majorityRep = cluster.replicateLog('SET majority.write = valid');
  assert.equal(majorityRep.ok, true);
  assert.equal(majorityRep.committed, true);
  assert.equal(majorityRep.acks, 3);
  assert.equal(cluster.getNode('node-3').commitIndex, 2);

  // Heal partition: node-1 steps down and reconciles its conflicting uncommitted entry
  cluster.healPartition();
  assert.equal(cluster.getNode('node-1').state, RAFT_STATES.FOLLOWER);
  assert.equal(cluster.getNode('node-1').currentTerm, 2);
  assert.equal(cluster.getNode('node-1').commitIndex, 2);
  assert.equal(cluster.getNode('node-1').log[1].command, 'SET majority.write = valid');
  assert.equal(cluster.getNode('node-1').log[1].committed, true);
});

test('Raft §5.4.1 log up-to-date check denies votes to candidates with stale logs', () => {
  const cluster = new DocsPortalRaftCluster(3, { rng: createSeededRng(17) });
  cluster.startElection('node-1');
  cluster.replicateLog('COMMITTED_ENTRY_1');

  // Isolate node-3 before node-1 appends a second entry
  cluster.toggleNodePartition('node-3');
  cluster.replicateLog('ENTRY_2_ON_MAJORITY');

  // Leader crashes before partition heals; node-3 retains stale log length 1 vs node-2's length 2
  cluster.handleNodeFailure('node-1');
  cluster.healPartition();

  // Node-3 starts election with stale log; node-2 must deny vote (only 1 vote < quorum 2)
  const staleElection = cluster.startElection('node-3');
  assert.equal(staleElection.elected, false);
  assert.equal(staleElection.votes, 1);
  assert.equal(cluster.getNode('node-2').votedFor, null);

  // Node-2 starts election with up-to-date log and wins node-3's vote
  const freshElection = cluster.startElection('node-2');
  assert.equal(freshElection.elected, true);
  assert.equal(freshElection.votes, 2);
  assert.equal(cluster.getLeader()?.id, 'node-2');
});

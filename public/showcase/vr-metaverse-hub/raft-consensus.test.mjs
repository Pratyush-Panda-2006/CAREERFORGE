import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { VrMetaverseHubRaftCluster, NODE_STATES } from './raft-consensus.js';

describe('VrMetaverseHubRaftCluster', () => {
  it('calculates strict majority quorum for 3-node and 5-node clusters', () => {
    const cluster3 = new VrMetaverseHubRaftCluster({ nodeCount: 3 });
    assert.equal(cluster3.getQuorumSize(), 2);

    const cluster5 = new VrMetaverseHubRaftCluster({ nodeCount: 5 });
    assert.equal(cluster5.getQuorumSize(), 3);

    // When 3 of 5 nodes drop, only 2 remain (< quorum 3) -> election must fail
    cluster5.handleNodeFailure('node-3');
    cluster5.handleNodeFailure('node-4');
    cluster5.handleNodeFailure('node-5');

    const res = cluster5.startElection('node-1');
    assert.equal(res.elected, false);
    assert.equal(res.votes, 2);
    assert.equal(res.quorum, 3);
    assert.equal(cluster5.getLeader(), null);
  });

  it('increments terms on elections and steps down stale leaders on discovering higher terms', () => {
    const cluster = new VrMetaverseHubRaftCluster({ nodeCount: 5 });
    assert.equal(cluster.getCurrentTerm(), 0);

    const election1 = cluster.startElection('node-1');
    assert.equal(election1.elected, true);
    assert.equal(election1.term, 1);
    assert.equal(cluster.getCurrentTerm(), 1);
    assert.equal(cluster.getLeader().id, 'node-1');

    // Isolate node-1 into minority partition ['node-1', 'node-2']
    // Majority partition ['node-3', 'node-4', 'node-5'] elects node-3 in term 2
    cluster.setPartition(true, ['node-1', 'node-2']);
    const election2 = cluster.startElection('node-3');
    assert.equal(election2.elected, true);
    assert.equal(election2.term, 2);
    assert.equal(cluster.getNode('node-3').state, NODE_STATES.LEADER);

    // Heal partition and broadcast heartbeats: node-1 sees higher term 2 and steps down to Follower
    cluster.setPartition(false);
    cluster.sendHeartbeats();
    assert.equal(cluster.getNode('node-1').state, NODE_STATES.FOLLOWER);
    assert.equal(cluster.getNode('node-1').currentTerm, 2);
    assert.equal(cluster.getLeader().id, 'node-3');
  });

  it('handles split votes without electing a leader and resolves in the next term', () => {
    const cluster = new VrMetaverseHubRaftCluster({ nodeCount: 5 });

    // 3 simultaneous candidates in term 1 split 5 votes -> no candidate achieves quorum of 3
    const split = cluster.triggerSimultaneousElections(['node-1', 'node-2', 'node-3']);
    assert.equal(split.elected, false);
    assert.equal(split.splitVote, true);
    assert.equal(split.leaderId, null);
    assert.equal(cluster.getLeader(), null);
    assert.equal(cluster.getCurrentTerm(), 1);

    // Next election in term 2 with single candidate wins majority quorum
    const resolved = cluster.startElection('node-2');
    assert.equal(resolved.elected, true);
    assert.equal(resolved.term, 2);
    assert.ok(resolved.votes >= 3);
    assert.equal(cluster.getLeader().id, 'node-2');
  });

  it('elects a replacement leader when the current leader drops', () => {
    const cluster = new VrMetaverseHubRaftCluster({ nodeCount: 5 });

    const first = cluster.startElection('node-1');
    assert.equal(first.elected, true);
    assert.equal(cluster.getLeader().id, 'node-1');

    // Leader drops offline
    const failure = cluster.handleNodeFailure('node-1');
    assert.equal(failure.wasLeader, true);
    assert.equal(failure.alive, false);
    assert.equal(cluster.getLeader(), null);

    // Surviving node triggers election in term 2 and successfully replaces the dropped leader
    const replacement = cluster.startElection('node-4');
    assert.equal(replacement.elected, true);
    assert.equal(replacement.term, 2);
    assert.equal(replacement.leaderId, 'node-4');
    assert.equal(cluster.getLeader().id, 'node-4');
  });

  it('replicates and commits logs only when a majority quorum acknowledges', () => {
    const cluster = new VrMetaverseHubRaftCluster({ nodeCount: 5 });
    cluster.startElection('node-1');

    const rep1 = cluster.replicateLog('SPATIAL_SYNC realm=OasisCore x=100.5');
    assert.equal(rep1.success, true);
    assert.equal(rep1.committed, true);
    assert.equal(rep1.commitIndex, 1);
    assert.equal(rep1.replicatedCount, 5);

    for (const node of cluster.nodes) {
      assert.equal(node.commitIndex, 1);
      assert.equal(node.log.length, 1);
      assert.equal(node.log[0].command, 'SPATIAL_SYNC realm=OasisCore x=100.5');
      assert.equal(node.log[0].committed, true);
    }

    // Partition leader node-1 into minority ['node-1', 'node-2']
    // Command cannot achieve quorum of 3 and remains uncommitted
    cluster.setPartition(true, ['node-1', 'node-2']);
    const repMinority = cluster.replicateLog('AVATAR_SPAWN id=Valkyrie');
    assert.equal(repMinority.success, true);
    assert.equal(repMinority.committed, false);
    assert.equal(repMinority.replicatedCount, 2);
    assert.equal(cluster.getNode('node-1').commitIndex, 1);

    // Heal partition and send heartbeats: entry replicates to majority and commits
    cluster.setPartition(false);
    cluster.sendHeartbeats();
    assert.equal(cluster.getNode('node-1').commitIndex, 2);
    assert.equal(cluster.getNode('node-5').commitIndex, 2);
    assert.equal(cluster.getNode('node-5').log[1].command, 'AVATAR_SPAWN id=Valkyrie');
  });

  it('triggers election timeouts via tick() when leader stops sending heartbeats', () => {
    const cluster = new VrMetaverseHubRaftCluster({
      nodeCount: 3,
      minElectionTimeout: 100,
      maxElectionTimeout: 150,
      randomFn: () => 0.5
    });

    // Advance time past 125ms timeout -> triggers candidate election and elects leader
    const tickRes = cluster.tick(130);
    assert.ok(tickRes.electionsTriggered.length >= 1);
    assert.ok(cluster.getLeader() !== null);
    assert.ok(cluster.getCurrentTerm() >= 1);
  });

  it('reconciles conflicting uncommitted logs and catches up recovered nodes', () => {
    const cluster = new VrMetaverseHubRaftCluster({ nodeCount: 5 });
    cluster.startElection('node-1');

    // Isolate node-1 in minority and append uncommitted term-1 entry
    cluster.setPartition(true, ['node-1']);
    const uncommitted = cluster.replicateLog('UNCOMMITTED_SPATIAL_CMD');
    assert.equal(uncommitted.committed, false);

    // Majority (node-2, node-3, node-4) elects node-3 in term 2 and commits while node-5 is down
    cluster.handleNodeFailure('node-5');
    const newElection = cluster.startElection('node-3');
    assert.equal(newElection.elected, true);
    const committed = cluster.replicateLog('COMMITTED_TERM2_CMD');
    assert.equal(committed.committed, true);

    // Heal partition and recover node-5
    cluster.setPartition(false);
    cluster.recoverNode('node-5');
    cluster.sendHeartbeats();

    // Node-1 stepped down and reconciled log
    assert.equal(cluster.getNode('node-1').state, NODE_STATES.FOLLOWER);
    assert.equal(cluster.getNode('node-1').log.length, 1);
    assert.equal(cluster.getNode('node-1').log[0].command, 'COMMITTED_TERM2_CMD');
    assert.equal(cluster.getNode('node-5').log.length, 1);
    assert.equal(cluster.getNode('node-5').commitIndex, 1);
  });

  it('validates cluster constructor options and bounds', () => {
    assert.throws(() => new VrMetaverseHubRaftCluster({ nodeCount: 0 }), /RangeError/);
    assert.throws(() => new VrMetaverseHubRaftCluster({ nodeCount: -1 }), /RangeError/);
    assert.throws(() => new VrMetaverseHubRaftCluster({ nodeCount: 3.5 }), /RangeError/);
    assert.throws(() => new VrMetaverseHubRaftCluster({ minElectionTimeout: 300, maxElectionTimeout: 100 }), /Error/);
  });

  it('handles offline node edge cases and recovery', () => {
    const cluster = new VrMetaverseHubRaftCluster({ nodeCount: 3 });
    const failRes = cluster.handleNodeFailure('node-1');
    assert.equal(failRes.alive, false);
    assert.equal(failRes.wasLeader, false);

    // Starting election on offline node fails gracefully
    const electionRes = cluster.startElection('node-1');
    assert.equal(electionRes.elected, false);
    assert.equal(electionRes.reason, 'NODE_OFFLINE');

    // Recover node restores it to alive Follower
    const recoverRes = cluster.recoverNode('node-1');
    assert.equal(recoverRes.alive, true);
    assert.equal(cluster.getNode('node-1').alive, true);
    assert.equal(cluster.getNode('node-1').state, NODE_STATES.FOLLOWER);
  });

  it('handles empty commands and replication without active leader', () => {
    const cluster = new VrMetaverseHubRaftCluster({ nodeCount: 3 });
    // No leader elected yet
    const noLeaderRes = cluster.replicateLog('AVATAR_CMD');
    assert.equal(noLeaderRes.success, false);
    assert.equal(noLeaderRes.reason, 'NO_LEADER');

    cluster.startElection('node-1');
    // Empty command is rejected
    const emptyRes = cluster.replicateLog('   ');
    assert.equal(emptyRes.success, false);
    assert.equal(emptyRes.reason, 'EMPTY_COMMAND');
  });

  it('validates getNode error handling and getStateSnapshot structure', () => {
    const cluster = new VrMetaverseHubRaftCluster({ nodeCount: 3 });
    assert.throws(() => cluster.getNode('node-999'), /Node not found/);

    const snapshot = cluster.getStateSnapshot();
    assert.equal(snapshot.nodeCount, 3);
    assert.equal(snapshot.quorumSize, 2);
    assert.equal(snapshot.currentTerm, 0);
    assert.equal(snapshot.leaderId, null);
    assert.equal(snapshot.partitioned, false);
    assert.equal(snapshot.nodes.length, 3);
    assert.ok(Array.isArray(snapshot.recentRpc));
  });

  it('toggles network partition states correctly', () => {
    const cluster = new VrMetaverseHubRaftCluster({ nodeCount: 5 });
    assert.equal(cluster.partitioned, false);

    const pState1 = cluster.togglePartition();
    assert.equal(pState1, true);
    assert.equal(cluster.partitioned, true);
    assert.equal(cluster.getNode('node-1').partitionGroup, 1);
    assert.equal(cluster.getNode('node-3').partitionGroup, 0);

    const pState2 = cluster.togglePartition();
    assert.equal(pState2, false);
    assert.equal(cluster.partitioned, false);
    assert.equal(cluster.getNode('node-1').partitionGroup, 0);
  });
});

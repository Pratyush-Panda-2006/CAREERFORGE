import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RenewableMicrogridRaftCluster,
  NodeRole,
  NodeStatus
} from './raft-consensus.js';

test('RenewableMicrogridRaftCluster Engine', async (t) => {

  await t.test('Majority Quorum Calculation', () => {
    const cluster5 = new RenewableMicrogridRaftCluster({ nodeCount: 5 });
    assert.equal(cluster5.getMajorityQuorum(), 3, '5-node cluster quorum must be 3');

    const cluster3 = new RenewableMicrogridRaftCluster({ nodeCount: 3 });
    assert.equal(cluster3.getMajorityQuorum(), 2, '3-node cluster quorum must be 2');

    const cluster7 = new RenewableMicrogridRaftCluster({ nodeCount: 7 });
    assert.equal(cluster7.getMajorityQuorum(), 4, '7-node cluster quorum must be 4');
  });

  await t.test('Leader Election with Majority Quorum', () => {
    const cluster = new RenewableMicrogridRaftCluster({ nodeCount: 5 });
    const candidateId = 'node-1';

    // Start election for node-1
    const outcome = cluster.startElection(candidateId);

    assert.equal(outcome.won, true, 'Candidate should win election with all nodes online');
    assert.equal(outcome.leaderId, candidateId, 'Leader ID must match candidate');
    assert.equal(outcome.votes, 5, 'Candidate should receive 5 votes (including self)');
    assert.equal(outcome.term, 1, 'Election term should increment to 1');

    const leaderNode = cluster.getNode(candidateId);
    assert.equal(leaderNode.role, NodeRole.LEADER, 'Node role must be LEADER');
    assert.equal(cluster.getLeader().id, candidateId, 'Cluster leader must be node-1');

    // Followers should recognize node-1 as leader and have term 1
    for (const node of cluster.getNodes()) {
      if (node.id !== candidateId) {
        assert.equal(node.role, NodeRole.FOLLOWER, `${node.id} should be FOLLOWER`);
        assert.equal(node.leaderId, candidateId, `${node.id} should recognize leaderId`);
        assert.equal(node.currentTerm, 1, `${node.id} should be on term 1`);
      }
    }
  });

  await t.test('Term Increments and Stale Term Rejection', () => {
    const cluster = new RenewableMicrogridRaftCluster({ nodeCount: 5 });

    // Initial term is 0
    assert.equal(cluster.getNode('node-1').currentTerm, 0);

    // Election round 1 -> term 1
    const res1 = cluster.startElection('node-1');
    assert.equal(res1.term, 1);
    assert.equal(cluster.getNode('node-1').currentTerm, 1);

    // Another election (e.g. timeout on node-2) -> term 2
    const res2 = cluster.startElection('node-2');
    assert.equal(res2.term, 2);
    assert.equal(cluster.getNode('node-2').currentTerm, 2);

    // Node-1 (previous leader) should have stepped down to follower upon higher term
    assert.equal(cluster.getNode('node-1').role, NodeRole.FOLLOWER);
    assert.equal(cluster.getNode('node-1').currentTerm, 2);
  });

  await t.test('Split Vote Handling and Quorum Failure', () => {
    const cluster = new RenewableMicrogridRaftCluster({ nodeCount: 5 });

    // Partition nodes into minority groups where no group has majority quorum
    // Partition 1: [node-1, node-2] (2 nodes < 3 required quorum)
    // Partition 2: [node-3, node-4] (2 nodes < 3 required quorum)
    // Partition 3: [node-5] (1 node < 3 required quorum)
    cluster.setPartition([
      ['node-1', 'node-2'],
      ['node-3', 'node-4'],
      ['node-5']
    ]);

    // Candidate in partition 1 cannot reach majority quorum
    const res1 = cluster.startElection('node-1');
    assert.equal(res1.won, false, 'Candidate with only 2 votes must fail quorum in 5-node cluster');
    assert.equal(res1.votes, 2, 'Candidate only gets 2 votes from its isolated partition');
    assert.equal(cluster.getLeader(), null, 'No leader should be elected without majority');
    assert.equal(cluster.getNode('node-1').role, NodeRole.CANDIDATE);

    // Candidate in partition 2 also fails quorum
    const res2 = cluster.startElection('node-3');
    assert.equal(res2.won, false, 'Candidate in 2-node partition must fail quorum');
    assert.equal(res2.votes, 2);
    assert.equal(cluster.getLeader(), null);

    // Now heal the network between node-1, node-2, and node-5 to form majority (3 nodes)
    cluster.setPartition([
      ['node-1', 'node-2', 'node-5'],
      ['node-3', 'node-4']
    ]);

    // Next round of election increments term and wins majority
    const retryRes = cluster.startElection('node-1');
    assert.equal(retryRes.won, true, 'Candidate with 3 reachable nodes secures majority quorum');
    assert.equal(retryRes.votes, 3, 'Candidate receives 3 votes');
    assert.equal(cluster.getLeader().id, 'node-1', 'node-1 elected leader of majority partition');
  });

  await t.test('Leader Replacement When Leader Drops / Fails', () => {
    const cluster = new RenewableMicrogridRaftCluster({ nodeCount: 5 });

    // Elect initial leader node-1
    cluster.startElection('node-1');
    assert.equal(cluster.getLeader().id, 'node-1');

    // Simulate catastrophic power inverter failure on leader node-1
    const failureRes = cluster.handleNodeFailure('node-1');
    assert.equal(failureRes.success, true);
    assert.equal(failureRes.wasLeader, true);
    assert.equal(cluster.getNode('node-1').status, NodeStatus.FAILED);
    assert.equal(cluster.getLeader(), null, 'Leader should be null after crash');

    // Remaining alive nodes: 4 (node-2, node-3, node-4, node-5)
    // Election timeout triggers on node-2
    const replaceRes = cluster.startElection('node-2');
    assert.equal(replaceRes.won, true, 'Surviving quorum must elect new leader');
    assert.equal(replaceRes.leaderId, 'node-2', 'node-2 becomes replacement leader');
    assert.equal(replaceRes.votes, 4, 'node-2 gets 4 votes from all surviving nodes');
    assert.equal(cluster.getLeader().id, 'node-2');

    // Ensure the failed node remains offline and unaffected
    assert.equal(cluster.getNode('node-1').status, NodeStatus.FAILED);

    // Recover node-1; it rejoins as a follower acknowledging the new leader
    cluster.recoverNode('node-1');
    assert.equal(cluster.getNode('node-1').status, NodeStatus.ONLINE);
    assert.equal(cluster.getNode('node-1').role, NodeRole.FOLLOWER);

    // Heartbeat from new leader brings recovered node in sync
    cluster.sendHeartbeats('node-2');
    assert.equal(cluster.getNode('node-1').leaderId, 'node-2');
  });

  await t.test('Log Replication Commit Cycle and State Machine Update', () => {
    const cluster = new RenewableMicrogridRaftCluster({ nodeCount: 5 });
    cluster.startElection('node-1');
    const leader = cluster.getLeader();
    assert.ok(leader);

    // Replicate a microgrid dispatch command
    const dispatchCmd = {
      type: 'DISPATCH_BESS',
      source: 'Central BESS Hub',
      mw: 35,
      frequencyTargetHz: 60.0
    };

    const replResult = cluster.replicateLog(dispatchCmd);
    assert.equal(replResult.success, true);
    assert.equal(replResult.committed, true, 'Log entry should be committed by majority quorum');
    assert.equal(replResult.entry.index, 1);
    assert.equal(replResult.entry.term, 1);
    assert.equal(replResult.quorumAchieved, 5);

    // Leader commit index should be 1
    assert.equal(leader.commitIndex, 1);
    assert.equal(leader.lastApplied, 1);

    // All active followers should have log replicated and committed
    for (const node of cluster.getNodes()) {
      assert.equal(node.log.length, 1, `${node.id} should have 1 log entry`);
      assert.equal(node.commitIndex, 1, `${node.id} should have commitIndex 1`);
      assert.deepEqual(node.log[0].command, dispatchCmd);
    }

    // Second command: Wind curtailment
    const curtailCmd = {
      type: 'CURTAIL_WIND',
      curtailMw: 15,
      reason: 'Transmission line thermal overload prevention'
    };

    const repl2 = cluster.replicateLog(curtailCmd);
    assert.equal(repl2.committed, true);
    assert.equal(repl2.entry.index, 2);
    assert.equal(leader.commitIndex, 2);

    for (const node of cluster.getNodes()) {
      assert.equal(node.log.length, 2);
      assert.equal(node.commitIndex, 2);
    }
  });

  await t.test('Log Replication Blocked in Minority Network Partition', () => {
    const cluster = new RenewableMicrogridRaftCluster({ nodeCount: 5 });
    cluster.startElection('node-1');

    // Create split-brain partition:
    // Partition A: [node-1, node-2] (minority with old leader)
    // Partition B: [node-3, node-4, node-5] (majority)
    cluster.setPartition([
      ['node-1', 'node-2'],
      ['node-3', 'node-4', 'node-5']
    ]);

    // Old leader node-1 attempts to replicate command in minority partition
    const isolatedCmd = { type: 'EMERGENCY_LOAD_SHED', mw: 50 };
    const resIsolated = cluster.replicateLog(isolatedCmd);

    assert.equal(resIsolated.success, true);
    assert.equal(resIsolated.committed, false, 'Entry cannot commit without majority quorum');
    assert.equal(resIsolated.quorumAchieved, 2, 'Only 2 nodes reachable (< 3 quorum)');
    assert.equal(cluster.getNode('node-1').commitIndex, 0, 'Commit index must not advance');

    // Majority partition B elects new leader
    const resMajority = cluster.startElection('node-3');
    assert.equal(resMajority.won, true, 'Majority partition successfully elects new leader');
    assert.equal(cluster.getNode('node-3').role, NodeRole.LEADER);

    // Majority leader can commit entries!
    const majorityCmd = { type: 'ISLAND_MICROGRID_SYNC', mode: 'AUTONOMOUS' };
    const resMajCommit = cluster.replicateLog(majorityCmd);
    assert.equal(resMajCommit.committed, true, 'Majority partition commits log entries');
    assert.equal(cluster.getNode('node-3').commitIndex, 1);
  });

  await t.test('Automated Simulated Time Step and Heartbeat Cadence', () => {
    const cluster = new RenewableMicrogridRaftCluster({
      nodeCount: 3,
      heartbeatInterval: 50,
      minElectionTimeout: 100,
      maxElectionTimeout: 120
    });

    let heartbeatsFired = 0;
    cluster.on('heartbeat', () => {
      heartbeatsFired++;
    });

    // Elect leader
    cluster.startElection('node-1');
    const initialHeartbeats = heartbeatsFired;

    // Advance time by 60ms (> heartbeat interval of 50ms)
    cluster.stepTime(60);
    assert.ok(heartbeatsFired > initialHeartbeats, 'Heartbeat must trigger when interval elapses');
  });

  await t.test('3-Node Cluster Leader Drop and Election', () => {
    const cluster = new RenewableMicrogridRaftCluster({ nodeCount: 3 });
    assert.equal(cluster.getMajorityQuorum(), 2);

    // Node 1 becomes leader
    const res = cluster.startElection('node-1');
    assert.equal(res.won, true);
    assert.equal(cluster.getLeader().id, 'node-1');

    // Crash node 1
    cluster.handleNodeFailure('node-1');
    assert.equal(cluster.getLeader(), null);

    // Node 2 starts election, gets vote from node 3 -> quorum 2 of 3 met
    const replaceRes = cluster.startElection('node-2');
    assert.equal(replaceRes.won, true);
    assert.equal(cluster.getLeader().id, 'node-2');
    assert.equal(replaceRes.votes, 2);
  });

  await t.test('Partition Healing and Follower Log Synchronization', () => {
    const cluster = new RenewableMicrogridRaftCluster({ nodeCount: 5 });
    cluster.startElection('node-1');

    // Partition node-5 away
    cluster.setPartition([
      ['node-1', 'node-2', 'node-3', 'node-4'],
      ['node-5']
    ]);

    // Leader commits 2 entries with quorum (4 nodes)
    cluster.replicateLog({ type: 'SOLAR_CHARGE_BESS', mw: 20 });
    cluster.replicateLog({ type: 'HYDRO_SPIN_RESERVE', mw: 15 });

    assert.equal(cluster.getNode('node-1').commitIndex, 2);
    assert.equal(cluster.getNode('node-5').log.length, 0);

    // Heal partition
    cluster.clearPartitions();

    // Leader heartbeats / AppendEntries propagate log to node-5
    cluster.sendHeartbeats('node-1');
    assert.equal(cluster.getNode('node-5').log.length, 2, 'Recovered node should receive missing log entries');
    assert.equal(cluster.getNode('node-5').commitIndex, 2, 'Recovered node commitIndex should advance to 2');
  });

  await t.test('RPC Event Emission and Cluster State Snapshot', () => {
    const cluster = new RenewableMicrogridRaftCluster({ nodeCount: 3 });
    const rpcLogs = [];
    cluster.on('rpc', (rpc) => rpcLogs.push(rpc));

    cluster.startElection('node-1');
    assert.ok(rpcLogs.length > 0, 'RPC events should be broadcast to listeners');

    const snapshot = cluster.getClusterSnapshot();
    assert.equal(snapshot.majorityQuorum, 2);
    assert.equal(snapshot.nodes.length, 3);
    assert.equal(snapshot.nodes[0].role, NodeRole.LEADER);
  });
});

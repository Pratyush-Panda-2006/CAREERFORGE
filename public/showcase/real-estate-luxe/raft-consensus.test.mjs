import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { RealEstateLuxeRaftCluster, NODE_STATES } from './raft-consensus.js';

describe('RealEstateLuxeRaftCluster', () => {
  it('computes majority quorum accurately for 3-node and 5-node clusters', () => {
    const cluster3 = new RealEstateLuxeRaftCluster({ nodeCount: 3 });
    assert.equal(cluster3.getMajorityQuorum(), 2);

    const cluster5 = new RealEstateLuxeRaftCluster({ nodeCount: 5 });
    assert.equal(cluster5.getMajorityQuorum(), 3);

    // Quorum must remain based on total configured nodes even after failures
    cluster5.handleNodeFailure('node-4');
    cluster5.handleNodeFailure('node-5');
    assert.equal(cluster5.getMajorityQuorum(), 3);

    // 3 alive nodes can still elect a leader (meets quorum 3)
    const okElection = cluster5.startElection('node-1');
    assert.equal(okElection.elected, true);
    assert.equal(okElection.leaderId, 'node-1');

    // Dropping one more node leaves only 2 alive (< quorum 3) -> cannot elect
    cluster5.handleNodeFailure('node-1');
    const failedElection = cluster5.startElection('node-2');
    assert.equal(failedElection.elected, false);
    assert.equal(failedElection.leaderId, null);
    assert.equal(cluster5.getLeader(), null);
  });

  it('increments terms on elections and forces stale leaders to step down on higher terms', () => {
    const cluster = new RealEstateLuxeRaftCluster({ nodeCount: 5 });
    assert.equal(cluster.currentTerm, 0);

    const first = cluster.startElection('node-1');
    assert.equal(first.elected, true);
    assert.equal(first.term, 1);
    assert.equal(cluster.currentTerm, 1);
    assert.equal(cluster.getNode('node-1').state, NODE_STATES.LEADER);

    // Partition node-1 alone, then elect a new leader in majority [node-2..node-5]
    cluster.togglePartition(true, ['node-1']);
    const second = cluster.startElection('node-2');
    assert.equal(second.elected, true);
    assert.equal(second.term, 2);
    assert.equal(second.leaderId, 'node-2');

    // Heal partition and let stale node-1 send heartbeats -> discovers T2 and steps down
    cluster.togglePartition(false);
    const staleHb = cluster.sendHeartbeats('node-1');
    assert.equal(staleHb.sent, false);
    assert.equal(cluster.getNode('node-1').state, NODE_STATES.FOLLOWER);
    assert.equal(cluster.getNode('node-1').currentTerm, 2);
    assert.equal(cluster.getLeader().id, 'node-2');
  });

  it('handles split votes without electing a leader until a subsequent term resolves', () => {
    const cluster = new RealEstateLuxeRaftCluster({ nodeCount: 5 });

    // Kill node-5 so 4 nodes remain (quorum is still 3); two concurrent candidates split 2-2
    cluster.handleNodeFailure('node-5');
    const split = cluster.startConcurrentElections(['node-1', 'node-2']);

    assert.equal(split.splitVote, true);
    assert.equal(split.leaderId, null);
    assert.equal(split.term, 1);
    assert.equal(split.tallies['node-1'], 2);
    assert.equal(split.tallies['node-2'], 2);
    assert.equal(cluster.getLeader(), null);

    // Randomized timeout fires first on node-3 in the next term and wins majority (3+ votes)
    const resolution = cluster.startElection('node-3');
    assert.equal(resolution.elected, true);
    assert.equal(resolution.splitVote, false);
    assert.equal(resolution.term, 2);
    assert.equal(resolution.leaderId, 'node-3');
    assert.equal(cluster.getLeader().id, 'node-3');
  });

  it('replaces a dropped leader and preserves committed logs', () => {
    // Deterministic rng so timeouts differ predictably across nodes
    let seed = 0;
    const seqRng = () => {
      seed = (seed + 0.27) % 1;
      return seed;
    };
    const cluster = new RealEstateLuxeRaftCluster({
      nodeCount: 3,
      minElectionTimeout: 400,
      maxElectionTimeout: 900,
      heartbeatInterval: 150,
      rng: seqRng,
    });

    const initial = cluster.startElection('node-1');
    assert.equal(initial.elected, true);
    assert.equal(initial.leaderId, 'node-1');

    const logResult = cluster.replicateLog('ESCROW_LOCK #VE-402 ($14.5M)');
    assert.equal(logResult.committed, true);
    assert.equal(logResult.commitIndex, 1);

    // Crash the active leader
    const failure = cluster.handleNodeFailure('node-1');
    assert.equal(failure.failed, true);
    assert.equal(failure.wasLeader, true);
    assert.equal(failure.quorumPossible, true);
    assert.equal(cluster.getLeader(), null);

    // Advance cluster ticks until a surviving follower's election timeout expires
    let replacement = null;
    for (let i = 0; i < 15; i += 1) {
      const tickRes = cluster.tick(100);
      if (tickRes.leaderId) {
        replacement = tickRes.leaderId;
        break;
      }
    }

    assert.ok(replacement === 'node-2' || replacement === 'node-3', 'Expected a surviving follower to become new leader');
    const newLeader = cluster.getLeader();
    assert.ok(newLeader.currentTerm >= 2);
    assert.equal(newLeader.log.length, 1);
    assert.equal(newLeader.log[0].command, 'ESCROW_LOCK #VE-402 ($14.5M)');
    assert.equal(newLeader.log[0].committed, true);
  });

  it('prevents committing when partitioned without quorum and commits after healing', () => {
    const cluster = new RealEstateLuxeRaftCluster({ nodeCount: 5 });
    cluster.startElection('node-1');

    // Isolate leader + 1 follower (2 nodes < quorum 3)
    cluster.togglePartition(true, ['node-1', 'node-2']);
    const pending = cluster.replicateLog('DEED_TRANSFER Beverly Villa');
    assert.equal(pending.ok, true);
    assert.equal(pending.committed, false);
    assert.equal(pending.acks, 2);
    assert.equal(pending.quorum, 3);
    assert.equal(cluster.getNode('node-1').commitIndex, 0);

    // Heal partition and send heartbeats -> entry replicates to majority and commits
    cluster.togglePartition(false);
    const hb = cluster.sendHeartbeats('node-1');
    assert.equal(hb.sent, true);
    assert.equal(hb.acks, 5);
    assert.equal(cluster.getNode('node-1').commitIndex, 1);
    assert.equal(cluster.getNode('node-5').commitIndex, 1);
    assert.equal(cluster.getNode('node-5').log[0].committed, true);
  });

  it('rejects empty commands and recovers failed nodes as followers', () => {
    const cluster = new RealEstateLuxeRaftCluster({ nodeCount: 3 });
    cluster.startElection('node-1');

    const emptyRes = cluster.replicateLog('   ');
    assert.equal(emptyRes.ok, false);
    assert.equal(emptyRes.reason, 'empty_command');

    cluster.handleNodeFailure('node-3');
    assert.equal(cluster.getNode('node-3').alive, false);

    cluster.replicateLog('SETTLE_WIRE Aspen Chalet');
    assert.equal(cluster.getNode('node-3').log.length, 0);

    const recovered = cluster.recoverNode('node-3');
    assert.equal(recovered, true);
    assert.equal(cluster.getNode('node-3').alive, true);
    assert.equal(cluster.getNode('node-3').state, NODE_STATES.FOLLOWER);

    cluster.sendHeartbeats('node-1');
    assert.equal(cluster.getNode('node-3').log.length, 1);
    assert.equal(cluster.getNode('node-3').commitIndex, 1);
  });
});

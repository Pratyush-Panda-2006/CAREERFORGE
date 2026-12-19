import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PetAdoptionHavenGossipCluster } from './gossip-protocol.js';

describe('PetAdoptionHavenGossipCluster', () => {
  it('enforces monotonic version precedence locally and during gossip merges', () => {
    const cluster = new PetAdoptionHavenGossipCluster(10, 3, {
      mode: 'push-pull',
      seed: 42,
    });

    assert.equal(cluster.injectState(0, 'adoption:luna', 'AVAILABLE', 1), true);
    assert.equal(cluster.injectState(1, 'adoption:luna', 'RESERVED', 2), true);
    // Stale or equal-version local writes are rejected
    assert.equal(cluster.injectState(1, 'adoption:luna', 'STALE_OVERWRITE', 1), false);
    assert.equal(cluster.injectState(1, 'adoption:luna', 'DUP_OVERWRITE', 2), false);
    assert.equal(cluster.nodes[1].state.get('adoption:luna').value, 'RESERVED');

    const result = cluster.runUntilConverged(20);
    assert.equal(result.converged, true);
    assert.equal(cluster.getConvergenceRatio(), 1);

    for (const node of cluster.nodes) {
      const entry = node.state.get('adoption:luna');
      assert.equal(entry.version, 2);
      assert.equal(entry.value, 'RESERVED');
    }
  });

  it('converges across varying cluster sizes within O(log N) rounds', () => {
    for (const n of [8, 16, 32, 64]) {
      const cluster = new PetAdoptionHavenGossipCluster(n, 3, {
        mode: 'push-pull',
        seed: 100 + n,
      });
      cluster.injectState(0, 'kennel:capacity', '12_OPEN', 1);

      const oLogNBound = 2 * Math.ceil(Math.log2(n)) + 2;
      const result = cluster.runUntilConverged(oLogNBound);

      assert.equal(
        result.converged,
        true,
        `Expected ${n}-node cluster to converge within ${oLogNBound} rounds, got ratio=${result.ratio}`
      );
      assert.ok(
        result.roundsElapsed <= oLogNBound,
        `Rounds ${result.roundsElapsed} exceeded O(log N) bound ${oLogNBound}`
      );
    }

    // Also verify unseeded randomized dissemination converges in O(log N) rounds
    const unseeded = new PetAdoptionHavenGossipCluster(32, 3);
    unseeded.injectState(0, 'kennel:capacity', '12_OPEN', 1);
    const unseededBound = 2 * Math.ceil(Math.log2(32)) + 4;
    const unseededResult = unseeded.runUntilConverged(unseededBound);
    assert.equal(unseededResult.converged, true);
  });

  it('supports push, pull, and push-pull dissemination modes cleanly', () => {
    for (const mode of ['push', 'pull', 'push-pull']) {
      const cluster = new PetAdoptionHavenGossipCluster(24, 3, {
        mode,
        seed: 777,
      });
      cluster.injectState(0, 'foster:alert', 'TRANSPORT_NEEDED', 1);
      const maxRounds = 3 * Math.ceil(Math.log2(24));
      const res = cluster.runUntilConverged(maxRounds);

      assert.equal(res.converged, true, `Mode ${mode} failed to converge within ${maxRounds} rounds`);
      assert.equal(cluster.getConvergenceRatio(), 1);
    }
  });

  it('isolates partitioned nodes and recovers full state once healed', () => {
    const cluster = new PetAdoptionHavenGossipCluster(10, 3, {
      mode: 'push-pull',
      seed: 2026,
    });

    assert.equal(cluster.toggleNodePartition(8), true);
    assert.equal(cluster.toggleNodePartition(9), true);

    cluster.injectState(0, 'leader', 'haven-alpha', 1);
    cluster.injectState(1, 'leader', 'haven-beta', 2);

    for (let i = 0; i < 8; i += 1) {
      cluster.stepRound();
    }

    // Active nodes 0..7 converge; partitioned nodes 8 and 9 remain stale
    assert.equal(cluster.getConvergenceRatio(), 0.8);
    assert.equal(cluster.getNodeStatus(8), 'partitioned');
    assert.equal(cluster.nodes[9].state.get('leader'), undefined);

    // Local write on partitioned node 9 does not leak while partitioned
    assert.equal(cluster.injectState(9, 'leader', 'haven-gamma', 3), true);
    cluster.stepRound();
    assert.equal(cluster.nodes[0].state.get('leader').version, 2);

    // Heal both partitioned nodes and confirm cluster converges to v3
    assert.equal(cluster.toggleNodePartition(8), false);
    assert.equal(cluster.toggleNodePartition(9), false);

    const recovery = cluster.runUntilConverged(10);
    assert.equal(recovery.converged, true);
    assert.equal(cluster.getConvergenceRatio(), 1);
    assert.equal(cluster.nodes[8].state.get('leader').version, 3);
    assert.equal(cluster.nodes[0].state.get('leader').value, 'haven-gamma');
  });

  it('models packet loss accurately and preserves telemetry invariants', () => {
    const droppedCluster = new PetAdoptionHavenGossipCluster(10, 3, {
      mode: 'push-pull',
      packetLoss: 1,
      seed: 9,
    });
    droppedCluster.injectState(0, 'vaccine:batch', 'CLEAR', 1);
    for (let i = 0; i < 4; i += 1) droppedCluster.stepRound();

    assert.equal(droppedCluster.getConvergenceRatio(), 0.1);
    assert.ok(droppedCluster.totalMessagesSent > 0);
    assert.equal(droppedCluster.totalMessagesDelivered, 0);
    assert.equal(droppedCluster.totalMessagesDropped, droppedCluster.totalMessagesSent);

    const lossyCluster = new PetAdoptionHavenGossipCluster(16, 3, {
      mode: 'push-pull',
      packetLoss: 0.25,
      seed: 55,
    });
    lossyCluster.injectState(0, 'vaccine:batch', 'CLEAR', 1);
    const res = lossyCluster.runUntilConverged(24);

    assert.equal(res.converged, true);
    const telemetry = lossyCluster.getTelemetry();
    assert.equal(
      telemetry.totalMessagesSent,
      telemetry.totalMessagesDelivered + telemetry.totalMessagesDropped
    );
    assert.ok(telemetry.totalMessagesDropped > 0);
    assert.equal(telemetry.history.length, telemetry.round + 1);
  });

  it('tracks multi-key state convergence and handles boundary inputs safely', () => {
    const emptyCluster = new PetAdoptionHavenGossipCluster(0, 2);
    assert.equal(emptyCluster.getConvergenceRatio(), 0);
    assert.equal(emptyCluster.injectState(0, 'k', 'v', 1), false);

    const singleNode = new PetAdoptionHavenGossipCluster(1, 3);
    assert.equal(singleNode.injectState(0, 'k', 'v', 1), true);
    assert.equal(singleNode.getConvergenceRatio(), 1);
    assert.equal(singleNode.stepRound(), 1);

    const multiKey = new PetAdoptionHavenGossipCluster(8, 3, { seed: 12 });
    assert.equal(multiKey.injectState(-1, 'k1', 'v1', 1), false);
    assert.equal(multiKey.injectState(99, 'k1', 'v1', 1), false);
    assert.equal(multiKey.injectState(0, '   ', 'v1', 1), false);
    assert.equal(multiKey.toggleNodePartition(99), false);

    assert.equal(multiKey.injectState(0, 'intake:status', 'OPEN', 5), true);
    assert.equal(multiKey.injectState(4, 'vet:queue', 2, 1), true);
    assert.equal(multiKey.getConvergenceRatio(), 0);

    const res = multiKey.runUntilConverged(12);
    assert.equal(res.converged, true);
    assert.equal(multiKey.getConvergenceRatio('intake:status'), 1);
    assert.equal(multiKey.getConvergenceRatio('vet:queue'), 1);

    assert.throws(() => new PetAdoptionHavenGossipCluster(-1, 3), RangeError);
    assert.throws(() => new PetAdoptionHavenGossipCluster(5, 2, { mode: 'invalid' }), RangeError);
    assert.throws(() => new PetAdoptionHavenGossipCluster(5, 2, { packetLoss: 1.5 }), RangeError);
  });
});

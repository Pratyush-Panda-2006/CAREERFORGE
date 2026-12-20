import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  GamingEsportsHubGossipCluster,
  getTheoreticalTargetRounds,
} from './gossip-protocol.js';

describe('GamingEsportsHubGossipCluster', () => {
  it('enforces monotonic version wins locally and across cluster merges', () => {
    const cluster = new GamingEsportsHubGossipCluster(10, 3, {
      mode: 'push-pull',
      seed: 42,
    });

    assert.equal(cluster.injectState(0, 'match:finals-bo5', 'PRE_DRAFT', 1), true);
    assert.equal(cluster.injectState(1, 'match:finals-bo5', 'LIVE_G3_OVERTIME', 2), true);

    // Stale or equal-version local overwrites must be rejected
    assert.equal(cluster.injectState(1, 'match:finals-bo5', 'STALE_ROLLBACK', 1), false);
    assert.equal(cluster.injectState(1, 'match:finals-bo5', 'DUP_OVERWRITE', 2), false);
    assert.equal(cluster.nodes[1].state.get('match:finals-bo5').value, 'LIVE_G3_OVERTIME');

    const result = cluster.runUntilConverged(20);
    assert.equal(result.converged, true);
    assert.equal(cluster.getConvergenceRatio(), 1);

    for (const node of cluster.nodes) {
      const entry = node.state.get('match:finals-bo5');
      assert.equal(entry.version, 2);
      assert.equal(entry.value, 'LIVE_G3_OVERTIME');
    }

    // Newer v3 (including omitted-version auto-increment) overwrites v2 monotonically
    assert.equal(cluster.injectState(7, 'match:finals-bo5', 'FINAL_TROPHY_3_2'), true);
    const updateRes = cluster.runUntilConverged(20);
    assert.equal(updateRes.converged, true);
    for (const node of cluster.nodes) {
      assert.equal(node.state.get('match:finals-bo5').version, 3);
      assert.equal(node.state.get('match:finals-bo5').value, 'FINAL_TROPHY_3_2');
    }
  });

  it('converges across varying cluster sizes within O(log N) rounds', () => {
    for (const n of [8, 16, 32, 64]) {
      const cluster = new GamingEsportsHubGossipCluster(n, 3, {
        mode: 'push-pull',
        seed: 100 + n,
      });
      cluster.injectState(0, 'bracket:seed-lock', 'TOP8_SEEDED_V4', 1);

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

    // Unseeded randomized dissemination also converges within O(log N)
    const unseeded = new GamingEsportsHubGossipCluster(32, 3);
    unseeded.injectState(0, 'bracket:seed-lock', 'TOP8_SEEDED_V4', 1);
    const unseededBound = 2 * Math.ceil(Math.log2(32)) + 4;
    const unseededResult = unseeded.runUntilConverged(unseededBound);
    assert.equal(unseededResult.converged, true);
  });

  it('supports push, pull, and push-pull dissemination modes cleanly', () => {
    for (const mode of ['push', 'pull', 'push-pull']) {
      const cluster = new GamingEsportsHubGossipCluster(24, 3, {
        mode,
        seed: 777,
      });
      cluster.injectState(0, 'anticheat:sig-hash', 'VORTEX_KERNEL_9F2A', 1);
      const maxRounds = 3 * Math.ceil(Math.log2(24));
      const res = cluster.runUntilConverged(maxRounds);

      assert.equal(
        res.converged,
        true,
        `Mode ${mode} failed to converge within ${maxRounds} rounds`
      );
      assert.equal(cluster.getConvergenceRatio(), 1);
    }
  });

  it('isolates partitioned nodes and recovers full state once healed', () => {
    const cluster = new GamingEsportsHubGossipCluster(10, 3, {
      mode: 'push-pull',
      seed: 2026,
    });

    assert.equal(cluster.toggleNodePartition(8), true);
    assert.equal(cluster.toggleNodePartition(9), true);

    cluster.injectState(0, 'lobby:epoch', 'epoch-alpha', 1);
    cluster.injectState(1, 'lobby:epoch', 'epoch-beta', 2);

    for (let i = 0; i < 8; i += 1) {
      cluster.stepRound();
    }

    // Active nodes 0..7 converge; partitioned nodes 8 and 9 remain stale
    assert.equal(cluster.getConvergenceRatio(), 0.8);
    assert.equal(cluster.getNodeStatus(8), 'partitioned');
    assert.equal(cluster.nodes[9].state.get('lobby:epoch'), undefined);

    // Local write on partitioned node 9 must not leak while partitioned
    assert.equal(cluster.injectState(9, 'lobby:epoch', 'epoch-gamma', 3), true);
    cluster.stepRound();
    assert.equal(cluster.nodes[0].state.get('lobby:epoch').version, 2);

    // Heal both partitioned nodes and verify full recovery to v3
    assert.equal(cluster.toggleNodePartition(8), false);
    assert.equal(cluster.toggleNodePartition(9), false);

    const recovery = cluster.runUntilConverged(10);
    assert.equal(recovery.converged, true);
    assert.equal(cluster.getConvergenceRatio(), 1);
    assert.equal(cluster.nodes[8].state.get('lobby:epoch').version, 3);
    assert.equal(cluster.nodes[0].state.get('lobby:epoch').value, 'epoch-gamma');
  });

  it('models packet loss accurately and preserves telemetry invariants', () => {
    const droppedCluster = new GamingEsportsHubGossipCluster(10, 3, {
      mode: 'push-pull',
      packetLoss: 1,
      seed: 9,
    });
    droppedCluster.injectState(0, 'lobby:patch-hotfix', 'PATCH_14.8B_SYNC', 1);
    for (let i = 0; i < 4; i += 1) droppedCluster.stepRound();

    assert.equal(droppedCluster.getConvergenceRatio(), 0.1);
    assert.ok(droppedCluster.totalMessagesSent > 0);
    assert.equal(droppedCluster.totalMessagesDelivered, 0);
    assert.equal(droppedCluster.totalMessagesDropped, droppedCluster.totalMessagesSent);

    const lossyCluster = new GamingEsportsHubGossipCluster(16, 3, {
      mode: 'push-pull',
      packetLoss: 0.25,
      seed: 55,
    });
    lossyCluster.injectState(0, 'lobby:patch-hotfix', 'PATCH_14.8B_SYNC', 1);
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

  it('tracks multi-key state convergence, helper setters, and invalid inputs', () => {
    assert.equal(getTheoreticalTargetRounds(1, 3), 0);
    assert.ok(getTheoreticalTargetRounds(16, 3) > 0);

    const emptyCluster = new GamingEsportsHubGossipCluster(0, 2);
    assert.equal(emptyCluster.getConvergenceRatio(), 0);
    assert.equal(emptyCluster.injectState(0, 'k', 'v', 1), false);

    const singleNode = new GamingEsportsHubGossipCluster(1, 3);
    assert.equal(singleNode.injectState(0, 'k', 'v', 1), true);
    assert.equal(singleNode.getConvergenceRatio(), 1);
    assert.equal(singleNode.stepRound(), 1);

    const multiKey = new GamingEsportsHubGossipCluster({
      nodeCount: 8,
      fanout: 3,
      seed: 12,
    });
    assert.equal(multiKey.injectState(-1, 'k1', 'v1', 1), false);
    assert.equal(multiKey.injectState(99, 'k1', 'v1', 1), false);
    assert.equal(multiKey.injectState(0, '   ', 'v1', 1), false);
    assert.equal(multiKey.injectState(0, 'k1', 'v1', Number.NaN), false);
    assert.equal(multiKey.toggleNodePartition(99), false);

    assert.equal(multiKey.injectState(0, 'match:finals-bo5', 'OPEN', 5), true);
    assert.equal(multiKey.injectState(4, 'bracket:seed-lock', 2, 1), true);
    assert.equal(multiKey.getConvergenceRatio(), 0);

    const res = multiKey.runUntilConverged(12);
    assert.equal(res.converged, true);
    assert.equal(multiKey.getConvergenceRatio('match:finals-bo5'), 1);
    assert.equal(multiKey.getConvergenceRatio('bracket:seed-lock'), 1);

    assert.equal(multiKey.setMode('push'), 'push');
    assert.equal(multiKey.setFanout(4), 4);
    assert.equal(multiKey.setPacketLoss(0.15), 0.15);

    multiKey.toggleNodePartition(0);
    multiKey.toggleNodePartition(1);
    assert.equal(multiKey.healAllPartitions(), 2);

    assert.throws(() => new GamingEsportsHubGossipCluster(-1, 3), RangeError);
    assert.throws(() => new GamingEsportsHubGossipCluster(5, -1), RangeError);
    assert.throws(() => new GamingEsportsHubGossipCluster(5, 2, { mode: 'invalid' }), RangeError);
    assert.throws(() => new GamingEsportsHubGossipCluster(5, 2, { packetLoss: 1.5 }), RangeError);
    assert.throws(() => multiKey.setMode('broadcast'), RangeError);
    assert.throws(() => multiKey.setFanout(-2), RangeError);
    assert.throws(() => multiKey.setPacketLoss(-0.1), RangeError);
  });

  it('provides isolated modular HTML and CSS deliverables matching the issue spec', () => {
    const html = fs.readFileSync(
      fileURLToPath(new URL('./gossip-protocol.html', import.meta.url)),
      'utf8'
    );
    const css = fs.readFileSync(
      fileURLToPath(new URL('./gossip-protocol.css', import.meta.url)),
      'utf8'
    );

    assert.match(html, /gossip-protocol\.css/);
    assert.match(html, /gossip-protocol\.js/);
    assert.match(html, /id="cluster-size-slider"/);
    assert.match(html, /id="fanout-slider"/);
    assert.match(html, /id="packet-loss-slider"/);
    assert.match(html, /id="inject-btn"/);
    assert.match(html, /id="node-grid"/);
    assert.match(html, /id="convergence-chart"/);

    assert.match(css, /\.node-card--infected/);
    assert.match(css, /\.node-card--stale/);
    assert.match(css, /\.node-card--partitioned/);
    assert.match(css, /\.gossip-pulse-dot/);
    assert.match(css, /\.meter-fill/);
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CharityMicroloansGossipCluster } from './gossip-protocol.js';

describe('CharityMicroloansGossipCluster', () => {
  it('enforces monotonic version wins locally and across cluster merges', () => {
    const cluster = new CharityMicroloansGossipCluster(10, 3, {
      mode: 'push-pull',
      seed: 42,
    });

    assert.equal(cluster.injectState(0, 'loan:tranche-KE-408', 'PENDING', 1), true);
    assert.equal(cluster.injectState(1, 'loan:tranche-KE-408', 'DISBURSED', 2), true);

    // Stale or equal-version local writes must be rejected
    assert.equal(cluster.injectState(1, 'loan:tranche-KE-408', 'STALE_OVERWRITE', 1), false);
    assert.equal(cluster.injectState(1, 'loan:tranche-KE-408', 'DUP_OVERWRITE', 2), false);
    assert.equal(cluster.nodes[1].state.get('loan:tranche-KE-408').value, 'DISBURSED');

    const result = cluster.runUntilConverged(20);
    assert.equal(result.converged, true);
    assert.equal(cluster.getConvergenceRatio(), 1);

    for (const node of cluster.nodes) {
      const entry = node.state.get('loan:tranche-KE-408');
      assert.equal(entry.version, 2);
      assert.equal(entry.value, 'DISBURSED');
    }

    // Newer v3 from node 7 overwrites v2 everywhere monotonically
    assert.equal(cluster.injectState(7, 'loan:tranche-KE-408', 'REPAID_FULL', 3), true);
    const updateRes = cluster.runUntilConverged(20);
    assert.equal(updateRes.converged, true);
    for (const node of cluster.nodes) {
      assert.equal(node.state.get('loan:tranche-KE-408').version, 3);
      assert.equal(node.state.get('loan:tranche-KE-408').value, 'REPAID_FULL');
    }
  });

  it('converges across varying cluster sizes within O(log N) rounds', () => {
    for (const n of [8, 16, 32, 64]) {
      const cluster = new CharityMicroloansGossipCluster(n, 3, {
        mode: 'push-pull',
        seed: 100 + n,
      });
      cluster.injectState(0, 'repay:pool-PE-19', 'MILESTONE_98PCT', 1);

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
    const unseeded = new CharityMicroloansGossipCluster(32, 3);
    unseeded.injectState(0, 'repay:pool-PE-19', 'MILESTONE_98PCT', 1);
    const unseededBound = 2 * Math.ceil(Math.log2(32)) + 4;
    const unseededResult = unseeded.runUntilConverged(unseededBound);
    assert.equal(unseededResult.converged, true);
  });

  it('supports push, pull, and push-pull dissemination modes cleanly', () => {
    for (const mode of ['push', 'pull', 'push-pull']) {
      const cluster = new CharityMicroloansGossipCluster(24, 3, {
        mode,
        seed: 777,
      });
      cluster.injectState(0, 'reserve:quorum-rate', 'MIN_15PCT_LOCK', 1);
      const maxRounds = 3 * Math.ceil(Math.log2(24));
      const res = cluster.runUntilConverged(maxRounds);

      assert.equal(res.converged, true, `Mode ${mode} failed to converge within ${maxRounds} rounds`);
      assert.equal(cluster.getConvergenceRatio(), 1);
    }
  });

  it('isolates partitioned nodes and recovers full state once healed', () => {
    const cluster = new CharityMicroloansGossipCluster(10, 3, {
      mode: 'push-pull',
      seed: 2026,
    });

    assert.equal(cluster.toggleNodePartition(8), true);
    assert.equal(cluster.toggleNodePartition(9), true);

    cluster.injectState(0, 'ledger:epoch', 'epoch-alpha', 1);
    cluster.injectState(1, 'ledger:epoch', 'epoch-beta', 2);

    for (let i = 0; i < 8; i += 1) {
      cluster.stepRound();
    }

    // Active nodes 0..7 converge; partitioned nodes 8 and 9 remain stale
    assert.equal(cluster.getConvergenceRatio(), 0.8);
    assert.equal(cluster.getNodeStatus(8), 'partitioned');
    assert.equal(cluster.nodes[9].state.get('ledger:epoch'), undefined);

    // Local write on partitioned node 9 must not leak while partitioned
    assert.equal(cluster.injectState(9, 'ledger:epoch', 'epoch-gamma', 3), true);
    cluster.stepRound();
    assert.equal(cluster.nodes[0].state.get('ledger:epoch').version, 2);

    // Heal both partitioned nodes and verify full recovery to v3
    assert.equal(cluster.toggleNodePartition(8), false);
    assert.equal(cluster.toggleNodePartition(9), false);

    const recovery = cluster.runUntilConverged(10);
    assert.equal(recovery.converged, true);
    assert.equal(cluster.getConvergenceRatio(), 1);
    assert.equal(cluster.nodes[8].state.get('ledger:epoch').version, 3);
    assert.equal(cluster.nodes[0].state.get('ledger:epoch').value, 'epoch-gamma');
  });

  it('models packet loss accurately and preserves telemetry invariants', () => {
    const droppedCluster = new CharityMicroloansGossipCluster(10, 3, {
      mode: 'push-pull',
      packetLoss: 1,
      seed: 9,
    });
    droppedCluster.injectState(0, 'audit:batch-2026Q2', 'VERIFIED_GREEN', 1);
    for (let i = 0; i < 4; i += 1) droppedCluster.stepRound();

    assert.equal(droppedCluster.getConvergenceRatio(), 0.1);
    assert.ok(droppedCluster.totalMessagesSent > 0);
    assert.equal(droppedCluster.totalMessagesDelivered, 0);
    assert.equal(droppedCluster.totalMessagesDropped, droppedCluster.totalMessagesSent);

    const lossyCluster = new CharityMicroloansGossipCluster(16, 3, {
      mode: 'push-pull',
      packetLoss: 0.25,
      seed: 55,
    });
    lossyCluster.injectState(0, 'audit:batch-2026Q2', 'VERIFIED_GREEN', 1);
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

  it('tracks multi-key state convergence and guards invalid inputs', () => {
    const emptyCluster = new CharityMicroloansGossipCluster(0, 2);
    assert.equal(emptyCluster.getConvergenceRatio(), 0);
    assert.equal(emptyCluster.injectState(0, 'k', 'v', 1), false);

    const singleNode = new CharityMicroloansGossipCluster(1, 3);
    assert.equal(singleNode.injectState(0, 'k', 'v', 1), true);
    assert.equal(singleNode.getConvergenceRatio(), 1);
    assert.equal(singleNode.stepRound(), 1);

    const multiKey = new CharityMicroloansGossipCluster(8, 3, { seed: 12 });
    assert.equal(multiKey.injectState(-1, 'k1', 'v1', 1), false);
    assert.equal(multiKey.injectState(99, 'k1', 'v1', 1), false);
    assert.equal(multiKey.injectState(0, '   ', 'v1', 1), false);
    assert.equal(multiKey.injectState(0, 'k1', 'v1', Number.NaN), false);
    assert.equal(multiKey.toggleNodePartition(99), false);

    assert.equal(multiKey.injectState(0, 'loan:tranche-KE-408', 'OPEN', 5), true);
    assert.equal(multiKey.injectState(4, 'repay:pool-PE-19', 2, 1), true);
    assert.equal(multiKey.getConvergenceRatio(), 0);

    const res = multiKey.runUntilConverged(12);
    assert.equal(res.converged, true);
    assert.equal(multiKey.getConvergenceRatio('loan:tranche-KE-408'), 1);
    assert.equal(multiKey.getConvergenceRatio('repay:pool-PE-19'), 1);

    assert.throws(() => new CharityMicroloansGossipCluster(-1, 3), RangeError);
    assert.throws(() => new CharityMicroloansGossipCluster(5, -1), RangeError);
    assert.throws(() => new CharityMicroloansGossipCluster(5, 2, { mode: 'invalid' }), RangeError);
    assert.throws(() => new CharityMicroloansGossipCluster(5, 2, { packetLoss: 1.5 }), RangeError);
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

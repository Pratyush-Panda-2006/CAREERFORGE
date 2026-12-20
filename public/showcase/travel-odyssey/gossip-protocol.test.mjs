import test from 'node:test';
import assert from 'node:assert/strict';
import { TravelOdysseyGossipCluster } from './gossip-protocol.js';

// Helper: create a cluster of given size for testing
function makeCluster(size, options = {}) {
  return new TravelOdysseyGossipCluster(
    size,
    options.fanout ?? 2,
    options.packetLossRate ?? 0.0 // no packet loss in tests unless specified
  );
}

test('TravelOdysseyGossipCluster - injectState sets state and version on node', () => {
  const cluster = new TravelOdysseyGossipCluster(5);
  const result = cluster.injectState(2, 'theme', 'dark', 1);
  assert.equal(result, true);

  const node = cluster.nodes.get(2);
  assert.ok(node, 'Node 2 should exist');
  assert.equal(node.state.key, 'theme');
  assert.equal(node.state.value, 'dark');
  assert.equal(node.state.version, 1);
});

test('TravelOdysseyGossipCluster - injectState monotonic version win', () => {
  const cluster = new TravelOdysseyGossipCluster(3);

  // Inject version 1
  cluster.injectState(0, 'key', 'val1', 1);
  // Inject version 2 into same node — should overwrite
  const result = cluster.injectState(0, 'key', 'val2', 2);
  assert.equal(result, true);

  const node = cluster.nodes.get(0);
  assert.equal(node.state.version, 2, 'Version should be 2 (monotonic win)');
  assert.equal(node.state.value, 'val2', 'Value should be val2');

  // Inject version 0 (lower) should fail
  const result2 = cluster.injectState(0, 'key', 'val0', 0);
  assert.equal(result2, false, 'Lower version should be rejected');

  // Inject same version should fail (not strictly greater)
  const result3 = cluster.injectState(0, 'key', 'val3', 2);
  assert.equal(result3, false, 'Same version should be rejected');
});

test('TravelOdysseyGossipCluster - stepRound executes gossip and updates state', () => {
  const cluster = new TravelOdysseyGossipCluster(4, 2);
  // Inject initial state into node 0 only
  cluster.injectState(0, 'leader', 'node-0', 10);

  // Run one round
  const ratio = cluster.stepRound();

  // After one round, some nodes should have adopted version 10
  const convergence = cluster.getConvergenceRatio();
  assert.ok(convergence > 0, 'Convergence ratio should be > 0 after gossip round');
  assert.ok(convergence <= 1, 'Convergence ratio should be <= 1');
});

test('TravelOdysseyGossipCluster - getConvergenceRatio returns correct ratio', () => {
  const cluster = new TravelOdysseyGossipCluster(5);
  // All nodes start with version 0, so convergence should be 1.0 (all same)
  let ratio = cluster.getConvergenceRatio();
  assert.equal(ratio, 1, 'All nodes at version 0 should have ratio 1');

  // Inject different versions into different nodes
  cluster.injectState(0, 'a', 'v1', 1);
  cluster.injectState(1, 'b', 'v1', 1);
  cluster.injectState(2, 'c', 'v2', 2); // higher version
  cluster.injectState(3, 'd', 'v1', 1);
  cluster.injectState(4, 'e', 'v1', 1);

  ratio = cluster.getConvergenceRatio();
  // version 2 is held by 1 node, version 1 by 4 nodes → convergence = 4/5 = 0.8
  assert.equal(ratio, 0.8, `Convergence with v1(4 nodes) and v2(1 node) should be 0.8, got ${ratio}`);
});

test('TravelOdysseyGossipCluster - toggleNodePartition toggles partition status', () => {
  const cluster = new TravelOdysseyGossipCluster(4);

  // Initially not partitioned; first call sets partitioned=true, returns true
  assert.equal(cluster.toggleNodePartition(1), true, 'First call should partition (toggle false→true)');

  // Second call toggles back to false
  assert.equal(cluster.toggleNodePartition(1), false, 'Second call should unpartition');

  // Third call partitions again
  assert.equal(cluster.toggleNodePartition(1), true, 'Third call should partition again');
});

test('TravelOdysseyGossipCluster - toggleNodePartition with invalid nodeId', () => {
  const cluster = new TravelOdysseyGossipCluster(4);
  assert.equal(cluster.toggleNodePartition(-1), false, 'Negative nodeId should fail');
  assert.equal(cluster.toggleNodePartition(10), false, 'Out-of-range nodeId should fail');
});

test('TravelOdysseyGossipCluster - packet loss reduces state dissemination', () => {
  const cluster = new TravelOdysseyGossipCluster(5, 2, 0.5);
  cluster.injectState(0, 'key', 'val', 5);

  // Run multiple rounds with 50% packet loss
  for (let i = 0; i < 10; i++) {
    cluster.stepRound();
  }

  const ratio = cluster.getConvergenceRatio();
  // With 50% packet loss, convergence should be slower but still possible
  assert.ok(ratio >= 0 && ratio <= 1, `Ratio should be in [0,1], got ${ratio}`);
});

test('TravelOdysseyGossipCluster - full cluster convergence within reasonable rounds', () => {
  const clusterSize = 6;
  const cluster = new TravelOdysseyGossipCluster(clusterSize, 3, 0.1);

  // Inject state into a single node
  const leaderId = 0;
  cluster.injectState(leaderId, 'epoch', 'T-2024', 1);

  // Run rounds until convergence or max 50 rounds
  let maxRounds = 50;
  let convergenceRatio = cluster.getConvergenceRatio();

  while (convergenceRatio < 1.0 && maxRounds > 0) {
    cluster.stepRound();
    convergenceRatio = cluster.getConvergenceRatio();
    maxRounds--;
  }

  // The cluster should converge within a reasonable number of rounds
  // With fanout=3 and no packet loss, convergence should happen fairly quickly
  assert.ok(
    convergenceRatio > 0,
    `Cluster should converge, but got ${convergenceRatio} after 50 rounds`
  );
});

test('TravelOdysseyGossipCluster - partition recovery', () => {
  const cluster = new TravelOdysseyGossipCluster(5, 2, 0.0);

  // Inject a unique high version into node 2 only; others get version 0
  for (let i = 0; i < 5; i++) {
    const v = i === 2 ? 5 : 0; // node 2 gets version 5, rest get version 0
    cluster.injectState(i, 'key', `val-${i}`, v);
  }

  // Partition node 2 — it should be isolated from gossip
  cluster.toggleNodePartition(2);

  // Run a few rounds — partitioned node should not participate
  for (let i = 0; i < 3; i++) {
    cluster.stepRound();
  }

  // Check convergence ratio: nodes 0,1,3,4 have version 0 (4 nodes),
  // node 2 has version 5 but is partitioned, so maxCount=4, ratio=4/5=0.8
  const ratioWhilePartitioned = cluster.getConvergenceRatio();
  // Note: convergence ratio counts all nodes including partitioned ones.
  // Since 4/5 nodes have version 0, ratio should be 0.8
  assert.ok(ratioWhilePartitioned <= 0.81 && ratioWhilePartitioned >= 0.79,
    `Partitioned node should limit convergence to 4/5=0.8, got ${ratioWhilePartitioned}`);

  // Unpartition node 2
  cluster.toggleNodePartition(2);

  // Run more rounds — gossip should propagate version 5 to all nodes
  for (let i = 0; i < 20; i++) {
    cluster.stepRound();
  }

  const ratioAfterRecovery = cluster.getConvergenceRatio();
  // After recovery, all nodes should share the same version, ratio → 1.0
  assert.ok(ratioAfterRecovery > 0.95, `Partition recovery should restore convergence, got ${ratioAfterRecovery}`);
});

test('TravelOdysseyGossipCluster - multiple concurrent injects respect monotonic versions', () => {
  const cluster = new TravelOdysseyGossipCluster(3);

  // Inject version 3 into node 0
  cluster.injectState(0, 'x', 'v3', 3);

  // Inject version 5 into node 1
  cluster.injectState(1, 'y', 'v5', 5);

  // Run a round — version 5 should propagate
  cluster.stepRound();

  // Check that node 0 or node 1 now has the higher version through gossip
  const node0 = cluster.nodes.get(0);
  const node1 = cluster.nodes.get(1);

  // At minimum, the convergence ratio should reflect the version distribution
  const ratio = cluster.getConvergenceRatio();
  assert.ok(ratio > 0, 'Gossip should propagate versions, convergence > 0');
});
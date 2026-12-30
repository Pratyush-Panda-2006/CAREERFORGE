import test from 'node:test';
import assert from 'node:assert/strict';
import { SaasLaunchpadRaftCluster } from './raft-consensus.js';

const fixedRandom = (value = 0.5) => () => value;

test('majority quorum is calculated from cluster size and elects a leader', () => {
  const cluster = new SaasLaunchpadRaftCluster({ nodeCount: 5, random: fixedRandom() });
  assert.equal(cluster.quorumSize, 3);
  assert.equal(cluster.startElection('node-1'), true);
  assert.equal(cluster.leaders.length, 1);
  assert.equal(cluster.leaders[0], 'node-1');
  assert.deepEqual(cluster.lastElection, { candidateId: 'node-1', term: 1, votes: 5, quorum: 3, won: true });
});

test('isolated candidate groups cause split votes without a majority; healing restores election', () => {
  const cluster = new SaasLaunchpadRaftCluster({ nodeCount: 5, random: fixedRandom() });
  cluster.setNetworkPartition([['node-1', 'node-2'], ['node-3', 'node-4'], ['node-5']]);
  assert.equal(cluster.startElection('node-1'), false);
  assert.equal(cluster.lastElection.votes, 2);
  assert.equal(cluster.leaders.length, 0);
  assert.equal(cluster.startElection('node-3'), false);
  assert.equal(cluster.lastElection.votes, 2);
  assert.equal(cluster.leaders.length, 0);
  cluster.healNetwork();
  assert.equal(cluster.startElection('node-1'), true);
  assert.equal(cluster.leaders[0], 'node-1');
});

test('terms increase for elections and vote-request messages are exchanged', () => {
  const cluster = new SaasLaunchpadRaftCluster({ nodeCount: 3, random: fixedRandom() });
  assert.equal(cluster.startElection('node-1'), true);
  assert.equal(cluster.term, 1);
  assert.equal(cluster.startElection('node-2'), true);
  assert.equal(cluster.term, 2);
  assert.equal(cluster.leaders[0], 'node-2');
  assert.ok(cluster.messages.some((message) => message.type === 'vote-request'));
});

test('leader failure triggers a replacement election when the remaining nodes form a quorum', () => {
  const cluster = new SaasLaunchpadRaftCluster({ nodeCount: 5, random: fixedRandom() });
  cluster.startElection('node-1');
  const replacement = cluster.handleNodeFailure('node-1');
  assert.equal(replacement, 'node-2');
  assert.deepEqual(cluster.leaders, ['node-2']);
  assert.equal(cluster.nodes.find((node) => node.id === 'node-1').role, 'Offline');
  assert.equal(cluster.lastElection.term, 2);
});

test('log replication commits only after majority acknowledgements', () => {
  const cluster = new SaasLaunchpadRaftCluster({ nodeCount: 5, random: fixedRandom() });
  cluster.startElection('node-1');
  const result = cluster.replicateLog('publish docs v2');
  assert.deepEqual(result, { committed: true, index: 0, acknowledgements: 5, reason: 'quorum' });
  assert.equal(cluster.commitIndex, 0);
  assert.ok(cluster.nodes.every((node) => node.log[0]?.command === 'publish docs v2'));
  assert.ok(cluster.nodes.every((node) => node.commitIndex === 0));
});

test('a log written without quorum remains uncommitted and is repaired after healing', () => {
  const cluster = new SaasLaunchpadRaftCluster({ nodeCount: 5, random: fixedRandom() });
  cluster.startElection('node-1');
  cluster.setNetworkPartition([['node-1', 'node-2'], ['node-3', 'node-4', 'node-5']]);
  const partial = cluster.replicateLog('pending minority write');
  assert.equal(partial.committed, false);
  assert.equal(cluster.commitIndex, -1);
  cluster.healNetwork();
  const committed = cluster.replicateLog('next command');
  assert.equal(committed.committed, true);
  assert.equal(committed.index, 1);
  assert.ok(cluster.nodes.every((node) => node.log.map((entry) => entry.command).join('|') === 'pending minority write|next command'));
  assert.ok(cluster.nodes.every((node) => node.commitIndex === 1));
});

test('randomized timeout bounds, heartbeat reset, and node recovery are deterministic with injected randomness', () => {
  const cluster = new SaasLaunchpadRaftCluster({ nodeCount: 3, electionTimeoutMin: 200, electionTimeoutMax: 300, random: fixedRandom(0.5) });
  assert.ok(cluster.nodes.every((node) => node.electionTimeout === 250));
  cluster.startElection('node-1');
  cluster.advanceTime(100);
  cluster.sendHeartbeats();
  assert.equal(cluster.nodes.find((node) => node.id === 'node-2').elapsedSinceHeartbeat, 0);
  cluster.handleNodeFailure('node-3');
  assert.equal(cluster.recoverNode('node-3'), true);
  assert.equal(cluster.nodes.find((node) => node.id === 'node-3').alive, true);
});

test('invalid partition and election arguments are rejected without mutating cluster state', () => {
  const cluster = new SaasLaunchpadRaftCluster({ nodeCount: 3, random: fixedRandom() });
  assert.throws(() => cluster.setNetworkPartition([['node-1'], ['node-1']]), TypeError);
  assert.throws(() => cluster.setNetworkPartition([['missing']]), RangeError);
  assert.throws(() => cluster.advanceTime(-1), RangeError);
  assert.equal(cluster.startElection('unknown'), false);
});

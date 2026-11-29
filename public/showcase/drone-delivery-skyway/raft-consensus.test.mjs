import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DroneDeliverySkywayRaftCluster } from './raft-consensus.js';

describe('DroneDeliverySkywayRaftCluster', () => {
    it('calculates majority quorum accurately for 3-node and 5-node clusters', () => {
        const threeNodeCluster = new DroneDeliverySkywayRaftCluster(3);
        const fiveNodeCluster = new DroneDeliverySkywayRaftCluster(5);

        assert.equal(threeNodeCluster.getMajorityQuorum(), 2);
        assert.equal(fiveNodeCluster.getMajorityQuorum(), 3);
    });

    it('increments term on every election and elects a leader when quorum is reached', () => {
        const cluster = new DroneDeliverySkywayRaftCluster(5);
        const firstElection = cluster.startElection(1);

        assert.equal(firstElection.elected, true);
        assert.equal(firstElection.term, 1);
        assert.equal(firstElection.leaderId, 1);
        assert.equal(cluster.getNode(1).state, 'Leader');

        const secondElection = cluster.startElection(2);
        assert.equal(secondElection.elected, true);
        assert.equal(secondElection.term, 2);
        assert.equal(cluster.getNode(2).state, 'Leader');
        assert.equal(cluster.getNode(1).state, 'Follower');
    });

    it('handles split votes without electing a leader while incrementing term', () => {
        const cluster = new DroneDeliverySkywayRaftCluster(5);
        const splitResult = cluster.startElection(1, { simulateSplitVote: true });

        assert.equal(splitResult.elected, false);
        assert.equal(splitResult.leaderId, null);
        assert.equal(splitResult.term, 1);
        assert.ok(splitResult.votes < cluster.getMajorityQuorum());
        assert.equal(cluster.getNode(1).state, 'Candidate');
        assert.equal(cluster.getLeader(), null);
    });

    it('replaces the leader automatically when the active leader fails', () => {
        const cluster = new DroneDeliverySkywayRaftCluster(5);
        cluster.startElection(1);
        assert.equal(cluster.getLeader().id, 1);

        const failureResult = cluster.handleNodeFailure(1);

        assert.equal(failureResult.handled, true);
        assert.equal(failureResult.wasLeader, true);
        assert.equal(cluster.getNode(1).alive, false);
        assert.equal(cluster.getNode(1).state, 'Dead');
        assert.ok(failureResult.replacement);
        assert.equal(failureResult.replacement.elected, true);
        assert.notEqual(failureResult.replacement.leaderId, 1);
        assert.equal(cluster.getLeader().id, failureResult.replacement.leaderId);
    });

    it('replicates and commits logs only when majority quorum is reachable', () => {
        const cluster = new DroneDeliverySkywayRaftCluster(5);
        cluster.startElection(5);

        const committedRes = cluster.replicateLog('DISPATCH:DRN-402->SKY-WEST-04');
        assert.equal(committedRes.committed, true);
        assert.equal(committedRes.acks, 5);

        cluster.togglePartition([1, 2, 3]);
        const minorityLeaderElection = cluster.startElection(4);
        assert.equal(minorityLeaderElection.elected, false);

        const partitionedReplication = cluster.replicateLog('DISPATCH:DRN-409->SKY-HUB-09');
        assert.equal(partitionedReplication.committed, false);
    });
});
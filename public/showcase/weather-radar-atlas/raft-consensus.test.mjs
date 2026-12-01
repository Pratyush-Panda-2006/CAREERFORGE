import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { WeatherRadarAtlasRaftCluster } from './raft-consensus.js';

describe('WeatherRadarAtlasRaftCluster', () => {
    it('calculates majority quorum accurately for 3-node and 5-node clusters', () => {
        const threeNodeCluster = new WeatherRadarAtlasRaftCluster(3);
        const fiveNodeCluster = new WeatherRadarAtlasRaftCluster(5);

        assert.equal(threeNodeCluster.getMajorityQuorum(), 2);
        assert.equal(fiveNodeCluster.getMajorityQuorum(), 3);
    });

    it('increments term on every election and elects a leader when quorum is reached', () => {
        const cluster = new WeatherRadarAtlasRaftCluster(5);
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
        const cluster = new WeatherRadarAtlasRaftCluster(5);
        const splitResult = cluster.startElection(1, { simulateSplitVote: true });

        assert.equal(splitResult.elected, false);
        assert.equal(splitResult.leaderId, null);
        assert.equal(splitResult.term, 1);
        assert.ok(splitResult.votes < cluster.getMajorityQuorum());
        assert.equal(cluster.getNode(1).state, 'Candidate');
        assert.equal(cluster.getLeader(), null);
    });

    it('replaces the leader automatically when the active leader fails', () => {
        const cluster = new WeatherRadarAtlasRaftCluster(5);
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
        const cluster = new WeatherRadarAtlasRaftCluster(5);
        cluster.startElection(5);

        const committedRes = cluster.replicateLog('RADAR_SCAN:Doppler-Sector-NW:Level-5');
        assert.equal(committedRes.committed, true);
        assert.equal(committedRes.acks, 5);

        cluster.togglePartition([1, 2, 3]);
        const minorityLeaderElection = cluster.startElection(4);
        assert.equal(minorityLeaderElection.elected, false);

        const partitionedReplication = cluster.replicateLog('RADAR_SCAN:Doppler-Sector-SE:Level-3');
        assert.equal(partitionedReplication.committed, false);
    });

    it('sends heartbeats and steps down if peer has higher term', () => {
        const cluster = new WeatherRadarAtlasRaftCluster(3);
        cluster.startElection(1);
        assert.equal(cluster.getLeader().id, 1);

        // Send normal heartbeat
        const hb1 = cluster.sendHeartbeats();
        assert.equal(hb1.sent, true);
        assert.equal(hb1.acks, 3);

        // Node 2 observes higher term
        cluster.getNode(2).currentTerm = 5;
        const hb2 = cluster.sendHeartbeats();
        assert.equal(hb2.sent, false);
        assert.equal(cluster.getNode(1).state, 'Follower');
    });

    it('handles non-leader node failure without triggering new election', () => {
        const cluster = new WeatherRadarAtlasRaftCluster(5);
        cluster.startElection(1);

        const res = cluster.handleNodeFailure(3);
        assert.equal(res.handled, true);
        assert.equal(res.wasLeader, false);
        assert.equal(res.replacement, null);
        assert.equal(cluster.getNode(3).alive, false);
        assert.equal(cluster.getLeader().id, 1);
    });

    it('revives dead node and syncs term', () => {
        const cluster = new WeatherRadarAtlasRaftCluster(3);
        cluster.startElection(1);
        cluster.handleNodeFailure(2);

        assert.equal(cluster.getNode(2).alive, false);
        const reviveRes = cluster.reviveNode(2);

        assert.equal(reviveRes.revived, true);
        assert.equal(cluster.getNode(2).alive, true);
        assert.equal(cluster.getNode(2).state, 'Follower');
        assert.equal(cluster.getNode(2).currentTerm, cluster.getHighestTerm());
    });
});

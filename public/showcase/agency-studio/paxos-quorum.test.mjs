import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AgencyStudioPaxosCluster,
  computeMajorityQuorum,
} from './paxos-quorum.js';

test('cluster sizing, majority quorum calculation, and input validation', () => {
  assert.equal(computeMajorityQuorum(1), 1);
  assert.equal(computeMajorityQuorum(3), 2);
  assert.equal(computeMajorityQuorum(4), 3);
  assert.equal(computeMajorityQuorum(5), 3);
  assert.equal(computeMajorityQuorum(7), 4);

  assert.throws(() => computeMajorityQuorum(0), RangeError);
  assert.throws(() => computeMajorityQuorum(-3), RangeError);
  assert.throws(() => computeMajorityQuorum(2.5), RangeError);
  assert.throws(() => new AgencyStudioPaxosCluster(0), RangeError);

  const cluster = new AgencyStudioPaxosCluster(5);
  assert.equal(cluster.acceptorCount, 5);
  assert.equal(cluster.quorumSize, 3);
  assert.equal(cluster.getOnlineCount(), 5);
  assert.equal(cluster.getChosenValue(), null);

  assert.throws(() => cluster.prepare('', 1, 'V'), TypeError);
  assert.throws(() => cluster.prepare('P1', 0, 'V'), RangeError);
  assert.throws(() => cluster.prepare('P1', -2, 'V'), RangeError);
  assert.throws(() => cluster.prepare('P1', 1, null), TypeError);
  assert.throws(() => cluster.prepare('P1', 1, undefined), TypeError);

  assert.equal(cluster.toggleAcceptorOnline(-1), false);
  assert.equal(cluster.toggleAcceptorOnline(99), false);
  assert.equal(cluster.toggleAcceptorOnline(0), false);
  assert.equal(cluster.getOnlineCount(), 4);
  assert.equal(cluster.toggleAcceptorOnline(0), true);
  assert.equal(cluster.getOnlineCount(), 5);
});

test('majority quorum acceptance reaches consensus even with minority offline nodes', () => {
  const cluster = new AgencyStudioPaxosCluster(5);

  // Take 2 of 5 acceptors offline; remaining 3 still meet majority quorum (3/5)
  cluster.setAcceptorOnline(0, false);
  cluster.setAcceptorOnline(4, false);
  assert.equal(cluster.getOnlineCount(), 3);

  const promises = cluster.prepare('P1', 1, 'RELEASE:BrandKit-v4');
  assert.equal(promises.length, 3);
  assert.ok(promises.every((p) => p.ok === true));

  const acceptRes = cluster.proposeAccept();
  assert.equal(acceptRes.accepted, true);
  assert.equal(acceptRes.acceptedCount, 3);
  assert.equal(acceptRes.chosenValue, 'RELEASE:BrandKit-v4');
  assert.equal(cluster.getChosenValue(), 'RELEASE:BrandKit-v4');
  assert.equal(cluster.verifySafetyInvariant().safe, true);
});

test('higher proposal preempts lower in-flight proposer in Phase 1 and Phase 2', () => {
  const cluster = new AgencyStudioPaxosCluster(5);

  // P1 finishes Phase 1 at ballot n=1
  const p1Promises = cluster.prepare('P1', 1, 'RELEASE:BrandKit-v4');
  assert.equal(p1Promises.filter((p) => p.ok).length, 5);

  // P2 preempts all acceptors with ballot n=2 before P1 sends Phase 2a Accept
  const p2Promises = cluster.prepare('P2', 2, 'CANARY:MeshEngine-v9');
  assert.equal(p2Promises.filter((p) => p.ok).length, 5);

  // P1 attempts Phase 2a with stale n=1 -> NACKed because promisedN=2 > 1
  const p1Accept = cluster.proposeAccept('P1');
  assert.equal(p1Accept.accepted, false);
  assert.equal(p1Accept.reason, 'PREEMPTED');
  assert.equal(p1Accept.acceptedCount, 0);
  assert.equal(p1Accept.rejectedCount, 5);
  assert.equal(cluster.getChosenValue(), null);

  // P2 commits cleanly at n=2
  const p2Accept = cluster.proposeAccept('P2');
  assert.equal(p2Accept.accepted, true);
  assert.equal(p2Accept.chosenValue, 'CANARY:MeshEngine-v9');
  assert.equal(cluster.getChosenValue(), 'CANARY:MeshEngine-v9');

  // Equal or lower Phase 1a ballot from P3 is rejected
  const tieResponses = cluster.prepare('P3', 2, 'STALE:TieBallot');
  assert.equal(tieResponses.length, 5);
  assert.ok(tieResponses.every((r) => r.ok === false && r.reason === 'PREEMPTED'));

  const blockedAccept = cluster.proposeAccept('P3');
  assert.equal(blockedAccept.accepted, false);
  assert.equal(blockedAccept.reason, 'INSUFFICIENT_PROMISES');
  assert.equal(cluster.getChosenValue(), 'CANARY:MeshEngine-v9');
});

test('previously accepted value adoption preserves single-decree safety across quorums', () => {
  const cluster = new AgencyStudioPaxosCluster(5);

  // Round 1: P1 chooses RELEASE:BrandKit-v4 across all 5 acceptors
  cluster.prepare('P1', 1, 'RELEASE:BrandKit-v4');
  const round1 = cluster.proposeAccept();
  assert.equal(round1.accepted, true);
  assert.equal(cluster.getChosenValue(), 'RELEASE:BrandKit-v4');

  // Partition 2 nodes offline; remaining 3 nodes still intersect Round 1 quorum
  cluster.setAcceptorOnline(0, false);
  cluster.setAcceptorOnline(1, false);

  // Round 2: P2 proposes a conflicting value, but MUST adopt RELEASE:BrandKit-v4
  const round2Promises = cluster.prepare('P2', 2, 'OVERRIDE:Fallback-v1');
  assert.equal(round2Promises.length, 3);
  assert.ok(round2Promises.every((p) => p.ok && p.acceptedValue === 'RELEASE:BrandKit-v4'));

  const round2Accept = cluster.proposeAccept('P2');
  assert.equal(round2Accept.accepted, true);
  assert.equal(round2Accept.adoptedPriorValue, true);
  assert.equal(round2Accept.proposedValue, 'RELEASE:BrandKit-v4');
  assert.equal(round2Accept.chosenValue, 'RELEASE:BrandKit-v4');
  assert.equal(cluster.getChosenValue(), 'RELEASE:BrandKit-v4');
  assert.equal(cluster.verifySafetyInvariant().safe, true);
  assert.deepEqual(cluster.verifySafetyInvariant().uniqueValues, ['RELEASE:BrandKit-v4']);
});

test('receivePromise selects value with highest acceptedN regardless of arrival order and deduplicates acceptors', () => {
  const cluster = new AgencyStudioPaxosCluster(5);

  cluster.prepare('P1', 10, 'CANDIDATE_NEW', { autoDeliverPromises: false });

  // Deliver higher acceptedN first, then lower acceptedN, then duplicate, then invalid/stale
  assert.equal(
    cluster.receivePromise(0, { ok: true, acceptedN: 4, acceptedValue: 'DECREE_N4' }),
    true,
  );
  assert.equal(
    cluster.receivePromise(1, { ok: true, acceptedN: 2, acceptedValue: 'DECREE_N2' }),
    true,
  );
  assert.equal(
    cluster.receivePromise(2, { ok: true, acceptedN: 7, acceptedValue: 0 }),
    true,
  );
  // Duplicate from acceptor 1 with same acceptedN should not double-count promises
  assert.equal(
    cluster.receivePromise(1, { ok: true, acceptedN: 2, acceptedValue: 'DECREE_N2' }),
    true,
  );
  // Reject non-ok, stale ballot, and out-of-range acceptorId
  assert.equal(cluster.receivePromise(3, { ok: false, acceptedN: 9, acceptedValue: 'BAD' }), false);
  assert.equal(
    cluster.receivePromise(3, { ok: true, n: 9, acceptedN: 9, acceptedValue: 'STALE' }),
    false,
  );
  assert.equal(
    cluster.receivePromise(99, { ok: true, acceptedN: 9, acceptedValue: 'OOB' }),
    false,
  );

  // Proposer holds 3 unique valid promises and adopted value 0 from highest acceptedN=7
  const res = cluster.proposeAccept('P1');
  assert.equal(res.accepted, true);
  assert.equal(res.adoptedPriorValue, true);
  assert.equal(res.chosenValue, 0);
  assert.equal(cluster.getChosenValue(), 0);
});

test('split-quorum safety blocks minority commits and prevents conflicting decisions', () => {
  // Scenario A: 3 of 5 acceptors offline -> Phase 1b falls short of quorum (2 < 3)
  const partitioned = new AgencyStudioPaxosCluster(5);
  partitioned.setAcceptorOnline(0, false);
  partitioned.setAcceptorOnline(1, false);
  partitioned.setAcceptorOnline(2, false);

  const minorityPromises = partitioned.prepare('P1', 1, 'BLOCKED_VALUE');
  assert.equal(minorityPromises.length, 2);
  const blockedRes = partitioned.proposeAccept();
  assert.equal(blockedRes.accepted, false);
  assert.equal(blockedRes.reason, 'INSUFFICIENT_PROMISES');
  assert.equal(partitioned.getChosenValue(), null);

  // Scenario B: Partial Phase 2a reaches only 2 nodes (not chosen), then disjoint majority chooses another value
  const split = new AgencyStudioPaxosCluster(5);
  split.prepare('P1', 1, 'ALPHA_DECREE');
  const partialP1 = split.proposeAccept({ proposerId: 'P1', targetAcceptorIds: [0, 1] });
  assert.equal(partialP1.accepted, false);
  assert.equal(partialP1.acceptedCount, 2);
  assert.equal(split.getChosenValue(), null);

  // P2 prepares across {2, 3, 4} (none accepted ALPHA_DECREE) and commits BETA_DECREE
  split.prepare('P2', 2, 'BETA_DECREE', { targetAcceptorIds: [2, 3, 4] });
  const commitP2 = split.proposeAccept({ proposerId: 'P2', targetAcceptorIds: [2, 3, 4] });
  assert.equal(commitP2.accepted, true);
  assert.equal(split.getChosenValue(), 'BETA_DECREE');

  // Late P1 Phase 2a reaching Acc-2 must be rejected because Acc-2 promised n=2
  const lateP1 = split.proposeAccept({ proposerId: 'P1', targetAcceptorIds: [2] });
  assert.equal(lateP1.accepted, false);
  assert.equal(lateP1.rejectedCount, 1);
  assert.equal(split.getChosenValue(), 'BETA_DECREE');
  assert.equal(split.verifySafetyInvariant().safe, true);

  // Scenario C: Partial Phase 2a overlaps P2's Phase 1 quorum -> P2 adopts partial value
  const overlap = new AgencyStudioPaxosCluster(5);
  overlap.prepare('P1', 1, 'OVERLAP_DECREE');
  overlap.proposeAccept({ proposerId: 'P1', targetAcceptorIds: [0, 1] });
  assert.equal(overlap.getChosenValue(), null);

  overlap.prepare('P2', 2, 'OTHER_DECREE', { targetAcceptorIds: [1, 2, 3] });
  const overlapRes = overlap.proposeAccept({ proposerId: 'P2', targetAcceptorIds: [1, 2, 3] });
  assert.equal(overlapRes.accepted, true);
  assert.equal(overlapRes.adoptedPriorValue, true);
  assert.equal(overlapRes.chosenValue, 'OVERLAP_DECREE');

  // Scenario D: Nodes crash after Phase 1b before Phase 2a completes
  const midCrash = new AgencyStudioPaxosCluster(5);
  midCrash.prepare('P1', 1, 'CRASH_TEST');
  midCrash.setAcceptorOnline(0, false);
  midCrash.setAcceptorOnline(1, false);
  midCrash.setAcceptorOnline(2, false);
  const crashAccept = midCrash.proposeAccept('P1');
  assert.equal(crashAccept.accepted, false);
  assert.equal(crashAccept.reason, 'INSUFFICIENT_ACCEPT_QUORUM');
  assert.equal(crashAccept.acceptedCount, 2);
  assert.equal(midCrash.getChosenValue(), null);
});

test('RPC message timeline log captures Phase 1a/1b and Phase 2a/2b lifecycle and snapshot isolates state', () => {
  const cluster = new AgencyStudioPaxosCluster(3);
  cluster.setAcceptorOnline(2, false);

  cluster.prepare('P1', 1, 'STUDIO_SYNC');
  cluster.proposeAccept('P1');

  const snapshot = cluster.getSnapshot();
  const types = snapshot.rpcLog.map((entry) => entry.type);

  assert.ok(types.includes('NODE_OFFLINE'));
  assert.ok(types.includes('PREPARE'));
  assert.ok(types.includes('PROMISE'));
  assert.ok(types.includes('OFFLINE_DROP'));
  assert.ok(types.includes('ACCEPT'));
  assert.ok(types.includes('ACCEPTED'));
  assert.equal(cluster.getChosenValue(), 'STUDIO_SYNC');

  // Mutating returned snapshot must not mutate internal state
  snapshot.acceptors[0].promisedN = 999;
  snapshot.rpcLog.push({ type: 'BOGUS' });
  assert.equal(cluster.acceptors[0].promisedN, 1);
  assert.ok(!cluster.rpcLog.some((entry) => entry.type === 'BOGUS'));
});

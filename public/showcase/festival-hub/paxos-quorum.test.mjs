import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FestivalHubPaxosCluster,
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
  assert.throws(() => new FestivalHubPaxosCluster(0), RangeError);

  const cluster = new FestivalHubPaxosCluster(5);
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
  const cluster = new FestivalHubPaxosCluster(5);

  // Take 2 acceptors offline: 3 remain online, which still equals majority quorum (3/5)
  cluster.setAcceptorOnline(0, false);
  cluster.setAcceptorOnline(4, false);
  assert.equal(cluster.getOnlineCount(), 3);

  const promises = cluster.prepare('P1', 1, 'MAIN_STAGE: NEON_APEX_21:00');
  assert.equal(promises.length, 3);
  assert.ok(promises.every((p) => p.ok === true));

  const acceptRes = cluster.proposeAccept();
  assert.equal(acceptRes.accepted, true);
  assert.equal(acceptRes.acceptedCount, 3);
  assert.equal(acceptRes.chosenValue, 'MAIN_STAGE: NEON_APEX_21:00');
  assert.equal(cluster.getChosenValue(), 'MAIN_STAGE: NEON_APEX_21:00');
  assert.equal(cluster.verifySafetyInvariant().safe, true);
});

test('higher proposal preempts lower in-flight proposer in both Phase 1 and Phase 2', () => {
  const cluster = new FestivalHubPaxosCluster(5);

  // P1 completes Phase 1 with ballot n=1
  const p1Promises = cluster.prepare('P1', 1, 'STAGE_ALPHA');
  assert.equal(p1Promises.filter((p) => p.ok).length, 5);

  // P2 preempts all acceptors with higher ballot n=2 before P1 enters Phase 2a
  const p2Promises = cluster.prepare('P2', 2, 'STAGE_BETA');
  assert.equal(p2Promises.filter((p) => p.ok).length, 5);

  // P1 attempts Phase 2a with stale ballot n=1 -> rejected by all acceptors (promisedN=2)
  const p1Accept = cluster.proposeAccept('P1');
  assert.equal(p1Accept.accepted, false);
  assert.equal(p1Accept.reason, 'PREEMPTED');
  assert.equal(p1Accept.acceptedCount, 0);
  assert.equal(p1Accept.rejectedCount, 5);
  assert.equal(cluster.getChosenValue(), null);

  // P2 proceeds to Phase 2a with ballot n=2 -> succeeds
  const p2Accept = cluster.proposeAccept('P2');
  assert.equal(p2Accept.accepted, true);
  assert.equal(p2Accept.chosenValue, 'STAGE_BETA');
  assert.equal(cluster.getChosenValue(), 'STAGE_BETA');

  // Equal or lower Phase 1a ballot is rejected by acceptors
  const tieResponses = cluster.prepare('P3', 2, 'STAGE_GAMMA');
  assert.equal(tieResponses.length, 5);
  assert.ok(tieResponses.every((r) => r.ok === false && r.reason === 'PREEMPTED'));

  const staleAccept = cluster.proposeAccept('P3');
  assert.equal(staleAccept.accepted, false);
  assert.equal(staleAccept.reason, 'INSUFFICIENT_PROMISES');
  assert.equal(cluster.getChosenValue(), 'STAGE_BETA');
});

test('previously accepted value adoption preserves single-decree safety across quorums', () => {
  const cluster = new FestivalHubPaxosCluster(5);

  // Round 1: P1 chooses LASER_OVERDRIVE across Acc-0..4
  cluster.prepare('P1', 1, 'LASER_OVERDRIVE');
  const round1 = cluster.proposeAccept();
  assert.equal(round1.accepted, true);
  assert.equal(cluster.getChosenValue(), 'LASER_OVERDRIVE');

  // Partition 2 nodes offline; remaining 3 nodes still intersect round 1's quorum
  cluster.setAcceptorOnline(0, false);
  cluster.setAcceptorOnline(1, false);

  // Round 2: P2 proposes a completely different value, but MUST adopt LASER_OVERDRIVE
  const round2Promises = cluster.prepare('P2', 2, 'CONFLICTING_SHOW');
  assert.equal(round2Promises.filter((p) => p.ok).length, 3);

  const round2 = cluster.proposeAccept('P2');
  assert.equal(round2.accepted, true);
  assert.equal(round2.adoptedPriorValue, true);
  assert.equal(round2.proposedValue, 'LASER_OVERDRIVE');
  assert.equal(round2.chosenValue, 'LASER_OVERDRIVE');
  assert.equal(cluster.getChosenValue(), 'LASER_OVERDRIVE');
  assert.deepEqual(cluster.verifySafetyInvariant(), {
    safe: true,
    decidedCount: 2,
    uniqueValues: ['LASER_OVERDRIVE'],
  });
});

test('receivePromise adopts value with strictly highest acceptedN and deduplicates safely', () => {
  const cluster = new FestivalHubPaxosCluster(5);

  // Prepare without auto-delivery so promises can be delivered manually via receivePromise()
  cluster.prepare('P1', 10, 'ORIGINAL_VALUE', { autoDeliverPromises: false });

  // Stale ballot promise must be ignored
  assert.equal(
    cluster.receivePromise(0, { ok: true, acceptorId: 0, n: 9, acceptedN: 8, acceptedValue: 'STALE_VAL' }),
    false,
  );
  // NACK promise must return false
  assert.equal(
    cluster.receivePromise(0, { ok: false, acceptorId: 0, n: 10, promisedN: 12 }),
    false,
  );

  // Deliver promise with acceptedN=2 first, then higher acceptedN=7, then lower acceptedN=4
  assert.equal(
    cluster.receivePromise(0, { ok: true, acceptorId: 0, n: 10, acceptedN: 2, acceptedValue: 'DECREE_N2' }),
    true,
  );
  // Duplicate promise from acceptor 0 does not inflate quorum count
  assert.equal(
    cluster.receivePromise(0, { ok: true, acceptorId: 0, n: 10, acceptedN: 2, acceptedValue: 'DECREE_N2' }),
    true,
  );
  assert.equal(cluster.proposers.get('P1').promises.length, 1);

  assert.equal(
    cluster.receivePromise(1, { ok: true, acceptorId: 1, n: 10, acceptedN: 7, acceptedValue: 'DECREE_N7' }),
    true,
  );
  assert.equal(
    cluster.receivePromise(2, { ok: true, acceptorId: 2, n: 10, acceptedN: 4, acceptedValue: 'DECREE_N4' }),
    true,
  );

  assert.equal(cluster.proposers.get('P1').promises.length, 3);
  assert.equal(cluster.proposers.get('P1').valueToPropose, 'DECREE_N7');

  const res = cluster.proposeAccept('P1');
  assert.equal(res.accepted, true);
  assert.equal(res.adoptedPriorValue, true);
  assert.equal(res.chosenValue, 'DECREE_N7');
});

test('split-quorum safety prevents minority commits and avoids split-brain during partial Phase 2a', () => {
  // Scenario A: Minority partition cannot commit in Phase 1 or Phase 2
  const partitioned = new FestivalHubPaxosCluster(5);
  partitioned.toggleAcceptorOnline(0);
  partitioned.toggleAcceptorOnline(1);
  partitioned.toggleAcceptorOnline(2);
  assert.equal(partitioned.getOnlineCount(), 2);

  const minorityPromises = partitioned.prepare('P1', 1, 'MINORITY_DECREE');
  assert.equal(minorityPromises.length, 2);

  const blockedRes = partitioned.proposeAccept();
  assert.equal(blockedRes.accepted, false);
  assert.equal(blockedRes.reason, 'INSUFFICIENT_PROMISES');
  assert.equal(partitioned.getChosenValue(), null);

  // Scenario B: Partial Phase 2a reaches only 2 nodes (not chosen), then disjoint majority chooses another value
  const split = new FestivalHubPaxosCluster(5);
  split.prepare('P1', 1, 'ALPHA_STAGE');
  const partialP1 = split.proposeAccept({ proposerId: 'P1', targetAcceptorIds: [0, 1] });
  assert.equal(partialP1.accepted, false);
  assert.equal(partialP1.acceptedCount, 2);
  assert.equal(split.getChosenValue(), null);

  // P2 prepares across {2, 3, 4} (none accepted ALPHA_STAGE) and commits BETA_STAGE
  split.prepare('P2', 2, 'BETA_STAGE', { targetAcceptorIds: [2, 3, 4] });
  const commitP2 = split.proposeAccept({ proposerId: 'P2', targetAcceptorIds: [2, 3, 4] });
  assert.equal(commitP2.accepted, true);
  assert.equal(split.getChosenValue(), 'BETA_STAGE');

  // Late P1 Phase 2a reaching Acc-2 must be rejected because Acc-2 promised n=2
  const lateP1 = split.proposeAccept({ proposerId: 'P1', targetAcceptorIds: [2] });
  assert.equal(lateP1.accepted, false);
  assert.equal(lateP1.rejectedCount, 1);
  assert.equal(split.getChosenValue(), 'BETA_STAGE');
  assert.equal(split.verifySafetyInvariant().safe, true);

  // Scenario C: Partial Phase 2a overlaps P2's Phase 1 quorum -> P2 adopts partial value
  const overlap = new FestivalHubPaxosCluster(5);
  overlap.prepare('P1', 1, 'OVERLAP_DECREE');
  overlap.proposeAccept({ proposerId: 'P1', targetAcceptorIds: [0, 1] });
  assert.equal(overlap.getChosenValue(), null);

  overlap.prepare('P2', 2, 'OTHER_DECREE', { targetAcceptorIds: [1, 2, 3] });
  const overlapRes = overlap.proposeAccept({ proposerId: 'P2', targetAcceptorIds: [1, 2, 3] });
  assert.equal(overlapRes.accepted, true);
  assert.equal(overlapRes.adoptedPriorValue, true);
  assert.equal(overlapRes.chosenValue, 'OVERLAP_DECREE');
});

test('RPC message timeline log captures Phase 1a/1b and Phase 2a/2b lifecycle accurately', () => {
  const cluster = new FestivalHubPaxosCluster(3);
  cluster.setAcceptorOnline(2, false);

  cluster.prepare('P1', 1, 'DOME_SYNC');
  cluster.proposeAccept('P1');

  const snapshot = cluster.getSnapshot();
  const types = snapshot.rpcLog.map((entry) => entry.type);

  assert.ok(types.includes('NODE_OFFLINE'));
  assert.ok(types.includes('PREPARE'));
  assert.ok(types.includes('PROMISE'));
  assert.ok(types.includes('OFFLINE_DROP'));
  assert.ok(types.includes('ACCEPT'));
  assert.ok(types.includes('ACCEPTED'));
  assert.equal(cluster.getChosenValue(), 'DOME_SYNC');
});

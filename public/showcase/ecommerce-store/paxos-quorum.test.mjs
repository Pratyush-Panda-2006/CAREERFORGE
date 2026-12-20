import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EcommerceStorePaxosCluster,
  computeMajorityQuorum,
} from './paxos-quorum.js';

test('computeMajorityQuorum, constructor validation, and node online/offline toggling', () => {
  assert.equal(computeMajorityQuorum(1), 1);
  assert.equal(computeMajorityQuorum(3), 2);
  assert.equal(computeMajorityQuorum(5), 3);
  assert.equal(computeMajorityQuorum(7), 4);

  assert.throws(() => computeMajorityQuorum(0), RangeError);
  assert.throws(() => computeMajorityQuorum(-3), RangeError);
  assert.throws(() => computeMajorityQuorum(2.5), RangeError);
  assert.throws(() => new EcommerceStorePaxosCluster(0), RangeError);

  const cluster = new EcommerceStorePaxosCluster(5);
  assert.equal(cluster.acceptorCount, 5);
  assert.equal(cluster.quorumSize, 3);
  assert.equal(cluster.getOnlineCount(), 5);
  assert.equal(cluster.getChosenValue(), null);

  assert.throws(() => cluster.prepare('', 1, 'ORDER:100'), TypeError);
  assert.throws(() => cluster.prepare('P1', 0, 'ORDER:100'), RangeError);
  assert.throws(() => cluster.prepare('P1', -2, 'ORDER:100'), RangeError);
  assert.throws(() => cluster.prepare('P1', Number.NaN, 'ORDER:100'), RangeError);
  assert.throws(() => cluster.prepare('P1', 1, null), TypeError);
  assert.throws(() => cluster.prepare('P1', 1, undefined), TypeError);

  assert.equal(cluster.toggleAcceptorOnline(-1), false);
  assert.equal(cluster.toggleAcceptorOnline(99), false);
  assert.equal(cluster.toggleAcceptorOnline(0), false);
  assert.equal(cluster.getOnlineCount(), 4);
  assert.equal(cluster.toggleAcceptorOnline(0), true);
  assert.equal(cluster.getOnlineCount(), 5);
});

test('majority quorum acceptance reaches consensus with minority offline nodes and supports falsy values', () => {
  const cluster = new EcommerceStorePaxosCluster(5);

  // Take 2 of 5 store acceptors offline; remaining 3 satisfy majority quorum (3/5)
  cluster.setAcceptorOnline(0, false);
  cluster.setAcceptorOnline(4, false);
  assert.equal(cluster.getOnlineCount(), 3);

  const promises = cluster.prepare('P1', 1, 'CHECKOUT:ORDER-8821-COMMIT');
  assert.equal(promises.length, 3);
  assert.ok(promises.every((p) => p.ok === true));

  const acceptRes = cluster.proposeAccept('P1');
  assert.equal(acceptRes.accepted, true);
  assert.equal(acceptRes.acceptedCount, 3);
  assert.equal(acceptRes.chosenValue, 'CHECKOUT:ORDER-8821-COMMIT');
  assert.equal(cluster.getChosenValue(), 'CHECKOUT:ORDER-8821-COMMIT');
  assert.equal(cluster.verifySafetyInvariant().safe, true);

  // Falsy values (0, false, '') are valid decrees and must not be treated as null/undecided
  const zeroCluster = new EcommerceStorePaxosCluster(3);
  zeroCluster.setAcceptorOnline(2, false);
  zeroCluster.prepare('P1', 1, 0);
  const zeroRes = zeroCluster.proposeAccept('P1');
  assert.equal(zeroRes.accepted, true);
  assert.equal(zeroRes.chosenValue, 0);
  assert.equal(zeroCluster.getChosenValue(), 0);
});

test('higher proposal preempts lower in-flight proposer in Phase 1 and Phase 2', () => {
  const cluster = new EcommerceStorePaxosCluster(5);

  // P1 collects Phase 1b promises at ballot n=1
  const p1Promises = cluster.prepare('P1', 1, 'CHECKOUT:ORDER-8821-COMMIT');
  assert.equal(p1Promises.filter((p) => p.ok).length, 5);

  // P2 preempts all acceptors with ballot n=2 before P1 sends Phase 2a Accept
  const p2Promises = cluster.prepare('P2', 2, 'INVENTORY:SKU-409-RESERVE');
  assert.equal(p2Promises.filter((p) => p.ok).length, 5);

  // P1 attempts Phase 2a with stale n=1 -> NACKed because promisedN=2 > 1
  const p1Accept = cluster.proposeAccept('P1');
  assert.equal(p1Accept.accepted, false);
  assert.equal(p1Accept.reason, 'PREEMPTED');
  assert.equal(p1Accept.acceptedCount, 0);
  assert.equal(p1Accept.rejectedCount, 5);
  assert.equal(cluster.getChosenValue(), null);

  // P2 completes Phase 2a cleanly at n=2
  const p2Accept = cluster.proposeAccept('P2');
  assert.equal(p2Accept.accepted, true);
  assert.equal(p2Accept.chosenValue, 'INVENTORY:SKU-409-RESERVE');
  assert.equal(cluster.getChosenValue(), 'INVENTORY:SKU-409-RESERVE');

  // Equal or lower Phase 1a ballot from P3 is rejected
  const tieResponses = cluster.prepare('P3', 2, 'PRICING:STALE-TIE');
  assert.equal(tieResponses.length, 5);
  assert.ok(tieResponses.every((r) => r.ok === false && r.reason === 'PREEMPTED'));

  const blockedAccept = cluster.proposeAccept('P3');
  assert.equal(blockedAccept.accepted, false);
  assert.equal(blockedAccept.reason, 'INSUFFICIENT_PROMISES');
  assert.equal(cluster.getChosenValue(), 'INVENTORY:SKU-409-RESERVE');
});

test('previously accepted value adoption preserves single-decree safety across overlapping quorums', () => {
  const cluster = new EcommerceStorePaxosCluster(5);

  // Round 1: Only nodes {0, 1, 2} are online; P1 commits CHECKOUT:ORDER-8821-COMMIT
  cluster.setAcceptorOnline(3, false);
  cluster.setAcceptorOnline(4, false);
  cluster.prepare('P1', 1, 'CHECKOUT:ORDER-8821-COMMIT');
  const round1 = cluster.proposeAccept('P1');
  assert.equal(round1.accepted, true);
  assert.equal(cluster.getChosenValue(), 'CHECKOUT:ORDER-8821-COMMIT');

  // Nodes {0, 1} go offline while {3, 4} recover; {2, 3, 4} form a new majority quorum
  cluster.setAcceptorOnline(0, false);
  cluster.setAcceptorOnline(1, false);
  cluster.setAcceptorOnline(3, true);
  cluster.setAcceptorOnline(4, true);

  // Round 2: P2 proposes a conflicting decree, but Acc-2 forces adoption of Round 1's value
  const round2Promises = cluster.prepare('P2', 2, 'PRICING:OVERRIDE-FLASH-50');
  assert.equal(round2Promises.length, 3);
  assert.equal(round2Promises.find((p) => p.acceptorId === 2)?.acceptedValue, 'CHECKOUT:ORDER-8821-COMMIT');

  const round2Accept = cluster.proposeAccept('P2');
  assert.equal(round2Accept.accepted, true);
  assert.equal(round2Accept.adoptedPriorValue, true);
  assert.equal(round2Accept.proposedValue, 'CHECKOUT:ORDER-8821-COMMIT');
  assert.equal(round2Accept.chosenValue, 'CHECKOUT:ORDER-8821-COMMIT');
  assert.equal(cluster.getChosenValue(), 'CHECKOUT:ORDER-8821-COMMIT');

  const safety = cluster.verifySafetyInvariant();
  assert.equal(safety.safe, true);
  assert.deepEqual(safety.uniqueValues, ['CHECKOUT:ORDER-8821-COMMIT']);
});

test('receivePromise selects highest acceptedN regardless of arrival order and deduplicates acceptors', () => {
  const cluster = new EcommerceStorePaxosCluster(5);

  cluster.prepare('P1', 10, 'CANDIDATE_NEW', { autoDeliverPromises: false });

  // Deliver higher acceptedN first, then lower acceptedN, then highest with falsy value 0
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
  // Duplicate from acceptor 1 must not double-count promises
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
  const partitioned = new EcommerceStorePaxosCluster(5);
  partitioned.setAcceptorOnline(0, false);
  partitioned.setAcceptorOnline(1, false);
  partitioned.setAcceptorOnline(2, false);

  const minorityPromises = partitioned.prepare('P1', 1, 'BLOCKED_VALUE');
  assert.equal(minorityPromises.length, 2);
  const blockedRes = partitioned.proposeAccept();
  assert.equal(blockedRes.accepted, false);
  assert.equal(blockedRes.reason, 'INSUFFICIENT_PROMISES');
  assert.equal(partitioned.getChosenValue(), null);

  // Scenario B: Partial Phase 2a reaches only 2 nodes, then disjoint majority chooses another value
  const split = new EcommerceStorePaxosCluster(5);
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

  // Late P1 Phase 2a reaching Acc-2 is rejected because Acc-2 promised n=2
  const lateP1 = split.proposeAccept({ proposerId: 'P1', targetAcceptorIds: [2] });
  assert.equal(lateP1.accepted, false);
  assert.equal(lateP1.rejectedCount, 1);
  assert.equal(split.getChosenValue(), 'BETA_DECREE');
  assert.equal(split.verifySafetyInvariant().safe, true);

  // Scenario C: Partial Phase 2a overlaps P2's Phase 1 quorum -> P2 adopts partial value
  const overlap = new EcommerceStorePaxosCluster(5);
  overlap.prepare('P1', 1, 'OVERLAP_DECREE');
  overlap.proposeAccept({ proposerId: 'P1', targetAcceptorIds: [0, 1] });
  assert.equal(overlap.getChosenValue(), null);

  overlap.prepare('P2', 2, 'OTHER_DECREE', { targetAcceptorIds: [1, 2, 3] });
  const overlapRes = overlap.proposeAccept({ proposerId: 'P2', targetAcceptorIds: [1, 2, 3] });
  assert.equal(overlapRes.accepted, true);
  assert.equal(overlapRes.adoptedPriorValue, true);
  assert.equal(overlapRes.chosenValue, 'OVERLAP_DECREE');

  // Scenario D: Nodes crash after Phase 1b before Phase 2a completes
  const midCrash = new EcommerceStorePaxosCluster(5);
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

test('RPC message timeline log captures lifecycle and snapshot isolates internal state', () => {
  const cluster = new EcommerceStorePaxosCluster(3);
  cluster.setAcceptorOnline(2, false);

  cluster.prepare('P1', 1, 'STORE_SYNC');
  cluster.proposeAccept('P1');

  const snapshot = cluster.getSnapshot();
  const types = snapshot.rpcLog.map((entry) => entry.type);

  assert.ok(types.includes('NODE_OFFLINE'));
  assert.ok(types.includes('PREPARE'));
  assert.ok(types.includes('PROMISE'));
  assert.ok(types.includes('OFFLINE_DROP'));
  assert.ok(types.includes('ACCEPT'));
  assert.ok(types.includes('ACCEPTED'));
  assert.equal(cluster.getChosenValue(), 'STORE_SYNC');

  // Mutating returned snapshot must not mutate internal state
  snapshot.acceptors[0].promisedN = 999;
  snapshot.rpcLog.push({ type: 'BOGUS' });
  assert.equal(cluster.acceptors[0].promisedN, 1);
  assert.ok(!cluster.rpcLog.some((entry) => entry.type === 'BOGUS'));

  assert.equal(cluster.clearRpcLog(), 0);
  assert.equal(cluster.rpcLog.length, 0);
  assert.equal(cluster.getChosenValue(), 'STORE_SYNC');
});

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CybersecuritySentinelTwoPhaseCoordinator,
  TX_STATES,
  PARTICIPANT_STATES,
  VOTE_MODES,
  CRASH_STAGES,
  WAL_TYPES
} from './two-phase-commit.js';

function createDeterministicCoordinator(participants) {
  let clock = 0;
  return new CybersecuritySentinelTwoPhaseCoordinator({
    participants,
    now: () => {
      clock += 1;
      return `2026-12-30T00:00:${String(clock).padStart(2, '0')}Z`;
    }
  });
}

describe('CybersecuritySentinelTwoPhaseCoordinator - Unanimous Commit', () => {
  test('commits atomically when all shards vote READY and flushes WAL decision before ACKs', () => {
    const coord = createDeterministicCoordinator();
    const ops = [
      { action: 'ISOLATE_ENDPOINT', target: 'ws-prod-42' },
      { action: 'REVOKE_SESSION', target: 'svc-gateway-03' }
    ];

    const beginRes = coord.beginTransaction('TX-1001', ops);
    assert.strictEqual(beginRes.ok, true);
    assert.strictEqual(coord.coordinatorState, TX_STATES.INIT);
    for (const shard of coord.participants) {
      assert.strictEqual(shard.state, PARTICIPANT_STATES.INIT);
      assert.strictEqual(shard.lockedResources.length, 2);
    }

    const prepRes = coord.runPreparePhase();
    assert.strictEqual(prepRes.allPrepared, true);
    assert.strictEqual(prepRes.prepareDecision, 'COMMIT');
    assert.strictEqual(coord.coordinatorState, TX_STATES.PREPARED);
    assert.strictEqual(prepRes.abortedParticipants.length, 0);
    assert.strictEqual(prepRes.timedOutParticipants.length, 0);
    for (const shard of coord.participants) {
      assert.strictEqual(shard.state, PARTICIPANT_STATES.PREPARED);
      assert.strictEqual(shard.lastVote, WAL_TYPES.VOTE_COMMIT);
      assert.strictEqual(shard.preparedTxId, 'TX-1001');
    }

    const commitRes = coord.runCommitOrAbort();
    assert.strictEqual(commitRes.decision, 'COMMIT');
    assert.strictEqual(commitRes.state, TX_STATES.COMMITTED);
    assert.strictEqual(coord.coordinatorState, TX_STATES.COMMITTED);

    for (const shard of coord.participants) {
      assert.strictEqual(shard.state, PARTICIPANT_STATES.COMMITTED);
      assert.strictEqual(shard.committedOps.length, 2);
      assert.strictEqual(shard.preparedTxId, null);
      assert.strictEqual(shard.lockedResources.length, 0);
      assert.deepStrictEqual(shard.appliedTxIds, ['TX-1001']);
    }

    // Verify strict Write-Ahead Logging order: DECISION_COMMIT precedes all PARTICIPANT_ACKs
    const wal = coord.getWalSnapshot();
    const beginIdx = wal.findIndex((e) => e.type === WAL_TYPES.BEGIN);
    const prepareIdx = wal.findIndex((e) => e.type === WAL_TYPES.PREPARE_SENT);
    const decisionIdx = wal.findIndex((e) => e.type === WAL_TYPES.DECISION_COMMIT);
    const firstAckIdx = wal.findIndex((e) => e.type === WAL_TYPES.PARTICIPANT_ACK);
    const completeIdx = wal.findIndex((e) => e.type === WAL_TYPES.COMPLETE);

    assert.ok(beginIdx >= 0);
    assert.ok(prepareIdx > beginIdx);
    assert.ok(decisionIdx > prepareIdx);
    assert.ok(firstAckIdx > decisionIdx);
    assert.ok(completeIdx > firstAckIdx);

    // Monotonic LSNs
    for (let i = 1; i < wal.length; i += 1) {
      assert.strictEqual(wal[i].lsn, wal[i - 1].lsn + 1);
      assert.strictEqual(wal[i].flushed, true);
    }
  });
});

describe('CybersecuritySentinelTwoPhaseCoordinator - Abort Atomicity & Timeout Safety', () => {
  test('aborts ALL shards atomically when a single participant votes ABORT', () => {
    const coord = createDeterministicCoordinator();
    coord.setParticipantVote('waf-edge', VOTE_MODES.ABORT);

    coord.beginTransaction('TX-1002', [{ action: 'PUSH_WAF_RULE', target: 'CVE-2026-7976' }]);
    const prepRes = coord.runPreparePhase();

    assert.strictEqual(prepRes.allPrepared, false);
    assert.strictEqual(prepRes.prepareDecision, 'ABORT');
    assert.deepStrictEqual(prepRes.abortedParticipants, ['waf-edge']);
    assert.strictEqual(coord.getParticipant('auth-vault').state, PARTICIPANT_STATES.PREPARED);
    assert.strictEqual(coord.getParticipant('waf-edge').state, PARTICIPANT_STATES.ABORTED);

    const finalizeRes = coord.runCommitOrAbort();
    assert.strictEqual(finalizeRes.decision, 'ABORT');
    assert.strictEqual(finalizeRes.state, TX_STATES.ABORTED);
    assert.strictEqual(coord.coordinatorState, TX_STATES.ABORTED);

    // Even shards that previously voted READY must roll back and release locks
    for (const shard of coord.participants) {
      assert.strictEqual(shard.state, PARTICIPANT_STATES.ABORTED);
      assert.strictEqual(shard.committedOps.length, 0);
      assert.strictEqual(shard.preparedTxId, null);
      assert.strictEqual(shard.lockedResources.length, 0);
      assert.deepStrictEqual(shard.appliedTxIds, []);
    }

    const wal = coord.getWalSnapshot();
    assert.ok(wal.some((e) => e.type === WAL_TYPES.VOTE_ABORT && e.actor === 'waf-edge'));
    assert.ok(wal.some((e) => e.type === WAL_TYPES.DECISION_ABORT));
    assert.ok(!wal.some((e) => e.type === WAL_TYPES.DECISION_COMMIT));
  });

  test('enforces timeout abort safety when any participant times out during PREPARE', () => {
    const coord = createDeterministicCoordinator();
    coord.setParticipantVote('kms-ring', VOTE_MODES.TIMEOUT);

    coord.beginTransaction('TX-1003', [{ action: 'ROTATE_KMS_KEY', target: 'zero-trust-root' }]);
    const prepRes = coord.runPreparePhase();

    assert.strictEqual(prepRes.allPrepared, false);
    assert.strictEqual(prepRes.prepareDecision, 'ABORT');
    assert.deepStrictEqual(prepRes.timedOutParticipants, ['kms-ring']);
    assert.strictEqual(coord.getParticipant('kms-ring').lastVote, WAL_TYPES.VOTE_TIMEOUT);
    assert.strictEqual(coord.getParticipant('kms-ring').state, PARTICIPANT_STATES.INIT);

    const finalizeRes = coord.runCommitOrAbort();
    assert.strictEqual(finalizeRes.decision, 'ABORT');
    assert.strictEqual(finalizeRes.state, TX_STATES.ABORTED);

    for (const shard of coord.participants) {
      assert.strictEqual(shard.state, PARTICIPANT_STATES.ABORTED);
      assert.strictEqual(shard.committedOps.length, 0);
      assert.strictEqual(shard.lockedResources.length, 0);
    }

    const wal = coord.getWalSnapshot();
    assert.ok(wal.some((e) => e.type === WAL_TYPES.VOTE_TIMEOUT && e.actor === 'kms-ring'));
    assert.ok(wal.some((e) => e.type === WAL_TYPES.DECISION_ABORT));
  });
});

describe('CybersecuritySentinelTwoPhaseCoordinator - WAL Crash Recovery Determinism', () => {
  test('crash before durable decision resolves deterministically to PRESUMED_ABORT', () => {
    const coord = createDeterministicCoordinator();
    coord.beginTransaction('TX-2001', [{ action: 'ISOLATE_ENDPOINT', target: 'db-node-9' }]);
    coord.runPreparePhase();

    const crashRes = coord.simulateCrash(CRASH_STAGES.BEFORE_DECISION);
    assert.strictEqual(crashRes.state, TX_STATES.CRASHED);
    assert.strictEqual(coord.crashed, true);
    assert.strictEqual(coord.volatileMemory, null);
    assert.strictEqual(coord.currentTx, null);

    // Operations must be blocked until recovery runs
    assert.throws(() => coord.runCommitOrAbort(), /crashed/i);
    assert.throws(() => coord.beginTransaction('TX-2002', ['noop']), /crashed/i);

    const recRes = coord.recoverFromWal();
    assert.strictEqual(recRes.recovered, true);
    assert.strictEqual(recRes.txId, 'TX-2001');
    assert.strictEqual(recRes.resolution, 'PRESUMED_ABORT');
    assert.strictEqual(recRes.decision, 'ABORT');
    assert.strictEqual(recRes.state, TX_STATES.ABORTED);
    assert.strictEqual(coord.crashed, false);

    for (const shard of coord.participants) {
      assert.strictEqual(shard.state, PARTICIPANT_STATES.ABORTED);
      assert.strictEqual(shard.committedOps.length, 0);
      assert.strictEqual(shard.preparedTxId, null);
      assert.strictEqual(shard.lockedResources.length, 0);
    }

    // Repeated recovery call is idempotent
    const secondRec = coord.recoverFromWal();
    assert.strictEqual(secondRec.recovered, false);
    assert.strictEqual(secondRec.state, TX_STATES.ABORTED);
  });

  test('crash after durable DECISION_COMMIT replays COMMIT deterministically across all shards', () => {
    const coord = createDeterministicCoordinator();
    const ops = [{ action: 'ROTATE_KMS_KEY', target: 'root-ca' }];
    coord.beginTransaction('TX-2002', ops);
    coord.runPreparePhase();

    coord.simulateCrash(CRASH_STAGES.AFTER_DECISION);
    const walBeforeRecovery = coord.getWalSnapshot();
    assert.ok(walBeforeRecovery.some((e) => e.type === WAL_TYPES.DECISION_COMMIT));
    assert.ok(!walBeforeRecovery.some((e) => e.type === WAL_TYPES.COMPLETE));

    // Reconstruct a brand-new coordinator strictly from WAL snapshot
    const freshCoord = CybersecuritySentinelTwoPhaseCoordinator.fromWalSnapshot(walBeforeRecovery);
    const inPlaceRec = coord.recoverFromWal();

    assert.strictEqual(inPlaceRec.resolution, 'REPLAY_COMMIT');
    assert.strictEqual(inPlaceRec.decision, 'COMMIT');
    assert.strictEqual(inPlaceRec.state, TX_STATES.COMMITTED);
    assert.strictEqual(freshCoord.coordinatorState, TX_STATES.COMMITTED);

    // Determinism check: fresh coordinator from WAL matches in-place recovery identically
    for (let i = 0; i < coord.participants.length; i += 1) {
      assert.strictEqual(freshCoord.participants[i].state, coord.participants[i].state);
      assert.deepStrictEqual(freshCoord.participants[i].committedOps, coord.participants[i].committedOps);
      assert.strictEqual(coord.participants[i].committedOps.length, 1);
    }
  });

  test('crash after partial ACK replays remaining shards idempotently without duplicating ops', () => {
    const coord = createDeterministicCoordinator();
    coord.beginTransaction('TX-2003', [{ action: 'BLOCK_IP', target: '198.51.100.77' }]);
    coord.runPreparePhase();

    coord.simulateCrash(CRASH_STAGES.AFTER_PARTIAL_ACK);
    assert.strictEqual(coord.participants[0].committedOps.length, 1);
    assert.strictEqual(coord.participants[1].committedOps.length, 0);

    const recRes = coord.recoverFromWal();
    assert.strictEqual(recRes.resolution, 'REPLAY_COMMIT');
    assert.strictEqual(recRes.state, TX_STATES.COMMITTED);
    assert.ok(!recRes.replayedParticipants.includes(coord.participants[0].id));
    assert.ok(recRes.replayedParticipants.includes(coord.participants[1].id));

    for (const shard of coord.participants) {
      assert.strictEqual(shard.state, PARTICIPANT_STATES.COMMITTED);
      assert.strictEqual(shard.committedOps.length, 1);
      assert.deepStrictEqual(shard.appliedTxIds, ['TX-2003']);
    }

    // Calling recoverFromWal again never doubles ops
    coord.recoverFromWal();
    for (const shard of coord.participants) {
      assert.strictEqual(shard.committedOps.length, 1);
    }
  });

  test('crash after durable DECISION_ABORT replays ABORT deterministically', () => {
    const coord = createDeterministicCoordinator();
    coord.setParticipantVote('siem-ledger', VOTE_MODES.ABORT);
    coord.beginTransaction('TX-2004', [{ action: 'PURGE_RULE', target: 'r-99' }]);
    coord.runPreparePhase();

    coord.simulateCrash(CRASH_STAGES.AFTER_DECISION);
    const recRes = coord.recoverFromWal();

    assert.strictEqual(recRes.resolution, 'REPLAY_ABORT');
    assert.strictEqual(recRes.decision, 'ABORT');
    assert.strictEqual(recRes.state, TX_STATES.ABORTED);
    for (const shard of coord.participants) {
      assert.strictEqual(shard.state, PARTICIPANT_STATES.ABORTED);
      assert.strictEqual(shard.committedOps.length, 0);
    }
  });
});

describe('CybersecuritySentinelTwoPhaseCoordinator - Guardrails & Sequential Isolation', () => {
  test('validates inputs, phase ordering, and vote toggles strictly', () => {
    const coord = createDeterministicCoordinator();

    assert.throws(() => coord.beginTransaction('', [{ action: 'OP' }]), /txId/i);
    assert.throws(() => coord.beginTransaction('TX-BAD', []), /ops/i);
    assert.throws(() => coord.runPreparePhase(), /INIT/);
    assert.throws(() => coord.runCommitOrAbort(), /runPreparePhase/);
    assert.throws(() => coord.setParticipantVote('unknown-shard', VOTE_MODES.READY), /Unknown/);
    assert.throws(() => coord.setParticipantVote('auth-vault', 'MAYBE'), /Invalid vote mode/);
  });

  test('preserves previously committed ops across subsequent aborted transactions', () => {
    const coord = createDeterministicCoordinator();

    coord.beginTransaction('TX-3001', [{ action: 'ALLOW_CIDR', target: '10.0.0.0/24' }]);
    coord.runPreparePhase();
    coord.runCommitOrAbort();

    coord.setParticipantVote('waf-edge', VOTE_MODES.ABORT);
    coord.beginTransaction('TX-3002', [{ action: 'DROP_ALL', target: '0.0.0.0/0' }]);
    coord.runPreparePhase();
    const abortRes = coord.runCommitOrAbort();

    assert.strictEqual(abortRes.decision, 'ABORT');
    assert.strictEqual(coord.metrics.committedTx, 1);
    assert.strictEqual(coord.metrics.abortedTx, 1);
    for (const shard of coord.participants) {
      assert.strictEqual(shard.committedOps.length, 1);
      assert.strictEqual(shard.committedOps[0].txId, 'TX-3001');
    }
  });
});

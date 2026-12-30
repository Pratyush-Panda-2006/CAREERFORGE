/**
 * Smart IoT Nexus — Distributed Two-Phase Commit (2PC) Coordinator & WAL Recovery Engine.
 *
 * Pure ES module with zero external dependencies. Safe to import in Node.js (`node:test`)
 * as well as in the browser via `two-phase-commit.html`.
 */

export const DEFAULT_PARTICIPANTS = Object.freeze([
  'sensor-shard',
  'actuator-shard',
  'registry-shard',
]);

export const VOTE_POLICIES = Object.freeze(['READY', 'ABORT', 'TIMEOUT']);

const SAFE_ID_PATTERN = /^[a-zA-Z0-9._-]+$/;
const RESERVED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function validateParticipantId(rawId) {
  const id = String(rawId ?? '').trim();
  if (!id || !SAFE_ID_PATTERN.test(id) || RESERVED_KEYS.has(id)) {
    throw new Error(`Invalid participant id: "${rawId}"`);
  }
  return id;
}

function normalizeOps(ops) {
  if (Array.isArray(ops)) {
    return ops
      .map((item) => (typeof item === 'string' ? item.trim() : String(item)))
      .filter((item) => item.length > 0);
  }
  if (typeof ops === 'string') {
    const trimmed = ops.trim();
    return trimmed ? [trimmed] : [];
  }
  if (ops == null) {
    return [];
  }
  return [String(ops)];
}

function cloneWalEntry(entry) {
  const copy = {
    seq: entry.seq,
    txId: entry.txId ?? null,
    type: String(entry.type),
    phase: entry.phase ?? null,
    durable: entry.durable !== false && entry.type !== 'CRASH',
  };
  if (entry.timestamp !== undefined) copy.timestamp = entry.timestamp;
  if (Array.isArray(entry.ops)) copy.ops = [...entry.ops];
  if (Array.isArray(entry.participants)) copy.participants = [...entry.participants];
  if (entry.votes && typeof entry.votes === 'object') {
    const entries = Object.entries(entry.votes).filter(([k]) => !RESERVED_KEYS.has(k));
    copy.votes = Object.fromEntries(entries);
  }
  if (typeof entry.allReady === 'boolean') copy.allReady = entry.allReady;
  if (entry.stage !== undefined) copy.stage = entry.stage;
  if (entry.action !== undefined) copy.action = entry.action;
  return copy;
}

function extractAttemptsByTx(entries) {
  const attempts = [];
  const openAttemptByTx = new Map();

  for (const entry of entries) {
    if (!entry || entry.durable === false || entry.type === 'CRASH' || !entry.txId) {
      continue;
    }
    const txId = String(entry.txId);
    if (entry.type === 'BEGIN' || !openAttemptByTx.has(txId)) {
      const attempt = { txId, entries: [entry] };
      attempts.push(attempt);
      openAttemptByTx.set(txId, attempt);
    } else {
      openAttemptByTx.get(txId).entries.push(entry);
    }
  }

  return attempts;
}

function evaluateAttemptOutcome(attemptEntries) {
  const hasPrepareOk = attemptEntries.some((e) => e.type === 'PREPARE_OK');
  const hasCommit = attemptEntries.some((e) => e.type === 'COMMIT');
  const hasAbort = attemptEntries.some((e) => e.type === 'ABORT');
  const hasEnd = attemptEntries.some(
    (e) => e.type === 'COMMIT_END' || e.type === 'ABORT_END',
  );
  const finalState = hasPrepareOk && hasCommit && !hasAbort ? 'COMMITTED' : 'ABORTED';
  return {
    finalState,
    decision: finalState === 'COMMITTED' ? 'COMMIT' : 'ABORT',
    hasPrepareOk,
    hasCommit,
    hasAbort,
    hasEnd,
  };
}

export class SmartIotNexusTwoPhaseCoordinator {
  constructor(participants = DEFAULT_PARTICIPANTS) {
    if (!Array.isArray(participants) || participants.length === 0) {
      throw new Error('At least one participant shard is required');
    }

    this.participants = new Map();
    for (const rawId of participants) {
      const id = validateParticipantId(rawId);
      if (this.participants.has(id)) {
        throw new Error(`Duplicate participant id: "${id}"`);
      }
      this.participants.set(id, {
        id,
        votePolicy: 'READY',
        state: 'INIT',
        lastVote: null,
      });
    }

    this.wal = [];
    this.txId = null;
    this.ops = [];
    this.votes = new Map();
    this.state = 'INIT';
    this.lastDecision = null;
    this.crashed = false;
  }

  #appendWal(entry) {
    const record = {
      seq: this.wal.length + 1,
      timestamp: new Date().toISOString(),
      ...entry,
    };
    this.wal.push(record);
    return record;
  }

  #getParticipantStatesObject() {
    const entries = [];
    for (const [id, shard] of this.participants.entries()) {
      entries.push([id, shard.state]);
    }
    return Object.fromEntries(entries);
  }

  #assertNotCrashed() {
    if (this.crashed) {
      throw new Error('Coordinator is crashed; run recoverFromWal() first');
    }
  }

  setParticipantVote(id, policy) {
    const key = validateParticipantId(id);
    const shard = this.participants.get(key);
    if (!shard) {
      throw new Error(`Unknown participant shard: "${key}"`);
    }
    const normalized = String(policy ?? '').trim().toUpperCase();
    if (!VOTE_POLICIES.includes(normalized)) {
      throw new Error(`Invalid vote policy "${policy}". Expected one of: ${VOTE_POLICIES.join(', ')}`);
    }
    shard.votePolicy = normalized;
    return { id: shard.id, votePolicy: shard.votePolicy };
  }

  beginTransaction(txId, ops = []) {
    this.#assertNotCrashed();

    const cleanTxId = String(txId ?? '').trim();
    if (!cleanTxId) {
      throw new Error('txId must be a non-empty string');
    }

    this.txId = cleanTxId;
    this.ops = normalizeOps(ops);
    this.votes = new Map();
    this.state = 'INIT';
    this.lastDecision = null;

    for (const shard of this.participants.values()) {
      shard.state = 'INIT';
      shard.lastVote = null;
    }

    const participantIds = [...this.participants.keys()];
    const entry = this.#appendWal({
      txId: cleanTxId,
      type: 'BEGIN',
      phase: 'INIT',
      ops: [...this.ops],
      participants: participantIds,
      durable: true,
    });

    return {
      txId: cleanTxId,
      state: this.state,
      ops: [...this.ops],
      participants: participantIds,
      seq: entry.seq,
    };
  }

  runPreparePhase() {
    this.#assertNotCrashed();
    if (!this.txId) {
      throw new Error('No active transaction. Call beginTransaction() first');
    }
    if (this.state !== 'INIT') {
      throw new Error(`Prepare phase requires INIT state (current: ${this.state})`);
    }

    this.state = 'PREPARING';
    const voteEntries = [];
    let allReady = true;

    for (const [id, shard] of this.participants.entries()) {
      if (shard.votePolicy === 'READY') {
        shard.state = 'PREPARED';
        shard.lastVote = 'VOTE_COMMIT';
        voteEntries.push([id, 'VOTE_COMMIT']);
      } else if (shard.votePolicy === 'TIMEOUT') {
        shard.state = 'TIMEOUT';
        shard.lastVote = 'TIMEOUT';
        voteEntries.push([id, 'TIMEOUT']);
        allReady = false;
      } else {
        shard.state = 'ABORTED';
        shard.lastVote = 'VOTE_ABORT';
        voteEntries.push([id, 'VOTE_ABORT']);
        allReady = false;
      }
    }

    this.votes = new Map(voteEntries);
    const votes = Object.fromEntries(voteEntries);
    this.state = allReady ? 'PREPARED' : 'ABORT_PENDING';

    const entry = this.#appendWal({
      txId: this.txId,
      type: allReady ? 'PREPARE_OK' : 'PREPARE_FAIL',
      phase: this.state,
      votes,
      allReady,
      durable: true,
    });

    return {
      txId: this.txId,
      allReady,
      state: this.state,
      votes,
      participantStates: this.#getParticipantStatesObject(),
      seq: entry.seq,
    };
  }

  runCommitOrAbort(options = {}) {
    this.#assertNotCrashed();
    if (!this.txId) {
      throw new Error('No active transaction. Call beginTransaction() first');
    }
    if (this.state !== 'PREPARED' && this.state !== 'ABORT_PENDING') {
      throw new Error(`Decision phase requires completed prepare phase (current: ${this.state})`);
    }

    const shouldCommit = this.state === 'PREPARED';
    const decision = shouldCommit ? 'COMMIT' : 'ABORT';
    const finalState = shouldCommit ? 'COMMITTED' : 'ABORTED';

    // Force-write the coordinator decision to WAL BEFORE mutating participant states.
    const decisionEntry = this.#appendWal({
      txId: this.txId,
      type: decision,
      phase: finalState,
      durable: true,
    });

    if (options && options.crashAfterWalLog) {
      this.simulateCrash('POST_DECISION_WAL');
      return {
        txId: this.txId,
        decision,
        state: this.state,
        crashed: true,
        durableDecisionLogged: true,
        participantStates: this.#getParticipantStatesObject(),
        seq: decisionEntry.seq,
      };
    }

    for (const shard of this.participants.values()) {
      shard.state = finalState;
    }

    this.state = finalState;
    this.lastDecision = decision;

    const endEntry = this.#appendWal({
      txId: this.txId,
      type: `${decision}_END`,
      phase: finalState,
      durable: true,
    });

    return {
      txId: this.txId,
      decision,
      state: this.state,
      crashed: false,
      participantStates: this.#getParticipantStatesObject(),
      seq: endEntry.seq,
    };
  }

  simulateCrash(stage = 'VOLATILE_LOSS') {
    if (this.crashed) {
      return {
        crashed: true,
        txId: this.txId,
        state: this.state,
        stage,
      };
    }

    this.crashed = true;
    this.state = 'CRASHED';

    this.#appendWal({
      txId: this.txId,
      type: 'CRASH',
      phase: 'CRASHED',
      stage,
      durable: false,
    });

    return {
      crashed: true,
      txId: this.txId,
      state: this.state,
      stage,
    };
  }

  recoverFromWal(walSnapshot = null) {
    if (walSnapshot !== null) {
      if (!Array.isArray(walSnapshot)) {
        throw new Error('walSnapshot must be an array of WAL entries');
      }
      this.wal = walSnapshot.map(cloneWalEntry);
    }

    const wasCrashed = this.crashed;
    this.crashed = false;

    const attempts = extractAttemptsByTx(this.wal);
    if (attempts.length === 0) {
      this.txId = null;
      this.ops = [];
      this.votes = new Map();
      this.lastDecision = null;
      this.state = 'INIT';
      for (const shard of this.participants.values()) {
        shard.state = 'INIT';
        shard.lastVote = null;
      }
      return {
        recoveredState: 'INIT',
        txId: null,
        decision: null,
        action: 'NOOP',
        participantStates: this.#getParticipantStatesObject(),
        replayedEntries: 0,
      };
    }

    const latestAttempt = attempts[attempts.length - 1];
    const outcome = evaluateAttemptOutcome(latestAttempt.entries);
    const beginEntry = latestAttempt.entries.find((e) => e.type === 'BEGIN');
    const prepareEntry = [...latestAttempt.entries]
      .reverse()
      .find((e) => e.type === 'PREPARE_OK' || e.type === 'PREPARE_FAIL');

    this.txId = latestAttempt.txId;
    this.ops = beginEntry && Array.isArray(beginEntry.ops) ? [...beginEntry.ops] : [];
    this.votes = new Map();

    for (const shard of this.participants.values()) {
      shard.lastVote = null;
      shard.state = outcome.finalState;
    }

    if (prepareEntry && prepareEntry.votes && typeof prepareEntry.votes === 'object') {
      for (const [id, vote] of Object.entries(prepareEntry.votes)) {
        if (RESERVED_KEYS.has(id)) continue;
        this.votes.set(id, vote);
        const shard = this.participants.get(id);
        if (shard) {
          shard.lastVote = vote;
        }
      }
    }

    this.state = outcome.finalState;
    this.lastDecision = outcome.decision;

    const action = outcome.finalState === 'COMMITTED' ? 'REDO_COMMIT' : 'UNDO_ABORT';
    const lastEntry = latestAttempt.entries[latestAttempt.entries.length - 1];
    const recoveryType = `RECOVERED_${outcome.finalState}`;
    if (wasCrashed || (!outcome.hasEnd && lastEntry?.type !== recoveryType)) {
      this.#appendWal({
        txId: latestAttempt.txId,
        type: recoveryType,
        phase: outcome.finalState,
        action,
        durable: true,
      });
    }

    return {
      recoveredState: outcome.finalState,
      txId: latestAttempt.txId,
      decision: outcome.decision,
      action,
      participantStates: this.#getParticipantStatesObject(),
      replayedEntries: latestAttempt.entries.length,
    };
  }

  getStats() {
    const attempts = extractAttemptsByTx(this.wal);
    let committed = 0;
    let aborted = 0;
    let recoveries = 0;
    let crashes = 0;

    for (const entry of this.wal) {
      if (entry.type === 'CRASH') crashes += 1;
      if (entry.type === 'RECOVERED_COMMITTED' || entry.type === 'RECOVERED_ABORTED') {
        recoveries += 1;
      }
    }

    for (const attempt of attempts) {
      const hasDecision = attempt.entries.some(
        (e) =>
          e.type === 'COMMIT' ||
          e.type === 'ABORT' ||
          e.type === 'RECOVERED_COMMITTED' ||
          e.type === 'RECOVERED_ABORTED',
      );
      if (!hasDecision) continue;
      const outcome = evaluateAttemptOutcome(attempt.entries);
      if (outcome.finalState === 'COMMITTED') {
        committed += 1;
      } else {
        aborted += 1;
      }
    }

    return {
      totalTransactions: attempts.length,
      committed,
      aborted,
      crashes,
      recoveries,
      walLength: this.wal.length,
    };
  }

  reset() {
    this.wal = [];
    this.txId = null;
    this.ops = [];
    this.votes = new Map();
    this.state = 'INIT';
    this.lastDecision = null;
    this.crashed = false;
    for (const shard of this.participants.values()) {
      shard.votePolicy = 'READY';
      shard.state = 'INIT';
      shard.lastVote = null;
    }
  }

  getSnapshot() {
    return {
      txId: this.txId,
      ops: [...this.ops],
      state: this.state,
      lastDecision: this.lastDecision,
      crashed: this.crashed,
      participants: [...this.participants.values()].map((s) => ({ ...s })),
      votes: Object.fromEntries(this.votes.entries()),
      wal: this.wal.map(cloneWalEntry),
      stats: this.getStats(),
    };
  }
}

const SHARD_META = new Map([
  ['sensor-shard', { name: 'Sensor Telemetry Shard', detail: 'Vibration, thermal & flow ingest ledger' }],
  ['actuator-shard', { name: 'Actuator Control Shard', detail: 'Fail-safe valve & relay state store' }],
  ['registry-shard', { name: 'Edge Registry Shard', detail: 'Firmware revision & threshold config' }],
]);

const VOTE_LABELS = new Map([
  ['READY', 'Ready'],
  ['ABORT', 'Abort'],
  ['TIMEOUT', 'Timeout'],
]);

function mapStateClass(state) {
  switch (state) {
    case 'PREPARED':
    case 'PREPARING':
      return 'state-prepared';
    case 'COMMITTED':
      return 'state-committed';
    case 'ABORTED':
    case 'ABORT_PENDING':
      return 'state-aborted';
    case 'TIMEOUT':
      return 'state-timeout';
    case 'CRASHED':
      return 'state-crashed';
    default:
      return 'state-init';
  }
}

function describeWalEntry(entry) {
  switch (entry.type) {
    case 'BEGIN':
      return `${entry.ops?.length ?? 0} op(s) queued across ${entry.participants?.length ?? 0} shards`;
    case 'PREPARE_OK':
      return `Unanimous VOTE_COMMIT (${Object.keys(entry.votes ?? {}).length} ready)`;
    case 'PREPARE_FAIL': {
      const reasons = Object.entries(entry.votes ?? {})
        .filter(([, vote]) => vote !== 'VOTE_COMMIT')
        .map(([id, vote]) => `${id}:${vote}`)
        .join(', ');
      return `Prepare failed (${reasons || 'vetoed'})`;
    }
    case 'COMMIT':
      return 'Durable COMMIT decision flushed to WAL before shard apply';
    case 'ABORT':
      return 'Durable ABORT decision flushed to WAL before shard rollback';
    case 'COMMIT_END':
      return 'All participants acknowledged COMMITTED';
    case 'ABORT_END':
      return 'All participants acknowledged ABORTED';
    case 'CRASH':
      return `Coordinator fault injected (${entry.stage ?? 'VOLATILE_LOSS'}) — non-durable event`;
    case 'RECOVERED_COMMITTED':
      return 'Replayed durable WAL → REDO_COMMIT applied across all shards';
    case 'RECOVERED_ABORTED':
      return 'No durable COMMIT found → presumed UNDO_ABORT applied across all shards';
    default:
      return entry.type;
  }
}

function formatWalTime(iso) {
  if (!iso) return '--:--:--';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '--:--:--';
  return date.toISOString().slice(11, 23);
}

function nextTxId(current) {
  const match = String(current ?? '').match(/^(.*?)(\d+)$/);
  if (!match) return 'IOT-TX-1002';
  const prefix = match[1];
  const digits = match[2];
  const next = String(Number(digits) + 1).padStart(digits.length, '0');
  return `${prefix}${next}`;
}

function mountTwoPhaseCommitApp() {
  const coordinator = new SmartIotNexusTwoPhaseCoordinator();

  const $ = (id) => document.getElementById(id);
  const txIdInput = $('tx-id-input');
  const txOpsInput = $('tx-ops-input');
  const btnBegin = $('btn-begin');
  const btnPrepare = $('btn-prepare');
  const btnDecide = $('btn-decide');
  const btnCrash = $('btn-crash');
  const btnCrashCommit = $('btn-crash-commit');
  const btnRecover = $('btn-recover');
  const btnReset = $('btn-reset');
  const statusBanner = $('status-banner');
  const coordCard = $('coordinator-card');
  const coordStateEl = $('coordinator-state');
  const coordMetaEl = $('coordinator-meta');
  const coordOpsEl = $('coordinator-ops');
  const phaseArrowLabel = $('phase-arrow-label');
  const phaseArrowUp = $('phase-arrow-up');
  const phaseArrowDown = $('phase-arrow-down');
  const participantGrid = $('participant-grid');
  const walTimeline = $('wal-timeline');
  const walCountEl = $('wal-count');
  const kpiTxEl = $('kpi-tx');
  const kpiCommittedEl = $('kpi-committed');
  const kpiAbortedEl = $('kpi-aborted');
  const kpiRecoveriesEl = $('kpi-recoveries');
  const phaseSteps = [...document.querySelectorAll('.phase-step')];

  function setStatus(message, tone = 'info') {
    if (!statusBanner) return;
    statusBanner.textContent = message;
    statusBanner.dataset.tone = tone;
  }

  function parseOpsInput() {
    if (!txOpsInput) return [];
    return txOpsInput.value
      .split(/\r?\n|,/)
      .map((line) => line.trim())
      .filter(Boolean);
  }

  function updatePhaseFlow(snap) {
    const activePhase = (() => {
      if (snap.crashed) return 'RECOVERY';
      if (snap.state === 'PREPARED' || snap.state === 'ABORT_PENDING' || snap.state === 'PREPARING') {
        return 'PREPARE';
      }
      if (snap.state === 'COMMITTED' || snap.state === 'ABORTED') {
        return 'DECISION';
      }
      return 'INIT';
    })();

    for (const step of phaseSteps) {
      const target = step.dataset.phase;
      step.classList.toggle('is-active', target === activePhase);
      const isComplete =
        (activePhase === 'PREPARE' && target === 'INIT') ||
        (activePhase === 'DECISION' && (target === 'INIT' || target === 'PREPARE'));
      step.classList.toggle('is-complete', isComplete);
    }

    if (phaseArrowLabel && phaseArrowDown && phaseArrowUp) {
      phaseArrowDown.className = 'connector-shaft';
      phaseArrowUp.className = 'connector-shaft';
      if (snap.crashed) {
        phaseArrowLabel.textContent = 'COORDINATOR OFFLINE — AWAITING WAL RECOVERY';
        phaseArrowDown.classList.add('is-danger');
        phaseArrowUp.classList.add('is-danger');
      } else if (snap.state === 'PREPARED') {
        phaseArrowLabel.textContent = 'ALL SHARDS VOTED COMMIT → READY FOR DECISION';
        phaseArrowUp.classList.add('is-warn');
      } else if (snap.state === 'ABORT_PENDING') {
        phaseArrowLabel.textContent = 'VETO / TIMEOUT RECEIVED → ABORT REQUIRED';
        phaseArrowUp.classList.add('is-danger');
      } else if (snap.state === 'COMMITTED') {
        phaseArrowLabel.textContent = 'PHASE 2 COMPLETE — COMMIT BROADCAST TO ALL SHARDS';
        phaseArrowDown.classList.add('is-ok');
      } else if (snap.state === 'ABORTED') {
        phaseArrowLabel.textContent = 'PHASE 2 COMPLETE — ABORT BROADCAST TO ALL SHARDS';
        phaseArrowDown.classList.add('is-danger');
      } else if (snap.txId) {
        phaseArrowLabel.textContent = 'READY TO DISPATCH PHASE 1 PREPARE';
        phaseArrowDown.classList.add('is-accent');
      } else {
        phaseArrowLabel.textContent = 'PREPARE ↓  ·  VOTES ↑  ·  COMMIT / ABORT ↓';
      }
    }
  }

  function renderParticipantCard(shard) {
    const meta = SHARD_META.get(shard.id) ?? { name: shard.id, detail: 'Participant shard' };
    const card = document.createElement('article');
    card.className = `state-card participant-card ${mapStateClass(shard.state)}`;
    card.dataset.state = shard.state;
    card.dataset.shardId = shard.id;

    const header = document.createElement('div');
    header.className = 'card-top';

    const titleWrap = document.createElement('div');
    const role = document.createElement('div');
    role.className = 'card-role';
    role.textContent = shard.id;
    const heading = document.createElement('h3');
    heading.textContent = meta.name;
    titleWrap.append(role, heading);

    const badge = document.createElement('span');
    badge.className = `state-badge ${mapStateClass(shard.state)}`;
    badge.textContent = shard.state;
    header.append(titleWrap, badge);

    const detail = document.createElement('p');
    detail.className = 'shard-detail';
    detail.textContent = meta.detail;

    const voteRow = document.createElement('div');
    voteRow.className = 'vote-readout';
    const voteLabel = document.createElement('span');
    voteLabel.textContent = 'Last vote:';
    const voteValue = document.createElement('strong');
    voteValue.className = 'mono';
    voteValue.textContent = shard.lastVote ?? 'PENDING';
    voteRow.append(voteLabel, voteValue);

    const toggleWrap = document.createElement('div');
    toggleWrap.className = 'vote-toggles';
    toggleWrap.setAttribute('role', 'group');
    toggleWrap.setAttribute('aria-label', `Next vote policy for ${meta.name}`);

    for (const policy of VOTE_POLICIES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isSelected = shard.votePolicy === policy;
      btn.className = `vote-btn vote-${policy.toLowerCase()}${isSelected ? ' is-selected' : ''}`;
      btn.setAttribute('aria-pressed', String(isSelected));
      btn.textContent = VOTE_LABELS.get(policy) ?? policy;
      btn.addEventListener('click', () => {
        coordinator.setParticipantVote(shard.id, policy);
        setStatus(
          `Set ${shard.id} vote policy to ${policy}. Re-run Begin → Prepare to observe effect.`,
          policy === 'READY' ? 'info' : 'warn',
        );
        render();
      });
      toggleWrap.append(btn);
    }

    card.append(header, detail, voteRow, toggleWrap);
    return card;
  }

  function renderWalEntry(entry) {
    const item = document.createElement('li');
    const typeClass = entry.type.toLowerCase().replaceAll('_', '-');
    item.className = `wal-entry wal-${typeClass}${entry.durable === false ? ' wal-nondurable' : ''}`;

    const top = document.createElement('div');
    top.className = 'wal-entry-top';

    const seq = document.createElement('span');
    seq.className = 'wal-seq mono';
    seq.textContent = `#${String(entry.seq).padStart(2, '0')}`;

    const type = document.createElement('span');
    type.className = 'wal-type mono';
    type.textContent = entry.type;

    const durability = document.createElement('span');
    durability.className = `wal-pill ${entry.durable === false ? 'is-volatile' : 'is-fsync'}`;
    durability.textContent = entry.durable === false ? 'CRASH' : 'FSYNC';

    const tx = document.createElement('span');
    tx.className = 'wal-tx mono';
    tx.textContent = entry.txId ?? 'no-tx';

    const time = document.createElement('span');
    time.className = 'wal-time mono';
    time.textContent = formatWalTime(entry.timestamp);

    top.append(seq, type, durability, tx, time);

    const summary = document.createElement('p');
    summary.className = 'wal-summary';
    summary.textContent = describeWalEntry(entry);

    item.append(top, summary);
    return item;
  }

  function render() {
    const snap = coordinator.getSnapshot();
    const stateClass = mapStateClass(snap.state);

    if (coordCard) {
      coordCard.className = `state-card coordinator-card ${stateClass}`;
      coordCard.dataset.state = snap.state;
    }
    if (coordStateEl) {
      coordStateEl.className = `state-badge ${stateClass}`;
      coordStateEl.textContent = snap.state;
    }
    if (coordMetaEl) {
      if (snap.crashed) {
        coordMetaEl.textContent = `Coordinator crashed while handling ${snap.txId ?? 'idle node'}. Volatile memory lost — recover from WAL.`;
      } else if (snap.txId) {
        coordMetaEl.textContent = `Active TX: ${snap.txId} · ${snap.ops.length} operation(s)`;
      } else {
        coordMetaEl.textContent = 'No active transaction. Enter a payload and click Begin Transaction.';
      }
    }
    if (coordOpsEl) {
      if (snap.ops.length > 0) {
        coordOpsEl.replaceChildren(
          ...snap.ops.map((op) => {
            const chip = document.createElement('li');
            chip.className = 'mono';
            chip.textContent = op;
            return chip;
          }),
        );
      } else {
        coordOpsEl.replaceChildren();
      }
    }

    if (participantGrid) {
      participantGrid.replaceChildren(...snap.participants.map(renderParticipantCard));
    }

    if (walTimeline) {
      if (snap.wal.length === 0) {
        const empty = document.createElement('li');
        empty.className = 'wal-empty';
        empty.textContent = 'WAL is empty. Begin a transaction to append durable records.';
        walTimeline.replaceChildren(empty);
      } else {
        walTimeline.replaceChildren(...snap.wal.map(renderWalEntry));
      }
    }

    if (walCountEl) {
      walCountEl.textContent = `${snap.wal.length} ${snap.wal.length === 1 ? 'record' : 'records'}`;
    }

    if (kpiTxEl) kpiTxEl.textContent = String(snap.stats.totalTransactions);
    if (kpiCommittedEl) kpiCommittedEl.textContent = String(snap.stats.committed);
    if (kpiAbortedEl) kpiAbortedEl.textContent = String(snap.stats.aborted);
    if (kpiRecoveriesEl) kpiRecoveriesEl.textContent = String(snap.stats.recoveries);

    const canBegin = !snap.crashed;
    const canPrepare = !snap.crashed && Boolean(snap.txId) && snap.state === 'INIT';
    const canDecide = !snap.crashed && (snap.state === 'PREPARED' || snap.state === 'ABORT_PENDING');
    const canCrash = !snap.crashed;
    const canRecover = snap.crashed || (snap.wal.length > 0 && snap.state !== 'COMMITTED' && snap.state !== 'ABORTED');

    if (btnBegin) btnBegin.disabled = !canBegin;
    if (btnPrepare) btnPrepare.disabled = !canPrepare;
    if (btnDecide) btnDecide.disabled = !canDecide;
    if (btnCrashCommit) btnCrashCommit.disabled = !canDecide;
    if (btnCrash) btnCrash.disabled = !canCrash;
    if (btnRecover) {
      btnRecover.disabled = !canRecover;
      btnRecover.classList.toggle('is-urgent', snap.crashed);
    }

    updatePhaseFlow(snap);
  }

  btnBegin?.addEventListener('click', () => {
    try {
      const txId = txIdInput?.value.trim() || 'IOT-TX-1001';
      const ops = parseOpsInput();
      const res = coordinator.beginTransaction(txId, ops);
      setStatus(`Transaction ${res.txId} started (WAL #${res.seq} BEGIN). Run Phase 1 Prepare next.`, 'info');
      render();
    } catch (err) {
      setStatus(err.message, 'error');
    }
  });

  btnPrepare?.addEventListener('click', () => {
    try {
      const res = coordinator.runPreparePhase();
      if (res.allReady) {
        setStatus(`Phase 1 succeeded for ${res.txId}: all shards returned VOTE_COMMIT. Proceed to Commit / Abort.`, 'warn');
      } else {
        setStatus(`Phase 1 failed for ${res.txId}: veto or timeout detected. Coordinator must ABORT atomically.`, 'error');
      }
      render();
    } catch (err) {
      setStatus(err.message, 'error');
    }
  });

  btnDecide?.addEventListener('click', () => {
    try {
      const res = coordinator.runCommitOrAbort();
      setStatus(
        `Phase 2 complete: ${res.txId} ${res.state} atomically across all participant shards (WAL #${res.seq}).`,
        res.decision === 'COMMIT' ? 'success' : 'error',
      );
      if (txIdInput) txIdInput.value = nextTxId(res.txId);
      render();
    } catch (err) {
      setStatus(err.message, 'error');
    }
  });

  btnCrashCommit?.addEventListener('click', () => {
    try {
      const res = coordinator.runCommitOrAbort({ crashAfterWalLog: true });
      setStatus(
        `Crash injected after flushing ${res.decision} (WAL #${res.seq}) before notifying shards! Click Recover from WAL to replay.`,
        'error',
      );
      render();
    } catch (err) {
      setStatus(err.message, 'error');
    }
  });

  btnCrash?.addEventListener('click', () => {
    const res = coordinator.simulateCrash('COORDINATOR_PANIC');
    setStatus(
      `Coordinator crashed during ${res.txId ?? 'idle state'}. Click Recover from WAL to deterministically restore state.`,
      'error',
    );
    render();
  });

  btnRecover?.addEventListener('click', () => {
    try {
      const res = coordinator.recoverFromWal();
      if (!res.txId) {
        setStatus('WAL recovery complete: no durable transactions found. Coordinator restored to INIT.', 'info');
      } else {
        setStatus(
          `WAL recovery complete for ${res.txId}: replayed ${res.replayedEntries} record(s) → ${res.action} (${res.recoveredState}).`,
          res.recoveredState === 'COMMITTED' ? 'success' : 'warn',
        );
        if (txIdInput) txIdInput.value = nextTxId(res.txId);
      }
      render();
    } catch (err) {
      setStatus(err.message, 'error');
    }
  });

  btnReset?.addEventListener('click', () => {
    coordinator.reset();
    if (txIdInput) txIdInput.value = 'IOT-TX-1001';
    setStatus('Simulator reset. Configure shard votes and begin a new distributed transaction.', 'info');
    render();
  });

  render();
}

if (typeof document !== 'undefined') {
  mountTwoPhaseCommitApp();
}

/**
 * Music DAW Studio (BEAT-FORGE) — Sequence CRDT Collaborative Buffer
 * Isolated Showcase Module for CAREERFORGE (Issue #4756)
 *
 * Implements a deterministic sequence CRDT character buffer using
 * variable-precision fractional indexing and Lamport logical timestamps,
 * guaranteeing concurrent replicas converge identically without central arbitration.
 */

const POSITION_BASE = 65536;

/**
 * Compare two fractional position segments strictly by (digit, seq, site).
 * @param {{d: number, seq: number, site: string}} a
 * @param {{d: number, seq: number, site: string}} b
 * @returns {number}
 */
export function compareSegments(a, b) {
  if (a.d !== b.d) return a.d - b.d;
  if (a.seq !== b.seq) return a.seq - b.seq;
  if (a.site !== b.site) return a.site < b.site ? -1 : 1;
  return 0;
}

/**
 * Strict total-order comparator for fractional position paths.
 * @param {Array<{d: number, seq: number, site: string}>} posA
 * @param {Array<{d: number, seq: number, site: string}>} posB
 * @returns {number}
 */
export function comparePositions(posA, posB) {
  const minLen = Math.min(posA.length, posB.length);
  for (let i = 0; i < minLen; i++) {
    const cmp = compareSegments(posA[i], posB[i]);
    if (cmp !== 0) return cmp;
  }
  return posA.length - posB.length;
}

/**
 * Total-order comparator over CRDT character nodes.
 * Uses fractional position first, tie-breaking deterministically by (timestamp, replicaId).
 * @param {{pos: Array, timestamp: number, replicaId: string}} nodeA
 * @param {{pos: Array, timestamp: number, replicaId: string}} nodeB
 * @returns {number}
 */
function compareNodes(nodeA, nodeB) {
  const posCmp = comparePositions(nodeA.pos, nodeB.pos);
  if (posCmp !== 0) return posCmp;
  if (nodeA.timestamp !== nodeB.timestamp) return nodeA.timestamp - nodeB.timestamp;
  if (nodeA.replicaId !== nodeB.replicaId) {
    return nodeA.replicaId < nodeB.replicaId ? -1 : 1;
  }
  return 0;
}

/**
 * Clone a fractional position path so emitted ops hold immutable snapshots.
 * @param {Array<{d: number, seq: number, site: string}>} pos
 * @returns {Array<{d: number, seq: number, site: string}>}
 */
function clonePosition(pos) {
  return pos.map((seg) => ({ d: seg.d, seq: seg.seq, site: seg.site }));
}

/**
 * Format a fractional position path into a compact readable string.
 * @param {Array<{d: number, seq: number, site: string}>} pos
 * @returns {string}
 */
export function formatPosition(pos) {
  if (!Array.isArray(pos) || pos.length === 0) return '[]';
  return pos.map((seg) => `${seg.d}@${seg.site}#${seg.seq}`).join('.');
}

/**
 * Allocate a new fractional position strictly between `leftPos` and `rightPos`.
 * Guarantees `leftPos < result < rightPos` without exhausting numeric precision.
 *
 * @param {Array<{d: number, seq: number, site: string}> | null} leftPos
 * @param {Array<{d: number, seq: number, site: string}> | null} rightPos
 * @param {string} site
 * @param {number} seq
 * @returns {Array<{d: number, seq: number, site: string}>}
 */
export function allocatePositionBetween(leftPos, rightPos, site, seq) {
  if (leftPos && rightPos && comparePositions(leftPos, rightPos) >= 0) {
    throw new RangeError('Invalid CRDT bounds: left position must precede right position.');
  }

  const left = leftPos || [];
  const right = rightPos || null;
  const prefix = [];
  let divergedFromRight = false;

  for (let i = 0; i < 1024; i++) {
    const hasLeft = i < left.length;
    const hasRight = !divergedFromRight && right !== null && i < right.length;

    const leftDigit = hasLeft ? left[i].d : 0;
    const rightDigit = hasRight ? right[i].d : POSITION_BASE;

    if (leftDigit > rightDigit) {
      throw new RangeError('Invalid CRDT bounds: left digit exceeds right digit.');
    }

    if (hasLeft && hasRight && leftDigit === rightDigit) {
      const segCmp = compareSegments(left[i], right[i]);
      if (segCmp > 0) {
        throw new RangeError('Invalid CRDT bounds: left segment exceeds right segment.');
      }
      prefix.push({ d: left[i].d, seq: left[i].seq, site: left[i].site });
      if (segCmp < 0) {
        divergedFromRight = true;
      }
      continue;
    }

    if (!hasLeft && hasRight && rightDigit === 0) {
      const zeroPad = { d: 0, seq: 0, site: '' };
      prefix.push(zeroPad);
      if (compareSegments(zeroPad, right[i]) < 0) {
        divergedFromRight = true;
      }
      continue;
    }

    const gap = rightDigit - leftDigit;
    if (gap > 1) {
      const midDigit = leftDigit + Math.floor(gap / 2);
      prefix.push({ d: midDigit, seq, site });
      return prefix;
    }

    // Gap is 1: descend one level deeper while remaining strictly between bounds.
    if (hasLeft) {
      prefix.push({ d: left[i].d, seq: left[i].seq, site: left[i].site });
    } else {
      prefix.push({ d: 0, seq: 0, site: '' });
    }
    divergedFromRight = true;
  }

  throw new RangeError('Fractional index allocation depth exceeded maximum limit.');
}

/**
 * Conflict-Free Replicated Data Type (CRDT) collaborative character buffer
 * for Music DAW Studio (BEAT-FORGE) synchronized pattern notes and mix cues.
 */
export class MusicDawStudioCrdtBuffer {
  /**
   * @param {string | { replicaId?: string }} [replicaIdOrOptions='Client-A']
   */
  constructor(replicaIdOrOptions = 'Client-A') {
    if (typeof replicaIdOrOptions === 'object' && replicaIdOrOptions !== null) {
      const raw = String(replicaIdOrOptions.replicaId ?? '').trim();
      this.replicaId = raw || 'Client-A';
    } else {
      const raw = String(replicaIdOrOptions ?? '').trim();
      this.replicaId = raw || 'Client-A';
    }

    this.lamportClock = 0;
    /** @type {Array<{id: string, char: string, pos: Array<{d: number, seq: number, site: string}>, timestamp: number, replicaId: string, deleted: boolean}>} */
    this.nodes = [];
    /** @type {Map<string, {id: string, char: string, pos: Array<{d: number, seq: number, site: string}>, timestamp: number, replicaId: string, deleted: boolean}>} */
    this.nodeById = new Map();
    /** @type {Set<string>} */
    this.deletedIds = new Set();
    /** @type {Set<string>} */
    this.appliedOpIds = new Set();
    /** @type {Array<object>} */
    this.opLog = [];
  }

  /**
   * Return currently visible (non-tombstoned) character nodes in sequence order.
   * @returns {Array<object>}
   */
  _getVisibleNodes() {
    return this.nodes.filter((node) => !node.deleted);
  }

  /**
   * Binary-search the deterministic insertion index for `node` in `this.nodes`.
   * @param {object} node
   * @returns {number}
   */
  _findInsertIndex(node) {
    let low = 0;
    let high = this.nodes.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (compareNodes(this.nodes[mid], node) < 0) {
        low = mid + 1;
      } else {
        high = mid;
      }
    }
    return low;
  }

  /**
   * Insert a single character locally at the given visible index.
   * @param {string} char
   * @param {number} index
   * @returns {object | null} Operation packet to broadcast to remote replicas
   */
  localInsert(char, index) {
    if (typeof char !== 'string' || char.length === 0) {
      return null;
    }
    if (typeof index !== 'number' || Number.isNaN(index)) {
      throw new RangeError('Insert index must be a valid number.');
    }

    const codePointChar = Array.from(char)[0];
    const visible = this._getVisibleNodes();
    const clampedIndex = Math.max(0, Math.min(Math.trunc(index), visible.length));

    const leftNode = clampedIndex > 0 ? visible[clampedIndex - 1] : null;
    const rightNode = clampedIndex < visible.length ? visible[clampedIndex] : null;

    this.lamportClock += 1;
    const timestamp = this.lamportClock;
    const id = `${timestamp}:${this.replicaId}`;
    const opId = `ins:${id}`;
    const pos = allocatePositionBetween(
      leftNode ? leftNode.pos : null,
      rightNode ? rightNode.pos : null,
      this.replicaId,
      timestamp
    );

    const node = {
      id,
      char: codePointChar,
      pos,
      timestamp,
      replicaId: this.replicaId,
      deleted: false,
    };

    const insertIdx = this._findInsertIndex(node);
    this.nodes.splice(insertIdx, 0, node);
    this.nodeById.set(id, node);
    this.appliedOpIds.add(opId);

    const op = {
      opId,
      type: 'insert',
      id,
      char: codePointChar,
      pos: clonePosition(pos),
      timestamp,
      replicaId: this.replicaId,
    };

    this.opLog.push({ ...op, origin: 'local', visibleIndex: clampedIndex });
    return op;
  }

  /**
   * Delete the character at the given visible index locally (creates a tombstone).
   * @param {number} index
   * @returns {object | null} Operation packet to broadcast to remote replicas
   */
  localDelete(index) {
    if (typeof index !== 'number' || Number.isNaN(index)) {
      throw new RangeError('Delete index must be a valid number.');
    }

    const visible = this._getVisibleNodes();
    const targetIndex = Math.trunc(index);
    if (targetIndex < 0 || targetIndex >= visible.length) {
      return null;
    }

    const targetNode = visible[targetIndex];
    this.lamportClock += 1;
    const timestamp = this.lamportClock;
    const opId = `del:${timestamp}:${this.replicaId}:${targetNode.id}`;

    targetNode.deleted = true;
    this.deletedIds.add(targetNode.id);
    this.appliedOpIds.add(opId);

    const op = {
      opId,
      type: 'delete',
      targetId: targetNode.id,
      char: targetNode.char,
      timestamp,
      replicaId: this.replicaId,
    };

    this.opLog.push({ ...op, origin: 'local', visibleIndex: targetIndex });
    return op;
  }

  /**
   * Apply a remote insert or delete operation idempotently.
   * Handles out-of-order delivery, including deletes arriving before inserts.
   *
   * @param {object} op
   * @returns {boolean} True if applied, false if duplicate or invalid
   */
  applyRemoteOp(op) {
    if (!op || (op.type !== 'insert' && op.type !== 'delete')) {
      return false;
    }

    if (
      op.type === 'insert' &&
      (!op.id ||
        !Array.isArray(op.pos) ||
        op.pos.length === 0 ||
        typeof op.char !== 'string' ||
        op.pos.some(
          (seg) =>
            !seg ||
            typeof seg !== 'object' ||
            !Number.isFinite(Number(seg.d)) ||
            !Number.isFinite(Number(seg.seq))
        ))
    ) {
      return false;
    }
    if (op.type === 'delete' && !op.targetId) {
      return false;
    }

    const opId =
      op.opId ||
      (op.type === 'insert'
        ? `ins:${op.id}`
        : `del:${op.timestamp}:${op.replicaId}:${op.targetId}`);

    if (this.appliedOpIds.has(opId)) {
      return false;
    }

    this.appliedOpIds.add(opId);
    const remoteTs = Number(op.timestamp) || 0;
    this.lamportClock = Math.max(this.lamportClock, remoteTs) + 1;

    if (op.type === 'insert') {
      const char = Array.from(op.char)[0] ?? '';
      if (!this.nodeById.has(op.id)) {
        const isDeleted = this.deletedIds.has(op.id);
        const pos = op.pos.map((seg) => ({
          d: Number(seg.d),
          seq: Number(seg.seq),
          site: String(seg.site ?? ''),
        }));
        const node = {
          id: op.id,
          char,
          pos,
          timestamp: remoteTs,
          replicaId: String(op.replicaId ?? ''),
          deleted: isDeleted,
        };
        const insertIdx = this._findInsertIndex(node);
        this.nodes.splice(insertIdx, 0, node);
        this.nodeById.set(op.id, node);
      }

      this.opLog.push({
        opId,
        type: 'insert',
        id: op.id,
        char,
        pos: clonePosition(op.pos),
        timestamp: remoteTs,
        replicaId: String(op.replicaId ?? ''),
        origin: 'remote',
      });
      return true;
    }

    // Delete operation: record tombstone even if insert has not arrived yet.
    this.deletedIds.add(op.targetId);
    const existing = this.nodeById.get(op.targetId);
    if (existing) {
      existing.deleted = true;
    }

    this.opLog.push({
      opId,
      type: 'delete',
      targetId: op.targetId,
      char: op.char || (existing ? existing.char : ''),
      timestamp: remoteTs,
      replicaId: String(op.replicaId ?? ''),
      origin: 'remote',
    });
    return true;
  }

  /**
   * Reconstruct the deterministic plain-text state of this replica.
   * @returns {string}
   */
  getText() {
    let result = '';
    for (let i = 0; i < this.nodes.length; i++) {
      if (!this.nodes[i].deleted) {
        result += this.nodes[i].char;
      }
    }
    return result;
  }

  /**
   * Return replica identifier.
   * @returns {string}
   */
  getReplicaId() {
    return this.replicaId;
  }

  /**
   * Return current Lamport logical clock value.
   * @returns {number}
   */
  getLamportClock() {
    return this.lamportClock;
  }

  /**
   * Return count of tombstoned character nodes.
   * @returns {number}
   */
  getTombstoneCount() {
    return this.deletedIds.size;
  }

  /**
   * Return a cloned snapshot of all CRDT nodes (including tombstones).
   * @returns {Array<object>}
   */
  getNodes() {
    return this.nodes.map((node) => ({
      ...node,
      pos: clonePosition(node.pos),
    }));
  }

  /**
   * Return a cloned copy of recorded operations on this replica.
   * @returns {Array<object>}
   */
  getOpLog() {
    return this.opLog.map((entry) => ({
      ...entry,
      pos: entry.pos ? clonePosition(entry.pos) : undefined,
    }));
  }
}

/**
 * Compute minimal contiguous prefix/suffix diff between current buffer text and
 * `newText`, emitting CRDT `localDelete` / `localInsert` operations in order.
 *
 * @param {MusicDawStudioCrdtBuffer} buffer
 * @param {string} newText
 * @returns {Array<object>} Generated CRDT operations
 */
export function applyTextDiffToBuffer(buffer, newText) {
  const oldChars = Array.from(buffer.getText());
  const newChars = Array.from(newText);

  let prefix = 0;
  const minLen = Math.min(oldChars.length, newChars.length);
  while (prefix < minLen && oldChars[prefix] === newChars[prefix]) {
    prefix++;
  }

  let suffix = 0;
  while (
    suffix < oldChars.length - prefix &&
    suffix < newChars.length - prefix &&
    oldChars[oldChars.length - 1 - suffix] === newChars[newChars.length - 1 - suffix]
  ) {
    suffix++;
  }

  const deleteCount = oldChars.length - prefix - suffix;
  const insertSlice = newChars.slice(prefix, newChars.length - suffix);
  const ops = [];

  for (let i = 0; i < deleteCount; i++) {
    const op = buffer.localDelete(prefix);
    if (op) ops.push(op);
  }

  for (let i = 0; i < insertSlice.length; i++) {
    const op = buffer.localInsert(insertSlice[i], prefix + i);
    if (op) ops.push(op);
  }

  return ops;
}

// ---------------------------------------------------------------------------
// Browser UI Controller (guarded so Node tests import module cleanly)
// ---------------------------------------------------------------------------
if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', () => {
    const editorA = document.getElementById('editor-a');
    const editorB = document.getElementById('editor-b');
    const clockAEl = document.getElementById('clock-a');
    const clockBEl = document.getElementById('clock-b');
    const metaAEl = document.getElementById('meta-a');
    const metaBEl = document.getElementById('meta-b');
    const pendingAEl = document.getElementById('pending-a');
    const pendingBEl = document.getElementById('pending-b');
    const badgeEl = document.getElementById('convergence-badge');
    const syncBtn = document.getElementById('sync-btn');
    const queueCountEl = document.getElementById('queue-count');
    const reverseSyncBtn = document.getElementById('reverse-sync-btn');
    const conflictDemoBtn = document.getElementById('simulate-conflict-btn');
    const resetBtn = document.getElementById('reset-btn');
    const autoSyncToggle = document.getElementById('auto-sync-toggle');
    const tombstoneCountEl = document.getElementById('tombstone-count');
    const packetLaneEl = document.getElementById('packet-lane');
    const packetForwardEl = document.getElementById('packet-indicator');
    const packetReverseEl = document.getElementById('packet-indicator-reverse');
    const packetStatusEl = document.getElementById('packet-status');
    const toggleDrawerBtn = document.getElementById('toggle-drawer-btn');
    const opDrawerEl = document.getElementById('op-drawer');
    const opLogEl = document.getElementById('op-log-list');
    const opCountEl = document.getElementById('op-count');

    if (!editorA || !editorB) return;

    const INITIAL_ARRANGEMENT =
      '[BAR 01-16] KICK: 4x4 Analog Punch | BPM: 128\n[BAR 17-32] LEAD: Sawtooth Arp + Reverb Send 42%';

    let crdtA;
    let crdtB;
    let outboxA = [];
    let outboxB = [];
    let combinedHistory = [];

    function seedReplicas() {
      crdtA = new MusicDawStudioCrdtBuffer('Client-A');
      crdtB = new MusicDawStudioCrdtBuffer('Client-B');
      outboxA = [];
      outboxB = [];
      combinedHistory = [];

      const chars = Array.from(INITIAL_ARRANGEMENT);
      for (let i = 0; i < chars.length; i++) {
        const op = crdtA.localInsert(chars[i], i);
        if (op) crdtB.applyRemoteOp(op);
      }

      combinedHistory.push({
        replica: 'SYSTEM',
        origin: 'seed',
        type: 'seed',
        summary: `Seeded ${chars.length} initial DAW cue chars across Client-A & Client-B`,
        timestamp: crdtA.getLamportClock(),
      });
    }

    function recordOps(replicaLabel, origin, ops) {
      for (const op of ops) {
        combinedHistory.push({
          replica: replicaLabel,
          origin,
          type: op.type,
          char: op.char,
          id: op.id || op.targetId,
          pos: op.pos ? formatPosition(op.pos) : null,
          timestamp: op.timestamp,
        });
      }
    }

    function spawnTravelPacket(direction, label) {
      if (packetForwardEl && direction === 'a-to-b') {
        packetForwardEl.classList.remove('is-traveling');
        void packetForwardEl.offsetWidth;
        packetForwardEl.classList.add('is-traveling');
        setTimeout(() => packetForwardEl.classList.remove('is-traveling'), 580);
      }
      if (packetReverseEl && direction === 'b-to-a') {
        packetReverseEl.classList.remove('is-traveling');
        void packetReverseEl.offsetWidth;
        packetReverseEl.classList.add('is-traveling');
        setTimeout(() => packetReverseEl.classList.remove('is-traveling'), 580);
      }
      if (packetLaneEl) {
        const dot = document.createElement('span');
        dot.className = `travel-packet ${direction === 'a-to-b' ? 'packet-right' : 'packet-left'}`;
        dot.textContent = label;
        packetLaneEl.appendChild(dot);
        setTimeout(() => dot.remove(), 700);
      }
    }

    function escapeHtml(value) {
      return String(value)
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
    }

    function syncTextarea(textarea, nextValue) {
      if (textarea.value === nextValue) return;
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      textarea.value = nextValue;
      if (document.activeElement === textarea) {
        textarea.setSelectionRange(Math.min(start, nextValue.length), Math.min(end, nextValue.length));
      }
    }

    function renderOpLog() {
      if (!opLogEl) return;
      const recent = combinedHistory.slice(-28).reverse();
      opLogEl.innerHTML = recent
        .map((entry) => {
          if (entry.type === 'seed') {
            return `<li class="op-item op-seed"><code>[INIT @${entry.timestamp}] ${escapeHtml(entry.summary)}</code></li>`;
          }
          const badgeClass = entry.type === 'insert' ? 'op-insert' : 'op-delete';
          const verb = entry.type === 'insert' ? 'INS' : 'DEL';
          const charDisplay = entry.char === '\n' ? '\\n' : entry.char;
          const detail = entry.pos
            ? `${verb} '${charDisplay}' id=${entry.id} pos=${entry.pos}`
            : `${verb} '${charDisplay}' target=${entry.id}`;
          return `<li class="op-item ${badgeClass}"><code>[${escapeHtml(entry.replica)} · ${entry.origin.toUpperCase()} · L=${entry.timestamp}] ${escapeHtml(detail)}</code></li>`;
        })
        .join('');
    }

    function render() {
      const textA = crdtA.getText();
      const textB = crdtB.getText();

      syncTextarea(editorA, textA);
      syncTextarea(editorB, textB);

      if (clockAEl) clockAEl.textContent = `Lamport: ${crdtA.getLamportClock()}`;
      if (clockBEl) clockBEl.textContent = `Lamport: ${crdtB.getLamportClock()}`;

      if (metaAEl) {
        metaAEl.textContent = `${Array.from(textA).length} chars · ${crdtA.getTombstoneCount()} tombstones`;
      }
      if (metaBEl) {
        metaBEl.textContent = `${Array.from(textB).length} chars · ${crdtB.getTombstoneCount()} tombstones`;
      }

      if (pendingAEl) {
        pendingAEl.textContent = `${outboxA.length} queued`;
        pendingAEl.classList.toggle('has-pending', outboxA.length > 0);
      }
      if (pendingBEl) {
        pendingBEl.textContent = `${outboxB.length} queued`;
        pendingBEl.classList.toggle('has-pending', outboxB.length > 0);
      }

      const pendingTotal = outboxA.length + outboxB.length;
      if (queueCountEl) queueCountEl.textContent = String(pendingTotal);

      const converged = textA === textB && pendingTotal === 0;
      if (badgeEl) {
        badgeEl.textContent = converged
          ? 'CONVERGED · IDENTICAL STATE'
          : `DIVERGED · ${pendingTotal} PENDING ${pendingTotal === 1 ? 'OP' : 'OPS'}`;
        badgeEl.classList.toggle('is-converged', converged);
        badgeEl.classList.toggle('is-diverged', !converged);
      }

      if (packetStatusEl) {
        packetStatusEl.textContent = converged ? 'IN SYNC' : `${pendingTotal} QUEUED`;
        packetStatusEl.classList.toggle('is-diverged', !converged);
      }

      if (syncBtn) syncBtn.disabled = pendingTotal === 0;
      if (reverseSyncBtn) reverseSyncBtn.disabled = pendingTotal === 0;

      if (tombstoneCountEl) {
        tombstoneCountEl.textContent = String(
          Math.max(crdtA.getTombstoneCount(), crdtB.getTombstoneCount())
        );
      }

      if (opCountEl) {
        opCountEl.textContent = `${combinedHistory.length} events`;
      }

      renderOpLog();
    }

    function syncAll({ reverseOrder = false } = {}) {
      const batchA = reverseOrder ? outboxA.slice().reverse() : outboxA.slice();
      const batchB = reverseOrder ? outboxB.slice().reverse() : outboxB.slice();
      outboxA = [];
      outboxB = [];

      if (batchA.length > 0) {
        spawnTravelPacket('a-to-b', `${batchA.length} op${batchA.length > 1 ? 's' : ''}`);
        for (const op of batchA) {
          if (crdtB.applyRemoteOp(op)) {
            recordOps('Client-B', reverseOrder ? 'remote-ooo' : 'remote', [op]);
          }
        }
      }

      if (batchB.length > 0) {
        spawnTravelPacket('b-to-a', `${batchB.length} op${batchB.length > 1 ? 's' : ''}`);
        for (const op of batchB) {
          if (crdtA.applyRemoteOp(op)) {
            recordOps('Client-A', reverseOrder ? 'remote-ooo' : 'remote', [op]);
          }
        }
      }

      render();
    }

    editorA.addEventListener('input', () => {
      const ops = applyTextDiffToBuffer(crdtA, editorA.value);
      if (ops.length > 0) {
        outboxA.push(...ops);
        recordOps('Client-A', 'local', ops);
        if (autoSyncToggle?.checked) {
          syncAll();
          return;
        }
      }
      render();
    });

    editorB.addEventListener('input', () => {
      const ops = applyTextDiffToBuffer(crdtB, editorB.value);
      if (ops.length > 0) {
        outboxB.push(...ops);
        recordOps('Client-B', 'local', ops);
        if (autoSyncToggle?.checked) {
          syncAll();
          return;
        }
      }
      render();
    });

    syncBtn?.addEventListener('click', () => syncAll({ reverseOrder: false }));
    reverseSyncBtn?.addEventListener('click', () => syncAll({ reverseOrder: true }));

    conflictDemoBtn?.addEventListener('click', () => {
      // Simulate concurrent conflicting insertions at identical index 0 on both replicas
      const tagA = '[SIDECHAIN:ON] ';
      const tagB = '[SUB:+3dB] ';
      const idx = 0;

      const opsA = [];
      for (let i = 0; i < tagA.length; i++) {
        const op = crdtA.localInsert(tagA[i], idx + i);
        if (op) opsA.push(op);
      }

      const opsB = [];
      for (let i = 0; i < tagB.length; i++) {
        const op = crdtB.localInsert(tagB[i], idx + i);
        if (op) opsB.push(op);
      }

      outboxA.push(...opsA);
      outboxB.push(...opsB);
      recordOps('Client-A', 'local', opsA);
      recordOps('Client-B', 'local', opsB);

      if (autoSyncToggle?.checked) {
        syncAll();
      } else {
        render();
      }
    });

    resetBtn?.addEventListener('click', () => {
      seedReplicas();
      render();
    });

    if (toggleDrawerBtn && opDrawerEl) {
      toggleDrawerBtn.addEventListener('click', () => {
        const nextOpen = !opDrawerEl.open;
        opDrawerEl.open = nextOpen;
        toggleDrawerBtn.setAttribute('aria-expanded', String(nextOpen));
      });

      opDrawerEl.addEventListener('toggle', () => {
        toggleDrawerBtn.setAttribute('aria-expanded', String(opDrawerEl.open));
      });
    }

    seedReplicas();
    render();
  });
}

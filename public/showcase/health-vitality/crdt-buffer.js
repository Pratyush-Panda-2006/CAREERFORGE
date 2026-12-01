/**
 * Health Vitality — Sequence CRDT Collaborative Buffer
 * Isolated Showcase Module for CAREERFORGE (Issue #4627)
 *
 * Implements a deterministic sequence CRDT using arbitrary-precision
 * fractional indexing with embedded Lamport timestamps and replica IDs,
 * ensuring concurrent replicas converge without central arbitration.
 */

const POSITION_BASE = 65536;

/**
 * Compare two fractional position segments strictly by (digit, lamport, site).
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
 * Strict total order comparator for fractional position paths.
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
 * Clone a fractional position path so operations remain immutable snapshots.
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
 * Allocate a new fractional position strictly between leftPos and rightPos.
 * Guarantees leftPos < result < rightPos and never exhausts precision.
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

  for (let i = 0; ; i++) {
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
      prefix.push({ d: right[i].d, seq: right[i].seq, site: right[i].site });
      continue;
    }

    const gap = rightDigit - leftDigit;
    if (gap > 1) {
      const midDigit = leftDigit + Math.floor(gap / 2);
      prefix.push({ d: midDigit, seq, site });
      return prefix;
    }

    // Gap is 1: descend one level deeper while staying strictly between bounds.
    if (hasLeft) {
      prefix.push({ d: left[i].d, seq: left[i].seq, site: left[i].site });
      divergedFromRight = true;
    } else {
      prefix.push({ d: 0, seq: 0, site: '' });
      divergedFromRight = true;
    }
  }
}

/**
 * Conflict-Free Replicated Data Type (CRDT) collaborative character buffer.
 */
export class HealthVitalityCrdtBuffer {
  /**
   * @param {string | { replicaId?: string }} [replicaIdOrOptions='replica-1']
   */
  constructor(replicaIdOrOptions = 'replica-1') {
    if (typeof replicaIdOrOptions === 'object' && replicaIdOrOptions !== null) {
      this.replicaId = String(replicaIdOrOptions.replicaId || 'replica-1');
    } else {
      this.replicaId = String(replicaIdOrOptions || 'replica-1');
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
   * Binary-search insertion index for a fractional position in `this.nodes`.
   * @param {Array<{d: number, seq: number, site: string}>} pos
   * @returns {number}
   */
  _findInsertIndex(pos) {
    let low = 0;
    let high = this.nodes.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (comparePositions(this.nodes[mid].pos, pos) < 0) {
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
      deleted: false
    };

    const insertIdx = this._findInsertIndex(pos);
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
      replicaId: this.replicaId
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
      replicaId: this.replicaId
    };

    this.opLog.push({ ...op, origin: 'local', visibleIndex: targetIndex });
    return op;
  }

  /**
   * Apply a remote insert or delete operation idempotently.
   * Handles out-of-order delivery, including deletes arriving before inserts.
   *
   * @param {object} op
   * @returns {boolean} True if operation was applied, false if duplicate or invalid
   */
  applyRemoteOp(op) {
    if (!op || (op.type !== 'insert' && op.type !== 'delete')) {
      return false;
    }

    if (op.type === 'insert' && (!op.id || !Array.isArray(op.pos) || op.pos.length === 0 || typeof op.char !== 'string')) {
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
      if (!this.nodeById.has(op.id)) {
        const isDeleted = this.deletedIds.has(op.id);
        const pos = clonePosition(op.pos);
        const node = {
          id: op.id,
          char: op.char,
          pos,
          timestamp: remoteTs,
          replicaId: op.replicaId,
          deleted: isDeleted
        };
        const insertIdx = this._findInsertIndex(pos);
        this.nodes.splice(insertIdx, 0, node);
        this.nodeById.set(op.id, node);
      }

      this.opLog.push({
        opId,
        type: 'insert',
        id: op.id,
        char: op.char,
        pos: clonePosition(op.pos),
        timestamp: remoteTs,
        replicaId: op.replicaId,
        origin: 'remote'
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
      replicaId: op.replicaId,
      origin: 'remote'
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
      pos: clonePosition(node.pos)
    }));
  }

  /**
   * Return a cloned copy of recorded operations on this replica.
   * @returns {Array<object>}
   */
  getOpLog() {
    return this.opLog.map((entry) => ({
      ...entry,
      pos: entry.pos ? clonePosition(entry.pos) : undefined
    }));
  }
}

/**
 * Compute minimal contiguous prefix/suffix diff between current buffer text and
 * `newText`, emitting CRDT `localDelete` / `localInsert` operations in order.
 *
 * @param {HealthVitalityCrdtBuffer} buffer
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
    const clockBadgeA = document.getElementById('clock-a');
    const clockBadgeB = document.getElementById('clock-b');
    const metaA = document.getElementById('meta-a');
    const metaB = document.getElementById('meta-b');
    const pendingBadgeA = document.getElementById('pending-a');
    const pendingBadgeB = document.getElementById('pending-b');
    const convergenceBadge = document.getElementById('convergence-badge');
    const packetLane = document.getElementById('packet-lane');
    const queueCountEl = document.getElementById('queue-count');
    const syncBtn = document.getElementById('sync-network-btn');
    const reverseSyncBtn = document.getElementById('reverse-sync-btn');
    const conflictDemoBtn = document.getElementById('conflict-demo-btn');
    const resetBtn = document.getElementById('reset-btn');
    const autoSyncToggle = document.getElementById('auto-sync-toggle');
    const drawerToggleBtn = document.getElementById('toggle-drawer-btn');
    const drawerCloseBtn = document.getElementById('close-drawer-btn');
    const opDrawer = document.getElementById('op-drawer');
    const opLogList = document.getElementById('op-log-list');
    const opLogCount = document.getElementById('op-log-count');
    const tombstoneCountEl = document.getElementById('tombstone-count');

    if (!editorA || !editorB) return;

    let bufferA = new HealthVitalityCrdtBuffer('Client-A');
    let bufferB = new HealthVitalityCrdtBuffer('Client-B');
    let queueAtoB = [];
    let queueBtoA = [];
    let networkTimeline = [];
    let inFlightCount = 0;
    let packetSeq = 0;
    let isAutoSync = autoSyncToggle ? autoSyncToggle.checked : false;

    function seedInitialDocument() {
      bufferA = new HealthVitalityCrdtBuffer('Client-A');
      bufferB = new HealthVitalityCrdtBuffer('Client-B');
      queueAtoB = [];
      queueBtoA = [];
      networkTimeline = [];
      inFlightCount = 0;

      const initialText = 'VITALITY-LOG // HRV: 68ms | Sleep: 7.8h | VO2Max: 52';
      const chars = Array.from(initialText);
      chars.forEach((ch, idx) => {
        const op = bufferA.localInsert(ch, idx);
        if (op) {
          bufferB.applyRemoteOp(op);
          recordNetworkEntry(op, 'Client-A', 'Client-B', 'synced');
        }
      });

      syncTextareaValue(editorA, bufferA.getText(), false);
      syncTextareaValue(editorB, bufferB.getText(), false);
      renderUI();
    }

    function recordNetworkEntry(op, from, to, status) {
      networkTimeline.unshift({
        seq: ++packetSeq,
        from,
        to,
        status,
        op
      });
      if (networkTimeline.length > 150) {
        networkTimeline.length = 150;
      }
    }

    function updateNetworkEntryStatus(opId, targetReplica, status) {
      const entry = networkTimeline.find(
        (item) => item.op.opId === opId && item.to === targetReplica
      );
      if (entry) {
        entry.status = status;
      }
    }

    function syncTextareaValue(textarea, nextText, preserveCursor = true) {
      if (textarea.value === nextText) return;
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      const prevLen = textarea.value.length;
      textarea.value = nextText;
      if (preserveCursor && document.activeElement === textarea) {
        const delta = nextText.length - prevLen;
        const nextStart = Math.max(0, Math.min(nextText.length, start + delta));
        const nextEnd = Math.max(0, Math.min(nextText.length, end + delta));
        textarea.setSelectionRange(nextStart, nextEnd);
      }
    }

    function spawnPacketIndicator(fromSide, op) {
      if (!packetLane) return;
      const pill = document.createElement('div');
      const directionClass = fromSide === 'A' ? 'packet-right' : 'packet-left';
      const typeLabel =
        op.type === 'insert'
          ? `+${JSON.stringify(op.char)}`
          : `-${JSON.stringify(op.char || op.targetId)}`;
      pill.className = `packet-pill ${directionClass}`;
      pill.textContent = `L${op.timestamp} ${typeLabel}`;
      packetLane.appendChild(pill);

      setTimeout(() => {
        pill.remove();
      }, 650);
    }

    function deliverQueue(queue, targetBuffer, targetEditor, targetName, reverseOrder = false) {
      if (queue.length === 0) return;
      const batch = reverseOrder
        ? queue.splice(0, queue.length).reverse()
        : queue.splice(0, queue.length);

      batch.forEach((op, idx) => {
        inFlightCount += 1;
        updateNetworkEntryStatus(op.opId, targetName, 'in-flight');
        const fromSide = targetName === 'Client-B' ? 'A' : 'B';

        setTimeout(() => {
          spawnPacketIndicator(fromSide, op);
          targetBuffer.applyRemoteOp(op);
          updateNetworkEntryStatus(op.opId, targetName, 'synced');
          inFlightCount = Math.max(0, inFlightCount - 1);
          syncTextareaValue(targetEditor, targetBuffer.getText(), true);
          renderUI();
        }, idx * 70 + 180);
      });
    }

    function flushNetwork(reverseOrder = false) {
      deliverQueue(queueAtoB, bufferB, editorB, 'Client-B', reverseOrder);
      deliverQueue(queueBtoA, bufferA, editorA, 'Client-A', reverseOrder);
      renderUI();
    }

    function handleLocalEdit(sourceSide) {
      const sourceBuffer = sourceSide === 'A' ? bufferA : bufferB;
      const targetBuffer = sourceSide === 'A' ? bufferB : bufferA;
      const sourceEditor = sourceSide === 'A' ? editorA : editorB;
      const targetEditor = sourceSide === 'A' ? editorB : editorA;
      const outboundQueue = sourceSide === 'A' ? queueAtoB : queueBtoA;
      const fromName = sourceSide === 'A' ? 'Client-A' : 'Client-B';
      const toName = sourceSide === 'A' ? 'Client-B' : 'Client-A';

      const ops = applyTextDiffToBuffer(sourceBuffer, sourceEditor.value);
      ops.forEach((op) => {
        recordNetworkEntry(op, fromName, toName, isAutoSync ? 'in-flight' : 'queued');
        if (isAutoSync) {
          inFlightCount += 1;
          spawnPacketIndicator(sourceSide, op);
          setTimeout(() => {
            targetBuffer.applyRemoteOp(op);
            updateNetworkEntryStatus(op.opId, toName, 'synced');
            inFlightCount = Math.max(0, inFlightCount - 1);
            syncTextareaValue(targetEditor, targetBuffer.getText(), true);
            renderUI();
          }, 320);
        } else {
          outboundQueue.push(op);
        }
      });

      renderUI();
    }

    function renderOpLog() {
      if (!opLogList) return;
      opLogList.innerHTML = '';

      if (opLogCount) {
        opLogCount.textContent = String(networkTimeline.length);
      }

      if (networkTimeline.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'op-log-empty';
        empty.textContent = 'No CRDT operations recorded yet.';
        opLogList.appendChild(empty);
        return;
      }

      networkTimeline.slice(0, 60).forEach((entry) => {
        const row = document.createElement('div');
        row.className = `op-row op-${entry.op.type}`;

        const header = document.createElement('div');
        header.className = 'op-row-head';

        const route = document.createElement('span');
        route.className = 'op-route';
        route.textContent = `${entry.from} -> ${entry.to}`;

        const badges = document.createElement('div');
        badges.className = 'op-row-badges';

        const clk = document.createElement('span');
        clk.className = 'clock-pill mini';
        clk.textContent = `L:${entry.op.timestamp}`;

        const state = document.createElement('span');
        state.className = `status-chip status-${entry.status}`;
        state.textContent = entry.status.toUpperCase();

        badges.append(clk, state);
        header.append(route, badges);

        const body = document.createElement('div');
        body.className = 'op-row-body';
        if (entry.op.type === 'insert') {
          body.textContent = `INSERT ${JSON.stringify(entry.op.char)}  id=${entry.op.id}  pos=[${formatPosition(entry.op.pos)}]`;
        } else {
          body.textContent = `DELETE ${JSON.stringify(entry.op.char || '')}  target=${entry.op.targetId}`;
        }

        row.append(header, body);
        opLogList.appendChild(row);
      });
    }

    function renderUI() {
      const textA = bufferA.getText();
      const textB = bufferB.getText();
      const pendingTotal = queueAtoB.length + queueBtoA.length;

      if (clockBadgeA) clockBadgeA.textContent = `Lamport: ${bufferA.getLamportClock()}`;
      if (clockBadgeB) clockBadgeB.textContent = `Lamport: ${bufferB.getLamportClock()}`;

      if (metaA) {
        metaA.textContent = `${Array.from(textA).length} chars · ${bufferA.getTombstoneCount()} tombstones`;
      }
      if (metaB) {
        metaB.textContent = `${Array.from(textB).length} chars · ${bufferB.getTombstoneCount()} tombstones`;
      }

      if (pendingBadgeA) pendingBadgeA.textContent = `${queueAtoB.length} queued`;
      if (pendingBadgeB) pendingBadgeB.textContent = `${queueBtoA.length} queued`;
      if (queueCountEl) queueCountEl.textContent = String(pendingTotal);

      if (tombstoneCountEl) {
        tombstoneCountEl.textContent = String(
          Math.max(bufferA.getTombstoneCount(), bufferB.getTombstoneCount())
        );
      }

      if (convergenceBadge) {
        const isEquivalent = textA === textB;
        convergenceBadge.classList.remove('state-converged', 'state-diverged', 'state-syncing');
        if (inFlightCount > 0) {
          convergenceBadge.classList.add('state-syncing');
          convergenceBadge.textContent = `SYNCING (${inFlightCount} IN FLIGHT)`;
        } else if (isEquivalent && pendingTotal === 0) {
          convergenceBadge.classList.add('state-converged');
          convergenceBadge.textContent = 'CONVERGED · IDENTICAL STATE';
        } else {
          convergenceBadge.classList.add('state-diverged');
          convergenceBadge.textContent = isEquivalent
            ? `QUEUED (${pendingTotal} PENDING)`
            : `DIVERGED (${pendingTotal} UNSYNCED OPS)`;
        }
      }

      if (syncBtn) {
        syncBtn.disabled = pendingTotal === 0;
      }
      if (reverseSyncBtn) {
        reverseSyncBtn.disabled = pendingTotal === 0;
      }

      renderOpLog();
    }

    editorA.addEventListener('input', () => handleLocalEdit('A'));
    editorB.addEventListener('input', () => handleLocalEdit('B'));

    if (autoSyncToggle) {
      autoSyncToggle.addEventListener('change', () => {
        isAutoSync = autoSyncToggle.checked;
        if (isAutoSync) {
          flushNetwork(false);
        }
      });
    }

    if (syncBtn) {
      syncBtn.addEventListener('click', () => flushNetwork(false));
    }

    if (reverseSyncBtn) {
      reverseSyncBtn.addEventListener('click', () => flushNetwork(true));
    }

    if (conflictDemoBtn) {
      conflictDemoBtn.addEventListener('click', () => {
        if (autoSyncToggle) {
          autoSyncToggle.checked = false;
          isAutoSync = false;
        }

        const insertIdx = Math.min(16, Array.from(bufferA.getText()).length);
        const charsA = Array.from('[CLINIC-A] ');
        const charsB = Array.from('[WEARABLE-B] ');

        charsA.forEach((ch, offset) => {
          const op = bufferA.localInsert(ch, insertIdx + offset);
          if (op) {
            queueAtoB.push(op);
            recordNetworkEntry(op, 'Client-A', 'Client-B', 'queued');
          }
        });

        charsB.forEach((ch, offset) => {
          const op = bufferB.localInsert(ch, insertIdx + offset);
          if (op) {
            queueBtoA.push(op);
            recordNetworkEntry(op, 'Client-B', 'Client-A', 'queued');
          }
        });

        syncTextareaValue(editorA, bufferA.getText(), false);
        syncTextareaValue(editorB, bufferB.getText(), false);
        renderUI();
      });
    }

    if (resetBtn) {
      resetBtn.addEventListener('click', seedInitialDocument);
    }

    if (drawerToggleBtn && opDrawer) {
      drawerToggleBtn.addEventListener('click', () => {
        const isOpen = opDrawer.classList.toggle('is-open');
        drawerToggleBtn.setAttribute('aria-expanded', String(isOpen));
      });
    }

    if (drawerCloseBtn && opDrawer && drawerToggleBtn) {
      drawerCloseBtn.addEventListener('click', () => {
        opDrawer.classList.remove('is-open');
        drawerToggleBtn.setAttribute('aria-expanded', 'false');
      });
    }

    seedInitialDocument();
  });
}

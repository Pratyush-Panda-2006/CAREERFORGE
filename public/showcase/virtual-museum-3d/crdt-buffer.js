/**
 * LOUVRE-VIRTUAL // Virtual Museum 3D — Sequence CRDT Collaborative Buffer
 * Isolated Showcase Module for CAREERFORGE (Issue #4702)
 *
 * Implements a deterministic sequence CRDT character buffer using
 * variable-precision fractional indexing, Lamport logical timestamps,
 * and tombstone-based out-of-order deletion handling.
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
 * Clone a fractional position path so emitted operations stay immutable.
 * @param {Array<{d: number, seq: number, site: string}>} pos
 * @returns {Array<{d: number, seq: number, site: string}>}
 */
function clonePosition(pos) {
  return pos.map((seg) => ({
    d: seg.d,
    seq: seg.seq,
    site: String(seg.site)
  }));
}

/**
 * Format a fractional position path into a compact readable token.
 * @param {Array<{d: number, seq: number, site: string}>} pos
 * @returns {string}
 */
export function formatPosition(pos) {
  if (!Array.isArray(pos) || pos.length === 0) return '[]';
  return pos.map((seg) => `${seg.d}@${seg.site}#${seg.seq}`).join('.');
}

/**
 * Allocate a new fractional position strictly between `leftPos` and `rightPos`.
 * Guarantees `leftPos < result < rightPos` and preserves a positive terminal digit.
 *
 * @param {Array<{d: number, seq: number, site: string}> | null} leftPos
 * @param {Array<{d: number, seq: number, site: string}> | null} rightPos
 * @param {string} site
 * @param {number} seq
 * @returns {Array<{d: number, seq: number, site: string}>}
 */
export function allocatePositionBetween(leftPos, rightPos, site, seq) {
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
      throw new RangeError('Invalid CRDT bounds: left position exceeds right position.');
    }

    if (hasLeft && hasRight && leftDigit === rightDigit) {
      const segCmp = compareSegments(left[i], right[i]);
      if (segCmp > 0) {
        throw new RangeError('Invalid CRDT bounds: left segment exceeds right segment.');
      }
      prefix.push({ d: left[i].d, seq: left[i].seq, site: left[i].site });
      if (segCmp < 0) {
        // Strictly less than right bound already; subsequent digits only need > left.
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

    // Gap is 1: copy/pad at current depth and descend one level.
    if (hasLeft) {
      prefix.push({ d: left[i].d, seq: left[i].seq, site: left[i].site });
      divergedFromRight = true;
    } else {
      prefix.push({ d: 0, seq, site });
      divergedFromRight = true;
    }
  }
}

/**
 * Conflict-Free Replicated Data Type (CRDT) collaborative character buffer
 * for Virtual Museum 3D.
 */
export class VirtualMuseum3dCrdtBuffer {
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
   * Return currently visible (non-tombstoned) character nodes in order.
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
   * @returns {object | null} Operation packet to transmit to remote replicas
   */
  localInsert(char, index) {
    if (typeof char !== 'string' || char.length === 0) {
      return null;
    }
    if (typeof index !== 'number' || !Number.isFinite(index)) {
      throw new RangeError('Insert index must be a finite number.');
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
   * @returns {object | null} Operation packet to transmit to remote replicas
   */
  localDelete(index) {
    if (typeof index !== 'number' || !Number.isFinite(index)) {
      throw new RangeError('Delete index must be a finite number.');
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
   * Supports out-of-order delivery, including deletes arriving before inserts.
   *
   * @param {object} op
   * @returns {boolean} True if operation mutated/updated this replica, false if duplicate/invalid
   */
  applyRemoteOp(op) {
    if (!op || (op.type !== 'insert' && op.type !== 'delete')) {
      return false;
    }
    if (op.type === 'insert') {
      if (!op.id || typeof op.char !== 'string' || !Array.isArray(op.pos) || op.pos.length === 0) {
        return false;
      }
    } else if (!op.targetId) {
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
          char: Array.from(op.char)[0] || '',
          pos,
          timestamp: remoteTs,
          replicaId: String(op.replicaId || 'remote'),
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
        replicaId: String(op.replicaId || 'remote'),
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
      replicaId: String(op.replicaId || 'remote'),
      origin: 'remote'
    });
    return true;
  }

  /**
   * Reconstruct the current deterministic plain-text state.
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
   * Return replica identifier.
   * @returns {string}
   */
  getReplicaId() {
    return this.replicaId;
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
 * Compute minimal contiguous prefix/suffix diff between current buffer text
 * and `newText`, emitting CRDT localDelete / localInsert operations in order.
 *
 * @param {VirtualMuseum3dCrdtBuffer} buffer
 * @param {string} newText
 * @returns {Array<object>} Generated CRDT operations
 */
export function applyTextDiffToBuffer(buffer, newText) {
  const oldChars = Array.from(buffer.getText());
  const newChars = Array.from(String(newText ?? ''));

  let prefix = 0;
  const minLen = Math.min(oldChars.length, newChars.length);
  while (prefix < minLen && oldChars[prefix] === newChars[prefix]) {
    prefix++;
  }

  let suffix = 0;
  while (
    suffix < minLen - prefix &&
    oldChars[oldChars.length - 1 - suffix] === newChars[newChars.length - 1 - suffix]
  ) {
    suffix++;
  }

  const ops = [];
  const deleteCount = oldChars.length - prefix - suffix;
  for (let i = 0; i < deleteCount; i++) {
    const op = buffer.localDelete(prefix);
    if (op) ops.push(op);
  }

  const insertSlice = newChars.slice(prefix, newChars.length - suffix);
  for (let i = 0; i < insertSlice.length; i++) {
    const op = buffer.localInsert(insertSlice[i], prefix + i);
    if (op) ops.push(op);
  }

  return ops;
}

const INITIAL_PLAQUE_TEXT =
  'WINGED VICTORY // Marble Sculpture (c. 190 BCE) — Gallery Hall II';

/**
 * Initialize the interactive Dual-Replica CRDT Museum Curation Workbench
 * when running in a browser DOM environment.
 */
function initBrowserWorkbench() {
  if (typeof document === 'undefined') return;

  const editorA = document.getElementById('editor-a');
  const editorB = document.getElementById('editor-b');
  if (!editorA || !editorB) return;

  const syncBtn = document.getElementById('sync-network-btn');
  const reverseSyncBtn = document.getElementById('reverse-sync-btn');
  const conflictDemoBtn = document.getElementById('conflict-demo-btn');
  const resetBtn = document.getElementById('reset-btn');
  const autoSyncToggle = document.getElementById('auto-sync-toggle');
  const toggleDrawerBtn = document.getElementById('toggle-drawer-btn');
  const closeDrawerBtn = document.getElementById('close-drawer-btn');
  const opDrawer = document.getElementById('op-drawer');
  const opLogList = document.getElementById('op-log-list');
  const opLogCountEl = document.getElementById('op-log-count');
  const queueCountEl = document.getElementById('queue-count');
  const tombstoneCountEl = document.getElementById('tombstone-count');
  const convergenceBadge = document.getElementById('convergence-badge');
  const clockAEl = document.getElementById('clock-a');
  const clockBEl = document.getElementById('clock-b');
  const pendingAEl = document.getElementById('pending-a');
  const pendingBEl = document.getElementById('pending-b');
  const metaAEl = document.getElementById('meta-a');
  const metaBEl = document.getElementById('meta-b');
  const packetLaneEl = document.getElementById('packet-lane');
  const filterButtons = Array.from(document.querySelectorAll('.drawer-filter-btn'));

  let replicaA = new VirtualMuseum3dCrdtBuffer('Client-A');
  let replicaB = new VirtualMuseum3dCrdtBuffer('Client-B');
  let queueAtoB = [];
  let queueBtoA = [];
  let autoSync = false;
  let activeFilter = 'all';

  function seedInitialState() {
    replicaA = new VirtualMuseum3dCrdtBuffer('Client-A');
    replicaB = new VirtualMuseum3dCrdtBuffer('Client-B');
    queueAtoB = [];
    queueBtoA = [];

    const chars = Array.from(INITIAL_PLAQUE_TEXT);
    for (let i = 0; i < chars.length; i++) {
      const op = replicaA.localInsert(chars[i], i);
      if (op) replicaB.applyRemoteOp(op);
    }
  }

  function spawnPacketAnimation(direction, op) {
    if (!packetLaneEl) return;
    const chip = document.createElement('div');
    chip.className = `packet-chip ${direction === 'a-to-b' ? 'dir-a-to-b' : 'dir-b-to-a'} ${
      op.type === 'delete' ? 'packet-delete' : 'packet-insert'
    }`;
    const symbol = op.type === 'delete' ? `DEL("${op.char || '?'}")` : `INS("${op.char}")`;
    chip.textContent = `${symbol} @${op.timestamp}`;
    packetLaneEl.appendChild(chip);

    setTimeout(() => {
      chip.remove();
    }, 850);
  }

  function syncTextareaValue(textarea, targetText) {
    if (textarea.value === targetText) return;
    const isFocused = document.activeElement === textarea;
    const prevStart = textarea.selectionStart;
    const prevEnd = textarea.selectionEnd;
    textarea.value = targetText;
    if (isFocused && typeof prevStart === 'number' && typeof prevEnd === 'number') {
      const maxLen = targetText.length;
      textarea.setSelectionRange(Math.min(prevStart, maxLen), Math.min(prevEnd, maxLen));
    }
  }

  function renderOpDrawer() {
    if (!opLogList) return;
    const combined = [
      ...replicaA.getOpLog().map((entry) => ({ ...entry, viewer: 'Client-A' })),
      ...replicaB.getOpLog().map((entry) => ({ ...entry, viewer: 'Client-B' }))
    ];

    // Sort newest first by Lamport timestamp, then viewer
    combined.sort((a, b) => {
      if (b.timestamp !== a.timestamp) return b.timestamp - a.timestamp;
      return a.viewer.localeCompare(b.viewer);
    });

    const filtered = combined.filter((entry) => {
      if (activeFilter === 'a') return entry.viewer === 'Client-A';
      if (activeFilter === 'b') return entry.viewer === 'Client-B';
      return true;
    });

    if (opLogCountEl) {
      opLogCountEl.textContent = String(combined.length);
    }

    if (filtered.length === 0) {
      opLogList.innerHTML =
        '<div class="op-empty">No operations recorded in this view yet.</div>';
      return;
    }

    const fragment = document.createDocumentFragment();
    const visibleSlice = filtered.slice(0, 120);
    for (let i = 0; i < visibleSlice.length; i++) {
      const item = visibleSlice[i];
      const row = document.createElement('div');
      row.className = `op-row op-${item.type}`;

      const badge = document.createElement('span');
      badge.className = `op-type-badge ${item.type === 'delete' ? 'badge-del' : 'badge-ins'}`;
      badge.textContent = item.type.toUpperCase();

      const meta = document.createElement('span');
      meta.className = 'op-meta';
      const charDisplay = item.char === ' ' ? '␣' : item.char || '';
      const posInfo = item.pos ? `pos=[${formatPosition(item.pos)}]` : `target=${item.targetId}`;
      meta.textContent = `[${item.viewer} · ${item.origin}] "${charDisplay}" · ${posInfo}`;

      const clock = document.createElement('span');
      clock.className = 'op-clock-pill';
      clock.textContent = `L:${item.timestamp} · ${item.replicaId}`;

      row.append(badge, meta, clock);
      fragment.appendChild(row);
    }

    opLogList.innerHTML = '';
    opLogList.appendChild(fragment);
  }

  function renderUI() {
    const textA = replicaA.getText();
    const textB = replicaB.getText();
    const pendingTotal = queueAtoB.length + queueBtoA.length;
    const isConverged = textA === textB && pendingTotal === 0;

    syncTextareaValue(editorA, textA);
    syncTextareaValue(editorB, textB);

    if (clockAEl) clockAEl.textContent = `Lamport: ${replicaA.getLamportClock()}`;
    if (clockBEl) clockBEl.textContent = `Lamport: ${replicaB.getLamportClock()}`;
    if (pendingAEl) pendingAEl.textContent = `${queueAtoB.length} queued`;
    if (pendingBEl) pendingBEl.textContent = `${queueBtoA.length} queued`;
    if (queueCountEl) queueCountEl.textContent = String(pendingTotal);

    const tombstonesMax = Math.max(replicaA.getTombstoneCount(), replicaB.getTombstoneCount());
    if (tombstoneCountEl) tombstoneCountEl.textContent = String(tombstonesMax);

    if (metaAEl) {
      metaAEl.textContent = `${Array.from(textA).length} chars · ${replicaA.getTombstoneCount()} tombstones`;
    }
    if (metaBEl) {
      metaBEl.textContent = `${Array.from(textB).length} chars · ${replicaB.getTombstoneCount()} tombstones`;
    }

    if (convergenceBadge) {
      convergenceBadge.classList.remove('state-converged', 'state-diverged');
      if (isConverged) {
        convergenceBadge.classList.add('state-converged');
        convergenceBadge.textContent = 'CONVERGED · IDENTICAL STATE';
      } else {
        convergenceBadge.classList.add('state-diverged');
        convergenceBadge.textContent =
          pendingTotal > 0
            ? `PARTITIONED · ${pendingTotal} IN-FLIGHT OP${pendingTotal === 1 ? '' : 'S'}`
            : 'DIVERGED · SYNC REQUIRED';
      }
    }

    if (syncBtn) {
      syncBtn.disabled = pendingTotal === 0;
    }
    if (reverseSyncBtn) {
      reverseSyncBtn.disabled = pendingTotal === 0;
    }

    renderOpDrawer();
  }

  function flushQueues(reverseOrder = false) {
    const opsFromA = reverseOrder ? queueAtoB.slice().reverse() : queueAtoB.slice();
    const opsFromB = reverseOrder ? queueBtoA.slice().reverse() : queueBtoA.slice();
    queueAtoB = [];
    queueBtoA = [];

    opsFromA.forEach((op, idx) => {
      replicaB.applyRemoteOp(op);
      if (idx < 8) spawnPacketAnimation('a-to-b', op);
    });

    opsFromB.forEach((op, idx) => {
      replicaA.applyRemoteOp(op);
      if (idx < 8) spawnPacketAnimation('b-to-a', op);
    });

    renderUI();
  }

  editorA.addEventListener('input', () => {
    const ops = applyTextDiffToBuffer(replicaA, editorA.value);
    if (ops.length > 0) {
      queueAtoB.push(...ops);
      if (autoSync) {
        flushQueues(false);
        return;
      }
    }
    renderUI();
  });

  editorB.addEventListener('input', () => {
    const ops = applyTextDiffToBuffer(replicaB, editorB.value);
    if (ops.length > 0) {
      queueBtoA.push(...ops);
      if (autoSync) {
        flushQueues(false);
        return;
      }
    }
    renderUI();
  });

  if (syncBtn) {
    syncBtn.addEventListener('click', () => flushQueues(false));
  }

  if (reverseSyncBtn) {
    reverseSyncBtn.addEventListener('click', () => flushQueues(true));
  }

  if (conflictDemoBtn) {
    conflictDemoBtn.addEventListener('click', () => {
      // Disable autoSync briefly so user sees concurrent divergence before syncing
      if (autoSync && autoSyncToggle) {
        autoSync = false;
        autoSyncToggle.checked = false;
      }
      const anchor = Math.min(14, Array.from(replicaA.getText()).length, Array.from(replicaB.getText()).length);
      const tagA = Array.from(' [CURATOR-A]');
      const tagB = Array.from(' [CURATOR-B]');

      for (let i = 0; i < tagA.length; i++) {
        const op = replicaA.localInsert(tagA[i], anchor + i);
        if (op) queueAtoB.push(op);
      }
      for (let i = 0; i < tagB.length; i++) {
        const op = replicaB.localInsert(tagB[i], anchor + i);
        if (op) queueBtoA.push(op);
      }

      renderUI();
    });
  }

  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      seedInitialState();
      renderUI();
    });
  }

  if (autoSyncToggle) {
    autoSyncToggle.addEventListener('change', (e) => {
      autoSync = Boolean(e.target.checked);
      if (autoSync && (queueAtoB.length > 0 || queueBtoA.length > 0)) {
        flushQueues(false);
      }
    });
  }

  function setDrawerOpen(open) {
    if (!opDrawer || !toggleDrawerBtn) return;
    opDrawer.classList.toggle('is-open', open);
    opDrawer.setAttribute('aria-hidden', String(!open));
    toggleDrawerBtn.setAttribute('aria-expanded', String(open));
  }

  if (toggleDrawerBtn) {
    toggleDrawerBtn.addEventListener('click', () => {
      const isOpen = opDrawer?.classList.contains('is-open');
      setDrawerOpen(!isOpen);
    });
  }

  if (closeDrawerBtn) {
    closeDrawerBtn.addEventListener('click', () => setDrawerOpen(false));
  }

  filterButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      activeFilter = btn.dataset.filter || 'all';
      filterButtons.forEach((b) => b.classList.toggle('is-active', b === btn));
      renderOpDrawer();
    });
  });

  seedInitialState();
  renderUI();
}

initBrowserWorkbench();

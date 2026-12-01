/**
 * Luxury Realms — Sequence CRDT Collaborative Buffer
 *
 * Implements an isolated sequence CRDT character buffer using:
 *  - Arbitrary-precision fractional indexing with deterministic (digit, siteId, clock) ordering
 *  - Lamport logical timestamps for causal partial ordering and tie-breaking
 *  - Tombstone preservation for out-of-order delete/insert convergence and idempotency
 *  - Dual-replica interactive UI controller (mounted only in browser DOM environments)
 */

const FRACTIONAL_BASE = 10000;
const MAX_ALLOCATION_DEPTH = 1024;
const MIN_POS = Object.freeze([{ digit: 0, siteId: '', clock: 0 }]);
const MAX_POS = Object.freeze([{ digit: FRACTIONAL_BASE, siteId: '', clock: 0 }]);

function compareSegments(a, b) {
  if (a.digit !== b.digit) return a.digit - b.digit;
  if (a.siteId !== b.siteId) return a.siteId < b.siteId ? -1 : 1;
  if (a.clock !== b.clock) return a.clock - b.clock;
  return 0;
}

/**
 * Lexicographically compares two fractional index position paths.
 * @param {Array<{digit: number, siteId: string, clock: number}>} posA
 * @param {Array<{digit: number, siteId: string, clock: number}>} posB
 * @returns {number} Negative if posA < posB, positive if posA > posB, 0 if equal.
 */
export function comparePositions(posA, posB) {
  const len = Math.min(posA.length, posB.length);
  for (let i = 0; i < len; i++) {
    const cmp = compareSegments(posA[i], posB[i]);
    if (cmp !== 0) return cmp;
  }
  return posA.length - posB.length;
}

function clonePos(pos) {
  return pos.map((seg) => ({
    digit: seg.digit,
    siteId: seg.siteId,
    clock: seg.clock
  }));
}

function cloneOp(op) {
  const copy = {
    type: op.type,
    id: { siteId: op.id.siteId, clock: op.id.clock },
    siteId: op.siteId,
    clock: op.clock,
    char: op.char,
    pos: clonePos(op.pos),
    index: op.index,
    timestamp: op.timestamp
  };
  if (op.targetId) {
    copy.targetId = { siteId: op.targetId.siteId, clock: op.targetId.clock };
  }
  return copy;
}

/**
 * Formats a fractional index path for human inspection.
 * @param {Array<{digit: number, siteId: string, clock: number}>} pos
 * @returns {string}
 */
export function formatPosition(pos) {
  if (!Array.isArray(pos)) return '[]';
  return `[${pos.map((seg) => `${seg.digit}${seg.siteId ? `@${seg.siteId}#${seg.clock}` : ''}`).join('.')}]`;
}

function allocatePosition(leftPos, rightPos, siteId, clock) {
  if (comparePositions(leftPos, rightPos) >= 0) {
    throw new RangeError('Invalid fractional bounds: leftPos must be strictly less than rightPos.');
  }

  const prefix = [];
  let divergeBelowRight = false;

  for (let i = 0; i < MAX_ALLOCATION_DEPTH; i++) {
    const leftSeg = i < leftPos.length ? leftPos[i] : null;
    const lDigit = leftSeg ? leftSeg.digit : 0;

    if (divergeBelowRight) {
      const gap = FRACTIONAL_BASE - lDigit;
      if (gap >= 2) {
        const mid = lDigit + Math.floor(gap / 2);
        prefix.push({ digit: mid, siteId, clock });
        return prefix;
      }
      prefix.push(leftSeg ? { ...leftSeg } : { digit: lDigit, siteId: '', clock: 0 });
      continue;
    }

    const rightSeg = i < rightPos.length ? rightPos[i] : null;
    const rDigit = rightSeg ? rightSeg.digit : FRACTIONAL_BASE;

    if (rDigit - lDigit >= 2) {
      const mid = lDigit + Math.floor((rDigit - lDigit) / 2);
      prefix.push({ digit: mid, siteId, clock });
      return prefix;
    }

    if (rDigit - lDigit === 1) {
      prefix.push(leftSeg ? { ...leftSeg } : { digit: 0, siteId: '', clock: 0 });
      divergeBelowRight = true;
      continue;
    }

    if (!leftSeg && rightSeg) {
      const zeroSeg = { digit: 0, siteId: '', clock: 0 };
      prefix.push(zeroSeg);
      if (compareSegments(zeroSeg, rightSeg) < 0) {
        divergeBelowRight = true;
      }
      continue;
    }

    if (leftSeg) {
      prefix.push({ ...leftSeg });
      if (rightSeg && compareSegments(leftSeg, rightSeg) < 0) {
        divergeBelowRight = true;
      }
    }
  }

  throw new Error('Fractional index allocation depth exceeded.');
}

function idKey(id) {
  return `${id.clock}:${id.siteId}`;
}

function opKey(op) {
  if (op.type === 'insert') {
    return `insert:${idKey(op.id)}`;
  }
  const clock = op.clock ?? op.id?.clock ?? 0;
  const siteId = op.siteId ?? op.id?.siteId ?? '';
  return `delete:${clock}:${siteId}:${idKey(op.targetId)}`;
}

function normalizeSiteId(siteId) {
  const normalized = String(siteId ?? '').trim();
  return normalized.length > 0 ? normalized : 'Client-A';
}

function validateRemoteOp(op) {
  if (!op || typeof op !== 'object') {
    throw new TypeError('Remote operation must be a non-null object.');
  }
  if (op.type !== 'insert' && op.type !== 'delete') {
    throw new TypeError(`Unsupported CRDT operation type: "${String(op.type)}".`);
  }
  if (op.type === 'insert') {
    if (!op.id || typeof op.id.siteId !== 'string' || !Number.isFinite(op.id.clock)) {
      throw new TypeError('Insert operation must include a valid id { siteId, clock }.');
    }
    if (!Array.isArray(op.pos) || op.pos.length === 0) {
      throw new TypeError('Insert operation must include a non-empty fractional pos array.');
    }
    if (typeof op.char !== 'string' || op.char.length === 0) {
      throw new TypeError('Insert operation must include a non-empty char string.');
    }
  } else if (!op.targetId || typeof op.targetId.siteId !== 'string' || !Number.isFinite(op.targetId.clock)) {
    throw new TypeError('Delete operation must include a valid targetId { siteId, clock }.');
  }
}

export class LuxuryRealmsCrdtBuffer {
  /**
   * @param {string} [siteId='Client-A'] Unique replica identifier used for deterministic tie-breaking.
   */
  constructor(siteId = 'Client-A') {
    this.siteId = normalizeSiteId(siteId);
    this.clock = 0;
    this.nodes = [];
    this.nodeById = new Map();
    this.tombstones = new Set();
    this.seenOps = new Set();
    this.opLog = [];
  }

  /**
   * Returns all non-deleted nodes in document order.
   * @returns {Array<{id: {siteId: string, clock: number}, char: string, pos: Array, deleted: boolean}>}
   */
  getVisibleNodes() {
    return this.nodes.filter((node) => !node.deleted);
  }

  /**
   * Returns a shallow copy of all internal nodes including tombstones.
   * @returns {Array<{id: {siteId: string, clock: number}, char: string, pos: Array, deleted: boolean}>}
   */
  getAllNodes() {
    return this.nodes.map((node) => ({
      id: { ...node.id },
      char: node.char,
      pos: clonePos(node.pos),
      deleted: node.deleted
    }));
  }

  /**
   * Returns the materialized text string of the buffer.
   * @returns {string}
   */
  getText() {
    let text = '';
    for (let i = 0; i < this.nodes.length; i++) {
      if (!this.nodes[i].deleted) {
        text += this.nodes[i].char;
      }
    }
    return text;
  }

  /**
   * Returns the replica's current Lamport logical clock value.
   * @returns {number}
   */
  getClock() {
    return this.clock;
  }

  /**
   * Inserts a character locally at the given visible index and emits an operation packet.
   * @param {string} char
   * @param {number} index
   * @returns {Object|null} Operation packet to replicate to peers, or null if char is empty.
   */
  localInsert(char, index) {
    if (char === undefined || char === null) return null;
    const chars = Array.from(String(char));
    if (chars.length === 0) return null;
    const ch = chars[0];

    const visible = this.getVisibleNodes();
    const numericIndex = Number(index);
    const clampedIndex = Number.isFinite(numericIndex)
      ? Math.max(0, Math.min(visible.length, Math.trunc(numericIndex)))
      : visible.length;

    const leftPos = clampedIndex > 0 ? visible[clampedIndex - 1].pos : MIN_POS;
    const rightPos = clampedIndex < visible.length ? visible[clampedIndex].pos : MAX_POS;

    this.clock += 1;
    const id = { siteId: this.siteId, clock: this.clock };
    const pos = allocatePosition(leftPos, rightPos, this.siteId, this.clock);

    const node = { id, char: ch, pos, deleted: false };
    this._insertNodeSorted(node);
    this.nodeById.set(idKey(id), node);

    const op = {
      type: 'insert',
      id: { ...id },
      siteId: this.siteId,
      clock: this.clock,
      char: ch,
      pos: clonePos(pos),
      index: clampedIndex,
      timestamp: Date.now()
    };

    this.seenOps.add(opKey(op));
    this.opLog.push({ ...cloneOp(op), origin: 'local', localClock: this.clock });
    return cloneOp(op);
  }

  /**
   * Deletes the visible character at the given index (tombstone) and emits an operation packet.
   * @param {number} index
   * @returns {Object|null} Delete operation packet, or null if index is out of bounds.
   */
  localDelete(index) {
    const visible = this.getVisibleNodes();
    const numericIndex = Number(index);
    if (!Number.isFinite(numericIndex)) return null;
    const targetIndex = Math.trunc(numericIndex);
    if (targetIndex < 0 || targetIndex >= visible.length) return null;

    const targetNode = visible[targetIndex];
    this.clock += 1;
    targetNode.deleted = true;
    this.tombstones.add(idKey(targetNode.id));

    const op = {
      type: 'delete',
      id: { siteId: this.siteId, clock: this.clock },
      siteId: this.siteId,
      clock: this.clock,
      targetId: { siteId: targetNode.id.siteId, clock: targetNode.id.clock },
      char: targetNode.char,
      pos: clonePos(targetNode.pos),
      index: targetIndex,
      timestamp: Date.now()
    };

    this.seenOps.add(opKey(op));
    this.opLog.push({ ...cloneOp(op), origin: 'local', localClock: this.clock });
    return cloneOp(op);
  }

  /**
   * Applies a remote insert or delete operation idempotently, advancing the Lamport clock.
   * @param {Object} op
   * @returns {boolean} True if newly applied, false if already seen (duplicate).
   */
  applyRemoteOp(op) {
    validateRemoteOp(op);

    const key = opKey(op);
    if (this.seenOps.has(key)) {
      return false;
    }
    this.seenOps.add(key);

    const remoteClock = Number.isFinite(op.clock) ? op.clock : (op.id?.clock ?? 0);
    this.clock = Math.max(this.clock, remoteClock) + 1;

    if (op.type === 'insert') {
      const targetKey = idKey(op.id);
      if (!this.nodeById.has(targetKey)) {
        const node = {
          id: { siteId: op.id.siteId, clock: op.id.clock },
          char: Array.from(op.char)[0],
          pos: clonePos(op.pos),
          deleted: this.tombstones.has(targetKey)
        };
        this._insertNodeSorted(node);
        this.nodeById.set(targetKey, node);
      }
    } else {
      const targetKey = idKey(op.targetId);
      this.tombstones.add(targetKey);
      const existing = this.nodeById.get(targetKey);
      if (existing) {
        existing.deleted = true;
      }
    }

    this.opLog.push({
      ...cloneOp({
        type: op.type,
        id: op.id ?? { siteId: op.siteId ?? '', clock: remoteClock },
        siteId: op.siteId ?? op.id?.siteId ?? '',
        clock: remoteClock,
        char: op.char ?? '',
        pos: Array.isArray(op.pos) ? op.pos : [],
        index: Number.isFinite(op.index) ? op.index : -1,
        timestamp: op.timestamp ?? Date.now(),
        targetId: op.targetId
      }),
      origin: 'remote',
      localClock: this.clock
    });

    return true;
  }

  _insertNodeSorted(node) {
    let low = 0;
    let high = this.nodes.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (comparePositions(this.nodes[mid].pos, node.pos) < 0) {
        low = mid + 1;
      } else {
        high = mid;
      }
    }
    this.nodes.splice(low, 0, node);
  }
}

/* ==========================================================================
   Browser Dashboard Controller (DOM-guarded)
   ========================================================================== */

const INITIAL_CONCIERGE_SEED = 'Aura Suite 01 — Geneva Jet Briefing Ready';

function diffGraphemeEdits(previousText, nextText) {
  const prev = Array.from(previousText);
  const next = Array.from(nextText);

  let prefix = 0;
  while (prefix < prev.length && prefix < next.length && prev[prefix] === next[prefix]) {
    prefix += 1;
  }

  let prevEnd = prev.length;
  let nextEnd = next.length;
  while (prevEnd > prefix && nextEnd > prefix && prev[prevEnd - 1] === next[nextEnd - 1]) {
    prevEnd -= 1;
    nextEnd -= 1;
  }

  return {
    index: prefix,
    deleteCount: prevEnd - prefix,
    inserts: next.slice(prefix, nextEnd)
  };
}

function createEl(tag, className, textContent) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (textContent !== undefined) el.textContent = textContent;
  return el;
}

function formatCharDisplay(ch) {
  if (ch === ' ') return '␠';
  if (ch === '\n') return '↵';
  if (ch === '\t') return '⇥';
  return ch;
}

export function initLuxuryCrdtWorkspace(root = typeof document !== 'undefined' ? document : null) {
  if (!root) return null;

  const editorA = root.getElementById('editorClientA');
  const editorB = root.getElementById('editorClientB');
  if (!editorA || !editorB) return null;

  const clockBadgeA = root.getElementById('clockBadgeA');
  const clockBadgeB = root.getElementById('clockBadgeB');
  const statsA = root.getElementById('statsClientA');
  const statsB = root.getElementById('statsClientB');
  const convergenceBadge = root.getElementById('convergenceBadge');
  const networkModeSelect = root.getElementById('networkModeSelect');
  const syncNetworkBtn = root.getElementById('syncNetworkBtn');
  const shuffleSyncBtn = root.getElementById('shuffleSyncBtn');
  const simulateConflictBtn = root.getElementById('simulateConflictBtn');
  const resetBuffersBtn = root.getElementById('resetBuffersBtn');
  const toggleDrawerBtn = root.getElementById('toggleDrawerBtn');
  const closeDrawerBtn = root.getElementById('closeDrawerBtn');
  const opLogDrawer = root.getElementById('opLogDrawer');
  const drawerBackdrop = root.getElementById('drawerBackdrop');
  const opLogList = root.getElementById('opLogList');
  const drawerCountBadge = root.getElementById('drawerCountBadge');
  const laneAtoBCount = root.getElementById('laneAtoBCount');
  const laneBtoACount = root.getElementById('laneBtoACount');
  const laneAtoBPackets = root.getElementById('laneAtoBPackets');
  const laneBtoAPackets = root.getElementById('laneBtoAPackets');
  const packetChannel = root.getElementById('packetChannel');
  const deliveredCounter = root.getElementById('deliveredCounter');
  const filterButtons = Array.from(root.querySelectorAll('[data-log-filter]'));

  let replicaA = new LuxuryRealmsCrdtBuffer('Client-A');
  let replicaB = new LuxuryRealmsCrdtBuffer('Client-B');
  let queueAtoB = [];
  let queueBtoA = [];
  let packetHistory = [];
  let packetSeq = 0;
  let deliveredCount = 0;
  let activeFilter = 'all';
  let pulseTimer = null;

  function seedInitialState() {
    replicaA = new LuxuryRealmsCrdtBuffer('Client-A');
    replicaB = new LuxuryRealmsCrdtBuffer('Client-B');
    queueAtoB = [];
    queueBtoA = [];
    packetHistory = [];
    packetSeq = 0;
    deliveredCount = 0;

    const chars = Array.from(INITIAL_CONCIERGE_SEED);
    for (let i = 0; i < chars.length; i++) {
      const op = replicaA.localInsert(chars[i], i);
      if (op) {
        replicaB.applyRemoteOp(cloneOp(op));
        deliveredCount += 1;
      }
    }
  }

  function recordPacket(from, to, op, status) {
    packetSeq += 1;
    const entry = {
      seq: packetSeq,
      from,
      to,
      op: cloneOp(op),
      status
    };
    packetHistory.unshift(entry);
    if (packetHistory.length > 250) {
      packetHistory.length = 250;
    }
    return entry;
  }

  function markDelivered(packetEntry) {
    packetEntry.status = 'delivered';
    deliveredCount += 1;
  }

  function triggerTravelPulse() {
    if (!packetChannel) return;
    packetChannel.classList.remove('is-transmitting');
    // Force layout restart for CSS keyframe pulse
    void packetChannel.offsetWidth;
    packetChannel.classList.add('is-transmitting');
    if (pulseTimer) clearTimeout(pulseTimer);
    pulseTimer = setTimeout(() => {
      packetChannel.classList.remove('is-transmitting');
    }, 650);
  }

  function flushQueues({ shuffle = false } = {}) {
    const batchAtoB = queueAtoB.splice(0, queueAtoB.length);
    const batchBtoA = queueBtoA.splice(0, queueBtoA.length);

    if (batchAtoB.length === 0 && batchBtoA.length === 0) {
      renderAll();
      return;
    }

    if (shuffle) {
      for (const batch of [batchAtoB, batchBtoA]) {
        for (let i = batch.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          const temp = batch[i];
          batch[i] = batch[j];
          batch[j] = temp;
        }
      }
    }

    for (const pkt of batchAtoB) {
      replicaB.applyRemoteOp(cloneOp(pkt.op));
      markDelivered(pkt);
    }
    for (const pkt of batchBtoA) {
      replicaA.applyRemoteOp(cloneOp(pkt.op));
      markDelivered(pkt);
    }

    triggerTravelPulse();
    renderAll();
  }

  function enqueueOrDeliver(sourceSide, op) {
    if (!op) return;
    const isAuto = networkModeSelect && networkModeSelect.value === 'auto';
    if (sourceSide === 'A') {
      const entry = recordPacket('Client-A', 'Client-B', op, isAuto ? 'delivered' : 'in-flight');
      if (isAuto) {
        replicaB.applyRemoteOp(cloneOp(op));
        deliveredCount += 1;
        triggerTravelPulse();
      } else {
        queueAtoB.push(entry);
      }
    } else {
      const entry = recordPacket('Client-B', 'Client-A', op, isAuto ? 'delivered' : 'in-flight');
      if (isAuto) {
        replicaA.applyRemoteOp(cloneOp(op));
        deliveredCount += 1;
        triggerTravelPulse();
      } else {
        queueBtoA.push(entry);
      }
    }
  }

  function handleTextareaInput(side, textarea) {
    const replica = side === 'A' ? replicaA : replicaB;
    const prevSelectionStart = textarea.selectionStart;
    const currentText = replica.getText();
    const nextText = textarea.value;
    if (currentText === nextText) return;

    const { index, deleteCount, inserts } = diffGraphemeEdits(currentText, nextText);
    for (let i = 0; i < deleteCount; i++) {
      const delOp = replica.localDelete(index);
      enqueueOrDeliver(side, delOp);
    }
    for (let i = 0; i < inserts.length; i++) {
      const insOp = replica.localInsert(inserts[i], index + i);
      enqueueOrDeliver(side, insOp);
    }

    renderAll();
    if (typeof prevSelectionStart === 'number') {
      const clamped = Math.min(textarea.value.length, prevSelectionStart);
      textarea.setSelectionRange(clamped, clamped);
    }
  }

  function syncTextareaValue(textarea, targetText) {
    if (textarea.value === targetText) return;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const active = root.activeElement === textarea;
    textarea.value = targetText;
    if (active && typeof start === 'number' && typeof end === 'number') {
      const max = targetText.length;
      textarea.setSelectionRange(Math.min(start, max), Math.min(end, max));
    }
  }

  function renderLanePackets(container, queue, directionClass) {
    if (!container) return;
    container.replaceChildren();
    if (queue.length === 0) {
      container.appendChild(createEl('span', 'lane-empty', 'Channel clear'));
      return;
    }

    const preview = queue.slice(-5);
    for (const pkt of preview) {
      const opType = pkt.op.type === 'insert' ? 'INS' : 'DEL';
      const label = `${opType} "${formatCharDisplay(pkt.op.char)}" · L=${pkt.op.clock}`;
      const pill = createEl('span', `packet-pill ${directionClass}`, label);
      pill.title = `${pkt.from} → ${pkt.to} | ${formatPosition(pkt.op.pos)}`;
      container.appendChild(pill);
    }
    if (queue.length > 5) {
      container.appendChild(createEl('span', 'packet-more', `+${queue.length - 5} more`));
    }
  }

  function renderDrawer() {
    if (!opLogList) return;
    opLogList.replaceChildren();

    if (activeFilter === 'nodes') {
      const nodes = replicaA.getAllNodes();
      if (drawerCountBadge) {
        drawerCountBadge.textContent = `${nodes.length} nodes`;
      }
      if (nodes.length === 0) {
        opLogList.appendChild(createEl('div', 'drawer-empty', 'Buffer contains zero CRDT nodes.'));
        return;
      }
      for (const node of nodes) {
        const row = createEl('div', `op-row ${node.deleted ? 'is-tombstone' : ''}`);
        const top = createEl('div', 'op-row-top');
        top.appendChild(createEl('span', `op-type-tag ${node.deleted ? 'tag-del' : 'tag-ins'}`, node.deleted ? 'TOMBSTONE' : 'LIVE'));
        top.appendChild(createEl('span', 'op-char-chip', `"${formatCharDisplay(node.char)}"`));
        top.appendChild(createEl('span', 'lamport-pill compact', `L=${node.id.clock}`));
        top.appendChild(createEl('span', 'op-site-label', node.id.siteId));
        row.appendChild(top);
        row.appendChild(createEl('div', 'op-pos-code', formatPosition(node.pos)));
        opLogList.appendChild(row);
      }
      return;
    }

    const filtered = packetHistory.filter((entry) => {
      if (activeFilter === 'in-flight') return entry.status === 'in-flight';
      if (activeFilter === 'delivered') return entry.status === 'delivered';
      return true;
    });

    if (drawerCountBadge) {
      drawerCountBadge.textContent = `${filtered.length} ops`;
    }

    if (filtered.length === 0) {
      opLogList.appendChild(createEl('div', 'drawer-empty', 'No operations match the selected filter yet.'));
      return;
    }

    for (const entry of filtered) {
      const row = createEl('div', `op-row ${entry.status === 'in-flight' ? 'is-inflight' : 'is-delivered'}`);
      const top = createEl('div', 'op-row-top');
      const isInsert = entry.op.type === 'insert';
      top.appendChild(createEl('span', `op-type-tag ${isInsert ? 'tag-ins' : 'tag-del'}`, isInsert ? 'INSERT' : 'DELETE'));
      top.appendChild(createEl('span', 'op-char-chip', `"${formatCharDisplay(entry.op.char)}"`));
      top.appendChild(createEl('span', 'lamport-pill compact', `L=${entry.op.clock}`));
      top.appendChild(createEl('span', `status-dot-pill ${entry.status === 'in-flight' ? 'pill-pending' : 'pill-ok'}`, entry.status === 'in-flight' ? 'IN-FLIGHT' : 'DELIVERED'));
      row.appendChild(top);

      const meta = createEl('div', 'op-row-meta', `#${entry.seq} • ${entry.from} → ${entry.to} • idx ${entry.op.index}`);
      row.appendChild(meta);
      row.appendChild(createEl('div', 'op-pos-code', formatPosition(entry.op.pos)));
      opLogList.appendChild(row);
    }
  }

  function renderAll() {
    const textA = replicaA.getText();
    const textB = replicaB.getText();
    syncTextareaValue(editorA, textA);
    syncTextareaValue(editorB, textB);

    if (clockBadgeA) clockBadgeA.textContent = `L = ${replicaA.getClock()}`;
    if (clockBadgeB) clockBadgeB.textContent = `L = ${replicaB.getClock()}`;

    if (statsA) {
      const allA = replicaA.getAllNodes();
      const tombA = allA.length - replicaA.getVisibleNodes().length;
      statsA.textContent = `${Array.from(textA).length} chars · ${allA.length} nodes (${tombA} tombstones)`;
    }
    if (statsB) {
      const allB = replicaB.getAllNodes();
      const tombB = allB.length - replicaB.getVisibleNodes().length;
      statsB.textContent = `${Array.from(textB).length} chars · ${allB.length} nodes (${tombB} tombstones)`;
    }

    const pendingTotal = queueAtoB.length + queueBtoA.length;
    const isEqual = textA === textB;
    const isConverged = isEqual && pendingTotal === 0;

    if (convergenceBadge) {
      convergenceBadge.classList.remove('badge-converged', 'badge-diverged');
      if (isConverged) {
        convergenceBadge.classList.add('badge-converged');
        convergenceBadge.textContent = 'CONVERGED — IDENTICAL STATE';
      } else {
        convergenceBadge.classList.add('badge-diverged');
        convergenceBadge.textContent = pendingTotal > 0
          ? `DIVERGED — ${pendingTotal} PACKET${pendingTotal === 1 ? '' : 'S'} IN FLIGHT`
          : 'DIVERGED — REPLICA MISMATCH';
      }
    }

    if (laneAtoBCount) laneAtoBCount.textContent = `${queueAtoB.length} queued`;
    if (laneBtoACount) laneBtoACount.textContent = `${queueBtoA.length} queued`;
    if (deliveredCounter) deliveredCounter.textContent = `${deliveredCount} delivered`;

    renderLanePackets(laneAtoBPackets, queueAtoB, 'pkt-a-to-b');
    renderLanePackets(laneBtoAPackets, queueBtoA, 'pkt-b-to-a');

    if (syncNetworkBtn) {
      syncNetworkBtn.disabled = pendingTotal === 0;
    }
    if (shuffleSyncBtn) {
      shuffleSyncBtn.disabled = pendingTotal === 0;
    }

    renderDrawer();
  }

  function setDrawerOpen(open) {
    if (!opLogDrawer) return;
    opLogDrawer.classList.toggle('is-open', open);
    opLogDrawer.setAttribute('aria-hidden', open ? 'false' : 'true');
    if (drawerBackdrop) {
      drawerBackdrop.classList.toggle('is-open', open);
    }
    if (toggleDrawerBtn) {
      toggleDrawerBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    }
  }

  editorA.addEventListener('input', () => handleTextareaInput('A', editorA));
  editorB.addEventListener('input', () => handleTextareaInput('B', editorB));

  if (syncNetworkBtn) {
    syncNetworkBtn.addEventListener('click', () => flushQueues({ shuffle: false }));
  }

  if (shuffleSyncBtn) {
    shuffleSyncBtn.addEventListener('click', () => flushQueues({ shuffle: true }));
  }

  if (networkModeSelect) {
    networkModeSelect.addEventListener('change', () => {
      if (networkModeSelect.value === 'auto') {
        flushQueues({ shuffle: false });
      }
    });
  }

  if (simulateConflictBtn) {
    simulateConflictBtn.addEventListener('click', () => {
      if (networkModeSelect) {
        networkModeSelect.value = 'partitioned';
      }
      // Conflicting single-token markers at index 0 + concurrent tail edits
      enqueueOrDeliver('A', replicaA.localInsert('★', 0));
      enqueueOrDeliver('B', replicaB.localInsert('◆', 0));
      if (replicaA.getVisibleNodes().length > 5) {
        enqueueOrDeliver('A', replicaA.localDelete(replicaA.getVisibleNodes().length - 1));
      }
      const tailB = Array.from(' [VIP]');
      for (const ch of tailB) {
        enqueueOrDeliver('B', replicaB.localInsert(ch, replicaB.getVisibleNodes().length));
      }
      renderAll();
    });
  }

  if (resetBuffersBtn) {
    resetBuffersBtn.addEventListener('click', () => {
      seedInitialState();
      renderAll();
    });
  }

  if (toggleDrawerBtn) {
    toggleDrawerBtn.addEventListener('click', () => {
      const isOpen = opLogDrawer ? opLogDrawer.classList.contains('is-open') : false;
      setDrawerOpen(!isOpen);
    });
  }

  if (closeDrawerBtn) {
    closeDrawerBtn.addEventListener('click', () => setDrawerOpen(false));
  }

  if (drawerBackdrop) {
    drawerBackdrop.addEventListener('click', () => setDrawerOpen(false));
  }

  for (const btn of filterButtons) {
    btn.addEventListener('click', () => {
      activeFilter = btn.dataset.logFilter || 'all';
      for (const sibling of filterButtons) {
        sibling.classList.toggle('is-active', sibling === btn);
      }
      renderDrawer();
    });
  }

  seedInitialState();
  renderAll();

  return {
    getReplicas: () => ({ replicaA, replicaB }),
    flushQueues,
    setDrawerOpen
  };
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  window.LuxuryRealmsCrdtBuffer = LuxuryRealmsCrdtBuffer;
  document.addEventListener('DOMContentLoaded', () => {
    initLuxuryCrdtWorkspace(document);
  });
}

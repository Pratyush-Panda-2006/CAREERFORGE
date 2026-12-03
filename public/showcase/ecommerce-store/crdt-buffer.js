const FRACTIONAL_BASE = 10000;

/**
 * Compares two fractional index position paths lexicographically.
 * Each segment has `{ p: number, s: string }`.
 * Shorter prefixes sort strictly before longer extensions.
 */
export function comparePositions(posA, posB) {
  const len = Math.max(posA.length, posB.length);
  for (let i = 0; i < len; i += 1) {
    if (i >= posA.length) return -1;
    if (i >= posB.length) return 1;
    if (posA[i].p !== posB[i].p) {
      return posA[i].p - posB[i].p;
    }
    if (posA[i].s !== posB[i].s) {
      return posA[i].s < posB[i].s ? -1 : 1;
    }
  }
  return 0;
}

/**
 * Total order comparator over CRDT character nodes:
 * primary key is fractional position, tie-broken deterministically by Lamport (clock, siteId).
 */
export function compareNodes(a, b) {
  const posOrder = comparePositions(a.pos, b.pos);
  if (posOrder !== 0) return posOrder;
  if (a.id.clock !== b.id.clock) return a.id.clock - b.id.clock;
  if (a.id.siteId !== b.id.siteId) {
    return a.id.siteId < b.id.siteId ? -1 : 1;
  }
  return 0;
}

function clonePosition(pos) {
  return pos.map((seg) => ({ p: seg.p, s: String(seg.s) }));
}

/**
 * Allocates a new fractional position strictly between `leftPos` and `rightPos`.
 * Guarantees arbitrary depth without IEEE-754 floating-point precision exhaustion,
 * and embeds `siteId` so concurrent edits at identical gaps remain strictly ordered.
 */
export function allocatePosition(leftPos, rightPos, siteId) {
  const site = String(siteId);
  const result = [];
  let leftDiverged = !leftPos || leftPos.length === 0;
  let rightDiverged = !rightPos || rightPos.length === 0;

  for (let depth = 0; depth < 512; depth += 1) {
    const leftSeg = !leftDiverged && depth < leftPos.length ? leftPos[depth] : null;
    const rightSeg = !rightDiverged && depth < rightPos.length ? rightPos[depth] : null;

    if (!leftSeg && !rightSeg) {
      result.push({ p: Math.floor(FRACTIONAL_BASE / 2), s: site });
      return result;
    }

    if (!leftSeg && rightSeg) {
      if (rightSeg.p > 1) {
        result.push({ p: Math.floor(rightSeg.p / 2), s: site });
        return result;
      }
      result.push({ p: rightSeg.p - Math.floor(FRACTIONAL_BASE / 2), s: site });
      return result;
    }

    if (leftSeg && !rightSeg) {
      const l = leftSeg.p;
      const r = Math.max(FRACTIONAL_BASE, l + FRACTIONAL_BASE);
      result.push({ p: Math.floor((l + r) / 2), s: site });
      return result;
    }

    const l = leftSeg.p;
    const r = rightSeg.p;

    if (r - l > 1) {
      result.push({ p: Math.floor((l + r) / 2), s: site });
      return result;
    }

    if (r - l === 1) {
      result.push({ p: leftSeg.p, s: leftSeg.s });
      rightDiverged = true;
      if (depth + 1 >= leftPos.length) {
        leftDiverged = true;
      }
      continue;
    }

    if (l === r) {
      result.push({ p: leftSeg.p, s: leftSeg.s });
      if (leftSeg.s < rightSeg.s) {
        rightDiverged = true;
      }
      if (depth + 1 >= leftPos.length) {
        leftDiverged = true;
      }
      if (!rightDiverged && depth + 1 >= rightPos.length) {
        rightDiverged = true;
      }
      continue;
    }

    // Defensive fallback if caller passed inverted bounds
    result.push({ p: Math.floor(FRACTIONAL_BASE / 2), s: site });
    return result;
  }

  result.push({ p: Math.floor(FRACTIONAL_BASE / 2), s: site });
  return result;
}

export function formatPosition(pos) {
  if (!Array.isArray(pos) || pos.length === 0) return '0.0000';
  return `0.${pos
    .map((seg) => {
      const num = seg.p < 0 ? `-${String(Math.abs(seg.p)).padStart(4, '0')}` : String(seg.p).padStart(4, '0');
      return `${num}[${seg.s}]`;
    })
    .join('.')}`;
}

function nodeKey(id) {
  return `${id.clock}:${id.siteId}`;
}

function opKey(op) {
  if (op.type === 'insert') {
    return `ins:${op.id.clock}:${op.id.siteId}`;
  }
  return `del:${op.clock}:${op.siteId}:${op.targetId.clock}:${op.targetId.siteId}`;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Sequence CRDT character buffer for E-Commerce Store using fractional indexing
 * and Lamport timestamps. Ensures deterministic convergence across replicas
 * regardless of operation delivery order.
 */
export class EcommerceStoreCrdtBuffer {
  constructor(siteId = 'Client-A') {
    this.siteId = String(siteId);
    this.clock = 0;
    this.nodes = [];
    this.nodeMap = new Map();
    this.tombstones = new Set();
    this.appliedOps = new Set();
    this.opLog = [];
  }

  getVisibleNodes() {
    return this.nodes.filter((node) => !node.deleted);
  }

  getText() {
    return this.getVisibleNodes()
      .map((node) => node.char)
      .join('');
  }

  getClock() {
    return this.clock;
  }

  #findInsertSlot(node) {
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

  #insertNode(node) {
    const key = nodeKey(node.id);
    if (this.nodeMap.has(key)) return false;

    const slot = this.#findInsertSlot(node);
    this.nodes.splice(slot, 0, node);
    this.nodeMap.set(key, node);
    return true;
  }

  localInsert(char, index) {
    const raw = char == null ? '' : String(char);
    if (raw.length === 0) return null;
    const singleChar = raw.slice(0, 1);

    const visible = this.getVisibleNodes();
    const numericIndex = Number(index);
    const clampedIndex = Number.isFinite(numericIndex)
      ? Math.max(0, Math.min(visible.length, Math.trunc(numericIndex)))
      : 0;

    const leftPos = clampedIndex > 0 ? visible[clampedIndex - 1].pos : null;
    const rightPos = clampedIndex < visible.length ? visible[clampedIndex].pos : null;

    this.clock += 1;
    const id = { clock: this.clock, siteId: this.siteId };
    const pos = allocatePosition(leftPos, rightPos, this.siteId);

    const node = {
      id,
      pos,
      char: singleChar,
      deleted: false,
    };

    this.#insertNode(node);

    const op = {
      type: 'insert',
      id: { clock: id.clock, siteId: id.siteId },
      pos: clonePosition(pos),
      char: singleChar,
    };
    this.appliedOps.add(opKey(op));
    this.opLog.push({ ...op, remote: false, localClockAtApply: this.clock });

    return {
      type: 'insert',
      id: { clock: id.clock, siteId: id.siteId },
      pos: clonePosition(pos),
      char: singleChar,
    };
  }

  localDelete(index) {
    const numericIndex = Number(index);
    if (!Number.isFinite(numericIndex)) return null;

    const visible = this.getVisibleNodes();
    const targetIdx = Math.trunc(numericIndex);
    if (targetIdx < 0 || targetIdx >= visible.length) return null;

    const target = visible[targetIdx];
    this.clock += 1;
    target.deleted = true;
    this.tombstones.add(nodeKey(target.id));

    const op = {
      type: 'delete',
      targetId: { clock: target.id.clock, siteId: target.id.siteId },
      pos: clonePosition(target.pos),
      char: target.char,
      clock: this.clock,
      siteId: this.siteId,
    };
    this.appliedOps.add(opKey(op));
    this.opLog.push({ ...op, remote: false, localClockAtApply: this.clock });

    return {
      type: 'delete',
      targetId: { clock: target.id.clock, siteId: target.id.siteId },
      pos: clonePosition(target.pos),
      char: target.char,
      clock: this.clock,
      siteId: this.siteId,
    };
  }

  applyRemoteOp(op) {
    if (!op || typeof op !== 'object') return false;

    if (op.type === 'insert') {
      if (!op.id || !Number.isFinite(op.id.clock) || !op.id.siteId || !Array.isArray(op.pos)) {
        return false;
      }
      const key = opKey(op);
      if (this.appliedOps.has(key)) return false;

      this.clock = Math.max(this.clock, op.id.clock) + 1;
      this.appliedOps.add(key);

      const nKey = nodeKey(op.id);
      const alreadyDeleted = this.tombstones.has(nKey);
      const node = {
        id: { clock: op.id.clock, siteId: String(op.id.siteId) },
        pos: clonePosition(op.pos),
        char: String(op.char ?? '').slice(0, 1),
        deleted: alreadyDeleted,
      };
      this.#insertNode(node);

      this.opLog.push({
        type: 'insert',
        id: { clock: node.id.clock, siteId: node.id.siteId },
        pos: clonePosition(node.pos),
        char: node.char,
        remote: true,
        localClockAtApply: this.clock,
      });
      return true;
    }

    if (op.type === 'delete') {
      if (
        !op.targetId ||
        !Number.isFinite(op.targetId.clock) ||
        !op.targetId.siteId ||
        !Number.isFinite(op.clock)
      ) {
        return false;
      }
      const key = opKey(op);
      if (this.appliedOps.has(key)) return false;

      this.clock = Math.max(this.clock, op.clock) + 1;
      this.appliedOps.add(key);

      const tKey = nodeKey(op.targetId);
      this.tombstones.add(tKey);
      const existing = this.nodeMap.get(tKey);
      if (existing) {
        existing.deleted = true;
      }

      this.opLog.push({
        type: 'delete',
        targetId: { clock: op.targetId.clock, siteId: String(op.targetId.siteId) },
        pos: Array.isArray(op.pos) ? clonePosition(op.pos) : existing ? clonePosition(existing.pos) : [],
        char: op.char ?? existing?.char ?? '',
        clock: op.clock,
        siteId: String(op.siteId ?? ''),
        remote: true,
        localClockAtApply: this.clock,
      });
      return true;
    }

    return false;
  }
}

function computeMinimalDiff(prevText, nextText) {
  let prefix = 0;
  while (
    prefix < prevText.length &&
    prefix < nextText.length &&
    prevText[prefix] === nextText[prefix]
  ) {
    prefix += 1;
  }

  let suffix = 0;
  while (
    suffix < prevText.length - prefix &&
    suffix < nextText.length - prefix &&
    prevText[prevText.length - 1 - suffix] === nextText[nextText.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const deleteCount = prevText.length - prefix - suffix;
  const insertedText = nextText.slice(prefix, nextText.length - suffix);
  return { prefix, deleteCount, insertedText };
}

function shuffleInPlace(items) {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', () => {
    const editorA = document.getElementById('editor-a');
    const editorB = document.getElementById('editor-b');
    const clockAEl = document.getElementById('clock-a');
    const clockBEl = document.getElementById('clock-b');
    const pendingAEl = document.getElementById('pending-a');
    const pendingBEl = document.getElementById('pending-b');
    const badgeEl = document.getElementById('convergence-badge');
    const syncBtn = document.getElementById('sync-btn');
    const shuffleSyncBtn = document.getElementById('shuffle-sync-btn');
    const conflictBtn = document.getElementById('simulate-conflict-btn');
    const resetBtn = document.getElementById('reset-btn');
    const packetAtoB = document.getElementById('packet-a-to-b');
    const packetBtoA = document.getElementById('packet-b-to-a');
    const packetStatusEl = document.getElementById('packet-status');
    const opLogEl = document.getElementById('op-log-list');
    const opCountEl = document.getElementById('op-log-count');
    const charCountEl = document.getElementById('char-count-metric');
    const tombstoneCountEl = document.getElementById('tombstone-count-metric');
    const mergedPreviewEl = document.getElementById('converged-preview');

    if (!editorA || !editorB) return;

    let crdtA;
    let crdtB;
    let outboxA = [];
    let outboxB = [];
    let packetTimer = null;

    function initBuffers() {
      crdtA = new EcommerceStoreCrdtBuffer('A');
      crdtB = new EcommerceStoreCrdtBuffer('B');
      outboxA = [];
      outboxB = [];

      const seed = 'SKU-NX90 | Nexus Mechanical Keyboard — $189.00 [IN STOCK]';
      for (let i = 0; i < seed.length; i += 1) {
        const op = crdtA.localInsert(seed[i], i);
        crdtB.applyRemoteOp(op);
      }
      // Align initial Lamport clocks cleanly after seed broadcast
      crdtB.clock = crdtA.clock;
    }

    function applyTextDiff(buffer, outbox, nextText) {
      const prevText = buffer.getText();
      if (nextText === prevText) return;

      const { prefix, deleteCount, insertedText } = computeMinimalDiff(prevText, nextText);
      for (let i = 0; i < deleteCount; i += 1) {
        const op = buffer.localDelete(prefix);
        if (op) outbox.push(op);
      }
      for (let i = 0; i < insertedText.length; i += 1) {
        const op = buffer.localInsert(insertedText[i], prefix + i);
        if (op) outbox.push(op);
      }
    }

    function syncTextareaValue(textarea, value) {
      if (textarea.value === value) return;
      const wasFocused = document.activeElement === textarea;
      const selStart = textarea.selectionStart ?? value.length;
      const selEnd = textarea.selectionEnd ?? value.length;
      textarea.value = value;
      if (wasFocused) {
        const clampedStart = Math.min(selStart, value.length);
        const clampedEnd = Math.min(selEnd, value.length);
        textarea.setSelectionRange(clampedStart, clampedEnd);
      }
    }

    function triggerPacketAnimation(message) {
      if (packetTimer) {
        clearTimeout(packetTimer);
      }
      for (const el of [packetAtoB, packetBtoA]) {
        if (!el) continue;
        el.classList.remove('is-traveling');
        // Force reflow so rapid repeated sync clicks restart the CSS animation cleanly
        void el.offsetWidth;
        el.classList.add('is-traveling');
      }
      if (packetStatusEl) {
        packetStatusEl.textContent = message;
        packetStatusEl.classList.remove('is-diverged');
      }
      packetTimer = setTimeout(() => {
        if (packetStatusEl && outboxA.length + outboxB.length === 0) {
          packetStatusEl.textContent = 'IDLE · REPLICAS IN SYNC';
        }
      }, 700);
    }

    function render() {
      const textA = crdtA.getText();
      const textB = crdtB.getText();

      syncTextareaValue(editorA, textA);
      syncTextareaValue(editorB, textB);

      if (clockAEl) clockAEl.textContent = `Lamport: ${crdtA.clock}`;
      if (clockBEl) clockBEl.textContent = `Lamport: ${crdtB.clock}`;
      if (pendingAEl) {
        pendingAEl.textContent = `${outboxA.length} queued`;
        pendingAEl.classList.toggle('has-pending', outboxA.length > 0);
      }
      if (pendingBEl) {
        pendingBEl.textContent = `${outboxB.length} queued`;
        pendingBEl.classList.toggle('has-pending', outboxB.length > 0);
      }

      const pendingTotal = outboxA.length + outboxB.length;
      const isConverged = textA === textB && pendingTotal === 0;

      if (badgeEl) {
        badgeEl.textContent = isConverged
          ? 'CONVERGED · IDENTICAL STATE'
          : `DIVERGED · ${pendingTotal} PENDING OP${pendingTotal === 1 ? '' : 'S'}`;
        badgeEl.classList.toggle('is-converged', isConverged);
        badgeEl.classList.toggle('is-diverged', !isConverged);
      }

      if (packetStatusEl && pendingTotal > 0) {
        packetStatusEl.textContent = `${pendingTotal} OP${pendingTotal === 1 ? '' : 'S'} QUEUED IN FLIGHT`;
        packetStatusEl.classList.add('is-diverged');
      }

      if (syncBtn) syncBtn.disabled = pendingTotal === 0;
      if (shuffleSyncBtn) shuffleSyncBtn.disabled = pendingTotal === 0;

      if (charCountEl) {
        charCountEl.textContent = `${crdtA.getVisibleNodes().length} / ${crdtB.getVisibleNodes().length}`;
      }
      if (tombstoneCountEl) {
        tombstoneCountEl.textContent = `${crdtA.tombstones.size} / ${crdtB.tombstones.size}`;
      }
      if (mergedPreviewEl) {
        mergedPreviewEl.textContent = isConverged ? textA || '(empty buffer)' : 'Awaiting network sync...';
      }

      if (opLogEl) {
        const combined = [
          ...crdtA.opLog.map((op) => ({ ...op, replica: 'A' })),
          ...crdtB.opLog.map((op) => ({ ...op, replica: 'B' })),
        ]
          .slice(-24)
          .reverse();

        if (opCountEl) opCountEl.textContent = `${crdtA.opLog.length + crdtB.opLog.length} events`;

        opLogEl.innerHTML = combined
          .map((op) => {
            const direction = op.remote ? 'REMOTE' : 'LOCAL';
            const opType = op.type === 'insert' ? 'INS' : 'DEL';
            const opClass = op.type === 'insert' ? 'op-badge--ins' : 'op-badge--del';
            const dirClass = op.remote ? 'dir-badge--remote' : 'dir-badge--local';
            const charDisplay = op.char === ' ' ? '␣' : op.char || '∅';
            const idStr =
              op.type === 'insert'
                ? `(${op.id.clock}, ${op.id.siteId})`
                : `(${op.clock}, ${op.siteId}) → (${op.targetId.clock}, ${op.targetId.siteId})`;
            const posStr = formatPosition(op.pos);

            return `
              <li class="op-log-item">
                <span class="op-replica">Client ${escapeHtml(op.replica)}</span>
                <span class="op-badge ${opClass}">${opType}</span>
                <span class="dir-badge ${dirClass}">${direction}</span>
                <code class="op-char">'${escapeHtml(charDisplay)}'</code>
                <code class="op-pos">pos=${escapeHtml(posStr)}</code>
                <code class="op-lamport">L=${escapeHtml(idStr)}</code>
              </li>
            `;
          })
          .join('');
      }
    }

    function syncReplicas({ outOfOrder = false } = {}) {
      const toB = [...outboxA];
      const toA = [...outboxB];
      outboxA = [];
      outboxB = [];

      if (outOfOrder) {
        shuffleInPlace(toB);
        shuffleInPlace(toA);
      }

      for (const op of toB) {
        crdtB.applyRemoteOp(op);
      }
      for (const op of toA) {
        crdtA.applyRemoteOp(op);
      }

      triggerPacketAnimation(
        outOfOrder ? 'OUT-OF-ORDER PACKETS DELIVERED' : 'IN-ORDER PACKETS SYNCED'
      );
      render();
    }

    editorA.addEventListener('input', () => {
      applyTextDiff(crdtA, outboxA, editorA.value);
      render();
    });

    editorB.addEventListener('input', () => {
      applyTextDiff(crdtB, outboxB, editorB.value);
      render();
    });

    syncBtn?.addEventListener('click', () => {
      syncReplicas({ outOfOrder: false });
    });

    shuffleSyncBtn?.addEventListener('click', () => {
      syncReplicas({ outOfOrder: true });
    });

    conflictBtn?.addEventListener('click', () => {
      const targetIndex = Math.min(11, crdtA.getVisibleNodes().length, crdtB.getVisibleNodes().length);
      const tagA = '[FLASH-20%]';
      const tagB = '[VIP-EARLY]';

      for (let i = 0; i < tagA.length; i += 1) {
        const op = crdtA.localInsert(tagA[i], targetIndex + i);
        if (op) outboxA.push(op);
      }
      for (let i = 0; i < tagB.length; i += 1) {
        const op = crdtB.localInsert(tagB[i], targetIndex + i);
        if (op) outboxB.push(op);
      }
      render();
    });

    resetBtn?.addEventListener('click', () => {
      initBuffers();
      if (packetStatusEl) {
        packetStatusEl.textContent = 'IDLE · REPLICAS IN SYNC';
        packetStatusEl.classList.remove('is-diverged');
      }
      render();
    });

    initBuffers();
    render();
  });
}

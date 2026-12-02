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
 * Compares two fractional index position paths lexicographically.
 * Returns negative if posA < posB, positive if posA > posB, or 0 if equal.
 */
export function comparePositions(posA, posB) {
  const len = Math.min(posA.length, posB.length);
  for (let i = 0; i < len; i++) {
    const cmp = compareSegments(posA[i], posB[i]);
    if (cmp !== 0) return cmp;
  }
  return posA.length - posB.length;
}

function allocatePosition(leftPos, rightPos, siteId, clock) {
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

    prefix.push({ ...leftSeg });
    if (rightSeg && compareSegments(leftSeg, rightSeg) < 0) {
      divergeBelowRight = true;
    }
  }

  throw new Error('Fractional index allocation depth exceeded');
}

function idKey(id) {
  return `${id.clock}:${id.siteId}`;
}

function opKey(op) {
  const target = op.type === 'insert' ? op.id : op.targetId;
  const clock = op.clock ?? target.clock;
  const siteId = op.siteId ?? target.siteId;
  return `${op.type}:${clock}:${siteId}:${idKey(target)}`;
}

function clonePos(pos) {
  return pos.map((seg) => ({ digit: seg.digit, siteId: seg.siteId, clock: seg.clock }));
}

export function formatPosition(pos) {
  if (!Array.isArray(pos)) return '[]';
  return `[${pos.map((seg) => `${seg.digit}${seg.siteId ? `@${seg.siteId}#${seg.clock}` : ''}`).join('.')}]`;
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
 * Isolated sequence CRDT character buffer for Quantum Forge using
 * arbitrary-precision fractional indexing and Lamport logical timestamps.
 */
export class QuantumForgeCrdtBuffer {
  constructor(siteId = 'Client-A') {
    const normalized = String(siteId ?? '').trim();
    this.siteId = normalized.length > 0 ? normalized : 'Client-A';
    this.clock = 0;
    this.nodes = [];
    this.tombstones = new Set();
    this.seenOps = new Set();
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

  localInsert(char, index) {
    if (char === undefined || char === null) return null;
    const rawChar = String(char);
    if (rawChar.length === 0) return null;

    const visible = this.getVisibleNodes();
    const numericIndex = Number(index);
    const clampedIndex = Number.isFinite(numericIndex)
      ? Math.max(0, Math.min(visible.length, Math.trunc(numericIndex)))
      : visible.length;

    const leftPos = clampedIndex > 0 ? visible[clampedIndex - 1].pos : MIN_POS;
    const rightPos = clampedIndex < visible.length ? visible[clampedIndex].pos : MAX_POS;

    this.clock += 1;
    const id = { clock: this.clock, siteId: this.siteId };
    const pos = allocatePosition(leftPos, rightPos, this.siteId, this.clock);

    const op = {
      type: 'insert',
      id,
      pos,
      char: rawChar.slice(0, 1),
      clock: this.clock,
      siteId: this.siteId,
    };

    this.seenOps.add(opKey(op));
    this.applyInsert(op);
    this.opLog.push({ ...op, remote: false });
    return op;
  }

  localDelete(index) {
    const visible = this.getVisibleNodes();
    const idx = Number(index);
    if (!Number.isInteger(idx) || idx < 0 || idx >= visible.length) return null;

    const target = visible[idx];
    this.clock += 1;

    const op = {
      type: 'delete',
      targetId: { ...target.id },
      clock: this.clock,
      siteId: this.siteId,
    };

    this.seenOps.add(opKey(op));
    this.applyDelete(op);
    this.opLog.push({ ...op, remote: false });
    return op;
  }

  applyInsert(op) {
    if (!op?.id || !Array.isArray(op.pos)) return;
    const key = idKey(op.id);
    if (this.nodes.some((node) => idKey(node.id) === key)) return;

    const pos = clonePos(op.pos);
    const node = {
      id: { clock: op.id.clock, siteId: op.id.siteId },
      pos,
      char: String(op.char ?? '').slice(0, 1),
      deleted: this.tombstones.has(key),
    };

    let low = 0;
    let high = this.nodes.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (comparePositions(this.nodes[mid].pos, pos) < 0) {
        low = mid + 1;
      } else {
        high = mid;
      }
    }

    this.nodes.splice(low, 0, node);
  }

  applyDelete(op) {
    if (!op?.targetId) return;
    const targetKey = idKey(op.targetId);
    this.tombstones.add(targetKey);
    const target = this.nodes.find((node) => idKey(node.id) === targetKey);
    if (target) {
      target.deleted = true;
    }
  }

  applyRemoteOp(op) {
    if (!op || (op.type !== 'insert' && op.type !== 'delete')) return false;

    const opClock = Number(op.type === 'insert' ? (op.clock ?? op.id?.clock) : op.clock) || 0;
    this.clock = Math.max(this.clock, opClock) + 1;

    const key = opKey(op);
    if (this.seenOps.has(key)) return false;
    this.seenOps.add(key);

    if (op.type === 'insert') {
      this.applyInsert(op);
    } else {
      this.applyDelete(op);
    }

    this.opLog.push({ ...op, remote: true });
    return true;
  }
}

function applyTextDiff(buffer, outbox, nextText) {
  const prevText = buffer.getText();
  if (nextText === prevText) return;

  let prefix = 0;
  const minLen = Math.min(prevText.length, nextText.length);
  while (prefix < minLen && prevText[prefix] === nextText[prefix]) {
    prefix += 1;
  }

  let prevEnd = prevText.length;
  let nextEnd = nextText.length;
  while (prevEnd > prefix && nextEnd > prefix && prevText[prevEnd - 1] === nextText[nextEnd - 1]) {
    prevEnd -= 1;
    nextEnd -= 1;
  }

  const deleteCount = prevEnd - prefix;
  for (let i = 0; i < deleteCount; i++) {
    const op = buffer.localDelete(prefix);
    if (op) outbox.push(op);
  }

  const inserted = nextText.slice(prefix, nextEnd);
  for (let i = 0; i < inserted.length; i++) {
    const op = buffer.localInsert(inserted[i], prefix + i);
    if (op) outbox.push(op);
  }
}

function setTextareaPreservingCursor(textarea, value) {
  if (textarea.value === value) return;
  const isFocused = document.activeElement === textarea;
  const start = textarea.selectionStart;
  const end = textarea.selectionEnd;
  textarea.value = value;
  if (isFocused && typeof start === 'number' && typeof end === 'number') {
    const clampedStart = Math.min(start, value.length);
    const clampedEnd = Math.min(end, value.length);
    textarea.setSelectionRange(clampedStart, clampedEnd);
  }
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
    const conflictBtn = document.getElementById('simulate-conflict-btn');
    const resetBtn = document.getElementById('reset-btn');
    const packetEl = document.getElementById('packet-indicator');
    const packetCountEl = document.getElementById('packet-count');
    const opLogEl = document.getElementById('op-log-list');
    const opCountEl = document.getElementById('op-log-count');

    if (!editorA || !editorB) return;

    let crdtA = new QuantumForgeCrdtBuffer('Client-A');
    let crdtB = new QuantumForgeCrdtBuffer('Client-B');
    let outboxA = [];
    let outboxB = [];
    let travelTimer = null;

    function seedInitialState() {
      crdtA = new QuantumForgeCrdtBuffer('Client-A');
      crdtB = new QuantumForgeCrdtBuffer('Client-B');
      outboxA = [];
      outboxB = [];

      const seed = 'QUBIT[0]=H';
      for (let i = 0; i < seed.length; i++) {
        const op = crdtA.localInsert(seed[i], i);
        if (op) crdtB.applyRemoteOp(structuredClone(op));
      }
    }

    function renderOpLog() {
      if (!opLogEl) return;

      const combined = [
        ...crdtA.opLog.map((op) => ({ replica: 'A', op })),
        ...crdtB.opLog.map((op) => ({ replica: 'B', op })),
      ];

      if (opCountEl) {
        opCountEl.textContent = `${combined.length} entries`;
      }

      const recent = combined.slice(-16).reverse();
      if (recent.length === 0) {
        opLogEl.innerHTML = '<li class="op-empty">No operations recorded yet.</li>';
        return;
      }

      opLogEl.innerHTML = recent
        .map(({ replica, op }) => {
          const isInsert = op.type === 'insert';
          const originTag = op.remote ? 'REMOTE' : 'LOCAL';
          const badgeClass = isInsert ? 'op-tag-ins' : 'op-tag-del';
          const detail = isInsert
            ? `INS '${op.char}' @ (${op.id.clock}, ${op.id.siteId}) pos ${formatPosition(op.pos)}`
            : `DEL target (${op.targetId.clock}, ${op.targetId.siteId}) @ L:${op.clock}`;
          return (
            `<li class="op-log-item">` +
            `<span class="op-replica">Replica ${escapeHtml(replica)}</span>` +
            `<span class="op-origin">${escapeHtml(originTag)}</span>` +
            `<code class="${badgeClass}">${escapeHtml(detail)}</code>` +
            `</li>`
          );
        })
        .join('');
    }

    function render() {
      const textA = crdtA.getText();
      const textB = crdtB.getText();
      setTextareaPreservingCursor(editorA, textA);
      setTextareaPreservingCursor(editorB, textB);

      if (clockAEl) clockAEl.textContent = `Lamport: ${crdtA.clock}`;
      if (clockBEl) clockBEl.textContent = `Lamport: ${crdtB.clock}`;
      if (pendingAEl) pendingAEl.textContent = `${outboxA.length} queued`;
      if (pendingBEl) pendingBEl.textContent = `${outboxB.length} queued`;

      const totalPending = outboxA.length + outboxB.length;
      if (packetCountEl) {
        packetCountEl.textContent = totalPending > 0 ? `${totalPending} queued` : 'Idle';
      }

      if (packetEl) {
        packetEl.classList.toggle('has-pending', totalPending > 0);
      }

      const converged = textA === textB && totalPending === 0;
      if (badgeEl) {
        badgeEl.textContent = converged
          ? 'Converged'
          : `Diverged · ${totalPending} Pending`;
        badgeEl.classList.toggle('is-converged', converged);
        badgeEl.classList.toggle('is-diverged', !converged);
      }

      renderOpLog();
    }

    function triggerPacketTravel() {
      if (!packetEl) return;
      packetEl.classList.remove('is-traveling');
      void packetEl.offsetWidth;
      packetEl.classList.add('is-traveling');
      if (travelTimer) clearTimeout(travelTimer);
      travelTimer = setTimeout(() => {
        packetEl.classList.remove('is-traveling');
      }, 650);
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
      if (outboxA.length === 0 && outboxB.length === 0) {
        render();
        return;
      }

      triggerPacketTravel();

      // Deliver A->B in shuffled/out-of-order sequence when multiple ops exist
      // to demonstrate order-independent CRDT convergence.
      const batchA = outboxA.splice(0, outboxA.length).reverse();
      const batchB = outboxB.splice(0, outboxB.length);

      for (const op of batchA) {
        crdtB.applyRemoteOp(structuredClone(op));
      }
      for (const op of batchB) {
        crdtA.applyRemoteOp(structuredClone(op));
      }

      render();
    });

    conflictBtn?.addEventListener('click', () => {
      const opA = crdtA.localInsert('+', 0);
      const opB = crdtB.localInsert('*', 0);
      if (opA) outboxA.push(opA);
      if (opB) outboxB.push(opB);
      render();
    });

    resetBtn?.addEventListener('click', () => {
      seedInitialState();
      render();
    });

    seedInitialState();
    render();
  });
}

const FRACTIONAL_BASE = 32768;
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
 * Total deterministic ordering over two fractional index paths.
 */
export function comparePositions(posA, posB) {
  const len = Math.min(posA.length, posB.length);
  for (let i = 0; i < len; i += 1) {
    const cmp = compareSegments(posA[i], posB[i]);
    if (cmp !== 0) return cmp;
  }
  return posA.length - posB.length;
}

/**
 * Allocates a fractional position strictly between leftPos and rightPos,
 * embedding siteId and Lamport clock for deterministic tie-breaking.
 */
function allocatePosition(leftPos, rightPos, siteId, clock) {
  const prefix = [];
  let divergeBelowRight = false;

  for (let i = 0; i < MAX_ALLOCATION_DEPTH; i += 1) {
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
      continue;
    }

    prefix.push({ digit: 0, siteId: '', clock: 0 });
  }

  throw new Error('Fractional index allocation depth exceeded');
}

function idKey(id) {
  return `${id.clock}:${id.siteId}`;
}

function opKey(op) {
  const id = op.type === 'insert' ? op.id : op.targetId;
  return `${op.type}:${op.clock ?? id.clock}:${op.siteId ?? id.siteId}:${idKey(id)}`;
}

function clonePos(pos) {
  return pos.map((seg) => ({
    digit: Number(seg.digit),
    siteId: String(seg.siteId ?? ''),
    clock: Number(seg.clock ?? 0),
  }));
}

function isValidId(id) {
  return Boolean(
    id &&
      typeof id === 'object' &&
      Number.isFinite(Number(id.clock)) &&
      typeof id.siteId === 'string' &&
      id.siteId.length > 0,
  );
}

function isValidPos(pos) {
  return (
    Array.isArray(pos) &&
    pos.length > 0 &&
    pos.every(
      (seg) =>
        seg &&
        typeof seg === 'object' &&
        Number.isFinite(Number(seg.digit)) &&
        typeof seg.siteId === 'string' &&
        Number.isFinite(Number(seg.clock ?? 0)),
    )
  );
}

function formatPos(pos) {
  return `[${pos.map((s) => `${s.digit}${s.siteId ? `@${s.siteId}#${s.clock}` : ''}`).join('.')}]`;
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
 * Sequence CRDT character buffer using fractional indexing and Lamport
 * logical timestamps so concurrent replicas converge deterministically.
 */
export class PetAdoptionHavenCrdtBuffer {
  constructor(siteId = 'Client-A') {
    const normalized = String(siteId ?? '').trim();
    this.siteId = normalized.length > 0 ? normalized : 'Client-A';
    this.clock = 0;
    this.nodes = [];
    this.nodeById = new Map();
    this.tombstones = new Set();
    this.seenOps = new Set();
    this.opLog = [];
  }

  getVisibleNodes() {
    return this.nodes.filter((node) => !node.deleted);
  }

  getText() {
    let out = '';
    for (let i = 0; i < this.nodes.length; i += 1) {
      if (!this.nodes[i].deleted) {
        out += this.nodes[i].char;
      }
    }
    return out;
  }

  getClock() {
    return this.clock;
  }

  getOpLog() {
    return this.opLog.slice();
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
    const key = idKey(op.id);
    if (this.nodeById.has(key)) return;

    const pos = clonePos(op.pos);
    const node = {
      id: { clock: Number(op.id.clock), siteId: String(op.id.siteId) },
      pos,
      char: String(op.char).slice(0, 1),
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
    this.nodeById.set(key, node);
  }

  applyDelete(op) {
    const targetKey = idKey(op.targetId);
    this.tombstones.add(targetKey);
    const target = this.nodeById.get(targetKey);
    if (target) {
      target.deleted = true;
    }
  }

  applyRemoteOp(op) {
    if (!op || (op.type !== 'insert' && op.type !== 'delete')) return false;
    if (op.type === 'insert') {
      if (!isValidId(op.id) || !isValidPos(op.pos) || op.char === undefined || op.char === null) {
        return false;
      }
      if (String(op.char).length === 0) return false;
    }
    if (op.type === 'delete' && !isValidId(op.targetId)) return false;

    const key = opKey(op);
    if (this.seenOps.has(key)) return false;
    this.seenOps.add(key);

    const opClock = Number(op.type === 'insert' ? (op.clock ?? op.id.clock) : op.clock) || 0;
    this.clock = Math.max(this.clock, opClock) + 1;

    if (op.type === 'insert') {
      this.applyInsert(op);
    } else {
      this.applyDelete(op);
    }

    this.opLog.push({ ...op, remote: true });
    return true;
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', () => {
    const editorA = document.getElementById('editor-a');
    const editorB = document.getElementById('editor-b');
    const clockAEl = document.getElementById('clock-a');
    const clockBEl = document.getElementById('clock-b');
    const badgeEl = document.getElementById('convergence-badge');
    const syncBtn = document.getElementById('sync-btn');
    const conflictBtn = document.getElementById('simulate-conflict-btn');
    const packetEl = document.getElementById('packet-indicator');
    const packetReverseEl = document.getElementById('packet-indicator-reverse');
    const opLogEl = document.getElementById('op-log-list');
    const opCountEl = document.getElementById('op-count');

    if (!editorA || !editorB) return;

    const crdtA = new PetAdoptionHavenCrdtBuffer('Client-A');
    const crdtB = new PetAdoptionHavenCrdtBuffer('Client-B');
    const outboxA = [];
    const outboxB = [];

    const seed = 'Foster Log #204: Luna (Golden Mix) cleared for adoption.';
    for (let i = 0; i < seed.length; i += 1) {
      const op = crdtA.localInsert(seed[i], i);
      if (op) crdtB.applyRemoteOp(op);
    }

    function applyTextDiff(buffer, outbox, nextText) {
      const prevText = buffer.getText();
      if (nextText === prevText) return;

      let prefix = 0;
      while (
        prefix < prevText.length &&
        prefix < nextText.length &&
        prevText[prefix] === nextText[prefix]
      ) {
        prefix += 1;
      }

      let prevEnd = prevText.length;
      let nextEnd = nextText.length;
      while (
        prevEnd > prefix &&
        nextEnd > prefix &&
        prevText[prevEnd - 1] === nextText[nextEnd - 1]
      ) {
        prevEnd -= 1;
        nextEnd -= 1;
      }

      const deleteCount = prevEnd - prefix;
      for (let i = 0; i < deleteCount; i += 1) {
        const op = buffer.localDelete(prefix);
        if (op) outbox.push(op);
      }

      const inserted = nextText.slice(prefix, nextEnd);
      for (let i = 0; i < inserted.length; i += 1) {
        const op = buffer.localInsert(inserted[i], prefix + i);
        if (op) outbox.push(op);
      }
    }

    function triggerPacket(el) {
      if (!el) return;
      el.classList.remove('is-traveling');
      void el.offsetWidth;
      el.classList.add('is-traveling');
      setTimeout(() => el.classList.remove('is-traveling'), 560);
    }

    function render() {
      const textA = crdtA.getText();
      const textB = crdtB.getText();
      if (editorA.value !== textA) editorA.value = textA;
      if (editorB.value !== textB) editorB.value = textB;

      if (clockAEl) clockAEl.textContent = `Lamport: ${crdtA.clock}`;
      if (clockBEl) clockBEl.textContent = `Lamport: ${crdtB.clock}`;

      const pendingCount = outboxA.length + outboxB.length;
      const converged = textA === textB && pendingCount === 0;

      if (badgeEl) {
        badgeEl.textContent = converged
          ? 'Converged'
          : `Pending Sync (${pendingCount} ${pendingCount === 1 ? 'op' : 'ops'})`;
        badgeEl.classList.toggle('is-converged', converged);
        badgeEl.classList.toggle('is-diverged', !converged);
      }

      if (opCountEl) {
        opCountEl.textContent = `${crdtA.opLog.length + crdtB.opLog.length} events`;
      }

      if (opLogEl) {
        const entries = [
          ...crdtA.opLog.map((op) => ({ replica: 'A', ...op })),
          ...crdtB.opLog.map((op) => ({ replica: 'B', ...op })),
        ]
          .slice(-16)
          .reverse();

        opLogEl.innerHTML = entries
          .map((op) => {
            const origin = op.remote ? 'REMOTE' : 'LOCAL';
            const summary =
              op.type === 'insert'
                ? `[${op.replica} ${origin}] INS '${op.char}' @(${op.id.clock}, ${op.id.siteId}) pos=${formatPos(op.pos)}`
                : `[${op.replica} ${origin}] DEL @(${op.targetId.clock}, ${op.targetId.siteId}) clk=${op.clock}`;
            const kindClass = op.type === 'insert' ? 'op-insert' : 'op-delete';
            return `<li class="${kindClass}"><code>${escapeHtml(summary)}</code></li>`;
          })
          .join('');
      }
    }

    editorA.addEventListener('input', () => {
      applyTextDiff(crdtA, outboxA, editorA.value);
      render();
    });

    editorB.addEventListener('input', () => {
      applyTextDiff(crdtB, outboxB, editorB.value);
      render();
    });

    conflictBtn?.addEventListener('click', () => {
      const tagA = '[Intake] ';
      const tagB = '[Foster] ';
      for (let i = 0; i < tagA.length; i += 1) {
        const op = crdtA.localInsert(tagA[i], i);
        if (op) outboxA.push(op);
      }
      for (let i = 0; i < tagB.length; i += 1) {
        const op = crdtB.localInsert(tagB[i], i);
        if (op) outboxB.push(op);
      }
      render();
    });

    syncBtn?.addEventListener('click', () => {
      const hadA = outboxA.length > 0;
      const hadB = outboxB.length > 0;

      while (outboxA.length > 0) crdtB.applyRemoteOp(outboxA.shift());
      while (outboxB.length > 0) crdtA.applyRemoteOp(outboxB.shift());

      if (hadA || !hadB) triggerPacket(packetEl);
      if (hadB || !hadA) triggerPacket(packetReverseEl);

      render();
    });

    render();
  });
}

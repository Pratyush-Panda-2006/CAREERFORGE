const MAX_DIGIT = 65536;
const START_POS = Object.freeze([{ d: 0, l: 0, r: '' }]);
const END_POS = Object.freeze([{ d: MAX_DIGIT, l: 0, r: '' }]);

/**
 * Compare two fractional-index waypoints deterministically.
 * Order: digit -> Lamport timestamp -> replica identifier.
 */
function compareWaypoint(a, b) {
  if (a.d !== b.d) return a.d - b.d;
  if (a.l !== b.l) return a.l - b.l;
  if (a.r === b.r) return 0;
  return a.r < b.r ? -1 : 1;
}

/**
 * Compare two fractional-index paths lexicographically.
 * Returns < 0 if a < b, > 0 if a > b, and 0 if identical.
 */
export function comparePositions(posA, posB) {
  const len = Math.min(posA.length, posB.length);
  for (let i = 0; i < len; i += 1) {
    const cmp = compareWaypoint(posA[i], posB[i]);
    if (cmp !== 0) return cmp;
  }
  return posA.length - posB.length;
}

/**
 * Allocate a new fractional-index path strictly between leftPos and rightPos.
 * Guarantees uniqueness via (lamport, replicaId) tie-breaking and never
 * exhausts precision.
 */
function allocatePositionBetween(leftPos, rightPos, lamport, replicaId) {
  const left = leftPos || START_POS;
  const right = rightPos || END_POS;
  const prefix = [];
  let strictlyBelowRight = false;

  for (let depth = 0; ; depth += 1) {
    const lWp = depth < left.length ? left[depth] : null;
    const rWp = !strictlyBelowRight && depth < right.length ? right[depth] : null;
    const lo = lWp ? lWp.d : 0;
    const hi = rWp ? rWp.d : MAX_DIGIT;

    if (lWp && rWp) {
      const cmp = compareWaypoint(lWp, rWp);
      if (cmp === 0) {
        prefix.push({ ...lWp });
        continue;
      }
      if (lWp.d === rWp.d && cmp < 0) {
        prefix.push({ ...lWp });
        strictlyBelowRight = true;
        continue;
      }
    }

    if (hi - lo >= 2) {
      const mid = lo + Math.floor((hi - lo) / 2);
      prefix.push({ d: mid, l: lamport, r: replicaId });
      return prefix;
    }

    if (lWp) {
      prefix.push({ ...lWp });
      if (rWp && lWp.d < rWp.d) {
        strictlyBelowRight = true;
      }
    } else {
      prefix.push({ d: 0, l: 0, r: '' });
      if (rWp && rWp.d > 0) {
        strictlyBelowRight = true;
      }
    }
  }
}

/**
 * Sequence CRDT character buffer using fractional indexing and Lamport clocks.
 * Supports concurrent editing across replicas without central arbitration.
 */
export class SupplyChainLogisticsCrdtBuffer {
  constructor(replicaId = 'client-a') {
    this.replicaId = String(replicaId);
    this.clock = 0;
    this.nodes = [];
    this.nodeIndexById = new Map();
    this.tombstones = new Set();
    this.appliedOpIds = new Set();
    this.opHistory = [];
  }

  /**
   * Format a fractional position array as a readable dot-separated string.
   */
  static formatPos(pos) {
    return pos.map((wp) => `${wp.d}@${wp.l}:${wp.r || '*'}`).join('.');
  }

  /**
   * Binary-search insertion index in sorted this.nodes for a given position.
   */
  _findInsertSlot(pos) {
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
    return low;
  }

  /**
   * Return visible (non-deleted) nodes paired with their index in this.nodes.
   */
  _getVisibleEntries() {
    const visible = [];
    for (let i = 0; i < this.nodes.length; i += 1) {
      if (!this.nodes[i].deleted) {
        visible.push({ node: this.nodes[i], rawIndex: i });
      }
    }
    return visible;
  }

  /**
   * Insert a character at the given visible text index and return the CRDT op.
   */
  localInsert(char, index) {
    const ch = String(char ?? '');
    if (ch.length === 0) return null;
    const singleChar = ch[0];

    const visible = this._getVisibleEntries();
    const clampedIndex = Math.max(0, Math.min(index, visible.length));

    let leftPos = START_POS;
    let rightPos = END_POS;

    if (clampedIndex < visible.length) {
      const rightRawIdx = visible[clampedIndex].rawIndex;
      rightPos = this.nodes[rightRawIdx].pos;
      leftPos = rightRawIdx > 0 ? this.nodes[rightRawIdx - 1].pos : START_POS;
    } else if (visible.length > 0) {
      const leftRawIdx = visible[visible.length - 1].rawIndex;
      leftPos = this.nodes[leftRawIdx].pos;
      rightPos = leftRawIdx + 1 < this.nodes.length ? this.nodes[leftRawIdx + 1].pos : END_POS;
    } else if (this.nodes.length > 0) {
      leftPos = this.nodes[this.nodes.length - 1].pos;
      rightPos = END_POS;
    }

    this.clock += 1;
    const lamport = this.clock;
    const id = `${lamport}@${this.replicaId}`;
    const pos = allocatePositionBetween(leftPos, rightPos, lamport, this.replicaId);

    const node = {
      id,
      char: singleChar,
      pos,
      lamport,
      replicaId: this.replicaId,
      deleted: false
    };

    const slot = this._findInsertSlot(pos);
    this.nodes.splice(slot, 0, node);
    this.nodeIndexById.set(id, node);
    this.appliedOpIds.add(id);

    const op = {
      id,
      type: 'insert',
      char: singleChar,
      pos: pos.map((wp) => ({ ...wp })),
      lamport,
      replicaId: this.replicaId
    };
    this.opHistory.push({ ...op, origin: 'local' });
    return op;
  }

  /**
   * Delete the character at the given visible text index (tombstone) and return the CRDT op.
   */
  localDelete(index) {
    const visible = this._getVisibleEntries();
    if (index < 0 || index >= visible.length) return null;

    const targetNode = visible[index].node;
    targetNode.deleted = true;
    this.tombstones.add(targetNode.id);

    this.clock += 1;
    const lamport = this.clock;
    const id = `${lamport}@${this.replicaId}`;
    this.appliedOpIds.add(id);

    const op = {
      id,
      type: 'delete',
      targetId: targetNode.id,
      char: targetNode.char,
      lamport,
      replicaId: this.replicaId
    };
    this.opHistory.push({ ...op, origin: 'local' });
    return op;
  }

  /**
   * Apply a remote insert or delete operation idempotently.
   * Handles out-of-order delivery (including delete arriving before insert).
   */
  applyRemoteOp(op) {
    if (!op || !op.id || this.appliedOpIds.has(op.id)) {
      return false;
    }

    this.appliedOpIds.add(op.id);
    this.clock = Math.max(this.clock, Number(op.lamport) || 0) + 1;

    if (op.type === 'insert') {
      const clonedPos = op.pos.map((wp) => ({ d: wp.d, l: wp.l, r: wp.r }));
      const isDeleted = this.tombstones.has(op.id);
      const node = {
        id: op.id,
        char: op.char,
        pos: clonedPos,
        lamport: op.lamport,
        replicaId: op.replicaId,
        deleted: isDeleted
      };

      if (!this.nodeIndexById.has(op.id)) {
        const slot = this._findInsertSlot(clonedPos);
        this.nodes.splice(slot, 0, node);
        this.nodeIndexById.set(op.id, node);
      }

      this.opHistory.push({ ...op, pos: clonedPos, origin: 'remote' });
      return true;
    }

    if (op.type === 'delete') {
      this.tombstones.add(op.targetId);
      const targetNode = this.nodeIndexById.get(op.targetId);
      if (targetNode) {
        targetNode.deleted = true;
      }

      this.opHistory.push({ ...op, origin: 'remote' });
      return true;
    }

    return false;
  }

  /**
   * Reconstruct the current visible document string from non-tombstoned nodes.
   */
  getText() {
    let result = '';
    for (let i = 0; i < this.nodes.length; i += 1) {
      if (!this.nodes[i].deleted) {
        result += this.nodes[i].char;
      }
    }
    return result;
  }
}

/**
 * Compute minimal prefix/suffix character diff between prevText and nextText
 * and emit CRDT operations against the given buffer.
 */
function applyTextDiffToBuffer(buffer, nextText) {
  const prevText = buffer.getText();
  if (prevText === nextText) return [];

  let prefix = 0;
  const minLen = Math.min(prevText.length, nextText.length);
  while (prefix < minLen && prevText[prefix] === nextText[prefix]) {
    prefix += 1;
  }

  let prevSuffix = prevText.length;
  let nextSuffix = nextText.length;
  while (
    prevSuffix > prefix &&
    nextSuffix > prefix &&
    prevText[prevSuffix - 1] === nextText[nextSuffix - 1]
  ) {
    prevSuffix -= 1;
    nextSuffix -= 1;
  }

  const ops = [];
  const deleteCount = prevSuffix - prefix;
  for (let i = 0; i < deleteCount; i += 1) {
    const op = buffer.localDelete(prefix);
    if (op) ops.push(op);
  }

  const inserted = nextText.slice(prefix, nextSuffix);
  for (let i = 0; i < inserted.length; i += 1) {
    const op = buffer.localInsert(inserted[i], prefix + i);
    if (op) ops.push(op);
  }

  return ops;
}

if (typeof document !== 'undefined') {
  const $ = (id) => document.getElementById(id);

  const replicaA = new SupplyChainLogisticsCrdtBuffer('PORT-A');
  const replicaB = new SupplyChainLogisticsCrdtBuffer('HUB-B');

  const INITIAL_MANIFEST = 'VESSEL: MV-PACIFIC-09 | BERTH: B-14 | ETA: 04:30 UTC';
  let queueAtoB = [];
  let queueBtoA = [];
  let logEntries = [];
  let syncInFlight = false;

  const seedInitialState = () => {
    for (let i = 0; i < INITIAL_MANIFEST.length; i += 1) {
      const op = replicaA.localInsert(INITIAL_MANIFEST[i], i);
      if (op) replicaB.applyRemoteOp(op);
    }
    logEntries = [
      {
        id: 'seed',
        type: 'seed',
        source: 'SYSTEM',
        char: `${INITIAL_MANIFEST.length} chars`,
        lamport: replicaA.clock,
        posLabel: 'INITIALIZED',
        status: 'Converged'
      }
    ];
  };

  const recordOps = (ops, sourceLabel) => {
    for (const op of ops) {
      logEntries.unshift({
        id: op.id,
        type: op.type,
        source: sourceLabel,
        char: op.type === 'insert' ? op.char : (op.char || op.targetId),
        targetId: op.targetId || null,
        lamport: op.lamport,
        posLabel: op.pos ? SupplyChainLogisticsCrdtBuffer.formatPos(op.pos) : op.targetId,
        status: 'Queued'
      });
    }
    if (logEntries.length > 120) {
      logEntries = logEntries.slice(0, 120);
    }
  };

  const markLogDelivered = (opIds) => {
    const deliveredSet = new Set(opIds);
    for (const entry of logEntries) {
      if (deliveredSet.has(entry.id)) {
        entry.status = 'Synced';
      }
    }
  };

  const renderOperationLog = () => {
    const list = $('op-log-list');
    $('op-log-count').textContent = String(logEntries.length);
    if (!logEntries.length) {
      const empty = document.createElement('li');
      empty.className = 'op-log-empty';
      empty.textContent = 'No CRDT operations recorded yet. Edit either buffer to inspect packets.';
      list.replaceChildren(empty);
      return;
    }

    const items = logEntries.map((entry) => {
      const li = document.createElement('li');
      li.className = `op-log-item op-${entry.type}`;

      const head = document.createElement('div');
      head.className = 'op-log-head';

      const kind = document.createElement('span');
      kind.className = `op-kind badge-${entry.type}`;
      kind.textContent = entry.type.toUpperCase();

      const src = document.createElement('span');
      src.className = 'op-source';
      src.textContent = entry.source;

      const clockPill = document.createElement('span');
      clockPill.className = 'lamport-pill compact';
      clockPill.textContent = `L:${entry.lamport}`;

      const status = document.createElement('span');
      status.className = `op-status status-${entry.status.toLowerCase()}`;
      status.textContent = entry.status;

      head.append(kind, src, clockPill, status);

      const detail = document.createElement('div');
      detail.className = 'op-log-detail';
      const printableChar = entry.char === ' ' ? '␣' : entry.char;
      detail.textContent =
        entry.type === 'insert'
          ? `char "${printableChar}" @ [${entry.posLabel}]`
          : entry.type === 'delete'
            ? `tombstone "${printableChar}" (${entry.targetId})`
            : `Baseline manifest synced (${entry.char})`;

      li.append(head, detail);
      return li;
    });

    list.replaceChildren(...items);
  };

  const updateTextareaPreservingCaret = (textarea, nextText) => {
    if (textarea.value === nextText) return;
    const prevStart = textarea.selectionStart;
    const prevEnd = textarea.selectionEnd;
    textarea.value = nextText;
    if (document.activeElement === textarea) {
      const clampedStart = Math.min(prevStart, nextText.length);
      const clampedEnd = Math.min(prevEnd, nextText.length);
      textarea.setSelectionRange(clampedStart, clampedEnd);
    }
  };

  const renderState = () => {
    const textA = replicaA.getText();
    const textB = replicaB.getText();

    updateTextareaPreservingCaret($('editor-a'), textA);
    updateTextareaPreservingCaret($('editor-b'), textB);

    $('clock-a').textContent = `L = ${replicaA.clock}`;
    $('clock-b').textContent = `L = ${replicaB.clock}`;

    $('chars-a').textContent = `${textA.length} chars`;
    $('chars-b').textContent = `${textB.length} chars`;

    $('queue-a-count').textContent = `${queueAtoB.length} pkt`;
    $('queue-b-count').textContent = `${queueBtoA.length} pkt`;

    $('packet-a-to-b').classList.toggle('has-pending', queueAtoB.length > 0);
    $('packet-b-to-a').classList.toggle('has-pending', queueBtoA.length > 0);

    const pendingTotal = queueAtoB.length + queueBtoA.length;
    $('sync-btn').disabled = pendingTotal === 0 || syncInFlight;

    const badge = $('convergence-badge');
    const isEqual = textA === textB;
    badge.classList.remove('is-converged', 'is-diverged', 'is-syncing');

    if (syncInFlight) {
      badge.classList.add('is-syncing');
      badge.textContent = 'SYNCING PACKETS...';
    } else if (isEqual && pendingTotal === 0) {
      badge.classList.add('is-converged');
      badge.textContent = 'CONVERGED // IDENTICAL STATE';
    } else if (isEqual) {
      badge.classList.add('is-diverged');
      badge.textContent = `PENDING METADATA (${pendingTotal} OPS)`;
    } else {
      badge.classList.add('is-diverged');
      badge.textContent = `DIVERGED // ${pendingTotal} QUEUED OPS`;
    }

    renderOperationLog();
  };

  const shuffleArray = (items) => {
    const arr = [...items];
    for (let i = arr.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  };

  const syncNetwork = () => {
    if (syncInFlight || (queueAtoB.length === 0 && queueBtoA.length === 0)) return;
    syncInFlight = true;

    const outboundA = [...queueAtoB];
    const outboundB = [...queueBtoA];
    queueAtoB = [];
    queueBtoA = [];

    $('packet-a-to-b').classList.toggle('in-transit', outboundA.length > 0);
    $('packet-b-to-a').classList.toggle('in-transit', outboundB.length > 0);
    renderState();

    const shuffleOrder = $('shuffle-order-toggle').checked;
    const deliverA = shuffleOrder ? shuffleArray(outboundA) : outboundA;
    const deliverB = shuffleOrder ? shuffleArray(outboundB) : outboundB;

    setTimeout(() => {
      for (const op of deliverA) {
        replicaB.applyRemoteOp(op);
      }
      for (const op of deliverB) {
        replicaA.applyRemoteOp(op);
      }

      markLogDelivered([...outboundA, ...outboundB].map((op) => op.id));
      $('packet-a-to-b').classList.remove('in-transit');
      $('packet-b-to-a').classList.remove('in-transit');
      syncInFlight = false;
      renderState();
    }, 360);
  };

  const handleEditorInput = (source) => {
    if (source === 'A') {
      const ops = applyTextDiffToBuffer(replicaA, $('editor-a').value);
      queueAtoB.push(...ops);
      recordOps(ops, 'Client A');
    } else {
      const ops = applyTextDiffToBuffer(replicaB, $('editor-b').value);
      queueBtoA.push(...ops);
      recordOps(ops, 'Client B');
    }
    renderState();
    if ($('auto-sync-toggle').checked) {
      syncNetwork();
    }
  };

  const injectConflictDemo = () => {
    const idxA = Math.min(8, replicaA.getText().length);
    const idxB = Math.min(8, replicaB.getText().length);

    const tagA = '[EXPRESS] ';
    const tagB = '[PRIORITY] ';
    const opsA = [];
    const opsB = [];

    for (let i = 0; i < tagA.length; i += 1) {
      const op = replicaA.localInsert(tagA[i], idxA + i);
      if (op) opsA.push(op);
    }
    for (let i = 0; i < tagB.length; i += 1) {
      const op = replicaB.localInsert(tagB[i], idxB + i);
      if (op) opsB.push(op);
    }

    queueAtoB.push(...opsA);
    queueBtoA.push(...opsB);
    recordOps(opsA, 'Client A');
    recordOps(opsB, 'Client B');
    renderState();
  };

  const toggleDrawer = (open) => {
    const drawer = $('op-log-drawer');
    const trigger = $('drawer-toggle-btn');
    drawer.classList.toggle('is-open', open);
    drawer.setAttribute('aria-hidden', String(!open));
    trigger.setAttribute('aria-expanded', String(open));
  };

  $('editor-a').addEventListener('input', () => handleEditorInput('A'));
  $('editor-b').addEventListener('input', () => handleEditorInput('B'));
  $('sync-btn').addEventListener('click', syncNetwork);
  $('conflict-demo-btn').addEventListener('click', injectConflictDemo);
  $('drawer-toggle-btn').addEventListener('click', () => {
    const open = !$('op-log-drawer').classList.contains('is-open');
    toggleDrawer(open);
  });
  $('drawer-close-btn').addEventListener('click', () => toggleDrawer(false));

  seedInitialState();
  renderState();
}

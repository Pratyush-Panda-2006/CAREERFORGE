const FRACTION_BASE = 32768;

function idKey(id) {
    return `${id.clock}:${id.siteId}`;
}

function isValidId(id) {
    return Boolean(
        id &&
        typeof id === 'object' &&
        Number.isInteger(id.clock) &&
        id.clock >= 1 &&
        typeof id.siteId === 'string' &&
        id.siteId.length > 0
    );
}

function compareSegments(a, b) {
    if (a.d !== b.d) return a.d - b.d;
    if (a.c !== b.c) return a.c - b.c;
    if (a.s === b.s) return 0;
    return a.s < b.s ? -1 : 1;
}

function comparePos(posA, posB) {
    const maxLen = Math.max(posA.length, posB.length);
    for (let i = 0; i < maxLen; i += 1) {
        if (i >= posA.length) return -1;
        if (i >= posB.length) return 1;
        const cmp = compareSegments(posA[i], posB[i]);
        if (cmp !== 0) return cmp;
    }
    return 0;
}

function compareNodes(nodeA, nodeB) {
    const posCmp = comparePos(nodeA.pos, nodeB.pos);
    if (posCmp !== 0) return posCmp;
    const keyA = idKey(nodeA.id);
    const keyB = idKey(nodeB.id);
    if (keyA === keyB) return 0;
    return keyA < keyB ? -1 : 1;
}

function clonePos(pos) {
    return pos.map((seg) => ({
        d: Number(seg.d),
        c: Number(seg.c),
        s: String(seg.s),
    }));
}

function isValidPos(pos) {
    return (
        Array.isArray(pos) &&
        pos.length > 0 &&
        pos.every(
            (seg) =>
                seg &&
                typeof seg === 'object' &&
                Number.isInteger(seg.d) &&
                seg.d >= 0 &&
                seg.d <= FRACTION_BASE &&
                Number.isInteger(seg.c) &&
                seg.c >= 0 &&
                typeof seg.s === 'string'
        )
    );
}

function posToFraction(pos) {
    let value = 0;
    let weight = 1 / FRACTION_BASE;
    const limit = Math.min(pos.length, 6);
    for (let i = 0; i < limit; i += 1) {
        value += pos[i].d * weight;
        weight /= FRACTION_BASE;
    }
    return value.toFixed(6);
}

/**
 * Allocates a fractional index strictly between leftPos and rightPos,
 * embedding Lamport clock and siteId for deterministic tie-breaking.
 */
function allocPosBetween(leftPos, rightPos, clock, siteId) {
    const result = [];
    let rightDiverged = false;
    let i = 0;

    while (i < 1024) {
        const leftSeg = i < leftPos.length ? leftPos[i] : { d: 0, c: 0, s: '' };
        const rightSeg = !rightDiverged && i < rightPos.length
            ? rightPos[i]
            : { d: FRACTION_BASE, c: 0, s: '' };

        const diff = rightSeg.d - leftSeg.d;
        if (diff > 1) {
            const mid = leftSeg.d + Math.floor(diff / 2);
            result.push({ d: mid, c: clock, s: siteId });
            return result;
        }

        result.push({ d: leftSeg.d, c: leftSeg.c, s: leftSeg.s });

        if (!rightDiverged && i < rightPos.length && compareSegments(leftSeg, rightSeg) < 0) {
            rightDiverged = true;
        }
        i += 1;
    }

    result.push({ d: Math.floor(FRACTION_BASE / 2), c: clock, s: siteId });
    return result;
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
 * Sequence CRDT character buffer using fractional indexing and Lamport timestamps.
 * Guarantees deterministic convergence across replicas regardless of delivery order.
 */
export class AiVoiceStudioCrdtBuffer {
    constructor(siteId = 'Client-A') {
        const normalizedSite = String(siteId).trim();
        this.siteId = normalizedSite.length > 0 ? normalizedSite : 'Client-A';
        this.clock = 0;
        this.nodes = [];
        this.nodeById = new Map();
        this.seenNodeIds = new Set();
        this.deletedIds = new Set();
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

    getStats() {
        const visibleCount = this.getVisibleNodes().length;
        const totalNodes = this.nodes.length;
        return {
            siteId: this.siteId,
            clock: this.clock,
            visibleCount,
            tombstoneCount: totalNodes - visibleCount,
            totalNodes,
            opCount: this.opLog.length,
        };
    }

    _insertNodeSorted(node) {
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
        this.nodes.splice(low, 0, node);
        this.nodeById.set(idKey(node.id), node);
    }

    localInsert(char, index) {
        if (char === null || char === undefined) return null;
        const textChar = String(char);
        if (textChar.length === 0) return null;
        const ch = textChar.slice(0, 1);

        const visible = this.getVisibleNodes();
        const numericIndex = Number(index);
        const clampedIndex = Math.max(
            0,
            Math.min(visible.length, Number.isFinite(numericIndex) ? Math.trunc(numericIndex) : 0)
        );

        const leftPos = clampedIndex > 0 ? visible[clampedIndex - 1].pos : [];
        const rightPos = clampedIndex < visible.length
            ? visible[clampedIndex].pos
            : [{ d: FRACTION_BASE, c: 0, s: '' }];

        this.clock += 1;
        const opClock = this.clock;
        const pos = allocPosBetween(leftPos, rightPos, opClock, this.siteId);
        const fraction = posToFraction(pos);
        const id = { clock: opClock, siteId: this.siteId };

        const op = {
            type: 'insert',
            id,
            clock: opClock,
            siteId: this.siteId,
            pos: clonePos(pos),
            fraction,
            char: ch,
        };

        const key = idKey(id);
        this.seenOps.add(`insert:${key}`);
        this.seenNodeIds.add(key);
        this._insertNodeSorted({
            id: { ...id },
            pos: clonePos(pos),
            fraction,
            char: ch,
            deleted: this.deletedIds.has(key),
        });
        this.opLog.push(op);

        return op;
    }

    localDelete(index) {
        const visible = this.getVisibleNodes();
        const idx = Number(index);
        if (!Number.isInteger(idx) || idx < 0 || idx >= visible.length) {
            return null;
        }

        const target = visible[idx];
        this.clock += 1;
        const op = {
            type: 'delete',
            targetId: { ...target.id },
            clock: this.clock,
            siteId: this.siteId,
            char: target.char,
            fraction: target.fraction,
        };

        const targetKey = idKey(op.targetId);
        this.seenOps.add(`delete:${op.clock}:${op.siteId}`);
        this.deletedIds.add(targetKey);
        target.deleted = true;
        this.opLog.push(op);

        return op;
    }

    applyRemoteOp(op) {
        if (!op || typeof op !== 'object') return false;

        if (op.type === 'insert') {
            if (!isValidId(op.id) || !isValidPos(op.pos) || typeof op.char !== 'string' || op.char.length === 0) {
                return false;
            }
            const dedupeKey = `insert:${idKey(op.id)}`;
            if (this.seenOps.has(dedupeKey)) {
                return false;
            }
            this.seenOps.add(dedupeKey);
            this.clock = Math.max(this.clock, op.id.clock) + 1;

            const nodeKey = idKey(op.id);
            if (!this.seenNodeIds.has(nodeKey)) {
                this.seenNodeIds.add(nodeKey);
                const pos = clonePos(op.pos);
                this._insertNodeSorted({
                    id: { clock: op.id.clock, siteId: op.id.siteId },
                    pos,
                    fraction: op.fraction ?? posToFraction(pos),
                    char: op.char.slice(0, 1),
                    deleted: this.deletedIds.has(nodeKey),
                });
            }
            this.opLog.push({
                ...op,
                id: { clock: op.id.clock, siteId: op.id.siteId },
                pos: clonePos(op.pos),
                remote: true,
            });
            return true;
        }

        if (op.type === 'delete') {
            if (
                !Number.isInteger(op.clock) ||
                op.clock < 1 ||
                typeof op.siteId !== 'string' ||
                op.siteId.length === 0 ||
                !isValidId(op.targetId)
            ) {
                return false;
            }
            const dedupeKey = `delete:${op.clock}:${op.siteId}`;
            if (this.seenOps.has(dedupeKey)) {
                return false;
            }
            this.seenOps.add(dedupeKey);
            this.clock = Math.max(this.clock, op.clock) + 1;

            const targetKey = idKey(op.targetId);
            this.deletedIds.add(targetKey);
            const targetNode = this.nodeById.get(targetKey);
            if (targetNode) {
                targetNode.deleted = true;
            }
            this.opLog.push({
                ...op,
                targetId: { clock: op.targetId.clock, siteId: op.targetId.siteId },
                remote: true,
            });
            return true;
        }

        return false;
    }
}

export default AiVoiceStudioCrdtBuffer;

if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', () => {
        const editorA = document.getElementById('editor-a');
        const editorB = document.getElementById('editor-b');
        const clockAEl = document.getElementById('clock-a');
        const clockBEl = document.getElementById('clock-b');
        const queueAEl = document.getElementById('queue-a');
        const queueBEl = document.getElementById('queue-b');
        const countAEl = document.getElementById('count-a');
        const countBEl = document.getElementById('count-b');
        const tombAEl = document.getElementById('tombstones-a');
        const tombBEl = document.getElementById('tombstones-b');
        const badgeEl = document.getElementById('convergence-badge');
        const parityEl = document.getElementById('parity-readout');
        const syncBtn = document.getElementById('sync-btn');
        const shuffleSyncBtn = document.getElementById('shuffle-sync-btn');
        const conflictDemoBtn = document.getElementById('conflict-demo-btn');
        const resetBtn = document.getElementById('reset-btn');
        const packetAB = document.getElementById('packet-ab');
        const packetBA = document.getElementById('packet-ba');
        const opLogEl = document.getElementById('op-log-list');
        const opCountEl = document.getElementById('op-count-pill');

        if (!editorA || !editorB) return;

        let crdtA;
        let crdtB;
        let outboxA;
        let outboxB;

        const INITIAL_SCRIPT = '[VOICE: ARIA] Welcome to Sonora Studio. Neural dubbing active.';

        function initReplicas() {
            crdtA = new AiVoiceStudioCrdtBuffer('Client-A');
            crdtB = new AiVoiceStudioCrdtBuffer('Client-B');
            outboxA = [];
            outboxB = [];

            for (let i = 0; i < INITIAL_SCRIPT.length; i += 1) {
                const op = crdtA.localInsert(INITIAL_SCRIPT[i], i);
                if (op) crdtB.applyRemoteOp(op);
            }
            render();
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

            let suffix = 0;
            while (
                suffix < prevText.length - prefix &&
                suffix < nextText.length - prefix &&
                prevText[prevText.length - 1 - suffix] === nextText[nextText.length - 1 - suffix]
            ) {
                suffix += 1;
            }

            const deleteCount = prevText.length - prefix - suffix;
            for (let i = 0; i < deleteCount; i += 1) {
                const op = buffer.localDelete(prefix);
                if (op) outbox.push(op);
            }

            const inserted = nextText.slice(prefix, nextText.length - suffix);
            for (let i = 0; i < inserted.length; i += 1) {
                const op = buffer.localInsert(inserted[i], prefix + i);
                if (op) outbox.push(op);
            }
        }

        function animatePackets(hadAB, hadBA) {
            if (hadAB && packetAB) {
                packetAB.classList.remove('is-traveling');
                void packetAB.offsetWidth;
                packetAB.classList.add('is-traveling');
            }
            if (hadBA && packetBA) {
                packetBA.classList.remove('is-traveling-reverse');
                void packetBA.offsetWidth;
                packetBA.classList.add('is-traveling-reverse');
            }
        }

        function syncReplicas({ outOfOrder = false } = {}) {
            const opsFromA = outOfOrder ? outboxA.splice(0).reverse() : outboxA.splice(0);
            const opsFromB = outOfOrder ? outboxB.splice(0).reverse() : outboxB.splice(0);

            animatePackets(opsFromA.length > 0, opsFromB.length > 0);

            for (let i = 0; i < opsFromA.length; i += 1) {
                crdtB.applyRemoteOp(opsFromA[i]);
            }
            for (let i = 0; i < opsFromB.length; i += 1) {
                crdtA.applyRemoteOp(opsFromB[i]);
            }
            render();
        }

        function formatOpEntry(op, replicaLabel) {
            const origin = op.remote ? 'REMOTE' : 'LOCAL';
            if (op.type === 'insert') {
                return `[${replicaLabel} · ${origin}] INS '${op.char}' @(${op.id.clock}, ${op.id.siteId}) pos=${op.fraction}`;
            }
            return `[${replicaLabel} · ${origin}] DEL '${op.char ?? '?'}' target=(${op.targetId.clock}, ${op.targetId.siteId}) @(${op.clock}, ${op.siteId})`;
        }

        function render() {
            const textA = crdtA.getText();
            const textB = crdtB.getText();
            const statsA = crdtA.getStats();
            const statsB = crdtB.getStats();

            if (editorA.value !== textA) editorA.value = textA;
            if (editorB.value !== textB) editorB.value = textB;

            if (clockAEl) clockAEl.textContent = `Lamport: ${statsA.clock}`;
            if (clockBEl) clockBEl.textContent = `Lamport: ${statsB.clock}`;
            if (queueAEl) queueAEl.textContent = `Outbound: ${outboxA.length}`;
            if (queueBEl) queueBEl.textContent = `Outbound: ${outboxB.length}`;
            if (countAEl) countAEl.textContent = `${textA.length} chars`;
            if (countBEl) countBEl.textContent = `${textB.length} chars`;
            if (tombAEl) tombAEl.textContent = `Tombstones: ${statsA.tombstoneCount}`;
            if (tombBEl) tombBEl.textContent = `Tombstones: ${statsB.tombstoneCount}`;

            const pendingTotal = outboxA.length + outboxB.length;
            const identical = textA === textB;
            const converged = identical && pendingTotal === 0;

            if (badgeEl) {
                badgeEl.textContent = converged
                    ? 'Converged'
                    : pendingTotal > 0
                        ? `Pending Sync (${pendingTotal} ops)`
                        : 'Diverged';
                badgeEl.classList.toggle('is-converged', converged);
                badgeEl.classList.toggle('is-diverged', !converged);
            }

            if (parityEl) {
                parityEl.textContent = identical
                    ? 'Replica Parity: IDENTICAL'
                    : 'Replica Parity: DIVERGENT (unsynced local edits)';
                parityEl.classList.toggle('is-match', identical);
                parityEl.classList.toggle('is-diff', !identical);
            }

            if (opCountEl) {
                opCountEl.textContent = `${crdtA.opLog.length + crdtB.opLog.length} events`;
            }

            if (opLogEl) {
                const combined = [
                    ...crdtA.opLog.slice(-8).map((op) => ({ op, replica: 'A' })),
                    ...crdtB.opLog.slice(-8).map((op) => ({ op, replica: 'B' })),
                ]
                    .sort((x, y) => {
                        const cx = x.op.type === 'insert' ? x.op.id.clock : x.op.clock;
                        const cy = y.op.type === 'insert' ? y.op.id.clock : y.op.clock;
                        return cy - cx;
                    })
                    .slice(0, 14);

                opLogEl.innerHTML = combined
                    .map(({ op, replica }) => {
                        const kindClass = op.type === 'insert' ? 'is-insert' : 'is-delete';
                        const remoteClass = op.remote ? 'is-remote' : 'is-local';
                        return `<li class="${kindClass} ${remoteClass}"><code>${escapeHtml(formatOpEntry(op, replica))}</code></li>`;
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

        syncBtn?.addEventListener('click', () => syncReplicas({ outOfOrder: false }));
        shuffleSyncBtn?.addEventListener('click', () => syncReplicas({ outOfOrder: true }));

        conflictDemoBtn?.addEventListener('click', () => {
            const idx = Math.min(14, crdtA.getText().length, crdtB.getText().length);
            const tagA = '[DIRECTOR] ';
            const tagB = '[PRODUCER] ';
            for (let i = 0; i < tagA.length; i += 1) {
                const opA = crdtA.localInsert(tagA[i], idx + i);
                if (opA) outboxA.push(opA);
            }
            for (let i = 0; i < tagB.length; i += 1) {
                const opB = crdtB.localInsert(tagB[i], idx + i);
                if (opB) outboxB.push(opB);
            }
            render();
        });

        resetBtn?.addEventListener('click', initReplicas);

        initReplicas();
    });
}

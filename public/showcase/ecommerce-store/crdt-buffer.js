const idKey = (id) => (id ? `${id.siteId}:${id.clock}` : 'ROOT');

const compareIdsDesc = (a, b) => {
    if (a.clock !== b.clock) {
        return b.clock - a.clock;
    }
    if (a.siteId === b.siteId) {
        return 0;
    }
    return a.siteId > b.siteId ? -1 : 1;
};

export class EcommerceStoreCrdtBuffer {
    constructor(siteId = 'A', initialText = '') {
        this.siteId = String(siteId);
        this.clock = 0;
        this.nodes = [];
        this.nodeMap = new Map();
        this.pendingDeletes = new Set();

        if (initialText) {
            for (let i = 0; i < initialText.length; i += 1) {
                this.localInsert(initialText[i], i);
            }
        }
    }

    getVisibleNodes() {
        return this.nodes.filter((node) => !node.deleted);
    }

    localInsert(char, index) {
        const ch = String(char);
        if (!ch.length) {
            return null;
        }

        const visible = this.getVisibleNodes();
        const clampedIndex = Math.max(0, Math.min(index, visible.length));
        const prevNode = clampedIndex === 0 ? null : visible[clampedIndex - 1];
        const prevId = prevNode ? { ...prevNode.id } : null;

        this.clock += 1;
        const op = {
            type: 'insert',
            id: { siteId: this.siteId, clock: this.clock },
            prevId,
            value: ch[0]
        };

        this.integrateInsert(op);
        return op;
    }

    localDelete(index) {
        const visible = this.getVisibleNodes();
        if (index < 0 || index >= visible.length) {
            return null;
        }

        const target = visible[index];
        this.clock += 1;
        const op = {
            type: 'delete',
            siteId: this.siteId,
            clock: this.clock,
            targetId: { ...target.id }
        };

        target.deleted = true;
        return op;
    }

    integrateInsert(op) {
        const key = idKey(op.id);
        if (this.nodeMap.has(key)) {
            return false;
        }

        const newNode = {
            id: { siteId: op.id.siteId, clock: op.id.clock },
            prevId: op.prevId ? { siteId: op.prevId.siteId, clock: op.prevId.clock } : null,
            value: op.value,
            deleted: this.pendingDeletes.has(key)
        };

        if (newNode.deleted) {
            this.pendingDeletes.delete(key);
        }

        let insertAt = 0;
        if (newNode.prevId) {
            const prevKey = idKey(newNode.prevId);
            const prevIdx = this.nodes.findIndex((node) => idKey(node.id) === prevKey);
            insertAt = prevIdx >= 0 ? prevIdx + 1 : this.nodes.length;
        }

        while (insertAt < this.nodes.length) {
            const current = this.nodes[insertAt];
            if (compareIdsDesc(current.id, newNode.id) < 0) {
                insertAt += 1;
            } else {
                break;
            }
        }

        this.nodes.splice(insertAt, 0, newNode);
        this.nodeMap.set(key, newNode);
        return true;
    }

    applyRemoteOp(op) {
        if (!op || typeof op !== 'object') {
            return false;
        }

        const remoteClock = op.type === 'insert' ? op.id.clock : op.clock;
        if (typeof remoteClock === 'number') {
            this.clock = Math.max(this.clock, remoteClock);
        }

        if (op.type === 'insert') {
            return this.integrateInsert(op);
        }

        if (op.type === 'delete') {
            const key = idKey(op.targetId);
            const target = this.nodeMap.get(key);
            if (target) {
                if (target.deleted) return false;
                target.deleted = true;
                return true;
            }
            this.pendingDeletes.add(key);
            return true;
        }

        return false;
    }

    getText() {
        let output = '';
        for (const node of this.nodes) {
            if (!node.deleted) {
                output += node.value;
            }
        }
        return output;
    }
}

const computeSingleDiff = (prevText, nextText) => {
    if (prevText === nextText) return null;

    let start = 0;
    while (start < prevText.length && start < nextText.length && prevText[start] === nextText[start]) {
        start += 1;
    }

    let prevEnd = prevText.length;
    let nextEnd = nextText.length;
    while (prevEnd > start && nextEnd > start && prevText[prevEnd - 1] === nextText[nextEnd - 1]) {
        prevEnd -= 1;
        nextEnd -= 1;
    }

    return {
        start,
        removedCount: prevEnd - start,
        inserted: nextText.slice(start, nextEnd)
    };
};

if (typeof document !== 'undefined') {
    const clientA = new EcommerceStoreCrdtBuffer('A');
    const clientB = new EcommerceStoreCrdtBuffer('B');

    const seed = 'Flash Sale: 20% off sneakers';
    for (let i = 0; i < seed.length; i += 1) {
        const op = clientA.localInsert(seed[i], i);
        clientB.applyRemoteOp(op);
    }

    const outboxA = [];
    const outboxB = [];
    const opLog = [];

    const editorA = document.getElementById('editor-a');
    const editorB = document.getElementById('editor-b');
    const clockA = document.getElementById('clock-a');
    const clockB = document.getElementById('clock-b');
    const queueBadgeA = document.getElementById('queue-a');
    const queueBadgeB = document.getElementById('queue-b');
    const syncBtn = document.getElementById('sync-btn');
    const packetTrack = document.getElementById('packet-track');
    const convergenceBadge = document.getElementById('convergence-badge');
    const toggleLogBtn = document.getElementById('toggle-log-btn');
    const logDrawer = document.getElementById('log-drawer');
    const logList = document.getElementById('op-log-list');
    const logCount = document.getElementById('log-count');
    const clearLogBtn = document.getElementById('clear-log-btn');

    let lastTextA = clientA.getText();
    let lastTextB = clientB.getText();

    const recordLog = (origin, op, delivered = false) => {
        opLog.unshift({ origin, op, delivered });
        if (opLog.length > 80) {
            opLog.pop();
        }
        renderLog();
    };

    const renderLog = () => {
        logCount.textContent = `${opLog.length} ops`;
        logList.innerHTML = '';

        if (!opLog.length) {
            const empty = document.createElement('li');
            empty.className = 'log-empty';
            empty.textContent = 'Edit either Client A or Client B to capture CRDT operations.';
            logList.appendChild(empty);
            return;
        }

        opLog.forEach((entry) => {
            const li = document.createElement('li');
            li.className = `log-item ${entry.op.type === 'insert' ? 'is-insert' : 'is-delete'}`;

            const badge = document.createElement('span');
            badge.className = 'log-origin';
            badge.textContent = entry.origin;

            const body = document.createElement('code');
            body.className = 'log-payload';
            if (entry.op.type === 'insert') {
                const prev = entry.op.prevId ? `${entry.op.prevId.siteId}:${entry.op.prevId.clock}` : 'ROOT';
                body.textContent = `INS "${entry.op.value}" (${entry.op.id.siteId}:${entry.op.id.clock}) after ${prev}`;
            } else {
                body.textContent = `DEL (${entry.op.targetId.siteId}:${entry.op.targetId.clock}) @ L${entry.op.clock}`;
            }

            const state = document.createElement('span');
            state.className = `log-state ${entry.delivered ? 'is-synced' : 'is-queued'}`;
            state.textContent = entry.delivered ? 'SYNCED' : 'QUEUED';

            li.append(badge, body, state);
            logList.appendChild(li);
        });
    };

    const updateStatus = () => {
        clockA.textContent = `L${clientA.clock}`;
        clockB.textContent = `L${clientB.clock}`;
        queueBadgeA.textContent = `${outboxA.length} queued`;
        queueBadgeB.textContent = `${outboxB.length} queued`;

        const synced = clientA.getText() === clientB.getText() && outboxA.length === 0 && outboxB.length === 0;
        if (synced) {
            convergenceBadge.textContent = 'CONVERGED';
            convergenceBadge.className = 'convergence-badge is-converged';
        } else {
            convergenceBadge.textContent = `DIVERGED (${outboxA.length + outboxB.length} pending)`;
            convergenceBadge.className = 'convergence-badge is-diverged';
        }
    };

    const applyEditorDiff = (client, outbox, origin, prevText, nextText) => {
        const diff = computeSingleDiff(prevText, nextText);
        if (!diff) return nextText;

        for (let i = 0; i < diff.removedCount; i += 1) {
            const op = client.localDelete(diff.start);
            if (op) {
                outbox.push(op);
                recordLog(origin, op, false);
            }
        }

        for (let i = 0; i < diff.inserted.length; i += 1) {
            const op = client.localInsert(diff.inserted[i], diff.start + i);
            if (op) {
                outbox.push(op);
                recordLog(origin, op, false);
            }
        }

        updateStatus();
        return client.getText();
    };

    const spawnPacket = (direction) => {
        const dot = document.createElement('span');
        dot.className = `packet-dot ${direction === 'ab' ? 'to-right' : 'to-left'}`;
        packetTrack.appendChild(dot);
        setTimeout(() => dot.remove(), 650);
    };

    const flushNetwork = () => {
        const fromA = outboxA.splice(0, outboxA.length);
        const fromB = outboxB.splice(0, outboxB.length);

        if (fromA.length) spawnPacket('ab');
        if (fromB.length) spawnPacket('ba');

        fromA.forEach((op) => clientB.applyRemoteOp(op));
        fromB.forEach((op) => clientA.applyRemoteOp(op));

        opLog.forEach((entry) => {
            entry.delivered = true;
        });

        lastTextA = clientA.getText();
        lastTextB = clientB.getText();
        editorA.value = lastTextA;
        editorB.value = lastTextB;

        renderLog();
        updateStatus();
    };

    editorA.value = lastTextA;
    editorB.value = lastTextB;

    editorA.addEventListener('input', () => {
        lastTextA = applyEditorDiff(clientA, outboxA, 'Client A', lastTextA, editorA.value);
    });

    editorB.addEventListener('input', () => {
        lastTextB = applyEditorDiff(clientB, outboxB, 'Client B', lastTextB, editorB.value);
    });

    syncBtn.addEventListener('click', flushNetwork);

    toggleLogBtn.addEventListener('click', () => {
        const isHidden = logDrawer.hidden;
        logDrawer.hidden = !isHidden;
        toggleLogBtn.textContent = isHidden ? 'Hide Operation Log' : 'Inspect Operation Log';
    });

    clearLogBtn.addEventListener('click', () => {
        opLog.length = 0;
        renderLog();
    });

    renderLog();
    updateStatus();
}
function compareIds(a, b) {
    if (a.clock !== b.clock) return b.clock - a.clock;
    if (a.siteId === b.siteId) return 0;
    return a.siteId > b.siteId ? -1 : 1;
}

function sameId(a, b) {
    if (!a && !b) return true;
    if (!a || !b) return false;
    return a.clock === b.clock && a.siteId === b.siteId;
}

function escapeHtml(value) {
    return String(value)
        .replaceAll('&', '&')
        .replaceAll('<', '<')
        .replaceAll('>', '>')
        .replaceAll('"', '"')
        .replaceAll("'", ''');
}

export class AgritechPrecisionFarmingCrdtBuffer {
    constructor(siteId = 'Client-A') {
        this.siteId = String(siteId);
        this.clock = 0;
        this.nodes = [];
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
        const visible = this.getVisibleNodes();
        const clampedIndex = Math.max(0, Math.min(visible.length, Number(index) || 0));
        const afterId = clampedIndex > 0 ? visible[clampedIndex - 1].id : null;

        this.clock += 1;
        const op = {
            type: 'insert',
            id: { clock: this.clock, siteId: this.siteId },
            afterId,
            char: String(char).slice(0, 1),
        };

        this.applyInsert(op);
        this.opLog.push(op);
        return op;
    }

    localDelete(index) {
        const visible = this.getVisibleNodes();
        if (index < 0 || index >= visible.length) return null;

        const target = visible[index];
        this.clock += 1;
        const op = {
            type: 'delete',
            targetId: target.id,
            clock: this.clock,
            siteId: this.siteId,
        };

        this.applyDelete(op);
        this.opLog.push(op);
        return op;
    }

    applyInsert(op) {
        if (this.nodes.some((n) => sameId(n.id, op.id))) return;

        let insertAt = 0;
        if (op.afterId !== null) {
            const parentIdx = this.nodes.findIndex((n) => sameId(n.id, op.afterId));
            insertAt = parentIdx >= 0 ? parentIdx + 1 : this.nodes.length;
        }

        while (insertAt < this.nodes.length) {
            const existing = this.nodes[insertAt];
            if (!sameId(existing.afterId, op.afterId)) break;
            if (compareIds(op.id, existing.id) < 0) break;
            insertAt += 1;
        }

        this.nodes.splice(insertAt, 0, {
            id: op.id,
            afterId: op.afterId,
            char: op.char,
            deleted: false,
        });
    }

    applyDelete(op) {
        const target = this.nodes.find((n) => sameId(n.id, op.targetId));
        if (target) {
            target.deleted = true;
        }
    }

    applyRemoteOp(op) {
        if (!op) return;
        const opClock = op.type === 'insert' ? op.id.clock : op.clock;
        this.clock = Math.max(this.clock, opClock) + 1;

        if (op.type === 'insert') {
            this.applyInsert(op);
        } else if (op.type === 'delete') {
            this.applyDelete(op);
        }
        this.opLog.push({ ...op, remote: true });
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
        const packetEl = document.getElementById('packet-indicator');
        const opLogEl = document.getElementById('op-log-list');

        if (!editorA || !editorB) return;

        const crdtA = new AgritechPrecisionFarmingCrdtBuffer('A');
        const crdtB = new AgritechPrecisionFarmingCrdtBuffer('B');
        const outboxA = [];
        const outboxB = [];

        const seed = 'PLOT-N1';
        for (let i = 0; i < seed.length; i++) {
            const op = crdtA.localInsert(seed[i], i);
            crdtB.applyRemoteOp(op);
        }

        function applyTextDiff(buffer, outbox, nextText) {
            const prevText = buffer.getText();
            if (nextText === prevText) return;

            let prefix = 0;
            while (prefix < prevText.length && prefix < nextText.length && prevText[prefix] === nextText[prefix]) {
                prefix += 1;
            }

            const deleteCount = prevText.length - prefix;
            for (let i = 0; i < deleteCount; i++) {
                const op = buffer.localDelete(prefix);
                if (op) outbox.push(op);
            }

            const inserted = nextText.slice(prefix);
            for (let i = 0; i < inserted.length; i++) {
                const op = buffer.localInsert(inserted[i], prefix + i);
                outbox.push(op);
            }
        }

        function render() {
            editorA.value = crdtA.getText();
            editorB.value = crdtB.getText();
            if (clockAEl) clockAEl.textContent = `Lamport: ${crdtA.clock}`;
            if (clockBEl) clockBEl.textContent = `Lamport: ${crdtB.clock}`;

            const converged = crdtA.getText() === crdtB.getText() && outboxA.length === 0 && outboxB.length === 0;
            if (badgeEl) {
                badgeEl.textContent = converged ? 'Converged' : `Pending Sync (${outboxA.length + outboxB.length} ops)`;
                badgeEl.classList.toggle('is-converged', converged);
                badgeEl.classList.toggle('is-diverged', !converged);
            }

            if (opLogEl) {
                const recent = [...crdtA.opLog.slice(-6), ...crdtB.opLog.slice(-6)].slice(-10).reverse();
                opLogEl.innerHTML = recent
                    .map((op) => {
                        const label = op.type === 'insert'
                            ? `INS '${op.char}' @(${op.id.clock},${op.id.siteId})`
                            : `DEL @(${op.targetId.clock},${op.targetId.siteId})`;
                        return `<li><code>${escapeHtml(label)}</code></li>`;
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

        syncBtn?.addEventListener('click', () => {
            packetEl?.classList.add('is-traveling');
            while (outboxA.length > 0) crdtB.applyRemoteOp(outboxA.shift());
            while (outboxB.length > 0) crdtA.applyRemoteOp(outboxB.shift());
            setTimeout(() => packetEl?.classList.remove('is-traveling'), 500);
            render();
        });

        render();
    });
}
export class DefiYieldMatrixTwoPhaseCoordinator {
    constructor(shards = []) {
        const defaultShards = [
            { id: 'shard-vault-a', name: 'Lending Vault Shard', pool: 'USDC-ETH' },
            { id: 'shard-lp-b', name: 'AMM Pool Shard', pool: 'WBTC-USDC' },
            { id: 'shard-oracle-c', name: 'Yield Oracle Shard', pool: 'APY-FEED' }
        ];
        this.shards = (shards.length ? shards : defaultShards).map((s) => ({
            id: s.id,
            name: s.name,
            pool: s.pool || 'POOL',
            votePlan: 'READY',
            state: 'INIT',
            lastTxId: null
        }));
        this.coordinatorState = 'INIT';
        this.crashed = false;
        this.currentTx = null;
        this.wal = [];
        this.seq = 1;
    }

    _appendWal(actor, state, message, txId = this.currentTx?.txId ?? null) {
        const entry = {
            seq: this.seq++,
            timestamp: new Date().toISOString().slice(11, 23),
            txId,
            actor,
            state,
            message
        };
        this.wal.push(entry);
        return { ...entry };
    }

    setShardVote(shardId, vote) {
        const normalized = String(vote || '').toUpperCase();
        if (!['READY', 'ABORT', 'TIMEOUT'].includes(normalized)) {
            throw new RangeError(`Invalid vote "${vote}". Expected READY, ABORT, or TIMEOUT.`);
        }
        const shard = this.shards.find((s) => s.id === shardId);
        if (!shard) {
            throw new ReferenceError(`Unknown participant shard: ${shardId}`);
        }
        shard.votePlan = normalized;
        return { ...shard };
    }

    beginTransaction(txId, ops) {
        if (!txId || typeof txId !== 'string') {
            throw new TypeError('Transaction ID must be a non-empty string.');
        }
        const normalizedOps = Array.isArray(ops)
            ? ops
            : typeof ops === 'string' && ops.trim()
                ? [ops.trim()]
                : ['Rebalance yield position'];

        this.currentTx = {
            txId: txId.trim(),
            ops: normalizedOps,
            votes: {},
            decision: null
        };
        this.crashed = false;
        this.coordinatorState = 'INIT';

        for (const shard of this.shards) {
            shard.state = 'INIT';
            shard.lastTxId = this.currentTx.txId;
        }

        this._appendWal(
            'COORDINATOR',
            'INIT',
            `BEGIN ${this.currentTx.txId} (${normalizedOps.length} op${normalizedOps.length === 1 ? '' : 's'})`,
            this.currentTx.txId
        );

        return {
            txId: this.currentTx.txId,
            state: this.coordinatorState,
            ops: [...normalizedOps]
        };
    }

    runPreparePhase() {
        if (!this.currentTx) {
            throw new Error('No active transaction. Call beginTransaction() first.');
        }
        if (this.crashed) {
            throw new Error('Coordinator is crashed. Call recoverFromWal() first.');
        }

        this.coordinatorState = 'PREPARED';
        this._appendWal('COORDINATOR', 'PREPARED', `PREPARE broadcast for ${this.currentTx.txId}`);

        const votes = {};
        for (const shard of this.shards) {
            const outcome = shard.votePlan;
            votes[shard.id] = outcome;
            if (outcome === 'READY') {
                shard.state = 'PREPARED';
                this._appendWal(shard.id, 'PREPARED', `VOTE_COMMIT (locked collateral on ${shard.pool})`);
            } else if (outcome === 'ABORT') {
                shard.state = 'ABORTED';
                this._appendWal(shard.id, 'ABORTED', `VOTE_ABORT (insufficient liquidity / slippage guard)`);
            } else {
                shard.state = 'ABORTED';
                this._appendWal(shard.id, 'ABORTED', `TIMEOUT waiting for PREPARE_ACK on ${shard.pool}`);
            }
        }

        this.currentTx.votes = votes;
        const allReady = Object.values(votes).every((v) => v === 'READY');

        return {
            txId: this.currentTx.txId,
            coordinatorState: this.coordinatorState,
            votes: { ...votes },
            allReady
        };
    }

    runCommitOrAbort() {
        if (!this.currentTx) {
            throw new Error('No active transaction. Call beginTransaction() first.');
        }
        if (this.crashed) {
            throw new Error('Coordinator is crashed. Call recoverFromWal() first.');
        }
        if (Object.keys(this.currentTx.votes).length === 0) {
            this.runPreparePhase();
        }

        const allReady = Object.values(this.currentTx.votes).every((v) => v === 'READY');
        const decision = allReady ? 'COMMITTED' : 'ABORTED';

        this.coordinatorState = decision;
        this.currentTx.decision = decision;
        this._appendWal(
            'COORDINATOR',
            decision,
            `GLOBAL_${decision === 'COMMITTED' ? 'COMMIT' : 'ABORT'} flushed to WAL`
        );

        for (const shard of this.shards) {
            shard.state = decision;
            const msg = decision === 'COMMITTED'
                ? `ACK_COMMIT (applied yield rebalance on ${shard.pool})`
                : `ACK_ABORT (released locks & rolled back ${shard.pool})`;
            this._appendWal(shard.id, decision, msg);
        }

        return {
            txId: this.currentTx.txId,
            decision,
            coordinatorState: this.coordinatorState,
            shards: this.shards.map((s) => ({ id: s.id, state: s.state, vote: this.currentTx.votes[s.id] }))
        };
    }

    simulateCoordinatorCrash() {
        if (!this.currentTx) {
            throw new Error('No active transaction to interrupt.');
        }
        this.crashed = true;
        this._appendWal(
            'COORDINATOR',
            this.coordinatorState,
            `CRASH simulated at state=${this.coordinatorState}`
        );
        return {
            txId: this.currentTx.txId,
            crashed: true,
            lastState: this.coordinatorState
        };
    }

    recoverFromWal() {
        if (!this.currentTx) {
            return { recovered: false, reason: 'No transaction in WAL.' };
        }

        const txId = this.currentTx.txId;
        const txLogs = this.wal.filter((entry) => entry.txId === txId && entry.actor === 'COORDINATOR');
        const hasGlobalCommit = txLogs.some((e) => e.state === 'COMMITTED');
        const hasGlobalAbort = txLogs.some((e) => e.state === 'ABORTED');

        let resolvedState;
        let action;

        if (hasGlobalCommit) {
            resolvedState = 'COMMITTED';
            action = 'REDO_COMMIT';
        } else if (hasGlobalAbort) {
            resolvedState = 'ABORTED';
            action = 'REDO_ABORT';
        } else {
            resolvedState = 'ABORTED';
            action = 'PRESUMED_ABORT';
        }

        this.crashed = false;
        this.coordinatorState = resolvedState;
        this.currentTx.decision = resolvedState;

        this._appendWal(
            'COORDINATOR',
            resolvedState,
            `RECOVER (${action}) for ${txId} from WAL`
        );

        for (const shard of this.shards) {
            shard.state = resolvedState;
            this._appendWal(
                shard.id,
                resolvedState,
                `RECOVERY_ACK -> ${resolvedState}`
            );
        }

        return {
            recovered: true,
            txId,
            action,
            decision: resolvedState,
            walEntries: this.wal.length
        };
    }

    getState() {
        return {
            coordinatorState: this.coordinatorState,
            crashed: this.crashed,
            currentTx: this.currentTx ? { ...this.currentTx, votes: { ...this.currentTx.votes } } : null,
            shards: this.shards.map((s) => ({ ...s })),
            wal: this.wal.map((e) => ({ ...e }))
        };
    }

    getWal() {
        return this.wal.map((e) => ({ ...e }));
    }

    reset() {
        this.coordinatorState = 'INIT';
        this.crashed = false;
        this.currentTx = null;
        this.wal = [];
        this.seq = 1;
        for (const shard of this.shards) {
            shard.state = 'INIT';
            shard.lastTxId = null;
            shard.votePlan = 'READY';
        }
    }
}

if (typeof document !== 'undefined') {
    const coordinator = new DefiYieldMatrixTwoPhaseCoordinator();

    const txIdInput = document.getElementById('tx-id-input');
    const payloadInput = document.getElementById('tx-payload-input');
    const beginBtn = document.getElementById('begin-btn');
    const prepareBtn = document.getElementById('prepare-btn');
    const decideBtn = document.getElementById('decide-btn');
    const crashBtn = document.getElementById('crash-btn');
    const recoverBtn = document.getElementById('recover-btn');
    const resetBtn = document.getElementById('reset-btn');
    const statusBanner = document.getElementById('status-banner');
    const coordCard = document.getElementById('coordinator-card');
    const coordStateBadge = document.getElementById('coordinator-state');
    const coordTxLabel = document.getElementById('coordinator-tx');
    const shardsGrid = document.getElementById('shards-grid');
    const walTimeline = document.getElementById('wal-timeline');
    const walCountEl = document.getElementById('wal-count');
    const phaseArrow1 = document.getElementById('phase-arrow-prepare');
    const phaseArrow2 = document.getElementById('phase-arrow-decide');

    const setStatus = (msg, tone = 'info') => {
        if (!statusBanner) return;
        statusBanner.textContent = msg;
        statusBanner.dataset.tone = tone;
    };

    const parseOps = (raw) => {
        const text = (raw || '').trim();
        if (!text) return ['Stake 25,000 USDC -> Lending Vault', 'Rebalance LP 60/40'];
        try {
            const parsed = JSON.parse(text);
            if (Array.isArray(parsed)) return parsed.map((item) => (typeof item === 'string' ? item : JSON.stringify(item)));
            if (parsed && Array.isArray(parsed.ops)) return parsed.ops.map((item) => (typeof item === 'string' ? item : JSON.stringify(item)));
            return [JSON.stringify(parsed)];
        } catch {
            return text.split('\n').map((line) => line.trim()).filter(Boolean);
        }
    };

    const renderStateBadge = (state, crashed = false) => {
        if (crashed) return '<span class="state-pill state-pill--crashed">CRASHED</span>';
        return `<span class="state-pill state-pill--${state.toLowerCase()}">${state}</span>`;
    };

    const renderAll = () => {
        const snapshot = coordinator.getState();

        if (coordCard) {
            coordCard.dataset.state = snapshot.crashed ? 'CRASHED' : snapshot.coordinatorState;
        }
        if (coordStateBadge) {
            coordStateBadge.innerHTML = renderStateBadge(snapshot.coordinatorState, snapshot.crashed);
        }
        if (coordTxLabel) {
            coordTxLabel.textContent = snapshot.currentTx ? snapshot.currentTx.txId : 'No active tx';
        }

        const hasTx = Boolean(snapshot.currentTx);
        const hasVotes = hasTx && Object.keys(snapshot.currentTx.votes).length > 0;
        const isDecided = hasTx && Boolean(snapshot.currentTx.decision);

        if (prepareBtn) prepareBtn.disabled = !hasTx || snapshot.crashed || hasVotes;
        if (decideBtn) decideBtn.disabled = !hasTx || snapshot.crashed || isDecided;
        if (crashBtn) crashBtn.disabled = !hasTx || snapshot.crashed;
        if (recoverBtn) recoverBtn.disabled = !hasTx || !snapshot.crashed;

        if (phaseArrow1) phaseArrow1.dataset.active = String(hasVotes || snapshot.coordinatorState === 'PREPARED' || isDecided);
        if (phaseArrow2) phaseArrow2.dataset.active = String(isDecided);

        if (shardsGrid) {
            shardsGrid.innerHTML = snapshot.shards
                .map((shard) => {
                    const voteButtons = ['READY', 'ABORT', 'TIMEOUT']
                        .map(
                            (v) => `
              <button
                type="button"
                class="vote-toggle ${shard.votePlan === v ? 'vote-toggle--active' : ''}"
                data-shard-id="${shard.id}"
                data-vote="${v}"
              >${v}</button>`
                        )
                        .join('');

                    return `
            <article class="state-card shard-card" data-state="${shard.state}">
              <div class="card-head">
                <div>
                  <div class="card-eyebrow">${shard.pool}</div>
                  <h3>${shard.name}</h3>
                </div>
                ${renderStateBadge(shard.state)}
              </div>
              <div class="shard-vote-row" role="group" aria-label="Vote toggle for ${shard.name}">
                ${voteButtons}
              </div>
              <div class="shard-meta">Last tx: ${shard.lastTxId || '—'}</div>
            </article>`;
                })
                .join('');
        }

        if (walCountEl) walCountEl.textContent = String(snapshot.wal.length);

        if (walTimeline) {
            if (snapshot.wal.length === 0) {
                walTimeline.innerHTML = '<li class="wal-empty">WAL is empty. Begin a yield rebalance transaction to record phase entries.</li>';
            } else {
                walTimeline.innerHTML = [...snapshot.wal]
                    .reverse()
                    .map(
                        (entry) => `
            <li class="wal-entry" data-state="${entry.state}">
              <div class="wal-meta">
                <span class="wal-seq">#${String(entry.seq).padStart(2, '0')}</span>
                <span class="wal-time">${entry.timestamp}</span>
                <span class="wal-actor">${entry.actor}</span>
                <span class="wal-state-chip wal-state-chip--${entry.state.toLowerCase()}">${entry.state}</span>
              </div>
              <div class="wal-message">${entry.message}</div>
            </li>`
                    )
                    .join('');
            }
        }
    };

    if (shardsGrid) {
        shardsGrid.addEventListener('click', (event) => {
            const btn = event.target.closest('.vote-toggle');
            if (!btn) return;
            const shardId = btn.dataset.shardId;
            const vote = btn.dataset.vote;
            coordinator.setShardVote(shardId, vote);
            setStatus(`Queued ${vote} vote for ${shardId}.`, vote === 'READY' ? 'info' : 'warn');
            renderAll();
        });
    }

    if (beginBtn) {
        beginBtn.addEventListener('click', () => {
            const txId = (txIdInput?.value || '').trim() || `TX-YIELD-${Math.floor(100 + Math.random() * 900)}`;
            const ops = parseOps(payloadInput?.value);
            coordinator.beginTransaction(txId, ops);
            setStatus(`Started ${txId} with ${ops.length} operation(s). Ready for Phase 1 (PREPARE).`, 'info');
            renderAll();
        });
    }

    if (prepareBtn) {
        prepareBtn.addEventListener('click', () => {
            const res = coordinator.runPreparePhase();
            setStatus(
                res.allReady
                    ? `Phase 1 complete for ${res.txId}: all shards voted READY.`
                    : `Phase 1 complete for ${res.txId}: at least one shard voted ABORT/TIMEOUT.`,
                res.allReady ? 'success' : 'warn'
            );
            renderAll();
        });
    }

    if (decideBtn) {
        decideBtn.addEventListener('click', () => {
            const res = coordinator.runCommitOrAbort();
            setStatus(
                `Phase 2 complete for ${res.txId}: global decision is ${res.decision}.`,
                res.decision === 'COMMITTED' ? 'success' : 'danger'
            );
            renderAll();
        });
    }

    if (crashBtn) {
        crashBtn.addEventListener('click', () => {
            const res = coordinator.simulateCoordinatorCrash();
            setStatus(`Coordinator crashed during ${res.txId} (last state: ${res.lastState}). Run WAL recovery.`, 'danger');
            renderAll();
        });
    }

    if (recoverBtn) {
        recoverBtn.addEventListener('click', () => {
            const res = coordinator.recoverFromWal();
            setStatus(`WAL recovery complete (${res.action}): ${res.txId} resolved to ${res.decision}.`, res.decision === 'COMMITTED' ? 'success' : 'warn');
            renderAll();
        });
    }

    if (resetBtn) {
        resetBtn.addEventListener('click', () => {
            coordinator.reset();
            setStatus('Coordinator, shards, and WAL reset to INIT.', 'info');
            renderAll();
        });
    }

    renderAll();
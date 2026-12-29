export class PetAdoptionHavenTwoPhaseCoordinator {
    constructor(participants = []) {
        const defaults = [
            { id: 'shard-kennel', name: 'Kennel Registry', vote: 'READY' },
            { id: 'shard-vet', name: 'Vet Clearance', vote: 'READY' },
            { id: 'shard-home', name: 'Foster & Home Check', vote: 'READY' }
        ];
        const source = participants.length ? participants : defaults;
        this.participants = source.map((p) => ({
            id: p.id,
            name: p.name,
            vote: p.vote || 'READY',
            state: 'INIT'
        }));
        this.coordinatorState = 'INIT';
        this.activeTx = null;
        this.crashed = false;
        this.wal = [];
        this.seq = 1;
    }

    _appendWal(phase, decision, detail) {
        const entry = {
            lsn: this.seq++,
            txId: this.activeTx ? this.activeTx.txId : 'N/A',
            phase,
            decision,
            detail,
            coordinatorState: this.coordinatorState,
            timestamp: new Date().toISOString().slice(11, 19)
        };
        this.wal.push(entry);
        return entry;
    }

    setParticipantVote(id, vote) {
        const allowed = new Set(['READY', 'ABORT', 'TIMEOUT']);
        if (!allowed.has(vote)) {
            throw new RangeError(`Unsupported vote: ${vote}`);
        }
        const shard = this.participants.find((p) => p.id === id);
        if (!shard) {
            throw new Error(`Participant shard not found: ${id}`);
        }
        shard.vote = vote;
        return { ...shard };
    }

    beginTransaction(txId, ops = []) {
        const normalizedId = String(txId || '').trim() || `ADOPT-${Date.now().toString().slice(-5)}`;
        const normalizedOps = Array.isArray(ops) ? ops : [String(ops)];
        this.crashed = false;
        this.activeTx = {
            txId: normalizedId,
            ops: normalizedOps,
            votes: {},
            finalDecision: null
        };
        this.coordinatorState = 'INIT';
        this.participants.forEach((p) => {
            p.state = 'INIT';
        });
        this._appendWal('BEGIN', 'PENDING', `Started ${normalizedId} with ${normalizedOps.length} op(s).`);
        return {
            txId: normalizedId,
            coordinatorState: this.coordinatorState,
            ops: [...normalizedOps]
        };
    }

    runPreparePhase() {
        if (!this.activeTx) {
            throw new Error('No active transaction. Call beginTransaction() first.');
        }
        if (this.crashed) {
            throw new Error('Coordinator is crashed. Recover from WAL before continuing.');
        }

        this.coordinatorState = 'PREPARED';
        const votes = {};
        let allReady = true;

        this.participants.forEach((p) => {
            votes[p.id] = p.vote;
            if (p.vote === 'READY') {
                p.state = 'PREPARED';
            } else {
                p.state = 'ABORTED';
                allReady = false;
            }
        });

        this.activeTx.votes = votes;
        const detail = this.participants.map((p) => `${p.id}=${p.vote}`).join(', ');
        this._appendWal('PREPARE', allReady ? 'ALL_READY' : 'VOTE_ABORT', detail);

        return {
            txId: this.activeTx.txId,
            coordinatorState: this.coordinatorState,
            allReady,
            votes: { ...votes }
        };
    }

    runCommitOrAbort() {
        if (!this.activeTx) {
            throw new Error('No active transaction. Call beginTransaction() first.');
        }
        if (this.crashed) {
            throw new Error('Coordinator is crashed. Recover from WAL before deciding.');
        }

        const voteValues = Object.values(this.activeTx.votes);
        if (voteValues.length === 0) {
            throw new Error('Prepare phase has not run yet.');
        }

        const shouldCommit = voteValues.every((v) => v === 'READY');
        const decision = shouldCommit ? 'COMMIT' : 'ABORT';
        const nextState = shouldCommit ? 'COMMITTED' : 'ABORTED';

        this.coordinatorState = nextState;
        this.activeTx.finalDecision = decision;

        this._appendWal('DECISION', decision, `Persisted ${decision} before broadcasting to shelter shards.`);

        this.participants.forEach((p) => {
            p.state = nextState;
        });

        this._appendWal('COMPLETE', nextState, `All ${this.participants.length} shard(s) acknowledged ${nextState}.`);

        return {
            txId: this.activeTx.txId,
            decision,
            coordinatorState: this.coordinatorState,
            participants: this.participants.map((p) => ({ ...p }))
        };
    }

    simulateCrash() {
        if (!this.activeTx) {
            throw new Error('No active transaction to interrupt.');
        }
        this.crashed = true;
        this._appendWal('CRASH', 'FAULT', `Coordinator halted during state ${this.coordinatorState}.`);
        return {
            crashed: true,
            coordinatorState: this.coordinatorState
        };
    }

    recoverFromWal() {
        if (!this.activeTx && this.wal.length === 0) {
            return {
                recovered: false,
                decision: 'NONE',
                coordinatorState: this.coordinatorState
            };
        }

        this.crashed = false;
        const latestTxId = this.activeTx ? this.activeTx.txId : this.wal[this.wal.length - 1].txId;
        const txLogs = this.wal.filter((entry) => entry.txId === latestTxId);
        const decisionLog = [...txLogs].reverse().find((entry) => entry.phase === 'DECISION');

        let resolvedDecision;
        let resolvedState;

        if (decisionLog && decisionLog.decision === 'COMMIT') {
            resolvedDecision = 'COMMIT';
            resolvedState = 'COMMITTED';
        } else {
            resolvedDecision = 'ABORT';
            resolvedState = 'ABORTED';
        }

        this.coordinatorState = resolvedState;
        if (this.activeTx) {
            this.activeTx.finalDecision = resolvedDecision;
        }
        this.participants.forEach((p) => {
            p.state = resolvedState;
        });

        this._appendWal(
            'RECOVERY',
            resolvedDecision,
            decisionLog
                ? `Replayed durable ${resolvedDecision} record and aligned all shelter shards.`
                : `No durable COMMIT record found; presumed ABORT and released kennel hold.`
        );

        return {
            recovered: true,
            txId: latestTxId,
            decision: resolvedDecision,
            coordinatorState: this.coordinatorState,
            participants: this.participants.map((p) => ({ ...p }))
        };
    }

    getState() {
        return {
            coordinatorState: this.coordinatorState,
            crashed: this.crashed,
            activeTx: this.activeTx ? { ...this.activeTx, votes: { ...this.activeTx.votes } } : null,
            participants: this.participants.map((p) => ({ ...p })),
            wal: this.wal.map((entry) => ({ ...entry }))
        };
    }
}

if (typeof document !== 'undefined') {
    const coordinator = new PetAdoptionHavenTwoPhaseCoordinator();

    const txIdInput = document.getElementById('tx-id-input');
    const txOpsInput = document.getElementById('tx-ops-input');
    const beginBtn = document.getElementById('begin-btn');
    const prepareBtn = document.getElementById('prepare-btn');
    const decideBtn = document.getElementById('decide-btn');
    const crashBtn = document.getElementById('crash-btn');
    const recoverBtn = document.getElementById('recover-btn');
    const coordinatorCard = document.getElementById('coordinator-card');
    const coordinatorStateEl = document.getElementById('coordinator-state');
    const coordinatorTxEl = document.getElementById('coordinator-tx');
    const participantGrid = document.getElementById('participant-grid');
    const walTimeline = document.getElementById('wal-timeline');
    const statusBanner = document.getElementById('status-banner');
    const phaseArrows = document.querySelectorAll('.phase-step');

    const setStatus = (text, tone = 'info') => {
        if (!statusBanner) return;
        statusBanner.textContent = text;
        statusBanner.dataset.tone = tone;
    };

    const renderState = () => {
        const state = coordinator.getState();

        if (coordinatorCard) {
            coordinatorCard.dataset.state = state.coordinatorState;
            coordinatorCard.classList.toggle('is-crashed', state.crashed);
        }
        if (coordinatorStateEl) {
            coordinatorStateEl.textContent = state.crashed
                ? `${state.coordinatorState} (CRASHED)`
                : state.coordinatorState;
        }
        if (coordinatorTxEl) {
            coordinatorTxEl.textContent = state.activeTx
                ? `${state.activeTx.txId} (${state.activeTx.ops.length} op${state.activeTx.ops.length === 1 ? '' : 's'})`
                : 'No active transaction';
        }

        phaseArrows.forEach((step) => {
            const target = step.dataset.phase;
            const active =
                (target === 'INIT' && state.coordinatorState === 'INIT') ||
                (target === 'PREPARED' && state.coordinatorState === 'PREPARED') ||
                (target === 'DECISION' && (state.coordinatorState === 'COMMITTED' || state.coordinatorState === 'ABORTED'));
            step.classList.toggle('is-active', active);
        });

        if (prepareBtn) {
            prepareBtn.disabled = !state.activeTx || state.crashed || state.coordinatorState !== 'INIT';
        }
        if (decideBtn) {
            decideBtn.disabled = !state.activeTx || state.crashed || state.coordinatorState !== 'PREPARED';
        }
        if (crashBtn) {
            crashBtn.disabled = !state.activeTx || state.crashed;
        }
        if (recoverBtn) {
            recoverBtn.disabled = !state.crashed;
        }

        if (participantGrid) {
            participantGrid.innerHTML = state.participants
                .map(
                    (p) => `
          <article class="state-card participant-card" data-state="${p.state}">
            <div class="card-top">
              <div>
                <div class="card-role">Participant Shard</div>
                <h3>${p.name}</h3>
                <span class="shard-id">${p.id}</span>
              </div>
              <span class="state-badge" data-state="${p.state}">${p.state}</span>
            </div>
            <div class="vote-toggles" role="group" aria-label="Vote for ${p.name}">
              ${['READY', 'ABORT', 'TIMEOUT']
                            .map(
                                (vote) => `
                  <button
                    type="button"
                    class="vote-btn ${p.vote === vote ? 'is-selected' : ''}"
                    data-shard-id="${p.id}"
                    data-vote="${vote}"
                    data-vote-type="${vote}"
                  >${vote}</button>`
                            )
                            .join('')}
            </div>
          </article>`
                )
                .join('');
        }

        if (walTimeline) {
            if (state.wal.length === 0) {
                walTimeline.innerHTML = '<div class="wal-empty">WAL is empty. Begin an adoption placement transaction.</div>';
            } else {
                walTimeline.innerHTML = [...state.wal]
                    .reverse()
                    .map(
                        (entry) => `
            <div class="wal-entry" data-phase="${entry.phase}">
              <div class="wal-lsn">LSN #${entry.lsn}</div>
              <div class="wal-body">
                <div class="wal-head">
                  <span class="wal-phase">${entry.phase}</span>
                  <span class="wal-decision">${entry.decision}</span>
                  <span class="wal-time">${entry.timestamp}</span>
                </div>
                <div class="wal-detail">${entry.detail}</div>
              </div>
            </div>`
                    )
                    .join('');
            }
        }
    };

    if (participantGrid) {
        participantGrid.addEventListener('click', (event) => {
            const btn = event.target.closest('.vote-btn');
            if (!btn) return;
            coordinator.setParticipantVote(btn.dataset.shardId, btn.dataset.vote);
            setStatus(`Set ${btn.dataset.shardId} vote to ${btn.dataset.vote}.`, 'info');
            renderState();
        });
    }

    if (beginBtn) {
        beginBtn.addEventListener('click', () => {
            const txId = txIdInput ? txIdInput.value : '';
            const rawOps = txOpsInput ? txOpsInput.value : '';
            const ops = rawOps
                .split('\n')
                .map((line) => line.trim())
                .filter(Boolean);
            const res = coordinator.beginTransaction(txId, ops);
            setStatus(`Transaction ${res.txId} initialized with ${res.ops.length} adoption operation(s).`, 'info');
            renderState();
        });
    }

    if (prepareBtn) {
        prepareBtn.addEventListener('click', () => {
            const res = coordinator.runPreparePhase();
            setStatus(
                res.allReady
                    ? `Phase 1 (PREPARE) complete: all shelter shards voted READY.`
                    : `Phase 1 (PREPARE) complete: at least one shard voted ABORT or timed out.`,
                res.allReady ? 'success' : 'warn'
            );
            renderState();
        });
    }

    if (decideBtn) {
        decideBtn.addEventListener('click', () => {
            const res = coordinator.runCommitOrAbort();
            setStatus(
                `Phase 2 complete: ${res.txId} ${res.coordinatorState}.`,
                res.coordinatorState === 'COMMITTED' ? 'success' : 'danger'
            );
            renderState();
        });
    }

    if (crashBtn) {
        crashBtn.addEventListener('click', () => {
            const res = coordinator.simulateCrash();
            setStatus(`Coordinator crashed in state ${res.coordinatorState}. Trigger WAL recovery to resolve.`, 'danger');
            renderState();
        });
    }

    if (recoverBtn) {
        recoverBtn.addEventListener('click', () => {
            const res = coordinator.recoverFromWal();
            setStatus(
                `WAL recovery complete for ${res.txId}: resolved to ${res.coordinatorState}.`,
                res.coordinatorState === 'COMMITTED' ? 'success' : 'warn'
            );
            renderState();
        });
    }

    coordinator.beginTransaction('ADOPT-2026-304', [
        'RESERVE pet:Milo-B12 -> applicant:449',
        'VERIFY vaccine_record:RABIES-OK',
        'ASSIGN home_check:APPROVED'
    ]);
    setStatus('Loaded adoption transaction ADOPT-2026-304. Toggle shard votes or run Phase 1 (PREPARE).', 'info');
    renderState();
}
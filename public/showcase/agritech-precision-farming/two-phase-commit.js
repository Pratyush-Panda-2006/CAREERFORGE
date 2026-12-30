const DEFAULT_PARTICIPANTS = [
    { id: 'shard-soil', name: 'Soil Telemetry Shard', vote: 'ready', state: 'INIT' },
    { id: 'shard-irrigation', name: 'Irrigation Valve Shard', vote: 'ready', state: 'INIT' },
    { id: 'shard-ledger', name: 'Harvest Ledger Shard', vote: 'ready', state: 'INIT' }
];

export class AgritechPrecisionFarmingTwoPhaseCoordinator {
    constructor(participants = DEFAULT_PARTICIPANTS) {
        this.coordinatorState = 'INIT';
        this.txId = null;
        this.ops = null;
        this.crashed = false;
        this.wal = [];
        this.participants = participants.map((p) => ({
            id: p.id,
            name: p.name,
            vote: p.vote || 'ready',
            state: 'INIT'
        }));
    }

    appendWal(record) {
        const entry = {
            lsn: this.wal.length + 1,
            timestamp: new Date().toISOString(),
            ...record
        };
        this.wal.push(entry);
        return entry;
    }

    setParticipantVote(shardId, vote) {
        const allowed = ['ready', 'abort', 'timeout'];
        if (!allowed.includes(vote)) {
            throw new Error(`Invalid vote "${vote}". Expected ready, abort, or timeout.`);
        }
        const shard = this.participants.find((p) => p.id === shardId);
        if (!shard) {
            throw new Error(`Participant shard "${shardId}" not found.`);
        }
        shard.vote = vote;
        return shard;
    }

    beginTransaction(txId, ops) {
        const cleanId = String(txId || '').trim() || `tx-${Date.now()}`;
        this.txId = cleanId;
        this.ops = ops;
        this.crashed = false;
        this.coordinatorState = 'INIT';
        this.participants.forEach((p) => {
            p.state = 'INIT';
        });

        this.appendWal({
            phase: 'BEGIN',
            txId: this.txId,
            state: 'INIT',
            detail: `Started transaction ${this.txId}`
        });

        return {
            txId: this.txId,
            state: this.coordinatorState,
            ops: this.ops
        };
    }

    runPreparePhase() {
        if (!this.txId) {
            throw new Error('No active transaction. Call beginTransaction() first.');
        }
        if (this.crashed) {
            throw new Error('Coordinator is crashed. Recover from WAL before continuing.');
        }

        this.coordinatorState = 'PREPARED';
        const votes = [];

        this.participants.forEach((p) => {
            if (p.vote === 'ready') {
                p.state = 'PREPARED';
            } else {
                p.state = 'ABORTED';
            }
            votes.push({ shardId: p.id, vote: p.vote, state: p.state });
            this.appendWal({
                phase: 'PREPARE_VOTE',
                txId: this.txId,
                shardId: p.id,
                state: p.state,
                detail: `${p.name} responded ${p.vote.toUpperCase()}`
            });
        });

        const allReady = votes.every((v) => v.vote === 'ready');
        this.appendWal({
            phase: 'PREPARE_DONE',
            txId: this.txId,
            state: allReady ? 'PREPARED' : 'ABORTED',
            detail: allReady
                ? 'Unanimous READY received; ready to commit.'
                : 'At least one shard aborted or timed out; decision will ABORT.'
        });

        return { allReady, votes };
    }

    runCommitOrAbort() {
        if (!this.txId) {
            throw new Error('No active transaction. Call beginTransaction() first.');
        }
        if (this.crashed) {
            throw new Error('Coordinator is crashed. Recover from WAL before continuing.');
        }

        const allPrepared = this.participants.every((p) => p.state === 'PREPARED');
        const decision = allPrepared ? 'COMMITTED' : 'ABORTED';

        this.coordinatorState = decision;
        this.appendWal({
            phase: 'DECISION',
            txId: this.txId,
            state: decision,
            detail: `Coordinator logged global decision: ${decision}`
        });

        this.participants.forEach((p) => {
            p.state = decision;
            this.appendWal({
                phase: decision === 'COMMITTED' ? 'COMMIT_ACK' : 'ABORT_ACK',
                txId: this.txId,
                shardId: p.id,
                state: p.state,
                detail: `${p.name} acknowledged ${decision}`
            });
        });

        return {
            txId: this.txId,
            decision,
            participants: this.participants.map((p) => ({ id: p.id, state: p.state }))
        };
    }

    simulateCrash() {
        this.crashed = true;
        this.appendWal({
            phase: 'CRASH',
            txId: this.txId || 'N/A',
            state: 'CRASHED',
            detail: 'Coordinator process crashed unexpectedly; volatile state lost.'
        });
    }

    recoverFromWal() {
        this.crashed = false;
        if (!this.wal.length) {
            this.coordinatorState = 'INIT';
            return { recoveredState: 'INIT', action: 'No WAL records found.' };
        }

        const lastDecision = [...this.wal].reverse().find(
            (entry) => entry.phase === 'DECISION' && entry.txId === this.txId
        );

        if (lastDecision && lastDecision.state === 'COMMITTED') {
            this.coordinatorState = 'COMMITTED';
            this.participants.forEach((p) => { p.state = 'COMMITTED'; });
            this.appendWal({
                phase: 'RECOVERY',
                txId: this.txId,
                state: 'COMMITTED',
                detail: 'Replayed COMMIT decision from WAL; ensured all shards committed.'
            });
            return { recoveredState: 'COMMITTED', action: 'Replayed COMMITTED decision.' };
        }

        this.coordinatorState = 'ABORTED';
        this.participants.forEach((p) => { p.state = 'ABORTED'; });
        this.appendWal({
            phase: 'RECOVERY',
            txId: this.txId || 'N/A',
            state: 'ABORTED',
            detail: 'No durable COMMIT found in WAL; rolled back all participants to ABORTED.'
        });
        return { recoveredState: 'ABORTED', action: 'Aborted uncommitted transaction from WAL.' };
    }
}

if (typeof document !== 'undefined') {
    const coordinator = new AgritechPrecisionFarmingTwoPhaseCoordinator();

    const txIdInput = document.getElementById('tx-id-input');
    const payloadInput = document.getElementById('tx-payload-input');
    const coordStateEl = document.getElementById('coordinator-state');
    const coordCardEl = document.getElementById('coordinator-card');
    const shardsRoot = document.getElementById('participants-grid');
    const walTimeline = document.getElementById('wal-timeline');
    const beginBtn = document.getElementById('begin-btn');
    const prepareBtn = document.getElementById('prepare-btn');
    const decideBtn = document.getElementById('decide-btn');
    const crashBtn = document.getElementById('crash-btn');
    const recoverBtn = document.getElementById('recover-btn');
    const statusLine = document.getElementById('status-line');

    const arrows = {
        phase1: document.getElementById('arrow-phase-1'),
        phase2: document.getElementById('arrow-phase-2')
    };

    const setStatus = (msg, isError = false) => {
        statusLine.textContent = msg;
        statusLine.className = `status-line ${isError ? 'is-error' : ''}`;
    };

    const renderState = () => {
        const cState = coordinator.crashed ? 'CRASHED' : coordinator.coordinatorState;
        coordStateEl.textContent = cState;
        coordCardEl.dataset.state = cState.toLowerCase();

        arrows.phase1.classList.toggle('is-active', cState === 'PREPARED' || cState === 'COMMITTED' || cState === 'ABORTED');
        arrows.phase2.classList.toggle('is-active', cState === 'COMMITTED' || cState === 'ABORTED');

        shardsRoot.innerHTML = '';
        coordinator.participants.forEach((p) => {
            const card = document.createElement('article');
            card.className = 'participant-card';
            card.dataset.state = p.state.toLowerCase();

            const head = document.createElement('div');
            head.className = 'participant-head';

            const title = document.createElement('h3');
            title.textContent = p.name;

            const statePill = document.createElement('span');
            statePill.className = 'state-pill';
            statePill.dataset.state = p.state.toLowerCase();
            statePill.textContent = p.state;

            head.append(title, statePill);

            const idText = document.createElement('code');
            idText.className = 'shard-id';
            idText.textContent = p.id;

            const voteGroup = document.createElement('div');
            voteGroup.className = 'vote-group';
            voteGroup.setAttribute('role', 'group');
            voteGroup.setAttribute('aria-label', `${p.name} vote`);

            ['ready', 'abort', 'timeout'].forEach((voteVal) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = `vote-btn vote-${voteVal} ${p.vote === voteVal ? 'is-selected' : ''}`;
                btn.textContent = voteVal.charAt(0).toUpperCase() + voteVal.slice(1);
                btn.addEventListener('click', () => {
                    coordinator.setParticipantVote(p.id, voteVal);
                    renderState();
                });
                voteGroup.appendChild(btn);
            });

            card.append(head, idText, voteGroup);
            shardsRoot.appendChild(card);
        });

        walTimeline.innerHTML = '';
        if (!coordinator.wal.length) {
            const empty = document.createElement('li');
            empty.className = 'wal-empty';
            empty.textContent = 'No Write-Ahead Log entries yet. Click Begin Transaction to start.';
            walTimeline.appendChild(empty);
        } else {
            [...coordinator.wal].reverse().forEach((entry) => {
                const li = document.createElement('li');
                li.className = 'wal-entry';
                li.dataset.state = entry.state.toLowerCase();

                const lsn = document.createElement('span');
                lsn.className = 'wal-lsn';
                lsn.textContent = `LSN ${entry.lsn}`;

                const phase = document.createElement('span');
                phase.className = 'wal-phase';
                phase.textContent = entry.phase;

                const detail = document.createElement('span');
                detail.className = 'wal-detail';
                detail.textContent = entry.detail;

                li.append(lsn, phase, detail);
                walTimeline.appendChild(li);
            });
        }

        prepareBtn.disabled = !coordinator.txId || coordinator.crashed;
        decideBtn.disabled = !coordinator.txId || coordinator.crashed || coordinator.coordinatorState !== 'PREPARED';
        recoverBtn.disabled = !coordinator.crashed;
    };

    beginBtn.addEventListener('click', () => {
        try {
            const ops = JSON.parse(payloadInput.value);
            coordinator.beginTransaction(txIdInput.value, ops);
            setStatus(`Transaction ${coordinator.txId} initialized. Run Phase 1 (Prepare).`);
            renderState();
        } catch (err) {
            setStatus(`Invalid JSON payload: ${err.message}`, true);
        }
    });

    prepareBtn.addEventListener('click', () => {
        try {
            const res = coordinator.runPreparePhase();
            setStatus(res.allReady
                ? 'All shards voted READY. Proceed to Commit/Abort phase.'
                : 'One or more shards voted ABORT/TIMEOUT. Decision will roll back.');
            renderState();
        } catch (err) {
            setStatus(err.message, true);
        }
    });

    decideBtn.addEventListener('click', () => {
        try {
            const res = coordinator.runCommitOrAbort();
            setStatus(`Transaction ${res.txId} finalized with global state: ${res.decision}.`);
            renderState();
        } catch (err) {
            setStatus(err.message, true);
        }
    });

    crashBtn.addEventListener('click', () => {
        coordinator.simulateCrash();
        setStatus('Coordinator crashed! Click Recover from WAL to restore durability.', true);
        renderState();
    });

    recoverBtn.addEventListener('click', () => {
        const res = coordinator.recoverFromWal();
        setStatus(`WAL Recovery complete → ${res.recoveredState} (${res.action})`);
        renderState();
    });

    renderState();
}
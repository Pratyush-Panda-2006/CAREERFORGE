const formatMs = (ms) => {
    const safe = Math.max(0, Math.floor(ms));
    const hours = Math.floor(safe / 3600000);
    const minutes = Math.floor((safe % 3600000) / 60000);
    const seconds = Math.floor((safe % 60000) / 1000);
    const centiseconds = Math.floor((safe % 1000) / 10);

    const hh = String(hours).padStart(2, '0');
    const mm = String(minutes).padStart(2, '0');
    const ss = String(seconds).padStart(2, '0');
    const cs = String(centiseconds).padStart(2, '0');
    return hours > 0 ? `${hh}:${mm}:${ss}.${cs}` : `${mm}:${ss}.${cs}`;
};

const getMonotonicNow = () => (
    typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? performance.now()
        : Date.now()
);

export class SupplyChainLogisticsLapStopwatch {
    constructor(nowFn = getMonotonicNow) {
        this.nowFn = nowFn;
        this.running = false;
        this.startedAt = 0;
        this.accumulatedMs = 0;
        this.lastLapElapsedMs = 0;
        this.laps = [];
    }

    getElapsedMs() {
        if (!this.running) {
            return this.accumulatedMs;
        }
        return this.accumulatedMs + Math.max(0, this.nowFn() - this.startedAt);
    }

    start() {
        if (this.running) {
            return false;
        }
        this.startedAt = this.nowFn();
        this.running = true;
        return true;
    }

    pause() {
        if (!this.running) {
            return false;
        }
        this.accumulatedMs = this.getElapsedMs();
        this.startedAt = 0;
        this.running = false;
        return true;
    }

    recordLap() {
        const totalMs = this.getElapsedMs();
        if (totalMs <= 0 && this.laps.length === 0) {
            return null;
        }
        const splitMs = Math.max(0, totalMs - this.lastLapElapsedMs);
        this.lastLapElapsedMs = totalMs;

        const lap = {
            index: this.laps.length + 1,
            splitMs,
            totalMs
        };
        this.laps.push(lap);
        return lap;
    }

    reset() {
        this.running = false;
        this.startedAt = 0;
        this.accumulatedMs = 0;
        this.lastLapElapsedMs = 0;
        this.laps = [];
    }

    getLapStats() {
        if (!this.laps.length) {
            return {
                count: 0,
                fastestIndex: null,
                slowestIndex: null,
                fastestMs: null,
                slowestMs: null,
                averageMs: null
            };
        }

        let fastest = this.laps[0];
        let slowest = this.laps[0];
        let sum = 0;

        for (const lap of this.laps) {
            sum += lap.splitMs;
            if (lap.splitMs < fastest.splitMs) fastest = lap;
            if (lap.splitMs > slowest.splitMs) slowest = lap;
        }

        const distinct = this.laps.length > 1 && fastest.splitMs !== slowest.splitMs;

        return {
            count: this.laps.length,
            fastestIndex: distinct ? fastest.index : null,
            slowestIndex: distinct ? slowest.index : null,
            fastestMs: fastest.splitMs,
            slowestMs: slowest.splitMs,
            averageMs: Math.round(sum / this.laps.length)
        };
    }
}

if (typeof document !== 'undefined') {
    const stopwatch = new SupplyChainLogisticsLapStopwatch();

    const timerDisplay = document.getElementById('timer-display');
    const lapPreview = document.getElementById('current-lap-display');
    const stateBadge = document.getElementById('timer-state-badge');
    const startBtn = document.getElementById('start-btn');
    const pauseBtn = document.getElementById('pause-btn');
    const lapBtn = document.getElementById('lap-btn');
    const resetBtn = document.getElementById('reset-btn');
    const lapCountEl = document.getElementById('stat-lap-count');
    const fastestEl = document.getElementById('stat-fastest');
    const slowestEl = document.getElementById('stat-slowest');
    const avgEl = document.getElementById('stat-average');
    const lapTableBody = document.getElementById('lap-table-body');

    let rafId = null;

    const updateControls = () => {
        startBtn.disabled = stopwatch.running;
        pauseBtn.disabled = !stopwatch.running;
        lapBtn.disabled = !stopwatch.running && stopwatch.getElapsedMs() === 0;
        resetBtn.disabled = stopwatch.getElapsedMs() === 0 && stopwatch.laps.length === 0;

        if (stopwatch.running) {
            stateBadge.textContent = 'RUNNING';
            stateBadge.className = 'state-pill is-running';
        } else if (stopwatch.getElapsedMs() > 0) {
            stateBadge.textContent = 'PAUSED';
            stateBadge.className = 'state-pill is-paused';
        } else {
            stateBadge.textContent = 'READY';
            stateBadge.className = 'state-pill is-ready';
        }
    };

    const renderFrame = () => {
        const total = stopwatch.getElapsedMs();
        const currentSplit = Math.max(0, total - stopwatch.lastLapElapsedMs);
        timerDisplay.textContent = formatMs(total);
        lapPreview.textContent = `Current split: ${formatMs(currentSplit)}`;
        if (stopwatch.running) {
            rafId = requestAnimationFrame(renderFrame);
        }
    };

    const renderLaps = () => {
        const stats = stopwatch.getLapStats();
        lapCountEl.textContent = String(stats.count);
        fastestEl.textContent = stats.fastestMs !== null ? formatMs(stats.fastestMs) : '—';
        slowestEl.textContent = stats.slowestMs !== null ? formatMs(stats.slowestMs) : '—';
        avgEl.textContent = stats.averageMs !== null ? formatMs(stats.averageMs) : '—';

        lapTableBody.innerHTML = '';

        if (!stopwatch.laps.length) {
            const tr = document.createElement('tr');
            const td = document.createElement('td');
            td.colSpan = 4;
            td.className = 'empty-row';
            td.textContent = 'Start the timer and press Lap to log loading or dispatch splits.';
            tr.appendChild(td);
            lapTableBody.appendChild(tr);
            return;
        }

        const ordered = [...stopwatch.laps].reverse();
        ordered.forEach((lap) => {
            const tr = document.createElement('tr');

            const indexTd = document.createElement('td');
            indexTd.className = 'mono-num';
            indexTd.textContent = `Lap ${String(lap.index).padStart(2, '0')}`;

            const splitTd = document.createElement('td');
            splitTd.className = 'mono-num split-cell';
            splitTd.textContent = formatMs(lap.splitMs);

            const totalTd = document.createElement('td');
            totalTd.className = 'mono-num total-cell';
            totalTd.textContent = formatMs(lap.totalMs);

            const badgeTd = document.createElement('td');
            if (lap.index === stats.fastestIndex) {
                const badge = document.createElement('span');
                badge.className = 'lap-badge is-fastest';
                badge.textContent = 'Fastest';
                badgeTd.appendChild(badge);
            } else if (lap.index === stats.slowestIndex) {
                const badge = document.createElement('span');
                badge.className = 'lap-badge is-slowest';
                badge.textContent = 'Slowest';
                badgeTd.appendChild(badge);
            } else {
                const dash = document.createElement('span');
                dash.className = 'muted-dash';
                dash.textContent = '—';
                badgeTd.appendChild(dash);
            }

            tr.append(indexTd, splitTd, totalTd, badgeTd);
            lapTableBody.appendChild(tr);
        });
    };

    startBtn.addEventListener('click', () => {
        if (stopwatch.start()) {
            updateControls();
            renderFrame();
        }
    });

    pauseBtn.addEventListener('click', () => {
        if (stopwatch.pause()) {
            if (rafId !== null) {
                cancelAnimationFrame(rafId);
                rafId = null;
            }
            updateControls();
            renderFrame();
        }
    });

    lapBtn.addEventListener('click', () => {
        if (stopwatch.recordLap()) {
            renderLaps();
            updateControls();
        }
    });

    resetBtn.addEventListener('click', () => {
        if (rafId !== null) {
            cancelAnimationFrame(rafId);
            rafId = null;
        }
        stopwatch.reset();
        renderFrame();
        renderLaps();
        updateControls();
    });

    renderFrame();
    renderLaps();
    updateControls();
}
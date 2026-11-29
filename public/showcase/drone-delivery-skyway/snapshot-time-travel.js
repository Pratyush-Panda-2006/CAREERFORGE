function deepClone(value) {
    if (typeof structuredClone === 'function') {
        return structuredClone(value);
    }
    return JSON.parse(JSON.stringify(value));
}

function escapeHtml(value) {
    return String(value)
        .replaceAll('&', '&')
        .replaceAll('<', '<')
        .replaceAll('>', '>')
        .replaceAll('"', '"')
        .replaceAll("'", ''');
}

export class DroneDeliverySkywayTimeTravelStore {
    constructor(initialState = null, initialLabel = 'Initial Skyway Telemetry') {
        this.history = [];
        this.currentIndex = -1;

        if (initialState !== null && initialState !== undefined) {
            this.commitSnapshot(initialState, initialLabel);
        }
    }

    get currentSnapshot() {
        if (this.currentIndex < 0 || this.currentIndex >= this.history.length) {
            return null;
        }
        return this.history[this.currentIndex];
    }

    get length() {
        return this.history.length;
    }

    commitSnapshot(state, label = 'Snapshot') {
        if (this.currentIndex < this.history.length - 1) {
            this.history = this.history.slice(0, this.currentIndex + 1);
        }

        const snapshot = {
            index: this.history.length,
            label: String(label || `Snapshot ${this.history.length + 1}`),
            timestamp: new Date().toISOString(),
            state: deepClone(state),
        };

        this.history.push(snapshot);
        this.currentIndex = this.history.length - 1;
        return deepClone(snapshot);
    }

    stepTo(index) {
        if (this.history.length === 0) return null;
        const numericIndex = Number(index);
        if (!Number.isInteger(numericIndex) || numericIndex < 0 || numericIndex >= this.history.length) {
            throw new RangeError(`Snapshot index ${index} is out of bounds.`);
        }
        this.currentIndex = numericIndex;
        return deepClone(this.currentSnapshot);
    }

    undo() {
        if (this.currentIndex <= 0) return null;
        return this.stepTo(this.currentIndex - 1);
    }

    redo() {
        if (this.currentIndex >= this.history.length - 1) return null;
        return this.stepTo(this.currentIndex + 1);
    }

    computeDiff(targetIndex = this.currentIndex) {
        if (targetIndex < 0 || targetIndex >= this.history.length) {
            return [];
        }
        const currState = this.history[targetIndex].state || {};
        const prevState = targetIndex > 0 ? this.history[targetIndex - 1].state || {} : {};
        const keys = new Set([...Object.keys(prevState), ...Object.keys(currState)]);
        const diffs = [];

        for (const key of keys) {
            const hasPrev = Object.prototype.hasOwnProperty.call(prevState, key);
            const hasCurr = Object.prototype.hasOwnProperty.call(currState, key);
            const prevVal = prevState[key];
            const currVal = currState[key];

            if (!hasPrev && hasCurr) {
                diffs.push({ key, type: 'added', before: undefined, after: currVal });
            } else if (hasPrev && !hasCurr) {
                diffs.push({ key, type: 'removed', before: prevVal, after: undefined });
            } else if (JSON.stringify(prevVal) !== JSON.stringify(currVal)) {
                diffs.push({ key, type: 'changed', before: prevVal, after: currVal });
            }
        }

        return diffs;
    }

    exportHistory() {
        return JSON.stringify(
            {
                currentIndex: this.currentIndex,
                totalSnapshots: this.history.length,
                snapshots: this.history,
            },
            null,
            2
        );
    }
}

if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', () => {
        const scrubberEl = document.getElementById('timeline-scrubber');
        const ticksEl = document.getElementById('scrubber-ticks');
        const cursorEl = document.getElementById('frame-cursor');
        const frameLabelEl = document.getElementById('frame-label');
        const frameCounterEl = document.getElementById('frame-counter');
        const playPauseBtn = document.getElementById('play-pause-btn');
        const stepBackBtn = document.getElementById('step-back-btn');
        const stepForwardBtn = document.getElementById('step-forward-btn');
        const exportBtn = document.getElementById('export-json-btn');
        const diffInspectorEl = document.getElementById('diff-inspector');
        const statePreviewEl = document.getElementById('state-preview');
        const actionBarEl = document.getElementById('skyway-actions');

        if (!scrubberEl || !diffInspectorEl) return;

        const store = new DroneDeliverySkywayTimeTravelStore(
            {
                corridorId: 'SKY-WEST-04',
                altitudeMeters: 95,
                airspeedKnots: 34,
                batteryPct: 92,
                payloadLocked: true,
            },
            'Takeoff Clearance'
        );

        store.commitSnapshot(
            {
                corridorId: 'SKY-WEST-04',
                altitudeMeters: 120,
                airspeedKnots: 42,
                batteryPct: 86,
                payloadLocked: true,
            },
            'Climb to Cruise Corridor'
        );

        store.commitSnapshot(
            {
                corridorId: 'SKY-HUB-09',
                altitudeMeters: 45,
                airspeedKnots: 12,
                batteryPct: 79,
                payloadLocked: false,
                dropZoneCleared: true,
            },
            'Hover & Release Payload'
        );

        let playTimer = null;

        function stopPlayback() {
            if (playTimer !== null) {
                clearInterval(playTimer);
                playTimer = null;
            }
            if (playPauseBtn) playPauseBtn.textContent = 'Play Timeline';
        }

        function render() {
            const total = store.length;
            const idx = store.currentIndex;
            const snap = store.currentSnapshot;

            scrubberEl.min = '0';
            scrubberEl.max = String(Math.max(0, total - 1));
            scrubberEl.value = String(idx);

            const pct = total > 1 ? (idx / (total - 1)) * 100 : 0;
            if (cursorEl) {
                cursorEl.style.left = `${pct}%`;
            }

            if (ticksEl) {
                ticksEl.innerHTML = store.history
                    .map(
                        (item, i) => `
            <button
              type="button"
              class="tick-mark ${i === idx ? 'is-current' : ''}"
              data-step="${i}"
              title="${escapeHtml(item.label)}"
              style="left: ${total > 1 ? (i / (total - 1)) * 100 : 0}%"
            >
              <span>#${i}</span>
            </button>`
                    )
                    .join('');
            }

            if (frameLabelEl) frameLabelEl.textContent = snap ? snap.label : 'Empty';
            if (frameCounterEl) frameCounterEl.textContent = `Frame ${idx + 1} / ${total}`;

            if (stepBackBtn) stepBackBtn.disabled = idx <= 0;
            if (stepForwardBtn) stepForwardBtn.disabled = idx >= total - 1;

            if (statePreviewEl) {
                statePreviewEl.textContent = snap ? JSON.stringify(snap.state, null, 2) : '{}';
            }

            const diffs = store.computeDiff(idx);
            if (diffs.length === 0) {
                diffInspectorEl.innerHTML = '<li class="diff-empty">No telemetry changes from previous frame.</li>';
            } else {
                diffInspectorEl.innerHTML = diffs
                    .map((diff) => {
                        if (diff.type === 'added') {
                            return `
                <li class="diff-row">
                  <span class="diff-key">${escapeHtml(diff.key)}</span>
                  <span class="diff-badge diff-badge--added">+ ${escapeHtml(JSON.stringify(diff.after))}</span>
                </li>`;
                        }
                        if (diff.type === 'removed') {
                            return `
                <li class="diff-row">
                  <span class="diff-key">${escapeHtml(diff.key)}</span>
                  <span class="diff-badge diff-badge--removed">- ${escapeHtml(JSON.stringify(diff.before))}</span>
                </li>`;
                        }
                        return `
              <li class="diff-row">
                <span class="diff-key">${escapeHtml(diff.key)}</span>
                <div class="diff-values">
                  <span class="diff-badge diff-badge--removed">- ${escapeHtml(JSON.stringify(diff.before))}</span>
                  <span class="diff-badge diff-badge--added">+ ${escapeHtml(JSON.stringify(diff.after))}</span>
                </div>
              </li>`;
                    })
                    .join('');
            }
        }

        scrubberEl.addEventListener('input', () => {
            stopPlayback();
            store.stepTo(Number(scrubberEl.value));
            render();
        });

        ticksEl?.addEventListener('click', (event) => {
            const btn = event.target.closest('button[data-step]');
            if (!btn) return;
            stopPlayback();
            store.stepTo(Number(btn.dataset.step));
            render();
        });

        stepBackBtn?.addEventListener('click', () => {
            stopPlayback();
            store.undo();
            render();
        });

        stepForwardBtn?.addEventListener('click', () => {
            stopPlayback();
            store.redo();
            render();
        });

        playPauseBtn?.addEventListener('click', () => {
            if (playTimer !== null) {
                stopPlayback();
                return;
            }
            if (store.currentIndex >= store.length - 1) {
                store.stepTo(0);
                render();
            }
            playPauseBtn.textContent = 'Pause Timeline';
            playTimer = setInterval(() => {
                if (store.currentIndex >= store.length - 1) {
                    stopPlayback();
                    return;
                }
                store.redo();
                render();
            }, 1100);
        });

        actionBarEl?.addEventListener('click', (event) => {
            const btn = event.target.closest('button[data-mutation]');
            if (!btn || !store.currentSnapshot) return;
            stopPlayback();

            const nextState = deepClone(store.currentSnapshot.state);
            const mutation = btn.dataset.mutation;
            let label = 'Telemetry Update';

            if (mutation === 'climb') {
                nextState.altitudeMeters = (nextState.altitudeMeters || 50) + 20;
                nextState.batteryPct = Math.max(0, (nextState.batteryPct || 100) - 3);
                label = `Climb -> ${nextState.altitudeMeters}m`;
            } else if (mutation === 'payload') {
                nextState.payloadLocked = !nextState.payloadLocked;
                label = nextState.payloadLocked ? 'Lock Cargo Bay' : 'Release Cargo Bay';
            } else if (mutation === 'rtb') {
                nextState.corridorId = 'SKY-BASE-01';
                nextState.airspeedKnots = 38;
                label = 'Return to Base Corridor';
            }

            store.commitSnapshot(nextState, label);
            render();
        });

        exportBtn?.addEventListener('click', () => {
            const json = store.exportHistory();
            const blob = new Blob([json], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const anchor = document.createElement('a');
            anchor.href = url;
            anchor.download = 'drone-delivery-skyway-history.json';
            anchor.click();
            URL.revokeObjectURL(url);
        });

        render();
    });
}
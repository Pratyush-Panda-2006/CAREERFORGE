export class WeatherRadarAtlasTimeTravelStore {
    constructor() {
        this.snapshots = [];
        this.currentIndex = -1;
        this.playInterval = null;
        this.isPlaying = false;
        this.playSpeed = 500; // ms per step
    }

    /**
     * Capture a serializable state snapshot with a label.
     * The state is deep-cloned via structuredClone to guarantee immutability;
     * the internal snapshot array is truncated forward from the new index
     * so that subsequent undo/redo follows a linear history.
     * Note: call as commitSnapshot(label, state) to match the test pattern.
     */
    commitSnapshot(label, state) {
        const cloned = structuredClone(state);
        // Truncate forward history: new commit discards any future steps
        this.snapshots = this.snapshots.slice(0, this.currentIndex + 1);
        const entry = {
            index: this.snapshots.length,
            label,
            state: cloned,
            timestamp: Date.now(),
        };
        this.snapshots.push(entry);
        this.currentIndex = this.snapshots.length - 1;
        return entry;
    }

    /**
     * Jump to a specific step index.
     * Returns { state } with a deep-cloned snapshot state at the given index.
     * Throws RangeError if the index is out of bounds.
     */
    stepTo(index) {
        if (!Number.isInteger(index) || index < 0 || index >= this.snapshots.length) {
            throw new RangeError(`Step index ${index} out of bounds.`);
        }
        this.currentIndex = index;
        return { state: structuredClone(this.snapshots[index].state) };
    }

    /**
     * Move one step backward (undo).
     * Returns the state of the previous step, or null if at the beginning.
     */
    undo() {
        if (this.currentIndex > 0) {
            this.currentIndex--;
            return structuredClone(this.snapshots[this.currentIndex].state);
        }
        return null;
    }

    /**
     * Move one step forward (redo).
     * Returns the state of the next step, or null if at the end.
     */
    redo() {
        if (this.currentIndex < this.snapshots.length - 1) {
            this.currentIndex++;
            return structuredClone(this.snapshots[this.currentIndex].state);
        }
        return null;
    }

    /**
     * Export the entire replay history as a JSON string.
     * The payload is a plain object suitable for JSON.stringify and later
     * importHistory().
     */
    exportHistory() {
        return JSON.stringify({
            currentIndex: this.currentIndex,
            snapshots: this.snapshots.map((s) => ({
                index: s.index,
                label: s.label,
                state: s.state,
                timestamp: s.timestamp,
            })),
        }, null, 2);
    }

    /**
     * Import replay history from a JSON string produced by exportHistory().
     * Replaces the current state entirely.
     */
    importHistory(json) {
        const data = JSON.parse(json);
        this.snapshots = data.snapshots.map((s, i) => ({
            index: i,
            label: s.label,
            state: structuredClone(s.state),
            timestamp: s.timestamp,
        }));
        this.currentIndex = data.currentIndex;
    }

    /**
     * Start playback — the scrubber advances automatically at playSpeed intervals.
     * Caller is responsible for invoking render() after play/stop, and for
     * wiring btn-play/btn-pause visibility if desired.
     */
    play() {
        if (this.isPlaying || this.snapshots.length < 2) return;
        this.isPlaying = true;
        this.playInterval = setInterval(() => {
            const next = this.currentIndex + 1;
            if (next >= this.snapshots.length) {
                this.stop();
                return;
            }
            this.stepTo(next);
        }, this.playSpeed);
    }

    stop() {
        this.isPlaying = false;
        clearInterval(this.playInterval);
        this.playInterval = null;
    }
}

/* -------------------------------------------------------------------------- */
/*                          Browser UI wiring (DOM)                         */
/* -------------------------------------------------------------------------- */

if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', () => {
        const store = new WeatherRadarAtlasTimeTravelStore();

        const scrubber = document.getElementById('scrubber');
        const ticksContainer = document.getElementById('ticks');
        const diffView = document.getElementById('diff-view');
        const btnUndo = document.getElementById('btn-undo');
        const btnRedo = document.getElementById('btn-redo');
        const btnStepBack = document.getElementById('btn-step-back');
        const btnStepForward = document.getElementById('btn-step-forward');
        const btnPlay = document.getElementById('btn-play');
        const btnPause = document.getElementById('btn-pause');
        const exportBtn = document.getElementById('export-btn');
        const importBtn = document.getElementById('import-btn');
        const importInput = document.getElementById('import-input');

        // render: update scrubber, ticks, diff inspector, and history highlights
        const render = () => {
            // update scrubber bounds
            scrubber.max = String(Math.max(0, store.snapshots.length - 1));
            scrubber.value = String(Math.max(0, store.currentIndex));

            // update ticks
            const numTicks = Math.max(0, store.snapshots.length - 1);
            ticksContainer.innerHTML = '';
            for (let i = 0; i <= numTicks; i++) {
                const tick = document.createElement('div');
                tick.className = 'ttl-tick' + (store.currentIndex === i ? ' ttl-tick-current' : '');
                ticksContainer.appendChild(tick);
            }

            // compute diff between previous and current snapshot
            const prev = store.currentIndex > 0 ? store.snapshots[store.currentIndex - 1].state : {};
            const curr = store.snapshots[store.currentIndex]?.state || {};
            const diff = computeDiff(prev, curr);
            diffView.innerHTML = renderDiff(diff);
        };

        /** Compute a diff object between two state objects. */
        const computeDiff = (s1 = {}, s2 = {}) => {
            const keys = new Set([...Object.keys(s1), ...Object.keys(s2)]);
            const diff = {};
            for (const key of keys) {
                if (!(key in s1)) {
                    diff[key] = { type: 'added', from: undefined, to: s2[key] };
                } else if (!(key in s2)) {
                    diff[key] = { type: 'removed', from: s1[key], to: undefined };
                } else if (JSON.stringify(s1[key]) !== JSON.stringify(s2[key])) {
                    diff[key] = { type: 'changed', from: s1[key], to: s2[key] };
                }
            }
            return diff;
        };

        /** Render diff as HTML with colored badges. */
        const renderDiff = (diff) => {
            if (Object.keys(diff).length === 0) {
                return 'No changes';
            }
            return Object.entries(diff)
                .map(([k, v]) => {
                    const badgeClass = `diff-badge diff-badge-${v.type}`;
                    const typeLabel = v.type[0].toUpperCase() + v.type.slice(1);
                    return `<div class="diff-row">
                        <span class="diff-label">${k}</span>
                        <span class="${badgeClass}">${typeLabel}</span>
                        <span>from: ${JSON.stringify(v.from)}</span>
                        <span>to:   ${JSON.stringify(v.to)}</span>
                    </div>`;
                })
                .join('');
        };

        // --- UI event handlers ---

        scrubber.addEventListener('input', (e) => {
            const index = Number(e.target.value);
            try {
                store.stepTo(index);
                render();
            } catch (err) {
                console.error(err);
            }
        });

        btnUndo.addEventListener('click', () => {
            const state = store.undo();
            if (state !== null) {
                render();
            }
        });

        btnRedo.addEventListener('click', () => {
            const state = store.redo();
            if (state !== null) {
                render();
            }
        });

        btnStepBack.addEventListener('click', () => {
            const state = store.undo();
            if (state !== null) {
                render();
            }
        });

        btnStepForward.addEventListener('click', () => {
            const state = store.redo();
            if (state !== null) {
                render();
            }
        });

        btnPlay.addEventListener('click', () => {
            store.play();
            render();
        });

        btnPause.addEventListener('click', () => {
            store.stop();
            render();
            // hide pause, show play
            btnPlay.style.display = 'block';
            btnPause.style.display = 'none';
        });

        exportBtn.addEventListener('click', () => {
            const json = store.exportHistory();
            // output to a visible tag for demo purposes
            diffView.textContent = json;
        });

        importBtn.addEventListener('click', () => {
            importInput.click();
        });

        importInput.addEventListener('change', (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = (e) => {
                try {
                    store.importHistory(e.target.result);
                    render();
                } catch (err) {
                    console.error('Import error:', err);
                }
            };
            reader.readAsText(file);
        });

        // Initialize with some demo snapshots
        store.commitSnapshot({ pressureHpa: 1008, windKnots: 22, stormAlert: false, cells: ['A1', 'B2'] }, 'INIT');
        store.commitSnapshot({ pressureHpa: 996, windKnots: 44, stormAlert: true, cells: ['A1', 'B2', 'C3'] }, 'UPDATE_CELL');
        store.commitSnapshot({ pressureHpa: 1002, windKnots: 38, stormAlert: false, cells: ['A1', 'B2'] }, 'DECAY');
        render();
    });
}
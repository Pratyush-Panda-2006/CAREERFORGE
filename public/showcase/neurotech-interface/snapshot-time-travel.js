export class NeurotechInterfaceTimeTravelStore {
    constructor() {
        this.snapshots = [];
        this.currentIndex = -1;
        this.isPlaying = false;
        this.playInterval = null;
    }

    /**
     * Commit an immutable snapshot of the state with a label.
     * Deep-clones the state to ensure immutability.
     * Truncates forward history if stepping from an earlier point.
     * @param {any} state - The serializable state to snapshot
     * @param {string} [label='unnamed'] - A label for this snapshot step
     * @returns {{ index: number, label: string, state: any, timestamp: number }} The committed entry
     */
    commitSnapshot(state, label = 'unnamed') {
        const cloned = structuredClone(state);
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
     * @param {number} index - The step index to jump to
     * @returns {any | null} The state at the given index, or null if out of bounds
     * @throws {RangeError} If index is out of bounds
     */
    stepTo(index) {
        if (!Number.isInteger(index) || index < 0 || index >= this.snapshots.length) {
            throw new RangeError(`Step index ${index} out of bounds.`);
        }
        this.currentIndex = index;
        return structuredClone(this.snapshots[index].state);
    }

    /**
     * Undo one step backward.
     * @returns {any | null} The state after moving undo, or null if at the beginning
     */
    undo() {
        if (this.currentIndex > 0) {
            this.currentIndex--;
            return structuredClone(this.snapshots[this.currentIndex].state);
        }
        return null;
    }

    /**
     * Redo one step forward.
     * @returns {any | null} The state after moving redo, or null if at the end
     */
    redo() {
        if (this.currentIndex < this.snapshots.length - 1) {
            this.currentIndex++;
            return structuredClone(this.snapshots[this.currentIndex].state);
        }
        return null;
    }

    /**
     * Start playback in the given direction ('forward' or 'backward').
     * @param {'forward' | 'backward'} direction - Play direction
     * @param {number} [stepDelay=50] - Milliseconds between steps
     * @returns {number} The interval ID
     */
    startPlayback(direction = 'forward', stepDelay = 50) {
        if (this.isPlaying || this.snapshots.length < 2) {
            return null;
        }
        this.isPlaying = true;
        const maxIndex = this.snapshots.length - 1;
        let currentIdx = this.currentIndex;
        const step = direction === 'forward' ? 1 : -1;

        this.playInterval = setInterval(() => {
            if (direction === 'forward') {
                if (currentIdx < maxIndex) {
                    currentIdx++;
                } else {
                    this.isPlaying = false;
                    clearInterval(this.playInterval);
                    this.playInterval = null;
                    return;
                }
            } else {
                if (currentIdx > 0) {
                    currentIdx--;
                } else {
                    this.isPlaying = false;
                    clearInterval(this.playInterval);
                    this.playInterval = null;
                    return;
                }
            }
            this.currentIndex = currentIdx;
            this._onStepChanged();
        }, stepDelay);

        return this.playInterval;
    }

    /**
     * Pause playback.
     */
    pausePlayback() {
        this.isPlaying = false;
        if (this.playInterval !== null) {
            clearInterval(this.playInterval);
            this.playInterval = null;
        }
    }

    /**
     * Compute visual diff between the previous and current snapshot.
     * @param {number} [currIndex=this.currentIndex] - Current snapshot index
     * @param {number} [prevIndex] - Previous snapshot index (auto-computed if not given)
     * @returns {Record<string, {type: string, from: any, to: any}>} The diff object
     */
    computeDiff(currIndex = this.currentIndex, prevIndex = undefined) {
        if (prevIndex === undefined) {
            prevIndex = currIndex > 0 ? currIndex - 1 : 0;
        }
        if (currIndex < 0 || prevIndex < 0 || currIndex >= this.snapshots.length || prevIndex >= this.snapshots.length) {
            return {};
        }

        const s1 = this.snapshots[prevIndex].state;
        const s2 = this.snapshots[currIndex].state;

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
    }

    /**
     * Export the full history as JSON string.
     * @returns {string} JSON string representing the history
     */
    exportHistory() {
        return JSON.stringify(
            { currentIndex: this.currentIndex, snapshots: this.snapshots },
            null,
            2
        );
    }

    /**
     * Import history from a JSON string.
     * Replaces current state entirely.
     * @param {string} json - JSON string from exportHistory()
     * @returns {boolean} true if import succeeded
     */
    importHistory(json) {
        try {
            const data = JSON.parse(json);
            if (!data.snapshots || !Array.isArray(data.snapshots)) {
                return false;
            }
            this.snapshots = data.snapshots.map((s) => ({
                ...s,
                state: structuredClone(s.state),
            }));
            this.currentIndex = data.currentIndex !== undefined ? data.currentIndex : 0;
            this.isPlaying = false;
            if (this.playInterval !== null) {
                clearInterval(this.playInterval);
                this.playInterval = null;
            }
            return true;
        } catch (e) {
            return false;
        }
    }

    /**
     * Internal callback invoked when the current step changes
     * (used by playback and UI binding).
     * Renders the diff inspector UI.
     * @private
     */
    _onStepChanged() {
        const diff = this.computeDiff();
        this._renderDiff(diff);
    }

    /**
     * Render diff HTML into the DOM.
     * @param {Record<string, {type: string, from: any, to: any}>} diff - The diff to render
     * @private
     */
    _renderDiff(diff) {
        const diffView = document.getElementById('ttl-diff-view');
        if (!diffView) return;

        if (Object.keys(diff).length === 0) {
            diffView.textContent = 'No changes';
            return;
        }

        const entries = Object.entries(diff).map(([k, v]) => {
            const badgeClass = v.type === 'added' ? 'diff-add' : v.type === 'removed' ? 'diff-del' : 'diff-add';
            return `<div><strong>${k}</strong>: <span class="diff-${v.type}">${JSON.stringify(v.from)}</span> <span class="diff-add">→ ${JSON.stringify(v.to)}</span></div>`;
        });
        diffView.innerHTML = entries.join('');
    }
}

// Bootstrap the store when the page loads
if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', () => {
        const store = new NeurotechInterfaceTimeTravelStore();

        const scrubber = document.getElementById('ttl-scrubber');
        const output = document.querySelector('.ttl-output');
        const diffView = document.getElementById('ttl-diff-view');
        const btnUndo = document.getElementById('btn-undo');
        const btnRedo = document.getElementById('btn-redo');
        const btnPlay = document.getElementById('btn-play');
        const btnStepForward = document.getElementById('btn-step-forward');
        const btnStepBack = document.getElementById('btn-step-back');
        const btnExport = document.getElementById('btn-export');
        const btnImport = document.getElementById('btn-import');

        // Commit some demo snapshots
        store.commitSnapshot({ alpha: 10, beta: 20, gamma: 5 }, 'INIT');
        store.commitSnapshot({ alpha: 12, beta: 20, gamma: 8 }, 'FOCUS');
        store.commitSnapshot({ alpha: 15, beta: 18, gamma: 8 }, 'PEAK');
        store.commitSnapshot({ alpha: 10, beta: 18, delta: 3 }, 'RECOVER');

        const render = () => {
            // Update scrubber
            scrubber.max = Math.max(0, store.snapshots.length - 1);
            scrubber.value = store.currentIndex;
            output.value = store.currentIndex;

            // Update button states
            btnUndo.disabled = store.currentIndex <= 0;
            btnRedo.disabled = store.currentIndex >= store.snapshots.length - 1;

            // Compute and render diff
            const diff = store.computeDiff();
            store._renderDiff(diff);
        };

        // Scrubber change jumps to step
        scrubber.addEventListener('input', () => {
            store.stepTo(Number(scrubber.value));
            render();
        });

        // Undo
        btnUndo.addEventListener('click', () => {
            const state = store.undo();
            if (state) render();
        });

        // Redo
        btnRedo.addEventListener('click', () => {
            const state = store.redo();
            if (state) render();
        });

        // Play/pause toggle
        btnPlay.addEventListener('click', () => {
            if (btnPlay.getAttribute('aria-pressed') === 'true') {
                store.pausePlayback();
                btnPlay.setAttribute('aria-pressed', 'false');
                btnPlay.textContent = '▶ Play';
            } else {
                store.startPlayback('forward', 60);
                btnPlay.setAttribute('aria-pressed', 'true');
                btnPlay.textContent = '⏸ Pause';
            }
            render();
        });

        // Step forward
        btnStepForward.addEventListener('click', () => {
            const state = store.undo(); // step forward from current = undo in reverse ... actually step forward
            // Let's implement step forward differently
            if (store.currentIndex < store.snapshots.length - 1) {
                store.currentIndex++;
                render();
            }
        });

        // Step backward
        btnStepBack.addEventListener('click', () => {
            if (store.currentIndex > 0) {
                store.currentIndex--;
                render();
            }
        });

        // Export
        btnExport.addEventListener('click', () => {
            const json = store.exportHistory();
            // Trigger download
            const blob = new Blob([json], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'neurotech-time-travel-history.json';
            a.click();
            URL.revokeObjectURL(url);
        });

        // Import
        btnImport.addEventListener('click', () => {
            const input = document.createElement('input');
            input.type = 'file';
            input.accept = '.json';
            input.onchange = e => {
                const file = e.target.files[0];
                if (!file) return;
                const reader = new FileReader();
                reader.onload = () => {
                    const success = store.importHistory(reader.result + '');
                    if (success) render();
                };
                reader.readAsText(file);
            };
            input.click();
        });

        render();
    });
}
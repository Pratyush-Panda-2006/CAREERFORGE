/**
 * Renewable Microgrid - Immutable State Snapshot & Time-Travel Debugger Store
 * 
 * Provides a persistent, immutable timeline of state snapshots with
 * bidirectional playback (undo/redo), step-to indexing, and JSON export/import.
 * Every snapshot is deep-cloned via JSON round-trip to guarantee immutability.
 */

export class RenewableMicrogridTimeTravelStore {
  constructor(initialState = {}) {
    this.snapshots = [];
    this.currentIndex = -1;
    this.isPlaying = false;
    this.playInterval = null;
    if (Object.keys(initialState).length > 0) {
      this.commitSnapshot('@@INIT', initialState);
    }
  }

  /**
   * Deep-clone helper to ensure immutability across snapshots.
   */
  static deepClone(obj) {
    if (obj === null || typeof obj !== 'object') return obj;
    return JSON.parse(JSON.stringify(obj));
  }

  /**
   * Commit a new immutable snapshot with a label.
   * Truncates any snapshots after the current index (supports undo/redo flow).
   * @param {string} label - Human-readable action label
   * @param {any} state - Serializable state object to snapshot
   * @returns {object} The created snapshot record
   */
  commitSnapshot(label, state) {
    // Remove any snapshots after current index (undo forward cleanup)
    this.snapshots = this.snapshots.slice(0, this.currentIndex + 1);

    const clonedState = RenewableMicrogridTimeTravelStore.deepClone(state);

    const snapshot = {
      index: this.snapshots.length,
      label: String(label || 'ANONYMOUS'),
      state: clonedState,
      timestamp: Date.now()
    };

    this.snapshots.push(snapshot);
    this.currentIndex = this.snapshots.length - 1;
    return snapshot;
  }

  /**
   * Jump the current index to a specific step index.
   * Clamps to valid bounds [0, snapshots.length - 1].
   * @param {number} index - Target step index
   * @returns {object|null} The snapshot at the target index, or null if no snapshots
   */
  stepTo(index) {
    if (this.snapshots.length === 0) return null;
    const clamped = Math.max(0, Math.min(this.snapshots.length - 1, Number(index) || 0));
    this.currentIndex = clamped;
    return this.snapshots[clamped];
  }

  /**
   * Move one step backward in the timeline.
   * @returns {object|null} The previous snapshot, or null at the beginning
   */
  undo() {
    if (this.currentIndex > 0) {
      this.currentIndex--;
      return this.snapshots[this.currentIndex];
    }
    return null;
  }

  /**
   * Move one step forward in the timeline.
   * @returns {object|null} The next snapshot, or null at the end
   */
  redo() {
    if (this.currentIndex < this.snapshots.length - 1) {
      this.currentIndex++;
      return this.snapshots[this.currentIndex];
    }
    return null;
  }

  /**
   * Export the entire snapshot history as a JSON string.
   * @returns {string} JSON-serialized history ready for download or import
   */
  exportHistory() {
    return JSON.stringify({
      version: '1.0.0',
      system: 'RenewableMicrogridTimeTravelStore',
      exportedAt: new Date().toISOString(),
      count: this.snapshots.length,
      snapshots: this.snapshots
    }, null, 2);
  }

  /**
   * Return the current snapshot without advancing the index.
   * @returns {object|null} The current snapshot or null if no snapshots exist
   */
  getCurrentSnapshot() {
    if (this.currentIndex >= 0 && this.currentIndex < this.snapshots.length) {
      return this.snapshots[this.currentIndex];
    }
    return null;
  }

  /**
   * Import a previously exported replay history.
   * Replaces the current snapshot stack and resets the index.
   * @param {string|object} jsonStr - JSON string or parsed object with snapshots array
   * @returns {number} The number of snapshots after import
   * @throws {Error} If the imported JSON has an invalid format
   */
  importHistory(jsonStr) {
    const parsed = typeof jsonStr === 'string' ? JSON.parse(jsonStr) : jsonStr;
    if (!parsed || !Array.isArray(parsed.snapshots)) {
      throw new Error('Invalid replay JSON format: expected { snapshots: [...] }');
    }
    this.snapshots = parsed.snapshots;
    this.currentIndex = this.snapshots.length > 0 ? this.snapshots.length - 1 : -1;
    return this.snapshots.length;
  }
}

// --- Browser UI Driver (isolated to this file) ---
if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', () => {
    const store = new RenewableMicrogridTimeTravelStore({
      status: 'idle',
      stepCount: 0,
      domain: 'Smart Grid Power'
    });

    // DOM elements
    const stepBackBtn = document.getElementById('stepBackBtn');
    const stepForwardBtn = document.getElementById('stepForwardBtn');
    const playPauseBtn = document.getElementById('playPauseBtn');
    const stepIndicator = document.getElementById('stepIndicator');
    const scrubber = document.getElementById('timelineScrubber');
    const tableBody = document.getElementById('actionTableBody');
    const actionLabel = document.getElementById('activeActionLabel');
    const jsonDisplay = document.getElementById('stateJsonDisplay');
    const addSpan = document.getElementById('diffAddCount');
    const delSpan = document.getElementById('diffDelCount');
    const modSpan = document.getElementById('diffModCount');
    const commitSnapshotBtn = document.getElementById('commitSnapshotBtn');
    const exportHistoryBtn = document.getElementById('exportHistoryBtn');
    const recordAction1Btn = document.getElementById('recordAction1Btn');
    const recordAction2Btn = document.getElementById('recordAction2Btn');

    function renderView() {
      const total = store.snapshots.length;
      const curIdx = store.currentIndex;

      if (scrubber) {
        scrubber.max = String(Math.max(0, total - 1));
        scrubber.value = String(Math.max(0, curIdx));
      }

      if (stepIndicator) {
        stepIndicator.textContent = `Step ${total > 0 ? curIdx + 1 : 0} / ${total}`;
      }

      const current = store.getCurrentSnapshot();
      if (current) {
        if (actionLabel) actionLabel.textContent = `${current.label} (#${current.index + 1})`;
        if (jsonDisplay) jsonDisplay.textContent = JSON.stringify(current.state, null, 2);

        // Compute diff against previous step
        const prev = curIdx > 0 ? store.snapshots[curIdx - 1] : null;
        const diff = store.computeDiff(prev ? prev.state : {}, current.state);

        if (addSpan) addSpan.textContent = `+${diff.additions.length} additions`;
        if (delSpan) delSpan.textContent = `-${diff.deletions.length} deletions`;
        if (modSpan) modSpan.textContent = `~${diff.modifications.length} modified`;
      }

      if (tableBody) {
        tableBody.replaceChildren();
        store.snapshots.forEach((snap, idx) => {
          const row = document.createElement('tr');
          if (idx === store.currentIndex) row.className = 'active-step';
          row.style.cursor = 'pointer';
          row.onclick = () => {
            store.stepTo(idx);
            renderView();
          };

          const cIdx = document.createElement('td');
          cIdx.textContent = String(idx + 1);
          const cLabel = document.createElement('td');
          cLabel.textContent = snap.label;
          const cTime = document.createElement('td');
          cTime.textContent = new Date(snap.timestamp).toLocaleTimeString();

          row.appendChild(cIdx);
          row.appendChild(cLabel);
          row.appendChild(cTime);
          tableBody.appendChild(row);
        });
      }
    }

    // Extend the store with a getter for current snapshot access in template
    // (renderView already uses store.getCurrentSnapshot() internally)

    stepBackBtn?.addEventListener('click', () => {
      store.undo();
      renderView();
    });

    stepForwardBtn?.addEventListener('click', () => {
      store.redo();
      renderView();
    });

    // Play/pause toggle
    let playInterval = null;
    playPauseBtn?.addEventListener('click', () => {
      if (store.isPlaying) {
        clearInterval(playInterval);
        store.isPlaying = false;
        playPauseBtn.textContent = 'Pause';
        playPauseBtn.style.background = 'rgba(56, 189, 248, 0.15)';
      } else if (store.snapshots.length > 1) {
        store.isPlaying = true;
        playPauseBtn.textContent = 'Pause';
        playPauseBtn.style.background = 'rgba(56, 189, 248, 0.25)';
        let step = store.currentIndex;
        playInterval = setInterval(() => {
          step = store.redo() ? step : 0;
          renderView();
        }, 800);
      }
    });

    scrubber?.addEventListener('input', (e) => {
      store.stepTo(Number(e.target.value));
      renderView();
    });

    document.getElementById('recordAction1Btn')?.addEventListener('click', () => {
      const current = store.getCurrentSnapshot();
      const nextState = Object.assign({}, current ? current.state : {}, {
        solarOutputKw: 420.5,
        batteryChargePct: 88,
        gridFrequencyHz: 60.02
      });
      store.commitSnapshot('ENGAGE_SOLAR_ARRAY', nextState);
      renderView();
    });

    document.getElementById('recordAction2Btn')?.addEventListener('click', () => {
      const current = store.getCurrentSnapshot();
      const nextState = Object.assign({}, current ? current.state : {}, {
        bessDischargeRateKw: 150.0,
        activeLoadKw: 380.2,
        inverterStatus: 'nominal'
      });
      store.commitSnapshot('DISPATCH_STORAGE_RESERVE', nextState);
      renderView();
    });

    document.getElementById('commitSnapshotBtn')?.addEventListener('click', () => {
      // Prompt for label via simple inline update; in production use a modal
      const label = prompt('Enter snapshot label:', 'MANUAL_COMMIT');
      if (label === null) return; // user cancelled
      const current = store.getCurrentSnapshot();
      const nextState = Object.assign({}, current ? current.state : {}, {
        solarOutputKw: Math.random() * 500,
        batteryChargePct: 20 + Math.random() * 80,
        gridFrequencyHz: 59.9 + Math.random() * 0.3
      });
      store.commitSnapshot(label, nextState);
      renderView();
    });

    document.getElementById('exportHistoryBtn')?.addEventListener('click', () => {
      const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(store.exportHistory());
      const dlAnchor = document.createElement('a');
      dlAnchor.setAttribute('href', dataStr);
      dlAnchor.setAttribute('download', `renewable-microgrid-time-travel-${Date.now()}.json`);
      dlAnchor.click();
    });

    renderView();
  });
}
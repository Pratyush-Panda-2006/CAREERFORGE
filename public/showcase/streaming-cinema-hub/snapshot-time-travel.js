import { isObject, isJsonValue, validSnapshot } from "./snapshot-time-travel-utils.js";

const MAX_STEPS = 200;
const MAX_BYTES = 512000;
const encoder = new TextEncoder();

export class StreamingCinemaHubTimeTravelStore {
  constructor() {
    this._steps = [];
    this._index = -1;
    this._playbackTimer = null;
    this._isPlaying = false;
    this._playDelay = 200;
  }

  /** Returns a shallow clone of the steps array (immutable access) */
  get steps() { return structuredClone(this._steps); }
  get index() { return this._index; }
  get length() { return this._steps.length; }
  get current() {
    if (this._index < 0 || this._index >= this._steps.length) return null;
    return structuredClone(this._steps[this._index]);
  }

  /** Commit a new state snapshot with a label.
   *  Truncates redo history if we are not at the end.
   *  Returns true if the snapshot was accepted. */
  commitSnapshot(state, label) {
    const record = { label, state };
    if (!validSnapshot(record)) return false;

    // truncate redo history if we jumped back and are adding new state
    if (this._index < this._steps.length - 1) {
      this._steps = this._steps.slice(0, this._index + 1);
    }

    // clone the state immutably
    const clonedState = structuredClone(state);
    const candidate = { ...record, state: clonedState };

    // size check
    const serialized = JSON.stringify({ version: 1, steps: [...this._steps, candidate] });
    if (encoder.encode(serialized).length > MAX_BYTES) return false;

    this._steps.push(candidate);
    this._index = this._steps.length - 1;
    this._updateControls();
    return true;
  }

  /** Jump to the snapshot at the given index (clamped to valid range).
   *  Returns the new current snapshot (clone). */
  stepTo(index) {
    if (!Number.isSafeInteger(index)) return this.current;
    const n = Math.max(0, Math.min(index, Math.max(0, this._steps.length - 1)));
    if (n === this._index) return this.current;
    this._index = n;
    this._updateControls();
    return this.current;
  }

  /** Undo one step backward. Returns the new current snapshot, or null if at the beginning. */
  undo() {
    if (this._index <= 0) {
      this._index = 0;
      this._updateControls();
      return this.current;
    }
    this._index--;
    this._updateControls();
    return this.current;
  }

  /** Redo one step forward. Returns the new current snapshot, or null if at the end. */
  redo() {
    if (this._index < 0 || this._index >= this._steps.length - 1) {
      this._updateControls();
      return this.current;
    }
    this._index++;
    this._updateControls();
    return this.current;
  }

  /** Start continuous play mode (forward through steps). */
  playStart() {
    if (this._isPlaying || this._steps.length < 2) return;
    this._isPlaying = true;
    this._playbackTimer = setInterval(() => {
      if (this._index < this._steps.length - 1) {
        this._index++;
        this._updateControls();
      } else {
        this.playStop();
      }
    }, this._playDelay);
  }

  /** Stop continuous play mode. */
  playStop() {
    this._isPlaying = false;
    if (this._playbackTimer !== null) {
      clearInterval(this._playbackTimer);
      this._playbackTimer = null;
    }
    this._updateControls();
  }

  /** Export the full replay history as a JSON string. */
  exportHistory() {
    return JSON.stringify({ version: 1, steps: this._steps.map(s => ({ label: s.label, state: s.state })) });
  }

  /** Import replay history from a JSON string. Replaces current history. */
  importHistory(text) {
    if (typeof text !== "string" || encoder.encode(text).length > MAX_BYTES) throw new Error("Replay data is too large.");
    const replay = JSON.parse(text);
    if (replay?.version !== 1 || !Array.isArray(replay.steps) || replay.steps.length < 1) {
      throw new Error("Invalid replay format: missing version or steps array.");
    }
    // validate each snapshot
    for (const s of replay.steps) {
      const record = { label: s.label, state: s.state };
      if (!validSnapshot(record)) {
        throw new Error("Invalid snapshot in replay: " + JSON.stringify(s));
      }
    }
    // truncate to max steps
    const steps = replay.steps.slice(0, MAX_STEPS);
    this._steps = steps.map(s => ({ label: s.label, state: structuredClone(s.state) }));
    this._index = steps.length - 1;
    this._updateControls();
  }

  /** Jump to the first snapshot (undo all the way) */
  jumpToStart() {
    this._index = 0;
    this._updateControls();
  }

  /** Jump to the last snapshot (redo all the way) */
  jumpToEnd() {
    this._index = Math.max(0, this._steps.length - 1);
    this._updateControls();
  }

  // ---- internal ----

  _updateControls() {
    // Guard: if no document (e.g. test environment), just update internal state
    if (typeof document === "undefined") {
      // Just ensure internal consistency without DOM manipulation
      const total = Math.max(1, this._steps.length);
      // No-op in non-DOM environments; tests access state directly
      return;
    }

    const doc = document;
    const sel = (id) => doc.getElementById(id);
    const getEl = (id) => sel(id) || null;

    const prevBtn = getEl("btn-undo");
    const nextBtn = getEl("btn-redo");
    const frameSpan = getEl("frame-counter");
    const stepBackBtn = getEl("btn-step-back");
    const stepForwardBtn = getEl("btn-step-forward");
    const playBtn = getEl("btn-play");
    const scrub = getEl("timeline-scrub");

    // Update frame counter
    const total = Math.max(1, this._steps.length);
    if (frameSpan) {
      frameSpan.textContent = (this._index + 1) + " / " + total;
    }

    // Update button states
    const canUndo = this._index > 0;
    const canRedo = this._index < this._steps.length - 1;

    if (prevBtn) {
      prevBtn.disabled = !canUndo;
    }
    if (nextBtn) {
      nextBtn.disabled = !canRedo;
    }

    // Enable/disable step navigation
    if (stepBackBtn) {
      stepBackBtn.disabled = this._index <= 0;
    }
    if (stepForwardBtn) {
      stepForwardBtn.disabled = this._index >= this._steps.length - 1 || this._steps.length === 0;
    }

    // Play/pause button
    if (this._steps.length < 2) {
      if (playBtn) {
        playBtn.disabled = true;
        playBtn.textContent = "Play";
      }
    } else {
      if (playBtn) {
        playBtn.disabled = false;
      }
    }

    // Update scrubber
    if (scrub) {
      scrub.max = Math.max(0, this._steps.length - 1).toString();
      scrub.value = this._index >= 0 ? this._index.toString() : "0";
      scrub.setAttribute("aria-valuetext", "Step " + (this._index + 1) + " of " + total);
    }

    // Emit change events for the UI to react to
    const selected = this._index >= 0 ? this._steps[this._index] : null;
    const customEvent = new CustomEvent("timeline-change", {
      detail: { index: this._index, step: selected, length: this._steps.length },
    });
    try { document.documentElement.dispatchEvent(customEvent); } catch { /* best effort */ }
  }
}

/** Mount the UI controls for the time-travel store. */
export function mount(doc) {
  doc = doc || {};
  const store = new StreamingCinemaHubTimeTravelStore();

  const sel = (id) => (doc.getElementById ? doc.getElementById(id) : null);
  const getEl = sel;

  // Attach store to UI controls
  const btnUndo = sel("btn-undo");
  if (btnUndo) {
    btnUndo.addEventListener("click", () => {
      const cur = store.undo();
      const diffPrev = sel("diff-prev-snapshot");
      if (diffPrev) diffPrev.textContent = JSON.stringify(cur ? cur.state : null, null, 2);
      store._updateControls();
    });
  }

  const btnRedo = sel("btn-redo");
  if (btnRedo) {
    btnRedo.addEventListener("click", () => {
      const cur = store.redo();
      const diffCur = sel("diff-cur-snapshot");
      if (diffCur) diffCur.textContent = JSON.stringify(cur ? cur.state : null, null, 2);
      store._updateControls();
    });
  }

  const btnStepBack = sel("btn-step-back");
  if (btnStepBack) {
    btnStepBack.addEventListener("click", () => {
      store.stepTo(store.index - 1);
      const diffPrev = sel("diff-prev-snapshot");
      if (diffPrev) diffPrev.textContent = JSON.stringify(store.current ? store.current.state : null, null, 2);
      store._updateControls();
    });
  }

  const btnStepForward = sel("btn-step-forward");
  if (btnStepForward) {
    btnStepForward.addEventListener("click", () => {
      store.stepTo(store.index + 1);
      const diffCur = sel("diff-cur-snapshot");
      if (diffCur) diffCur.textContent = JSON.stringify(store.current ? store.current.state : null, null, 2);
      store._updateControls();
    });
  }

  const btnPlay = sel("btn-play");
  if (btnPlay) {
    btnPlay.addEventListener("click", () => {
      if (store._isPlaying) {
        store.playStop();
      } else {
        store.playStart();
      }
    });
  }

  const btnExport = sel("btn-export");
  if (btnExport) {
    btnExport.addEventListener("click", () => {
      const data = store.exportHistory();
      const url = URL.createObjectURL(new Blob([data], { type: "application/json" }));
      const link = doc.createElement("a");
      link.href = url;
      link.download = "cinema-time-travel-replay.json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }

  const btnImport = sel("btn-import");
  if (btnImport) {
    btnImport.addEventListener("click", () => {
      sel("file-import")?.click();
    });
  }

  const fileImport = sel("file-import");
  if (fileImport) {
    fileImport.addEventListener("change", async (e) => {
      const file = (e.target && e.target.files) ? e.target.files[0] : null;
      if (!file) return;
      try {
        const text = await file.text();
        store.importHistory(text);
        store._updateControls();
      } catch (err) {
        const status = sel("status");
        if (status) status.textContent = "Import error: " + err.message;
      }
    });
  }

  // Sync scrubber input
  const scrub = sel("timeline-scrub");
  if (scrub) {
    scrub.addEventListener("input", (e) => {
      const val = e.target.valueAsNumber;
      store.stepTo(val);
      const diffPrev = sel("diff-prev-snapshot");
      const diffCur = sel("diff-cur-snapshot");
      if (diffPrev) diffPrev.textContent = JSON.stringify(store.current ? store.current.state : null, null, 2);
      if (diffCur) diffCur.textContent = JSON.stringify(store.current ? store.current.state : null, null, 2);
      store._updateControls();
    });
  }

  // Initial render - show empty state UI
  store._updateControls();

  return store;
}

/* Auto-mount if running in a browser context */
if (typeof document !== "undefined") {
  mount(document);
}
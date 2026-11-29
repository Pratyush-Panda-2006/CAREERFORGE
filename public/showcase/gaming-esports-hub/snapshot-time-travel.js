/**
 * GamingEsportsHubTimeTravelStore
 * Immutable State Snapshot & Bidirectional Time-Travel Debugger.
 * Captures serializable match/telemetry state snapshots with deep immutability,
 * granular object diffing, bidirectional scrub playback, breakpoint inspection,
 * and JSON export/import parity.
 */

export class GamingEsportsHubTimeTravelStore {
  /**
   * @param {object|null} [initialState=null]
   */
  constructor(initialState = null) {
    this.name = 'GamingEsportsHubTimeTravelStore';
    this.history = [];
    this.currentIndex = -1;
    this.playbackTimer = null;
    this.isPlaying = false;
    this.playbackDirection = 1;
    this.breakpoints = new Set();
    this.listeners = [];

    if (initialState !== null && initialState !== undefined) {
      this.commitSnapshot(initialState, 'Initial Baseline');
    }
  }

  /**
   * Deep clones any JSON-serializable value to prevent shared-reference aliasing.
   * @param {*} value
   * @returns {*}
   */
  #deepClone(value) {
    if (value === null || typeof value !== 'object') {
      return value;
    }
    if (typeof structuredClone === 'function') {
      try {
        return structuredClone(value);
      } catch {
        // Fallback to JSON round-trip for plain serializable objects
      }
    }
    return JSON.parse(JSON.stringify(value));
  }

  /**
   * Recursively freezes an object graph so stored internal snapshots cannot be mutated.
   * @param {*} value
   * @returns {*}
   */
  #deepFreeze(value) {
    if (value === null || typeof value !== 'object') {
      return value;
    }
    Object.freeze(value);
    const keys = Object.keys(value);
    for (const key of keys) {
      this.#deepFreeze(value[key]);
    }
    return value;
  }

  /**
   * Deep equality check independent of object key insertion order.
   * @param {*} a
   * @param {*} b
   * @returns {boolean}
   */
  #deepEqual(a, b) {
    if (Object.is(a, b)) return true;
    if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
      return false;
    }
    if (Array.isArray(a) !== Array.isArray(b)) return false;

    if (Array.isArray(a)) {
      if (a.length !== b.length) return false;
      for (let i = 0; i < a.length; i++) {
        if (!this.#deepEqual(a[i], b[i])) return false;
      }
      return true;
    }

    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length) return false;

    for (const key of keysA) {
      if (!Object.prototype.hasOwnProperty.call(b, key)) return false;
      if (!this.#deepEqual(a[key], b[key])) return false;
    }
    return true;
  }

  /**
   * Normalizes and freezes an internal snapshot record.
   * @param {object} raw
   * @returns {object}
   */
  #createFrozenRecord(raw) {
    const record = {
      id: String(raw.id),
      index: Number(raw.index),
      label: String(raw.label || 'Snapshot'),
      timestamp: Number(raw.timestamp || Date.now()),
      state: this.#deepClone(raw.state)
    };
    return this.#deepFreeze(record);
  }

  /**
   * Commits a new immutable snapshot to the timeline.
   * Truncates forward branch history if committed while scrubbed into the past.
   * @param {object} state
   * @param {string} [label='Snapshot']
   * @returns {object} Unfrozen clone of the committed snapshot
   */
  commitSnapshot(state, label = 'Snapshot') {
    if (state === undefined) {
      throw new TypeError('Snapshot state cannot be undefined');
    }

    const clonedState = this.#deepClone(state);

    if (this.currentIndex >= 0 && this.currentIndex < this.history.length - 1) {
      this.history = this.history.slice(0, this.currentIndex + 1);
      for (const bp of this.breakpoints) {
        if (bp >= this.history.length) {
          this.breakpoints.delete(bp);
        }
      }
    }

    const index = this.history.length;
    const record = this.#createFrozenRecord({
      id: `snapshot-${index}`,
      index,
      label: String(label || 'Snapshot'),
      timestamp: Date.now(),
      state: clonedState
    });

    this.history.push(record);
    this.currentIndex = index;

    const publicSnapshot = this.#deepClone(record);
    this.notify('snapshot_committed', {
      snapshot: this.#deepClone(record),
      currentIndex: this.currentIndex
    });
    return publicSnapshot;
  }

  /**
   * Returns a deep-cloned, mutable copy of the snapshot at currentIndex.
   * @returns {object|null}
   */
  getCurrentSnapshot() {
    if (this.currentIndex < 0 || this.currentIndex >= this.history.length) {
      return null;
    }
    return this.#deepClone(this.history[this.currentIndex]);
  }

  /**
   * Returns deep-cloned copies of all snapshots in timeline order.
   * @returns {Array<object>}
   */
  getHistory() {
    return this.history.map((snap) => this.#deepClone(snap));
  }

  /**
   * Jumps the timeline cursor to a target frame index (clamped to valid bounds).
   * @param {number} index
   * @returns {object|null}
   */
  stepTo(index) {
    if (this.history.length === 0) return null;

    const numericIndex = Number(index);
    if (Number.isNaN(numericIndex)) {
      return this.getCurrentSnapshot();
    }

    const clampedIndex = Math.max(0, Math.min(this.history.length - 1, Math.trunc(numericIndex)));
    this.currentIndex = clampedIndex;

    const snapshot = this.getCurrentSnapshot();
    const diff = this.getDiffAgainstPrevious();
    const breakpointHit = this.breakpoints.has(this.currentIndex);

    this.notify('stepped', {
      snapshot: this.#deepClone(snapshot),
      currentIndex: this.currentIndex,
      diff,
      breakpointHit
    });

    return snapshot;
  }

  /**
   * Moves one frame backward in history.
   * @returns {object|null}
   */
  undo() {
    if (this.history.length === 0) return null;
    if (this.currentIndex > 0) {
      return this.stepTo(this.currentIndex - 1);
    }
    return this.getCurrentSnapshot();
  }

  /**
   * Moves one frame forward in history.
   * @returns {object|null}
   */
  redo() {
    if (this.history.length === 0) return null;
    if (this.currentIndex < this.history.length - 1) {
      return this.stepTo(this.currentIndex + 1);
    }
    return this.getCurrentSnapshot();
  }

  /**
   * Computes granular property diffs between two serializable state objects.
   * @param {object} oldState
   * @param {object} newState
   * @returns {Array<{ key: string, type: 'added'|'removed'|'modified', oldVal: *, newVal: * }>}
   */
  computeDiff(oldState, newState) {
    const diffs = [];
    if (!oldState || !newState || typeof oldState !== 'object' || typeof newState !== 'object') {
      return diffs;
    }

    const allKeys = new Set([...Object.keys(oldState), ...Object.keys(newState)]);
    for (const key of allKeys) {
      const hasOld = Object.prototype.hasOwnProperty.call(oldState, key);
      const hasNew = Object.prototype.hasOwnProperty.call(newState, key);

      if (!hasOld && hasNew) {
        diffs.push({
          key,
          type: 'added',
          oldVal: undefined,
          newVal: this.#deepClone(newState[key])
        });
      } else if (hasOld && !hasNew) {
        diffs.push({
          key,
          type: 'removed',
          oldVal: this.#deepClone(oldState[key]),
          newVal: undefined
        });
      } else if (!this.#deepEqual(oldState[key], newState[key])) {
        diffs.push({
          key,
          type: 'modified',
          oldVal: this.#deepClone(oldState[key]),
          newVal: this.#deepClone(newState[key])
        });
      }
    }

    return diffs;
  }

  /**
   * Returns property diffs between the current snapshot and its immediate predecessor.
   * @returns {Array<object>}
   */
  getDiffAgainstPrevious() {
    if (this.currentIndex <= 0 || this.currentIndex >= this.history.length) {
      return [];
    }
    const prev = this.history[this.currentIndex - 1].state;
    const curr = this.history[this.currentIndex].state;
    return this.computeDiff(prev, curr);
  }

  /**
   * Toggles a debug breakpoint on a timeline frame index.
   * @param {number} index
   * @returns {boolean} True if breakpoint is now active at index, false otherwise
   */
  toggleBreakpoint(index) {
    const idx = Math.trunc(Number(index));
    if (Number.isNaN(idx) || idx < 0 || idx >= this.history.length) {
      return false;
    }
    if (this.breakpoints.has(idx)) {
      this.breakpoints.delete(idx);
      this.notify('breakpoint_changed', { index: idx, active: false });
      return false;
    }
    this.breakpoints.add(idx);
    this.notify('breakpoint_changed', { index: idx, active: true });
    return true;
  }

  /**
   * Checks whether a breakpoint is set on the given frame index.
   * @param {number} index
   * @returns {boolean}
   */
  hasBreakpoint(index) {
    return this.breakpoints.has(index);
  }

  /**
   * Clears all breakpoints.
   */
  clearBreakpoints() {
    this.breakpoints.clear();
    this.notify('breakpoint_changed', { index: -1, active: false });
  }

  /**
   * Starts bidirectional animated replay playback (forward: 1, reverse: -1).
   * Automatically pauses when a frame breakpoint is hit.
   * @param {number} [intervalMs=800]
   * @param {Function|null} [onStep=null]
   * @param {1|-1} [direction=1]
   */
  startReplay(intervalMs = 800, onStep = null, direction = 1) {
    this.stopReplay();
    if (this.history.length === 0) return;

    const stepDir = direction === -1 ? -1 : 1;
    this.playbackDirection = stepDir;
    this.isPlaying = true;

    if (stepDir === 1 && this.currentIndex >= this.history.length - 1) {
      this.stepTo(0);
    } else if (stepDir === -1 && this.currentIndex <= 0) {
      this.stepTo(this.history.length - 1);
    }

    this.playbackTimer = setInterval(() => {
      const atBoundary =
        (stepDir === 1 && this.currentIndex >= this.history.length - 1) ||
        (stepDir === -1 && this.currentIndex <= 0);

      if (atBoundary) {
        this.stopReplay();
        if (typeof onStep === 'function') {
          onStep(this.getCurrentSnapshot(), { completed: true, breakpointHit: false });
        }
        return;
      }

      const snap = stepDir === 1 ? this.redo() : this.undo();
      const breakpointHit = this.breakpoints.has(this.currentIndex);

      if (breakpointHit) {
        this.stopReplay();
        this.notify('breakpoint_hit', {
          index: this.currentIndex,
          snapshot: this.#deepClone(snap)
        });
      }

      if (typeof onStep === 'function') {
        onStep(snap, { completed: false, breakpointHit });
      }
    }, Math.max(20, Number(intervalMs) || 800));

    this.notify('playback_start', { direction: stepDir });
  }

  /**
   * Stops active playback.
   */
  stopReplay() {
    if (this.playbackTimer) {
      clearInterval(this.playbackTimer);
      this.playbackTimer = null;
    }
    if (this.isPlaying) {
      this.isPlaying = false;
      this.notify('playback_stop', {});
    }
  }

  /**
   * Exports timeline history, cursor index, and breakpoints as a JSON string.
   * @returns {string}
   */
  exportHistory() {
    return JSON.stringify(
      {
        version: 1,
        store: this.name,
        exportedAt: Date.now(),
        currentIndex: this.currentIndex,
        breakpoints: [...this.breakpoints].sort((a, b) => a - b),
        history: this.history
      },
      null,
      2
    );
  }

  /**
   * Imports and validates an exported timeline JSON payload.
   * @param {string} jsonStr
   * @returns {boolean}
   */
  importHistory(jsonStr) {
    try {
      const parsed = JSON.parse(jsonStr);
      if (!parsed || !Array.isArray(parsed.history)) {
        return false;
      }

      this.stopReplay();

      const nextHistory = parsed.history.map((snap, idx) =>
        this.#createFrozenRecord({
          id: snap?.id || `snapshot-${idx}`,
          index: idx,
          label: snap?.label || `Frame #${idx}`,
          timestamp: snap?.timestamp ?? Date.now(),
          state: snap?.state ?? {}
        })
      );

      this.history = nextHistory;
      this.breakpoints = new Set(
        Array.isArray(parsed.breakpoints)
          ? parsed.breakpoints.filter((idx) => Number.isInteger(idx) && idx >= 0 && idx < nextHistory.length)
          : []
      );

      if (this.history.length === 0) {
        this.currentIndex = -1;
      } else {
        const targetIdx =
          typeof parsed.currentIndex === 'number'
            ? parsed.currentIndex
            : this.history.length - 1;
        this.stepTo(targetIdx);
      }

      this.notify('imported', {
        historyLength: this.history.length,
        currentIndex: this.currentIndex
      });
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Subscribes a listener to store lifecycle events.
   * @param {Function} callback
   * @returns {Function} Unsubscribe callback
   */
  subscribe(callback) {
    if (typeof callback !== 'function') {
      return () => {};
    }
    this.listeners.push(callback);
    return () => {
      this.listeners = this.listeners.filter((fn) => fn !== callback);
    };
  }

  /**
   * Emits an event to all registered listeners.
   * @param {string} event
   * @param {object} data
   */
  notify(event, data) {
    for (const fn of this.listeners) {
      fn(event, data);
    }
  }
}

// Browser UI Controller
if (typeof document !== 'undefined') {
  const initEsportsTimeTravel = () => {
    const root = document.querySelector('[data-time-travel-lab]');
    if (!root) return;

    const initialMatchState = {
      matchPhase: 'DRAFT',
      map: 'Ascent',
      scoreBlue: 0,
      scoreRed: 0,
      economyBank: 4000,
      ultStatus: 'CHARGING',
      latencyMs: 14
    };

    const store = new GamingEsportsHubTimeTravelStore(initialMatchState);

    const currentFrameVal = root.querySelector('#current-frame-val');
    const currentLabelVal = root.querySelector('#current-label-val');
    const playbackStatusVal = root.querySelector('#playback-status-val');
    const historyCountVal = root.querySelector('#history-count-val');
    const breakpointStatusVal = root.querySelector('#breakpoint-status-val');

    const timelineSlider = root.querySelector('#timeline-slider');
    const scrubberFill = root.querySelector('#scrubber-progress-fill');
    const scrubberCursor = root.querySelector('#scrubber-frame-cursor');
    const tickMarksContainer = root.querySelector('#tick-marks');
    const currentFrameIndicator = root.querySelector('#current-frame-indicator');
    const endFrameLabel = root.querySelector('#end-frame-label');

    const stepBackBtn = root.querySelector('#step-back-btn');
    const playRevBtn = root.querySelector('#play-rev-btn');
    const playBtn = root.querySelector('#play-btn');
    const stepFwdBtn = root.querySelector('#step-fwd-btn');
    const breakpointBtn = root.querySelector('#breakpoint-btn');
    const exportBtn = root.querySelector('#export-btn');
    const importBtn = root.querySelector('#import-btn');
    const importInput = root.querySelector('#import-file-input');

    const stateForm = root.querySelector('#state-form');
    const matchPhaseSelect = root.querySelector('#match-phase');
    const mapSelect = root.querySelector('#match-map');
    const scoreBlueInput = root.querySelector('#score-blue');
    const scoreRedInput = root.querySelector('#score-red');
    const economyInput = root.querySelector('#economy-bank');
    const ultStatusSelect = root.querySelector('#ult-status');
    const latencyInput = root.querySelector('#latency-ms');
    const commitLabelInput = root.querySelector('#commit-label');

    const snapshotIdTag = root.querySelector('#snapshot-id-tag');
    const stateViewer = root.querySelector('#state-viewer');
    const diffInspector = root.querySelector('#diff-inspector');
    const diffSummaryTag = root.querySelector('#diff-status-badge');
    const historyFramesList = root.querySelector('#history-frames-list');
    const timelineCountBadge = root.querySelector('#timeline-count-badge');

    function syncPlaybackControls(statusOverride = null) {
      if (store.isPlaying) {
        const isRev = store.playbackDirection === -1;
        playBtn.textContent = isRev ? '▶ Play Fwd' : '⏸ Pause';
        playRevBtn.textContent = isRev ? '⏸ Pause Rev' : '◀ Play Rev';
        playbackStatusVal.textContent = isRev ? 'Replaying Reverse...' : 'Replaying Forward...';
      } else {
        playBtn.textContent = '▶ Play Fwd';
        playRevBtn.textContent = '◀ Play Rev';
        playbackStatusVal.textContent = statusOverride || 'Paused';
      }
    }

    function syncFormFromSnapshot(snap) {
      if (!snap || !snap.state) return;
      const s = snap.state;
      if (s.matchPhase !== undefined) matchPhaseSelect.value = s.matchPhase;
      if (s.map !== undefined) mapSelect.value = s.map;
      if (s.scoreBlue !== undefined) scoreBlueInput.value = s.scoreBlue;
      if (s.scoreRed !== undefined) scoreRedInput.value = s.scoreRed;
      if (s.economyBank !== undefined) economyInput.value = s.economyBank;
      if (s.ultStatus !== undefined) ultStatusSelect.value = s.ultStatus;
      if (s.latencyMs !== undefined) latencyInput.value = s.latencyMs;
    }

    function renderUI(statusOverride = null) {
      const snap = store.getCurrentSnapshot();
      const count = store.history.length;
      const idx = store.currentIndex;
      const maxIdx = Math.max(0, count - 1);
      const pct = maxIdx > 0 ? (idx / maxIdx) * 100 : 0;
      const hasBp = store.hasBreakpoint(idx);

      currentFrameVal.textContent = count > 0 ? `${idx} / ${maxIdx}` : '0 / 0';
      currentLabelVal.textContent = snap ? snap.label : 'None';
      historyCountVal.textContent = `${count} Snapshots`;
      timelineCountBadge.textContent = `${count} Frames`;
      snapshotIdTag.textContent = snap ? snap.id : 'N/A';
      breakpointStatusVal.textContent = `${store.breakpoints.size} Active`;
      breakpointBtn.textContent = hasBp ? '◆ Clear Breakpoint' : '◇ Set Breakpoint';
      breakpointBtn.classList.toggle('is-active', hasBp);

      timelineSlider.max = String(maxIdx);
      timelineSlider.value = String(Math.max(0, idx));
      scrubberFill.style.width = `${pct}%`;
      scrubberCursor.style.left = `${pct}%`;
      currentFrameIndicator.textContent = `Frame #${Math.max(0, idx)}${hasBp ? ' [BP]' : ''}`;
      endFrameLabel.textContent = `Frame #${maxIdx}`;

      syncPlaybackControls(statusOverride);

      tickMarksContainer.innerHTML = '';
      for (let i = 0; i < count; i++) {
        const tick = document.createElement('button');
        tick.type = 'button';
        tick.className = 'tick';
        if (i === idx) tick.classList.add('active');
        if (store.hasBreakpoint(i)) tick.classList.add('has-breakpoint');
        tick.title = `Frame #${i}: ${store.history[i].label}`;
        tick.setAttribute('aria-label', `Jump to frame ${i}`);
        tick.addEventListener('click', () => {
          store.stopReplay();
          store.stepTo(i);
          syncFormFromSnapshot(store.getCurrentSnapshot());
          renderUI();
        });
        tickMarksContainer.appendChild(tick);
      }

      stateViewer.textContent = snap ? JSON.stringify(snap.state, null, 2) : '{}';

      const diffs = store.getDiffAgainstPrevious();
      diffSummaryTag.textContent =
        idx <= 0 ? 'Baseline Frame' : `${diffs.length} ${diffs.length === 1 ? 'Mutation' : 'Mutations'}`;

      diffInspector.innerHTML = '';
      if (idx <= 0 || diffs.length === 0) {
        const hint = document.createElement('p');
        hint.className = 'empty-diff-hint';
        hint.textContent =
          idx <= 0
            ? 'Initial baseline frame: No preceding snapshot to diff against.'
            : 'No property mutations detected between this frame and the previous frame.';
        diffInspector.appendChild(hint);
      } else {
        for (const d of diffs) {
          const item = document.createElement('div');
          item.className = `diff-item-card diff-type-${d.type}`;

          const keyEl = document.createElement('span');
          keyEl.className = 'diff-prop-key';
          keyEl.textContent = d.key;

          const transition = document.createElement('div');
          transition.className = 'diff-value-transition';

          if (d.type !== 'added') {
            const oldEl = document.createElement('span');
            oldEl.className = 'diff-old-val';
            oldEl.textContent = JSON.stringify(d.oldVal);
            transition.appendChild(oldEl);
          }

          if (d.type === 'modified') {
            const arrow = document.createElement('span');
            arrow.className = 'diff-arrow';
            arrow.textContent = '→';
            transition.appendChild(arrow);
          }

          if (d.type !== 'removed') {
            const newEl = document.createElement('span');
            newEl.className = 'diff-new-val';
            newEl.textContent = JSON.stringify(d.newVal);
            transition.appendChild(newEl);
          }

          const badge = document.createElement('span');
          badge.className = `diff-badge ${d.type}`;
          badge.textContent = d.type.toUpperCase();
          transition.appendChild(badge);

          item.appendChild(keyEl);
          item.appendChild(transition);
          diffInspector.appendChild(item);
        }
      }

      historyFramesList.innerHTML = '';
      store.history.forEach((frame, i) => {
        const row = document.createElement('div');
        row.className = `frame-row ${i === idx ? 'active' : ''}`;

        const leftGroup = document.createElement('div');
        leftGroup.className = 'frame-row-left';

        const bpDot = document.createElement('button');
        bpDot.type = 'button';
        bpDot.className = `bp-toggle-btn ${store.hasBreakpoint(i) ? 'active' : ''}`;
        bpDot.title = store.hasBreakpoint(i) ? 'Remove breakpoint' : 'Set breakpoint';
        bpDot.textContent = store.hasBreakpoint(i) ? '◆' : '◇';
        bpDot.addEventListener('click', (e) => {
          e.stopPropagation();
          store.toggleBreakpoint(i);
          renderUI();
        });

        const labelSpan = document.createElement('span');
        labelSpan.className = 'frame-label';
        labelSpan.textContent = `#${i}: ${frame.label}`;

        leftGroup.appendChild(bpDot);
        leftGroup.appendChild(labelSpan);

        const timeSpan = document.createElement('span');
        timeSpan.className = 'frame-time';
        timeSpan.textContent = new Date(frame.timestamp).toLocaleTimeString();

        row.appendChild(leftGroup);
        row.appendChild(timeSpan);
        row.addEventListener('click', () => {
          store.stopReplay();
          store.stepTo(i);
          syncFormFromSnapshot(store.getCurrentSnapshot());
          renderUI();
        });

        historyFramesList.appendChild(row);
      });
    }

    timelineSlider.addEventListener('input', (e) => {
      store.stopReplay();
      store.stepTo(Number(e.target.value));
      syncFormFromSnapshot(store.getCurrentSnapshot());
      renderUI();
    });

    stepBackBtn.addEventListener('click', () => {
      store.stopReplay();
      store.undo();
      syncFormFromSnapshot(store.getCurrentSnapshot());
      renderUI();
    });

    stepFwdBtn.addEventListener('click', () => {
      store.stopReplay();
      store.redo();
      syncFormFromSnapshot(store.getCurrentSnapshot());
      renderUI();
    });

    playBtn.addEventListener('click', () => {
      if (store.isPlaying && store.playbackDirection === 1) {
        store.stopReplay();
        renderUI('Paused');
      } else {
        store.startReplay(
          800,
          (_snap, meta) => {
            syncFormFromSnapshot(store.getCurrentSnapshot());
            renderUI(meta?.breakpointHit ? `Paused at Breakpoint #${store.currentIndex}` : null);
          },
          1
        );
        renderUI();
      }
    });

    playRevBtn.addEventListener('click', () => {
      if (store.isPlaying && store.playbackDirection === -1) {
        store.stopReplay();
        renderUI('Paused');
      } else {
        store.startReplay(
          800,
          (_snap, meta) => {
            syncFormFromSnapshot(store.getCurrentSnapshot());
            renderUI(meta?.breakpointHit ? `Paused at Breakpoint #${store.currentIndex}` : null);
          },
          -1
        );
        renderUI();
      }
    });

    breakpointBtn.addEventListener('click', () => {
      store.toggleBreakpoint(store.currentIndex);
      renderUI();
    });

    exportBtn.addEventListener('click', () => {
      const json = store.exportHistory();
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `esports-hub-timeline-${Date.now()}.json`;
      a.click();
      URL.revokeObjectURL(url);
    });

    importBtn.addEventListener('click', () => {
      importInput.click();
    });

    importInput.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const text = await file.text();
      const ok = store.importHistory(text);
      importInput.value = '';
      syncFormFromSnapshot(store.getCurrentSnapshot());
      renderUI(ok ? 'History Imported' : 'Invalid JSON File');
    });

    stateForm.addEventListener('submit', (e) => {
      e.preventDefault();
      store.stopReplay();
      const newState = {
        matchPhase: matchPhaseSelect.value,
        map: mapSelect.value,
        scoreBlue: Number(scoreBlueInput.value),
        scoreRed: Number(scoreRedInput.value),
        economyBank: Number(economyInput.value),
        ultStatus: ultStatusSelect.value,
        latencyMs: Number(latencyInput.value)
      };
      const label = commitLabelInput.value.trim() || 'Match State Mutation';
      store.commitSnapshot(newState, label);
      renderUI();
    });

    // Seed initial esports match telemetry snapshots
    store.commitSnapshot(
      {
        ...initialMatchState,
        matchPhase: 'LIVE',
        economyBank: 3200,
        latencyMs: 12
      },
      'Pistol Round Live'
    );

    store.commitSnapshot(
      {
        ...initialMatchState,
        matchPhase: 'LIVE',
        scoreBlue: 6,
        scoreRed: 4,
        economyBank: 19400,
        ultStatus: 'READY',
        latencyMs: 13
      },
      'Mid-Half Momentum Swing'
    );

    store.commitSnapshot(
      {
        ...initialMatchState,
        matchPhase: 'OVERTIME',
        scoreBlue: 12,
        scoreRed: 12,
        economyBank: 25000,
        ultStatus: 'READY',
        latencyMs: 18
      },
      'Overtime Decider Triggered'
    );

    store.commitSnapshot(
      {
        ...initialMatchState,
        matchPhase: 'COMPLETED',
        scoreBlue: 14,
        scoreRed: 12,
        economyBank: 28500,
        ultStatus: 'EXPENDED',
        latencyMs: 11
      },
      'Championship Match Point Won'
    );

    // Pre-mark Overtime Decider as an inspection breakpoint
    store.toggleBreakpoint(3);
    syncFormFromSnapshot(store.getCurrentSnapshot());
    renderUI();
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initEsportsTimeTravel);
  } else {
    initEsportsTimeTravel();
  }
}

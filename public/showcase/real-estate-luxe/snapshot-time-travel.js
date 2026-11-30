/**
 * Real Estate Luxe — Immutable State Snapshot & Bidirectional Time-Travel Debugger
 * Captures deep-frozen serializable state snapshots, computes granular property diffs,
 * supports bidirectional scrub playback with breakpoint inspection, and JSON import/export.
 */

const EXPORT_SCHEMA = 'real-estate-luxe-time-travel';
const EXPORT_VERSION = 1;

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function deepClone(value) {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (typeof structuredClone === 'function') {
    try {
      return structuredClone(value);
    } catch {
      // Fallback to JSON round-trip for objects structuredClone rejects
    }
  }
  return JSON.parse(JSON.stringify(value));
}

function deepFreeze(value) {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (!Object.isFrozen(value)) {
    Object.freeze(value);
  }
  const keys = Array.isArray(value) ? value.keys() : Object.keys(value);
  for (const key of keys) {
    deepFreeze(value[key]);
  }
  return value;
}

function flattenObject(obj, prefix = '', result = {}) {
  if (!isPlainObject(obj)) {
    return result;
  }
  for (const key of Object.keys(obj)) {
    const path = prefix ? `${prefix}.${key}` : key;
    const val = obj[key];
    if (isPlainObject(val) && Object.keys(val).length > 0) {
      flattenObject(val, path, result);
    } else {
      result[path] = val;
    }
  }
  return result;
}

export class RealEstateLuxeTimeTravelStore {
  /**
   * @param {object|null} [initialState=null]
   * @param {object} [options={}]
   */
  constructor(initialState = null, options = {}) {
    this.name = 'RealEstateLuxeTimeTravelStore';
    this.history = [];
    this.currentIndex = -1;
    this.breakpoints = new Set();
    this.isPlaying = false;
    this.playbackDirection = 1;
    this.playbackTimer = null;
    this.listeners = new Set();
    this.maxSnapshots = Number.isInteger(options.maxSnapshots) && options.maxSnapshots > 0
      ? options.maxSnapshots
      : 200;

    if (initialState !== null && initialState !== undefined) {
      this.commitSnapshot(initialState, options.initialLabel || 'Portfolio Initialized');
    }
  }

  /**
   * Commits an immutable snapshot at the current cursor.
   * If the cursor is in the past, any future branch beyond currentIndex is discarded.
   * @param {*} state
   * @param {string} [label='Snapshot']
   * @returns {object} Cloned snapshot record
   */
  commitSnapshot(state, label = 'Snapshot') {
    if (state === undefined) {
      throw new TypeError('Snapshot state cannot be undefined.');
    }

    const clonedState = deepClone(state);

    if (this.currentIndex >= 0 && this.currentIndex < this.history.length - 1) {
      this.history = this.history.slice(0, this.currentIndex + 1);
      for (const bp of [...this.breakpoints]) {
        if (bp >= this.history.length) {
          this.breakpoints.delete(bp);
        }
      }
    }

    const nextIndex = this.history.length;
    const snapshotRecord = deepFreeze({
      id: `snap-${nextIndex}-${Date.now().toString(36)}`,
      index: nextIndex,
      label: String(label || `Snapshot #${nextIndex}`),
      timestamp: Date.now(),
      state: clonedState
    });

    this.history.push(snapshotRecord);

    if (this.history.length > this.maxSnapshots) {
      this.history.shift();
      this.history = this.history.map((snap, idx) => deepFreeze({
        id: snap.id,
        index: idx,
        label: snap.label,
        timestamp: snap.timestamp,
        state: deepClone(snap.state)
      }));
      const shiftedBreakpoints = new Set();
      for (const bp of this.breakpoints) {
        if (bp > 0) {
          shiftedBreakpoints.add(bp - 1);
        }
      }
      this.breakpoints = shiftedBreakpoints;
    }

    this.currentIndex = this.history.length - 1;
    const result = this.getCurrentSnapshot();
    this.#emit('snapshot_committed', {
      snapshot: result,
      currentIndex: this.currentIndex,
      diff: this.getDiffAgainstPrevious()
    });
    return result;
  }

  /**
   * Returns a fresh deep clone of the snapshot at currentIndex, or null if empty.
   * @returns {object|null}
   */
  getCurrentSnapshot() {
    if (this.currentIndex < 0 || this.currentIndex >= this.history.length) {
      return null;
    }
    return deepClone(this.history[this.currentIndex]);
  }

  /**
   * Returns a fresh deep clone of the full timeline history.
   * @returns {Array<object>}
   */
  getHistory() {
    return this.history.map((snap) => deepClone(snap));
  }

  /**
   * Jumps the timeline cursor directly to the specified frame index (clamped).
   * @param {number} index
   * @returns {object|null}
   */
  stepTo(index) {
    if (this.history.length === 0) {
      return null;
    }
    const numericIndex = Number(index);
    if (Number.isNaN(numericIndex)) {
      return this.getCurrentSnapshot();
    }
    const clampedIndex = Math.max(0, Math.min(this.history.length - 1, Math.trunc(numericIndex)));
    this.currentIndex = clampedIndex;

    const snapshot = this.getCurrentSnapshot();
    const diff = this.getDiffAgainstPrevious();
    this.#emit('stepped', {
      snapshot,
      currentIndex: this.currentIndex,
      diff,
      hitBreakpoint: this.breakpoints.has(clampedIndex)
    });
    return snapshot;
  }

  /**
   * Steps one snapshot backward in time.
   * @returns {object|null}
   */
  undo() {
    if (this.history.length === 0) {
      return null;
    }
    if (this.currentIndex > 0) {
      return this.stepTo(this.currentIndex - 1);
    }
    return this.getCurrentSnapshot();
  }

  /**
   * Steps one snapshot forward in time.
   * @returns {object|null}
   */
  redo() {
    if (this.history.length === 0) {
      return null;
    }
    if (this.currentIndex < this.history.length - 1) {
      return this.stepTo(this.currentIndex + 1);
    }
    return this.getCurrentSnapshot();
  }

  /**
   * Computes granular property-level diffs between two state objects.
   * Nested plain objects are flattened to dot-notation paths.
   * @param {*} oldState
   * @param {*} newState
   * @returns {Array<{ key: string, type: 'added'|'removed'|'modified', oldValue: *, newValue: * }>}
   */
  computeDiff(oldState, newState) {
    if (oldState === null || oldState === undefined || newState === null || newState === undefined) {
      if (oldState === newState) return [];
      if (oldState === null || oldState === undefined) {
        return [{ key: '(root)', type: 'added', oldValue: undefined, newValue: deepClone(newState) }];
      }
      return [{ key: '(root)', type: 'removed', oldValue: deepClone(oldState), newValue: undefined }];
    }

    if (!isPlainObject(oldState) || !isPlainObject(newState)) {
      if (JSON.stringify(oldState) !== JSON.stringify(newState)) {
        return [{ key: '(root)', type: 'modified', oldValue: deepClone(oldState), newValue: deepClone(newState) }];
      }
      return [];
    }

    const flatOld = flattenObject(oldState);
    const flatNew = flattenObject(newState);
    const allKeys = new Set([...Object.keys(flatOld), ...Object.keys(flatNew)]);
    const diffs = [];

    for (const key of allKeys) {
      const hasOld = Object.prototype.hasOwnProperty.call(flatOld, key);
      const hasNew = Object.prototype.hasOwnProperty.call(flatNew, key);

      if (!hasOld && hasNew) {
        diffs.push({
          key,
          type: 'added',
          oldValue: undefined,
          newValue: deepClone(flatNew[key])
        });
      } else if (hasOld && !hasNew) {
        diffs.push({
          key,
          type: 'removed',
          oldValue: deepClone(flatOld[key]),
          newValue: undefined
        });
      } else if (JSON.stringify(flatOld[key]) !== JSON.stringify(flatNew[key])) {
        diffs.push({
          key,
          type: 'modified',
          oldValue: deepClone(flatOld[key]),
          newValue: deepClone(flatNew[key])
        });
      }
    }

    return diffs;
  }

  /**
   * Returns diffs comparing the immediately preceding snapshot to the current snapshot.
   * @returns {Array<object>}
   */
  getDiffAgainstPrevious() {
    if (this.currentIndex <= 0 || this.currentIndex >= this.history.length) {
      return [];
    }
    const prevState = this.history[this.currentIndex - 1].state;
    const currState = this.history[this.currentIndex].state;
    return this.computeDiff(prevState, currState);
  }

  /**
   * Breakpoint management for timeline inspection.
   */
  setBreakpoint(index) {
    const idx = Math.trunc(Number(index));
    if (Number.isInteger(idx) && idx >= 0 && idx < this.history.length) {
      this.breakpoints.add(idx);
      this.#emit('breakpoints_changed', { breakpoints: this.getBreakpoints() });
      return true;
    }
    return false;
  }

  removeBreakpoint(index) {
    const removed = this.breakpoints.delete(Math.trunc(Number(index)));
    if (removed) {
      this.#emit('breakpoints_changed', { breakpoints: this.getBreakpoints() });
    }
    return removed;
  }

  toggleBreakpoint(index) {
    const idx = Math.trunc(Number(index));
    if (this.breakpoints.has(idx)) {
      this.removeBreakpoint(idx);
      return false;
    }
    return this.setBreakpoint(idx);
  }

  hasBreakpoint(index) {
    return this.breakpoints.has(Math.trunc(Number(index)));
  }

  getBreakpoints() {
    return [...this.breakpoints].sort((a, b) => a - b);
  }

  /**
   * Starts bidirectional time-travel playback, pausing automatically on breakpoints.
   * @param {object|number} [configOrInterval=750]
   * @param {Function|null} [legacyOnStep=null]
   */
  startReplay(configOrInterval = 750, legacyOnStep = null) {
    const config = typeof configOrInterval === 'number'
      ? { intervalMs: configOrInterval, onStep: legacyOnStep }
      : (configOrInterval || {});

    const intervalMs = Math.max(80, Number(config.intervalMs) || 750);
    const direction = config.direction === -1 ? -1 : 1;
    const respectBreakpoints = config.respectBreakpoints !== false;
    const onStep = typeof config.onStep === 'function' ? config.onStep : null;
    const onBreakpoint = typeof config.onBreakpoint === 'function' ? config.onBreakpoint : null;

    this.stopReplay('restarted');
    if (this.history.length <= 1) {
      return false;
    }

    this.isPlaying = true;
    this.playbackDirection = direction;

    if (direction === 1 && this.currentIndex >= this.history.length - 1) {
      this.stepTo(0);
    } else if (direction === -1 && this.currentIndex <= 0) {
      this.stepTo(this.history.length - 1);
    }

    this.#emit('playback_started', { direction, intervalMs });

    this.playbackTimer = setInterval(() => {
      const canAdvance = direction === 1
        ? this.currentIndex < this.history.length - 1
        : this.currentIndex > 0;

      if (!canAdvance) {
        this.stopReplay('completed');
        return;
      }

      const snap = direction === 1 ? this.redo() : this.undo();
      if (onStep) onStep(snap);

      if (respectBreakpoints && this.breakpoints.has(this.currentIndex)) {
        this.stopReplay('breakpoint');
        this.#emit('breakpoint_hit', { index: this.currentIndex, snapshot: snap });
        if (onBreakpoint) onBreakpoint(snap);
      }
    }, intervalMs);

    return true;
  }

  /**
   * Stops active playback.
   * @param {string} [reason='manual']
   */
  stopReplay(reason = 'manual') {
    const wasPlaying = this.isPlaying;
    if (this.playbackTimer !== null) {
      clearInterval(this.playbackTimer);
      this.playbackTimer = null;
    }
    this.isPlaying = false;
    if (wasPlaying) {
      this.#emit('playback_stopped', { reason, currentIndex: this.currentIndex });
    }
  }

  /**
   * Serializes the complete timeline, cursor, and breakpoints to JSON.
   * @returns {string}
   */
  exportHistory() {
    return JSON.stringify({
      schema: EXPORT_SCHEMA,
      version: EXPORT_VERSION,
      exportedAt: Date.now(),
      currentIndex: this.currentIndex,
      breakpoints: this.getBreakpoints(),
      history: this.getHistory()
    }, null, 2);
  }

  /**
   * Restores timeline history, cursor position, and breakpoints from exported JSON.
   * @param {string|object} jsonPayload
   * @returns {boolean}
   */
  importHistory(jsonPayload) {
    try {
      this.stopReplay('import');
      const parsed = typeof jsonPayload === 'string' ? JSON.parse(jsonPayload) : jsonPayload;
      if (!parsed || !Array.isArray(parsed.history)) {
        return false;
      }

      const restoredHistory = parsed.history.map((snap, idx) => {
        if (!snap || typeof snap !== 'object' || !Object.prototype.hasOwnProperty.call(snap, 'state')) {
          throw new Error('Invalid snapshot record');
        }
        return deepFreeze({
          id: typeof snap.id === 'string' && snap.id ? snap.id : `snap-${idx}-imported`,
          index: idx,
          label: typeof snap.label === 'string' && snap.label ? snap.label : `Frame #${idx}`,
          timestamp: typeof snap.timestamp === 'number' ? snap.timestamp : Date.now(),
          state: deepClone(snap.state)
        });
      });

      this.history = restoredHistory;
      this.breakpoints = new Set(
        Array.isArray(parsed.breakpoints)
          ? parsed.breakpoints
            .map((bp) => Math.trunc(Number(bp)))
            .filter((bp) => Number.isInteger(bp) && bp >= 0 && bp < restoredHistory.length)
          : []
      );

      if (restoredHistory.length === 0) {
        this.currentIndex = -1;
      } else {
        const targetIndex = typeof parsed.currentIndex === 'number'
          ? parsed.currentIndex
          : restoredHistory.length - 1;
        this.currentIndex = Math.max(0, Math.min(restoredHistory.length - 1, Math.trunc(targetIndex)));
      }

      this.#emit('imported', {
        totalSnapshots: this.history.length,
        currentIndex: this.currentIndex
      });
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Subscribes to timeline store events. Returns an unsubscribe function.
   * @param {Function} callback
   * @returns {Function}
   */
  subscribe(callback) {
    if (typeof callback !== 'function') {
      return () => {};
    }
    this.listeners.add(callback);
    return () => {
      this.listeners.delete(callback);
    };
  }

  #emit(event, payload) {
    for (const listener of this.listeners) {
      listener(event, payload);
    }
  }
}

function seedDemoTimeline(store) {
  store.commitSnapshot({
    market: 'Beverly Hills',
    priceRangeUsd: { min: 5000000, max: 25000000 },
    minBeds: 4,
    waterfront: false,
    activeEstate: 'Villa Aurelia (90210)',
    savedEstates: [],
    offerStatus: 'BROWSING',
    priorityHold: true
  }, '1. Initial Portfolio Search');

  store.commitSnapshot({
    market: 'Malibu',
    priceRangeUsd: { min: 12000000, max: 40000000 },
    minBeds: 5,
    waterfront: true,
    activeEstate: 'Villa Aurelia (90210)',
    savedEstates: [],
    offerStatus: 'BROWSING',
    priorityHold: true
  }, '2. Apply Waterfront & Malibu Filter');

  store.commitSnapshot({
    market: 'Malibu',
    priceRangeUsd: { min: 12000000, max: 40000000 },
    minBeds: 5,
    waterfront: true,
    activeEstate: 'Carbon Beach Pavilion',
    savedEstates: ['est-malibu-01'],
    offerStatus: 'SHORTLISTED',
    priorityHold: true
  }, '3. Shortlist Oceanfront Pavilion');

  store.commitSnapshot({
    market: 'Malibu',
    priceRangeUsd: { min: 12000000, max: 40000000 },
    minBeds: 5,
    waterfront: true,
    activeEstate: 'Carbon Beach Pavilion',
    savedEstates: ['est-malibu-01', 'est-belair-07'],
    offerStatus: 'TOUR_BOOKED',
    concierge: 'Elena Vance',
    tourDate: '2026-12-05',
    priorityHold: true
  }, '4. Schedule Private Tour');

  store.commitSnapshot({
    market: 'Malibu',
    priceRangeUsd: { min: 12000000, max: 40000000 },
    minBeds: 5,
    waterfront: true,
    activeEstate: 'Carbon Beach Pavilion',
    savedEstates: ['est-malibu-01', 'est-belair-07'],
    offerStatus: 'OFFER_SUBMITTED',
    concierge: 'Elena Vance',
    tourDate: '2026-12-05',
    offerAmountUsd: 24500000
  }, '5. Submit $24.5M Offer (Clear Hold)');

  store.commitSnapshot({
    market: 'Malibu',
    priceRangeUsd: { min: 12000000, max: 40000000 },
    minBeds: 5,
    waterfront: true,
    activeEstate: 'Carbon Beach Pavilion',
    savedEstates: ['est-malibu-01', 'est-belair-07'],
    offerStatus: 'ESCROW_LOCKED',
    concierge: 'Elena Vance',
    tourDate: '2026-12-05',
    offerAmountUsd: 24500000,
    escrowDepositUsd: 1250000
  }, '6. Escrow Locked & Deposit Verified');

  store.setBreakpoint(4);
}

function formatVal(val) {
  if (val === undefined) return 'undefined';
  return JSON.stringify(val);
}

function initTimeTravelDebuggerUI() {
  const root = document.querySelector('[data-luxe-time-travel]');
  if (!root) return;

  const store = new RealEstateLuxeTimeTravelStore();
  seedDemoTimeline(store);

  const el = {
    frameBadge: root.querySelector('#frame-counter'),
    labelBadge: root.querySelector('#active-label'),
    playbackStatus: root.querySelector('#playback-status'),
    breakpointBadge: root.querySelector('#breakpoint-status'),
    scrubber: root.querySelector('#timeline-scrubber'),
    tickTrack: root.querySelector('#scrubber-ticks'),
    frameCursor: root.querySelector('#scrubber-cursor'),
    btnFirst: root.querySelector('#btn-first'),
    btnPlayRev: root.querySelector('#btn-play-rev'),
    btnStepBack: root.querySelector('#btn-step-back'),
    btnPlayToggle: root.querySelector('#btn-play-toggle'),
    btnStepFwd: root.querySelector('#btn-step-fwd'),
    btnLast: root.querySelector('#btn-last'),
    btnBreakpoint: root.querySelector('#btn-toggle-bp'),
    speedSelect: root.querySelector('#playback-speed'),
    btnExport: root.querySelector('#btn-export-json'),
    btnImport: root.querySelector('#btn-import-json'),
    importFileInput: root.querySelector('#import-file-input'),
    btnResetDemo: root.querySelector('#btn-reset-demo'),
    historyList: root.querySelector('#timeline-history-list'),
    diffSummary: root.querySelector('#diff-summary-badges'),
    diffList: root.querySelector('#diff-inspector-list'),
    snapshotJson: root.querySelector('#snapshot-json-view'),
    commitForm: root.querySelector('#commit-state-form'),
    inputLabel: root.querySelector('#commit-label'),
    inputMarket: root.querySelector('#commit-market'),
    inputEstate: root.querySelector('#commit-estate'),
    inputOffer: root.querySelector('#commit-offer'),
    inputStatus: root.querySelector('#commit-status'),
    inputWaterfront: root.querySelector('#commit-waterfront'),
    statusToast: root.querySelector('#debugger-toast')
  };

  let toastTimer = null;
  function showToast(message) {
    if (!el.statusToast) return;
    el.statusToast.textContent = message;
    el.statusToast.classList.add('visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.statusToast.classList.remove('visible');
    }, 2600);
  }

  function syncFormWithSnapshot(snapshot) {
    if (!snapshot || !isPlainObject(snapshot.state)) return;
    const s = snapshot.state;
    if (el.inputMarket && s.market !== undefined) el.inputMarket.value = String(s.market);
    if (el.inputEstate && s.activeEstate !== undefined) el.inputEstate.value = String(s.activeEstate);
    if (el.inputOffer) el.inputOffer.value = s.offerAmountUsd ? String(s.offerAmountUsd) : '';
    if (el.inputStatus && s.offerStatus !== undefined) el.inputStatus.value = String(s.offerStatus);
    if (el.inputWaterfront) el.inputWaterfront.checked = Boolean(s.waterfront);
  }

  function render() {
    const history = store.getHistory();
    const total = history.length;
    const idx = store.currentIndex;
    const current = store.getCurrentSnapshot();
    const maxIdx = Math.max(0, total - 1);
    const hasBp = store.hasBreakpoint(idx);

    el.frameBadge.textContent = total > 0 ? `Frame ${idx + 1} / ${total}` : 'Frame 0 / 0';
    el.labelBadge.textContent = current ? current.label : 'No Snapshot';

    if (store.isPlaying) {
      el.playbackStatus.textContent = store.playbackDirection === -1 ? 'Replaying Reverse' : 'Replaying Forward';
      el.playbackStatus.dataset.state = 'playing';
      el.btnPlayToggle.textContent = '⏸ Pause';
      el.btnPlayRev.textContent = store.playbackDirection === -1 ? '⏸ Rev' : '◀◀ Rev';
    } else {
      el.playbackStatus.textContent = hasBp ? 'Paused @ Breakpoint' : 'Paused';
      el.playbackStatus.dataset.state = hasBp ? 'breakpoint' : 'paused';
      el.btnPlayToggle.textContent = '▶ Play';
      el.btnPlayRev.textContent = '◀◀ Rev';
    }

    el.breakpointBadge.textContent = `${store.getBreakpoints().length} Breakpoint(s)`;
    el.btnBreakpoint.textContent = hasBp ? '● Remove Breakpoint' : '○ Set Breakpoint';
    el.btnBreakpoint.classList.toggle('active', hasBp);

    el.scrubber.min = '0';
    el.scrubber.max = String(maxIdx);
    el.scrubber.value = String(Math.max(0, idx));

    const pct = maxIdx > 0 ? (idx / maxIdx) * 100 : 0;
    el.frameCursor.style.left = `${pct}%`;
    el.frameCursor.setAttribute('data-frame', `#${idx + 1}`);

    el.tickTrack.innerHTML = '';
    history.forEach((snap, i) => {
      const tick = document.createElement('button');
      tick.type = 'button';
      tick.className = 'scrubber-tick';
      if (i === idx) tick.classList.add('current');
      if (store.hasBreakpoint(i)) tick.classList.add('has-breakpoint');
      const tickPct = maxIdx > 0 ? (i / maxIdx) * 100 : 0;
      tick.style.left = `${tickPct}%`;
      tick.title = `Frame ${i + 1}: ${snap.label}${store.hasBreakpoint(i) ? ' (Breakpoint)' : ''}`;
      tick.setAttribute('aria-label', tick.title);
      tick.addEventListener('click', () => {
        store.stopReplay('manual');
        store.stepTo(i);
      });
      el.tickTrack.appendChild(tick);
    });

    el.btnFirst.disabled = idx <= 0;
    el.btnStepBack.disabled = idx <= 0;
    el.btnStepFwd.disabled = idx >= total - 1;
    el.btnLast.disabled = idx >= total - 1;

    // History timeline list
    el.historyList.innerHTML = '';
    history.forEach((snap, i) => {
      const row = document.createElement('div');
      row.className = `timeline-frame-item${i === idx ? ' active' : ''}${store.hasBreakpoint(i) ? ' has-bp' : ''}`;

      const selectBtn = document.createElement('button');
      selectBtn.type = 'button';
      selectBtn.className = 'frame-select-btn';
      selectBtn.innerHTML = `
        <span class="frame-index">#${i + 1}</span>
        <span class="frame-label"></span>
        <span class="frame-time">${new Date(snap.timestamp).toLocaleTimeString()}</span>
      `;
      selectBtn.querySelector('.frame-label').textContent = snap.label;
      selectBtn.addEventListener('click', () => {
        store.stopReplay('manual');
        store.stepTo(i);
      });

      const bpBtn = document.createElement('button');
      bpBtn.type = 'button';
      bpBtn.className = `bp-dot-btn${store.hasBreakpoint(i) ? ' active' : ''}`;
      bpBtn.title = store.hasBreakpoint(i) ? 'Remove breakpoint' : 'Set breakpoint';
      bpBtn.textContent = store.hasBreakpoint(i) ? '●' : '○';
      bpBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        store.toggleBreakpoint(i);
      });

      row.appendChild(selectBtn);
      row.appendChild(bpBtn);
      el.historyList.appendChild(row);
    });

    const activeRow = el.historyList.querySelector('.timeline-frame-item.active');
    if (activeRow) {
      const rowTop = activeRow.offsetTop;
      const rowBottom = rowTop + activeRow.offsetHeight;
      if (rowTop < el.historyList.scrollTop) {
        el.historyList.scrollTop = rowTop;
      } else if (rowBottom > el.historyList.scrollTop + el.historyList.clientHeight) {
        el.historyList.scrollTop = rowBottom - el.historyList.clientHeight;
      }
    }

    // Diff inspector
    const diffs = store.getDiffAgainstPrevious();
    const addedCount = diffs.filter((d) => d.type === 'added').length;
    const removedCount = diffs.filter((d) => d.type === 'removed').length;
    const modifiedCount = diffs.filter((d) => d.type === 'modified').length;

    el.diffSummary.innerHTML = idx === 0
      ? '<span class="summary-pill summary-neutral">Genesis Snapshot</span>'
      : `
        <span class="summary-pill summary-added">+${addedCount} Added</span>
        <span class="summary-pill summary-modified">~${modifiedCount} Modified</span>
        <span class="summary-pill summary-removed">-${removedCount} Removed</span>
      `;

    el.diffList.innerHTML = '';
    if (idx === 0 && current) {
      const genesisNote = document.createElement('div');
      genesisNote.className = 'diff-empty';
      genesisNote.textContent = 'Initial snapshot frame. Step forward to inspect property diffs.';
      el.diffList.appendChild(genesisNote);
    } else if (diffs.length === 0) {
      const noChanges = document.createElement('div');
      noChanges.className = 'diff-empty';
      noChanges.textContent = 'No property mutations compared to previous snapshot.';
      el.diffList.appendChild(noChanges);
    } else {
      for (const entry of diffs) {
        const card = document.createElement('div');
        card.className = `diff-entry diff-${entry.type}`;

        const badge = document.createElement('span');
        badge.className = `diff-badge badge-${entry.type}`;
        badge.textContent = entry.type.toUpperCase();

        const keyEl = document.createElement('code');
        keyEl.className = 'diff-key';
        keyEl.textContent = entry.key;

        const valEl = document.createElement('div');
        valEl.className = 'diff-values';

        if (entry.type === 'added') {
          const addedVal = document.createElement('span');
          addedVal.className = 'val-added';
          addedVal.textContent = `+ ${formatVal(entry.newValue)}`;
          valEl.appendChild(addedVal);
        } else if (entry.type === 'removed') {
          const removedVal = document.createElement('span');
          removedVal.className = 'val-removed';
          removedVal.textContent = `- ${formatVal(entry.oldValue)}`;
          valEl.appendChild(removedVal);
        } else {
          const oldVal = document.createElement('span');
          oldVal.className = 'val-old';
          oldVal.textContent = formatVal(entry.oldValue);

          const arrow = document.createElement('span');
          arrow.className = 'val-arrow';
          arrow.textContent = '→';

          const newVal = document.createElement('span');
          newVal.className = 'val-new';
          newVal.textContent = formatVal(entry.newValue);

          valEl.append(oldVal, arrow, newVal);
        }

        card.append(badge, keyEl, valEl);
        el.diffList.appendChild(card);
      }
    }

    el.snapshotJson.textContent = current
      ? JSON.stringify(current.state, null, 2)
      : '// Empty timeline';
  }

  store.subscribe((event, payload) => {
    if (event === 'breakpoint_hit') {
      showToast(`Paused at Breakpoint (Frame #${payload.index + 1})`);
    }
    if (event === 'stepped' || event === 'snapshot_committed' || event === 'imported') {
      syncFormWithSnapshot(store.getCurrentSnapshot());
    }
    render();
  });

  el.scrubber.addEventListener('input', (e) => {
    store.stopReplay('manual');
    store.stepTo(Number(e.target.value));
  });

  el.btnFirst.addEventListener('click', () => {
    store.stopReplay('manual');
    store.stepTo(0);
  });

  el.btnLast.addEventListener('click', () => {
    store.stopReplay('manual');
    store.stepTo(store.history.length - 1);
  });

  el.btnStepBack.addEventListener('click', () => {
    store.stopReplay('manual');
    store.undo();
  });

  el.btnStepFwd.addEventListener('click', () => {
    store.stopReplay('manual');
    store.redo();
  });

  el.btnPlayToggle.addEventListener('click', () => {
    if (store.isPlaying && store.playbackDirection === 1) {
      store.stopReplay('manual');
    } else {
      const intervalMs = Number(el.speedSelect.value) || 750;
      store.startReplay({ direction: 1, intervalMs });
    }
  });

  el.btnPlayRev.addEventListener('click', () => {
    if (store.isPlaying && store.playbackDirection === -1) {
      store.stopReplay('manual');
    } else {
      const intervalMs = Number(el.speedSelect.value) || 750;
      store.startReplay({ direction: -1, intervalMs });
    }
  });

  el.btnBreakpoint.addEventListener('click', () => {
    if (store.currentIndex < 0) return;
    const added = store.toggleBreakpoint(store.currentIndex);
    showToast(added
      ? `Breakpoint set on Frame #${store.currentIndex + 1}`
      : `Breakpoint removed from Frame #${store.currentIndex + 1}`);
  });

  el.btnExport.addEventListener('click', () => {
    const json = store.exportHistory();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `real-estate-luxe-timeline-${Date.now()}.json`;
    link.click();
    URL.revokeObjectURL(url);
    showToast(`Exported ${store.history.length} snapshot(s) to JSON`);
  });

  el.btnImport.addEventListener('click', () => {
    el.importFileInput.click();
  });

  el.importFileInput.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const ok = store.importHistory(String(reader.result || ''));
      showToast(ok ? 'Timeline JSON imported successfully' : 'Invalid timeline JSON payload');
    };
    reader.readAsText(file);
    e.target.value = '';
  });

  el.btnResetDemo.addEventListener('click', () => {
    store.stopReplay('reset');
    store.history = [];
    store.currentIndex = -1;
    store.breakpoints.clear();
    seedDemoTimeline(store);
    showToast('Reset timeline to Real Estate Luxe demo session');
  });

  el.commitForm.addEventListener('submit', (e) => {
    e.preventDefault();
    store.stopReplay('manual');
    const current = store.getCurrentSnapshot();
    const nextState = current && isPlainObject(current.state) ? deepClone(current.state) : {};

    nextState.market = el.inputMarket.value.trim() || 'Beverly Hills';
    nextState.activeEstate = el.inputEstate.value.trim() || 'Villa Aurelia';
    nextState.offerStatus = el.inputStatus.value;
    nextState.waterfront = el.inputWaterfront.checked;

    const offerRaw = el.inputOffer.value.trim();
    if (offerRaw) {
      nextState.offerAmountUsd = Number(offerRaw);
    } else {
      delete nextState.offerAmountUsd;
    }

    const label = el.inputLabel.value.trim() || `Update ${nextState.offerStatus}`;
    store.commitSnapshot(nextState, label);
    el.inputLabel.value = '';
    showToast(`Committed "${label}"`);
  });

  syncFormWithSnapshot(store.getCurrentSnapshot());
  render();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initTimeTravelDebuggerUI);
  } else {
    initTimeTravelDebuggerUI();
  }
}

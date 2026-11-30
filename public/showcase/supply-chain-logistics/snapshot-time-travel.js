/**
 * Supply Chain Logistics - Immutable State Snapshot & Bidirectional Time-Travel Debugger
 * 
 * Issue #4191 - Nexus Spring of Code 2026 (NSoC '26)
 * Target: public/showcase/supply-chain-logistics/
 *
 * Implements an isolated immutable state timeline and time-travel replay engine
 * for supply chain logistics that captures serializable state snapshots, computes
 * recursive property diffs, and provides bidirectional scrub playback with breakpoint inspection.
 */

export const REPLAY_SCHEMA = 'supply-chain-logistics-time-travel-v1';

/**
 * Checks whether a value is a plain JavaScript object.
 * @param {*} value
 * @returns {boolean}
 */
export function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Validates and deep-clones a JSON-serializable value.
 * Throws TypeError on functions, circular references, undefined, and non-finite numbers.
 * @param {*} value
 * @returns {*}
 */
export function cloneSerializable(value) {
  if (value === undefined || typeof value === 'function' || typeof value === 'symbol') {
    throw new TypeError('Snapshot state must be JSON-serializable (cannot contain undefined, function, or symbol at root).');
  }

  let serialized;
  try {
    serialized = JSON.stringify(value, (_key, val) => {
      if (typeof val === 'function' || typeof val === 'symbol' || typeof val === 'bigint') {
        throw new TypeError(`Unsupported non-serializable value of type "${typeof val}" in state snapshot.`);
      }
      if (typeof val === 'number' && !Number.isFinite(val)) {
        throw new TypeError('State snapshot cannot contain NaN or Infinity.');
      }
      return val;
    });
  } catch (err) {
    if (err instanceof TypeError && err.message && err.message.toLowerCase().includes('circular')) {
      throw new TypeError('State snapshot cannot contain circular references.');
    }
    throw err;
  }

  if (serialized === undefined) {
    throw new TypeError('Snapshot state must be JSON-serializable.');
  }

  return JSON.parse(serialized);
}

/**
 * Recursively freezes an object or array graph in place to guarantee deep immutability.
 * @param {*} obj
 * @returns {*}
 */
export function deepFreeze(obj) {
  if (obj === null || typeof obj !== 'object') {
    return obj;
  }
  Object.freeze(obj);
  const keys = Object.keys(obj);
  for (const key of keys) {
    const val = obj[key];
    if (val !== null && typeof val === 'object' && !Object.isFrozen(val)) {
      deepFreeze(val);
    }
  }
  return obj;
}

/**
 * Resolves a property path (e.g. "vessel.location.lat" or "waypoints.0.port") on an object.
 * @param {*} obj
 * @param {string} path
 * @returns {{ found: boolean, value: * }}
 */
export function resolvePropertyPath(obj, path) {
  if (obj === null || typeof obj !== 'object' || !path) {
    return { found: false, value: undefined };
  }
  const segments = String(path)
    .replace(/\[(\d+)\]/g, '.$1')
    .split('.')
    .filter(Boolean);

  let current = obj;
  for (const segment of segments) {
    if (current === null || typeof current !== 'object' || !(segment in current)) {
      return { found: false, value: undefined };
    }
    current = current[segment];
  }
  return { found: true, value: current };
}

/**
 * Computes recursive property-level diff between two states.
 * Returns added, removed, and modified changes with summary counts.
 * @param {*} prevState
 * @param {*} nextState
 * @param {string} [prefix='']
 * @returns {{ added: number, removed: number, modified: number, total: number, changes: Array<{ path: string, key: string, kind: 'added'|'removed'|'modified', oldValue: *, newValue: * }> }}
 */
export function computeStateDiff(prevState, nextState, prefix = '') {
  const changes = [];

  function walk(a, b, path) {
    if (Object.is(a, b)) {
      return;
    }

    const bothObjects = isPlainObject(a) && isPlainObject(b);
    const bothArrays = Array.isArray(a) && Array.isArray(b);

    if (bothObjects) {
      const keys = Array.from(new Set([...Object.keys(a), ...Object.keys(b)]));
      for (const key of keys) {
        const nextPath = path ? `${path}.${key}` : key;
        const inA = Object.prototype.hasOwnProperty.call(a, key);
        const inB = Object.prototype.hasOwnProperty.call(b, key);

        if (!inA && inB) {
          changes.push({
            path: nextPath,
            key,
            kind: 'added',
            oldValue: undefined,
            newValue: cloneSerializable(b[key])
          });
        } else if (inA && !inB) {
          changes.push({
            path: nextPath,
            key,
            kind: 'removed',
            oldValue: cloneSerializable(a[key]),
            newValue: undefined
          });
        } else {
          walk(a[key], b[key], nextPath);
        }
      }
      return;
    }

    if (bothArrays) {
      const maxLen = Math.max(a.length, b.length);
      for (let i = 0; i < maxLen; i++) {
        const nextPath = `${path}[${i}]`;
        if (i >= a.length) {
          changes.push({
            path: nextPath,
            key: String(i),
            kind: 'added',
            oldValue: undefined,
            newValue: cloneSerializable(b[i])
          });
        } else if (i >= b.length) {
          changes.push({
            path: nextPath,
            key: String(i),
            kind: 'removed',
            oldValue: cloneSerializable(a[i]),
            newValue: undefined
          });
        } else {
          walk(a[i], b[i], nextPath);
        }
      }
      return;
    }

    if (a === undefined && b !== undefined) {
      changes.push({
        path: path || '(root)',
        key: path || '(root)',
        kind: 'added',
        oldValue: undefined,
        newValue: cloneSerializable(b)
      });
      return;
    }

    if (a !== undefined && b === undefined) {
      changes.push({
        path: path || '(root)',
        key: path || '(root)',
        kind: 'removed',
        oldValue: cloneSerializable(a),
        newValue: undefined
      });
      return;
    }

    changes.push({
      path: path || '(root)',
      key: path || '(root)',
      kind: 'modified',
      oldValue: cloneSerializable(a),
      newValue: cloneSerializable(b)
    });
  }

  walk(prevState, nextState, prefix);

  let added = 0;
  let removed = 0;
  let modified = 0;
  for (const c of changes) {
    if (c.kind === 'added') added++;
    else if (c.kind === 'removed') removed++;
    else if (c.kind === 'modified') modified++;
  }

  return {
    added,
    removed,
    modified,
    total: changes.length,
    changes
  };
}

/**
 * Class SupplyChainLogisticsTimeTravelStore
 * Manages immutable timeline snapshots, bidirectional scrubbing, playback,
 * diff computation, breakpoint inspection, and JSON export/import.
 */
export class SupplyChainLogisticsTimeTravelStore {
  /**
   * @param {*|null} [initialState=null]
   * @param {{ maxSnapshots?: number, initialLabel?: string }} [options={}]
   */
  constructor(initialState = null, options = {}) {
    this.history = [];
    this.currentIndex = -1;
    this.maxSnapshots = Number.isInteger(options.maxSnapshots) && options.maxSnapshots > 0
      ? options.maxSnapshots
      : 300;
    this.breakpoints = new Set();
    this.watchRules = [];
    this.listeners = new Set();
    this.playbackTimer = null;
    this.isPlaying = false;
    this.playbackDirection = 1; // 1 = forward, -1 = reverse
    this.playbackIntervalMs = 600;

    if (initialState !== null && initialState !== undefined) {
      this.commitSnapshot(initialState, options.initialLabel || 'Initial Freight State');
    }
  }

  /**
   * Commits a new immutable snapshot to the timeline.
   * If scrubbing back in time, future history is truncated (standard branch commit).
   * @param {*} state - Target state object
   * @param {string} [label='Snapshot'] - Frame descriptive label
   * @returns {object} Deeply frozen committed snapshot
   */
  commitSnapshot(state, label = 'Snapshot') {
    const cloned = cloneSerializable(state);
    deepFreeze(cloned);

    // Truncate future history if user navigated into past frames
    if (this.currentIndex >= 0 && this.currentIndex < this.history.length - 1) {
      this.history = this.history.slice(0, this.currentIndex + 1);

      // Prune frame breakpoints that sat in truncated future
      for (const bp of Array.from(this.breakpoints)) {
        if (bp > this.currentIndex) {
          this.breakpoints.delete(bp);
        }
      }
    }

    const snapshot = {
      id: `sc-snap-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      index: this.history.length,
      label: String(label || 'Snapshot'),
      timestamp: Date.now(),
      state: cloned
    };

    deepFreeze(snapshot);
    this.history.push(snapshot);

    // Enforce max snapshots capacity FIFO
    if (this.history.length > this.maxSnapshots) {
      this.history.shift();
      // Re-index snapshots and adjust breakpoints
      const updatedBreakpoints = new Set();
      this.history = this.history.map((s, idx) => {
        const reindexed = { ...s, index: idx };
        deepFreeze(reindexed);
        return reindexed;
      });
      for (const bp of this.breakpoints) {
        if (bp > 0) {
          updatedBreakpoints.add(bp - 1);
        }
      }
      this.breakpoints = updatedBreakpoints;
    }

    this.currentIndex = this.history.length - 1;

    this.notify('snapshot_committed', {
      snapshot: this.getCurrentSnapshot(),
      currentIndex: this.currentIndex,
      historyLength: this.history.length
    });

    return this.getCurrentSnapshot();
  }

  /**
   * Jumps the timeline cursor to a target index with bounds clamping.
   * @param {number} index
   * @returns {object|null} The snapshot at target index
   */
  stepTo(index) {
    if (this.history.length === 0) {
      return null;
    }

    const numeric = Number(index);
    if (!Number.isFinite(numeric)) {
      throw new TypeError(`Invalid index: expected a finite number, received ${index}`);
    }

    const safeIndex = Math.trunc(numeric);
    this.currentIndex = Math.max(0, Math.min(this.history.length - 1, safeIndex));

    const currentSnapshot = this.getCurrentSnapshot();
    const diff = this.getDiffAgainstPrevious();

    this.notify('stepped', {
      snapshot: currentSnapshot,
      currentIndex: this.currentIndex,
      diff
    });

    return currentSnapshot;
  }

  /**
   * Steps one frame backward in time (Undo).
   * Clamps at 0.
   * @returns {object|null}
   */
  undo() {
    if (this.history.length === 0) return null;
    if (this.currentIndex > 0) {
      return this.stepTo(this.currentIndex - 1);
    }
    return null;
  }

  /**
   * Steps one frame forward in time (Redo).
   * Clamps at history.length - 1.
   * @returns {object|null}
   */
  redo() {
    if (this.history.length === 0) return null;
    if (this.currentIndex < this.history.length - 1) {
      return this.stepTo(this.currentIndex + 1);
    }
    return null;
  }

  /**
   * Returns a fresh deep clone of the snapshot at the current playhead position.
   * @returns {object|null}
   */
  getCurrentSnapshot() {
    if (this.currentIndex < 0 || this.currentIndex >= this.history.length) {
      return null;
    }
    return cloneSerializable(this.history[this.currentIndex]);
  }

  /**
   * Returns a fresh deep clone of the current state at the playhead position.
   * @returns {*|null}
   */
  getCurrentState() {
    const snap = this.getCurrentSnapshot();
    return snap ? snap.state : null;
  }

  /**
   * Returns the total count of recorded snapshots.
   * @returns {number}
   */
  getLength() {
    return this.history.length;
  }

  /**
   * Computes property diff between two states.
   * @param {*} oldState
   * @param {*} newState
   * @returns {object}
   */
  computeDiff(oldState, newState) {
    return computeStateDiff(oldState, newState);
  }

  /**
   * Computes diff between current snapshot and the immediate previous snapshot.
   * @returns {object|null}
   */
  getDiffAgainstPrevious() {
    if (this.currentIndex <= 0 || this.history.length < 2) {
      return {
        added: 0,
        removed: 0,
        modified: 0,
        total: 0,
        changes: [],
        isRoot: true
      };
    }
    const prev = this.history[this.currentIndex - 1].state;
    const curr = this.history[this.currentIndex].state;
    return {
      ...this.computeDiff(prev, curr),
      isRoot: false
    };
  }

  /**
   * Adds a breakpoint to a specific frame index.
   * @param {number} index
   * @returns {boolean}
   */
  addBreakpoint(index) {
    const idx = Math.trunc(Number(index));
    if (Number.isFinite(idx) && idx >= 0) {
      this.breakpoints.add(idx);
      this.notify('breakpoint_changed', { breakpoints: this.getBreakpoints() });
      return true;
    }
    return false;
  }

  /**
   * Removes a breakpoint from a specific frame index.
   * @param {number} index
   * @returns {boolean}
   */
  removeBreakpoint(index) {
    const idx = Math.trunc(Number(index));
    const result = this.breakpoints.delete(idx);
    if (result) {
      this.notify('breakpoint_changed', { breakpoints: this.getBreakpoints() });
    }
    return result;
  }

  /**
   * Toggles a breakpoint at a specific index.
   * @param {number} index
   * @returns {boolean} New breakpoint state (true = set, false = removed)
   */
  toggleBreakpoint(index) {
    const idx = Math.trunc(Number(index));
    if (this.breakpoints.has(idx)) {
      this.removeBreakpoint(idx);
      return false;
    } else {
      this.addBreakpoint(idx);
      return true;
    }
  }

  /**
   * Checks if a frame has a breakpoint.
   * @param {number} index
   * @returns {boolean}
   */
  hasBreakpoint(index) {
    return this.breakpoints.has(Math.trunc(Number(index)));
  }

  /**
   * Returns a sorted list of active frame breakpoints.
   * @returns {number[]}
   */
  getBreakpoints() {
    return Array.from(this.breakpoints).sort((a, b) => a - b);
  }

  /**
   * Adds a conditional watch rule.
   * @param {string} path - Property path to inspect (e.g. 'status' or 'telemetry.tempC')
   * @param {*} expectedValue - Expected value or comparison condition
   * @returns {object} The created watch rule
   */
  addWatchRule(path, expectedValue) {
    if (!path || typeof path !== 'string') {
      throw new TypeError('Watch rule property path must be a non-empty string.');
    }
    const rule = {
      id: `watch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      path: path.trim(),
      expectedValue: cloneSerializable(expectedValue)
    };
    this.watchRules.push(rule);
    this.notify('watch_rules_changed', { watchRules: [...this.watchRules] });
    return rule;
  }

  /**
   * Removes a watch rule by its id.
   * @param {string} id
   * @returns {boolean}
   */
  removeWatchRule(id) {
    const initialLen = this.watchRules.length;
    this.watchRules = this.watchRules.filter(r => r.id !== id);
    if (this.watchRules.length !== initialLen) {
      this.notify('watch_rules_changed', { watchRules: [...this.watchRules] });
      return true;
    }
    return false;
  }

  /**
   * Checks whether the given index or state triggers any frame breakpoint or watch condition.
   * @param {number} index
   * @returns {{ hit: boolean, type: 'frame'|'watch'|null, detail: string|null }}
   */
  checkBreakpointHit(index) {
    if (this.hasBreakpoint(index)) {
      return { hit: true, type: 'frame', detail: `Frame #${index} breakpoint` };
    }

    if (this.watchRules.length > 0 && index >= 0 && index < this.history.length) {
      const state = this.history[index].state;
      for (const rule of this.watchRules) {
        const resolved = resolvePropertyPath(state, rule.path);
        if (resolved.found && JSON.stringify(resolved.value) === JSON.stringify(rule.expectedValue)) {
          return {
            hit: true,
            type: 'watch',
            detail: `Watch rule triggered: ${rule.path} === ${JSON.stringify(rule.expectedValue)}`
          };
        }
      }
    }

    return { hit: false, type: null, detail: null };
  }

  /**
   * Starts playback in forward (1) or reverse (-1) direction.
   * Stops automatically at timeline boundary or upon hitting a breakpoint.
   * @param {{ speedMs?: number, direction?: number }} [options={}]
   * @returns {boolean}
   */
  play(options = {}) {
    if (this.history.length <= 1) {
      return false;
    }

    this.pause();
    this.isPlaying = true;
    this.playbackDirection = options.direction === -1 ? -1 : 1;
    if (Number.isFinite(options.speedMs) && options.speedMs > 20) {
      this.playbackIntervalMs = Math.trunc(options.speedMs);
    }

    // Auto-loop / wrap if already at the boundary in play direction
    if (this.playbackDirection === 1 && this.currentIndex >= this.history.length - 1) {
      this.stepTo(0);
    } else if (this.playbackDirection === -1 && this.currentIndex <= 0) {
      this.stepTo(this.history.length - 1);
    }

    this.notify('playback_started', {
      direction: this.playbackDirection,
      speedMs: this.playbackIntervalMs
    });

    this.playbackTimer = setInterval(() => {
      const targetIndex = this.currentIndex + this.playbackDirection;

      // Check boundary
      if (targetIndex < 0 || targetIndex >= this.history.length) {
        this.pause();
        this.notify('playback_ended', { reachedBoundary: true, currentIndex: this.currentIndex });
        return;
      }

      this.stepTo(targetIndex);

      // Check breakpoint hit
      const bp = this.checkBreakpointHit(this.currentIndex);
      if (bp.hit) {
        this.pause();
        this.notify('breakpoint_hit', {
          index: this.currentIndex,
          type: bp.type,
          detail: bp.detail
        });
      }
    }, this.playbackIntervalMs);

    return true;
  }

  /**
   * Pauses active timeline playback.
   */
  pause() {
    if (this.playbackTimer) {
      clearInterval(this.playbackTimer);
      this.playbackTimer = null;
    }
    const wasPlaying = this.isPlaying;
    this.isPlaying = false;
    if (wasPlaying) {
      this.notify('playback_paused', { currentIndex: this.currentIndex });
    }
  }

  /**
   * Toggles playback state.
   * @param {{ speedMs?: number, direction?: number }} [options={}]
   * @returns {boolean} isPlaying
   */
  togglePlay(options = {}) {
    if (this.isPlaying) {
      this.pause();
      return false;
    } else {
      this.play(options);
      return true;
    }
  }

  /**
   * Exports full timeline history into a serializable JSON string.
   * @returns {string} JSON string
   */
  exportHistory() {
    const payload = {
      schema: REPLAY_SCHEMA,
      version: '1.0.0',
      exportedAt: new Date().toISOString(),
      timestamp: Date.now(),
      currentIndex: this.currentIndex,
      snapshotCount: this.history.length,
      breakpoints: this.getBreakpoints(),
      watchRules: this.watchRules.map(r => ({ ...r })),
      snapshots: this.history.map(s => ({
        id: s.id,
        index: s.index,
        label: s.label,
        timestamp: s.timestamp,
        state: cloneSerializable(s.state)
      }))
    };
    return JSON.stringify(payload, null, 2);
  }

  /**
   * Imports timeline history from a JSON string or parsed object.
   * Validates schema, immutability, and restores cursor position.
   * @param {string|object} jsonStrOrObj
   * @returns {boolean} Success status
   */
  importHistory(jsonStrOrObj) {
    this.pause();
    try {
      const parsed = typeof jsonStrOrObj === 'string'
        ? JSON.parse(jsonStrOrObj)
        : jsonStrOrObj;

      if (!parsed || typeof parsed !== 'object') {
        throw new TypeError('Invalid replay payload: root must be an object.');
      }

      if (!Array.isArray(parsed.snapshots) || parsed.snapshots.length === 0) {
        throw new TypeError('Invalid replay payload: snapshots array is required and must not be empty.');
      }

      const importedSnapshots = [];
      for (let i = 0; i < parsed.snapshots.length; i++) {
        const item = parsed.snapshots[i];
        if (!item || typeof item !== 'object') {
          throw new TypeError(`Malformed snapshot at index ${i}`);
        }
        const clonedState = cloneSerializable(item.state || {});
        deepFreeze(clonedState);

        const snap = {
          id: item.id || `sc-imported-${i}`,
          index: i,
          label: String(item.label || `Replay Frame ${i}`),
          timestamp: Number.isFinite(item.timestamp) ? item.timestamp : Date.now(),
          state: clonedState
        };
        deepFreeze(snap);
        importedSnapshots.push(snap);
      }

      this.history = importedSnapshots;

      // Restore breakpoints
      this.breakpoints.clear();
      if (Array.isArray(parsed.breakpoints)) {
        for (const bp of parsed.breakpoints) {
          if (Number.isInteger(bp) && bp >= 0 && bp < this.history.length) {
            this.breakpoints.add(bp);
          }
        }
      }

      // Restore watch rules
      this.watchRules = [];
      if (Array.isArray(parsed.watchRules)) {
        for (const wr of parsed.watchRules) {
          if (wr && typeof wr.path === 'string') {
            this.watchRules.push({
              id: wr.id || `watch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              path: wr.path,
              expectedValue: cloneSerializable(wr.expectedValue)
            });
          }
        }
      }

      // Restore currentIndex
      const targetIndex = Number.isInteger(parsed.currentIndex)
        ? parsed.currentIndex
        : this.history.length - 1;

      this.currentIndex = Math.max(0, Math.min(this.history.length - 1, targetIndex));

      this.notify('history_imported', {
        count: this.history.length,
        currentIndex: this.currentIndex
      });
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Resets timeline to an empty or given seed state.
   * @param {*|null} [seedState=null]
   * @param {string} [seedLabel='Initial State']
   */
  resetTimeline(seedState = null, seedLabel = 'Initial State') {
    this.pause();
    this.history = [];
    this.currentIndex = -1;
    this.breakpoints.clear();
    this.watchRules = [];

    if (seedState !== null && seedState !== undefined) {
      this.commitSnapshot(seedState, seedLabel);
    } else {
      this.notify('timeline_reset', { historyLength: 0 });
    }
  }

  /**
   * Subscribes a listener callback to timeline events.
   * @param {Function} listener
   * @returns {Function} Unsubscribe function
   */
  subscribe(listener) {
    if (typeof listener !== 'function') {
      throw new TypeError('Subscriber listener must be a function.');
    }
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Broadcasts an event to all subscribers.
   * @param {string} eventType
   * @param {object} data
   */
  notify(eventType, data) {
    const payload = {
      event: eventType,
      data,
      timestamp: Date.now()
    };
    for (const listener of this.listeners) {
      try {
        listener(payload);
      } catch (err) {
        console.error('Subscriber error in SupplyChainLogisticsTimeTravelStore:', err);
      }
    }
  }
}

/**
 * Standard Supply Chain Logistics Sample Seed Generator
 * Produces multi-step freight logistics lifecycle records for realistic UI demonstration.
 */
export function createSupplyChainSampleStates() {
  return [
    {
      label: 'Shipment Manifest Registered',
      state: {
        consignmentId: 'LOG-GLOBAL-8942',
        vessel: { name: 'Pacific Titan', imo: '9845210', flag: 'Panama' },
        carrier: 'Apex Maritime Freight',
        originPort: 'Rotterdam Port (NLRTM)',
        destinationPort: 'Singapore Keppel Terminal (SGSIN)',
        routeSegment: 'BERTH_LOADING',
        status: 'MANIFEST_REGISTERED',
        temperatureC: 3.8,
        humidityPercent: 62,
        activeContainers: 48,
        clearanceHold: false,
        etaEpoch: Date.now() + 86400000 * 14,
        checkpointsPassed: ['ROTTERDAM_TERMINAL_3'],
        cargoDetails: {
          category: 'Pharmaceutical Cold-Chain',
          refrigerationActive: true,
          grossWeightTons: 1420
        }
      }
    },
    {
      label: 'Departed Rotterdam Hub into English Channel',
      state: {
        consignmentId: 'LOG-GLOBAL-8942',
        vessel: { name: 'Pacific Titan', imo: '9845210', flag: 'Panama' },
        carrier: 'Apex Maritime Freight',
        originPort: 'Rotterdam Port (NLRTM)',
        destinationPort: 'Singapore Keppel Terminal (SGSIN)',
        routeSegment: 'ENGLISH_CHANNEL',
        status: 'IN_TRANSIT',
        temperatureC: 3.9,
        humidityPercent: 63,
        activeContainers: 48,
        clearanceHold: false,
        etaEpoch: Date.now() + 86400000 * 13,
        checkpointsPassed: ['ROTTERDAM_TERMINAL_3', 'DOVER_STRAIT_WP1'],
        cargoDetails: {
          category: 'Pharmaceutical Cold-Chain',
          refrigerationActive: true,
          grossWeightTons: 1420
        }
      }
    },
    {
      label: 'Gibraltar Strait Telemetry Handover',
      state: {
        consignmentId: 'LOG-GLOBAL-8942',
        vessel: { name: 'Pacific Titan', imo: '9845210', flag: 'Panama' },
        carrier: 'Apex Maritime Freight',
        originPort: 'Rotterdam Port (NLRTM)',
        destinationPort: 'Singapore Keppel Terminal (SGSIN)',
        routeSegment: 'MEDITERRANEAN_APPROACH',
        status: 'IN_TRANSIT',
        temperatureC: 4.1,
        humidityPercent: 64,
        activeContainers: 48,
        clearanceHold: false,
        etaEpoch: Date.now() + 86400000 * 11,
        checkpointsPassed: ['ROTTERDAM_TERMINAL_3', 'DOVER_STRAIT_WP1', 'GIBRALTAR_BUOY_04'],
        cargoDetails: {
          category: 'Pharmaceutical Cold-Chain',
          refrigerationActive: true,
          grossWeightTons: 1420
        }
      }
    },
    {
      label: 'Suez Canal Transit - Customs Pre-Clearance Hold',
      state: {
        consignmentId: 'LOG-GLOBAL-8942',
        vessel: { name: 'Pacific Titan', imo: '9845210', flag: 'Panama' },
        carrier: 'Apex Maritime Freight',
        originPort: 'Rotterdam Port (NLRTM)',
        destinationPort: 'Singapore Keppel Terminal (SGSIN)',
        routeSegment: 'SUEZ_CONVOY_SOUTHBOUND',
        status: 'CUSTOMS_HOLD',
        temperatureC: 4.4,
        humidityPercent: 66,
        activeContainers: 48,
        clearanceHold: true,
        etaEpoch: Date.now() + 86400000 * 8,
        checkpointsPassed: ['ROTTERDAM_TERMINAL_3', 'DOVER_STRAIT_WP1', 'GIBRALTAR_BUOY_04', 'PORT_SAID_ENTRANCE'],
        cargoDetails: {
          category: 'Pharmaceutical Cold-Chain',
          refrigerationActive: true,
          grossWeightTons: 1420
        }
      }
    },
    {
      label: 'Red Sea Transit - Temperature Spike Incident',
      state: {
        consignmentId: 'LOG-GLOBAL-8942',
        vessel: { name: 'Pacific Titan', imo: '9845210', flag: 'Panama' },
        carrier: 'Apex Maritime Freight',
        originPort: 'Rotterdam Port (NLRTM)',
        destinationPort: 'Singapore Keppel Terminal (SGSIN)',
        routeSegment: 'BAB_EL_MANDEB',
        status: 'TEMPERATURE_SPIKE_ALERT',
        temperatureC: 8.7,
        humidityPercent: 74,
        activeContainers: 47,
        clearanceHold: false,
        etaEpoch: Date.now() + 86400000 * 6,
        checkpointsPassed: ['ROTTERDAM_TERMINAL_3', 'DOVER_STRAIT_WP1', 'GIBRALTAR_BUOY_04', 'PORT_SAID_ENTRANCE', 'BAB_EL_MANDEB_GATEWAY'],
        cargoDetails: {
          category: 'Pharmaceutical Cold-Chain',
          refrigerationActive: false,
          grossWeightTons: 1395,
          alertCode: 'REEFER_AUX_COMPRESSOR_TRIP'
        }
      }
    },
    {
      label: 'Auxiliary Cooling Restored & Malacca Strait Approach',
      state: {
        consignmentId: 'LOG-GLOBAL-8942',
        vessel: { name: 'Pacific Titan', imo: '9845210', flag: 'Panama' },
        carrier: 'Apex Maritime Freight',
        originPort: 'Rotterdam Port (NLRTM)',
        destinationPort: 'Singapore Keppel Terminal (SGSIN)',
        routeSegment: 'INDIAN_OCEAN_EASTBOUND',
        status: 'IN_TRANSIT',
        temperatureC: 3.7,
        humidityPercent: 61,
        activeContainers: 47,
        clearanceHold: false,
        etaEpoch: Date.now() + 86400000 * 2,
        checkpointsPassed: ['ROTTERDAM_TERMINAL_3', 'DOVER_STRAIT_WP1', 'GIBRALTAR_BUOY_04', 'PORT_SAID_ENTRANCE', 'BAB_EL_MANDEB_GATEWAY', 'COLOMBO_WAYPOINT'],
        cargoDetails: {
          category: 'Pharmaceutical Cold-Chain',
          refrigerationActive: true,
          grossWeightTons: 1395
        }
      }
    },
    {
      label: 'Singapore Port Berthing & Discharge Finalized',
      state: {
        consignmentId: 'LOG-GLOBAL-8942',
        vessel: { name: 'Pacific Titan', imo: '9845210', flag: 'Panama' },
        carrier: 'Apex Maritime Freight',
        originPort: 'Rotterdam Port (NLRTM)',
        destinationPort: 'Singapore Keppel Terminal (SGSIN)',
        routeSegment: 'SINGAPORE_BERTH_4B',
        status: 'CARGO_DELIVERED',
        temperatureC: 3.5,
        humidityPercent: 60,
        activeContainers: 47,
        clearanceHold: false,
        etaEpoch: Date.now(),
        checkpointsPassed: ['ROTTERDAM_TERMINAL_3', 'DOVER_STRAIT_WP1', 'GIBRALTAR_BUOY_04', 'PORT_SAID_ENTRANCE', 'BAB_EL_MANDEB_GATEWAY', 'COLOMBO_WAYPOINT', 'SINGAPORE_CUSTOMS_PASS'],
        cargoDetails: {
          category: 'Pharmaceutical Cold-Chain',
          refrigerationActive: true,
          grossWeightTons: 1395,
          dischargeAudit: 'PASSED_QUALITY_INSPECTION'
        }
      }
    }
  ];
}

/**
 * Browser UI Driver - Connects the DOM elements in snapshot-time-travel.html to the store
 */
if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', () => {
    const store = new SupplyChainLogisticsTimeTravelStore();
    const sampleStates = createSupplyChainSampleStates();

    // Populate initial sample seed timeline
    for (const sample of sampleStates) {
      store.commitSnapshot(sample.state, sample.label);
    }
    // Set cursor to the first snapshot initially
    store.stepTo(0);

    // DOM Elements
    const scrubberSlider = document.getElementById('timelineScrubber');
    const scrubberTicksContainer = document.getElementById('scrubberTicks');
    const frameCursor = document.getElementById('frameCursor');
    const frameCursorTag = document.getElementById('frameCursorTag');
    const frameCounterPill = document.getElementById('frameCounterPill');
    const activeLabelReadout = document.getElementById('activeLabelReadout');
    const activeTimeReadout = document.getElementById('activeTimeReadout');
    const playbackStatusBadge = document.getElementById('playbackStatusBadge');
    const diffInspectorBadges = document.getElementById('diffInspectorBadges');
    const diffInspectorList = document.getElementById('diffInspectorList');
    const stateJsonView = document.getElementById('stateJsonView');
    const actionHistoryList = document.getElementById('actionHistoryList');
    const watchChipsContainer = document.getElementById('watchChips');
    const toastAlert = document.getElementById('toastAlert');

    // Controls
    const btnPlayPause = document.getElementById('btnPlayPause');
    const btnStepBack = document.getElementById('btnStepBack');
    const btnStepForward = document.getElementById('btnStepForward');
    const btnFirst = document.getElementById('btnFirst');
    const btnLast = document.getElementById('btnLast');
    const btnPlayBackward = document.getElementById('btnPlayBackward');
    const playbackSpeedSelect = document.getElementById('playbackSpeedSelect');
    const btnToggleBreakpoint = document.getElementById('btnToggleBreakpoint');
    const watchRuleForm = document.getElementById('watchRuleForm');
    const exportJsonBtn = document.getElementById('exportJsonBtn');
    const importJsonBtn = document.getElementById('importJsonBtn');
    const importFileInput = document.getElementById('importFileInput');
    const resetTimelineBtn = document.getElementById('resetTimelineBtn');

    // Demo Generators
    const btnSimWaypoint = document.getElementById('btnSimWaypoint');
    const btnSimCustoms = document.getElementById('btnSimCustoms');
    const btnSimTempSpike = document.getElementById('btnSimTempSpike');
    const btnSimDelivery = document.getElementById('btnSimDelivery');

    function showToast(message, type = 'info') {
      if (!toastAlert) return;
      toastAlert.textContent = message;
      toastAlert.className = `tt-toast tt-toast--${type} is-visible`;
      clearTimeout(toastAlert._timer);
      toastAlert._timer = setTimeout(() => {
        toastAlert.className = 'tt-toast';
      }, 3500);
    }

    function renderScrubberTicks() {
      if (!scrubberTicksContainer) return;
      scrubberTicksContainer.replaceChildren();

      const total = store.getLength();
      if (total <= 1) return;

      for (let i = 0; i < total; i++) {
        const tick = document.createElement('div');
        const percent = (i / (total - 1)) * 100;
        tick.className = 'scrubber-tick';
        if (store.hasBreakpoint(i)) {
          tick.classList.add('has-breakpoint');
          tick.title = `Breakpoint at Frame #${i}`;
        }
        if (i === store.currentIndex) {
          tick.classList.add('is-current');
        }
        tick.style.left = `${percent}%`;
        tick.addEventListener('click', () => {
          store.stepTo(i);
        });
        scrubberTicksContainer.appendChild(tick);
      }
    }

    function updateCursorPosition() {
      if (!frameCursor) return;
      const total = store.getLength();
      if (total <= 1) {
        frameCursor.style.left = '0%';
        if (frameCursorTag) frameCursorTag.textContent = '#0';
        return;
      }
      const percent = (store.currentIndex / (total - 1)) * 100;
      frameCursor.style.left = `${percent}%`;
      if (frameCursorTag) {
        frameCursorTag.textContent = `#${store.currentIndex}`;
      }
    }

    function renderDiff() {
      if (!diffInspectorBadges || !diffInspectorList) return;
      const diff = store.getDiffAgainstPrevious();

      if (!diff || diff.isRoot) {
        diffInspectorBadges.innerHTML = '<span class="diff-badge diff-badge--root">Root Baseline Frame (No Prior Step)</span>';
        diffInspectorList.innerHTML = '<div class="diff-empty-state">This snapshot represents the root timeline state. Step forward to compute visual object diffs against prior frames.</div>';
        return;
      }

      diffInspectorBadges.innerHTML = `
        <span class="diff-badge diff-badge--added">+${diff.added} Added</span>
        <span class="diff-badge diff-badge--removed">-${diff.removed} Removed</span>
        <span class="diff-badge diff-badge--modified">~${diff.modified} Modified</span>
        <span class="diff-badge diff-badge--total">${diff.total} Total Diffs</span>
      `;

      if (diff.changes.length === 0) {
        diffInspectorList.innerHTML = '<div class="diff-empty-state">No property changes detected relative to the previous frame.</div>';
        return;
      }

      diffInspectorList.replaceChildren();
      for (const change of diff.changes) {
        const row = document.createElement('div');
        row.className = `diff-entry diff-entry--${change.kind}`;

        let detailHtml = '';
        if (change.kind === 'added') {
          detailHtml = `<span class="diff-val-new">${escapeHtml(JSON.stringify(change.newValue))}</span>`;
        } else if (change.kind === 'removed') {
          detailHtml = `<span class="diff-val-old">${escapeHtml(JSON.stringify(change.oldValue))}</span>`;
        } else {
          detailHtml = `
            <span class="diff-val-old">${escapeHtml(JSON.stringify(change.oldValue))}</span>
            <span class="diff-arrow">➔</span>
            <span class="diff-val-new">${escapeHtml(JSON.stringify(change.newValue))}</span>
          `;
        }

        row.innerHTML = `
          <div class="diff-header-line">
            <span class="diff-kind-badge diff-kind--${change.kind}">${change.kind.toUpperCase()}</span>
            <code class="diff-prop-path">${escapeHtml(change.path)}</code>
          </div>
          <div class="diff-value-line">${detailHtml}</div>
        `;
        diffInspectorList.appendChild(row);
      }
    }

    function renderHistoryList() {
      if (!actionHistoryList) return;
      actionHistoryList.replaceChildren();

      store.history.forEach((snap, idx) => {
        const item = document.createElement('button');
        item.type = 'button';
        const isCurrent = idx === store.currentIndex;
        const hasBp = store.hasBreakpoint(idx);
        item.className = `history-item ${isCurrent ? 'is-active' : ''} ${hasBp ? 'has-bp' : ''}`;

        item.innerHTML = `
          <div class="history-item-top">
            <span class="history-idx">#${snap.index}</span>
            <span class="history-label">${escapeHtml(snap.label)}</span>
            ${hasBp ? '<span class="history-bp-dot" title="Breakpoint Set">●</span>' : ''}
          </div>
          <div class="history-item-sub">
            <span class="history-time">${new Date(snap.timestamp).toLocaleTimeString()}</span>
            <span class="history-status">${snap.state.status || 'ACTIVE'}</span>
          </div>
        `;

        item.addEventListener('click', () => {
          store.stepTo(idx);
        });

        actionHistoryList.appendChild(item);
      });

      // Scroll active item into view
      const activeEl = actionHistoryList.querySelector('.history-item.is-active');
      if (activeEl) {
        activeEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    }

    function renderWatchChips() {
      if (!watchChipsContainer) return;
      watchChipsContainer.replaceChildren();

      if (store.watchRules.length === 0) {
        watchChipsContainer.innerHTML = '<span class="watch-empty-hint">No active watch conditions. Add a property condition above to pause playback on match.</span>';
        return;
      }

      for (const rule of store.watchRules) {
        const chip = document.createElement('span');
        chip.className = 'watch-chip';
        chip.innerHTML = `
          <span class="watch-chip-text"><code>${escapeHtml(rule.path)}</code> === <code>${escapeHtml(JSON.stringify(rule.expectedValue))}</code></span>
          <button type="button" class="watch-chip-remove" title="Remove watch rule" aria-label="Remove watch rule">&times;</button>
        `;
        chip.querySelector('.watch-chip-remove').addEventListener('click', () => {
          store.removeWatchRule(rule.id);
        });
        watchChipsContainer.appendChild(chip);
      }
    }

    function renderUI() {
      const snap = store.getCurrentSnapshot();
      const total = store.getLength();

      // Scrubber range
      if (scrubberSlider) {
        scrubberSlider.max = Math.max(0, total - 1);
        scrubberSlider.value = store.currentIndex >= 0 ? store.currentIndex : 0;
      }

      // Meta header pills
      if (frameCounterPill) {
        frameCounterPill.textContent = total > 0
          ? `Frame ${store.currentIndex + 1} / ${total}`
          : 'Frame 0 / 0';
      }
      if (activeLabelReadout) {
        activeLabelReadout.textContent = snap ? snap.label : 'No Snapshots Loaded';
      }
      if (activeTimeReadout) {
        activeTimeReadout.textContent = snap ? new Date(snap.timestamp).toLocaleTimeString() : '--:--:--';
      }
      if (playbackStatusBadge) {
        playbackStatusBadge.textContent = store.isPlaying
          ? (store.playbackDirection === 1 ? '▶ PLAYING (FWD)' : '◀ REVERSING')
          : 'PAUSED';
        playbackStatusBadge.className = `tt-playback-badge ${store.isPlaying ? 'is-active' : ''}`;
      }
      if (btnPlayPause) {
        btnPlayPause.textContent = store.isPlaying ? '⏸ Pause' : '▶ Play';
      }

      // Breakpoint toggle button styling
      if (btnToggleBreakpoint) {
        const hasBp = store.hasBreakpoint(store.currentIndex);
        btnToggleBreakpoint.classList.toggle('is-bp-active', hasBp);
        btnToggleBreakpoint.innerHTML = hasBp ? '● Remove Breakpoint' : '○ Set Breakpoint';
      }

      // Step button states
      if (btnStepBack) btnStepBack.disabled = store.currentIndex <= 0;
      if (btnFirst) btnFirst.disabled = store.currentIndex <= 0;
      if (btnStepForward) btnStepForward.disabled = store.currentIndex >= total - 1;
      if (btnLast) btnLast.disabled = store.currentIndex >= total - 1;

      // Scrubber visual ticks & needle
      renderScrubberTicks();
      updateCursorPosition();

      // Diff & State inspector
      renderDiff();

      if (stateJsonView) {
        stateJsonView.textContent = snap ? JSON.stringify(snap.state, null, 2) : '{}';
      }

      // History panel
      renderHistoryList();
      renderWatchChips();
    }

    // Subscribe store events
    store.subscribe((event) => {
      renderUI();

      if (event.event === 'breakpoint_hit') {
        showToast(`Breakpoint Hit! Paused at Frame #${event.data.index}: ${event.data.detail}`, 'warn');
      } else if (event.event === 'history_imported') {
        showToast(`Successfully imported ${event.data.count} snapshots!`, 'success');
      }
    });

    // Scrubber input
    scrubberSlider?.addEventListener('input', (e) => {
      store.pause();
      store.stepTo(parseInt(e.target.value, 10));
    });

    // Transport controls
    btnStepBack?.addEventListener('click', () => {
      store.pause();
      store.undo();
    });

    btnStepForward?.addEventListener('click', () => {
      store.pause();
      store.redo();
    });

    btnFirst?.addEventListener('click', () => {
      store.pause();
      store.stepTo(0);
    });

    btnLast?.addEventListener('click', () => {
      store.pause();
      store.stepTo(store.getLength() - 1);
    });

    btnPlayPause?.addEventListener('click', () => {
      const speed = parseInt(playbackSpeedSelect?.value || '600', 10);
      store.togglePlay({ speedMs: speed, direction: 1 });
    });

    btnPlayBackward?.addEventListener('click', () => {
      const speed = parseInt(playbackSpeedSelect?.value || '600', 10);
      if (store.isPlaying && store.playbackDirection === -1) {
        store.pause();
      } else {
        store.play({ speedMs: speed, direction: -1 });
      }
    });

    playbackSpeedSelect?.addEventListener('change', (e) => {
      const speed = parseInt(e.target.value, 10);
      if (store.isPlaying) {
        store.play({ speedMs: speed, direction: store.playbackDirection });
      }
    });

    btnToggleBreakpoint?.addEventListener('click', () => {
      const active = store.toggleBreakpoint(store.currentIndex);
      showToast(active ? `Breakpoint set at frame #${store.currentIndex}` : `Breakpoint removed at frame #${store.currentIndex}`, 'info');
      renderUI();
    });

    watchRuleForm?.addEventListener('submit', (e) => {
      e.preventDefault();
      const pathInput = document.getElementById('watchPathInput');
      const valInput = document.getElementById('watchValueInput');
      if (!pathInput || !valInput) return;

      const path = pathInput.value.trim();
      const rawVal = valInput.value.trim();
      if (!path) return;

      let parsedVal;
      try {
        parsedVal = JSON.parse(rawVal);
      } catch {
        parsedVal = rawVal;
      }

      store.addWatchRule(path, parsedVal);
      showToast(`Watch rule added: ${path} === ${JSON.stringify(parsedVal)}`, 'success');
      pathInput.value = '';
      valInput.value = '';
    });

    // Export JSON
    exportJsonBtn?.addEventListener('click', () => {
      const jsonStr = store.exportHistory();
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `supply-chain-time-travel-${Date.now()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('Exported complete timeline history JSON', 'success');
    });

    // Import JSON
    importJsonBtn?.addEventListener('click', () => {
      importFileInput?.click();
    });

    importFileInput?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;

      const reader = new FileReader();
      reader.onload = (event) => {
        const success = store.importHistory(event.target.result);
        if (success) {
          showToast('Replay timeline imported successfully!', 'success');
        } else {
          showToast('Failed to parse or validate replay file.', 'error');
        }
        importFileInput.value = '';
      };
      reader.readAsText(file);
    });

    // Reset timeline
    resetTimelineBtn?.addEventListener('click', () => {
      if (confirm('Reset entire timeline to root baseline state?')) {
        const samples = createSupplyChainSampleStates();
        store.resetTimeline(samples[0].state, samples[0].label);
        showToast('Timeline reset to initial freight manifest.', 'info');
      }
    });

    // Demo Action Generators for realistic interactive simulation
    btnSimWaypoint?.addEventListener('click', () => {
      const current = store.getCurrentState();
      if (!current) return;
      const next = cloneSerializable(current);
      const waypoints = ['MALACCA_NORTH_GATEWAY', 'SUNDA_STRAIT_APPROACH', 'SOUTH_CHINA_SEA_PASS', 'SINGAPORE_PILOT_STATION'];
      const nextWp = waypoints[Math.floor(Math.random() * waypoints.length)];
      if (!Array.isArray(next.checkpointsPassed)) next.checkpointsPassed = [];
      next.checkpointsPassed.push(`${nextWp}_${Date.now().toString().slice(-4)}`);
      next.temperatureC = parseFloat((next.temperatureC + (Math.random() * 0.4 - 0.2)).toFixed(1));
      store.commitSnapshot(next, `Passed Waypoint Checkpoint [${nextWp}]`);
      showToast(`Logged waypoint checkpoint: ${nextWp}`, 'success');
    });

    btnSimCustoms?.addEventListener('click', () => {
      const current = store.getCurrentState();
      if (!current) return;
      const next = cloneSerializable(current);
      next.clearanceHold = !next.clearanceHold;
      next.status = next.clearanceHold ? 'CUSTOMS_HOLD' : 'CUSTOMS_CLEARED';
      store.commitSnapshot(next, `Customs Status Updated (${next.status})`);
      showToast(`Customs status changed to ${next.status}`, next.clearanceHold ? 'warn' : 'success');
    });

    btnSimTempSpike?.addEventListener('click', () => {
      const current = store.getCurrentState();
      if (!current) return;
      const next = cloneSerializable(current);
      next.temperatureC = 9.4;
      next.status = 'TEMPERATURE_SPIKE_ALERT';
      if (!next.cargoDetails) next.cargoDetails = {};
      next.cargoDetails.refrigerationActive = false;
      next.cargoDetails.alertCode = 'REEFER_COMPRESSOR_OVERHEAT';
      store.commitSnapshot(next, 'CRITICAL: Cold-Chain Reefer Temp Spike (9.4°C)');
      showToast('Simulated cold-chain temperature spike alert!', 'warn');
    });

    btnSimDelivery?.addEventListener('click', () => {
      const current = store.getCurrentState();
      if (!current) return;
      const next = cloneSerializable(current);
      next.status = 'CARGO_DELIVERED';
      next.routeSegment = 'SINGAPORE_BERTH_4B';
      next.clearanceHold = false;
      store.commitSnapshot(next, 'Terminal Handover & Final Delivery Completed');
      showToast('Consignment delivered and discharged at terminal.', 'success');
    });

    // Initial render
    renderUI();
  });
}

function escapeHtml(str) {
  if (typeof str !== 'string') return String(str);
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

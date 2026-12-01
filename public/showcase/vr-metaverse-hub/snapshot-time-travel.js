/**
 * VR Metaverse Hub - Immutable State Snapshot & Bidirectional Time-Travel Debugger
 * Issue #4185 - Nexus Spring of Code 2026 (NSoC '26) Level 3 Core Engine
 *
 * Implements an isolated immutable state timeline and time-travel replay engine
 * that captures deeply frozen serializable state snapshots, computes visual object diffs,
 * and provides bidirectional scrub playback with breakpoint inspection.
 */

const EXPORT_SCHEMA = 'vr-metaverse-hub-time-travel-v1';

/**
 * Checks whether a value is a plain object.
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
 * Validates and deep-clones a JSON-serializable state value.
 * Throws TypeError on circular references, functions, symbols, undefined, NaN, and Infinity.
 * @param {*} value
 * @returns {*}
 */
export function cloneSerializable(value) {
  if (value === undefined || typeof value === 'function' || typeof value === 'symbol') {
    throw new TypeError('Snapshot state must be JSON-serializable (cannot contain undefined, functions, or symbols at root).');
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
    if (err instanceof TypeError && err.message.includes('circular')) {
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
 * Recursively freezes an object/array graph in place to guarantee strict immutability.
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
    const child = obj[key];
    if (child !== null && typeof child === 'object' && !Object.isFrozen(child)) {
      deepFreeze(child);
    }
  }
  return obj;
}

/**
 * Resolves a dot/bracket property path on an object.
 * @param {*} obj
 * @param {string} path
 * @returns {{ found: boolean, value: * }}
 */
export function resolvePath(obj, path) {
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
 * Computes a recursive property-level diff between two serializable states.
 * Returns added, removed, modified counts and detailed change records.
 * @param {*} prevState
 * @param {*} nextState
 * @param {string} [prefix='']
 * @returns {{ added: number, removed: number, modified: number, total: number, changes: Array<object> }}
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
  for (const change of changes) {
    if (change.kind === 'added') added++;
    else if (change.kind === 'removed') removed++;
    else if (change.kind === 'modified') modified++;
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
 * VR Metaverse Hub - Immutable State Snapshot & Time-Travel Store
 */
export class VrMetaverseHubTimeTravelStore {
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
    this._sequence = 0;

    if (initialState !== null && initialState !== undefined) {
      this.commitSnapshot(initialState, options.initialLabel || 'Metaverse Baseline');
    }
  }

  /**
   * Subscribes to store mutations/navigation events.
   * @param {(event: string, payload: object) => void} listener
   * @returns {() => void} Unsubscribe callback
   */
  subscribe(listener) {
    if (typeof listener !== 'function') {
      throw new TypeError('Subscriber must be a function.');
    }
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  #notify(event, payload = {}) {
    for (const listener of this.listeners) {
      try {
        listener(event, {
          currentIndex: this.currentIndex,
          length: this.history.length,
          ...payload
        });
      } catch (err) {
        // Suppress listener errors so one broken handler does not halt store operations
        console.error('TimeTravelStore subscriber error:', err);
      }
    }
  }

  /**
   * Re-indexes stored frozen snapshots sequentially after capacity eviction or truncation.
   */
  #reindexSnapshots() {
    this.history = this.history.map((snap, idx) => {
      if (snap.index === idx) return snap;
      return deepFreeze({
        id: snap.id,
        index: idx,
        label: snap.label,
        timestamp: snap.timestamp,
        state: cloneSerializable(snap.state)
      });
    });
  }

  /**
   * Commits a new immutable snapshot at the current timeline cursor.
   * If cursor is behind head, forward branch snapshots are truncated.
   * @param {*} state - Serializable state payload
   * @param {string} [label='Snapshot']
   * @returns {object} Cloned copy of the committed snapshot
   */
  commitSnapshot(state, label = 'Snapshot') {
    const clonedState = cloneSerializable(state);

    // Branch from past position: discard invalidated forward timeline and stale breakpoints
    if (this.currentIndex >= 0 && this.currentIndex < this.history.length - 1) {
      this.history = this.history.slice(0, this.currentIndex + 1);
      for (const bp of Array.from(this.breakpoints)) {
        if (bp >= this.history.length) {
          this.breakpoints.delete(bp);
        }
      }
    }

    this._sequence += 1;
    const index = this.history.length;
    const snapshot = deepFreeze({
      id: `snap_vr_${this._sequence}_${index}`,
      index,
      label: String(label ?? 'Snapshot').trim() || 'Snapshot',
      timestamp: Date.now(),
      state: clonedState
    });

    this.history.push(snapshot);

    if (this.history.length > this.maxSnapshots) {
      this.history.shift();
      const shiftedBreakpoints = new Set();
      for (const bp of this.breakpoints) {
        if (bp > 0) shiftedBreakpoints.add(bp - 1);
      }
      this.breakpoints = shiftedBreakpoints;
      this.#reindexSnapshots();
    }

    this.currentIndex = this.history.length - 1;
    const publicCopy = cloneSerializable(this.history[this.currentIndex]);
    this.#notify('commit', { snapshot: publicCopy });
    return publicCopy;
  }

  /**
   * Jumps the timeline cursor directly to the specified snapshot index (clamped to valid range).
   * @param {number} index
   * @returns {object|null} Cloned snapshot at target index, or null if timeline is empty
   */
  stepTo(index) {
    if (this.history.length === 0) {
      return null;
    }
    const numericIndex = Number(index);
    if (!Number.isFinite(numericIndex)) {
      throw new TypeError('Target snapshot index must be a finite number.');
    }

    const clamped = Math.max(0, Math.min(this.history.length - 1, Math.trunc(numericIndex)));
    this.currentIndex = clamped;
    const snapshot = this.getCurrentSnapshot();
    const breakpointHit = this.evaluateBreakpoint(clamped);
    this.#notify('step', { snapshot, breakpointHit });
    return snapshot;
  }

  /**
   * Moves backward one snapshot in history.
   * @returns {object|null} Cloned snapshot at previous index, or null if already at start/empty
   */
  undo() {
    if (!this.canUndo()) {
      return null;
    }
    return this.stepTo(this.currentIndex - 1);
  }

  /**
   * Moves forward one snapshot in history.
   * @returns {object|null} Cloned snapshot at next index, or null if already at head/empty
   */
  redo() {
    if (!this.canRedo()) {
      return null;
    }
    return this.stepTo(this.currentIndex + 1);
  }

  /**
   * @returns {boolean}
   */
  canUndo() {
    return this.currentIndex > 0;
  }

  /**
   * @returns {boolean}
   */
  canRedo() {
    return this.currentIndex >= 0 && this.currentIndex < this.history.length - 1;
  }

  /**
   * @returns {number}
   */
  getLength() {
    return this.history.length;
  }

  /**
   * Returns a cloned copy of the snapshot at the active cursor.
   * @returns {object|null}
   */
  getCurrentSnapshot() {
    return this.getSnapshotAt(this.currentIndex);
  }

  /**
   * Returns a cloned copy of the state object at the active cursor.
   * @returns {*}
   */
  getCurrentState() {
    const snap = this.getCurrentSnapshot();
    return snap ? snap.state : null;
  }

  /**
   * Returns a cloned copy of the snapshot at a given index.
   * @param {number} index
   * @returns {object|null}
   */
  getSnapshotAt(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.history.length) {
      return null;
    }
    return cloneSerializable(this.history[index]);
  }

  /**
   * Returns a deep-cloned array of all stored snapshots.
   * @returns {Array<object>}
   */
  getHistory() {
    return cloneSerializable(this.history);
  }

  /**
   * Computes a property diff between two arbitrary states.
   * @param {*} prevState
   * @param {*} nextState
   * @returns {object}
   */
  computeDiff(prevState, nextState) {
    return computeStateDiff(prevState, nextState);
  }

  /**
   * Computes the diff for a snapshot against its predecessor (or empty baseline for index 0).
   * @param {number} [index=this.currentIndex]
   * @returns {object}
   */
  getDiffAt(index = this.currentIndex) {
    if (!Number.isInteger(index) || index < 0 || index >= this.history.length) {
      return { added: 0, removed: 0, modified: 0, total: 0, changes: [] };
    }
    const prevState = index > 0 ? this.history[index - 1].state : {};
    const currState = this.history[index].state;
    return computeStateDiff(prevState, currState);
  }

  /**
   * Breakpoint management for timeline inspection & auto-pause playback.
   */
  addBreakpoint(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.history.length) {
      return false;
    }
    this.breakpoints.add(index);
    this.#notify('breakpoint', { breakpoints: this.getBreakpoints() });
    return true;
  }

  removeBreakpoint(index) {
    const deleted = this.breakpoints.delete(index);
    if (deleted) {
      this.#notify('breakpoint', { breakpoints: this.getBreakpoints() });
    }
    return deleted;
  }

  toggleBreakpoint(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.history.length) {
      return false;
    }
    if (this.breakpoints.has(index)) {
      this.breakpoints.delete(index);
    } else {
      this.breakpoints.add(index);
    }
    this.#notify('breakpoint', { breakpoints: this.getBreakpoints() });
    return this.breakpoints.has(index);
  }

  hasBreakpoint(index) {
    return this.breakpoints.has(index);
  }

  getBreakpoints() {
    return Array.from(this.breakpoints).sort((a, b) => a - b);
  }

  clearBreakpoints() {
    this.breakpoints.clear();
    this.#notify('breakpoint', { breakpoints: [] });
  }

  /**
   * Adds a property watch breakpoint rule (e.g. path "avatar.position.y", expectedValue 1.6).
   * @param {string} path
   * @param {*} expectedValue
   */
  addWatchRule(path, expectedValue) {
    const cleanPath = String(path || '').trim();
    if (!cleanPath) {
      throw new TypeError('Watch rule path must be a non-empty string.');
    }
    const clonedValue = cloneSerializable(expectedValue);
    const exists = this.watchRules.some(
      (rule) => rule.path === cleanPath && JSON.stringify(rule.expectedValue) === JSON.stringify(clonedValue)
    );
    if (!exists) {
      this.watchRules.push({ path: cleanPath, expectedValue: clonedValue });
      this.#notify('watch', { watchRules: this.getWatchRules() });
    }
    return this.getWatchRules();
  }

  removeWatchRule(index) {
    if (index >= 0 && index < this.watchRules.length) {
      this.watchRules.splice(index, 1);
      this.#notify('watch', { watchRules: this.getWatchRules() });
      return true;
    }
    return false;
  }

  getWatchRules() {
    return cloneSerializable(this.watchRules);
  }

  clearWatchRules() {
    this.watchRules = [];
    this.#notify('watch', { watchRules: [] });
  }

  /**
   * Evaluates whether a snapshot triggers an explicit breakpoint or watch rule.
   * @param {number} [index=this.currentIndex]
   * @returns {{ hit: boolean, reasons: Array<string> }}
   */
  evaluateBreakpoint(index = this.currentIndex) {
    const reasons = [];
    if (!Number.isInteger(index) || index < 0 || index >= this.history.length) {
      return { hit: false, reasons };
    }

    if (this.breakpoints.has(index)) {
      reasons.push(`Frame #${index} timeline breakpoint`);
    }

    const state = this.history[index].state;
    for (const rule of this.watchRules) {
      const resolved = resolvePath(state, rule.path);
      if (resolved.found && JSON.stringify(resolved.value) === JSON.stringify(rule.expectedValue)) {
        reasons.push(`Watch hit: ${rule.path} === ${JSON.stringify(rule.expectedValue)}`);
      }
    }

    return {
      hit: reasons.length > 0,
      reasons
    };
  }

  /**
   * Serializes the entire immutable timeline, cursor position, breakpoints, and watch rules into JSON.
   * @returns {string}
   */
  exportHistory() {
    return JSON.stringify(
      {
        schema: EXPORT_SCHEMA,
        module: 'vr-metaverse-hub',
        exportedAt: Date.now(),
        currentIndex: this.currentIndex,
        breakpoints: this.getBreakpoints(),
        watchRules: this.watchRules,
        snapshots: this.history
      },
      null,
      2
    );
  }

  /**
   * Imports and restores timeline history from an exported JSON string or parsed object.
   * Guarantees imported snapshots are deeply cloned and frozen.
   * @param {string|object} jsonPayload
   * @returns {{ count: number, currentIndex: number }}
   */
  importHistory(jsonPayload) {
    const parsed = typeof jsonPayload === 'string' ? JSON.parse(jsonPayload) : jsonPayload;

    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.snapshots)) {
      throw new Error('Invalid timeline payload: expected an object with a "snapshots" array.');
    }

    const importedHistory = parsed.snapshots.map((item, idx) => {
      if (!item || typeof item !== 'object' || !('state' in item)) {
        throw new Error(`Invalid snapshot entry at index ${idx}: missing "state" property.`);
      }
      const clonedState = cloneSerializable(item.state);
      return deepFreeze({
        id: typeof item.id === 'string' && item.id ? item.id : `snap_vr_import_${idx}`,
        index: idx,
        label: String(item.label ?? `Snapshot ${idx}`),
        timestamp: typeof item.timestamp === 'number' ? item.timestamp : Date.now(),
        state: clonedState
      });
    });

    this.history = importedHistory;
    this._sequence = importedHistory.length;

    if (importedHistory.length === 0) {
      this.currentIndex = -1;
    } else if (Number.isInteger(parsed.currentIndex)) {
      this.currentIndex = Math.max(0, Math.min(importedHistory.length - 1, parsed.currentIndex));
    } else {
      this.currentIndex = importedHistory.length - 1;
    }

    this.breakpoints = new Set(
      Array.isArray(parsed.breakpoints)
        ? parsed.breakpoints.filter((bp) => Number.isInteger(bp) && bp >= 0 && bp < importedHistory.length)
        : []
    );

    this.watchRules = Array.isArray(parsed.watchRules)
      ? parsed.watchRules
          .filter((r) => r && typeof r.path === 'string' && r.path.trim() !== '')
          .map((r) => ({
            path: r.path.trim(),
            expectedValue: cloneSerializable(r.expectedValue)
          }))
      : [];

    this.#notify('import', {
      count: importedHistory.length,
      currentIndex: this.currentIndex
    });

    return {
      count: importedHistory.length,
      currentIndex: this.currentIndex
    };
  }

  /**
   * Clears the entire timeline history.
   */
  clear() {
    this.history = [];
    this.currentIndex = -1;
    this.breakpoints.clear();
    this.watchRules = [];
    this.#notify('clear');
  }
}

// -------------------------------------------------------------
// Interactive Browser UI Driver
// -------------------------------------------------------------
if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', () => {
    // Initial Realistic VR Metaverse Hub State
    const baselineVrState = {
      world: {
        id: 'world_cyber_citadel',
        realm: 'Neon Nexus Central Plaza',
        physicsEngine: 'Havok-WASM-v2',
        gravity: -9.81,
        ambientLighting: '0x00f0ff_neon_ambient',
        maxCapacity: 120,
        activeOccupancy: 38
      },
      avatar: {
        id: 'CyberVanguard_01',
        name: 'Nexus Wanderer',
        position: { x: 0.0, y: 1.6, z: 0.0 },
        rotation: { yaw: 0.0, pitch: 0.0, roll: 0.0 },
        posture: 'standing',
        equippedSkin: 'Cyberpunk Ronin Mk IV',
        handTracking: true
      },
      headset: {
        hmdModel: 'Oculus Quest Pro (WebXR Native)',
        fov: 110,
        fps: 90,
        renderResolution: '3840x2160',
        latencyMs: 11.4,
        frameDrops: 0,
        mode: 'immersive-vr'
      },
      audio: {
        spatialAudioMode: 'Binaural_HRTF',
        masterVolume: 85,
        zoneBGM: 'Synthwave_Pulse_Loop_48khz',
        hapticFeedback: true
      },
      entities: [
        { id: 'ent_holo_01', type: 'hologram_beacon', position: { x: 2.5, y: 1.0, z: -3.0 }, active: true },
        { id: 'ent_npc_guide', type: 'ai_concierge', position: { x: -3.0, y: 0.0, z: -1.5 }, dialogState: 'idle' }
      ]
    };

    const store = new VrMetaverseHubTimeTravelStore(baselineVrState, {
      initialLabel: 'World Boot & Baseline Posture'
    });

    // Populate a realistic sequence of VR events
    const initialTimelineSteps = [
      {
        label: 'Avatar Teleport: Holo Plaza Edge',
        mutate: (s) => {
          s.avatar.position.x = 4.5;
          s.avatar.position.z = -5.2;
          s.avatar.rotation.yaw = 45.0;
        }
      },
      {
        label: 'Switch Realm: Neon Nexus -> Holo Arena',
        mutate: (s) => {
          s.world.realm = 'Holo Arena Combat Dome';
          s.world.ambientLighting = '0xff0055_crimson_strobe';
          s.world.activeOccupancy = 72;
          s.audio.zoneBGM = 'Industrial_Synth_Combat_Track';
        }
      },
      {
        label: 'Spawn Interactive 3D Prop: Energy Blade',
        mutate: (s) => {
          s.entities.push({
            id: 'ent_blade_09',
            type: 'plasma_saber',
            position: { x: 4.8, y: 1.2, z: -5.0 },
            active: true
          });
        }
      },
      {
        label: 'Network Jitter Spike & Latency Increase',
        mutate: (s) => {
          s.headset.latencyMs = 28.5;
          s.headset.frameDrops = 3;
          s.headset.fps = 72;
        }
      },
      {
        label: 'Headset Mode: Switch to Mixed Reality Passthrough',
        mutate: (s) => {
          s.headset.mode = 'immersive-ar-passthrough';
          s.world.ambientLighting = '0x10b981_environmental_blend';
          s.avatar.posture = 'seated';
        }
      }
    ];

    let currentBuildingState = JSON.parse(JSON.stringify(baselineVrState));
    for (const step of initialTimelineSteps) {
      step.mutate(currentBuildingState);
      store.commitSnapshot(currentBuildingState, step.label);
    }

    // Set an initial watch rule for avatar posture or realm
    store.addWatchRule('world.realm', 'Holo Arena Combat Dome');

    // DOM Element References
    const scrubberInput = document.getElementById('timelineScrubber');
    const scrubberTicks = document.getElementById('scrubberTicks');
    const scrubberTrackWrapper = document.getElementById('scrubberTrackWrapper');
    const frameCursor = document.getElementById('frameCursor');
    const frameCursorTag = document.getElementById('frameCursorTag');

    const frameCounterPill = document.getElementById('frameCounterPill');
    const activeLabelReadout = document.getElementById('activeLabelReadout');
    const activeTimeReadout = document.getElementById('activeTimeReadout');
    const playbackStatusBadge = document.getElementById('playbackStatusBadge');
    const breakpointHitBanner = document.getElementById('breakpointHitBanner');
    const breakpointHitMessage = document.getElementById('breakpointHitMessage');

    const btnFirst = document.getElementById('btnFirst');
    const btnPlayBackward = document.getElementById('btnPlayBackward');
    const btnStepBack = document.getElementById('btnStepBack');
    const btnPlayPause = document.getElementById('btnPlayPause');
    const btnStepForward = document.getElementById('btnStepForward');
    const btnLast = document.getElementById('btnLast');
    const btnToggleBreakpoint = document.getElementById('btnToggleBreakpoint');
    const playbackSpeedSelect = document.getElementById('playbackSpeedSelect');

    const diffInspectorView = document.getElementById('diffInspectorView');
    const diffStatSummary = document.getElementById('diffStatSummary');
    const stateInspectorView = document.getElementById('stateInspectorView');
    const timelineHistoryList = document.getElementById('timelineHistoryList');

    const watchRuleForm = document.getElementById('watchRuleForm');
    const watchPathInput = document.getElementById('watchPathInput');
    const watchValueInput = document.getElementById('watchValueInput');
    const watchChips = document.getElementById('watchChips');

    const exportJsonBtn = document.getElementById('exportJsonBtn');
    const importJsonBtn = document.getElementById('importJsonBtn');
    const importFileInput = document.getElementById('importFileInput');
    const resetTimelineBtn = document.getElementById('resetTimelineBtn');

    // Playback state
    let playbackTimer = null;
    let playbackDirection = 1; // 1 = forward, -1 = reverse
    let playbackIntervalMs = 700;

    function stopPlayback() {
      if (playbackTimer) {
        clearInterval(playbackTimer);
        playbackTimer = null;
      }
      if (playbackStatusBadge) {
        playbackStatusBadge.textContent = 'IDLE';
        playbackStatusBadge.className = 'tt-badge tt-badge--idle';
      }
      if (btnPlayPause) {
        btnPlayPause.textContent = '▶ Play';
        btnPlayPause.classList.remove('active');
      }
    }

    function startPlayback(direction = 1) {
      stopPlayback();
      playbackDirection = direction;

      if (playbackDirection === 1 && store.currentIndex >= store.getLength() - 1) {
        store.stepTo(0);
      } else if (playbackDirection === -1 && store.currentIndex <= 0) {
        store.stepTo(store.getLength() - 1);
      }

      if (playbackStatusBadge) {
        playbackStatusBadge.textContent = playbackDirection === 1 ? 'PLAYING ▶' : 'REVERSING ◀';
        playbackStatusBadge.className = 'tt-badge tt-badge--playing';
      }
      if (btnPlayPause && playbackDirection === 1) {
        btnPlayPause.textContent = '⏸ Pause';
        btnPlayPause.classList.add('active');
      }

      playbackTimer = setInterval(() => {
        const nextIndex = store.currentIndex + playbackDirection;
        if (nextIndex < 0 || nextIndex >= store.getLength()) {
          stopPlayback();
          return;
        }

        store.stepTo(nextIndex);
        const evalResult = store.evaluateBreakpoint(store.currentIndex);
        if (evalResult.hit) {
          stopPlayback();
          showBreakpointBanner(evalResult.reasons);
        }
      }, playbackIntervalMs);
    }

    function showBreakpointBanner(reasons) {
      if (!breakpointHitBanner || !breakpointHitMessage) return;
      breakpointHitMessage.textContent = reasons.join(' • ');
      breakpointHitBanner.style.display = 'flex';
    }

    function hideBreakpointBanner() {
      if (breakpointHitBanner) {
        breakpointHitBanner.style.display = 'none';
      }
    }

    function updateCursorPosition() {
      if (!scrubberInput || !frameCursor || !frameCursorTag) return;
      const total = store.getLength();
      const current = store.currentIndex;
      const pct = total > 1 ? (current / (total - 1)) * 100 : 0;
      frameCursor.style.left = `${pct}%`;
      frameCursorTag.textContent = `#${current}`;
    }

    function renderScrubberTicks() {
      if (!scrubberTicks) return;
      scrubberTicks.innerHTML = '';
      const total = store.getLength();
      if (total <= 0) return;

      const breakpoints = new Set(store.getBreakpoints());
      for (let i = 0; i < total; i++) {
        const tick = document.createElement('div');
        const pct = total > 1 ? (i / (total - 1)) * 100 : 0;
        tick.className = 'scrubber-tick';
        if (i === store.currentIndex) tick.classList.add('active');
        if (breakpoints.has(i)) tick.classList.add('has-breakpoint');
        tick.style.left = `${pct}%`;
        tick.title = `Frame #${i}: ${store.history[i]?.label || ''}`;
        tick.addEventListener('click', (e) => {
          e.stopPropagation();
          store.stepTo(i);
        });
        scrubberTicks.appendChild(tick);
      }
    }

    function renderDiff() {
      if (!diffInspectorView) return;
      diffInspectorView.innerHTML = '';

      const diff = store.getDiffAt(store.currentIndex);

      if (diffStatSummary) {
        diffStatSummary.innerHTML = `
          <span class="diff-badge diff-badge--added">+${diff.added} added</span>
          <span class="diff-badge diff-badge--removed">-${diff.removed} removed</span>
          <span class="diff-badge diff-badge--modified">~${diff.modified} modified</span>
        `;
      }

      if (diff.changes.length === 0) {
        const emptyMsg = document.createElement('div');
        emptyMsg.className = 'diff-empty-notice';
        emptyMsg.textContent = store.currentIndex === 0
          ? 'Genesis Baseline Snapshot. No prior frame to diff against.'
          : 'Zero property deltas detected against prior snapshot.';
        diffInspectorView.appendChild(emptyMsg);
        return;
      }

      for (const chg of diff.changes) {
        const card = document.createElement('div');
        card.className = `diff-card diff-card--${chg.kind}`;

        const kindBadge = document.createElement('span');
        kindBadge.className = `diff-tag diff-tag--${chg.kind}`;
        kindBadge.textContent = chg.kind.toUpperCase();

        const pathEl = document.createElement('code');
        pathEl.className = 'diff-path';
        pathEl.textContent = chg.path;

        const valWrap = document.createElement('div');
        valWrap.className = 'diff-values';

        if (chg.kind === 'added') {
          valWrap.innerHTML = `<span class="val-added">+ ${JSON.stringify(chg.newValue)}</span>`;
        } else if (chg.kind === 'removed') {
          valWrap.innerHTML = `<span class="val-removed">- ${JSON.stringify(chg.oldValue)}</span>`;
        } else {
          valWrap.innerHTML = `
            <span class="val-removed">from: ${JSON.stringify(chg.oldValue)}</span>
            <span class="val-arrow">➔</span>
            <span class="val-added">to: ${JSON.stringify(chg.newValue)}</span>
          `;
        }

        const topRow = document.createElement('div');
        topRow.className = 'diff-top-row';
        topRow.appendChild(kindBadge);
        topRow.appendChild(pathEl);

        card.appendChild(topRow);
        card.appendChild(valWrap);
        diffInspectorView.appendChild(card);
      }
    }

    function renderHistoryList() {
      if (!timelineHistoryList) return;
      timelineHistoryList.innerHTML = '';
      const all = store.history;
      const bpSet = new Set(store.getBreakpoints());

      all.forEach((snap, idx) => {
        const item = document.createElement('div');
        item.className = 'history-item';
        if (idx === store.currentIndex) item.classList.add('is-current');
        if (bpSet.has(idx)) item.classList.add('has-bp');

        const indexPill = document.createElement('span');
        indexPill.className = 'history-item-index';
        indexPill.textContent = `#${snap.index}`;

        const labelSpan = document.createElement('span');
        labelSpan.className = 'history-item-label';
        labelSpan.textContent = snap.label;

        const timeSpan = document.createElement('span');
        timeSpan.className = 'history-item-time';
        timeSpan.textContent = new Date(snap.timestamp).toLocaleTimeString();

        const bpBtn = document.createElement('button');
        bpBtn.type = 'button';
        bpBtn.className = 'history-bp-btn';
        bpBtn.title = bpSet.has(idx) ? 'Remove Breakpoint' : 'Add Breakpoint';
        bpBtn.textContent = bpSet.has(idx) ? '●' : '○';
        bpBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          store.toggleBreakpoint(idx);
        });

        item.appendChild(indexPill);
        item.appendChild(labelSpan);
        item.appendChild(timeSpan);
        item.appendChild(bpBtn);

        item.addEventListener('click', () => {
          store.stepTo(idx);
        });

        timelineHistoryList.appendChild(item);
      });
    }

    function renderWatchChips() {
      if (!watchChips) return;
      watchChips.innerHTML = '';
      const rules = store.getWatchRules();

      if (rules.length === 0) {
        const empty = document.createElement('span');
        empty.className = 'watch-empty';
        empty.textContent = 'No watch rules registered.';
        watchChips.appendChild(empty);
        return;
      }

      rules.forEach((rule, idx) => {
        const chip = document.createElement('span');
        chip.className = 'watch-chip';
        chip.innerHTML = `
          <code>${rule.path}</code> === <strong>${JSON.stringify(rule.expectedValue)}</strong>
          <button type="button" class="watch-chip-remove" title="Remove rule">&times;</button>
        `;
        chip.querySelector('.watch-chip-remove').addEventListener('click', () => {
          store.removeWatchRule(idx);
        });
        watchChips.appendChild(chip);
      });
    }

    function renderUI() {
      const total = store.getLength();
      const currentSnap = store.getCurrentSnapshot();
      const currIdx = store.currentIndex;

      if (scrubberInput) {
        scrubberInput.max = String(Math.max(0, total - 1));
        scrubberInput.value = String(Math.max(0, currIdx));
      }

      if (frameCounterPill) {
        frameCounterPill.textContent = total > 0 ? `Frame ${currIdx + 1} / ${total}` : 'Empty Timeline';
      }

      if (activeLabelReadout) {
        activeLabelReadout.textContent = currentSnap?.label || 'No frame selected';
      }

      if (activeTimeReadout) {
        activeTimeReadout.textContent = currentSnap ? new Date(currentSnap.timestamp).toLocaleTimeString() : '--:--:--';
      }

      if (stateInspectorView && currentSnap) {
        stateInspectorView.textContent = JSON.stringify(currentSnap.state, null, 2);
      } else if (stateInspectorView) {
        stateInspectorView.textContent = '{}';
      }

      if (btnStepBack) btnStepBack.disabled = !store.canUndo();
      if (btnStepForward) btnStepForward.disabled = !store.canRedo();
      if (btnFirst) btnFirst.disabled = currIdx <= 0;
      if (btnLast) btnLast.disabled = currIdx >= total - 1;

      if (btnToggleBreakpoint) {
        const hasBp = store.hasBreakpoint(currIdx);
        btnToggleBreakpoint.classList.toggle('active', hasBp);
        btnToggleBreakpoint.textContent = hasBp ? '● Breakpoint Active' : '○ Set Breakpoint';
      }

      updateCursorPosition();
      renderScrubberTicks();
      renderDiff();
      renderHistoryList();
      renderWatchChips();

      const evalResult = store.evaluateBreakpoint(currIdx);
      if (evalResult.hit) {
        showBreakpointBanner(evalResult.reasons);
      } else {
        hideBreakpointBanner();
      }
    }

    // Subscribe to all store changes
    store.subscribe((event, payload) => {
      renderUI();
    });

    // Event Listeners for Transport
    scrubberInput?.addEventListener('input', (e) => {
      stopPlayback();
      const val = parseInt(e.target.value, 10);
      store.stepTo(val);
    });

    btnStepBack?.addEventListener('click', () => {
      stopPlayback();
      store.undo();
    });

    btnStepForward?.addEventListener('click', () => {
      stopPlayback();
      store.redo();
    });

    btnFirst?.addEventListener('click', () => {
      stopPlayback();
      store.stepTo(0);
    });

    btnLast?.addEventListener('click', () => {
      stopPlayback();
      store.stepTo(store.getLength() - 1);
    });

    btnPlayPause?.addEventListener('click', () => {
      if (playbackTimer) {
        stopPlayback();
      } else {
        startPlayback(1);
      }
    });

    btnPlayBackward?.addEventListener('click', () => {
      if (playbackTimer && playbackDirection === -1) {
        stopPlayback();
      } else {
        startPlayback(-1);
      }
    });

    btnToggleBreakpoint?.addEventListener('click', () => {
      if (store.currentIndex >= 0) {
        store.toggleBreakpoint(store.currentIndex);
      }
    });

    playbackSpeedSelect?.addEventListener('change', (e) => {
      playbackIntervalMs = parseInt(e.target.value, 10) || 700;
      if (playbackTimer) {
        startPlayback(playbackDirection);
      }
    });

    document.getElementById('dismissBreakpointBtn')?.addEventListener('click', () => {
      hideBreakpointBanner();
    });

    // Breakpoint Watch Form
    watchRuleForm?.addEventListener('submit', (e) => {
      e.preventDefault();
      const path = watchPathInput?.value?.trim();
      let rawVal = watchValueInput?.value?.trim();
      if (!path) return;

      let parsedVal;
      try {
        parsedVal = JSON.parse(rawVal);
      } catch {
        parsedVal = rawVal;
      }

      store.addWatchRule(path, parsedVal);
    });

    // JSON Export
    exportJsonBtn?.addEventListener('click', () => {
      const json = store.exportHistory();
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `vr-metaverse-history-${Date.now()}.json`;
      a.click();
      URL.revokeObjectURL(url);
    });

    // JSON Import
    importJsonBtn?.addEventListener('click', () => {
      importFileInput?.click();
    });

    importFileInput?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (evt) => {
        try {
          const content = evt.target.result;
          store.importHistory(content);
          stopPlayback();
        } catch (err) {
          alert('Failed to import JSON history: ' + err.message);
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    });

    // Reset Timeline
    resetTimelineBtn?.addEventListener('click', () => {
      if (confirm('Reset timeline back to initial metaverse baseline?')) {
        stopPlayback();
        store.clear();
        store.commitSnapshot(baselineVrState, 'World Boot & Baseline Posture');
      }
    });

    // Simulation Action Triggers (Committing fresh snapshots)
    document.getElementById('simTeleportAvatar')?.addEventListener('click', () => {
      const current = store.getCurrentState();
      const next = JSON.parse(JSON.stringify(current));
      next.avatar.position.x = parseFloat((next.avatar.position.x + (Math.random() * 4 - 2)).toFixed(2));
      next.avatar.position.z = parseFloat((next.avatar.position.z + (Math.random() * 4 - 2)).toFixed(2));
      next.avatar.rotation.yaw = Math.floor(Math.random() * 360);
      store.commitSnapshot(next, `Avatar Teleport (${next.avatar.position.x}, ${next.avatar.position.z})`);
    });

    document.getElementById('simSwitchRealm')?.addEventListener('click', () => {
      const current = store.getCurrentState();
      const next = JSON.parse(JSON.stringify(current));
      const realms = [
        { name: 'Neon Nexus Central Plaza', light: '0x00f0ff_neon_ambient', bgm: 'Synthwave_Pulse_Loop' },
        { name: 'Holo Arena Combat Dome', light: '0xff0055_crimson_strobe', bgm: 'Industrial_Synth_Combat_Track' },
        { name: 'Zenith Orbital Skybox', light: '0x7c3aed_stellar_aurora', bgm: 'Cosmic_Ambient_Soundscape' },
        { name: 'Quantum Void Sanctuary', light: '0x10b981_emerald_dampened', bgm: 'Binaural_Theta_Harmonics' }
      ];
      const currIdx = realms.findIndex((r) => r.name === next.world.realm);
      const nextRealm = realms[(currIdx + 1) % realms.length];
      next.world.realm = nextRealm.name;
      next.world.ambientLighting = nextRealm.light;
      next.audio.zoneBGM = nextRealm.bgm;
      next.world.activeOccupancy = Math.floor(Math.random() * 80) + 20;
      store.commitSnapshot(next, `Switch Realm: ${nextRealm.name}`);
    });

    document.getElementById('simSpawnProp')?.addEventListener('click', () => {
      const current = store.getCurrentState();
      const next = JSON.parse(JSON.stringify(current));
      const props = ['Plasma_Blade_Mk2', 'Gravity_Well_Orb', 'Cyber_Drone_Companion', 'Holo_Piano_Widget'];
      const chosenProp = props[Math.floor(Math.random() * props.length)];
      next.entities.push({
        id: `prop_${Date.now() % 10000}`,
        type: chosenProp,
        position: {
          x: parseFloat((Math.random() * 6 - 3).toFixed(2)),
          y: parseFloat((Math.random() * 2 + 0.5).toFixed(2)),
          z: parseFloat((Math.random() * 6 - 3).toFixed(2))
        },
        active: true
      });
      store.commitSnapshot(next, `Spawn Prop: ${chosenProp}`);
    });

    document.getElementById('simHeadsetMode')?.addEventListener('click', () => {
      const current = store.getCurrentState();
      const next = JSON.parse(JSON.stringify(current));
      const modes = ['immersive-vr', 'immersive-ar-passthrough', 'desktop-spectator'];
      const currIdx = modes.indexOf(next.headset.mode);
      next.headset.mode = modes[(currIdx + 1) % modes.length];
      next.headset.fov = next.headset.mode === 'desktop-spectator' ? 85 : 110;
      store.commitSnapshot(next, `HMD Mode: ${next.headset.mode}`);
    });

    document.getElementById('simNetworkJitter')?.addEventListener('click', () => {
      const current = store.getCurrentState();
      const next = JSON.parse(JSON.stringify(current));
      const jitter = Math.floor(Math.random() * 35) + 8;
      next.headset.latencyMs = jitter;
      next.headset.frameDrops = jitter > 25 ? next.headset.frameDrops + 4 : next.headset.frameDrops;
      next.headset.fps = jitter > 25 ? 60 : 90;
      store.commitSnapshot(next, `Network Jitter (${jitter}ms latency)`);
    });

    // Initial render
    renderUI();
  });
}

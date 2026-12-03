/**
 * Docs Portal — Immutable State Snapshot & Bidirectional Time-Travel Debugger
 * Captures strictly serializable, deeply frozen state snapshots, computes recursive
 * property diffs, evaluates frame & watch breakpoints, and supports bidirectional
 * scrub playback with lossless JSON export/import.
 */

const EXPORT_SCHEMA = 'docs-portal-time-travel/v1';

/**
 * Validates that a value is strictly JSON-serializable (no circular refs, functions,
 * symbols, BigInt, or undefined root) and returns a detached clone.
 * @param {unknown} value
 * @returns {unknown}
 */
export function cloneSerializableState(value) {
  if (value === undefined) {
    throw new TypeError('Snapshot state cannot be undefined.');
  }

  const seen = new WeakSet();

  function validate(node, path) {
    if (
      node === null ||
      typeof node === 'boolean' ||
      typeof node === 'string'
    ) {
      return;
    }

    if (typeof node === 'number') {
      if (!Number.isFinite(node)) {
        throw new TypeError(`Non-finite number at "${path}" is not JSON-serializable.`);
      }
      return;
    }

    if (typeof node === 'function' || typeof node === 'symbol' || typeof node === 'bigint') {
      throw new TypeError(`Unsupported ${typeof node} at "${path}" is not JSON-serializable.`);
    }

    if (typeof node === 'object') {
      if (seen.has(node)) {
        throw new TypeError(`Circular reference detected at "${path}".`);
      }
      seen.add(node);

      if (Array.isArray(node)) {
        for (let i = 0; i < node.length; i += 1) {
          validate(node[i], `${path}[${i}]`);
        }
      } else {
        for (const key of Object.keys(node)) {
          if (node[key] !== undefined) {
            validate(node[key], path ? `${path}.${key}` : key);
          }
        }
      }

      seen.delete(node);
    }
  }

  validate(value, 'state');
  return JSON.parse(JSON.stringify(value));
}

/**
 * Recursively freezes objects and arrays so stored snapshots cannot be mutated.
 * @template T
 * @param {T} target
 * @returns {T}
 */
export function deepFreeze(target) {
  if (target === null || typeof target !== 'object') {
    return target;
  }

  const keys = Object.keys(target);
  for (let i = 0; i < keys.length; i += 1) {
    const val = target[keys[i]];
    if (val !== null && typeof val === 'object' && !Object.isFrozen(val)) {
      deepFreeze(val);
    }
  }

  return Object.freeze(target);
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Reads a dot/bracket property path (e.g. "filters.tags[0]") from an object.
 * @param {unknown} obj
 * @param {string} path
 * @returns {{ exists: boolean, value: unknown }}
 */
export function getValueAtPath(obj, path) {
  if (!path || typeof path !== 'string') {
    return { exists: false, value: undefined };
  }

  const tokens = path
    .replace(/\[(\d+)\]/g, '.$1')
    .split('.')
    .filter(Boolean);

  let cursor = obj;
  for (const token of tokens) {
    if (cursor === null || typeof cursor !== 'object' || !(token in cursor)) {
      return { exists: false, value: undefined };
    }
    cursor = cursor[token];
  }

  return { exists: true, value: cursor };
}

/**
 * Computes a recursive structural property diff between two serializable states.
 * @param {unknown} prevState
 * @param {unknown} nextState
 * @returns {{
 *   entries: Array<{ path: string, type: 'added'|'removed'|'modified', oldValue: unknown, newValue: unknown }>,
 *   summary: { added: number, removed: number, modified: number, total: number },
 *   unchanged: boolean
 * }}
 */
export function computeStateDiff(prevState, nextState) {
  const entries = [];

  function walk(a, b, prefix) {
    const label = prefix || '(root)';

    if (a === b) {
      return;
    }

    if (a === undefined && b !== undefined) {
      entries.push({ path: label, type: 'added', oldValue: undefined, newValue: b });
      return;
    }

    if (a !== undefined && b === undefined) {
      entries.push({ path: label, type: 'removed', oldValue: a, newValue: undefined });
      return;
    }

    if (Array.isArray(a) && Array.isArray(b)) {
      const maxLen = Math.max(a.length, b.length);
      for (let i = 0; i < maxLen; i += 1) {
        const itemPath = `${prefix}[${i}]`;
        if (i >= a.length) {
          entries.push({ path: itemPath, type: 'added', oldValue: undefined, newValue: b[i] });
        } else if (i >= b.length) {
          entries.push({ path: itemPath, type: 'removed', oldValue: a[i], newValue: undefined });
        } else {
          walk(a[i], b[i], itemPath);
        }
      }
      return;
    }

    if (isPlainObject(a) && isPlainObject(b)) {
      const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
      for (const key of keys) {
        const nextPath = prefix ? `${prefix}.${key}` : key;
        const inA = Object.prototype.hasOwnProperty.call(a, key);
        const inB = Object.prototype.hasOwnProperty.call(b, key);

        if (!inA && inB) {
          entries.push({ path: nextPath, type: 'added', oldValue: undefined, newValue: b[key] });
        } else if (inA && !inB) {
          entries.push({ path: nextPath, type: 'removed', oldValue: a[key], newValue: undefined });
        } else {
          walk(a[key], b[key], nextPath);
        }
      }
      return;
    }

    if (JSON.stringify(a) !== JSON.stringify(b)) {
      entries.push({ path: label, type: 'modified', oldValue: a, newValue: b });
    }
  }

  walk(prevState, nextState, '');

  const summary = { added: 0, removed: 0, modified: 0, total: entries.length };
  for (const entry of entries) {
    summary[entry.type] += 1;
  }

  return {
    entries,
    summary,
    unchanged: entries.length === 0,
  };
}

/**
 * Immutable state snapshot timeline and bidirectional time-travel engine.
 */
export class DocsPortalTimeTravelStore {
  /**
   * @param {{ maxSnapshots?: number, initialState?: unknown, initialLabel?: string }} [options]
   */
  constructor(options = {}) {
    const maxSnapshots = options.maxSnapshots ?? 200;
    if (!Number.isInteger(maxSnapshots) || maxSnapshots < 1) {
      throw new RangeError('maxSnapshots must be a positive integer.');
    }

    this.maxSnapshots = maxSnapshots;
    this._snapshots = [];
    this._currentIndex = -1;
    this._nextId = 1;
    this._frameBreakpoints = new Set();
    this._watchBreakpoints = [];
    this._nextBpId = 1;

    if (options.initialState !== undefined) {
      this.commitSnapshot(options.initialState, options.initialLabel || 'Initial State');
    }
  }

  get length() {
    return this._snapshots.length;
  }

  get currentIndex() {
    return this._currentIndex;
  }

  get canUndo() {
    return this._currentIndex > 0;
  }

  get canRedo() {
    return this._currentIndex >= 0 && this._currentIndex < this._snapshots.length - 1;
  }

  /**
   * Commits a deep-cloned, deeply frozen state snapshot at the current timeline cursor.
   * Discards any future redo frames when committed from a past cursor position.
   * @param {unknown} state
   * @param {string} [label]
   * @returns {Readonly<{ id: string, index: number, label: string, timestamp: number, state: unknown }>}
   */
  commitSnapshot(state, label = '') {
    const clonedState = cloneSerializableState(state);

    if (this._currentIndex < this._snapshots.length - 1) {
      const truncatedFrom = this._currentIndex + 1;
      this._snapshots = this._snapshots.slice(0, truncatedFrom);
      for (const idx of [...this._frameBreakpoints]) {
        if (idx >= truncatedFrom) {
          this._frameBreakpoints.delete(idx);
        }
      }
    }

    const normalizedLabel =
      typeof label === 'string' && label.trim().length > 0
        ? label.trim()
        : `Snapshot #${this._snapshots.length + 1}`;

    const entry = deepFreeze({
      id: `snap_${this._nextId++}`,
      index: this._snapshots.length,
      label: normalizedLabel,
      timestamp: Date.now(),
      state: clonedState,
    });

    this._snapshots.push(entry);

    if (this._snapshots.length > this.maxSnapshots) {
      this._snapshots.shift();
      this._realignIndicesAndBreakpoints();
    }

    this._currentIndex = this._snapshots.length - 1;
    return this._snapshots[this._currentIndex];
  }

  _realignIndicesAndBreakpoints() {
    const shiftedBreakpoints = new Set();
    for (const idx of this._frameBreakpoints) {
      if (idx > 0) {
        shiftedBreakpoints.add(idx - 1);
      }
    }
    this._frameBreakpoints = shiftedBreakpoints;

    this._snapshots = this._snapshots.map((snap, idx) =>
      deepFreeze({
        id: snap.id,
        index: idx,
        label: snap.label,
        timestamp: snap.timestamp,
        state: cloneSerializableState(snap.state),
      })
    );
  }

  /**
   * Jumps directly to a valid snapshot frame index.
   * @param {number} index
   * @returns {Readonly<{ id: string, index: number, label: string, timestamp: number, state: unknown }>}
   */
  stepTo(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this._snapshots.length) {
      throw new RangeError(
        `Snapshot index ${index} is out of bounds (valid: 0..${Math.max(0, this._snapshots.length - 1)}).`
      );
    }

    this._currentIndex = index;
    return this._snapshots[this._currentIndex];
  }

  /**
   * Steps one snapshot backward in history.
   * @returns {Readonly<{ id: string, index: number, label: string, timestamp: number, state: unknown }> | null}
   */
  undo() {
    if (!this.canUndo) {
      return null;
    }
    return this.stepTo(this._currentIndex - 1);
  }

  /**
   * Steps one snapshot forward in history.
   * @returns {Readonly<{ id: string, index: number, label: string, timestamp: number, state: unknown }> | null}
   */
  redo() {
    if (!this.canRedo) {
      return null;
    }
    return this.stepTo(this._currentIndex + 1);
  }

  /**
   * Returns the active immutable snapshot or null if the timeline is empty.
   */
  getCurrentSnapshot() {
    if (this._currentIndex < 0 || this._currentIndex >= this._snapshots.length) {
      return null;
    }
    return this._snapshots[this._currentIndex];
  }

  /**
   * Returns the active immutable state or null if the timeline is empty.
   */
  getCurrentState() {
    return this.getCurrentSnapshot()?.state ?? null;
  }

  /**
   * Returns the frozen snapshot at a specific index, or null if out of bounds.
   * @param {number} index
   */
  getSnapshotAt(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this._snapshots.length) {
      return null;
    }
    return this._snapshots[index];
  }

  /**
   * Returns a frozen shallow view of all immutable snapshots in order.
   */
  getHistory() {
    return Object.freeze([...this._snapshots]);
  }

  /**
   * Computes structural diff for a frame relative to its predecessor (or another index).
   * @param {number} [targetIndex]
   * @param {number} [baseIndex]
   */
  getDiffForFrame(targetIndex = this._currentIndex, baseIndex = targetIndex - 1) {
    if (this._snapshots.length === 0 || targetIndex < 0 || targetIndex >= this._snapshots.length) {
      return computeStateDiff({}, {});
    }
    const targetSnap = this._snapshots[targetIndex];
    const baseState =
      baseIndex >= 0 && baseIndex < this._snapshots.length
        ? this._snapshots[baseIndex].state
        : {};
    return computeStateDiff(baseState, targetSnap.state);
  }

  /**
   * Toggles a pinned breakpoint on a snapshot index.
   * @param {number} index
   * @returns {boolean} True if breakpoint is now active at index.
   */
  toggleFrameBreakpoint(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this._snapshots.length) {
      throw new RangeError(`Cannot toggle breakpoint at invalid index ${index}.`);
    }
    if (this._frameBreakpoints.has(index)) {
      this._frameBreakpoints.delete(index);
      return false;
    }
    this._frameBreakpoints.add(index);
    return true;
  }

  hasFrameBreakpoint(index) {
    return this._frameBreakpoints.has(index);
  }

  /**
   * Adds a conditional watch breakpoint on a state property path.
   * @param {{ path: string, operator?: 'changed'|'equals'|'notEquals'|'gt'|'lt'|'contains', value?: unknown, label?: string, enabled?: boolean }} spec
   */
  addWatchBreakpoint(spec) {
    if (!spec || typeof spec.path !== 'string' || spec.path.trim().length === 0) {
      throw new TypeError('Watch breakpoint requires a non-empty property path.');
    }
    const operator = spec.operator || 'changed';
    const validOps = new Set(['changed', 'equals', 'notEquals', 'gt', 'lt', 'contains']);
    if (!validOps.has(operator)) {
      throw new TypeError(`Unsupported breakpoint operator "${operator}".`);
    }

    const bp = deepFreeze({
      id: `bp_${this._nextBpId++}`,
      path: spec.path.trim(),
      operator,
      value: spec.value === undefined ? null : cloneSerializableState(spec.value),
      label:
        typeof spec.label === 'string' && spec.label.trim()
          ? spec.label.trim()
          : `${spec.path.trim()} ${operator}${spec.value !== undefined && operator !== 'changed' ? ` ${JSON.stringify(spec.value)}` : ''}`,
      enabled: spec.enabled !== false,
    });

    this._watchBreakpoints.push(bp);
    return bp;
  }

  removeWatchBreakpoint(id) {
    const prevLen = this._watchBreakpoints.length;
    this._watchBreakpoints = this._watchBreakpoints.filter((bp) => bp.id !== id);
    return this._watchBreakpoints.length < prevLen;
  }

  toggleWatchBreakpoint(id) {
    let toggled = null;
    this._watchBreakpoints = this._watchBreakpoints.map((bp) => {
      if (bp.id !== id) return bp;
      toggled = deepFreeze({ ...bp, enabled: !bp.enabled });
      return toggled;
    });
    return toggled;
  }

  getBreakpoints() {
    return deepFreeze({
      frames: [...this._frameBreakpoints].sort((a, b) => a - b),
      watches: [...this._watchBreakpoints],
    });
  }

  /**
   * Evaluates whether jumping/playing to `index` hits any frame or watch breakpoint.
   * @param {number} index
   * @returns {Array<{ kind: 'frame'|'watch', id: string, label: string, index: number, path?: string, value?: unknown }>}
   */
  evaluateBreakpoints(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this._snapshots.length) {
      return [];
    }

    const hits = [];
    const currSnap = this._snapshots[index];
    const prevSnap = index > 0 ? this._snapshots[index - 1] : null;

    if (this._frameBreakpoints.has(index)) {
      hits.push({
        kind: 'frame',
        id: `frame_${index}`,
        label: `Frame #${index} (${currSnap.label})`,
        index,
      });
    }

    for (const bp of this._watchBreakpoints) {
      if (!bp.enabled) continue;
      const currLookup = getValueAtPath(currSnap.state, bp.path);
      const prevLookup = prevSnap ? getValueAtPath(prevSnap.state, bp.path) : { exists: false, value: undefined };

      let matched = false;
      if (bp.operator === 'changed') {
        matched =
          currLookup.exists !== prevLookup.exists ||
          JSON.stringify(currLookup.value) !== JSON.stringify(prevLookup.value);
      } else if (currLookup.exists) {
        if (bp.operator === 'equals') {
          matched = JSON.stringify(currLookup.value) === JSON.stringify(bp.value);
        } else if (bp.operator === 'notEquals') {
          matched = JSON.stringify(currLookup.value) !== JSON.stringify(bp.value);
        } else if (bp.operator === 'gt') {
          matched = Number(currLookup.value) > Number(bp.value);
        } else if (bp.operator === 'lt') {
          matched = Number(currLookup.value) < Number(bp.value);
        } else if (bp.operator === 'contains') {
          if (typeof currLookup.value === 'string') {
            matched = currLookup.value.includes(String(bp.value ?? ''));
          } else if (Array.isArray(currLookup.value)) {
            matched = currLookup.value.some((item) => JSON.stringify(item) === JSON.stringify(bp.value));
          }
        }
      }

      if (matched) {
        hits.push({
          kind: 'watch',
          id: bp.id,
          label: bp.label,
          index,
          path: bp.path,
          value: currLookup.value,
        });
      }
    }

    return hits;
  }

  /**
   * Clears all snapshots and frame breakpoints while optionally keeping watch rules.
   * @param {boolean} [keepWatchBreakpoints=false]
   */
  clear(keepWatchBreakpoints = false) {
    this._snapshots = [];
    this._currentIndex = -1;
    this._frameBreakpoints.clear();
    if (!keepWatchBreakpoints) {
      this._watchBreakpoints = [];
    }
  }

  /**
   * Exports complete timeline, cursor position, and breakpoints as formatted JSON.
   * @returns {string}
   */
  exportHistory() {
    return JSON.stringify(
      {
        schema: EXPORT_SCHEMA,
        exportedAt: Date.now(),
        maxSnapshots: this.maxSnapshots,
        currentIndex: this._currentIndex,
        breakpoints: {
          frames: [...this._frameBreakpoints].sort((a, b) => a - b),
          watches: this._watchBreakpoints.map((bp) => ({ ...bp })),
        },
        snapshots: this._snapshots.map((snap) => ({
          id: snap.id,
          index: snap.index,
          label: snap.label,
          timestamp: snap.timestamp,
          state: snap.state,
        })),
      },
      null,
      2
    );
  }

  /**
   * Imports a JSON history bundle produced by exportHistory(), restoring immutable snapshots,
   * cursor index, and breakpoints with strict schema & serializability validation.
   * @param {string | object} payload
   * @returns {{ count: number, currentIndex: number }}
   */
  importHistory(payload) {
    const parsed = typeof payload === 'string' ? JSON.parse(payload) : payload;
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.snapshots)) {
      throw new TypeError('Invalid time-travel export payload: expected "snapshots" array.');
    }

    const restoredSnapshots = parsed.snapshots.map((item, idx) => {
      if (!item || typeof item !== 'object' || item.state === undefined) {
        throw new TypeError(`Invalid snapshot at index ${idx}.`);
      }
      const cloned = cloneSerializableState(item.state);
      return deepFreeze({
        id: typeof item.id === 'string' && item.id ? item.id : `snap_${idx + 1}`,
        index: idx,
        label: typeof item.label === 'string' && item.label.trim() ? item.label.trim() : `Snapshot #${idx + 1}`,
        timestamp: typeof item.timestamp === 'number' && Number.isFinite(item.timestamp) ? item.timestamp : Date.now(),
        state: cloned,
      });
    });

    if (typeof parsed.maxSnapshots === 'number' && Number.isInteger(parsed.maxSnapshots) && parsed.maxSnapshots >= 1) {
      this.maxSnapshots = parsed.maxSnapshots;
    }

    this._snapshots = restoredSnapshots.slice(-this.maxSnapshots);
    if (this._snapshots.length !== restoredSnapshots.length) {
      this._snapshots = this._snapshots.map((snap, idx) =>
        deepFreeze({ ...snap, index: idx })
      );
    }

    if (this._snapshots.length === 0) {
      this._currentIndex = -1;
    } else if (
      typeof parsed.currentIndex === 'number' &&
      Number.isInteger(parsed.currentIndex) &&
      parsed.currentIndex >= 0 &&
      parsed.currentIndex < this._snapshots.length
    ) {
      this._currentIndex = parsed.currentIndex;
    } else {
      this._currentIndex = this._snapshots.length - 1;
    }

    this._nextId = this._snapshots.length + 1;
    this._frameBreakpoints.clear();
    this._watchBreakpoints = [];

    if (parsed.breakpoints && typeof parsed.breakpoints === 'object') {
      if (Array.isArray(parsed.breakpoints.frames)) {
        for (const frameIdx of parsed.breakpoints.frames) {
          if (Number.isInteger(frameIdx) && frameIdx >= 0 && frameIdx < this._snapshots.length) {
            this._frameBreakpoints.add(frameIdx);
          }
        }
      }
      if (Array.isArray(parsed.breakpoints.watches)) {
        for (const watch of parsed.breakpoints.watches) {
          if (watch && typeof watch.path === 'string' && watch.path.trim()) {
            this.addWatchBreakpoint(watch);
          }
        }
      }
    }

    return {
      count: this._snapshots.length,
      currentIndex: this._currentIndex,
    };
  }
}

// ---------------------------------------------------------------------------
// Browser UI Controller (guarded for Node.js module imports)
// ---------------------------------------------------------------------------

function createSeedStore() {
  const store = new DocsPortalTimeTravelStore({
    initialState: {
      docId: 'getting-started',
      section: 'overview',
      theme: 'dark',
      scrollY: 0,
      searchQuery: '',
      sidebarOpen: true,
      filters: { version: 'v2.4', tags: ['quickstart'] },
    },
    initialLabel: 'Portal Boot',
  });

  store.commitSnapshot(
    {
      docId: 'getting-started',
      section: 'installation',
      theme: 'dark',
      scrollY: 340,
      searchQuery: '',
      sidebarOpen: true,
      filters: { version: 'v2.4', tags: ['quickstart', 'cli'] },
    },
    'Scroll to Installation'
  );

  store.commitSnapshot(
    {
      docId: 'getting-started',
      section: 'installation',
      theme: 'obsidian',
      scrollY: 340,
      searchQuery: 'oauth',
      sidebarOpen: true,
      filters: { version: 'v2.4', tags: ['quickstart', 'cli'] },
    },
    'Switch Theme & Search'
  );

  store.commitSnapshot(
    {
      docId: 'auth-middleware',
      section: 'jwt-verification',
      theme: 'obsidian',
      scrollY: 0,
      searchQuery: 'oauth',
      sidebarOpen: false,
      filters: { version: 'v3.0-beta', tags: ['security', 'jwt'] },
    },
    'Navigate Auth Middleware'
  );

  store.commitSnapshot(
    {
      docId: 'auth-middleware',
      section: 'rate-limits',
      theme: 'obsidian',
      scrollY: 780,
      searchQuery: 'oauth token',
      sidebarOpen: false,
      filters: { version: 'v3.0-beta', tags: ['security', 'jwt', 'rate-limit'] },
    },
    'Inspect Rate Limits'
  );

  store.commitSnapshot(
    {
      docId: 'webhooks-reference',
      section: 'signature-hmac',
      theme: 'light',
      scrollY: 120,
      searchQuery: '',
      sidebarOpen: true,
      filters: { version: 'v3.0-beta', tags: ['webhooks'] },
    },
    'Open Webhooks & Light Theme'
  );

  store.toggleFrameBreakpoint(3);
  store.addWatchBreakpoint({ path: 'theme', operator: 'changed', label: 'Break when theme changes' });

  return store;
}

function formatJsonInline(val) {
  if (val === undefined) return 'undefined';
  return JSON.stringify(val);
}

function initTimeTravelDebugger() {
  const sliderEl = document.getElementById('timelineSlider');
  if (!sliderEl) return;

  const store = createSeedStore();

  // DOM References
  const frameCounterEl = document.getElementById('frameCounterBadge');
  const directionBadgeEl = document.getElementById('directionBadge');
  const diffCountBadgeEl = document.getElementById('diffCountBadge');
  const bpCountBadgeEl = document.getElementById('bpCountBadge');

  const tickMarksEl = document.getElementById('scrubberTicks');
  const frameCursorEl = document.getElementById('frameCursor');
  const cursorLabelEl = document.getElementById('cursorFrameLabel');

  const btnFirst = document.getElementById('btnFirst');
  const btnUndo = document.getElementById('btnUndo');
  const btnPlayBack = document.getElementById('btnPlayBack');
  const btnPlayToggle = document.getElementById('btnPlayToggle');
  const btnRedo = document.getElementById('btnRedo');
  const btnLast = document.getElementById('btnLast');
  const speedSelect = document.getElementById('playbackSpeedSelect');
  const pauseOnBpCheckbox = document.getElementById('pauseOnBpCheckbox');

  const exportBtn = document.getElementById('exportJsonBtn');
  const importBtn = document.getElementById('importJsonBtn');
  const importFileInput = document.getElementById('importFileInput');
  const resetDemoBtn = document.getElementById('resetDemoBtn');

  const commitForm = document.getElementById('commitSnapshotForm');
  const labelInput = document.getElementById('snapshotLabelInput');
  const docIdSelect = document.getElementById('simDocIdSelect');
  const themeSelect = document.getElementById('simThemeSelect');
  const scrollInput = document.getElementById('simScrollInput');
  const queryInput = document.getElementById('simQueryInput');
  const sidebarCheckbox = document.getElementById('simSidebarCheckbox');

  const timelineListEl = document.getElementById('snapshotTimelineList');
  const diffSummaryPillEl = document.getElementById('diffSummaryPill');
  const diffEntriesEl = document.getElementById('diffEntriesContainer');
  const stateJsonEl = document.getElementById('immutableStatePre');
  const viewModeBtns = document.querySelectorAll('[data-inspector-tab]');
  const diffTabPanel = document.getElementById('diffInspectorTab');
  const stateTabPanel = document.getElementById('stateInspectorTab');

  const bpForm = document.getElementById('watchBreakpointForm');
  const bpPathInput = document.getElementById('bpPathInput');
  const bpOpSelect = document.getElementById('bpOpSelect');
  const bpValueInput = document.getElementById('bpValueInput');
  const bpListEl = document.getElementById('breakpointList');
  const bpAlertEl = document.getElementById('breakpointAlertBanner');
  const exportPreviewEl = document.getElementById('exportPreviewArea');
  const copyExportBtn = document.getElementById('copyExportBtn');

  let playbackTimer = null;
  let playbackDirection = 'forward';
  let isPlaying = false;
  let lastTriggeredHits = [];

  function stopPlayback() {
    isPlaying = false;
    if (playbackTimer) {
      clearInterval(playbackTimer);
      playbackTimer = null;
    }
    updatePlaybackControls();
  }

  function startPlayback(direction) {
    stopPlayback();
    playbackDirection = direction;

    if (store.length <= 1) return;

    if (direction === 'forward' && !store.canRedo) {
      store.stepTo(0);
    } else if (direction === 'backward' && !store.canUndo) {
      store.stepTo(store.length - 1);
    }

    isPlaying = true;
    lastTriggeredHits = [];
    render();

    const speed = Number(speedSelect?.value || 1);
    const intervalMs = Math.max(180, Math.round(850 / speed));

    playbackTimer = setInterval(() => {
      const moved = playbackDirection === 'forward' ? store.redo() : store.undo();
      if (!moved) {
        stopPlayback();
        render();
        return;
      }

      const hits = store.evaluateBreakpoints(store.currentIndex);
      if (hits.length > 0 && pauseOnBpCheckbox?.checked) {
        lastTriggeredHits = hits;
        stopPlayback();
      }
      render();
    }, intervalMs);

    updatePlaybackControls();
  }

  function updatePlaybackControls() {
    if (btnPlayToggle) {
      btnPlayToggle.textContent = isPlaying ? '⏸ Pause' : '▶ Play Forward';
      btnPlayToggle.setAttribute('aria-pressed', String(isPlaying && playbackDirection === 'forward'));
    }
    if (btnPlayBack) {
      const activeBack = isPlaying && playbackDirection === 'backward';
      btnPlayBack.textContent = activeBack ? '⏸ Pause Back' : '⏪ Play Back';
      btnPlayBack.setAttribute('aria-pressed', String(activeBack));
    }
    if (directionBadgeEl) {
      directionBadgeEl.textContent = playbackDirection === 'backward' ? 'Backward' : 'Forward';
      directionBadgeEl.dataset.direction = playbackDirection;
    }
  }

  function syncMutatorInputs() {
    const state = store.getCurrentState();
    if (!state) return;
    if (docIdSelect && typeof state.docId === 'string') docIdSelect.value = state.docId;
    if (themeSelect && typeof state.theme === 'string') themeSelect.value = state.theme;
    if (scrollInput && typeof state.scrollY === 'number') scrollInput.value = String(state.scrollY);
    if (queryInput && typeof state.searchQuery === 'string') queryInput.value = state.searchQuery;
    if (sidebarCheckbox && typeof state.sidebarOpen === 'boolean') sidebarCheckbox.checked = state.sidebarOpen;
  }

  function renderScrubber() {
    const total = store.length;
    const curr = store.currentIndex;
    const maxIdx = Math.max(0, total - 1);

    sliderEl.min = '0';
    sliderEl.max = String(maxIdx);
    sliderEl.value = String(Math.max(0, curr));
    sliderEl.disabled = total === 0;

    const pct = maxIdx > 0 ? (curr / maxIdx) * 100 : 0;
    if (frameCursorEl) {
      frameCursorEl.style.left = `${pct}%`;
      frameCursorEl.style.display = total > 0 ? 'flex' : 'none';
    }
    if (cursorLabelEl) {
      cursorLabelEl.textContent = total > 0 ? `#${curr}` : '-';
    }

    if (tickMarksEl) {
      tickMarksEl.innerHTML = '';
      const history = store.getHistory();
      history.forEach((snap, idx) => {
        const tick = document.createElement('button');
        tick.type = 'button';
        tick.className = 'scrubber-tick';
        if (idx === curr) tick.classList.add('active');
        if (store.hasFrameBreakpoint(idx)) tick.classList.add('has-breakpoint');
        const tickPct = maxIdx > 0 ? (idx / maxIdx) * 100 : 50;
        tick.style.left = `${tickPct}%`;
        tick.title = `#${idx}: ${snap.label}`;
        tick.setAttribute('aria-label', `Jump to snapshot ${idx}: ${snap.label}`);
        tick.addEventListener('click', () => {
          stopPlayback();
          lastTriggeredHits = store.evaluateBreakpoints(idx);
          store.stepTo(idx);
          render();
        });
        tickMarksEl.appendChild(tick);
      });
    }
  }

  function renderTimelineList() {
    if (!timelineListEl) return;
    timelineListEl.innerHTML = '';
    const history = store.getHistory();

    if (history.length === 0) {
      timelineListEl.innerHTML = '<li class="empty-msg">No snapshots committed yet.</li>';
      return;
    }

    history.forEach((snap, idx) => {
      const diff = store.getDiffForFrame(idx);
      const hasBp = store.hasFrameBreakpoint(idx);
      const isCurrent = idx === store.currentIndex;
      const isFuture = idx > store.currentIndex;

      const li = document.createElement('li');
      li.className = 'timeline-item';
      if (isCurrent) li.classList.add('active');
      if (isFuture) li.classList.add('future');

      const jumpBtn = document.createElement('button');
      jumpBtn.type = 'button';
      jumpBtn.className = 'timeline-jump-btn';

      const idxSpan = document.createElement('span');
      idxSpan.className = 'frame-idx';
      idxSpan.textContent = `#${idx}`;

      const infoSpan = document.createElement('span');
      infoSpan.className = 'frame-info';
      const titleStrong = document.createElement('strong');
      titleStrong.textContent = snap.label;
      const timeSmall = document.createElement('small');
      timeSmall.textContent = `${new Date(snap.timestamp).toLocaleTimeString()} · ${diff.summary.total} diff(s)`;
      infoSpan.append(titleStrong, timeSmall);

      jumpBtn.append(idxSpan, infoSpan);
      jumpBtn.addEventListener('click', () => {
        stopPlayback();
        lastTriggeredHits = store.evaluateBreakpoints(idx);
        store.stepTo(idx);
        render();
      });

      const bpBtn = document.createElement('button');
      bpBtn.type = 'button';
      bpBtn.className = 'bp-pin-btn' + (hasBp ? ' armed' : '');
      bpBtn.title = hasBp ? 'Remove frame breakpoint' : 'Pin frame breakpoint';
      bpBtn.setAttribute('aria-pressed', String(hasBp));
      bpBtn.textContent = hasBp ? '● BP' : '○ BP';
      bpBtn.addEventListener('click', () => {
        store.toggleFrameBreakpoint(idx);
        render();
      });

      li.append(jumpBtn, bpBtn);
      timelineListEl.appendChild(li);
    });
  }

  function renderDiffInspector() {
    const currSnap = store.getCurrentSnapshot();
    if (!currSnap) {
      if (diffSummaryPillEl) diffSummaryPillEl.textContent = '0 changes';
      if (diffEntriesEl) diffEntriesEl.innerHTML = '<p class="empty-msg">No active snapshot selected.</p>';
      if (stateJsonEl) stateJsonEl.textContent = '{}';
      return;
    }

    const diff = store.getDiffForFrame(store.currentIndex);
    if (diffCountBadgeEl) {
      diffCountBadgeEl.textContent = `${diff.summary.total} changes`;
    }
    if (diffSummaryPillEl) {
      diffSummaryPillEl.textContent =
        store.currentIndex === 0
          ? `Baseline · ${diff.summary.added} keys`
          : `+${diff.summary.added} added · ~${diff.summary.modified} modified · -${diff.summary.removed} removed`;
    }

    if (stateJsonEl) {
      stateJsonEl.textContent = JSON.stringify(currSnap.state, null, 2);
    }

    if (!diffEntriesEl) return;
    diffEntriesEl.innerHTML = '';

    if (diff.entries.length === 0) {
      diffEntriesEl.innerHTML = '<p class="empty-msg">No property mutations compared to previous snapshot.</p>';
      return;
    }

    diff.entries.forEach((entry) => {
      const row = document.createElement('div');
      row.className = `diff-row diff-${entry.type}`;

      const header = document.createElement('div');
      header.className = 'diff-row-head';

      const pathEl = document.createElement('code');
      pathEl.className = 'diff-path';
      pathEl.textContent = entry.path;

      const badge = document.createElement('span');
      badge.className = `diff-badge badge-${entry.type}`;
      badge.textContent = entry.type.toUpperCase();

      header.append(pathEl, badge);

      const values = document.createElement('div');
      values.className = 'diff-values';

      if (entry.type === 'added') {
        const addedPill = document.createElement('span');
        addedPill.className = 'val-pill val-added';
        addedPill.textContent = `+ ${formatJsonInline(entry.newValue)}`;
        values.appendChild(addedPill);
      } else if (entry.type === 'removed') {
        const removedPill = document.createElement('span');
        removedPill.className = 'val-pill val-removed';
        removedPill.textContent = `- ${formatJsonInline(entry.oldValue)}`;
        values.appendChild(removedPill);
      } else {
        const oldPill = document.createElement('span');
        oldPill.className = 'val-pill val-removed';
        oldPill.textContent = `- ${formatJsonInline(entry.oldValue)}`;

        const arrow = document.createElement('span');
        arrow.className = 'diff-arrow';
        arrow.textContent = '→';

        const newPill = document.createElement('span');
        newPill.className = 'val-pill val-added';
        newPill.textContent = `+ ${formatJsonInline(entry.newValue)}`;

        values.append(oldPill, arrow, newPill);
      }

      row.append(header, values);
      diffEntriesEl.appendChild(row);
    });
  }

  function renderBreakpoints() {
    const bps = store.getBreakpoints();
    const totalArmed = bps.frames.length + bps.watches.filter((w) => w.enabled).length;

    if (bpCountBadgeEl) {
      bpCountBadgeEl.textContent = `${totalArmed} armed`;
    }

    if (bpAlertEl) {
      if (lastTriggeredHits.length > 0) {
        bpAlertEl.hidden = false;
        bpAlertEl.textContent = `Breakpoint hit at #${store.currentIndex}: ${lastTriggeredHits
          .map((h) => h.label)
          .join(' | ')}`;
      } else {
        const passiveHits = store.evaluateBreakpoints(store.currentIndex);
        if (passiveHits.length > 0) {
          bpAlertEl.hidden = false;
          bpAlertEl.textContent = `Active frame #${store.currentIndex} matches: ${passiveHits
            .map((h) => h.label)
            .join(' | ')}`;
        } else {
          bpAlertEl.hidden = true;
          bpAlertEl.textContent = '';
        }
      }
    }

    if (!bpListEl) return;
    bpListEl.innerHTML = '';

    if (bps.frames.length === 0 && bps.watches.length === 0) {
      bpListEl.innerHTML = '<li class="empty-msg">No breakpoints configured.</li>';
      return;
    }

    bps.frames.forEach((frameIdx) => {
      const li = document.createElement('li');
      li.className = 'bp-item';
      const label = document.createElement('span');
      label.textContent = `Frame Breakpoint @ #${frameIdx}`;
      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'btn btn-xs btn-ghost';
      removeBtn.textContent = 'Remove';
      removeBtn.addEventListener('click', () => {
        store.toggleFrameBreakpoint(frameIdx);
        render();
      });
      li.append(label, removeBtn);
      bpListEl.appendChild(li);
    });

    bps.watches.forEach((watch) => {
      const li = document.createElement('li');
      li.className = 'bp-item' + (watch.enabled ? '' : ' disabled');
      const label = document.createElement('span');
      label.textContent = `Watch: ${watch.label}`;

      const actions = document.createElement('div');
      actions.className = 'bp-item-actions';

      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'btn btn-xs btn-secondary';
      toggleBtn.textContent = watch.enabled ? 'Enabled' : 'Paused';
      toggleBtn.addEventListener('click', () => {
        store.toggleWatchBreakpoint(watch.id);
        render();
      });

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'btn btn-xs btn-ghost';
      removeBtn.textContent = '✕';
      removeBtn.setAttribute('aria-label', `Delete breakpoint ${watch.label}`);
      removeBtn.addEventListener('click', () => {
        store.removeWatchBreakpoint(watch.id);
        render();
      });

      actions.append(toggleBtn, removeBtn);
      li.append(label, actions);
      bpListEl.appendChild(li);
    });
  }

  function render() {
    if (frameCounterEl) {
      frameCounterEl.textContent =
        store.length > 0 ? `${store.currentIndex + 1} / ${store.length}` : '0 / 0';
    }
    if (btnFirst) btnFirst.disabled = !store.canUndo;
    if (btnUndo) btnUndo.disabled = !store.canUndo;
    if (btnRedo) btnRedo.disabled = !store.canRedo;
    if (btnLast) btnLast.disabled = !store.canRedo;

    if (exportPreviewEl) {
      exportPreviewEl.value = store.exportHistory();
    }

    updatePlaybackControls();
    renderScrubber();
    renderTimelineList();
    renderDiffInspector();
    renderBreakpoints();
    syncMutatorInputs();
  }

  // Event Listeners
  sliderEl.addEventListener('input', (e) => {
    stopPlayback();
    const targetIdx = Number(e.target.value);
    if (Number.isInteger(targetIdx) && targetIdx >= 0 && targetIdx < store.length) {
      playbackDirection = targetIdx < store.currentIndex ? 'backward' : 'forward';
      lastTriggeredHits = store.evaluateBreakpoints(targetIdx);
      store.stepTo(targetIdx);
      render();
    }
  });

  btnFirst?.addEventListener('click', () => {
    stopPlayback();
    if (store.length > 0) {
      playbackDirection = 'backward';
      lastTriggeredHits = store.evaluateBreakpoints(0);
      store.stepTo(0);
      render();
    }
  });

  btnUndo?.addEventListener('click', () => {
    stopPlayback();
    playbackDirection = 'backward';
    const snap = store.undo();
    if (snap) {
      lastTriggeredHits = store.evaluateBreakpoints(snap.index);
    }
    render();
  });

  btnRedo?.addEventListener('click', () => {
    stopPlayback();
    playbackDirection = 'forward';
    const snap = store.redo();
    if (snap) {
      lastTriggeredHits = store.evaluateBreakpoints(snap.index);
    }
    render();
  });

  btnLast?.addEventListener('click', () => {
    stopPlayback();
    if (store.length > 0) {
      playbackDirection = 'forward';
      const last = store.length - 1;
      lastTriggeredHits = store.evaluateBreakpoints(last);
      store.stepTo(last);
      render();
    }
  });

  btnPlayToggle?.addEventListener('click', () => {
    if (isPlaying && playbackDirection === 'forward') {
      stopPlayback();
    } else {
      startPlayback('forward');
    }
  });

  btnPlayBack?.addEventListener('click', () => {
    if (isPlaying && playbackDirection === 'backward') {
      stopPlayback();
    } else {
      startPlayback('backward');
    }
  });

  speedSelect?.addEventListener('change', () => {
    if (isPlaying) {
      startPlayback(playbackDirection);
    }
  });

  commitForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    stopPlayback();
    const baseState = store.getCurrentState() || {};
    const nextState = {
      ...cloneSerializableState(baseState),
      docId: docIdSelect?.value || baseState.docId || 'getting-started',
      theme: themeSelect?.value || baseState.theme || 'dark',
      scrollY: Number(scrollInput?.value ?? baseState.scrollY ?? 0),
      searchQuery: queryInput?.value ?? '',
      sidebarOpen: Boolean(sidebarCheckbox?.checked),
    };
    const label = labelInput?.value?.trim() || `Update ${nextState.docId}`;
    store.commitSnapshot(nextState, label);
    if (labelInput) labelInput.value = '';
    lastTriggeredHits = store.evaluateBreakpoints(store.currentIndex);
    render();
  });

  bpForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const path = bpPathInput?.value?.trim();
    const operator = bpOpSelect?.value || 'changed';
    const rawVal = bpValueInput?.value?.trim();
    if (!path) return;

    let parsedValue;
    if (operator !== 'changed' && rawVal !== undefined && rawVal !== '') {
      try {
        parsedValue = JSON.parse(rawVal);
      } catch {
        parsedValue = rawVal;
      }
    }

    store.addWatchBreakpoint({ path, operator, value: parsedValue });
    if (bpPathInput) bpPathInput.value = '';
    if (bpValueInput) bpValueInput.value = '';
    render();
  });

  viewModeBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.inspectorTab;
      viewModeBtns.forEach((b) => {
        const active = b.dataset.inspectorTab === target;
        b.classList.toggle('active', active);
        b.setAttribute('aria-selected', String(active));
      });
      if (diffTabPanel) diffTabPanel.hidden = target !== 'diff';
      if (stateTabPanel) stateTabPanel.hidden = target !== 'state';
    });
  });

  exportBtn?.addEventListener('click', () => {
    const json = store.exportHistory();
    if (exportPreviewEl) exportPreviewEl.value = json;
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `docs-portal-snapshots-${Date.now()}.json`;
    link.click();
    URL.revokeObjectURL(url);
  });

  copyExportBtn?.addEventListener('click', async () => {
    const json = store.exportHistory();
    if (exportPreviewEl) exportPreviewEl.value = json;
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(json);
      copyExportBtn.textContent = 'Copied!';
      setTimeout(() => {
        copyExportBtn.textContent = 'Copy JSON';
      }, 1500);
    }
  });

  importBtn?.addEventListener('click', () => {
    importFileInput?.click();
  });

  importFileInput?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      stopPlayback();
      store.importHistory(text);
      lastTriggeredHits = store.evaluateBreakpoints(store.currentIndex);
      render();
    } catch (err) {
      if (bpAlertEl) {
        bpAlertEl.hidden = false;
        bpAlertEl.textContent = `Import failed: ${err.message}`;
      }
    } finally {
      importFileInput.value = '';
    }
  });

  resetDemoBtn?.addEventListener('click', () => {
    stopPlayback();
    const fresh = createSeedStore();
    store.importHistory(fresh.exportHistory());
    lastTriggeredHits = [];
    render();
  });

  window.addEventListener('beforeunload', stopPlayback);
  render();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initTimeTravelDebugger);
  } else {
    initTimeTravelDebugger();
  }
}

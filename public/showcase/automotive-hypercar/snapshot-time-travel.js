const MAX_BYTES = 1_000_000;
const copy = (value) => JSON.parse(JSON.stringify(value));
const bytes = (text) => new TextEncoder().encode(text).length;
const own = (value, key) => Object.hasOwn(value, key);
const pointer = (key) => String(key).replace(/~/g, '~0').replace(/\//g, '~1');
function diffValues(before, after, path, changes) {
  if (Object.is(before, after)) return;
  const container = (value) => value !== null && typeof value === 'object';
  if (!container(before) || !container(after) || Array.isArray(before) !== Array.isArray(after)) {
    changes.push({ type: 'changed', path, before, after }); return;
  }
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
  for (const key of keys) {
    const next = `${path}/${pointer(key)}`;
    if (!own(before, key)) changes.push({ type: 'added', path: next, after: after[key] });
    else if (!own(after, key)) changes.push({ type: 'removed', path: next, before: before[key] });
    else diffValues(before[key], after[key], next, changes);
  }
}

function _validateStateDepth(value, depth) {
  if (depth > 48) throw new RangeError('State exceeds the 48-level nested depth limit.');
  if (typeof value === 'object' && value !== null) {
    const keys = Object.keys(value);
    for (const key of keys) {
      _validateStateDepth(value[key], depth + 1);
    }
  }
}

function _validateStateByteSize(state) {
  const stateText = JSON.stringify(state);
  if (bytes(stateText) > 100_000) throw new RangeError('State JSON exceeds the 100 KB per-snapshot limit.');
}

// Compute total replay bytes (like the state-debugger does, with pretty-printing).
function _replayBytes(snapshots, playhead) {
  const replay = { version: 1, playhead, snapshots };
  return bytes(JSON.stringify(replay, null, 2));
}

export class AutomotiveHypercarTimeTravelStore {
  #snapshots = [];
  #index = -1;
  #maxSnapshots = 200;
  constructor({ maxSnapshots = 200 } = {}) {
    if (!Number.isInteger(maxSnapshots) || maxSnapshots < 1 || maxSnapshots > 500) throw new RangeError('Snapshot limit must be 1–500.');
    this.#maxSnapshots = maxSnapshots;
  }

  // Getters – return detached copies so callers cannot mutate internal state.
  get length() { return this.#snapshots.length; }
  get index() { return this.#index; }
  get history() { return this.#snapshots.map(s => ({ action: s.action, state: copy(s.state) })); }
  get current() { return this.#index < 0 ? null : copy(this.#snapshots[this.#index]); }

  // Helper: validate action label (must be a string, 1–120 chars, after trim).
  #validateAction(label) {
    if (typeof label !== 'string') throw new TypeError('Action label must be a string.');
    const trimmed = label.trim();
    if (!trimmed) throw new TypeError('Action label must not be empty.');
    if (trimmed.length > 120) throw new TypeError('Action label must be at most 120 characters.');
    return trimmed;
  }

  // commitSnapshot(state, label) – capture a new immutable snapshot.
  commitSnapshot(state, label) {
    const action = this.#validateAction(label);
    // Deep-clone the state immutably.
    const stateCopy = JSON.parse(JSON.stringify(state));
    // Validate state depth (recursive, 48-level limit).
    _validateStateDepth(stateCopy, 0);
    // Validate state byte size (per-snapshot limit).
    _validateStateByteSize(stateCopy);
    // Truncate the future when recording from the past (keeps only up to current index, then appends).
    const next = [...this.#snapshots.slice(0, this.#index + 1), { action, state: stateCopy }].slice(-this.#maxSnapshots);
    // Validate total replay byte size after adding the new snapshot.
    const replayBytes = _replayBytes(next, next.length - 1);
    if (replayBytes > MAX_BYTES) throw new RangeError('Replay exceeds the 1 MB limit.');
    this.#snapshots = next;
    // Set index to the newly recorded snapshot.
    this.#index = this.#snapshots.length - 1;
    return this.current;
  }

  // Compute a structural diff between two raw state objects.
  computeDiff(before, after) {
    const changes = [];
    diffValues(before, after, '', changes);
    return changes;
  }

  // Jump the playhead to the given snapshot index.
  stepTo(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.length) throw new RangeError('Choose an existing snapshot index.');
    this.#index = index;
    return this.current;
  }

  // Undo one step backward in the timeline.
  undo() {
    if (this.#index <= 0) return this.current;
    this.#index--;
    return this.current;
  }

  // Redo one step forward in the timeline.
  redo() {
    if (this.#index >= this.length - 1) return this.current;
    this.#index++;
    return this.current;
  }

  // Export the full replay as a version‑1 JSON string.
  exportHistory() {
    return JSON.stringify({ version: 1, playhead: this.#index, snapshots: this.#snapshots.map(s => ({ action: s.action, state: copy(s.state) })) }, null, 2);
  }

  // Import a version‑1 replay JSON, replacing the current history.
  importHistory(text) {
    if (typeof text !== 'string') throw new TypeError('Import text must be a string.');
    if (bytes(text) > MAX_BYTES) throw new RangeError('Import replay exceeds the 1 MB limit.');
    let data;
    try { data = JSON.parse(text); } catch { throw new TypeError('Import replay is not valid JSON.'); }
    if (!data || data.version !== 1 || !Array.isArray(data.snapshots) || data.snapshots.length > this.#maxSnapshots
      || Object.keys(data).sort().join(',') !== 'playhead,snapshots,version'
      || !Number.isInteger(data.playhead) || data.playhead < (data.snapshots.length ? 0 : -1) || data.playhead >= data.snapshots.length) throw new TypeError('Import replay has invalid version, history or playhead.');
    // Validate each snapshot shape and deep-clone states.
    const next = data.snapshots.map((row) => {
      if (!row || Object.keys(row).sort().join(',') !== 'action,state') throw new TypeError('Import replay contains an invalid snapshot.');
      return { action: row.action, state: JSON.parse(JSON.stringify(row.state)) };
    });
    // Truncate future beyond the imported playhead.
    this.#snapshots = next;
    this.#index = data.playhead;
    return this.current;
  }
}
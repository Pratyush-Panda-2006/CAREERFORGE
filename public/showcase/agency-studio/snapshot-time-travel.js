const cloneJson = (value) => {
  let serialized;
  try { serialized = JSON.stringify(value); } catch (error) {
    throw new TypeError(`Snapshot must be JSON serializable: ${error.message}`);
  }
  if (serialized === undefined) throw new TypeError('Snapshot must be a JSON value.');
  return JSON.parse(serialized);
};

const freezeTree = (value) => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(freezeTree);
  }
  return value;
};

/** Immutable serializable state history with bidirectional navigation. */
export class AgencyStudioTimeTravelStore {
  #frames = [];

  #cursor = -1;

  get cursor() { return this.#cursor; }

  get length() { return this.#frames.length; }

  get currentState() { return this.#cursor < 0 ? null : this.#frames[this.#cursor].state; }

  get currentFrame() { return this.#cursor < 0 ? null : this.#frameCopy(this.#frames[this.#cursor]); }

  get frames() { return Object.freeze(this.#frames.map((frame) => this.#frameCopy(frame))); }

  #frameCopy(frame) {
    return freezeTree({ label: frame.label, state: cloneJson(frame.state), breakpoint: frame.breakpoint });
  }

  commitSnapshot(state, label = `Snapshot ${this.#cursor + 2}`) {
    const frozenState = freezeTree(cloneJson(state));
    const frameLabel = String(label ?? '').trim() || `Snapshot ${this.#cursor + 2}`;
    this.#frames = this.#frames.slice(0, this.#cursor + 1);
    this.#frames.push({ label: frameLabel, state: frozenState, breakpoint: false });
    this.#cursor = this.#frames.length - 1;
    return this.currentState;
  }

  stepTo(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.#frames.length) {
      throw new RangeError(`Snapshot index must be between 0 and ${this.#frames.length - 1}.`);
    }
    this.#cursor = index;
    return this.currentState;
  }

  undo() {
    if (this.#cursor > 0) this.#cursor -= 1;
    return this.currentState;
  }

  redo() {
    if (this.#cursor < this.#frames.length - 1) this.#cursor += 1;
    return this.currentState;
  }

  toggleBreakpoint(index = this.#cursor) {
    if (!Number.isInteger(index) || index < 0 || index >= this.#frames.length) return false;
    this.#frames[index].breakpoint = !this.#frames[index].breakpoint;
    return this.#frames[index].breakpoint;
  }

  isBreakpoint(index) { return Number.isInteger(index) && Boolean(this.#frames[index]?.breakpoint); }

  exportHistory() {
    return JSON.stringify({ version: 1, cursor: this.#cursor,
      frames: this.#frames.map(({ label, state, breakpoint }) => ({ label, state: cloneJson(state), breakpoint })) }, null, 2);
  }

  static importHistory(serialized) {
    let history;
    try { history = typeof serialized === 'string' ? JSON.parse(serialized) : cloneJson(serialized); } catch (error) {
      throw new TypeError(`History must be valid JSON: ${error.message}`);
    }
    const framesValid = history && history.version === 1 && Array.isArray(history.frames)
      && history.frames.every((frame) => frame && typeof frame.label === 'string'
        && typeof frame.breakpoint === 'boolean' && Object.hasOwn(frame, 'state'));
    const cursorValid = history?.frames?.length === 0 ? history.cursor === -1
      : Number.isInteger(history?.cursor) && history.cursor >= 0 && history.cursor < history.frames.length;
    if (!framesValid || !cursorValid) throw new TypeError('History has an unsupported or invalid format.');
    const store = new AgencyStudioTimeTravelStore();
    store.#frames = history.frames.map((frame) => ({
      label: frame.label, state: freezeTree(cloneJson(frame.state)), breakpoint: frame.breakpoint,
    }));
    store.#cursor = history.cursor;
    return store;
  }
}

if (typeof document !== 'undefined') {
  const $ = (id) => document.getElementById(id);
  const store = new AgencyStudioTimeTravelStore();
  [
    ['Campaign drafted', { campaign: { name: 'Spring launch', status: 'draft', budget: 18000 }, channels: ['Email'], owner: 'Ari' }],
    ['Social channel added', { campaign: { name: 'Spring launch', status: 'draft', budget: 18000 }, channels: ['Email', 'Social'], owner: 'Ari' }],
    ['Budget reviewed', { campaign: { name: 'Spring launch', status: 'review', budget: 22000 }, channels: ['Email', 'Social'], owner: 'Ari' }],
    ['Campaign approved', { campaign: { name: 'Spring launch', status: 'approved', budget: 22000 }, channels: ['Email', 'Social'], owner: 'Ari' }],
  ].forEach(([label, state]) => store.commitSnapshot(state, label));
  store.toggleBreakpoint(2);
  let playbackTimer = null;
  let playbackDirection = 1;

  const flatten = (value, path = '', result = new Map()) => {
    if (value && typeof value === 'object') {
      if (Array.isArray(value)) result.set(path || 'value', JSON.stringify(value));
      else Object.entries(value).forEach(([key, child]) => flatten(child, path ? `${path}.${key}` : key, result));
    } else result.set(path || 'value', JSON.stringify(value));
    return result;
  };

  const renderDiff = () => {
    const before = store.cursor > 0 ? flatten(store.frames[store.cursor - 1].state) : new Map();
    const after = flatten(store.currentState);
    const paths = [...new Set([...before.keys(), ...after.keys()])].sort();
    const changes = paths.flatMap((path) => {
      const previous = before.get(path);
      const next = after.get(path);
      if (previous === next) return [];
      return [{ path, previous: previous ?? '—', next: next ?? '—', type: previous === undefined ? 'added' : next === undefined ? 'removed' : 'changed' }];
    });
    $('diff-list').replaceChildren();
    if (!changes.length) {
      const empty = document.createElement('li');
      empty.className = 'empty-diff';
      empty.textContent = store.cursor === 0 ? 'Initial frame · no previous state' : 'No property changes';
      $('diff-list').append(empty);
      return;
    }
    changes.forEach((change) => {
      const item = document.createElement('li');
      item.className = 'diff-entry';
      const badge = document.createElement('span');
      badge.className = `diff-badge ${change.type}`;
      badge.textContent = change.type;
      const detail = document.createElement('div');
      detail.className = 'diff-detail';
      const key = document.createElement('strong');
      key.textContent = change.path;
      const values = document.createElement('span');
      values.textContent = `${change.previous} → ${change.next}`;
      detail.append(key, values);
      item.append(badge, detail);
      $('diff-list').append(item);
    });
  };

  const render = () => {
    const frames = store.frames;
    $('timeline').max = String(Math.max(0, frames.length - 1));
    $('timeline').value = String(Math.max(store.cursor, 0));
    $('timeline').disabled = frames.length < 2;
    $('frame-count').textContent = `${String(store.cursor + 1).padStart(2, '0')} / ${String(frames.length).padStart(2, '0')}`;
    $('frame-label').textContent = store.currentFrame?.label ?? 'No frame selected';
    $('breakpoint-tag').hidden = !store.currentFrame?.breakpoint;
    $('state-view').textContent = JSON.stringify(store.currentState, null, 2) ?? 'No state';
    $('tick-marks').replaceChildren(...frames.map((frame, index) => {
      const mark = document.createElement('span');
      mark.className = `timeline-tick${frame.breakpoint ? ' breakpoint' : ''}${index === store.cursor ? ' current' : ''}`;
      mark.style.left = `${frames.length > 1 ? index / (frames.length - 1) * 100 : 0}%`;
      mark.title = `${index + 1}. ${frame.label}${frame.breakpoint ? ' · breakpoint' : ''}`;
      return mark;
    }));
    $('back').disabled = store.cursor <= 0;
    $('forward').disabled = store.cursor >= frames.length - 1;
    $('toggle-breakpoint').disabled = store.cursor < 0;
    $('toggle-breakpoint').textContent = store.isBreakpoint(store.cursor) ? 'Clear breakpoint' : 'Set breakpoint';
    renderDiff();
  };

  const stopPlayback = () => {
    if (playbackTimer !== null) window.clearInterval(playbackTimer);
    playbackTimer = null;
    $('play-reverse').setAttribute('aria-pressed', 'false');
    $('play-forward').setAttribute('aria-pressed', 'false');
    $('play-status').textContent = 'Paused';
  };
  const play = (direction) => {
    if (playbackTimer !== null && playbackDirection === direction) return stopPlayback();
    stopPlayback();
    playbackDirection = direction;
    $(direction < 0 ? 'play-reverse' : 'play-forward').setAttribute('aria-pressed', 'true');
    $('play-status').textContent = direction < 0 ? 'Playing backward' : 'Playing forward';
    playbackTimer = window.setInterval(() => {
      const next = store.cursor + direction;
      if (next < 0 || next >= store.length) return stopPlayback();
      store.stepTo(next);
      render();
      if (store.isBreakpoint(next)) stopPlayback();
    }, 900);
  };

  $('timeline').addEventListener('input', (event) => { stopPlayback(); store.stepTo(Number(event.target.value)); render(); });
  $('back').addEventListener('click', () => { stopPlayback(); store.undo(); render(); });
  $('forward').addEventListener('click', () => { stopPlayback(); store.redo(); render(); });
  $('play-reverse').addEventListener('click', () => play(-1));
  $('play-forward').addEventListener('click', () => play(1));
  $('pause').addEventListener('click', stopPlayback);
  $('toggle-breakpoint').addEventListener('click', () => { store.toggleBreakpoint(); render(); });
  $('export').addEventListener('click', () => {
    $('export-json').value = store.exportHistory();
    $('export-drawer').hidden = false;
    $('export-json').focus();
  });
  $('close-export').addEventListener('click', () => { $('export-drawer').hidden = true; });
  $('copy-export').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText($('export-json').value); $('export-status').textContent = 'History copied'; }
    catch { $('export-json').select(); $('export-status').textContent = 'Select and copy the JSON'; }
  });
  render();
}

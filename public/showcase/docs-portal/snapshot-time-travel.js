const cloneJson = (value) => {
  let serialized;
  try {
    serialized = JSON.stringify(value);
  } catch (error) {
    throw new TypeError(`Snapshot state must be JSON serializable: ${error.message}`);
  }
  if (serialized === undefined) {
    throw new TypeError('Snapshot state must be a JSON value.');
  }
  return JSON.parse(serialized);
};

const deepFreeze = (value) => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
};

const validHistory = (data) => data && data.version === 1 && Array.isArray(data.frames)
  && (data.frames.length === 0
    ? data.cursor === -1
    : Number.isInteger(data.cursor) && data.cursor >= 0 && data.cursor < data.frames.length)
  && data.frames.every((frame) => frame && typeof frame.label === 'string'
    && typeof frame.breakpoint === 'boolean' && Object.hasOwn(frame, 'state'));

/** Immutable JSON snapshot history with a bidirectional cursor and breakpoints. */
export class DocsPortalTimeTravelStore {
  #frames = [];

  #cursor = -1;

  constructor() {}

  get cursor() {
    return this.#cursor;
  }

  get length() {
    return this.#frames.length;
  }

  get currentState() {
    return this.#cursor < 0 ? null : this.#frames[this.#cursor].state;
  }

  get currentFrame() {
    return this.#cursor < 0 ? null : this.#publicFrame(this.#frames[this.#cursor]);
  }

  get frames() {
    return Object.freeze(this.#frames.map((frame) => this.#publicFrame(frame)));
  }

  #publicFrame(frame) {
    return deepFreeze({ label: frame.label, state: cloneJson(frame.state), breakpoint: frame.breakpoint });
  }

  commitSnapshot(state, label = `Snapshot ${this.#cursor + 2}`) {
    const immutableState = deepFreeze(cloneJson(state));
    const frameLabel = String(label ?? '').trim() || `Snapshot ${this.#cursor + 2}`;
    this.#frames = this.#frames.slice(0, this.#cursor + 1);
    this.#frames.push({ label: frameLabel, state: immutableState, breakpoint: false });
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

  isBreakpoint(index) {
    return Number.isInteger(index) && Boolean(this.#frames[index]?.breakpoint);
  }

  exportHistory() {
    return JSON.stringify({
      version: 1,
      cursor: this.#cursor,
      frames: this.#frames.map(({ label, state, breakpoint }) => ({
        label, state: cloneJson(state), breakpoint,
      })),
    }, null, 2);
  }

  static importHistory(serialized) {
    let data;
    try {
      data = typeof serialized === 'string' ? JSON.parse(serialized) : cloneJson(serialized);
    } catch (error) {
      throw new TypeError(`History must contain valid JSON: ${error.message}`);
    }
    if (!validHistory(data)) throw new TypeError('History has an unsupported or invalid format.');
    const store = new DocsPortalTimeTravelStore();
    store.#frames = data.frames.map((frame) => ({
      label: frame.label,
      state: deepFreeze(cloneJson(frame.state)),
      breakpoint: frame.breakpoint,
    }));
    store.#cursor = data.cursor;
    return store;
  }
}

if (typeof document !== 'undefined') {
  const $ = (id) => document.getElementById(id);
  const store = new DocsPortalTimeTravelStore();
  const seed = [
    ['Draft created', { page: { title: 'Getting started', status: 'draft', version: 1 }, author: 'Mina', tags: ['guide'] }],
    ['Title revised', { page: { title: 'Quickstart guide', status: 'draft', version: 2 }, author: 'Mina', tags: ['guide'] }],
    ['Review requested', { page: { title: 'Quickstart guide', status: 'in review', version: 2 }, author: 'Mina', tags: ['guide', 'api'] }],
    ['Published', { page: { title: 'Quickstart guide', status: 'published', version: 3 }, author: 'Mina', tags: ['guide', 'api'] }],
  ];
  seed.forEach(([label, state]) => store.commitSnapshot(state, label));
  store.toggleBreakpoint(2);

  let timer = null;
  let direction = 1;
  const flatten = (value, prefix = '', output = new Map()) => {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      Object.entries(value).forEach(([key, child]) => flatten(child, prefix ? `${prefix}.${key}` : key, output));
    } else output.set(prefix || 'value', JSON.stringify(value));
    return output;
  };

  const renderDiff = () => {
    const previous = store.cursor > 0 ? flatten(store.frames[store.cursor - 1].state) : new Map();
    const current = store.currentState ? flatten(store.currentState) : new Map();
    const paths = [...new Set([...previous.keys(), ...current.keys()])].sort();
    const changes = paths.flatMap((path) => {
      const before = previous.get(path);
      const after = current.get(path);
      if (before === after) return [];
      const kind = before === undefined ? 'added' : after === undefined ? 'removed' : 'changed';
      return [{ path, before: before ?? '—', after: after ?? '—', kind }];
    });
    $('diff-list').replaceChildren();
    if (!changes.length) {
      const item = document.createElement('li');
      item.className = 'empty-diff';
      item.textContent = store.cursor === 0 ? 'Initial snapshot · no previous state' : 'No changes from previous frame';
      $('diff-list').append(item);
      return;
    }
    changes.forEach((change) => {
      const item = document.createElement('li');
      item.className = 'diff-row';
      const badge = document.createElement('span');
      badge.className = `diff-badge ${change.kind}`;
      badge.textContent = change.kind;
      const details = document.createElement('div');
      details.className = 'diff-details';
      const path = document.createElement('strong');
      path.textContent = change.path;
      const values = document.createElement('span');
      values.textContent = `${change.before}  →  ${change.after}`;
      details.append(path, values);
      item.append(badge, details);
      $('diff-list').append(item);
    });
  };

  const render = () => {
    const frames = store.frames;
    const slider = $('timeline');
    slider.max = String(Math.max(0, frames.length - 1));
    slider.value = String(Math.max(0, store.cursor));
    slider.disabled = frames.length < 2;
    $('frame-count').textContent = `${String(store.cursor + 1).padStart(2, '0')} / ${String(frames.length).padStart(2, '0')}`;
    $('frame-title').textContent = store.currentFrame?.label ?? 'No snapshot selected';
    $('frame-breakpoint').hidden = !store.currentFrame?.breakpoint;
    $('state-json').textContent = JSON.stringify(store.currentState, null, 2) ?? 'No state';
    $('tick-marks').replaceChildren(...frames.map((frame, index) => {
      const tick = document.createElement('span');
      tick.className = `tick${frame.breakpoint ? ' breakpoint' : ''}${index === store.cursor ? ' current' : ''}`;
      tick.style.left = frames.length > 1 ? `${(index / (frames.length - 1)) * 100}%` : '0%';
      tick.title = `${index + 1}. ${frame.label}${frame.breakpoint ? ' · breakpoint' : ''}`;
      return tick;
    }));
    $('step-back').disabled = store.cursor <= 0;
    $('step-forward').disabled = store.cursor >= frames.length - 1;
    $('set-breakpoint').disabled = store.cursor < 0;
    $('set-breakpoint').textContent = store.isBreakpoint(store.cursor) ? 'Remove breakpoint' : 'Set breakpoint';
    renderDiff();
  };

  const stop = () => {
    if (timer !== null) window.clearInterval(timer);
    timer = null;
    $('play-back').setAttribute('aria-pressed', 'false');
    $('play-forward').setAttribute('aria-pressed', 'false');
    $('play-state').textContent = 'Paused';
  };
  const play = (nextDirection) => {
    if (timer !== null && direction === nextDirection) return stop();
    stop();
    direction = nextDirection;
    $(direction < 0 ? 'play-back' : 'play-forward').setAttribute('aria-pressed', 'true');
    $('play-state').textContent = direction < 0 ? 'Playing backward' : 'Playing forward';
    timer = window.setInterval(() => {
      const next = store.cursor + direction;
      if (next < 0 || next >= store.length) return stop();
      store.stepTo(next);
      render();
      if (store.isBreakpoint(next)) stop();
    }, 1100);
  };

  $('timeline').addEventListener('input', (event) => { stop(); store.stepTo(Number(event.target.value)); render(); });
  $('step-back').addEventListener('click', () => { stop(); store.undo(); render(); });
  $('step-forward').addEventListener('click', () => { stop(); store.redo(); render(); });
  $('play-back').addEventListener('click', () => play(-1));
  $('play-forward').addEventListener('click', () => play(1));
  $('play-pause').addEventListener('click', stop);
  $('set-breakpoint').addEventListener('click', () => { store.toggleBreakpoint(); render(); });
  $('export-history').addEventListener('click', () => {
    $('export-json').value = store.exportHistory();
    $('export-panel').hidden = false;
    $('export-json').focus();
  });
  $('close-export').addEventListener('click', () => { $('export-panel').hidden = true; });
  $('copy-export').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText($('export-json').value);
      $('export-status').textContent = 'History copied';
    } catch {
      $('export-json').select();
      $('export-status').textContent = 'Select and copy the JSON';
    }
  });
  render();
}

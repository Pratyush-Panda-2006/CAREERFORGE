export const DEFAULT_SEGMENTS = [
  { id: 'cold-open', title: 'Cold open teaser', seconds: 75, host: 'Sarah Lin', kind: 'Intro' },
  { id: 'theme', title: 'Theme sting and welcome', seconds: 45, host: 'Sarah Lin', kind: 'Intro' },
  { id: 'news', title: 'AI headlines of the week', seconds: 420, host: 'Sarah Lin', kind: 'News' },
  { id: 'interview', title: 'Guest interview: agentic AI', seconds: 1500, host: 'Dr. Aris Thorne', kind: 'Interview' },
  { id: 'sponsor', title: 'Sponsor read', seconds: 60, host: 'Sarah Lin', kind: 'Ad' },
  { id: 'listener-qa', title: 'Listener questions', seconds: 480, host: 'Sarah Lin', kind: 'Q&A' },
  { id: 'outro', title: 'Outro and next week', seconds: 90, host: 'Sarah Lin', kind: 'Outro' }
];

const isInt = (n) => Number.isInteger(n);

export function formatClock(totalSeconds) {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export class PodcastAudioStreamSortableList {
  constructor(items = DEFAULT_SEGMENTS) {
    this.defaults = items.map((item) => ({ ...item }));
    this.items = items.map((item) => ({ ...item }));
    this.snapshot = null;
    this.listeners = [];
    this.drag = null;
  }

  get size() { return this.items.length; }

  inRange(idx) { return isInt(idx) && idx >= 0 && idx < this.items.length; }

  // Moves one segment; returns true only when the running order really changed.
  moveItem(fromIdx, toIdx) {
    if (!this.inRange(fromIdx) || !this.inRange(toIdx) || fromIdx === toIdx) return false;
    const [moved] = this.items.splice(fromIdx, 1);
    this.items.splice(toIdx, 0, moved);
    this.emit({ type: 'move', from: fromIdx, to: toIdx, item: moved });
    return true;
  }

  moveById(id, delta) {
    const from = this.indexOf(id);
    if (from < 0 || !isInt(delta)) return false;
    const to = Math.min(this.items.length - 1, Math.max(0, from + delta));
    return this.moveItem(from, to);
  }

  indexOf(id) { return this.items.findIndex((item) => item.id === id); }

  getOrder() { return this.items.map((item) => item.id); }

  getItems() { return this.items.map((item) => ({ ...item })); }

  serialize() { return this.getOrder().join(','); }

  totalSeconds() { return this.items.reduce((sum, item) => sum + item.seconds, 0); }

  // Clock time at which each segment starts, following the current order.
  startOffsets() {
    let at = 0;
    return this.items.map((item) => {
      const start = at;
      at += item.seconds;
      return { id: item.id, start };
    });
  }

  // Interviews should not open the show: reports segments that break the house rules.
  warnings() {
    const out = [];
    const offsets = this.startOffsets();
    this.items.forEach((item, i) => {
      if (item.kind === 'Ad' && offsets[i].start < 180) out.push(`${item.title} starts before the 3:00 mark`);
      if (item.kind === 'Outro' && i !== this.items.length - 1) out.push(`${item.title} is not the last segment`);
      if (item.kind === 'Intro' && i > 1) out.push(`${item.title} sits after the show has started`);
    });
    return out;
  }

  // Applies an order string or array; unknown ids are ignored, missing ones keep their old relative order at the end.
  restore(order) {
    const ids = Array.isArray(order) ? order : String(order || '').split(',').map((s) => s.trim()).filter(Boolean);
    const byId = new Map(this.items.map((item) => [item.id, item]));
    const next = [];
    for (const id of ids) {
      if (byId.has(id)) { next.push(byId.get(id)); byId.delete(id); }
    }
    for (const item of this.items) if (byId.has(item.id)) next.push(item);
    this.items = next;
    this.emit({ type: 'restore' });
    return this.getOrder();
  }

  // The snapshot lives in memory only; nothing is written to browser storage.
  saveSnapshot() { this.snapshot = this.getOrder(); return this.snapshot.slice(); }

  restoreSnapshot() {
    if (!this.snapshot) return false;
    this.restore(this.snapshot);
    return true;
  }

  reset() {
    this.items = this.defaults.map((item) => ({ ...item }));
    this.emit({ type: 'reset' });
  }

  subscribe(fn) { this.listeners.push(fn); return () => { this.listeners = this.listeners.filter((l) => l !== fn); }; }

  emit(event) { for (const fn of this.listeners) fn(event); }

  // Where a segment lands when dropped on the row at overIdx, from its upper or lower half.
  dropIndex(fromIdx, overIdx, after) {
    if (!this.inRange(fromIdx) || !this.inRange(overIdx)) return -1;
    let to = overIdx + (after ? 1 : 0);
    if (fromIdx < to) to -= 1;
    return Math.min(this.items.length - 1, Math.max(0, to));
  }

  describeMove(event) {
    return `${event.item.title} moved to slot ${event.to + 1} of ${this.items.length}`;
  }

  // Wires Alt+Arrow/Home/End and HTML5 drag events to a container whose rows carry data-id.
  bindDragAndKeyboard(container, { onChange = () => {}, onAnnounce = () => {} } = {}) {
    if (!container) return () => {};
    const rowOf = (el) => (el && el.closest ? el.closest('[data-id]') : null);
    const clearMarks = () => container.querySelectorAll('.drop-before,.drop-after').forEach((el) => el.classList.remove('drop-before', 'drop-after'));

    const apply = (from, to) => {
      const moved = this.moveItem(from, to);
      if (moved) onChange(this.items[to].id);
      return moved;
    };

    const unsub = this.subscribe((event) => { if (event.type === 'move') onAnnounce(this.describeMove(event)); });

    const onKey = (ev) => {
      if (!ev.altKey) return;
      const row = rowOf(ev.target);
      if (!row || ev.target.closest('button')) return;
      const from = this.indexOf(row.dataset.id);
      const targets = { ArrowUp: from - 1, ArrowDown: from + 1, Home: 0, End: this.items.length - 1 };
      if (!(ev.key in targets)) return;
      ev.preventDefault();
      const to = targets[ev.key];
      if (!apply(from, to)) onAnnounce(to < from ? `${this.items[from].title} is already the first segment` : `${this.items[from].title} is already the last segment`);
    };

    const onDragStart = (ev) => {
      const row = rowOf(ev.target);
      if (!row) return;
      this.drag = row.dataset.id;
      row.classList.add('dragging');
      if (ev.dataTransfer) { ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData('text/plain', this.drag); }
    };

    const isAfter = (ev, row) => {
      const rect = row.getBoundingClientRect();
      return ev.clientY > rect.top + rect.height / 2;
    };

    const onDragOver = (ev) => {
      if (this.drag === null) return;
      const row = rowOf(ev.target);
      if (!row) return;
      ev.preventDefault();
      clearMarks();
      row.classList.add(isAfter(ev, row) ? 'drop-after' : 'drop-before');
    };

    const onDrop = (ev) => {
      if (this.drag === null) return;
      const row = rowOf(ev.target);
      ev.preventDefault();
      const dragged = this.drag;
      this.drag = null;
      clearMarks();
      if (!row) return;
      const from = this.indexOf(dragged);
      const to = this.dropIndex(from, this.indexOf(row.dataset.id), isAfter(ev, row));
      if (to >= 0) apply(from, to);
    };

    const onDragEnd = () => {
      this.drag = null;
      clearMarks();
      container.querySelectorAll('.dragging').forEach((el) => el.classList.remove('dragging'));
    };

    container.addEventListener('keydown', onKey);
    container.addEventListener('dragstart', onDragStart);
    container.addEventListener('dragover', onDragOver);
    container.addEventListener('drop', onDrop);
    container.addEventListener('dragend', onDragEnd);
    return () => {
      unsub();
      container.removeEventListener('keydown', onKey);
      container.removeEventListener('dragstart', onDragStart);
      container.removeEventListener('dragover', onDragOver);
      container.removeEventListener('drop', onDrop);
      container.removeEventListener('dragend', onDragEnd);
    };
  }
}

const make = (tag, className, text) => {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
};

if (typeof document !== 'undefined' && document.getElementById('runsheet')) {
  const sorter = new PodcastAudioStreamSortableList(DEFAULT_SEGMENTS);
  const listEl = document.getElementById('runsheet');
  const orderEl = document.getElementById('order-out');
  const liveEl = document.getElementById('live');
  const statusEl = document.getElementById('status');
  const runtimeEl = document.getElementById('runtime');
  const warnEl = document.getElementById('warnings');
  const restoreBtn = document.getElementById('restore-snapshot');
  let focusId = null;

  const render = () => {
    const items = sorter.getItems();
    const starts = sorter.startOffsets();
    listEl.replaceChildren();
    items.forEach((item, i) => {
      const row = make('li', 'row');
      row.dataset.id = item.id;
      row.draggable = true;
      row.tabIndex = 0;
      row.setAttribute('aria-roledescription', 'reorderable segment');
      row.setAttribute('aria-label', `${item.title}, ${formatClock(item.seconds)}, slot ${i + 1} of ${items.length}`);
      const info = make('span', 'info');
      info.append(make('strong', '', item.title), make('small', '', `${item.kind} with ${item.host}`));
      const mover = make('span', 'mover');
      [['-1', 'up', '\u25B2', i === 0], ['1', 'down', '\u25BC', i === items.length - 1]].forEach(([delta, word, glyph, off]) => {
        const btn = make('button', '', glyph);
        btn.type = 'button';
        btn.dataset.move = delta;
        btn.disabled = off;
        btn.setAttribute('aria-label', `Move ${item.title} ${word} in the running order`);
        mover.append(btn);
      });
      const grip = make('span', 'grip', '\u22EE\u22EE');
      grip.setAttribute('aria-hidden', 'true');
      row.append(make('span', 'rank', String(i + 1)), grip, info, make('span', 'clock', `${formatClock(starts[i].start)} \u2192 ${formatClock(starts[i].start + item.seconds)}`), mover);
      listEl.append(row);
    });
    orderEl.textContent = sorter.serialize();
    runtimeEl.textContent = `Total runtime ${formatClock(sorter.totalSeconds())}`;
    warnEl.replaceChildren();
    const notes = sorter.warnings();
    if (notes.length === 0) warnEl.append(make('li', 'ok', 'Running order follows the house rules.'));
    notes.forEach((note) => warnEl.append(make('li', 'warn', note)));
    restoreBtn.disabled = sorter.snapshot === null;
    if (focusId) {
      const row = listEl.querySelector(`[data-id="${focusId}"]`);
      if (row) row.focus();
      focusId = null;
    }
  };

  const announce = (msg) => { liveEl.textContent = ''; setTimeout(() => { liveEl.textContent = msg; }, 20); };

  sorter.subscribe((event) => {
    if (event.type === 'move' || event.type === 'reset' || event.type === 'restore') render();
  });
  sorter.bindDragAndKeyboard(listEl, {
    onChange: (id) => { focusId = id; render(); },
    onAnnounce: announce
  });

  listEl.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-move]');
    if (!btn) return;
    const id = btn.closest('[data-id]').dataset.id;
    const dir = Number(btn.dataset.move);
    if (sorter.moveById(id, dir)) {
      const next = listEl.querySelector(`[data-id="${id}"] [data-move="${dir}"]`);
      const other = listEl.querySelector(`[data-id="${id}"] [data-move="${-dir}"]`);
      (next && !next.disabled ? next : other)?.focus();
    }
  });

  document.getElementById('save-snapshot').addEventListener('click', () => {
    sorter.saveSnapshot();
    restoreBtn.disabled = false;
    statusEl.textContent = 'Running order snapshot kept for this visit only.';
    announce('Snapshot of the running order kept in memory.');
  });
  restoreBtn.addEventListener('click', () => {
    if (sorter.restoreSnapshot()) { statusEl.textContent = 'Snapshot restored.'; announce('Snapshot restored.'); }
  });
  document.getElementById('reset').addEventListener('click', () => {
    sorter.reset();
    statusEl.textContent = 'Back to the original running order.';
    announce('Running order reset to the original.');
  });
  render();
}

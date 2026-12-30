const DEFAULT_ITEMS = [
  { id: 'r1', name: 'tinyfs-kernel', lang: 'C', stars: 412, note: 'Log-structured file system module' },
  { id: 'r2', name: 'pagecache-sim', lang: 'Rust', stars: 268, note: 'Page replacement policy playground' },
  { id: 'r3', name: 'epoll-chat', lang: 'C++', stars: 187, note: 'Event-driven chat server' },
  { id: 'r4', name: 'syscall-tracer', lang: 'Go', stars: 354, note: 'strace-style tracer with timeline' },
  { id: 'r5', name: 'raft-notes', lang: 'Go', stars: 129, note: 'Consensus walkthrough with tests' },
  { id: 'r6', name: 'dotfiles-ng', lang: 'Shell', stars: 96, note: 'Reproducible workstation setup' }
];

const isInt = (n) => Number.isInteger(n);

export class DeveloperPortfolioSortableList {
  constructor(items = DEFAULT_ITEMS) {
    this.defaults = items.map((item) => ({ ...item }));
    this.items = items.map((item) => ({ ...item }));
    this.listeners = [];
    this.drag = null;
  }

  get size() { return this.items.length; }

  inRange(idx) { return isInt(idx) && idx >= 0 && idx < this.items.length; }

  // Moves one item; returns true only when the order really changed.
  moveItem(fromIdx, toIdx) {
    if (!this.inRange(fromIdx) || !this.inRange(toIdx) || fromIdx === toIdx) return false;
    const [moved] = this.items.splice(fromIdx, 1);
    this.items.splice(toIdx, 0, moved);
    this.emit({ type: 'move', from: fromIdx, to: toIdx, item: moved });
    return true;
  }

  moveById(id, delta) {
    const from = this.indexOf(id);
    if (from < 0) return false;
    const to = Math.min(this.items.length - 1, Math.max(0, from + delta));
    return this.moveItem(from, to);
  }

  indexOf(id) { return this.items.findIndex((item) => item.id === id); }

  getOrder() { return this.items.map((item) => item.id); }

  getItems() { return this.items.map((item) => ({ ...item })); }

  serialize() { return this.getOrder().join(' > '); }

  // Applies an order; unknown ids are ignored and missing ones keep their old relative order at the end.
  restore(order) {
    const ids = Array.isArray(order) ? order : String(order || '').split(/[,>]/).map((s) => s.trim()).filter(Boolean);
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

  reset() {
    this.items = this.defaults.map((item) => ({ ...item }));
    this.emit({ type: 'reset' });
  }

  isDefaultOrder() {
    return this.getOrder().join() === this.defaults.map((item) => item.id).join();
  }

  subscribe(fn) { this.listeners.push(fn); return () => { this.listeners = this.listeners.filter((l) => l !== fn); }; }

  emit(event) { for (const fn of this.listeners) fn(event); }

  // Where an item lands when it is dropped on the row at overIdx, on its upper or lower half.
  dropIndex(fromIdx, overIdx, after) {
    if (!this.inRange(fromIdx) || !this.inRange(overIdx)) return -1;
    let to = overIdx + (after ? 1 : 0);
    if (fromIdx < to) to -= 1;
    return Math.min(this.items.length - 1, Math.max(0, to));
  }

  describeMove(event) {
    return `Pinned repo ${event.item.name} is now number ${event.to + 1} of ${this.items.length}`;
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
      if (!row || (ev.target.closest && ev.target.closest('button'))) return;
      const from = this.indexOf(row.dataset.id);
      const targets = { ArrowUp: from - 1, ArrowDown: from + 1, Home: 0, End: this.items.length - 1 };
      if (!(ev.key in targets)) return;
      ev.preventDefault();
      const to = targets[ev.key];
      if (!apply(from, to)) onAnnounce(to < from ? `${this.items[from].name} is already pinned first` : `${this.items[from].name} is already pinned last`);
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

if (typeof document !== 'undefined' && document.getElementById('pinned')) {
  const sorter = new DeveloperPortfolioSortableList(DEFAULT_ITEMS);
  const listEl = document.getElementById('pinned');
  const orderEl = document.getElementById('order-out');
  const liveEl = document.getElementById('live');
  const resetBtn = document.getElementById('reset');
  let focusId = null;

  const moveButton = (item, i, total, dir) => {
    const btn = make('button', '', dir < 0 ? '\u25B2' : '\u25BC');
    btn.type = 'button';
    btn.dataset.move = String(dir);
    btn.setAttribute('aria-label', `Pin ${item.name} ${dir < 0 ? 'higher' : 'lower'}`);
    if ((dir < 0 && i === 0) || (dir > 0 && i === total - 1)) btn.disabled = true;
    return btn;
  };

  const render = () => {
    const items = sorter.getItems();
    listEl.textContent = '';
    items.forEach((item, i) => {
      const li = make('li', 'row');
      li.dataset.id = item.id;
      li.draggable = true;
      li.tabIndex = 0;
      li.setAttribute('aria-roledescription', 'reorderable pinned repo');
      li.setAttribute('aria-label', `${item.name}, ${item.lang}, pinned number ${i + 1} of ${items.length}`);
      const info = make('span', 'info');
      info.append(make('strong', '', item.name), make('small', '', `${item.note} \u00B7 ${item.lang} \u00B7 ${item.stars} stars`));
      const mover = make('span', 'mover');
      mover.append(moveButton(item, i, items.length, -1), moveButton(item, i, items.length, 1));
      const grip = make('span', 'grip', '::');
      grip.setAttribute('aria-hidden', 'true');
      li.append(make('span', 'rank', `#${i + 1}`), grip, info, mover);
      listEl.append(li);
    });
    orderEl.textContent = sorter.serialize();
    resetBtn.disabled = sorter.isDefaultOrder();
    if (focusId) {
      const row = listEl.querySelector(`[data-id="${focusId}"]`);
      if (row) row.focus();
      focusId = null;
    }
  };

  const announce = (msg) => { liveEl.textContent = ''; setTimeout(() => { liveEl.textContent = msg; }, 20); };

  sorter.subscribe((event) => { if (event.type === 'move' || event.type === 'reset') render(); });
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
      const same = listEl.querySelector(`[data-id="${id}"] [data-move="${dir}"]`);
      const other = listEl.querySelector(`[data-id="${id}"] [data-move="${-dir}"]`);
      (same && !same.disabled ? same : other)?.focus();
    }
  });

  resetBtn.addEventListener('click', () => { sorter.reset(); announce('Pinned order reset to the default.'); });
  render();
}

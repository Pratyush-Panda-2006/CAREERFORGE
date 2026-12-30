const DEFAULT_ITEMS = [
  { id: 'intro', title: 'Introduction', path: '/docs/introduction', kind: 'Guide' },
  { id: 'auth', title: 'Authentication', path: '/docs/authentication', kind: 'Guide' },
  { id: 'agents', title: 'Agents API', path: '/v2/agents', kind: 'Reference' },
  { id: 'dispatch', title: 'Dispatch API', path: '/v2/dispatch', kind: 'Reference' },
  { id: 'webhooks', title: 'Webhooks', path: '/v2/webhooks', kind: 'Reference' },
  { id: 'limits', title: 'Rate limits', path: '/docs/rate-limits', kind: 'Guide' }
];

const isInt = (n) => Number.isInteger(n);

export class DocsPortalSortableList {
  constructor(items = DEFAULT_ITEMS) {
    this.defaults = items.map((item) => ({ ...item }));
    this.items = items.map((item) => ({ ...item }));
    this.listeners = [];
    this.drag = null;
  }

  get size() { return this.items.length; }

  inRange(idx) { return isInt(idx) && idx >= 0 && idx < this.items.length; }

  // Moves one page entry; returns true only when the order really changed.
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

  // Sidebar order as a comma list, e.g. for a config file.
  serialize() { return this.getOrder().join(','); }

  // Applies an order; unknown ids are ignored and missing ones keep their old relative order at the end.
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

  reset() {
    this.items = this.defaults.map((item) => ({ ...item }));
    this.emit({ type: 'reset' });
  }

  isDefaultOrder() {
    return this.serialize() === this.defaults.map((item) => item.id).join(',');
  }

  subscribe(fn) { this.listeners.push(fn); return () => { this.listeners = this.listeners.filter((l) => l !== fn); }; }

  emit(event) { for (const fn of this.listeners) fn(event); }

  // Where an entry lands when it is dropped on the row at overIdx, on the upper or lower half.
  dropIndex(fromIdx, overIdx, after) {
    if (!this.inRange(fromIdx) || !this.inRange(overIdx)) return -1;
    let to = overIdx + (after ? 1 : 0);
    if (fromIdx < to) to -= 1;
    return Math.min(this.items.length - 1, Math.max(0, to));
  }

  describeMove(event) {
    return `${event.item.title} moved to position ${event.to + 1} of ${this.items.length} in the sidebar`;
  }

  // Wires keyboard (Alt+Arrow, Alt+Home/End) and HTML5 drag events to a container whose rows carry data-id.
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
      if (!apply(from, to)) onAnnounce(to < from ? `${this.items[from].title} is already first` : `${this.items[from].title} is already last`);
    };

    const onDragStart = (ev) => {
      const row = rowOf(ev.target);
      if (!row) return;
      this.drag = row.dataset.id;
      row.classList.add('dragging');
      if (ev.dataTransfer) { ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData('text/plain', this.drag); }
    };

    const onDragOver = (ev) => {
      if (this.drag === null) return;
      const row = rowOf(ev.target);
      if (!row) return;
      ev.preventDefault();
      const rect = row.getBoundingClientRect();
      const after = ev.clientY > rect.top + rect.height / 2;
      clearMarks();
      row.classList.add(after ? 'drop-after' : 'drop-before');
    };

    const onDrop = (ev) => {
      if (this.drag === null) return;
      const row = rowOf(ev.target);
      ev.preventDefault();
      const dragged = this.drag;
      this.drag = null;
      clearMarks();
      if (!row) return;
      const rect = row.getBoundingClientRect();
      const after = ev.clientY > rect.top + rect.height / 2;
      const from = this.indexOf(dragged);
      const to = this.dropIndex(from, this.indexOf(row.dataset.id), after);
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

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

if (typeof document !== 'undefined' && document.getElementById('nav-list')) {
  const sorter = new DocsPortalSortableList(DEFAULT_ITEMS);
  const listEl = document.getElementById('nav-list');
  const orderEl = document.getElementById('order-out');
  const liveEl = document.getElementById('live');
  const resetBtn = document.getElementById('reset');
  const statusEl = document.getElementById('status');
  let focusId = null;
  let announceTimer = null;

  const makeButton = (label, dir, disabled) => {
    const b = el('button', null, dir < 0 ? '\u25B2' : '\u25BC');
    b.type = 'button';
    b.dataset.move = String(dir);
    b.setAttribute('aria-label', label);
    b.disabled = disabled;
    return b;
  };

  const render = () => {
    const items = sorter.getItems();
    listEl.replaceChildren();
    items.forEach((item, i) => {
      const li = el('li', 'row');
      li.dataset.id = item.id;
      li.draggable = true;
      li.tabIndex = 0;
      li.setAttribute('aria-roledescription', 'sortable page');
      li.setAttribute('aria-label', `${item.title}, position ${i + 1} of ${items.length}`);
      li.append(el('span', 'rank', String(i + 1)));
      const grip = el('span', 'grip', '\u22EE\u22EE');
      grip.setAttribute('aria-hidden', 'true');
      li.append(grip);
      const info = el('span', 'info');
      info.append(el('strong', null, item.title), el('small', null, item.path));
      li.append(info);
      li.append(el('span', item.kind === 'Reference' ? 'tag tag-ref' : 'tag', item.kind));
      const mover = el('span', 'mover');
      mover.append(
        makeButton(`Move ${item.title} up`, -1, i === 0),
        makeButton(`Move ${item.title} down`, 1, i === items.length - 1)
      );
      li.append(mover);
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

  const announce = (msg) => {
    clearTimeout(announceTimer);
    liveEl.textContent = '';
    announceTimer = setTimeout(() => { liveEl.textContent = msg; }, 20);
  };

  sorter.subscribe((event) => {
    if (event.type === 'move' || event.type === 'reset') {
      statusEl.textContent = event.type === 'reset' ? 'Sidebar order is back to the published default.' : 'Sidebar order changed. Copy the order below into your docs config.';
      render();
    }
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
      const same = listEl.querySelector(`[data-id="${id}"] [data-move="${dir}"]`);
      const other = listEl.querySelector(`[data-id="${id}"] [data-move="${-dir}"]`);
      (same && !same.disabled ? same : other)?.focus();
    }
  });

  resetBtn.addEventListener('click', () => { sorter.reset(); announce('Sidebar order reset to the published default.'); });
  render();
}

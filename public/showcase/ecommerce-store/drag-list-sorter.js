const DEFAULT_ITEMS = [
  { id: 'p1', name: 'CyberDeck Pro Mechanical', price: 249, icon: '⌨️' },
  { id: 'p2', name: 'Acoustic Pulse ANC Headset', price: 199, icon: '🎧' },
  { id: 'p3', name: 'Horizon 32" Curved OLED', price: 899, icon: '🖥️' },
  { id: 'p4', name: 'Nexus Neo 65% Low-Profile', price: 149, icon: '⌨️' },
  { id: 'p5', name: 'Vortex Reference Studio Monitors', price: 349, icon: '🔊' },
  { id: 'p6', name: 'HyperStream Studio Mic & Arm', price: 179, icon: '🎙️' }
];

const STORAGE_KEY = 'nexus-store-shelf-order';

const isInt = (n) => Number.isInteger(n);

export class EcommerceStoreSortableList {
  constructor(items = DEFAULT_ITEMS, { storage = null } = {}) {
    this.defaults = items.map((item) => ({ ...item }));
    this.items = items.map((item) => ({ ...item }));
    this.storage = storage;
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
    this.save();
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

  serialize() { return this.getOrder().join(','); }

  // Applies a saved order; unknown ids are ignored and missing ones keep their old relative order at the end.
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
    this.save();
    this.emit({ type: 'reset' });
  }

  save() {
    if (!this.storage) return;
    try { this.storage.setItem(STORAGE_KEY, this.serialize()); } catch { /* storage may be blocked */ }
  }

  load() {
    if (!this.storage) return false;
    try {
      const saved = this.storage.getItem(STORAGE_KEY);
      if (!saved) return false;
      this.restore(saved);
      return true;
    } catch { return false; }
  }

  subscribe(fn) { this.listeners.push(fn); return () => { this.listeners = this.listeners.filter((l) => l !== fn); }; }

  emit(event) { for (const fn of this.listeners) fn(event); }

  // Where an item lands when it is dropped on the row at overIdx, from the upper or lower half.
  dropIndex(fromIdx, overIdx, after) {
    if (!this.inRange(fromIdx) || !this.inRange(overIdx)) return -1;
    let to = overIdx + (after ? 1 : 0);
    if (fromIdx < to) to -= 1;
    return Math.min(this.items.length - 1, Math.max(0, to));
  }

  describeMove(event) {
    const pos = event.to + 1;
    return `${event.item.name} moved to position ${pos} of ${this.items.length}`;
  }

  // Wires keyboard (Alt+Arrow, Home/End with Alt) and HTML5 drag events to a container whose rows carry data-id.
  bindDragAndKeyboard(container, { onChange = () => {}, onAnnounce = () => {} } = {}) {
    if (!container) return () => {};
    const rowOf = (el) => (el && el.closest ? el.closest('[data-id]') : null);
    const clearMarks = () => container.querySelectorAll('.drop-before,.drop-after').forEach((el) => el.classList.remove('drop-before', 'drop-after'));

    const apply = (from, to) => {
      const moved = this.moveItem(from, to);
      if (moved) { onChange(this.items[to].id); }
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
      if (!apply(from, to)) onAnnounce(to < from ? `${this.items[from].name} is already first` : `${this.items[from].name} is already last`);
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

const money = (n) => `$${n.toFixed(2)}`;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

if (typeof document !== 'undefined' && document.getElementById('shelf')) {
  let storage = null;
  try { storage = window.localStorage; } catch { storage = null; }
  const sorter = new EcommerceStoreSortableList(DEFAULT_ITEMS, { storage });
  sorter.load();

  const listEl = document.getElementById('shelf');
  const orderEl = document.getElementById('order-out');
  const liveEl = document.getElementById('live');
  const resetBtn = document.getElementById('reset');
  const savedEl = document.getElementById('saved');
  let focusId = null;

  const render = () => {
    const items = sorter.getItems();
    listEl.innerHTML = items.map((item, i) => `
      <li class="row" data-id="${item.id}" draggable="true" tabindex="0" aria-roledescription="sortable item"
          aria-label="${esc(item.name)}, position ${i + 1} of ${items.length}">
        <span class="rank">${i + 1}</span>
        <span class="grip" aria-hidden="true">⋮⋮</span>
        <span class="thumb" aria-hidden="true">${item.icon}</span>
        <span class="info"><strong>${esc(item.name)}</strong><small>${money(item.price)}</small></span>
        <span class="mover">
          <button type="button" data-move="-1" aria-label="Move ${esc(item.name)} up" ${i === 0 ? 'disabled' : ''}>▲</button>
          <button type="button" data-move="1" aria-label="Move ${esc(item.name)} down" ${i === items.length - 1 ? 'disabled' : ''}>▼</button>
        </span>
      </li>`).join('');
    orderEl.textContent = sorter.serialize();
    if (focusId) {
      const row = listEl.querySelector(`[data-id="${focusId}"]`);
      if (row) row.focus();
      focusId = null;
    }
  };

  const announce = (msg) => { liveEl.textContent = ''; setTimeout(() => { liveEl.textContent = msg; }, 20); };

  sorter.subscribe((event) => {
    if (event.type === 'move' || event.type === 'reset') {
      savedEl.textContent = 'Shelf order saved in this browser.';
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
      const nb = listEl.querySelector(`[data-id="${id}"] [data-move="${dir}"]`);
      const fallback = listEl.querySelector(`[data-id="${id}"] [data-move="${-dir}"]`);
      (nb && !nb.disabled ? nb : fallback)?.focus();
    }
  });

  resetBtn.addEventListener('click', () => { sorter.reset(); announce('Shelf order reset to the default.'); });
  render();
}

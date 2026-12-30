const DEFAULT_STEPS = [
  { id: 'dns', name: 'Point custom domain and TLS', owner: 'Platform', eta: '2 h', tag: 'DNS' },
  { id: 'billing', name: 'Switch billing to live keys', owner: 'Payments', eta: '4 h', tag: 'PAY' },
  { id: 'onboard', name: 'Publish onboarding email series', owner: 'Growth', eta: '3 h', tag: 'MAIL' },
  { id: 'status', name: 'Open public status page', owner: 'Support', eta: '1 h', tag: 'OPS' },
  { id: 'seed', name: 'Seed demo workspace templates', owner: 'Product', eta: '5 h', tag: 'DATA' },
  { id: 'announce', name: 'Schedule launch announcement', owner: 'Marketing', eta: '2 h', tag: 'PR' }
];

const STORAGE_KEY = 'saas-launchpad-launch-checklist-order';

const isInt = (n) => Number.isInteger(n);

export class SaasLaunchpadSortableList {
  constructor(items = DEFAULT_STEPS, { storage = null } = {}) {
    this.defaults = items.map((item) => ({ ...item }));
    this.items = items.map((item) => ({ ...item }));
    this.storage = storage;
    this.listeners = [];
    this.drag = null;
  }

  get size() { return this.items.length; }

  inRange(idx) { return isInt(idx) && idx >= 0 && idx < this.items.length; }

  // Moves one step; returns true only when the order really changed.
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

  serialize() { return this.getOrder().join(' > '); }

  // Applies a saved order. Unknown ids are dropped, missing ones keep their old relative order at the end.
  restore(order) {
    const ids = Array.isArray(order)
      ? order
      : String(order || '').split(/\s*(?:>|,)\s*/).map((s) => s.trim()).filter(Boolean);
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

  subscribe(fn) {
    this.listeners.push(fn);
    return () => { this.listeners = this.listeners.filter((l) => l !== fn); };
  }

  emit(event) { for (const fn of this.listeners) fn(event); }

  // Final index when a step is dropped on the row at overIdx, in its upper or lower half.
  dropIndex(fromIdx, overIdx, after) {
    if (!this.inRange(fromIdx) || !this.inRange(overIdx)) return -1;
    let to = overIdx + (after ? 1 : 0);
    if (fromIdx < to) to -= 1;
    return Math.min(this.items.length - 1, Math.max(0, to));
  }

  describeMove(event) {
    return `${event.item.name}: now step ${event.to + 1} of ${this.items.length}`;
  }

  // Wires Alt+Arrow/Home/End keys and HTML5 drag events to a container whose rows carry data-id.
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
      if (!apply(from, to)) onAnnounce(to < from ? `${this.items[from].name} is already the first step` : `${this.items[from].name} is already the last step`);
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

if (typeof document !== 'undefined' && document.getElementById('launch-steps')) {
  let storage = null;
  try { storage = window.localStorage; } catch { storage = null; }
  const sorter = new SaasLaunchpadSortableList(DEFAULT_STEPS, { storage });
  sorter.load();

  const listEl = document.getElementById('launch-steps');
  const orderEl = document.getElementById('order-out');
  const liveEl = document.getElementById('live');
  const resetBtn = document.getElementById('reset');
  const savedEl = document.getElementById('saved');
  let focusId = null;

  const moveButton = (item, dir, label, glyph, disabled) => {
    const btn = el('button', null, glyph);
    btn.type = 'button';
    btn.dataset.move = String(dir);
    btn.setAttribute('aria-label', `${label} ${item.name}`);
    btn.disabled = disabled;
    return btn;
  };

  const render = () => {
    const items = sorter.getItems();
    listEl.textContent = '';
    items.forEach((item, i) => {
      const li = el('li', 'step');
      li.dataset.id = item.id;
      li.draggable = true;
      li.tabIndex = 0;
      li.setAttribute('aria-roledescription', 'reorderable launch step');
      li.setAttribute('aria-label', `${item.name}, owned by ${item.owner}, step ${i + 1} of ${items.length}`);
      const num = el('span', 'num', String(i + 1));
      const grip = el('span', 'grip', '\u2807\u2807');
      grip.setAttribute('aria-hidden', 'true');
      const tag = el('span', 'tag', item.tag);
      tag.setAttribute('aria-hidden', 'true');
      const info = el('span', 'info');
      info.append(el('strong', null, item.name), el('small', null, `${item.owner} \u00b7 est. ${item.eta}`));
      const mover = el('span', 'mover');
      mover.append(
        moveButton(item, -1, 'Move earlier:', '\u25b2', i === 0),
        moveButton(item, 1, 'Move later:', '\u25bc', i === items.length - 1)
      );
      li.append(num, grip, tag, info, mover);
      listEl.append(li);
    });
    orderEl.textContent = sorter.serialize();
    if (focusId) {
      const row = [...listEl.children].find((n) => n.dataset.id === focusId);
      if (row) row.focus();
      focusId = null;
    }
  };

  const announce = (msg) => { liveEl.textContent = ''; setTimeout(() => { liveEl.textContent = msg; }, 20); };

  sorter.subscribe((event) => {
    if (event.type === 'move' || event.type === 'reset') {
      savedEl.textContent = 'Launch order saved in this browser.';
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
      const row = [...listEl.children].find((n) => n.dataset.id === id);
      const same = row.querySelector(`[data-move="${dir}"]`);
      const other = row.querySelector(`[data-move="${-dir}"]`);
      (same && !same.disabled ? same : other).focus();
    }
  });

  resetBtn.addEventListener('click', () => { sorter.reset(); announce('Launch order reset to the default.'); });
  render();
}

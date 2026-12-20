export class EdtechAcademySortableList {
  constructor(items = [], listEl = null, options = {}) {
    this.items = items.map((item, idx) =>
      typeof item === 'string' ? { id: `item-${idx}`, label: item } : { ...item }
    );
    this.listEl = listEl;
    this.storageKey = options.storageKey ?? 'festival-hub-sortable-order';
    this.announceEl = options.announceEl ?? null;
    this.onChange = options.onChange ?? null;
    this.dragSrcIdx = null;
  }

  moveItem(fromIdx, toIdx) {
    if (
      fromIdx < 0 ||
      toIdx < 0 ||
      fromIdx >= this.items.length ||
      toIdx >= this.items.length ||
      fromIdx === toIdx
    ) {
      return this.getOrder();
    }
    const [moved] = this.items.splice(fromIdx, 1);
    this.items.splice(toIdx, 0, moved);
    this._persist();
    this._announce(`Moved ${moved.label} to position ${toIdx + 1} of ${this.items.length}`);
    if (this.onChange) this.onChange(this.getOrder());
    if (this.listEl) this.render();
    return this.getOrder();
  }

  getOrder() {
    return this.items.map((item) => ({ ...item }));
  }

  _persist() {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(this.storageKey, JSON.stringify(this.items.map((i) => i.id)));
      }
    } catch {
      // Ignore storage quota errors
    }
  }

  _announce(msg) {
    if (this.announceEl) {
      this.announceEl.textContent = msg;
    }
  }

  render() {
    if (!this.listEl) return;
    this.listEl.innerHTML = this.items
      .map(
        (item, idx) => `
      <li class="sortable-item" draggable="true" tabindex="0" data-index="${idx}" data-id="${item.id}">
        <span class="grip" aria-hidden="true">⋮⋮</span>
        <span class="item-label">${item.label}</span>
        <span class="move-btns">
          <button type="button" data-move="up" data-index="${idx}" aria-label="Move ${item.label} up" ${idx === 0 ? 'disabled' : ''}>↑</button>
          <button type="button" data-move="down" data-index="${idx}" aria-label="Move ${item.label} down" ${idx === this.items.length - 1 ? 'disabled' : ''}>↓</button>
        </span>
      </li>`
      )
      .join('');
  }

  bindDragAndKeyboard() {
    if (!this.listEl) return;
    this.render();

    this.listEl.addEventListener('dragstart', (e) => {
      const li = e.target.closest('.sortable-item');
      if (!li) return;
      this.dragSrcIdx = Number(li.dataset.index);
      li.classList.add('dragging');
      e.dataTransfer?.setData('text/plain', String(this.dragSrcIdx));
    });

    this.listEl.addEventListener('dragover', (e) => {
      e.preventDefault();
      const li = e.target.closest('.sortable-item');
      if (!li) return;
      this.listEl.querySelectorAll('.drag-over').forEach((el) => el.classList.remove('drag-over'));
      li.classList.add('drag-over');
    });

    this.listEl.addEventListener('dragleave', (e) => {
      const li = e.target.closest('.sortable-item');
      if (li) li.classList.remove('drag-over');
    });

    this.listEl.addEventListener('drop', (e) => {
      e.preventDefault();
      const li = e.target.closest('.sortable-item');
      if (!li || this.dragSrcIdx === null) return;
      const toIdx = Number(li.dataset.index);
      this.moveItem(this.dragSrcIdx, toIdx);
      this.dragSrcIdx = null;
    });

    this.listEl.addEventListener('dragend', () => {
      this.listEl.querySelectorAll('.dragging, .drag-over').forEach((el) => {
        el.classList.remove('dragging', 'drag-over');
      });
      this.dragSrcIdx = null;
    });

    this.listEl.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-move]');
      if (!btn) return;
      const idx = Number(btn.dataset.index);
      const target = btn.dataset.move === 'up' ? idx - 1 : idx + 1;
      this.moveItem(idx, target);
    });

    this.listEl.addEventListener('keydown', (e) => {
      if (!e.altKey) return;
      const li = e.target.closest('.sortable-item');
      if (!li) return;
      const idx = Number(li.dataset.index);
      if (e.key === 'ArrowUp' && idx > 0) {
        e.preventDefault();
        this.moveItem(idx, idx - 1);
        this.listEl.querySelector(`[data-index="${idx - 1}"]`)?.focus();
      } else if (e.key === 'ArrowDown' && idx < this.items.length - 1) {
        e.preventDefault();
        this.moveItem(idx, idx + 1);
        this.listEl.querySelector(`[data-index="${idx + 1}"]`)?.focus();
      }
    });
  }
}

if (typeof document !== 'undefined') {
  const listEl = document.getElementById('sortableList');
  const orderReadout = document.getElementById('orderReadout');
  const announceEl = document.getElementById('ariaStatus');
  const defaultItems = [
    { id: 'opening', label: 'Opening Keynote & Soundcheck' },
    { id: 'indie', label: 'Main Stage — Indie Headliner' },
    { id: 'acoustic', label: 'Lantern Tent — Acoustic Set' },
    { id: 'laser', label: 'Midnight Laser Finale' },
  ];
  const updateReadout = (order) => {
    if (orderReadout) orderReadout.textContent = JSON.stringify(order.map((i) => i.id), null, 2);
  };
  const sortable = new EdtechAcademySortableList(defaultItems, listEl, {
    announceEl,
    onChange: updateReadout,
  });
  sortable.bindDragAndKeyboard();
  updateReadout(sortable.getOrder());
}

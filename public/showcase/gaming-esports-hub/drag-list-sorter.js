export class GamingEsportsHubSortableList {
  constructor(items = []) {
    this.items = items.map((item, idx) =>
      typeof item === 'string' ? { id: `item-${idx + 1}`, label: item } : { ...item }
    );
    this.dragIndex = null;
  }

  moveItem(fromIdx, toIdx) {
    const n = this.items.length;
    if (
      !Number.isInteger(fromIdx) ||
      !Number.isInteger(toIdx) ||
      fromIdx < 0 ||
      fromIdx >= n ||
      toIdx < 0 ||
      toIdx >= n
    ) {
      return false;
    }
    if (fromIdx === toIdx) return true;
    const [moved] = this.items.splice(fromIdx, 1);
    this.items.splice(toIdx, 0, moved);
    return true;
  }

  getOrder() {
    return this.items.map((item, index) => ({ ...item, order: index + 1 }));
  }

  bindDragAndKeyboard(containerEl, onUpdate = () => {}) {
    if (!containerEl) return;
    containerEl.addEventListener('dragstart', (e) => {
      const li = e.target.closest('[data-index]');
      if (!li) return;
      this.dragIndex = Number(li.dataset.index);
      li.classList.add('dragging');
      if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
    });

    containerEl.addEventListener('dragover', (e) => {
      e.preventDefault();
      const li = e.target.closest('[data-index]');
      if (!li) return;
      li.classList.add('drag-over');
    });

    containerEl.addEventListener('dragleave', (e) => {
      const li = e.target.closest('[data-index]');
      if (li) li.classList.remove('drag-over');
    });

    containerEl.addEventListener('drop', (e) => {
      e.preventDefault();
      const li = e.target.closest('[data-index]');
      if (!li || this.dragIndex === null) return;
      li.classList.remove('drag-over');
      const toIdx = Number(li.dataset.index);
      if (this.moveItem(this.dragIndex, toIdx)) onUpdate(this.getOrder());
      this.dragIndex = null;
    });

    containerEl.addEventListener('dragend', () => {
      this.dragIndex = null;
      containerEl.querySelectorAll('.dragging, .drag-over').forEach((el) => {
        el.classList.remove('dragging', 'drag-over');
      });
    });

    containerEl.addEventListener('keydown', (e) => {
      const li = e.target.closest('[data-index]');
      if (!li) return;
      const idx = Number(li.dataset.index);
      if (e.key === 'ArrowUp' && idx > 0) {
        e.preventDefault();
        this.moveItem(idx, idx - 1);
        onUpdate(this.getOrder(), idx - 1);
      } else if (e.key === 'ArrowDown' && idx < this.items.length - 1) {
        e.preventDefault();
        this.moveItem(idx, idx + 1);
        onUpdate(this.getOrder(), idx + 1);
      }
    });
  }
}

if (typeof document !== 'undefined') {
  const sorter = new GamingEsportsHubSortableList([
    { id: 'roster-1', label: 'Entry Fragger — StrikerX' },
    { id: 'roster-2', label: 'IGL / Shotcaller — Vega' },
    { id: 'roster-3', label: 'AWPer / Sniper — Frostbite' },
    { id: 'roster-4', label: 'Support / Flex — Pulse' },
    { id: 'roster-5', label: 'Lurker — Phantom' },
  ]);

  const listEl = document.getElementById('sortableList');
  const orderOut = document.getElementById('orderOutput');
  const liveRegion = document.getElementById('ariaStatus');

  const render = (focusIdx = null) => {
    const order = sorter.getOrder();
    listEl.replaceChildren();

    order.forEach((item, idx) => {
      const li = document.createElement('li');
      li.className = 'sort-item';
      li.draggable = true;
      li.tabIndex = 0;
      li.dataset.index = String(idx);
      li.setAttribute('aria-label', `${item.label}, position ${idx + 1} of ${order.length}`);

      const handle = document.createElement('span');
      handle.className = 'drag-handle';
      handle.textContent = '⋮⋮';

      const text = document.createElement('span');
      text.className = 'item-label';
      text.textContent = item.label;

      const actions = document.createElement('div');
      actions.className = 'item-actions';

      const upBtn = document.createElement('button');
      upBtn.type = 'button';
      upBtn.className = 'move-btn';
      upBtn.textContent = '↑';
      upBtn.disabled = idx === 0;
      upBtn.setAttribute('aria-label', `Move ${item.label} up`);
      upBtn.addEventListener('click', () => {
        if (sorter.moveItem(idx, idx - 1)) render(idx - 1);
      });

      const downBtn = document.createElement('button');
      downBtn.type = 'button';
      downBtn.className = 'move-btn';
      downBtn.textContent = '↓';
      downBtn.disabled = idx === order.length - 1;
      downBtn.setAttribute('aria-label', `Move ${item.label} down`);
      downBtn.addEventListener('click', () => {
        if (sorter.moveItem(idx, idx + 1)) render(idx + 1);
      });

      actions.append(upBtn, downBtn);
      li.append(handle, text, actions);
      listEl.appendChild(li);
    });

    orderOut.textContent = JSON.stringify(order.map((o) => o.label), null, 2);
    if (focusIdx !== null) {
      const target = listEl.querySelector(`[data-index="${focusIdx}"]`);
      if (target) target.focus();
      liveRegion.textContent = `Moved item to position ${focusIdx + 1} of ${order.length}.`;
    }
  };

  sorter.bindDragAndKeyboard(listEl, (_order, focusIdx) => render(focusIdx ?? null));
  render();
}

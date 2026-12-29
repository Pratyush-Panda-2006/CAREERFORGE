const DEFAULT_ITEMS = [
  'Port Manifest Verification',
  'Customs Clearance Filing',
  'Cold-Chain Sensor Audit',
  'Rail Transfer Allocation',
  'Last-Mile Carrier Handoff',
];

const STORAGE_KEY = 'supply-chain-logistics:drag-list-order';

export class SupplyChainLogisticsSortableList {
  constructor(items = DEFAULT_ITEMS, storageKey = STORAGE_KEY) {
    this.defaultItems = [...items];
    this.storageKey = storageKey;
    this.items = this.#loadOrder() || [...items];
    this.dragSourceIdx = null;
  }

  #loadOrder() {
    try {
      if (typeof localStorage === 'undefined') return null;
      const raw = localStorage.getItem(this.storageKey);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) && parsed.length > 0 ? parsed.map(String) : null;
    } catch {
      return null;
    }
  }

  #saveOrder() {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(this.storageKey, JSON.stringify(this.items));
      }
    } catch {
      // Ignore storage quota or privacy restrictions
    }
  }

  moveItem(fromIdx, toIdx) {
    if (
      !Number.isInteger(fromIdx) ||
      !Number.isInteger(toIdx) ||
      fromIdx < 0 ||
      fromIdx >= this.items.length ||
      toIdx < 0 ||
      toIdx >= this.items.length ||
      fromIdx === toIdx
    ) {
      return this.getOrder();
    }
    const [moved] = this.items.splice(fromIdx, 1);
    this.items.splice(toIdx, 0, moved);
    this.#saveOrder();
    return this.getOrder();
  }

  resetOrder() {
    this.items = [...this.defaultItems];
    this.#saveOrder();
    return this.getOrder();
  }

  getOrder() {
    return [...this.items];
  }

  bindDragAndKeyboard(container, onUpdate, onAnnounce) {
    if (!container) return;

    const clearIndicators = () => {
      container.querySelectorAll('.drop-above, .drop-below, .is-dragging').forEach((el) => {
        el.classList.remove('drop-above', 'drop-below', 'is-dragging');
      });
    };

    const announce = (msg) => {
      if (typeof onAnnounce === 'function') onAnnounce(msg);
    };

    container.addEventListener('keydown', (ev) => {
      const row = ev.target.closest('[data-idx]');
      if (!row || !ev.altKey) return;
      const idx = Number(row.dataset.idx);
      const label = this.items[idx];
      if (ev.key === 'ArrowUp' && idx > 0) {
        ev.preventDefault();
        this.moveItem(idx, idx - 1);
        onUpdate(idx - 1);
        announce(`${label} moved to position ${idx} of ${this.items.length}.`);
      } else if (ev.key === 'ArrowDown' && idx < this.items.length - 1) {
        ev.preventDefault();
        this.moveItem(idx, idx + 1);
        onUpdate(idx + 1);
        announce(`${label} moved to position ${idx + 2} of ${this.items.length}.`);
      }
    });

    container.addEventListener('dragstart', (ev) => {
      const row = ev.target.closest('[data-idx]');
      if (!row) return;
      this.dragSourceIdx = Number(row.dataset.idx);
      row.classList.add('is-dragging');
      if (ev.dataTransfer) {
        ev.dataTransfer.effectAllowed = 'move';
        ev.dataTransfer.setData('text/plain', String(this.dragSourceIdx));
      }
    });

    container.addEventListener('dragover', (ev) => {
      const row = ev.target.closest('[data-idx]');
      if (!row || this.dragSourceIdx === null) return;
      ev.preventDefault();
      if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'move';
      const targetIdx = Number(row.dataset.idx);
      container.querySelectorAll('.drop-above, .drop-below').forEach((el) => {
        el.classList.remove('drop-above', 'drop-below');
      });
      if (targetIdx !== this.dragSourceIdx) {
        const rect = row.getBoundingClientRect();
        const isAbove = ev.clientY < rect.top + rect.height / 2;
        row.classList.add(isAbove ? 'drop-above' : 'drop-below');
      }
    });

    container.addEventListener('dragleave', (ev) => {
      const row = ev.target.closest('[data-idx]');
      if (row) row.classList.remove('drop-above', 'drop-below');
    });

    container.addEventListener('drop', (ev) => {
      ev.preventDefault();
      const row = ev.target.closest('[data-idx]');
      const fromIdx = this.dragSourceIdx;
      this.dragSourceIdx = null;
      if (!row || fromIdx === null) {
        clearIndicators();
        return;
      }
      const targetIdx = Number(row.dataset.idx);
      const isAbove = row.classList.contains('drop-above');
      clearIndicators();
      if (fromIdx === targetIdx) return;
      const movedLabel = this.items[fromIdx];
      let destIdx = isAbove ? targetIdx : targetIdx + 1;
      if (fromIdx < destIdx) destIdx -= 1;
      destIdx = Math.max(0, Math.min(this.items.length - 1, destIdx));
      this.moveItem(fromIdx, destIdx);
      onUpdate(destIdx);
      announce(`${movedLabel} moved to position ${destIdx + 1} of ${this.items.length}.`);
    });

    container.addEventListener('dragend', () => {
      this.dragSourceIdx = null;
      clearIndicators();
    });
  }
}

if (typeof document !== 'undefined') {
  const sorter = new SupplyChainLogisticsSortableList();
  const listEl = document.getElementById('sort-list');
  const outEl = document.getElementById('order-out');
  const announcer = document.getElementById('aria-announcer');
  const resetBtn = document.getElementById('reset-order');

  const announce = (message) => {
    if (announcer) announcer.textContent = message;
  };

  const render = (focusIdx = null) => {
    const order = sorter.getOrder();
    const nodes = order.map((label, idx) => {
      const li = document.createElement('li');
      li.className = 'drag-item';
      li.tabIndex = 0;
      li.draggable = true;
      li.dataset.idx = String(idx);
      li.setAttribute('aria-label', `Position ${idx + 1}: ${label}. Press Alt plus Arrow Up or Arrow Down to move.`);

      const main = document.createElement('div');
      main.className = 'item-main';

      const grip = document.createElement('span');
      grip.className = 'grip-handle';
      grip.setAttribute('aria-hidden', 'true');
      grip.textContent = '⋮⋮';

      const num = document.createElement('span');
      num.className = 'item-index';
      num.textContent = `#${idx + 1}`;

      const text = document.createElement('span');
      text.className = 'item-label';
      text.textContent = label;

      main.append(grip, num, text);

      const actions = document.createElement('div');
      actions.className = 'item-actions';

      const upBtn = document.createElement('button');
      upBtn.type = 'button';
      upBtn.className = 'secondary';
      upBtn.dataset.up = String(idx);
      upBtn.textContent = '↑';
      upBtn.disabled = idx === 0;
      upBtn.setAttribute('aria-label', `Move ${label} up`);

      const dnBtn = document.createElement('button');
      dnBtn.type = 'button';
      dnBtn.className = 'secondary';
      dnBtn.dataset.dn = String(idx);
      dnBtn.textContent = '↓';
      dnBtn.disabled = idx === order.length - 1;
      dnBtn.setAttribute('aria-label', `Move ${label} down`);

      actions.append(upBtn, dnBtn);
      li.append(main, actions);
      return li;
    });

    listEl.replaceChildren(...nodes);
    outEl.textContent = JSON.stringify(order);

    if (focusIdx !== null && listEl.children[focusIdx]) {
      listEl.children[focusIdx].focus();
    }
  };

  listEl.addEventListener('click', (ev) => {
    const up = ev.target.closest('[data-up]');
    const dn = ev.target.closest('[data-dn]');
    if (up) {
      const i = Number(up.dataset.up);
      if (i > 0) {
        const label = sorter.items[i];
        sorter.moveItem(i, i - 1);
        render(i - 1);
        announce(`${label} moved to position ${i} of ${sorter.items.length}.`);
      }
    } else if (dn) {
      const i = Number(dn.dataset.dn);
      if (i < sorter.items.length - 1) {
        const label = sorter.items[i];
        sorter.moveItem(i, i + 1);
        render(i + 1);
        announce(`${label} moved to position ${i + 2} of ${sorter.items.length}.`);
      }
    }
  });

  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      sorter.resetOrder();
      render();
      announce('Dispatch order reset to default.');
    });
  }

  sorter.bindDragAndKeyboard(listEl, render, announce);
  render();
}

const ITEMS = [
  { id: 'triage', label: 'Alert triage', detail: 'Review incoming security alerts' },
  { id: 'logs', label: 'Log review', detail: 'Inspect recent event logs' },
  { id: 'isolate', label: 'Host isolation', detail: 'Review containment requests' },
  { id: 'report', label: 'Incident report', detail: 'Prepare the incident summary' },
  { id: 'followup', label: 'Follow-up review', detail: 'Track remediation progress' },
];
const STORAGE_KEY = 'cybersecurity-sentinel.sort-order.v1';

export class CybersecuritySentinelSortableList {
  #items;

  constructor(items = ITEMS) {
    this.#items = items.map(item => ({ ...item }));
  }

  moveItem(fromIdx, toIdx) {
    if (!Number.isInteger(fromIdx) || !Number.isInteger(toIdx) ||
        fromIdx < 0 || toIdx < 0 || fromIdx >= this.#items.length || toIdx >= this.#items.length ||
        fromIdx === toIdx) return false;
    const [item] = this.#items.splice(fromIdx, 1);
    this.#items.splice(toIdx, 0, item);
    return true;
  }

  getOrder() { return this.#items.map(item => ({ ...item })); }

  bindDragAndKeyboard(container, onMove) {
    let dragged = null;
    let target = null;
    let after = false;
    let pointer = null;
    const rowFor = element => element.closest('[data-index]');
    const clear = () => {
      for (const row of container.children) row.classList.remove('dragging', 'drop-before', 'drop-after');
      dragged = target = null;
    };
    const markTarget = (row, clientY) => {
      for (const item of container.children) item.classList.remove('drop-before', 'drop-after');
      target = Number(row.dataset.index);
      const bounds = row.getBoundingClientRect();
      after = clientY >= bounds.top + bounds.height / 2;
      if (target !== dragged) row.classList.add(after ? 'drop-after' : 'drop-before');
    };
    const finishMove = () => {
      const from = dragged;
      const insertion = target === null ? null : target + (after ? 1 : 0);
      const destination = insertion > from ? insertion - 1 : insertion;
      const moved = from !== null && insertion !== null && this.moveItem(from, destination);
      clear();
      if (moved) onMove(destination, 'handle');
    };
    // Pointer capture makes the grip usable with mouse, pen and touch.
    container.addEventListener('pointerdown', event => {
      const handle = event.target.closest('.handle');
      if (!handle || event.button !== 0) return;
      event.preventDefault();
      handle.focus();
      handle.setPointerCapture(event.pointerId);
      pointer = { id: event.pointerId, y: event.clientY, handle, row: rowFor(handle) };
    });
    container.addEventListener('pointermove', event => {
      if (!pointer || pointer.id !== event.pointerId) return;
      if (dragged === null && Math.abs(event.clientY - pointer.y) < 5) return;
      if (dragged === null) {
        dragged = Number(pointer.row.dataset.index);
        pointer.row.classList.add('dragging');
      }
      const hit = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-index]');
      if (hit && container.contains(hit)) markTarget(hit, event.clientY);
      else {
        target = null;
        for (const row of container.children) row.classList.remove('drop-before', 'drop-after');
      }
    });
    container.addEventListener('pointerup', event => {
      if (!pointer || pointer.id !== event.pointerId) return;
      pointer = null;
      finishMove();
    });
    container.addEventListener('pointercancel', () => { pointer = null; clear(); });
    container.addEventListener('dragstart', event => {
      const row = rowFor(event.target);
      if (!row) return;
      dragged = Number(row.dataset.index);
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', String(dragged));
      row.classList.add('dragging');
    });
    container.addEventListener('dragover', event => {
      const row = rowFor(event.target);
      if (dragged === null || !row) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      markTarget(row, event.clientY);
    });
    container.addEventListener('dragleave', event => {
      if (container.contains(event.relatedTarget)) return;
      for (const row of container.children) row.classList.remove('drop-before', 'drop-after');
      target = null;
    });
    container.addEventListener('drop', event => {
      if (dragged === null) return;
      event.preventDefault();
      finishMove();
    });
    container.addEventListener('dragend', clear);
    container.addEventListener('keydown', event => {
      const row = rowFor(event.target);
      if (!row || !event.altKey || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
      event.preventDefault();
      const from = Number(row.dataset.index);
      const to = from + (event.key === 'ArrowUp' ? -1 : 1);
      if (this.moveItem(from, to)) onMove(to, event.target.dataset.action || 'handle');
    });
    container.addEventListener('click', event => {
      const button = event.target.closest('button[data-action]');
      const row = rowFor(event.target);
      if (!button || !row || !['up', 'down'].includes(button.dataset.action)) return;
      const from = Number(row.dataset.index);
      const to = from + (button.dataset.action === 'up' ? -1 : 1);
      if (this.moveItem(from, to)) onMove(to, button.dataset.action);
    });
  }
}

function mountSorter() {
  const sorter = new CybersecuritySentinelSortableList();
  const list = document.getElementById('sort-list');
  const output = document.getElementById('order-out');
  const announcement = document.getElementById('announcement');
  const original = sorter.getOrder();

  // Accept only a complete permutation of the current item IDs.
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (Array.isArray(saved) && saved.length === original.length &&
        new Set(saved).size === original.length && saved.every(id => original.some(item => item.id === id))) {
      saved.forEach((id, index) => {
        const from = sorter.getOrder().findIndex(item => item.id === id);
        sorter.moveItem(from, index);
      });
    }
  } catch {
    announcement.textContent = 'Saved order is unavailable.';
  }

  function render() {
    const order = sorter.getOrder();
    const fragment = document.createDocumentFragment();
    order.forEach((item, index) => {
      const row = document.createElement('li');
      row.className = 'sort-row';
      row.dataset.index = index;
      row.draggable = true;
      const handle = document.createElement('span');
      handle.tabIndex = 0;
      handle.setAttribute('role', 'button');
      handle.className = 'handle';
      handle.dataset.action = 'handle';
      handle.textContent = '⠿';
      handle.setAttribute('aria-label', 'Move ' + item.label);
      handle.title = 'Drag or use Alt + arrow keys';
      const description = document.createElement('div');
      description.className = 'description';
      const title = document.createElement('strong');
      title.textContent = item.label;
      const detail = document.createElement('span');
      detail.textContent = item.detail;
      description.append(title, detail);
      const controls = document.createElement('div');
      controls.className = 'move-controls';
      for (const [action, symbol, disabled] of [['up', '↑', index === 0], ['down', '↓', index === order.length - 1]]) {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.action = action;
        button.textContent = symbol;
        button.disabled = disabled;
        button.setAttribute('aria-label', 'Move ' + item.label + ' ' + action);
        controls.append(button);
      }
      row.append(handle, description, controls);
      fragment.append(row);
    });
    list.replaceChildren(fragment);
    output.textContent = JSON.stringify(order.map(item => item.id), null, 2);
  }

  function moved(index, action) {
    const order = sorter.getOrder();
    let saved = true;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(order.map(item => item.id)));
    } catch {
      saved = false;
    }
    render();
    const row = list.children[index];
    const preferred = row.querySelector('[data-action="' + action + '"]');
    (preferred && !preferred.disabled ? preferred : row.querySelector('.handle')).focus();
    announcement.textContent = order[index].label + ' moved to position ' + (index + 1) + ' of ' + order.length +
      (saved ? '.' : '. Order could not be saved in this browser.');
  }

  sorter.bindDragAndKeyboard(list, moved);
  render();
}

if (typeof document !== 'undefined' && document.getElementById('sorter')) mountSorter();

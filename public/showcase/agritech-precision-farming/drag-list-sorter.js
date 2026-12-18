export class AgritechPrecisionFarmingSortableList {
  constructor(items = ['Alpha Queue', 'Beta Pipeline', 'Gamma Cache', 'Delta Index']) { this.items = [...items]; }
  moveItem(fromIdx, toIdx) {
    if (fromIdx < 0 || fromIdx >= this.items.length || toIdx < 0 || toIdx >= this.items.length) return this.items;
    const [moved] = this.items.splice(fromIdx, 1); this.items.splice(toIdx, 0, moved); return this.items;
  }
  getOrder() { return [...this.items]; }
  bindDragAndKeyboard(container, onUpdate) {
    if (!container) return;
    container.addEventListener('keydown', (ev) => {
      const row = ev.target.closest('[data-idx]'); if (!row || !ev.altKey) return;
      const idx = Number(row.dataset.idx);
      if (ev.key === 'ArrowUp' && idx > 0) { ev.preventDefault(); this.moveItem(idx, idx - 1); onUpdate(); }
      if (ev.key === 'ArrowDown' && idx < this.items.length - 1) { ev.preventDefault(); this.moveItem(idx, idx + 1); onUpdate(); }
    });
  }
}
if (typeof document !== 'undefined') {
  const sorter = new AgritechPrecisionFarmingSortableList(); const listEl = document.getElementById('sort-list'); const outEl = document.getElementById('order-out');
  const render = () => {
    listEl.innerHTML = sorter.getOrder().map((label, i) => `<div class="drag-item" tabindex="0" draggable="true" data-idx="${i}"><span>${label}</span><span><button type="button" data-up="${i}" class="secondary">↑</button> <button type="button" data-dn="${i}" class="secondary">↓</button></span></div>`).join('');
    outEl.textContent = `Order: ${sorter.getOrder().join(' → ')}`;
  };
  listEl.addEventListener('click', (ev) => {
    const up = ev.target.closest('[data-up]'); const dn = ev.target.closest('[data-dn]');
    if (up) { const i = Number(up.dataset.up); sorter.moveItem(i, Math.max(0, i - 1)); render(); }
    if (dn) { const i = Number(dn.dataset.dn); sorter.moveItem(i, Math.min(sorter.items.length - 1, i + 1)); render(); }
  });
  sorter.bindDragAndKeyboard(listEl, render); render();
}
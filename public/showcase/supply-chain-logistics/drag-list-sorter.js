const DEFAULT_ITEMS = [
    { id: 'leg-01', label: 'Port Loading & Manifest Seal', tag: 'Origin' },
    { id: 'leg-02', label: 'Customs Pre-Clearance Filing', tag: 'Compliance' },
    { id: 'leg-03', label: 'Ocean Container Transit', tag: 'Freight' },
    { id: 'leg-04', label: 'Destination Terminal Unloading', tag: 'Hub' },
    { id: 'leg-05', label: 'Last-Mile Distribution Dispatch', tag: 'Delivery' }
];

export class SupplyChainLogisticsSortableList {
    constructor(initialItems = DEFAULT_ITEMS, container = null, onChange = null) {
        this.items = initialItems.map((item) => ({ ...item }));
        this.container = container;
        this.onChange = typeof onChange === 'function' ? onChange : null;
        this.draggedIndex = null;
        this.bound = false;
    }

    moveItem(fromIdx, toIdx) {
        const length = this.items.length;
        if (
            !Number.isInteger(fromIdx) ||
            !Number.isInteger(toIdx) ||
            fromIdx < 0 ||
            fromIdx >= length ||
            toIdx < 0 ||
            toIdx >= length ||
            fromIdx === toIdx
        ) {
            return this.getOrder();
        }

        const [moved] = this.items.splice(fromIdx, 1);
        this.items.splice(toIdx, 0, moved);

        if (this.onChange) {
            this.onChange(this.getOrder());
        }
        return this.getOrder();
    }

    getOrder() {
        return this.items.map((item) => item.id);
    }

    resetOrder(seedItems = DEFAULT_ITEMS) {
        this.items = seedItems.map((item) => ({ ...item }));
        if (this.onChange) {
            this.onChange(this.getOrder());
        }
        return this.getOrder();
    }

    clearDropIndicators() {
        if (!this.container) return;
        this.container.querySelectorAll('.sortable-item').forEach((el) => {
            el.classList.remove('drop-before', 'drop-after', 'is-dragging');
        });
    }

    bindDragAndKeyboard() {
        if (!this.container || this.bound) {
            return false;
        }

        this.bound = true;

        this.container.addEventListener('dragstart', (event) => {
            const itemEl = event.target.closest('.sortable-item');
            if (!itemEl) return;
            this.draggedIndex = Number(itemEl.dataset.index);
            itemEl.classList.add('is-dragging');
            if (event.dataTransfer) {
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData('text/plain', String(this.draggedIndex));
            }
        });

        this.container.addEventListener('dragover', (event) => {
            const targetEl = event.target.closest('.sortable-item');
            if (!targetEl || this.draggedIndex === null) return;
            event.preventDefault();

            this.container.querySelectorAll('.sortable-item').forEach((el) => {
                el.classList.remove('drop-before', 'drop-after');
            });

            const rect = targetEl.getBoundingClientRect();
            const isBefore = event.clientY < rect.top + rect.height / 2;
            targetEl.classList.add(isBefore ? 'drop-before' : 'drop-after');
        });

        this.container.addEventListener('drop', (event) => {
            const targetEl = event.target.closest('.sortable-item');
            if (!targetEl || this.draggedIndex === null) return;
            event.preventDefault();

            const targetIdx = Number(targetEl.dataset.index);
            const rect = targetEl.getBoundingClientRect();
            const isBefore = event.clientY < rect.top + rect.height / 2;

            let toIdx = isBefore ? targetIdx : targetIdx + 1;
            if (this.draggedIndex < toIdx) {
                toIdx -= 1;
            }
            toIdx = Math.max(0, Math.min(this.items.length - 1, toIdx));

            const fromIdx = this.draggedIndex;
            this.draggedIndex = null;
            this.clearDropIndicators();
            this.moveItem(fromIdx, toIdx);
        });

        this.container.addEventListener('dragend', () => {
            this.draggedIndex = null;
            this.clearDropIndicators();
        });

        this.container.addEventListener('click', (event) => {
            const moveBtn = event.target.closest('[data-move]');
            if (!moveBtn) return;
            const itemEl = moveBtn.closest('.sortable-item');
            if (!itemEl) return;

            const idx = Number(itemEl.dataset.index);
            const dir = moveBtn.dataset.move;
            const nextIdx = dir === 'up' ? idx - 1 : idx + 1;

            if (nextIdx >= 0 && nextIdx < this.items.length) {
                this.moveItem(idx, nextIdx);
                const focused = this.container.querySelector(`.sortable-item[data-index="${nextIdx}"] [data-move="${dir}"]`);
                if (focused && !focused.disabled) {
                    focused.focus();
                } else {
                    const row = this.container.querySelector(`.sortable-item[data-index="${nextIdx}"]`);
                    if (row) row.focus();
                }
            }
        });

        this.container.addEventListener('keydown', (event) => {
            const itemEl = event.target.closest('.sortable-item');
            if (!itemEl) return;
            if (event.target.matches('button')) return;

            const idx = Number(itemEl.dataset.index);
            if (event.key === 'ArrowUp' && idx > 0) {
                event.preventDefault();
                this.moveItem(idx, idx - 1);
                const nextRow = this.container.querySelector(`.sortable-item[data-index="${idx - 1}"]`);
                if (nextRow) nextRow.focus();
            } else if (event.key === 'ArrowDown' && idx < this.items.length - 1) {
                event.preventDefault();
                this.moveItem(idx, idx + 1);
                const nextRow = this.container.querySelector(`.sortable-item[data-index="${idx + 1}"]`);
                if (nextRow) nextRow.focus();
            }
        });

        return true;
    }
}

if (typeof document !== 'undefined') {
    const listEl = document.getElementById('sortable-list');
    const readoutEl = document.getElementById('order-readout');
    const resetBtn = document.getElementById('reset-order-btn');
    const copyBtn = document.getElementById('copy-order-btn');

    let sorter;

    const render = () => {
        listEl.innerHTML = '';

        sorter.items.forEach((item, index) => {
            const li = document.createElement('li');
            li.className = 'sortable-item';
            li.draggable = true;
            li.tabIndex = 0;
            li.dataset.index = String(index);
            li.dataset.id = item.id;
            li.setAttribute('aria-label', `${index + 1}. ${item.label}. Use Arrow Up or Arrow Down to reorder.`);

            const grip = document.createElement('span');
            grip.className = 'grip-handle';
            grip.setAttribute('aria-hidden', 'true');
            grip.textContent = '⋮⋮';

            const step = document.createElement('span');
            step.className = 'step-index';
            step.textContent = String(index + 1).padStart(2, '0');

            const body = document.createElement('div');
            body.className = 'item-body';

            const title = document.createElement('span');
            title.className = 'item-label';
            title.textContent = item.label;

            const meta = document.createElement('span');
            meta.className = 'item-meta';
            meta.textContent = `${item.id} · ${item.tag}`;

            body.append(title, meta);

            const controls = document.createElement('div');
            controls.className = 'move-controls';

            const upBtn = document.createElement('button');
            upBtn.type = 'button';
            upBtn.className = 'move-btn';
            upBtn.dataset.move = 'up';
            upBtn.disabled = index === 0;
            upBtn.setAttribute('aria-label', `Move ${item.label} up`);
            upBtn.textContent = '↑';

            const downBtn = document.createElement('button');
            downBtn.type = 'button';
            downBtn.className = 'move-btn';
            downBtn.dataset.move = 'down';
            downBtn.disabled = index === sorter.items.length - 1;
            downBtn.setAttribute('aria-label', `Move ${item.label} down`);
            downBtn.textContent = '↓';

            controls.append(upBtn, downBtn);
            li.append(grip, step, body, controls);
            listEl.appendChild(li);
        });

        readoutEl.textContent = JSON.stringify(sorter.getOrder(), null, 2);
    };

    sorter = new SupplyChainLogisticsSortableList(DEFAULT_ITEMS, listEl, render);
    sorter.bindDragAndKeyboard();
    render();

    resetBtn.addEventListener('click', () => {
        sorter.resetOrder(DEFAULT_ITEMS);
    });

    copyBtn.addEventListener('click', async () => {
        try {
            await navigator.clipboard.writeText(JSON.stringify(sorter.getOrder()));
            const prev = copyBtn.textContent;
            copyBtn.textContent = 'Copied!';
            setTimeout(() => { copyBtn.textContent = prev; }, 1300);
        } catch {
            copyBtn.textContent = 'Copy Failed';
            setTimeout(() => { copyBtn.textContent = 'Copy JSON'; }, 1300);
        }
    });
}
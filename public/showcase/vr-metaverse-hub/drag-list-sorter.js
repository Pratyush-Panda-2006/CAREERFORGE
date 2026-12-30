export const DEFAULT_STORAGE_KEY = 'vr-metaverse-hub-drag-list-order';

export const DEFAULT_ITEMS = [
  {
    id: 'portal-hub',
    label: 'Central Portal Atrium',
    zone: 'Lobby · 48/64 users',
    latency: '12 ms',
  },
  {
    id: 'spatial-lounge',
    label: 'Orbital Spatial Lounge',
    zone: 'Social XR · 32/50 users',
    latency: '18 ms',
  },
  {
    id: 'holo-theater',
    label: 'Holographic Keynote Theater',
    zone: 'Event Stage · 110/150 users',
    latency: '24 ms',
  },
  {
    id: 'gravity-arena',
    label: 'Zero-G Sandbox Arena',
    zone: 'Interactive · 16/24 users',
    latency: '15 ms',
  },
  {
    id: 'acoustic-garden',
    label: '3D Acoustic Zen Garden',
    zone: 'Audio Lab · 9/20 users',
    latency: '14 ms',
  },
  {
    id: 'avatar-studio',
    label: 'Avatar Identity Forge',
    zone: 'Customization · 22/40 users',
    latency: '11 ms',
  },
];

function normalizeItem(item, index) {
  if (typeof item === 'string') {
    return { id: `item-${index}`, label: item };
  }
  return {
    ...item,
    id: String(item.id ?? `item-${index}`),
    label: String(item.label ?? item.id ?? `Item ${index + 1}`),
  };
}

function getDefaultStorage() {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    return null;
  }
  return null;
}

function formatMeta(item) {
  return [item.zone, item.latency].filter(Boolean).join(' · ');
}

export class VrMetaverseHubSortableList {
  constructor(items = DEFAULT_ITEMS, listEl = null, options = {}) {
    const sourceItems = Array.isArray(items) ? items : DEFAULT_ITEMS;
    this.initialItems = sourceItems.map(normalizeItem);
    this.items = this.initialItems.map((item) => ({ ...item }));
    this.listEl = listEl;
    this.storageKey = options.storageKey ?? DEFAULT_STORAGE_KEY;
    this.storage = options.storage === undefined ? getDefaultStorage() : options.storage;
    this.announceEl = options.announceEl ?? null;
    this.onChange = typeof options.onChange === 'function' ? options.onChange : null;
    this.onAnnounce = typeof options.onAnnounce === 'function' ? options.onAnnounce : null;
    this.dragSrcIdx = null;
    this.dropPosition = null;
    this.dropTargetIdx = null;
    this.hasPersistedOrder = false;
    this.lastMovedId = null;
    this._abortController = null;
  }

  getOrder() {
    return this.items.map((item) => ({ ...item }));
  }

  getOrderIds() {
    return this.items.map((item) => item.id);
  }

  moveItem(fromIdx, toIdx) {
    const length = this.items.length;
    if (
      !Number.isInteger(fromIdx) ||
      !Number.isInteger(toIdx) ||
      fromIdx < 0 ||
      toIdx < 0 ||
      fromIdx >= length ||
      toIdx >= length ||
      fromIdx === toIdx
    ) {
      return this.getOrder();
    }

    const [moved] = this.items.splice(fromIdx, 1);
    this.items.splice(toIdx, 0, moved);
    this.lastMovedId = moved.id;
    this._persist();
    this._announce(`Moved ${moved.label} to position ${toIdx + 1} of ${length}.`);

    const snapshot = this.getOrder();
    if (this.listEl) this.render();
    if (this.onChange) this.onChange(snapshot, { fromIdx, toIdx, item: { ...moved } });
    return snapshot;
  }

  loadOrder() {
    if (!this.storage) {
      this.hasPersistedOrder = false;
      return this.getOrder();
    }

    try {
      const raw = this.storage.getItem(this.storageKey);
      if (!raw) {
        this.hasPersistedOrder = false;
        return this.getOrder();
      }
      const savedIds = JSON.parse(raw);
      if (!Array.isArray(savedIds) || savedIds.length === 0) {
        this.hasPersistedOrder = false;
        return this.getOrder();
      }

      const byId = new Map(this.initialItems.map((item) => [item.id, item]));
      const seen = new Set();
      const restored = [];

      for (const rawId of savedIds) {
        const id = String(rawId);
        if (byId.has(id) && !seen.has(id)) {
          seen.add(id);
          restored.push({ ...byId.get(id) });
        }
      }

      for (const item of this.initialItems) {
        if (!seen.has(item.id)) {
          restored.push({ ...item });
        }
      }

      if (restored.length === this.initialItems.length) {
        this.items = restored;
        this.hasPersistedOrder = true;
      }
    } catch {
      this.hasPersistedOrder = false;
    }

    if (this.listEl) this.render();
    return this.getOrder();
  }

  resetOrder() {
    this.items = this.initialItems.map((item) => ({ ...item }));
    this.lastMovedId = null;
    this.hasPersistedOrder = false;

    try {
      this.storage?.removeItem(this.storageKey);
    } catch {
      // Ignore storage access errors in restricted browsing contexts.
    }

    this._announce('World queue order reset to default.');
    const snapshot = this.getOrder();
    if (this.listEl) this.render();
    if (this.onChange) this.onChange(snapshot, { reset: true });
    return snapshot;
  }

  _persist() {
    if (!this.storage) return;
    try {
      this.storage.setItem(this.storageKey, JSON.stringify(this.getOrderIds()));
      this.hasPersistedOrder = true;
    } catch {
      // Ignore storage quota or security errors.
    }
  }

  _announce(message) {
    if (this.announceEl) {
      this.announceEl.textContent = message;
    }
    if (this.onAnnounce) {
      this.onAnnounce(message);
    }
  }

  _clearDropIndicators() {
    if (!this.listEl) return;
    this.listEl.querySelectorAll('.drop-before, .drop-after').forEach((el) => {
      el.classList.remove('drop-before', 'drop-after');
    });
    this.dropPosition = null;
    this.dropTargetIdx = null;
  }

  _clearDragState() {
    if (!this.listEl) return;
    this.listEl.querySelectorAll('.is-dragging, .drop-before, .drop-after').forEach((el) => {
      el.classList.remove('is-dragging', 'drop-before', 'drop-after');
    });
    this.dragSrcIdx = null;
    this.dropPosition = null;
    this.dropTargetIdx = null;
  }

  _focusItem(index, preferredMove = null) {
    if (!this.listEl) return;
    const targetItem = this.listEl.querySelector(`.sortable-item[data-index="${index}"]`);
    if (!targetItem) return;

    if (preferredMove) {
      const preferredBtn = targetItem.querySelector(`button[data-move="${preferredMove}"]`);
      if (preferredBtn && !preferredBtn.disabled) {
        preferredBtn.focus();
        return;
      }
      const fallbackMove = preferredMove === 'up' ? 'down' : 'up';
      const fallbackBtn = targetItem.querySelector(`button[data-move="${fallbackMove}"]`);
      if (fallbackBtn && !fallbackBtn.disabled) {
        fallbackBtn.focus();
        return;
      }
    }

    targetItem.focus();
  }

  _computeDropTargetIndex(fromIdx, targetIdx, placeAfter) {
    const insertAt = placeAfter ? targetIdx + 1 : targetIdx;
    return fromIdx < insertAt ? insertAt - 1 : insertAt;
  }

  render() {
    if (!this.listEl || typeof document === 'undefined') return;
    const total = this.items.length;
    const fragment = document.createDocumentFragment();

    this.items.forEach((item, idx) => {
      const li = document.createElement('li');
      li.className = 'sortable-item';
      if (item.id === this.lastMovedId) {
        li.classList.add('just-moved');
      }
      li.draggable = true;
      li.tabIndex = 0;
      li.dataset.id = item.id;
      li.dataset.index = String(idx);

      const metaText = formatMeta(item);
      if (item.zone) li.dataset.zone = item.zone;
      if (item.latency) li.dataset.latency = item.latency;

      li.setAttribute('aria-roledescription', 'sortable item');
      li.setAttribute(
        'aria-label',
        metaText
          ? `${item.label}, ${metaText}, position ${idx + 1} of ${total}`
          : `${item.label}, position ${idx + 1} of ${total}`
      );

      const grip = document.createElement('span');
      grip.className = 'grip-handle';
      grip.setAttribute('aria-hidden', 'true');
      grip.title = 'Drag to reorder';
      grip.textContent = '⋮⋮';

      const posBadge = document.createElement('span');
      posBadge.className = 'position-badge';
      posBadge.setAttribute('aria-hidden', 'true');
      posBadge.textContent = String(idx + 1);

      const content = document.createElement('div');
      content.className = 'item-content';

      const labelEl = document.createElement('span');
      labelEl.className = 'item-label';
      labelEl.textContent = item.label;
      content.append(labelEl);

      if (metaText) {
        const metaEl = document.createElement('span');
        metaEl.className = 'item-meta';
        metaEl.textContent = metaText;
        content.append(metaEl);
      }

      const actions = document.createElement('div');
      actions.className = 'move-actions';

      const upBtn = document.createElement('button');
      upBtn.type = 'button';
      upBtn.className = 'move-btn';
      upBtn.dataset.move = 'up';
      upBtn.dataset.index = String(idx);
      upBtn.disabled = idx === 0;
      upBtn.setAttribute('aria-label', `Move ${item.label} up`);
      upBtn.textContent = '↑';

      const downBtn = document.createElement('button');
      downBtn.type = 'button';
      downBtn.className = 'move-btn';
      downBtn.dataset.move = 'down';
      downBtn.dataset.index = String(idx);
      downBtn.disabled = idx === total - 1;
      downBtn.setAttribute('aria-label', `Move ${item.label} down`);
      downBtn.textContent = '↓';

      actions.append(upBtn, downBtn);
      li.append(grip, posBadge, content, actions);
      fragment.append(li);
    });

    this.listEl.replaceChildren(fragment);
  }

  destroy() {
    if (this._abortController) {
      this._abortController.abort();
      this._abortController = null;
    }
  }

  bindDragAndKeyboard(containerEl = this.listEl, onUpdate = this.onChange) {
    if (containerEl) this.listEl = containerEl;
    if (typeof onUpdate === 'function') this.onChange = onUpdate;
    if (!this.listEl) return;

    this.destroy();
    this._abortController = new AbortController();
    const { signal } = this._abortController;

    this.render();

    this.listEl.addEventListener(
      'dragstart',
      (e) => {
        if (e.target.closest?.('button')) {
          e.preventDefault();
          return;
        }
        const li = e.target.closest?.('.sortable-item');
        if (!li) return;

        this.dragSrcIdx = Number(li.dataset.index);
        this.lastMovedId = null;
        li.classList.add('is-dragging');
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', String(this.dragSrcIdx));
        }
      },
      { signal }
    );

    this.listEl.addEventListener(
      'dragover',
      (e) => {
        e.preventDefault();
        if (e.dataTransfer) {
          e.dataTransfer.dropEffect = 'move';
        }
        const li = e.target.closest?.('.sortable-item');
        if (!li) return;

        const targetIdx = Number(li.dataset.index);
        const rect = typeof li.getBoundingClientRect === 'function' ? li.getBoundingClientRect() : null;
        const placeAfter = rect ? e.clientY > rect.top + rect.height / 2 : false;

        this._clearDropIndicators();
        if (targetIdx !== this.dragSrcIdx) {
          li.classList.add(placeAfter ? 'drop-after' : 'drop-before');
        }
        this.dropPosition = placeAfter ? 'after' : 'before';
        this.dropTargetIdx = targetIdx;
      },
      { signal }
    );

    this.listEl.addEventListener(
      'dragleave',
      (e) => {
        const li = e.target.closest?.('.sortable-item');
        if (!li) return;
        if (e.relatedTarget && typeof li.contains === 'function' && li.contains(e.relatedTarget)) {
          return;
        }
        li.classList.remove('drop-before', 'drop-after');
      },
      { signal }
    );

    this.listEl.addEventListener(
      'drop',
      (e) => {
        e.preventDefault();
        const li = e.target.closest?.('.sortable-item');
        if (!li) {
          this._clearDragState();
          return;
        }

        let fromIdx = this.dragSrcIdx;
        if (fromIdx === null && e.dataTransfer) {
          const parsed = Number.parseInt(e.dataTransfer.getData('text/plain'), 10);
          if (Number.isInteger(parsed)) fromIdx = parsed;
        }

        const targetIdx = Number(li.dataset.index);
        const rect = typeof li.getBoundingClientRect === 'function' ? li.getBoundingClientRect() : null;
        const placeAfter =
          this.dropTargetIdx === targetIdx && this.dropPosition !== null
            ? this.dropPosition === 'after'
            : rect
              ? e.clientY > rect.top + rect.height / 2
              : false;

        this._clearDragState();

        if (fromIdx === null || !Number.isInteger(fromIdx) || !Number.isInteger(targetIdx)) return;

        const toIdx = this._computeDropTargetIndex(fromIdx, targetIdx, placeAfter);
        if (toIdx !== fromIdx) {
          this.moveItem(fromIdx, toIdx);
          this._focusItem(toIdx);
        }
      },
      { signal }
    );

    this.listEl.addEventListener(
      'dragend',
      () => {
        this._clearDragState();
      },
      { signal }
    );

    this.listEl.addEventListener(
      'click',
      (e) => {
        const btn = e.target.closest?.('button[data-move]');
        if (!btn || btn.disabled) return;
        const idx = Number(btn.dataset.index);
        const direction = btn.dataset.move;
        const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
        if (targetIdx < 0 || targetIdx >= this.items.length) return;

        this.moveItem(idx, targetIdx);
        this._focusItem(targetIdx, direction);
      },
      { signal }
    );

    this.listEl.addEventListener(
      'keydown',
      (e) => {
        const li = e.target.closest?.('.sortable-item');
        if (!li) return;
        const idx = Number(li.dataset.index);
        const total = this.items.length;

        if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
          e.preventDefault();
          const delta = e.key === 'ArrowUp' ? -1 : 1;
          const targetIdx = idx + delta;
          if (targetIdx < 0 || targetIdx >= total) {
            const boundary = delta < 0 ? 'first' : 'last';
            const label = this.items[idx]?.label ?? 'Item';
            this._announce(`${label} is already at the ${boundary} position.`);
            return;
          }
          this.moveItem(idx, targetIdx);
          this._focusItem(targetIdx);
          return;
        }

        if (!e.altKey && !e.ctrlKey && !e.metaKey && e.target === li) {
          if (e.key === 'ArrowUp' && idx > 0) {
            e.preventDefault();
            this._focusItem(idx - 1);
          } else if (e.key === 'ArrowDown' && idx < total - 1) {
            e.preventDefault();
            this._focusItem(idx + 1);
          }
        }
      },
      { signal }
    );
  }
}

function hydrateItemsFromDom(listEl) {
  const nodes = Array.from(listEl.querySelectorAll('.sortable-item'));
  if (nodes.length === 0) return DEFAULT_ITEMS;

  return nodes.map((node, idx) => {
    const labelText = node.querySelector('.item-label')?.textContent?.trim();
    return {
      id: node.dataset.id || `item-${idx}`,
      label: labelText || `Item ${idx + 1}`,
      zone: node.dataset.zone || '',
      latency: node.dataset.latency || '',
    };
  });
}

if (typeof document !== 'undefined') {
  const listEl = document.getElementById('sortableList');
  if (listEl) {
    const orderReadout = document.getElementById('orderReadout');
    const announceEl = document.getElementById('ariaStatus');
    const lastAnnouncementEl = document.getElementById('lastAnnouncement');
    const storageBadge = document.getElementById('storageBadge');
    const itemCountEl = document.getElementById('itemCount');
    const resetBtn = document.getElementById('resetOrderBtn');
    const copyBtn = document.getElementById('copyOrderBtn');

    const syncUi = (order, sortable) => {
      if (orderReadout) {
        const payload = order.map((item, idx) => ({
          position: idx + 1,
          id: item.id,
          label: item.label,
        }));
        orderReadout.textContent = JSON.stringify(payload, null, 2);
      }
      if (itemCountEl) {
        itemCountEl.textContent = `${order.length} ${order.length === 1 ? 'room' : 'rooms'}`;
      }
      if (storageBadge) {
        const isSaved = sortable.hasPersistedOrder;
        storageBadge.dataset.state = isSaved ? 'saved' : 'default';
        storageBadge.textContent = isSaved ? 'Saved locally' : 'Default order';
      }
    };

    const initialItems = hydrateItemsFromDom(listEl);
    const sortable = new VrMetaverseHubSortableList(initialItems, listEl, {
      announceEl,
      onChange: (order) => syncUi(order, sortable),
      onAnnounce: (msg) => {
        if (lastAnnouncementEl) lastAnnouncementEl.textContent = msg;
      },
    });

    sortable.loadOrder();
    sortable.bindDragAndKeyboard();
    syncUi(sortable.getOrder(), sortable);

    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        sortable.resetOrder();
      });
    }

    if (copyBtn) {
      copyBtn.addEventListener('click', async () => {
        const serialized = orderReadout?.textContent || JSON.stringify(sortable.getOrderIds(), null, 2);
        try {
          if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(serialized);
            sortable._announce('Serialized world queue JSON copied to clipboard.');
          } else {
            sortable._announce('Clipboard API unavailable. Select the JSON readout to copy.');
          }
        } catch {
          sortable._announce('Could not copy automatically. Select the JSON readout to copy.');
        }
      });
    }
  }
}

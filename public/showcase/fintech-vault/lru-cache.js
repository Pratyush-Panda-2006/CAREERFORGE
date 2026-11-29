function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&')
    .replaceAll('<', '<')
    .replaceAll('>', '>')
    .replaceAll('"', '"')
    .replaceAll("'", ''');
}

export class FintechVaultLruCache {
  constructor(capacity = 4) {
    this.capacity = Math.max(1, Number(capacity) || 4);
    this.map = new Map();
    this.evicted = [];
  }

  get size() {
    return this.map.size;
  }

  get(key) {
    const k = String(key);
    if (!this.map.has(k)) return null;
    const val = this.map.get(k);
    this.map.delete(k);
    this.map.set(k, val);
    return val;
  }

  put(key, value) {
    const k = String(key);
    if (this.map.has(k)) {
      this.map.delete(k);
    }
    this.map.set(k, value);

    const newlyEvicted = [];
    while (this.map.size > this.capacity) {
      const lruKey = this.map.keys().next().value;
      const lruVal = this.map.get(lruKey);
      this.map.delete(lruKey);
      const record = {
        key: lruKey,
        value: lruVal,
        evictedAt: new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
      };
      this.evicted.unshift(record);
      newlyEvicted.push(record);
    }
    return newlyEvicted;
  }

  setCapacity(newCapacity) {
    this.capacity = Math.max(1, Number(newCapacity) || 1);
    while (this.map.size > this.capacity) {
      const lruKey = this.map.keys().next().value;
      const lruVal = this.map.get(lruKey);
      this.map.delete(lruKey);
      this.evicted.unshift({
        key: lruKey,
        value: lruVal,
        evictedAt: new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
      });
    }
  }

  clear() {
    this.map.clear();
    this.evicted = [];
  }

  getOrderedNodes() {
    return Array.from(this.map.entries())
      .reverse()
      .map(([key, value]) => ({ key, value }));
  }

  getEvictedEntries() {
    return [...this.evicted];
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', () => {
    const putForm = document.getElementById('lru-put-form');
    const keyInput = document.getElementById('cache-key');
    const valInput = document.getElementById('cache-value');
    const getForm = document.getElementById('lru-get-form');
    const lookupInput = document.getElementById('lookup-key');
    const lookupResult = document.getElementById('lookup-result');
    const clearBtn = document.getElementById('clear-cache-btn');
    const capSlider = document.getElementById('capacity-slider');
    const capDisplay = document.getElementById('capacity-display');
    const occText = document.getElementById('occupancy-text');
    const occFill = document.getElementById('occupancy-fill');
    const chainEl = document.getElementById('node-chain');
    const evictionLogEl = document.getElementById('eviction-log');

    if (!putForm || !chainEl) return;

    const cache = new FintechVaultLruCache(Number(capSlider?.value || 4));
    cache.put('TXN-801', '$12,400 Wire Settlement');
    cache.put('TXN-802', '$4,950 FX Swap');
    cache.put('TXN-803', '$31,000 Treasury Sweep');

    function render() {
      const pct = Math.min(100, Math.round((cache.size / cache.capacity) * 100));
      if (capDisplay) capDisplay.textContent = String(cache.capacity);
      if (occText) occText.textContent = `${cache.size} / ${cache.capacity} Slots (${pct}%)`;
      if (occFill) occFill.style.width = `${pct}%`;

      const nodes = cache.getOrderedNodes();
      if (nodes.length === 0) {
        chainEl.innerHTML = '<p class="empty-chain">Vault session cache is empty.</p>';
      } else {
        chainEl.innerHTML = nodes
          .map((node, idx) => {
            const isHead = idx === 0;
            const isTail = idx === nodes.length - 1;
            return `
              <article class="cache-node ${isHead ? 'is-head' : ''} ${isTail ? 'is-tail' : ''}">
                <div class="node-pointers">
                  ${isHead ? '<span class="pointer-badge pointer-badge--head">HEAD (MRU)</span>' : ''}
                  ${isTail ? '<span class="pointer-badge pointer-badge--tail">TAIL (LRU)</span>' : ''}
                </div>
                <strong class="node-key">${escapeHtml(node.key)}</strong>
                <span class="node-val">${escapeHtml(node.value)}</span>
              </article>`;
          })
          .join('');
      }

      const evicted = cache.getEvictedEntries();
      if (evictionLogEl) {
        if (evicted.length === 0) {
          evictionLogEl.innerHTML = '<li class="empty-eviction">No vault entries evicted yet.</li>';
        } else {
          evictionLogEl.innerHTML = evicted
            .slice(0, 8)
            .map(
              (item) => `
              <li class="eviction-item">
                <span><strong>${escapeHtml(item.key)}</strong> (${escapeHtml(item.value)})</span>
                <time>${escapeHtml(item.evictedAt)}</time>
              </li>`
            )
            .join('');
        }
      }
    }

    putForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const k = keyInput?.value.trim();
      const v = valInput?.value.trim();
      if (!k || !v) return;
      cache.put(k, v);
      if (keyInput) keyInput.value = '';
      if (valInput) valInput.value = '';
      render();
    });

    getForm?.addEventListener('submit', (e) => {
      e.preventDefault();
      const k = lookupInput?.value.trim();
      if (!k) return;
      const hit = cache.get(k);
      if (lookupResult) {
        lookupResult.textContent = hit !== null ? `HIT: "${hit}" promoted to HEAD` : `MISS: "${k}" not cached`;
      }
      render();
    });

    capSlider?.addEventListener('input', () => {
      cache.setCapacity(Number(capSlider.value));
      render();
    });

    clearBtn?.addEventListener('click', () => {
      cache.clear();
      if (lookupResult) lookupResult.textContent = 'Cache cleared.';
      render();
    });

    render();
  });
}
class SkipNode {
  constructor(key, value, level) {
    this.key = key;
    this.value = value;
    this.forward = new Array(level + 1).fill(null);
  }
}

export class AgritechPrecisionFarmingSkipList {
  constructor({ maxLevel = 8, probability = 0.5, randomFn = Math.random } = {}) {
    this.maxLevel = maxLevel;
    this.probability = probability;
    this.randomFn = randomFn;
    this.level = 0;
    this.size = 0;
    this.head = new SkipNode(-Infinity, null, maxLevel);
  }

  #randomLevel() {
    let lvl = 0;
    while (this.randomFn() < this.probability && lvl < this.maxLevel) {
      lvl += 1;
    }
    return lvl;
  }

  /** Inserts or updates a numeric/comparable key-value entry in the skip list. */
  insert(key, value) {
    const update = new Array(this.maxLevel + 1).fill(null);
    let current = this.head;

    for (let i = this.level; i >= 0; i -= 1) {
      while (current.forward[i] !== null && current.forward[i].key < key) {
        current = current.forward[i];
      }
      update[i] = current;
    }

    const candidate = current.forward[0];
    if (candidate !== null && candidate.key === key) {
      candidate.value = value;
      return { inserted: false, updated: true, level: candidate.forward.length - 1 };
    }

    const newLevel = this.#randomLevel();
    if (newLevel > this.level) {
      for (let i = this.level + 1; i <= newLevel; i += 1) {
        update[i] = this.head;
      }
      this.level = newLevel;
    }

    const node = new SkipNode(key, value, newLevel);
    for (let i = 0; i <= newLevel; i += 1) {
      node.forward[i] = update[i].forward[i];
      update[i].forward[i] = node;
    }
    this.size += 1;
    return { inserted: true, updated: false, level: newLevel };
  }

  /** Searches for key across express lanes, returning value, hop count, and path. */
  search(key) {
    let current = this.head;
    let hops = 0;
    const pathTrace = [];

    for (let i = this.level; i >= 0; i -= 1) {
      while (current.forward[i] !== null && current.forward[i].key < key) {
        current = current.forward[i];
        hops += 1;
        pathTrace.push({ level: i, key: current.key });
      }
    }

    const target = current.forward[0];
    hops += 1;
    if (target !== null && target.key === key) {
      pathTrace.push({ level: 0, key: target.key });
      return { found: true, value: target.value, hops, path: pathTrace };
    }
    return { found: false, value: null, hops, path: pathTrace };
  }

  /** Removes a key from all forward pointer levels if present. */
  delete(key) {
    const update = new Array(this.maxLevel + 1).fill(null);
    let current = this.head;

    for (let i = this.level; i >= 0; i -= 1) {
      while (current.forward[i] !== null && current.forward[i].key < key) {
        current = current.forward[i];
      }
      update[i] = current;
    }

    const target = current.forward[0];
    if (target === null || target.key !== key) return false;

    for (let i = 0; i <= this.level; i += 1) {
      if (update[i].forward[i] !== target) break;
      update[i].forward[i] = target.forward[i];
    }

    while (this.level > 0 && this.head.forward[this.level] === null) {
      this.level -= 1;
    }
    this.size -= 1;
    return true;
  }

  /** Returns all entries with keys in [minKey, maxKey] in ascending sorted order. */
  rangeQuery(minKey, maxKey) {
    if (minKey > maxKey) return [];
    let current = this.head;
    for (let i = this.level; i >= 0; i -= 1) {
      while (current.forward[i] !== null && current.forward[i].key < minKey) {
        current = current.forward[i];
      }
    }
    const results = [];
    current = current.forward[0];
    while (current !== null && current.key <= maxKey) {
      results.push({ key: current.key, value: current.value });
      current = current.forward[0];
    }
    return results;
  }

  /** Returns tower heights per node for UI level-grid rendering. */
  getTowerSnapshot() {
    const nodes = [];
    let current = this.head.forward[0];
    while (current !== null) {
      nodes.push({
        key: current.key,
        value: current.value,
        height: current.forward.length,
      });
      current = current.forward[0];
    }
    return { maxLevel: this.level, size: this.size, nodes };
  }
}

if (typeof document !== 'undefined') {
  const list = new AgritechPrecisionFarmingSkipList();
  [
    [10, 'Sector A'],
    [25, 'Sector B'],
    [42, 'Sector C'],
    [58, 'Sector D'],
    [73, 'Sector E'],
    [91, 'Sector F'],
  ].forEach(([k, v]) => list.insert(k, v));

  const $ = (id) => document.getElementById(id);
  let highlighted = new Set();

  const render = (statusText = '') => {
    const snap = list.getTowerSnapshot();
    const grid = $('tower-grid');
    if (grid) {
      grid.replaceChildren(...snap.nodes.map((n) => {
        const col = document.createElement('div');
        col.className = 'tower-col' + (highlighted.has(n.key) ? ' hit' : '');
        for (let lvl = snap.maxLevel; lvl >= 0; lvl -= 1) {
          const cell = document.createElement('span');
          cell.className = lvl < n.height ? 'node-cell active' : 'node-cell empty';
          cell.textContent = lvl < n.height ? String(n.key) : '·';
          col.append(cell);
        }
        const lbl = document.createElement('small');
        lbl.textContent = n.value;
        col.append(lbl);
        return col;
      }));
    }
    if ($('readout')) {
      $('readout').textContent = statusText || `Indexed keys: ${snap.size} · Top level: L${snap.maxLevel}`;
    }
  };

  $('btn-insert')?.addEventListener('click', () => {
    const k = Number($('key-input').value);
    const v = $('val-input').value.trim() || `Item-${k}`;
    if (Number.isNaN(k)) return;
    highlighted = new Set([k]);
    const res = list.insert(k, v);
    render(res.updated ? `Updated key ${k}` : `Inserted key ${k} (tower level L${res.level})`);
  });

  $('btn-search')?.addEventListener('click', () => {
    const k = Number($('key-input').value);
    if (Number.isNaN(k)) return;
    const res = list.search(k);
    highlighted = new Set(res.path.map((p) => p.key));
    render(res.found ? `Found ${k} = ${res.value} in ${res.hops} skip hops (vs ${list.size} linear)` : `Key ${k} missing (${res.hops} hops)`);
  });

  $('btn-delete')?.addEventListener('click', () => {
    const k = Number($('key-input').value);
    if (Number.isNaN(k)) return;
    highlighted = new Set();
    const ok = list.delete(k);
    render(ok ? `Deleted key ${k}` : `Key ${k} not found`);
  });

  $('btn-range')?.addEventListener('click', () => {
    const minK = Number($('min-key').value);
    const maxK = Number($('max-key').value);
    const matches = list.rangeQuery(minK, maxK);
    highlighted = new Set(matches.map((m) => m.key));
    render(`Range [${minK}, ${maxK}]: ${matches.map((m) => `${m.key}:${m.value}`).join(', ') || 'none'}`);
  });

  render();
}

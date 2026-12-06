export class CybersecuritySentinelSkipList {
  constructor(maxLevel = 12, probability = 0.5, rng = Math.random) {
    this.maxLevel = maxLevel;
    this.probability = probability;
    this.rng = rng;
    this.level = 1;
    this.size = 0;
    this.head = { key: -Infinity, value: null, forward: new Array(maxLevel).fill(null) };
  }

  randomLevel() {
    let lvl = 1;
    while (lvl < this.maxLevel && this.rng() < this.probability) {
      lvl += 1;
    }
    return lvl;
  }

  insert(key, value) {
    const update = new Array(this.maxLevel).fill(null);
    let curr = this.head;
    for (let i = this.level - 1; i >= 0; i -= 1) {
      while (curr.forward[i] && curr.forward[i].key < key) {
        curr = curr.forward[i];
      }
      update[i] = curr;
    }
    curr = curr.forward[0];
    if (curr && curr.key === key) {
      curr.value = value;
      return false;
    }
    const lvl = this.randomLevel();
    if (lvl > this.level) {
      for (let i = this.level; i < lvl; i += 1) {
        update[i] = this.head;
      }
      this.level = lvl;
    }
    const node = { key, value, forward: new Array(this.maxLevel).fill(null) };
    for (let i = 0; i < lvl; i += 1) {
      node.forward[i] = update[i].forward[i];
      update[i].forward[i] = node;
    }
    this.size += 1;
    return true;
  }

  search(key) {
    let curr = this.head;
    const path = [];
    let hops = 0;
    for (let i = this.level - 1; i >= 0; i -= 1) {
      while (curr.forward[i] && curr.forward[i].key < key) {
        curr = curr.forward[i];
        hops += 1;
        path.push({ level: i, key: curr.key });
      }
    }
    curr = curr.forward[0];
    hops += 1;
    if (curr && curr.key === key) {
      path.push({ level: 0, key: curr.key });
      return { found: true, key: curr.key, value: curr.value, hops, path };
    }
    return { found: false, key, value: null, hops, path };
  }

  delete(key) {
    const update = new Array(this.maxLevel).fill(null);
    let curr = this.head;
    for (let i = this.level - 1; i >= 0; i -= 1) {
      while (curr.forward[i] && curr.forward[i].key < key) {
        curr = curr.forward[i];
      }
      update[i] = curr;
    }
    curr = curr.forward[0];
    if (!curr || curr.key !== key) {
      return false;
    }
    for (let i = 0; i < this.level; i += 1) {
      if (update[i].forward[i] !== curr) break;
      update[i].forward[i] = curr.forward[i];
    }
    while (this.level > 1 && this.head.forward[this.level - 1] === null) {
      this.level -= 1;
    }
    this.size -= 1;
    return true;
  }

  rangeQuery(minKey, maxKey) {
    const results = [];
    let curr = this.head;
    for (let i = this.level - 1; i >= 0; i -= 1) {
      while (curr.forward[i] && curr.forward[i].key < minKey) {
        curr = curr.forward[i];
      }
    }
    curr = curr.forward[0];
    while (curr && curr.key <= maxKey) {
      results.push({ key: curr.key, value: curr.value });
      curr = curr.forward[0];
    }
    return results;
  }

  toLevels() {
    const levels = [];
    for (let i = this.level - 1; i >= 0; i -= 1) {
      const row = [];
      let curr = this.head.forward[i];
      while (curr) {
        row.push({ key: curr.key, value: curr.value });
        curr = curr.forward[i];
      }
      levels.push({ level: i, nodes: row });
    }
    return levels;
  }
}

if (typeof document !== 'undefined') {
  const index = new CybersecuritySentinelSkipList();
  [10, 20, 30, 42, 55, 70].forEach((k) => index.insert(k, `rec-${k}`));
  const stageEl = document.getElementById('sl-stage');
  const logEl = document.getElementById('sl-log');
  const sizeEl = document.getElementById('sl-size');
  const levelEl = document.getElementById('sl-level');
  const hopsEl = document.getElementById('sl-hops');

  const render = (highlight = new Set()) => {
    sizeEl.textContent = String(index.size);
    levelEl.textContent = String(index.level);
    stageEl.innerHTML = index
      .toLevels()
      .map(
        (lvl) =>
          `<div class="row"><span class="badge">L${lvl.level}</span>${lvl.nodes
            .map((n) => `<span class="pill ${highlight.has(n.key) ? 'hit' : ''}">${n.key}: ${n.value}</span>`)
            .join('')}</div>`
      )
      .join('');
  };

  document.getElementById('sl-insert')?.addEventListener('click', () => {
    const key = Number(document.getElementById('sl-key').value);
    const val = document.getElementById('sl-val').value || `val-${key}`;
    const inserted = index.insert(key, val);
    logEl.textContent = inserted ? `Inserted ${key}` : `Updated ${key}`;
    render(new Set([key]));
  });
  document.getElementById('sl-search')?.addEventListener('click', () => {
    const key = Number(document.getElementById('sl-key').value);
    const res = index.search(key);
    hopsEl.textContent = String(res.hops);
    logEl.textContent = res.found ? `Found ${key} => ${res.value} in ${res.hops} hops` : `Key ${key} not found (${res.hops} hops)`;
    render(new Set(res.path.map((p) => p.key)));
  });
  document.getElementById('sl-delete')?.addEventListener('click', () => {
    const key = Number(document.getElementById('sl-key').value);
    const removed = index.delete(key);
    logEl.textContent = removed ? `Deleted ${key}` : `Key ${key} missing`;
    render();
  });
  document.getElementById('sl-range')?.addEventListener('click', () => {
    const min = Number(document.getElementById('sl-min').value);
    const max = Number(document.getElementById('sl-max').value);
    const items = index.rangeQuery(min, max);
    logEl.textContent = `Range [${min}, ${max}]: ${items.map((i) => i.key).join(', ') || 'empty'}`;
    render(new Set(items.map((i) => i.key)));
  });
  render();
}

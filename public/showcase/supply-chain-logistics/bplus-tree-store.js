class BPlusNode {
  constructor(isLeaf = true) {
    this.isLeaf = isLeaf;
    this.keys = [];
    this.values = [];
    this.children = [];
    this.next = null;
  }
}

export class SupplyChainLogisticsBPlusTree {
  constructor(order = 4) {
    this.order = Math.max(3, Math.floor(order));
    this.root = new BPlusNode(true);
    this.size = 0;
  }

  #findLeaf(key) {
    let curr = this.root;
    while (!curr.isLeaf) {
      let i = 0;
      while (i < curr.keys.length && key >= curr.keys[i]) i += 1;
      curr = curr.children[i];
    }
    return curr;
  }

  /** Inserts or updates key -> value, automatically splitting full leaf/internal nodes. */
  insert(key, value) {
    const res = this.#insertRecursive(this.root, key, value);
    if (res) {
      const newRoot = new BPlusNode(false);
      newRoot.keys = [res.key];
      newRoot.children = [this.root, res.right];
      this.root = newRoot;
    }
  }

  #insertRecursive(node, key, value) {
    if (node.isLeaf) {
      let pos = 0;
      while (pos < node.keys.length && node.keys[pos] < key) pos += 1;
      if (node.keys[pos] === key) {
        node.values[pos] = value;
        return null;
      }
      node.keys.splice(pos, 0, key);
      node.values.splice(pos, 0, value);
      this.size += 1;

      if (node.keys.length >= this.order) {
        const mid = Math.ceil(node.keys.length / 2);
        const right = new BPlusNode(true);
        right.keys = node.keys.splice(mid);
        right.values = node.values.splice(mid);
        right.next = node.next;
        node.next = right;
        return { key: right.keys[0], right };
      }
      return null;
    }

    let idx = 0;
    while (idx < node.keys.length && key >= node.keys[idx]) idx += 1;
    const split = this.#insertRecursive(node.children[idx], key, value);
    if (!split) return null;

    node.keys.splice(idx, 0, split.key);
    node.children.splice(idx + 1, 0, split.right);

    if (node.keys.length >= this.order) {
      const mid = Math.floor(node.keys.length / 2);
      const promoteKey = node.keys[mid];
      const right = new BPlusNode(false);
      right.keys = node.keys.splice(mid + 1);
      node.keys.pop();
      right.children = node.children.splice(mid + 1);
      return { key: promoteKey, right };
    }
    return null;
  }

  /** Finds a single key from the leaf layer in O(log_order n). */
  find(key) {
    const leaf = this.#findLeaf(key);
    const idx = leaf.keys.indexOf(key);
    return idx === -1 ? null : leaf.values[idx];
  }

  /** Performs an inclusive range scan along linked leaf sibling pointers. */
  rangeScan(startKey, endKey) {
    if (startKey > endKey) return [];
    let leaf = this.#findLeaf(startKey);
    const out = [];
    while (leaf !== null) {
      for (let i = 0; i < leaf.keys.length; i += 1) {
        const k = leaf.keys[i];
        if (k > endKey) return out;
        if (k >= startKey) out.push({ key: k, value: leaf.values[i] });
      }
      leaf = leaf.next;
    }
    return out;
  }

  /** Returns BFS levels of the B+ Tree for structural visualization. */
  getTreeLevels() {
    const levels = [];
    let queue = [this.root];
    while (queue.length > 0) {
      levels.push(queue.map((n) => ({ isLeaf: n.isLeaf, keys: [...n.keys] })));
      const next = [];
      for (const n of queue) {
        if (!n.isLeaf) next.push(...n.children);
      }
      queue = next;
    }
    return levels;
  }
}

if (typeof document !== 'undefined') {
  let tree = new SupplyChainLogisticsBPlusTree(4);
  [10, 20, 5, 15, 25, 30, 35, 12, 18].forEach((k) => tree.insert(k, `rec-${k}`));
  const $ = (id) => document.getElementById(id);

  const render = (msg = '') => {
    const levels = tree.getTreeLevels();
    if ($('status')) $('status').textContent = msg || `Order ${tree.order} · Keys: ${tree.size} · Height: ${levels.length}`;
    if ($('levels')) {
      $('levels').replaceChildren(
        ...levels.map((lvl, idx) => {
          const row = document.createElement('div');
          row.className = 'tree-level';
          const tag = document.createElement('span');
          tag.className = 'lvl-tag';
          tag.textContent = `L${idx}`;
          row.append(tag);
          for (const node of lvl) {
            const box = document.createElement('div');
            box.className = 'tree-node ' + (node.isLeaf ? 'leaf' : 'internal');
            box.textContent = `[${node.keys.join(' | ')}]`;
            row.append(box);
          }
          return row;
        })
      );
    }
  };

  $('btn-insert')?.addEventListener('click', () => {
    const k = Number($('key-in').value);
    if (Number.isNaN(k)) return;
    tree.insert(k, `rec-${k}`);
    render(`Inserted key ${k}`);
  });

  $('btn-scan')?.addEventListener('click', () => {
    const a = Number($('range-a').value);
    const b = Number($('range-b').value);
    const hits = tree.rangeScan(a, b);
    render(`Range [${a}, ${b}]: ${hits.map((h) => h.key).join(', ') || 'none'}`);
  });

  $('order-select')?.addEventListener('change', (e) => {
    const all = tree.rangeScan(-Infinity, Infinity);
    tree = new SupplyChainLogisticsBPlusTree(Number(e.target.value));
    all.forEach((item) => tree.insert(item.key, item.value));
    render(`Rebuilt tree with order ${tree.order}`);
  });

  render();
}

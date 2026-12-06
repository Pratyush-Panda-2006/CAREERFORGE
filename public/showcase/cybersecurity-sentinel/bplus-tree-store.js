export class CybersecuritySentinelBPlusTree {
  constructor(order = 4) {
    if (order < 3) throw new Error('B+ Tree order must be at least 3');
    this.order = order;
    this.root = { leaf: true, keys: [], values: [], next: null };
    this.size = 0;
  }

  findLeaf(key) {
    let curr = this.root;
    while (!curr.leaf) {
      let i = 0;
      while (i < curr.keys.length && key >= curr.keys[i]) {
        i += 1;
      }
      curr = curr.children[i];
    }
    return curr;
  }

  find(key) {
    const leaf = this.findLeaf(key);
    const idx = leaf.keys.indexOf(key);
    return idx >= 0 ? leaf.values[idx] : undefined;
  }

  insert(key, value) {
    const res = this.#insertRecursive(this.root, key, value);
    if (res) {
      this.root = {
        leaf: false,
        keys: [res.promotedKey],
        children: [this.root, res.rightNode]
      };
    }
  }

  #insertRecursive(node, key, value) {
    if (node.leaf) {
      const existing = node.keys.indexOf(key);
      if (existing >= 0) {
        node.values[existing] = value;
        return null;
      }
      let pos = 0;
      while (pos < node.keys.length && node.keys[pos] < key) pos += 1;
      node.keys.splice(pos, 0, key);
      node.values.splice(pos, 0, value);
      this.size += 1;

      if (node.keys.length >= this.order) {
        const mid = Math.ceil(node.keys.length / 2);
        const rightNode = {
          leaf: true,
          keys: node.keys.splice(mid),
          values: node.values.splice(mid),
          next: node.next
        };
        node.next = rightNode;
        return { promotedKey: rightNode.keys[0], rightNode };
      }
      return null;
    }

    let childIdx = 0;
    while (childIdx < node.keys.length && key >= node.keys[childIdx]) {
      childIdx += 1;
    }
    const split = this.#insertRecursive(node.children[childIdx], key, value);
    if (!split) return null;

    node.keys.splice(childIdx, 0, split.promotedKey);
    node.children.splice(childIdx + 1, 0, split.rightNode);

    if (node.keys.length >= this.order) {
      const mid = Math.floor(node.keys.length / 2);
      const promotedKey = node.keys[mid];
      const rightKeys = node.keys.splice(mid + 1);
      node.keys.pop();
      const rightChildren = node.children.splice(mid + 1);
      return {
        promotedKey,
        rightNode: { leaf: false, keys: rightKeys, children: rightChildren }
      };
    }
    return null;
  }

  rangeScan(startKey, endKey) {
    const out = [];
    let leaf = this.findLeaf(startKey);
    while (leaf) {
      for (let i = 0; i < leaf.keys.length; i += 1) {
        const k = leaf.keys[i];
        if (k > endKey) return out;
        if (k >= startKey) out.push({ key: k, value: leaf.values[i] });
      }
      leaf = leaf.next;
    }
    return out;
  }

  getTreeLevels() {
    const levels = [];
    let frontier = [this.root];
    while (frontier.length > 0) {
      levels.push(frontier.map((n) => ({ leaf: n.leaf, keys: [...n.keys] })));
      const next = [];
      for (const n of frontier) {
        if (!n.leaf) next.push(...n.children);
      }
      frontier = next;
    }
    return levels;
  }
}

if (typeof document !== 'undefined') {
  const tree = new CybersecuritySentinelBPlusTree(4);
  [10, 20, 30, 40, 50, 60, 70].forEach((k) => tree.insert(k, `row-${k}`));
  const stageEl = document.getElementById('bp-stage');
  const logEl = document.getElementById('bp-log');

  const render = (highlight = new Set()) => {
    const levels = tree.getTreeLevels();
    document.getElementById('bp-order').textContent = String(tree.order);
    document.getElementById('bp-depth').textContent = String(levels.length);
    document.getElementById('bp-count').textContent = String(tree.size);
    stageEl.innerHTML = levels
      .map(
        (lvl, idx) =>
          `<div class="row"><span class="badge">Depth ${idx}</span>${lvl
            .map(
              (n) =>
                `<span class="pill ${n.keys.some((k) => highlight.has(k)) ? 'hit' : ''}">[${n.keys.join(' | ')}]</span>`
            )
            .join('')}</div>`
      )
      .join('');
  };

  document.getElementById('bp-insert')?.addEventListener('click', () => {
    const k = Number(document.getElementById('bp-key').value);
    const v = document.getElementById('bp-val').value || `row-${k}`;
    tree.insert(k, v);
    logEl.textContent = `Inserted key ${k}`;
    render(new Set([k]));
  });
  document.getElementById('bp-find')?.addEventListener('click', () => {
    const k = Number(document.getElementById('bp-key').value);
    const val = tree.find(k);
    logEl.textContent = val !== undefined ? `Found ${k} => ${val}` : `Key ${k} missing`;
    render(new Set([k]));
  });
  document.getElementById('bp-scan')?.addEventListener('click', () => {
    const start = Number(document.getElementById('bp-start').value);
    const end = Number(document.getElementById('bp-end').value);
    const rows = tree.rangeScan(start, end);
    logEl.textContent = `Scan [${start}, ${end}]: ${rows.map((r) => r.key).join(', ') || 'empty'}`;
    render(new Set(rows.map((r) => r.key)));
  });
  render();
}

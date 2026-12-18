export class AgritechPrecisionFarmingHashRing {
  constructor() {
    this.nodes = new Map();
    this.ring = [];
  }

  /** 32-bit FNV-1a deterministic hash mapped into unsigned uint32 ring space. */
  hash(str) {
    let h = 0x811c9dc5;
    const text = String(str);
    for (let i = 0; i < text.length; i += 1) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
  }

  /** Adds a physical node replicated across vnodes virtual points on the ring. */
  addNode(nodeId, vnodes = 32) {
    const id = String(nodeId).trim();
    if (!id) throw new Error('nodeId must be non-empty');
    if (this.nodes.has(id)) this.removeNode(id);
    const count = Math.max(1, Math.floor(vnodes));
    const positions = [];
    for (let i = 0; i < count; i += 1) {
      const point = this.hash(`${id}#vn${i}`);
      positions.push(point);
      this.ring.push({ hash: point, nodeId: id, vnode: i });
    }
    this.ring.sort((a, b) => a.hash - b.hash || a.nodeId.localeCompare(b.nodeId));
    this.nodes.set(id, positions);
    return positions.length;
  }

  /** Removes a physical node and all of its virtual nodes from the ring. */
  removeNode(nodeId) {
    const id = String(nodeId).trim();
    if (!this.nodes.has(id)) return false;
    this.nodes.delete(id);
    this.ring = this.ring.filter((entry) => entry.nodeId !== id);
    return true;
  }

  /** Performs binary search clockwise lookup on the sorted ring for a key. */
  getNodeForKey(key) {
    if (this.ring.length === 0) return null;
    const target = this.hash(String(key));
    let lo = 0;
    let hi = this.ring.length - 1;
    let idx = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      if (this.ring[mid].hash >= target) {
        idx = mid;
        hi = mid - 1;
      } else {
        lo = mid + 1;
      }
    }
    return this.ring[idx].nodeId;
  }

  /** Measures key distribution across active nodes and returns per-node counts & share. */
  measureDistribution(keys) {
    const counts = {};
    for (const id of this.nodes.keys()) counts[id] = 0;
    const list = Array.isArray(keys) ? keys : [];
    for (const k of list) {
      const owner = this.getNodeForKey(k);
      if (owner) counts[owner] = (counts[owner] ?? 0) + 1;
    }
    return counts;
  }

  /** Computes the percentage of keys that change owner between two routing maps. */
  measureMigration(keys, previousAssignments) {
    if (!keys.length) return 0;
    let moved = 0;
    for (const k of keys) {
      if (this.getNodeForKey(k) !== previousAssignments[k]) moved += 1;
    }
    return Number(((moved / keys.length) * 100).toFixed(2));
  }
}

if (typeof document !== 'undefined') {
  const ring = new AgritechPrecisionFarmingHashRing();
  ['shard-alpha', 'shard-beta', 'shard-gamma'].forEach((n) => ring.addNode(n, 24));
  const sampleKeys = Array.from({ length: 120 }, (_, i) => `record:${i + 1}`);
  let prevMap = Object.fromEntries(sampleKeys.map((k) => [k, ring.getNodeForKey(k)]));
  const colors = ['#38bdf8', '#34d399', '#fbbf24', '#f472b6', '#a78bfa', '#fb7185'];
  const $ = (id) => document.getElementById(id);

  const render = (migrationPct = 0) => {
    const svg = $('ring-svg');
    const dist = ring.measureDistribution(sampleKeys);
    const nodeIds = [...ring.nodes.keys()];
    if (svg) {
      svg.replaceChildren();
      const ns = 'http://www.w3.org/2000/svg';
      const circle = document.createElementNS(ns, 'circle');
      circle.setAttribute('cx', '140');
      circle.setAttribute('cy', '140');
      circle.setAttribute('r', '105');
      circle.setAttribute('fill', 'none');
      circle.setAttribute('stroke', '#334155');
      circle.setAttribute('stroke-width', '3');
      svg.append(circle);

      for (const entry of ring.ring) {
        const angle = (entry.hash / 0xffffffff) * Math.PI * 2 - Math.PI / 2;
        const x = 140 + 105 * Math.cos(angle);
        const y = 140 + 105 * Math.sin(angle);
        const dot = document.createElementNS(ns, 'circle');
        dot.setAttribute('cx', x.toFixed(1));
        dot.setAttribute('cy', y.toFixed(1));
        dot.setAttribute('r', '4');
        dot.setAttribute('fill', colors[nodeIds.indexOf(entry.nodeId) % colors.length]);
        svg.append(dot);
      }
    }
    if ($('migration-badge')) {
      $('migration-badge').textContent = `Last rebalance migration: ${migrationPct}%`;
    }
    if ($('dist-table')) {
      $('dist-table').replaceChildren(
        ...Object.entries(dist).map(([id, cnt]) => {
          const li = document.createElement('li');
          li.textContent = `${id}: ${cnt} keys (${((cnt / sampleKeys.length) * 100).toFixed(1)}%)`;
          return li;
        })
      );
    }
  };

  $('btn-add-node')?.addEventListener('click', () => {
    const id = $('node-name').value.trim();
    const vnodes = Number($('vnode-slider').value) || 24;
    if (!id) return;
    prevMap = Object.fromEntries(sampleKeys.map((k) => [k, ring.getNodeForKey(k)]));
    ring.addNode(id, vnodes);
    render(ring.measureMigration(sampleKeys, prevMap));
  });

  $('btn-remove-node')?.addEventListener('click', () => {
    const id = $('node-name').value.trim();
    if (!id) return;
    prevMap = Object.fromEntries(sampleKeys.map((k) => [k, ring.getNodeForKey(k)]));
    ring.removeNode(id);
    render(ring.measureMigration(sampleKeys, prevMap));
  });

  render(0);
}

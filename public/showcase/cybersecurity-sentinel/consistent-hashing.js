export class CybersecuritySentinelHashRing {
  constructor(defaultVnodes = 64) {
    this.defaultVnodes = defaultVnodes;
    this.ring = [];
    this.nodes = new Map();
  }

  hash(input) {
    let h = 0x811c9dc5;
    for (let i = 0; i < input.length; i += 1) {
      h ^= input.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    h ^= h >>> 16;
    h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
    return h >>> 0;
  }

  addNode(nodeId, vnodes = this.defaultVnodes) {
    if (this.nodes.has(nodeId)) {
      this.removeNode(nodeId);
    }
    const hashes = [];
    for (let i = 0; i < vnodes; i += 1) {
      const token = this.hash(`${nodeId}#vn${i}`);
      this.ring.push({ token, nodeId });
      hashes.push(token);
    }
    this.ring.sort((a, b) => a.token - b.token);
    this.nodes.set(nodeId, hashes);
    return hashes.length;
  }

  removeNode(nodeId) {
    if (!this.nodes.has(nodeId)) return false;
    this.ring = this.ring.filter((entry) => entry.nodeId !== nodeId);
    this.nodes.delete(nodeId);
    return true;
  }

  getNodeForKey(key) {
    if (this.ring.length === 0) return null;
    const target = this.hash(String(key));
    let lo = 0;
    let hi = this.ring.length - 1;
    let ans = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (this.ring[mid].token >= target) {
        ans = mid;
        hi = mid - 1;
      } else {
        lo = mid + 1;
      }
    }
    return this.ring[ans].nodeId;
  }

  measureDistribution(keys) {
    const counts = {};
    for (const nodeId of this.nodes.keys()) {
      counts[nodeId] = 0;
    }
    for (const k of keys) {
      const owner = this.getNodeForKey(k);
      if (owner) counts[owner] = (counts[owner] || 0) + 1;
    }
    return counts;
  }
}

if (typeof document !== 'undefined') {
  const ring = new CybersecuritySentinelHashRing(32);
  ['node-a', 'node-b', 'node-c'].forEach((n) => ring.addNode(n));
  const sampleKeys = Array.from({ length: 300 }, (_, i) => `key-${i}`);
  const stageEl = document.getElementById('ch-stage');
  const logEl = document.getElementById('ch-log');

  const render = (activeOwner = null) => {
    document.getElementById('ch-nodes').textContent = String(ring.nodes.size);
    document.getElementById('ch-slots').textContent = String(ring.ring.length);
    const dist = ring.measureDistribution(sampleKeys);
    stageEl.innerHTML = Object.entries(dist)
      .map(([n, count]) => `<div class="row"><span class="pill ${n === activeOwner ? 'hit' : ''}">${n}</span><span>${count} / ${sampleKeys.length} keys</span></div>`)
      .join('');
  };

  document.getElementById('ch-add')?.addEventListener('click', () => {
    const id = document.getElementById('ch-node').value.trim();
    const vn = Number(document.getElementById('ch-vnodes').value) || 32;
    if (id) ring.addNode(id, vn);
    logEl.textContent = `Added ${id} with ${vn} vnodes`;
    render();
  });
  document.getElementById('ch-remove')?.addEventListener('click', () => {
    const id = document.getElementById('ch-node').value.trim();
    ring.removeNode(id);
    logEl.textContent = `Removed ${id}`;
    render();
  });
  document.getElementById('ch-lookup')?.addEventListener('click', () => {
    const k = document.getElementById('ch-key').value;
    const owner = ring.getNodeForKey(k);
    document.getElementById('ch-owner').textContent = owner || '-';
    logEl.textContent = `Key "${k}" routed to ${owner}`;
    render(owner);
  });
  render();
}

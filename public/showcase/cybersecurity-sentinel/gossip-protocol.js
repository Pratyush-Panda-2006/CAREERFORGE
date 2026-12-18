export class CybersecuritySentinelGossipCluster {
  constructor(nodeCount = 12, fanout = 3) {
    this.nodeCount = nodeCount;
    this.fanout = fanout;
    this.round = 0;
    this.nodes = Array.from({ length: nodeCount }, (_, id) => ({
      id,
      partitioned: false,
      state: new Map()
    }));
    this.latestKey = null;
    this.latestVersion = 0;
  }

  injectState(nodeId, key, value, version) {
    const node = this.nodes[nodeId];
    if (!node) return false;
    const prev = node.state.get(key);
    if (!prev || version > prev.version) {
      node.state.set(key, { value, version });
    }
    if (version >= this.latestVersion) {
      this.latestKey = key;
      this.latestVersion = version;
    }
    return true;
  }

  toggleNodePartition(nodeId) {
    const node = this.nodes[nodeId];
    if (!node) return false;
    node.partitioned = !node.partitioned;
    return node.partitioned;
  }

  stepRound() {
    this.round++;
    const incoming = Array.from({ length: this.nodeCount }, () => []);
    for (const src of this.nodes) {
      if (src.partitioned || src.state.size === 0) continue;
      const peers = this.nodes.filter((n) => n.id !== src.id && !n.partitioned);
      if (peers.length === 0) continue;
      const picks = Math.min(this.fanout, peers.length);
      for (let i = 0; i < picks; i++) {
        const target = peers[(src.id + this.round * (i + 1) + i * 3) % peers.length];
        for (const [k, entry] of src.state.entries()) {
          incoming[target.id].push([k, entry]);
        }
      }
    }
    for (let id = 0; id < this.nodeCount; id++) {
      if (this.nodes[id].partitioned) continue;
      for (const [k, entry] of incoming[id]) {
        const prev = this.nodes[id].state.get(k);
        if (!prev || entry.version > prev.version) {
          this.nodes[id].state.set(k, { ...entry });
        }
      }
    }
    return this.getConvergenceRatio();
  }

  getConvergenceRatio() {
    if (!this.latestKey || this.nodeCount === 0) return 0;
    let converged = 0;
    for (const n of this.nodes) {
      const entry = n.state.get(this.latestKey);
      if (entry && entry.version === this.latestVersion) converged++;
    }
    return converged / this.nodeCount;
  }
}

if (typeof document !== 'undefined') {
  let cluster = new CybersecuritySentinelGossipCluster(12, 3);
  const grid = document.getElementById('node-grid');
  const statusEl = document.getElementById('gossip-status');

  const render = () => {
    grid.innerHTML = cluster.nodes.map((n) => {
      const entry = cluster.latestKey ? n.state.get(cluster.latestKey) : null;
      const infected = entry && entry.version === cluster.latestVersion;
      const clsName = `node-card ${infected ? 'infected' : ''} ${n.partitioned ? 'partitioned' : ''}`;
      return `<div class="${clsName}" data-id="${n.id}" style="cursor:pointer">Node ${n.id}<br/>v${entry ? entry.version : 0}${n.partitioned ? ' (NET-SPLIT)' : ''}</div>`;
    }).join('');
    statusEl.textContent = `Round ${cluster.round} · Convergence: ${(cluster.getConvergenceRatio() * 100).toFixed(1)}%`;
  };

  grid.addEventListener('click', (ev) => {
    const card = ev.target.closest('[data-id]');
    if (!card) return;
    cluster.toggleNodePartition(Number(card.dataset.id));
    render();
  });

  document.getElementById('reset-btn').addEventListener('click', () => {
    const count = Number(document.getElementById('node-count').value) || 12;
    const fanout = Number(document.getElementById('fanout-val').value) || 3;
    cluster = new CybersecuritySentinelGossipCluster(count, fanout);
    render();
  });

  document.getElementById('inject-btn').addEventListener('click', () => {
    cluster.injectState(0, 'config', { epoch: cluster.latestVersion + 1 }, cluster.latestVersion + 1);
    render();
  });

  document.getElementById('step-btn').addEventListener('click', () => {
    cluster.stepRound();
    render();
  });

  render();
}

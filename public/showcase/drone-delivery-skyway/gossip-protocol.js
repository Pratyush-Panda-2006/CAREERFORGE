export class DroneDeliverySkywayGossipCluster {
  constructor(nodeCount = 12, fanout = 3) {
    this.nodeCount = nodeCount; this.fanout = fanout; this.round = 0; this.latestKey = null; this.latestVersion = 0;
    this.nodes = Array.from({ length: nodeCount }, (_, id) => ({ id, partitioned: false, state: new Map() }));
  }
  injectState(nodeId, key, value, version) {
    const node = this.nodes[nodeId]; if (!node) return false;
    const prev = node.state.get(key); if (!prev || version > prev.version) node.state.set(key, { value, version });
    if (version >= this.latestVersion) { this.latestKey = key; this.latestVersion = version; }
    return true;
  }
  toggleNodePartition(nodeId) { const n = this.nodes[nodeId]; if (!n) return false; n.partitioned = !n.partitioned; return n.partitioned; }
  stepRound() {
    this.round++; const incoming = Array.from({ length: this.nodeCount }, () => []);
    for (const src of this.nodes) {
      if (src.partitioned || src.state.size === 0) continue;
      const peers = this.nodes.filter((n) => n.id !== src.id && !n.partitioned);
      for (let i = 0; i < Math.min(this.fanout, peers.length); i++) {
        const target = peers[(src.id + this.round * (i + 1) + i * 3) % peers.length];
        for (const [k, entry] of src.state.entries()) incoming[target.id].push([k, entry]);
      }
    }
    for (let id = 0; id < this.nodeCount; id++) {
      if (this.nodes[id].partitioned) continue;
      for (const [k, entry] of incoming[id]) {
        const prev = this.nodes[id].state.get(k); if (!prev || entry.version > prev.version) this.nodes[id].state.set(k, { ...entry });
      }
    }
    return this.getConvergenceRatio();
  }
  getConvergenceRatio() {
    if (!this.latestKey || this.nodeCount === 0) return 0;
    let c = 0; for (const n of this.nodes) { const e = n.state.get(this.latestKey); if (e && e.version === this.latestVersion) c++; }
    return c / this.nodeCount;
  }
}
if (typeof document !== 'undefined') {
  const cluster = new DroneDeliverySkywayGossipCluster(12, 3); const grid = document.getElementById('node-grid'); const status = document.getElementById('gossip-status');
  const render = () => {
    grid.replaceChildren(...cluster.nodes.map((n) => {
      const div = document.createElement('div');
      const entry = cluster.latestKey ? n.state.get(cluster.latestKey) : null;
      const infected = entry && entry.version === cluster.latestVersion;
      div.className = `node-card ${infected ? 'infected' : ''} ${n.partitioned ? 'partitioned' : ''}`.trim();
      div.textContent = `Node ${n.id} v${entry ? entry.version : 0}`;
      return div;
    }));
    status.textContent = `Round ${cluster.round} · ${(cluster.getConvergenceRatio() * 100).toFixed(0)}%`;
  };
  document.getElementById('inject-btn').addEventListener('click', () => { cluster.injectState(0, 'k', 1, cluster.latestVersion + 1); render(); });
  document.getElementById('step-btn').addEventListener('click', () => { cluster.stepRound(); render(); });
  render();
}
export class EcommerceStoreGossipCluster {
  constructor(nodeCount = 8, fanout = 2) {
    this.fanout = fanout;
    this.nodes = Array.from({ length: nodeCount }, (_, i) => ({
      id: `node-${i}`,
      partitioned: false,
      state: new Map()
    }));
    this.latestKey = null;
    this.latestVersion = 0;
  }

  injectState(nodeId, key, value, version = 1) {
    const node = this.nodes.find((n) => n.id === nodeId);
    if (!node) return false;
    const prev = node.state.get(key);
    if (!prev || version > prev.version) {
      node.state.set(key, { value, version });
    }
    this.latestKey = key;
    this.latestVersion = Math.max(this.latestVersion, version);
    return true;
  }

  toggleNodePartition(nodeId) {
    const node = this.nodes.find((n) => n.id === nodeId);
    if (!node) return false;
    node.partitioned = !node.partitioned;
    return node.partitioned;
  }

  stepRound() {
    const active = this.nodes.filter((n) => !n.partitioned);
    if (active.length <= 1) return;
    for (const sender of active) {
      if (sender.state.size === 0) continue;
      for (let f = 0; f < this.fanout; f += 1) {
        const peer = active[(this.nodes.indexOf(sender) + f + 1) % active.length];
        for (const [k, entry] of sender.state.entries()) {
          const cur = peer.state.get(k);
          if (!cur || entry.version > cur.version) {
            peer.state.set(k, { ...entry });
          }
        }
      }
    }
  }

  getConvergenceRatio() {
    if (!this.latestKey) return 1;
    const synced = this.nodes.filter((n) => {
      const e = n.state.get(this.latestKey);
      return e && e.version === this.latestVersion;
    }).length;
    return synced / this.nodes.length;
  }
}

if (typeof document !== 'undefined') {
  const cluster = new EcommerceStoreGossipCluster(8, 2);
  const stage = document.getElementById('gp-stage');
  const render = () => {
    stage.innerHTML = `<div>Convergence: ${(cluster.getConvergenceRatio() * 100).toFixed(0)}%</div>` +
      cluster.nodes.map((n) => `<span class="pill ${n.state.size > 0 ? 'hit' : ''}">${n.id}</span>`).join('');
  };
  document.getElementById('gp-inject')?.addEventListener('click', () => {
    cluster.injectState('node-0', 'epoch', 'v2', 2);
    render();
  });
  document.getElementById('gp-step')?.addEventListener('click', () => {
    cluster.stepRound();
    render();
  });
  render();
}

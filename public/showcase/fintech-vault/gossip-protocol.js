export class FintechVaultGossipCluster {
  constructor(nodeCount = 16, fanout = 3) {
    this.fanout = Math.max(1, fanout);
    this.round = 0;
    this.nodes = Array.from({ length: nodeCount }, (_, id) => ({
      id,
      partitioned: false,
      state: new Map(), // key -> { value, version }
    }));
    this.latestVersions = new Map();
  }

  injectState(nodeId, key, value, version = 1) {
    const node = this.nodes[nodeId];
    if (!node) throw new Error(`Invalid nodeId: ${nodeId}`);
    const existing = node.state.get(key);
    if (!existing || version > existing.version) {
      node.state.set(key, { value, version });
    }
    const globalMax = this.latestVersions.get(key) ?? -Infinity;
    if (version > globalMax) {
      this.latestVersions.set(key, version);
    }
    return this;
  }

  toggleNodePartition(nodeId) {
    const node = this.nodes[nodeId];
    if (!node) throw new Error(`Invalid nodeId: ${nodeId}`);
    node.partitioned = !node.partitioned;
    return node.partitioned;
  }

  stepRound() {
    this.round += 1;
    const snapshots = this.nodes.map((n) => new Map(n.state));
    const activeNodes = this.nodes.filter((n) => !n.partitioned);
    if (activeNodes.length <= 1) return this.round;

    for (const sender of activeNodes) {
      const senderState = snapshots[sender.id];
      if (senderState.size === 0) continue;

      const peers = activeNodes.filter((n) => n.id !== sender.id);
      const count = Math.min(this.fanout, peers.length);
      for (let i = 0; i < count; i++) {
        const target = peers[Math.floor(Math.random() * peers.length)];
        for (const [key, entry] of senderState.entries()) {
          const cur = target.state.get(key);
          if (!cur || entry.version > cur.version) {
            target.state.set(key, { ...entry });
          }
        }
      }
    }
    return this.round;
  }

  getConvergenceRatio(key = null) {
    if (this.nodes.length === 0) return 1;
    const targetKey = key ?? Array.from(this.latestVersions.keys())[0];
    if (!targetKey) return 1;
    const targetVersion = this.latestVersions.get(targetKey);
    if (targetVersion === undefined) return 1;

    let converged = 0;
    for (const node of this.nodes) {
      const entry = node.state.get(targetKey);
      if (entry && entry.version === targetVersion) {
        converged += 1;
      }
    }
    return converged / this.nodes.length;
  }
}

export default FintechVaultGossipCluster;

if (typeof document !== 'undefined') {
  let cluster = new FintechVaultGossipCluster(16, 3);
  let version = 0;

  const gridEl = document.getElementById('gp-grid');
  const roundEl = document.getElementById('gp-round');
  const convEl = document.getElementById('gp-conv');

  const render = () => {
    if (roundEl) roundEl.textContent = String(cluster.round);
    if (convEl) convEl.textContent = `${Math.round(cluster.getConvergenceRatio('rate') * 100)}%`;
    if (gridEl) {
      const targetVer = cluster.latestVersions.get('rate');
      gridEl.innerHTML = cluster.nodes
        .map((n) => {
          const entry = n.state.get('rate');
          const infected = entry && targetVer !== undefined && entry.version === targetVer;
          const cls = n.partitioned ? 'partitioned' : infected ? 'infected' : '';
          return `<div class="node-card ${cls}" data-id="${n.id}">
            <div>Node #${n.id}</div>
            <div>${n.partitioned ? 'PARTITIONED' : entry ? `v${entry.version}: ${entry.value}` : 'stale'}</div>
          </div>`;
        })
        .join('');

      gridEl.querySelectorAll('.node-card').forEach((card) => {
        card.addEventListener('click', () => {
          cluster.toggleNodePartition(Number(card.dataset.id));
          render();
        });
      });
    }
  };

  document.getElementById('gp-inject')?.addEventListener('click', () => {
    version += 1;
    cluster.injectState(0, 'rate', (1.0 + version * 0.05).toFixed(2), version);
    render();
  });

  document.getElementById('gp-step')?.addEventListener('click', () => {
    cluster.stepRound();
    render();
  });

  render();
}

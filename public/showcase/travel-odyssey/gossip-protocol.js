export class TravelOdysseyGossipCluster {
  constructor({ nodeCount = 16, fanout = 2, mode = 'push-pull', packetLoss = 0 } = {}) {
    this.nodeCount = nodeCount;
    this.fanout = fanout;
    this.mode = mode; // 'push' | 'pull' | 'push-pull'
    this.packetLoss = packetLoss;
    this.round = 0;
    this.history = [];
    this.nodes = Array.from({ length: nodeCount }, (_, id) => ({
      id,
      partitioned: false,
      state: new Map(), // key -> { value, version }
    }));
  }

  injectState(nodeId, key, value, version = 1) {
    const node = this.nodes[nodeId];
    if (!node) throw new Error(`Invalid nodeId: ${nodeId}`);
    const existing = node.state.get(key);
    if (!existing || version > existing.version) {
      node.state.set(key, { value, version });
    }
  }

  toggleNodePartition(nodeId) {
    const node = this.nodes[nodeId];
    if (!node) throw new Error(`Invalid nodeId: ${nodeId}`);
    node.partitioned = !node.partitioned;
    return node.partitioned;
  }

  _mergeState(targetNode, sourceState) {
    let updated = false;
    for (const [key, entry] of sourceState.entries()) {
      const curr = targetNode.state.get(key);
      if (!curr || entry.version > curr.version) {
        targetNode.state.set(key, { ...entry });
        updated = true;
      }
    }
    return updated;
  }

  stepRound() {
    this.round += 1;
    const snapshots = this.nodes.map((n) => new Map(n.state));
    const messages = [];

    for (let i = 0; i < this.nodeCount; i++) {
      const sender = this.nodes[i];
      if (sender.partitioned) continue;

      const peers = [];
      for (let j = 0; j < this.nodeCount; j++) {
        if (j !== i) peers.push(j);
      }

      // Shuffle peers and pick up to fanout targets
      for (let p = peers.length - 1; p > 0; p--) {
        const r = Math.floor(Math.random() * (p + 1));
        [peers[p], peers[r]] = [peers[r], peers[p]];
      }

      const targets = peers.slice(0, Math.min(this.fanout, peers.length));
      for (const tId of targets) {
        const target = this.nodes[tId];
        if (target.partitioned || Math.random() < this.packetLoss) continue;

        if (this.mode === 'push' || this.mode === 'push-pull') {
          this._mergeState(target, snapshots[i]);
        }
        if (this.mode === 'pull' || this.mode === 'push-pull') {
          this._mergeState(sender, snapshots[tId]);
        }
        messages.push({ from: i, to: tId });
      }
    }

    const ratio = this.getConvergenceRatio();
    this.history.push({ round: this.round, ratio, messages: messages.length });
    return { round: this.round, ratio, messages };
  }

  getConvergenceRatio(key = null) {
    let targetKey = key;
    let maxVersion = -Infinity;

    for (const node of this.nodes) {
      for (const [k, entry] of node.state.entries()) {
        if (!targetKey || k === targetKey) {
          targetKey = k;
          if (entry.version > maxVersion) maxVersion = entry.version;
        }
      }
    }

    if (!targetKey || maxVersion === -Infinity) return 1;
    let converged = 0;
    for (const node of this.nodes) {
      const entry = node.state.get(targetKey);
      if (entry && entry.version === maxVersion) converged++;
    }
    return converged / this.nodeCount;
  }
}

if (typeof document !== 'undefined') {
  let cluster = new TravelOdysseyGossipCluster({ nodeCount: 16, fanout: 2, mode: 'push-pull' });
  let versionCounter = 1;

  const sizeSlider = document.getElementById('sizeSlider');
  const fanoutSlider = document.getElementById('fanoutSlider');
  const modeSelect = document.getElementById('modeSelect');
  const resetBtn = document.getElementById('resetBtn');
  const injectBtn = document.getElementById('injectBtn');
  const stepBtn = document.getElementById('stepBtn');
  const roundStat = document.getElementById('roundStat');
  const ratioStat = document.getElementById('ratioStat');
  const nodeGrid = document.getElementById('nodeGrid');
  const chartBars = document.getElementById('chartBars');

  const render = () => {
    const ratio = cluster.getConvergenceRatio('route_alert');
    roundStat.textContent = String(cluster.round);
    ratioStat.textContent = `${Math.round(ratio * 100)}%`;

    let maxVer = 0;
    cluster.nodes.forEach((n) => {
      const e = n.state.get('route_alert');
      if (e && e.version > maxVer) maxVer = e.version;
    });

    nodeGrid.innerHTML = '';
    cluster.nodes.forEach((node) => {
      const entry = node.state.get('route_alert');
      const isFresh = entry && entry.version === maxVer && maxVer > 0;
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `node-card ${node.partitioned ? 'partitioned' : isFresh ? 'infected' : 'stale'}`;
      card.innerHTML = `
        <span class="node-id">Node #${node.id}</span>
        <span class="node-ver">${node.partitioned ? 'PARTITIONED' : entry ? `v${entry.version}: ${entry.value}` : 'Stale'}</span>
      `;
      card.addEventListener('click', () => {
        cluster.toggleNodePartition(node.id);
        render();
      });
      nodeGrid.appendChild(card);
    });

    chartBars.innerHTML = '';
    cluster.history.slice(-14).forEach((h) => {
      const bar = document.createElement('div');
      bar.className = 'chart-bar';
      bar.style.height = `${Math.max(8, Math.round(h.ratio * 100))}%`;
      bar.title = `Round ${h.round}: ${Math.round(h.ratio * 100)}%`;
      chartBars.appendChild(bar);
    });
  };

  const resetCluster = () => {
    versionCounter = 1;
    cluster = new TravelOdysseyGossipCluster({
      nodeCount: Number(sizeSlider.value),
      fanout: Number(fanoutSlider.value),
      mode: modeSelect.value,
    });
    render();
  };

  resetBtn.addEventListener('click', resetCluster);
  injectBtn.addEventListener('click', () => {
    cluster.injectState(0, 'route_alert', `Gate-${versionCounter * 3}`, versionCounter++);
    render();
  });
  stepBtn.addEventListener('click', () => {
    cluster.stepRound();
    render();
  });

  resetCluster();
}

export class GamingEsportsHubGossipCluster {
  constructor(nodeCount = 12, fanout = 2) {
    this.fanout = Math.max(1, fanout);
    this.round = 0;
    this.nodes = Array.from({ length: nodeCount }, (_, i) => ({
      id: `node-${i}`,
      version: 0,
      state: null,
      infected: false,
    }));
  }

  infect(nodeIndex = 0, state = 'ALERT_V1', version = 1) {
    const node = this.nodes[nodeIndex];
    if (!node) throw new RangeError('Invalid node index');
    node.infected = true;
    node.state = state;
    node.version = version;
  }

  step(rng = Math.random) {
    this.round += 1;
    const nextNodes = this.nodes.map((n) => ({ ...n }));

    for (let i = 0; i < this.nodes.length; i++) {
      const sender = this.nodes[i];
      if (!sender.infected) continue;

      for (let f = 0; f < this.fanout; f++) {
        const targetIdx = Math.floor(rng() * this.nodes.length);
        if (targetIdx === i) continue;
        const target = nextNodes[targetIdx];
        if (sender.version > target.version) {
          target.infected = true;
          target.state = sender.state;
          target.version = sender.version;
        }
      }
    }

    this.nodes = nextNodes;
    return this.getStats();
  }

  isConverged() {
    return this.nodes.every((n) => n.infected);
  }

  getStats() {
    const infectedCount = this.nodes.filter((n) => n.infected).length;
    return {
      round: this.round,
      total: this.nodes.length,
      infected: infectedCount,
      converged: infectedCount === this.nodes.length,
    };
  }
}

if (typeof document !== 'undefined') {
  let cluster = new GamingEsportsHubGossipCluster(12, 2);
  cluster.infect(0, 'LOBBY_SYNC_V1', 1);

  const roundVal = document.getElementById('roundVal');
  const infectedVal = document.getElementById('infectedVal');
  const nodeGrid = document.getElementById('nodeGrid');

  const render = () => {
    const stats = cluster.getStats();
    roundVal.textContent = String(stats.round);
    infectedVal.textContent = `${stats.infected} / ${stats.total}`;
    nodeGrid.innerHTML = cluster.nodes
      .map(
        (n) =>
          `<div class="node-card ${n.infected ? 'infected' : ''}"><strong>${n.id}</strong><br/><small>${n.infected ? n.state : 'SUSCEPTIBLE'}</small></div>`
      )
      .join('');
  };

  document.getElementById('stepBtn')?.addEventListener('click', () => {
    cluster.step();
    render();
  });

  document.getElementById('runBtn')?.addEventListener('click', () => {
    let guard = 0;
    while (!cluster.isConverged() && guard++ < 50) {
      cluster.step();
    }
    render();
  });

  document.getElementById('resetBtn')?.addEventListener('click', () => {
    cluster = new GamingEsportsHubGossipCluster(12, 2);
    cluster.infect(0, 'LOBBY_SYNC_V1', 1);
    render();
  });

  render();
}

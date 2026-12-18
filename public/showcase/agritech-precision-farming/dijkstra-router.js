export class AgritechPrecisionFarmingDijkstraRouter {
  constructor() {
    this.adj = new Map();
  }

  addEdge(u, v, weight) {
    if (weight < 0) throw new Error('Negative weights are not supported by Dijkstra');
    if (!this.adj.has(u)) this.adj.set(u, []);
    if (!this.adj.has(v)) this.adj.set(v, []);
    this.adj.get(u).push({ node: v, weight });
  }

  getStepTrace(start) {
    const dist = new Map();
    const prev = new Map();
    const visited = new Set();
    const trace = [];
    for (const node of this.adj.keys()) dist.set(node, Infinity);
    dist.set(start, 0);

    const nodes = [...this.adj.keys()];
    while (visited.size < nodes.length) {
      let u = null;
      let best = Infinity;
      for (const n of nodes) {
        if (!visited.has(n) && (dist.get(n) ?? Infinity) < best) {
          best = dist.get(n);
          u = n;
        }
      }
      if (u === null || best === Infinity) break;
      visited.add(u);
      trace.push({ node: u, distance: best });

      for (const edge of this.adj.get(u) || []) {
        const alt = best + edge.weight;
        if (alt < (dist.get(edge.node) ?? Infinity)) {
          dist.set(edge.node, alt);
          prev.set(edge.node, u);
        }
      }
    }
    return { dist, prev, trace };
  }

  findShortestPath(start, end) {
    const { dist, prev } = this.getStepTrace(start);
    const distance = dist.get(end) ?? Infinity;
    if (!Number.isFinite(distance)) return { distance: Infinity, path: [] };
    const path = [];
    let cur = end;
    while (cur !== undefined) {
      path.unshift(cur);
      if (cur === start) break;
      cur = prev.get(cur);
    }
    return { distance, path };
  }
}

if (typeof document !== 'undefined') {
  const router = new AgritechPrecisionFarmingDijkstraRouter();
  router.addEdge('A', 'B', 10);
  router.addEdge('A', 'C', 2);
  router.addEdge('C', 'B', 3);
  const res = router.findShortestPath('A', 'B');
  document.getElementById('dj-stage').textContent = `Shortest A->B: cost=${res.distance}, path=${res.path.join(' -> ')}`;
}

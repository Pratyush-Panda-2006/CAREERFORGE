export class HealthVitalityDijkstraRouter {
  constructor() {
    this.adj = new Map();
  }

  ensureNode(node) {
    if (!this.adj.has(node)) {
      this.adj.set(node, []);
    }
  }

  addEdge(u, v, weight) {
    if (typeof weight !== 'number' || Number.isNaN(weight) || weight < 0) {
      throw new Error('HealthVitalityDijkstraRouter requires non-negative numeric edge weights');
    }
    this.ensureNode(u);
    this.ensureNode(v);
    this.adj.get(u).push({ to: v, weight });
  }

  getNodes() {
    return Array.from(this.adj.keys());
  }

  getStepTrace(start) {
    const dist = new Map();
    const prev = new Map();
    const visited = new Set();
    for (const node of this.adj.keys()) {
      dist.set(node, Infinity);
      prev.set(node, null);
    }
    if (!this.adj.has(start)) {
      return { dist, prev, steps: [] };
    }
    dist.set(start, 0);
    const steps = [];
    const pq = [{ node: start, d: 0 }];

    while (pq.length > 0) {
      pq.sort((a, b) => a.d - b.d);
      const current = pq.shift();
      if (visited.has(current.node)) continue;
      visited.add(current.node);
      steps.push({ active: current.node, distance: current.d, visited: Array.from(visited) });

      const neighbors = this.adj.get(current.node) || [];
      for (const edge of neighbors) {
        const candidate = current.d + edge.weight;
        if (candidate < dist.get(edge.to)) {
          dist.set(edge.to, candidate);
          prev.set(edge.to, current.node);
          pq.push({ node: edge.to, d: candidate });
        }
      }
    }
    return { dist, prev, steps };
  }

  findShortestPath(start, end) {
    const { dist, prev, steps } = this.getStepTrace(start);
    if (!dist.has(end) || dist.get(end) === Infinity) {
      return { distance: Infinity, path: [], steps };
    }
    const path = [];
    let cur = end;
    while (cur !== null) {
      path.unshift(cur);
      cur = prev.get(cur) ?? null;
    }
    return { distance: dist.get(end), path, steps };
  }
}
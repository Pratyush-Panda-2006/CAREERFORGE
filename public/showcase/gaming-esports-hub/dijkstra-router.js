class MinHeap {
  constructor() {
    this.data = [];
  }
  push(item) {
    this.data.push(item);
    let i = this.data.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.data[p].dist <= this.data[i].dist) break;
      [this.data[p], this.data[i]] = [this.data[i], this.data[p]];
      i = p;
    }
  }
  pop() {
    if (this.data.length === 0) return null;
    const top = this.data[0];
    const last = this.data.pop();
    if (this.data.length > 0) {
      this.data[0] = last;
      let i = 0;
      const n = this.data.length;
      while (true) {
        let smallest = i;
        const l = 2 * i + 1;
        const r = 2 * i + 2;
        if (l < n && this.data[l].dist < this.data[smallest].dist) smallest = l;
        if (r < n && this.data[r].dist < this.data[smallest].dist) smallest = r;
        if (smallest === i) break;
        [this.data[i], this.data[smallest]] = [this.data[smallest], this.data[i]];
        i = smallest;
      }
    }
    return top;
  }
  get size() {
    return this.data.length;
  }
}

export class GamingEsportsHubDijkstraRouter {
  constructor() {
    this.adj = new Map();
  }

  addEdge(u, v, weight, bidirectional = false) {
    if (!Number.isFinite(weight) || weight < 0) {
      throw new RangeError('Edge weight must be a non-negative finite number');
    }
    if (!this.adj.has(u)) this.adj.set(u, []);
    if (!this.adj.has(v)) this.adj.set(v, []);
    this.adj.get(u).push({ node: v, weight });
    if (bidirectional) {
      this.adj.get(v).push({ node: u, weight });
    }
  }

  _run(start) {
    const dist = new Map();
    const prev = new Map();
    const trace = [];
    for (const node of this.adj.keys()) {
      dist.set(node, Infinity);
    }
    if (!this.adj.has(start)) {
      return { dist, prev, trace };
    }

    dist.set(start, 0);
    const heap = new MinHeap();
    heap.push({ node: start, dist: 0 });
    const visited = new Set();

    while (heap.size > 0) {
      const { node: u, dist: d } = heap.pop();
      if (visited.has(u)) continue;
      visited.add(u);
      trace.push({ node: u, distance: d });

      for (const edge of this.adj.get(u) ?? []) {
        const alt = d + edge.weight;
        if (alt < (dist.get(edge.node) ?? Infinity)) {
          dist.set(edge.node, alt);
          prev.set(edge.node, u);
          heap.push({ node: edge.node, dist: alt });
        }
      }
    }

    return { dist, prev, trace };
  }

  findShortestPath(start, end) {
    const { dist, prev } = this._run(start);
    const totalDistance = dist.get(end) ?? Infinity;
    if (!Number.isFinite(totalDistance)) {
      return { distance: Infinity, path: [] };
    }
    const path = [];
    let cur = end;
    while (cur !== undefined) {
      path.unshift(cur);
      if (cur === start) break;
      cur = prev.get(cur);
    }
    return { distance: totalDistance, path };
  }

  getStepTrace(start) {
    return this._run(start).trace;
  }
}

if (typeof document !== 'undefined') {
  const router = new GamingEsportsHubDijkstraRouter();
  router.addEdge('SPAWN', 'MID', 4, true);
  router.addEdge('SPAWN', 'JUNGLE', 2, true);
  router.addEdge('JUNGLE', 'MID', 1, true);
  router.addEdge('MID', 'NEXUS', 5, true);
  router.addEdge('JUNGLE', 'NEXUS', 9, true);

  const routeSummary = document.getElementById('routeSummary');
  const traceList = document.getElementById('traceList');

  const render = () => {
    const start = document.getElementById('startSelect').value.trim();
    const end = document.getElementById('endSelect').value.trim();
    const res = router.findShortestPath(start, end);
    const trace = router.getStepTrace(start);

    routeSummary.textContent = Number.isFinite(res.distance)
      ? `Path: ${res.path.join(' → ')} (Total Weight: ${res.distance})`
      : `No path from ${start} to ${end} (Infinity)`;

    traceList.innerHTML = trace
      .map((t) => `<li>Visited <strong>${t.node}</strong> at distance ${t.distance}</li>`)
      .join('');
  };

  document.getElementById('routeBtn')?.addEventListener('click', render);
  render();
}

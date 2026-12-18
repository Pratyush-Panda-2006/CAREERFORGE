class MinPriorityQueue {
  constructor() {
    this.heap = [];
  }

  push(entry) {
    this.heap.push(entry);
    this._siftUp(this.heap.length - 1);
  }

  pop() {
    if (this.heap.length === 0) return null;
    const min = this.heap[0];
    const end = this.heap.pop();
    if (this.heap.length > 0) {
      this.heap[0] = end;
      this._siftDown(0);
    }
    return min;
  }

  get size() {
    return this.heap.length;
  }

  _siftUp(idx) {
    while (idx > 0) {
      const parent = (idx - 1) >> 1;
      if (this.heap[parent].dist <= this.heap[idx].dist) break;
      [this.heap[parent], this.heap[idx]] = [this.heap[idx], this.heap[parent]];
      idx = parent;
    }
  }

  _siftDown(idx) {
    const n = this.heap.length;
    while (true) {
      let best = idx;
      const left = 2 * idx + 1;
      const right = 2 * idx + 2;
      if (left < n && this.heap[left].dist < this.heap[best].dist) best = left;
      if (right < n && this.heap[right].dist < this.heap[best].dist) best = right;
      if (best === idx) break;
      [this.heap[best], this.heap[idx]] = [this.heap[idx], this.heap[best]];
      idx = best;
    }
  }
}

export class TravelOdysseyDijkstraRouter {
  constructor({ directed = false } = {}) {
    this.directed = directed;
    this.adj = new Map();
    this.edges = [];
  }

  addNode(node) {
    const id = String(node);
    if (!this.adj.has(id)) this.adj.set(id, []);
  }

  addEdge(u, v, weight) {
    const w = Number(weight);
    if (!Number.isFinite(w) || w < 0) {
      throw new Error(`Invalid weight "${weight}": Dijkstra requires non-negative finite weights.`);
    }
    const from = String(u);
    const to = String(v);
    this.addNode(from);
    this.addNode(to);

    this._upsert(from, to, w);
    if (!this.directed) this._upsert(to, from, w);

    const existing = this.edges.find(
      (e) => (e.u === from && e.v === to) || (!this.directed && e.u === to && e.v === from)
    );
    if (existing) existing.weight = w;
    else this.edges.push({ u: from, v: to, weight: w });
  }

  _upsert(from, to, weight) {
    const neighbors = this.adj.get(from);
    const hit = neighbors.find((e) => e.to === to);
    if (hit) hit.weight = weight;
    else neighbors.push({ to, weight });
  }

  getStepTrace(start) {
    const source = String(start);
    if (!this.adj.has(source)) return { distances: {}, previous: {}, steps: [] };

    const distances = {};
    const previous = {};
    const settled = new Set();
    for (const node of this.adj.keys()) {
      distances[node] = Infinity;
      previous[node] = null;
    }
    distances[source] = 0;

    const pq = new MinPriorityQueue();
    pq.push({ node: source, dist: 0 });
    const steps = [];

    while (pq.size > 0) {
      const { node: u, dist: d } = pq.pop();
      if (settled.has(u) || d > distances[u]) continue;
      settled.add(u);

      const relaxed = [];
      for (const edge of this.adj.get(u) || []) {
        const candidate = distances[u] + edge.weight;
        if (candidate < distances[edge.to]) {
          distances[edge.to] = candidate;
          previous[edge.to] = u;
          pq.push({ node: edge.to, dist: candidate });
          relaxed.push({ to: edge.to, newDist: candidate });
        }
      }

      steps.push({
        current: u,
        currentDist: d,
        visited: Array.from(settled),
        distances: { ...distances },
        relaxed,
      });
    }

    return { distances, previous, steps };
  }

  findShortestPath(start, end) {
    const source = String(start);
    const target = String(end);
    if (!this.adj.has(source) || !this.adj.has(target)) {
      return { distance: Infinity, path: [], reachable: false, steps: [] };
    }

    const { distances, previous, steps } = this.getStepTrace(source);
    const distance = distances[target];
    if (!Number.isFinite(distance)) {
      return { distance: Infinity, path: [], reachable: false, steps };
    }

    const path = [];
    let curr = target;
    while (curr !== null) {
      path.unshift(curr);
      curr = previous[curr];
    }

    return { distance, path, reachable: true, steps };
  }
}

if (typeof document !== 'undefined') {
  const router = new TravelOdysseyDijkstraRouter({ directed: false });
  const coords = {
    SFO: { x: 85, y: 160 },
    DEN: { x: 250, y: 70 },
    LAX: { x: 255, y: 250 },
    ORD: { x: 440, y: 80 },
    DFW: { x: 445, y: 250 },
    JFK: { x: 615, y: 160 },
  };

  [
    ['SFO', 'DEN', 3],
    ['SFO', 'LAX', 1],
    ['LAX', 'DEN', 1],
    ['DEN', 'ORD', 4],
    ['LAX', 'DFW', 6],
    ['DEN', 'DFW', 3],
    ['ORD', 'JFK', 2],
    ['DFW', 'JFK', 5],
  ].forEach(([u, v, w]) => router.addEdge(u, v, w));

  const svg = document.getElementById('graphSvg');
  const sourceSelect = document.getElementById('sourceSelect');
  const targetSelect = document.getElementById('targetSelect');
  const edgeU = document.getElementById('edgeU');
  const edgeV = document.getElementById('edgeV');
  const edgeW = document.getElementById('edgeW');
  const updateEdgeBtn = document.getElementById('updateEdgeBtn');
  const runBtn = document.getElementById('runBtn');
  const stepBtn = document.getElementById('stepBtn');
  const pathSummary = document.getElementById('pathSummary');
  const distBody = document.getElementById('distBody');

  const hubs = Object.keys(coords);
  [sourceSelect, targetSelect, edgeU, edgeV].forEach((sel) => {
    hubs.forEach((h) => {
      const opt = document.createElement('option');
      opt.value = h;
      opt.textContent = h;
      sel.appendChild(opt);
    });
  });
  sourceSelect.value = 'SFO';
  targetSelect.value = 'JFK';
  edgeU.value = 'SFO';
  edgeV.value = 'DEN';

  let stepIdx = -1;
  let currentResult = router.findShortestPath(sourceSelect.value, targetSelect.value);

  const renderGraph = (step = null) => {
    svg.innerHTML = '';
    const pathEdges = new Set();
    const pathNodes = new Set(currentResult.path);
    for (let i = 0; i < currentResult.path.length - 1; i++) {
      pathEdges.add(`${currentResult.path[i]}->${currentResult.path[i + 1]}`);
      pathEdges.add(`${currentResult.path[i + 1]}->${currentResult.path[i]}`);
    }
    const visitedSet = step ? new Set(step.visited) : new Set();

    router.edges.forEach(({ u, v, weight }) => {
      const p1 = coords[u];
      const p2 = coords[v];
      if (!p1 || !p2) return;
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('x1', p1.x);
      line.setAttribute('y1', p1.y);
      line.setAttribute('x2', p2.x);
      line.setAttribute('y2', p2.y);
      line.setAttribute('class', `graph-edge ${pathEdges.has(`${u}->${v}`) ? 'active-path' : ''}`);
      svg.appendChild(line);

      const label = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      label.setAttribute('x', (p1.x + p2.x) / 2);
      label.setAttribute('y', (p1.y + p2.y) / 2 - 6);
      label.setAttribute('class', 'edge-label');
      label.textContent = `${weight}h`;
      svg.appendChild(label);
    });

    hubs.forEach((h) => {
      const { x, y } = coords[h];
      const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      circle.setAttribute('cx', x);
      circle.setAttribute('cy', y);
      circle.setAttribute('r', 22);
      circle.setAttribute(
        'class',
        `node-circle ${pathNodes.has(h) ? 'path-node' : ''} ${visitedSet.has(h) ? 'visited-node' : ''} ${step && step.current === h ? 'current-node' : ''}`
      );
      svg.appendChild(circle);

      const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      text.setAttribute('x', x);
      text.setAttribute('y', y + 4);
      text.setAttribute('class', 'node-label');
      text.textContent = h;
      svg.appendChild(text);
    });
  };

  const renderTable = (distances) => {
    distBody.innerHTML = '';
    Object.entries(distances).forEach(([hub, d]) => {
      const tr = document.createElement('tr');
      tr.innerHTML = `<td>${hub}</td><td>${Number.isFinite(d) ? `${d}h` : '∞ (Unreachable)'}</td>`;
      distBody.appendChild(tr);
    });
  };

  const runSearch = () => {
    stepIdx = -1;
    currentResult = router.findShortestPath(sourceSelect.value, targetSelect.value);
    pathSummary.textContent = currentResult.reachable
      ? `Optimal Flight Path: ${currentResult.path.join(' → ')} (${currentResult.distance}h)`
      : `Hub ${targetSelect.value} is unreachable from ${sourceSelect.value}`;
    const last = currentResult.steps[currentResult.steps.length - 1];
    renderGraph(last || null);
    renderTable(last ? last.distances : {});
  };

  updateEdgeBtn.addEventListener('click', () => {
    const w = Number(edgeW.value);
    if (edgeU.value === edgeV.value || !Number.isFinite(w) || w < 0) return;
    router.addEdge(edgeU.value, edgeV.value, w);
    runSearch();
  });

  runBtn.addEventListener('click', runSearch);
  stepBtn.addEventListener('click', () => {
    if (!currentResult.steps.length) return;
    stepIdx = (stepIdx + 1) % currentResult.steps.length;
    const step = currentResult.steps[stepIdx];
    pathSummary.textContent = `Step ${stepIdx + 1}/${currentResult.steps.length}: Settling ${step.current} (dist = ${step.currentDist}h)`;
    renderGraph(step);
    renderTable(step.distances);
  });

  runSearch();
}

class MinHeap {
  constructor() {
    this.heap = [];
  }

  push(item) {
    this.heap.push(item);
    this._bubbleUp(this.heap.length - 1);
  }

  pop() {
    if (this.heap.length === 0) return null;
    const top = this.heap[0];
    const last = this.heap.pop();
    if (this.heap.length > 0) {
      this.heap[0] = last;
      this._sinkDown(0);
    }
    return top;
  }

  get size() {
    return this.heap.length;
  }

  _bubbleUp(idx) {
    while (idx > 0) {
      const parent = (idx - 1) >> 1;
      if (this.heap[parent].dist <= this.heap[idx].dist) break;
      [this.heap[parent], this.heap[idx]] = [this.heap[idx], this.heap[parent]];
      idx = parent;
    }
  }

  _sinkDown(idx) {
    const n = this.heap.length;
    while (true) {
      let smallest = idx;
      const left = 2 * idx + 1;
      const right = 2 * idx + 2;
      if (left < n && this.heap[left].dist < this.heap[smallest].dist) smallest = left;
      if (right < n && this.heap[right].dist < this.heap[smallest].dist) smallest = right;
      if (smallest === idx) break;
      [this.heap[smallest], this.heap[idx]] = [this.heap[idx], this.heap[smallest]];
      idx = smallest;
    }
  }
}

export class HealthVitalityDijkstraRouter {
  constructor({ directed = false } = {}) {
    this.directed = directed;
    this.adj = new Map();
    this.edges = [];
  }

  addNode(node) {
    const key = String(node);
    if (!this.adj.has(key)) {
      this.adj.set(key, []);
    }
  }

  addEdge(u, v, weight) {
    const w = Number(weight);
    if (!Number.isFinite(w) || w < 0) {
      throw new Error(`Invalid edge weight "${weight}": Dijkstra requires non-negative finite weights.`);
    }
    const from = String(u);
    const to = String(v);
    this.addNode(from);
    this.addNode(to);

    this._upsertEdge(from, to, w);
    if (!this.directed) {
      this._upsertEdge(to, from, w);
    }

    const existing = this.edges.find(
      (e) => (e.u === from && e.v === to) || (!this.directed && e.u === to && e.v === from)
    );
    if (existing) {
      existing.weight = w;
    } else {
      this.edges.push({ u: from, v: to, weight: w });
    }
  }

  _upsertEdge(from, to, weight) {
    const list = this.adj.get(from);
    const found = list.find((e) => e.to === to);
    if (found) {
      found.weight = weight;
    } else {
      list.push({ to, weight });
    }
  }

  getStepTrace(start) {
    const source = String(start);
    if (!this.adj.has(source)) {
      return { distances: {}, previous: {}, steps: [] };
    }

    const dist = {};
    const prev = {};
    const visited = new Set();
    for (const node of this.adj.keys()) {
      dist[node] = Infinity;
      prev[node] = null;
    }
    dist[source] = 0;

    const pq = new MinHeap();
    pq.push({ node: source, dist: 0 });
    const steps = [];

    while (pq.size > 0) {
      const { node: u, dist: d } = pq.pop();
      if (visited.has(u) || d > dist[u]) continue;
      visited.add(u);

      const relaxed = [];
      for (const edge of this.adj.get(u) || []) {
        const alt = dist[u] + edge.weight;
        if (alt < dist[edge.to]) {
          dist[edge.to] = alt;
          prev[edge.to] = u;
          pq.push({ node: edge.to, dist: alt });
          relaxed.push({ to: edge.to, newDist: alt });
        }
      }

      steps.push({
        current: u,
        currentDist: d,
        visited: Array.from(visited),
        distances: { ...dist },
        relaxed,
      });
    }

    return { distances: dist, previous: prev, steps };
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
  const router = new HealthVitalityDijkstraRouter({ directed: false });
  const coords = {
    Triage: { x: 90, y: 160 },
    VitalsLab: { x: 250, y: 70 },
    CardioWard: { x: 260, y: 250 },
    Imaging: { x: 440, y: 80 },
    Pharmacy: { x: 450, y: 250 },
    ICU: { x: 610, y: 160 },
  };

  const defaultEdges = [
    ['Triage', 'VitalsLab', 4],
    ['Triage', 'CardioWard', 2],
    ['VitalsLab', 'Imaging', 5],
    ['CardioWard', 'VitalsLab', 1],
    ['CardioWard', 'Pharmacy', 8],
    ['VitalsLab', 'Pharmacy', 3],
    ['Imaging', 'ICU', 2],
    ['Pharmacy', 'ICU', 4],
  ];
  defaultEdges.forEach(([u, v, w]) => router.addEdge(u, v, w));

  const svg = document.getElementById('graphSvg');
  const sourceSelect = document.getElementById('sourceSelect');
  const targetSelect = document.getElementById('targetSelect');
  const edgeU = document.getElementById('edgeU');
  const edgeV = document.getElementById('edgeV');
  const edgeW = document.getElementById('edgeW');
  const updateEdgeBtn = document.getElementById('updateEdgeBtn');
  const runBtn = document.getElementById('runBtn');
  const stepBtn = document.getElementById('stepBtn');
  const summaryEl = document.getElementById('pathSummary');
  const distBody = document.getElementById('distBody');

  const nodes = Object.keys(coords);
  [sourceSelect, targetSelect, edgeU, edgeV].forEach((sel) => {
    nodes.forEach((n) => {
      const opt = document.createElement('option');
      opt.value = n;
      opt.textContent = n;
      sel.appendChild(opt);
    });
  });
  sourceSelect.value = 'Triage';
  targetSelect.value = 'ICU';
  edgeU.value = 'Triage';
  edgeV.value = 'VitalsLab';

  let stepIdx = -1;
  let currentResult = router.findShortestPath(sourceSelect.value, targetSelect.value);

  const renderGraph = (highlightStep = null) => {
    svg.innerHTML = '';
    const pathEdges = new Set();
    const pathNodes = new Set(currentResult.path);
    for (let i = 0; i < currentResult.path.length - 1; i++) {
      pathEdges.add(`${currentResult.path[i]}->${currentResult.path[i + 1]}`);
      pathEdges.add(`${currentResult.path[i + 1]}->${currentResult.path[i]}`);
    }

    const visitedSet = highlightStep ? new Set(highlightStep.visited) : new Set();

    router.edges.forEach(({ u, v, weight }) => {
      const p1 = coords[u];
      const p2 = coords[v];
      if (!p1 || !p2) return;
      const isPath = pathEdges.has(`${u}->${v}`);

      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('x1', p1.x);
      line.setAttribute('y1', p1.y);
      line.setAttribute('x2', p2.x);
      line.setAttribute('y2', p2.y);
      line.setAttribute('class', `graph-edge ${isPath ? 'active-path' : ''}`);
      svg.appendChild(line);

      const label = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      label.setAttribute('x', (p1.x + p2.x) / 2);
      label.setAttribute('y', (p1.y + p2.y) / 2 - 6);
      label.setAttribute('class', 'edge-label');
      label.textContent = `${weight}m`;
      svg.appendChild(label);
    });

    nodes.forEach((n) => {
      const { x, y } = coords[n];
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      const isCurrent = highlightStep && highlightStep.current === n;
      const isVisited = visitedSet.has(n);
      const isOnPath = pathNodes.has(n);

      const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      circle.setAttribute('cx', x);
      circle.setAttribute('cy', y);
      circle.setAttribute('r', 22);
      circle.setAttribute(
        'class',
        `node-circle ${isOnPath ? 'path-node' : ''} ${isVisited ? 'visited-node' : ''} ${isCurrent ? 'current-node' : ''}`
      );
      g.appendChild(circle);

      const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      text.setAttribute('x', x);
      text.setAttribute('y', y + 4);
      text.setAttribute('class', 'node-label');
      text.textContent = n;
      g.appendChild(text);
      svg.appendChild(g);
    });
  };

  const renderTable = (distances) => {
    distBody.innerHTML = '';
    Object.entries(distances).forEach(([node, d]) => {
      const tr = document.createElement('tr');
      tr.innerHTML = `<td>${node}</td><td>${Number.isFinite(d) ? `${d} min` : '∞ (Unreachable)'}</td>`;
      distBody.appendChild(tr);
    });
  };

  const runSearch = () => {
    stepIdx = -1;
    currentResult = router.findShortestPath(sourceSelect.value, targetSelect.value);
    summaryEl.textContent = currentResult.reachable
      ? `Optimal Route: ${currentResult.path.join(' → ')} (Total: ${currentResult.distance} min)`
      : `Target ${targetSelect.value} is unreachable from ${sourceSelect.value}`;
    const lastStep = currentResult.steps[currentResult.steps.length - 1];
    renderGraph(lastStep || null);
    renderTable(lastStep ? lastStep.distances : {});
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
    summaryEl.textContent = `Step ${stepIdx + 1}/${currentResult.steps.length}: Visiting ${step.current} (dist = ${step.currentDist})`;
    renderGraph(step);
    renderTable(step.distances);
  });

  runSearch();
}

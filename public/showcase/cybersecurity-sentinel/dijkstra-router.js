export class CybersecuritySentinelDijkstraRouter {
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
      throw new Error('DijkstraRouter requires non-negative numeric edge weights');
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

if (typeof document !== 'undefined') {
  const router = new CybersecuritySentinelDijkstraRouter();
  [
    ['A', 'B', 4], ['A', 'C', 2], ['B', 'D', 5],
    ['C', 'B', 1], ['C', 'D', 8], ['D', 'E', 2], ['C', 'E', 10]
  ].forEach(([u, v, w]) => router.addEdge(u, v, w));

  const startSel = document.getElementById('start-node');
  const endSel = document.getElementById('end-node');
  const svg = document.getElementById('graph-svg');
  const distBody = document.getElementById('dist-body');
  const statusEl = document.getElementById('path-status');

  const syncSelectors = () => {
    const nodes = router.getNodes();
    const prevS = startSel.value || nodes[0];
    const prevE = endSel.value || nodes[nodes.length - 1];
    startSel.innerHTML = nodes.map((n) => `<option value="${n}">${n}</option>`).join('');
    endSel.innerHTML = nodes.map((n) => `<option value="${n}">${n}</option>`).join('');
    if (nodes.includes(prevS)) startSel.value = prevS;
    if (nodes.includes(prevE)) endSel.value = prevE;
  };

  const render = () => {
    const nodes = router.getNodes();
    const start = startSel.value || nodes[0];
    const end = endSel.value || nodes[nodes.length - 1];
    const result = router.findShortestPath(start, end);
    const trace = router.getStepTrace(start);

    const coords = new Map();
    nodes.forEach((n, idx) => {
      const angle = (idx / Math.max(nodes.length, 1)) * Math.PI * 2 - Math.PI / 2;
      coords.set(n, { x: 240 + Math.cos(angle) * 150, y: 130 + Math.sin(angle) * 90 });
    });

    const activeEdges = new Set();
    for (let i = 0; i < result.path.length - 1; i++) {
      activeEdges.add(`${result.path[i]}->${result.path[i + 1]}`);
    }

    let svgHtml = '';
    for (const [u, edges] of router.adj.entries()) {
      for (const e of edges) {
        const p1 = coords.get(u);
        const p2 = coords.get(e.to);
        const clsName = activeEdges.has(`${u}->${e.to}`) ? 'edge-line path-active' : 'edge-line';
        const mx = (p1.x + p2.x) / 2;
        const my = (p1.y + p2.y) / 2;
        svgHtml += `<line class="${clsName}" x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}" />`;
        svgHtml += `<text x="${mx}" y="${my - 4}" fill="#cbd5e1" font-size="11" text-anchor="middle">${e.weight}</text>`;
      }
    }
    for (const n of nodes) {
      const p = coords.get(n);
      const inPath = result.path.includes(n);
      svgHtml += `<circle class="vertex-circle ${inPath ? 'visited' : ''}" cx="${p.x}" cy="${p.y}" r="16" />`;
      svgHtml += `<text x="${p.x}" y="${p.y + 4}" fill="#fff" font-size="12" font-weight="700" text-anchor="middle">${n}</text>`;
    }
    svg.innerHTML = svgHtml;

    distBody.innerHTML = nodes.map((n) => {
      const d = trace.dist.get(n);
      const p = trace.prev.get(n);
      return `<tr><td>${n}</td><td>${d === Infinity ? '∞' : d}</td><td>${p ?? '—'}</td></tr>`;
    }).join('');

    statusEl.textContent = result.distance === Infinity
      ? `No path from ${start} to ${end}`
      : `Shortest path ${result.path.join(' → ')} (cost ${result.distance})`;
  };

  document.getElementById('add-edge-btn').addEventListener('click', () => {
    const u = document.getElementById('edge-u').value.trim();
    const v = document.getElementById('edge-v').value.trim();
    const w = Number(document.getElementById('edge-w').value);
    if (!u || !v || Number.isNaN(w) || w < 0) return;
    router.addEdge(u, v, w);
    syncSelectors();
    render();
  });

  document.getElementById('solve-btn').addEventListener('click', render);
  syncSelectors();
  render();
}

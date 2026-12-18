export class SaasLaunchpadDijkstraRouter {
  constructor() { this.adj = new Map(); }
  ensureNode(node) { if (!this.adj.has(node)) this.adj.set(node, []); }
  addEdge(u, v, weight) {
    if (typeof weight !== 'number' || Number.isNaN(weight) || weight < 0) throw new Error('DijkstraRouter requires non-negative numeric edge weights');
    this.ensureNode(u); this.ensureNode(v); this.adj.get(u).push({ to: v, weight });
  }
  getNodes() { return Array.from(this.adj.keys()); }
  getStepTrace(start) {
    const dist = new Map(); const prev = new Map(); const visited = new Set();
    for (const node of this.adj.keys()) { dist.set(node, Infinity); prev.set(node, null); }
    if (!this.adj.has(start)) return { dist, prev, steps: [] };
    dist.set(start, 0); const steps = []; const pq = [{ node: start, d: 0 }];
    while (pq.length > 0) {
      pq.sort((a, b) => a.d - b.d);
      const current = pq.shift();
      if (visited.has(current.node)) continue;
      visited.add(current.node);
      steps.push({ active: current.node, distance: current.d, visited: Array.from(visited) });
      for (const edge of (this.adj.get(current.node) || [])) {
        const candidate = current.d + edge.weight;
        if (candidate < dist.get(edge.to)) { dist.set(edge.to, candidate); prev.set(edge.to, current.node); pq.push({ node: edge.to, d: candidate }); }
      }
    }
    return { dist, prev, steps };
  }
  findShortestPath(start, end) {
    const { dist, prev, steps } = this.getStepTrace(start);
    if (!dist.has(end) || dist.get(end) === Infinity) return { distance: Infinity, path: [], steps };
    const path = []; let cur = end;
    while (cur !== null) { path.unshift(cur); cur = prev.get(cur) ?? null; }
    return { distance: dist.get(end), path, steps };
  }
}
if (typeof document !== 'undefined') {
  const router = new SaasLaunchpadDijkstraRouter();
  [['A','B',4],['A','C',2],['B','D',5],['C','B',1],['C','D',8],['D','E',2],['C','E',10]].forEach(([u,v,w]) => router.addEdge(u,v,w));
  const startSel = document.getElementById('start-node'); const endSel = document.getElementById('end-node');
  const svg = document.getElementById('graph-svg'); const distBody = document.getElementById('dist-body'); const statusEl = document.getElementById('path-status');
  const sync = () => {
    const nodes = router.getNodes();
    startSel.innerHTML = nodes.map((n) => `<option value="${n}">${n}</option>`).join('');
    endSel.innerHTML = nodes.map((n) => `<option value="${n}">${n}</option>`).join('');
    if (nodes.length) endSel.value = nodes[nodes.length - 1];
  };
  const render = () => {
    const nodes = router.getNodes(); const start = startSel.value || nodes[0]; const end = endSel.value || nodes[nodes.length - 1];
    const result = router.findShortestPath(start, end); const trace = router.getStepTrace(start);
    const coords = new Map();
    nodes.forEach((n, idx) => { const a = (idx / Math.max(nodes.length, 1)) * Math.PI * 2 - Math.PI / 2; coords.set(n, { x: 240 + Math.cos(a) * 150, y: 130 + Math.sin(a) * 90 }); });
    const active = new Set();
    for (let i = 0; i < result.path.length - 1; i++) active.add(`${result.path[i]}->${result.path[i+1]}`);
    let h = '';
    for (const [u, edges] of router.adj.entries()) for (const e of edges) {
      const p1 = coords.get(u); const p2 = coords.get(e.to);
      h += `<line class="${active.has(`${u}->${e.to}`) ? 'edge-line path-active' : 'edge-line'}" x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}"/>`;
    }
    for (const n of nodes) {
      const p = coords.get(n);
      h += `<circle class="vertex-circle ${result.path.includes(n) ? 'visited' : ''}" cx="${p.x}" cy="${p.y}" r="16"/><text x="${p.x}" y="${p.y+4}" fill="#fff" font-size="12" font-weight="700" text-anchor="middle">${n}</text>`;
    }
    svg.innerHTML = h;
    distBody.innerHTML = nodes.map((n) => `<tr><td>${n}</td><td>${trace.dist.get(n) === Infinity ? '∞' : trace.dist.get(n)}</td><td>${trace.prev.get(n) ?? '—'}</td></tr>`).join('');
    statusEl.textContent = result.distance === Infinity ? `No path from ${start} to ${end}` : `Shortest path ${result.path.join(' → ')} (cost ${result.distance})`;
  };
  document.getElementById('add-edge-btn').addEventListener('click', () => {
    const u = document.getElementById('edge-u').value.trim(); const v = document.getElementById('edge-v').value.trim(); const w = Number(document.getElementById('edge-w').value);
    if (!u || !v || Number.isNaN(w) || w < 0) return; router.addEdge(u, v, w); sync(); render();
  });
  document.getElementById('solve-btn').addEventListener('click', render); sync(); render();
}
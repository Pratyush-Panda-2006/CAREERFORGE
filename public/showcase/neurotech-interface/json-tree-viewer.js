export class NeurotechInterfaceJsonTree {
  constructor() { this.data = null; this.collapsed = new Set(); }
  parseAndRender(jsonStr) { this.data = JSON.parse(jsonStr); return this.data; }
  toggleNode(nodePath) { if (this.collapsed.has(nodePath)) this.collapsed.delete(nodePath); else this.collapsed.add(nodePath); return !this.collapsed.has(nodePath); }
  filterKeys(query) {
    const q = String(query || '').toLowerCase(); const hits = [];
    const walk = (val, p) => {
      if (val && typeof val === 'object') {
        for (const [k, v] of Object.entries(val)) {
          const next = Array.isArray(val) ? `${p}[${k}]` : `${p}.${k}`;
          if (!q || k.toLowerCase().includes(q)) hits.push(next);
          walk(v, next);
        }
      }
    };
    walk(this.data, '$'); return hits;
  }
  getJsonPath(node) { return node?.dataset?.path || '$'; }
}
if (typeof document !== 'undefined') {
  const viewer = new NeurotechInterfaceJsonTree();
  const inEl = document.getElementById('json-in'); const qEl = document.getElementById('key-q');
  const outEl = document.getElementById('tree-out'); const pathEl = document.getElementById('path-out');
  const render = () => {
    try {
      viewer.parseAndRender(inEl.value); const paths = viewer.filterKeys(qEl.value);
      outEl.replaceChildren(...paths.map((p) => {
        const div = document.createElement('div');
        div.className = 'node-card';
        div.dataset.path = p;
        div.style.cursor = 'pointer';
        div.style.marginBottom = '4px';
        div.textContent = p;
        return div;
      }));
      pathEl.textContent = `Matched paths: ${paths.length}`;
    } catch (err) { pathEl.textContent = err.message; }
  };
  outEl.addEventListener('click', (ev) => { const n = ev.target.closest('[data-path]'); if (n) pathEl.textContent = `JSONPath: ${viewer.getJsonPath(n)}`; });
  document.getElementById('parse-btn').addEventListener('click', render); qEl.addEventListener('input', render); render();
}
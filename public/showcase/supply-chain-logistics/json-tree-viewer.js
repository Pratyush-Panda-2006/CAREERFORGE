export class SupplyChainLogisticsJsonTree {
  constructor() {
    this.data = null;
    this.collapsed = new Set();
  }

  parseAndRender(jsonStr) {
    this.data = JSON.parse(jsonStr);
    return this.data;
  }

  toggleNode(nodePath) {
    if (this.collapsed.has(nodePath)) {
      this.collapsed.delete(nodePath);
      return true;
    }
    this.collapsed.add(nodePath);
    return false;
  }

  expandAll() {
    this.collapsed.clear();
  }

  collapseAll() {
    const collect = (val, p) => {
      if (val && typeof val === 'object') {
        this.collapsed.add(p);
        Object.entries(val).forEach(([k, v]) => {
          const next = Array.isArray(val) ? `${p}[${k}]` : `${p}.${k}`;
          collect(v, next);
        });
      }
    };
    if (this.data && typeof this.data === 'object') {
      collect(this.data, '$');
    }
  }

  filterKeys(query) {
    const q = String(query || '').trim().toLowerCase();
    const hits = [];
    const walk = (val, p) => {
      if (val && typeof val === 'object') {
        for (const [k, v] of Object.entries(val)) {
          const next = Array.isArray(val) ? `${p}[${k}]` : `${p}.${k}`;
          if (!q || k.toLowerCase().includes(q)) hits.push(next);
          walk(v, next);
        }
      }
    };
    walk(this.data, '$');
    return hits;
  }

  getJsonPath(node) {
    return node?.dataset?.path || '$';
  }
}

if (typeof document !== 'undefined') {
  const viewer = new SupplyChainLogisticsJsonTree();
  const inEl = document.getElementById('json-in');
  const qEl = document.getElementById('key-q');
  const outEl = document.getElementById('tree-out');
  const pathEl = document.getElementById('path-out');
  const errEl = document.getElementById('json-error');
  const parseBtn = document.getElementById('parse-btn');
  const expandBtn = document.getElementById('expand-all');
  const collapseBtn = document.getElementById('collapse-all');

  const formatPrimitive = (value) => {
    const span = document.createElement('span');
    if (value === null) {
      span.className = 'val-null';
      span.textContent = 'null';
    } else if (typeof value === 'string') {
      span.className = 'val-string';
      span.textContent = `"${value}"`;
    } else if (typeof value === 'number') {
      span.className = 'val-number';
      span.textContent = String(value);
    } else if (typeof value === 'boolean') {
      span.className = 'val-boolean';
      span.textContent = String(value);
    } else {
      span.textContent = String(value);
    }
    return span;
  };

  const buildNode = (keyLabel, value, path, matchQuery) => {
    const wrap = document.createElement('div');
    wrap.role = 'treeitem';

    const row = document.createElement('div');
    row.className = 'tree-row';
    if (matchQuery && String(keyLabel).toLowerCase().includes(matchQuery)) {
      row.classList.add('is-match');
    }

    const isContainer = value !== null && typeof value === 'object';
    const isCollapsed = isContainer && viewer.collapsed.has(path);

    if (isContainer) {
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'toggle-btn';
      toggle.dataset.togglePath = path;
      toggle.textContent = isCollapsed ? '+' : '−';
      toggle.setAttribute('aria-label', `${isCollapsed ? 'Expand' : 'Collapse'} ${path}`);
      row.appendChild(toggle);
    }

    const keyEl = document.createElement('span');
    keyEl.className = 'json-key';
    keyEl.textContent = `${keyLabel}:`;
    row.appendChild(keyEl);

    if (isContainer) {
      const meta = document.createElement('span');
      meta.className = 'val-meta';
      const count = Array.isArray(value) ? value.length : Object.keys(value).length;
      meta.textContent = Array.isArray(value) ? `Array(${count})` : `Object{${count}}`;
      row.appendChild(meta);
    } else {
      row.appendChild(formatPrimitive(value));
    }

    const pill = document.createElement('button');
    pill.type = 'button';
    pill.className = 'copy-path-pill';
    pill.dataset.path = path;
    pill.textContent = path;
    pill.title = `Copy ${path}`;
    row.appendChild(pill);

    wrap.appendChild(row);

    if (isContainer && !isCollapsed) {
      const children = document.createElement('div');
      children.className = 'tree-children';
      children.role = 'group';
      Object.entries(value).forEach(([k, v]) => {
        const nextPath = Array.isArray(value) ? `${path}[${k}]` : `${path}.${k}`;
        children.appendChild(buildNode(k, v, nextPath, matchQuery));
      });
      wrap.appendChild(children);
    }

    return wrap;
  };

  const renderTree = () => {
    const query = qEl.value.trim().toLowerCase();
    const hits = query ? viewer.filterKeys(query) : [];
    const rootNode = buildNode('$', viewer.data, '$', query);
    outEl.replaceChildren(rootNode);
    if (query) {
      pathEl.textContent = `Key filter "${query}" matched ${hits.length} path(s).`;
    }
  };

  const parseAndDraw = () => {
    try {
      viewer.parseAndRender(inEl.value);
      errEl.hidden = true;
      renderTree();
    } catch (err) {
      errEl.hidden = false;
      errEl.textContent = `JSON parse error: ${err.message}`;
      outEl.replaceChildren();
    }
  };

  outEl.addEventListener('click', (ev) => {
    const toggleBtn = ev.target.closest('[data-toggle-path]');
    if (toggleBtn) {
      viewer.toggleNode(toggleBtn.dataset.togglePath);
      renderTree();
      return;
    }
    const pill = ev.target.closest('[data-path]');
    if (pill) {
      const jsonPath = viewer.getJsonPath(pill);
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(jsonPath).catch(() => {});
      }
      pathEl.textContent = `Copied JSONPath: ${jsonPath}`;
    }
  });

  parseBtn.addEventListener('click', parseAndDraw);
  qEl.addEventListener('input', renderTree);
  expandBtn.addEventListener('click', () => {
    viewer.expandAll();
    renderTree();
  });
  collapseBtn.addEventListener('click', () => {
    viewer.collapseAll();
    renderTree();
  });

  parseAndDraw();
}

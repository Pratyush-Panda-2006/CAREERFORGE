export class GamingEsportsHubJsonTree {
  constructor() {
    this.data = null;
    this.collapsed = new Set();
    this.error = null;
  }

  parseAndRender(jsonStr) {
    try {
      this.data = JSON.parse(String(jsonStr));
      this.error = null;
      return { valid: true, data: this.data, error: null };
    } catch (err) {
      this.data = null;
      this.error = err.message;
      return { valid: false, data: null, error: err.message };
    }
  }

  toggleNode(path) {
    const key = String(path);
    if (this.collapsed.has(key)) {
      this.collapsed.delete(key);
      return false;
    }
    this.collapsed.add(key);
    return true;
  }

  getJsonPath(node) {
    if (!node) return '$';
    if (typeof node === 'string') return node;
    return node.dataset?.path || '$';
  }

  filterKeys(query, current = this.data, path = '$') {
    const q = String(query).trim().toLowerCase();
    if (current === null || typeof current !== 'object') {
      return [];
    }
    const matches = [];
    const entries = Array.isArray(current)
      ? current.map((v, i) => [`[${i}]`, v, `${path}[${i}]`])
      : Object.entries(current).map(([k, v]) => [k, v, `${path}.${k}`]);

    for (const [key, val, childPath] of entries) {
      if (!q || String(key).toLowerCase().includes(q)) {
        matches.push({ key: String(key), path: childPath, value: val });
      }
      if (val !== null && typeof val === 'object') {
        matches.push(...this.filterKeys(q, val, childPath));
      }
    }
    return matches;
  }
}

if (typeof document !== 'undefined') {
  const tree = new GamingEsportsHubJsonTree();
  const jsonInput = document.getElementById('jsonInput');
  const searchInput = document.getElementById('searchInput');
  const parseBtn = document.getElementById('parseBtn');
  const errorBox = document.getElementById('errorBox');
  const treeRoot = document.getElementById('treeRoot');
  const selectedPathEl = document.getElementById('selectedPath');

  const buildNodeEl = (key, val, path, query) => {
    const wrapper = document.createElement('div');
    wrapper.className = 'tree-node';
    wrapper.dataset.path = path;

    const isObj = val !== null && typeof val === 'object';
    const isCollapsed = tree.collapsed.has(path);
    const matchesQuery = query && String(key).toLowerCase().includes(query.toLowerCase());

    const row = document.createElement('div');
    row.className = `tree-row ${matchesQuery ? 'match-node' : ''}`;

    if (isObj) {
      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'toggle-btn';
      toggleBtn.textContent = isCollapsed ? '▸' : '▾';
      toggleBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        tree.toggleNode(path);
        renderTree();
      });
      row.appendChild(toggleBtn);
    } else {
      const spacer = document.createElement('span');
      spacer.className = 'leaf-dot';
      spacer.textContent = '•';
      row.appendChild(spacer);
    }

    const keySpan = document.createElement('span');
    keySpan.className = 'json-key';
    keySpan.textContent = `${key}: `;
    row.appendChild(keySpan);

    if (isObj) {
      const summary = document.createElement('span');
      summary.className = 'json-meta';
      summary.textContent = Array.isArray(val) ? `Array(${val.length})` : `Object(${Object.keys(val).length})`;
      row.appendChild(summary);
    } else {
      const valSpan = document.createElement('span');
      valSpan.className = `json-val type-${val === null ? 'null' : typeof val}`;
      valSpan.textContent = JSON.stringify(val);
      row.appendChild(valSpan);
    }

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'copy-btn';
    copyBtn.textContent = 'Copy Path';
    copyBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      selectedPathEl.textContent = tree.getJsonPath(wrapper);
      if (navigator.clipboard) navigator.clipboard.writeText(path).catch(() => {});
    });
    row.appendChild(copyBtn);
    wrapper.appendChild(row);

    if (isObj && !isCollapsed) {
      const childrenBox = document.createElement('div');
      childrenBox.className = 'tree-children';
      const entries = Array.isArray(val)
        ? val.map((v, i) => [`[${i}]`, v, `${path}[${i}]`])
        : Object.entries(val).map(([k, v]) => [k, v, `${path}.${k}`]);
      for (const [ck, cv, cp] of entries) {
        childrenBox.appendChild(buildNodeEl(ck, cv, cp, query));
      }
      wrapper.appendChild(childrenBox);
    }

    return wrapper;
  };

  const renderTree = () => {
    const res = tree.parseAndRender(jsonInput.value);
    if (!res.valid) {
      errorBox.textContent = `JSON Parse Error: ${res.error}`;
      errorBox.hidden = false;
      treeRoot.replaceChildren();
      return;
    }
    errorBox.hidden = true;
    treeRoot.replaceChildren(buildNodeEl('root', res.data, '$', searchInput.value.trim()));
  };

  parseBtn.addEventListener('click', renderTree);
  searchInput.addEventListener('input', renderTree);
  renderTree();
}

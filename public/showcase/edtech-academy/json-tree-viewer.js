function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export class EdtechAcademyJsonTree {
  constructor(containerEl = null) {
    this.containerEl = containerEl;
    this.data = null;
    this.collapsed = new Set();
    this.query = '';
  }

  getJsonPath(node) {
    if (!node) return '$';
    if (typeof node === 'string') return node;
    return node.path ?? '$';
  }

  parseAndRender(jsonStr) {
    try {
      this.data = typeof jsonStr === 'string' ? JSON.parse(jsonStr) : jsonStr;
      if (this.containerEl) {
        this.containerEl.innerHTML = this._renderNode(this.data, '$', 'root');
      }
      return { ok: true, data: this.data, error: null };
    } catch (err) {
      return { ok: false, data: null, error: err.message };
    }
  }

  toggleNode(path) {
    if (this.collapsed.has(path)) {
      this.collapsed.delete(path);
    } else {
      this.collapsed.add(path);
    }
    if (this.containerEl && this.data !== null) {
      this.containerEl.innerHTML = this._renderNode(this.data, '$', 'root');
    }
    return !this.collapsed.has(path);
  }

  expandAll() {
    this.collapsed.clear();
    if (this.containerEl && this.data !== null) {
      this.containerEl.innerHTML = this._renderNode(this.data, '$', 'root');
    }
  }

  collapseAll() {
    const collect = (val, path) => {
      if (val && typeof val === 'object') {
        if (path !== '$') this.collapsed.add(path);
        const entries = Array.isArray(val) ? val.map((v, i) => [i, v]) : Object.entries(val);
        for (const [k, v] of entries) {
          const childPath = Array.isArray(val) ? `${path}[${k}]` : `${path}.${k}`;
          collect(v, childPath);
        }
      }
    };
    collect(this.data, '$');
    if (this.containerEl && this.data !== null) {
      this.containerEl.innerHTML = this._renderNode(this.data, '$', 'root');
    }
  }

  filterKeys(query = '') {
    this.query = String(query).trim().toLowerCase();
    const matches = [];
    const scan = (val, path, key) => {
      if (this.query && String(key).toLowerCase().includes(this.query)) {
        matches.push(path);
      }
      if (val && typeof val === 'object') {
        const entries = Array.isArray(val) ? val.map((v, i) => [i, v]) : Object.entries(val);
        for (const [k, v] of entries) {
          const childPath = Array.isArray(val) ? `${path}[${k}]` : `${path}.${k}`;
          scan(v, childPath, k);
        }
      }
    };
    if (this.data !== null) scan(this.data, '$', 'root');
    if (this.containerEl && this.data !== null) {
      this.containerEl.innerHTML = this._renderNode(this.data, '$', 'root');
    }
    return matches;
  }

  _renderNode(val, path, key) {
    const isMatch = this.query && String(key).toLowerCase().includes(this.query);
    const matchCls = isMatch ? ' match' : '';
    const safePath = escapeHtml(path);
    const safeKey = escapeHtml(key);

    if (val === null) {
      return `<div class="jt-row${matchCls}"><span class="jt-key">${safeKey}:</span> <span class="jt-null">null</span><button type="button" class="copy-pill" data-copy-path="${safePath}">Copy path</button></div>`;
    }
    if (typeof val !== 'object') {
      const t = typeof val;
      const rendered = t === 'string' ? `"${escapeHtml(val)}"` : escapeHtml(val);
      return `<div class="jt-row${matchCls}"><span class="jt-key">${safeKey}:</span> <span class="jt-${t}">${rendered}</span><button type="button" class="copy-pill" data-copy-path="${safePath}">Copy path</button></div>`;
    }

    const isArr = Array.isArray(val);
    const entries = isArr ? val.map((v, i) => [i, v]) : Object.entries(val);
    const isCollapsed = this.collapsed.has(path);
    const arrow = isCollapsed ? '▸' : '▾';
    const summary = isArr ? `Array(${entries.length})` : `Object(${entries.length})`;

    const childrenHtml = isCollapsed
      ? ''
      : `<div class="jt-children">${entries
          .map(([k, v]) => {
            const childPath = isArr ? `${path}[${k}]` : `${path}.${k}`;
            return this._renderNode(v, childPath, k);
          })
          .join('')}</div>`;

    return `<div>
      <div class="jt-row${matchCls}">
        <button type="button" class="jt-toggle" data-toggle-path="${safePath}" aria-label="Toggle ${safeKey}">${arrow}</button>
        <span class="jt-key">${safeKey}</span>
        <span class="jt-null" style="color:var(--muted);font-style:normal">${summary}</span>
        <button type="button" class="copy-pill" data-copy-path="${safePath}">Copy path</button>
      </div>
      ${childrenHtml}
    </div>`;
  }
}

if (typeof document !== 'undefined') {
  const jsonInput = document.getElementById('jsonInput');
  const searchInput = document.getElementById('searchInput');
  const treeOutput = document.getElementById('treeOutput');
  const errorBanner = document.getElementById('errorBanner');
  const copyToast = document.getElementById('copyToast');
  const tree = new EdtechAcademyJsonTree(treeOutput);

  const render = () => {
    const res = tree.parseAndRender(jsonInput.value);
    if (!res.ok) {
      errorBanner.hidden = false;
      errorBanner.textContent = `Invalid JSON: ${res.error}`;
      treeOutput.innerHTML = '';
    } else {
      errorBanner.hidden = true;
    }
  };

  treeOutput?.addEventListener('click', (e) => {
    const toggleBtn = e.target.closest('[data-toggle-path]');
    if (toggleBtn) {
      tree.toggleNode(toggleBtn.dataset.togglePath);
      return;
    }
    const copyBtn = e.target.closest('[data-copy-path]');
    if (copyBtn) {
      const path = tree.getJsonPath({ path: copyBtn.dataset.copyPath });
      navigator.clipboard?.writeText(path).catch(() => {});
      copyToast.textContent = `Copied: ${path}`;
      setTimeout(() => { copyToast.textContent = ''; }, 1800);
    }
  });

  document.getElementById('renderBtn')?.addEventListener('click', render);
  document.getElementById('expandAllBtn')?.addEventListener('click', () => tree.expandAll());
  document.getElementById('collapseAllBtn')?.addEventListener('click', () => tree.collapseAll());
  searchInput?.addEventListener('input', () => tree.filterKeys(searchInput.value));
  render();
}

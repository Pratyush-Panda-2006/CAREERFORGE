/* Aetheria Studio: collapsible JSON tree explorer with JSONPath copy.
   Pure engine first (no DOM needed), browser wiring at the bottom. */

const IDENT = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

export function typeOf(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value; // string, number, boolean, object
}

export function isContainer(value) {
  return value !== null && typeof value === 'object';
}

function segmentToPath(seg) {
  if (typeof seg === 'number') return `[${seg}]`;
  if (IDENT.test(seg)) return `.${seg}`;
  return `['${String(seg).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}']`;
}

/** Build a JSONPath string from path segments. [] -> "$". */
export function buildPath(segments = []) {
  let out = '$';
  for (const seg of segments) out += segmentToPath(seg);
  return out;
}

function entriesOf(value) {
  if (Array.isArray(value)) return value.map((v, i) => [i, v]);
  return Object.keys(value).map((k) => [k, value[k]]);
}

function preview(value) {
  if (Array.isArray(value)) return value.length === 0 ? '[]' : `Array(${value.length})`;
  if (isContainer(value)) {
    const n = Object.keys(value).length;
    return n === 0 ? '{}' : `Object(${n})`;
  }
  if (typeof value === 'string') return JSON.stringify(value);
  return String(value);
}

/** Count every node in a parsed value (containers and primitives). */
export function countNodes(value) {
  if (!isContainer(value)) return 1;
  let n = 1;
  for (const [, v] of entriesOf(value)) n += countNodes(v);
  return n;
}

export class AgencyStudioJsonTree {
  constructor(containerEl = null, options = {}) {
    this.containerEl = containerEl;
    this.onChange = typeof options.onChange === 'function' ? options.onChange : null;
    this.data = undefined;
    this.hasData = false;
    this.collapsed = new Set();
    this.query = '';
    this.selected = '$';
    this.error = null;
  }

  /** Resolve a node (segments array, row, or path string) to a JSONPath string. */
  getJsonPath(node) {
    if (node == null) return '$';
    if (typeof node === 'string') return node || '$';
    if (Array.isArray(node)) return buildPath(node);
    if (Array.isArray(node.segments)) return buildPath(node.segments);
    if (typeof node.path === 'string') return node.path || '$';
    return '$';
  }

  parseAndRender(jsonStr) {
    let parsed;
    try {
      parsed = typeof jsonStr === 'string' ? JSON.parse(jsonStr) : jsonStr;
      if (parsed === undefined) throw new SyntaxError('No JSON value supplied');
    } catch (err) {
      this.error = err.message;
      // keep the last good tree on screen, only report the error
      this._emit();
      return { ok: false, data: null, error: err.message, nodeCount: 0 };
    }
    this.error = null;
    this.data = parsed;
    this.hasData = true;
    this.collapsed = new Set();
    this.selected = '$';
    this._render();
    return { ok: true, data: parsed, error: null, nodeCount: countNodes(parsed) };
  }

  /** Flip one container node. Returns true when it is now expanded. */
  toggleNode(path) {
    const p = this.getJsonPath(path);
    const node = this._find(p);
    if (!node || !node.isContainer) return false;
    if (this.collapsed.has(p)) this.collapsed.delete(p);
    else this.collapsed.add(p);
    this._render();
    return !this.collapsed.has(p);
  }

  expandAll() {
    this.collapsed.clear();
    this._render();
  }

  collapseAll() {
    this.collapsed = new Set();
    if (this.hasData) {
      for (const n of this._allNodes()) {
        if (n.isContainer && n.childCount > 0 && n.depth > 0) this.collapsed.add(n.path);
      }
    }
    this._render();
  }

  /** Case-insensitive key search. Returns matching paths in document order. */
  filterKeys(query = '') {
    this.query = String(query ?? '').trim().toLowerCase();
    this._render();
    return this.getMatches();
  }

  getMatches() {
    if (!this.query || !this.hasData) return [];
    return this._allNodes()
      .filter((n) => n.depth > 0 && n.keyLabel.toLowerCase().includes(this.query))
      .map((n) => n.path);
  }

  select(path) {
    const p = this.getJsonPath(path);
    if (this._find(p)) this.selected = p;
    this._render();
    return this.selected;
  }

  /**
   * Rows currently visible, in order. With a query, only matches and their
   * ancestors are listed and ancestors of a match are forced open.
   */
  getVisibleRows() {
    if (!this.hasData) return [];
    const nodes = this._allNodes();
    const q = this.query;
    const matchSet = new Set();
    const ancestorSet = new Set();
    if (q) {
      for (const n of nodes) {
        if (n.depth > 0 && n.keyLabel.toLowerCase().includes(q)) {
          matchSet.add(n.path);
          for (let i = 0; i < n.segments.length; i++) ancestorSet.add(buildPath(n.segments.slice(0, i)));
        }
      }
    }
    const rows = [];
    let skipBelow = -1; // depth of a collapsed row whose subtree is hidden
    let matchedDepth = -1; // depth of the nearest matched ancestor (its subtree is kept)
    for (const n of nodes) {
      if (skipBelow >= 0) {
        if (n.depth > skipBelow) continue;
        skipBelow = -1;
      }
      if (matchedDepth >= 0 && n.depth <= matchedDepth) matchedDepth = -1;
      const isMatch = matchSet.has(n.path);
      const underMatch = matchedDepth >= 0;
      if (q && !isMatch && !ancestorSet.has(n.path) && !underMatch) continue;
      if (isMatch && matchedDepth < 0) matchedDepth = n.depth;
      const forcedOpen = q !== '' && ancestorSet.has(n.path);
      const canFold = n.isContainer && n.childCount > 0;
      const folded = canFold && this.collapsed.has(n.path) && !forcedOpen;
      rows.push({
        path: n.path,
        segments: n.segments,
        key: n.keyLabel,
        depth: n.depth,
        type: n.type,
        isContainer: n.isContainer,
        childCount: n.childCount,
        expanded: canFold && !folded,
        preview: n.preview,
        match: isMatch,
        selected: n.path === this.selected,
      });
      if (folded) skipBelow = n.depth;
    }
    return rows;
  }

  // ---- internals ----

  _allNodes() {
    const out = [];
    const walk = (value, segments) => {
      const path = buildPath(segments);
      const container = isContainer(value);
      const entries = container ? entriesOf(value) : [];
      out.push({
        path,
        segments,
        keyLabel: segments.length === 0 ? '$' : String(segments[segments.length - 1]),
        depth: segments.length,
        type: typeOf(value),
        isContainer: container,
        childCount: entries.length,
        preview: preview(value),
      });
      for (const [k, v] of entries) walk(v, [...segments, k]);
    };
    if (this.hasData) walk(this.data, []);
    return out;
  }

  _find(path) {
    return this._allNodes().find((n) => n.path === path) || null;
  }

  _emit() {
    if (this.onChange) this.onChange(this);
  }

  _render() {
    if (this.containerEl && typeof document !== 'undefined') this._paint();
    this._emit();
  }

  _paint() {
    const host = this.containerEl;
    const rows = this.getVisibleRows();
    const focusedPath = document.activeElement?.closest?.('[data-path]')?.dataset.path;
    host.textContent = '';
    if (!rows.length) {
      const empty = document.createElement('p');
      empty.className = 'jt-empty';
      empty.textContent = this.hasData ? 'No keys match this filter.' : 'Paste a project payload to explore it.';
      host.appendChild(empty);
      return;
    }
    const q = this.query;
    const tabPath = rows.some((r) => r.path === focusedPath) ? focusedPath
      : rows.some((r) => r.path === this.selected) ? this.selected : rows[0].path;
    rows.forEach((row, idx) => {
      const el = document.createElement('div');
      el.className = 'jt-row' + (row.match ? ' match' : '') + (row.selected ? ' selected' : '');
      el.setAttribute('role', 'treeitem');
      el.setAttribute('aria-level', String(row.depth + 1));
      el.setAttribute('aria-posinset', String(idx + 1));
      el.setAttribute('aria-setsize', String(rows.length));
      if (row.isContainer && row.childCount > 0) el.setAttribute('aria-expanded', String(row.expanded));
      el.setAttribute('aria-selected', String(row.selected));
      el.dataset.path = row.path;
      el.tabIndex = row.path === tabPath ? 0 : -1;
      el.style.setProperty('--depth', String(row.depth));

      const twisty = document.createElement('span');
      twisty.className = 'jt-twisty';
      twisty.setAttribute('aria-hidden', 'true');
      twisty.dataset.toggle = row.isContainer && row.childCount > 0 ? '1' : '';
      twisty.textContent = row.isContainer && row.childCount > 0 ? (row.expanded ? '\u25be' : '\u25b8') : '';
      el.appendChild(twisty);

      const key = document.createElement('span');
      key.className = 'jt-key';
      appendHighlighted(key, row.depth === 0 ? 'root' : row.key, row.depth === 0 ? '' : q);
      el.appendChild(key);
      el.appendChild(document.createTextNode(' '));

      const val = document.createElement('span');
      val.className = 'jt-val jt-' + (row.isContainer ? 'summary' : row.type);
      val.textContent = row.preview;
      el.appendChild(val);

      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = 'copy-pill';
      pill.tabIndex = -1;
      pill.dataset.copy = row.path;
      pill.setAttribute('aria-label', 'Copy JSONPath of ' + row.path);
      pill.textContent = row.path.length > 34 ? '\u2026' + row.path.slice(-33) : row.path;
      el.appendChild(pill);

      host.appendChild(el);
    });
    if (focusedPath) {
      const again = [...host.querySelectorAll('[data-path]')].find((e) => e.dataset.path === focusedPath);
      if (again) again.focus({ preventScroll: true });
    }
  }
}

function appendHighlighted(parent, text, query) {
  const t = String(text);
  if (!query) {
    parent.textContent = t;
    return;
  }
  const lower = t.toLowerCase();
  let from = 0;
  let at = lower.indexOf(query, from);
  while (at !== -1) {
    if (at > from) parent.appendChild(document.createTextNode(t.slice(from, at)));
    const mark = document.createElement('mark');
    mark.textContent = t.slice(at, at + query.length);
    parent.appendChild(mark);
    from = at + query.length;
    at = lower.indexOf(query, from);
  }
  if (from < t.length) parent.appendChild(document.createTextNode(t.slice(from)));
}

export const SAMPLES = {
  brief: {
    label: 'Project brief AS-2026-114',
    json: {
      projectCode: 'AS-2026-114',
      title: 'Lumen Outdoor rebrand and storefront',
      kickoff: '2027-01-12',
      retainer: true,
      budget: 48500,
      client: {
        name: 'Lumen Outdoor Co.',
        contact: 'Mira Okafor',
        email: 'mira@lumen-outdoor.example',
        studios: [
          { label: 'Lead studio', office: 'Lisbon', timezone: 'UTC+0', primary: true },
          { label: 'Support pod', office: 'Singapore', timezone: 'UTC+8', primary: false },
        ],
      },
      deliverables: [
        { asset: 'brand-guidelines.pdf', phase: 'Identity', hours: 60, owners: ['art-direction', 'copy'] },
        { asset: 'storefront-prototype', phase: 'Web', hours: 140, owners: ['design', 'frontend'] },
        { asset: 'launch-film-30s', phase: 'Motion', hours: 52, owners: [] },
      ],
      billing: { schedule: 'milestone', deposit: 0.3, invoiceId: null, terms: { net: 21, currency: 'EUR' } },
      stakeholders: ['brand lead', 'e-commerce lead'],
      'review notes': 'Keep the palette warm, avoid stock photography.',
      legalHold: null,
    },
  },
  invoice: {
    label: 'Retainer invoice feed',
    json: {
      invoice: 'INV-7309',
      period: { from: '2026-12-01', to: '2026-12-31' },
      lines: [
        {
          team: 'Motion',
          rate: 95,
          entries: [
            { day: '2026-12-04', hours: 6.5, billable: true },
            { day: '2026-12-05', hours: 3, billable: false },
          ],
        },
        {
          team: 'Frontend',
          rate: 110,
          entries: [{ day: '2026-12-09', hours: 8, billable: true }],
        },
      ],
      totals: { billableHours: 14.5, tax: { vat: 0.2, reverseCharge: false }, due: 1632.5 },
    },
  },
  review: {
    label: 'Client review webhook',
    json: {
      event: 'review.requested',
      project: { code: 'AS-2026-114', phase: 'Web', 'round number': 2 },
      reviewers: [
        { name: 'Mira Okafor', role: 'brand lead', approved: false, comments: [{ frame: 14, text: 'Logo lockup feels tight' }] },
        { name: 'Jonas Weber', role: 'e-commerce lead', approved: true, comments: [] },
      ],
      deadline: { date: '2027-01-20', hardStop: false },
      signature: 'sha256=c0ffee42',
    },
  },
};

// ---------------------------------------------------------------- browser
if (typeof document !== 'undefined' && document.getElementById('treeOutput')) {
  const $ = (id) => document.getElementById(id);
  const jsonInput = $('jsonInput');
  const searchInput = $('searchInput');
  const treeOutput = $('treeOutput');
  const errorBanner = $('errorBanner');
  const status = $('status');
  const live = $('liveRegion');
  const pathValue = $('pathValue');
  const sampleSelect = $('sampleSelect');

  for (const [id, s] of Object.entries(SAMPLES)) {
    const o = document.createElement('option');
    o.value = id;
    o.textContent = s.label;
    sampleSelect.appendChild(o);
  }

  const tree = new AgencyStudioJsonTree(treeOutput, {
    onChange(t) {
      pathValue.textContent = t.selected;
      if (t.error) {
        errorBanner.hidden = false;
        errorBanner.textContent = 'Invalid JSON: ' + t.error + ' (showing the last valid tree)';
        jsonInput.setAttribute('aria-invalid', 'true');
      } else {
        errorBanner.hidden = true;
        jsonInput.removeAttribute('aria-invalid');
      }
      if (t.hasData) {
        const total = countNodes(t.data);
        const rows = t.getVisibleRows().length;
        status.textContent = t.query
          ? `${t.getMatches().length} key match${t.getMatches().length === 1 ? '' : 'es'} for "${t.query}", ${rows} rows shown`
          : `${total} nodes, ${rows} rows shown`;
      } else {
        status.textContent = 'No data';
      }
    },
  });

  const announce = (msg) => {
    live.textContent = '';
    requestAnimationFrame(() => { live.textContent = msg; });
  };

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch { ok = false; }
      ta.remove();
      return ok;
    }
  }

  async function copyPath(path) {
    const ok = await copyText(path);
    announce(ok ? `Copied ${path}` : `Could not copy ${path}`);
    const toast = $('copyToast');
    toast.textContent = ok ? `Copied ${path}` : 'Copy failed';
    toast.classList.add('show');
    clearTimeout(copyPath.t);
    copyPath.t = setTimeout(() => toast.classList.remove('show'), 1800);
  }

  function loadSample(id) {
    jsonInput.value = JSON.stringify(SAMPLES[id].json, null, 2);
    tree.parseAndRender(jsonInput.value);
    if (searchInput.value) tree.filterKeys(searchInput.value);
  }

  const focusRow = (path) => {
    const el = [...treeOutput.querySelectorAll('[data-path]')].find((e) => e.dataset.path === path);
    if (el) {
      treeOutput.querySelectorAll('[tabindex="0"]').forEach((n) => { n.tabIndex = -1; });
      el.tabIndex = 0;
      el.focus();
    }
  };

  treeOutput.addEventListener('click', (e) => {
    const pill = e.target.closest('[data-copy]');
    if (pill) {
      tree.select(pill.dataset.copy);
      copyPath(pill.dataset.copy);
      return;
    }
    const row = e.target.closest('[data-path]');
    if (!row) return;
    const path = row.dataset.path;
    if (e.target.closest('[data-toggle="1"]')) tree.toggleNode(path);
    tree.select(path);
    focusRow(path);
  });

  treeOutput.addEventListener('keydown', (e) => {
    const row = e.target.closest?.('[data-path]');
    if (!row || e.target !== row) return;
    const rows = tree.getVisibleRows();
    const i = rows.findIndex((r) => r.path === row.dataset.path);
    if (i < 0) return;
    const cur = rows[i];
    let target = null;
    switch (e.key) {
      case 'ArrowDown': target = rows[Math.min(i + 1, rows.length - 1)].path; break;
      case 'ArrowUp': target = rows[Math.max(i - 1, 0)].path; break;
      case 'Home': target = rows[0].path; break;
      case 'End': target = rows[rows.length - 1].path; break;
      case 'ArrowRight':
        e.preventDefault();
        if (cur.isContainer && cur.childCount > 0 && !cur.expanded) { tree.toggleNode(cur.path); focusRow(cur.path); return; }
        if (cur.expanded && rows[i + 1]) target = rows[i + 1].path;
        if (!target) return;
        break;
      case 'ArrowLeft':
        if (cur.expanded) { tree.toggleNode(cur.path); focusRow(cur.path); }
        else if (cur.depth > 0) {
          for (let j = i - 1; j >= 0; j--) if (rows[j].depth < cur.depth) { target = rows[j].path; break; }
        }
        e.preventDefault();
        if (!target) return;
        break;
      case 'Enter':
      case ' ':
        if (cur.isContainer && cur.childCount > 0) { tree.toggleNode(cur.path); focusRow(cur.path); }
        e.preventDefault();
        return;
      case 'c':
      case 'C':
        if (!e.ctrlKey && !e.metaKey && !e.altKey) { copyPath(cur.path); e.preventDefault(); }
        return;
      default: return;
    }
    e.preventDefault();
    if (target) { tree.select(target); focusRow(target); }
  });

  $('renderBtn').addEventListener('click', () => {
    const res = tree.parseAndRender(jsonInput.value);
    announce(res.ok ? `Tree built with ${res.nodeCount} nodes` : 'Invalid JSON');
    if (res.ok && searchInput.value) tree.filterKeys(searchInput.value);
  });
  $('expandAllBtn').addEventListener('click', () => { tree.expandAll(); announce('All branches unfolded'); });
  $('collapseAllBtn').addEventListener('click', () => { tree.collapseAll(); announce('All branches folded'); });
  $('copyPathBtn').addEventListener('click', () => copyPath(tree.selected));
  $('clearSearchBtn').addEventListener('click', () => { searchInput.value = ''; tree.filterKeys(''); searchInput.focus(); });
  searchInput.addEventListener('input', () => tree.filterKeys(searchInput.value));
  sampleSelect.addEventListener('change', () => loadSample(sampleSelect.value));
  jsonInput.addEventListener('input', () => {
    clearTimeout(jsonInput._t);
    jsonInput._t = setTimeout(() => {
      tree.parseAndRender(jsonInput.value);
      if (searchInput.value) tree.filterKeys(searchInput.value);
    }, 250);
  });

  loadSample('brief');
}

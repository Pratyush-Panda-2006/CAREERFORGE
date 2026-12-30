/* METASPACE world directory: sortable, filterable table with pagination and RFC 4180 CSV export.
   The engine (VrMetaverseHubDataTable and the helpers) has no DOM access so it can be tested with `node --test`. */

export const COLUMNS = [
  { key: 'id', label: 'World ID', type: 'string' },
  { key: 'name', label: 'World', type: 'string' },
  { key: 'category', label: 'Category', type: 'string' },
  { key: 'platform', label: 'Headset', type: 'string' },
  { key: 'users', label: 'Visitors now', type: 'number' },
  { key: 'session', label: 'Avg stay (min)', type: 'number' },
  { key: 'rating', label: 'Comfort', type: 'number' },
  { key: 'latency', label: 'Latency (ms)', type: 'number' },
  { key: 'updated', label: 'Last patched', type: 'date' }
];

export const WORLD_ROWS = [
  { id: 'WLD-2001', name: 'Aurora Atrium', category: 'Art', platform: 'SteamVR', users: 938, session: 25, rating: 4.2, latency: 69, updated: '2026-12-02' },
  { id: 'WLD-2009', name: 'Neon Bazaar', category: 'Art', platform: 'Vision Pro', users: 282, session: 15, rating: 4.2, latency: 23, updated: '2026-12-16' },
  { id: 'WLD-2015', name: 'Orbit Observatory', category: 'Commerce', platform: 'Quest', users: 1438, session: 37, rating: 3.7, latency: 65, updated: '2026-09-17' },
  { id: 'WLD-2022', name: 'Coral Reef Lab', category: 'Education', platform: 'Quest', users: 2438, session: 16, rating: 4.2, latency: 67, updated: '2026-10-29' },
  { id: 'WLD-2033', name: 'Glass Garden', category: 'Commerce', platform: 'Quest', users: 878, session: 9, rating: null, latency: 27, updated: '2026-12-10' },
  { id: 'WLD-2038', name: 'Pixel "Plaza"', category: 'Education', platform: 'WebXR', users: 970, session: 32, rating: 4.2, latency: 32, updated: '2026-10-05' },
  { id: 'WLD-2043', name: 'Skyline Studio', category: 'Gaming', platform: 'Quest', users: null, session: 26, rating: 4.8, latency: 16, updated: '2026-09-17' },
  { id: 'WLD-2054', name: 'Echo Amphitheater', category: 'Education', platform: 'Quest', users: 2348, session: 19, rating: 3.4, latency: 32, updated: '2026-10-29' },
  { id: 'WLD-2058', name: 'Quantum Quay', category: 'Social', platform: 'Pico', users: 1505, session: 51, rating: 4.4, latency: 37, updated: '2026-09-18' },
  { id: 'WLD-2067', name: 'Lumen Library', category: 'Events', platform: 'Pico', users: 201, session: 44, rating: 3.7, latency: 21, updated: '2026-09-07' },
  { id: 'WLD-2074', name: 'Drift Arcade', category: 'Art', platform: 'Quest', users: 1237, session: 28, rating: 4.7, latency: 68, updated: '2026-11-13' },
  { id: 'WLD-2080', name: 'Starlight Lounge', category: 'Education', platform: 'Vision Pro', users: 215, session: 41, rating: 4.5, latency: 34, updated: '2026-12-03' },
  { id: 'WLD-2085', name: 'Mosaic Gallery, East', category: 'Education', platform: 'SteamVR', users: 175, session: 31, rating: 3.2, latency: 70, updated: '2026-09-26' },
  { id: 'WLD-2092', name: 'Cipher Court', category: 'Events', platform: 'Pico', users: 947, session: 19, rating: 4.2, latency: 32, updated: '2026-11-22' },
  { id: 'WLD-2102', name: 'Terra Greenhouse', category: 'Events', platform: 'SteamVR', users: 990, session: 49, rating: 4.4, latency: 46, updated: '2026-09-04' },
  { id: 'WLD-2106', name: 'Nimbus Nexus', category: 'Art', platform: 'Pico', users: 943, session: 37, rating: null, latency: 14, updated: '2026-09-08' },
  { id: 'WLD-2113', name: 'Velvet Cinema', category: 'Art', platform: 'SteamVR', users: 109, session: 55, rating: 4.8, latency: 51, updated: '2026-10-12' },
  { id: 'WLD-2120', name: 'Prism Pavilion', category: 'Art', platform: 'Vision Pro', users: 1646, session: 36, rating: 3.4, latency: 34, updated: '2026-09-14' },
  { id: 'WLD-2129', name: 'Atlas Academy', category: 'Education', platform: 'Pico', users: 200, session: 54, rating: 3.7, latency: 39, updated: '2026-12-08' },
  { id: 'WLD-2137', name: 'Ember Forge', category: 'Events', platform: 'Pico', users: null, session: 21, rating: 4.3, latency: 73, updated: '2026-10-05' },
  { id: 'WLD-2141', name: 'Halo Harbor', category: 'Gaming', platform: 'Vision Pro', users: 1751, session: 15, rating: 4.1, latency: 61, updated: '2026-09-27' },
  { id: 'WLD-2149', name: 'Zenith Summit', category: 'Social', platform: 'Quest', users: 1823, session: 32, rating: 4.4, latency: 72, updated: '2026-12-03' },
  { id: 'WLD-2155', name: 'Mirage Market', category: 'Art', platform: 'Pico', users: 177, session: 25, rating: 4.7, latency: 33, updated: '2026-10-05' },
  { id: 'WLD-2164', name: 'Tidal Temple', category: 'Art', platform: 'SteamVR', users: 2459, session: 15, rating: 3.8, latency: 27, updated: '2026-09-26' },
  { id: 'WLD-2170', name: 'Vector Vault', category: 'Events', platform: 'SteamVR', users: 977, session: 47, rating: 4.5, latency: 31, updated: '2026-11-19' },
  { id: 'WLD-2177', name: 'Solstice Stage', category: 'Commerce', platform: 'Vision Pro', users: 535, session: 46, rating: 3.8, latency: 16, updated: '2026-12-18' },
  { id: 'WLD-2184', name: 'Ivory Institute', category: 'Commerce', platform: 'SteamVR', users: 381, session: 12, rating: null, latency: 65, updated: '2026-10-03' },
  { id: 'WLD-2190', name: 'Cobalt Canyon', category: 'Commerce', platform: 'Vision Pro', users: 460, session: 54, rating: 3.8, latency: 79, updated: '2026-10-09' },
  { id: 'WLD-2199', name: 'Nova Nursery', category: 'Commerce', platform: 'SteamVR', users: 298, session: 45, rating: 3.3, latency: 45, updated: '2026-11-20' },
  { id: 'WLD-2204', name: 'Kinetic Karting', category: 'Events', platform: 'Quest', users: 1705, session: 19, rating: 4.7, latency: 76, updated: '2026-11-05' },
  { id: 'WLD-2213', name: 'Opal Observatory', category: 'Gaming', platform: 'SteamVR', users: 2603, session: 14, rating: 4.9, latency: 55, updated: '2026-09-02' },
  { id: 'WLD-2220', name: 'Rune Reading Room', category: 'Gaming', platform: 'Pico', users: 265, session: 8, rating: 4.5, latency: 70, updated: '2026-11-07' },
  { id: 'WLD-2228', name: 'Silk Sound Hall', category: 'Events', platform: 'WebXR', users: null, session: 56, rating: 3.5, latency: 44, updated: '2026-10-06' },
  { id: 'WLD-2236', name: 'Helix Hangout', category: 'Gaming', platform: 'WebXR', users: 238, session: 45, rating: 4.7, latency: 24, updated: '2026-12-03' },
  { id: 'WLD-2243', name: 'Jade Junction', category: 'Commerce', platform: 'SteamVR', users: 503, session: 16, rating: 3.8, latency: 59, updated: '2026-11-20' },
  { id: 'WLD-2249', name: 'Beacon Boardroom', category: 'Social', platform: 'Quest', users: 108, session: 37, rating: 3.4, latency: 59, updated: '2026-09-10' },
  { id: 'WLD-2255', name: 'Fable Fairground', category: 'Gaming', platform: 'Pico', users: 458, session: 51, rating: 3.6, latency: 38, updated: '2026-09-10' },
  { id: 'WLD-2261', name: 'Lattice Lab', category: 'Gaming', platform: 'Pico', users: 52, session: 42, rating: null, latency: 38, updated: '2026-10-24' },
  { id: 'WLD-2267', name: 'Monarch Museum', category: 'Art', platform: 'Vision Pro', users: 78, session: 22, rating: 3.6, latency: 51, updated: '2026-12-17' },
  { id: 'WLD-2278', name: 'Willow Workshop', category: 'Education', platform: 'Pico', users: 1754, session: 22, rating: 3.4, latency: 23, updated: '2026-10-27' }
];

const COLLATOR = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

export function clampInt(value, min, max) {
  const n = Math.trunc(Number(value));
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

/** Parse YYYY-MM-DD (or a full ISO string) into a UTC timestamp. Returns NaN when it is not a real date. */
export function parseDate(value) {
  if (value instanceof Date) return value.getTime();
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?$/.exec(String(value ?? '').trim());
  if (!m) return NaN;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const t = Date.UTC(y, mo - 1, d);
  const check = new Date(t);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return NaN;
  return t;
}

/** Turn a cell into something comparable for its column type, or null when the cell is empty or invalid. */
export function toSortable(value, type) {
  if (value === null || value === undefined || value === '') return null;
  if (type === 'number') {
    const n = typeof value === 'number' ? value : Number(String(value).replace(/[$,\s]/g, ''));
    return Number.isFinite(n) ? n : null;
  }
  if (type === 'date') {
    const t = parseDate(value);
    return Number.isFinite(t) ? t : null;
  }
  return String(value);
}

/** Comparator for two already-sortable values of the same type (nulls are handled by the caller). */
export function compareValues(a, b, type) {
  if (type === 'number' || type === 'date') return a === b ? 0 : a < b ? -1 : 1;
  return COLLATOR.compare(a, b);
}

/** RFC 4180 field: quote when it holds a comma, a double quote, CR or LF; double any inner quote. */
export function csvEscape(value) {
  const s = value === null || value === undefined ? '' : String(value);
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function stripInternal(row) {
  const { __i, ...rest } = row;
  return rest;
}

export class VrMetaverseHubDataTable {
  constructor(rows = [], columns = COLUMNS, options = {}) {
    this.columns = columns.map((c) => ({ ...c }));
    this.columnMap = new Map(this.columns.map((c) => [c.key, c]));
    this.rows = rows.map((r, i) => ({ ...r, __i: i }));
    this.pageSize = clampInt(options.pageSize ?? 10, 1, 500);
    this.sorts = [];
    this.query = '';
    this._view = null;
  }

  /** Sort by a column. direction: 'asc', 'desc' or 'none' (removes that column from the sort).
      By default this replaces any earlier sort; pass { append: true } to add a lower-priority key. */
  sortBy(column, direction = 'asc', options = {}) {
    if (!this.columnMap.has(column)) throw new RangeError('Unknown column: ' + column);
    const dir = String(direction).toLowerCase();
    if (!['asc', 'desc', 'none'].includes(dir)) throw new RangeError('Direction must be asc, desc or none');
    const rest = this.sorts.filter((s) => s.column !== column);
    if (dir === 'none') {
      this.sorts = options.append ? rest : [];
    } else if (options.append) {
      const known = this.sorts.some((s) => s.column === column);
      this.sorts = known
        ? this.sorts.map((s) => (s.column === column ? { column, direction: dir } : s))
        : [...rest, { column, direction: dir }];
    } else {
      this.sorts = [{ column, direction: dir }];
    }
    this._view = null;
    return this.getSorts();
  }

  /** Header click: asc, then desc, then off for that column. Shift (append) keeps the other sort keys. */
  cycleSort(column, options = {}) {
    if (!this.columnMap.has(column)) throw new RangeError('Unknown column: ' + column);
    const current = this.sorts.find((s) => s.column === column);
    const next = !current ? 'asc' : current.direction === 'asc' ? 'desc' : 'none';
    return this.sortBy(column, next, options);
  }

  clearSort() {
    this.sorts = [];
    this._view = null;
    return this.getSorts();
  }

  getSorts() {
    return this.sorts.map((s, i) => ({ ...s, priority: i + 1 }));
  }

  /** Keep rows that contain every whitespace-separated term (case-insensitive) in any column. */
  filterRows(query = '') {
    this.query = String(query ?? '').trim();
    this._view = null;
    return this.getView().map(stripInternal);
  }

  _matches(row, terms) {
    if (!terms.length) return true;
    const hay = this.columns
      .map((c) => (row[c.key] === null || row[c.key] === undefined ? '' : String(row[c.key])))
      .join('\u0001')
      .toLowerCase();
    return terms.every((t) => hay.includes(t));
  }

  getView() {
    if (this._view) return this._view;
    const terms = this.query.toLowerCase().split(/\s+/).filter(Boolean);
    const kept = this.rows.filter((r) => this._matches(r, terms));
    if (this.sorts.length) {
      const keys = this.sorts.map((s) => ({ ...s, type: this.columnMap.get(s.column).type }));
      kept.sort((ra, rb) => {
        for (const k of keys) {
          const a = toSortable(ra[k.column], k.type);
          const b = toSortable(rb[k.column], k.type);
          if (a === null && b === null) continue;
          if (a === null) return 1; // empty values always sink to the bottom, in either direction
          if (b === null) return -1;
          const c = compareValues(a, b, k.type);
          if (c !== 0) return k.direction === 'desc' ? -c : c;
        }
        return ra.__i - rb.__i; // stable: original order breaks ties
      });
    }
    this._view = kept;
    return kept;
  }

  get totalRows() { return this.rows.length; }
  get filteredCount() { return this.getView().length; }
  get pageCount() { return Math.max(1, Math.ceil(this.filteredCount / this.pageSize)); }

  setPageSize(size) {
    this.pageSize = clampInt(size, 1, 500);
    return this.pageSize;
  }

  /** 1-based page of the current filtered and sorted view. Out-of-range page numbers are clamped. */
  getPage(pageNum = 1) {
    const total = this.filteredCount;
    const pageCount = this.pageCount;
    const page = clampInt(pageNum, 1, pageCount);
    const startIndex = (page - 1) * this.pageSize;
    const rows = this.getView().slice(startIndex, startIndex + this.pageSize).map(stripInternal);
    return {
      page,
      pageCount,
      pageSize: this.pageSize,
      total,
      from: total === 0 ? 0 : startIndex + 1,
      to: startIndex + rows.length,
      rows
    };
  }

  /** CSV of the current filtered and sorted view (every page), CRLF line breaks, header row first. */
  toCsv(options = {}) {
    const source = options.all ? this.rows.map(stripInternal) : this.getView().map(stripInternal);
    const lines = [this.columns.map((c) => csvEscape(c.label)).join(',')];
    for (const row of source) lines.push(this.columns.map((c) => csvEscape(row[c.key])).join(','));
    return lines.join('\r\n') + '\r\n';
  }
}

/* ------------------------------------------------------------------ browser wiring */

function mountDataTable(root, table) {
  const $ = (sel) => root.querySelector(sel);
  const head = $('[data-role="head"]');
  const body = $('[data-role="body"]');
  const search = $('[data-role="search"]');
  const sizeSel = $('[data-role="size"]');
  const info = $('[data-role="info"]');
  const pager = $('[data-role="pager"]');
  const live = $('[data-role="live"]');
  const empty = $('[data-role="empty"]');
  const clearBtn = $('[data-role="clear-sort"]');
  const exportBtn = $('[data-role="export"]');
  let page = 1;
  let searchTimer = null;

  const dateFmt = new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
  const numFmt = new Intl.NumberFormat('en-US');

  function cellText(col, row) {
    const v = row[col.key];
    if (v === null || v === undefined || v === '') return col.key === 'rating' ? 'Not rated' : col.key === 'users' ? 'Offline' : '\u2014';
    if (col.key === 'rating') return Number(v).toFixed(1) + ' / 5';
    if (col.key === 'users') return numFmt.format(v);
    if (col.key === 'session') return String(v) + ' min';
    if (col.key === 'latency') return String(v) + ' ms';
    if (col.type === 'date') return dateFmt.format(parseDate(v));
    return String(v);
  }

  function announce(text) { live.textContent = text; }

  function renderHead() {
    head.textContent = '';
    const tr = document.createElement('tr');
    const sorts = table.getSorts();
    for (const col of table.columns) {
      const th = document.createElement('th');
      th.scope = 'col';
      if (col.type === 'number') th.className = 'num';
      const s = sorts.find((x) => x.column === col.key);
      th.setAttribute('aria-sort', s ? (s.direction === 'asc' ? 'ascending' : 'descending') : 'none');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'wd-sort';
      btn.dataset.col = col.key;
      const label = document.createElement('span');
      label.textContent = col.label;
      const arrow = document.createElement('span');
      arrow.className = 'wd-arrow';
      arrow.setAttribute('aria-hidden', 'true');
      arrow.textContent = s ? (s.direction === 'asc' ? '\u25B2' : '\u25BC') : '\u21C5';
      btn.append(label, arrow);
      if (s && sorts.length > 1) {
        const badge = document.createElement('span');
        badge.className = 'wd-prio';
        badge.textContent = String(s.priority);
        badge.setAttribute('aria-hidden', 'true');
        btn.append(badge);
      }
      btn.setAttribute('aria-label', 'Sort worlds by ' + col.label + (s ? ', currently ' + (s.direction === 'asc' ? 'ascending' : 'descending') + (sorts.length > 1 ? ', priority ' + s.priority : '') : ''));
      th.append(btn);
      tr.append(th);
    }
    head.append(tr);
  }

  function renderBody(result) {
    body.textContent = '';
    for (const row of result.rows) {
      const tr = document.createElement('tr');
      for (const col of table.columns) {
        const td = document.createElement('td');
        const text = cellText(col, row);
        if (col.key === 'category') {
          const chip = document.createElement('span');
          chip.className = 'wd-cat wd-cat-' + String(row.category).replace(/[^A-Za-z]/g, '');
          chip.textContent = text;
          td.append(chip);
        } else {
          td.textContent = text;
        }
        if (col.type === 'number') td.className = 'num';
        if (col.key === 'name') td.classList.add('wd-world');
        if (col.key === 'rating' && (row.rating === null || row.rating === undefined)) td.classList.add('wd-unrated');
        tr.append(td);
      }
      body.append(tr);
    }
    empty.hidden = result.total !== 0;
  }

  function pageButton(label, target, opts = {}) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.dataset.page = String(target);
    if (opts.aria) b.setAttribute('aria-label', opts.aria);
    if (opts.current) b.setAttribute('aria-current', 'page');
    if (opts.disabled) b.disabled = true;
    return b;
  }

  function pageWindow(current, count) {
    const out = [];
    const add = (n) => { if (!out.includes(n)) out.push(n); };
    add(1);
    for (let n = current - 1; n <= current + 1; n++) if (n > 1 && n < count) add(n);
    if (count > 1) add(count);
    return out.sort((a, b) => a - b);
  }

  function renderPager(result) {
    pager.textContent = '';
    pager.append(pageButton('Prev', result.page - 1, { disabled: result.page <= 1, aria: 'Previous page' }));
    let last = 0;
    for (const n of pageWindow(result.page, result.pageCount)) {
      if (n - last > 1) {
        const gap = document.createElement('span');
        gap.className = 'wd-gap';
        gap.textContent = '\u2026';
        gap.setAttribute('aria-hidden', 'true');
        pager.append(gap);
      }
      pager.append(pageButton(String(n), n, { current: n === result.page, aria: 'Page ' + n }));
      last = n;
    }
    pager.append(pageButton('Next', result.page + 1, { disabled: result.page >= result.pageCount, aria: 'Next page' }));
  }

  function render(message) {
    const result = table.getPage(page);
    page = result.page;
    renderHead();
    renderBody(result);
    renderPager(result);
    info.textContent = result.total === 0
      ? 'No worlds match.'
      : 'Showing ' + result.from + '\u2013' + result.to + ' of ' + result.total + (result.total !== table.totalRows ? ' (filtered from ' + table.totalRows + ')' : '') + ' worlds';
    clearBtn.disabled = table.getSorts().length === 0;
    exportBtn.textContent = 'Export CSV (' + result.total + ')';
    exportBtn.disabled = result.total === 0;
    announce(message || info.textContent);
  }

  function sortSummary() {
    const s = table.getSorts();
    if (!s.length) return 'Sorting reset. Directory order.';
    return 'Sorted by ' + s.map((x) => table.columnMap.get(x.column).label + ' ' + (x.direction === 'asc' ? 'ascending' : 'descending')).join(', then ') + '.';
  }

  head.addEventListener('click', (e) => {
    const btn = e.target.closest('.wd-sort');
    if (!btn) return;
    table.cycleSort(btn.dataset.col, { append: e.shiftKey });
    page = 1;
    render(sortSummary());
    const again = head.querySelector('.wd-sort[data-col="' + btn.dataset.col + '"]');
    if (again) again.focus();
  });

  clearBtn.addEventListener('click', () => {
    table.clearSort();
    page = 1;
    render(sortSummary());
  });

  search.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      table.filterRows(search.value);
      page = 1;
      render();
    }, 120);
  });
  search.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && search.value) {
      search.value = '';
      clearTimeout(searchTimer);
      table.filterRows('');
      page = 1;
      render();
    }
  });

  sizeSel.addEventListener('change', () => {
    table.setPageSize(sizeSel.value);
    page = 1;
    render();
  });

  pager.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-page]');
    if (!b || b.disabled) return;
    const stepButton = b.textContent === 'Prev' || b.textContent === 'Next';
    const label = b.getAttribute('aria-label');
    page = Number(b.dataset.page);
    render();
    const target = stepButton
      ? Array.from(pager.querySelectorAll('button')).find((x) => !x.disabled && x.getAttribute('aria-label') === label)
      : pager.querySelector('[aria-current="page"]');
    if (target) target.focus();
  });

  exportBtn.addEventListener('click', () => {
    const csv = table.toCsv();
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'metaspace-worlds.csv';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    announce('Exported ' + table.filteredCount + ' worlds to metaspace-worlds.csv.');
  });

  sizeSel.value = String(table.pageSize);
  render();
  return { table, render };
}

if (typeof document !== 'undefined') {
  const root = document.querySelector('[data-data-table]');
  if (root) {
    const table = new VrMetaverseHubDataTable(WORLD_ROWS, COLUMNS, { pageSize: 10 });
    mountDataTable(root, table);
    window.VrMetaverseHubDataTable = table;
  }
}

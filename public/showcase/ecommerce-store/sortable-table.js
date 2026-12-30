/* Nexus Store: sortable, filterable catalogue table with pagination and RFC 4180 CSV export.
   The engine (EcommerceStoreDataTable and the helpers) has no DOM access so it can be tested with `node --test`. */

export const COLUMNS = [
  { key: 'sku', label: 'SKU', type: 'string' },
  { key: 'name', label: 'Product', type: 'string' },
  { key: 'category', label: 'Category', type: 'string' },
  { key: 'price', label: 'Price (USD)', type: 'number' },
  { key: 'stock', label: 'In stock', type: 'number' },
  { key: 'rating', label: 'Rating', type: 'number' },
  { key: 'added', label: 'Listed on', type: 'date' }
];

export const SAMPLE_ROWS = [
  { sku: 'KB-0101', name: 'Aurora 75 Keyboard', category: 'Keyboards', price: 149, stock: 42, rating: 4.8, added: '2026-03-14' },
  { sku: 'KB-0102', name: 'Aurora 75 "Frost" Keyboard, white', category: 'Keyboards', price: 159, stock: 18, rating: 4.7, added: '2026-06-02' },
  { sku: 'KB-0110', name: 'Forge 65 Hot-swap Board', category: 'Keyboards', price: 119.5, stock: 0, rating: 4.4, added: '2025-11-21' },
  { sku: 'KB-0204', name: 'Nimbus Low-profile Board', category: 'Keyboards', price: 99, stock: 63, rating: 4.1, added: '2026-01-09' },
  { sku: 'KB-0310', name: 'Vertex Split Ergo Board', category: 'Keyboards', price: 219, stock: 7, rating: null, added: '2026-12-01' },
  { sku: 'MS-0201', name: 'Pulse Wireless Mouse', category: 'Mice', price: 59, stock: 120, rating: 4.5, added: '2025-09-30' },
  { sku: 'MS-0202', name: 'Pulse Pro 8K Mouse', category: 'Mice', price: 89, stock: 55, rating: 4.6, added: '2026-02-17' },
  { sku: 'MS-0305', name: 'Glide Ambidextrous Mouse', category: 'Mice', price: 49.99, stock: 80, rating: 4.0, added: '2025-12-05' },
  { sku: 'MS-0410', name: 'Trackball Orbit', category: 'Mice', price: 79, stock: 12, rating: 4.3, added: '2026-07-22' },
  { sku: 'AU-0301', name: 'Halo Studio Headphones', category: 'Audio', price: 249, stock: 25, rating: 4.9, added: '2026-04-08' },
  { sku: 'AU-0302', name: 'Halo Lite Earbuds', category: 'Audio', price: 79, stock: 140, rating: 4.2, added: '2026-05-19' },
  { sku: 'AU-0415', name: 'Echo Desk Speaker, pair', category: 'Audio', price: 129, stock: 31, rating: 4.4, added: '2026-08-03' },
  { sku: 'AU-0520', name: 'Reed USB Microphone', category: 'Audio', price: 99, stock: 0, rating: 4.6, added: '2025-10-12' },
  { sku: 'AU-0610', name: 'Mixer Dock One', category: 'Audio', price: 189, stock: 9, rating: null, added: '2026-11-18' },
  { sku: 'DS-0401', name: 'Lumen 27 QHD Monitor', category: 'Displays', price: 329, stock: 14, rating: 4.7, added: '2026-02-01' },
  { sku: 'DS-0402', name: 'Lumen 34 Ultrawide', category: 'Displays', price: 599, stock: 6, rating: 4.8, added: '2026-09-14' },
  { sku: 'DS-0510', name: 'Slate 15 Portable Screen', category: 'Displays', price: 169, stock: 38, rating: 4.1, added: '2025-12-28' },
  { sku: 'DS-0611', name: 'Prism 4K Studio Display', category: 'Displays', price: 899, stock: 3, rating: 4.9, added: '2026-10-06' },
  { sku: 'CH-0501', name: 'Volt 100W GaN Charger', category: 'Power', price: 45, stock: 210, rating: 4.7, added: '2025-08-15' },
  { sku: 'CH-0502', name: 'Volt 65W Travel Charger', category: 'Power', price: 35, stock: 175, rating: 4.5, added: '2025-08-15' },
  { sku: 'CH-0610', name: 'Tower 10-port USB Hub', category: 'Power', price: 69, stock: 44, rating: 4.0, added: '2026-03-30' },
  { sku: 'CH-0720', name: 'Ember Magnetic Power Bank', category: 'Power', price: 54.5, stock: 0, rating: 3.9, added: '2026-01-26' },
  { sku: 'CB-0601', name: 'Braid USB-C Cable 2 m', category: 'Cables', price: 19, stock: 480, rating: 4.6, added: '2025-07-04' },
  { sku: 'CB-0602', name: 'Braid USB-C Cable 0.5 m', category: 'Cables', price: 12, stock: 520, rating: 4.5, added: '2025-07-04' },
  { sku: 'CB-0710', name: 'Coil Thunderbolt 4 Cable', category: 'Cables', price: 39, stock: 66, rating: 4.3, added: '2026-04-27' },
  { sku: 'CB-0815', name: 'Flat HDMI 2.1 Cable', category: 'Cables', price: 24.99, stock: 92, rating: 4.2, added: '2026-06-18' },
  { sku: 'ST-0701', name: 'Dock Pro 12-in-1', category: 'Docks', price: 199, stock: 21, rating: 4.4, added: '2026-05-05' },
  { sku: 'ST-0702', name: 'Dock Mini 6-in-1', category: 'Docks', price: 89, stock: 58, rating: 4.1, added: '2026-05-05' },
  { sku: 'ST-0810', name: 'Stand Riser Aluminium', category: 'Docks', price: 65, stock: 33, rating: null, added: '2026-12-10' },
  { sku: 'WC-0801', name: 'Lens 4K Webcam', category: 'Cameras', price: 129, stock: 47, rating: 4.3, added: '2026-02-24' },
  { sku: 'WC-0802', name: 'Lens Pro AI Webcam', category: 'Cameras', price: 179, stock: 16, rating: 4.6, added: '2026-09-02' },
  { sku: 'WC-0910', name: 'Ring Light Clip-on', category: 'Cameras', price: 29, stock: 150, rating: 3.8, added: '2025-09-09' },
  { sku: 'DK-0901', name: 'Desk Mat XL, felt', category: 'Desk', price: 39, stock: 99, rating: 4.7, added: '2025-10-30' },
  { sku: 'DK-0902', name: 'Desk Mat XL, vegan leather', category: 'Desk', price: 49, stock: 61, rating: 4.5, added: '2026-03-03' },
  { sku: 'DK-1010', name: 'Cable Tray Under-desk', category: 'Desk', price: 22, stock: 0, rating: 4.0, added: '2025-11-02' },
  { sku: 'DK-1120', name: 'Monitor Light Bar', category: 'Desk', price: 59, stock: 72, rating: 4.4, added: '2026-07-11' },
  { sku: 'GM-1101', name: 'Arena Gamepad', category: 'Gaming', price: 64, stock: 85, rating: 4.2, added: '2026-01-15' },
  { sku: 'GM-1102', name: 'Arena Elite Gamepad', category: 'Gaming', price: 129, stock: 20, rating: 4.7, added: '2026-08-21' },
  { sku: 'GM-1210', name: 'Racer Wheel Clamp Mount', category: 'Gaming', price: 74, stock: 11, rating: 3.7, added: '2025-12-19' },
  { sku: 'GM-1320', name: 'Capture Card 4K60', category: 'Gaming', price: 159, stock: 27, rating: 4.5, added: '2026-06-30' }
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

/** Turn a cell into something comparable for its column type, or null when the cell is empty/invalid. */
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

export class EcommerceStoreDataTable {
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
      const existing = this.sorts.findIndex((s) => s.column === column);
      if (existing >= 0) {
        this.sorts = this.sorts.map((s) => (s.column === column ? { column, direction: dir } : s));
      } else {
        this.sorts = [...rest, { column, direction: dir }];
      }
    } else {
      this.sorts = [{ column, direction: dir }];
    }
    this._view = null;
    return this.getSorts();
  }

  /** Header click: asc -> desc -> off for that column. Shift (append) keeps the other sort keys. */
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
    const hay = this.columns.map((c) => (row[c.key] === null || row[c.key] === undefined ? '' : String(row[c.key]))).join('\u0001').toLowerCase();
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

function stripInternal(row) {
  const { __i, ...rest } = row;
  return rest;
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

  const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
  const dateFmt = new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });

  function cellText(col, row) {
    const v = row[col.key];
    if (v === null || v === undefined || v === '') return '\u2014';
    if (col.key === 'price') return money.format(v);
    if (col.key === 'rating') return Number(v).toFixed(1);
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
      btn.className = 'dt-sort';
      btn.dataset.col = col.key;
      const label = document.createElement('span');
      label.textContent = col.label;
      const arrow = document.createElement('span');
      arrow.className = 'dt-arrow';
      arrow.setAttribute('aria-hidden', 'true');
      arrow.textContent = s ? (s.direction === 'asc' ? '\u25B2' : '\u25BC') : '\u21C5';
      btn.append(label, arrow);
      if (s && sorts.length > 1) {
        const badge = document.createElement('span');
        badge.className = 'dt-prio';
        badge.textContent = String(s.priority);
        badge.setAttribute('aria-hidden', 'true');
        btn.append(badge);
      }
      btn.setAttribute('aria-label', 'Sort by ' + col.label + (s ? ', currently ' + (s.direction === 'asc' ? 'ascending' : 'descending') + (sorts.length > 1 ? ', priority ' + s.priority : '') : ''));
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
        td.textContent = cellText(col, row);
        if (col.type === 'number') td.className = 'num';
        if (col.key === 'stock' && row.stock === 0) td.classList.add('dt-out');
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
    pager.append(pageButton('Previous', result.page - 1, { disabled: result.page <= 1, aria: 'Previous page' }));
    let last = 0;
    for (const n of pageWindow(result.page, result.pageCount)) {
      if (n - last > 1) {
        const gap = document.createElement('span');
        gap.className = 'dt-gap';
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
      ? 'No products match.'
      : 'Showing ' + result.from + '\u2013' + result.to + ' of ' + result.total + (result.total !== table.totalRows ? ' (filtered from ' + table.totalRows + ')' : '') + ' products';
    const sorts = table.getSorts();
    clearBtn.disabled = sorts.length === 0;
    exportBtn.textContent = 'Export CSV (' + result.total + ')';
    exportBtn.disabled = result.total === 0;
    announce(message || info.textContent);
  }

  function sortSummary() {
    const s = table.getSorts();
    if (!s.length) return 'Sorting cleared. Original order.';
    return 'Sorted by ' + s.map((x) => table.columnMap.get(x.column).label + ' ' + (x.direction === 'asc' ? 'ascending' : 'descending')).join(', then ') + '.';
  }

  head.addEventListener('click', (e) => {
    const btn = e.target.closest('.dt-sort');
    if (!btn) return;
    table.cycleSort(btn.dataset.col, { append: e.shiftKey });
    page = 1;
    render(sortSummary());
    const again = head.querySelector('.dt-sort[data-col="' + btn.dataset.col + '"]');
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
    const wasPrevNext = b.textContent === 'Previous' || b.textContent === 'Next';
    page = Number(b.dataset.page);
    render();
    const target = wasPrevNext ? pager.querySelector('button:not(:disabled)[aria-label="' + b.getAttribute('aria-label') + '"]') : pager.querySelector('[aria-current="page"]');
    if (target) target.focus();
  });

  exportBtn.addEventListener('click', () => {
    const csv = table.toCsv();
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'nexus-store-products.csv';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    announce('Exported ' + table.filteredCount + ' products to nexus-store-products.csv.');
  });

  sizeSel.value = String(table.pageSize);
  render();
  return { table, render };
}

if (typeof document !== 'undefined') {
  const root = document.querySelector('[data-data-table]');
  if (root) {
    const table = new EcommerceStoreDataTable(SAMPLE_ROWS, COLUMNS, { pageSize: 10 });
    mountDataTable(root, table);
    window.EcommerceStoreDataTable = table;
  }
}

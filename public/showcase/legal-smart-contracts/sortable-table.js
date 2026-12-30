/* LEX-ESCROW: sortable, filterable contract register with pagination and RFC 4180 CSV export.
   The engine (LegalSmartContractsDataTable and the helpers) has no DOM access so it can be tested with `node --test`. */

export const COLUMNS = [
  { key: 'ref', label: 'Contract ID', type: 'string' },
  { key: 'title', label: 'Agreement', type: 'string' },
  { key: 'kind', label: 'Type', type: 'string' },
  { key: 'value', label: 'Escrow value (USD)', type: 'number' },
  { key: 'open', label: 'Open milestones', type: 'number' },
  { key: 'risk', label: 'Risk score', type: 'number' },
  { key: 'signed', label: 'Signed on', type: 'date' }
];

export const SAMPLE_ROWS = [
  { ref: 'LX-1001', title: 'Harbor Point Commercial Lease', kind: 'Lease', value: 480000, open: 4, risk: 32, signed: '2026-02-11' },
  { ref: 'LX-1002', title: 'Harbor Point Lease, "Annex B" amendment', kind: 'Lease', value: 62500, open: 1, risk: 41, signed: '2026-06-19' },
  { ref: 'LX-1010', title: 'Cedar Row Residential Sublease', kind: 'Lease', value: 18400, open: 0, risk: 12, signed: '2025-10-03' },
  { ref: 'LX-1104', title: 'Northwind Logistics Master Services', kind: 'Services', value: 240000, open: 6, risk: 58, signed: '2026-01-27' },
  { ref: 'LX-1110', title: 'Northwind SLA Addendum, tier 2', kind: 'Services', value: 36000, open: 2, risk: null, signed: '2026-12-02' },
  { ref: 'LX-1201', title: 'Quill & Rowe Retainer', kind: 'Services', value: 54000, open: 3, risk: 27, signed: '2025-09-14' },
  { ref: 'LX-1202', title: 'Quill & Rowe Litigation Hold Fee', kind: 'Services', value: 9800, open: 0, risk: 18, signed: '2026-03-08' },
  { ref: 'LX-1305', title: 'Atlas Freight Carriage Agreement', kind: 'Supply', value: 310000, open: 5, risk: 66, signed: '2026-04-21' },
  { ref: 'LX-1310', title: 'Atlas Freight Fuel Surcharge Rider', kind: 'Supply', value: 22750.5, open: 1, risk: 49, signed: '2026-08-05' },
  { ref: 'LX-1401', title: 'Verdant Farms Offtake Contract', kind: 'Supply', value: 128000, open: 7, risk: 74, signed: '2025-11-30' },
  { ref: 'LX-1402', title: 'Verdant Farms Quality Escrow', kind: 'Supply', value: 45000, open: 2, risk: 38, signed: '2026-05-16' },
  { ref: 'LX-1520', title: 'Brightline Software Licence', kind: 'Licence', value: 96000, open: 0, risk: 21, signed: '2026-02-24' },
  { ref: 'LX-1521', title: 'Brightline Source Code Escrow', kind: 'Licence', value: 150000, open: 3, risk: 55, signed: '2026-02-24' },
  { ref: 'LX-1610', title: 'Maple Court Patent Licence', kind: 'Licence', value: 275000, open: 8, risk: 83, signed: '2026-09-09' },
  { ref: 'LX-1611', title: 'Maple Court Royalty Audit Letter', kind: 'Licence', value: 12000, open: 1, risk: null, signed: '2026-12-11' },
  { ref: 'LX-1701', title: 'Solstice Energy Power Purchase', kind: 'Energy', value: 890000, open: 9, risk: 71, signed: '2025-12-12' },
  { ref: 'LX-1702', title: 'Solstice Grid Connection Deed', kind: 'Energy', value: 205000, open: 4, risk: 62, signed: '2026-07-01' },
  { ref: 'LX-1710', title: 'Solstice Carbon Credit Transfer', kind: 'Energy', value: 73400, open: 2, risk: 44, signed: '2026-10-20' },
  { ref: 'LX-1801', title: 'Ridgeback Joint Venture Deed', kind: 'Venture', value: 1250000, open: 11, risk: 88, signed: '2026-03-30' },
  { ref: 'LX-1802', title: 'Ridgeback Shareholder Lock-up', kind: 'Venture', value: 600000, open: 5, risk: 79, signed: '2026-03-30' },
  { ref: 'LX-1810', title: 'Ridgeback Exit Option Letter', kind: 'Venture', value: 340000, open: 3, risk: 64, signed: '2026-11-04' },
  { ref: 'LX-1901', title: 'Pinecrest Employment Agreement', kind: 'Employment', value: 8500, open: 0, risk: 9, signed: '2025-08-18' },
  { ref: 'LX-1902', title: 'Pinecrest Non-compete Rider', kind: 'Employment', value: 4200, open: 1, risk: 36, signed: '2025-08-18' },
  { ref: 'LX-1910', title: 'Pinecrest Equity Vesting Plan', kind: 'Employment', value: 52000, open: 4, risk: 47, signed: '2026-01-12' },
  { ref: 'LX-2001', title: 'Lumen Health Data Sharing Pact', kind: 'Data', value: 67000, open: 2, risk: 69, signed: '2026-06-27' },
  { ref: 'LX-2002', title: 'Lumen Health Breach Notice Terms', kind: 'Data', value: 15500, open: 0, risk: 52, signed: '2026-06-27' },
  { ref: 'LX-2010', title: 'Orchid Cloud Processing Addendum', kind: 'Data', value: 31000, open: 1, risk: 33, signed: '2025-12-29' },
  { ref: 'LX-2101', title: 'Tidewater Marina Berth Charter', kind: 'Charter', value: 41800, open: 2, risk: 25, signed: '2026-04-02' },
  { ref: 'LX-2102', title: 'Tidewater Dry-dock Service Order', kind: 'Charter', value: 28900, open: 0, risk: 16, signed: '2025-10-25' },
  { ref: 'LX-2110', title: 'Tidewater Insurance Assignment', kind: 'Charter', value: 19750, open: 1, risk: null, signed: '2026-12-15' },
  { ref: 'LX-2201', title: 'Granite Peak Construction Contract', kind: 'Construction', value: 2150000, open: 14, risk: 91, signed: '2026-05-06' },
  { ref: 'LX-2202', title: 'Granite Peak Retention Bond', kind: 'Construction', value: 215000, open: 6, risk: 76, signed: '2026-05-06' },
  { ref: 'LX-2210', title: 'Granite Peak Variation Order 3', kind: 'Construction', value: 87300, open: 2, risk: 57, signed: '2026-09-23' },
  { ref: 'LX-2301', title: 'Aster Art Consignment Deed', kind: 'Consignment', value: 134000, open: 3, risk: 40, signed: '2026-08-14' },
  { ref: 'LX-2302', title: 'Aster Provenance Warranty', kind: 'Consignment', value: 26000, open: 0, risk: 23, signed: '2026-08-14' },
  { ref: 'LX-2310', title: 'Aster Auction House Mandate', kind: 'Consignment', value: 58000, open: 1, risk: 34, signed: '2025-09-02' },
  { ref: 'LX-2401', title: 'Birchwood Franchise Agreement', kind: 'Franchise', value: 175000, open: 5, risk: 61, signed: '2026-01-05' },
  { ref: 'LX-2402', title: 'Birchwood Territory Rider', kind: 'Franchise', value: 33000, open: 2, risk: 45, signed: '2026-07-17' },
  { ref: 'LX-2410', title: 'Birchwood Renewal Option', kind: 'Franchise', value: 91000, open: 3, risk: 29, signed: '2026-10-12' }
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

export class LegalSmartContractsDataTable {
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

  const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  const dateFmt = new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });

  function cellText(col, row) {
    const v = row[col.key];
    if (v === null || v === undefined || v === '') return '\u2014';
    if (col.key === 'value') return money.format(v);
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
        if (col.key === 'risk' && row.risk >= 75) td.classList.add('dt-out');
        if (col.key === 'open' && row.open === 0) td.classList.add('dt-clear');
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
      ? 'No agreements match.'
      : 'Showing ' + result.from + '\u2013' + result.to + ' of ' + result.total + (result.total !== table.totalRows ? ' (filtered from ' + table.totalRows + ')' : '') + ' agreements';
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
    a.download = 'lex-escrow-contracts.csv';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    announce('Exported ' + table.filteredCount + ' products to lex-escrow-contracts.csv.');
  });

  sizeSel.value = String(table.pageSize);
  render();
  return { table, render };
}

if (typeof document !== 'undefined') {
  const root = document.querySelector('[data-data-table]');
  if (root) {
    const table = new LegalSmartContractsDataTable(SAMPLE_ROWS, COLUMNS, { pageSize: 10 });
    mountDataTable(root, table);
    window.LegalSmartContractsDataTable = table;
  }
}

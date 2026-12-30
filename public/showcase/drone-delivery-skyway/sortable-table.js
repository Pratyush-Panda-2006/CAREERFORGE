/* Skyway Express: sortable, filterable flight manifest with pagination and RFC 4180 CSV export.
   The engine (DroneDeliverySkywayDataTable and the helpers) has no DOM access so it can be tested with `node --test`. */

export const COLUMNS = [
  { key: 'flight', label: 'Flight', type: 'string' },
  { key: 'drone', label: 'Airframe', type: 'string' },
  { key: 'corridor', label: 'Corridor', type: 'string' },
  { key: 'payload', label: 'Payload (kg)', type: 'number' },
  { key: 'battery', label: 'Landing battery (%)', type: 'number' },
  { key: 'distance', label: 'Distance (km)', type: 'number' },
  { key: 'launched', label: 'Launched', type: 'date' }
];

export const SAMPLE_ROWS = [
  { flight: 'SW-1001', drone: 'Kestrel K2', corridor: 'Harbor Ridge to Old Market', payload: 1.2, battery: 61, distance: 4.8, launched: '2026-11-02' },
  { flight: 'SW-1002', drone: 'Kestrel K2', corridor: 'Harbor Ridge to Old Market', payload: 0.8, battery: 58, distance: 4.8, launched: '2026-11-02' },
  { flight: 'SW-1003', drone: 'Kestrel K2', corridor: 'Old Market to Pier 9, north leg', payload: 2.1, battery: 47, distance: 6.3, launched: '2026-11-03' },
  { flight: 'SW-1010', drone: 'Osprey O4', corridor: 'Clinic Row, "Priority" lane', payload: 3.4, battery: 52, distance: 9.1, launched: '2026-11-03' },
  { flight: 'SW-1011', drone: 'Osprey O4', corridor: 'Clinic Row, "Priority" lane', payload: 2.9, battery: 49, distance: 9.1, launched: '2026-11-04' },
  { flight: 'SW-1012', drone: 'Osprey O4', corridor: 'Westgate to University Quad', payload: 4.0, battery: 38, distance: 11.7, launched: '2026-11-05' },
  { flight: 'SW-1020', drone: 'Swift S1', corridor: 'Pier 9 to Lighthouse Point', payload: 0.5, battery: 72, distance: 3.2, launched: '2026-11-05' },
  { flight: 'SW-1021', drone: 'Swift S1', corridor: 'Pier 9 to Lighthouse Point', payload: 0.6, battery: 70, distance: 3.2, launched: '2026-11-06' },
  { flight: 'SW-1022', drone: 'Swift S1', corridor: 'Lighthouse Point loop', payload: 0.4, battery: 81, distance: 2.4, launched: '2026-11-06' },
  { flight: 'SW-1030', drone: 'Heron H8', corridor: 'Freight yard to Ridgeway depot', payload: 12.5, battery: 29, distance: 14.6, launched: '2026-11-07' },
  { flight: 'SW-1031', drone: 'Heron H8', corridor: 'Freight yard to Ridgeway depot', payload: 14, battery: 24, distance: 14.6, launched: '2026-11-08' },
  { flight: 'SW-1032', drone: 'Heron H8', corridor: 'Ridgeway depot to Quarry Hill', payload: 9.8, battery: 33, distance: 12.2, launched: '2026-11-09' },
  { flight: 'SW-1040', drone: 'Kestrel K2', corridor: 'Westgate to University Quad', payload: 1.7, battery: 44, distance: 11.7, launched: '2026-11-10' },
  { flight: 'SW-1041', drone: 'Kestrel K2', corridor: 'University Quad to Library Square', payload: 1.1, battery: 68, distance: 2.9, launched: '2026-11-10' },
  { flight: 'SW-1042', drone: 'Kestrel K2', corridor: 'Library Square to Old Market', payload: 1.4, battery: 63, distance: 5.2, launched: '2026-11-11' },
  { flight: 'SW-1050', drone: 'Osprey O4', corridor: 'Clinic Row, "Priority" lane', payload: 3.8, battery: 51, distance: 9.1, launched: '2026-11-12' },
  { flight: 'SW-1051', drone: 'Osprey O4', corridor: 'Clinic Row to Eastside, night run', payload: 3.1, battery: null, distance: 10.4, launched: '2026-11-12' },
  { flight: 'SW-1052', drone: 'Osprey O4', corridor: 'Eastside to Harbor Ridge', payload: 2.6, battery: 40, distance: 8.8, launched: '2026-11-13' },
  { flight: 'SW-1060', drone: 'Swift S1', corridor: 'Lighthouse Point loop', payload: 0.3, battery: 84, distance: 2.4, launched: '2026-11-14' },
  { flight: 'SW-1061', drone: 'Swift S1', corridor: 'Old Market to Pier 9, north leg', payload: 0.7, battery: 66, distance: 6.3, launched: '2026-11-14' },
  { flight: 'SW-1062', drone: 'Swift S1', corridor: 'Pier 9 to Lighthouse Point', payload: 0.9, battery: 69, distance: 3.2, launched: '2026-11-15' },
  { flight: 'SW-1070', drone: 'Heron H8', corridor: 'Freight yard to Ridgeway depot', payload: 13.2, battery: 26, distance: 14.6, launched: '2026-11-16' },
  { flight: 'SW-1071', drone: 'Heron H8', corridor: 'Quarry Hill to Freight yard', payload: 11.0, battery: 31, distance: 13.1, launched: '2026-11-17' },
  { flight: 'SW-1072', drone: 'Heron H8', corridor: 'Ridgeway depot to Quarry Hill', payload: 10.4, battery: 35, distance: 12.2, launched: '2026-11-18' },
  { flight: 'SW-1080', drone: 'Kestrel K2', corridor: 'Eastside to Harbor Ridge', payload: 1.9, battery: 46, distance: 8.8, launched: '2026-11-19' },
  { flight: 'SW-1081', drone: 'Kestrel K2', corridor: 'Harbor Ridge to Old Market', payload: 1.0, battery: 60, distance: 4.8, launched: '2026-11-20' },
  { flight: 'SW-1082', drone: 'Kestrel K2', corridor: 'Westgate to University Quad', payload: 2.2, battery: 41, distance: 11.7, launched: '2026-11-21' },
  { flight: 'SW-1090', drone: 'Osprey O4', corridor: 'Westgate to University Quad', payload: 4.4, battery: 34, distance: 11.7, launched: '2026-11-22' },
  { flight: 'SW-1091', drone: 'Osprey O4', corridor: 'Clinic Row, "Priority" lane', payload: 3.0, battery: 53, distance: 9.1, launched: '2026-11-23' },
  { flight: 'SW-1092', drone: 'Osprey O4', corridor: 'Eastside to Harbor Ridge', payload: 2.7, battery: 42, distance: 8.8, launched: '2026-11-24' },
  { flight: 'SW-1100', drone: 'Swift S1', corridor: 'Library Square to Old Market', payload: 0.6, battery: 67, distance: 5.2, launched: '2026-11-25' },
  { flight: 'SW-1101', drone: 'Swift S1', corridor: 'University Quad to Library Square', payload: 0.5, battery: 78, distance: 2.9, launched: '2026-11-26' },
  { flight: 'SW-1102', drone: 'Swift S1', corridor: 'Lighthouse Point loop', payload: 0.2, battery: 86, distance: 2.4, launched: '2026-11-27' },
  { flight: 'SW-1110', drone: 'Heron H8', corridor: 'Freight yard to Ridgeway depot', payload: 12.0, battery: 27, distance: 14.6, launched: '2026-11-28' },
  { flight: 'SW-1111', drone: 'Heron H8', corridor: 'Quarry Hill to Freight yard', payload: 8.7, battery: 37, distance: 13.1, launched: '2026-11-29' },
  { flight: 'SW-1120', drone: 'Kestrel K2', corridor: 'Clinic Row to Eastside, night run', payload: 1.3, battery: null, distance: 10.4, launched: '2026-11-30' },
  { flight: 'SW-1121', drone: 'Kestrel K2', corridor: 'Old Market to Pier 9, north leg', payload: 1.5, battery: 55, distance: 6.3, launched: '2026-12-01' },
  { flight: 'SW-1122', drone: 'Kestrel K2', corridor: 'Harbor Ridge to Old Market', payload: 0.9, battery: 62, distance: 4.8, launched: '2026-12-02' }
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
    const n = typeof value === 'number' ? value : Number(String(value).replace(/[,\s%]/g, ''));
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

export class DroneDeliverySkywayDataTable {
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
      this.sorts = existing >= 0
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
          if (a === null) return 1; // empty readings always sink to the bottom, in either direction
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

  const dateFmt = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });

  function cellText(col, row) {
    const v = row[col.key];
    if (v === null || v === undefined || v === '') return '\u2014';
    if (col.key === 'payload' || col.key === 'distance') return Number(v).toFixed(1);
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
      btn.className = 'sw-sort';
      btn.dataset.col = col.key;
      const label = document.createElement('span');
      label.textContent = col.label;
      const arrow = document.createElement('span');
      arrow.className = 'sw-arrow';
      arrow.setAttribute('aria-hidden', 'true');
      arrow.textContent = s ? (s.direction === 'asc' ? '\u25B2' : '\u25BC') : '\u21C5';
      btn.append(label, arrow);
      if (s && sorts.length > 1) {
        const badge = document.createElement('span');
        badge.className = 'sw-prio';
        badge.textContent = String(s.priority);
        badge.setAttribute('aria-hidden', 'true');
        btn.append(badge);
      }
      btn.setAttribute('aria-label', 'Sort flights by ' + col.label + (s ? ', currently ' + (s.direction === 'asc' ? 'ascending' : 'descending') + (sorts.length > 1 ? ', priority ' + s.priority : '') : ''));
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
        if (col.key === 'flight') td.classList.add('sw-id');
        if (col.key === 'battery') {
          const n = toSortable(row.battery, 'number');
          if (n === null) td.classList.add('sw-nodata');
          else if (n < 30) td.classList.add('sw-low');
        }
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
        gap.className = 'sw-gap';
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
      ? 'No flights match.'
      : 'Showing ' + result.from + '\u2013' + result.to + ' of ' + result.total + (result.total !== table.totalRows ? ' (filtered from ' + table.totalRows + ')' : '') + ' flights';
    clearBtn.disabled = table.getSorts().length === 0;
    exportBtn.textContent = 'Export CSV (' + result.total + ')';
    exportBtn.disabled = result.total === 0;
    announce(message || info.textContent);
  }

  function sortSummary() {
    const s = table.getSorts();
    if (!s.length) return 'Sorting cleared. Logged order.';
    return 'Sorted by ' + s.map((x) => table.columnMap.get(x.column).label + ' ' + (x.direction === 'asc' ? 'ascending' : 'descending')).join(', then ') + '.';
  }

  head.addEventListener('click', (e) => {
    const btn = e.target.closest('.sw-sort');
    if (!btn) return;
    table.cycleSort(btn.dataset.col, { append: e.shiftKey });
    page = 1;
    render(sortSummary());
    const again = head.querySelector('.sw-sort[data-col="' + btn.dataset.col + '"]');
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
    a.download = 'skyway-flight-manifest.csv';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    announce('Exported ' + table.filteredCount + ' flights to skyway-flight-manifest.csv.');
  });

  sizeSel.value = String(table.pageSize);
  render();
  return { table, render };
}

if (typeof document !== 'undefined') {
  const root = document.querySelector('[data-data-table]');
  if (root) {
    const table = new DroneDeliverySkywayDataTable(SAMPLE_ROWS, COLUMNS, { pageSize: 10 });
    mountDataTable(root, table);
    window.skywayTable = table;
  }
}

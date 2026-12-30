/* CINE-STREAM: sortable, filterable film catalogue with pagination and RFC 4180 CSV export.
   The engine (StreamingCinemaHubDataTable and the helpers) has no DOM access so it can be tested with `node --test`. */

export const COLUMNS = [
  { key: 'ref', label: 'Title ID', type: 'string' },
  { key: 'title', label: 'Film', type: 'string' },
  { key: 'genre', label: 'Genre', type: 'string' },
  { key: 'runtime', label: 'Runtime (min)', type: 'number' },
  { key: 'rating', label: 'Critic score', type: 'number' },
  { key: 'parties', label: 'Watch parties', type: 'number' },
  { key: 'premiere', label: 'Premiere', type: 'date' }
];

export const SAMPLE_ROWS = [
  { ref: 'CS-1001', title: 'Neon Harbor', genre: 'Thriller', runtime: 112, rating: 78, parties: 420, premiere: '2026-02-06' },
  { ref: 'CS-1002', title: 'Neon Harbor, "Director\'s Cut"', genre: 'Thriller', runtime: 131, rating: 84, parties: 265, premiere: '2026-06-19' },
  { ref: 'CS-1010', title: 'The Lighthouse Letters', genre: 'Drama', runtime: 104, rating: 91, parties: 980, premiere: '2025-10-03' },
  { ref: 'CS-1104', title: 'Orbit of Glass', genre: 'Sci-Fi', runtime: 128, rating: 73, parties: 1310, premiere: '2026-01-23' },
  { ref: 'CS-1110', title: 'Orbit of Glass: Prologue', genre: 'Sci-Fi', runtime: 22, rating: null, parties: 45, premiere: '2026-12-02' },
  { ref: 'CS-1201', title: 'Paper Moon Cabaret', genre: 'Comedy', runtime: 96, rating: 66, parties: 310, premiere: '2025-09-14' },
  { ref: 'CS-1202', title: 'Paper Moon Cabaret Outtakes', genre: 'Comedy', runtime: 31, rating: 58, parties: 0, premiere: '2026-03-08' },
  { ref: 'CS-1305', title: 'Salt Road', genre: 'Western', runtime: 117, rating: 82, parties: 540, premiere: '2026-04-21' },
  { ref: 'CS-1310', title: 'Salt Road: Making Of', genre: 'Documentary', runtime: 48, rating: 69, parties: 75, premiere: '2026-08-05' },
  { ref: 'CS-1401', title: 'Velvet Static', genre: 'Horror', runtime: 99, rating: 61, parties: 1720, premiere: '2025-10-31' },
  { ref: 'CS-1402', title: 'Velvet Static II', genre: 'Horror', runtime: 102, rating: 47, parties: 860, premiere: '2026-10-30' },
  { ref: 'CS-1520', title: 'Quiet Orchards', genre: 'Drama', runtime: 141, rating: 88, parties: 205, premiere: '2026-02-24' },
  { ref: 'CS-1521', title: 'Quiet Orchards: Cast Commentary', genre: 'Documentary', runtime: 65, rating: 72, parties: 18, premiere: '2026-02-24' },
  { ref: 'CS-1610', title: 'Midnight Tram to Lisbon', genre: 'Romance', runtime: 108, rating: 76, parties: 690, premiere: '2026-09-09' },
  { ref: 'CS-1611', title: 'Lisbon Postcards, a short', genre: 'Romance', runtime: 14, rating: null, parties: 12, premiere: '2026-12-11' },
  { ref: 'CS-1701', title: 'The Last Projectionist', genre: 'Documentary', runtime: 87, rating: 94, parties: 1150, premiere: '2025-12-12' },
  { ref: 'CS-1702', title: 'Cinema Paradiso Revisited', genre: 'Documentary', runtime: 93, rating: 89, parties: 430, premiere: '2026-07-01' },
  { ref: 'CS-1710', title: 'Frame Rate', genre: 'Documentary', runtime: 74, rating: 81, parties: 96, premiere: '2026-10-20' },
  { ref: 'CS-1801', title: 'Ironwood Syndicate', genre: 'Thriller', runtime: 139, rating: 85, parties: 1980, premiere: '2026-03-30' },
  { ref: 'CS-1802', title: 'Ironwood Syndicate: The Ledger', genre: 'Thriller', runtime: 58, rating: 77, parties: 640, premiere: '2026-03-30' },
  { ref: 'CS-1810', title: 'Ironwood Exit Interview', genre: 'Drama', runtime: 44, rating: 64, parties: 52, premiere: '2026-11-04' },
  { ref: 'CS-1901', title: 'Little Comet', genre: 'Animation', runtime: 86, rating: 92, parties: 2240, premiere: '2025-08-18' },
  { ref: 'CS-1902', title: 'Little Comet and the Moon Choir', genre: 'Animation', runtime: 91, rating: 86, parties: 1675, premiere: '2026-08-14' },
  { ref: 'CS-1910', title: 'Pocket Dragons', genre: 'Animation', runtime: 79, rating: 71, parties: 930, premiere: '2026-01-12' },
  { ref: 'CS-2001', title: 'Deep Signal', genre: 'Sci-Fi', runtime: 121, rating: 80, parties: 1405, premiere: '2026-06-27' },
  { ref: 'CS-2002', title: 'Deep Signal: Dark Side', genre: 'Sci-Fi', runtime: 118, rating: 52, parties: 380, premiere: '2026-06-27' },
  { ref: 'CS-2010', title: 'Mirror Protocol', genre: 'Sci-Fi', runtime: 109, rating: 68, parties: 715, premiere: '2025-12-29' },
  { ref: 'CS-2101', title: 'Harborline Nights', genre: 'Romance', runtime: 112, rating: 63, parties: 245, premiere: '2026-04-02' },
  { ref: 'CS-2102', title: 'Dry Dock Diaries', genre: 'Documentary', runtime: 52, rating: 70, parties: 34, premiere: '2025-10-25' },
  { ref: 'CS-2110', title: 'Rainy Season', genre: 'Drama', runtime: 98, rating: null, parties: 60, premiere: '2026-12-15' },
  { ref: 'CS-2201', title: 'Granite Peak', genre: 'Western', runtime: 156, rating: 90, parties: 1560, premiere: '2026-05-06' },
  { ref: 'CS-2202', title: 'Granite Peak: Retention', genre: 'Western', runtime: 47, rating: 59, parties: 108, premiere: '2026-05-06' },
  { ref: 'CS-2210', title: 'Hollow Mountain', genre: 'Horror', runtime: 95, rating: 55, parties: 1025, premiere: '2026-09-23' },
  { ref: 'CS-2301', title: 'Brushstroke', genre: 'Drama', runtime: 113, rating: 83, parties: 330, premiere: '2026-08-21' },
  { ref: 'CS-2302', title: 'Brushstroke: The Forgery', genre: 'Thriller', runtime: 101, rating: 75, parties: 285, premiere: '2026-08-21' },
  { ref: 'CS-2310', title: 'Gallery Ghosts', genre: 'Horror', runtime: 88, rating: 43, parties: 470, premiere: '2025-09-02' },
  { ref: 'CS-2401', title: 'Birchwood Brothers', genre: 'Comedy', runtime: 106, rating: 74, parties: 820, premiere: '2026-01-05' },
  { ref: 'CS-2402', title: 'Birchwood Brothers: Reunion', genre: 'Comedy', runtime: 94, rating: 62, parties: 195, premiere: '2026-07-17' },
  { ref: 'CS-2410', title: 'Birchwood Bloopers', genre: 'Comedy', runtime: 19, rating: 67, parties: 0, premiere: '2026-10-12' }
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

export class StreamingCinemaHubDataTable {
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

  const count = new Intl.NumberFormat('en-US');
  const dateFmt = new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });

  function cellText(col, row) {
    const v = row[col.key];
    if (v === null || v === undefined || v === '') return '\u2014';
    if (col.key === 'runtime') return v + ' min';
    if (col.key === 'parties') return count.format(v);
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
        if (col.key === 'rating' && row.rating !== null && row.rating >= 90) td.classList.add('dt-top');
        if (col.key === 'rating' && row.rating !== null && row.rating < 50) td.classList.add('dt-out');
        if (col.key === 'parties' && row.parties === 0) td.classList.add('dt-quiet');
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
      ? 'No films match.'
      : 'Showing ' + result.from + '\u2013' + result.to + ' of ' + result.total + (result.total !== table.totalRows ? ' (filtered from ' + table.totalRows + ')' : '') + ' films';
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
    a.download = 'cine-stream-catalogue.csv';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    announce('Exported ' + table.filteredCount + ' films to cine-stream-catalogue.csv.');
  });

  sizeSel.value = String(table.pageSize);
  render();
  return { table, render };
}

if (typeof document !== 'undefined') {
  const root = document.querySelector('[data-data-table]');
  if (root) {
    const table = new StreamingCinemaHubDataTable(SAMPLE_ROWS, COLUMNS, { pageSize: 10 });
    mountDataTable(root, table);
    window.StreamingCinemaHubDataTable = table;
  }
}

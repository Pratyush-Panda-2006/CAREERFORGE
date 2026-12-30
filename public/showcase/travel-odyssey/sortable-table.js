/* Travel Odyssey: sortable, filterable expedition departures board with pagination and RFC 4180 CSV export.
   The engine (TravelOdysseyDataTable and the helpers) has no DOM access so it can be tested with `node --test`. */

export const COLUMNS = [
  { key: 'code', label: 'Trip code', type: 'string' },
  { key: 'destination', label: 'Destination', type: 'string' },
  { key: 'region', label: 'Region', type: 'string' },
  { key: 'pace', label: 'Pace', type: 'string' },
  { key: 'days', label: 'Days', type: 'number' },
  { key: 'price', label: 'Price (USD)', type: 'number' },
  { key: 'seats', label: 'Seats left', type: 'number' },
  { key: 'departs', label: 'Departure', type: 'date' }
];

/** At or below this many seats left, the departures board flags a trip as nearly full. */
export const LOW_SEATS = 4;

export const SAMPLE_ROWS = [
  { code: 'OD-3101', destination: 'Lofoten Islands, Norway', region: 'Europe', days: 7, price: 3150, seats: 6, departs: '2027-02-14', pace: 'Moderate' },
  { code: 'OD-3102', destination: 'Patagonia W Trek', region: 'South America', days: 9, price: 4280, seats: 3, departs: '2027-01-18', pace: 'Demanding' },
  { code: 'OD-3103', destination: 'Kyoto & Nara Temple Trail', region: 'Asia', days: 8, price: 3640, seats: 9, departs: '2027-03-28', pace: 'Easy' },
  { code: 'OD-3104', destination: 'Serengeti Migration Safari', region: 'Africa', days: 10, price: 6900, seats: 2, departs: '2027-02-06', pace: 'Easy' },
  { code: 'OD-3105', destination: 'Svalbard Polar Crossing', region: 'Arctic', days: 11, price: 8450, seats: 4, departs: '2027-04-12', pace: 'Demanding' },
  { code: 'OD-3106', destination: 'Amalfi Coast Sailing', region: 'Europe', days: 6, price: 2890, seats: 11, departs: '2027-05-09', pace: 'Easy' },
  { code: 'OD-3107', destination: 'Annapurna Circuit', region: 'Asia', days: 16, price: 3720, seats: 5, departs: '2027-03-14', pace: 'Demanding' },
  { code: 'OD-3108', destination: 'Uyuni Salt Flats & Atacama', region: 'South America', days: 9, price: 3980, seats: 8, departs: '2027-04-03', pace: 'Moderate' },
  { code: 'OD-3109', destination: 'Marrakech to the Sahara', region: 'Africa', days: 7, price: 2340, seats: 12, departs: '2027-01-25', pace: 'Easy' },
  { code: 'OD-3110', destination: 'Faroe Islands Hike & Sail', region: 'Europe', days: 5, price: 2610, seats: 7, departs: '2027-06-07', pace: 'Moderate' },
  { code: 'OD-3111', destination: 'Vietnam Heritage Ride', region: 'Asia', days: 12, price: 3190, seats: 10, departs: '2027-02-21', pace: 'Moderate' },
  { code: 'OD-3112', destination: 'Kilimanjaro Lemosho Route', region: 'Africa', days: 9, price: 3860, seats: 4, departs: '2027-01-31', pace: 'Demanding' },
  { code: 'OD-3113', destination: 'Galapagos Island Hopper', region: 'South America', days: 8, price: 5720, seats: 1, departs: '2027-03-07', pace: 'Easy' },
  { code: 'OD-3114', destination: 'Greenland Fjord Expedition', region: 'Arctic', days: 10, price: 7980, seats: 6, departs: '2027-07-19', pace: 'Moderate' },
  { code: 'OD-3115', destination: 'Scottish Highlands, "Wild Coast"', region: 'Europe', days: 6, price: 2150, seats: 14, departs: '2027-05-23', pace: 'Moderate' },
  { code: 'OD-3116', destination: 'Bhutan, Tiger\'s Nest Journey', region: 'Asia', days: 8, price: 4410, seats: 6, departs: '2027-04-18', pace: 'Moderate' },
  { code: 'OD-3117', destination: 'Madagascar Baobab Road', region: 'Africa', days: 12, price: 4950, seats: 9, departs: '2027-05-02', pace: 'Moderate' },
  { code: 'OD-3118', destination: 'Iceland Ring Road, Winter', region: 'Europe', days: 8, price: 3380, seats: 5, departs: '2027-01-11', pace: 'Easy' },
  { code: 'OD-3119', destination: 'Machu Picchu Inca Trail', region: 'South America', days: 6, price: 2760, seats: 0, departs: '2027-02-28', pace: 'Moderate' },
  { code: 'OD-3120', destination: 'Mongolian Steppe Nomads', region: 'Asia', days: 10, price: 3470, seats: 8, departs: '2027-06-20', pace: 'Moderate' },
  { code: 'OD-3121', destination: 'Namib Desert Dunes', region: 'Africa', days: 9, price: 4120, seats: 7, departs: '2027-03-21', pace: 'Easy' },
  { code: 'OD-3122', destination: 'Antarctic Peninsula Voyage', region: 'Antarctica', days: 14, price: null, seats: 3, departs: '2027-12-05', pace: 'Moderate' },
  { code: 'OD-3123', destination: 'Tuscany Cycling Loop', region: 'Europe', days: 7, price: 2480, seats: 13, departs: '2027-09-12', pace: 'Moderate' },
  { code: 'OD-3124', destination: 'Borneo Rainforest Trek', region: 'Asia', days: 9, price: 3260, seats: 6, departs: '2027-08-08', pace: 'Demanding' },
  { code: 'OD-3125', destination: 'Rwanda Gorilla Trek', region: 'Africa', days: 6, price: 5890, seats: 2, departs: '2027-02-13', pace: 'Moderate' },
  { code: 'OD-3126', destination: 'Torres del Paine Circuit', region: 'South America', days: 10, price: 4590, seats: 6, departs: '2027-11-14', pace: 'Demanding' },
  { code: 'OD-3127', destination: 'Lapland Northern Lights', region: 'Arctic', days: 5, price: 2970, seats: 10, departs: '2027-01-04', pace: 'Easy' },
  { code: 'OD-3128', destination: 'Santorini & Cyclades Escape', region: 'Europe', days: 8, price: 2840, seats: 15, departs: '2027-06-27', pace: 'Easy' },
  { code: 'OD-3129', destination: 'Rajasthan Palaces by Rail', region: 'Asia', days: 11, price: 3050, seats: 12, departs: '2027-02-07', pace: 'Easy' },
  { code: 'OD-3130', destination: 'Okavango Delta Mokoro', region: 'Africa', days: 8, price: 5240, seats: 4, departs: '2027-07-11', pace: 'Easy' },
  { code: 'OD-3131', destination: 'Amazon River Lodge Cruise', region: 'South America', days: 7, price: 3320, seats: 9, departs: '2027-08-22', pace: 'Easy' },
  { code: 'OD-3132', destination: 'Alaska Brooks Range Float', region: 'Arctic', days: 9, price: 6120, seats: 5, departs: '2027-07-05', pace: 'Demanding' },
  { code: 'OD-3133', destination: 'Dolomites Hut-to-Hut', region: 'Europe', days: 7, price: 2690, seats: 8, departs: '2027-09-05', pace: 'Demanding' },
  { code: 'OD-3134', destination: 'Japan Alps Winter Snowshoe', region: 'Asia', days: 6, price: 3510, seats: 7, departs: '2027-01-23', pace: 'Moderate' },
  { code: 'OD-3135', destination: 'Zanzibar & Stone Town', region: 'Africa', days: 6, price: 2260, seats: 16, departs: '2027-04-25', pace: 'Easy' },
  { code: 'OD-3136', destination: 'Ross Sea Icebreaker', region: 'Antarctica', days: 21, price: null, seats: 2, departs: '2027-12-28', pace: 'Demanding' }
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

export class TravelOdysseyDataTable {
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
          if (a === null) return 1; // missing values always sink to the bottom, in either direction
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
    if (v === null || v === undefined || v === '') return col.key === 'price' ? 'On request' : '\u2014';
    if (col.key === 'price') return '$' + Number(v).toLocaleString('en-US');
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
      btn.className = 'to-sort';
      btn.dataset.col = col.key;
      const label = document.createElement('span');
      label.textContent = col.label;
      const arrow = document.createElement('span');
      arrow.className = 'to-arrow';
      arrow.setAttribute('aria-hidden', 'true');
      arrow.textContent = s ? (s.direction === 'asc' ? '\u25B2' : '\u25BC') : '\u21C5';
      btn.append(label, arrow);
      if (s && sorts.length > 1) {
        const badge = document.createElement('span');
        badge.className = 'to-prio';
        badge.textContent = String(s.priority);
        badge.setAttribute('aria-hidden', 'true');
        btn.append(badge);
      }
      btn.setAttribute('aria-label', 'Sort departures by ' + col.label + (s ? ', currently ' + (s.direction === 'asc' ? 'ascending' : 'descending') + (sorts.length > 1 ? ', priority ' + s.priority : '') : ''));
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
        if (col.key === 'code') td.classList.add('to-id');
        if (col.key === 'price' && toSortable(row.price, 'number') === null) td.classList.add('to-nodata');
        if (col.key === 'seats' && toSortable(row.seats, 'number') <= LOW_SEATS) td.classList.add('to-low');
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
        gap.className = 'to-gap';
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
      ? 'No departures match.'
      : 'Showing ' + result.from + '\u2013' + result.to + ' of ' + result.total + (result.total !== table.totalRows ? ' (filtered from ' + table.totalRows + ')' : '') + ' departures';
    clearBtn.disabled = table.getSorts().length === 0;
    exportBtn.textContent = 'Export CSV (' + result.total + ')';
    exportBtn.disabled = result.total === 0;
    announce(message || info.textContent);
  }

  function sortSummary() {
    const s = table.getSorts();
    if (!s.length) return 'Sorting cleared. Original departure order restored.';
    return 'Sorted by ' + s.map((x) => table.columnMap.get(x.column).label + ' ' + (x.direction === 'asc' ? 'ascending' : 'descending')).join(', then ') + '.';
  }

  head.addEventListener('click', (e) => {
    const btn = e.target.closest('.to-sort');
    if (!btn) return;
    table.cycleSort(btn.dataset.col, { append: e.shiftKey });
    page = 1;
    render(sortSummary());
    const again = head.querySelector('.to-sort[data-col="' + btn.dataset.col + '"]');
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
    a.download = 'odyssey-departures.csv';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    announce('Exported ' + table.filteredCount + ' departures to odyssey-departures.csv.');
  });

  sizeSel.value = String(table.pageSize);
  render();
  return { table, render };
}

if (typeof document !== 'undefined') {
  const root = document.querySelector('[data-data-table]');
  if (root) {
    const table = new TravelOdysseyDataTable(SAMPLE_ROWS, COLUMNS, { pageSize: 10 });
    mountDataTable(root, table);
    window.odysseyTable = table;
  }
}

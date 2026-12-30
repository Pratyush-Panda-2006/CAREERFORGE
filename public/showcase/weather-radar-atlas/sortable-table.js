/* Weather Radar Atlas station table: sortable, filterable radar-station readings with pagination and RFC 4180 CSV export.
   The engine (WeatherRadarAtlasDataTable and the helpers) has no DOM access so it can be tested with `node --test`. */

export const COLUMNS = [
  { key: 'id', label: 'Station ID', type: 'string' },
  { key: 'station', label: 'Station', type: 'string' },
  { key: 'region', label: 'Region', type: 'string' },
  { key: 'band', label: 'Radar band', type: 'string' },
  { key: 'peakDbz', label: 'Peak dBZ', type: 'number' },
  { key: 'rainRate', label: 'Rain (mm/h)', type: 'number' },
  { key: 'gust', label: 'Gust (km/h)', type: 'number' },
  { key: 'lastSweep', label: 'Last sweep', type: 'date' }
];

export const STATION_ROWS = [
{id:'WX-4011',station:'Cape "Gale" Point',region:'Coastal Shelf',band:'S-band',peakDbz:19,rainRate:0.6,gust:91,lastSweep:'2026-11-11'},
  {id:'WX-4021',station:'Mount Hale, North',region:'Highland Ridge',band:'C-band',peakDbz:25,rainRate:1.3,gust:107,lastSweep:'2026-11-17'},
  {id:'WX-4028',station:'Lantern Bay',region:'Coastal Shelf',band:'C-band',peakDbz:34,rainRate:4.9,gust:45,lastSweep:'2026-11-06'},
  {id:'WX-4034',station:'Saltmarsh',region:'Coastal Shelf',band:'X-band',peakDbz:48,rainRate:36.5,gust:47,lastSweep:'2026-12-13'},
  {id:'WX-4042',station:'Ironwood Pass',region:'Highland Ridge',band:'X-band',peakDbz:18,rainRate:0.5,gust:108,lastSweep:'2026-12-18'},
  {id:'WX-4046',station:'Red Mesa',region:'Dry Basin',band:'X-band',peakDbz:13,rainRate:0.2,gust:107,lastSweep:'2026-12-11'},
  {id:'WX-4054',station:'Kestrel Field',region:'Prairie Belt',band:'X-band',peakDbz:53,rainRate:75,gust:30,lastSweep:'2026-12-02'},
  {id:'WX-4060',station:'Harbor Light',region:'Coastal Shelf',band:'C-band',peakDbz:13,rainRate:0.2,gust:103,lastSweep:'2026-12-22'},
  {id:'WX-4068',station:'Dunmore Flats',region:'Prairie Belt',band:'C-band',peakDbz:51,rainRate:56.2,gust:14,lastSweep:'2026-12-01'},
  {id:'WX-4076',station:'Glass Lake',region:'Great Lakes',band:'X-band',peakDbz:50,rainRate:48.7,gust:102,lastSweep:'2026-12-23'},
  {id:'WX-4084',station:'Pinecrest',region:'Highland Ridge',band:'S-band',peakDbz:27,rainRate:1.8,gust:64,lastSweep:'2026-11-09'},
  {id:'WX-4087',station:'Tallgrass',region:'Prairie Belt',band:'C-band',peakDbz:45,rainRate:23.7,gust:null,lastSweep:'2026-11-05'},
  {id:'WX-4094',station:'Sandrock Wells',region:'Dry Basin',band:'S-band',peakDbz:50,rainRate:48.7,gust:110,lastSweep:'2026-11-10'},
  {id:'WX-4104',station:'Northwind Isle',region:'Great Lakes',band:'S-band',peakDbz:15,rainRate:0.3,gust:28,lastSweep:'2026-12-11'},
  {id:'WX-4110',station:'Cinder Hollow',region:'Highland Ridge',band:'C-band',peakDbz:57,rainRate:133.4,gust:68,lastSweep:'2026-11-16'},
  {id:'WX-4119',station:'Marlow Delta',region:'Coastal Shelf',band:'C-band',peakDbz:16,rainRate:0.4,gust:74,lastSweep:'2026-12-16'},
  {id:'WX-4124',station:'Quartz Valley',region:'Dry Basin',band:'C-band',peakDbz:38,rainRate:8.7,gust:67,lastSweep:'2026-11-11'},
  {id:'WX-4131',station:'Fairhaven',region:'Great Lakes',band:'S-band',peakDbz:11,rainRate:0.2,gust:66,lastSweep:'2026-11-19'},
  {id:'WX-4136',station:'Bison Crossing',region:'Prairie Belt',band:'C-band',peakDbz:34,rainRate:4.9,gust:56,lastSweep:'2026-12-21'},
  {id:'WX-4144',station:'Wren Summit',region:'Highland Ridge',band:'C-band',peakDbz:null,rainRate:null,gust:29,lastSweep:'2026-12-11'},
  {id:'WX-4151',station:'Opal Reach',region:'Dry Basin',band:'S-band',peakDbz:29,rainRate:2.4,gust:62,lastSweep:'2026-12-26'},
  {id:'WX-4160',station:'Stormwatch Tower',region:'Prairie Belt',band:'C-band',peakDbz:28,rainRate:2.1,gust:45,lastSweep:'2026-12-21'},
  {id:'WX-4168',station:'Gull Rock',region:'Coastal Shelf',band:'X-band',peakDbz:29,rainRate:2.4,gust:null,lastSweep:'2026-11-27'},
  {id:'WX-4172',station:'Birchmere',region:'Great Lakes',band:'C-band',peakDbz:null,rainRate:null,gust:37,lastSweep:'2026-11-25'},
  {id:'WX-4179',station:'Anvil Ridge',region:'Highland Ridge',band:'C-band',peakDbz:53,rainRate:75,gust:56,lastSweep:'2026-12-10'},
  {id:'WX-4186',station:'Coyote Springs',region:'Dry Basin',band:'C-band',peakDbz:10,rainRate:0.2,gust:null,lastSweep:'2026-11-15'},
  {id:'WX-4196',station:'Eastgate',region:'Prairie Belt',band:'S-band',peakDbz:28,rainRate:2.1,gust:105,lastSweep:'2026-11-08'},
  {id:'WX-4200',station:'Tidewater',region:'Coastal Shelf',band:'C-band',peakDbz:41,rainRate:13.3,gust:46,lastSweep:'2026-11-05'},
  {id:'WX-4209',station:'Frostline',region:'Great Lakes',band:'S-band',peakDbz:null,rainRate:null,gust:null,lastSweep:'2026-12-18'},
  {id:'WX-4215',station:'Juniper Gap',region:'Highland Ridge',band:'X-band',peakDbz:42,rainRate:15.4,gust:82,lastSweep:'2026-11-14'},
  {id:'WX-4222',station:'Vesper Plains',region:'Prairie Belt',band:'S-band',peakDbz:16,rainRate:0.4,gust:null,lastSweep:'2026-11-08'},
  {id:'WX-4230',station:'Mirror Sound',region:'Coastal Shelf',band:'X-band',peakDbz:54,rainRate:86.6,gust:30,lastSweep:'2026-11-22'},
  {id:'WX-4237',station:'Ashford Basin',region:'Dry Basin',band:'C-band',peakDbz:14,rainRate:0.3,gust:null,lastSweep:'2026-12-09'},
  {id:'WX-4244',station:'Halcyon Shore',region:'Great Lakes',band:'X-band',peakDbz:null,rainRate:null,gust:63,lastSweep:'2026-12-15'},
  {id:'WX-4249',station:'Thunder Mesa',region:'Dry Basin',band:'X-band',peakDbz:35,rainRate:5.6,gust:81,lastSweep:'2026-12-05'},
  {id:'WX-4256',station:'Larkspur',region:'Prairie Belt',band:'C-band',peakDbz:null,rainRate:null,gust:47,lastSweep:'2026-11-16'}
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

export class WeatherRadarAtlasDataTable {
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

  function cellText(col, row) {
    const v = row[col.key];
    if (v === null || v === undefined || v === '') return col.key === 'gust' ? 'No reading' : col.key === 'peakDbz' ? 'Clear air' : '\u2014';
    if (col.key === 'peakDbz') return String(Math.round(Number(v)));
    if (col.key === 'rainRate') return Number(v).toFixed(1);
    if (col.key === 'gust') return String(v);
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
      btn.className = 'wx-sort';
      btn.dataset.col = col.key;
      const label = document.createElement('span');
      label.textContent = col.label;
      const arrow = document.createElement('span');
      arrow.className = 'wx-arrow';
      arrow.setAttribute('aria-hidden', 'true');
      arrow.textContent = s ? (s.direction === 'asc' ? '\u25B2' : '\u25BC') : '\u21C5';
      btn.append(label, arrow);
      if (s && sorts.length > 1) {
        const badge = document.createElement('span');
        badge.className = 'wx-prio';
        badge.textContent = String(s.priority);
        badge.setAttribute('aria-hidden', 'true');
        btn.append(badge);
      }
      btn.setAttribute('aria-label', 'Sort stations by ' + col.label + (s ? ', currently ' + (s.direction === 'asc' ? 'ascending' : 'descending') + (sorts.length > 1 ? ', priority ' + s.priority : '') : ''));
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
        if (col.key === 'band') {
          const chip = document.createElement('span');
          chip.className = 'wx-band wx-band-' + String(row.band).replace(/[^A-Za-z]/g, '');
          chip.textContent = text;
          td.append(chip);
        } else {
          td.textContent = text;
        }
        if (col.type === 'number') td.className = 'num';
        if (col.key === 'station') td.classList.add('wx-station');
        if (col.key === 'gust' && (row.gust === null || row.gust === undefined)) td.classList.add('wx-offline');
        if (col.key === 'peakDbz' && (row.peakDbz === null || row.peakDbz === undefined)) td.classList.add('wx-offline');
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
        gap.className = 'wx-gap';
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
      ? 'No stations match.'
      : 'Showing ' + result.from + '\u2013' + result.to + ' of ' + result.total + (result.total !== table.totalRows ? ' (filtered from ' + table.totalRows + ')' : '') + ' stations';
    clearBtn.disabled = table.getSorts().length === 0;
    exportBtn.textContent = 'Export CSV (' + result.total + ')';
    exportBtn.disabled = result.total === 0;
    announce(message || info.textContent);
  }

  function sortSummary() {
    const s = table.getSorts();
    if (!s.length) return 'Sorting reset. Network order.';
    return 'Sorted by ' + s.map((x) => table.columnMap.get(x.column).label + ' ' + (x.direction === 'asc' ? 'ascending' : 'descending')).join(', then ') + '.';
  }

  head.addEventListener('click', (e) => {
    const btn = e.target.closest('.wx-sort');
    if (!btn) return;
    table.cycleSort(btn.dataset.col, { append: e.shiftKey });
    page = 1;
    render(sortSummary());
    const again = head.querySelector('.wx-sort[data-col="' + btn.dataset.col + '"]');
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
    a.download = 'weather-radar-atlas-stations.csv';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    announce('Exported ' + table.filteredCount + ' stations to weather-radar-atlas-stations.csv.');
  });

  sizeSel.value = String(table.pageSize);
  render();
  return { table, render };
}

if (typeof document !== 'undefined') {
  const root = document.querySelector('[data-data-table]');
  if (root) {
    const table = new WeatherRadarAtlasDataTable(STATION_ROWS, COLUMNS, { pageSize: 10 });
    mountDataTable(root, table);
    window.WeatherRadarAtlasDataTable = table;
  }
}

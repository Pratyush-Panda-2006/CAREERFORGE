/* Pet Adoption Haven: sortable, filterable kennel roster with pagination and RFC 4180 CSV export.
   The engine (PetAdoptionHavenDataTable and the helpers) has no DOM access so it can be tested with `node --test`. */

export const COLUMNS = [
  { key: 'tag', label: 'Kennel tag', type: 'string' },
  { key: 'name', label: 'Name', type: 'string' },
  { key: 'species', label: 'Species', type: 'string' },
  { key: 'breed', label: 'Breed', type: 'string' },
  { key: 'age', label: 'Age (months)', type: 'number' },
  { key: 'weight', label: 'Weight (kg)', type: 'number' },
  { key: 'stay', label: 'Days in care', type: 'number' },
  { key: 'intake', label: 'Intake date', type: 'date' }
];

/** Days in care at which the roster highlights a long-stay animal. */
export const LONG_STAY_DAYS = 90;

export const SAMPLE_ROWS = [
  { tag: 'PH-4101', name: 'Biscuit', species: 'Dog', breed: 'Beagle mix', age: 26, weight: 12.4, stay: 89, intake: '2026-10-02' },
  { tag: 'PH-4102', name: 'Maple', species: 'Dog', breed: 'Golden retriever', age: 48, weight: 29.1, stay: 107, intake: '2026-09-14' },
  { tag: 'PH-4103', name: 'Pepper', species: 'Dog', breed: 'Terrier mix, "wire coat"', age: 18, weight: 8.7, stay: 39, intake: '2026-11-21' },
  { tag: 'PH-4104', name: 'Juno', species: 'Dog', breed: 'Border collie', age: 34, weight: 18.6, stay: 122, intake: '2026-08-30' },
  { tag: 'PH-4105', name: 'Waffles', species: 'Dog', breed: 'Corgi mix', age: 60, weight: 13.2, stay: 26, intake: '2026-12-04' },
  { tag: 'PH-4106', name: 'Atlas', species: 'Dog', breed: 'Great Dane mix', age: 30, weight: 44.8, stay: 164, intake: '2026-07-19' },
  { tag: 'PH-4107', name: 'Ziggy', species: 'Dog', breed: 'Whippet', age: 72, weight: 11.5, stay: 64, intake: '2026-10-27' },
  { tag: 'PH-4108', name: 'Clover', species: 'Dog', breed: 'Labrador mix', age: 9, weight: 16, stay: 19, intake: '2026-12-11' },
  { tag: 'PH-4109', name: 'Rusty', species: 'Dog', breed: 'Shepherd mix, long coat', age: 84, weight: 31.4, stay: 188, intake: '2026-06-25' },
  { tag: 'PH-4110', name: 'Olive', species: 'Dog', breed: 'Pit bull mix', age: 41, weight: 24.9, stay: 52, intake: '2026-11-08' },
  { tag: 'PH-4111', name: 'Mochi', species: 'Cat', breed: 'Domestic shorthair', age: 14, weight: 3.9, stay: 45, intake: '2026-11-15' },
  { tag: 'PH-4112', name: 'Tango', species: 'Cat', breed: 'Domestic shorthair, "tuxedo"', age: 36, weight: 4.8, stay: 82, intake: '2026-10-09' },
  { tag: 'PH-4113', name: 'Luna', species: 'Cat', breed: 'Siamese mix', age: 22, weight: 3.6, stay: 29, intake: '2026-12-01' },
  { tag: 'PH-4114', name: 'Basil', species: 'Cat', breed: 'Maine coon mix', age: 58, weight: 6.7, stay: 140, intake: '2026-08-12' },
  { tag: 'PH-4115', name: 'Nugget', species: 'Cat', breed: 'Domestic longhair', age: 5, weight: 1.4, stay: 14, intake: '2026-12-16' },
  { tag: 'PH-4116', name: 'Sable', species: 'Cat', breed: 'Bombay', age: 96, weight: 4.4, stay: 180, intake: '2026-07-03' },
  { tag: 'PH-4117', name: 'Pickle', species: 'Cat', breed: 'Domestic shorthair', age: 11, weight: null, stay: 10, intake: '2026-12-20' },
  { tag: 'PH-4118', name: 'Willow', species: 'Cat', breed: 'Ragdoll mix', age: 44, weight: 5.9, stay: 99, intake: '2026-09-22' },
  { tag: 'PH-4119', name: 'Cricket', species: 'Cat', breed: 'Tabby, "brown mackerel"', age: 3, weight: 0.9, stay: 7, intake: '2026-12-23' },
  { tag: 'PH-4120', name: 'Moss', species: 'Cat', breed: 'Russian blue mix', age: 70, weight: 4.1, stay: 73, intake: '2026-10-18' },
  { tag: 'PH-4121', name: 'Thistle', species: 'Rabbit', breed: 'Holland lop', age: 16, weight: 1.8, stay: 57, intake: '2026-11-03' },
  { tag: 'PH-4122', name: 'Biscotti', species: 'Rabbit', breed: 'Mini rex', age: 28, weight: 1.5, stay: 21, intake: '2026-12-09' },
  { tag: 'PH-4123', name: 'Clementine', species: 'Rabbit', breed: 'Lionhead', age: 10, weight: 1.2, stay: 91, intake: '2026-09-30' },
  { tag: 'PH-4124', name: 'Fennel', species: 'Rabbit', breed: 'Flemish giant mix', age: 40, weight: 5.2, stay: 131, intake: '2026-08-21' },
  { tag: 'PH-4125', name: 'Pip', species: 'Guinea pig', breed: 'Abyssinian', age: 8, weight: 0.9, stay: 16, intake: '2026-12-14' },
  { tag: 'PH-4126', name: 'Truffle', species: 'Guinea pig', breed: 'Peruvian', age: 20, weight: 1.1, stay: 34, intake: '2026-11-26' },
  { tag: 'PH-4127', name: 'Nibbles', species: 'Guinea pig', breed: 'American', age: 12, weight: null, stay: 3, intake: '2026-12-27' },
  { tag: 'PH-4128', name: 'Kiwi', species: 'Bird', breed: 'Cockatiel', age: 54, weight: 0.09, stay: 77, intake: '2026-10-14' },
  { tag: 'PH-4129', name: 'Sunny', species: 'Bird', breed: 'Budgerigar', age: 24, weight: 0.04, stay: 49, intake: '2026-11-11' },
  { tag: 'PH-4130', name: 'Echo', species: 'Bird', breed: 'Green-cheeked conure', age: 38, weight: 0.06, stay: 116, intake: '2026-09-05' },
  { tag: 'PH-4131', name: 'Nori', species: 'Small mammal', breed: 'Syrian hamster', age: 7, weight: 0.13, stay: 12, intake: '2026-12-18' },
  { tag: 'PH-4132', name: 'Pebble', species: 'Small mammal', breed: 'Fancy rat', age: 15, weight: 0.45, stay: 30, intake: '2026-11-30' },
  { tag: 'PH-4133', name: 'Hazel', species: 'Small mammal', breed: 'Chinchilla', age: 64, weight: 0.6, stay: 147, intake: '2026-08-05' },
  { tag: 'PH-4134', name: 'Dash', species: 'Dog', breed: 'Greyhound', age: 66, weight: 28.3, stay: 23, intake: '2026-12-07' },
  { tag: 'PH-4135', name: 'Poppy', species: 'Dog', breed: 'Cocker spaniel', age: 29, weight: 12.8, stay: 95, intake: '2026-09-26' },
  { tag: 'PH-4136', name: 'Smudge', species: 'Cat', breed: 'Domestic shorthair', age: 32, weight: 4.2, stay: 18, intake: '2026-12-12' }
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

export class PetAdoptionHavenDataTable {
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
    if (v === null || v === undefined || v === '') return '\u2014';
    if (col.key === 'weight') return Number(v).toFixed(2);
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
      btn.className = 'ph-sort';
      btn.dataset.col = col.key;
      const label = document.createElement('span');
      label.textContent = col.label;
      const arrow = document.createElement('span');
      arrow.className = 'ph-arrow';
      arrow.setAttribute('aria-hidden', 'true');
      arrow.textContent = s ? (s.direction === 'asc' ? '\u25B2' : '\u25BC') : '\u21C5';
      btn.append(label, arrow);
      if (s && sorts.length > 1) {
        const badge = document.createElement('span');
        badge.className = 'ph-prio';
        badge.textContent = String(s.priority);
        badge.setAttribute('aria-hidden', 'true');
        btn.append(badge);
      }
      btn.setAttribute('aria-label', 'Sort pets by ' + col.label + (s ? ', currently ' + (s.direction === 'asc' ? 'ascending' : 'descending') + (sorts.length > 1 ? ', priority ' + s.priority : '') : ''));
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
        if (col.key === 'tag') td.classList.add('ph-id');
        if (col.key === 'weight' && toSortable(row.weight, 'number') === null) td.classList.add('ph-nodata');
        if (col.key === 'stay' && toSortable(row.stay, 'number') >= LONG_STAY_DAYS) td.classList.add('ph-long');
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
        gap.className = 'ph-gap';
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
      ? 'No pets match.'
      : 'Showing ' + result.from + '\u2013' + result.to + ' of ' + result.total + (result.total !== table.totalRows ? ' (filtered from ' + table.totalRows + ')' : '') + ' animals';
    clearBtn.disabled = table.getSorts().length === 0;
    exportBtn.textContent = 'Export CSV (' + result.total + ')';
    exportBtn.disabled = result.total === 0;
    announce(message || info.textContent);
  }

  function sortSummary() {
    const s = table.getSorts();
    if (!s.length) return 'Sorting cleared. Intake order restored.';
    return 'Sorted by ' + s.map((x) => table.columnMap.get(x.column).label + ' ' + (x.direction === 'asc' ? 'ascending' : 'descending')).join(', then ') + '.';
  }

  head.addEventListener('click', (e) => {
    const btn = e.target.closest('.ph-sort');
    if (!btn) return;
    table.cycleSort(btn.dataset.col, { append: e.shiftKey });
    page = 1;
    render(sortSummary());
    const again = head.querySelector('.ph-sort[data-col="' + btn.dataset.col + '"]');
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
    a.download = 'haven-kennel-roster.csv';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    announce('Exported ' + table.filteredCount + ' animals to haven-kennel-roster.csv.');
  });

  sizeSel.value = String(table.pageSize);
  render();
  return { table, render };
}

if (typeof document !== 'undefined') {
  const root = document.querySelector('[data-data-table]');
  if (root) {
    const table = new PetAdoptionHavenDataTable(SAMPLE_ROWS, COLUMNS, { pageSize: 10 });
    mountDataTable(root, table);
    window.havenTable = table;
  }
}

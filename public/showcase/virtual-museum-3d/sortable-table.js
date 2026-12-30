/* Louvre Virtual: sortable, filterable collection ledger with pagination and RFC 4180 CSV export.
   The engine (VirtualMuseum3dDataTable and the helpers) has no DOM access so it can be tested with `node --test`. */

export const COLUMNS = [
  { key: 'acc', label: 'Accession no.', type: 'string' },
  { key: 'title', label: 'Artefact', type: 'string' },
  { key: 'gallery', label: 'Gallery', type: 'string' },
  { key: 'year', label: 'Year made', type: 'number' },
  { key: 'value', label: 'Insured value (USD)', type: 'number' },
  { key: 'score', label: 'Visitor rating', type: 'number' },
  { key: 'acquired', label: 'Acquired on', type: 'date' }
];

export const SAMPLE_ROWS = [
  { acc: 'ANT-0101', title: 'Bronze Hoplite Helmet, Corinthian', gallery: 'Greek Antiquities', year: -480, value: 185000, score: 4.8, acquired: '2018-03-14' },
  { acc: 'ANT-0102', title: 'Red-figure Amphora "Dancing Maenads"', gallery: 'Greek Antiquities', year: -440, value: 240000, score: 4.7, acquired: '2019-06-02' },
  { acc: 'ANT-0110', title: 'Marble Kore Torso', gallery: 'Greek Antiquities', year: -520, value: 310000, score: 4.4, acquired: '2016-11-21' },
  { acc: 'ANT-0204', title: 'Terracotta Oil Lamp, Attic', gallery: 'Greek Antiquities', year: -300, value: 4200, score: 4.1, acquired: '2020-01-09' },
  { acc: 'ANT-0310', title: 'Gold Laurel Wreath', gallery: 'Greek Antiquities', year: -330, value: 520000, score: null, acquired: '2026-12-01' },
  { acc: 'EGY-0201', title: 'Painted Cartonnage Mummy Mask', gallery: 'Egyptian Hall', year: -950, value: 410000, score: 4.9, acquired: '2015-09-30' },
  { acc: 'EGY-0202', title: 'Faience Shabti of Seti', gallery: 'Egyptian Hall', year: -1200, value: 18500, score: 4.6, acquired: '2017-02-17' },
  { acc: 'EGY-0305', title: 'Limestone Stela of Nebet', gallery: 'Egyptian Hall', year: -1850, value: 96000, score: 4, acquired: '2014-12-05' },
  { acc: 'EGY-0410', title: 'Papyrus Fragment, Book of the Dead', gallery: 'Egyptian Hall', year: -1275, value: 275000, score: 4.3, acquired: '2021-07-22' },
  { acc: 'EGY-0520', title: 'Alabaster Canopic Jar, ibis-headed', gallery: 'Egyptian Hall', year: -700, value: 62000, score: 4.5, acquired: '2022-03-08' },
  { acc: 'ROM-0301', title: 'Bronze Bust of a Patrician', gallery: 'Roman Forum', year: -50, value: 198000, score: 4.9, acquired: '2019-04-08' },
  { acc: 'ROM-0302', title: 'Glass Unguentarium, iridescent', gallery: 'Roman Forum', year: 100, value: 3800, score: 4.2, acquired: '2018-05-19' },
  { acc: 'ROM-0415', title: 'Mosaic Panel "Hunting Dog"', gallery: 'Roman Forum', year: 250, value: 430000, score: 4.4, acquired: '2020-08-03' },
  { acc: 'ROM-0520', title: 'Silver Denarius Hoard, 214 coins', gallery: 'Roman Forum', year: 60, value: 87000, score: 4.6, acquired: '2016-10-12' },
  { acc: 'ROM-0610', title: 'Legionary Gladius with Scabbard', gallery: 'Roman Forum', year: 80, value: 54000, score: null, acquired: '2026-11-18' },
  { acc: 'MED-0401', title: 'Illuminated Psalter Leaf', gallery: 'Medieval Court', year: 1280, value: 126000, score: 4.7, acquired: '2021-02-01' },
  { acc: 'MED-0402', title: 'Enamelled Reliquary Casket, Limoges', gallery: 'Medieval Court', year: 1200, value: 360000, score: 4.8, acquired: '2013-09-14' },
  { acc: 'MED-0510', title: 'Oak Misericord Carving', gallery: 'Medieval Court', year: 1450, value: 28500, score: 4.1, acquired: '2017-12-28' },
  { acc: 'MED-0611', title: 'Stained Glass Roundel, Canterbury', gallery: 'Medieval Court', year: 1220, value: 215000, score: 4.9, acquired: '2022-10-06' },
  { acc: 'REN-0501', title: 'Bronze Medal of Lorenzo de\' Medici', gallery: 'Renaissance Study', year: 1485, value: 47000, score: 4.7, acquired: '2015-08-15' },
  { acc: 'REN-0502', title: 'Maiolica Dish, Urbino', gallery: 'Renaissance Study', year: 1530, value: 33000, score: 4.5, acquired: '2015-08-15' },
  { acc: 'REN-0610', title: 'Celestial Globe, Gilt Brass', gallery: 'Renaissance Study', year: 1575, value: 298000, score: 4, acquired: '2018-03-30' },
  { acc: 'REN-0720', title: 'Studio Panel, Madonna and Child', gallery: 'Renaissance Study', year: 1495, value: 1250000, score: 3.9, acquired: '2020-01-26' },
  { acc: 'ASI-0601', title: 'Tang Dynasty Sancai Horse', gallery: 'Silk Road Gallery', year: 720, value: 340000, score: 4.6, acquired: '2014-07-04' },
  { acc: 'ASI-0602', title: 'Gandharan Schist Buddha Head', gallery: 'Silk Road Gallery', year: 200, value: 155000, score: 4.5, acquired: '2014-07-04' },
  { acc: 'ASI-0710', title: 'Sogdian Silk Fragment', gallery: 'Silk Road Gallery', year: 650, value: 22000, score: 4.3, acquired: '2019-04-27' },
  { acc: 'ASI-0815', title: 'Celadon Ewer, Goryeo', gallery: 'Silk Road Gallery', year: 1150, value: 74000, score: 4.2, acquired: '2021-06-18' },
  { acc: 'AME-0701', title: 'Moche Stirrup-spout Vessel', gallery: 'Americas Wing', year: 500, value: 92000, score: 4.4, acquired: '2017-05-05' },
  { acc: 'AME-0702', title: 'Maya Jade Mosaic Pectoral', gallery: 'Americas Wing', year: 650, value: 640000, score: 4.8, acquired: '2016-05-05' },
  { acc: 'AME-0810', title: 'Nazca Textile, Hummingbird', gallery: 'Americas Wing', year: 300, value: 41000, score: null, acquired: '2026-12-10' },
  { acc: 'AME-0901', title: 'Haida Argillite Totem Model', gallery: 'Americas Wing', year: 1870, value: 36000, score: 4.3, acquired: '2018-02-24' },
  { acc: 'MOD-0801', title: 'Bronze Maquette, "Reclining Figure"', gallery: 'Modern Atrium', year: 1952, value: 780000, score: 4.6, acquired: '2022-09-02' },
  { acc: 'MOD-0910', title: 'Letterpress Poster, Bauhaus 1923', gallery: 'Modern Atrium', year: 1923, value: 12500, score: 3.8, acquired: '2019-09-09' },
  { acc: 'MOD-1010', title: 'Ceramic Vase, Studio Pottery', gallery: 'Modern Atrium', year: 1968, value: 9800, score: 4, acquired: '2020-11-02' },
  { acc: 'MOD-1120', title: 'Kinetic Mobile in Brass', gallery: 'Modern Atrium', year: 1961, value: 148000, score: 4.4, acquired: '2023-07-11' },
  { acc: 'SCI-1101', title: 'Astrolabe, Damascus Signed', gallery: 'Science Cabinet', year: 1291, value: 520000, score: 4.7, acquired: '2015-01-15' },
  { acc: 'SCI-1102', title: 'Marine Chronometer H4 Replica', gallery: 'Science Cabinet', year: 1759, value: 88000, score: 4.7, acquired: '2021-08-21' },
  { acc: 'SCI-1210', title: 'Brass Orrery, Georgian', gallery: 'Science Cabinet', year: 1790, value: 205000, score: 3.7, acquired: '2016-12-19' },
  { acc: 'SCI-1320', title: 'Wooden Slide Rule, Pickett', gallery: 'Science Cabinet', year: 1949, value: 1900, score: 4.5, acquired: '2023-06-30' }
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

export class VirtualMuseum3dDataTable {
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
    if (col.key === 'score') return Number(v).toFixed(1) + ' / 5';
    if (col.key === 'year') return v < 0 ? Math.abs(v) + ' BCE' : v + ' CE';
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
        if (col.key === 'year' && row.year < 0) td.classList.add('dt-bce');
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
      ? 'No artefacts match.'
      : 'Showing ' + result.from + '\u2013' + result.to + ' of ' + result.total + (result.total !== table.totalRows ? ' (filtered from ' + table.totalRows + ')' : '') + ' artefacts';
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
    a.download = 'louvre-virtual-collection.csv';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    announce('Exported ' + table.filteredCount + ' artefacts to louvre-virtual-collection.csv.');
  });

  sizeSel.value = String(table.pageSize);
  render();
  return { table, render };
}

if (typeof document !== 'undefined') {
  const root = document.querySelector('[data-data-table]');
  if (root) {
    const table = new VirtualMuseum3dDataTable(SAMPLE_ROWS, COLUMNS, { pageSize: 10 });
    mountDataTable(root, table);
    window.VirtualMuseum3dDataTable = table;
  }
}

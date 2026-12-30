/* Beat-Forge sample library: sortable, filterable table with pagination and RFC 4180 CSV export.
   The engine (MusicDawStudioDataTable and the helpers) has no DOM access so it can be tested with `node --test`. */

export const COLUMNS = [
  { key: 'id', label: 'Clip ID', type: 'string' },
  { key: 'name', label: 'Sample', type: 'string' },
  { key: 'category', label: 'Category', type: 'string' },
  { key: 'bpm', label: 'BPM', type: 'number' },
  { key: 'length', label: 'Length (s)', type: 'number' },
  { key: 'rating', label: 'Rating', type: 'number' },
  { key: 'added', label: 'Added on', type: 'date' }
];

export const SAMPLE_ROWS = [
  { id: 'DR-0101', name: 'Kick Punch 808', category: 'Drums', bpm: 128, length: 2, rating: 4.8, added: '2026-03-14' },
  { id: 'DR-0102', name: 'Kick "Sub Drop", long tail', category: 'Drums', bpm: 124, length: 4, rating: 4.6, added: '2026-06-02' },
  { id: 'DR-0110', name: 'Snare Crack Tight', category: 'Drums', bpm: 140, length: 1, rating: 4.4, added: '2025-11-21' },
  { id: 'DR-0204', name: 'Hat Loop Shuffle 16th', category: 'Drums', bpm: 120, length: 8, rating: 4.1, added: '2026-01-09' },
  { id: 'DR-0310', name: 'Break Chop 90s', category: 'Drums', bpm: 96, length: 8, rating: null, added: '2026-12-01' },
  { id: 'DR-0415', name: 'Clap Stack Wide', category: 'Drums', bpm: 128, length: 1, rating: 4.2, added: '2026-08-03' },
  { id: 'BS-0201', name: 'Reese Bass Growl', category: 'Bass', bpm: 140, length: 6, rating: 4.5, added: '2025-09-30' },
  { id: 'BS-0202', name: 'Sub Sine A1', category: 'Bass', bpm: null, length: 5, rating: 4.6, added: '2026-02-17' },
  { id: 'BS-0305', name: 'Pluck Bass Funk', category: 'Bass', bpm: 110, length: 4, rating: 4.0, added: '2025-12-05' },
  { id: 'BS-0410', name: 'Acid 303 Line', category: 'Bass', bpm: 132, length: 8, rating: 4.3, added: '2026-07-22' },
  { id: 'LD-0301', name: 'Supersaw Lead Anthem', category: 'Lead', bpm: 128, length: 16, rating: 4.9, added: '2026-04-08' },
  { id: 'LD-0302', name: 'Pluck Lead Bright', category: 'Lead', bpm: 124, length: 8, rating: 4.2, added: '2026-05-19' },
  { id: 'LD-0415', name: 'Square Lead 8-bit', category: 'Lead', bpm: 150, length: 4, rating: 4.4, added: '2026-08-03' },
  { id: 'LD-0520', name: 'Glass Bell Arp', category: 'Lead', bpm: 100, length: 12, rating: 4.6, added: '2025-10-12' },
  { id: 'PD-0610', name: 'Warm Pad Drift', category: 'Pads', bpm: null, length: 32, rating: null, added: '2026-11-18' },
  { id: 'PD-0611', name: 'Choir Pad Slow', category: 'Pads', bpm: 70, length: 24, rating: 4.7, added: '2026-02-01' },
  { id: 'PD-0612', name: 'Tape Strings Pad', category: 'Pads', bpm: 85, length: 20, rating: 4.8, added: '2026-09-14' },
  { id: 'PD-0710', name: 'Dark Drone Low', category: 'Pads', bpm: null, length: 40, rating: 4.1, added: '2025-12-28' },
  { id: 'KY-0101', name: 'Rhodes Chords Mellow', category: 'Keys', bpm: 90, length: 16, rating: 4.9, added: '2026-10-06' },
  { id: 'KY-0102', name: 'Piano Loop Lofi', category: 'Keys', bpm: 78, length: 12, rating: 4.7, added: '2025-08-15' },
  { id: 'KY-0103', name: 'Organ Stab Gospel', category: 'Keys', bpm: 118, length: 2, rating: 4.5, added: '2025-08-15' },
  { id: 'KY-0210', name: 'Clav Riff Groove', category: 'Keys', bpm: 104, length: 8, rating: 4.0, added: '2026-03-30' },
  { id: 'FX-0601', name: 'Riser White Noise 8s', category: 'FX', bpm: null, length: 8, rating: 3.9, added: '2026-01-26' },
  { id: 'FX-0602', name: 'Downlifter Short', category: 'FX', bpm: null, length: 3, rating: 4.6, added: '2025-07-04' },
  { id: 'FX-0710', name: 'Impact Boom Cinematic', category: 'FX', bpm: null, length: 6, rating: 4.5, added: '2025-07-04' },
  { id: 'FX-0815', name: 'Vinyl Crackle Loop', category: 'FX', bpm: null, length: 30, rating: 4.3, added: '2026-04-27' },
  { id: 'FX-0816', name: 'Tape Stop Sweep', category: 'FX', bpm: null, length: 2, rating: 4.2, added: '2026-06-18' },
  { id: 'VX-0701', name: 'Vocal Chop Ooh', category: 'Vocals', bpm: 126, length: 4, rating: 4.4, added: '2026-05-05' },
  { id: 'VX-0702', name: 'Vocal Hook Dry', category: 'Vocals', bpm: 122, length: 16, rating: 4.1, added: '2026-05-05' },
  { id: 'VX-0810', name: 'Choir Hit Epic', category: 'Vocals', bpm: null, length: 3, rating: null, added: '2026-12-10' },
  { id: 'VX-0811', name: 'Adlib Pack Trap', category: 'Vocals', bpm: 140, length: 10, rating: 4.3, added: '2026-02-24' },
  { id: 'PC-0801', name: 'Conga Loop Latin', category: 'Percussion', bpm: 98, length: 8, rating: 4.6, added: '2026-09-02' },
  { id: 'PC-0802', name: 'Shaker Groove', category: 'Percussion', bpm: 112, length: 4, rating: 3.8, added: '2025-09-09' },
  { id: 'PC-0910', name: 'Tambourine Offbeat', category: 'Percussion', bpm: 120, length: 4, rating: 4.7, added: '2025-10-30' },
  { id: 'PC-0911', name: 'Taiko Hit Deep', category: 'Percussion', bpm: null, length: 3, rating: 4.5, added: '2026-03-03' },
  { id: 'GT-1010', name: 'Funk Guitar Muted', category: 'Guitar', bpm: 108, length: 8, rating: 4.0, added: '2025-11-02' },
  { id: 'GT-1120', name: 'Ambient Guitar Swell', category: 'Guitar', bpm: 72, length: 20, rating: 4.4, added: '2026-07-11' },
  { id: 'GT-1210', name: 'Palm-mute Riff Heavy', category: 'Guitar', bpm: 160, length: 4, rating: 3.7, added: '2025-12-19' }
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

export class MusicDawStudioDataTable {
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

  const fmtLength = (sec) => Math.floor(sec / 60) + ':' + String(Math.round(sec % 60)).padStart(2, '0');
  const dateFmt = new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });

  function cellText(col, row) {
    const v = row[col.key];
    if (v === null || v === undefined || v === '') return '\u2014';
    if (col.key === 'length') return fmtLength(v);
    if (col.key === 'bpm') return String(v) + ' BPM';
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
        if (col.key === 'bpm' && (row.bpm === null || row.bpm === undefined)) td.classList.add('dt-free');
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
      ? 'No samples match.'
      : 'Showing ' + result.from + '\u2013' + result.to + ' of ' + result.total + (result.total !== table.totalRows ? ' (filtered from ' + table.totalRows + ')' : '') + ' samples';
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
    a.download = 'beat-forge-samples.csv';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    announce('Exported ' + table.filteredCount + ' samples to beat-forge-samples.csv.');
  });

  sizeSel.value = String(table.pageSize);
  render();
  return { table, render };
}

if (typeof document !== 'undefined') {
  const root = document.querySelector('[data-data-table]');
  if (root) {
    const table = new MusicDawStudioDataTable(SAMPLE_ROWS, COLUMNS, { pageSize: 10 });
    mountDataTable(root, table);
    window.MusicDawStudioDataTable = table;
  }
}

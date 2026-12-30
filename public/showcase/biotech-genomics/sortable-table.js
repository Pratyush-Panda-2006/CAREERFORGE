/* Biotech Genomics: variant call table with multi-column sort, filter, pagination and RFC 4180 CSV export.
   BiotechGenomicsDataTable and its helpers never touch the DOM, so `node --test` can exercise them directly.
   All sample rows are synthetic demonstration data, not clinical records. */

export const COLUMNS = [
  { key: 'variant', label: 'Variant ID', type: 'string' },
  { key: 'gene', label: 'Gene', type: 'string' },
  { key: 'chrom', label: 'Chromosome', type: 'string' },
  { key: 'change', label: 'HGVS change', type: 'string' },
  { key: 'consequence', label: 'Consequence', type: 'string' },
  { key: 'freq', label: 'Allele freq.', type: 'number' },
  { key: 'depth', label: 'Read depth', type: 'number' },
  { key: 'class', label: 'Classification', type: 'string' },
  { key: 'reviewed', label: 'Reviewed', type: 'date' }
];

export const SAMPLE_ROWS = [
  { variant: 'GV-00101', gene: 'BRCA1', chrom: 'chr17', change: 'c.68_69delAG', consequence: 'Frameshift', freq: 0.0004, depth: 212, class: 'Pathogenic', reviewed: '2026-02-11' },
  { variant: 'GV-00102', gene: 'BRCA2', chrom: 'chr13', change: 'c.5946delT', consequence: 'Frameshift', freq: 0.0007, depth: 188, class: 'Pathogenic', reviewed: '2026-02-14' },
  { variant: 'GV-00103', gene: 'TP53', chrom: 'chr17', change: 'c.743G>A', consequence: 'Missense', freq: 0.0001, depth: 305, class: 'Pathogenic', reviewed: '2026-03-02' },
  { variant: 'GV-00104', gene: 'CFTR', chrom: 'chr7', change: 'c.1521_1523delCTT', consequence: 'In-frame deletion', freq: 0.0131, depth: 164, class: 'Pathogenic', reviewed: '2025-11-19' },
  { variant: 'GV-00105', gene: 'APOE', chrom: 'chr19', change: 'c.526C>T', consequence: 'Missense', freq: 0.0762, depth: 241, class: 'Risk factor', reviewed: '2026-01-08' },
  { variant: 'GV-00106', gene: 'MTHFR', chrom: 'chr1', change: 'c.665C>T', consequence: 'Missense', freq: 0.3115, depth: 133, class: 'Benign', reviewed: '2025-10-27' },
  { variant: 'GV-00107', gene: 'LDLR', chrom: 'chr19', change: 'c.1747C>T', consequence: 'Missense', freq: 0.0003, depth: 176, class: 'Likely pathogenic', reviewed: '2026-04-21' },
  { variant: 'GV-00108', gene: 'HBB', chrom: 'chr11', change: 'c.20A>T', consequence: 'Missense', freq: 0.0089, depth: 402, class: 'Pathogenic', reviewed: '2025-09-30' },
  { variant: 'GV-00109', gene: 'PTEN', chrom: 'chr10', change: 'c.388C>T', consequence: 'Nonsense', freq: 0.0002, depth: 119, class: 'Likely pathogenic', reviewed: '2026-05-17' },
  { variant: 'GV-00110', gene: 'MLH1', chrom: 'chr3', change: 'c.1852_1853delinsGC', consequence: 'Missense', freq: 0.0005, depth: 97, class: 'Uncertain significance', reviewed: '2026-06-09' },
  { variant: 'GV-00111', gene: 'MSH2', chrom: 'chr2', change: 'c.942+3A>T', consequence: 'Splice region', freq: 0.0001, depth: 144, class: 'Likely pathogenic', reviewed: '2026-06-23' },
  { variant: 'GV-00112', gene: 'APC', chrom: 'chr5', change: 'c.3920T>A', consequence: 'Missense', freq: 0.0378, depth: 258, class: 'Likely benign', reviewed: '2025-12-04' },
  { variant: 'GV-00113', gene: 'RB1', chrom: 'chr13', change: 'c.958C>T', consequence: 'Nonsense', freq: 0.0001, depth: 126, class: 'Pathogenic', reviewed: '2026-07-15' },
  { variant: 'GV-00114', gene: 'NF1', chrom: 'chr17', change: 'c.2970_2972delAAT', consequence: 'In-frame deletion', freq: 0.0002, depth: 87, class: 'Pathogenic', reviewed: '2026-07-29' },
  { variant: 'GV-00115', gene: 'FBN1', chrom: 'chr15', change: 'c.3037G>A', consequence: 'Missense', freq: 0.0006, depth: 154, class: 'Uncertain significance', reviewed: '2026-08-12' },
  { variant: 'GV-00116', gene: 'HEXA', chrom: 'chr15', change: 'c.1274_1277dupTATC', consequence: 'Frameshift', freq: 0.0041, depth: 191, class: 'Pathogenic', reviewed: '2025-11-02' },
  { variant: 'GV-00117', gene: 'G6PD', chrom: 'chrX', change: 'c.202G>A', consequence: 'Missense', freq: 0.0624, depth: 173, class: 'Likely pathogenic', reviewed: '2026-03-26' },
  { variant: 'GV-00118', gene: 'DMD', chrom: 'chrX', change: 'c.4071+1G>A', consequence: 'Splice donor', freq: 0.0001, depth: 62, class: 'Pathogenic', reviewed: '2026-09-04' },
  { variant: 'GV-00119', gene: 'SMN1', chrom: 'chr5', change: 'c.*3+80T>G', consequence: '3 prime UTR', freq: 0.1208, depth: 36, class: 'Benign', reviewed: '2025-10-08' },
  { variant: 'GV-00120', gene: 'PAH', chrom: 'chr12', change: 'c.1222C>T', consequence: 'Missense', freq: 0.0093, depth: 209, class: 'Pathogenic', reviewed: '2026-01-22' },
  { variant: 'GV-00121', gene: 'GBA1', chrom: 'chr1', change: 'c.1226A>G', consequence: 'Missense', freq: 0.0198, depth: 228, class: 'Risk factor', reviewed: '2026-02-05' },
  { variant: 'GV-00122', gene: 'TTN', chrom: 'chr2', change: 'c.43628delC', consequence: 'Frameshift', freq: 0.0009, depth: 74, class: 'Uncertain significance', reviewed: '2026-09-18' },
  { variant: 'GV-00123', gene: 'MYH7', chrom: 'chr14', change: 'c.1208G>A', consequence: 'Missense', freq: 0.0003, depth: 183, class: 'Likely pathogenic', reviewed: '2026-10-07' },
  { variant: 'GV-00124', gene: 'KCNQ1', chrom: 'chr11', change: 'c.1893delC', consequence: 'Frameshift', freq: 0.0002, depth: 141, class: 'Pathogenic', reviewed: '2026-04-03' },
  { variant: 'GV-00125', gene: 'SCN5A', chrom: 'chr3', change: 'c.5350G>A', consequence: 'Missense', freq: 0.0144, depth: 117, class: 'Likely benign', reviewed: '2025-12-15' },
  { variant: 'GV-00126', gene: 'BRAF', chrom: 'chr7', change: 'c.1799T>A', consequence: 'Missense', freq: 0.2412, depth: 512, class: 'Pathogenic', reviewed: '2026-05-06' },
  { variant: 'GV-00127', gene: 'EGFR', chrom: 'chr7', change: 'c.2573T>G', consequence: 'Missense', freq: 0.1876, depth: 467, class: 'Pathogenic', reviewed: '2026-05-06' },
  { variant: 'GV-00128', gene: 'KRAS', chrom: 'chr12', change: 'c.35G>A', consequence: 'Missense', freq: 0.2930, depth: 388, class: 'Pathogenic', reviewed: '2026-11-11' },
  { variant: 'GV-00129', gene: 'ATM', chrom: 'chr11', change: 'c.7271T>G', consequence: 'Missense', freq: 0.0012, depth: 109, class: 'Uncertain significance', reviewed: '2026-10-29' },
  { variant: 'GV-00130', gene: 'PALB2', chrom: 'chr16', change: 'c.3113G>A', consequence: 'Missense', freq: 0.0004, depth: 201, class: 'Likely pathogenic', reviewed: '2026-11-25' },
  { variant: 'GV-00131', gene: 'CHEK2', chrom: 'chr22', change: 'c.1100delC', consequence: 'Frameshift', freq: 0.0051, depth: 168, class: 'Pathogenic', reviewed: '2026-08-31' },
  { variant: 'GV-00132', gene: 'VHL', chrom: 'chr3', change: 'c.499C>T', consequence: 'Missense', freq: 0.0002, depth: null, class: 'Uncertain significance', reviewed: null },
  { variant: 'GV-00133', gene: 'RET', chrom: 'chr10', change: 'c.2753T>C', consequence: 'Missense', freq: null, depth: 95, class: 'Likely pathogenic', reviewed: '2026-12-02' },
  { variant: 'GV-00134', gene: 'MEN1', chrom: 'chr11', change: 'c.1252G>A', consequence: 'Missense', freq: 0.0003, depth: 157, class: 'Likely benign', reviewed: '2026-12-16' },
  { variant: 'GV-00135', gene: 'ACTN3', chrom: 'chr11', change: 'c.1729C>T', consequence: 'Nonsense', freq: 0.3340, depth: 144, class: 'Benign', reviewed: '2025-09-17' },
  { variant: 'GV-00136', gene: 'SERPINA1', chrom: 'chr14', change: 'c.1096G>A', consequence: 'Missense', freq: 0.0187, depth: 222, class: 'Pathogenic', reviewed: '2026-03-13' }
];

const COLLATOR = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

export function clampInt(value, min, max) {
  const n = Math.trunc(Number(value));
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

/** Parse YYYY-MM-DD (or a full ISO string) to a UTC timestamp; NaN when it is not a real calendar date. */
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

/** Convert a cell to a comparable value for its column type, or null when empty or invalid. */
export function toSortable(value, type) {
  if (value === null || value === undefined || value === '') return null;
  if (type === 'number') {
    const n = typeof value === 'number' ? value : Number(String(value).replace(/[,\s]/g, ''));
    return Number.isFinite(n) ? n : null;
  }
  if (type === 'date') {
    const t = parseDate(value);
    return Number.isFinite(t) ? t : null;
  }
  return String(value);
}

/** Compare two non-null values of one column type. Strings use a natural (numeric-aware) collation. */
export function compareValues(a, b, type) {
  if (type === 'number' || type === 'date') return a === b ? 0 : a < b ? -1 : 1;
  return COLLATOR.compare(a, b);
}

/** RFC 4180 field: quote when it holds a comma, double quote, CR or LF, and double inner quotes. */
export function csvEscape(value) {
  const s = value === null || value === undefined ? '' : String(value);
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

export class BiotechGenomicsDataTable {
  constructor(rows = [], columns = COLUMNS, options = {}) {
    this.columns = columns.map((c) => ({ ...c }));
    this.columnMap = new Map(this.columns.map((c) => [c.key, c]));
    // Each entry remembers its original position so sorting stays stable and the row objects stay clean.
    this.entries = rows.map((row, index) => ({ row: { ...row }, index }));
    this.pageSize = clampInt(options.pageSize ?? 10, 1, 500);
    this.sorts = [];
    this.query = '';
    this._view = null;
  }

  /** direction: 'asc', 'desc' or 'none'. Replaces the whole sort unless { append: true } adds a lower-priority key. */
  sortBy(column, direction = 'asc', options = {}) {
    if (!this.columnMap.has(column)) throw new RangeError('Unknown column: ' + column);
    const dir = String(direction).toLowerCase();
    if (!['asc', 'desc', 'none'].includes(dir)) throw new RangeError('Direction must be asc, desc or none');
    const others = this.sorts.filter((s) => s.column !== column);
    if (dir === 'none') {
      this.sorts = options.append ? others : [];
    } else if (!options.append) {
      this.sorts = [{ column, direction: dir }];
    } else if (this.sorts.some((s) => s.column === column)) {
      this.sorts = this.sorts.map((s) => (s.column === column ? { column, direction: dir } : s));
    } else {
      this.sorts = [...others, { column, direction: dir }];
    }
    this._view = null;
    return this.getSorts();
  }

  /** Header click: ascending, then descending, then off. */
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

  /** Keep rows that contain every whitespace-separated term (case-insensitive) somewhere in their cells. */
  filterRows(query = '') {
    this.query = String(query ?? '').trim();
    this._view = null;
    return this._entries().map((e) => ({ ...e.row }));
  }

  _haystack(row) {
    return this.columns
      .map((c) => (row[c.key] === null || row[c.key] === undefined ? '' : String(row[c.key])))
      .join('\u0001')
      .toLowerCase();
  }

  _entries() {
    if (this._view) return this._view;
    const terms = this.query.toLowerCase().split(/\s+/).filter(Boolean);
    const kept = this.entries.filter((e) => {
      if (!terms.length) return true;
      const hay = this._haystack(e.row);
      return terms.every((t) => hay.includes(t));
    });
    if (this.sorts.length) {
      const keys = this.sorts.map((s) => ({ ...s, type: this.columnMap.get(s.column).type }));
      kept.sort((ea, eb) => {
        for (const k of keys) {
          const a = toSortable(ea.row[k.column], k.type);
          const b = toSortable(eb.row[k.column], k.type);
          if (a === null && b === null) continue;
          if (a === null) return 1; // blanks sink to the bottom in both directions
          if (b === null) return -1;
          const c = compareValues(a, b, k.type);
          if (c !== 0) return k.direction === 'desc' ? -c : c;
        }
        return ea.index - eb.index;
      });
    }
    this._view = kept;
    return kept;
  }

  get totalRows() { return this.entries.length; }
  get filteredCount() { return this._entries().length; }
  get pageCount() { return Math.max(1, Math.ceil(this.filteredCount / this.pageSize)); }

  setPageSize(size) {
    this.pageSize = clampInt(size, 1, 500);
    return this.pageSize;
  }

  /** 1-based page of the filtered and sorted view; out-of-range numbers are clamped. */
  getPage(pageNum = 1) {
    const total = this.filteredCount;
    const pageCount = this.pageCount;
    const page = clampInt(pageNum, 1, pageCount);
    const start = (page - 1) * this.pageSize;
    const rows = this._entries().slice(start, start + this.pageSize).map((e) => ({ ...e.row }));
    return {
      page,
      pageCount,
      pageSize: this.pageSize,
      total,
      from: total === 0 ? 0 : start + 1,
      to: start + rows.length,
      rows
    };
  }

  /** CSV of every row in the current view (all pages), CRLF line ends, header row first. */
  toCsv(options = {}) {
    const source = options.all ? this.entries : this._entries();
    const lines = [this.columns.map((c) => csvEscape(c.label)).join(',')];
    for (const e of source) lines.push(this.columns.map((c) => csvEscape(e.row[c.key])).join(','));
    return lines.join('\r\n') + '\r\n';
  }
}

/* ------------------------------------------------------------------ browser wiring */

function mountVariantTable(root, table) {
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

  const dateFmt = new Intl.DateTimeFormat('en-GB', { year: 'numeric', month: 'short', day: '2-digit', timeZone: 'UTC' });
  const classSlug = (c) => String(c || '').toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-+|-+$/g, '');

  function cellNode(col, row) {
    const td = document.createElement('td');
    const v = row[col.key];
    if (col.type === 'number') td.className = 'num';
    if (v === null || v === undefined || v === '') {
      td.textContent = '\u2014';
      td.classList.add('vt-blank');
      return td;
    }
    if (col.key === 'freq') td.textContent = (Number(v) * 100).toFixed(2) + '%';
    else if (col.key === 'depth') td.textContent = Number(v) + '\u00D7';
    else if (col.type === 'date') td.textContent = dateFmt.format(parseDate(v));
    else if (col.key === 'class') {
      const tag = document.createElement('span');
      tag.className = 'vt-tag vt-tag-' + classSlug(v);
      tag.textContent = String(v);
      td.append(tag);
    } else if (col.key === 'variant' || col.key === 'change') {
      td.textContent = String(v);
      td.classList.add('vt-mono');
    } else if (col.key === 'gene') {
      const em = document.createElement('em');
      em.textContent = String(v);
      td.append(em);
    } else td.textContent = String(v);
    if (col.key === 'depth' && Number(v) < 100) td.classList.add('vt-low');
    return td;
  }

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
      btn.className = 'vt-sort';
      btn.dataset.col = col.key;
      const label = document.createElement('span');
      label.textContent = col.label;
      const arrow = document.createElement('span');
      arrow.className = 'vt-arrow';
      arrow.setAttribute('aria-hidden', 'true');
      arrow.textContent = s ? (s.direction === 'asc' ? '\u2191' : '\u2193') : '\u2195';
      btn.append(label, arrow);
      if (s && sorts.length > 1) {
        const badge = document.createElement('span');
        badge.className = 'vt-prio';
        badge.textContent = String(s.priority);
        badge.setAttribute('aria-hidden', 'true');
        btn.append(badge);
      }
      btn.setAttribute('aria-label', 'Sort variants by ' + col.label + (s ? ', currently ' + (s.direction === 'asc' ? 'ascending' : 'descending') + (sorts.length > 1 ? ', priority ' + s.priority : '') : ''));
      th.append(btn);
      tr.append(th);
    }
    head.append(tr);
  }

  function renderBody(result) {
    body.textContent = '';
    for (const row of result.rows) {
      const tr = document.createElement('tr');
      for (const col of table.columns) tr.append(cellNode(col, row));
      body.append(tr);
    }
    empty.hidden = result.total !== 0;
  }

  function pageButton(label, target, opts = {}) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.dataset.page = String(target);
    b.dataset.kind = opts.kind || 'num';
    if (opts.aria) b.setAttribute('aria-label', opts.aria);
    if (opts.current) b.setAttribute('aria-current', 'page');
    if (opts.disabled) b.disabled = true;
    return b;
  }

  function pageWindow(current, count) {
    const out = [1];
    for (let n = current - 1; n <= current + 1; n++) if (n > 1 && n < count) out.push(n);
    if (count > 1) out.push(count);
    return out;
  }

  function renderPager(result) {
    pager.textContent = '';
    pager.append(pageButton('Prev', result.page - 1, { kind: 'prev', disabled: result.page <= 1, aria: 'Previous page' }));
    let last = 0;
    for (const n of pageWindow(result.page, result.pageCount)) {
      if (n - last > 1) {
        const gap = document.createElement('span');
        gap.className = 'vt-gap';
        gap.textContent = '\u2026';
        gap.setAttribute('aria-hidden', 'true');
        pager.append(gap);
      }
      pager.append(pageButton(String(n), n, { current: n === result.page, aria: 'Page ' + n }));
      last = n;
    }
    pager.append(pageButton('Next', result.page + 1, { kind: 'next', disabled: result.page >= result.pageCount, aria: 'Next page' }));
  }

  function render(message) {
    const result = table.getPage(page);
    page = result.page;
    renderHead();
    renderBody(result);
    renderPager(result);
    info.textContent = result.total === 0
      ? 'No variants match.'
      : 'Variants ' + result.from + '\u2013' + result.to + ' of ' + result.total + (result.total !== table.totalRows ? ' (filtered from ' + table.totalRows + ')' : '');
    clearBtn.disabled = table.getSorts().length === 0;
    exportBtn.textContent = 'Export CSV (' + result.total + ')';
    exportBtn.disabled = result.total === 0;
    live.textContent = message || info.textContent;
  }

  function sortSummary() {
    const s = table.getSorts();
    if (!s.length) return 'Sorting cleared, showing the original call order.';
    return 'Sorted by ' + s.map((x) => table.columnMap.get(x.column).label + ' ' + (x.direction === 'asc' ? 'ascending' : 'descending')).join(', then ') + '.';
  }

  head.addEventListener('click', (e) => {
    const btn = e.target.closest('.vt-sort');
    if (!btn) return;
    const col = btn.dataset.col;
    table.cycleSort(col, { append: e.shiftKey });
    page = 1;
    render(sortSummary());
    const again = head.querySelector('.vt-sort[data-col="' + col + '"]');
    if (again) again.focus();
  });

  clearBtn.addEventListener('click', () => {
    table.clearSort();
    page = 1;
    render(sortSummary());
  });

  function applyFilter(text) {
    table.filterRows(text);
    page = 1;
    render();
  }

  search.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => applyFilter(search.value), 120);
  });
  search.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && search.value) {
      search.value = '';
      clearTimeout(searchTimer);
      applyFilter('');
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
    const kind = b.dataset.kind;
    page = Number(b.dataset.page);
    render();
    const target = kind === 'num'
      ? pager.querySelector('[aria-current="page"]')
      : pager.querySelector('button[data-kind="' + kind + '"]:not(:disabled)') || pager.querySelector('[aria-current="page"]');
    if (target) target.focus();
  });

  exportBtn.addEventListener('click', () => {
    const csv = table.toCsv();
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'genomics-variant-calls.csv';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    live.textContent = 'Exported ' + table.filteredCount + ' variants to genomics-variant-calls.csv.';
  });

  sizeSel.value = String(table.pageSize);
  render();
}

if (typeof document !== 'undefined') {
  const root = document.querySelector('[data-variant-table]');
  if (root) {
    const table = new BiotechGenomicsDataTable(SAMPLE_ROWS, COLUMNS, { pageSize: 10 });
    mountVariantTable(root, table);
    window.BiotechGenomicsDataTable = table;
  }
}

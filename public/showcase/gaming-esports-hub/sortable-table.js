/* Vortex Arena player leaderboard: sortable, filterable table with pagination and RFC 4180 CSV export.
   The engine (GamingEsportsHubDataTable and the helpers) has no DOM access so it can be tested with `node --test`. */

export const COLUMNS = [
  { key: 'id', label: 'Player ID', type: 'string' },
  { key: 'handle', label: 'Handle', type: 'string' },
  { key: 'team', label: 'Team', type: 'string' },
  { key: 'role', label: 'Role', type: 'string' },
  { key: 'rating', label: 'Rating', type: 'number' },
  { key: 'kd', label: 'K/D', type: 'number' },
  { key: 'winRate', label: 'Win %', type: 'number' },
  { key: 'earnings', label: 'Prize ($)', type: 'number' },
  { key: 'lastMatch', label: 'Last match', type: 'date' }
];

export const PLAYER_ROWS = [
  { id: 'VX-1001', handle: 'Kairo', team: 'Eclipse Vanguard', role: 'Controller', rating: 1.17, kd: 0.94, winRate: 50, earnings: 73000, lastMatch: '2026-07-07' },
  { id: 'VX-1010', handle: 'Nyx', team: 'Nova Syndicate', role: 'Controller', rating: 1.05, kd: 1.56, winRate: 77, earnings: 27000, lastMatch: '2026-11-18' },
  { id: 'VX-1018', handle: 'Vesper', team: 'Crimson Protocol', role: 'Initiator', rating: 1.2, kd: 1.07, winRate: 42, earnings: 73500, lastMatch: '2026-09-18' },
  { id: 'VX-1026', handle: 'Blaze "X"', team: 'Glacier Wolves', role: 'IGL', rating: 1.07, kd: 1.53, winRate: 65, earnings: 88000, lastMatch: '2026-11-06' },
  { id: 'VX-1031', handle: 'Rift', team: 'Zenith Pulse', role: 'IGL', rating: 1.36, kd: 1.73, winRate: 77, earnings: null, lastMatch: '2026-08-03' },
  { id: 'VX-1036', handle: 'Halcyon', team: 'Obsidian Five', role: 'Controller', rating: 1.28, kd: 0.99, winRate: 68, earnings: 40000, lastMatch: '2026-11-26' },
  { id: 'VX-1047', handle: 'Sable', team: 'Eclipse Vanguard', role: 'Initiator', rating: 1.21, kd: 1.47, winRate: 56, earnings: 8500, lastMatch: '2026-09-27' },
  { id: 'VX-1052', handle: 'Orion', team: 'Nova Syndicate', role: 'Controller', rating: null, kd: 1.35, winRate: 67, earnings: 77500, lastMatch: '2026-07-01' },
  { id: 'VX-1060', handle: 'Tempest', team: 'Crimson Protocol', role: 'IGL', rating: 1.07, kd: 1.31, winRate: 71, earnings: 75000, lastMatch: '2026-11-27' },
  { id: 'VX-1064', handle: 'Wraith', team: 'Glacier Wolves', role: 'IGL', rating: 0.96, kd: 1.13, winRate: 65, earnings: 48000, lastMatch: '2026-07-28' },
  { id: 'VX-1075', handle: 'Juno', team: 'Zenith Pulse', role: 'Controller', rating: 1.29, kd: 0.83, winRate: 41, earnings: 10500, lastMatch: '2026-09-09' },
  { id: 'VX-1078', handle: 'Cipher', team: 'Obsidian Five', role: 'Duelist', rating: 1.45, kd: 0.88, winRate: 38, earnings: 5500, lastMatch: '2026-10-05' },
  { id: 'VX-1087', handle: 'Ember', team: 'Eclipse Vanguard', role: 'Initiator', rating: 1.29, kd: 1.38, winRate: 44, earnings: 89500, lastMatch: '2026-11-08' },
  { id: 'VX-1094', handle: 'Fang', team: 'Nova Syndicate', role: 'IGL', rating: 1.19, kd: 1.35, winRate: 59, earnings: null, lastMatch: '2026-07-23' },
  { id: 'VX-1099', handle: 'Mirage', team: 'Crimson Protocol', role: 'Controller', rating: 1.41, kd: 1.24, winRate: 62, earnings: 54000, lastMatch: '2026-08-16' },
  { id: 'VX-1107', handle: 'Pyro', team: 'Glacier Wolves', role: 'Duelist', rating: 1.16, kd: 1.19, winRate: 40, earnings: 57000, lastMatch: '2026-09-10' },
  { id: 'VX-1114', handle: 'Quill', team: 'Zenith Pulse', role: 'Duelist', rating: 1.32, kd: 1.27, winRate: 71, earnings: 40000, lastMatch: '2026-11-04' },
  { id: 'VX-1121', handle: 'Ronin', team: 'Obsidian Five', role: 'Initiator', rating: 1.12, kd: 0.89, winRate: 67, earnings: 21500, lastMatch: '2026-09-18' },
  { id: 'VX-1128', handle: 'Saber', team: 'Eclipse Vanguard', role: 'Duelist', rating: null, kd: 1.26, winRate: 78, earnings: 29500, lastMatch: '2026-07-18' },
  { id: 'VX-1133', handle: 'Talon', team: 'Nova Syndicate', role: 'Controller', rating: 1.05, kd: 1.7, winRate: 63, earnings: 50500, lastMatch: '2026-09-13' },
  { id: 'VX-1142', handle: 'Umbra', team: 'Crimson Protocol', role: 'Sentinel', rating: 1.42, kd: 1.67, winRate: 41, earnings: 50000, lastMatch: '2026-08-13' },
  { id: 'VX-1150', handle: 'Vex', team: 'Glacier Wolves', role: 'Controller', rating: 1.44, kd: 1.68, winRate: 52, earnings: 40500, lastMatch: '2026-10-11' },
  { id: 'VX-1158', handle: 'Warden', team: 'Zenith Pulse', role: 'Initiator', rating: 0.87, kd: 0.76, winRate: 49, earnings: null, lastMatch: '2026-08-13' },
  { id: 'VX-1164', handle: 'Xeno', team: 'Obsidian Five', role: 'Initiator', rating: 0.99, kd: 1.75, winRate: 44, earnings: 73000, lastMatch: '2026-08-28' },
  { id: 'VX-1173', handle: 'Yara', team: 'Eclipse Vanguard', role: 'Sentinel', rating: 1.06, kd: 0.78, winRate: 46, earnings: 55000, lastMatch: '2026-07-04' },
  { id: 'VX-1177', handle: 'Zephyr', team: 'Nova Syndicate', role: 'IGL', rating: 1.04, kd: 1.07, winRate: 65, earnings: 70500, lastMatch: '2026-10-07' },
  { id: 'VX-1186', handle: 'Axiom', team: 'Crimson Protocol', role: 'IGL', rating: 1.03, kd: 0.88, winRate: 42, earnings: 12000, lastMatch: '2026-09-09' },
  { id: 'VX-1189', handle: 'Bolt', team: 'Glacier Wolves', role: 'Duelist', rating: 1.15, kd: 0.9, winRate: 53, earnings: 54500, lastMatch: '2026-11-25' },
  { id: 'VX-1200', handle: 'Cinder', team: 'Zenith Pulse', role: 'Sentinel', rating: 1.26, kd: 1.53, winRate: 63, earnings: 8000, lastMatch: '2026-07-15' },
  { id: 'VX-1206', handle: 'Drift', team: 'Obsidian Five', role: 'Initiator', rating: null, kd: 1.45, winRate: 50, earnings: 48000, lastMatch: '2026-09-20' },
  { id: 'VX-1212', handle: 'Echo, Jr.', team: 'Eclipse Vanguard', role: 'Controller', rating: 1.41, kd: 0.83, winRate: 56, earnings: 32000, lastMatch: '2026-08-08' },
  { id: 'VX-1220', handle: 'Flux', team: 'Nova Syndicate', role: 'Initiator', rating: 1.12, kd: 0.72, winRate: 40, earnings: null, lastMatch: '2026-09-27' },
  { id: 'VX-1228', handle: 'Gale', team: 'Crimson Protocol', role: 'IGL', rating: 1.19, kd: 1.54, winRate: 62, earnings: 79000, lastMatch: '2026-07-10' },
  { id: 'VX-1236', handle: 'Havoc', team: 'Glacier Wolves', role: 'Duelist', rating: 1.04, kd: 0.79, winRate: 41, earnings: 21500, lastMatch: '2026-11-25' },
  { id: 'VX-1238', handle: 'Iris', team: 'Zenith Pulse', role: 'Controller', rating: 0.96, kd: 1.8, winRate: 59, earnings: 36500, lastMatch: '2026-10-05' },
  { id: 'VX-1248', handle: 'Jolt', team: 'Obsidian Five', role: 'Initiator', rating: 1.43, kd: 1.29, winRate: 72, earnings: 72500, lastMatch: '2026-10-03' },
  { id: 'VX-1252', handle: 'Kestrel', team: 'Eclipse Vanguard', role: 'Controller', rating: 1.24, kd: 1.34, winRate: 69, earnings: 3500, lastMatch: '2026-11-02' },
  { id: 'VX-1259', handle: 'Lynx', team: 'Nova Syndicate', role: 'Initiator', rating: 1.37, kd: 1.29, winRate: 72, earnings: 66500, lastMatch: '2026-09-16' },
  { id: 'VX-1266', handle: 'Moth', team: 'Crimson Protocol', role: 'Duelist', rating: 1.28, kd: 1.08, winRate: 66, earnings: 18000, lastMatch: '2026-11-04' },
  { id: 'VX-1277', handle: 'Neon', team: 'Glacier Wolves', role: 'Sentinel', rating: 1.05, kd: 1.59, winRate: 43, earnings: 76500, lastMatch: '2026-07-18' }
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

export class GamingEsportsHubDataTable {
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
  const moneyFmt = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

  function cellText(col, row) {
    const v = row[col.key];
    if (v === null || v === undefined || v === '') return col.key === 'rating' ? 'Unranked' : '\u2014';
    if (col.key === 'rating' || col.key === 'kd') return Number(v).toFixed(2);
    if (col.key === 'winRate') return String(v) + '%';
    if (col.key === 'earnings') return moneyFmt.format(v);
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
      btn.className = 'lb-sort';
      btn.dataset.col = col.key;
      const label = document.createElement('span');
      label.textContent = col.label;
      const arrow = document.createElement('span');
      arrow.className = 'lb-arrow';
      arrow.setAttribute('aria-hidden', 'true');
      arrow.textContent = s ? (s.direction === 'asc' ? '\u25B2' : '\u25BC') : '\u21C5';
      btn.append(label, arrow);
      if (s && sorts.length > 1) {
        const badge = document.createElement('span');
        badge.className = 'lb-prio';
        badge.textContent = String(s.priority);
        badge.setAttribute('aria-hidden', 'true');
        btn.append(badge);
      }
      btn.setAttribute('aria-label', 'Sort players by ' + col.label + (s ? ', currently ' + (s.direction === 'asc' ? 'ascending' : 'descending') + (sorts.length > 1 ? ', priority ' + s.priority : '') : ''));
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
        if (col.key === 'role') {
          const chip = document.createElement('span');
          chip.className = 'lb-role lb-role-' + String(row.role).replace(/[^A-Za-z]/g, '');
          chip.textContent = text;
          td.append(chip);
        } else {
          td.textContent = text;
        }
        if (col.type === 'number') td.className = 'num';
        if (col.key === 'handle') td.classList.add('lb-handle');
        if (col.key === 'rating' && (row.rating === null || row.rating === undefined)) td.classList.add('lb-unranked');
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
        gap.className = 'lb-gap';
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
      ? 'No players match.'
      : 'Showing ' + result.from + '\u2013' + result.to + ' of ' + result.total + (result.total !== table.totalRows ? ' (filtered from ' + table.totalRows + ')' : '') + ' players';
    clearBtn.disabled = table.getSorts().length === 0;
    exportBtn.textContent = 'Export CSV (' + result.total + ')';
    exportBtn.disabled = result.total === 0;
    announce(message || info.textContent);
  }

  function sortSummary() {
    const s = table.getSorts();
    if (!s.length) return 'Sorting reset. Roster order.';
    return 'Sorted by ' + s.map((x) => table.columnMap.get(x.column).label + ' ' + (x.direction === 'asc' ? 'ascending' : 'descending')).join(', then ') + '.';
  }

  head.addEventListener('click', (e) => {
    const btn = e.target.closest('.lb-sort');
    if (!btn) return;
    table.cycleSort(btn.dataset.col, { append: e.shiftKey });
    page = 1;
    render(sortSummary());
    const again = head.querySelector('.lb-sort[data-col="' + btn.dataset.col + '"]');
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
    a.download = 'vortex-arena-players.csv';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    announce('Exported ' + table.filteredCount + ' players to vortex-arena-players.csv.');
  });

  sizeSel.value = String(table.pageSize);
  render();
  return { table, render };
}

if (typeof document !== 'undefined') {
  const root = document.querySelector('[data-data-table]');
  if (root) {
    const table = new GamingEsportsHubDataTable(PLAYER_ROWS, COLUMNS, { pageSize: 10 });
    mountDataTable(root, table);
    window.GamingEsportsHubDataTable = table;
  }
}

/* Apex Dynamics: build-sheet option tag editor. Pure engine first (no DOM), browser wiring at the bottom. */

export const DEFAULT_SUGGESTIONS = [
  'carbon-monocoque', 'forged-magnesium-wheels', 'ceramic-brakes', 'active-aero', 'launch-control',
  'torque-vectoring', 'titanium-exhaust', 'track-pack', 'alcantara-cabin', 'lift-kit',
  'liquid-cooled-battery', 'quad-motor-drive', 'wind-tunnel-livery', 'bucket-seats', 'telemetry-logger',
  'matte-carbon-finish', 'race-harness', 'adaptive-dampers'
];

export const DEFAULT_MAX_TAGS = 6;
export const DEFAULT_MAX_LENGTH = 24;

/** Collapse whitespace, trim, strip leading '#'. */
export function normalizeLabel(label) {
  return String(label == null ? '' : label).replace(/\s+/g, ' ').trim().replace(/^#+/, '').trim();
}

/** Case-insensitive identity key. */
export function tagKey(label) {
  return normalizeLabel(label).toLowerCase();
}

/** Split pasted or typed text on commas, semicolons and newlines. Empty pieces are dropped. */
export function tokenize(text) {
  return String(text == null ? '' : text)
    .split(/[,;\n\r]+/)
    .map(normalizeLabel)
    .filter(Boolean);
}

export class AutomotiveHypercarTagInput {
  constructor(options = {}) {
    const opts = options && typeof options === 'object' && !Array.isArray(options) ? options : { suggestions: options };
    this.suggestions = Array.isArray(opts.suggestions) ? opts.suggestions.map(normalizeLabel).filter(Boolean) : [...DEFAULT_SUGGESTIONS];
    this.maxTags = Number.isInteger(opts.maxTags) && opts.maxTags > 0 ? opts.maxTags : DEFAULT_MAX_TAGS;
    this.maxLength = Number.isInteger(opts.maxLength) && opts.maxLength > 0 ? opts.maxLength : DEFAULT_MAX_LENGTH;
    this.maxSuggestions = Number.isInteger(opts.maxSuggestions) && opts.maxSuggestions > 0 ? opts.maxSuggestions : 6;
    this.tags = [];
    this.lastReason = null;
    if (Array.isArray(opts.initial)) opts.initial.forEach((t) => this.addTag(t));
    this.lastReason = null;
  }

  /** Returns true when the option was added. On refusal returns false and sets lastReason. */
  addTag(label) {
    const clean = normalizeLabel(label);
    if (!clean) { this.lastReason = 'empty'; return false; }
    if (clean.length > this.maxLength) { this.lastReason = 'too-long'; return false; }
    if (this.tags.length >= this.maxTags) { this.lastReason = 'limit'; return false; }
    const key = clean.toLowerCase();
    if (this.tags.some((t) => t.toLowerCase() === key)) { this.lastReason = 'duplicate'; return false; }
    this.tags.push(clean);
    this.lastReason = null;
    return true;
  }

  /** Add several options from raw text. Returns { added, rejected: [{label, reason}] }. */
  addMany(text) {
    const added = [];
    const rejected = [];
    for (const piece of tokenize(text)) {
      if (this.addTag(piece)) added.push(piece);
      else rejected.push({ label: piece, reason: this.lastReason });
    }
    return { added, rejected };
  }

  /** Returns the removed label, or null when the index is invalid. */
  removeTag(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.tags.length) return null;
    this.lastReason = null;
    return this.tags.splice(index, 1)[0];
  }

  /** Backspace behaviour on an empty input: drop the last chip. */
  removeLast() {
    return this.removeTag(this.tags.length - 1);
  }

  clear() { this.tags = []; this.lastReason = null; }

  has(label) {
    const key = tagKey(label);
    return key !== '' && this.tags.some((t) => t.toLowerCase() === key);
  }

  /** Prefix matches first, then substring matches; options already on the sheet are hidden. */
  filterSuggestions(query) {
    const q = tagKey(query);
    const used = new Set(this.tags.map((t) => t.toLowerCase()));
    const seen = new Set();
    const starts = [];
    const contains = [];
    for (const s of this.suggestions) {
      const key = s.toLowerCase();
      if (used.has(key) || seen.has(key)) continue;
      seen.add(key);
      if (!q) starts.push(s);
      else if (key.startsWith(q)) starts.push(s);
      else if (key.includes(q)) contains.push(s);
    }
    return [...starts, ...contains].slice(0, this.maxSuggestions);
  }

  getTags() { return [...this.tags]; }
  get remaining() { return this.maxTags - this.tags.length; }
  get isFull() { return this.tags.length >= this.maxTags; }

  /** Order-sheet option codes, e.g. ["CARBON-MONOCOQUE", "ACTIVE-AERO"]. */
  toCodes() {
    return this.tags.map((t) => t.toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-+|-+$/g, ''));
  }
}

export const REASON_TEXT = {
  empty: 'Type an option name first.',
  'too-long': 'Option names can be at most 24 characters.',
  limit: 'The build sheet is full. Remove an option to add another.',
  duplicate: 'That option is already on this build sheet.'
};

/* ---------------------------- Browser wiring ---------------------------- */
if (typeof document !== 'undefined' && document.querySelector('[data-tag-input]')) {
  const root = document.querySelector('[data-tag-input]');
  const $ = (name) => root.querySelector(`[data-role="${name}"]`);
  const field = $('field');
  const chipList = $('chips');
  const input = $('input');
  const listbox = $('listbox');
  const counter = $('counter');
  const status = $('status');
  const codesOut = $('codes');
  const preview = $('preview');
  const clearBtn = $('clear');
  const copyBtn = $('copy');
  const errorEl = $('error');

  const widget = new AutomotiveHypercarTagInput({ initial: ['Carbon Monocoque', 'active-aero', 'Ceramic Brakes'] });
  let active = -1;
  let options = [];
  let announceTimer = null;

  function announce(message) {
    status.textContent = '';
    clearTimeout(announceTimer);
    announceTimer = setTimeout(() => { status.textContent = message; }, 40);
  }

  function usage() { return `${widget.tags.length} of ${widget.maxTags} options on the sheet`; }

  function makeCross() {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 12 12');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', 'M2 2l8 8M10 2l-8 8');
    svg.append(path);
    return svg;
  }

  function renderChips() {
    chipList.replaceChildren(...widget.getTags().map((tag, i) => {
      const li = document.createElement('li');
      li.className = 'ah-chip';
      const label = document.createElement('span');
      label.textContent = tag;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ah-chip-x';
      btn.dataset.index = String(i);
      btn.setAttribute('aria-label', `Remove option ${tag}`);
      btn.append(makeCross());
      li.append(label, btn);
      return li;
    }));
    counter.textContent = widget.isFull ? `${widget.maxTags}/${widget.maxTags} SLOTS, FULL` : `${widget.tags.length}/${widget.maxTags} SLOTS`;
    counter.classList.toggle('is-full', widget.isFull);
    counter.setAttribute('aria-label', usage());
    input.placeholder = widget.isFull ? 'Build sheet full' : 'Add an option, press Enter or comma';
    codesOut.textContent = JSON.stringify(widget.toCodes());
    renderPreview();
  }

  function renderPreview() {
    preview.replaceChildren(...widget.getTags().slice(0, 4).map((t) => {
      const s = document.createElement('span');
      s.className = 'sp-tag';
      s.textContent = t;
      return s;
    }));
    if (widget.tags.length > 4) {
      const more = document.createElement('span');
      more.className = 'sp-tag sp-more';
      more.textContent = `+${widget.tags.length - 4} more`;
      preview.append(more);
    }
  }

  function closeList() {
    listbox.hidden = true;
    listbox.replaceChildren();
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    options = [];
    active = -1;
  }

  function setActive(i) {
    active = i;
    [...listbox.children].forEach((li, n) => {
      const on = n === i;
      li.setAttribute('aria-selected', String(on));
      li.classList.toggle('is-active', on);
      if (on) { input.setAttribute('aria-activedescendant', li.id); li.scrollIntoView({ block: 'nearest' }); }
    });
    if (i < 0) input.removeAttribute('aria-activedescendant');
  }

  function openList() {
    options = widget.isFull ? [] : widget.filterSuggestions(input.value);
    if (!options.length) { closeList(); return; }
    const q = tagKey(input.value);
    listbox.replaceChildren(...options.map((text, n) => {
      const li = document.createElement('li');
      li.id = `ah-opt-${n}`;
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', 'false');
      li.dataset.value = text;
      const at = q ? text.toLowerCase().indexOf(q) : -1;
      if (at >= 0) {
        const b = document.createElement('b');
        b.textContent = text.slice(at, at + q.length);
        li.append(document.createTextNode(text.slice(0, at)), b, document.createTextNode(text.slice(at + q.length)));
      } else li.textContent = text;
      return li;
    }));
    listbox.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    active = -1;
  }

  function clearError() {
    errorEl.textContent = '';
    field.classList.remove('has-error');
  }

  function commit(text) {
    const result = widget.addMany(text);
    if (result.added.length) {
      input.value = '';
      renderChips();
      announce(`Added ${result.added.join(', ')}. ${usage()}.`);
    }
    const bad = result.rejected[0];
    if (bad) {
      const msg = REASON_TEXT[bad.reason] || 'Option not added.';
      errorEl.textContent = msg;
      field.classList.add('has-error');
      announce(msg);
      if (!result.added.length && bad.reason === 'duplicate') input.select();
    } else {
      clearError();
    }
    openList();
  }

  input.addEventListener('input', () => {
    const v = input.value;
    if (/[,;]/.test(v)) {
      const parts = v.split(/[,;]/);
      const tail = parts.pop();
      commit(parts.join(','));
      input.value = tail.replace(/^\s+/, '');
    } else {
      clearError();
    }
    openList();
  });

  input.addEventListener('paste', (ev) => {
    const text = (ev.clipboardData || window.clipboardData)?.getData('text') || '';
    if (/[,;\n\r]/.test(text)) { ev.preventDefault(); commit(text); }
  });

  input.addEventListener('keydown', (ev) => {
    if (ev.isComposing) return;
    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      if (listbox.hidden) openList();
      if (options.length) setActive((active + 1) % options.length);
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      if (listbox.hidden) openList();
      if (options.length) setActive(active <= 0 ? options.length - 1 : active - 1);
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      if (active >= 0 && options[active]) commit(options[active]);
      else commit(input.value);
    } else if (ev.key === 'Tab' && active >= 0 && options[active]) {
      ev.preventDefault();
      commit(options[active]);
    } else if (ev.key === 'Escape') {
      if (!listbox.hidden) { ev.preventDefault(); closeList(); }
    } else if (ev.key === 'Backspace' && input.value === '' && widget.tags.length) {
      const removed = widget.removeLast();
      renderChips();
      clearError();
      announce(`Removed ${removed}. ${usage()}.`);
      openList();
    }
  });

  listbox.addEventListener('mousedown', (ev) => ev.preventDefault());
  listbox.addEventListener('click', (ev) => {
    const li = ev.target.closest('[role="option"]');
    if (li) { commit(li.dataset.value); input.focus(); }
  });

  chipList.addEventListener('click', (ev) => {
    const btn = ev.target.closest('.ah-chip-x');
    if (!btn) return;
    const removed = widget.removeTag(Number(btn.dataset.index));
    renderChips();
    clearError();
    announce(`Removed ${removed}. ${usage()}.`);
    input.focus();
  });

  field.addEventListener('mousedown', (ev) => {
    if (ev.target === field || ev.target === chipList) { ev.preventDefault(); input.focus(); }
  });
  input.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== input) closeList(); }, 120));
  input.addEventListener('focus', () => openList());

  clearBtn.addEventListener('click', () => {
    widget.clear();
    renderChips();
    clearError();
    announce('Build sheet cleared.');
    input.focus();
  });

  copyBtn.addEventListener('click', async () => {
    const text = widget.toCodes().join(', ');
    try {
      await navigator.clipboard.writeText(text);
      announce('Option codes copied to the clipboard.');
    } catch (e) {
      announce('Copy is blocked in this browser; select the code list instead.');
    }
  });

  renderChips();
}

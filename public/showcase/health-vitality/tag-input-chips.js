/* VitalityAI: daily check-in tag log. Pure engine first (no DOM), browser wiring at the bottom. */

export const CATEGORIES = ['sleep', 'nutrition', 'movement', 'mind', 'recovery'];

export const CATEGORY_LABELS = {
  sleep: 'Sleep', nutrition: 'Nutrition', movement: 'Movement', mind: 'Mind', recovery: 'Recovery', other: 'Other'
};

export const DEFAULT_SUGGESTIONS = [
  'deep sleep', 'late bedtime', 'woke rested', 'napped', 'insomnia',
  'high protein', 'hydrated', 'low sugar', 'skipped breakfast', 'caffeine', 'omega-3',
  'morning run', 'strength training', '10k steps', 'yoga', 'stretching', 'cycling',
  'meditated', 'low stress', 'anxious', 'focused', 'journaling',
  'sauna', 'cold shower', 'massage', 'sore legs', 'rest day'
];

const CATEGORY_OF = {
  'deep sleep': 'sleep', 'late bedtime': 'sleep', 'woke rested': 'sleep', napped: 'sleep', insomnia: 'sleep',
  'high protein': 'nutrition', hydrated: 'nutrition', 'low sugar': 'nutrition', 'skipped breakfast': 'nutrition', caffeine: 'nutrition', 'omega-3': 'nutrition',
  'morning run': 'movement', 'strength training': 'movement', '10k steps': 'movement', yoga: 'movement', stretching: 'movement', cycling: 'movement',
  meditated: 'mind', 'low stress': 'mind', anxious: 'mind', focused: 'mind', journaling: 'mind',
  sauna: 'recovery', 'cold shower': 'recovery', massage: 'recovery', 'sore legs': 'recovery', 'rest day': 'recovery'
};

const KEYWORDS = {
  sleep: ['sleep', 'bed', 'nap', 'rested', 'insomnia', 'dream'],
  nutrition: ['protein', 'water', 'hydrat', 'sugar', 'meal', 'breakfast', 'lunch', 'dinner', 'fibre', 'fiber', 'vitamin', 'caffeine', 'coffee'],
  movement: ['run', 'walk', 'steps', 'gym', 'lift', 'yoga', 'swim', 'cycl', 'hike', 'stretch', 'workout'],
  mind: ['stress', 'mood', 'anx', 'calm', 'focus', 'meditat', 'journal', 'breath'],
  recovery: ['sauna', 'massage', 'sore', 'rest', 'cold', 'foam', 'recover']
};

export const DEFAULT_MAX_TAGS = 10;
export const DEFAULT_MAX_LENGTH = 28;

/** Collapse whitespace, trim, strip leading '#'. */
export function normalizeLabel(label) {
  return String(label == null ? '' : label).replace(/\s+/g, ' ').trim().replace(/^#+/, '').trim();
}

/** Case-insensitive identity key. */
export function tagKey(label) {
  return normalizeLabel(label).toLowerCase();
}

/** Split pasted/typed text on commas, semicolons and newlines. Empty pieces are dropped. */
export function tokenize(text) {
  return String(text == null ? '' : text)
    .split(/[,;\n\r]+/)
    .map(normalizeLabel)
    .filter(Boolean);
}

/** Wellness category of a label: exact suggestion match, then keyword match, else 'other'. */
export function categoryOf(label) {
  const key = tagKey(label);
  if (!key) return 'other';
  if (Object.prototype.hasOwnProperty.call(CATEGORY_OF, key)) return CATEGORY_OF[key];
  for (const cat of CATEGORIES) {
    if (KEYWORDS[cat].some((w) => key.includes(w))) return cat;
  }
  return 'other';
}

export class HealthVitalityTagInput {
  constructor(options = {}) {
    const opts = options && typeof options === 'object' && !Array.isArray(options) ? options : { suggestions: options };
    this.suggestions = Array.isArray(opts.suggestions) ? opts.suggestions.map(normalizeLabel).filter(Boolean) : [...DEFAULT_SUGGESTIONS];
    this.maxTags = Number.isInteger(opts.maxTags) && opts.maxTags > 0 ? opts.maxTags : DEFAULT_MAX_TAGS;
    this.maxLength = Number.isInteger(opts.maxLength) && opts.maxLength > 0 ? opts.maxLength : DEFAULT_MAX_LENGTH;
    this.maxSuggestions = Number.isInteger(opts.maxSuggestions) && opts.maxSuggestions > 0 ? opts.maxSuggestions : 7;
    this.tags = [];
    this.lastReason = null;
    if (Array.isArray(opts.initial)) opts.initial.forEach((t) => this.addTag(t));
    this.lastReason = null;
  }

  /** Returns true when the tag was added. On refusal returns false and sets lastReason. */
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

  /** Add several tags from raw text. Returns { added, rejected: [{label, reason}] }. */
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

  /** Prefix matches first, then substring matches; already-used tags are hidden. */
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

  /** Count of tags per category, always with every category key present. */
  categoryCounts() {
    const counts = { sleep: 0, nutrition: 0, movement: 0, mind: 0, recovery: 0, other: 0 };
    for (const t of this.tags) counts[categoryOf(t)] += 1;
    return counts;
  }

  /** Journal hashtags, e.g. ["#deep-sleep", "#hydrated"]. */
  toHashtags() {
    return this.tags
      .map((t) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''))
      .filter(Boolean)
      .map((s) => `#${s}`);
  }

  /** One-line nudge naming the first core category that has no tag yet. */
  balanceTip() {
    if (!this.tags.length) return 'Add a few tags to see how balanced your day looks.';
    const counts = this.categoryCounts();
    const missing = CATEGORIES.find((c) => counts[c] === 0);
    if (!missing) return 'All five areas are covered today. Nicely balanced.';
    return `Nothing logged for ${CATEGORY_LABELS[missing].toLowerCase()} yet.`;
  }
}

export const REASON_TEXT = {
  empty: 'Type a tag first.',
  'too-long': 'Tags can be at most 28 characters.',
  limit: 'Ten tags is the daily limit. Remove one to add another.',
  duplicate: 'You already logged that today.'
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
  const hashOut = $('slugs');
  const balance = $('balance');
  const tip = $('tip');
  const clearBtn = $('clear');
  const copyBtn = $('copy');

  const widget = new HealthVitalityTagInput({ initial: ['deep sleep', 'Hydrated', 'morning run'] });
  let active = -1;
  let options = [];
  let announceTimer = null;

  function announce(message) {
    status.textContent = '';
    clearTimeout(announceTimer);
    announceTimer = setTimeout(() => { status.textContent = message; }, 40);
  }

  function summary() { return `${widget.tags.length} of ${widget.maxTags} tags used.`; }

  function renderBalance() {
    const counts = widget.categoryCounts();
    const rows = [...CATEGORIES, 'other'].filter((c) => c !== 'other' || counts.other > 0);
    balance.replaceChildren(...rows.map((cat) => {
      const li = document.createElement('li');
      li.dataset.cat = cat;
      const name = document.createElement('span');
      name.textContent = CATEGORY_LABELS[cat];
      const track = document.createElement('span');
      track.className = 'hv-track';
      const fill = document.createElement('span');
      fill.className = 'hv-fill';
      fill.style.width = `${Math.round((counts[cat] / widget.maxTags) * 100)}%`;
      track.append(fill);
      const num = document.createElement('span');
      num.className = 'hv-num';
      num.textContent = String(counts[cat]);
      li.append(name, track, num);
      return li;
    }));
    tip.textContent = widget.balanceTip();
  }

  function renderChips() {
    chipList.replaceChildren(...widget.getTags().map((tag, i) => {
      const li = document.createElement('li');
      li.className = 'hv-chip';
      li.dataset.cat = categoryOf(tag);
      const label = document.createElement('span');
      label.textContent = tag;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hv-chip-x';
      btn.dataset.index = String(i);
      btn.setAttribute('aria-label', `Remove tag ${tag}`);
      btn.innerHTML = '<svg viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M2 2l8 8M10 2l-8 8" /></svg>';
      li.append(label, btn);
      return li;
    }));
    counter.textContent = `${widget.tags.length} / ${widget.maxTags}`;
    counter.classList.toggle('is-full', widget.isFull);
    counter.setAttribute('aria-label', summary());
    input.placeholder = widget.isFull ? 'Daily limit reached' : 'Add a tag, press Enter or comma';
    hashOut.textContent = widget.tags.length ? widget.toHashtags().join('\n') : '(none yet)';
    renderBalance();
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
      li.id = `hv-opt-${n}`;
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', 'false');
      li.dataset.value = text;
      const name = document.createElement('span');
      const at = q ? text.toLowerCase().indexOf(q) : -1;
      if (at >= 0) {
        const b = document.createElement('b');
        b.textContent = text.slice(at, at + q.length);
        name.append(document.createTextNode(text.slice(0, at)), b, document.createTextNode(text.slice(at + q.length)));
      } else name.textContent = text;
      const cat = document.createElement('small');
      cat.textContent = CATEGORY_LABELS[categoryOf(text)];
      li.append(name, cat);
      return li;
    }));
    listbox.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    active = -1;
  }

  function showError(msg) {
    $('error').textContent = msg;
    field.classList.toggle('has-error', Boolean(msg));
  }

  function commit(text) {
    const result = widget.addMany(text);
    if (result.added.length) {
      input.value = '';
      renderChips();
      announce(`Added ${result.added.join(', ')}. ${summary()}`);
    }
    const bad = result.rejected[0];
    if (bad) {
      const msg = REASON_TEXT[bad.reason] || 'Tag not added.';
      showError(msg);
      announce(msg);
      if (!result.added.length && bad.reason === 'duplicate') input.select();
    } else showError('');
    openList();
  }

  input.addEventListener('input', () => {
    const v = input.value;
    if (/[,;]/.test(v)) {
      const parts = v.split(/[,;]/);
      const tail = parts.pop();
      commit(parts.join(','));
      input.value = tail.replace(/^\s+/, '');
    } else showError('');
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
      showError('');
      announce(`Removed ${removed}. ${summary()}`);
      openList();
    }
  });

  listbox.addEventListener('mousedown', (ev) => ev.preventDefault());
  listbox.addEventListener('click', (ev) => {
    const li = ev.target.closest('[role="option"]');
    if (li) { commit(li.dataset.value); input.focus(); }
  });

  chipList.addEventListener('click', (ev) => {
    const btn = ev.target.closest('.hv-chip-x');
    if (!btn) return;
    const removed = widget.removeTag(Number(btn.dataset.index));
    renderChips();
    showError('');
    announce(`Removed ${removed}. ${summary()}`);
    input.focus();
  });

  field.addEventListener('mousedown', (ev) => {
    if (ev.target === field || ev.target === chipList) { ev.preventDefault(); input.focus(); }
  });
  input.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== input) closeList(); }, 120));
  input.addEventListener('focus', () => openList());

  clearBtn.addEventListener('click', () => {
    widget.clear();
    showError('');
    renderChips();
    announce('Day reset. All tags cleared.');
    input.focus();
  });

  copyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(widget.toHashtags().join(' '));
      announce('Hashtags copied to the clipboard.');
    } catch (e) {
      announce('Copy is blocked in this browser; select the hashtag list instead.');
    }
  });

  renderChips();
}

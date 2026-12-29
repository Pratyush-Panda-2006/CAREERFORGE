const DEFAULT_SUGGESTIONS = [
  'cold-chain',
  'priority-air',
  'ocean-fcl',
  'ocean-lcl',
  'customs-hold',
  'hazmat-cert',
  'cross-dock',
  'port-rotterdam',
  'port-singapore',
  'last-mile',
  'intermodal-rail',
  'bonded-warehouse',
];

export class SupplyChainLogisticsTagInput {
  constructor(suggestions = DEFAULT_SUGGESTIONS, maxTags = 10) {
    this.suggestions = [...suggestions];
    this.maxTags = maxTags;
    this.tags = [];
  }

  addTag(label) {
    const clean = String(label || '').trim();
    if (!clean) return { ok: false, reason: 'Tag cannot be empty.' };
    if (this.tags.length >= this.maxTags) {
      return { ok: false, reason: `Maximum limit of ${this.maxTags} tags reached.` };
    }
    const lower = clean.toLowerCase();
    if (this.tags.some((t) => t.toLowerCase() === lower)) {
      return { ok: false, reason: `Duplicate tag "${clean}" ignored.` };
    }
    this.tags.push(clean);
    return { ok: true, tag: clean };
  }

  removeTag(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.tags.length) {
      return null;
    }
    const [removed] = this.tags.splice(index, 1);
    return removed;
  }

  clearTags() {
    this.tags = [];
  }

  filterSuggestions(query) {
    const q = String(query || '').trim().toLowerCase();
    const existing = new Set(this.tags.map((t) => t.toLowerCase()));
    return this.suggestions.filter((s) => {
      const lower = s.toLowerCase();
      if (existing.has(lower)) return false;
      return !q || lower.includes(q);
    });
  }

  getTags() {
    return [...this.tags];
  }
}

if (typeof document !== 'undefined') {
  const widget = new SupplyChainLogisticsTagInput();
  const chipList = document.getElementById('chip-list');
  const input = document.getElementById('tag-input');
  const listEl = document.getElementById('tag-suggestions');
  const countEl = document.getElementById('tag-count');
  const statusEl = document.getElementById('tag-status');
  const clearBtn = document.getElementById('clear-tags');

  let activeIndex = -1;
  let currentMatches = [];

  const setStatus = (msg, isError = false) => {
    statusEl.textContent = msg;
    statusEl.classList.toggle('is-error', isError);
  };

  const renderTags = () => {
    const tags = widget.getTags();
    const chips = tags.map((tag, idx) => {
      const pill = document.createElement('span');
      pill.className = 'chip';

      const text = document.createElement('span');
      text.textContent = tag;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip-remove';
      btn.dataset.removeIdx = String(idx);
      btn.setAttribute('aria-label', `Remove tag ${tag}`);
      btn.textContent = '×';

      pill.append(text, btn);
      return pill;
    });

    chipList.replaceChildren(...chips);
    countEl.textContent = `${tags.length} / ${widget.maxTags} Tags`;
    countEl.classList.toggle('at-limit', tags.length >= widget.maxTags);
  };

  const closeSuggestions = () => {
    listEl.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    activeIndex = -1;
  };

  const renderSuggestions = (query) => {
    currentMatches = widget.filterSuggestions(query);
    if (currentMatches.length === 0) {
      closeSuggestions();
      return;
    }
    const items = currentMatches.map((item, idx) => {
      const li = document.createElement('li');
      li.className = 'suggestion-item';
      li.role = 'option';
      li.textContent = item;
      li.dataset.value = item;
      if (idx === activeIndex) {
        li.classList.add('is-active');
        li.setAttribute('aria-selected', 'true');
      }
      return li;
    });
    listEl.replaceChildren(...items);
    listEl.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  };

  const commitValue = (raw) => {
    const parts = String(raw).split(',');
    let addedAny = false;
    for (const part of parts) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const res = widget.addTag(trimmed);
      if (res.ok) {
        addedAny = true;
        setStatus(`Added tag "${res.tag}".`);
      } else {
        setStatus(res.reason, true);
      }
    }
    if (addedAny || raw.includes(',')) {
      input.value = '';
    }
    renderTags();
    renderSuggestions(input.value);
  };

  input.addEventListener('input', () => {
    activeIndex = -1;
    if (input.value.includes(',')) {
      commitValue(input.value);
      return;
    }
    renderSuggestions(input.value);
  });

  input.addEventListener('focus', () => {
    renderSuggestions(input.value);
  });

  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'ArrowDown' && !listEl.hidden) {
      ev.preventDefault();
      activeIndex = (activeIndex + 1) % currentMatches.length;
      renderSuggestions(input.value);
    } else if (ev.key === 'ArrowUp' && !listEl.hidden) {
      ev.preventDefault();
      activeIndex = (activeIndex - 1 + currentMatches.length) % currentMatches.length;
      renderSuggestions(input.value);
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      if (!listEl.hidden && activeIndex >= 0 && currentMatches[activeIndex]) {
        commitValue(currentMatches[activeIndex]);
        activeIndex = -1;
      } else if (input.value.trim()) {
        commitValue(input.value);
      }
    } else if (ev.key === 'Escape') {
      closeSuggestions();
    } else if (ev.key === 'Backspace' && input.value === '' && widget.tags.length > 0) {
      const removed = widget.removeTag(widget.tags.length - 1);
      if (removed) setStatus(`Removed tag "${removed}".`);
      renderTags();
      renderSuggestions('');
    }
  });

  listEl.addEventListener('mousedown', (ev) => {
    const item = ev.target.closest('[data-value]');
    if (!item) return;
    ev.preventDefault();
    commitValue(item.dataset.value);
    activeIndex = -1;
  });

  chipList.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-remove-idx]');
    if (!btn) return;
    const removed = widget.removeTag(Number(btn.dataset.removeIdx));
    if (removed) setStatus(`Removed tag "${removed}".`);
    renderTags();
    renderSuggestions(input.value);
  });

  input.addEventListener('blur', () => {
    setTimeout(closeSuggestions, 120);
  });

  clearBtn.addEventListener('click', () => {
    widget.clearTags();
    renderTags();
    renderSuggestions(input.value);
    setStatus('Cleared all tags.');
    input.focus();
  });

  widget.addTag('ocean-fcl');
  widget.addTag('priority-air');
  renderTags();
}

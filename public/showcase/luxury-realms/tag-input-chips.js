const DEFAULT_SUGGESTIONS = ['Architecture', 'Beachfront', 'Chauffeur', 'Fine dining', 'Gallery', 'Ocean view', 'Penthouse', 'Spa', 'Villa', 'Yacht'];

function normalizeTag(label) {
  return typeof label === 'string' ? label.trim().replace(/\s+/g, ' ') : '';
}

export class LuxuryRealmsTagInput {
  #tags = [];
  #suggestions;
  #limit;

  constructor(suggestions = DEFAULT_SUGGESTIONS, limit = 6) {
    if (!Array.isArray(suggestions) || !Number.isInteger(limit) || limit < 1) {
      throw new TypeError('Provide a suggestion list and a positive tag limit.');
    }
    const unique = new Map();
    for (const suggestion of suggestions) {
      const tag = normalizeTag(suggestion);
      if (tag && !unique.has(tag.toLowerCase())) unique.set(tag.toLowerCase(), tag);
    }
    this.#suggestions = [...unique.values()];
    this.#limit = limit;
  }

  get limit() { return this.#limit; }

  addTag(label) {
    const tag = normalizeTag(label);
    if (!tag || this.#tags.length >= this.#limit || this.#tags.some(t => t.toLowerCase() === tag.toLowerCase())) return false;
    this.#tags.push(tag);
    return true;
  }

  removeTag(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.#tags.length) return false;
    this.#tags.splice(index, 1);
    return true;
  }

  filterSuggestions(query = '') {
    if (this.#tags.length >= this.#limit) return [];
    const search = normalizeTag(query).toLowerCase();
    const added = new Set(this.#tags.map(tag => tag.toLowerCase()));
    return this.#suggestions.filter(tag => tag.toLowerCase().includes(search) && !added.has(tag.toLowerCase()));
  }

  getTags() { return [...this.#tags]; }
}

function mountTagInput() {
  const get = id => document.getElementById(id);
  const widget = new LuxuryRealmsTagInput();
  const input = get('tag-input');
  const chips = get('chips');
  const list = get('suggestions');
  const status = get('status');
  let active = -1;
  let options = [];
  let open = false;
  let composing = false;

  function renderChips() {
    const tags = widget.getTags();
    const fragment = document.createDocumentFragment();
    tags.forEach((tag, index) => {
      const chip = document.createElement('span');
      chip.className = 'chip';
      const label = document.createElement('span');
      label.textContent = tag;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.dataset.index = index;
      remove.setAttribute('aria-label', 'Remove ' + tag);
      remove.textContent = '×';
      chip.append(label, remove);
      fragment.append(chip);
    });
    chips.replaceChildren(fragment);
    get('counter').textContent = tags.length + ' / ' + widget.limit;
    input.placeholder = tags.length >= widget.limit ? 'Tag limit reached' : 'Type a tag…';
  }

  function renderOptions() {
    options = open ? widget.filterSuggestions(input.value) : [];
    if (active >= options.length) active = -1;
    list.replaceChildren();
    options.forEach((option, index) => {
      const item = document.createElement('li');
      item.id = 'tag-option-' + index;
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', String(index === active));
      item.dataset.index = index;
      item.textContent = option;
      list.append(item);
    });
    list.hidden = !options.length;
    input.setAttribute('aria-expanded', String(!list.hidden));
    if (active >= 0) {
      input.setAttribute('aria-activedescendant', 'tag-option-' + active);
      list.children[active]?.scrollIntoView({ block: 'nearest' });
    } else input.removeAttribute('aria-activedescendant');
  }

  function add(label) {
    const accepted = widget.addTag(label);
    if (accepted) status.textContent = 'Tag added.';
    else if (normalizeTag(label)) {
      status.textContent = widget.getTags().length >= widget.limit ? 'Tag limit reached.' : 'Duplicate tag already exists.';
    }
    return accepted;
  }

  function commit(label) {
    if (!normalizeTag(label)) return;
    const accepted = add(label);
    if (accepted || widget.getTags().some(tag => tag.toLowerCase() === normalizeTag(label).toLowerCase())) input.value = '';
    active = -1;
    renderChips();
    renderOptions();
  }

  function tokenize() {
    const parts = input.value.split(',');
    if (parts.length > 1) {
      const remainder = parts.pop();
      const unprocessed = [];
      let duplicates = 0;
      for (const part of parts) {
        const tag = normalizeTag(part);
        if (!tag) continue;
        if (widget.getTags().some(existing => existing.toLowerCase() === tag.toLowerCase())) duplicates++;
        else if (widget.getTags().length >= widget.limit) unprocessed.push(part);
        else add(part);
      }
      input.value = [...unprocessed, remainder].join(',');
      if (unprocessed.length) status.textContent = 'Tag limit reached. Remaining tags are still in the input.';
      else if (duplicates) status.textContent = 'Skipped ' + duplicates + (duplicates === 1 ? ' duplicate tag.' : ' duplicate tags.');
      renderChips();
    }
    active = -1;
    open = true;
    renderOptions();
  }

  input.addEventListener('compositionstart', () => { composing = true; });
  input.addEventListener('compositionend', () => { composing = false; tokenize(); });
  input.addEventListener('input', () => { if (!composing) tokenize(); });
  input.addEventListener('focus', () => { open = true; renderOptions(); });
  input.addEventListener('blur', () => { open = false; active = -1; renderOptions(); });
  input.addEventListener('keydown', event => {
    if (composing || event.isComposing) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      open = true;
      renderOptions();
      if (!options.length) return;
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      active = active < 0 ? (direction > 0 ? 0 : options.length - 1) : (active + direction + options.length) % options.length;
      renderOptions();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      commit(active >= 0 ? options[active] : input.value);
    } else if (event.key === 'Escape') {
      open = false;
      active = -1;
      renderOptions();
    } else if (event.key === 'Backspace' && !input.value) {
      const last = widget.getTags().length - 1;
      if (widget.removeTag(last)) {
        status.textContent = 'Last tag removed.';
        renderChips();
        renderOptions();
      }
    }
  });
  list.addEventListener('pointerdown', event => event.preventDefault());
  list.addEventListener('click', event => {
    const option = event.target.closest('[role="option"]');
    if (option) {
      commit(options[Number(option.dataset.index)]);
      input.focus();
    }
  });
  chips.addEventListener('click', event => {
    const button = event.target.closest('button[data-index]');
    if (button && widget.removeTag(Number(button.dataset.index))) {
      status.textContent = 'Tag removed.';
      renderChips();
      input.focus();
      renderOptions();
    }
  });
  renderChips();
}

if (typeof document !== 'undefined' && document.getElementById('tag-widget')) mountTagInput();

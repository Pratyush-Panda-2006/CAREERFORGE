export class EdtechAcademyTagInput {
  constructor(options = {}) {
    this.tags = [];
    this.suggestions = options.suggestions ?? [
      'indie-rock',
      'electronic',
      'acoustic',
      'jazz-fusion',
      'main-stage',
      'night-market',
      'vip-lounge',
      'laser-show',
      'food-trucks',
      'family-friendly',
    ];
    this.maxTags = options.maxTags ?? 8;
  }

  addTag(label) {
    const clean = String(label ?? '').trim();
    if (!clean) return { added: false, reason: 'empty' };
    if (this.tags.length >= this.maxTags) return { added: false, reason: 'max-reached' };
    const lower = clean.toLowerCase();
    if (this.tags.some((t) => t.toLowerCase() === lower)) {
      return { added: false, reason: 'duplicate' };
    }
    this.tags.push(clean);
    return { added: true, reason: null };
  }

  removeTag(index) {
    if (index < 0 || index >= this.tags.length) return false;
    this.tags.splice(index, 1);
    return true;
  }

  filterSuggestions(query = '') {
    const q = String(query ?? '').trim().toLowerCase();
    const existing = new Set(this.tags.map((t) => t.toLowerCase()));
    return this.suggestions.filter(
      (s) => !existing.has(s.toLowerCase()) && (!q || s.toLowerCase().includes(q))
    );
  }

  getTags() {
    return [...this.tags];
  }
}

if (typeof document !== 'undefined') {
  const widget = new EdtechAcademyTagInput({ maxTags: 8 });
  const chipContainer = document.getElementById('chipContainer');
  const tagInput = document.getElementById('tagInput');
  const suggestionList = document.getElementById('suggestionList');
  const counterBadge = document.getElementById('counterBadge');
  const dupNotice = document.getElementById('dupNotice');
  let activeIdx = -1;
  let currentSuggestions = [];

  const showNotice = (msg) => {
    dupNotice.hidden = !msg;
    dupNotice.textContent = msg;
    if (msg) setTimeout(() => { dupNotice.hidden = true; }, 1600);
  };

  const renderChips = () => {
    chipContainer.querySelectorAll('.chip').forEach((el) => el.remove());
    widget.getTags().forEach((tag, idx) => {
      const chip = document.createElement('span');
      chip.className = 'chip';
      chip.appendChild(document.createTextNode(tag));
      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.setAttribute('aria-label', `Remove ${tag}`);
      removeBtn.dataset.idx = String(idx);
      removeBtn.textContent = '×';
      chip.appendChild(removeBtn);
      chipContainer.insertBefore(chip, tagInput);
    });
    counterBadge.textContent = `${widget.getTags().length} / ${widget.maxTags}`;
  };

  const renderSuggestions = () => {
    currentSuggestions = widget.filterSuggestions(tagInput.value);
    if (!currentSuggestions.length || document.activeElement !== tagInput) {
      suggestionList.hidden = true;
      return;
    }
    suggestionList.hidden = false;
    const frag = document.createDocumentFragment();
    currentSuggestions.forEach((s, i) => {
      const li = document.createElement('li');
      if (i === activeIdx) li.className = 'active';
      li.dataset.value = s;
      li.textContent = s;
      frag.appendChild(li);
    });
    suggestionList.replaceChildren(frag);
  };

  const commit = (val) => {
    const res = widget.addTag(val);
    if (res.added) {
      tagInput.value = '';
      activeIdx = -1;
      renderChips();
      renderSuggestions();
    } else if (res.reason === 'duplicate') {
      showNotice(`"${val.trim()}" is already added.`);
    } else if (res.reason === 'max-reached') {
      showNotice(`Maximum of ${widget.maxTags} tags reached.`);
    }
  };

  chipContainer?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-idx]');
    if (btn) {
      widget.removeTag(Number(btn.dataset.idx));
      renderChips();
      renderSuggestions();
      return;
    }
    tagInput?.focus();
  });

  suggestionList?.addEventListener('mousedown', (e) => {
    const li = e.target.closest('li[data-value]');
    if (!li) return;
    e.preventDefault();
    commit(li.dataset.value);
  });

  tagInput?.addEventListener('input', () => {
    activeIdx = -1;
    renderSuggestions();
  });
  tagInput?.addEventListener('focus', renderSuggestions);
  tagInput?.addEventListener('blur', () => { suggestionList.hidden = true; });

  tagInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      if (activeIdx >= 0 && currentSuggestions[activeIdx]) {
        commit(currentSuggestions[activeIdx]);
      } else {
        commit(tagInput.value.replace(/,$/, ''));
      }
    } else if (e.key === 'Backspace' && tagInput.value === '') {
      const len = widget.getTags().length;
      if (len > 0) {
        widget.removeTag(len - 1);
        renderChips();
        renderSuggestions();
      }
    } else if (e.key === 'ArrowDown' && currentSuggestions.length) {
      e.preventDefault();
      activeIdx = (activeIdx + 1) % currentSuggestions.length;
      renderSuggestions();
    } else if (e.key === 'ArrowUp' && currentSuggestions.length) {
      e.preventDefault();
      activeIdx = (activeIdx - 1 + currentSuggestions.length) % currentSuggestions.length;
      renderSuggestions();
    }
  });

  widget.addTag('main-stage');
  renderChips();
}

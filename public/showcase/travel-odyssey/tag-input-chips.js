export class TravelOdysseyTagInput {
  constructor({ suggestions = [], maxTags = 10 } = {}) {
    this.tags = [];
    this.suggestions = suggestions;
    this.maxTags = maxTags;
  }

  addTag(label) {
    const clean = String(label).trim();
    if (!clean) return { added: false, reason: 'empty' };
    if (this.tags.length >= this.maxTags) return { added: false, reason: 'max_limit' };
    const exists = this.tags.some((t) => t.toLowerCase() === clean.toLowerCase());
    if (exists) return { added: false, reason: 'duplicate' };
    this.tags.push(clean);
    return { added: true, tag: clean };
  }

  removeTag(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.tags.length) {
      return null;
    }
    const [removed] = this.tags.splice(index, 1);
    return removed;
  }

  filterSuggestions(query) {
    const q = String(query).trim().toLowerCase();
    const selected = new Set(this.tags.map((t) => t.toLowerCase()));
    return this.suggestions.filter(
      (s) => !selected.has(s.toLowerCase()) && (!q || s.toLowerCase().includes(q))
    );
  }

  getTags() {
    return [...this.tags];
  }
}

if (typeof document !== 'undefined') {
  const tagInput = new TravelOdysseyTagInput({
    suggestions: ['Tokyo', 'Kyoto', 'Paris', 'Reykjavik', 'DirectFlight', 'WindowSeat', 'CarryOn', 'RailPass', 'BoutiqueHotel', 'EcoStay'],
    maxTags: 8,
  });
  tagInput.addTag('Tokyo');
  tagInput.addTag('RailPass');

  const chipContainer = document.getElementById('chipContainer');
  const tagText = document.getElementById('tagText');
  const suggestionList = document.getElementById('suggestionList');
  const statusMsg = document.getElementById('statusMsg');

  const render = () => {
    chipContainer.replaceChildren();
    tagInput.getTags().forEach((tag, idx) => {
      const chip = document.createElement('span');
      chip.className = 'chip';
      const label = document.createElement('span');
      label.textContent = tag;
      const rmBtn = document.createElement('button');
      rmBtn.type = 'button';
      rmBtn.className = 'chip-remove';
      rmBtn.textContent = '×';
      rmBtn.setAttribute('aria-label', `Remove ${tag}`);
      rmBtn.addEventListener('click', () => {
        tagInput.removeTag(idx);
        statusMsg.textContent = '';
        render();
      });
      chip.append(label, rmBtn);
      chipContainer.appendChild(chip);
    });

    const matches = tagInput.filterSuggestions(tagText.value);
    suggestionList.replaceChildren();
    matches.forEach((item) => {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'suggestion-btn';
      btn.textContent = item;
      btn.addEventListener('click', () => {
        const res = tagInput.addTag(item);
        statusMsg.textContent = res.added ? `Added "${res.tag}"` : `Blocked: ${res.reason}`;
        tagText.value = '';
        render();
      });
      li.appendChild(btn);
      suggestionList.appendChild(li);
    });
  };

  tagText.addEventListener('input', render);
  tagText.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      const res = tagInput.addTag(tagText.value);
      if (!res.added) {
        statusMsg.textContent = res.reason === 'duplicate' ? 'Duplicate tag blocked!' : `Cannot add (${res.reason})`;
      } else {
        statusMsg.textContent = `Added "${res.tag}"`;
        tagText.value = '';
      }
      render();
    } else if (e.key === 'Backspace' && !tagText.value && tagInput.getTags().length > 0) {
      tagInput.removeTag(tagInput.getTags().length - 1);
      render();
    }
  });

  render();
}

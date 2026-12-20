export class AgritechPrecisionFarmingTagInput {
  constructor(suggestions = ['realtime', 'analytics', 'distributed', 'telemetry', 'edge', 'cloud']) {
    this.tags = []; this.suggestions = suggestions;
  }
  addTag(label) {
    const clean = String(label || '').trim();
    if (!clean) return false;
    if (this.tags.some((t) => t.toLowerCase() === clean.toLowerCase())) return false;
    this.tags.push(clean); return true;
  }
  removeTag(index) { if (index >= 0 && index < this.tags.length) this.tags.splice(index, 1); }
  filterSuggestions(query) { const q = String(query || '').toLowerCase(); return this.suggestions.filter((s) => s.toLowerCase().includes(q) && !this.tags.some((t) => t.toLowerCase() === s.toLowerCase())); }
  getTags() { return [...this.tags]; }
}
if (typeof document !== 'undefined') {
  const widget = new AgritechPrecisionFarmingTagInput(); widget.addTag('realtime');
  const inEl = document.getElementById('tag-in'); const listEl = document.getElementById('tag-list'); const sugEl = document.getElementById('tag-sug');
  const render = () => {
    listEl.replaceChildren(...widget.getTags().map((t, i) => {
      const span = document.createElement('span');
      span.className = 'chip';
      span.textContent = `${t} `;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.rm = String(i);
      btn.className = 'secondary';
      btn.style.padding = '1px 6px';
      btn.textContent = '×';
      span.appendChild(btn);
      return span;
    }));
    sugEl.textContent = `Suggestions: ${widget.filterSuggestions(inEl.value).join(', ')}`;
  };
  document.getElementById('tag-add').addEventListener('click', () => { if (widget.addTag(inEl.value)) inEl.value = ''; render(); });
  listEl.addEventListener('click', (ev) => { const b = ev.target.closest('[data-rm]'); if (b) { widget.removeTag(Number(b.dataset.rm)); render(); } });
  inEl.addEventListener('input', render); render();
}
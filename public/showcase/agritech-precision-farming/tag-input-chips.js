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
    listEl.innerHTML = widget.getTags().map((t, i) => `<span class="chip">${t} <button type="button" data-rm="${i}" class="secondary" style="padding:1px 6px">×</button></span>`).join('');
    sugEl.textContent = `Suggestions: ${widget.filterSuggestions(inEl.value).join(', ')}`;
  };
  document.getElementById('tag-add').addEventListener('click', () => { if (widget.addTag(inEl.value)) inEl.value = ''; render(); });
  listEl.addEventListener('click', (ev) => { const b = ev.target.closest('[data-rm]'); if (b) { widget.removeTag(Number(b.dataset.rm)); render(); } });
  inEl.addEventListener('input', render); render();
}
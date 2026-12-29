export class LegalSmartContractsEmptyState {
  constructor(cardEl = null) {
    this.cardEl = cardEl;
    this.resetHandler = null;
    this.isEmpty = true;
  }
  render(config = {}) {
    if (!this.cardEl) return;
    const titleEl = this.cardEl.querySelector('#empty-title');
    const descEl = this.cardEl.querySelector('#empty-desc');
    if (titleEl && config.title) titleEl.textContent = config.title;
    if (descEl && config.description) descEl.textContent = config.description;
  }
  onReset(callback) {
    this.resetHandler = typeof callback === 'function' ? callback : null;
  }
  triggerReset() {
    if (this.resetHandler) this.resetHandler();
  }
  toggleEmpty(isEmpty) {
    this.isEmpty = Boolean(isEmpty);
    if (this.cardEl) this.cardEl.hidden = !this.isEmpty;
    return this.isEmpty;
  }
}

if (typeof document !== 'undefined') {
  const cardEl = document.getElementById('empty-card');
  const listEl = document.getElementById('data-list');
  const state = new LegalSmartContractsEmptyState(cardEl);
  let items = [];

  const syncView = () => {
    const empty = items.length === 0;
    state.toggleEmpty(empty);
    listEl.hidden = empty;
    listEl.replaceChildren(...items.map((label) => {
      const div = document.createElement('div');
      div.className = 'sample-item';
      div.textContent = label;
      return div;
    }));
  };

  state.onReset(() => {
    items = [];
    state.render({
      title: 'Filters cleared — no contracts yet',
      description: 'Use "Add Sample" to populate example contracts in this workspace.',
    });
    syncView();
  });

  document.getElementById('btn-reset-filters').addEventListener('click', () => state.triggerReset());
  document.getElementById('btn-seed').addEventListener('click', () => {
    items = ['Sample contracts #1', 'Sample contracts #2', 'Sample contracts #3'];
    syncView();
  });
  document.getElementById('toggle-empty').addEventListener('click', () => {
    items = items.length ? [] : ['Sample contracts #1', 'Sample contracts #2'];
    syncView();
  });
  syncView();
}

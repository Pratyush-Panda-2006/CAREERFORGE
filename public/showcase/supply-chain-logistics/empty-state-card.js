export class SupplyChainLogisticsEmptyState {
  constructor(rootEl) {
    this.rootEl = rootEl;
    this.resetCallbacks = new Set();
  }

  render(config = {}) {
    if (!this.rootEl) return;
    const title = this.rootEl.querySelector('#empty-title');
    const desc = this.rootEl.querySelector('#empty-desc');
    if (title && config.title) title.textContent = config.title;
    if (desc && config.description) desc.textContent = config.description;
  }

  onReset(callback) {
    this.resetCallbacks.add(callback);
    return () => this.resetCallbacks.delete(callback);
  }

  triggerReset() {
    for (const cb of this.resetCallbacks) cb();
  }

  toggleEmpty(isEmpty) {
    if (!this.rootEl) return;
    this.rootEl.classList.toggle('is-hidden', !isEmpty);
  }
}

if (typeof document !== 'undefined') {
  const card = document.getElementById('empty-card');
  const empty = new SupplyChainLogisticsEmptyState(card);
  let visible = true;
  empty.onReset(() => empty.render({ title: 'Filters cleared', description: 'Showing all default items.' }));
  document.getElementById('btn-reset')?.addEventListener('click', () => empty.triggerReset());
  document.getElementById('btn-seed')?.addEventListener('click', () => {
    visible = false;
    empty.toggleEmpty(visible);
  });
  document.getElementById('btn-toggle')?.addEventListener('click', () => {
    visible = !visible;
    empty.toggleEmpty(visible);
  });
}

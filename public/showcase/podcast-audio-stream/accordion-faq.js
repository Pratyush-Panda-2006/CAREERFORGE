export class PodcastAudioStreamAccordion {
  constructor(root = null, { multiOpen = true } = {}) {
    this.root = root;
    this.multiOpen = multiOpen;
    this.openIndices = new Set();
    this.triggers = root ? [...root.querySelectorAll('.acc-trigger')] : [];
    this.panels = root ? [...root.querySelectorAll('.acc-panel')] : [];
  }

  toggleItem(index) {
    const isOpen = this.openIndices.has(index);
    if (!this.multiOpen) {
      this.openIndices.clear();
    }
    if (isOpen) {
      this.openIndices.delete(index);
    } else {
      this.openIndices.add(index);
    }
    this.#syncDom();
    return this.openIndices.has(index);
  }

  expandAll() {
    this.triggers.forEach((_, idx) => this.openIndices.add(idx));
    this.#syncDom();
  }

  collapseAll() {
    this.openIndices.clear();
    this.#syncDom();
  }

  handleKeyNavigation(event) {
    const currentIdx = this.triggers.indexOf(event.target);
    if (currentIdx < 0) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      this.triggers[(currentIdx + 1) % this.triggers.length]?.focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      this.triggers[(currentIdx - 1 + this.triggers.length) % this.triggers.length]?.focus();
    }
  }

  #syncDom() {
    this.triggers.forEach((btn, idx) => {
      const open = this.openIndices.has(idx);
      btn.setAttribute('aria-expanded', String(open));
      if (this.panels[idx]) {
        this.panels[idx].hidden = !open;
      }
    });
  }
}

if (typeof document !== 'undefined') {
  const listEl = document.getElementById('acc-list');
  const acc = new PodcastAudioStreamAccordion(listEl);
  acc.triggers.forEach((btn, idx) => {
    btn.addEventListener('click', () => acc.toggleItem(idx));
    btn.addEventListener('keydown', (ev) => acc.handleKeyNavigation(ev));
  });
  document.getElementById('acc-expand')?.addEventListener('click', () => acc.expandAll());
  document.getElementById('acc-collapse')?.addEventListener('click', () => acc.collapseAll());
}

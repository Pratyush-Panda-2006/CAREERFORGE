/**
 * TERRA-AGRI - accessible FAQ accordion (single-open or multi-open).
 *
 * Follows the WAI-ARIA accordion pattern: each header is a button with
 * aria-expanded / aria-controls, ArrowUp/ArrowDown/Home/End move focus
 * between headers. State helpers are pure and exported for `node --test`.
 */

export const MODES = Object.freeze(['single', 'multi']);

export function normalizeMode(mode) {
  return MODES.includes(mode) ? mode : 'single';
}

/** Returns a new Set with `index` toggled. In single mode at most one stays open. */
export function toggleInSet(openSet, index, mode = 'single') {
  const next = new Set(openSet);
  if (next.has(index)) {
    next.delete(index);
    return next;
  }
  if (normalizeMode(mode) === 'single') next.clear();
  next.add(index);
  return next;
}

/** Index to focus after a navigation key, or null when the key is not handled. Wraps around. */
export function nextIndex(current, key, count) {
  if (count <= 0) return null;
  switch (key) {
    case 'ArrowDown': return (current + 1) % count;
    case 'ArrowUp': return (current - 1 + count) % count;
    case 'Home': return 0;
    case 'End': return count - 1;
    default: return null;
  }
}

export class AgritechPrecisionFarmingAccordion {
  constructor(root = null, options = {}) {
    this.root = root;
    this.headers = options.headers ?? (root ? Array.from(root.querySelectorAll('[data-acc-header]')) : []);
    this.count = options.count ?? this.headers.length;
    this.mode = normalizeMode(options.mode ?? root?.getAttribute?.('data-acc-mode'));
    this.open = new Set();
    this.handlers = [];
    if (root) {
      this.modeToggle = root.querySelector('[data-acc-mode-toggle]');
      this.statusEl = root.querySelector('[data-acc-status]');
      this.headers.forEach((header, i) => {
        if (header.getAttribute('aria-expanded') === 'true') this.open.add(i);
      });
      if (this.mode === 'single' && this.open.size > 1) this.open = new Set([Math.min(...this.open)]);
    }
  }

  isOpen(index) {
    return this.open.has(index);
  }

  /** Opens or closes one item. Returns whether it is open afterwards. */
  toggleItem(index) {
    const i = Number(index);
    if (!Number.isInteger(i) || i < 0 || i >= this.count) return false;
    this.open = toggleInSet(this.open, i, this.mode);
    this.render();
    return this.open.has(i);
  }

  /** Opens every item. Several open panels need multi mode, so this switches to it. */
  expandAll() {
    if (this.mode === 'single') this.setMode('multi');
    this.open = new Set(Array.from({ length: this.count }, (_, i) => i));
    this.render();
    this.announce('All answers expanded');
    return this.open.size;
  }

  collapseAll() {
    this.open = new Set();
    this.render();
    this.announce('All answers collapsed');
    return 0;
  }

  setMode(mode) {
    this.mode = normalizeMode(mode);
    if (this.mode === 'single' && this.open.size > 1) this.open = new Set([Math.min(...this.open)]);
    if (this.root) {
      this.root.setAttribute('data-acc-mode', this.mode);
      if (this.modeToggle) this.modeToggle.checked = this.mode === 'multi';
    }
    this.render();
    return this.mode;
  }

  /** Arrow keys, Home and End move focus between headers. Returns the focused index or null. */
  handleKeyNavigation(event) {
    const current = this.headers.indexOf(event?.target);
    if (current === -1) return null;
    const target = nextIndex(current, event.key, this.headers.length);
    if (target === null) return null;
    event.preventDefault?.();
    this.headers[target].focus?.();
    return target;
  }

  render() {
    this.headers.forEach((header, i) => {
      const open = this.open.has(i);
      header.setAttribute('aria-expanded', String(open));
      const item = header.closest?.('[data-acc-item]');
      if (item) item.setAttribute('data-open', String(open));
    });
  }

  announce(message) {
    if (this.statusEl) this.statusEl.textContent = message;
  }

  on(el, type, handler) {
    if (!el) return;
    el.addEventListener(type, handler);
    this.handlers.push(() => el.removeEventListener(type, handler));
  }

  bind() {
    if (!this.root) return this;
    this.headers.forEach((header, i) => {
      this.on(header, 'click', () => this.toggleItem(i));
      this.on(header, 'keydown', (event) => this.handleKeyNavigation(event));
    });
    this.on(this.root.querySelector('[data-acc-action="expand"]'), 'click', () => this.expandAll());
    this.on(this.root.querySelector('[data-acc-action="collapse"]'), 'click', () => this.collapseAll());
    this.on(this.modeToggle, 'change', () => {
      this.setMode(this.modeToggle.checked ? 'multi' : 'single');
      this.announce(this.mode === 'multi' ? 'Several answers can stay open' : 'One answer open at a time');
    });
    this.setMode(this.mode);
    return this;
  }

  destroy() {
    this.handlers.splice(0).forEach((off) => off());
  }
}

export function initAccordions(doc = typeof document === 'undefined' ? null : document) {
  if (!doc) return [];
  return Array.from(doc.querySelectorAll('[data-accordion]')).map((root) => new AgritechPrecisionFarmingAccordion(root).bind());
}

if (typeof document !== 'undefined') {
  const boot = () => { window.__ACC_INSTANCES__ = initAccordions(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
}

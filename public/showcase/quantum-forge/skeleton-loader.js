/**
 * QUANTUM FORGE - shimmer skeleton placeholders with a simulated async fetch.
 *
 * Data helpers are pure and exported for `node --test`. QuantumForgeSkeletonLoader only
 * touches the DOM when it is given a root element, and it builds cards with
 * textContent, never innerHTML.
 */

export const DEFAULT_DELAY_MS = 1200;
export const MAX_DELAY_MS = 10000;

export const DEFAULT_ITEMS = Object.freeze([
  {
    "title": "State vector",
    "meta": "2 qubits",
    "stat": "4 amps",
    "body": "Complex amplitudes for each basis state, updated after every gate in the circuit."
  },
  {
    "title": "Bloch sphere q0",
    "meta": "Single qubit",
    "stat": "Plus state",
    "body": "Three-dimensional pointer showing where the first qubit sits between zero and one."
  },
  {
    "title": "Measurement histogram",
    "meta": "1,000 shots",
    "stat": "49.6% / 50.4%",
    "body": "Counts of each measured outcome after sampling the circuit many times."
  },
  {
    "title": "Gate sequence",
    "meta": "Circuit depth",
    "stat": "5 gates",
    "body": "Ordered list of Hadamard, controlled NOT and phase gates in the current circuit."
  },
  {
    "title": "Noise model",
    "meta": "Optional",
    "stat": "0.5% error",
    "body": "Adds small random errors to each gate to show how noise changes the results."
  },
  {
    "title": "Fidelity check",
    "meta": "Compared to ideal",
    "stat": "0.987",
    "body": "A score of how closely the noisy result matches the ideal noise-free distribution."
  }
].map((item) => Object.freeze(item)));

export function normalizeDelay(delayMs, fallback = DEFAULT_DELAY_MS) {
  const n = Number(delayMs);
  if (delayMs === undefined || delayMs === null || delayMs === '' || !Number.isFinite(n)) return fallback;
  return Math.min(MAX_DELAY_MS, Math.max(0, Math.round(n)));
}

/** Keeps the four text fields, trimmed, and drops items without a title. */
export function normalizeItems(items) {
  if (!Array.isArray(items)) return [];
  return items
    .filter((item) => item && typeof item === 'object')
    .map((item) => ({
      title: String(item.title ?? '').trim(),
      meta: String(item.meta ?? '').trim(),
      stat: String(item.stat ?? '').trim(),
      body: String(item.body ?? '').trim()
    }))
    .filter((item) => item.title !== '');
}

const defaultTimers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id)
};

export class QuantumForgeSkeletonLoader {
  constructor(root = null, options = {}) {
    this.root = root;
    this.doc = options.document ?? root?.ownerDocument ?? null;
    this.items = normalizeItems(options.items ?? DEFAULT_ITEMS);
    this.skeletonCount = options.skeletonCount ?? (this.items.length || 3);
    this.timers = options.timers ?? defaultTimers;
    this.state = 'idle';
    this.request = 0;
    this.pending = null;
    this.handlers = [];
    if (root) {
      this.grid = root.querySelector('[data-sk-grid]');
      this.statusEl = root.querySelector('[data-sk-status]');
      this.delaySelect = root.querySelector('[data-sk-delay]');
    }
  }

  /** Shows shimmer placeholders and marks the region busy. Returns the placeholder count. */
  showSkeleton() {
    this.state = 'loading';
    if (this.root) {
      this.root.setAttribute('data-sk-state', 'loading');
      this.grid?.setAttribute('aria-busy', 'true');
      this.replaceCards(Array.from({ length: this.skeletonCount }, () => this.buildSkeletonCard()));
      this.announce(`Loading ${this.skeletonCount} cards`);
      this.syncButtons();
    }
    return this.skeletonCount;
  }

  /** Swaps the placeholders for real cards. Returns the cleaned items. */
  hydrateContent(items = this.items) {
    const clean = normalizeItems(items);
    this.cancelPending();
    this.state = 'loaded';
    if (this.root) {
      this.root.setAttribute('data-sk-state', 'loaded');
      this.grid?.setAttribute('aria-busy', 'false');
      this.replaceCards(clean.map((item) => this.buildCard(item)));
      this.announce(clean.length ? `${clean.length} cards loaded` : 'Nothing to show');
      this.syncButtons();
    }
    return clean;
  }

  /**
   * Shows the skeleton, waits delayMs, then hydrates. A newer call or a manual
   * state switch supersedes an older one, which then resolves to null.
   */
  simulateFetch(delayMs = DEFAULT_DELAY_MS) {
    const wait = normalizeDelay(delayMs);
    this.cancelPending();
    const token = ++this.request;
    this.showSkeleton();
    return new Promise((resolve) => {
      const id = this.timers.setTimeout(() => {
        if (token !== this.request) return resolve(null);
        this.pending = null;
        resolve(this.hydrateContent(this.items));
      }, wait);
      this.pending = { id, resolve };
    });
  }

  cancelPending() {
    if (!this.pending) return;
    this.timers.clearTimeout(this.pending.id);
    const { resolve } = this.pending;
    this.pending = null;
    this.request += 1;
    resolve(null);
  }

  replaceCards(nodes) {
    if (!this.grid) return;
    if (typeof this.grid.replaceChildren === 'function') this.grid.replaceChildren(...nodes);
    else this.grid.children = nodes;
  }

  el(tag, className, text) {
    const node = this.doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  buildSkeletonCard() {
    const card = this.el('li', 'sk-card sk-card--skeleton');
    card.setAttribute('aria-hidden', 'true');
    ['sk-bone sk-bone--tag', 'sk-bone sk-bone--title', 'sk-bone sk-bone--line', 'sk-bone sk-bone--line sk-bone--short']
      .forEach((cls) => card.append(this.el('span', cls)));
    return card;
  }

  buildCard(item) {
    const card = this.el('li', 'sk-card sk-card--loaded');
    const head = this.el('div', 'sk-card-head');
    head.append(this.el('span', 'sk-tag', item.meta), this.el('span', 'sk-stat', item.stat));
    card.append(head, this.el('h3', 'sk-card-title', item.title), this.el('p', 'sk-card-body', item.body));
    return card;
  }

  announce(message) {
    if (this.statusEl) this.statusEl.textContent = message;
  }

  syncButtons() {
    if (!this.root) return;
    this.root.querySelectorAll('[data-sk-action]').forEach((button) => {
      const action = button.getAttribute('data-sk-action');
      if (action === 'skeleton') button.setAttribute('aria-pressed', String(this.state === 'loading'));
      if (action === 'loaded') button.setAttribute('aria-pressed', String(this.state === 'loaded'));
    });
  }

  on(el, type, handler) {
    if (!el) return;
    el.addEventListener(type, handler);
    this.handlers.push(() => el.removeEventListener(type, handler));
  }

  bindControls() {
    if (!this.root) return this;
    this.root.querySelectorAll('[data-sk-action]').forEach((button) => {
      const action = button.getAttribute('data-sk-action');
      this.on(button, 'click', () => {
        if (action === 'skeleton') { this.cancelPending(); this.showSkeleton(); }
        else if (action === 'loaded') this.hydrateContent(this.items);
        else if (action === 'fetch') this.simulateFetch(this.delaySelect?.value);
      });
    });
    return this;
  }

  destroy() {
    this.cancelPending();
    this.handlers.splice(0).forEach((off) => off());
  }
}

export function initSkeletonLoaders(doc = typeof document === 'undefined' ? null : document) {
  if (!doc) return [];
  return Array.from(doc.querySelectorAll('[data-skeleton-loader]')).map((root) => {
    const loader = new QuantumForgeSkeletonLoader(root, { document: doc }).bindControls();
    loader.simulateFetch(DEFAULT_DELAY_MS);
    return loader;
  });
}

if (typeof document !== 'undefined') {
  const boot = () => { window.__SK_INSTANCES__ = initSkeletonLoaders(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
}

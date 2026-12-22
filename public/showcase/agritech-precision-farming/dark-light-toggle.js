export const STORAGE_KEY = 'apf-theme-mode';
export const MODES = ['dark', 'light', 'system'];
export const DEFAULT_MODE = 'system';
const DARK_QUERY = '(prefers-color-scheme: dark)';

/**
 * Turn anything into one of the three valid modes.
 * Unknown, missing or badly cased values fall back to "system".
 */
export function normalizeMode(value) {
  const mode = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return MODES.includes(mode) ? mode : DEFAULT_MODE;
}

/**
 * Work out which theme is really shown for a mode.
 * "system" follows the operating system; a missing preference counts as light.
 */
export function resolveTheme(mode, systemPrefersDark) {
  const normalized = normalizeMode(mode);
  if (normalized === 'system') return systemPrefersDark ? 'dark' : 'light';
  return normalized;
}

export class AgritechPrecisionFarmingThemeToggle {
  constructor({
    root = null,
    storage = null,
    matchMedia = null,
    buttons = [],
    status = null,
    icon = null
  } = {}) {
    this.root = root;
    this.storage = storage;
    this.matchMedia = typeof matchMedia === 'function' ? matchMedia : null;
    this.buttons = Array.isArray(buttons) ? buttons : Array.from(buttons || []);
    this.status = status;
    this.icon = icon;
    this.mode = DEFAULT_MODE;
    this.query = null;
    this.stopListening = null;
  }

  systemPrefersDark() {
    if (!this.matchMedia) return false;
    try {
      if (!this.query) this.query = this.matchMedia(DARK_QUERY);
      return Boolean(this.query && this.query.matches);
    } catch {
      return false;
    }
  }

  resolveEffectiveTheme() {
    return resolveTheme(this.mode, this.systemPrefersDark());
  }

  readSavedMode() {
    try {
      return normalizeMode(this.storage ? this.storage.getItem(STORAGE_KEY) : null);
    } catch {
      return DEFAULT_MODE;
    }
  }

  saveMode(mode) {
    try {
      if (this.storage) this.storage.setItem(STORAGE_KEY, mode);
      return true;
    } catch {
      return false;
    }
  }

  setTheme(mode, { persist = true } = {}) {
    this.mode = normalizeMode(mode);
    if (persist) this.saveMode(this.mode);
    this.render();
    return this.resolveEffectiveTheme();
  }

  render() {
    const effective = this.resolveEffectiveTheme();
    if (this.root) {
      if (this.root.dataset) {
        this.root.dataset.themeMode = this.mode;
        this.root.dataset.theme = effective;
      }
      if (typeof this.root.setAttribute === 'function') {
        this.root.setAttribute('data-theme', effective);
      }
    }
    for (const button of this.buttons) {
      const active = button.dataset && button.dataset.mode === this.mode;
      if (button.setAttribute) button.setAttribute('aria-checked', active ? 'true' : 'false');
      if (button.setAttribute) button.setAttribute('tabindex', active ? '0' : '-1');
      if (button.classList) button.classList.toggle('is-active', Boolean(active));
    }
    if (this.icon && this.icon.setAttribute) this.icon.setAttribute('data-icon', effective);
    if (this.status) {
      this.status.textContent = this.mode === 'system'
        ? `Following your system: showing the ${effective} theme.`
        : `Theme set to ${this.mode}.`;
    }
    return effective;
  }

  listenSystemChanges() {
    if (!this.matchMedia) return () => {};
    if (this.stopListening) return this.stopListening;
    let query;
    try {
      query = this.query || this.matchMedia(DARK_QUERY);
      this.query = query;
    } catch {
      return () => {};
    }
    if (!query) return () => {};
    const onChange = () => {
      if (this.mode === 'system') this.render();
    };
    if (typeof query.addEventListener === 'function') {
      query.addEventListener('change', onChange);
      this.stopListening = () => {
        query.removeEventListener('change', onChange);
        this.stopListening = null;
      };
    } else if (typeof query.addListener === 'function') {
      query.addListener(onChange);
      this.stopListening = () => {
        query.removeListener(onChange);
        this.stopListening = null;
      };
    } else {
      return () => {};
    }
    return this.stopListening;
  }

  bindEvents() {
    const order = this.buttons.map((button) => button.dataset && button.dataset.mode);
    this.buttons.forEach((button, index) => {
      button.addEventListener('click', () => this.setTheme(button.dataset.mode));
      button.addEventListener('keydown', (event) => {
        const key = event.key;
        if (!['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].includes(key)) return;
        event.preventDefault();
        const step = key === 'ArrowRight' || key === 'ArrowDown' ? 1 : -1;
        const next = (index + step + order.length) % order.length;
        this.setTheme(order[next]);
        if (this.buttons[next].focus) this.buttons[next].focus();
      });
    });
    this.listenSystemChanges();
  }

  init() {
    this.mode = this.readSavedMode();
    this.render();
    this.bindEvents();
    return this;
  }
}

if (typeof document !== 'undefined' && document.getElementById('apf-theme-root')) {
  new AgritechPrecisionFarmingThemeToggle({
    root: document.getElementById('apf-theme-root'),
    storage: typeof localStorage !== 'undefined' ? localStorage : null,
    matchMedia: typeof window !== 'undefined' && window.matchMedia ? window.matchMedia.bind(window) : null,
    buttons: Array.from(document.querySelectorAll('.apf-theme-option')),
    status: document.getElementById('apf-theme-status'),
    icon: document.getElementById('apf-theme-icon')
  }).init();
}

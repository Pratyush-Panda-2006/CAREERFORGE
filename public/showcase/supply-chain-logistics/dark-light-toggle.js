function normalizeThemeMode(value) {
  switch (value) {
    case 'dark':
      return 'dark';
    case 'light':
      return 'light';
    default:
      return 'system';
  }
}

export class SupplyChainLogisticsThemeToggle {
  constructor(storageKey = 'cf-theme-mode') {
    this.storageKey = storageKey;
    this.mode = 'system';
    if (typeof localStorage !== 'undefined') {
      this.mode = normalizeThemeMode(localStorage.getItem(this.storageKey));
    }
  }

  resolveEffectiveTheme() {
    if (this.mode === 'dark') return 'dark';
    if (this.mode === 'light') return 'light';
    if (typeof window !== 'undefined' && window.matchMedia) {
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    return 'dark';
  }

  setTheme(mode) {
    const normalized = normalizeThemeMode(mode);
    this.mode = normalized;
    if (typeof localStorage !== 'undefined') {
      if (normalized === 'dark') {
        localStorage.setItem(this.storageKey, 'dark');
      } else if (normalized === 'light') {
        localStorage.setItem(this.storageKey, 'light');
      } else {
        localStorage.setItem(this.storageKey, 'system');
      }
    }
    const effective = this.resolveEffectiveTheme();
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.theme = effective;
    }
    return effective;
  }

  listenSystemChanges(callback) {
    if (typeof window === 'undefined' || !window.matchMedia) return () => {};
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => {
      const effective = this.setTheme(this.mode);
      if (callback) callback(effective);
    };
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }
}

if (typeof document !== 'undefined') {
  const toggle = new SupplyChainLogisticsThemeToggle('supply-chain-logistics-theme');
  const iconEl = document.getElementById('theme-icon');
  const statusEl = document.getElementById('theme-status');

  function applyAndRender(mode) {
    const eff = toggle.setTheme(mode);
    iconEl.textContent = eff === 'dark' ? '🌙' : '☀️';
    iconEl.classList.toggle('spin');
    statusEl.textContent = `Mode: ${toggle.mode} (effective: ${eff})`;
  }

  for (const btn of document.querySelectorAll('[data-mode]')) {
    btn.addEventListener('click', () => applyAndRender(btn.dataset.mode));
  }
  toggle.listenSystemChanges(() => applyAndRender(toggle.mode));
  applyAndRender(toggle.mode);
}

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AgritechPrecisionFarmingThemeToggle,
  normalizeMode,
  resolveTheme,
  STORAGE_KEY,
  DEFAULT_MODE
} from './dark-light-toggle.js';

function fakeStorage(initial = {}) {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => (key in data ? data[key] : null),
    setItem: (key, value) => { data[key] = String(value); }
  };
}

function brokenStorage() {
  return {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('blocked'); }
  };
}

function fakeMedia(initialDark) {
  const listeners = [];
  const query = {
    matches: initialDark,
    addEventListener: (type, fn) => { if (type === 'change') listeners.push(fn); },
    removeEventListener: (type, fn) => {
      const i = listeners.indexOf(fn);
      if (i >= 0) listeners.splice(i, 1);
    }
  };
  const matchMedia = () => query;
  matchMedia.flip = (dark) => {
    query.matches = dark;
    [...listeners].forEach((fn) => fn({ matches: dark }));
  };
  matchMedia.listenerCount = () => listeners.length;
  return matchMedia;
}

function fakeRoot() {
  const attrs = {};
  return { attrs, dataset: {}, setAttribute: (k, v) => { attrs[k] = v; } };
}

function fakeButton(mode) {
  const attrs = {};
  const classes = new Set();
  const listeners = {};
  return {
    dataset: { mode },
    attrs,
    classes,
    listeners,
    focused: false,
    classList: { toggle: (n, on) => { if (on) classes.add(n); else classes.delete(n); } },
    setAttribute: (k, v) => { attrs[k] = String(v); },
    addEventListener: (type, fn) => { (listeners[type] ||= []).push(fn); },
    focus() { this.focused = true; }
  };
}

function build({ saved = null, dark = false, storage } = {}) {
  const store = storage || fakeStorage(saved ? { [STORAGE_KEY]: saved } : {});
  const media = fakeMedia(dark);
  const root = fakeRoot();
  const buttons = ['dark', 'light', 'system'].map(fakeButton);
  const status = { textContent: '' };
  const icon = { attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } };
  const toggle = new AgritechPrecisionFarmingThemeToggle({
    root, storage: store, matchMedia: media, buttons, status, icon
  });
  return { toggle, store, media, root, buttons, status, icon };
}

test('normalizeMode keeps valid modes and falls back to system', () => {
  assert.equal(normalizeMode('dark'), 'dark');
  assert.equal(normalizeMode(' Light '), 'light');
  assert.equal(normalizeMode('SYSTEM'), 'system');
  for (const bad of [undefined, null, '', 'sepia', 42, {}]) {
    assert.equal(normalizeMode(bad), DEFAULT_MODE);
  }
});

test('resolveTheme follows the system only in system mode', () => {
  assert.equal(resolveTheme('system', true), 'dark');
  assert.equal(resolveTheme('system', false), 'light');
  assert.equal(resolveTheme('dark', false), 'dark');
  assert.equal(resolveTheme('light', true), 'light');
  assert.equal(resolveTheme('nonsense', true), 'dark');
});

test('init restores a saved choice and applies it to the page', () => {
  const { toggle, root, icon, buttons } = build({ saved: 'light', dark: true });
  toggle.init();
  assert.equal(toggle.mode, 'light');
  assert.equal(root.attrs['data-theme'], 'light');
  assert.equal(icon.attrs['data-icon'], 'light');
  assert.equal(buttons[1].attrs['aria-checked'], 'true');
  assert.equal(buttons[0].attrs['aria-checked'], 'false');
});

test('with nothing saved the page follows the system', () => {
  const dark = build({ dark: true });
  dark.toggle.init();
  assert.equal(dark.toggle.mode, 'system');
  assert.equal(dark.root.attrs['data-theme'], 'dark');
  const light = build({ dark: false });
  light.toggle.init();
  assert.equal(light.root.attrs['data-theme'], 'light');
});

test('setTheme saves the choice, updates the labels and returns the shown theme', () => {
  const { toggle, store, status, buttons } = build({ dark: false });
  toggle.init();
  assert.equal(toggle.setTheme('dark'), 'dark');
  assert.equal(store.data[STORAGE_KEY], 'dark');
  assert.equal(status.textContent, 'Theme set to dark.');
  assert.equal(buttons[0].attrs.tabindex, '0');
  assert.equal(buttons[2].attrs.tabindex, '-1');
  assert.equal(toggle.setTheme('bogus'), 'light');
  assert.equal(store.data[STORAGE_KEY], 'system');
});

test('system changes re-render only while in system mode', () => {
  const { toggle, media, root } = build({ dark: false });
  toggle.init();
  assert.equal(root.attrs['data-theme'], 'light');
  media.flip(true);
  assert.equal(root.attrs['data-theme'], 'dark');
  toggle.setTheme('light');
  media.flip(true);
  assert.equal(root.attrs['data-theme'], 'light');
});

test('listenSystemChanges can be stopped and is not added twice', () => {
  const { toggle, media } = build({ dark: false });
  const stop = toggle.listenSystemChanges();
  const again = toggle.listenSystemChanges();
  assert.equal(media.listenerCount(), 1);
  assert.equal(stop, again);
  stop();
  assert.equal(media.listenerCount(), 0);
});

test('blocked storage does not break the toggle', () => {
  const { toggle, root } = build({ storage: brokenStorage(), dark: true });
  assert.doesNotThrow(() => toggle.init());
  assert.equal(root.attrs['data-theme'], 'dark');
  assert.doesNotThrow(() => toggle.setTheme('light'));
  assert.equal(root.attrs['data-theme'], 'light');
});

test('works without matchMedia or storage', () => {
  const toggle = new AgritechPrecisionFarmingThemeToggle({ root: fakeRoot() });
  assert.equal(toggle.resolveEffectiveTheme(), 'light');
  assert.doesNotThrow(() => toggle.init());
  assert.equal(typeof toggle.listenSystemChanges(), 'function');
});

test('clicking an option and using the arrow keys change the theme', () => {
  const { toggle, buttons, store } = build({ dark: false });
  toggle.init();
  buttons[0].listeners.click[0]();
  assert.equal(toggle.mode, 'dark');
  let prevented = false;
  buttons[0].listeners.keydown[0]({ key: 'ArrowRight', preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(toggle.mode, 'light');
  assert.equal(buttons[1].focused, true);
  buttons[0].listeners.keydown[0]({ key: 'ArrowLeft', preventDefault() {} });
  assert.equal(toggle.mode, 'system');
  assert.equal(store.data[STORAGE_KEY], 'system');
  buttons[0].listeners.keydown[0]({ key: 'Tab', preventDefault() { throw new Error('should not run'); } });
});

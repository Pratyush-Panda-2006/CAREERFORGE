/* NeurotechInterfaceKeyMapper: keybinding recorder and conflict detector (ES module, zero dependencies).
   The engine is plain data and functions, so it runs under node:test without a DOM. */

export const MODIFIER_ORDER = ['Ctrl', 'Alt', 'Shift', 'Meta'];
export const MAX_STEPS = 2;
export const SEQUENCE_WINDOW_MS = 1200;
export const MAX_PROFILES = 5;
export const MAX_PROFILE_NAME = 24;
export const DEFAULT_PROFILE = 'Factory default';
export const STORAGE_KEY = 'neurotech-interface-keymap-v1';
export const STORAGE_VERSION = 1;

const MODIFIER_ALIASES = {
  ctrl: 'Ctrl', control: 'Ctrl',
  alt: 'Alt', option: 'Alt', opt: 'Alt',
  shift: 'Shift',
  meta: 'Meta', cmd: 'Meta', command: 'Meta', win: 'Meta', windows: 'Meta', super: 'Meta'
};

const KEY_ALIASES = {
  ' ': 'Space', spacebar: 'Space', space: 'Space',
  esc: 'Escape', escape: 'Escape',
  up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight',
  del: 'Delete', delete: 'Delete', return: 'Enter', enter: 'Enter',
  tab: 'Tab', backspace: 'Backspace', home: 'Home', end: 'End',
  pageup: 'PageUp', pagedown: 'PageDown', insert: 'Insert'
};

const IGNORED_KEYS = new Set([
  'Control', 'Alt', 'Shift', 'Meta', 'AltGraph', 'OS', 'Hyper', 'Super', 'CapsLock', 'NumLock', 'ScrollLock', 'Fn', 'FnLock'
]);

/** Physical punctuation keys, used when Shift or Alt has changed the character the key produces. */
const CODE_PUNCTUATION = {
  Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\',
  Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/'
};

/** Canonical name of the key in an event, or '' for modifiers, dead keys and unknown keys. */
export function keyName(event) {
  if (!event) return '';
  const raw = typeof event.key === 'string' ? event.key : '';
  const code = typeof event.code === 'string' ? event.code : '';
  if (!raw || raw === 'Unidentified' || raw === 'Dead' || IGNORED_KEYS.has(raw)) return '';
  if (event.shiftKey || event.altKey) {
    if (/^Digit\d$/.test(code)) return code.slice(5);
    if (/^Key[A-Z]$/.test(code)) return code.slice(3);
    if (CODE_PUNCTUATION[code]) return CODE_PUNCTUATION[code];
  }
  const named = KEY_ALIASES[raw] ?? KEY_ALIASES[raw.toLowerCase()] ?? raw;
  return named.length === 1 ? named.toUpperCase() : named;
}

/** Modifiers held in an event, always in the order Ctrl, Alt, Shift, Meta. */
export function heldModifiers(event) {
  const held = [];
  if (event.ctrlKey) held.push('Ctrl');
  if (event.altKey) held.push('Alt');
  if (event.shiftKey) held.push('Shift');
  if (event.metaKey) held.push('Meta');
  return held;
}

/** One chord from an event, such as "Ctrl+Shift+K". Empty while only modifiers are down. */
export function chordFromEvent(event) {
  const key = keyName(event);
  if (!key) return '';
  return [...heldModifiers(event), key].join('+');
}

function parseChord(text) {
  if (typeof text !== 'string' || text === '') return null;
  let tokens;
  if (text === '+') tokens = ['+'];
  else if (text.endsWith('++')) tokens = [...text.slice(0, -2).split('+'), '+'];
  else tokens = text.split('+');
  let key = tokens.pop();
  if (!key) return null;
  const mods = new Set();
  for (const token of tokens) {
    const mod = MODIFIER_ALIASES[token.toLowerCase()];
    if (!mod || mods.has(mod)) return null;
    mods.add(mod);
  }
  if (MODIFIER_ALIASES[key.toLowerCase()]) return null;
  key = KEY_ALIASES[key] ?? KEY_ALIASES[key.toLowerCase()] ?? key;
  if (/\s/.test(key)) return null;
  if (key.length === 1) key = key.toUpperCase();
  return { mods: MODIFIER_ORDER.filter((m) => mods.has(m)), key };
}

/** Canonical single chord, or null. "ctrl+shift+k" becomes "Ctrl+Shift+K". */
export function canonicalChord(text) {
  const p = parseChord(text);
  return p ? [...p.mods, p.key].join('+') : null;
}

/** Canonical combo of one or two chords separated by a space ("g h"), or null. */
export function canonicalCombo(text) {
  if (typeof text !== 'string') return null;
  const parts = text.trim().split(/\s+/);
  if (parts.length < 1 || parts.length > MAX_STEPS || parts[0] === '') return null;
  const out = [];
  for (const part of parts) {
    const c = canonicalChord(part);
    if (!c) return null;
    out.push(c);
  }
  return out.join(' ');
}

export const comboSteps = (combo) => (combo ? combo.split(' ') : []);

/** Escape cancels recording and Tab moves focus, so neither may be bound on its own. */
export const isNavigationStep = (step) => step === 'Escape' || step === 'Tab' || step === 'Shift+Tab';

export function detectPlatform(nav = globalThis.navigator) {
  const text = `${nav?.userAgentData?.platform ?? ''} ${nav?.platform ?? ''} ${nav?.userAgent ?? ''}`;
  return /Mac|iPhone|iPad|iPod/i.test(text) ? 'mac' : 'windows';
}

const MOD_LABELS = {
  mac: { Ctrl: '⌃', Alt: '⌥', Shift: '⇧', Meta: '⌘' },
  windows: { Ctrl: 'Ctrl', Alt: 'Alt', Shift: 'Shift', Meta: 'Win' }
};
const KEY_LABELS = {
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
  Escape: 'Esc', Backspace: '⌫', Delete: 'Del'
};
const MAC_KEY_LABELS = { Enter: '↩', Tab: '⇥' };
const SPOKEN_KEYS = {
  ArrowUp: 'Up arrow', ArrowDown: 'Down arrow', ArrowLeft: 'Left arrow', ArrowRight: 'Right arrow',
  '[': 'left bracket', ']': 'right bracket', '/': 'slash', '+': 'plus', '-': 'minus', '=': 'equals',
  '.': 'period', ',': 'comma', ';': 'semicolon', "'": 'apostrophe', '`': 'backtick', '\\': 'backslash'
};

/** Keycap labels, one array per step: [['Ctrl', 'K'], ['S']]. Meta reads Win or the command symbol. */
export function stepLabels(combo, platform = 'windows') {
  const mods = MOD_LABELS[platform] || MOD_LABELS.windows;
  return comboSteps(canonicalCombo(combo)).map((step) => {
    const p = parseChord(step);
    const key = (platform === 'mac' && MAC_KEY_LABELS[p.key]) || KEY_LABELS[p.key] || p.key;
    return [...p.mods.map((m) => mods[m]), key];
  });
}

export function displayCombo(combo, platform = 'windows') {
  const glue = platform === 'mac' ? '' : '+';
  const text = stepLabels(combo, platform).map((labels) => labels.join(glue)).join(' then ');
  return text;
}

/** How a screen reader should say it: "Control plus Shift plus K then S". */
export function spokenCombo(combo, platform = 'windows') {
  const names = platform === 'mac'
    ? { Ctrl: 'Control', Alt: 'Option', Shift: 'Shift', Meta: 'Command' }
    : { Ctrl: 'Control', Alt: 'Alt', Shift: 'Shift', Meta: 'Windows' };
  return comboSteps(canonicalCombo(combo)).map((step) => {
    const p = parseChord(step);
    return [...p.mods.map((m) => names[m]), SPOKEN_KEYS[p.key] ?? p.key].join(' plus ');
  }).join(' then ');
}

/* ------------------------------------------------ reserved browser and system shortcuts */

const REFUSED = {
  'Ctrl+T': 'opens a new tab',
  'Ctrl+W': 'closes the tab',
  'Ctrl+N': 'opens a new window',
  'Ctrl+Shift+T': 'reopens the last closed tab',
  'Ctrl+Shift+N': 'opens a private window',
  'Ctrl+Shift+W': 'closes the window',
  'Ctrl+Tab': 'switches tabs',
  'Ctrl+Shift+Tab': 'switches tabs',
  'Alt+F4': 'closes the application',
  'Ctrl+Alt+Delete': 'belongs to the operating system',
  'Meta+Q': 'quits the browser',
  'Meta+W': 'closes the tab',
  'Meta+T': 'opens a new tab',
  'Meta+N': 'opens a new window',
  'Meta+Tab': 'switches applications',
  'Meta+Space': 'belongs to the operating system',
  'Meta+L': 'locks the screen or selects the address bar',
  'Meta+D': 'belongs to the operating system'
};

const WARNED = {
  'Ctrl+F': 'opens find in page',
  'Ctrl+P': 'prints the page',
  'Ctrl+S': 'saves the page',
  'Ctrl+O': 'opens a file',
  'Ctrl+L': 'selects the address bar',
  'Ctrl+R': 'reloads the page',
  'Ctrl+D': 'bookmarks the page',
  'Ctrl+H': 'opens history',
  'Ctrl+J': 'opens downloads',
  'Ctrl+U': 'shows the page source',
  'Ctrl+A': 'selects everything',
  'Ctrl+C': 'copies',
  'Ctrl+V': 'pastes',
  'Ctrl+X': 'cuts',
  'Ctrl+Z': 'undoes',
  'Ctrl+Y': 'redoes',
  'Ctrl+Shift+R': 'reloads without the cache',
  'Ctrl+Shift+I': 'opens developer tools',
  'Ctrl+Shift+J': 'opens the developer console',
  'Ctrl+Shift+Delete': 'clears browsing data',
  'Alt+ArrowLeft': 'goes back',
  'Alt+ArrowRight': 'goes forward',
  'Alt+Home': 'opens the home page',
  F1: 'opens help',
  F3: 'finds the next match',
  F5: 'reloads the page',
  F6: 'moves to the address bar',
  F7: 'toggles caret browsing',
  F11: 'toggles full screen',
  F12: 'opens developer tools'
};

const RESERVED_TABLE = (() => {
  const table = {};
  for (const [c, reason] of Object.entries(WARNED)) {
    table[c] = { level: 'warn', reason };
    if (c.startsWith('Ctrl+') && !c.startsWith('Ctrl+Shift+')) table[c.replace('Ctrl+', 'Meta+')] = { level: 'warn', reason };
  }
  for (const [c, reason] of Object.entries(REFUSED)) table[c] = { level: 'refuse', reason };
  return Object.freeze(table);
})();

/** Worst match over every step: { level: 'refuse' | 'warn', step, reason }, or null. */
export function classifyReserved(combo) {
  const canon = canonicalCombo(combo);
  if (!canon) return null;
  let worst = null;
  for (const step of comboSteps(canon)) {
    const hit = RESERVED_TABLE[step];
    if (hit && (!worst || hit.level === 'refuse')) worst = { level: hit.level, step, reason: hit.reason };
  }
  return worst;
}

/** 'same', 'covers' (a is the first step of b), 'covered-by' (b is the first step of a) or null. */
export function pathRelation(a, b) {
  const x = comboSteps(a);
  const y = comboSteps(b);
  const n = Math.min(x.length, y.length);
  for (let i = 0; i < n; i += 1) if (x[i] !== y[i]) return null;
  if (x.length === y.length) return 'same';
  return x.length < y.length ? 'covers' : 'covered-by';
}

function guardedStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

const refuse = (reason, message, extra = {}) => ({ ok: false, status: 'refused', reason, message, ...extra });

export class NeurotechInterfaceKeyMapper {
  /**
   * options.actions     [{ id, label, hint, group, combo }]; combos must be valid and conflict free
   * options.storage     anything with getItem and setItem, or null; defaults to localStorage when allowed
   * options.platform    'windows' or 'mac' (display only)
   */
  constructor(options = {}) {
    const actions = options.actions || DEFAULT_ACTIONS;
    this.actions = actions.map((a) => {
      const combo = canonicalCombo(a.combo);
      if (!combo) throw new TypeError(`Default shortcut for "${a.id}" is not valid.`);
      return { ...a, combo };
    });
    this.storage = options.storage === undefined ? guardedStorage() : options.storage;
    this.storageKey = options.storageKey || STORAGE_KEY;
    this.platform = options.platform || detectPlatform();
    this.storageOk = Boolean(this.storage);
    this.bindings = this.defaultBindings();
    this.profiles = {};
    this.active = DEFAULT_PROFILE;
    this.capture = null;
    this.sequence = { steps: [], at: 0 };
    this._restore();
  }

  defaultBindings() {
    return Object.fromEntries(this.actions.map((a) => [a.id, a.combo]));
  }

  /** Canonical chord for a keyboard event. */
  formatCombo(keyboardEvent) {
    return chordFromEvent(keyboardEvent);
  }

  getAction(actionId) {
    return this.actions.find((a) => a.id === actionId) || null;
  }

  binding(actionId) {
    return this.bindings[actionId] ?? null;
  }

  isCustom(actionId) {
    const a = this.getAction(actionId);
    return Boolean(a) && this.binding(actionId) !== a.combo;
  }

  label(combo) {
    return combo ? displayCombo(combo, this.platform) : 'Unassigned';
  }

  /** Other actions whose shortcut collides with `combo`. `relation` is seen from the new combo. */
  detectConflicts(combo, ignoreActionId = null) {
    const canon = canonicalCombo(combo);
    if (!canon) return [];
    const out = [];
    for (const a of this.actions) {
      const current = this.bindings[a.id];
      if (a.id === ignoreActionId || !current) continue;
      const relation = pathRelation(canon, current);
      if (relation) out.push({ actionId: a.id, label: a.label, combo: current, relation });
    }
    return out;
  }

  _conflictMessage(combo, conflicts) {
    const parts = conflicts.map((c) => {
      const other = `${c.label} (${this.label(c.combo)})`;
      if (c.relation === 'same') return `already runs ${other}`;
      if (c.relation === 'covers') return `is the first step of ${other}, which could then never finish`;
      return `would be swallowed by ${other}, which fires first`;
    });
    return `${this.label(combo)} ${parts.join('; and ')}.`;
  }

  /**
   * Bind `combo` to an action. When it collides, nothing changes unless `options.resolve` is
   * 'swap', 'replace' or 'both'. Returns { ok, status, message, ... }.
   */
  assignBinding(actionId, combo, options = {}) {
    const action = this.getAction(actionId);
    if (!action) return refuse('unknown-action', `There is no action called "${actionId}".`);
    const canon = canonicalCombo(combo);
    if (!canon) return refuse('invalid', 'That is not a valid shortcut.');
    if (comboSteps(canon).some(isNavigationStep)) {
      return refuse('navigation-key', 'Esc and Tab keep the page usable, so they cannot be a shortcut on their own.');
    }
    const reserved = classifyReserved(canon);
    if (reserved && reserved.level === 'refuse') {
      return refuse('reserved', `${displayCombo(reserved.step, this.platform)} ${reserved.reason}, and the browser keeps it. Pick another shortcut.`, { reserved });
    }
    if (this.bindings[actionId] === canon) {
      return { ok: true, status: 'unchanged', combo: canon, warnings: [], message: `${action.label} already uses ${this.label(canon)}.` };
    }
    const conflicts = this.detectConflicts(canon, actionId);
    const how = options.resolve;
    let swappedWith = null;
    const unbound = [];
    if (conflicts.length) {
      if (!how) {
        return { ok: false, status: 'needs-choice', reason: 'conflict', conflicts, reserved, message: this._conflictMessage(canon, conflicts) };
      }
      if (how === 'swap') {
        if (conflicts.length !== 1 || conflicts[0].relation !== 'same') {
          return refuse('swap-unavailable', 'Swap only works when exactly one other action uses this same shortcut.', { conflicts });
        }
        swappedWith = conflicts[0].actionId;
        this.bindings[swappedWith] = this.bindings[actionId] ?? null;
      } else if (how === 'replace') {
        for (const c of conflicts) {
          this.bindings[c.actionId] = null;
          unbound.push(c.actionId);
        }
      } else if (how !== 'both') {
        return refuse('bad-resolution', 'Choose swap, replace or both.', { conflicts });
      }
    }
    this.bindings[actionId] = canon;
    this._persist();
    const warnings = reserved ? [`${displayCombo(reserved.step, this.platform)} ${reserved.reason}; this page will take it over.`] : [];
    let message = `${action.label} is now ${this.label(canon)}.`;
    if (swappedWith) message += ` ${this.getAction(swappedWith).label} took the old shortcut.`;
    if (unbound.length) message += ` Unassigned ${unbound.map((id) => this.getAction(id).label).join(', ')}.`;
    if (how === 'both' && conflicts.length) message += ' Both stay bound, so they will fire together.';
    return {
      ok: true, status: 'assigned', combo: canon, swappedWith, unbound, keptBoth: how === 'both' && conflicts.length > 0,
      warnings, message: [message, ...warnings].join(' ')
    };
  }

  clearBinding(actionId) {
    if (!this.getAction(actionId)) return false;
    this.bindings[actionId] = null;
    this._persist();
    return true;
  }

  /** One action back to its default; if another action holds that chord the two trade places. */
  resetAction(actionId) {
    const action = this.getAction(actionId);
    if (!action) return refuse('unknown-action', `There is no action called "${actionId}".`);
    const holder = this.detectConflicts(action.combo, actionId).find((c) => c.relation === 'same');
    if (holder) this.bindings[holder.actionId] = this.bindings[actionId] ?? null;
    this.bindings[actionId] = action.combo;
    this._persist();
    return { ok: true, status: 'reset', combo: action.combo, swappedWith: holder ? holder.actionId : null, message: `${action.label} is back to ${this.label(action.combo)}.` };
  }

  /** Every action back to the factory shortcuts. Saved profiles are kept. */
  resetDefaults() {
    this.cancelCapture();
    this.sequence = { steps: [], at: 0 };
    this.bindings = this.defaultBindings();
    this.active = DEFAULT_PROFILE;
    this._persist();
    return { ...this.bindings };
  }

  /** Pairs of actions whose current shortcuts collide (only possible after "keep both" or a loaded profile). */
  activeConflicts() {
    const out = [];
    for (let i = 0; i < this.actions.length; i += 1) {
      for (let j = i + 1; j < this.actions.length; j += 1) {
        const a = this.bindings[this.actions[i].id];
        const b = this.bindings[this.actions[j].id];
        const relation = a && b ? pathRelation(a, b) : null;
        if (relation) out.push({ first: this.actions[i].id, second: this.actions[j].id, relation, combo: relation === 'covered-by' ? b : a });
      }
    }
    return out;
  }

  /* -------------------------------------------------------------- profiles */

  profileNames() {
    return [DEFAULT_PROFILE, ...Object.keys(this.profiles).sort((a, b) => a.localeCompare(b))];
  }

  _bindingsOf(name) {
    return name === DEFAULT_PROFILE ? this.defaultBindings() : this.profiles[name] || null;
  }

  /** True when the working shortcuts differ from the active profile. */
  isModified() {
    const saved = this._bindingsOf(this.active) || this.defaultBindings();
    return this.actions.some((a) => (saved[a.id] ?? null) !== (this.bindings[a.id] ?? null));
  }

  saveProfile(name) {
    const clean = typeof name === 'string' ? name.trim().replace(/\s+/g, ' ') : '';
    if (!clean) return refuse('name-empty', 'Give the profile a name first.');
    if (clean.length > MAX_PROFILE_NAME) return refuse('name-long', `Profile names can be at most ${MAX_PROFILE_NAME} characters.`);
    if (clean.toLowerCase() === DEFAULT_PROFILE.toLowerCase()) return refuse('name-reserved', `"${DEFAULT_PROFILE}" is built in and cannot be overwritten.`);
    const existing = Object.keys(this.profiles).find((n) => n.toLowerCase() === clean.toLowerCase());
    if (!existing && Object.keys(this.profiles).length >= MAX_PROFILES) {
      return refuse('too-many', `You can keep up to ${MAX_PROFILES} profiles. Delete one first.`);
    }
    const key = existing || clean;
    this.profiles[key] = { ...this.bindings };
    this.active = key;
    this._persist();
    return { ok: true, status: existing ? 'updated' : 'saved', name: key, message: `${existing ? 'Updated' : 'Saved'} profile "${key}".` };
  }

  loadProfile(name) {
    const saved = this._bindingsOf(name);
    if (!saved) return refuse('no-profile', `There is no profile called "${name}".`);
    this.bindings = { ...this.defaultBindings(), ...saved };
    this.active = name;
    this.sequence = { steps: [], at: 0 };
    this._persist();
    return { ok: true, status: 'loaded', name, message: `Loaded profile "${name}".` };
  }

  deleteProfile(name) {
    if (name === DEFAULT_PROFILE) return refuse('built-in', `"${DEFAULT_PROFILE}" cannot be deleted.`);
    if (!this.profiles[name]) return refuse('no-profile', `There is no profile called "${name}".`);
    delete this.profiles[name];
    if (this.active === name) this.active = DEFAULT_PROFILE;
    this._persist();
    return { ok: true, status: 'deleted', name, message: `Deleted profile "${name}". Your current shortcuts are unchanged.` };
  }

  /* ---------------------------------------------------- capture state machine
     idle -> capturing (chord 1) -> optional second step -> committed, or cancelled at any point. */

  get isCapturing() {
    return this.capture !== null;
  }

  beginCapture(actionId) {
    if (!this.getAction(actionId)) return false;
    this.sequence = { steps: [], at: 0 };
    this.capture = { actionId, steps: [], armed: false };
    return true;
  }

  _captureView(status) {
    const c = this.capture;
    const combo = c.steps.join(' ');
    const nav = c.steps.some(isNavigationStep);
    const reserved = combo ? classifyReserved(combo) : null;
    return {
      status,
      actionId: c.actionId,
      steps: [...c.steps],
      combo,
      reserved,
      conflicts: combo ? this.detectConflicts(combo, c.actionId) : [],
      ready: combo !== '' && !nav && !(reserved && reserved.level === 'refuse'),
      canAddStep: c.steps.length === 1 && !c.armed,
      waitingForSecond: c.armed
    };
  }

  /** Feed one keydown while capturing. Esc cancels, bare modifiers are previewed, Tab is ignored. */
  captureKey(event) {
    if (!this.capture) return { status: 'idle' };
    if (event.key === 'Escape' && !heldModifiers(event).length) {
      this.cancelCapture();
      return { status: 'cancelled' };
    }
    const chord = chordFromEvent(event);
    if (!chord) return { status: 'modifiers', held: heldModifiers(event), steps: [...this.capture.steps] };
    if (chord === 'Tab' || chord === 'Shift+Tab') return { status: 'ignored' };
    const c = this.capture;
    c.steps = c.armed && c.steps.length === 1 ? [c.steps[0], chord] : [chord];
    c.armed = false;
    return this._captureView('captured');
  }

  /** After one chord, wait for a second one ("g" then "h"). */
  armSecondStep() {
    const c = this.capture;
    if (!c || c.steps.length !== 1 || c.armed) return false;
    c.armed = true;
    return true;
  }

  restartCapture() {
    if (!this.capture) return false;
    this.capture.steps = [];
    this.capture.armed = false;
    return true;
  }

  commitCapture(resolve) {
    const c = this.capture;
    if (!c) return { ok: false, status: 'idle', message: 'Nothing is being recorded.' };
    if (!c.steps.length) return { ok: false, status: 'empty', message: 'Press the keys you want to use first.' };
    const result = this.assignBinding(c.actionId, c.steps.join(' '), { resolve });
    if (result.ok) this.capture = null;
    return { ...result, actionId: c.actionId };
  }

  cancelCapture() {
    const was = this.capture !== null;
    this.capture = null;
    return was;
  }

  /* ------------------------------------------------------------ running shortcuts */

  get pendingSteps() {
    return [...this.sequence.steps];
  }

  /**
   * Match a key press against the profile.
   * { status: 'fired', actionIds, combo } | { status: 'pending', combo } | { status: 'none' } | { status: 'capturing' }
   * `now` is injectable so the sequence window can be tested without timers.
   */
  handleKey(event, now = Date.now()) {
    if (this.capture) return { status: 'capturing' };
    const chord = chordFromEvent(event);
    if (!chord) return { status: 'none' };
    if (this.sequence.steps.length && now - this.sequence.at > SEQUENCE_WINDOW_MS) this.sequence.steps = [];
    const attempt = [...this.sequence.steps, chord].join(' ');
    const exact = this.actions.filter((a) => this.bindings[a.id] === attempt);
    if (exact.length) {
      this.sequence.steps = [];
      return { status: 'fired', actionIds: exact.map((a) => a.id), combo: attempt };
    }
    const longer = this.actions.some((a) => {
      const b = this.bindings[a.id];
      return b && pathRelation(attempt, b) === 'covers';
    });
    if (longer) {
      this.sequence = { steps: comboSteps(attempt), at: now };
      return { status: 'pending', combo: attempt };
    }
    if (this.sequence.steps.length) {
      this.sequence.steps = [];
      return this.handleKey(event, now);
    }
    return { status: 'none' };
  }

  /* ------------------------------------------------------------- persistence */

  _persist() {
    if (!this.storage) return false;
    try {
      this.storage.setItem(this.storageKey, JSON.stringify({
        version: STORAGE_VERSION,
        active: this.active,
        bindings: this.bindings,
        profiles: this.profiles
      }));
      this.storageOk = true;
      return true;
    } catch {
      this.storageOk = false;
      return false;
    }
  }

  _cleanBindings(raw) {
    const out = this.defaultBindings();
    if (!raw || typeof raw !== 'object') return out;
    for (const a of this.actions) {
      if (!(a.id in raw)) continue;
      const v = raw[a.id];
      if (v === null) out[a.id] = null;
      else {
        const c = canonicalCombo(v);
        if (c) out[a.id] = c;
      }
    }
    return out;
  }

  _restore() {
    if (!this.storage) return false;
    let data = null;
    try {
      const text = this.storage.getItem(this.storageKey);
      data = text ? JSON.parse(text) : null;
    } catch {
      this.storageOk = false;
      return false;
    }
    if (!data || typeof data !== 'object' || data.version !== STORAGE_VERSION) return false;
    this.bindings = this._cleanBindings(data.bindings);
    const profiles = {};
    if (data.profiles && typeof data.profiles === 'object') {
      for (const [name, value] of Object.entries(data.profiles)) {
        if (typeof name !== 'string' || !name || name.length > MAX_PROFILE_NAME || name === DEFAULT_PROFILE) continue;
        if (Object.keys(profiles).length >= MAX_PROFILES) break;
        profiles[name] = this._cleanBindings(value);
      }
    }
    this.profiles = profiles;
    this.active = typeof data.active === 'string' && (data.active === DEFAULT_PROFILE || profiles[data.active]) ? data.active : DEFAULT_PROFILE;
    return true;
  }
}

/* -------------------------------------------------------------------- DOM layer */

function make(doc, tag, className, text) {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function keycaps(doc, combo, platform) {
  const wrap = make(doc, 'span', 'km-combo');
  if (!combo) {
    wrap.appendChild(make(doc, 'span', 'km-none', 'Unassigned'));
    return wrap;
  }
  stepLabels(combo, platform).forEach((labels, i) => {
    if (i > 0) wrap.appendChild(make(doc, 'span', 'km-then', 'then'));
    const group = make(doc, 'span', 'km-step');
    labels.forEach((label) => group.appendChild(make(doc, 'kbd', 'km-key', label)));
    wrap.appendChild(group);
  });
  return wrap;
}

/**
 * Binds a mapper to markup that carries data-km / data-part attributes.
 * cfg.onAction(actionId, info) runs when a shortcut fires; cfg.onChange() after any binding change.
 */
export function mountMapper(doc, mapper, cfg = {}) {
  const root = doc.querySelector('[data-km]');
  if (!root) return null;
  const part = (name) => root.querySelector(`[data-part="${name}"]`);
  const rows = part('rows');
  const banner = part('banner');
  const live = part('live');
  const dlg = part('capture');
  const pad = part('capture-pad');
  const preview = part('capture-preview');
  const notice = part('capture-notice');
  const choices = part('capture-choices');
  const title = part('capture-title');
  const btnAssign = part('capture-assign');
  const btnSecond = part('capture-second');
  const btnRetry = part('capture-retry');
  const btnCancel = part('capture-cancel');
  const pendingEl = part('pending');
  let lastOpener = null;
  let pendingTimer = null;

  const say = (text) => {
    if (live) live.textContent = text;
  };

  function renderRows() {
    rows.textContent = '';
    let group = null;
    mapper.actions.forEach((a) => {
      if (a.group && a.group !== group) {
        group = a.group;
        const gr = make(doc, 'tr', 'km-group');
        const th = make(doc, 'th', '', group);
        th.colSpan = 3;
        th.scope = 'colgroup';
        gr.appendChild(th);
        rows.appendChild(gr);
      }
      const combo = mapper.binding(a.id);
      const inConflict = mapper.activeConflicts().some((c) => c.first === a.id || c.second === a.id);
      const tr = make(doc, 'tr', `km-row${inConflict ? ' has-conflict' : ''}${mapper.isCustom(a.id) ? ' is-custom' : ''}`);
      tr.dataset.action = a.id;
      const th = make(doc, 'th', 'km-name');
      th.scope = 'row';
      th.append(make(doc, 'span', 'km-label', a.label), make(doc, 'span', 'km-hint', a.hint || ''));
      const td = make(doc, 'td', 'km-binding');
      const caps = keycaps(doc, combo, mapper.platform);
      caps.setAttribute('role', 'img');
      caps.setAttribute('aria-label', combo ? spokenCombo(combo, mapper.platform) : 'Unassigned');
      td.appendChild(caps);
      if (mapper.isCustom(a.id)) td.appendChild(make(doc, 'span', 'km-badge custom', 'Custom'));
      if (inConflict) td.appendChild(make(doc, 'span', 'km-badge clash', 'Conflict'));
      const ops = make(doc, 'td', 'km-ops');
      const rec = make(doc, 'button', 'km-btn primary', 'Change');
      rec.type = 'button';
      rec.dataset.op = 'record';
      rec.setAttribute('aria-label', `Change shortcut for ${a.label}, currently ${combo ? spokenCombo(combo, mapper.platform) : 'unassigned'}`);
      const reset = make(doc, 'button', 'km-btn', 'Reset');
      reset.type = 'button';
      reset.dataset.op = 'reset';
      reset.disabled = !mapper.isCustom(a.id);
      reset.setAttribute('aria-label', `Reset ${a.label} to ${displayCombo(a.combo, mapper.platform)}`);
      const clear = make(doc, 'button', 'km-btn', 'Unbind');
      clear.type = 'button';
      clear.dataset.op = 'clear';
      clear.disabled = !combo;
      clear.setAttribute('aria-label', `Remove the shortcut for ${a.label}`);
      ops.append(rec, reset, clear);
      tr.append(th, td, ops);
      rows.appendChild(tr);
    });
  }

  function renderBanner() {
    if (!banner) return;
    const list = mapper.activeConflicts();
    banner.textContent = '';
    banner.hidden = list.length === 0;
    if (!list.length) return;
    banner.appendChild(make(doc, 'strong', '', `${list.length} shortcut ${list.length === 1 ? 'conflict needs' : 'conflicts need'} attention`));
    const ul = make(doc, 'ul', 'km-clashes');
    list.forEach((c) => {
      const li = make(doc, 'li');
      const a = mapper.getAction(c.first);
      const b = mapper.getAction(c.second);
      const how = c.relation === 'same' ? `both use ${mapper.label(c.combo)}` : `${mapper.label(c.combo)} starts the sequence for ${c.relation === 'covers' ? b.label : a.label}`;
      li.appendChild(make(doc, 'span', '', `${a.label} and ${b.label}: ${how}. `));
      const fix = make(doc, 'button', 'km-btn', `Re-record ${b.label}`);
      fix.type = 'button';
      fix.dataset.fix = c.second;
      li.appendChild(fix);
      ul.appendChild(li);
    });
    banner.appendChild(ul);
  }

  function renderProfiles() {
    const select = part('profile-select');
    if (!select) return;
    select.textContent = '';
    mapper.profileNames().forEach((name) => {
      const o = make(doc, 'option', '', name);
      o.value = name;
      select.appendChild(o);
    });
    select.value = mapper.active;
    const state = part('profile-state');
    if (state) state.textContent = mapper.isModified() ? 'Modified since last save' : 'Matches the saved profile';
    const del = part('profile-delete');
    if (del) del.disabled = mapper.active === DEFAULT_PROFILE;
    const note = part('storage-note');
    if (note) note.hidden = mapper.storageOk;
  }

  function renderAll() {
    renderRows();
    renderBanner();
    renderProfiles();
    if (cfg.onChange) cfg.onChange();
  }

  /* ---------------------------------------------------------------- capture dialog */

  const INSTRUCTION = 'Press the keys you want to use. Esc cancels, Tab moves between the buttons.';
  const IDLE = { status: 'idle', steps: [], conflicts: [], ready: false, canAddStep: false, waitingForSecond: false };

  function drawPreview(view) {
    preview.textContent = '';
    if (view.status === 'modifiers' && view.held.length) {
      const names = MOD_LABELS[mapper.platform] || MOD_LABELS.windows;
      preview.appendChild(make(doc, 'span', 'km-held', `${view.held.map((m) => names[m]).join(' + ')} + ...`));
      return;
    }
    const steps = view.steps || [];
    if (!steps.length) {
      preview.appendChild(make(doc, 'span', 'km-wait', 'Waiting for keys'));
      return;
    }
    preview.appendChild(keycaps(doc, steps.join(' '), mapper.platform));
    if (view.waitingForSecond) preview.appendChild(make(doc, 'span', 'km-held', 'then ...'));
  }

  function setNotice(text, tone) {
    notice.textContent = text;
    notice.className = tone ? `km-notice ${tone}` : 'km-notice';
  }

  function drawState(view) {
    drawPreview(view);
    const steps = view.steps || [];
    let text = INSTRUCTION;
    let tone = '';
    if (view.waitingForSecond) {
      text = 'Press the second key of the sequence.';
    } else if (steps.length) {
      if (steps.some(isNavigationStep)) {
        text = 'Esc and Tab keep the page usable, so they cannot be a shortcut on their own.';
        tone = 'bad';
      } else if (view.reserved && view.reserved.level === 'refuse') {
        text = `${displayCombo(view.reserved.step, mapper.platform)} ${view.reserved.reason}, and the browser keeps it. Pick another shortcut.`;
        tone = 'bad';
      } else if (view.reserved) {
        text = `Heads up: ${displayCombo(view.reserved.step, mapper.platform)} ${view.reserved.reason}. This page will take it over.`;
        tone = 'warn';
        if (view.conflicts.length) text += ` ${mapper._conflictMessage(view.combo, view.conflicts)}`;
      } else if (view.conflicts.length) {
        text = mapper._conflictMessage(view.combo, view.conflicts);
        tone = 'warn';
      } else {
        text = `${displayCombo(view.combo, mapper.platform)} is free.`;
        tone = 'good';
      }
    }
    setNotice(text, tone);
    btnAssign.disabled = !view.ready;
    btnSecond.disabled = !view.canAddStep;
    btnRetry.disabled = steps.length === 0 && !view.waitingForSecond;
  }

  const viewNow = (status) => mapper._captureView(status || (mapper.capture && mapper.capture.steps.length ? 'captured' : 'idle'));

  function closeDialog() {
    if (dlg.open) dlg.close();
    else if (mapper.isCapturing) mapper.cancelCapture();
  }

  function openCapture(actionId, opener) {
    if (!mapper.beginCapture(actionId)) return;
    lastOpener = opener || null;
    const a = mapper.getAction(actionId);
    title.textContent = `Change shortcut: ${a.label}`;
    choices.textContent = '';
    choices.hidden = true;
    drawState(viewNow('idle'));
    if (typeof dlg.showModal === 'function') dlg.showModal();
    else dlg.setAttribute('open', '');
    pad.focus();
  }

  function finish(result) {
    closeDialog();
    renderAll();
    say(result.message);
    const target = rows.querySelector(`tr[data-action="${result.actionId}"] [data-op="record"]`);
    if (target) target.focus();
  }

  function offerChoices(result) {
    choices.textContent = '';
    choices.hidden = false;
    const only = result.conflicts.length === 1 && result.conflicts[0].relation === 'same' ? result.conflicts[0] : null;
    const add = (label, resolve, cls = 'km-btn') => {
      const b = make(doc, 'button', cls, label);
      b.type = 'button';
      b.addEventListener('click', () => {
        const done = mapper.commitCapture(resolve);
        if (done.ok) finish(done);
        else setNotice(done.message, 'bad');
      });
      choices.appendChild(b);
      return b;
    };
    if (only) add(`Swap with ${only.label}`, 'swap', 'km-btn primary');
    add(`Replace: unassign ${result.conflicts.map((c) => c.label).join(', ')}`, 'replace', only ? 'km-btn' : 'km-btn primary');
    add('Keep both', 'both');
    const retry = make(doc, 'button', 'km-btn', 'Pick another');
    retry.type = 'button';
    retry.addEventListener('click', () => {
      mapper.restartCapture();
      choices.hidden = true;
      drawState(viewNow('idle'));
      pad.focus();
    });
    choices.appendChild(retry);
    choices.firstChild.focus();
  }

  pad.addEventListener('keydown', (event) => {
    if (!mapper.isCapturing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      closeDialog();
      return;
    }
    if (event.key === 'Tab') return;
    event.preventDefault();
    const view = mapper.captureKey(event);
    if (view.status === 'ignored' || view.status === 'idle') return;
    choices.hidden = true;
    if (view.status === 'modifiers') drawPreview(view);
    else drawState(view);
  });
  pad.addEventListener('keyup', (event) => {
    if (mapper.isCapturing && !heldModifiers(event).length && choices.hidden) drawState(viewNow());
  });

  dlg.addEventListener('cancel', (event) => {
    event.preventDefault();
    closeDialog();
  });
  dlg.addEventListener('close', () => {
    const was = mapper.cancelCapture();
    if (was && lastOpener && lastOpener.isConnected) lastOpener.focus();
  });
  btnCancel.addEventListener('click', closeDialog);
  btnSecond.addEventListener('click', () => {
    if (mapper.armSecondStep()) drawState(viewNow('armed'));
    pad.focus();
  });
  btnRetry.addEventListener('click', () => {
    mapper.restartCapture();
    choices.hidden = true;
    drawState(viewNow('idle'));
    pad.focus();
  });
  btnAssign.addEventListener('click', () => {
    const result = mapper.commitCapture();
    if (result.ok) finish(result);
    else if (result.status === 'needs-choice') {
      setNotice(result.message, 'warn');
      offerChoices(result);
    } else setNotice(result.message, 'bad');
  });

  /* ------------------------------------------------------------------ page events */

  rows.addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-op]');
    if (!btn) return;
    const id = btn.closest('tr').dataset.action;
    if (btn.dataset.op === 'record') openCapture(id, btn);
    else if (btn.dataset.op === 'reset') {
      const r = mapper.resetAction(id);
      renderAll();
      say(r.message);
      const again = rows.querySelector(`tr[data-action="${id}"] [data-op="record"]`);
      if (again) again.focus();
    } else if (btn.dataset.op === 'clear') {
      mapper.clearBinding(id);
      renderAll();
      say(`${mapper.getAction(id).label} is now unassigned.`);
      const again = rows.querySelector(`tr[data-action="${id}"] [data-op="record"]`);
      if (again) again.focus();
    }
  });

  if (banner) {
    banner.addEventListener('click', (event) => {
      const btn = event.target.closest('button[data-fix]');
      if (btn) openCapture(btn.dataset.fix, btn);
    });
  }

  const resetAll = part('reset-all');
  if (resetAll) {
    resetAll.addEventListener('click', () => {
      mapper.resetDefaults();
      renderAll();
      say('All shortcuts are back to the factory defaults.');
    });
  }
  const platformSelect = part('platform-select');
  if (platformSelect) {
    platformSelect.value = mapper.platform;
    platformSelect.addEventListener('change', () => {
      mapper.platform = platformSelect.value === 'mac' ? 'mac' : 'windows';
      renderAll();
    });
  }
  const profileSelect = part('profile-select');
  const profileName = part('profile-name');
  if (profileSelect) {
    profileSelect.addEventListener('change', () => {
      const r = mapper.loadProfile(profileSelect.value);
      renderAll();
      say(r.message);
    });
  }
  const saveBtn = part('profile-save');
  if (saveBtn) {
    saveBtn.addEventListener('click', () => {
      const r = mapper.saveProfile(profileName ? profileName.value : '');
      if (r.ok && profileName) profileName.value = '';
      renderAll();
      say(r.message);
    });
  }
  const delBtn = part('profile-delete');
  if (delBtn) {
    delBtn.addEventListener('click', () => {
      const r = mapper.deleteProfile(mapper.active);
      renderAll();
      say(r.message);
    });
  }

  function showPending(text) {
    if (!pendingEl) return;
    pendingEl.textContent = text;
    pendingEl.hidden = !text;
    clearTimeout(pendingTimer);
    if (text) {
      pendingTimer = setTimeout(() => {
        pendingEl.textContent = '';
        pendingEl.hidden = true;
      }, SEQUENCE_WINDOW_MS);
    }
  }

  doc.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.isComposing || dlg.open) return;
    const t = event.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    if (t && /^(BUTTON|A|SUMMARY)$/.test(t.tagName) && (event.key === 'Enter' || event.key === ' ')) return;
    const res = mapper.handleKey(event, performance.now());
    if (res.status === 'pending') {
      event.preventDefault();
      showPending(`${displayCombo(res.combo, mapper.platform)} then ...`);
    } else if (res.status === 'fired') {
      event.preventDefault();
      showPending('');
      res.actionIds.forEach((id) => cfg.onAction && cfg.onAction(id, { combo: res.combo, label: mapper.getAction(id).label }));
    }
  });

  renderAll();
  return { root, mapper, renderAll, openCapture, say };
}

/* ------------------------------------------- SYNAPSE-EEG review console: actions and scope model */

export const CHANNELS = ['Fp1', 'Fp2', 'C3', 'O1'];
export const BANDS = [
  { name: 'Delta', hz: 2 },
  { name: 'Theta', hz: 6 },
  { name: 'Alpha', hz: 10 },
  { name: 'Beta', hz: 20 }
];

export const DEFAULT_ACTIONS = Object.freeze([
  { id: 'toggle-stream', group: 'Stream', label: 'Pause or resume the stream', hint: 'Freeze the traces to inspect a moment', combo: 'K' },
  { id: 'gain-up', group: 'Stream', label: 'Raise gain', hint: 'Make every trace 25 percent taller', combo: 'Shift+ArrowUp' },
  { id: 'gain-down', group: 'Stream', label: 'Lower gain', hint: 'Make every trace 20 percent shorter', combo: 'Shift+ArrowDown' },
  { id: 'notch', group: 'Stream', label: 'Switch the mains notch filter', hint: 'Removes the 50 Hz hum from the traces', combo: 'N' },
  { id: 'band-next', group: 'Frequency band', label: 'Next band', hint: 'Delta, theta, alpha, then beta', combo: ']' },
  { id: 'band-prev', group: 'Frequency band', label: 'Previous band', hint: 'Step back through the bands', combo: '[' },
  { id: 'ch-1', group: 'Channels', label: 'Show or hide Fp1', hint: 'Left frontal electrode', combo: '1' },
  { id: 'ch-2', group: 'Channels', label: 'Show or hide Fp2', hint: 'Right frontal electrode', combo: '2' },
  { id: 'ch-3', group: 'Channels', label: 'Show or hide C3', hint: 'Left central electrode', combo: '3' },
  { id: 'ch-4', group: 'Channels', label: 'Show or hide O1', hint: 'Left occipital electrode', combo: '4' },
  { id: 'mark', group: 'Annotate', label: 'Mark an event', hint: 'Drop a timestamped marker', combo: 'M' },
  { id: 'flag-artifact', group: 'Annotate', label: 'Flag an artifact', hint: 'Two keys: press F, then A', combo: 'F A' },
  { id: 'flag-blink', group: 'Annotate', label: 'Flag a blink', hint: 'Two keys: press F, then B', combo: 'F B' },
  { id: 'snapshot', group: 'Annotate', label: 'Save a snapshot', hint: 'Keep the current screen for the report', combo: 'Alt+S' }
]);

export const GAIN = { min: 0.25, max: 4, up: 1.25, down: 0.8 };
export const MAX_LOG = 12;

export function initialScope() {
  return { paused: false, gain: 1, band: 2, notch: false, shown: [true, true, true, true], log: [], snapshots: 0 };
}

const round2 = (n) => Math.round(n * 100) / 100;

/** Pure reducer. `t` is the stream time in seconds, used to stamp markers. Never mutates its input. */
export function applyScopeAction(scope, actionId, t = 0) {
  const stamp = (kind, text) => {
    const log = [...scope.log, { t: round2(t), kind, text }].slice(-MAX_LOG);
    return { ...scope, log };
  };
  switch (actionId) {
    case 'toggle-stream': {
      const paused = !scope.paused;
      return { scope: { ...scope, paused }, message: paused ? 'Stream paused.' : 'Stream resumed.', blocked: false };
    }
    case 'gain-up':
    case 'gain-down': {
      const factor = actionId === 'gain-up' ? GAIN.up : GAIN.down;
      const gain = round2(Math.min(GAIN.max, Math.max(GAIN.min, scope.gain * factor)));
      if (gain === scope.gain) return { scope, message: `Gain is at its limit (x${scope.gain}).`, blocked: true };
      return { scope: { ...scope, gain }, message: `Gain set to x${gain}.`, blocked: false };
    }
    case 'notch': {
      const notch = !scope.notch;
      return { scope: { ...scope, notch }, message: notch ? 'Notch filter on.' : 'Notch filter off.', blocked: false };
    }
    case 'band-next':
    case 'band-prev': {
      const step = actionId === 'band-next' ? 1 : BANDS.length - 1;
      const band = (scope.band + step) % BANDS.length;
      return { scope: { ...scope, band }, message: `Showing the ${BANDS[band].name.toLowerCase()} band (${BANDS[band].hz} Hz).`, blocked: false };
    }
    case 'mark':
      return { scope: stamp('event', 'Event marker'), message: `Event marked at ${round2(t)} s.`, blocked: false };
    case 'flag-artifact':
      return { scope: stamp('artifact', 'Artifact flagged'), message: `Artifact flagged at ${round2(t)} s.`, blocked: false };
    case 'flag-blink':
      return { scope: stamp('blink', 'Blink flagged'), message: `Blink flagged at ${round2(t)} s.`, blocked: false };
    case 'snapshot':
      return { scope: { ...scope, snapshots: scope.snapshots + 1 }, message: `Snapshot ${scope.snapshots + 1} saved.`, blocked: false };
    default: {
      const m = /^ch-([1-4])$/.exec(actionId);
      if (!m) return { scope, message: `Unknown action ${actionId}.`, blocked: true };
      const i = Number(m[1]) - 1;
      const shown = scope.shown.map((v, k) => (k === i ? !v : v));
      return { scope: { ...scope, shown }, message: `${CHANNELS[i]} ${shown[i] ? 'shown' : 'hidden'}.`, blocked: false };
    }
  }
}

/** Normalised trace values in [-1.2, 1.2] for one channel. Deterministic for the same inputs. */
export function buildTrace(channel, scope, t0, seconds = 2, count = 240) {
  const hz = BANDS[scope.band].hz;
  const phase = channel * 1.3;
  const amp = 0.55 * scope.gain * (1 - channel * 0.08);
  const out = [];
  for (let i = 0; i < count; i += 1) {
    const t = t0 + (i / (count - 1)) * seconds;
    let v = amp * Math.sin(2 * Math.PI * hz * t + phase) + 0.3 * amp * Math.sin(2 * Math.PI * hz * 2.3 * t + phase * 2);
    if (!scope.notch) v += 0.18 * Math.sin(2 * Math.PI * 50 * t + channel);
    out.push(Math.max(-1.2, Math.min(1.2, v)));
  }
  return out;
}

function paintScope(doc, scope, t) {
  const part = (n) => doc.querySelector(`[data-part="${n}"]`);
  CHANNELS.forEach((name, i) => {
    const path = part(`trace-${i}`);
    const lane = part(`lane-${i}`);
    lane.classList.toggle('is-off', !scope.shown[i]);
    if (!scope.shown[i]) {
      path.setAttribute('d', '');
      return;
    }
    const values = buildTrace(i, scope, t);
    const mid = 30 + i * 60;
    path.setAttribute('d', values.map((v, k) => `${k ? 'L' : 'M'}${((k / (values.length - 1)) * 560 + 40).toFixed(1)},${(mid - v * 22).toFixed(1)}`).join(''));
  });
  const set = (n, text) => { part(n).textContent = text; };
  set('t-stream', scope.paused ? 'Paused' : 'Running');
  set('t-band', `${BANDS[scope.band].name} ${BANDS[scope.band].hz} Hz`);
  set('t-gain', `x${scope.gain}`);
  set('t-notch', scope.notch ? 'On' : 'Off');
  set('t-chans', `${scope.shown.filter(Boolean).length} of ${CHANNELS.length}`);
  set('t-snaps', String(scope.snapshots));
  part('scope').classList.toggle('is-paused', scope.paused);
  part('scope-svg').setAttribute('aria-label', `EEG traces in the ${BANDS[scope.band].name.toLowerCase()} band, gain ${scope.gain}, ${scope.paused ? 'paused' : 'running'}`);
}

function paintLog(doc, scope) {
  const list = doc.querySelector('[data-part="log"]');
  list.textContent = '';
  if (!scope.log.length) {
    list.appendChild(make(doc, 'li', 'nt-empty', 'No markers yet. Press a bound key to drop one.'));
    return;
  }
  scope.log.slice(-5).reverse().forEach((e) => {
    const li = make(doc, 'li', `nt-mark ${e.kind}`);
    li.append(make(doc, 'time', '', `${e.t.toFixed(1)} s`), make(doc, 'span', '', e.text));
    list.appendChild(li);
  });
}

/* ------------------------------------------------------------------ Page wiring */

export function initKeyMapper(doc = globalThis.document) {
  if (!doc) return null;
  const mapper = new NeurotechInterfaceKeyMapper();
  let scope = initialScope();
  let clock = 0;
  let last = null;
  let raf = 0;
  const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const part = (n) => doc.querySelector(`[data-part="${n}"]`);

  function frame(now) {
    if (last !== null && !scope.paused) clock += (now - last) / 1000;
    last = now;
    paintScope(doc, scope, clock);
    raf = requestAnimationFrame(frame);
  }
  const redraw = () => {
    paintScope(doc, scope, clock);
    paintLog(doc, scope);
  };

  const mounted = mountMapper(doc, mapper, {
    onAction(actionId) {
      const r = applyScopeAction(scope, actionId, clock);
      scope = r.scope;
      redraw();
      const msg = part('last');
      msg.textContent = r.message;
      msg.classList.toggle('bad', r.blocked);
      mounted.say(r.message);
    }
  });
  if (mounted) {
    redraw();
    if (!reduce) raf = requestAnimationFrame(frame);
    doc.addEventListener('visibilitychange', () => {
      if (doc.hidden) {
        cancelAnimationFrame(raf);
        raf = 0;
        last = null;
      } else if (!reduce && !raf) raf = requestAnimationFrame(frame);
    });
  }
  return { mapper, mounted, getScope: () => scope, stop: () => cancelAnimationFrame(raf) };
}

if (typeof document !== 'undefined') initKeyMapper(document);

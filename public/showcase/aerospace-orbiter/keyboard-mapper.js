/* Aerospace Orbiter flight-deck keybinding recorder and conflict detector.
 *
 * The engine at the top has no DOM dependency: chord normalisation, platform
 * aware display, reserved browser shortcuts, exact and prefix conflict
 * detection, a recording state machine and a guarded localStorage profile.
 * The page wiring at the bottom only runs when a document exists.
 */

export const STORAGE_KEY = 'aerospace-orbiter-keymap-v1';
export const MODIFIERS = ['Ctrl', 'Alt', 'Shift', 'Meta'];
export const MAX_STEPS = 2;
export const CHORD_WINDOW_MS = 1000;
export const COMMIT_DELAY_MS = 900;

const MODIFIER_KEYS = new Set(['Control', 'Alt', 'Shift', 'Meta', 'AltGraph', 'OS', 'Hyper', 'Super']);
const MODIFIER_NAMES = {
  ctrl: 'Ctrl', control: 'Ctrl', alt: 'Alt', option: 'Alt', opt: 'Alt', shift: 'Shift',
  meta: 'Meta', cmd: 'Meta', command: 'Meta', win: 'Meta', windows: 'Meta', super: 'Meta'
};
const KEY_ALIASES = {
  ' ': 'Space', Spacebar: 'Space', space: 'Space', Esc: 'Escape', esc: 'Escape', escape: 'Escape',
  Up: 'ArrowUp', Down: 'ArrowDown', Left: 'ArrowLeft', Right: 'ArrowRight', Del: 'Delete',
  Return: 'Enter', enter: 'Enter', tab: 'Tab', backspace: 'Backspace'
};

/** Canonical key name for a KeyboardEvent-like object, or '' for a bare modifier / unusable key. */
export function normaliseKey(event) {
  if (!event) return '';
  const code = typeof event.code === 'string' ? event.code : '';
  const raw = event.key;
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  if (typeof raw !== 'string' || raw === '' || raw === 'Unidentified' || raw === 'Dead') return '';
  if (MODIFIER_KEYS.has(raw)) return '';
  // Option+letter on a Mac produces a symbol; use the physical key instead.
  if (/^Key[A-Z]$/.test(code) && !/^[a-z]$/i.test(raw)) return code.slice(3);
  const key = KEY_ALIASES[raw] ?? raw;
  return key.length === 1 ? key.toUpperCase() : key;
}

/** One chord such as "Ctrl+Shift+K". Modifier order is always Ctrl, Alt, Shift, Meta. */
export function formatCombo(event) {
  const key = normaliseKey(event);
  if (!key) return '';
  const parts = [];
  if (event.ctrlKey) parts.push('Ctrl');
  if (event.altKey) parts.push('Alt');
  if (event.shiftKey) parts.push('Shift');
  if (event.metaKey) parts.push('Meta');
  parts.push(key);
  return parts.join('+');
}

/** Parses one chord string into { mods, key }, or null. */
export function parseStep(step) {
  if (typeof step !== 'string' || step === '') return null;
  let key;
  let rest;
  if (step === '+') { key = '+'; rest = []; }
  else if (step.endsWith('++')) { key = '+'; rest = step.slice(0, -2).split('+'); }
  else { rest = step.split('+'); key = rest.pop(); }
  if (!key || /\s/.test(key)) return null;
  const mods = new Set();
  for (const token of rest) {
    const mod = MODIFIER_NAMES[token.toLowerCase()];
    if (!mod || mods.has(mod)) return null;
    mods.add(mod);
  }
  if (MODIFIER_NAMES[key.toLowerCase()]) return null;
  key = KEY_ALIASES[key] ?? key;
  key = key.length === 1 ? key.toUpperCase() : key;
  return { mods: MODIFIERS.filter((mod) => mods.has(mod)), key };
}

/** Canonical form of a one or two step combo ("g  c" becomes "G C"), or null when invalid. */
export function normaliseCombo(combo) {
  if (typeof combo !== 'string') return null;
  const pieces = combo.trim().split(/\s+/);
  if (pieces.length === 0 || pieces.length > MAX_STEPS || pieces[0] === '') return null;
  const steps = [];
  for (const piece of pieces) {
    const parsed = parseStep(piece);
    if (!parsed) return null;
    steps.push([...parsed.mods, parsed.key].join('+'));
  }
  return steps.join(' ');
}

export const splitSteps = (combo) => (combo ? combo.split(' ') : []);

export function detectPlatform(nav = globalThis.navigator) {
  const text = `${nav?.userAgentData?.platform ?? ''} ${nav?.platform ?? ''} ${nav?.userAgent ?? ''}`;
  return /Mac|iPhone|iPad|iPod/i.test(text) ? 'mac' : 'windows';
}

const MAC_MODS = { Ctrl: '⌃', Alt: '⌥', Shift: '⇧', Meta: '⌘' };
const WIN_MODS = { Ctrl: 'Ctrl', Alt: 'Alt', Shift: 'Shift', Meta: 'Win' };
const KEY_SYMBOLS = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Escape: 'Esc', Backspace: '⌫', Delete: 'Del' };
const MAC_KEY_SYMBOLS = { Enter: '↩', Tab: '⇥' };
const SPOKEN_KEYS = {
  ArrowUp: 'Up arrow', ArrowDown: 'Down arrow', ArrowLeft: 'Left arrow', ArrowRight: 'Right arrow',
  '/': 'slash', '[': 'left bracket', ']': 'right bracket', '+': 'plus', '-': 'minus', '.': 'period',
  ',': 'comma', ';': 'semicolon', "'": 'apostrophe', '`': 'backtick', '=': 'equals', '\\': 'backslash'
};

/** Keycap labels, one array per step. Ctrl and Meta read differently on Mac and Windows. */
export function displayParts(combo, platform = 'windows') {
  const mods = platform === 'mac' ? MAC_MODS : WIN_MODS;
  return splitSteps(normaliseCombo(combo) ?? '').map((step) => {
    const parsed = parseStep(step);
    const key = (platform === 'mac' && MAC_KEY_SYMBOLS[parsed.key]) || KEY_SYMBOLS[parsed.key] || parsed.key;
    return [...parsed.mods.map((mod) => mods[mod]), key];
  });
}

/** "Ctrl+Shift+K" on Windows, "⌃⇧K" on Mac, joined with " then " for two step combos. */
export function displayCombo(combo, platform = 'windows') {
  const glue = platform === 'mac' ? '' : '+';
  return displayParts(combo, platform).map((labels) => labels.join(glue)).join(' then ');
}

/** Spoken form for assistive technology, e.g. "Control plus Shift plus K". */
export function describeCombo(combo, platform = 'windows') {
  const names = platform === 'mac'
    ? { Ctrl: 'Control', Alt: 'Option', Shift: 'Shift', Meta: 'Command' }
    : { Ctrl: 'Control', Alt: 'Alt', Shift: 'Shift', Meta: 'Windows' };
  return splitSteps(normaliseCombo(combo) ?? '').map((step) => {
    const parsed = parseStep(step);
    return [...parsed.mods.map((mod) => names[mod]), SPOKEN_KEYS[parsed.key] ?? parsed.key].join(' plus ');
  }).join(' then ');
}

/* ---------- reserved browser and system shortcuts ---------- */

const BLOCKED = {
  'Ctrl+T': 'opens a new browser tab',
  'Ctrl+N': 'opens a new browser window',
  'Ctrl+W': 'closes the current tab',
  'Ctrl+Shift+T': 'reopens the last closed tab',
  'Ctrl+Shift+N': 'opens a private window',
  'Ctrl+Shift+W': 'closes the browser window',
  'Ctrl+Tab': 'switches browser tabs',
  'Ctrl+Shift+Tab': 'switches browser tabs',
  'Alt+F4': 'closes the application window',
  'Ctrl+Alt+Delete': 'is handled by the operating system',
  'Meta+Q': 'quits the browser',
  'Meta+W': 'closes the current tab',
  'Meta+T': 'opens a new browser tab',
  'Meta+N': 'opens a new browser window',
  'Meta+Tab': 'switches applications',
  'Meta+Space': 'is handled by the operating system',
  'Meta+L': 'locks the computer or focuses the address bar',
  'Meta+D': 'is handled by the operating system'
};

const WARNED = {
  'Ctrl+F': 'opens find in page', 'Ctrl+P': 'opens the print dialog', 'Ctrl+S': 'saves the page',
  'Ctrl+O': 'opens a file', 'Ctrl+L': 'focuses the address bar', 'Ctrl+R': 'reloads the page',
  'Ctrl+Shift+R': 'hard reloads the page', 'Ctrl+D': 'bookmarks the page', 'Ctrl+H': 'opens browser history',
  'Ctrl+J': 'opens browser downloads', 'Ctrl+U': 'shows the page source', 'Ctrl+A': 'selects all text',
  'Ctrl+C': 'copies the selection', 'Ctrl+V': 'pastes from the clipboard', 'Ctrl+X': 'cuts the selection',
  'Ctrl+Z': 'undoes the last edit', 'Ctrl+Y': 'redoes the last edit', 'Ctrl+Shift+I': 'opens developer tools',
  'Ctrl+Shift+J': 'opens the developer console', 'Ctrl+Shift+Delete': 'clears browsing data',
  'Ctrl+Shift+B': 'toggles the bookmarks bar', 'Ctrl+Shift+O': 'opens the bookmark manager',
  'Alt+ArrowLeft': 'goes back in history', 'Alt+ArrowRight': 'goes forward in history', 'Alt+Home': 'opens the home page',
  F1: 'opens browser help', F3: 'finds the next match', F5: 'reloads the page', F6: 'moves focus to the address bar',
  F7: 'toggles caret browsing', F11: 'toggles full screen', F12: 'opens developer tools'
};

export const RESERVED = Object.freeze({
  ...Object.fromEntries(Object.entries(WARNED).map(([combo, reason]) => [combo, { level: 'warn', reason }])),
  ...Object.fromEntries(
    Object.entries(WARNED)
      .filter(([combo]) => combo.startsWith('Ctrl+') && !combo.startsWith('Ctrl+Shift+'))
      .map(([combo, reason]) => [combo.replace('Ctrl+', 'Meta+'), { level: 'warn', reason }])
  ),
  ...Object.fromEntries(Object.entries(BLOCKED).map(([combo, reason]) => [combo, { level: 'blocked', reason }]))
});

/** Worst reserved match over all steps: { level: 'blocked' | 'warn', combo, reason } or null. */
export function checkReserved(combo) {
  const canon = normaliseCombo(combo);
  if (!canon) return null;
  let found = null;
  for (const step of splitSteps(canon)) {
    const hit = RESERVED[step];
    if (hit && (!found || hit.level === 'blocked')) found = { level: hit.level, combo: step, reason: hit.reason };
  }
  return found;
}

/** Escape cancels recording and Tab moves focus, so neither can be a shortcut. */
export function isNavigationStep(step) {
  return step === 'Escape' || step === 'Tab' || step === 'Shift+Tab';
}

/** 'exact', 'shadows' (a is a prefix of b), 'shadowed' (b is a prefix of a) or null. */
export function relateCombos(a, b) {
  const first = splitSteps(a);
  const second = splitSteps(b);
  const shared = Math.min(first.length, second.length);
  for (let i = 0; i < shared; i += 1) if (first[i] !== second[i]) return null;
  if (first.length === second.length) return 'exact';
  return first.length < second.length ? 'shadows' : 'shadowed';
}

function browserStorage() {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

const fail = (reason, message, extra = {}) => ({ ok: false, reason, message, ...extra });

export const DEFAULT_ACTIONS = Object.freeze([
  { id: 'arm', label: 'Arm launch sequence', hint: 'Start the pre-launch checklist', combo: 'Alt+L' },
  { id: 'abort', label: 'Abort countdown', hint: 'Hold the count and safe the vehicle', combo: 'Alt+X' },
  { id: 'telemetry', label: 'Toggle telemetry overlay', hint: 'Show or hide the live data strip', combo: 'T' },
  { id: 'camera', label: 'Cycle camera view', hint: 'Pad, chase, cockpit, orbit', combo: 'V' },
  { id: 'waypoint', label: 'Drop waypoint', hint: 'Mark the current position on the trajectory', combo: 'Alt+M' },
  { id: 'comms', label: 'Open comms channel', hint: 'Mission control voice loop (press G, then C)', combo: 'G C' },
  { id: 'flightlog', label: 'Open flight log', hint: 'Review the mission log (press G, then L)', combo: 'G L' }
]);

export class AerospaceOrbiterKeyMapper {
  constructor({ actions = DEFAULT_ACTIONS, storage = browserStorage(), platform = detectPlatform(), storageKey = STORAGE_KEY } = {}) {
    this.actions = actions.map((action) => ({ ...action, combo: normaliseCombo(action.combo) }));
    this.storage = storage;
    this.storageKey = storageKey;
    this.platform = platform;
    this.bindings = {};
    this.recording = null;
    this.pending = [];
    this.pendingAt = 0;
    this.resetDefaults({ persist: false });
    this.loadProfile();
  }

  formatCombo(keyboardEvent) { return formatCombo(keyboardEvent); }

  action(actionId) { return this.actions.find((action) => action.id === actionId) ?? null; }

  getBinding(actionId) { return this.bindings[actionId] ?? null; }

  isCustom(actionId) { return this.getBinding(actionId) !== (this.action(actionId)?.combo ?? null); }

  label(combo) { return displayCombo(combo, this.platform); }

  /** Other actions whose binding collides with the combo (same chord, or one is a prefix of the other). */
  detectConflicts(combo, excludeActionId = null) {
    const canon = normaliseCombo(combo);
    if (!canon) return [];
    const found = [];
    for (const action of this.actions) {
      const current = this.bindings[action.id];
      if (action.id === excludeActionId || !current) continue;
      const kind = relateCombos(canon, current);
      if (kind) found.push({ type: kind, actionId: action.id, label: action.label, combo: current });
    }
    return found;
  }

  /** Every colliding pair that exists right now, for the banner and row highlighting. */
  currentClashes() {
    const pairs = [];
    for (let i = 0; i < this.actions.length; i += 1) {
      for (let j = i + 1; j < this.actions.length; j += 1) {
        const a = this.actions[i];
        const b = this.actions[j];
        const x = this.bindings[a.id];
        const y = this.bindings[b.id];
        if (!x || !y) continue;
        const kind = relateCombos(x, y);
        if (kind) pairs.push({ type: kind, first: a.id, second: b.id });
      }
    }
    return pairs;
  }

  conflictMessage(combo, conflicts) {
    const parts = conflicts.map((item) => {
      const other = `${item.label} (${this.label(item.combo)})`;
      if (item.type === 'exact') return `already used by ${other}`;
      if (item.type === 'shadows') return `the first half of ${other}, so that shortcut could never finish`;
      return `blocked because ${other} fires first`;
    });
    return `${this.label(combo)} conflicts: ${parts.join('; ')}.`;
  }

  /**
   * Binds a combo. A collision returns { ok:false, reason:'conflict' } unless resolve is
   * 'swap' (exchange with the other action), 'replace' (unbind the others) or 'keep-both'.
   */
  assignBinding(actionId, combo, { resolve = null } = {}) {
    const action = this.action(actionId);
    if (!action) return fail('unknown-action', `There is no action called ${actionId}.`);
    const canon = normaliseCombo(combo);
    if (!canon) return fail('invalid-combo', 'That is not a valid shortcut.');
    if (splitSteps(canon).some(isNavigationStep)) {
      return fail('navigation-key', 'Escape and Tab keep the console usable, so they cannot be bound on their own.');
    }
    const reserved = checkReserved(canon);
    if (reserved?.level === 'blocked') {
      return fail('reserved', `${displayCombo(reserved.combo, this.platform)} ${reserved.reason}, and the browser keeps it. Choose another shortcut.`, { reserved });
    }
    if (this.bindings[actionId] === canon) {
      return { ok: true, unchanged: true, combo: canon, warnings: [], message: `${action.label} already uses ${this.label(canon)}.` };
    }
    const conflicts = this.detectConflicts(canon, actionId);
    const displaced = [];
    if (conflicts.length) {
      if (!resolve) return fail('conflict', this.conflictMessage(canon, conflicts), { conflicts, reserved });
      if (resolve === 'swap') {
        if (conflicts.length !== 1 || conflicts[0].type !== 'exact') {
          return fail('swap-unavailable', 'Swap only works when exactly one other action has this exact shortcut.', { conflicts });
        }
        this.bindings[conflicts[0].actionId] = this.bindings[actionId] ?? null;
        displaced.push(conflicts[0].actionId);
      } else if (resolve === 'replace') {
        for (const item of conflicts) { this.bindings[item.actionId] = null; displaced.push(item.actionId); }
      } else if (resolve !== 'keep-both') {
        return fail('bad-resolution', `Unknown conflict resolution ${resolve}.`);
      }
    }
    this.bindings[actionId] = canon;
    this.saveProfile();
    const warnings = reserved ? [`${displayCombo(reserved.combo, this.platform)} ${reserved.reason}; the page asks the browser not to, but it may still win.`] : [];
    return { ok: true, combo: canon, resolve, displaced, warnings, message: `${action.label} is now ${this.label(canon)}.` };
  }

  clearBinding(actionId) {
    if (!this.action(actionId)) return fail('unknown-action', `There is no action called ${actionId}.`);
    this.bindings[actionId] = null;
    this.saveProfile();
    return { ok: true, message: `${this.action(actionId).label} is now unbound.` };
  }

  resetBinding(actionId) {
    const action = this.action(actionId);
    if (!action) return fail('unknown-action', `There is no action called ${actionId}.`);
    return this.assignBinding(actionId, action.combo, { resolve: 'keep-both' });
  }

  /** Restores the factory profile and forgets the stored one. */
  resetDefaults({ persist = true } = {}) {
    this.bindings = {};
    for (const action of this.actions) this.bindings[action.id] = action.combo;
    this.cancelRecording();
    this.clearPending();
    if (persist) {
      try { this.storage?.removeItem(this.storageKey); } catch { /* storage unavailable */ }
    }
    return { ok: true, message: 'Default flight-deck keys restored.' };
  }

  customCount() { return this.actions.filter((action) => this.isCustom(action.id)).length; }

  /* ---------- persistence ---------- */

  saveProfile() {
    if (!this.storage) return false;
    const custom = {};
    for (const action of this.actions) if (this.isCustom(action.id)) custom[action.id] = this.bindings[action.id];
    try {
      if (Object.keys(custom).length === 0) this.storage.removeItem(this.storageKey);
      else this.storage.setItem(this.storageKey, JSON.stringify({ version: 1, bindings: custom }));
      return true;
    } catch {
      return false;
    }
  }

  loadProfile() {
    if (!this.storage) return false;
    let data;
    try {
      const raw = this.storage.getItem(this.storageKey);
      if (!raw) return false;
      data = JSON.parse(raw);
    } catch {
      return false;
    }
    if (!data || typeof data !== 'object' || data.version !== 1 || typeof data.bindings !== 'object' || !data.bindings) return false;
    let applied = false;
    for (const [id, value] of Object.entries(data.bindings)) {
      if (!this.action(id)) continue;
      if (value === null) { this.bindings[id] = null; applied = true; continue; }
      const canon = normaliseCombo(value);
      if (!canon || splitSteps(canon).some(isNavigationStep) || checkReserved(canon)?.level === 'blocked') continue;
      this.bindings[id] = canon;
      applied = true;
    }
    return applied;
  }

  /* ---------- recording state machine ---------- */

  startRecording(actionId) {
    if (!this.action(actionId)) return fail('unknown-action', `There is no action called ${actionId}.`);
    this.recording = { actionId, steps: [], at: 0 };
    return { ok: true, state: 'recording' };
  }

  isRecording() { return this.recording !== null; }

  recordedCombo() { return this.recording ? this.recording.steps.join(' ') : ''; }

  cancelRecording() {
    const was = this.recording;
    this.recording = null;
    return { ok: Boolean(was), state: 'idle' };
  }

  /**
   * Feeds a key event to the recorder. Returns { type }: 'idle' (not recording), 'cancel' (Escape),
   * 'ignored' (bare modifier or Tab), or 'step' with the combo so far. A second key within
   * CHORD_WINDOW_MS extends the combo; later keys start over.
   */
  recordKey(event, now = 0) {
    if (!this.recording) return { type: 'idle' };
    const step = formatCombo(event);
    if (step === 'Escape') { this.cancelRecording(); return { type: 'cancel' }; }
    if (!step || step === 'Tab' || step === 'Shift+Tab') return { type: 'ignored' };
    const rec = this.recording;
    if (rec.steps.length > 0 && (now - rec.at > CHORD_WINDOW_MS || rec.steps.length >= MAX_STEPS)) rec.steps = [];
    rec.steps.push(step);
    rec.at = now;
    return { type: 'step', combo: rec.steps.join(' '), steps: rec.steps.length };
  }

  /** Ends recording and binds the captured combo to the action being recorded. */
  commitRecording({ resolve = null } = {}) {
    if (!this.recording) return fail('not-recording', 'Nothing is being recorded.');
    const { actionId, steps } = this.recording;
    if (steps.length === 0) return fail('empty', 'No keys were pressed yet.');
    const result = this.assignBinding(actionId, steps.join(' '), { resolve });
    if (result.ok) this.recording = null;
    return { ...result, actionId, attempted: steps.join(' ') };
  }

  /* ---------- runtime dispatch ---------- */

  clearPending() { this.pending = []; this.pendingAt = 0; }

  /**
   * Matches a pressed chord against the profile, honouring two step sequences.
   * Returns { type: 'fire', actionId } | { type: 'pending', combo } | { type: 'none' }.
   */
  dispatch(step, now = 0) {
    if (!step) return { type: 'none' };
    if (this.pending.length && now - this.pendingAt > CHORD_WINDOW_MS) this.clearPending();
    const attempt = (steps) => {
      const candidate = steps.join(' ');
      const exact = this.actions.find((action) => this.bindings[action.id] === candidate);
      if (exact) return { type: 'fire', actionId: exact.id, combo: candidate };
      const longer = this.actions.some((action) => this.bindings[action.id]?.startsWith(`${candidate} `));
      return longer ? { type: 'pending', combo: candidate } : null;
    };
    let hit = attempt([...this.pending, step]);
    if (!hit && this.pending.length) hit = attempt([step]);
    if (hit?.type === 'pending') {
      this.pending = hit.combo.split(' ');
      this.pendingAt = now;
      return hit;
    }
    this.clearPending();
    return hit ?? { type: 'none' };
  }
}

/* ---------- page wiring (browser only) ---------- */

function startPage() {
  const $ = (id) => document.getElementById(id);
  const mapper = new AerospaceOrbiterKeyMapper();
  const dialog = $('captureDialog');
  const rowButtons = new Map();
  let pendingResolution = null;
  let commitTimer = 0;
  let lastFocus = null;
  const stage = { sequence: 'Standby', telemetry: false, cameras: ['Pad', 'Chase', 'Cockpit', 'Orbit'], cam: 0, waypoints: 0, comms: false, view: 'Console' };
  const stageActions = {
    arm: () => { stage.sequence = 'Armed, T-minus 10'; return 'Launch sequence armed'; },
    abort: () => { stage.sequence = 'Aborted, vehicle safe'; return 'Countdown aborted'; },
    telemetry: () => { stage.telemetry = !stage.telemetry; return `Telemetry overlay ${stage.telemetry ? 'on' : 'off'}`; },
    camera: () => { stage.cam = (stage.cam + 1) % stage.cameras.length; return `Camera: ${stage.cameras[stage.cam]}`; },
    waypoint: () => { stage.waypoints += 1; return `Waypoint ${stage.waypoints} dropped`; },
    comms: () => { stage.comms = true; stage.view = 'Comms channel'; return 'Comms channel opened'; },
    flightlog: () => { stage.comms = false; stage.view = 'Flight log'; return 'Flight log opened'; }
  };

  const say = (text) => { $('statusLine').textContent = text; };

  function keycaps(combo, big = false) {
    const wrap = document.createElement('span');
    wrap.className = big ? 'keys keys-large' : 'keys';
    wrap.setAttribute('role', 'img');
    wrap.setAttribute('aria-label', describeCombo(combo, mapper.platform));
    displayParts(combo, mapper.platform).forEach((labels, stepIndex) => {
      if (stepIndex > 0) { const then = document.createElement('span'); then.className = 'then'; then.textContent = 'then'; wrap.append(then); }
      labels.forEach((label, i) => {
        if (i > 0) { const plus = document.createElement('span'); plus.className = 'plus'; plus.textContent = '+'; wrap.append(plus); }
        const kbd = document.createElement('kbd');
        kbd.className = 'keycap';
        kbd.textContent = label;
        wrap.append(kbd);
      });
    });
    return wrap;
  }

  function badge(text, kind) {
    const el = document.createElement('span');
    el.className = `badge badge-${kind}`;
    el.textContent = text;
    return el;
  }

  function renderTable() {
    const body = $('bindingBody');
    body.textContent = '';
    rowButtons.clear();
    const clashing = new Set(mapper.currentClashes().flatMap((pair) => [pair.first, pair.second]));
    for (const action of mapper.actions) {
      const row = document.createElement('tr');
      row.dataset.action = action.id;
      if (clashing.has(action.id)) row.className = 'is-clashing';
      const th = document.createElement('th');
      th.scope = 'row';
      th.innerHTML = '<span class="action-name"></span><span class="action-hint"></span>';
      th.firstChild.textContent = action.label;
      th.lastChild.textContent = action.hint;
      const bound = document.createElement('td');
      bound.className = 'binding-cell';
      const combo = mapper.getBinding(action.id);
      if (combo) {
        bound.append(keycaps(combo));
        const reserved = checkReserved(combo);
        if (reserved) bound.append(badge('Browser may intercept', 'warn'));
      } else {
        const none = document.createElement('span');
        none.className = 'unbound';
        none.textContent = 'Unbound';
        bound.append(none);
      }
      if (mapper.isCustom(action.id)) bound.append(badge('Custom', 'custom'));
      if (clashing.has(action.id)) bound.append(badge('Collision', 'danger'));
      const tools = document.createElement('td');
      tools.className = 'row-actions';
      const record = document.createElement('button');
      record.type = 'button';
      record.className = 'btn btn-primary';
      record.textContent = 'Record';
      record.setAttribute('aria-label', `Record new shortcut for ${action.label}`);
      record.addEventListener('click', () => openCapture(action.id, record));
      tools.append(record);
      rowButtons.set(action.id, record);
      if (mapper.isCustom(action.id)) {
        const reset = document.createElement('button');
        reset.type = 'button';
        reset.className = 'btn';
        reset.textContent = 'Default';
        reset.setAttribute('aria-label', `Restore default shortcut for ${action.label}`);
        reset.addEventListener('click', () => { applyResult(mapper.resetBinding(action.id)); renderAll(); });
        tools.append(reset);
      }
      if (combo) {
        const clear = document.createElement('button');
        clear.type = 'button';
        clear.className = 'btn';
        clear.textContent = 'Unbind';
        clear.setAttribute('aria-label', `Unbind ${action.label}`);
        clear.addEventListener('click', () => { say(mapper.clearBinding(action.id).message); renderAll(); });
        tools.append(clear);
      }
      row.append(th, bound, tools);
      body.append(row);
    }
    const count = mapper.customCount();
    $('customCount').textContent = count === 0 ? 'Default profile' : `${count} custom ${count === 1 ? 'binding' : 'bindings'}`;
  }

  function renderBanner() {
    const banner = $('conflictBanner');
    banner.textContent = '';
    if (!pendingResolution) { banner.hidden = true; return; }
    const { actionId, combo, result } = pendingResolution;
    const action = mapper.action(actionId);
    const title = document.createElement('p');
    title.className = 'banner-title';
    title.textContent = 'Shortcut collision';
    const text = document.createElement('p');
    text.className = 'banner-text';
    text.textContent = result.message;
    const keys = document.createElement('div');
    keys.className = 'banner-keys';
    keys.append(document.createTextNode(`${action.label}: `), keycaps(combo));
    const actions = document.createElement('div');
    actions.className = 'banner-actions';
    const options = [];
    const onlyExact = result.conflicts.length === 1 && result.conflicts[0].type === 'exact';
    if (onlyExact) options.push(['swap', 'Swap the two', 'btn btn-primary']);
    options.push(['replace', 'Replace and unbind others', onlyExact ? 'btn' : 'btn btn-primary'], ['keep-both', 'Keep both anyway', 'btn'], ['cancel', 'Cancel', 'btn']);
    for (const [mode, label, cls] of options) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = cls;
      button.textContent = label;
      button.addEventListener('click', () => {
        const pending = pendingResolution;
        pendingResolution = null;
        if (mode === 'cancel') say('Change cancelled. The old shortcut is unchanged.');
        else applyResult(mapper.assignBinding(pending.actionId, pending.combo, { resolve: mode }));
        renderAll();
        rowButtons.get(pending.actionId)?.focus();
      });
      actions.append(button);
    }
    banner.append(title, text, keys, actions);
    banner.hidden = false;
  }

  function applyResult(result) {
    if (!result.ok) { say(result.message); return; }
    say([result.message, ...(result.warnings ?? [])].join(' '));
  }

  function renderStage() {
    $('tile-sequence').textContent = stage.sequence;
    $('tile-telemetry').textContent = stage.telemetry ? 'On' : 'Off';
    $('tile-camera').textContent = stage.cameras[stage.cam];
    $('tile-waypoints').textContent = String(stage.waypoints);
    $('tile-view').textContent = stage.view;
  }

  function renderAll() { renderTable(); renderBanner(); renderStage(); }

  /* capture dialog */
  function paintCapture() {
    const keys = $('captureKeys');
    keys.textContent = '';
    const combo = mapper.recordedCombo();
    if (combo) keys.append(keycaps(combo, true));
    else { const wait = document.createElement('span'); wait.className = 'capture-wait'; wait.textContent = 'Waiting for keys...'; keys.append(wait); }
    $('captureSave').disabled = !combo;
  }

  function note(text, kind = '') {
    const el = $('captureNote');
    el.textContent = text;
    if (kind) el.dataset.kind = kind; else delete el.dataset.kind;
  }

  function openCapture(actionId, opener) {
    lastFocus = opener;
    pendingResolution = null;
    renderBanner();
    mapper.startRecording(actionId);
    const action = mapper.action(actionId);
    $('captureTitle').textContent = `Record shortcut: ${action.label}`;
    note('');
    paintCapture();
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    $('capturePad').focus();
  }

  function closeCapture({ restoreFocus = true } = {}) {
    clearTimeout(commitTimer);
    mapper.cancelRecording();
    if (dialog.open) dialog.close();
    if (restoreFocus && lastFocus) lastFocus.focus();
  }

  function commitCapture() {
    clearTimeout(commitTimer);
    const attempted = mapper.recordedCombo();
    if (!attempted) return;
    const actionId = mapper.recording.actionId;
    const result = mapper.commitRecording();
    if (result.ok) {
      closeCapture({ restoreFocus: false });
      applyResult(result);
      renderAll();
      rowButtons.get(actionId)?.focus();
    } else if (result.reason === 'conflict') {
      closeCapture({ restoreFocus: false });
      pendingResolution = { actionId, combo: attempted, result };
      say(result.message);
      renderAll();
      $('conflictBanner').querySelector('button')?.focus();
    } else {
      mapper.startRecording(actionId);
      paintCapture();
      note(result.message, 'danger');
    }
  }

  document.addEventListener('keydown', (event) => {
    const now = event.timeStamp || performance.now();
    if (mapper.isRecording()) {
      if (event.target instanceof Element && event.target.closest('.capture-actions') && (event.key === 'Tab' || event.key === 'Enter' || event.key === ' ')) return;
      const result = mapper.recordKey(event, now);
      if (result.type === 'ignored') return;
      event.preventDefault();
      event.stopPropagation();
      if (result.type === 'cancel') { closeCapture(); say('Recording cancelled. Nothing changed.'); return; }
      paintCapture();
      const reserved = checkReserved(result.combo);
      if (reserved?.level === 'blocked') note(`${displayCombo(reserved.combo, mapper.platform)} ${reserved.reason}. Press a different shortcut.`, 'danger');
      else if (reserved) note(`${displayCombo(reserved.combo, mapper.platform)} ${reserved.reason}, so the browser may take it.`, 'warn');
      else note(result.steps === 1 ? 'Press a second key within a second for a two step shortcut, or wait to save.' : 'Two step shortcut ready.');
      clearTimeout(commitTimer);
      commitTimer = setTimeout(commitCapture, COMMIT_DELAY_MS);
      return;
    }
    if (event.defaultPrevented || event.repeat || event.isComposing) return;
    const step = formatCombo(event);
    if (!step) return;
    const target = event.target;
    const typing = target instanceof Element && target.closest('input, textarea, select, [contenteditable]');
    if (typing && !(event.ctrlKey || event.altKey || event.metaKey)) return;
    const hit = mapper.dispatch(step, now);
    const chip = $('pendingChip');
    if (hit.type === 'pending') {
      chip.hidden = false;
      chip.textContent = `Waiting for next key after ${displayCombo(hit.combo, mapper.platform)}`;
      event.preventDefault();
      return;
    }
    chip.hidden = true;
    if (hit.type === 'fire') {
      event.preventDefault();
      const text = stageActions[hit.actionId]();
      const log = $('eventLog');
      const item = document.createElement('li');
      item.append(keycaps(hit.combo), document.createTextNode(` ${text}`));
      log.prepend(item);
      while (log.children.length > 5) log.lastElementChild.remove();
      say(text);
      renderStage();
    }
  }, true);

  dialog.addEventListener('cancel', (event) => { event.preventDefault(); });
  dialog.addEventListener('close', () => { clearTimeout(commitTimer); mapper.cancelRecording(); });
  $('captureSave').addEventListener('click', commitCapture);
  $('captureCancel').addEventListener('click', () => { closeCapture(); say('Recording cancelled. Nothing changed.'); });
  $('resetAll').addEventListener('click', () => { pendingResolution = null; mapper.resetDefaults(); say('Default flight-deck keys restored.'); renderAll(); });
  $('platformSelect').value = mapper.platform;
  $('platformSelect').addEventListener('change', (event) => { mapper.platform = event.target.value; renderAll(); });
  window.addEventListener('pagehide', () => clearTimeout(commitTimer));
  renderAll();
}

if (typeof document !== 'undefined' && document.getElementById('bindingBody')) startPage();

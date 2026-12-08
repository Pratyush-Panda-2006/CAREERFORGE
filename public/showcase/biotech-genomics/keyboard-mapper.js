/* GENOME-LAB workbench keybinding recorder and conflict detector.
 *
 * Pure engine (no DOM needed): chord normalisation, platform-aware display,
 * reserved browser shortcuts, conflict and chord-prefix detection, a recording
 * state machine and a guarded localStorage profile. The sequence workbench
 * effects are pure too. The page wiring is at the bottom and only runs in a browser.
 */

export const STORAGE_KEY = 'biotech-genomics-keymap-v1';
export const PROFILE_VERSION = 1;
export const MODIFIERS = ['Ctrl', 'Alt', 'Shift', 'Meta'];
export const MAX_STEPS = 2;
export const CHORD_WINDOW_MS = 1000;
export const COMMIT_DELAY_MS = 900;

const MODIFIER_KEYS = new Set(['Control', 'Alt', 'Shift', 'Meta', 'AltGraph', 'OS', 'Hyper', 'Super']);
const MODIFIER_NAMES = {
  ctrl: 'Ctrl', control: 'Ctrl',
  alt: 'Alt', option: 'Alt', opt: 'Alt',
  shift: 'Shift',
  meta: 'Meta', cmd: 'Meta', command: 'Meta', win: 'Meta', windows: 'Meta', super: 'Meta'
};
const KEY_ALIASES = {
  ' ': 'Space', Spacebar: 'Space', space: 'Space',
  Esc: 'Escape', esc: 'Escape', escape: 'Escape',
  Up: 'ArrowUp', Down: 'ArrowDown', Left: 'ArrowLeft', Right: 'ArrowRight',
  Del: 'Delete', Return: 'Enter', enter: 'Enter', tab: 'Tab', backspace: 'Backspace'
};

/** Turns a KeyboardEvent-like object into a canonical key name, or '' for a bare modifier. */
export function normaliseKey(event) {
  if (!event) return '';
  const code = typeof event.code === 'string' ? event.code : '';
  const raw = event.key;
  if (code.startsWith('Digit') && /^Digit[0-9]$/.test(code)) return code.slice(5);
  if (typeof raw !== 'string' || raw === '' || raw === 'Unidentified' || raw === 'Dead') return '';
  if (MODIFIER_KEYS.has(raw)) return '';
  // Option on a Mac turns K into a symbol; fall back to the physical key then.
  if (/^Key[A-Z]$/.test(code) && !/^[a-z]$/i.test(raw)) return code.slice(3);
  const key = KEY_ALIASES[raw] ?? raw;
  return key.length === 1 ? key.toUpperCase() : key;
}

/** Canonical single chord such as "Ctrl+Alt+Shift+Meta+K". Modifier order is always Ctrl, Alt, Shift, Meta. */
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

/** Parses one chord string into { mods, key }, or null when it is not a valid chord. */
export function parseStep(step) {
  if (typeof step !== 'string' || step === '') return null;
  let key;
  let rest;
  if (step === '+') {
    key = '+';
    rest = [];
  } else if (step.endsWith('++')) {
    key = '+';
    rest = step.slice(0, -2).split('+');
  } else {
    rest = step.split('+');
    key = rest.pop();
  }
  if (!key || /\s/.test(key.replace(/^ $/, 'Space'))) return null;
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

/** Canonical form of a (possibly two step) combo such as "g c" or "ctrl+k ctrl+s", or null when invalid. */
export function normaliseCombo(combo) {
  if (typeof combo !== 'string') return null;
  const raw = combo.trim().split(/\s+/);
  if (raw.length === 0 || raw.length > MAX_STEPS || raw[0] === '') return null;
  const steps = [];
  for (const piece of raw) {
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
const KEY_SYMBOLS = {
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
  Escape: 'Esc', Backspace: '⌫', Delete: 'Del'
};
const MAC_KEY_SYMBOLS = { Enter: '↩', Tab: '⇥' };
const SPOKEN_KEYS = {
  ArrowUp: 'Up arrow', ArrowDown: 'Down arrow', ArrowLeft: 'Left arrow', ArrowRight: 'Right arrow',
  '/': 'slash', '[': 'left bracket', ']': 'right bracket', '+': 'plus', '-': 'minus', '.': 'period',
  ',': 'comma', ';': 'semicolon', "'": 'apostrophe', '`': 'backtick', '=': 'equals', '\\': 'backslash'
};

/** Labels for keycap pills: one array of labels per step. Ctrl and Meta follow the platform. */
export function displayParts(combo, platform = 'windows') {
  const mods = platform === 'mac' ? MAC_MODS : WIN_MODS;
  return splitSteps(normaliseCombo(combo) ?? '').map((step) => {
    const parsed = parseStep(step);
    const key = (platform === 'mac' && MAC_KEY_SYMBOLS[parsed.key]) || KEY_SYMBOLS[parsed.key] || parsed.key;
    return [...parsed.mods.map((mod) => mods[mod]), key];
  });
}

/** Compact text such as "Ctrl+Shift+K" (Windows) or "⌃⇧K" (Mac). */
export function displayCombo(combo, platform = 'windows') {
  const glue = platform === 'mac' ? '' : '+';
  return displayParts(combo, platform).map((labels) => labels.join(glue)).join(' then ');
}

/** Spoken form for screen readers, e.g. "Control plus Shift plus K". */
export function describeCombo(combo, platform = 'windows') {
  const names = platform === 'mac'
    ? { Ctrl: 'Control', Alt: 'Option', Shift: 'Shift', Meta: 'Command' }
    : { Ctrl: 'Control', Alt: 'Alt', Shift: 'Shift', Meta: 'Windows' };
  return splitSteps(normaliseCombo(combo) ?? '')
    .map((step) => {
      const parsed = parseStep(step);
      return [...parsed.mods.map((mod) => names[mod]), SPOKEN_KEYS[parsed.key] ?? parsed.key].join(' plus ');
    })
    .join(' then ');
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
  'Ctrl+F': 'opens find in page',
  'Ctrl+P': 'opens the print dialog',
  'Ctrl+S': 'saves the page',
  'Ctrl+O': 'opens a file',
  'Ctrl+L': 'focuses the address bar',
  'Ctrl+R': 'reloads the page',
  'Ctrl+Shift+R': 'hard reloads the page',
  'Ctrl+D': 'bookmarks the page',
  'Ctrl+H': 'opens browser history',
  'Ctrl+J': 'opens browser downloads',
  'Ctrl+U': 'shows the page source',
  'Ctrl+A': 'selects all text',
  'Ctrl+C': 'copies the selection',
  'Ctrl+V': 'pastes from the clipboard',
  'Ctrl+X': 'cuts the selection',
  'Ctrl+Z': 'undoes the last edit',
  'Ctrl+Y': 'redoes the last edit',
  'Ctrl+Shift+I': 'opens developer tools',
  'Ctrl+Shift+J': 'opens the developer console',
  'Ctrl+Shift+Delete': 'clears browsing data',
  'Ctrl+Shift+P': 'opens a private window in some browsers',
  'Ctrl+Shift+B': 'toggles the bookmarks bar',
  'Ctrl+Shift+O': 'opens the bookmark manager',
  'Ctrl+Shift+D': 'bookmarks every open tab',
  'Alt+ArrowLeft': 'goes back in history',
  'Alt+ArrowRight': 'goes forward in history',
  'Alt+Home': 'opens the home page',
  F1: 'opens browser help',
  F3: 'finds the next match',
  F5: 'reloads the page',
  F6: 'moves focus to the address bar',
  F7: 'toggles caret browsing',
  F11: 'toggles full screen',
  F12: 'opens developer tools'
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

/** Worst reserved match across every step: { level: 'blocked' | 'warn', combo, reason } or null. */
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

/** Keys that must stay free: Escape cancels recording, Tab moves focus. */
export function isNavigationStep(step) {
  return step === 'Escape' || step === 'Tab' || step === 'Shift+Tab';
}

/* ---------- conflicts ---------- */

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
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

const fail = (reason, message, extra = {}) => ({ ok: false, reason, message, ...extra });

export const DEFAULT_ACTIONS = Object.freeze([
  { id: 'focus-seq', label: 'Focus sequence box', hint: 'Jump to the sequence input', combo: 'S' },
  { id: 'transcribe', label: 'Transcribe to mRNA', hint: 'Swap every T for U', combo: 'T' },
  { id: 'translate', label: 'Translate to protein', hint: 'Read codons from the first ATG', combo: 'Alt+T' },
  { id: 'revcomp', label: 'Reverse complement', hint: 'Read the opposite strand', combo: 'Alt+R' },
  { id: 'find-pam', label: 'Scan for PAM sites', hint: 'Highlight every NGG motif', combo: 'P' },
  { id: 'mutate', label: 'Point mutation', hint: 'Change the next base along', combo: 'M' },
  { id: 'undo', label: 'Undo last edit', hint: 'Step back one change', combo: 'Alt+Z' },
  { id: 'clear-seq', label: 'Clear sequence', hint: 'Empty the workbench', combo: 'Alt+Backspace' },
  { id: 'reset-seq', label: 'Load sample gene', hint: 'Restore the demo sequence', combo: 'Alt+L' },
  { id: 'view-align', label: 'Open alignment view', hint: 'Press G, then A', combo: 'G A' },
  { id: 'view-crispr', label: 'Open CRISPR view', hint: 'Press G, then C', combo: 'G C' }
]);

export class BiotechGenomicsKeyMapper {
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

  formatCombo(keyboardEvent) {
    return formatCombo(keyboardEvent);
  }

  action(actionId) {
    return this.actions.find((action) => action.id === actionId) ?? null;
  }

  getBinding(actionId) {
    return this.bindings[actionId] ?? null;
  }

  isCustom(actionId) {
    return this.getBinding(actionId) !== (this.action(actionId)?.combo ?? null);
  }

  label(combo) {
    return displayCombo(combo, this.platform);
  }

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

  conflictMessage(combo, conflicts) {
    const name = this.label(combo);
    const parts = conflicts.map((item) => {
      const other = `${item.label} (${this.label(item.combo)})`;
      if (item.type === 'exact') return `already used by ${other}`;
      if (item.type === 'shadows') return `the start of ${other}, so that shortcut would never finish`;
      return `blocked because ${other} fires first`;
    });
    return `${name} conflicts: ${parts.join('; ')}.`;
  }

  assignBinding(actionId, combo, { resolve = null } = {}) {
    const action = this.action(actionId);
    if (!action) return fail('unknown-action', `There is no action called ${actionId}.`);
    const canon = normaliseCombo(combo);
    if (!canon) return fail('invalid-combo', 'That is not a valid shortcut.');
    if (splitSteps(canon).some(isNavigationStep)) {
      return fail('navigation-key', 'Escape and Tab keep the page usable, so they cannot be bound on their own.');
    }
    const reserved = checkReserved(canon);
    if (reserved?.level === 'blocked') {
      return fail('reserved', `${displayCombo(reserved.combo, this.platform)} ${reserved.reason}, and the browser keeps it. Choose another shortcut.`, { reserved });
    }
    if (this.bindings[actionId] === canon) {
      return { ok: true, unchanged: true, combo: canon, warnings: [], message: `${action.label} already uses ${this.label(canon)}.` };
    }
    const conflicts = this.detectConflicts(canon, actionId);
    let swapped = null;
    const overridden = [];
    if (conflicts.length) {
      if (!resolve) return fail('conflict', this.conflictMessage(canon, conflicts), { conflicts, reserved });
      if (resolve === 'swap') {
        if (conflicts.length !== 1 || conflicts[0].type !== 'exact') {
          return fail('swap-unavailable', 'Swap only works when exactly one other action uses the same shortcut.', { conflicts });
        }
        swapped = conflicts[0].actionId;
        this.bindings[swapped] = this.bindings[actionId] ?? null;
      } else if (resolve === 'override') {
        for (const item of conflicts) {
          this.bindings[item.actionId] = null;
          overridden.push(item.actionId);
        }
      } else {
        return fail('bad-resolution', 'Choose swap or override.', { conflicts });
      }
    }
    this.bindings[actionId] = canon;
    this.saveProfile();
    const warnings = reserved ? [`${displayCombo(reserved.combo, this.platform)} ${reserved.reason}; your page will override it.`] : [];
    let message = `${action.label} is now ${this.label(canon)}.`;
    if (swapped) message += ` ${this.action(swapped).label} took the old shortcut.`;
    if (overridden.length) message += ` Unbound ${overridden.map((id) => this.action(id).label).join(', ')}.`;
    return { ok: true, combo: canon, swapped, overridden, warnings, message: [message, ...warnings].join(' ') };
  }

  clearBinding(actionId) {
    if (!this.action(actionId)) return false;
    this.bindings[actionId] = null;
    this.saveProfile();
    return true;
  }

  /** Puts one action back on its default. If another action holds that chord, the two swap. */
  resetAction(actionId) {
    const action = this.action(actionId);
    if (!action) return fail('unknown-action', `There is no action called ${actionId}.`);
    const holder = this.detectConflicts(action.combo, actionId).find((item) => item.type === 'exact');
    if (holder) this.bindings[holder.actionId] = this.bindings[actionId] ?? null;
    this.bindings[actionId] = action.combo;
    this.saveProfile();
    return { ok: true, combo: action.combo, swapped: holder?.actionId ?? null, message: `${action.label} is back to ${this.label(action.combo)}.` };
  }

  resetDefaults({ persist = true } = {}) {
    this.cancelRecording();
    this.pending = [];
    this.bindings = Object.fromEntries(this.actions.map((action) => [action.id, action.combo]));
    if (persist) this.clearProfile();
    return { ...this.bindings };
  }

  /** Every pair of current bindings that collide (empty for any profile this class produced). */
  allConflicts() {
    const pairs = [];
    for (let i = 0; i < this.actions.length; i += 1) {
      for (let j = i + 1; j < this.actions.length; j += 1) {
        const a = this.bindings[this.actions[i].id];
        const b = this.bindings[this.actions[j].id];
        const kind = a && b ? relateCombos(a, b) : null;
        if (kind) pairs.push({ type: kind, first: this.actions[i].id, second: this.actions[j].id });
      }
    }
    return pairs;
  }

  /* ---------- recording state machine: idle -> recording -> committed | cancelled ---------- */

  get isRecording() {
    return this.recording !== null;
  }

  startRecording(actionId) {
    if (!this.action(actionId)) return false;
    this.pending = [];
    this.recording = { actionId, steps: [] };
    return true;
  }

  recordKey(keyboardEvent) {
    if (!this.recording) return { status: 'idle' };
    const plain = !keyboardEvent.ctrlKey && !keyboardEvent.altKey && !keyboardEvent.shiftKey && !keyboardEvent.metaKey;
    if (keyboardEvent.key === 'Escape' && plain) {
      this.cancelRecording();
      return { status: 'cancelled' };
    }
    const combo = formatCombo(keyboardEvent);
    if (!combo) return { status: 'modifiers', steps: [...this.recording.steps] };
    if (combo === 'Tab' || combo === 'Shift+Tab') return { status: 'ignored' };
    this.recording.steps.push(combo);
    const joined = this.recording.steps.join(' ');
    if (this.recording.steps.length >= MAX_STEPS) return this.commitRecording();
    return {
      status: 'recording',
      steps: [...this.recording.steps],
      combo: joined,
      reserved: checkReserved(joined),
      conflicts: this.detectConflicts(joined, this.recording.actionId)
    };
  }

  commitRecording() {
    if (!this.recording) return { status: 'idle' };
    const { actionId, steps } = this.recording;
    this.recording = null;
    if (!steps.length) return { status: 'empty', actionId };
    const combo = steps.join(' ');
    return { status: 'committed', actionId, combo, result: this.assignBinding(actionId, combo) };
  }

  cancelRecording() {
    const was = this.recording;
    this.recording = null;
    return Boolean(was);
  }

  /* ---------- running shortcuts ---------- */

  /** Matches a key press against the profile. Returns { status: 'fired' | 'pending' | 'none' | 'recording' }. */
  handleKey(keyboardEvent, now = Date.now()) {
    if (this.recording) return { status: 'recording' };
    const combo = formatCombo(keyboardEvent);
    if (!combo) return { status: 'none' };
    if (this.pending.length && now - this.pendingAt > CHORD_WINDOW_MS) this.pending = [];
    const attempt = [...this.pending, combo].join(' ');
    const bound = this.actions.filter((action) => this.bindings[action.id]);
    const hit = bound.find((action) => this.bindings[action.id] === attempt);
    if (hit) {
      this.pending = [];
      return { status: 'fired', actionId: hit.id, combo: attempt };
    }
    if (bound.some((action) => relateCombos(attempt, this.bindings[action.id]) === 'shadows')) {
      this.pending = splitSteps(attempt);
      this.pendingAt = now;
      return { status: 'pending', combo: attempt };
    }
    if (this.pending.length) {
      this.pending = [];
      return this.handleKey(keyboardEvent, now);
    }
    return { status: 'none' };
  }

  /* ---------- persistence (every storage call is guarded) ---------- */

  saveProfile() {
    if (!this.storage) return false;
    try {
      this.storage.setItem(this.storageKey, JSON.stringify({ version: PROFILE_VERSION, bindings: this.bindings }));
      return true;
    } catch {
      return false;
    }
  }

  loadProfile() {
    if (!this.storage) return false;
    let saved;
    try {
      saved = JSON.parse(this.storage.getItem(this.storageKey) ?? 'null');
    } catch {
      return false;
    }
    if (!saved || saved.version !== PROFILE_VERSION || typeof saved.bindings !== 'object' || saved.bindings === null) return false;
    const next = {};
    for (const action of this.actions) {
      const value = saved.bindings[action.id];
      if (value === null) {
        next[action.id] = null;
        continue;
      }
      const canon = normaliseCombo(value);
      const usable = canon && !splitSteps(canon).some(isNavigationStep) && checkReserved(canon)?.level !== 'blocked';
      next[action.id] = usable ? canon : action.combo;
    }
    const before = this.bindings;
    this.bindings = next;
    if (this.allConflicts().length) {
      this.bindings = before;
      return false;
    }
    return true;
  }

  clearProfile() {
    if (!this.storage) return false;
    try {
      this.storage.removeItem(this.storageKey);
      return true;
    } catch {
      return false;
    }
  }
}


/* ---------- sequence workbench (pure) ---------- */

export const SAMPLE_SEQUENCE = 'ATGGCCATTGTAATGGGCCGCTGAAAGGGTGCCCGATAG';
export const MAX_HISTORY = 20;
export const MAX_SEQUENCE = 240;
export const VIEWS = ['Editor', 'Alignment', 'CRISPR'];
export const ACTION_IDS = new Set(DEFAULT_ACTIONS.map((action) => action.id));

const BASE_ORDER = 'TCAG';
const CODONS = 'FFLLSSSSYY**CC*WLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG';
const COMPLEMENT = { A: 'T', T: 'A', C: 'G', G: 'C' };
const NEXT_BASE = { A: 'C', C: 'G', G: 'T', T: 'A' };

/** Upper-cases, treats U as T, drops anything that is not a base, and caps the length. */
export function cleanSequence(text) {
  const raw = String(text ?? '').toUpperCase().replace(/U/g, 'T');
  const letters = raw.replace(/\s+/g, '');
  const seq = letters.replace(/[^ACGT]/g, '');
  const capped = seq.slice(0, MAX_SEQUENCE);
  return { seq: capped, dropped: letters.length - seq.length, truncated: seq.length > MAX_SEQUENCE };
}

export function reverseComplement(seq) {
  let out = '';
  for (let i = seq.length - 1; i >= 0; i -= 1) out += COMPLEMENT[seq[i]] ?? '';
  return out;
}

export const transcribe = (seq) => seq.replace(/T/g, 'U');

export function gcContent(seq) {
  if (!seq) return 0;
  let gc = 0;
  for (const base of seq) if (base === 'G' || base === 'C') gc += 1;
  return gc / seq.length;
}

/** Codon to one letter amino acid ('*' for a stop), or '' when the codon is not three valid bases. */
export function codonToAmino(codon) {
  if (typeof codon !== 'string' || codon.length !== 3) return '';
  const [a, b, c] = [...codon].map((base) => BASE_ORDER.indexOf(base));
  if (a < 0 || b < 0 || c < 0) return '';
  return CODONS[a * 16 + b * 4 + c];
}

/** Reads codons from the first ATG until a stop codon or the end of the sequence. */
export function translate(seq) {
  const start = seq.indexOf('ATG');
  if (start < 0) return { protein: '', start: -1, stopped: false };
  let protein = '';
  let stopped = false;
  for (let i = start; i + 3 <= seq.length; i += 3) {
    const amino = codonToAmino(seq.slice(i, i + 3));
    if (amino === '*') {
      stopped = true;
      break;
    }
    protein += amino;
  }
  return { protein, start, stopped };
}

/** Start index of every NGG motif on the forward strand, overlapping hits included. */
export function findPamSites(seq) {
  const hits = [];
  for (let i = 0; i + 3 <= seq.length; i += 1) if (seq[i + 1] === 'G' && seq[i + 2] === 'G') hits.push(i);
  return hits;
}

/** Changes the base at `index` (wrapped into range) to the next one in A, C, G, T order. */
export function mutateAt(seq, index) {
  if (!seq) return seq;
  const at = ((Math.trunc(Number(index)) || 0) % seq.length + seq.length) % seq.length;
  return seq.slice(0, at) + NEXT_BASE[seq[at]] + seq.slice(at + 1);
}

export function createWorkbench(seq = SAMPLE_SEQUENCE) {
  return { seq, form: 'DNA', view: 'Editor', scanned: false, mutations: 0, history: [], note: '' };
}

const remember = (bench) => [...bench.history, bench.seq].slice(-MAX_HISTORY);

/** One workbench action. Returns a new state and never changes the one it was given. */
export function applyAction(bench, actionId) {
  const next = { ...bench, history: [...bench.history], note: '' };
  switch (actionId) {
    case 'transcribe':
      next.form = 'mRNA';
      break;
    case 'translate':
      next.form = 'Protein';
      next.note = translate(bench.seq).start < 0 ? 'No ATG start codon in this sequence.' : '';
      break;
    case 'find-pam':
      next.form = 'DNA';
      next.scanned = true;
      break;
    case 'revcomp':
      next.history = remember(bench);
      next.seq = reverseComplement(bench.seq);
      next.form = 'DNA';
      next.scanned = false;
      break;
    case 'mutate':
      if (!bench.seq) {
        next.note = 'Nothing to mutate. Load a sample gene first.';
        break;
      }
      next.history = remember(bench);
      next.seq = mutateAt(bench.seq, bench.mutations * 7 + 3);
      next.mutations = bench.mutations + 1;
      next.scanned = false;
      break;
    case 'undo':
      if (!bench.history.length) {
        next.note = 'Nothing to undo.';
        break;
      }
      next.seq = bench.history[bench.history.length - 1];
      next.history = bench.history.slice(0, -1);
      next.scanned = false;
      break;
    case 'clear-seq':
      next.history = remember(bench);
      next.seq = '';
      next.form = 'DNA';
      next.scanned = false;
      break;
    case 'reset-seq':
      next.history = remember(bench);
      next.seq = SAMPLE_SEQUENCE;
      next.form = 'DNA';
      next.mutations = 0;
      next.scanned = false;
      break;
    case 'view-align':
      next.view = 'Alignment';
      break;
    case 'view-crispr':
      next.view = 'CRISPR';
      break;
    default:
      break;
  }
  return next;
}

/** Numbers and text the stage shows for a workbench state. */
export function describeBench(bench) {
  const protein = translate(bench.seq);
  const pam = findPamSites(bench.seq);
  let display = bench.seq;
  if (bench.form === 'mRNA') display = transcribe(bench.seq);
  if (bench.form === 'Protein') display = protein.protein;
  return {
    display,
    length: bench.seq.length,
    gc: gcContent(bench.seq),
    pamCount: pam.length,
    pamSites: bench.scanned && bench.form === 'DNA' ? pam : [],
    protein: protein.protein,
    stopped: protein.stopped
  };
}

/* ---------- page wiring ---------- */

function initMapperPage() {
  const $ = (id) => document.getElementById(id);
  const body = $('bindingBody');
  if (!body) return;

  const mapper = new BiotechGenomicsKeyMapper();
  let bench = createWorkbench();
  const state = { attempt: null, captureAction: null, timer: 0, opener: null };
  const dialog = $('captureDialog');
  const pad = $('capturePad');
  const log = [];

  const say = (text) => {
    $('statusLine').textContent = text;
  };

  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  function keycaps(combo, className = 'keys') {
    const wrap = el('span', className);
    wrap.setAttribute('role', 'img');
    wrap.setAttribute('aria-label', describeCombo(combo, mapper.platform));
    displayParts(combo, mapper.platform).forEach((labels, stepIndex) => {
      if (stepIndex) wrap.append(el('span', 'then', 'then'));
      labels.forEach((label, index) => {
        if (index && mapper.platform !== 'mac') wrap.append(el('span', 'plus', '+'));
        wrap.append(el('kbd', 'keycap', label));
      });
    });
    return wrap;
  }

  function badge(text, kind) {
    return el('span', `badge badge-${kind}`, text);
  }

  function button(text, className, handler, label) {
    const node = el('button', className, text);
    node.type = 'button';
    if (label) node.setAttribute('aria-label', label);
    node.addEventListener('click', handler);
    return node;
  }

  function renderRows() {
    const clashing = new Set(state.attempt ? state.attempt.conflicts.map((item) => item.actionId) : []);
    body.replaceChildren(
      ...mapper.actions.map((action) => {
        const combo = mapper.getBinding(action.id);
        const row = el('tr');
        row.dataset.action = action.id;
        const attempting = state.attempt?.actionId === action.id;
        if (attempting) row.classList.add('is-colliding');
        if (clashing.has(action.id)) row.classList.add('is-clashing');

        const name = el('th');
        name.scope = 'row';
        name.append(el('span', 'action-name', action.label), el('span', 'action-hint', action.hint));

        const bound = el('td', 'binding-cell');
        if (combo) {
          bound.append(keycaps(combo));
          if (mapper.isCustom(action.id)) bound.append(badge('Custom', 'custom'));
          const reserved = checkReserved(combo);
          if (reserved) bound.append(badge('Browser shortcut', 'warn'));
        } else {
          bound.append(el('span', 'unbound', 'Unbound'));
        }
        if (attempting) bound.append(badge('Collision', 'danger'));
        if (clashing.has(action.id)) bound.append(badge('Collides with new shortcut', 'danger'));

        const actions = el('td', 'row-actions');
        const record = button('Record', 'btn btn-primary', (event) => openCapture(action.id, event.currentTarget), `Record a new shortcut for ${action.label}`);
        record.dataset.record = action.id;
        const clear = button('Clear', 'btn', () => {
          mapper.clearBinding(action.id);
          dismissAttempt();
          renderRows();
          say(`${action.label} is unbound.`);
          focusRecord(action.id);
        }, `Clear the shortcut for ${action.label}`);
        clear.disabled = !combo;
        const reset = button('Reset', 'btn', () => {
          const result = mapper.resetAction(action.id);
          dismissAttempt();
          renderRows();
          focusRecord(action.id);
          say(result.swapped ? `${result.message} ${mapper.action(result.swapped).label} took the shortcut you had.` : result.message);
        }, `Reset ${action.label} to its default`);
        reset.disabled = !mapper.isCustom(action.id);
        actions.append(record, clear, reset);

        row.append(name, bound, actions);
        return row;
      })
    );
    const custom = mapper.actions.filter((action) => mapper.isCustom(action.id)).length;
    $('customCount').textContent = custom === 0 ? 'Default profile' : `${custom} custom`;
  }

  function dismissAttempt() {
    state.attempt = null;
    $('conflictBanner').hidden = true;
    $('conflictBanner').replaceChildren();
  }

  function showAttempt(actionId, combo, conflicts, message) {
    state.attempt = { actionId, combo, conflicts };
    const banner = $('conflictBanner');
    const action = mapper.action(actionId);
    const heading = el('p', 'banner-title', 'Shortcut conflict');
    const text = el('p', 'banner-text', message);
    const detail = el('p', 'banner-keys');
    detail.append(`${action.label} wants `, keycaps(combo));
    const buttons = el('div', 'banner-actions');
    const single = conflicts.length === 1 && conflicts[0].type === 'exact' ? conflicts[0] : null;
    if (single) {
      buttons.append(button(`Swap with ${single.label}`, 'btn btn-primary', () => resolve('swap')));
    }
    const names = conflicts.map((item) => item.label).join(', ');
    buttons.append(button(`Override and unbind ${names}`, single ? 'btn' : 'btn btn-primary', () => resolve('override')));
    buttons.append(button('Keep my old shortcut', 'btn', () => {
      dismissAttempt();
      renderRows();
      say('Kept the previous shortcut.');
      focusRecord(actionId);
    }));
    banner.replaceChildren(heading, text, detail, buttons);
    banner.hidden = false;
    renderRows();
    buttons.querySelector('button').focus();
  }

  function resolve(mode) {
    const { actionId, combo } = state.attempt;
    const result = mapper.assignBinding(actionId, combo, { resolve: mode });
    dismissAttempt();
    renderRows();
    say(result.message);
    focusRecord(actionId);
  }

  function focusRecord(actionId) {
    body.querySelector(`[data-record="${actionId}"]`)?.focus();
  }

  /* ---- capture dialog ---- */

  function paintCapture(steps, held = []) {
    const box = $('captureKeys');
    box.replaceChildren();
    if (steps.length) {
      box.append(keycaps(steps.join(' '), 'keys keys-large'));
    } else if (held.length) {
      const wrap = el('span', 'keys keys-large');
      held.forEach((label, index) => {
        if (index && mapper.platform !== 'mac') wrap.append(el('span', 'plus', '+'));
        wrap.append(el('kbd', 'keycap keycap-held', label));
      });
      box.append(wrap);
    } else {
      box.append(el('span', 'capture-wait', 'Waiting for keys'));
    }
  }

  function heldModifiers(event) {
    const mods = platformMods();
    const labels = [];
    if (event.ctrlKey) labels.push(mods.Ctrl);
    if (event.altKey) labels.push(mods.Alt);
    if (event.shiftKey) labels.push(mods.Shift);
    if (event.metaKey) labels.push(mods.Meta);
    return labels;
  }

  const platformMods = () => (mapper.platform === 'mac' ? MAC_MODS : WIN_MODS);

  function setCaptureNote(text, kind = '') {
    const note = $('captureNote');
    note.textContent = text;
    note.dataset.kind = kind;
  }

  function openCapture(actionId, opener) {
    dismissAttempt();
    renderRows();
    state.captureAction = actionId;
    state.opener = opener;
    mapper.startRecording(actionId);
    const action = mapper.action(actionId);
    $('captureTitle').textContent = `Record shortcut for ${action.label}`;
    paintCapture([]);
    setCaptureNote('');
    if (!dialog.open) dialog.showModal();
    pad.focus();
    say(`Recording a shortcut for ${action.label}. Press the keys now, or Escape to cancel.`);
  }

  function closeCapture(returnFocus = true) {
    window.clearTimeout(state.timer);
    mapper.cancelRecording();
    if (dialog.open) dialog.close();
    if (returnFocus) (state.opener && state.opener.isConnected ? state.opener : body.querySelector(`[data-record="${state.captureAction}"]`) ?? body.querySelector('[data-record]'))?.focus();
  }

  function finishCapture(outcome) {
    window.clearTimeout(state.timer);
    if (outcome.status !== 'committed') return;
    const { actionId, combo, result } = outcome;
    if (result.ok) {
      closeCapture(false);
      dismissAttempt();
      renderRows();
      say(result.message);
      focusRecord(actionId);
      return;
    }
    if (result.reason === 'conflict') {
      closeCapture(false);
      showAttempt(actionId, combo, result.conflicts, result.message);
      say(result.message);
      return;
    }
    // Reserved, navigation or invalid: stay in the dialog and let the user try again.
    mapper.startRecording(actionId);
    paintCapture([]);
    setCaptureNote(result.message, 'danger');
    say(result.message);
  }

  pad.addEventListener('keydown', (event) => {
    if (!mapper.isRecording) return;
    const outcome = mapper.recordKey(event);
    if (outcome.status === 'ignored') return;
    event.preventDefault();
    event.stopPropagation();
    window.clearTimeout(state.timer);
    if (outcome.status === 'cancelled') {
      closeCapture();
      say('Recording cancelled. Nothing changed.');
    } else if (outcome.status === 'modifiers') {
      paintCapture(outcome.steps, heldModifiers(event));
    } else if (outcome.status === 'recording') {
      paintCapture(outcome.steps);
      let note = '';
      let kind = '';
      if (outcome.conflicts.length) {
        note = mapper.conflictMessage(outcome.combo, outcome.conflicts);
        kind = 'danger';
      } else if (outcome.reserved) {
        note = `${displayCombo(outcome.reserved.combo, mapper.platform)} ${outcome.reserved.reason}.`;
        kind = outcome.reserved.level === 'blocked' ? 'danger' : 'warn';
      }
      setCaptureNote(note, kind);
      if (note) say(note);
      state.timer = window.setTimeout(() => finishCapture(mapper.commitRecording()), COMMIT_DELAY_MS);
    } else if (outcome.status === 'committed') {
      finishCapture(outcome);
    }
  });

  pad.addEventListener('keyup', (event) => {
    if (mapper.isRecording && !mapper.recording.steps.length) paintCapture([], heldModifiers(event));
  });

  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    closeCapture();
    say('Recording cancelled. Nothing changed.');
  });
  $('captureSave').addEventListener('click', () => {
    const outcome = mapper.commitRecording();
    if (outcome.status === 'empty') {
      mapper.startRecording(state.captureAction);
      setCaptureNote('Press a shortcut first, or choose Cancel.', 'warn');
      pad.focus();
      return;
    }
    finishCapture(outcome);
  });
  $('captureCancel').addEventListener('click', () => {
    closeCapture();
    say('Recording cancelled. Nothing changed.');
  });

  /* ---- toolbar ---- */

  $('resetAll').addEventListener('click', () => {
    mapper.resetDefaults();
    dismissAttempt();
    renderRows();
    say('Every shortcut is back to its default.');
  });

  const platformSelect = $('platformSelect');
  platformSelect.value = mapper.platform;
  platformSelect.addEventListener('change', () => {
    mapper.platform = platformSelect.value;
    renderRows();
    renderStage();
    say(`Showing shortcuts for ${mapper.platform === 'mac' ? 'Mac' : 'Windows and Linux'}.`);
  });

  /* ---- try-it stage ---- */

  function renderBench() {
    const d = describeBench(bench);
    const strip = $('seqStrip');
    strip.replaceChildren();
    if (!d.display) {
      strip.append(el('span', 'seq-empty', 'The workbench is empty.'));
    } else {
      const marked = new Set();
      d.pamSites.forEach((start) => [start, start + 1, start + 2].forEach((i) => marked.add(i)));
      [...d.display].forEach((letter, i) => {
        const cell = el('span', `base base-${bench.form === 'Protein' ? 'aa' : letter}`, letter);
        if (marked.has(i)) cell.classList.add('is-pam');
        strip.append(cell);
      });
    }
    strip.setAttribute('aria-label', d.display ? `${bench.form} ${[...d.display].join(' ')}` : 'Empty sequence');
    const seqInput = $('seqInput');
    if (document.activeElement !== seqInput) seqInput.value = bench.seq;
    $('tile-form').textContent = bench.form;
    $('tile-view').textContent = bench.view;
    $('tile-length').textContent = `${d.length} bp`;
    $('tile-gc').textContent = d.length ? `${(d.gc * 100).toFixed(1)}%` : '0%';
    $('tile-pam').textContent = bench.scanned && bench.form === 'DNA' ? String(d.pamCount) : 'Not scanned';
    $('tile-mut').textContent = String(bench.mutations);
    const note = $('benchNote');
    note.textContent = bench.note || (bench.form === 'Protein' && d.protein ? `Protein of ${d.protein.length} amino acids${d.stopped ? ', ends at a stop codon' : ', no stop codon reached'}.` : '');
  }

  function renderStage() {
    renderBench();
    $('eventLog').replaceChildren(
      ...(log.length ? log : [{ combo: null }]).map((entry) => {
        const item = el('li');
        if (!entry.combo) {
          item.textContent = 'Nothing fired yet. Press one of your shortcuts.';
        } else {
          item.append(keycaps(entry.combo), ` ${entry.label}`);
        }
        return item;
      })
    );
  }

  function runEffect(action, combo) {
    if (!ACTION_IDS.has(action.id)) return;
    bench = applyAction(bench, action.id);
    if (action.id === 'focus-seq') $('seqInput')?.focus();
    log.unshift({ combo, label: action.label });
    log.length = Math.min(log.length, 5);
    renderStage();
    say(`${action.label} ran from ${describeCombo(combo, mapper.platform)}.`);
  }

  const isTyping = (target) => Boolean(target?.closest?.('input, textarea, select, [contenteditable="true"]'));

  document.addEventListener('keydown', (event) => {
    if (dialog.open || mapper.isRecording || event.defaultPrevented) return;
    const chord = event.ctrlKey || event.altKey || event.metaKey;
    if (isTyping(event.target) && !chord) return;
    const bare = formatCombo(event);
    // Space and Enter belong to focused buttons and links.
    if (!chord && (bare === 'Space' || bare === 'Enter') && event.target?.closest?.('button, a, summary, [role="button"]')) return;
    const outcome = mapper.handleKey(event);
    if (outcome.status === 'fired') {
      event.preventDefault();
      $('pendingChip').hidden = true;
      runEffect(mapper.action(outcome.actionId), outcome.combo);
    } else if (outcome.status === 'pending') {
      event.preventDefault();
      $('pendingChip').hidden = false;
      $('pendingChip').textContent = `${displayCombo(outcome.combo, mapper.platform)} then...`;
      say(`${describeCombo(outcome.combo, mapper.platform)} pressed. Waiting for the next key.`);
    } else {
      $('pendingChip').hidden = true;
    }
  });

  $('seqInput').addEventListener('input', (event) => {
    const cleaned = cleanSequence(event.target.value);
    let note = '';
    if (cleaned.dropped) note = `${cleaned.dropped} ${cleaned.dropped === 1 ? 'character' : 'characters'} that ${cleaned.dropped === 1 ? 'is' : 'are'} not A, C, G, T or U ${cleaned.dropped === 1 ? 'was' : 'were'} ignored.`;
    else if (cleaned.truncated) note = `Sequence trimmed to ${MAX_SEQUENCE} bases.`;
    bench = { ...bench, seq: cleaned.seq, form: 'DNA', scanned: false, note };
    renderBench();
  });

  renderRows();
  renderStage();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initMapperPage);
  else initMapperPage();
}

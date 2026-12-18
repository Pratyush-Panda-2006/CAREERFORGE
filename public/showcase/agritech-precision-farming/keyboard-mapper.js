/**
 * TERRA-AGRI Keybinding Recorder - keybinding recorder and conflict detector.
 *
 * The engine below (everything above the "Page wiring" banner) is pure: it never touches the DOM,
 * so it can be unit tested with `node --test`. Chords are stored as canonical strings such as
 * "Ctrl+Shift+K". A binding is one chord or a short sequence of chords separated by a space
 * ("Ctrl+K Ctrl+S"). Modifiers are always written in the order Ctrl, Alt, Shift, Meta.
 */

const MODIFIERS = ['Ctrl', 'Alt', 'Shift', 'Meta'];
const MODIFIER_KEYS = { Control: 'Ctrl', Alt: 'Alt', AltGraph: 'Alt', Shift: 'Shift', Meta: 'Meta', OS: 'Meta' };
const MODIFIER_ALIASES = {
  ctrl: 'Ctrl', control: 'Ctrl', alt: 'Alt', option: 'Alt', opt: 'Alt', shift: 'Shift',
  meta: 'Meta', cmd: 'Meta', command: 'Meta', win: 'Meta', windows: 'Meta', super: 'Meta'
};
const KEY_ALIASES = {
  esc: 'Escape', escape: 'Escape', space: 'Space', spacebar: 'Space', ' ': 'Space', enter: 'Enter', return: 'Enter',
  tab: 'Tab', backspace: 'Backspace', del: 'Delete', delete: 'Delete', insert: 'Insert', home: 'Home', end: 'End',
  pageup: 'PageUp', pagedown: 'PageDown', up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight',
  arrowup: 'ArrowUp', arrowdown: 'ArrowDown', arrowleft: 'ArrowLeft', arrowright: 'ArrowRight', plus: '+', minus: '-'
};
const MAC_SYMBOLS = { Ctrl: '⌃', Alt: '⌥', Shift: '⇧', Meta: '⌘' };
const KEY_LABELS = {
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Escape: 'Esc', Delete: 'Del',
  PageUp: 'PgUp', PageDown: 'PgDn', Backspace: '⌫', Enter: 'Enter'
};

const ACTIONS = [
  {
    "id": "pan-north",
    "label": "Pan north",
    "group": "Navigate",
    "description": "Move the map one plot up",
    "default": "W"
  },
  {
    "id": "pan-west",
    "label": "Pan west",
    "group": "Navigate",
    "description": "Move the map one plot left",
    "default": "A"
  },
  {
    "id": "pan-south",
    "label": "Pan south",
    "group": "Navigate",
    "description": "Move the map one plot down",
    "default": "S"
  },
  {
    "id": "pan-east",
    "label": "Pan east",
    "group": "Navigate",
    "description": "Move the map one plot right",
    "default": "D"
  },
  {
    "id": "zoom-in",
    "label": "Zoom in",
    "group": "Navigate",
    "description": "Show fewer, larger plots",
    "default": "="
  },
  {
    "id": "zoom-out",
    "label": "Zoom out",
    "group": "Navigate",
    "description": "Show more, smaller plots",
    "default": "-"
  },
  {
    "id": "fit-field",
    "label": "Fit whole field",
    "group": "Navigate",
    "description": "Press Z twice to reset the view",
    "default": "Z Z"
  },
  {
    "id": "toggle-ndvi",
    "label": "Crop health layer (NDVI)",
    "group": "Layers",
    "description": "Colour plots by vegetation index",
    "default": "N"
  },
  {
    "id": "toggle-moisture",
    "label": "Soil moisture layer",
    "group": "Layers",
    "description": "Colour plots by soil moisture",
    "default": "M"
  },
  {
    "id": "launch-drone",
    "label": "Launch survey drone",
    "group": "Drone",
    "description": "Start or recall the telemetry flight",
    "default": "Shift+L"
  },
  {
    "id": "drop-pin",
    "label": "Drop scouting pin",
    "group": "Annotate",
    "description": "Mark the selected plot for follow-up",
    "default": "P"
  },
  {
    "id": "export-report",
    "label": "Export field report",
    "group": "Annotate",
    "description": "Download the plot summary as a report",
    "default": "Mod+Shift+E"
  }
];

/* Browser and OS shortcuts. "blocked" chords are never delivered to a web page (or are needed by the
   recorder itself), "browser" chords can be captured but would override a built-in browser feature. */
const RESERVED_SOURCE = [
  ['blocked', 'Escape', 'Esc cancels recording'],
  ['blocked', 'Ctrl+Alt+Delete', 'handled by the operating system'],
  ['blocked', 'Alt+F4', 'closes the window'],
  ['blocked', 'Alt+Tab', 'switches windows'],
  ['blocked', 'Meta+Q', 'quits the browser'],
  ['blocked', 'Ctrl+Tab', 'switches browser tabs'],
  ['blocked', 'Ctrl+Shift+Tab', 'switches browser tabs'],
  ['blocked', 'Mod+T', 'opens a new browser tab'],
  ['blocked', 'Mod+W', 'closes the browser tab'],
  ['blocked', 'Mod+N', 'opens a new browser window'],
  ['blocked', 'Mod+Shift+N', 'opens a private window'],
  ['blocked', 'Mod+Shift+T', 'reopens a closed tab'],
  ['browser', 'Mod+R', 'reloads the page'],
  ['browser', 'Mod+Shift+R', 'hard-reloads the page'],
  ['browser', 'Mod+F', 'opens find in page'],
  ['browser', 'Mod+P', 'opens the print dialog'],
  ['browser', 'Mod+S', 'saves the page'],
  ['browser', 'Mod+L', 'focuses the address bar'],
  ['browser', 'Mod+D', 'bookmarks the page'],
  ['browser', 'Mod+O', 'opens a file'],
  ['browser', 'Mod+U', 'shows page source'],
  ['browser', 'Mod+H', 'opens history'],
  ['browser', 'Mod+J', 'opens downloads'],
  ['browser', 'Mod+A', 'selects all text'],
  ['browser', 'Mod+C', 'copies the selection'],
  ['browser', 'Mod+V', 'pastes from the clipboard'],
  ['browser', 'Mod+X', 'cuts the selection'],
  ['browser', 'Mod+Z', 'undoes the last edit'],
  ['browser', 'Mod+Y', 'redoes the last edit'],
  ['browser', 'Mod+=', 'zooms the page in'],
  ['browser', 'Mod+-', 'zooms the page out'],
  ['browser', 'Mod+0', 'resets the page zoom'],
  ['browser', 'Mod+Shift+I', 'opens developer tools'],
  ['browser', 'Mod+Shift+J', 'opens the developer console'],
  ['browser', 'Mod+Shift+C', 'starts the element inspector'],
  ['browser', 'Mod+Shift+Delete', 'clears browsing data'],
  ['browser', 'Alt+ArrowLeft', 'goes back in history'],
  ['browser', 'Alt+ArrowRight', 'goes forward in history'],
  ['browser', 'Alt+Home', 'goes to the home page'],
  ['browser', 'F1', 'opens browser help'],
  ['browser', 'F3', 'finds the next match'],
  ['browser', 'F5', 'reloads the page'],
  ['browser', 'F6', 'focuses the address bar'],
  ['browser', 'F11', 'toggles full screen'],
  ['browser', 'F12', 'opens developer tools'],
  ['browser', 'Enter', 'activates the focused control'],
  ['browser', 'Space', 'scrolls the page or presses the focused button'],
  ['browser', 'Backspace', 'edits text'],
  ['browser', 'Tab', 'moves keyboard focus'],
  ['browser', 'Shift+Tab', 'moves keyboard focus back']
];

function expandReserved(source) {
  const map = new Map();
  for (const [level, chord, reason] of source) {
    const variants = chord.includes('Mod+') ? [chord.replace('Mod+', 'Ctrl+'), chord.replace('Mod+', 'Meta+')] : [chord];
    for (const variant of variants) {
      const canonical = normalizeChord(variant);
      if (canonical && !map.has(canonical)) map.set(canonical, { level, reason });
    }
  }
  return map;
}

function normalizeKeyName(raw) {
  const text = String(raw);
  if (text.length === 1 && text !== ' ') return /[a-z]/i.test(text) ? text.toUpperCase() : text;
  const lower = text.toLowerCase();
  if (KEY_ALIASES[lower]) return KEY_ALIASES[lower];
  const fn = /^f(\d{1,2})$/i.exec(text);
  if (fn) return 'F' + Number(fn[1]);
  return text;
}

function buildChord(mods, key) {
  return MODIFIERS.filter((m) => mods.has(m)).concat(key).join('+');
}

/** Parses one chord such as "cmd + shift + k" into its canonical form, or '' when it is invalid. */
export function normalizeChord(text) {
  const source = String(text == null ? '' : text).trim();
  if (!source) return '';
  let parts;
  if (source === '+') parts = ['+'];
  else if (source.endsWith('++')) parts = source.slice(0, -2).split('+').concat('+');
  else parts = source.split('+');
  parts = parts.map((part) => part.trim());
  if (parts.some((part) => part === '')) return '';
  const mods = new Set();
  const key = parts[parts.length - 1];
  for (const part of parts.slice(0, -1)) {
    const mod = MODIFIER_ALIASES[part.toLowerCase()];
    if (!mod) return '';
    mods.add(mod);
  }
  if (MODIFIER_ALIASES[key.toLowerCase()] && key.length > 1) return '';
  return buildChord(mods, normalizeKeyName(key));
}

/** Parses a binding (one chord or a sequence of chords) into canonical form, or '' when invalid. */
export function normalizeCombo(text, maxSteps = 2) {
  const source = String(text == null ? '' : text).trim().replace(/\s*\+\s*/g, '+');
  if (!source) return '';
  const steps = source.split(/\s+/).map(normalizeChord);
  if (steps.length > maxSteps || steps.some((step) => !step)) return '';
  return steps.join(' ');
}

/** Turns a KeyboardEvent into a canonical chord, or '' when only modifier keys are held. */
export function chordFromEvent(event) {
  const key = event && event.key;
  if (!key || key === 'Dead' || key === 'Unidentified' || MODIFIER_KEYS[key]) return '';
  const mods = new Set();
  if (event.ctrlKey) mods.add('Ctrl');
  if (event.altKey) mods.add('Alt');
  if (event.shiftKey) mods.add('Shift');
  if (event.metaKey) mods.add('Meta');
  const code = event.code || '';
  let name = normalizeKeyName(key);
  // Alt (Option) rewrites printable keys on some layouts, so fall back to the physical key.
  if (/^Key[A-Z]$/.test(code) && (event.altKey || !/^[A-Z0-9]$/.test(name))) name = code.slice(3);
  else if (/^Digit\d$/.test(code) && (event.altKey || event.shiftKey || !/^[0-9]$/.test(name))) name = code.slice(5);
  // The character already reflects Shift for symbols ("?" is Shift+/), so Shift is not repeated.
  if (name.length === 1 && !/[A-Z0-9]/.test(name)) mods.delete('Shift');
  return buildChord(mods, name);
}

function stepsOf(combo) {
  return combo ? combo.split(' ') : [];
}

function isPrefix(shorter, longer) {
  return shorter.length < longer.length && shorter.every((step, index) => step === longer[index]);
}

export function detectPlatform(nav = typeof navigator !== 'undefined' ? navigator : null) {
  const text = nav ? String((nav.userAgentData && nav.userAgentData.platform) || nav.platform || '') : '';
  if (/mac|iphone|ipad|ipod/i.test(text)) return 'mac';
  if (/win/i.test(text)) return 'win';
  return 'linux';
}

function safeStorage() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const probe = '__km_probe__';
    window.localStorage.setItem(probe, '1');
    window.localStorage.removeItem(probe);
    return window.localStorage;
  } catch (error) {
    return null;
  }
}

export class AgritechPrecisionFarmingKeyMapper {
  /**
   * @param {object} [options]
   * @param {string} [options.platform] 'win' | 'mac' | 'linux'; controls Mod and the displayed labels
   * @param {object} [options.storage] localStorage-like object; pass null to disable persistence
   * @param {number} [options.maxSteps] longest allowed sequence
   */
  constructor(options = {}) {
    this.platform = options.platform || detectPlatform();
    this.maxSteps = options.maxSteps || 2;
    this.storageKey = options.storageKey || 'terra-agri.keymap.v1';
    this.storage = options.storage === undefined ? safeStorage() : options.storage;
    this.actions = ACTIONS.map((action) => ({ ...action }));
    this.reserved = expandReserved(RESERVED_SOURCE);
    this.defaults = {};
    for (const action of this.actions) this.defaults[action.id] = this.resolveMod(action.default);
    this.bindings = { ...this.defaults };
    this.state = 'idle';
    this.recording = null;
    this.pending = null;
    this.listeners = new Set();
    this.lastMessage = '';
    this.load();
  }

  /* ---------- formatting ---------- */

  /** Replaces the portable "Mod" token with Cmd on macOS and Ctrl elsewhere. */
  resolveMod(combo) {
    if (!combo) return null;
    const mod = this.platform === 'mac' ? 'Meta' : 'Ctrl';
    return normalizeCombo(String(combo).replace(/\bMod\b/g, mod), this.maxSteps) || null;
  }

  /** Switches the display platform; bindings that still equal a default follow the new Mod key. */
  setPlatform(platform) {
    if (!['win', 'mac', 'linux'].includes(platform) || platform === this.platform) return false;
    const before = { ...this.defaults };
    this.platform = platform;
    for (const action of this.actions) {
      this.defaults[action.id] = this.resolveMod(action.default);
      if (this.bindings[action.id] === before[action.id]) this.bindings[action.id] = this.defaults[action.id];
    }
    this.emit({ type: 'platform' });
    return true;
  }

  /** formatCombo(keyboardEvent): canonical chord for one key press ('' while only modifiers are held). */
  formatCombo(keyboardEvent) {
    return chordFromEvent(keyboardEvent);
  }

  normalize(combo) {
    return normalizeCombo(combo, this.maxSteps);
  }

  /** Platform aware label tokens per step, e.g. [['Ctrl', 'K'], ['Ctrl', 'S']] or [['⌘', 'K']]. */
  displayTokens(combo, platform = this.platform) {
    return stepsOf(combo).map((step) => step.split('+').map((part) => {
      if (MODIFIERS.includes(part)) {
        if (platform === 'mac') return MAC_SYMBOLS[part];
        if (part === 'Meta') return platform === 'win' ? 'Win' : 'Super';
        return part;
      }
      return KEY_LABELS[part] || part;
    }));
  }

  displayCombo(combo, platform = this.platform) {
    const join = platform === 'mac' ? '' : '+';
    return this.displayTokens(combo, platform).map((tokens) => tokens.join(join)).join(platform === 'mac' ? ' ' : ', ');
  }

  /* ---------- lookup ---------- */

  getAction(actionId) {
    return this.actions.find((action) => action.id === actionId) || null;
  }

  getBinding(actionId) {
    return this.bindings[actionId] || null;
  }

  getBindings() {
    return { ...this.bindings };
  }

  isCustom(actionId) {
    return (this.bindings[actionId] || null) !== (this.defaults[actionId] || null);
  }

  /**
   * Returns { level, reason, chord } for a browser or system shortcut. Browser shortcuts only matter
   * for the first step (the page handles later steps itself); blocked chords matter in any step.
   */
  checkReserved(combo) {
    const steps = stepsOf(this.normalize(combo));
    for (let index = 0; index < steps.length; index += 1) {
      const hit = this.reserved.get(steps[index]);
      if (hit && (index === 0 || hit.level === 'blocked')) return { ...hit, chord: steps[index] };
    }
    return null;
  }

  /** Non-blocking advice about a binding. */
  getWarnings(combo) {
    const warnings = [];
    const steps = stepsOf(this.normalize(combo));
    const reserved = this.checkReserved(combo);
    if (reserved && reserved.level === 'browser') {
      warnings.push({ code: 'reserved', message: `${reserved.chord} ${reserved.reason} in most browsers.` });
    }
    const first = steps[0] || '';
    if (first && !/[+]/.test(first.replace(/\+$/, '')) && !reserved && first.length === 1) {
      warnings.push({ code: 'bare-key', message: `${first} has no modifier, so it only works when you are not typing in a field.` });
    }
    return warnings;
  }

  /**
   * detectConflicts(combo): every other action whose binding collides with `combo`.
   * type 'exact' is the same chord, 'shadows-existing' means `combo` is the start of a longer
   * binding (it would fire first), 'shadowed-by-existing' means an existing binding is the start
   * of `combo` (it could never be reached).
   */
  detectConflicts(combo, ignoreActionId = null) {
    const steps = stepsOf(this.normalize(combo));
    if (!steps.length) return [];
    const found = [];
    for (const action of this.actions) {
      if (action.id === ignoreActionId) continue;
      const other = stepsOf(this.bindings[action.id]);
      if (!other.length) continue;
      let type = null;
      if (other.length === steps.length && other.every((step, i) => step === steps[i])) type = 'exact';
      else if (isPrefix(steps, other)) type = 'shadows-existing';
      else if (isPrefix(other, steps)) type = 'shadowed-by-existing';
      if (type) found.push({ actionId: action.id, label: action.label, binding: this.bindings[action.id], type });
    }
    return found;
  }

  /** Every conflicting pair among the current bindings. */
  audit() {
    const pairs = [];
    for (let i = 0; i < this.actions.length; i += 1) {
      for (let j = i + 1; j < this.actions.length; j += 1) {
        const a = this.actions[i];
        const b = this.actions[j];
        const stepsA = stepsOf(this.bindings[a.id]);
        const stepsB = stepsOf(this.bindings[b.id]);
        if (!stepsA.length || !stepsB.length) continue;
        let type = null;
        if (stepsA.length === stepsB.length && stepsA.every((step, k) => step === stepsB[k])) type = 'exact';
        else if (isPrefix(stepsA, stepsB) || isPrefix(stepsB, stepsA)) type = 'prefix';
        if (type) pairs.push({ type, a: { id: a.id, label: a.label, binding: this.bindings[a.id] }, b: { id: b.id, label: b.label, binding: this.bindings[b.id] } });
      }
    }
    return pairs;
  }

  conflictedActionIds() {
    const ids = new Set();
    for (const pair of this.audit()) { ids.add(pair.a.id); ids.add(pair.b.id); }
    return ids;
  }

  describeConflicts(conflicts, combo) {
    if (!conflicts.length) return '';
    const shown = this.displayCombo(combo);
    return conflicts.map((conflict) => {
      const other = this.displayCombo(conflict.binding);
      if (conflict.type === 'exact') return `${shown} is already used by ${conflict.label}.`;
      if (conflict.type === 'shadows-existing') return `${shown} is the first step of ${conflict.label} (${other}) and would fire before it.`;
      return `${conflict.label} (${other}) is the first step of ${shown}, so ${shown} could never be reached.`;
    }).join(' ');
  }

  /* ---------- mutation ---------- */

  /**
   * assignBinding(actionId, combo, options)
   * options.swap          exchange bindings with the single action that holds the same chord
   * options.replace       unbind every conflicting action
   * options.allowConflict keep both (the conflict detector then flags them)
   * options.allowReserved accept a browser shortcut after the warning
   * Returns { ok, status, ... } where status is assigned | unchanged | swapped | replaced | conflict |
   * reserved | blocked | invalid | unknown-action.
   */
  assignBinding(actionId, combo, options = {}) {
    if (!this.getAction(actionId)) return { ok: false, status: 'unknown-action', actionId, message: `Unknown action ${actionId}.` };
    const canonical = this.normalize(combo);
    if (!canonical) return { ok: false, status: 'invalid', actionId, message: 'That is not a valid shortcut.' };
    const reserved = this.checkReserved(canonical);
    if (reserved && reserved.level === 'blocked') {
      return { ok: false, status: 'blocked', actionId, combo: canonical, reserved, message: `${this.displayCombo(canonical)} cannot be used: ${reserved.chord} ${reserved.reason}.` };
    }
    if (reserved && !options.allowReserved) {
      return { ok: false, status: 'reserved', actionId, combo: canonical, reserved, warnings: this.getWarnings(canonical), message: `${reserved.chord} ${reserved.reason} in most browsers. Use it anyway?` };
    }
    const previous = this.bindings[actionId] || null;
    if (previous === canonical) return { ok: true, status: 'unchanged', actionId, combo: canonical, previous, warnings: [], message: `${this.getAction(actionId).label} already uses ${this.displayCombo(canonical)}.` };
    const conflicts = this.detectConflicts(canonical, actionId);
    let status = 'assigned';
    let swappedWith = null;
    if (conflicts.length && !options.allowConflict) {
      if (options.swap) {
        if (conflicts.length !== 1 || conflicts[0].type !== 'exact') {
          return { ok: false, status: 'conflict', actionId, combo: canonical, conflicts, message: 'Swap needs exactly one action with the same shortcut.' };
        }
        swappedWith = conflicts[0].actionId;
        this.bindings[swappedWith] = previous;
        status = 'swapped';
      } else if (options.replace) {
        for (const conflict of conflicts) this.bindings[conflict.actionId] = null;
        status = 'replaced';
      } else {
        return { ok: false, status: 'conflict', actionId, combo: canonical, conflicts, warnings: this.getWarnings(canonical), message: this.describeConflicts(conflicts, canonical) };
      }
    }
    this.bindings[actionId] = canonical;
    this.save();
    const label = this.getAction(actionId).label;
    const message = status === 'swapped'
      ? `${label} now uses ${this.displayCombo(canonical)}; ${this.getAction(swappedWith).label} took ${previous ? this.displayCombo(previous) : 'no shortcut'}.`
      : `${label} is bound to ${this.displayCombo(canonical)}.`;
    this.emit({ type: 'binding', actionId });
    return { ok: true, status, actionId, combo: canonical, previous, swappedWith, conflicts: options.allowConflict ? conflicts : [], warnings: this.getWarnings(canonical), message };
  }

  unbind(actionId) {
    if (!this.getAction(actionId)) return false;
    this.bindings[actionId] = null;
    this.save();
    this.emit({ type: 'binding', actionId });
    return true;
  }

  resetAction(actionId) {
    if (!this.getAction(actionId)) return false;
    this.bindings[actionId] = this.defaults[actionId] || null;
    this.save();
    this.emit({ type: 'binding', actionId });
    return true;
  }

  resetDefaults() {
    this.bindings = { ...this.defaults };
    this.cancelRecording(true);
    this.save();
    this.emit({ type: 'reset' });
    return this.getBindings();
  }

  /* ---------- recording state machine: idle -> recording -> (pending) -> idle ---------- */

  startRecording(actionId) {
    if (!this.getAction(actionId)) return false;
    this.state = 'recording';
    this.recording = { actionId, steps: [] };
    this.pending = null;
    this.emit({ type: 'recording-start', actionId });
    return true;
  }

  cancelRecording(silent = false) {
    const wasActive = this.state !== 'idle';
    this.state = 'idle';
    this.recording = null;
    this.pending = null;
    if (wasActive && !silent) this.emit({ type: 'recording-cancel' });
    return wasActive;
  }

  currentCombo() {
    return this.recording ? this.recording.steps.join(' ') : '';
  }

  /**
   * Feeds a key press to the recorder. Escape cancels, Enter saves, Backspace removes the last step,
   * Tab is left alone so keyboard focus can still move. Returns what happened.
   */
  handleKeyEvent(event) {
    if (this.state !== 'recording') return { type: 'ignored' };
    const bare = !(event.ctrlKey || event.altKey || event.shiftKey || event.metaKey);
    if (event.key === 'Escape' && bare) {
      this.cancelRecording();
      return { type: 'cancelled', message: 'Recording cancelled.' };
    }
    if (event.key === 'Tab') return { type: 'ignored' };
    const chord = chordFromEvent(event);
    if (!chord) return { type: 'modifiers', held: MODIFIERS.filter((m) => ({ Ctrl: event.ctrlKey, Alt: event.altKey, Shift: event.shiftKey, Meta: event.metaKey })[m]) };
    const steps = this.recording.steps;
    if (bare && event.key === 'Backspace' && steps.length) {
      steps.pop();
      this.emit({ type: 'recording-step' });
      return { type: 'step-removed', steps: [...steps] };
    }
    if (bare && event.key === 'Enter') {
      if (!steps.length) return { type: 'hint', message: 'Press a key combination first, then Enter to save.' };
      return { type: 'commit', result: this.commit() };
    }
    if (steps.length >= this.maxSteps) steps.length = 0;
    steps.push(chord);
    this.emit({ type: 'recording-step' });
    if (steps.length >= this.maxSteps) return { type: 'commit', result: this.commit() };
    return { type: 'step', steps: [...steps], canAddStep: this.maxSteps > 1 };
  }

  /** Saves the recorded combo; a conflict or browser shortcut parks the state in "pending". */
  commit(options = {}) {
    if (!this.recording) return { ok: false, status: 'invalid', message: 'Nothing is being recorded.' };
    const { actionId } = this.recording;
    const combo = this.currentCombo();
    const result = this.assignBinding(actionId, combo, options);
    if (result.ok) {
      this.state = 'idle';
      this.recording = null;
      this.pending = null;
      this.emit({ type: 'recording-done', result });
    } else if (result.status === 'conflict' || result.status === 'reserved') {
      this.state = 'pending';
      this.pending = { kind: result.status, actionId, combo, conflicts: result.conflicts || [], options: { ...options }, message: result.message };
      this.emit({ type: 'pending', result });
    } else {
      this.recording.steps = [];
      this.emit({ type: 'recording-rejected', result });
    }
    return result;
  }

  /** choice: 'swap' | 'replace' | 'keep-both' | 'allow' | 'cancel' */
  resolvePending(choice) {
    if (this.state !== 'pending' || !this.pending) return { ok: false, status: 'invalid', message: 'Nothing to resolve.' };
    if (choice === 'cancel') {
      this.cancelRecording();
      return { ok: false, status: 'cancelled', message: 'Recording cancelled.' };
    }
    const options = { ...this.pending.options };
    if (choice === 'swap') options.swap = true;
    else if (choice === 'replace') options.replace = true;
    else if (choice === 'keep-both') options.allowConflict = true;
    else if (choice === 'allow') options.allowReserved = true;
    else return { ok: false, status: 'invalid', message: 'Unknown choice.' };
    this.state = 'recording';
    return this.commit(options);
  }

  /* ---------- shortcut matching for the live test bench ---------- */

  /** Returns a matcher that understands multi step bindings. feed(chord, now) -> { status, ... }. */
  createMatcher(timeout = 1200) {
    let buffer = [];
    let last = 0;
    const feed = (chord, now = Date.now()) => {
      if (!chord) return { status: 'none' };
      if (now - last > timeout) buffer = [];
      last = now;
      buffer.push(chord);
      const combo = buffer.join(' ');
      const exact = this.actions.filter((action) => this.bindings[action.id] === combo).map((action) => action.id);
      if (exact.length) { buffer = []; return { status: 'match', combo, actionIds: exact }; }
      if (this.actions.some((action) => (this.bindings[action.id] || '').startsWith(combo + ' '))) return { status: 'pending', combo };
      if (buffer.length > 1) { buffer = []; return feed(chord, now); }
      buffer = [];
      return { status: 'none', combo };
    };
    return { feed, reset: () => { buffer = []; } };
  }

  /* ---------- persistence (always guarded) ---------- */

  save() {
    if (!this.storage) return false;
    try {
      this.storage.setItem(this.storageKey, JSON.stringify({ version: 1, bindings: this.bindings }));
      return true;
    } catch (error) {
      return false;
    }
  }

  load() {
    if (!this.storage) return false;
    try {
      const raw = this.storage.getItem(this.storageKey);
      if (!raw) return false;
      const data = JSON.parse(raw);
      if (!data || typeof data !== 'object' || !data.bindings || typeof data.bindings !== 'object') return false;
      const next = { ...this.defaults };
      for (const action of this.actions) {
        if (!Object.prototype.hasOwnProperty.call(data.bindings, action.id)) continue;
        const value = data.bindings[action.id];
        if (value === null) next[action.id] = null;
        else if (typeof value === 'string' && this.normalize(value)) next[action.id] = this.normalize(value);
      }
      this.bindings = next;
      return true;
    } catch (error) {
      return false;
    }
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit(event) {
    for (const listener of this.listeners) {
      try { listener(event); } catch (error) { /* a broken listener must not break the engine */ }
    }
  }
}

/* ======================================================================================== */
/* Page wiring (browser only)                                                               */
/* ======================================================================================== */
function chipList(pairs) {
  return `<ul class="km-chips">${pairs.map(([label, value]) => `<li class="km-chip"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></li>`).join('')}</ul>`;
}

const DEMO = {
  cols: 8,
  rows: 5,
  state: () => ({ x: 3, y: 2, zoom: 1, layer: 'satellite', drone: false, pins: [], fits: 0, reports: 0 }),
  index: (s) => s.y * DEMO.cols + s.x,
  moisture: (c, r) => 30 + ((c * 37 + r * 53 + c * r * 11) % 55),
  ndvi: (c, r) => 0.25 + (((c * 29 + r * 61 + c * c * 7) % 60) / 100),
  colour: (layer, c, r) => {
    if (layer === 'ndvi') { const v = DEMO.ndvi(c, r); return 'hsl(' + Math.round(20 + v * 130) + ', 70%, ' + Math.round(26 + v * 22) + '%)'; }
    if (layer === 'moisture') { const m = DEMO.moisture(c, r); return 'hsl(205, 75%, ' + Math.round(14 + m * 0.45) + '%)'; }
    return 'hsl(' + (85 + ((c * 13 + r * 7) % 40)) + ', 38%, ' + (22 + ((c + r) % 3) * 4) + '%)';
  },
  pan: (s, dx, dy, name) => { s.x = Math.min(DEMO.cols - 1, Math.max(0, s.x + dx)); s.y = Math.min(DEMO.rows - 1, Math.max(0, s.y + dy)); return 'plot ' + String.fromCharCode(65 + s.x) + (s.y + 1) + ' selected'; },
  layer: (s, name) => { s.layer = s.layer === name ? 'satellite' : name; return 'layer: ' + s.layer; },
  handlers: {
    'pan-north': (s) => DEMO.pan(s, 0, -1),
    'pan-south': (s) => DEMO.pan(s, 0, 1),
    'pan-west': (s) => DEMO.pan(s, -1, 0),
    'pan-east': (s) => DEMO.pan(s, 1, 0),
    'zoom-in': (s) => { s.zoom = Math.min(3, s.zoom + 1); return 'zoom ' + s.zoom + 'x'; },
    'zoom-out': (s) => { s.zoom = Math.max(1, s.zoom - 1); return 'zoom ' + s.zoom + 'x'; },
    'fit-field': (s) => { s.zoom = 1; s.x = 3; s.y = 2; s.fits += 1; return 'whole field in view'; },
    'toggle-ndvi': (s) => DEMO.layer(s, 'ndvi'),
    'toggle-moisture': (s) => DEMO.layer(s, 'moisture'),
    'launch-drone': (s) => { s.drone = !s.drone; return s.drone ? 'drone airborne over the field' : 'drone recalled'; },
    'drop-pin': (s) => { const i = DEMO.index(s); const at = s.pins.indexOf(i); if (at >= 0) s.pins.splice(at, 1); else s.pins.push(i); return at >= 0 ? 'pin removed' : 'pin dropped on ' + String.fromCharCode(65 + s.x) + (s.y + 1); },
    'export-report': (s) => { s.reports += 1; return 'report exported (' + s.reports + 'x)'; }
  },
  render: (s) => {
    const cols = Math.max(3, Math.round(DEMO.cols / s.zoom));
    const rows = Math.max(2, Math.round(DEMO.rows / s.zoom));
    const x0 = Math.min(DEMO.cols - cols, Math.max(0, s.x - Math.floor(cols / 2)));
    const y0 = Math.min(DEMO.rows - rows, Math.max(0, s.y - Math.floor(rows / 2)));
    let cells = '';
    for (let r = y0; r < y0 + rows; r += 1) {
      for (let c = x0; c < x0 + cols; c += 1) {
        const selected = c === s.x && r === s.y;
        const pin = s.pins.includes(r * DEMO.cols + c);
        cells += '<div class="km-plot' + (selected ? ' is-selected' : '') + (pin ? ' has-pin' : '') + (s.drone && selected ? ' has-drone' : '') + '" style="background:' + DEMO.colour(s.layer, c, r) + '" aria-hidden="true"></div>';
      }
    }
    return '<div class="km-plots" style="grid-template-columns:repeat(' + cols + ', minmax(0, 1fr))" role="img" aria-label="Field map, plot ' + String.fromCharCode(65 + s.x) + (s.y + 1) + ' selected, layer ' + s.layer + '">' + cells + '</div>'
      + '<p class="km-plot-legend">' + escapeHtml('Plot ' + String.fromCharCode(65 + s.x) + (s.y + 1) + ' | ' + s.layer + ' | moisture ' + DEMO.moisture(s.x, s.y) + '% | NDVI ' + DEMO.ndvi(s.x, s.y).toFixed(2)) + '</p>'
      + chipList([['Zoom', s.zoom + 'x'], ['Drone', s.drone ? 'airborne' : 'docked'], ['Pins', String(s.pins.length)], ['Reports', String(s.reports)]]);
  }
};

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function initPage() {
  const mapper = new AgritechPrecisionFarmingKeyMapper();
  const byId = (id) => document.getElementById(id);
  const rows = byId('km-rows');
  const banner = byId('km-banner');
  const bannerTitle = byId('km-banner-title');
  const bannerList = byId('km-banner-list');
  const live = byId('km-live');
  const alertBox = byId('km-alert');
  const dialog = byId('km-dialog');
  const capture = byId('km-capture');
  const dialogAction = byId('km-dialog-action');
  const dialogHint = byId('km-dialog-hint');
  const dialogNotes = byId('km-dialog-notes');
  const resolveBox = byId('km-resolve');
  const saveButton = byId('km-save');
  const dialogActions = byId('km-dialog-actions');
  const platformSelect = byId('km-platform');
  const demoBox = byId('km-demo-body');
  const logBox = byId('km-log');
  const matcher = mapper.createMatcher();
  const log = [];
  let demoState = DEMO.state();
  let lastFocus = null;
  let heldMods = [];

  function announce(message, urgent) {
    const box = urgent ? alertBox : live;
    box.textContent = '';
    window.setTimeout(() => { box.textContent = message; }, 40);
  }

  function pills(combo) {
    if (!combo) return '<span class="km-none">Not assigned</span>';
    const steps = mapper.displayTokens(combo).map((tokens) => `<span class="km-step">${tokens.map((token) => `<kbd>${escapeHtml(token)}</kbd>`).join('')}</span>`);
    return `<span class="km-combo" role="img" aria-label="${escapeHtml(mapper.displayCombo(combo))}">${steps.join('<span class="km-then" aria-hidden="true">then</span>')}</span>`;
  }

  function renderRows() {
    const conflicted = mapper.conflictedActionIds();
    rows.innerHTML = mapper.actions.map((action) => {
      const binding = mapper.getBinding(action.id);
      const reserved = binding ? mapper.checkReserved(binding) : null;
      const custom = mapper.isCustom(action.id);
      const badges = [];
      if (conflicted.has(action.id)) badges.push('<span class="km-badge km-badge--conflict">Conflict</span>');
      if (reserved && reserved.level === 'browser') badges.push(`<span class="km-badge km-badge--reserved" title="${escapeHtml(reserved.reason)}">Browser key</span>`);
      badges.push(`<span class="km-badge ${custom ? 'km-badge--custom' : 'km-badge--default'}">${binding ? (custom ? 'Custom' : 'Default') : (custom ? 'Cleared' : 'Unassigned')}</span>`);
      const label = escapeHtml(action.label);
      return `<tr data-action="${action.id}" class="${conflicted.has(action.id) ? 'is-conflict' : ''}">
        <th scope="row" data-label="Action"><span class="km-action-name">${label}</span><span class="km-action-desc">${escapeHtml(action.description)}</span><span class="km-group">${escapeHtml(action.group)}</span></th>
        <td data-label="Shortcut">${pills(binding)}</td>
        <td data-label="Status" class="km-status">${badges.join('')}</td>
        <td data-label="Controls" class="km-controls">
          <button type="button" class="km-btn km-btn--primary" data-do="record" aria-label="Record shortcut for ${label}">Record</button>
          <button type="button" class="km-btn" data-do="clear" aria-label="Clear shortcut for ${label}"${binding ? '' : ' disabled'}>Clear</button>
          <button type="button" class="km-btn" data-do="reset" aria-label="Reset ${label} to default"${custom ? '' : ' disabled'}>Reset</button>
        </td></tr>`;
    }).join('');
  }

  function renderBanner() {
    const pairs = mapper.audit();
    banner.hidden = pairs.length === 0;
    if (!pairs.length) return;
    bannerTitle.textContent = `${pairs.length} shortcut conflict${pairs.length === 1 ? '' : 's'} detected`;
    bannerList.innerHTML = pairs.map((pair) => (pair.type === 'exact'
      ? `<li>${pills(pair.a.binding)} is shared by <strong>${escapeHtml(pair.a.label)}</strong> and <strong>${escapeHtml(pair.b.label)}</strong>.</li>`
      : `<li><strong>${escapeHtml(pair.a.label)}</strong> (${escapeHtml(mapper.displayCombo(pair.a.binding))}) and <strong>${escapeHtml(pair.b.label)}</strong> (${escapeHtml(mapper.displayCombo(pair.b.binding))}) overlap: the shorter one fires first.</li>`)).join('');
  }

  function renderDemo() {
    demoBox.innerHTML = DEMO.render(demoState);
    logBox.innerHTML = log.length ? log.map((line) => `<li>${line}</li>`).join('') : '<li class="km-muted">Press a bound shortcut anywhere on this page (not while recording).</li>';
  }

  function renderAll() {
    renderRows();
    renderBanner();
    renderDemo();
    byId('km-count').textContent = `${mapper.actions.filter((a) => mapper.isCustom(a.id)).length} of ${mapper.actions.length} customised`;
  }

  function renderDialog() {
    const action = mapper.getAction((mapper.recording || mapper.pending || {}).actionId);
    if (action) dialogAction.textContent = action.label;
    const combo = mapper.pending ? mapper.pending.combo : mapper.currentCombo();
    const notes = [];
    resolveBox.hidden = true;
    resolveBox.innerHTML = '';
    dialogActions.hidden = mapper.state === 'pending';
    capture.classList.toggle('is-recording', mapper.state === 'recording');
    if (mapper.state === 'pending') {
      const pending = mapper.pending;
      capture.innerHTML = pills(combo);
      notes.push(`<p class="km-note km-note--conflict">${escapeHtml(pending.message)}</p>`);
      const buttons = [];
      if (pending.kind === 'reserved') {
        buttons.push(['allow', 'Use it anyway', true]);
      } else {
        if (pending.conflicts.length === 1 && pending.conflicts[0].type === 'exact') buttons.push(['swap', `Swap with ${pending.conflicts[0].label}`, true]);
        buttons.push(['replace', 'Replace (unbind others)', buttons.length === 0], ['keep-both', 'Keep both']);
      }
      buttons.push(['cancel', 'Cancel']);
      resolveBox.innerHTML = buttons.map(([choice, text, primary]) => `<button type="button" class="km-btn${primary ? ' km-btn--primary' : ''}" data-resolve="${choice}">${escapeHtml(text)}</button>`).join('');
      resolveBox.hidden = false;
      dialogHint.textContent = 'Choose how to resolve this. Esc cancels.';
      saveButton.hidden = true;
    } else {
      saveButton.hidden = false;
      const steps = mapper.recording ? mapper.recording.steps : [];
      if (steps.length) {
        capture.innerHTML = pills(combo);
        for (const conflict of mapper.detectConflicts(combo, mapper.recording.actionId)) {
          notes.push(`<p class="km-note km-note--conflict">${escapeHtml(mapper.describeConflicts([conflict], combo))}</p>`);
        }
        for (const warning of mapper.getWarnings(combo)) notes.push(`<p class="km-note km-note--warn">${escapeHtml(warning.message)}</p>`);
        const reserved = mapper.checkReserved(combo);
        if (reserved && reserved.level === 'blocked') notes.push(`<p class="km-note km-note--conflict">${escapeHtml(`${reserved.chord} ${reserved.reason}; it cannot be used.`)}</p>`);
      } else {
        capture.innerHTML = heldMods.length
          ? `<span class="km-combo"><span class="km-step">${heldMods.map((m) => `<kbd>${escapeHtml(mapper.displayTokens(m)[0][0])}</kbd>`).join('')}<span class="km-then">+ ...</span></span></span>`
          : '<span class="km-waiting">Waiting for keys...</span>';
      }
      dialogHint.textContent = steps.length
        ? (mapper.maxSteps > 1 ? 'Enter saves. Press another chord to add a second step, Backspace removes the last one, Esc cancels.' : 'Enter saves, Backspace clears, Esc cancels.')
        : 'Press the new key combination now. Esc cancels, Tab moves focus to the buttons.';
      saveButton.disabled = steps.length === 0;
    }
    dialogNotes.innerHTML = notes.join('');
  }

  function openDialog() {
    heldMods = [];
    renderDialog();
    if (!dialog.open) dialog.showModal();
    const first = resolveBox.hidden ? capture : resolveBox.querySelector('button');
    first.focus();
  }

  function closeDialog() {
    if (dialog.open) dialog.close();
  }

  function restoreFocus(actionId, control) {
    const row = rows.querySelector(`[data-action="${actionId}"]`);
    if (!row) return;
    const target = row.querySelector(`[data-do="${control}"]:not([disabled])`) || row.querySelector('[data-do="record"]');
    if (target) target.focus();
  }

  mapper.subscribe((event) => {
    if (event.type === 'recording-start') openDialog();
    else if (event.type === 'recording-step') renderDialog();
    else if (event.type === 'pending') {
      renderDialog();
      openDialog();
      announce(`Conflict. ${event.result.message}`, true);
    } else if (event.type === 'recording-rejected') {
      renderDialog();
      announce(event.result.message, true);
    } else if (event.type === 'recording-done') {
      const { result } = event;
      closeDialog();
      renderAll();
      restoreFocus(result.actionId, 'record');
      announce(result.message);
      if (result.conflicts && result.conflicts.length) announce(`Warning: conflict kept. ${mapper.describeConflicts(result.conflicts, result.combo)}`, true);
    } else if (event.type === 'recording-cancel') {
      closeDialog();
      announce('Recording cancelled. Shortcut unchanged.');
    } else if (event.type === 'binding' || event.type === 'reset' || event.type === 'platform') renderAll();
  });

  rows.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-do]');
    if (!button) return;
    const actionId = button.closest('tr').dataset.action;
    const action = mapper.getAction(actionId);
    lastFocus = { actionId, control: button.dataset.do };
    if (button.dataset.do === 'record') mapper.startRecording(actionId);
    else if (button.dataset.do === 'clear') {
      mapper.unbind(actionId);
      announce(`${action.label} shortcut cleared.`);
      restoreFocus(actionId, 'record');
    } else if (button.dataset.do === 'reset') {
      mapper.resetAction(actionId);
      announce(`${action.label} reset to ${mapper.getBinding(actionId) ? mapper.displayCombo(mapper.getBinding(actionId)) : 'no shortcut'}.`);
      restoreFocus(actionId, 'record');
    }
  });

  resolveBox.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-resolve]');
    if (button) mapper.resolvePending(button.dataset.resolve);
  });
  saveButton.addEventListener('click', () => { if (mapper.state === 'recording') mapper.commit(); });
  byId('km-cancel').addEventListener('click', () => mapper.cancelRecording());
  byId('km-reset-all').addEventListener('click', () => {
    mapper.resetDefaults();
    announce('All shortcuts were reset to their defaults.');
  });
  platformSelect.value = mapper.platform;
  platformSelect.addEventListener('change', () => {
    mapper.setPlatform(platformSelect.value);
    announce(`Showing shortcuts for ${platformSelect.selectedOptions[0].textContent}.`);
  });
  dialog.addEventListener('close', () => {
    if (mapper.state !== 'idle') mapper.cancelRecording();
    if (lastFocus) restoreFocus(lastFocus.actionId, lastFocus.control === 'clear' ? 'record' : lastFocus.control);
  });

  function runMatch(result) {
    const labels = result.actionIds.map((id) => mapper.getAction(id).label);
    const outputs = result.actionIds.map((id) => (DEMO.handlers[id] ? DEMO.handlers[id](demoState) : 'done'));
    const combo = mapper.displayCombo(result.combo);
    const prefix = result.actionIds.length > 1 ? 'Conflict, all fired: ' : '';
    log.unshift(`<kbd>${escapeHtml(combo)}</kbd> ${prefix}${escapeHtml(labels.join(' + '))}: ${escapeHtml(outputs.join('; '))}`);
    log.length = Math.min(log.length, 6);
    renderDemo();
    announce(`${labels.join(' and ')}: ${outputs.join('; ')}`);
    for (const id of result.actionIds) {
      const row = rows.querySelector(`[data-action="${id}"]`);
      if (row) { row.classList.add('is-fired'); window.setTimeout(() => row.classList.remove('is-fired'), 700); }
    }
  }

  document.addEventListener('keydown', (event) => {
    if (dialog.open) {
      if (mapper.state !== 'recording') return;
      const outcome = mapper.handleKeyEvent(event);
      if (outcome.type === 'ignored') return;
      event.preventDefault();
      event.stopPropagation();
      if (outcome.type === 'modifiers') {
        heldMods = outcome.held;
        renderDialog();
      } else if (outcome.type === 'step') {
        announce(`Recorded ${mapper.displayCombo(mapper.currentCombo())}.`);
      } else if (outcome.type === 'hint') {
        announce(outcome.message);
      }
      return;
    }
    if (event.defaultPrevented || event.repeat) return;
    const target = event.target;
    if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
    const result = matcher.feed(mapper.formatCombo(event));
    if (result.status === 'match') {
      event.preventDefault();
      runMatch(result);
    } else if (result.status === 'pending') {
      announce(`${mapper.displayCombo(result.combo)} pressed, waiting for the next key.`);
    }
  }, true);

  document.addEventListener('keyup', (event) => {
    if (dialog.open && mapper.state === 'recording' && !mapper.currentCombo() && heldMods.length) {
      heldMods = heldMods.filter((m) => ({ Ctrl: event.ctrlKey, Alt: event.altKey, Shift: event.shiftKey, Meta: event.metaKey })[m]);
      renderDialog();
    }
  });

  renderAll();
  document.documentElement.dataset.kmReady = 'true';
}

if (typeof document !== 'undefined' && document.getElementById('km-rows')) {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initPage);
  else initPage();
}


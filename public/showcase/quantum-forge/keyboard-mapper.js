/**
 * Quantum Forge - keybinding recorder and conflict detector for the circuit editor.
 *
 * Shortcuts are stored as canonical strings: modifiers in the fixed order
 * Ctrl, Alt, Shift, Meta followed by one key ("Ctrl+Shift+Z"). A two-step
 * shortcut is two chords separated by a space ("Ctrl+K Ctrl+E").
 *
 * The engine (formatCombo, QuantumForgeKeyMapper, KeyRecorder, matcher) has no
 * DOM access and runs under `node --test`. The view at the bottom only runs in
 * a browser.
 */

export const MODIFIER_ORDER = ['Ctrl', 'Alt', 'Shift', 'Meta'];
const MODIFIER_ALIASES = {
  ctrl: 'Ctrl', control: 'Ctrl', alt: 'Alt', option: 'Alt', opt: 'Alt',
  shift: 'Shift', meta: 'Meta', cmd: 'Meta', command: 'Meta', win: 'Meta', super: 'Meta', os: 'Meta'
};
const MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'AltGraph', 'Meta', 'OS', 'Super', 'Hyper', 'CapsLock', 'NumLock', 'ScrollLock', 'Fn', 'FnLock']);
const IGNORED_KEYS = new Set(['Dead', 'Unidentified', 'Process', 'Compose']);
const KEY_ALIASES = {
  ' ': 'Space', spacebar: 'Space', space: 'Space', '+': 'Plus', plus: 'Plus',
  arrowup: 'Up', up: 'Up', arrowdown: 'Down', down: 'Down', arrowleft: 'Left', left: 'Left', arrowright: 'Right', right: 'Right',
  escape: 'Esc', esc: 'Esc', return: 'Enter', enter: 'Enter', del: 'Delete', delete: 'Delete',
  backspace: 'Backspace', tab: 'Tab', home: 'Home', end: 'End', pageup: 'PageUp', pagedown: 'PageDown', insert: 'Insert'
};

export const SEQUENCE_STEP_LIMIT = 2;

/* ---------- chord parsing and formatting ---------- */

function normalizeKeyName(raw) {
  if (typeof raw !== 'string' || raw === '') return null;
  const alias = KEY_ALIASES[raw.toLowerCase()];
  if (alias) return alias;
  if (/^f([1-9]|1\d|2[0-4])$/i.test(raw)) return raw.toUpperCase();
  if (raw.length === 1) return raw.toUpperCase();
  if (/^[A-Za-z][A-Za-z0-9]*$/.test(raw)) return raw[0].toUpperCase() + raw.slice(1);
  return null;
}

/** Key name from a KeyboardEvent-like object, or null for modifier-only presses. */
export function keyNameFromEvent(ev) {
  if (!ev || typeof ev !== 'object') return null;
  const key = ev.key;
  if (MODIFIER_KEYS.has(key) || IGNORED_KEYS.has(key)) return null;
  const code = typeof ev.code === 'string' ? ev.code : '';
  // Letters and digits come from `code` so Shift+1 stays "1" and Alt+H stays "H" on every layout.
  const letter = /^Key([A-Z])$/.exec(code);
  if (letter) return letter[1];
  const digit = /^Digit(\d)$/.exec(code);
  if (digit) return digit[1];
  return normalizeKeyName(key);
}

/** Canonical single chord for a KeyboardEvent-like object ('' when no real key). */
export function formatCombo(ev) {
  const key = keyNameFromEvent(ev);
  if (!key) return '';
  const mods = [];
  if (ev.ctrlKey) mods.push('Ctrl');
  if (ev.altKey) mods.push('Alt');
  if (ev.shiftKey) mods.push('Shift');
  if (ev.metaKey) mods.push('Meta');
  return [...mods, key].join('+');
}

function parseChord(text) {
  if (typeof text !== 'string' || !text.trim()) return null;
  const tokens = text.trim().split('+');
  if (tokens.some((t) => t === '')) return null;
  const keyToken = tokens.pop();
  const mods = new Set();
  for (const t of tokens) {
    const mod = MODIFIER_ALIASES[t.toLowerCase()];
    if (!mod || mods.has(mod)) return null;
    mods.add(mod);
  }
  if (MODIFIER_ALIASES[keyToken.toLowerCase()]) return null; // modifier-only chord
  const key = normalizeKeyName(keyToken);
  if (!key) return null;
  return { mods: MODIFIER_ORDER.filter((m) => mods.has(m)), key };
}

/** Parse "Ctrl+K Ctrl+E" into steps, or null when anything is invalid. */
export function parseCombo(text) {
  if (typeof text !== 'string') return null;
  const chunks = text.trim().split(/\s+/);
  if (!chunks[0] || chunks.length > SEQUENCE_STEP_LIMIT) return null;
  const steps = chunks.map(parseChord);
  return steps.every(Boolean) ? steps : null;
}

/** Canonical string for any accepted spelling ("control+shift+z" -> "Ctrl+Shift+Z"), or null. */
export function normalizeCombo(text) {
  const steps = parseCombo(text);
  return steps ? steps.map((s) => [...s.mods, s.key].join('+')).join(' ') : null;
}

export function comboSteps(combo) {
  const n = normalizeCombo(combo);
  return n ? n.split(' ') : [];
}

const MAC_SYMBOLS = { Ctrl: '⌃', Alt: '⌥', Shift: '⇧', Meta: '⌘' };
const MAC_KEYS = { Enter: '↩', Up: '↑', Down: '↓', Left: '←', Right: '→', Backspace: '⌫', Delete: '⌦', Esc: '⎋', Tab: '⇥' };
const WIN_NAMES = { Meta: 'Win' };
const KEY_LABELS = { Plus: '+', Comma: ',' };

/** Keycap labels per step: [["Ctrl","K"],["Ctrl","E"]] for windows, symbols for mac. */
export function displayTokens(combo, platform = 'win') {
  const steps = parseCombo(combo);
  if (!steps) return [];
  const mac = platform === 'mac';
  return steps.map((s) => {
    const mods = s.mods.map((m) => (mac ? MAC_SYMBOLS[m] : WIN_NAMES[m] || m));
    const key = mac ? MAC_KEYS[s.key] || KEY_LABELS[s.key] || s.key : KEY_LABELS[s.key] || s.key;
    return [...mods, key];
  });
}

export function displayCombo(combo, platform = 'win') {
  const tokens = displayTokens(combo, platform);
  if (!tokens.length) return '';
  const mac = platform === 'mac';
  return tokens.map((t) => (mac ? t.join('') : t.join(' + '))).join(' then ');
}

/* ---------- reserved shortcuts ---------- */

// A page cannot capture these in a real browser, so binding them is refused.
export const REFUSED_COMBOS = ['Ctrl+T', 'Ctrl+W', 'Ctrl+N', 'Ctrl+Shift+N', 'Ctrl+Shift+T', 'Alt+F4', 'Meta+T', 'Meta+W', 'Meta+Q', 'Ctrl+Tab'];
// These work in some browsers but clash with browser features, so the user is warned.
export const WARNED_COMBOS = ['Ctrl+R', 'Ctrl+F', 'Ctrl+P', 'Ctrl+S', 'Ctrl+L', 'Ctrl+D', 'Ctrl+H', 'Ctrl+J', 'Ctrl+U', 'Ctrl+O', 'Ctrl+Shift+I', 'Ctrl+Shift+J', 'Ctrl+Shift+Delete', 'F1', 'F3', 'F5', 'F6', 'F7', 'F11', 'F12', 'Meta+R', 'Meta+F', 'Meta+L', 'Meta+Shift+R'];

const refusedSet = new Set(REFUSED_COMBOS);
const warnedSet = new Set(WARNED_COMBOS);

/** 'refused', 'warn' or null for a combo (any step of a sequence counts). */
export function classifyReserved(combo) {
  const steps = comboSteps(combo);
  if (steps.some((s) => refusedSet.has(s))) return 'refused';
  if (steps.some((s) => warnedSet.has(s))) return 'warn';
  return null;
}

/* ---------- default actions ---------- */

export const DEFAULT_ACTIONS = [
  { id: 'run-simulation', label: 'Run simulation', binding: 'Ctrl+Enter' },
  { id: 'measure-all', label: 'Measure all qubits', binding: 'Ctrl+M' },
  { id: 'add-hadamard', label: 'Add Hadamard gate', binding: 'Alt+H' },
  { id: 'add-pauli-x', label: 'Add Pauli-X gate', binding: 'Alt+X' },
  { id: 'add-cnot', label: 'Add CNOT gate', binding: 'Alt+C' },
  { id: 'undo-gate', label: 'Undo last gate', binding: 'Ctrl+Z' },
  { id: 'redo-gate', label: 'Redo gate', binding: 'Ctrl+Shift+Z' },
  { id: 'toggle-bloch', label: 'Toggle Bloch sphere', binding: 'Ctrl+B' },
  { id: 'export-qasm', label: 'Export as QASM', binding: 'Ctrl+K Ctrl+E' },
  { id: 'clear-circuit', label: 'Clear circuit', binding: 'Ctrl+K Ctrl+X' }
];

export const STORAGE_KEY = 'quantum-forge-keymap-v1';

/* ---------- mapper engine ---------- */

export class QuantumForgeKeyMapper {
  /**
   * @param {object} [options]
   * @param {Array} [options.actions] list of { id, label, binding }
   * @param {object} [options.storage] getItem / setItem / removeItem (all calls are guarded)
   * @param {string} [options.platform] 'win' or 'mac' for display only
   */
  constructor(options = {}) {
    this.defaults = (options.actions || DEFAULT_ACTIONS).map((a) => ({
      id: String(a.id),
      label: String(a.label || a.id),
      binding: a.binding ? normalizeCombo(a.binding) : null
    }));
    this.storage = options.storage || null;
    this.storageKey = options.storageKey || STORAGE_KEY;
    this.platform = options.platform === 'mac' ? 'mac' : 'win';
    this.bindings = new Map();
    this.labels = new Map(this.defaults.map((a) => [a.id, a.label]));
    this.resetBindings();
  }

  resetBindings() {
    this.bindings.clear();
    for (const a of this.defaults) this.bindings.set(a.id, a.binding);
  }

  hasAction(actionId) {
    return this.labels.has(actionId);
  }

  getBinding(actionId) {
    return this.bindings.get(actionId) || null;
  }

  list() {
    return this.defaults.map((a) => ({
      id: a.id,
      label: a.label,
      binding: this.getBinding(a.id),
      isDefault: this.getBinding(a.id) === a.binding
    }));
  }

  formatCombo(ev) {
    return formatCombo(ev);
  }

  display(combo) {
    return displayCombo(combo, this.platform);
  }

  /**
   * Existing bindings that collide with `combo`.
   * kind 'exact': identical shortcut.
   * kind 'shadows': an existing single chord equals the first step of a new sequence,
   *   so the sequence could never be reached.
   * kind 'shadowed-by': the new single chord equals the first step of an existing sequence,
   *   which would stop that sequence from working.
   */
  detectConflicts(combo, { ignore = null } = {}) {
    const norm = normalizeCombo(combo);
    if (!norm) return [];
    const steps = norm.split(' ');
    const out = [];
    for (const [actionId, binding] of this.bindings) {
      if (!binding || actionId === ignore) continue;
      const other = binding.split(' ');
      let kind = null;
      if (binding === norm) kind = 'exact';
      else if (steps.length === 2 && other.length === 1 && other[0] === steps[0]) kind = 'shadows';
      else if (steps.length === 1 && other.length === 2 && other[0] === steps[0]) kind = 'shadowed-by';
      if (kind) out.push({ actionId, label: this.labels.get(actionId), binding, kind });
    }
    return out;
  }

  /** Every pair of actions that currently collide (after "keep both"). */
  conflictReport() {
    const seen = new Set();
    const report = [];
    for (const [actionId, binding] of this.bindings) {
      if (!binding) continue;
      for (const c of this.detectConflicts(binding, { ignore: actionId })) {
        const pair = [actionId, c.actionId].sort().join('|');
        if (seen.has(pair)) continue;
        seen.add(pair);
        report.push({ a: actionId, b: c.actionId, kind: c.kind, labels: [this.labels.get(actionId), c.label] });
      }
    }
    return report;
  }

  /**
   * Bind `combo` to `actionId`.
   * Without `resolution` a conflict is reported and nothing changes.
   * resolution 'replace' unbinds the colliding actions, 'swap' gives the colliding
   * action this action's old shortcut (exact conflicts only), 'keep-both' binds anyway.
   */
  assignBinding(actionId, combo, { resolution = null } = {}) {
    if (!this.hasAction(actionId)) return { ok: false, reason: 'unknown-action', conflicts: [], warnings: [] };
    const norm = normalizeCombo(combo);
    if (!norm) return { ok: false, reason: 'invalid', conflicts: [], warnings: [] };
    const reserved = classifyReserved(norm);
    if (reserved === 'refused') return { ok: false, reason: 'reserved', combo: norm, conflicts: [], warnings: [] };
    const warnings = reserved === 'warn' ? ['browser-shortcut'] : [];

    const conflicts = this.detectConflicts(norm, { ignore: actionId });
    const previous = this.getBinding(actionId);
    if (previous === norm) return { ok: true, combo: norm, unchanged: true, conflicts: [], warnings };

    if (conflicts.length && !resolution) {
      return { ok: false, reason: 'conflict', combo: norm, conflicts, warnings };
    }

    if (conflicts.length && resolution === 'swap') {
      const exact = conflicts.filter((c) => c.kind === 'exact');
      if (exact.length !== 1 || conflicts.length !== 1) {
        return { ok: false, reason: 'cannot-swap', combo: norm, conflicts, warnings };
      }
      this.bindings.set(exact[0].actionId, previous);
    } else if (conflicts.length && resolution === 'replace') {
      for (const c of conflicts) this.bindings.set(c.actionId, null);
    } else if (conflicts.length && resolution !== 'keep-both') {
      return { ok: false, reason: 'bad-resolution', combo: norm, conflicts, warnings };
    }

    this.bindings.set(actionId, norm);
    this.save();
    return { ok: true, combo: norm, resolution, conflicts, warnings };
  }

  clearBinding(actionId) {
    if (!this.hasAction(actionId)) return false;
    this.bindings.set(actionId, null);
    this.save();
    return true;
  }

  resetDefaults() {
    this.resetBindings();
    if (this.storage) {
      try { this.storage.removeItem(this.storageKey); } catch (e) { /* storage unavailable */ }
    }
    return this.list();
  }

  /** Persist custom bindings. Failure (private mode, quota) is swallowed. */
  save() {
    if (!this.storage) return false;
    const custom = {};
    for (const a of this.defaults) {
      if (this.getBinding(a.id) !== a.binding) custom[a.id] = this.getBinding(a.id);
    }
    try {
      if (Object.keys(custom).length) this.storage.setItem(this.storageKey, JSON.stringify(custom));
      else this.storage.removeItem(this.storageKey);
      return true;
    } catch (e) {
      return false;
    }
  }

  /** Restore saved bindings. Unknown actions and invalid combos are ignored. */
  load() {
    if (!this.storage) return false;
    let data;
    try {
      data = JSON.parse(this.storage.getItem(this.storageKey) || 'null');
    } catch (e) {
      return false;
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
    let applied = 0;
    for (const [id, value] of Object.entries(data)) {
      if (!this.hasAction(id)) continue;
      if (value === null) { this.bindings.set(id, null); applied += 1; continue; }
      const norm = normalizeCombo(value);
      if (norm && classifyReserved(norm) !== 'refused') { this.bindings.set(id, norm); applied += 1; }
    }
    return applied > 0;
  }

  /** Find the action for a chord, or report a pending first step of a sequence. */
  resolve(steps) {
    const key = steps.join(' ');
    for (const [actionId, binding] of this.bindings) {
      if (binding === key) return { status: 'match', actionId };
    }
    if (steps.length === 1) {
      for (const binding of this.bindings.values()) {
        if (binding && binding.startsWith(`${steps[0]} `)) return { status: 'pending' };
      }
    }
    return { status: 'none' };
  }
}

/** Tracks a partially typed two-step shortcut while testing bindings. */
export function createSequenceMatcher(mapper) {
  let pending = [];
  return {
    feed(chord) {
      if (!chord) return { status: 'none' };
      const tryKey = [...pending, chord];
      let result = mapper.resolve(tryKey);
      if (result.status === 'none' && pending.length) {
        // A wrong second step starts over, treating this chord as a fresh first step.
        pending = [];
        result = mapper.resolve([chord]);
        if (result.status === 'pending') pending = [chord];
        return result;
      }
      pending = result.status === 'pending' ? tryKey : [];
      return result;
    },
    get pending() {
      return pending.slice();
    },
    reset() {
      pending = [];
    }
  };
}

/* ---------- recording state machine ---------- */

export class KeyRecorder {
  constructor() {
    this.reset();
  }

  reset() {
    this.state = 'idle';
    this.actionId = null;
    this.target = 1;
    this.chords = [];
    this.heldModifiers = [];
  }

  /** idle -> recording. `steps` is 1 for a chord or 2 for a two-step sequence. */
  start(actionId, steps = 1) {
    this.reset();
    this.state = 'recording';
    this.actionId = actionId;
    this.target = steps === 2 ? 2 : 1;
    return this.snapshot();
  }

  cancel() {
    if (this.state === 'recording') this.state = 'cancelled';
    return this.snapshot();
  }

  /**
   * Feed a keydown. Esc on its own cancels. Modifier-only presses and key repeats
   * only update the live modifier preview. Once enough chords are captured the state is 'captured'.
   */
  feed(ev) {
    if (this.state !== 'recording' || !ev) return this.snapshot();
    if (ev.repeat) return this.snapshot();
    const mods = [];
    if (ev.ctrlKey) mods.push('Ctrl');
    if (ev.altKey) mods.push('Alt');
    if (ev.shiftKey) mods.push('Shift');
    if (ev.metaKey) mods.push('Meta');
    this.heldModifiers = mods;
    const chord = formatCombo(ev);
    if (!chord) return this.snapshot();
    if (chord === 'Esc') {
      this.state = 'cancelled';
      return this.snapshot();
    }
    this.chords.push(chord);
    this.heldModifiers = [];
    if (this.chords.length >= this.target) this.state = 'captured';
    return this.snapshot();
  }

  get combo() {
    return this.chords.length ? this.chords.join(' ') : '';
  }

  snapshot() {
    return {
      state: this.state,
      actionId: this.actionId,
      target: this.target,
      chords: this.chords.slice(),
      combo: this.combo,
      heldModifiers: this.heldModifiers.slice(),
      done: this.state === 'captured'
    };
  }
}

export function detectPlatform(nav = typeof navigator !== 'undefined' ? navigator : null) {
  const text = nav ? `${nav.userAgentData?.platform || ''} ${nav.platform || ''}` : '';
  return /mac|iphone|ipad/i.test(text) ? 'mac' : 'win';
}

/* ---------- browser view ---------- */

function mountView(root) {
  const $ = (name) => root.querySelector(`[data-ref="${name}"]`);
  const el = {
    rows: $('rows'), reset: $('reset'), platform: $('platform'), banner: $('banner'), live: $('live'),
    dialog: $('dialog'), dialogTitle: $('dialog-title'), capture: $('capture'), hint: $('hint'), twoStep: $('two-step'),
    error: $('dialog-error'), choices: $('choices'), cancel: $('dialog-cancel'), tester: $('tester'), testerOut: $('tester-out')
  };

  const safeStorage = (() => {
    try {
      const t = '__qf_probe__';
      window.localStorage.setItem(t, '1');
      window.localStorage.removeItem(t);
      return window.localStorage;
    } catch (e) {
      return null;
    }
  })();

  const mapper = new QuantumForgeKeyMapper({ storage: safeStorage, platform: detectPlatform() });
  mapper.load();
  const recorder = new KeyRecorder();
  const matcher = createSequenceMatcher(mapper);
  let pendingAssign = null;
  let openerAction = null;

  el.platform.value = mapper.platform;

  function announce(text) {
    el.live.textContent = text;
  }

  function pills(combo, className = 'keycap') {
    const wrap = document.createElement('span');
    wrap.className = 'combo';
    const groups = displayTokens(combo, mapper.platform);
    groups.forEach((tokens, gi) => {
      if (gi) {
        const sep = document.createElement('span');
        sep.className = 'then';
        sep.textContent = 'then';
        wrap.appendChild(sep);
      }
      for (const t of tokens) {
        const k = document.createElement('kbd');
        k.className = className;
        k.textContent = t;
        wrap.appendChild(k);
      }
    });
    wrap.setAttribute('aria-label', mapper.display(combo));
    return wrap;
  }

  function render() {
    const conflictIds = new Set();
    for (const c of mapper.conflictReport()) { conflictIds.add(c.a); conflictIds.add(c.b); }
    el.rows.textContent = '';
    for (const a of mapper.list()) {
      const tr = document.createElement('tr');
      tr.dataset.action = a.id;
      if (conflictIds.has(a.id)) tr.classList.add('has-conflict');

      const name = document.createElement('th');
      name.scope = 'row';
      name.textContent = a.label;
      tr.appendChild(name);

      const bind = document.createElement('td');
      if (a.binding) bind.appendChild(pills(a.binding));
      else {
        const none = document.createElement('span');
        none.className = 'unbound';
        none.textContent = 'Unassigned';
        bind.appendChild(none);
      }
      if (conflictIds.has(a.id)) {
        const badge = document.createElement('span');
        badge.className = 'badge-conflict';
        badge.textContent = 'Conflict';
        bind.appendChild(badge);
      }
      tr.appendChild(bind);

      const act = document.createElement('td');
      act.className = 'row-actions';
      const rec = document.createElement('button');
      rec.type = 'button';
      rec.className = 'btn';
      rec.dataset.act = 'record';
      rec.textContent = 'Record';
      rec.setAttribute('aria-label', `Record new shortcut for ${a.label}`);
      const clr = document.createElement('button');
      clr.type = 'button';
      clr.className = 'btn btn-quiet';
      clr.dataset.act = 'clear';
      clr.textContent = 'Clear';
      clr.setAttribute('aria-label', `Clear shortcut for ${a.label}`);
      clr.disabled = !a.binding;
      act.append(rec, clr);
      tr.appendChild(act);
      el.rows.appendChild(tr);
    }

    const report = mapper.conflictReport();
    el.banner.textContent = '';
    el.banner.hidden = report.length === 0;
    root.dataset.conflicts = String(report.length);
    if (report.length) {
      const strong = document.createElement('strong');
      strong.textContent = report.length === 1 ? '1 shortcut conflict' : `${report.length} shortcut conflicts`;
      el.banner.appendChild(strong);
      for (const r of report) {
        const p = document.createElement('p');
        const why = r.kind === 'exact' ? 'share the same shortcut' : 'overlap as a sequence';
        p.textContent = `${r.labels[0]} and ${r.labels[1]} ${why}.`;
        el.banner.appendChild(p);
      }
    }
  }

  function renderCapture() {
    const snap = recorder.snapshot();
    el.capture.textContent = '';
    if (snap.chords.length || snap.heldModifiers.length) {
      const combo = snap.combo;
      if (combo) el.capture.appendChild(pills(combo));
      if (snap.heldModifiers.length) {
        const live = document.createElement('span');
        live.className = 'combo held';
        for (const m of snap.heldModifiers) {
          const k = document.createElement('kbd');
          k.className = 'keycap keycap-held';
          k.textContent = displayTokens(`${m}+A`, mapper.platform)[0][0];
          live.appendChild(k);
        }
        el.capture.appendChild(live);
      }
    } else {
      const wait = document.createElement('span');
      wait.className = 'waiting';
      wait.textContent = 'Waiting for keys';
      el.capture.appendChild(wait);
    }
    el.hint.textContent = snap.target === 2
      ? `Press two shortcuts in a row (${snap.chords.length} of 2). Esc cancels.`
      : 'Press the shortcut you want. Esc cancels.';
  }

  function openDialog(actionId) {
    openerAction = actionId;
    pendingAssign = null;
    el.choices.hidden = true;
    el.cancel.hidden = false;
    el.choices.textContent = '';
    el.error.textContent = '';
    el.dialogTitle.textContent = `Record shortcut: ${mapper.labels.get(actionId)}`;
    recorder.start(actionId, el.twoStep.checked ? 2 : 1);
    el.capture.classList.add('is-recording');
    renderCapture();
    if (!el.dialog.open) el.dialog.showModal();
    el.capture.focus();
    announce('Recording. Press the shortcut you want, or Escape to cancel.');
  }

  function closeDialog(message) {
    recorder.reset();
    pendingAssign = null;
    el.capture.classList.remove('is-recording');
    if (el.dialog.open) el.dialog.close();
    const back = openerAction && el.rows.querySelector(`tr[data-action="${openerAction}"] button[data-act="record"]`);
    if (back) back.focus();
    if (message) announce(message);
  }

  function describeConflict(c) {
    return c.kind === 'exact'
      ? `${c.label} already uses it`
      : c.kind === 'shadows'
        ? `${c.label} uses the first step on its own`
        : `${c.label} is a sequence that starts with it`;
  }

  function showChoices(res, actionId) {
    recorder.reset();
    el.capture.classList.remove('is-recording');
    el.error.textContent = `${mapper.display(res.combo)} conflicts: ${res.conflicts.map(describeConflict).join('; ')}.`;
    el.choices.hidden = false;
    el.cancel.hidden = true;
    el.choices.textContent = '';
    const options = [['replace', 'Replace the other'], ['swap', 'Swap shortcuts'], ['keep-both', 'Keep both'], ['cancel', 'Cancel']];
    for (const [value, text] of options) {
      if (value === 'swap' && !(res.conflicts.length === 1 && res.conflicts[0].kind === 'exact')) continue;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = value === 'cancel' ? 'btn btn-quiet' : 'btn';
      b.dataset.resolve = value;
      b.textContent = text;
      el.choices.appendChild(b);
    }
    pendingAssign = { actionId, combo: res.combo };
    el.choices.querySelector('button').focus();
    announce(el.error.textContent);
  }

  function commit(actionId, combo, resolution) {
    const res = mapper.assignBinding(actionId, combo, { resolution });
    if (res.ok) {
      const label = mapper.labels.get(actionId);
      let msg = res.unchanged ? `${label} keeps ${mapper.display(res.combo)}.` : `${label} is now ${mapper.display(res.combo)}.`;
      if (res.warnings.includes('browser-shortcut')) msg += ' Note: browsers also use this shortcut, so it may not always reach the page.';
      render();
      closeDialog(msg);
      return;
    }
    if (res.reason === 'reserved') {
      el.error.textContent = `${mapper.display(res.combo)} is reserved by the browser and cannot be used. Try another shortcut.`;
      recorder.start(actionId, el.twoStep.checked ? 2 : 1);
      renderCapture();
      el.capture.classList.add('is-recording');
      announce(el.error.textContent);
    } else if (res.reason === 'conflict') {
      showChoices(res, actionId);
    } else {
      el.error.textContent = 'That shortcut cannot be used. Try another one.';
      recorder.start(actionId, el.twoStep.checked ? 2 : 1);
      renderCapture();
    }
  }

  el.rows.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const id = btn.closest('tr').dataset.action;
    if (btn.dataset.act === 'record') openDialog(id);
    else {
      mapper.clearBinding(id);
      render();
      announce(`${mapper.labels.get(id)} shortcut cleared.`);
    }
  });

  el.dialog.addEventListener('keydown', (e) => {
    if (recorder.state !== 'recording') {
      if (e.key === 'Escape') { e.preventDefault(); closeDialog('Recording cancelled.'); }
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    const snap = recorder.feed(e);
    renderCapture();
    if (snap.state === 'cancelled') closeDialog('Recording cancelled.');
    else if (snap.state === 'captured') commit(snap.actionId, snap.combo, null);
  });
  el.dialog.addEventListener('keyup', () => {
    if (recorder.state === 'recording') {
      recorder.heldModifiers = [];
      renderCapture();
    }
  });
  el.dialog.addEventListener('cancel', (e) => {
    e.preventDefault();
    closeDialog('Recording cancelled.');
  });
  el.dialog.addEventListener('click', (e) => {
    if (e.target === el.dialog) closeDialog('Recording cancelled.');
  });
  el.cancel.addEventListener('click', () => closeDialog('Recording cancelled.'));
  el.choices.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-resolve]');
    if (!b || !pendingAssign) return;
    if (b.dataset.resolve === 'cancel') {
      closeDialog('No change made.');
      return;
    }
    const { actionId, combo } = pendingAssign;
    commit(actionId, combo, b.dataset.resolve);
  });

  el.reset.addEventListener('click', () => {
    mapper.resetDefaults();
    render();
    announce('All shortcuts reset to their defaults.');
  });
  el.platform.addEventListener('change', () => {
    mapper.platform = el.platform.value === 'mac' ? 'mac' : 'win';
    render();
  });

  el.tester.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') return;
    const chord = formatCombo(e);
    if (!chord) return;
    e.preventDefault();
    const res = matcher.feed(chord);
    if (res.status === 'match') el.testerOut.textContent = `Triggered: ${mapper.labels.get(res.actionId)}`;
    else if (res.status === 'pending') el.testerOut.textContent = `${mapper.display(chord)} pressed, waiting for the second step.`;
    else el.testerOut.textContent = `${mapper.display(chord)}: no action is bound to this.`;
  });
  el.tester.addEventListener('blur', () => matcher.reset());

  render();
  return { mapper, recorder };
}

if (typeof document !== 'undefined') {
  const start = () => {
    const root = document.querySelector('[data-keymap-root]');
    if (root) window.__keymap = mountView(root);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
}

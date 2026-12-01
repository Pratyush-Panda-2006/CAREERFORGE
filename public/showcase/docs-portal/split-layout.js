/**
 * Docs Portal - Request builder split view
 * A two-pane dock with a draggable, keyboard-operable divider. The left pane edits a
 * JSON body for POST /v1/agents/dispatch and the right pane previews it (field check,
 * payload size, a ready cURL command). Nothing is sent anywhere.
 * DocsPortalSplitPane only touches the DOM when it is given a container, so it can be
 * tested in Node.
 */

export const LAYOUT_STORAGE_KEY = 'docs-portal-split-layout';
export const ORIENTATIONS = ['horizontal', 'vertical'];
export const SNAP_POINTS = [25, 100 / 3, 50, 200 / 3, 75];
export const DISPATCH_URL = 'https://api.prisma.io/v1/agents/dispatch';

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const roundTo2 = (value) => Math.round(value * 100) / 100;

// How far along the container (0 to 100) the pointer is. "horizontal" means the panes
// sit side by side, so only x matters; "vertical" stacks them, so only y matters.
export function pointerToRatio(clientX, clientY, rect, orientation = 'horizontal') {
  const sideBySide = orientation === 'horizontal';
  const length = sideBySide ? rect.width : rect.height;
  if (!(length > 0)) return 50;
  const offset = sideBySide ? clientX - rect.left : clientY - rect.top;
  return (offset / length) * 100;
}

// Moves a ratio onto the nearest snap point if it is within `threshold` percent of it.
export function snapToPoint(value, points = SNAP_POINTS, threshold = 3) {
  let best = value;
  let bestGap = threshold;
  for (const point of points) {
    const gap = Math.abs(point - value);
    if (gap <= bestGap) {
      best = point;
      bestGap = gap;
    }
  }
  return best;
}

// Turns a JSON.parse error position into a 1-based line and column.
export function lineAndColumn(text, position) {
  const before = String(text).slice(0, position);
  const lines = before.split('\n');
  return { line: lines.length, column: lines[lines.length - 1].length + 1 };
}

// Fields from the dispatch example in the docs, with the type each one should have.
export const DISPATCH_FIELDS = {
  agent_id: { type: 'string', required: true },
  prompt: { type: 'string', required: true },
  max_tokens: { type: 'integer' },
  temperature: { type: 'number' },
  stream: { type: 'boolean' },
  metadata: { type: 'object' }
};

function typeOf(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (Number.isInteger(value)) return 'integer';
  return typeof value;
}

const shellQuote = (text) => `'${String(text).replace(/'/g, `'\\''`)}'`;

/**
 * Checks a dispatch body and builds what the preview pane shows.
 * Returns { ok, error, line, column, bytes, fields, problems, curl }.
 */
export function previewDispatchBody(text) {
  const source = String(text ?? '');
  const bytes = new TextEncoder().encode(source).length;
  let body;
  try {
    body = JSON.parse(source);
  } catch (error) {
    const match = /position (\d+)/.exec(error.message);
    const where = match ? lineAndColumn(source, Number(match[1])) : { line: null, column: null };
    const reason = source.trim() ? error.message.replace(/\s*\(line \d+ column \d+\)/, '').replace(/ in JSON at position \d+/, '') : 'The body is empty.';
    return { ok: false, error: reason, ...where, bytes, fields: [], problems: [], curl: '' };
  }
  if (typeOf(body) !== 'object') {
    return { ok: false, error: 'The body must be a JSON object.', line: 1, column: 1, bytes, fields: [], problems: [], curl: '' };
  }

  const fields = Object.entries(body).map(([key, value]) => {
    const actual = typeOf(value);
    const spec = DISPATCH_FIELDS[key];
    // An integer is a valid number too.
    const matches = spec ? actual === spec.type || (spec.type === 'number' && actual === 'integer') : null;
    return { key, type: actual, expected: spec?.type ?? null, documented: Boolean(spec), matches };
  });
  const problems = [];
  for (const [key, spec] of Object.entries(DISPATCH_FIELDS)) {
    if (spec.required && !(key in body)) problems.push(`Missing required field "${key}".`);
  }
  for (const field of fields) {
    if (field.documented && !field.matches) problems.push(`"${field.key}" should be ${field.expected === 'integer' ? 'an integer' : `a ${field.expected}`}, got ${field.type}.`);
    if (!field.documented) problems.push(`"${field.key}" is not in the documented dispatch fields.`);
  }
  if (typeof body.prompt === 'string' && !body.prompt.trim()) problems.push('"prompt" is empty.');

  const curl = [
    `curl -X POST ${DISPATCH_URL} \\`,
    '  -H "Authorization: Bearer $PRISMA_API_KEY" \\',
    '  -H "Content-Type: application/json" \\',
    `  -d ${shellQuote(JSON.stringify(body))}`
  ].join('\n');
  return { ok: true, error: null, line: null, column: null, bytes, fields, problems, curl };
}

function browserStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export class DocsPortalSplitPane {
  constructor(container = null, options = {}) {
    this.container = container;
    this.handle = null;
    this.min = options.min ?? 20;
    this.max = options.max ?? 80;
    this.step = options.step ?? 5;
    this.largeStep = options.largeStep ?? 10;
    this.snapPoints = options.snapPoints ?? SNAP_POINTS;
    this.snapThreshold = options.snapThreshold ?? 3;
    this.paneNames = options.paneNames ?? ['First pane', 'Second pane'];
    this.storage = options.storage === undefined ? browserStorage() : options.storage;
    this.storageKey = options.storageKey ?? LAYOUT_STORAGE_KEY;
    this.onChange = options.onChange ?? null;
    this.ratio = clamp(Number(options.ratio ?? 50), this.min, this.max);
    this.orientation = ORIENTATIONS.includes(options.orientation) ? options.orientation : 'horizontal';
    this.collapsed = null;
    this.narrow = false;
    this.dragging = false;
  }

  // Narrow screens always stack the panes, whatever orientation was picked.
  get layout() {
    return this.narrow ? 'vertical' : this.orientation;
  }

  // Size of the first pane as drawn: 0 or 100 when one pane is collapsed.
  get visibleRatio() {
    if (this.collapsed === 'first') return 0;
    if (this.collapsed === 'second') return 100;
    return this.ratio;
  }

  setRatio(percentage, { snap = false } = {}) {
    const value = Number(percentage);
    if (!Number.isFinite(value)) return this.ratio;
    let next = clamp(value, this.min, this.max);
    if (snap) next = clamp(snapToPoint(next, this.snapPoints, this.snapThreshold), this.min, this.max);
    this.ratio = roundTo2(next);
    this.collapsed = null;
    this.render();
    return this.ratio;
  }

  toggleOrientation() {
    this.orientation = this.orientation === 'horizontal' ? 'vertical' : 'horizontal';
    this.render();
    return this.orientation;
  }

  // Collapsing the pane that is already collapsed restores the previous split.
  toggleCollapse(which) {
    if (which !== 'first' && which !== 'second') return this.collapsed;
    this.collapsed = this.collapsed === which ? null : which;
    this.render();
    return this.collapsed;
  }

  setNarrow(narrow) {
    this.narrow = Boolean(narrow);
    this.render();
  }

  resetLayout() {
    this.ratio = 50;
    this.collapsed = null;
    this.render();
  }

  // Window splitter keyboard model. Returns true when the key did something.
  handleKey(key, { shift = false } = {}) {
    const amount = shift ? this.largeStep : this.step;
    switch (key) {
      case 'ArrowLeft':
      case 'ArrowUp':
        this.setRatio(this.visibleRatio - amount);
        return true;
      case 'ArrowRight':
      case 'ArrowDown':
        this.setRatio(this.visibleRatio + amount);
        return true;
      case 'Home':
        this.setRatio(this.min);
        return true;
      case 'End':
        this.setRatio(this.max);
        return true;
      case 'Enter':
        this.toggleCollapse(this.collapsed ?? 'first');
        return true;
      default:
        return false;
    }
  }

  // Hooks pointer drag, keyboard resizing and double-click reset onto the divider.
  initDrag(handle) {
    this.handle = handle;
    handle.setAttribute('role', 'separator');
    handle.setAttribute('tabindex', '0');
    handle.setAttribute('aria-valuemin', '0');
    handle.setAttribute('aria-valuemax', '100');

    const stopDrag = () => {
      if (!this.dragging) return;
      this.dragging = false;
      this.container?.classList.remove('is-dragging');
      this.saveLayoutState();
    };

    handle.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || !this.container) return;
      event.preventDefault();
      handle.setPointerCapture?.(event.pointerId);
      handle.focus?.();
      this.dragging = true;
      this.container.classList.add('is-dragging');
    });
    handle.addEventListener('pointermove', (event) => {
      if (!this.dragging) return;
      const rect = this.container.getBoundingClientRect();
      // Snapping is on by default; hold Shift for a free drag.
      this.setRatio(pointerToRatio(event.clientX, event.clientY, rect, this.layout), { snap: !event.shiftKey });
    });
    handle.addEventListener('pointerup', stopDrag);
    handle.addEventListener('pointercancel', stopDrag);
    handle.addEventListener('lostpointercapture', stopDrag);
    handle.addEventListener('keydown', (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (this.handleKey(event.key, { shift: event.shiftKey })) {
        event.preventDefault();
        this.saveLayoutState();
      }
    });
    handle.addEventListener('dblclick', () => {
      this.resetLayout();
      this.saveLayoutState();
    });
    this.render();
    return this;
  }

  saveLayoutState() {
    if (!this.storage) return false;
    try {
      this.storage.setItem(this.storageKey, JSON.stringify({ ratio: this.ratio, orientation: this.orientation, collapsed: this.collapsed }));
      return true;
    } catch {
      return false;
    }
  }

  // Restores a saved layout; any missing or bad value keeps the current one.
  loadLayoutState() {
    if (!this.storage) return false;
    let saved;
    try {
      saved = JSON.parse(this.storage.getItem(this.storageKey));
    } catch {
      return false;
    }
    if (!saved || typeof saved !== 'object') return false;
    if (Number.isFinite(saved.ratio)) this.ratio = roundTo2(clamp(saved.ratio, this.min, this.max));
    if (ORIENTATIONS.includes(saved.orientation)) this.orientation = saved.orientation;
    this.collapsed = saved.collapsed === 'first' || saved.collapsed === 'second' ? saved.collapsed : null;
    this.render();
    return true;
  }

  render() {
    const shown = this.visibleRatio;
    if (this.container) {
      this.container.style.setProperty('--split-ratio', String(shown));
      this.container.dataset.orientation = this.layout;
      this.container.dataset.collapsed = this.collapsed ?? 'none';
      // A collapsed pane is taken out of the tab order and the accessibility tree.
      this.container.querySelectorAll('[data-pane]').forEach((pane) => {
        pane.inert = pane.dataset.pane === this.collapsed;
      });
    }
    if (this.handle) {
      const first = Math.round(shown);
      this.handle.setAttribute('aria-valuenow', String(first));
      this.handle.setAttribute('aria-valuetext', `${this.paneNames[0]} ${first}%, ${this.paneNames[1]} ${100 - first}%`);
      // Side-by-side panes are split by an upright bar, so the separator is vertical.
      this.handle.setAttribute('aria-orientation', this.layout === 'horizontal' ? 'vertical' : 'horizontal');
    }
    this.onChange?.(this);
  }
}

function initSplitPage() {
  const $ = (id) => document.getElementById(id);
  const container = $('split');
  if (!container) return;
  const narrowQuery = globalThis.matchMedia?.('(max-width: 700px)');
  const announce = (text) => { $('status').textContent = text; };

  const syncControls = (split) => {
    const first = Math.round(split.visibleRatio);
    $('ratio-readout').textContent = `${first} / ${100 - first}`;
    $('orientation-toggle').setAttribute('aria-checked', String(split.layout === 'vertical'));
    $('orientation-toggle').disabled = split.narrow;
    $('narrow-note').hidden = !split.narrow;
    $('collapse-editor').setAttribute('aria-pressed', String(split.collapsed === 'first'));
    $('collapse-preview').setAttribute('aria-pressed', String(split.collapsed === 'second'));
  };

  const split = new DocsPortalSplitPane(container, { paneNames: ['Request body', 'Preview'], onChange: syncControls });
  split.loadLayoutState();
  split.setNarrow(Boolean(narrowQuery?.matches));
  split.initDrag($('splitter'));
  narrowQuery?.addEventListener?.('change', () => split.setNarrow(narrowQuery.matches));

  $('orientation-toggle').addEventListener('click', () => {
    split.toggleOrientation();
    split.saveLayoutState();
    announce(split.orientation === 'vertical' ? 'Panes stacked.' : 'Panes side by side.');
  });
  $('reset-split').addEventListener('click', () => {
    split.resetLayout();
    split.saveLayoutState();
    announce('Split reset to 50 / 50.');
  });
  [['collapse-editor', 'first', 'Request body'], ['collapse-preview', 'second', 'Preview']].forEach(([id, which, name]) => {
    $(id).addEventListener('click', () => {
      const collapsed = split.toggleCollapse(which);
      split.saveLayoutState();
      announce(collapsed === which ? `${name} pane hidden.` : `${name} pane shown.`);
    });
  });

  const editor = $('request-body');
  const renderPreview = () => {
    const preview = previewDispatchBody(editor.value);
    $('payload-size').textContent = `${preview.bytes} bytes`;
    $('field-count').textContent = String(preview.fields.length);
    const state = $('body-state');
    if (!preview.ok) {
      state.dataset.state = 'error';
      state.textContent = preview.line ? `Invalid JSON at line ${preview.line}, column ${preview.column}: ${preview.error}` : `Invalid JSON: ${preview.error}`;
    } else if (preview.problems.length) {
      state.dataset.state = 'warning';
      state.textContent = `Valid JSON with ${preview.problems.length} field ${preview.problems.length === 1 ? 'issue' : 'issues'}.`;
    } else {
      state.dataset.state = 'ok';
      state.textContent = 'Valid dispatch body.';
    }
    editor.setAttribute('aria-invalid', String(!preview.ok));
    $('problem-list').replaceChildren(...preview.problems.map((text) => {
      const item = document.createElement('li');
      item.textContent = text;
      return item;
    }));
    $('field-rows').replaceChildren(...preview.fields.map((field) => {
      const row = document.createElement('tr');
      const name = document.createElement('td');
      const code = document.createElement('code');
      code.textContent = field.key;
      name.append(code);
      const type = document.createElement('td');
      type.textContent = field.type;
      const check = document.createElement('td');
      check.textContent = !field.documented ? 'not documented' : field.matches ? 'ok' : `expected ${field.expected}`;
      check.dataset.state = !field.documented ? 'warning' : field.matches ? 'ok' : 'error';
      row.append(name, type, check);
      return row;
    }));
    $('fields-empty').hidden = preview.fields.length > 0;
    $('curl-output').textContent = preview.curl || 'Fix the JSON to see the command.';
    $('copy-curl').disabled = !preview.curl;
  };

  editor.addEventListener('input', renderPreview);
  $('format-body').addEventListener('click', () => {
    try {
      editor.value = JSON.stringify(JSON.parse(editor.value), null, 2);
      renderPreview();
      announce('Body formatted.');
    } catch {
      announce('The body is not valid JSON yet, so it cannot be formatted.');
    }
  });
  $('copy-curl').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText($('curl-output').textContent);
      announce('cURL command copied.');
    } catch {
      announce('Copy is blocked here. Select the command and copy it by hand.');
    }
  });
  renderPreview();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initSplitPage);
  else initSplitPage();
}

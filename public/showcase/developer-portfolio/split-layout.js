// DevCraft split view: a resizable two-pane dock. The class keeps the split ratio, orientation and
// collapsed pane, and only touches the page through the container and handle it is given,
// so the layout logic runs in Node too.

export const STORAGE_KEY = 'devcraft-split-layout';
export const ORIENTATIONS = ['horizontal', 'vertical'];
export const SNAP_POINTS = [25, 100 / 3, 50, 200 / 3, 75];

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const round2 = (value) => Math.round(value * 100) / 100;

// Share of the container (0 to 100) that sits before the pointer.
// "horizontal" means the panes sit side by side, so only x matters there.
export function ratioFromPointer(clientX, clientY, rect, orientation = 'horizontal') {
  const across = orientation === 'horizontal';
  const size = across ? rect.width : rect.height;
  if (!(size > 0)) return 50;
  const offset = across ? clientX - rect.left : clientY - rect.top;
  return (offset / size) * 100;
}

// Pulls a value onto the closest snap point when it is within `threshold` percent of one.
export function snapRatio(value, points = SNAP_POINTS, threshold = 3) {
  let best = value;
  let gap = threshold;
  for (const point of points) {
    const distance = Math.abs(point - value);
    if (distance <= gap) {
      best = point;
      gap = distance;
    }
  }
  return best;
}

export const COMMIT_TYPES = ['feat', 'fix', 'docs', 'style', 'refactor', 'perf', 'test', 'build', 'ci', 'chore', 'revert'];
const HEADER = /^([a-z]+)(?:\(([\w./-]+)\))?(!)?: (\S.*)$/;
// Footers are "Token: value" or "Token #value", as in the Conventional Commits spec.
const TRAILER = /^([A-Za-z-]+|BREAKING CHANGE)(?:: | #)(.+)$/;
const ISSUE_REF = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s+#(\d+)/gi;

// Checks a commit message against the Conventional Commits header format and the usual git
// line rules. Problems are errors (the format is broken) or warnings (style).
export function lintCommitMessage(text, { maxHeader = 72, maxBody = 72 } = {}) {
  const lines = String(text).replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n');
  const headerLine = lines[0].trim();
  const problems = [];
  const add = (level, message) => problems.push({ level, message });
  const match = HEADER.exec(headerLine);
  let header = null;

  if (!headerLine) {
    add('error', 'The first line is empty.');
  } else if (!match) {
    add('error', 'The first line should look like "type(scope): subject".');
  } else {
    const [, type, scope = null, bang, subject] = match;
    header = { type, scope, subject, breaking: Boolean(bang) };
    if (!COMMIT_TYPES.includes(type)) add('error', `"${type}" is not a known type (${COMMIT_TYPES.join(', ')}).`);
    if (/\.$/.test(subject)) add('warning', 'Leave the full stop off the subject.');
    if (/^[A-Z][a-z]/.test(subject)) add('warning', 'Start the subject in lower case.');
  }
  if (headerLine.length > maxHeader) add('warning', `The first line is ${headerLine.length} characters; keep it to ${maxHeader}.`);

  const rest = lines.slice(1);
  if (rest.length && rest[0].trim() !== '') add('error', 'Put a blank line between the first line and the body.');
  rest.forEach((line, index) => {
    if (line.length > maxBody && !/^\s*\S+:\/\/\S+$/.test(line)) {
      add('warning', `Line ${index + 2} is ${line.length} characters; wrap the body at ${maxBody}.`);
    }
  });

  // Trailers are the last paragraph when every line in it is "Key: value".
  const paragraphs = rest.join('\n').trim().split(/\n\s*\n/).filter(Boolean);
  const last = paragraphs.at(-1)?.split('\n') ?? [];
  const isTrailerBlock = last.length > 0 && last.every((line) => TRAILER.test(line));
  const trailers = isTrailerBlock ? last.map((line) => TRAILER.exec(line).slice(1, 3)) : [];
  const body = (isTrailerBlock ? paragraphs.slice(0, -1) : paragraphs).join('\n\n');
  const breaking = Boolean(header?.breaking) || trailers.some(([key]) => key === 'BREAKING CHANGE' || key === 'BREAKING-CHANGE');
  const issues = [...String(text).matchAll(ISSUE_REF)].map((found) => Number(found[1]));

  return {
    header,
    body,
    trailers,
    breaking,
    issues: [...new Set(issues)],
    problems,
    ok: !problems.some((problem) => problem.level === 'error'),
  };
}

// Release notes usually list only these types; everything else stays out unless it breaks something.
export const CHANGELOG_SECTIONS = { feat: 'Features', fix: 'Bug fixes', perf: 'Performance', revert: 'Reverts' };

// The line this commit would add to generated release notes, or null when it adds none.
export function changelogLine(result) {
  const { header } = result || {};
  if (!header) return null;
  const section = result.breaking ? 'Breaking changes' : CHANGELOG_SECTIONS[header.type];
  if (!section) return null;
  return `${section}: ${header.scope ? `${header.scope}: ` : ''}${header.subject}`;
}

function defaultStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export class DeveloperPortfolioSplitPane {
  constructor(container = null, options = {}) {
    this.container = container;
    this.handle = null;
    this.min = options.min ?? 20;
    this.max = options.max ?? 80;
    this.step = options.step ?? 5;
    this.bigStep = options.bigStep ?? 10;
    this.snapPoints = options.snapPoints ?? SNAP_POINTS;
    this.snapThreshold = options.snapThreshold ?? 3;
    this.labels = options.labels ?? ['First pane', 'Second pane'];
    this.storage = options.storage === undefined ? defaultStorage() : options.storage;
    this.storageKey = options.storageKey ?? STORAGE_KEY;
    this.onChange = options.onChange ?? null;
    this.ratio = round2(clamp(options.ratio ?? 50, this.min, this.max));
    this.orientation = ORIENTATIONS.includes(options.orientation) ? options.orientation : 'horizontal';
    this.collapsed = null;
    // Narrow screens always stack the panes, whatever orientation was saved.
    this.compact = false;
    this.dragging = false;
  }

  get effectiveOrientation() {
    return this.compact ? 'vertical' : this.orientation;
  }

  // Size of the first pane as drawn, with a collapsed pane counting as 0 or 100.
  get shownRatio() {
    if (this.collapsed === 'first') return 0;
    if (this.collapsed === 'second') return 100;
    return this.ratio;
  }

  setRatio(percentage, { snap = false } = {}) {
    const value = Number(percentage);
    if (percentage === null || percentage === '' || !Number.isFinite(value)) return this.ratio;
    let next = clamp(value, this.min, this.max);
    if (snap) next = clamp(snapRatio(next, this.snapPoints, this.snapThreshold), this.min, this.max);
    this.ratio = round2(next);
    this.collapsed = null;
    this.apply();
    return this.ratio;
  }

  // Collapsing the pane that is already collapsed brings the previous split back.
  collapse(which) {
    if (which !== 'first' && which !== 'second') return this.collapsed;
    this.collapsed = this.collapsed === which ? null : which;
    this.apply();
    return this.collapsed;
  }

  toggleOrientation() {
    this.orientation = this.orientation === 'horizontal' ? 'vertical' : 'horizontal';
    this.apply();
    return this.orientation;
  }

  setCompact(compact) {
    this.compact = Boolean(compact);
    this.apply();
  }

  reset() {
    this.ratio = 50;
    this.collapsed = null;
    this.apply();
  }

  // Keys from the WAI-ARIA window splitter pattern. Returns true when the key was handled.
  handleKey(key, { shift = false } = {}) {
    const size = shift ? this.bigStep : this.step;
    switch (key) {
      case 'ArrowLeft':
      case 'ArrowUp':
        this.setRatio(this.shownRatio - size);
        return true;
      case 'ArrowRight':
      case 'ArrowDown':
        this.setRatio(this.shownRatio + size);
        return true;
      case 'Home':
        this.setRatio(this.min);
        return true;
      case 'End':
        this.setRatio(this.max);
        return true;
      case 'Enter':
        this.collapse(this.collapsed || 'first');
        return true;
      default:
        return false;
    }
  }

  // Wires pointer dragging, keyboard resizing and double click reset onto the splitter.
  initDrag(handle) {
    this.handle = handle;
    handle.setAttribute('role', 'separator');
    handle.setAttribute('tabindex', '0');
    handle.setAttribute('aria-valuemin', '0');
    handle.setAttribute('aria-valuemax', '100');

    const finish = () => {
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
      // Holding Shift turns snapping off for fine adjustments.
      this.setRatio(ratioFromPointer(event.clientX, event.clientY, rect, this.effectiveOrientation), { snap: !event.shiftKey });
    });
    handle.addEventListener('pointerup', finish);
    handle.addEventListener('pointercancel', finish);
    handle.addEventListener('lostpointercapture', finish);
    handle.addEventListener('keydown', (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (this.handleKey(event.key, { shift: event.shiftKey })) {
        event.preventDefault();
        this.saveLayoutState();
      }
    });
    handle.addEventListener('dblclick', () => {
      this.reset();
      this.saveLayoutState();
    });
    this.apply();
    return this;
  }

  saveLayoutState() {
    if (!this.storage) return false;
    try {
      const state = { ratio: this.ratio, orientation: this.orientation, collapsed: this.collapsed };
      this.storage.setItem(this.storageKey, JSON.stringify(state));
      return true;
    } catch {
      return false;
    }
  }

  // Restores a saved layout. Missing or out of range values keep what is there now.
  loadLayoutState() {
    if (!this.storage) return false;
    let state;
    try {
      state = JSON.parse(this.storage.getItem(this.storageKey));
    } catch {
      return false;
    }
    if (!state || typeof state !== 'object') return false;
    if (Number.isFinite(state.ratio)) this.ratio = round2(clamp(state.ratio, this.min, this.max));
    if (ORIENTATIONS.includes(state.orientation)) this.orientation = state.orientation;
    this.collapsed = state.collapsed === 'first' || state.collapsed === 'second' ? state.collapsed : null;
    this.apply();
    return true;
  }

  apply() {
    const shown = this.shownRatio;
    if (this.container) {
      this.container.style.setProperty('--split-ratio', String(shown));
      this.container.dataset.orientation = this.effectiveOrientation;
      this.container.dataset.collapsed = this.collapsed ?? 'none';
      this.container.querySelectorAll('[data-pane]').forEach((pane) => {
        pane.inert = pane.dataset.pane === this.collapsed;
      });
    }
    if (this.handle) {
      const first = Math.round(shown);
      this.handle.setAttribute('aria-valuenow', String(first));
      this.handle.setAttribute('aria-valuetext', `${this.labels[0]} ${first}%, ${this.labels[1]} ${100 - first}%`);
      // Side by side panes are split by an upright bar, so the separator itself is vertical.
      this.handle.setAttribute('aria-orientation', this.effectiveOrientation === 'horizontal' ? 'vertical' : 'horizontal');
    }
    this.onChange?.(this);
  }
}

if (typeof document !== 'undefined') {
  const $ = (id) => document.getElementById(id);
  const narrow = globalThis.matchMedia('(max-width: 640px)');
  const say = (text) => {
    $('status').textContent = text;
  };

  const sync = (split) => {
    const first = Math.round(split.shownRatio);
    $('readout').textContent = `${first} / ${100 - first}`;
    $('orientation').setAttribute('aria-checked', String(split.effectiveOrientation === 'vertical'));
    $('orientation').disabled = split.compact;
    $('narrow-note').hidden = !split.compact;
    $('toggle-first').setAttribute('aria-pressed', String(split.collapsed === 'first'));
    $('toggle-second').setAttribute('aria-pressed', String(split.collapsed === 'second'));
  };

  const split = new DeveloperPortfolioSplitPane($('split'), { labels: ['Editor', 'Preview'], onChange: sync });
  split.loadLayoutState();
  split.setCompact(narrow.matches);
  split.initDrag($('gutter'));
  narrow.addEventListener('change', () => split.setCompact(narrow.matches));

  $('orientation').addEventListener('click', () => {
    split.toggleOrientation();
    split.saveLayoutState();
    say(split.orientation === 'vertical' ? 'Panes stacked.' : 'Panes side by side.');
  });
  $('reset').addEventListener('click', () => {
    split.reset();
    split.saveLayoutState();
    say('Split reset to 50 / 50.');
  });
  [['toggle-first', 'first', 'Editor'], ['toggle-second', 'second', 'Preview']].forEach(([id, which, name]) => {
    $(id).addEventListener('click', () => {
      const collapsed = split.collapse(which);
      split.saveLayoutState();
      say(collapsed === which ? `${name} pane hidden.` : `${name} pane shown.`);
    });
  });

  const item = (text, className) => {
    const li = document.createElement('li');
    li.textContent = text;
    if (className) li.className = className;
    return li;
  };

  const renderPreview = () => {
    const result = lintCommitMessage($('message').value);
    const errors = result.problems.filter((p) => p.level === 'error').length;
    const warnings = result.problems.length - errors;
    $('verdict').textContent = errors ? `${errors} error${errors === 1 ? '' : 's'}` : warnings ? `${warnings} warning${warnings === 1 ? '' : 's'}` : 'Looks good';
    $('verdict').dataset.level = errors ? 'error' : warnings ? 'warning' : 'ok';
    $('parsed-type').textContent = result.header?.type ?? '--';
    $('parsed-scope').textContent = result.header?.scope ?? 'none';
    $('parsed-breaking').textContent = result.breaking ? 'yes' : 'no';
    $('parsed-issues').textContent = result.issues.length ? result.issues.map((n) => `#${n}`).join(', ') : 'none';
    $('problems').replaceChildren(...(result.problems.length
      ? result.problems.map((p) => item(`${p.level === 'error' ? 'Error' : 'Warning'}: ${p.message}`, p.level))
      : [item('No problems found.', 'ok')]));
    const line = changelogLine(result);
    if (line) $('changelog').textContent = line;
    else if (result.header) $('changelog').textContent = `A "${result.header.type}" commit is left out of the release notes.`;
    else $('changelog').textContent = 'Shows up once the first line parses.';
  };
  $('message').addEventListener('input', renderPreview);
  renderPreview();
}

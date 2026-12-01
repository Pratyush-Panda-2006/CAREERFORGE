/**
 * Aetheria Studio - dual view copy dock.
 * AgencyStudioSplitPane keeps the split ratio, orientation and hidden pane as plain state and
 * only writes to the page when it has a container or a handle, so it runs in Node tests too.
 */

export const LAYOUT_KEY = 'agency-studio-split-layout-v1';
export const ORIENTATIONS = ['horizontal', 'vertical'];
export const SNAP_POINTS = [25, 100 / 3, 50, 200 / 3, 75];
export const PANES = ['primary', 'secondary'];

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const twoDecimals = (value) => Math.round(value * 100) / 100;

// Where the pointer sits along the split axis, as a percentage of the container.
// "horizontal" means the panes sit next to each other, so only x counts.
export function pointerToRatio(point, rect, orientation = 'horizontal') {
  const sideBySide = orientation === 'horizontal';
  const length = sideBySide ? rect.width : rect.height;
  if (!(length > 0)) return 50;
  const offset = sideBySide ? point.x - rect.left : point.y - rect.top;
  return (offset / length) * 100;
}

// Moves a ratio onto the nearest snap point when it is within `distance` of one.
export function snapToPoint(ratio, points = SNAP_POINTS, distance = 2.5) {
  let closest = null;
  for (const point of points) {
    const gap = Math.abs(point - ratio);
    if (gap <= distance && (closest === null || gap < Math.abs(closest - ratio))) closest = point;
  }
  return closest ?? ratio;
}

function browserStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export class AgencyStudioSplitPane {
  constructor(container = null, options = {}) {
    this.container = container;
    this.handle = null;
    this.min = options.min ?? 20;
    this.max = options.max ?? 80;
    this.step = options.step ?? 5;
    this.largeStep = options.largeStep ?? 15;
    this.snapPoints = options.snapPoints ?? SNAP_POINTS;
    this.snapDistance = options.snapDistance ?? 2.5;
    this.names = options.names ?? ['Primary pane', 'Secondary pane'];
    this.storage = 'storage' in options ? options.storage : browserStorage();
    this.storageKey = options.storageKey ?? LAYOUT_KEY;
    this.onChange = options.onChange ?? null;
    this.defaultRatio = clamp(options.ratio ?? 50, this.min, this.max);
    this.ratio = this.defaultRatio;
    this.orientation = ORIENTATIONS.includes(options.orientation) ? options.orientation : 'horizontal';
    this.hidden = null;
    this.narrow = false;
    this.dragging = false;
  }

  // Small screens always stack the panes, whatever orientation was picked.
  get layout() {
    return this.narrow ? 'vertical' : this.orientation;
  }

  // Share of the primary pane as drawn: a hidden pane counts as 0 or 100.
  get visibleRatio() {
    if (this.hidden === 'primary') return 0;
    if (this.hidden === 'secondary') return 100;
    return this.ratio;
  }

  setRatio(percentage, { snap = false } = {}) {
    const wanted = Number(percentage);
    if (percentage === null || percentage === '' || !Number.isFinite(wanted)) return this.ratio;
    let next = clamp(wanted, this.min, this.max);
    if (snap) next = clamp(snapToPoint(next, this.snapPoints, this.snapDistance), this.min, this.max);
    this.ratio = twoDecimals(next);
    this.hidden = null;
    this.render();
    return this.ratio;
  }

  toggleOrientation() {
    this.orientation = this.orientation === 'horizontal' ? 'vertical' : 'horizontal';
    this.render();
    return this.orientation;
  }

  // Hides one pane. Asking for the pane that is already hidden shows it again with the old split.
  togglePane(pane) {
    if (!PANES.includes(pane)) return this.hidden;
    this.hidden = this.hidden === pane ? null : pane;
    this.render();
    return this.hidden;
  }

  setNarrow(narrow) {
    this.narrow = Boolean(narrow);
    this.render();
  }

  resetRatio() {
    this.ratio = this.defaultRatio;
    this.hidden = null;
    this.render();
    return this.ratio;
  }

  // Keys from the WAI-ARIA window splitter pattern. Returns true when the key did something.
  handleKey(key, { shift = false } = {}) {
    const amount = shift ? this.largeStep : this.step;
    const actions = {
      ArrowLeft: () => this.setRatio(this.visibleRatio - amount),
      ArrowUp: () => this.setRatio(this.visibleRatio - amount),
      ArrowRight: () => this.setRatio(this.visibleRatio + amount),
      ArrowDown: () => this.setRatio(this.visibleRatio + amount),
      Home: () => this.setRatio(this.min),
      End: () => this.setRatio(this.max),
      Enter: () => this.togglePane(this.hidden ?? 'primary'),
    };
    if (!actions[key]) return false;
    actions[key]();
    return true;
  }

  // Turns `handle` into a separator you can drag, use with the keyboard, or double click to reset.
  initDrag(handle) {
    this.handle = handle;
    handle.setAttribute('role', 'separator');
    handle.setAttribute('tabindex', '0');
    handle.setAttribute('aria-valuemin', '0');
    handle.setAttribute('aria-valuemax', '100');

    const stop = () => {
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
      // Shift turns snapping off for fine control.
      this.setRatio(pointerToRatio({ x: event.clientX, y: event.clientY }, rect, this.layout), { snap: !event.shiftKey });
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) handle.addEventListener(type, stop);
    handle.addEventListener('keydown', (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (!this.handleKey(event.key, { shift: event.shiftKey })) return;
      event.preventDefault();
      this.saveLayoutState();
    });
    handle.addEventListener('dblclick', () => {
      this.resetRatio();
      this.saveLayoutState();
    });
    this.render();
    return this;
  }

  saveLayoutState() {
    if (!this.storage) return false;
    try {
      this.storage.setItem(this.storageKey, JSON.stringify({ ratio: this.ratio, orientation: this.orientation, hidden: this.hidden }));
      return true;
    } catch {
      return false;
    }
  }

  // Restores a saved layout. Values that are missing or out of range are ignored.
  loadLayoutState() {
    if (!this.storage) return false;
    let saved = null;
    try {
      saved = JSON.parse(this.storage.getItem(this.storageKey));
    } catch {
      return false;
    }
    if (!saved || typeof saved !== 'object') return false;
    if (Number.isFinite(saved.ratio)) this.ratio = twoDecimals(clamp(saved.ratio, this.min, this.max));
    if (ORIENTATIONS.includes(saved.orientation)) this.orientation = saved.orientation;
    this.hidden = PANES.includes(saved.hidden) ? saved.hidden : null;
    this.render();
    return true;
  }

  render() {
    const shown = this.visibleRatio;
    if (this.container) {
      this.container.style.setProperty('--split-ratio', String(shown));
      this.container.dataset.layout = this.layout;
      this.container.dataset.hidden = this.hidden ?? 'none';
      this.container.querySelectorAll('[data-pane]').forEach((pane) => {
        // A hidden pane must not keep focusable controls in the tab order.
        pane.inert = pane.dataset.pane === this.hidden;
      });
    }
    if (this.handle) {
      const primary = Math.round(shown);
      this.handle.setAttribute('aria-valuenow', String(primary));
      this.handle.setAttribute('aria-valuetext', `${this.names[0]} ${primary}%, ${this.names[1]} ${100 - primary}%`);
      // Panes side by side are split by an upright bar, so the separator is vertical.
      this.handle.setAttribute('aria-orientation', this.layout === 'horizontal' ? 'vertical' : 'horizontal');
    }
    this.onChange?.(this);
  }
}

// Quick checks a copywriter at the studio runs on hero copy before it goes to the client.
export const COPY_LIMITS = { headline: 60, sublineWords: 30, cta: 24 };

const words = (text) => (text.trim() ? text.trim().split(/\s+/).length : 0);

export function reviewHeroCopy({ headline = '', subline = '', cta = '' } = {}) {
  const h = String(headline).trim();
  const s = String(subline).trim();
  const c = String(cta).trim();
  const checks = [
    {
      id: 'headline',
      ok: h.length > 0 && h.length <= COPY_LIMITS.headline,
      text: h ? `Headline is ${h.length} characters (aim for ${COPY_LIMITS.headline} or fewer).` : 'Add a headline.',
    },
    {
      id: 'subline',
      ok: words(s) > 0 && words(s) <= COPY_LIMITS.sublineWords,
      text: s ? `Subline is ${words(s)} words (aim for ${COPY_LIMITS.sublineWords} or fewer).` : 'Add a subline.',
    },
    {
      id: 'cta',
      ok: c.length > 0 && c.length <= COPY_LIMITS.cta,
      text: c ? `Button label is ${c.length} characters (aim for ${COPY_LIMITS.cta} or fewer).` : 'Add a button label.',
    },
    {
      id: 'shouting',
      ok: !/[A-Z]{2,}(\s+[A-Z]{2,}){2,}/.test(h),
      text: 'Headline is not written in all caps.',
    },
  ];
  return { checks, passed: checks.filter((check) => check.ok).length, total: checks.length };
}

function initSplitPage() {
  const $ = (id) => document.getElementById(id);
  const container = $('splitDock');
  if (!container) return;

  const narrowQuery = globalThis.matchMedia('(max-width: 640px)');
  const say = (text) => {
    $('splitStatus').textContent = text;
  };

  const syncControls = (split) => {
    const primary = Math.round(split.visibleRatio);
    $('splitReadout').textContent = `${primary} / ${100 - primary}`;
    $('orientationSwitch').setAttribute('aria-checked', String(split.layout === 'vertical'));
    $('orientationSwitch').disabled = split.narrow;
    $('narrowNote').hidden = !split.narrow;
    $('toggleBrief').setAttribute('aria-pressed', String(split.hidden === 'primary'));
    $('togglePreview').setAttribute('aria-pressed', String(split.hidden === 'secondary'));
  };

  const split = new AgencyStudioSplitPane(container, { names: ['Brief', 'Preview'], onChange: syncControls });
  split.loadLayoutState();
  split.setNarrow(narrowQuery.matches);
  split.initDrag($('splitHandle'));
  narrowQuery.addEventListener('change', () => split.setNarrow(narrowQuery.matches));

  $('orientationSwitch').addEventListener('click', () => {
    split.toggleOrientation();
    split.saveLayoutState();
    say(split.orientation === 'vertical' ? 'Panes stacked.' : 'Panes side by side.');
  });
  $('resetSplit').addEventListener('click', () => {
    split.resetRatio();
    split.saveLayoutState();
    say('Split reset to 50 / 50.');
  });
  [['toggleBrief', 'primary', 'Brief'], ['togglePreview', 'secondary', 'Preview']].forEach(([id, pane, name]) => {
    $(id).addEventListener('click', () => {
      const hidden = split.togglePane(pane);
      split.saveLayoutState();
      say(hidden === pane ? `${name} pane hidden.` : `${name} pane shown.`);
    });
  });

  const form = $('briefForm');
  const renderPreview = () => {
    const copy = { headline: form.elements.headline.value, subline: form.elements.subline.value, cta: form.elements.cta.value };
    $('previewHeadline').textContent = copy.headline.trim() || 'Your headline goes here';
    $('previewSubline').textContent = copy.subline.trim() || 'A short line that says what the client does and for whom.';
    $('previewCta').textContent = copy.cta.trim() || 'Call to action';
    $('previewHero').dataset.accent = form.elements.accent.value;
    const review = reviewHeroCopy(copy);
    $('copyScore').textContent = `${review.passed} of ${review.total} checks pass`;
    $('copyChecks').replaceChildren(...review.checks.map((check) => {
      const item = document.createElement('li');
      item.className = check.ok ? 'is-ok' : 'is-warn';
      const mark = document.createElement('span');
      mark.className = 'check-mark';
      mark.setAttribute('aria-hidden', 'true');
      mark.textContent = check.ok ? '✓' : '!';
      const label = document.createElement('span');
      label.textContent = `${check.ok ? 'Pass' : 'Check'}: ${check.text}`;
      item.append(mark, label);
      return item;
    }));
  };
  form.addEventListener('input', renderPreview);
  form.addEventListener('submit', (event) => event.preventDefault());
  renderPreview();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initSplitPage);
  else initSplitPage();
}

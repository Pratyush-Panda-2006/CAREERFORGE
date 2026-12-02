/**
 * LEX-ESCROW // Interactive Split-Pane Resizer & Dual-View Dock
 * Isolated Showcase Module for Legal Smart Contracts
 */

export const STORAGE_KEY = 'legal-smart-contracts-split-layout';
export const ORIENTATIONS = ['horizontal', 'vertical'];
export const SNAP_POINTS = [25, 30, 50, 70, 75];

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const round1 = (value) => Math.round(value * 10) / 10;

/**
 * Converts pointer coordinates inside the split container into a 0-100 ratio along the active axis.
 */
export function pointerToRatio(point, rect, orientation = 'horizontal') {
  const isHorizontal = orientation === 'horizontal';
  const length = isHorizontal ? rect.width : rect.height;
  if (!(length > 0)) return 50;
  const offset = isHorizontal ? point.x - rect.left : point.y - rect.top;
  return (offset / length) * 100;
}

/**
 * Snaps a ratio to the nearest configured snap point when within `distance` percentage points.
 */
export function snapToPoint(value, points = SNAP_POINTS, distance = 3.5) {
  let best = value;
  let bestGap = distance;
  for (const point of points) {
    const gap = Math.abs(point - value);
    if (gap <= bestGap) {
      best = point;
      bestGap = gap;
    }
  }
  return best;
}

function getDefaultStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * Interactive split-pane controller with pointer dragging, ratio snapping, orientation toggling,
 * collapsible panes, keyboard accessibility, and localStorage persistence.
 */
export class LegalSmartContractsSplitPane {
  constructor(container = null, options = {}) {
    this.container = container;
    this.handle = null;
    this.min = options.min ?? 15;
    this.max = options.max ?? 85;
    this.step = options.step ?? 5;
    this.bigStep = options.bigStep ?? 15;
    this.snapPoints = options.snapPoints ?? SNAP_POINTS;
    this.snapDistance = options.snapDistance ?? 3.5;
    this.names = options.names ?? ['Clause Parameterizer', 'Escrow Preview'];
    this.storage = options.storage === undefined ? getDefaultStorage() : options.storage;
    this.storageKey = options.storageKey ?? STORAGE_KEY;
    this.onChange = options.onChange ?? null;

    const initialRatio = Number(options.ratio ?? 50);
    this.ratio = Number.isFinite(initialRatio) ? round1(clamp(initialRatio, this.min, this.max)) : 50;
    this.orientation = ORIENTATIONS.includes(options.orientation) ? options.orientation : 'horizontal';
    this.collapsed = null;
    this.compact = false;
    this.dragging = false;
  }

  get activeOrientation() {
    return this.compact ? 'vertical' : this.orientation;
  }

  get visibleRatio() {
    if (this.collapsed === 'first') return 0;
    if (this.collapsed === 'second') return 100;
    return this.ratio;
  }

  setRatio(percentage, { snap = false } = {}) {
    if (percentage === null || percentage === '' || typeof percentage === 'boolean') return this.ratio;
    const value = Number(percentage);
    if (!Number.isFinite(value)) return this.ratio;
    let next = clamp(value, this.min, this.max);
    if (snap) {
      next = clamp(snapToPoint(next, this.snapPoints, this.snapDistance), this.min, this.max);
    }
    this.ratio = round1(next);
    this.collapsed = null;
    this.render();
    return this.ratio;
  }

  toggleOrientation() {
    this.orientation = this.orientation === 'horizontal' ? 'vertical' : 'horizontal';
    this.render();
    return this.orientation;
  }

  collapse(which) {
    if (which !== 'first' && which !== 'second') return this.collapsed;
    this.collapsed = this.collapsed === which ? null : which;
    this.render();
    return this.collapsed;
  }

  setCompact(compact) {
    this.compact = Boolean(compact);
    this.render();
  }

  reset() {
    this.ratio = 50;
    this.collapsed = null;
    this.render();
    return this.ratio;
  }

  handleKey(key, { shift = false } = {}) {
    const delta = shift ? this.bigStep : this.step;
    if (key === 'ArrowLeft' || key === 'ArrowUp') this.setRatio(this.visibleRatio - delta);
    else if (key === 'ArrowRight' || key === 'ArrowDown') this.setRatio(this.visibleRatio + delta);
    else if (key === 'Home') this.setRatio(this.min);
    else if (key === 'End') this.setRatio(this.max);
    else if (key === 'Enter') this.collapse(this.collapsed ?? 'first');
    else return false;
    return true;
  }

  initDrag(handle) {
    if (!handle) return this;
    this.handle = handle;
    handle.setAttribute('role', 'separator');
    handle.setAttribute('tabindex', '0');
    handle.setAttribute('aria-valuemin', '0');
    handle.setAttribute('aria-valuemax', '100');

    const endDrag = () => {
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
      if (!this.dragging || !this.container) return;
      const rect = this.container.getBoundingClientRect();
      const rawRatio = pointerToRatio({ x: event.clientX, y: event.clientY }, rect, this.activeOrientation);
      this.setRatio(rawRatio, { snap: !event.shiftKey });
    });

    handle.addEventListener('pointerup', endDrag);
    handle.addEventListener('pointercancel', endDrag);
    handle.addEventListener('lostpointercapture', endDrag);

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

    this.render();
    return this;
  }

  saveLayoutState() {
    if (!this.storage) return false;
    try {
      const payload = {
        ratio: this.ratio,
        orientation: this.orientation,
        collapsed: this.collapsed,
      };
      this.storage.setItem(this.storageKey, JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  loadLayoutState() {
    if (!this.storage) return false;
    let parsed;
    try {
      parsed = JSON.parse(this.storage.getItem(this.storageKey));
    } catch {
      return false;
    }
    if (!parsed || typeof parsed !== 'object') return false;
    if (typeof parsed.ratio === 'number' && Number.isFinite(parsed.ratio)) {
      this.ratio = round1(clamp(parsed.ratio, this.min, this.max));
    }
    if (ORIENTATIONS.includes(parsed.orientation)) {
      this.orientation = parsed.orientation;
    }
    this.collapsed = parsed.collapsed === 'first' || parsed.collapsed === 'second' ? parsed.collapsed : null;
    this.render();
    return true;
  }

  render() {
    const shown = this.visibleRatio;
    if (this.container) {
      this.container.style.setProperty('--split-ratio', String(shown));
      this.container.dataset.orientation = this.activeOrientation;
      this.container.dataset.collapsed = this.collapsed ?? 'none';
      this.container.querySelectorAll('[data-pane]').forEach((pane) => {
        pane.inert = pane.dataset.pane === this.collapsed;
      });
    }
    if (this.handle) {
      const firstPct = Math.round(shown);
      this.handle.setAttribute('aria-valuenow', String(firstPct));
      this.handle.setAttribute('aria-valuetext', `${this.names[0]} ${firstPct}%, ${this.names[1]} ${100 - firstPct}%`);
      this.handle.setAttribute('aria-orientation', this.activeOrientation === 'horizontal' ? 'vertical' : 'horizontal');
    }
    this.onChange?.(this);
  }
}

export const CONTRACT_TEMPLATES = [
  {
    id: 'milestone-escrow',
    code: 'LEX-2026-01',
    name: 'Software Milestone Escrow',
    partyA: 'Vanguard Labs LLC',
    partyB: 'Aether Smart Audit',
    disputeDays: 14,
    quorum: '2-of-3',
    clauses: [
      {
        code: 'CL-01',
        title: 'Escrow Funding & Lock',
        weight: 'Mandatory',
        body: '{{partyA}} deposits the full milestone allocation into the LEX-ESCROW smart vault prior to sprint initiation. Funds remain cryptographically locked in favor of {{partyB}} until milestone hash verification.',
      },
      {
        code: 'CL-02',
        title: 'Acceptance & Quorum Sign-Off',
        weight: 'Quorum',
        body: 'Disbursement requires {{quorum}} cryptographic signatures following deliverable attestation. Silent review beyond {{disputeDays}} calendar days triggers automated timelock release.',
      },
      {
        code: 'CL-03',
        title: 'Arbitration & Cure Window',
        weight: 'Protective',
        body: 'If {{partyA}} raises a formal defect notice within {{disputeDays}} days, {{partyB}} receives a matching cure period before escrow state freezes for arbitrator resolution.',
      },
    ],
    milestones: [
      { id: 'm1', title: 'M1: Architecture & Threat Model', amount: 12000, approved: true },
      { id: 'm2', title: 'M2: Core Escrow Vault Contracts', amount: 24000, approved: true },
      { id: 'm3', title: 'M3: Formal Verification & Mainnet', amount: 18000, approved: false },
    ],
  },
  {
    id: 'ip-license',
    code: 'LEX-2026-08',
    name: 'Enterprise IP & Royalty Split',
    partyA: 'Helios BioCompute',
    partyB: 'Meridian IP Trust',
    disputeDays: 21,
    quorum: '2-of-2',
    clauses: [
      {
        code: 'CL-01',
        title: 'Grant of Commercial License',
        weight: 'Core',
        body: '{{partyB}} grants {{partyA}} a non-exclusive production license conditioned on continuous compliance with automated royalty routing.',
      },
      {
        code: 'CL-02',
        title: 'Royalty Waterfall Execution',
        weight: 'Financial',
        body: 'Settlement batches clear under a {{quorum}} multisig policy. Any reconciliation challenge must be filed within {{disputeDays}} days of epoch finalization.',
      },
    ],
    milestones: [
      { id: 'm4', title: 'Tranche 1: SDK Escrow Retainer', amount: 15000, approved: true },
      { id: 'm5', title: 'Tranche 2: Q3 Royalty Settlement', amount: 30000, approved: false },
    ],
  },
];

/**
 * Interpolates template placeholders (`{{partyA}}`, `{{partyB}}`, `{{disputeDays}}`, `{{quorum}}`).
 */
export function renderClauseText(templateText, params) {
  return String(templateText).replace(/\{\{(\w+)\}\}/g, (_, key) => {
    const value = params?.[key];
    return value !== undefined && value !== '' ? String(value) : `[${key}]`;
  });
}

/**
 * Summarizes total, unlocked, and remaining escrow amounts across contract milestones.
 */
export function summarizeEscrowMilestones(milestones) {
  if (!Array.isArray(milestones) || milestones.length === 0) {
    return { total: 0, unlocked: 0, remaining: 0, percentComplete: 0 };
  }
  let total = 0;
  let unlocked = 0;
  for (const item of milestones) {
    const amount = Math.max(0, Number(item.amount) || 0);
    total += amount;
    if (item.approved) unlocked += amount;
  }
  const remaining = Math.max(0, total - unlocked);
  const percentComplete = total > 0 ? Math.round((unlocked / total) * 100) : 0;
  return { total, unlocked, remaining, percentComplete };
}

function formatUsd(amount) {
  return `$${Number(amount || 0).toLocaleString('en-US')}`;
}

function initPage() {
  const $ = (id) => document.getElementById(id);
  const container = $('split');
  if (!container) return;

  const narrowMedia = globalThis.matchMedia?.('(max-width: 760px)');
  const say = (msg) => {
    $('status').textContent = msg;
  };

  const syncToolbar = (split) => {
    const first = Math.round(split.visibleRatio);
    $('readout').textContent = `${first} / ${100 - first}`;
    $('orientation').setAttribute('aria-checked', String(split.activeOrientation === 'vertical'));
    $('orientation').disabled = split.compact;
    $('narrow-note').hidden = !split.compact;
    $('toggle-first').setAttribute('aria-pressed', String(split.collapsed === 'first'));
    $('toggle-first').textContent = split.collapsed === 'first' ? 'Show clauses' : 'Hide clauses';
    $('toggle-second').setAttribute('aria-pressed', String(split.collapsed === 'second'));
    $('toggle-second').textContent = split.collapsed === 'second' ? 'Show preview' : 'Hide preview';

    document.querySelectorAll('.snap-btn').forEach((btn) => {
      const target = Number(btn.dataset.ratio);
      btn.classList.toggle('is-active', split.collapsed === null && Math.abs(split.ratio - target) < 0.6);
    });
  };

  const split = new LegalSmartContractsSplitPane(container, {
    names: ['Clause Parameterizer', 'Escrow Preview'],
    onChange: syncToolbar,
  });

  split.loadLayoutState();
  split.setCompact(Boolean(narrowMedia?.matches));
  split.initDrag($('gutter'));
  narrowMedia?.addEventListener?.('change', () => split.setCompact(narrowMedia.matches));

  $('orientation').addEventListener('click', () => {
    split.toggleOrientation();
    split.saveLayoutState();
    say(split.orientation === 'vertical' ? 'Orientation switched to vertical stack.' : 'Orientation switched to horizontal split.');
  });

  $('reset').addEventListener('click', () => {
    split.reset();
    split.saveLayoutState();
    say('Split ratio reset to 50 / 50.');
  });

  document.querySelectorAll('.snap-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = Number(btn.dataset.ratio);
      split.setRatio(target);
      split.saveLayoutState();
      say(`Split snapped to ${Math.round(split.ratio)}% / ${100 - Math.round(split.ratio)}%.`);
    });
  });

  [
    ['toggle-first', 'first', 'Clause parameterizer'],
    ['toggle-second', 'second', 'Escrow preview'],
  ].forEach(([id, which, label]) => {
    $(id).addEventListener('click', () => {
      const hidden = split.collapse(which) === which;
      split.saveLayoutState();
      say(`${label} panel ${hidden ? 'collapsed' : 'expanded'}.`);
    });
  });

  // Contract templates & live dual-view state
  const templates = CONTRACT_TEMPLATES.map((tpl) => ({
    ...tpl,
    clauses: tpl.clauses.map((c) => ({ ...c })),
    milestones: tpl.milestones.map((m) => ({ ...m })),
  }));

  let activeTemplate = templates[0];
  let activeClauseCode = activeTemplate.clauses[0].code;

  const templateSelect = $('template-select');
  templates.forEach((tpl) => templateSelect.append(new Option(tpl.name, tpl.id)));

  const syncParamInputs = () => {
    $('param-party-a').value = activeTemplate.partyA;
    $('param-party-b').value = activeTemplate.partyB;
    $('param-dispute-days').value = String(activeTemplate.disputeDays);
    $('param-quorum').value = activeTemplate.quorum;
    $('contract-id-badge').textContent = activeTemplate.code;
  };

  const renderClauses = () => {
    const items = activeTemplate.clauses.map((clause) => {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'clause-btn';
      btn.dataset.code = clause.code;
      btn.setAttribute('aria-pressed', String(clause.code === activeClauseCode));

      const code = document.createElement('span');
      code.className = 'clause-code';
      code.textContent = clause.code;

      const title = document.createElement('span');
      title.className = 'clause-name';
      title.textContent = clause.title;

      const weight = document.createElement('span');
      weight.className = 'clause-weight';
      weight.textContent = clause.weight;

      btn.append(code, title, weight);
      li.append(btn);
      return li;
    });
    $('clause-list').replaceChildren(...items);
  };

  const renderPreview = () => {
    const clause = activeTemplate.clauses.find((c) => c.code === activeClauseCode) ?? activeTemplate.clauses[0];
    $('preview-clause-code').textContent = clause.code;
    $('preview-clause-title').textContent = clause.title;
    $('preview-quorum-badge').textContent = `${activeTemplate.quorum} Quorum`;
    $('preview-clause-body').textContent = renderClauseText(clause.body, {
      partyA: activeTemplate.partyA,
      partyB: activeTemplate.partyB,
      disputeDays: activeTemplate.disputeDays,
      quorum: activeTemplate.quorum,
    });

    const summary = summarizeEscrowMilestones(activeTemplate.milestones);
    $('escrow-progress-text').textContent = `${summary.percentComplete}% Released`;
    $('escrow-progress-fill').style.width = `${summary.percentComplete}%`;
    $('metric-total').textContent = formatUsd(summary.total);
    $('metric-unlocked').textContent = formatUsd(summary.unlocked);
    $('metric-remaining').textContent = formatUsd(summary.remaining);

    const milestoneNodes = activeTemplate.milestones.map((ms) => {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'milestone-btn';
      btn.dataset.id = ms.id;
      btn.setAttribute('aria-pressed', String(ms.approved));

      const title = document.createElement('span');
      title.className = 'milestone-title';
      title.textContent = `${ms.approved ? '✓ ' : ''}${ms.title}`;

      const amount = document.createElement('span');
      amount.className = 'milestone-amount';
      amount.textContent = `${formatUsd(ms.amount)} · ${ms.approved ? 'Released' : 'Locked'}`;

      btn.append(title, amount);
      li.append(btn);
      return li;
    });
    $('milestone-list').replaceChildren(...milestoneNodes);
  };

  templateSelect.addEventListener('change', () => {
    const found = templates.find((t) => t.id === templateSelect.value);
    if (!found) return;
    activeTemplate = found;
    activeClauseCode = activeTemplate.clauses[0].code;
    syncParamInputs();
    renderClauses();
    renderPreview();
    say(`Loaded contract template: ${activeTemplate.name}.`);
  });

  ['param-party-a', 'param-party-b', 'param-dispute-days', 'param-quorum'].forEach((id) => {
    $(id).addEventListener('input', () => {
      activeTemplate.partyA = $('param-party-a').value.trim() || 'Party A';
      activeTemplate.partyB = $('param-party-b').value.trim() || 'Party B';
      const days = Number($('param-dispute-days').value);
      activeTemplate.disputeDays = Number.isFinite(days) && days >= 1 ? Math.min(90, Math.round(days)) : 14;
      activeTemplate.quorum = $('param-quorum').value;
      renderPreview();
    });
  });

  $('clause-list').addEventListener('click', (event) => {
    const btn = event.target.closest('.clause-btn');
    if (!btn) return;
    activeClauseCode = btn.dataset.code;
    renderClauses();
    renderPreview();
  });

  $('milestone-list').addEventListener('click', (event) => {
    const btn = event.target.closest('.milestone-btn');
    if (!btn) return;
    const target = activeTemplate.milestones.find((m) => m.id === btn.dataset.id);
    if (!target) return;
    target.approved = !target.approved;
    renderPreview();
    say(`${target.title} marked ${target.approved ? 'released' : 'locked'}.`);
  });

  syncParamInputs();
  renderClauses();
  renderPreview();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initPage);
  } else {
    initPage();
  }
}

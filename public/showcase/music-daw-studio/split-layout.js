/**
 * BEAT-FORGE // Interactive Split-Pane Resizer & Dual-View Dock
 * Isolated Showcase Module for Music DAW Studio
 */

export const STORAGE_KEY = 'music-daw-studio.split-layout.v1';
export const ORIENTATIONS = ['horizontal', 'vertical'];
export const PANES = ['first', 'second'];
export const SNAP_POINTS = [25, 30, 50, 70, 75];

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const round2 = (value) => Math.round(value * 100) / 100;

/**
 * Snaps a ratio to the nearest snap point when within `threshold` percentage points.
 */
export function snapRatio(value, points = SNAP_POINTS, threshold = 3) {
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

/**
 * Converts pointer coordinates inside the dock content box into a 0-100 ratio along the active axis.
 */
export function pointerToRatio(clientX, clientY, rect, orientation = 'horizontal') {
  const gutter = rect?.gutter || 0;
  const axisSize = (orientation === 'vertical' ? rect?.height : rect?.width) - gutter;
  if (!(axisSize > 0)) return 50;
  const offset = (orientation === 'vertical' ? clientY - rect.top : clientX - rect.left) - gutter / 2;
  return (offset / axisSize) * 100;
}

function getDefaultStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * Interactive split-pane controller with pointer dragging, ratio snapping,
 * orientation toggling, collapsible panels, keyboard navigation, and state persistence.
 */
export class MusicDawStudioSplitPane {
  constructor(container = null, options = {}) {
    this.container = container;
    this.handle = null;
    this.min = options.min ?? 15;
    this.max = options.max ?? 85;
    this.step = options.step ?? 5;
    this.fineStep = options.fineStep ?? 1;
    this.snapPoints = options.snapPoints ?? SNAP_POINTS;
    this.snapThreshold = options.snapThreshold ?? 3;
    this.labels = options.labels ?? { first: 'Pattern Rack', second: 'Master Mixer' };
    this.storage = options.storage === undefined ? getDefaultStorage() : options.storage;
    this.storageKey = options.storageKey ?? STORAGE_KEY;
    this.onChange = options.onChange ?? null;

    const initialRatio = Number(options.ratio ?? 50);
    this.ratio = Number.isFinite(initialRatio) ? round2(clamp(initialRatio, this.min, this.max)) : 50;
    this.orientation = ORIENTATIONS.includes(options.orientation) ? options.orientation : 'horizontal';
    this.collapsed = null;
    this.forceStacked = false;
    this.dragging = false;
  }

  get effectiveOrientation() {
    return this.forceStacked ? 'vertical' : this.orientation;
  }

  get valueNow() {
    if (this.collapsed === 'first') return 0;
    if (this.collapsed === 'second') return 100;
    return Math.round(this.ratio);
  }

  setRatio(percentage, { snap = false } = {}) {
    if (percentage === null || percentage === '' || typeof percentage === 'boolean') return this.ratio;
    const value = Number(percentage);
    if (!Number.isFinite(value)) return this.ratio;
    let next = clamp(value, this.min, this.max);
    if (snap) {
      next = clamp(snapRatio(next, this.snapPoints, this.snapThreshold), this.min, this.max);
    }
    this.ratio = round2(next);
    this.collapsed = null;
    this.apply();
    return this.ratio;
  }

  toggleOrientation(force) {
    this.orientation = ORIENTATIONS.includes(force)
      ? force
      : this.orientation === 'horizontal'
        ? 'vertical'
        : 'horizontal';
    this.apply();
    return this.orientation;
  }

  collapse(pane) {
    this.collapsed = PANES.includes(pane) ? pane : null;
    this.apply();
    return this.collapsed;
  }

  toggleCollapse(pane) {
    if (!PANES.includes(pane)) return this.collapsed;
    return this.collapse(this.collapsed === pane ? null : pane);
  }

  reset() {
    this.ratio = 50;
    this.orientation = 'horizontal';
    this.collapsed = null;
    this.apply();
    return this.ratio;
  }

  handleKey(key, { shift = false } = {}) {
    const amount = shift ? this.fineStep : this.step;
    const start = this.collapsed ? this.valueNow : this.ratio;
    switch (key) {
      case 'ArrowLeft':
      case 'ArrowUp':
        this.setRatio(Math.max(this.min, start - amount));
        return true;
      case 'ArrowRight':
      case 'ArrowDown':
        this.setRatio(Math.min(this.max, start + amount));
        return true;
      case 'Home':
        this.setRatio(this.min);
        return true;
      case 'End':
        this.setRatio(this.max);
        return true;
      case 'Enter':
        this.toggleCollapse('first');
        return true;
      default:
        return false;
    }
  }

  /**
   * Binds pointer drag, keyboard, and double-click listeners to the splitter handle.
   * Returns a cleanup function that detaches all registered listeners.
   */
  initDrag(handle) {
    if (!handle) return () => {};
    this.handle = handle;
    handle.setAttribute('role', 'separator');
    handle.setAttribute('tabindex', '0');
    handle.setAttribute('aria-valuemin', '0');
    handle.setAttribute('aria-valuemax', '100');

    let pointerId = null;

    const moveTo = (event) => {
      const rect = this.trackRect();
      if (!rect) return;
      const nextRatio = pointerToRatio(event.clientX, event.clientY, rect, this.effectiveOrientation);
      this.setRatio(nextRatio, { snap: !event.shiftKey });
    };

    const onDown = (event) => {
      if (event.button !== undefined && event.button !== 0) return;
      event.preventDefault();
      pointerId = event.pointerId;
      handle.setPointerCapture?.(pointerId);
      handle.focus?.();
      this.dragging = true;
      this.apply();
    };

    const onMove = (event) => {
      if (this.dragging && event.pointerId === pointerId) moveTo(event);
    };

    const onUp = (event) => {
      if (!this.dragging) return;
      if (event.pointerId !== undefined && pointerId !== null && event.pointerId !== pointerId) return;
      handle.releasePointerCapture?.(pointerId);
      pointerId = null;
      this.dragging = false;
      this.apply();
      this.saveLayoutState();
    };

    const onKey = (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (this.handleKey(event.key, { shift: event.shiftKey })) {
        event.preventDefault();
        this.saveLayoutState();
      }
    };

    const onDoubleClick = () => {
      this.setRatio(50);
      this.saveLayoutState();
    };

    handle.addEventListener('pointerdown', onDown);
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onUp);
    handle.addEventListener('lostpointercapture', onUp);
    handle.addEventListener('keydown', onKey);
    handle.addEventListener('dblclick', onDoubleClick);
    this.apply();

    return () => {
      handle.removeEventListener('pointerdown', onDown);
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
      handle.removeEventListener('pointercancel', onUp);
      handle.removeEventListener('lostpointercapture', onUp);
      handle.removeEventListener('keydown', onKey);
      handle.removeEventListener('dblclick', onDoubleClick);
    };
  }

  trackRect() {
    const box = this.container?.getBoundingClientRect?.();
    if (!box) return null;
    const style =
      this.container.nodeType === 1 && typeof getComputedStyle === 'function'
        ? getComputedStyle(this.container)
        : null;
    const pad = (side) => (style ? parseFloat(style[`padding${side}`]) || 0 : 0);
    const bar = this.handle?.getBoundingClientRect?.();
    return {
      left: box.left + pad('Left'),
      top: box.top + pad('Top'),
      width: box.width - pad('Left') - pad('Right'),
      height: box.height - pad('Top') - pad('Bottom'),
      gutter: bar ? (this.effectiveOrientation === 'vertical' ? bar.height : bar.width) : 0,
    };
  }

  saveLayoutState() {
    const state = {
      ratio: this.ratio,
      orientation: this.orientation,
      collapsed: this.collapsed,
    };
    try {
      if (!this.storage) return state;
      this.storage.setItem(this.storageKey, JSON.stringify(state));
      return state;
    } catch {
      return null;
    }
  }

  loadLayoutState() {
    let saved;
    try {
      saved = JSON.parse(this.storage?.getItem(this.storageKey) ?? 'null');
    } catch {
      return false;
    }
    if (!saved || typeof saved !== 'object') return false;

    let applied = false;
    if (typeof saved.ratio === 'number' && Number.isFinite(saved.ratio)) {
      this.ratio = round2(clamp(saved.ratio, this.min, this.max));
      applied = true;
    }
    if (ORIENTATIONS.includes(saved.orientation)) {
      this.orientation = saved.orientation;
      applied = true;
    }
    if (saved.collapsed === null || PANES.includes(saved.collapsed)) {
      this.collapsed = saved.collapsed;
      applied = true;
    }
    this.apply();
    return applied;
  }

  describe() {
    if (this.collapsed === 'first') return `${this.labels.first} hidden`;
    if (this.collapsed === 'second') return `${this.labels.second} hidden`;
    const first = Math.round(this.ratio);
    return `${this.labels.first} ${first}%, ${this.labels.second} ${100 - first}%`;
  }

  apply() {
    const orientation = this.effectiveOrientation;
    if (this.handle) {
      this.handle.setAttribute('aria-valuenow', String(this.valueNow));
      this.handle.setAttribute('aria-valuetext', this.describe());
      this.handle.setAttribute('aria-orientation', orientation === 'horizontal' ? 'vertical' : 'horizontal');
    }

    const box = this.container;
    if (box) {
      const first = this.collapsed === 'first' ? 0 : this.collapsed === 'second' ? 100 : this.ratio;
      box.style.setProperty('--first', String(first));
      box.style.setProperty('--second', String(100 - first));
      box.dataset.orientation = orientation;
      box.dataset.collapsed = this.collapsed ?? 'none';
      box.classList.toggle('is-dragging', this.dragging);

      const panes = box.querySelectorAll?.('[data-pane]') ?? [];
      panes.forEach((pane) => {
        const isCollapsed = pane.dataset?.pane === this.collapsed;
        if (typeof pane.toggleAttribute === 'function') {
          pane.toggleAttribute('inert', isCollapsed);
        } else {
          pane.inert = isCollapsed;
        }
        if (pane.dataset) {
          pane.dataset.collapsed = String(isCollapsed);
        }
      });
    }

    this.onChange?.(this);
  }
}

export const DAW_PRESETS = [
  {
    id: 'midnight-synthwave',
    name: 'Midnight Synthwave',
    bpm: 124,
    swing: 12,
    filter: 'Warm Lowpass',
    notes: 'Analog kick and sub bass anchor the groove while polyphonic sawtooth stabs drive the upper harmonic bus.',
    tracks: [
      { id: 'kick', name: 'Analog Kick', freqHz: 55, gain: 0.92, muted: false, solo: false, steps: [1, 0, 0, 0, 1, 0, 0, 0] },
      { id: 'snare', name: 'Gated Snare', freqHz: 210, gain: 0.84, muted: false, solo: false, steps: [0, 0, 1, 0, 0, 0, 1, 0] },
      { id: 'hat', name: 'Crisp Hi-Hat', freqHz: 6800, gain: 0.65, muted: false, solo: false, steps: [1, 1, 1, 1, 1, 1, 1, 1] },
      { id: 'synth', name: 'Poly Arp Lead', freqHz: 440, gain: 0.78, muted: false, solo: false, steps: [1, 0, 1, 1, 0, 1, 0, 1] },
    ],
  },
  {
    id: 'liquid-dnb',
    name: 'Liquid Drum & Bass',
    bpm: 172,
    swing: 6,
    filter: 'Crystal Highshelf',
    notes: 'Fast 172 BPM breakbeat cadence with tight sub-bass sustain and airy chord hits.',
    tracks: [
      { id: 'kick', name: 'Tight Punch Kick', freqHz: 62, gain: 0.9, muted: false, solo: false, steps: [1, 0, 0, 1, 0, 0, 1, 0] },
      { id: 'snare', name: 'Snap Break Snare', freqHz: 240, gain: 0.88, muted: false, solo: false, steps: [0, 0, 1, 0, 0, 1, 0, 0] },
      { id: 'hat', name: 'Shaker Ride', freqHz: 7400, gain: 0.72, muted: false, solo: false, steps: [1, 1, 0, 1, 1, 0, 1, 1] },
      { id: 'pad', name: 'FM Rhodes Pad', freqHz: 523.25, gain: 0.7, muted: false, solo: false, steps: [1, 0, 0, 0, 1, 0, 1, 0] },
    ],
  },
];

/**
 * Calculates the duration of a single 4/4 bar in milliseconds from BPM.
 */
export function calculateBarDurationMs(bpm) {
  const safeBpm = clamp(Number(bpm) || 120, 40, 240);
  return Math.round((60000 / safeBpm) * 4);
}

/**
 * Computes per-channel and master bus telemetry from track patterns, mute/solo state, and tempo.
 */
export function computeMixTelemetry(tracks, bpm = 120, swing = 0) {
  const list = Array.isArray(tracks) ? tracks : [];
  const hasSolo = list.some((track) => Boolean(track.solo));

  let activeChannels = 0;
  let totalTriggers = 0;
  let peakLoad = 0;

  const channelLevels = list.map((track) => {
    const audible = hasSolo ? Boolean(track.solo) : !track.muted;
    const hits = Array.isArray(track.steps) ? track.steps.filter(Boolean).length : 0;
    const totalSteps = Array.isArray(track.steps) && track.steps.length > 0 ? track.steps.length : 8;
    const gain = clamp(Number(track.gain ?? 0.8), 0, 1);
    const level = audible ? Math.round((hits / totalSteps) * gain * 100) : 0;
    if (audible && hits > 0) activeChannels += 1;
    if (audible) totalTriggers += hits;
    peakLoad = Math.max(peakLoad, level);
    return { id: track.id, name: track.name, audible, hits, level };
  });

  const swingBoost = Math.round(clamp(Number(swing) || 0, 0, 50) * 0.12);
  const masterLoad = clamp(
    Math.round(
      (channelLevels.reduce((sum, ch) => sum + ch.level, 0) / Math.max(1, list.length)) + swingBoost
    ),
    0,
    100
  );
  const headroomDb = round2(-18 + (100 - masterLoad) * 0.16);

  return {
    barDurationMs: calculateBarDurationMs(bpm),
    activeChannels,
    totalChannels: list.length,
    totalTriggers,
    peakLoad,
    masterLoad,
    headroomDb,
    channelLevels,
  };
}

function initDock() {
  const $ = (id) => document.getElementById(id);
  const container = $('split');
  if (!container) return;

  const narrowMedia = globalThis.matchMedia?.('(max-width: 760px)');
  const say = (msg) => {
    $('status').textContent = msg;
  };

  const syncToolbar = (split) => {
    const first = Math.round(split.valueNow);
    $('readout').textContent = `${first} / ${100 - first}`;
    $('orientation').setAttribute('aria-checked', String(split.effectiveOrientation === 'vertical'));
    $('orientation').disabled = split.forceStacked;
    $('narrow-note').hidden = !split.forceStacked;
    $('toggle-first').setAttribute('aria-pressed', String(split.collapsed === 'first'));
    $('toggle-first').textContent = split.collapsed === 'first' ? 'Show rack' : 'Hide rack';
    $('toggle-second').setAttribute('aria-pressed', String(split.collapsed === 'second'));
    $('toggle-second').textContent = split.collapsed === 'second' ? 'Show mixer' : 'Hide mixer';

    document.querySelectorAll('.snap-btn').forEach((btn) => {
      const target = Number(btn.dataset.ratio);
      btn.classList.toggle('is-active', split.collapsed === null && Math.abs(split.ratio - target) < 0.6);
    });
  };

  const split = new MusicDawStudioSplitPane(container, {
    labels: { first: 'Pattern Rack', second: 'Master Mixer' },
    onChange: syncToolbar,
  });

  split.loadLayoutState();
  split.forceStacked = Boolean(narrowMedia?.matches);
  split.initDrag($('gutter'));
  narrowMedia?.addEventListener?.('change', () => {
    split.forceStacked = narrowMedia.matches;
    split.apply();
  });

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
    ['toggle-first', 'first', 'Pattern rack'],
    ['toggle-second', 'second', 'Master mixer'],
  ].forEach(([id, pane, label]) => {
    $(id).addEventListener('click', () => {
      const hidden = split.toggleCollapse(pane) === pane;
      split.saveLayoutState();
      say(`${label} panel ${hidden ? 'collapsed' : 'expanded'}.`);
    });
  });

  // DAW Session Dual-View State
  const presets = DAW_PRESETS.map((preset) => ({
    ...preset,
    tracks: preset.tracks.map((track) => ({ ...track, steps: [...track.steps] })),
  }));
  let activePreset = presets[0];

  const presetSelect = $('preset-select');
  presets.forEach((preset) => presetSelect.append(new Option(preset.name, preset.id)));

  const syncTransportInputs = () => {
    $('daw-bpm').value = String(activePreset.bpm);
    $('daw-swing').value = String(activePreset.swing);
    $('daw-filter').value = activePreset.filter;
  };

  const renderTrackRack = () => {
    const items = activePreset.tracks.map((track) => {
      const li = document.createElement('li');
      li.className = `track-row${track.muted ? ' is-muted' : ''}`;

      const head = document.createElement('div');
      head.className = 'track-row-head';

      const info = document.createElement('div');
      info.className = 'track-info';
      const dot = document.createElement('span');
      dot.className = 'track-dot';
      const name = document.createElement('span');
      name.className = 'track-name';
      name.textContent = track.name;
      const freq = document.createElement('span');
      freq.className = 'track-freq';
      freq.textContent = `${track.freqHz} Hz`;
      info.append(dot, name, freq);

      const actions = document.createElement('div');
      actions.className = 'track-actions';
      const muteBtn = document.createElement('button');
      muteBtn.type = 'button';
      muteBtn.className = 'mini-btn';
      muteBtn.dataset.kind = 'mute';
      muteBtn.dataset.track = track.id;
      muteBtn.setAttribute('aria-pressed', String(track.muted));
      muteBtn.textContent = 'M';

      const soloBtn = document.createElement('button');
      soloBtn.type = 'button';
      soloBtn.className = 'mini-btn';
      soloBtn.dataset.kind = 'solo';
      soloBtn.dataset.track = track.id;
      soloBtn.setAttribute('aria-pressed', String(track.solo));
      soloBtn.textContent = 'S';
      actions.append(muteBtn, soloBtn);

      head.append(info, actions);

      const grid = document.createElement('div');
      grid.className = 'step-grid';
      track.steps.forEach((active, idx) => {
        const pad = document.createElement('button');
        pad.type = 'button';
        pad.className = 'step-pad';
        pad.dataset.track = track.id;
        pad.dataset.step = String(idx);
        pad.setAttribute('aria-pressed', String(Boolean(active)));
        pad.textContent = String(idx + 1);
        grid.append(pad);
      });

      li.append(head, grid);
      return li;
    });
    $('track-list').replaceChildren(...items);
  };

  const renderMixerPreview = () => {
    const telemetry = computeMixTelemetry(activePreset.tracks, activePreset.bpm, activePreset.swing);
    $('session-code-badge').textContent = `DAW-${activePreset.bpm}BPM`;
    $('preview-filter-badge').textContent = activePreset.filter;
    $('preview-headroom-badge').textContent = `${telemetry.headroomDb.toFixed(1)} dBFS`;
    $('preview-session-title').textContent = activePreset.name;
    $('preview-session-notes').textContent = activePreset.notes;

    $('active-channels-text').textContent = `${telemetry.activeChannels} / ${telemetry.totalChannels} Active`;
    $('master-meter-fill').style.width = `${telemetry.masterLoad}%`;
    $('metric-bar-ms').textContent = `${telemetry.barDurationMs} ms`;
    $('metric-triggers').textContent = String(telemetry.totalTriggers);
    $('metric-peak').textContent = `${telemetry.peakLoad}%`;

    const meterNodes = telemetry.channelLevels.map((ch) => {
      const li = document.createElement('li');
      li.className = 'bus-meter-row';

      const label = document.createElement('span');
      label.className = 'bus-label';
      label.textContent = ch.name;

      const wrap = document.createElement('div');
      wrap.className = 'bus-bar-wrap';
      const bar = document.createElement('div');
      bar.className = 'bus-bar';
      bar.style.width = `${ch.level}%`;
      wrap.append(bar);

      const pct = document.createElement('span');
      pct.className = 'bus-pct';
      pct.textContent = ch.audible ? `${ch.level}%` : 'MUTE';

      li.append(label, wrap, pct);
      return li;
    });
    $('bus-meter-list').replaceChildren(...meterNodes);
  };

  presetSelect.addEventListener('change', () => {
    const found = presets.find((p) => p.id === presetSelect.value);
    if (!found) return;
    activePreset = found;
    syncTransportInputs();
    renderTrackRack();
    renderMixerPreview();
    say(`Loaded DAW preset: ${activePreset.name}.`);
  });

  $('daw-bpm').addEventListener('input', () => {
    const val = Number($('daw-bpm').value);
    activePreset.bpm = Number.isFinite(val) ? clamp(Math.round(val), 60, 200) : 120;
    renderMixerPreview();
  });

  $('daw-swing').addEventListener('input', () => {
    const val = Number($('daw-swing').value);
    activePreset.swing = Number.isFinite(val) ? clamp(Math.round(val), 0, 50) : 0;
    renderMixerPreview();
  });

  $('daw-filter').addEventListener('change', () => {
    activePreset.filter = $('daw-filter').value;
    renderMixerPreview();
  });

  $('track-list').addEventListener('click', (event) => {
    const stepBtn = event.target.closest('.step-pad');
    if (stepBtn) {
      const track = activePreset.tracks.find((t) => t.id === stepBtn.dataset.track);
      const stepIndex = Number(stepBtn.dataset.step);
      if (!track || !Number.isInteger(stepIndex)) return;
      track.steps[stepIndex] = track.steps[stepIndex] ? 0 : 1;
      renderTrackRack();
      renderMixerPreview();
      return;
    }

    const actionBtn = event.target.closest('.mini-btn');
    if (actionBtn) {
      const track = activePreset.tracks.find((t) => t.id === actionBtn.dataset.track);
      if (!track) return;
      if (actionBtn.dataset.kind === 'mute') track.muted = !track.muted;
      if (actionBtn.dataset.kind === 'solo') track.solo = !track.solo;
      renderTrackRack();
      renderMixerPreview();
    }
  });

  syncTransportInputs();
  renderTrackRack();
  renderMixerPreview();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initDock);
  } else {
    initDock();
  }
}

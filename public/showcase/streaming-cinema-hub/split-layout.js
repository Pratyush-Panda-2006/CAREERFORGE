/**
 * CINE-STREAM // Interactive Split-Pane Resizer & Dual-View Dock
 * Isolated Showcase Module for Streaming Cinema Hub
 */

export const STORAGE_KEY = 'cine-stream-split-layout';
export const ORIENTATIONS = ['horizontal', 'vertical'];
export const SNAP_POINTS = [25, 100 / 3, 50, 200 / 3, 75];
export const MIN_CUE_GAP_SECONDS = 15;

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const round2 = (value) => Math.round(value * 100) / 100;

/**
 * Computes percentage (0-100) along the active split axis from pointer coordinates.
 */
export function ratioFromPointer(clientX, clientY, rect, orientation = 'horizontal') {
  const isHorizontal = orientation === 'horizontal';
  const axisLength = isHorizontal ? rect.width : rect.height;
  if (!(axisLength > 0)) return 50;
  const offset = isHorizontal ? clientX - rect.left : clientY - rect.top;
  return (offset / axisLength) * 100;
}

/**
 * Snaps a ratio to the closest snap point when within `threshold` percentage points.
 */
export function snapRatio(value, points = SNAP_POINTS, threshold = 3) {
  let closest = value;
  let bestGap = threshold;
  for (const point of points) {
    const gap = Math.abs(point - value);
    if (gap <= bestGap) {
      closest = point;
      bestGap = gap;
    }
  }
  return closest;
}

/**
 * Parses "MM:SS" or "H:MM:SS" timestamps into seconds; returns null if invalid.
 */
export function parseTimestamp(text) {
  const match = /^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})$/.exec(String(text).trim());
  if (!match) return null;
  const [, h, m, s] = match;
  const hours = h === undefined ? 0 : Number(h);
  const minutes = Number(m);
  const seconds = Number(s);
  if (seconds > 59 || (h !== undefined && minutes > 59)) return null;
  return hours * 3600 + minutes * 60 + seconds;
}

/**
 * Formats seconds as "M:SS" or "H:MM:SS".
 */
export function formatTimestamp(totalSeconds) {
  const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = String(safe % 60).padStart(2, '0');
  return hours
    ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}`
    : `${String(minutes).padStart(2, '0')}:${seconds}`;
}

/**
 * Parses watch-party cue sheet lines into timestamped cues, screening notes, and timing warnings.
 */
export function parseCueSheet(text, runtimeSeconds) {
  const cues = [];
  const notes = [];
  const warnings = [];

  String(text).split(/\r?\n/).forEach((line) => {
    const match = /^\s*((?:\d{1,2}:)?\d{1,2}:\d{2})\s+[-|:]?\s*(\S.*)$/.exec(line);
    const start = match ? parseTimestamp(match[1]) : null;
    if (match && start !== null) {
      cues.push({ start, title: match[2].trim(), label: match[1] });
    } else if (line.trim()) {
      notes.push(line.trim());
    }
  });

  const runtime = Number.isFinite(runtimeSeconds) && runtimeSeconds > 0 ? runtimeSeconds : null;

  cues.forEach((cue, index) => {
    const next = cues[index + 1];
    const end = next ? next.start : runtime;
    cue.length = end === null ? null : end - cue.start;

    if (index > 0 && cue.start <= cues[index - 1].start) {
      warnings.push(`"${cue.title}" (${cue.label}) must appear after the previous cue.`);
    } else if (runtime !== null && cue.start >= runtime) {
      warnings.push(`"${cue.title}" (${cue.label}) starts at or after feature end.`);
    } else if (cue.length !== null && cue.length >= 0 && cue.length < MIN_CUE_GAP_SECONDS) {
      warnings.push(`"${cue.title}" lasts less than ${MIN_CUE_GAP_SECONDS}s before the next cue.`);
    }
  });

  if (cues.length && cues[0].start !== 0) {
    warnings.unshift('Opening cue should start at 00:00 for watch-party sync.');
  }
  if (runtime === null) {
    warnings.push('Set a valid feature runtime to compute the closing act duration.');
  }

  const words = notes.join(' ').split(/\s+/).filter(Boolean).length;
  return { cues, description: notes.join('\n'), words, warnings };
}

function getDefaultStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * Manages interactive split-pane resizing, orientation toggling, ratio snapping,
 * responsive collapse states, and persistent layout state for Streaming Cinema Hub.
 */
export class StreamingCinemaHubSplitPane {
  constructor(container = null, options = {}) {
    this.container = container;
    this.handle = null;
    this.min = options.min ?? 20;
    this.max = options.max ?? 80;
    this.step = options.step ?? 5;
    this.bigStep = options.bigStep ?? 10;
    this.snapPoints = options.snapPoints ?? SNAP_POINTS;
    this.snapThreshold = options.snapThreshold ?? 3;
    this.labels = options.labels ?? ['Screening Room', 'Watch Party Dock'];
    this.storage = options.storage === undefined ? getDefaultStorage() : options.storage;
    this.storageKey = options.storageKey ?? STORAGE_KEY;
    this.onChange = options.onChange ?? null;

    this.ratio = round2(clamp(Number(options.ratio ?? 50), this.min, this.max));
    this.orientation = ORIENTATIONS.includes(options.orientation) ? options.orientation : 'horizontal';
    this.collapsed = null;
    this.compact = false;
    this.dragging = false;
  }

  get effectiveOrientation() {
    return this.compact ? 'vertical' : this.orientation;
  }

  get shownRatio() {
    if (this.collapsed === 'first') return 0;
    if (this.collapsed === 'second') return 100;
    return this.ratio;
  }

  setRatio(percentage, { snap = false } = {}) {
    const value = Number(percentage);
    if (percentage === null || percentage === '' || !Number.isFinite(value)) {
      return this.ratio;
    }
    let next = clamp(value, this.min, this.max);
    if (snap) {
      next = clamp(snapRatio(next, this.snapPoints, this.snapThreshold), this.min, this.max);
    }
    this.ratio = round2(next);
    this.collapsed = null;
    this.apply();
    return this.ratio;
  }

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

  handleKey(key, { shift = false } = {}) {
    const delta = shift ? this.bigStep : this.step;
    if (key === 'ArrowLeft' || key === 'ArrowUp') this.setRatio(this.shownRatio - delta);
    else if (key === 'ArrowRight' || key === 'ArrowDown') this.setRatio(this.shownRatio + delta);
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

    const finishDrag = () => {
      if (!this.dragging) return;
      this.dragging = false;
      this.container?.classList?.remove('is-dragging');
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
      const rawRatio = ratioFromPointer(event.clientX, event.clientY, rect, this.effectiveOrientation);
      this.setRatio(rawRatio, { snap: !event.shiftKey });
    });

    handle.addEventListener('pointerup', finishDrag);
    handle.addEventListener('pointercancel', finishDrag);
    handle.addEventListener('lostpointercapture', finishDrag);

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
      this.storage.setItem(
        this.storageKey,
        JSON.stringify({
          ratio: this.ratio,
          orientation: this.orientation,
          collapsed: this.collapsed,
        }),
      );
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

    if (Number.isFinite(parsed.ratio)) {
      this.ratio = round2(clamp(parsed.ratio, this.min, this.max));
    }
    if (ORIENTATIONS.includes(parsed.orientation)) {
      this.orientation = parsed.orientation;
    }
    this.collapsed =
      parsed.collapsed === 'first' || parsed.collapsed === 'second' ? parsed.collapsed : null;

    this.apply();
    return true;
  }

  apply() {
    const shown = this.shownRatio;
    if (this.container) {
      this.container.style?.setProperty('--split-ratio', String(shown));
      if (this.container.dataset) {
        this.container.dataset.orientation = this.effectiveOrientation;
        this.container.dataset.collapsed = this.collapsed ?? 'none';
      }
      this.container.querySelectorAll?.('[data-pane]').forEach((pane) => {
        pane.inert = pane.dataset.pane === this.collapsed;
      });
    }

    if (this.handle) {
      const firstPct = Math.round(shown);
      this.handle.setAttribute('aria-valuenow', String(firstPct));
      this.handle.setAttribute(
        'aria-valuetext',
        `${this.labels[0]} ${firstPct}%, ${this.labels[1]} ${100 - firstPct}%`,
      );
      this.handle.setAttribute(
        'aria-orientation',
        this.effectiveOrientation === 'horizontal' ? 'vertical' : 'horizontal',
      );
    }

    this.onChange?.(this);
  }
}

const FILM_PRESETS = {
  'neon-harbor': {
    title: 'Neon Harbor',
    spec: '4K HDR10 • 24fps • 38.4 Mbps',
    runtime: '1:48:00',
    viewers: '1,284 watching',
    drift: '12 ms',
    cues: `Screening Room #402 — Director Q&A follows closing credits.
00:00 Cold Open: Rain over Pier 9
06:45 Harbor Substation Blackout
24:10 Rooftop Reel Transfer
48:30 Intermission & Live Host Commentary
1:12:15 Final Ferry Sequence
1:41:00 End Credits & Audience Poll`,
  },
  'last-projectionist': {
    title: 'The Last Projectionist',
    spec: '4K Dolby Vision • 24fps • 41.2 Mbps',
    runtime: '1:32:00',
    viewers: '942 watching',
    drift: '9 ms',
    cues: `Restoration Screening — 35mm grain profile enabled.
00:00 Booth Warmup & Carbon Arc Ignition
11:20 Matinee Crowd Arrival
33:50 Missing Reel Investigation
58:10 Midnight Double Feature
1:24:00 Final Curtain & Curator Notes`,
  },
  'midnight-kyoto': {
    title: 'Midnight Over Kyoto',
    spec: '4K IMAX Aspect • 24fps • 44.0 Mbps',
    runtime: '2:04:00',
    viewers: '2,105 watching',
    drift: '14 ms',
    cues: `Festival Closing Night — Spatial Atmos mix active.
00:00 Shinkansen Departure in Fog
18:30 Neon Alley Soundscape
45:00 Bamboo Shrine Sequence
1:16:40 Rooftop Storm Climax
1:52:00 Sunrise Epilogue & Credits`,
  },
};

if (typeof document !== 'undefined') {
  const $ = (id) => document.getElementById(id);
  const narrowQuery = globalThis.matchMedia?.('(max-width: 640px)');
  const announce = (msg) => {
    const status = $('status');
    if (status) status.textContent = msg;
  };

  let currentTimeSec = 0;
  let totalRuntimeSec = 6480;
  let playing = false;
  let playTimer = null;

  const syncToolbarAndReadout = (split) => {
    const firstPct = Math.round(split.shownRatio);
    $('readout').textContent = `${firstPct} / ${100 - firstPct}`;
    $('drag-badge').textContent = `${firstPct}%`;

    const isVertical = split.effectiveOrientation === 'vertical';
    const orientationBtn = $('orientation');
    orientationBtn.setAttribute('aria-checked', String(isVertical));
    orientationBtn.disabled = split.compact;
    $('orientation-label').textContent = isVertical ? 'Side-by-side' : 'Vertical stack';
    $('narrow-note').hidden = !split.compact;

    $('toggle-first').setAttribute('aria-pressed', String(split.collapsed === 'first'));
    $('toggle-first').textContent = split.collapsed === 'first' ? 'Show Screening' : 'Hide Screening';
    $('toggle-second').setAttribute('aria-pressed', String(split.collapsed === 'second'));
    $('toggle-second').textContent = split.collapsed === 'second' ? 'Show Watch Party' : 'Hide Watch Party';

    document.querySelectorAll('.snap-btn').forEach((btn) => {
      const target = Number(btn.dataset.snap);
      const isMatch = split.collapsed === null && Math.abs(split.ratio - target) < 0.2;
      btn.classList.toggle('is-active', isMatch);
    });
  };

  const split = new StreamingCinemaHubSplitPane($('split'), {
    labels: ['Screening Room', 'Watch Party Dock'],
    onChange: syncToolbarAndReadout,
  });

  split.loadLayoutState();
  if (narrowQuery) {
    split.setCompact(narrowQuery.matches);
    narrowQuery.addEventListener('change', () => split.setCompact(narrowQuery.matches));
  }
  split.initDrag($('gutter'));

  $('orientation').addEventListener('click', () => {
    split.toggleOrientation();
    split.saveLayoutState();
    announce(`Orientation switched to ${split.orientation}.`);
  });

  $('reset').addEventListener('click', () => {
    split.reset();
    split.saveLayoutState();
    announce('Split layout reset to 50 / 50.');
  });

  [
    ['toggle-first', 'first', 'Screening room'],
    ['toggle-second', 'second', 'Watch party dock'],
  ].forEach(([id, which, label]) => {
    $(id).addEventListener('click', () => {
      const hidden = split.collapse(which) === which;
      split.saveLayoutState();
      announce(`${label} ${hidden ? 'collapsed' : 'restored'}.`);
    });
  });

  document.querySelectorAll('.snap-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ratio = Number(btn.dataset.snap);
      split.setRatio(ratio);
      split.saveLayoutState();
      announce(`Snapped split ratio to ${Math.round(split.ratio)}%.`);
    });
  });

  const updatePlayerDisplay = (cues = []) => {
    const safeTotal = Math.max(1, totalRuntimeSec);
    currentTimeSec = clamp(currentTimeSec, 0, safeTotal);
    $('scrubber').max = String(safeTotal);
    $('scrubber').value = String(currentTimeSec);
    $('timecode-readout').textContent = `${formatTimestamp(currentTimeSec)} / ${formatTimestamp(safeTotal)}`;

    let activeCue = cues[0] ?? null;
    for (const cue of cues) {
      if (cue.start <= currentTimeSec) activeCue = cue;
      else break;
    }

    $('active-cue-banner').textContent = activeCue
      ? `${formatTimestamp(activeCue.start)} — ${activeCue.title}`
      : 'Free screening playback';

    document.querySelectorAll('.cue-item').forEach((item) => {
      const start = Number(item.dataset.start);
      item.classList.toggle('is-current', Boolean(activeCue && start === activeCue.start));
    });
  };

  let latestCues = [];

  const renderCueDock = () => {
    const runtimeText = $('runtime').value.trim();
    const parsedRuntime = parseTimestamp(runtimeText);
    const invalidRuntime = Boolean(runtimeText) && parsedRuntime === null;

    $('runtime-error').hidden = !invalidRuntime;
    $('runtime').setAttribute('aria-invalid', String(invalidRuntime));

    const result = parseCueSheet($('cues').value, parsedRuntime ?? undefined);
    latestCues = result.cues;
    totalRuntimeSec = parsedRuntime ?? Math.max(60, ...result.cues.map((c) => c.start + 60));

    $('stat-cues').textContent = String(result.cues.length);
    $('stat-words').textContent = String(result.words);

    const longest = result.cues.reduce(
      (best, cue) => (cue.length !== null && cue.length > (best?.length ?? -1) ? cue : best),
      null,
    );
    $('stat-longest').textContent = longest ? formatTimestamp(longest.length) : 'n/a';

    const total = parsedRuntime || Math.max(1, ...result.cues.map((c) => c.start));
    $('cue-list').replaceChildren(
      ...result.cues.map((cue) => {
        const li = document.createElement('li');
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'cue-item';
        btn.dataset.start = String(cue.start);

        const time = document.createElement('span');
        time.className = 'cue-time';
        time.textContent = formatTimestamp(cue.start);

        const title = document.createElement('span');
        title.className = 'cue-title';
        title.textContent = cue.title;

        const length = document.createElement('span');
        length.className = 'cue-length';
        length.textContent = cue.length !== null && cue.length > 0 ? formatTimestamp(cue.length) : '';

        const bar = document.createElement('span');
        bar.className = 'cue-bar';
        bar.setAttribute('aria-hidden', 'true');
        bar.style.setProperty('--share', `${clamp(((cue.length ?? 0) / total) * 100, 0, 100)}%`);

        btn.append(time, title, length, bar);
        btn.addEventListener('click', () => {
          currentTimeSec = cue.start;
          updatePlayerDisplay(latestCues);
          announce(`Jumped screening player to ${formatTimestamp(cue.start)}: ${cue.title}`);
        });

        li.appendChild(btn);
        return li;
      }),
    );

    $('no-cues').hidden = result.cues.length > 0;
    $('description').textContent = result.description || 'No screening notes added yet.';
    $('warnings').replaceChildren(
      ...result.warnings.map((msg) => {
        const li = document.createElement('li');
        li.textContent = msg;
        return li;
      }),
    );
    $('warnings-box').hidden = result.warnings.length === 0;
    updatePlayerDisplay(latestCues);
  };

  $('film-select').addEventListener('change', (event) => {
    const preset = FILM_PRESETS[event.target.value];
    if (!preset) return;
    $('film-title').textContent = preset.title;
    $('stream-spec').textContent = preset.spec;
    $('viewer-count').textContent = preset.viewers;
    $('stat-drift').textContent = preset.drift;
    $('runtime').value = preset.runtime;
    $('cues').value = preset.cues;
    currentTimeSec = 0;
    renderCueDock();
    announce(`Loaded screening preset: ${preset.title}.`);
  });

  $('play-toggle').addEventListener('click', () => {
    playing = !playing;
    $('play-toggle').setAttribute('aria-pressed', String(playing));
    $('play-toggle').textContent = playing ? 'Pause' : 'Play';
    if (playing) {
      playTimer = setInterval(() => {
        currentTimeSec = currentTimeSec + 15 >= totalRuntimeSec ? 0 : currentTimeSec + 15;
        updatePlayerDisplay(latestCues);
      }, 1000);
    } else if (playTimer) {
      clearInterval(playTimer);
      playTimer = null;
    }
  });

  $('scrubber').addEventListener('input', (event) => {
    currentTimeSec = Number(event.target.value) || 0;
    updatePlayerDisplay(latestCues);
  });

  $('cues').addEventListener('input', renderCueDock);
  $('runtime').addEventListener('input', renderCueDock);
  renderCueDock();
}

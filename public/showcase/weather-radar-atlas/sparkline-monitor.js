/**
 * ATLAS-METEO - Station pressure barograph (sparkline stream with anomaly highlighter).
 *
 * Everything above the "DOM view" marker is pure: ring buffer, rolling
 * Welford statistics, z-score and MAD scoring, SVG geometry, a seeded demo
 * stream and a throttled announcer. It runs under `node --test` with no DOM.
 */

export const SPARKLINE_PROFILE = {
  brand: 'ATLAS-METEO',
  metric: 'Station pressure',
  unit: 'hPa',
  decimals: 1,
  anomalyWord: 'pressure jump',
  sampleWord: 'Obs',
  marker: 'triangle',
  capacity: 48,
  warmup: 20,
  threshold: 3.5,
  summaryEvery: 10,
  intervalMs: 900,
  view: {
    width: 640,
    height: 220
  },
  stream: {
    seed: 5611,
    base: 1008.4,
    amplitude: 0.3,
    period: 44,
    amplitude2: 0.08,
    period2: 11,
    noise: 0.15,
    floor: 870,
    ceil: 1085,
    spikeRate: 0.01,
    calmSteps: 40,
    spikeSize: 5.2
  },
  notes: {
    high: 'Sharp rise: a gust front or outflow boundary may have just passed the station.',
    low: 'Sharp fall: a squall line or a deepening low may be approaching.'
  },
  phrases: {
    empty: 'Barograph of sea level pressure, no observations yet.',
    chart: 'Barograph of sea level pressure over {count} observations: latest {latest} {unit}, from {min} to {max} {unit}, {flagged}.',
    summary: 'Barograph update: {count} observations, mean {avg} {unit}, latest {latest} {unit}, {flagged} marked.',
    flagged: '{value} {unit}, {score} sigma {side} the recent trend. {note}',
    readout: 'Observation {pos} of {count}: {value} {unit}, {state}, score {score}.',
    readoutHint: 'Tab to the barograph and use Left, Right, Home and End to read single observations.',
    logEmpty: 'No sudden pressure changes marked.',
    alertPrefix: 'Pressure alert.',
    resumed: 'Barograph streaming again.',
    paused: 'Barograph streaming paused.'
  }
};

const EPSILON = 1e-9;
const MAX_SCORE = 99;
const MAD_TO_SIGMA = 1.4826;
const MEAN_ABS_TO_SIGMA = 1.2533;
const REBUILD_EVERY = 500;
export const MODES = ['either', 'both', 'z', 'mad'];

/* ---------- small pure helpers ---------- */

/** Seeded generator (mulberry32): the same seed always gives the same run. */
export function createRng(seed = 1) {
  let a = (Number(seed) >>> 0) || 1;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clampInt(value, min, max, fallback) {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function positive(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function median(sorted) {
  const n = sorted.length;
  if (n === 0) return 0;
  const mid = n >> 1;
  return n % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Deviation over scale, always finite, never NaN, capped at +/-99. */
export function safeScore(deviation, scale, reference = 0) {
  const limit = EPSILON * Math.max(1, Math.abs(reference));
  if (scale > limit) return Math.max(-MAX_SCORE, Math.min(MAX_SCORE, deviation / scale));
  if (Math.abs(deviation) <= limit) return 0;
  return deviation > 0 ? MAX_SCORE : -MAX_SCORE;
}

export function formatValue(value, decimals = SPARKLINE_PROFILE.decimals) {
  const v = Number.isFinite(value) ? value : 0;
  return v.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

/** Rounded number for SVG attributes, never the string "NaN". */
function fmt(n) {
  return String(Math.round((Number.isFinite(n) ? n : 0) * 100) / 100);
}

/* ---------- ring buffer ---------- */

export class RingBuffer {
  constructor(capacity = 32) {
    this.capacity = clampInt(capacity, 1, 100000, 32);
    this.items = new Array(this.capacity);
    this.start = 0;
    this.size = 0;
  }

  /** Append an item; returns the item that fell off the front, or null. */
  push(item) {
    if (this.size < this.capacity) {
      this.items[(this.start + this.size) % this.capacity] = item;
      this.size += 1;
      return null;
    }
    const evicted = this.items[this.start];
    this.items[this.start] = item;
    this.start = (this.start + 1) % this.capacity;
    return evicted;
  }

  /** Item at logical position i (0 is the oldest), or undefined. */
  get(i) {
    if (!Number.isInteger(i) || i < 0 || i >= this.size) return undefined;
    return this.items[(this.start + i) % this.capacity];
  }

  toArray() {
    const out = new Array(this.size);
    for (let i = 0; i < this.size; i += 1) out[i] = this.items[(this.start + i) % this.capacity];
    return out;
  }

  clear() {
    this.items = new Array(this.capacity);
    this.start = 0;
    this.size = 0;
  }
}

/* ---------- rolling Welford statistics ---------- */

export class RollingStats {
  constructor() {
    this.reset();
  }

  reset() {
    this.count = 0;
    this.mean = 0;
    this.m2 = 0;
  }

  add(x) {
    this.count += 1;
    const delta = x - this.mean;
    this.mean += delta / this.count;
    this.m2 += delta * (x - this.mean);
  }

  /** Undo a previous add() so the statistics follow a sliding window. */
  remove(x) {
    if (this.count <= 1) {
      this.reset();
      return;
    }
    const delta = x - this.mean;
    this.count -= 1;
    this.mean -= delta / this.count;
    this.m2 = Math.max(0, this.m2 - delta * (x - this.mean));
  }

  rebuild(values) {
    this.reset();
    for (const v of values) this.add(v);
  }

  get variance() {
    return this.count > 0 ? this.m2 / this.count : 0;
  }

  get std() {
    return Math.sqrt(this.variance);
  }
}

/* ---------- seeded demo stream ---------- */

const NOISE_CLIP = 1.8;

export function createStreamGenerator(options = {}) {
  const o = { ...SPARKLINE_PROFILE.stream, ...options };
  const rng = createRng(o.seed);
  const places = Math.pow(10, SPARKLINE_PROFILE.decimals);
  let step = 0;
  let pending = 0;

  function gauss() {
    const u1 = Math.max(rng(), 1e-12);
    const u2 = rng();
    const g = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    return Math.max(-NOISE_CLIP, Math.min(NOISE_CLIP, g));
  }

  return {
    next() {
      const t = step;
      let value =
        o.base +
        o.amplitude * Math.sin((2 * Math.PI * t) / o.period) +
        o.amplitude2 * Math.sin((2 * Math.PI * t) / o.period2 + 1.3) +
        gauss() * o.noise;
      const roll = rng();
      const sign = rng() < 0.5 ? -1 : 1;
      const size = 0.8 + 0.4 * rng();
      // Random excursions only after the calm opening stretch.
      if (t >= o.calmSteps && roll < o.spikeRate) value += sign * o.spikeSize * size;
      if (pending) {
        value += pending;
        pending = 0;
      }
      step += 1;
      value = Math.min(o.ceil, Math.max(o.floor, value));
      return Math.round(value * places) / places;
    },
    /** Queue a one-off offset for the next sample (negative for a dip). */
    inject(delta = o.spikeSize) {
      const d = Number(delta);
      pending = Number.isFinite(d) ? d : o.spikeSize;
    },
    get step() {
      return step;
    }
  };
}

/* ---------- announcements that stay polite ---------- */

export function createAnnouncer({ gapMs = 7000, now = () => Date.now() } = {}) {
  let last = -Infinity;
  let lastText = '';
  return {
    /** Text to put in the live region, or null to stay quiet. */
    next(text, { force = false } = {}) {
      if (!text || text === lastText) return null;
      const t = now();
      if (!force && t - last < gapMs) return null;
      last = t;
      lastText = text;
      return text;
    }
  };
}

function fill(template, values) {
  return template.replace(/\{(\w+)\}/g, (m, key) => (key in values ? String(values[key]) : m));
}

function plural(n, word) {
  return n === 1 ? `1 ${word}` : `${n} ${word}s`;
}

export function buildAriaLabel(summary, profile = SPARKLINE_PROFILE) {
  if (!summary.count) return profile.phrases.empty;
  const d = profile.decimals;
  return fill(profile.phrases.chart, {
    count: summary.count,
    latest: formatValue(summary.latest, d),
    min: formatValue(summary.min, d),
    max: formatValue(summary.max, d),
    unit: profile.unit,
    flagged: summary.anomalyCount === 0 ? `no ${profile.anomalyWord}s` : plural(summary.anomalyCount, profile.anomalyWord)
  });
}

export function buildSummaryLine(summary, profile = SPARKLINE_PROFILE) {
  if (!summary.count) return profile.phrases.empty;
  const d = profile.decimals;
  return fill(profile.phrases.summary, {
    count: summary.count,
    avg: formatValue(summary.avg, d),
    latest: formatValue(summary.latest, d),
    unit: profile.unit,
    flagged: summary.anomalyCount === 0 ? `no ${profile.anomalyWord}s` : plural(summary.anomalyCount, profile.anomalyWord)
  });
}

export function describeAnomaly(entry, profile = SPARKLINE_PROFILE) {
  const high = entry.direction !== 'low';
  return fill(profile.phrases.flagged, {
    value: formatValue(entry.value, profile.decimals),
    unit: profile.unit,
    score: entry.score.toFixed(1),
    side: high ? 'above' : 'below',
    note: high ? profile.notes.high : profile.notes.low
  });
}

/* ---------- engine ---------- */

export class WeatherRadarAtlasSparklineMonitor {
  constructor(options = {}) {
    this.capacity = clampInt(options.capacity, 2, 5000, 48);
    this.warmup = clampInt(options.warmup, 2, this.capacity, Math.min(10, this.capacity));
    this.threshold = positive(options.threshold, SPARKLINE_PROFILE.threshold);
    this.mode = MODES.includes(options.mode) ? options.mode : 'either';
    this.buffer = new RingBuffer(this.capacity);
    this.stats = new RollingStats();
    this.total = 0;
    this.sinceRebuild = 0;
  }

  get size() {
    return this.buffer.size;
  }

  reset() {
    this.buffer.clear();
    this.stats.reset();
    this.total = 0;
    this.sinceRebuild = 0;
  }

  /** Values currently in the window, oldest first. */
  toArray() {
    return this.buffer.toArray().map((e) => e.value);
  }

  isFlagged(entry, threshold = this.threshold, mode = this.mode) {
    if (!entry.scored) return false;
    const zHit = Math.abs(entry.z) > threshold;
    const madHit = Math.abs(entry.mad) > threshold;
    if (mode === 'z') return zHit;
    if (mode === 'mad') return madHit;
    if (mode === 'both') return zHit && madHit;
    return zHit || madHit;
  }

  /**
   * Add one sample and score it against the window as it was before it
   * arrived (so a spike cannot hide itself by widening its own baseline).
   * Non-numeric or non-finite input is ignored and returns null.
   */
  pushSample(value) {
    if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null;
    const x = Number(value);
    if (!Number.isFinite(x)) return null;

    let z = 0;
    let mad = 0;
    const scored = this.total >= this.warmup && this.size >= 2;
    if (scored) {
      z = safeScore(x - this.stats.mean, this.stats.std, this.stats.mean);
      mad = this.madScore(x);
    }

    const entry = { id: this.total, value: x, z, mad, scored };
    const evicted = this.buffer.push(entry);
    if (evicted) this.stats.remove(evicted.value);
    this.stats.add(x);
    this.total += 1;
    this.sinceRebuild += 1;
    if (this.sinceRebuild >= REBUILD_EVERY) {
      this.stats.rebuild(this.toArray());
      this.sinceRebuild = 0;
    }

    return {
      ...entry,
      score: Math.max(Math.abs(z), Math.abs(mad)),
      direction: this.directionOf(entry),
      anomaly: this.isFlagged(entry)
    };
  }

  /** Robust score: distance from the median in MAD-based sigmas. */
  madScore(x) {
    const base = this.toArray().sort((a, b) => a - b);
    const med = median(base);
    const dev = base.map((v) => Math.abs(v - med)).sort((a, b) => a - b);
    let sigma = MAD_TO_SIGMA * median(dev);
    if (sigma <= EPSILON * Math.max(1, Math.abs(med))) {
      // More than half the window is identical, so MAD collapses to zero.
      let meanAbs = 0;
      for (const v of base) meanAbs += Math.abs(v - med);
      sigma = (MEAN_ABS_TO_SIGMA * meanAbs) / base.length;
    }
    return safeScore(x - med, sigma, med);
  }

  directionOf(entry) {
    const lead = Math.abs(entry.z) >= Math.abs(entry.mad) ? entry.z : entry.mad;
    return lead < 0 ? 'low' : 'high';
  }

  /** Flagged samples in the current window, oldest first. */
  detectAnomalies(thresholdZ = this.threshold, mode = this.mode) {
    const threshold = positive(thresholdZ, this.threshold);
    const m = MODES.includes(mode) ? mode : this.mode;
    const found = [];
    this.buffer.toArray().forEach((entry, index) => {
      if (!this.isFlagged(entry, threshold, m)) return;
      found.push({
        id: entry.id,
        index,
        value: entry.value,
        z: entry.z,
        mad: entry.mad,
        score: Math.max(Math.abs(entry.z), Math.abs(entry.mad)),
        direction: this.directionOf(entry)
      });
    });
    return found;
  }

  getSummaryStats() {
    const values = this.toArray();
    if (!values.length) {
      return { count: 0, total: this.total, latest: 0, min: 0, max: 0, avg: 0, std: 0, anomalyCount: 0 };
    }
    let min = values[0];
    let max = values[0];
    for (const v of values) {
      if (v < min) min = v;
      if (v > max) max = v;
    }
    return {
      count: values.length,
      total: this.total,
      latest: values[values.length - 1],
      min,
      max,
      avg: this.stats.mean,
      std: this.stats.std,
      anomalyCount: this.detectAnomalies().length
    };
  }

  /**
   * Line, area and per-point geometry for a width x height viewBox.
   * The newest sample sits at the right edge and the series slides left.
   * A flat series is drawn on the centre line instead of dividing by zero.
   */
  buildSvgGeometry(width = 600, height = 160, { padding = 10 } = {}) {
    const w = positive(width, 600);
    const h = positive(height, 160);
    const pad = Math.min(Math.max(0, Number(padding) || 0), Math.min(w, h) / 4);
    const entries = this.buffer.toArray();
    if (!entries.length) return { line: '', area: '', points: [], min: 0, max: 0, avgY: h / 2 };

    let min = entries[0].value;
    let max = min;
    for (const e of entries) {
      if (e.value < min) min = e.value;
      if (e.value > max) max = e.value;
    }
    const range = max - min;
    const flat = range <= EPSILON * Math.max(1, Math.abs(max));
    const stepX = this.capacity > 1 ? (w - 2 * pad) / (this.capacity - 1) : 0;
    const offset = this.capacity - entries.length;
    const innerH = h - 2 * pad;
    const yOf = (v) => (flat ? h / 2 : pad + (1 - (v - min) / range) * innerH);

    const flagged = new Map(this.detectAnomalies().map((a) => [a.id, a]));
    const points = entries.map((e, i) => {
      const hit = flagged.get(e.id);
      return {
        id: e.id,
        index: i,
        x: pad + (offset + i) * stepX,
        y: yOf(e.value),
        value: e.value,
        anomaly: Boolean(hit),
        direction: hit ? hit.direction : null
      };
    });

    const line = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${fmt(p.x)} ${fmt(p.y)}`).join(' ');
    const first = points[0];
    const last = points[points.length - 1];
    const area = points.length > 1 ? `${line} L${fmt(last.x)} ${fmt(h)} L${fmt(first.x)} ${fmt(h)} Z` : '';
    return { line, area, points, min, max, avgY: yOf(this.stats.mean) };
  }

  buildSvgPath(width = 600, height = 160, options = {}) {
    return this.buildSvgGeometry(width, height, options).line;
  }
}

/* ---------- DOM view ---------- */

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl(name, attrs = {}) {
  const el = document.createElementNS(SVG_NS, name);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

function markerShape(kind, x, y, direction) {
  const up = direction !== 'low';
  const s = 5.5;
  if (kind === 'diamond') {
    return svgEl('polygon', { points: `${fmt(x)},${fmt(y - s - 1)} ${fmt(x + s + 1)},${fmt(y)} ${fmt(x)},${fmt(y + s + 1)} ${fmt(x - s - 1)},${fmt(y)}` });
  }
  if (kind === 'triangle') {
    const tip = up ? y - s - 1 : y + s + 1;
    const base = up ? y + s : y - s;
    return svgEl('polygon', { points: `${fmt(x)},${fmt(tip)} ${fmt(x + s)},${fmt(base)} ${fmt(x - s)},${fmt(base)}` });
  }
  if (kind === 'square') {
    return svgEl('rect', { x: fmt(x - s + 0.5), y: fmt(y - s + 0.5), width: s * 2 - 1, height: s * 2 - 1, rx: 1.5 });
  }
  if (kind === 'bar') {
    return svgEl('rect', { x: fmt(x - 3), y: fmt(y - 11), width: 6, height: 22, rx: 3 });
  }
  return svgEl('circle', { cx: fmt(x), cy: fmt(y), r: 4.8 });
}

export class WeatherRadarAtlasSparklineMonitorView {
  constructor(root, options = {}) {
    this.root = root;
    this.profile = SPARKLINE_PROFILE;
    this.monitor = new WeatherRadarAtlasSparklineMonitor({
      capacity: options.capacity || this.profile.capacity,
      warmup: this.profile.warmup,
      threshold: this.profile.threshold
    });
    this.generator = createStreamGenerator(options.stream);
    this.announcer = createAnnouncer({ gapMs: 7000 });
    this.intervalMs = options.intervalMs || this.profile.intervalMs;
    this.timer = null;
    this.running = false;
    this.hiddenPause = false;
    this.inspectPause = false;
    this.reducedMotion = false;
    this.cursorId = null;
    this.ticks = 0;
    this.cleanups = [];
    this.geometry = null;

    this.ref = (name) => root.querySelector(`[data-ref="${name}"]`) || document.createElement('span');
    this.listen = (target, type, fn) => {
      target.addEventListener(type, fn);
      this.cleanups.push(() => target.removeEventListener(type, fn));
    };

    this.svg = this.ref('svg');
    this.frame = this.ref('frame');
    this.view = this.profile.view;

    this.listen(this.ref('toggle'), 'click', () => this.toggle());
    this.listen(this.ref('step'), 'click', () => this.step(true));
    this.listen(this.ref('spike'), 'click', () => this.inject(1));
    this.listen(this.ref('dip'), 'click', () => this.inject(-1));
    this.listen(this.ref('threshold'), 'input', (e) => {
      this.monitor.threshold = positive(e.target.value, this.profile.threshold);
      this.syncTuning();
      this.render();
    });
    this.listen(this.ref('mode'), 'change', (e) => {
      this.monitor.mode = MODES.includes(e.target.value) ? e.target.value : 'either';
      this.render();
    });
    this.listen(this.frame, 'keydown', (e) => this.onFrameKey(e));
    this.listen(this.frame, 'blur', () => this.endInspect());

    if (typeof window !== 'undefined' && window.matchMedia) {
      const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.reducedMotion = mq.matches;
      this.listen(mq, 'change', (e) => {
        this.reducedMotion = e.matches;
        this.applyMotion();
        if (e.matches) this.pause(true);
      });
    }
    this.listen(document, 'visibilitychange', () => this.onVisibility());
    this.listen(window, 'pagehide', () => this.destroy());
  }

  start() {
    // Pre-fill the calm opening stretch so the chart is never empty.
    for (let i = 0; i < this.profile.stream.calmSteps; i += 1) this.monitor.pushSample(this.generator.next());
    this.ref('threshold').value = String(this.monitor.threshold);
    this.syncTuning();
    this.applyMotion();
    this.render();
    if (this.reducedMotion) this.pause(true);
    else this.resume(true);
    return this;
  }

  destroy() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.running = false;
    this.cleanups.splice(0).forEach((fn) => fn());
  }

  syncTuning() {
    this.ref('threshold-out').textContent = `${this.monitor.threshold.toFixed(1)} sigma`;
  }

  applyMotion() {
    this.root.toggleAttribute('data-reduced-motion', this.reducedMotion);
    this.ref('note').hidden = !this.reducedMotion;
  }

  resume(silent = false) {
    if (this.timer) return;
    this.running = true;
    this.timer = setInterval(() => this.step(), this.intervalMs);
    this.syncToggle();
    if (!silent) this.say(this.profile.phrases.resumed, true);
  }

  pause(silent = false) {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.running = false;
    this.syncToggle();
    if (!silent) this.say(this.profile.phrases.paused, true);
  }

  toggle() {
    this.hiddenPause = false;
    this.inspectPause = false;
    if (this.running) this.pause();
    else this.resume();
  }

  onVisibility() {
    if (document.hidden && this.running) {
      this.hiddenPause = true;
      this.pause(true);
    } else if (!document.hidden && this.hiddenPause) {
      this.hiddenPause = false;
      this.resume(true);
    }
  }

  syncToggle() {
    const btn = this.ref('toggle');
    btn.setAttribute('aria-pressed', String(this.running));
    this.ref('state-text').textContent = this.running ? 'Live' : 'Paused';
    this.root.setAttribute('data-state', this.running ? 'live' : 'paused');
  }

  /** direction 1 queues an upward excursion, -1 a downward one, then steps. */
  inject(direction) {
    this.generator.inject(direction * this.profile.stream.spikeSize);
    this.step(true);
  }

  step(force = false) {
    const result = this.monitor.pushSample(this.generator.next());
    this.ticks += 1;
    this.render();
    if (result && result.anomaly) {
      this.say(`${this.profile.phrases.alertPrefix} ${describeAnomaly(result, this.profile)}`, force);
    } else if (this.ticks % this.profile.summaryEvery === 0) {
      this.say(buildSummaryLine(this.monitor.getSummaryStats(), this.profile), false);
    }
  }

  say(text, force) {
    const out = this.announcer.next(text, { force });
    if (out) this.ref('status').textContent = out;
  }

  /* keyboard inspection: arrows walk the samples, Escape leaves */
  onFrameKey(e) {
    const entries = this.monitor.buffer.toArray();
    if (!entries.length) return;
    const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
    if (e.key === 'Escape') {
      this.endInspect();
      return;
    }
    if (!keys.includes(e.key)) return;
    e.preventDefault();
    if (this.running) {
      this.inspectPause = true;
      this.pause(true);
    }
    let idx = entries.findIndex((x) => x.id === this.cursorId);
    if (idx < 0) idx = entries.length - 1;
    if (e.key === 'ArrowLeft') idx -= 1;
    if (e.key === 'ArrowRight') idx += 1;
    if (e.key === 'Home') idx = 0;
    if (e.key === 'End') idx = entries.length - 1;
    idx = Math.max(0, Math.min(entries.length - 1, idx));
    this.cursorId = entries[idx].id;
    this.render();
    this.ref('readout').textContent = this.describePoint(entries[idx], idx, entries.length);
  }

  endInspect() {
    if (this.cursorId === null) return;
    this.cursorId = null;
    this.ref('readout').textContent = this.profile.phrases.readoutHint;
    this.render();
    if (this.inspectPause) {
      this.inspectPause = false;
      this.resume(true);
    }
  }

  describePoint(entry, idx, count) {
    const d = this.profile.decimals;
    const flagged = this.monitor.isFlagged(entry);
    return fill(this.profile.phrases.readout, {
      pos: idx + 1,
      count,
      value: formatValue(entry.value, d),
      unit: this.profile.unit,
      score: Math.max(Math.abs(entry.z), Math.abs(entry.mad)).toFixed(1),
      state: flagged ? `flagged as ${this.profile.anomalyWord}` : 'within normal range'
    });
  }

  render() {
    const m = this.monitor;
    const d = this.profile.decimals;
    const summary = m.getSummaryStats();
    const geo = m.buildSvgGeometry(this.view.width, this.view.height, { padding: 12 });
    this.geometry = geo;

    this.ref('line').setAttribute('d', geo.line);
    this.ref('area').setAttribute('d', geo.area);
    const avg = this.ref('avg-line');
    avg.setAttribute('y1', fmt(geo.avgY));
    avg.setAttribute('y2', fmt(geo.avgY));
    avg.toggleAttribute('hidden', !summary.count);
    this.svg.setAttribute('aria-label', buildAriaLabel(summary, this.profile));

    const layer = this.ref('markers');
    layer.textContent = '';
    geo.points.forEach((p, i) => {
      const latest = i === geo.points.length - 1;
      const cursor = p.id === this.cursorId;
      if (!p.anomaly && !latest && !cursor) return;
      const g = svgEl('g', {
        class: ['marker', p.anomaly ? `anomaly ${p.direction}` : '', latest ? 'latest' : '', cursor ? 'cursor' : ''].filter(Boolean).join(' ')
      });
      if (p.anomaly) g.appendChild(svgEl('circle', { class: 'marker-pulse', cx: fmt(p.x), cy: fmt(p.y), r: 8 }));
      if (p.anomaly) {
        const shape = markerShape(this.profile.marker, p.x, p.y, p.direction);
        shape.setAttribute('class', 'marker-shape');
        g.appendChild(shape);
      } else {
        g.appendChild(svgEl('circle', { class: 'marker-dot', cx: fmt(p.x), cy: fmt(p.y), r: cursor ? 5 : 3.2 }));
      }
      layer.appendChild(g);
    });

    const text = {
      latest: formatValue(summary.latest, d),
      min: formatValue(summary.min, d),
      max: formatValue(summary.max, d),
      avg: formatValue(summary.avg, d),
      std: formatValue(summary.std, d),
      anomalies: String(summary.anomalyCount),
      count: String(summary.count)
    };
    for (const [key, val] of Object.entries(text)) {
      this.root.querySelectorAll(`[data-ref="stat-${key}"]`).forEach((el) => {
        el.textContent = val;
      });
    }
    this.root.setAttribute('data-anomalies', String(summary.anomalyCount));
    this.renderLog(m.detectAnomalies());
  }

  renderLog(anomalies) {
    const log = this.ref('log');
    const recent = anomalies.slice(-4).reverse();
    log.textContent = '';
    if (!recent.length) {
      const li = document.createElement('li');
      li.className = 'log-empty';
      li.textContent = this.profile.phrases.logEmpty;
      log.appendChild(li);
      return;
    }
    for (const a of recent) {
      const li = document.createElement('li');
      li.className = a.direction;
      const tag = document.createElement('strong');
      tag.textContent = `${this.profile.sampleWord} ${a.id + 1}`;
      li.appendChild(tag);
      li.appendChild(document.createTextNode(` ${describeAnomaly(a, this.profile)}`));
      log.appendChild(li);
    }
  }
}

function boot() {
  const root = document.querySelector('[data-sparkline-root]');
  if (!root) return null;
  return new WeatherRadarAtlasSparklineMonitorView(root).start();
}

if (typeof document !== 'undefined' && typeof window !== 'undefined') {
  boot();
}

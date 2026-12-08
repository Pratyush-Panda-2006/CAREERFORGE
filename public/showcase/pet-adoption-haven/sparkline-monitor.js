/**
 * Pet Adoption Haven - shelter floor monitor: real-time SVG sparkline stream and anomaly highlighter.
 *
 * Isolated module: nothing outside this folder is touched or required.
 *  - Engine (pure, no DOM): RingBuffer, createStreamGenerator, RollingStats (Welford),
 *    scoring helpers, SVG path builders, AnnouncementThrottle and the
 *    PetAdoptionHavenSparklineMonitor class.
 *  - UI (browser only): mountSparklineMonitor() draws one tile per metric plus an
 *    event feed inside [data-sparkline-app]; it only runs when that element exists,
 *    so the file can be imported by `node --test` without a DOM.
 */

/** Demo tiles. Values are synthetic and seeded; no real sensors are used. */
export const SPARKLINE_METRICS = [
  {
    id: 'kennel',
    label: 'Kennel room temperature',
    hint: 'dog wing, north sensor',
    prefix: '',
    unit: ' °C',
    decimals: 1,
    injectLabel: 'Inject heater fault',
    noteHigh: 'Room is warming fast: check the heater and open a window.',
    noteLow: 'Sudden chill: check the door seal and the heating.',
    stream: { seed: 5682, base: 21.5, noise: 0.16, drift: 0.5, period: 62, min: -10, max: 50, spikeProbability: 0.013, spikeSize: 3.6 }
  },
  {
    id: 'visitors',
    label: 'Visitors on the floor',
    hint: 'people counted per 10 minutes',
    prefix: '',
    unit: '',
    decimals: 0,
    injectLabel: 'Inject adoption-day rush',
    noteHigh: 'Crowd building up: add a greeter at the front desk.',
    noteLow: 'Foot traffic collapsed: check that the front door sensor works.',
    stream: { seed: 2865, base: 14, noise: 1.6, drift: 3.5, period: 46, min: 0, max: 400, spikeProbability: 0.013, spikeSize: 15 }
  },
  {
    id: 'noise',
    label: 'Kennel noise level',
    hint: 'decibels at the cat and dog corridor',
    prefix: '',
    unit: ' dB',
    decimals: 1,
    injectLabel: 'Inject barking chorus',
    noteHigh: 'Loud: move anxious animals to the quiet room.',
    noteLow: 'Corridor went silent: check the microphone.',
    stream: { seed: 8256, base: 52, noise: 1.3, drift: 2.6, period: 54, min: 20, max: 130, spikeProbability: 0.013, spikeSize: 17 }
  }
];

/** Wording used by the live region and chart labels. */
const UI_TEXT = {
  lastAnomaly: 'Latest alert:',
  noAnomalies: 'All calm on the floor.',
  chartLabel: (label, latest, count, total) =>
    `${label}: ${latest} right now. ${count === 0 ? 'No alerts' : count === 1 ? '1 alert' : `${count} alerts`} across the last ${total} readings.`,
  anomalySpoken: (label, value, count) => `Alert, ${label} reads ${value}. ${count} in the current view.`,
  sampleSpoken: (label, value) => `${label} reads ${value}.`,
  reducedMotion: 'Reduced motion is on, so live updates are off. Use Step to take one reading.',
  running: (ms) => `Live, refreshing every ${(ms / 1000).toFixed(1)} seconds.`,
  paused: 'Paused. Resume or step to continue.',
  pauseLabel: 'Pause live feed',
  resumeLabel: 'Resume live feed',
  resumedSpoken: 'Live feed resumed.',
  pausedSpoken: 'Live feed paused.',
  resetSpoken: 'Shelter monitor reset.',
  feedEmpty: 'No alerts yet. The floor is quiet.'
};

/* ------------------------------------------------------------------ */
/* Ring buffer                                                         */
/* ------------------------------------------------------------------ */

/** Fixed-capacity FIFO: keeps the newest `capacity` items, index 0 is the oldest. */
export class RingBuffer {
  constructor(capacity) {
    if (!Number.isInteger(capacity) || capacity < 1) {
      throw new RangeError('RingBuffer capacity must be a positive integer');
    }
    this.capacity = capacity;
    this._items = new Array(capacity);
    this._head = 0;
    this._size = 0;
  }

  get length() {
    return this._size;
  }

  /** Appends a value and returns the evicted one (undefined while not yet full). */
  push(value) {
    if (this._size < this.capacity) {
      this._items[(this._head + this._size) % this.capacity] = value;
      this._size += 1;
      return undefined;
    }
    const evicted = this._items[this._head];
    this._items[this._head] = value;
    this._head = (this._head + 1) % this.capacity;
    return evicted;
  }

  get(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this._size) return undefined;
    return this._items[(this._head + index) % this.capacity];
  }

  toArray() {
    const out = new Array(this._size);
    for (let i = 0; i < this._size; i += 1) out[i] = this._items[(this._head + i) % this.capacity];
    return out;
  }

  clear() {
    this._items = new Array(this.capacity);
    this._head = 0;
    this._size = 0;
  }
}

/* ------------------------------------------------------------------ */
/* Seeded stream                                                       */
/* ------------------------------------------------------------------ */

/** mulberry32: tiny deterministic PRNG, floats in [0, 1). */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function random() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Deterministic telemetry: baseline + slow sine + gaussian noise. Random spikes are
 * only allowed once `calmTicks` samples have been produced, so the demo always opens
 * on a quiet trace. Each sample consumes a fixed number of random draws, so injecting
 * a spike never shifts the samples that follow it.
 */
export function createStreamGenerator(options = {}) {
  const {
    seed = 1,
    base = 100,
    noise = 1,
    drift = 0,
    period = 40,
    min = -Infinity,
    max = Infinity,
    decimals = 2,
    spikeProbability = 0,
    spikeSize = noise * 6,
    calmTicks = 40
  } = options;
  const random = mulberry32(seed);
  const factor = 10 ** decimals;
  let tick = 0;

  function gaussian() {
    const u = Math.max(random(), 1e-12);
    const v = random();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  function emit(extra, allowSpike) {
    const g = gaussian();
    const roll = random();
    const wave = drift * Math.sin((2 * Math.PI * tick) / Math.max(period, 1));
    const calm = tick < calmTicks;
    tick += 1;
    let value = base + wave + noise * g + extra;
    if (allowSpike && !calm && roll < spikeProbability) value += spikeSize;
    return Math.round(Math.min(max, Math.max(min, value)) * factor) / factor;
  }

  return {
    /** Next sample; random spikes only after the calm period. */
    next(allowSpike = true) {
      return emit(0, allowSpike);
    },
    /** Next sample with an explicit offset (the inject button). */
    inject(size = spikeSize) {
      return emit(size, false);
    },
    get tick() {
      return tick;
    }
  };
}

/* ------------------------------------------------------------------ */
/* Statistics                                                          */
/* ------------------------------------------------------------------ */

/**
 * Welford running mean/variance with O(1) removal, so it can track a sliding window.
 * Population variance; never returns NaN.
 */
export class RollingStats {
  constructor() {
    this.reset();
  }

  reset() {
    this.n = 0;
    this._mean = 0;
    this._m2 = 0;
  }

  add(x) {
    this.n += 1;
    const delta = x - this._mean;
    this._mean += delta / this.n;
    this._m2 += delta * (x - this._mean);
  }

  remove(x) {
    if (this.n <= 1) {
      this.reset();
      return;
    }
    const delta = x - this._mean;
    this.n -= 1;
    this._mean -= delta / this.n;
    this._m2 -= delta * (x - this._mean);
    if (this._m2 < 0) this._m2 = 0;
  }

  get mean() {
    return this.n ? this._mean : 0;
  }

  get variance() {
    return this.n > 1 ? this._m2 / this.n : 0;
  }

  get std() {
    return Math.sqrt(this.variance);
  }
}

export function mean(values) {
  if (!values.length) return 0;
  let sum = 0;
  for (const v of values) sum += v;
  return sum / values.length;
}

export function stdDev(values) {
  if (values.length < 2) return 0;
  const m = mean(values);
  let acc = 0;
  for (const v of values) acc += (v - m) * (v - m);
  return Math.sqrt(acc / values.length);
}

export function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Median absolute deviation (unscaled). */
export function mad(values) {
  if (!values.length) return 0;
  const med = median(values);
  return median(values.map((v) => Math.abs(v - med)));
}

const MAD_SCALE = 0.6745;
const MEAN_AD_SCALE = 1.2533;
const OUTLIER_Z = 6;
const OUTLIER_MAD = 7;

const floorSigma = (sd, center) => Math.max(sd, 1e-9 * Math.max(1, Math.abs(center)));

/**
 * Scores `value` against a baseline. `baseline` is an array; `stats` is an optional
 * RollingStats already holding the same values (skips the O(n) mean/std pass).
 * Returns { z, modifiedZ }, always finite.
 */
export function scoreAgainst(baseline, value, stats = null) {
  const m = stats ? stats.mean : mean(baseline);
  const sd = floorSigma(stats ? stats.std : stdDev(baseline), m);
  const z = (value - m) / sd;
  const med = median(baseline);
  let spread = mad(baseline) / MAD_SCALE;
  if (spread === 0) {
    let meanAd = 0;
    for (const v of baseline) meanAd += Math.abs(v - med);
    spread = baseline.length ? (MEAN_AD_SCALE * meanAd) / baseline.length : 0;
  }
  return { z, modifiedZ: (value - med) / floorSigma(spread, med) };
}

/** Scores a sample; `outlier` is a strong excursion that is kept out of later baselines. */
export function scoreSample(baseline, value, warmup = 10, stats = null) {
  const { z, modifiedZ } = scoreAgainst(baseline, value, stats);
  return {
    value,
    z,
    modifiedZ,
    baselineCount: baseline.length,
    outlier: baseline.length >= Math.max(warmup, 2) && (Math.abs(z) > OUTLIER_Z || Math.abs(modifiedZ) > OUTLIER_MAD)
  };
}

/**
 * Verdict for a scored sample: 'z', 'mad', 'z+mad' or null. Nothing is flagged while
 * fewer than `warmup` baseline points exist. mode: 'either' | 'z' | 'mad' | 'both'.
 */
export function classifyScore(score, options = {}) {
  const { thresholdZ = 3, madThreshold = 3.5, warmup = 10, mode = 'either' } = options;
  if (score.baselineCount < Math.max(warmup, 2)) return null;
  const byZ = Math.abs(score.z) > thresholdZ;
  const byMad = Math.abs(score.modifiedZ) > madThreshold;
  const hit = mode === 'z' ? byZ : mode === 'mad' ? byMad : mode === 'both' ? byZ && byMad : byZ || byMad;
  if (!hit) return null;
  return byZ && byMad ? 'z+mad' : byZ ? 'z' : 'mad';
}

/** Batch helper: flags anomalies in a plain array (each value scored against up to `window` earlier ones). */
export function detectAnomalyIndices(values, options = {}) {
  const { window = values.length } = options;
  const scores = [];
  const out = [];
  for (let i = 0; i < values.length; i += 1) {
    const baseline = [];
    for (let j = Math.max(0, i - window); j < i; j += 1) if (!scores[j].outlier) baseline.push(values[j]);
    const score = scoreSample(baseline, values[i], options.warmup);
    scores.push(score);
    const method = classifyScore(score, options);
    if (method) out.push({ index: i, value: values[i], z: score.z, modifiedZ: score.modifiedZ, method });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* SVG geometry                                                        */
/* ------------------------------------------------------------------ */

const fmt = (n) => String(Math.round(n * 100) / 100);

/**
 * Maps values onto a width x height box (min/max scaled, higher value = higher on screen).
 * A flat or single-value series sits on the middle line. `domain` pins [lo, hi].
 */
export function plotPoints(values, width, height, options = {}) {
  const { padding = 6, capacity = values.length, domain = null } = options;
  if (!values.length) return [];
  const innerW = Math.max(width - padding * 2, 0);
  const innerH = Math.max(height - padding * 2, 0);
  let lo = domain ? domain[0] : Math.min(...values);
  let hi = domain ? domain[1] : Math.max(...values);
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
    lo = 0;
    hi = 0;
  }
  const span = hi - lo;
  const step = capacity > 1 ? innerW / (capacity - 1) : 0;
  return values.map((value, index) => {
    const ratio = span > 0 ? Math.min(1, Math.max(0, (value - lo) / span)) : 0.5;
    return { index, value, x: padding + index * step, y: padding + (1 - ratio) * innerH };
  });
}

/** Line path data; `smooth` joins points through quadratic midpoints. */
export function buildLinePath(points, smooth = false) {
  if (!points.length) return '';
  let d = `M${fmt(points[0].x)} ${fmt(points[0].y)}`;
  if (points.length === 1) return d;
  if (!smooth) {
    for (let i = 1; i < points.length; i += 1) d += ` L${fmt(points[i].x)} ${fmt(points[i].y)}`;
    return d;
  }
  for (let i = 1; i < points.length - 1; i += 1) {
    d += ` Q${fmt(points[i].x)} ${fmt(points[i].y)} ${fmt((points[i].x + points[i + 1].x) / 2)} ${fmt((points[i].y + points[i + 1].y) / 2)}`;
  }
  const last = points[points.length - 1];
  return `${d} L${fmt(last.x)} ${fmt(last.y)}`;
}

/** Closed path under the line, down to the bottom padding. */
export function buildAreaPath(points, height, smooth = false, padding = 6) {
  if (!points.length) return '';
  const first = points[0];
  const last = points[points.length - 1];
  const bottom = fmt(height - padding);
  return `${buildLinePath(points, smooth)} L${fmt(last.x)} ${bottom} L${fmt(first.x)} ${bottom} Z`;
}

/* ------------------------------------------------------------------ */
/* Throttled live-region announcer (pure, injectable clock)            */
/* ------------------------------------------------------------------ */

/**
 * Lets at most one message through per `gapMs`. offer() returns the message to speak
 * now, or null when it was held back; the newest held message wins and is released by
 * flush() once the gap has passed.
 */
export class AnnouncementThrottle {
  constructor(gapMs = 4000, now = () => Date.now()) {
    this.gapMs = gapMs;
    this.now = now;
    this.lastSpoken = -Infinity;
    this.pending = null;
  }

  offer(message) {
    const t = this.now();
    if (t - this.lastSpoken >= this.gapMs) {
      this.lastSpoken = t;
      this.pending = null;
      return message;
    }
    this.pending = message;
    return null;
  }

  /** Milliseconds until a held message may be spoken (0 when none is held or it is due). */
  waitMs() {
    if (this.pending === null) return 0;
    return Math.max(0, this.gapMs - (this.now() - this.lastSpoken));
  }

  flush() {
    if (this.pending === null || this.waitMs() > 0) return null;
    const message = this.pending;
    this.pending = null;
    this.lastSpoken = this.now();
    return message;
  }
}

/* ------------------------------------------------------------------ */
/* Monitor                                                             */
/* ------------------------------------------------------------------ */

export class PetAdoptionHavenSparklineMonitor {
  /**
   * @param {object} options capacity (window length), lookback, warmup, thresholdZ,
   *   madThreshold (default: scales with thresholdZ), mode (default 'both'), padding, smooth
   */
  constructor(options = {}) {
    this.capacity = options.capacity ?? 60;
    this.lookback = options.lookback ?? this.capacity;
    this.warmup = options.warmup ?? 12;
    this.thresholdZ = options.thresholdZ ?? 3;
    this.madThreshold = options.madThreshold ?? null; // null: follows thresholdZ (3.5 at z 3)
    this.mode = options.mode ?? 'both'; // z and MAD must agree: far fewer false alarms on a calm trace
    this.padding = options.padding ?? 6;
    this.smooth = options.smooth ?? false;
    this._init();
  }

  _init() {
    this.buffer = new RingBuffer(this.capacity);
    this.scores = new RingBuffer(this.capacity);
    this.windowStats = new RollingStats();
    this.baseline = new RingBuffer(this.lookback);
    this.baselineStats = new RollingStats();
    this.alerts = 0;
  }

  /** Adds one sample. Non-numeric or non-finite input is rejected (returns false). */
  pushSample(value) {
    const v = typeof value === 'number' ? value : Number.parseFloat(value);
    if (!Number.isFinite(v)) return false;
    const score = scoreSample(this.baseline.toArray(), v, this.warmup, this.baselineStats);
    const evicted = this.buffer.push(v);
    if (this.buffer.length === this.capacity && evicted !== undefined) this.windowStats.remove(evicted);
    this.windowStats.add(v);
    this.scores.push(score);
    if (!score.outlier) {
      const old = this.baseline.push(v);
      if (old !== undefined) this.baselineStats.remove(old);
      this.baselineStats.add(v);
    }
    if (classifyScore(score, this._options())) this.alerts += 1;
    return true;
  }

  _options(thresholdZ = this.thresholdZ) {
    return { thresholdZ, madThreshold: this.madThreshold ?? (thresholdZ * 7) / 6, warmup: this.warmup, mode: this.mode };
  }

  get values() {
    return this.buffer.toArray();
  }

  clear() {
    this._init();
  }

  /** Anomalies inside the current window; `thresholdZ` overrides the configured value. */
  detectAnomalies(thresholdZ = this.thresholdZ) {
    const options = this._options(thresholdZ);
    const out = [];
    for (let index = 0; index < this.scores.length; index += 1) {
      const score = this.scores.get(index);
      const method = classifyScore(score, options);
      if (method) out.push({ index, value: score.value, z: score.z, modifiedZ: score.modifiedZ, method });
    }
    return out;
  }

  /** Plot points with an `anomaly` flag. */
  getPlotPoints(width, height, thresholdZ = this.thresholdZ) {
    const hits = new Set(this.detectAnomalies(thresholdZ).map((a) => a.index));
    return plotPoints(this.buffer.toArray(), width, height, { padding: this.padding, capacity: this.capacity }).map((p) => ({
      ...p,
      anomaly: hits.has(p.index)
    }));
  }

  /** Path data for the sparkline line ('' when empty). */
  buildSvgPath(width, height) {
    return buildLinePath(this.getPlotPoints(width, height), this.smooth);
  }

  /** Closed path for the gradient fill. */
  buildAreaPath(width, height) {
    return buildAreaPath(this.getPlotPoints(width, height), height, this.smooth, this.padding);
  }

  getSummaryStats() {
    const values = this.buffer.toArray();
    const anomalies = this.detectAnomalies();
    if (!values.length) {
      return { count: 0, min: null, max: null, mean: null, std: 0, latest: null, anomalyCount: 0, alerts: this.alerts, lastAnomaly: null };
    }
    return {
      count: values.length,
      min: Math.min(...values),
      max: Math.max(...values),
      mean: this.windowStats.mean,
      std: this.windowStats.std,
      latest: values[values.length - 1],
      anomalyCount: anomalies.length,
      alerts: this.alerts,
      lastAnomaly: anomalies.length ? anomalies[anomalies.length - 1] : null
    };
  }
}

/* ------------------------------------------------------------------ */
/* Browser UI (only runs when [data-sparkline-app] exists)             */
/* ------------------------------------------------------------------ */

const SVG_NS = 'http://www.w3.org/2000/svg';
const FALLBACK_W = 600;
const FALLBACK_H = 200;
const WINDOW = 60;
const PREFILL = WINDOW - 8;
const CALM_LIVE_SAMPLES = 40;
const WARMUP = 20;
const SPEEDS = { slow: 1100, normal: 700, fast: 350 };

function el(tag, attrs = {}, text) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text !== undefined) node.textContent = text;
  return node;
}

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

export function formatValue(metric, value) {
  if (value === null || value === undefined || !Number.isFinite(value)) return '-';
  return `${metric.prefix || ''}${value.toFixed(metric.decimals)}${metric.unit || ''}`;
}

export function mountSparklineMonitor(root = document) {
  const app = root.querySelector('[data-sparkline-app]');
  if (!app) return null;
  const host = app.querySelector('[data-channels]');
  const toggleBtn = app.querySelector('[data-action="toggle"]');
  const stepBtn = app.querySelector('[data-action="step"]');
  const resetBtn = app.querySelector('[data-action="reset"]');
  const sensitivity = app.querySelector('[data-sensitivity]');
  const sensitivityOut = app.querySelector('[data-sensitivity-out]');
  const speedButtons = [...app.querySelectorAll('[data-speed]')];
  const statusEl = app.querySelector('[data-status]');
  const liveEl = app.querySelector('[data-live]');
  const feedEl = app.querySelector('[data-feed]');
  const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

  const state = { running: false, timer: null, flushTimer: null, speed: 'normal', samples: 0 };
  const throttle = new AnnouncementThrottle(4000);
  let reduced = motionQuery.matches;
  let thresholdZ = Number(sensitivity && sensitivity.value) || 3;
  let resumeAfterHidden = false;

  const channels = SPARKLINE_METRICS.map((metric, i) => {
    const channel = {
      metric,
      uid: `${metric.id}-${i}`,
      monitor: new PetAdoptionHavenSparklineMonitor({ capacity: WINDOW, warmup: WARMUP, thresholdZ, smooth: true }),
      renders: 0,
      lastLabel: '',
      lastFeedIndex: -1
    };
    channel.ui = buildCard(channel);
    host.appendChild(channel.ui.root);
    return channel;
  });

  function freshGenerator(metric) {
    return createStreamGenerator({ ...metric.stream, decimals: metric.decimals, calmTicks: PREFILL + CALM_LIVE_SAMPLES });
  }

  function prefill(channel) {
    channel.monitor.clear();
    channel.generator = freshGenerator(channel.metric);
    for (let i = 0; i < PREFILL; i += 1) channel.monitor.pushSample(channel.generator.next(false));
    channel.monitor.alerts = 0;
    channel.lastFeedIndex = -1;
  }

  function buildCard(channel) {
    const { metric, uid } = channel;
    const root = el('article', { class: `spark-card spark-card--${metric.id}`, 'aria-labelledby': `title-${uid}` });
    const head = el('header', { class: 'spark-card__head' });
    const titles = el('div', { class: 'spark-card__titles' });
    titles.append(el('h2', { class: 'spark-card__title', id: `title-${uid}` }, metric.label), el('p', { class: 'spark-card__hint' }, metric.hint));
    const latest = el('p', { class: 'spark-card__latest', 'aria-hidden': 'true' });
    head.append(titles, latest);

    const svg = svgEl('svg', { class: 'spark-svg', viewBox: `0 0 ${FALLBACK_W} ${FALLBACK_H}`, role: 'img' });
    const defs = svgEl('defs');
    const grad = svgEl('linearGradient', { id: `grad-${uid}`, x1: '0', y1: '0', x2: '0', y2: '1' });
    grad.append(svgEl('stop', { offset: '0%', class: 'spark-grad-top' }), svgEl('stop', { offset: '100%', class: 'spark-grad-bottom' }));
    defs.appendChild(grad);
    const band = svgEl('rect', { class: 'spark-band', x: '0', y: '0', width: String(FALLBACK_W), height: '0' });
    const area = svgEl('path', { class: 'spark-area', fill: `url(#grad-${uid})` });
    const line = svgEl('path', { class: 'spark-line', fill: 'none' });
    const marks = svgEl('g', { class: 'spark-marks' });
    const dot = svgEl('circle', { class: 'spark-last', r: '4' });
    svg.append(defs, band, area, line, dot, marks);

    const stats = el('dl', { class: 'spark-stats' });
    const statEls = {};
    for (const [key, label] of [['min', 'Min'], ['max', 'Max'], ['avg', 'Avg'], ['anomalies', 'Anomalies']]) {
      const cell = el('div', { class: 'spark-stats__cell' });
      statEls[key] = el('dd');
      cell.append(el('dt', {}, label), statEls[key]);
      stats.appendChild(cell);
    }

    const foot = el('div', { class: 'spark-card__foot' });
    const inject = el('button', { type: 'button', class: 'btn btn--warn' }, metric.injectLabel);
    const note = el('p', { class: 'spark-note' });
    foot.append(inject, note);
    root.append(head, svg, stats, foot);

    inject.addEventListener('click', () => {
      channel.monitor.pushSample(channel.generator.inject(metric.stream.spikeSize));
      state.samples += 1;
      render(channel, true);
      speakFor(channel, true);
    });
    return { root, svg, band, area, line, marks, dot, latest, statEls, note };
  }

  function render(channel, forceLabel = false) {
    const { monitor, metric, ui } = channel;
    const s = monitor.getSummaryStats();
    // Draw in real pixels so dots stay round at any card size.
    const VIEW_W = Math.round(ui.svg.clientWidth) || FALLBACK_W;
    const VIEW_H = Math.round(ui.svg.clientHeight) || FALLBACK_H;
    ui.svg.setAttribute('viewBox', `0 0 ${VIEW_W} ${VIEW_H}`);
    ui.band.setAttribute('width', String(VIEW_W));
    const points = monitor.getPlotPoints(VIEW_W, VIEW_H);
    ui.line.setAttribute('d', buildLinePath(points, true));
    ui.area.setAttribute('d', buildAreaPath(points, VIEW_H, true));
    ui.marks.replaceChildren();
    for (const p of points) {
      if (!p.anomaly) continue;
      ui.marks.append(svgEl('circle', { class: 'spark-pulse', cx: fmt(p.x), cy: fmt(p.y), r: '5' }), svgEl('circle', { class: 'spark-anomaly', cx: fmt(p.x), cy: fmt(p.y), r: '5' }));
    }
    const lastPoint = points[points.length - 1];
    if (lastPoint) {
      ui.dot.setAttribute('cx', fmt(lastPoint.x));
      ui.dot.setAttribute('cy', fmt(lastPoint.y));
      ui.dot.removeAttribute('hidden');
    } else {
      ui.dot.setAttribute('hidden', '');
    }
    // Expected band: mean +/- threshold * sigma, drawn with the same min/max scale as the line.
    if (s.count > monitor.warmup && s.std > 0) {
      const span = s.max - s.min;
      const toY = (v) => 6 + (1 - Math.min(1, Math.max(0, span > 0 ? (v - s.min) / span : 0.5))) * (VIEW_H - 12);
      const top = toY(s.mean + thresholdZ * s.std);
      const bottom = toY(s.mean - thresholdZ * s.std);
      ui.band.setAttribute('y', fmt(top));
      ui.band.setAttribute('height', fmt(Math.max(bottom - top, 0)));
    } else {
      ui.band.setAttribute('height', '0');
    }
    ui.latest.textContent = formatValue(metric, s.latest);
    ui.statEls.min.textContent = formatValue(metric, s.min);
    ui.statEls.max.textContent = formatValue(metric, s.max);
    ui.statEls.avg.textContent = formatValue(metric, s.mean);
    ui.statEls.anomalies.textContent = String(s.anomalyCount);
    ui.root.classList.toggle('is-alert', s.lastAnomaly !== null && s.lastAnomaly.index === s.count - 1);
    if (s.lastAnomaly) {
      const advice = s.lastAnomaly.value >= s.mean ? metric.noteHigh : metric.noteLow;
      ui.note.textContent = `${UI_TEXT.lastAnomaly} ${formatValue(metric, s.lastAnomaly.value)} (z ${s.lastAnomaly.z.toFixed(1)}). ${advice}`;
    } else {
      ui.note.textContent = UI_TEXT.noAnomalies;
    }
    channel.renders += 1;
    if (forceLabel || channel.renders % 10 === 1 || !channel.lastLabel) {
      const label = UI_TEXT.chartLabel(metric.label, formatValue(metric, s.latest), s.anomalyCount, s.count);
      if (label !== channel.lastLabel) {
        ui.svg.setAttribute('aria-label', label);
        channel.lastLabel = label;
      }
    }
    if (feedEl) updateFeed(channel, s);
  }

  /** Adds a line to the optional event feed when a new anomaly appears at the newest sample. */
  function updateFeed(channel, s) {
    const newest = s.lastAnomaly && s.lastAnomaly.index === s.count - 1 ? s.lastAnomaly : null;
    const key = newest ? state.samples : -1;
    if (!newest || channel.lastFeedIndex === key) return;
    channel.lastFeedIndex = key;
    const item = el('li', { class: 'feed__item' });
    item.append(el('strong', {}, channel.metric.label), el('span', {}, ` ${formatValue(channel.metric, newest.value)} at sample ${state.samples}`));
    feedEl.querySelector('[data-feed-empty]')?.remove();
    feedEl.prepend(item);
    while (feedEl.children.length > 6) feedEl.lastElementChild.remove();
  }

  function speak(message) {
    const out = throttle.offer(message);
    if (out !== null) {
      liveEl.textContent = out;
    } else if (!state.flushTimer) {
      state.flushTimer = setTimeout(flushSpeech, throttle.waitMs() + 20);
    }
  }

  function flushSpeech() {
    state.flushTimer = null;
    const out = throttle.flush();
    if (out !== null) liveEl.textContent = out;
    else if (throttle.pending !== null) state.flushTimer = setTimeout(flushSpeech, throttle.waitMs() + 20);
  }

  /** Speaks only when the newest sample is an anomaly (or after a manual action). */
  function speakFor(channel, manual = false) {
    const s = channel.monitor.getSummaryStats();
    if (s.lastAnomaly && s.lastAnomaly.index === s.count - 1) {
      speak(UI_TEXT.anomalySpoken(channel.metric.label, formatValue(channel.metric, s.lastAnomaly.value), s.anomalyCount));
    } else if (manual) {
      speak(UI_TEXT.sampleSpoken(channel.metric.label, formatValue(channel.metric, s.latest)));
    }
  }

  function tickAll() {
    state.samples += 1;
    for (const channel of channels) {
      channel.monitor.pushSample(channel.generator.next(true));
      render(channel);
      speakFor(channel);
    }
  }

  function setStatus() {
    if (reduced) statusEl.textContent = UI_TEXT.reducedMotion;
    else statusEl.textContent = state.running ? UI_TEXT.running(SPEEDS[state.speed]) : UI_TEXT.paused;
    toggleBtn.textContent = state.running ? UI_TEXT.pauseLabel : UI_TEXT.resumeLabel;
    toggleBtn.dataset.running = String(state.running);
    toggleBtn.disabled = reduced;
    app.classList.toggle('is-paused', !state.running);
  }

  function clearTimer() {
    if (state.timer !== null) clearInterval(state.timer);
    state.timer = null;
  }

  function start() {
    if (reduced || state.timer !== null) return;
    state.running = true;
    state.timer = setInterval(tickAll, SPEEDS[state.speed]);
    setStatus();
  }

  function stop() {
    state.running = false;
    clearTimer();
    setStatus();
  }

  function destroy() {
    stop();
    clearTimeout(state.flushTimer);
    state.flushTimer = null;
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('pagehide', destroy);
    window.removeEventListener('resize', onResize);
  }

  function onVisibility() {
    if (document.hidden) {
      resumeAfterHidden = state.running;
      clearTimer();
    } else if (resumeAfterHidden) {
      resumeAfterHidden = false;
      state.timer = setInterval(tickAll, SPEEDS[state.speed]);
    }
  }

  toggleBtn.addEventListener('click', () => {
    if (state.running) stop();
    else start();
    speak(state.running ? UI_TEXT.resumedSpoken : UI_TEXT.pausedSpoken);
  });
  stepBtn.addEventListener('click', tickAll);
  resetBtn.addEventListener('click', () => {
    state.samples = 0;
    channels.forEach((c) => {
      prefill(c);
      render(c, true);
    });
    feedEl?.replaceChildren(el('li', { class: 'feed__empty', 'data-feed-empty': '' }, UI_TEXT.feedEmpty));
    speak(UI_TEXT.resetSpoken);
  });
  if (sensitivity) {
    const apply = () => {
      thresholdZ = Number(sensitivity.value) || 3;
      if (sensitivityOut) sensitivityOut.textContent = thresholdZ.toFixed(1);
      channels.forEach((c) => {
        c.monitor.thresholdZ = thresholdZ;
        render(c, true);
      });
    };
    sensitivity.addEventListener('input', apply);
    sensitivity.addEventListener('change', apply);
    if (sensitivityOut) sensitivityOut.textContent = thresholdZ.toFixed(1);
  }
  for (const btn of speedButtons) {
    btn.addEventListener('click', () => {
      state.speed = btn.dataset.speed;
      speedButtons.forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      if (state.timer !== null) {
        clearTimer();
        state.timer = setInterval(tickAll, SPEEDS[state.speed]);
      }
      setStatus();
    });
  }
  let resizeFrame = 0;
  const onResize = () => {
    if (resizeFrame) return;
    resizeFrame = requestAnimationFrame(() => {
      resizeFrame = 0;
      channels.forEach((c) => render(c));
    });
  };
  window.addEventListener('resize', onResize);
  motionQuery.addEventListener('change', (event) => {
    reduced = event.matches;
    if (reduced) stop();
    else setStatus();
  });
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pagehide', destroy);

  channels.forEach((c) => {
    prefill(c);
    render(c, true);
  });
  setStatus();
  start();
  return { destroy, tick: tickAll, channels, stop, start };
}

if (typeof document !== 'undefined' && typeof window !== 'undefined' && document.querySelector('[data-sparkline-app]')) {
  window.sparklineMonitor = mountSparklineMonitor();
}

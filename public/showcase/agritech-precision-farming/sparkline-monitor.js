/**
 * Agritech Precision Farming - Live Soil Sensor Sparklines - real-time SVG sparkline stream and anomaly highlighter.
 *
 * Isolated module: nothing outside this folder is touched or required.
 *  - Engine (pure, no DOM): RingBuffer, createStreamGenerator, statistics helpers,
 *    detectAnomalyIndices, buildLinePath and the AgritechPrecisionFarmingSparklineMonitor class.
 *  - UI (browser only): mountSparklineMonitor() builds one chart card per metric
 *    inside [data-sparkline-app] and is only invoked when that element exists, so
 *    the file can be imported from `node --test` without a DOM.
 */

/** Demo metrics for this showcase. Values are synthetic and seeded. */
export const SPARKLINE_METRICS = [
  {
    id: 'moisture',
    label: 'Soil moisture',
    hint: 'volumetric water content, zone B',
    unit: '%',
    decimals: 1,
    injectLabel: 'Inject dry-out',
    noteHigh: 'Saturation: check the drainage and valve state.',
    noteLow: 'Sudden dry-out: check the irrigation valve and line pressure.',
    stream: {
      seed: 5705,
      base: 34,
      noise: 0.8,
      drift: 1.2,
      period: 70,
      min: 0,
      max: 100,
      spikeProbability: 0.012,
      spikeSize: -13
    }
  },
  {
    id: 'temperature',
    label: 'Soil temperature',
    hint: 'probe at 15 cm depth',
    unit: '°C',
    decimals: 1,
    injectLabel: 'Inject heat spike',
    noteHigh: 'Heat spike: check shade cover and sensor placement.',
    noteLow: 'Cold snap: protect seedlings.',
    stream: {
      seed: 4075,
      base: 21.4,
      noise: 0.25,
      drift: 0.45,
      period: 56,
      min: -10,
      max: 60,
      spikeProbability: 0.012,
      spikeSize: 7
    }
  }
];

/* ------------------------------------------------------------------ */
/* Ring buffer                                                         */
/* ------------------------------------------------------------------ */

/** Fixed-capacity buffer that keeps the latest `capacity` items. */
export class RingBuffer {
  constructor(capacity) {
    if (!Number.isInteger(capacity) || capacity < 1) {
      throw new RangeError('RingBuffer capacity must be a positive integer');
    }
    this.capacity = capacity;
    this._items = new Array(capacity);
    this._start = 0;
    this._size = 0;
  }

  get length() {
    return this._size;
  }

  /** Appends a value; returns the evicted value once the buffer is full. */
  push(value) {
    if (this._size < this.capacity) {
      this._items[(this._start + this._size) % this.capacity] = value;
      this._size += 1;
      return undefined;
    }
    const evicted = this._items[this._start];
    this._items[this._start] = value;
    this._start = (this._start + 1) % this.capacity;
    return evicted;
  }

  /** Oldest item is index 0. */
  get(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this._size) return undefined;
    return this._items[(this._start + index) % this.capacity];
  }

  toArray() {
    const out = new Array(this._size);
    for (let i = 0; i < this._size; i += 1) out[i] = this._items[(this._start + i) % this.capacity];
    return out;
  }

  clear() {
    this._items = new Array(this.capacity);
    this._start = 0;
    this._size = 0;
  }
}

/* ------------------------------------------------------------------ */
/* Seeded stream generator                                             */
/* ------------------------------------------------------------------ */

/** mulberry32: small deterministic PRNG returning floats in [0, 1). */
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
 * Deterministic telemetry stream: baseline + slow sine drift + gaussian noise,
 * with optional random spikes. The same seed always yields the same sequence.
 * Every next() call consumes a fixed number of random draws, so injecting a
 * spike never changes what the later samples would have been.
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
    spikeSize = noise * 6
  } = options;
  const random = mulberry32(seed);
  let tick = 0;
  const factor = 10 ** decimals;

  function gaussian() {
    const u = Math.max(random(), 1e-12);
    const v = random();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  function emit(extra, allowAutoSpike) {
    const g = gaussian();
    const roll = random();
    const wave = drift * Math.sin((2 * Math.PI * tick) / Math.max(period, 1));
    tick += 1;
    let value = base + wave + noise * g + extra;
    if (allowAutoSpike && roll < spikeProbability) value += spikeSize;
    value = Math.min(max, Math.max(min, value));
    return Math.round(value * factor) / factor;
  }

  return {
    /** Next regular sample. Pass false to disable random spikes (used for pre-fill). */
    next(allowAutoSpike = true) {
      return emit(0, allowAutoSpike);
    },
    /** Next sample with an explicit extra offset (the "inject spike" button). */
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

export function mean(values) {
  if (!values.length) return 0;
  let sum = 0;
  for (const v of values) sum += v;
  return sum / values.length;
}

/** Population standard deviation, two-pass for numerical stability. */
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

const MAD_SCALE = 0.6745; // makes the modified z-score comparable to a z-score
const MEAN_AD_SCALE = 1.2533; // fallback scale when more than half the values are equal

function floorSigma(sd, center) {
  return Math.max(sd, 1e-9 * Math.max(1, Math.abs(center)));
}

/**
 * Scores one value against a baseline array.
 * Returns { z, modifiedZ } and never NaN: a constant baseline gives 0 for an
 * equal value and +/-large finite numbers otherwise.
 */
export function scoreAgainst(baseline, value) {
  const m = mean(baseline);
  const sd = floorSigma(stdDev(baseline), m);
  const z = (value - m) / sd;
  const med = median(baseline);
  let spread = mad(baseline) / MAD_SCALE;
  if (spread === 0) {
    let meanAd = 0;
    for (const v of baseline) meanAd += Math.abs(v - med);
    spread = (MEAN_AD_SCALE * meanAd) / baseline.length;
  }
  const modifiedZ = (value - med) / floorSigma(spread, med);
  return { z, modifiedZ };
}

// A sample this far out is a clear outlier: it is scored and flagged, but kept out of
// later baselines so one spike does not widen the spread and hide the next one. Milder
// excursions stay in the baseline, so a slow trend does not cascade into a run of flags.
const OUTLIER_Z = 6;
const OUTLIER_MAD = 7;

/**
 * Scores one sample against its baseline values (never NaN). Samples scored during
 * warm-up are never marked as outliers, otherwise the baseline could never form.
 */
export function scoreSample(baseline, value, warmup = 10) {
  const { z, modifiedZ } = scoreAgainst(baseline, value);
  return {
    value,
    z,
    modifiedZ,
    baselineCount: baseline.length,
    outlier: baseline.length >= Math.max(warmup, 2) && (Math.abs(z) > OUTLIER_Z || Math.abs(modifiedZ) > OUTLIER_MAD)
  };
}

/**
 * Decides whether a scored sample is an anomaly.
 * mode: 'either' (z or MAD), 'z', 'mad' or 'both'. Samples whose baseline holds
 * fewer than `warmup` points are never flagged. Returns 'z', 'mad', 'z+mad' or null.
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

/**
 * Batch detector. Every sample is scored against the up-to-`window` samples before
 * it (clear outliers excluded). Returns [{ index, value, z, modifiedZ, method }].
 */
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
/* SVG path building                                                   */
/* ------------------------------------------------------------------ */

const fmt = (n) => String(Math.round(n * 100) / 100);

/**
 * Maps values to plot points. x grows from the left padding in steps of
 * innerWidth / (capacity - 1); y is min/max scaled (higher value = higher on
 * screen). A flat or single-value series is drawn on the vertical middle line.
 */
export function plotPoints(values, width, height, options = {}) {
  const { padding = 6, capacity = values.length, domain = null } = options;
  const innerW = Math.max(width - padding * 2, 0);
  const innerH = Math.max(height - padding * 2, 0);
  let lo = domain ? domain[0] : Math.min(...values);
  let hi = domain ? domain[1] : Math.max(...values);
  if (!values.length) return [];
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
    lo = 0;
    hi = 0;
  }
  const span = hi - lo;
  const step = capacity > 1 ? innerW / (capacity - 1) : 0;
  return values.map((value, index) => {
    const ratio = span > 0 ? (value - lo) / span : 0.5;
    const clamped = Math.min(1, Math.max(0, ratio));
    return { index, value, x: padding + index * step, y: padding + (1 - clamped) * innerH };
  });
}

/** Line path "d" for the points; `smooth` joins them with quadratic midpoints. */
export function buildLinePath(points, smooth = false) {
  if (!points.length) return '';
  let d = `M${fmt(points[0].x)} ${fmt(points[0].y)}`;
  if (points.length === 1) return d;
  if (!smooth) {
    for (let i = 1; i < points.length; i += 1) d += ` L${fmt(points[i].x)} ${fmt(points[i].y)}`;
    return d;
  }
  for (let i = 1; i < points.length - 1; i += 1) {
    const mx = (points[i].x + points[i + 1].x) / 2;
    const my = (points[i].y + points[i + 1].y) / 2;
    d += ` Q${fmt(points[i].x)} ${fmt(points[i].y)} ${fmt(mx)} ${fmt(my)}`;
  }
  const last = points[points.length - 1];
  return `${d} L${fmt(last.x)} ${fmt(last.y)}`;
}

/** Closed area path under the line down to the bottom edge. */
export function buildAreaPath(points, height, smooth = false, padding = 6) {
  if (!points.length) return '';
  const first = points[0];
  const last = points[points.length - 1];
  const bottom = fmt(height - padding);
  return `${buildLinePath(points, smooth)} L${fmt(last.x)} ${bottom} L${fmt(first.x)} ${bottom} Z`;
}

/* ------------------------------------------------------------------ */
/* Monitor                                                             */
/* ------------------------------------------------------------------ */

export class AgritechPrecisionFarmingSparklineMonitor {
  /**
   * @param {object} options capacity (window size), lookback (baseline size),
   *   warmup, thresholdZ, madThreshold, mode, padding, smooth
   */
  constructor(options = {}) {
    this.capacity = options.capacity ?? 60;
    this.warmup = options.warmup ?? 12;
    this.thresholdZ = options.thresholdZ ?? 3;
    this.madThreshold = options.madThreshold ?? 3.5;
    this.mode = options.mode ?? 'either';
    this.padding = options.padding ?? 6;
    this.smooth = options.smooth ?? false;
    this.lookback = options.lookback ?? this.capacity;
    this.buffer = new RingBuffer(this.capacity);
    this.scores = new RingBuffer(this.capacity);
    this.alerts = 0;
  }

  /** Adds a sample. Non-finite input is rejected and returns false. */
  pushSample(value) {
    const v = typeof value === 'number' ? value : Number.parseFloat(value);
    if (!Number.isFinite(v)) return false;
    // Score against the samples already in the window (arrival-time score), so a
    // sample's anomaly status stays stable while it scrolls across the chart.
    const baseline = [];
    const start = Math.max(0, this.buffer.length - this.lookback);
    for (let i = start; i < this.buffer.length; i += 1) {
      if (!this.scores.get(i).outlier) baseline.push(this.buffer.get(i));
    }
    const score = scoreSample(baseline, v, this.warmup);
    this.buffer.push(v);
    this.scores.push(score);
    if (classifyScore(score, this._options())) this.alerts += 1;
    return true;
  }

  _options(thresholdZ = this.thresholdZ) {
    return { thresholdZ, madThreshold: this.madThreshold, warmup: this.warmup, mode: this.mode };
  }

  get values() {
    return this.buffer.toArray();
  }

  clear() {
    this.buffer.clear();
    this.scores.clear();
    this.alerts = 0;
  }

  /** Anomalies in the current window; `thresholdZ` overrides the configured one. */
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

  /** Plot points with an `anomaly` flag, scaled into width x height. */
  getPlotPoints(width, height, thresholdZ = this.thresholdZ) {
    const hits = new Set(this.detectAnomalies(thresholdZ).map((a) => a.index));
    return plotPoints(this.buffer.toArray(), width, height, {
      padding: this.padding,
      capacity: this.capacity
    }).map((p) => ({ ...p, anomaly: hits.has(p.index) }));
  }

  /** SVG path "d" for the sparkline line. Empty string when there is no data. */
  buildSvgPath(width, height) {
    return buildLinePath(this.getPlotPoints(width, height), this.smooth);
  }

  /** Closed path for the gradient fill under the line. */
  buildAreaPath(width, height) {
    return buildAreaPath(this.getPlotPoints(width, height), height, this.smooth, this.padding);
  }

  getSummaryStats() {
    const values = this.buffer.toArray();
    const anomalies = this.detectAnomalies();
    const last = anomalies.length ? anomalies[anomalies.length - 1] : null;
    if (!values.length) {
      return { count: 0, min: null, max: null, mean: null, std: 0, latest: null, anomalyCount: 0, alerts: this.alerts, lastAnomaly: null };
    }
    return {
      count: values.length,
      min: Math.min(...values),
      max: Math.max(...values),
      mean: mean(values),
      std: stdDev(values),
      latest: values[values.length - 1],
      anomalyCount: anomalies.length,
      alerts: this.alerts,
      lastAnomaly: last
    };
  }
}

/* ------------------------------------------------------------------ */
/* Browser UI                                                          */
/* ------------------------------------------------------------------ */

const SVG_NS = 'http://www.w3.org/2000/svg';
const VIEW_W = 600;
const VIEW_H = 200;
const TICK_MS = 700;
const ANNOUNCE_GAP_MS = 4000;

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

function formatValue(metric, value) {
  if (value === null || value === undefined) return '-';
  return `${value.toFixed(metric.decimals)}${metric.unit ? ` ${metric.unit}` : ''}`;
}

export function mountSparklineMonitor(root = document) {
  const app = root.querySelector('[data-sparkline-app]');
  if (!app) return null;
  const channelsHost = app.querySelector('[data-channels]');
  const toggleBtn = app.querySelector('[data-action="toggle"]');
  const stepBtn = app.querySelector('[data-action="step"]');
  const resetBtn = app.querySelector('[data-action="reset"]');
  const thresholdInput = app.querySelector('[data-threshold]');
  const thresholdOut = app.querySelector('[data-threshold-out]');
  const statusEl = app.querySelector('[data-status]');
  const liveEl = app.querySelector('[data-live]');
  const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

  const state = { running: false, timer: null, flushTimer: null, lastAnnounce: 0, pending: null, tickCount: 0 };
  let reduced = motionQuery.matches;
  let thresholdZ = Number(thresholdInput?.value) || 3;

  const channels = SPARKLINE_METRICS.map((metric, i) => {
    const monitor = new AgritechPrecisionFarmingSparklineMonitor({ capacity: 60, warmup: 20, thresholdZ, smooth: true });
    const channel = { metric, monitor, uid: `${metric.id}-${i}`, labelTick: 0, lastLabel: '' };
    channel.generator = createStreamGenerator({ ...metric.stream, decimals: metric.decimals });
    channel.card = buildCard(channel);
    channelsHost.appendChild(channel.card.root);
    return channel;
  });

  function prefill(channel) {
    channel.monitor.clear();
    channel.generator = createStreamGenerator({ ...channel.metric.stream, decimals: channel.metric.decimals });
    for (let i = 0; i < channel.monitor.capacity - 8; i += 1) channel.monitor.pushSample(channel.generator.next(false));
    channel.monitor.alerts = 0;
  }

  function buildCard(channel) {
    const { metric, uid } = channel;
    const root = el('article', { class: 'spark-card', 'data-metric': metric.id });
    const head = el('header', { class: 'spark-card__head' });
    const titles = el('div');
    titles.append(el('h2', { class: 'spark-card__title', id: `t-${uid}` }, metric.label), el('p', { class: 'spark-card__hint' }, metric.hint));
    const latest = el('p', { class: 'spark-card__latest', 'aria-hidden': 'true' });
    head.append(titles, latest);

    const svg = svgEl('svg', { class: 'spark-svg', viewBox: `0 0 ${VIEW_W} ${VIEW_H}`, role: 'img', 'aria-labelledby': `t-${uid}` });
    const defs = svgEl('defs');
    const grad = svgEl('linearGradient', { id: `g-${uid}`, x1: '0', y1: '0', x2: '0', y2: '1' });
    grad.append(svgEl('stop', { offset: '0%', class: 'spark-grad-top' }), svgEl('stop', { offset: '100%', class: 'spark-grad-bottom' }));
    defs.appendChild(grad);
    const band = svgEl('rect', { class: 'spark-band', x: '0', width: String(VIEW_W), y: '0', height: '0' });
    const area = svgEl('path', { class: 'spark-area', fill: `url(#g-${uid})` });
    const line = svgEl('path', { class: 'spark-line', fill: 'none' });
    const marks = svgEl('g', { class: 'spark-marks' });
    const dot = svgEl('circle', { class: 'spark-last', r: '4' });
    svg.append(defs, band, area, line, dot, marks);

    const stats = el('dl', { class: 'spark-stats' });
    const statEls = {};
    for (const key of ['min', 'max', 'avg', 'std', 'anomalies']) {
      const cell = el('div', { class: 'spark-stats__cell' });
      statEls[key] = el('dd');
      cell.append(el('dt', {}, key === 'avg' ? 'Avg' : key === 'std' ? 'Std dev' : key[0].toUpperCase() + key.slice(1)), statEls[key]);
      stats.appendChild(cell);
    }

    const foot = el('div', { class: 'spark-card__foot' });
    const inject = el('button', { type: 'button', class: 'btn btn--warn' }, metric.injectLabel);
    const log = el('p', { class: 'spark-log' });
    foot.append(inject, log);
    root.append(head, svg, stats, foot);

    inject.addEventListener('click', () => {
      channel.monitor.pushSample(channel.generator.inject(metric.stream.spikeSize));
      render(channel, true);
      announceFor(channel, true);
    });
    return { root, svg, band, area, line, marks, dot, latest, statEls, log };
  }

  function render(channel, forceLabel = false) {
    const { monitor, metric, card } = channel;
    const s = monitor.getSummaryStats();
    const points = monitor.getPlotPoints(VIEW_W, VIEW_H);
    card.line.setAttribute('d', buildLinePath(points, true));
    card.area.setAttribute('d', buildAreaPath(points, VIEW_H, true));
    card.marks.replaceChildren();
    for (const p of points) {
      if (!p.anomaly) continue;
      card.marks.append(svgEl('circle', { class: 'spark-pulse', cx: fmt(p.x), cy: fmt(p.y), r: '5' }), svgEl('circle', { class: 'spark-anomaly', cx: fmt(p.x), cy: fmt(p.y), r: '5' }));
    }
    const lastPoint = points[points.length - 1];
    if (lastPoint) {
      card.dot.setAttribute('cx', fmt(lastPoint.x));
      card.dot.setAttribute('cy', fmt(lastPoint.y));
      card.dot.removeAttribute('hidden');
    } else {
      card.dot.setAttribute('hidden', '');
    }
    // Expected band: mean +/- threshold * sigma of the window, mapped with the same scale.
    if (s.count > monitor.warmup && s.std > 0) {
      const values = monitor.values;
      const lo = Math.min(...values);
      const hi = Math.max(...values);
      const span = hi - lo;
      const toY = (v) => 6 + (1 - Math.min(1, Math.max(0, span > 0 ? (v - lo) / span : 0.5))) * (VIEW_H - 12);
      const top = toY(s.mean + thresholdZ * s.std);
      const bottom = toY(s.mean - thresholdZ * s.std);
      card.band.setAttribute('y', fmt(top));
      card.band.setAttribute('height', fmt(Math.max(bottom - top, 0)));
    } else {
      card.band.setAttribute('height', '0');
    }
    card.latest.textContent = formatValue(metric, s.latest);
    card.statEls.min.textContent = formatValue(metric, s.min);
    card.statEls.max.textContent = formatValue(metric, s.max);
    card.statEls.avg.textContent = formatValue(metric, s.mean);
    card.statEls.std.textContent = s.std.toFixed(metric.decimals + 1);
    card.statEls.anomalies.textContent = String(s.anomalyCount);
    card.root.classList.toggle('is-alert', s.lastAnomaly !== null && s.lastAnomaly.index === s.count - 1);
    if (s.lastAnomaly) {
      const dir = s.lastAnomaly.value >= s.mean ? metric.noteHigh : metric.noteLow;
      card.log.textContent = `Last anomaly: ${formatValue(metric, s.lastAnomaly.value)} (z ${s.lastAnomaly.z.toFixed(1)}). ${dir}`;
    } else {
      card.log.textContent = 'No anomalies in the current window.';
    }
    // Throttle label changes so assistive tech is not flooded: only on anomaly change or every 10 ticks.
    channel.labelTick += 1;
    if (forceLabel || channel.labelTick % 10 === 1 || !channel.lastLabel) {
      const label = `${metric.label} sparkline. Latest ${formatValue(metric, s.latest)}, ${s.anomalyCount} ${s.anomalyCount === 1 ? 'anomaly' : 'anomalies'} in the last ${s.count} samples.`;
      if (label !== channel.lastLabel) {
        card.svg.setAttribute('aria-label', label);
        channel.lastLabel = label;
      }
    }
  }

  function announce(message) {
    const now = Date.now();
    state.pending = message;
    if (now - state.lastAnnounce >= ANNOUNCE_GAP_MS) {
      flushAnnouncement();
    } else if (!state.flushTimer) {
      state.flushTimer = setTimeout(flushAnnouncement, ANNOUNCE_GAP_MS - (now - state.lastAnnounce));
    }
  }

  function flushAnnouncement() {
    clearTimeout(state.flushTimer);
    state.flushTimer = null;
    if (state.pending === null) return;
    liveEl.textContent = state.pending;
    state.pending = null;
    state.lastAnnounce = Date.now();
  }

  /** Only announces when the newest sample is itself an anomaly. */
  function announceFor(channel, manual = false) {
    const s = channel.monitor.getSummaryStats();
    if (s.lastAnomaly && s.lastAnomaly.index === s.count - 1) {
      announce(`${channel.metric.label} anomaly: ${formatValue(channel.metric, s.lastAnomaly.value)}. ${s.anomalyCount} in window.`);
    } else if (manual) {
      announce(`${channel.metric.label} sample added: ${formatValue(channel.metric, s.latest)}.`);
    }
  }

  function tickAll() {
    state.tickCount += 1;
    for (const channel of channels) {
      channel.monitor.pushSample(channel.generator.next(true));
      render(channel);
      announceFor(channel);
    }
  }

  function setStatus() {
    if (reduced) {
      statusEl.textContent = 'Reduced motion is on: the live stream stays paused. Use Step to add one sample.';
    } else {
      statusEl.textContent = state.running ? 'Streaming live, one sample every 0.7 s.' : 'Paused. Resume or step to continue.';
    }
    toggleBtn.textContent = state.running ? 'Pause stream' : 'Resume stream';
    toggleBtn.setAttribute('aria-pressed', String(state.running));
    toggleBtn.disabled = reduced;
    app.classList.toggle('is-paused', !state.running);
  }

  function start() {
    if (reduced || state.timer !== null) return;
    state.running = true;
    state.timer = setInterval(tickAll, TICK_MS);
    setStatus();
  }

  function stop() {
    state.running = false;
    if (state.timer !== null) clearInterval(state.timer);
    state.timer = null;
    setStatus();
  }

  function destroy() {
    stop();
    clearTimeout(state.flushTimer);
    state.flushTimer = null;
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('pagehide', destroy);
  }

  let resumeAfterHidden = false;
  function onVisibility() {
    if (document.hidden) {
      resumeAfterHidden = state.running;
      if (state.timer !== null) clearInterval(state.timer);
      state.timer = null;
    } else if (resumeAfterHidden) {
      resumeAfterHidden = false;
      state.timer = setInterval(tickAll, TICK_MS);
    }
  }

  toggleBtn.addEventListener('click', () => {
    if (state.running) stop();
    else start();
    announce(state.running ? 'Stream resumed.' : 'Stream paused.');
  });
  stepBtn.addEventListener('click', tickAll);
  resetBtn.addEventListener('click', () => {
    channels.forEach((c) => { prefill(c); render(c, true); });
    announce('Stream reset.');
  });
  thresholdInput.addEventListener('input', () => {
    thresholdZ = Number(thresholdInput.value);
    thresholdOut.textContent = thresholdZ.toFixed(1);
    thresholdInput.setAttribute('aria-valuetext', `z threshold ${thresholdZ.toFixed(1)}`);
    channels.forEach((c) => {
      c.monitor.thresholdZ = thresholdZ;
      render(c, true);
    });
  });
  motionQuery.addEventListener('change', (event) => {
    reduced = event.matches;
    if (reduced) stop();
    else setStatus();
  });
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pagehide', destroy);

  channels.forEach((c) => { prefill(c); render(c, true); });
  thresholdOut.textContent = thresholdZ.toFixed(1);
  setStatus();
  start();
  return { destroy, tick: tickAll, channels };
}

if (typeof document !== 'undefined' && typeof window !== 'undefined' && document.querySelector('[data-sparkline-app]')) {
  window.sparklineMonitor = mountSparklineMonitor();
}

/**
 * Synapse Academy - real-time SVG sparkline stream with anomaly highlighter.
 *
 * The engine (ring buffer, rolling stats, z-score / MAD scoring, SVG path
 * building, seeded stream generator) is pure and runs under `node --test`.
 * The DOM view at the bottom only runs in a browser.
 */

export const SPARKLINE_PROFILE = {
  brand: 'Synapse Academy',
  metric: 'Quiz completion rate',
  unit: '%',
  subject: 'percent of learners completing the quiz',
  decimals: 1,
  noun: 'Cohort',
  emptyLog: 'No unusual completion rates in the current window.',
  labels: {
    pause: 'Pause rate stream',
    resume: 'Resume rate stream'
  },
  notes: {
    high: 'Completion jumped well above normal: check for a leaked answer key or a skipped quiz step.',
    low: 'Completion fell sharply: learners may be stuck on a question or the quiz is failing to load.'
  },
  chart: {
    w: 600,
    h: 170
  },
  monitor: {
    capacity: 60,
    warmup: 12,
    threshold: 3.5
  },
  intervalMs: 1000,
  stream: {
    seed: 5374,
    base: 78,
    amplitude: 4,
    noise: 1.6,
    period: 32,
    floor: 0,
    ceil: 100,
    spikeRate: 0.014,
    calmSteps: 40,
    spikeSize: -34
  }
};

const MAX_SCORE = 99;
const EPSILON = 1e-9;
const MAD_TO_SIGMA = 1.4826;
const MEAN_ABS_TO_SIGMA = 1.2533;
const METHODS = ['either', 'both', 'z', 'mad'];

/* ---------- small pure helpers ---------- */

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

/** Deviation divided by scale, always finite, never NaN. */
export function safeScore(deviation, scale, reference = 0) {
  const limit = EPSILON * Math.max(1, Math.abs(reference));
  if (scale > limit) {
    return Math.max(-MAX_SCORE, Math.min(MAX_SCORE, deviation / scale));
  }
  if (Math.abs(deviation) <= limit) return 0;
  return deviation > 0 ? MAX_SCORE : -MAX_SCORE;
}

function median(sorted) {
  const n = sorted.length;
  if (n === 0) return 0;
  const mid = n >> 1;
  return n % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Welford pass over an array: count, mean, population variance, std. */
export function welford(values) {
  let count = 0;
  let mean = 0;
  let m2 = 0;
  for (const x of values) {
    count += 1;
    const delta = x - mean;
    mean += delta / count;
    m2 += delta * (x - mean);
  }
  const variance = count > 0 ? Math.max(0, m2 / count) : 0;
  return { count, mean, variance, std: Math.sqrt(variance) };
}

function fmt(n) {
  return (Math.round(n * 100) / 100).toFixed(2);
}

/* ---------- seeded demo stream ---------- */

export function createStreamGenerator(options = {}) {
  const o = { ...SPARKLINE_PROFILE.stream, ...options };
  const rng = createRng(o.seed);
  let step = 0;
  let pending = 0;

  function gauss() {
    const u1 = Math.max(rng(), 1e-12);
    const u2 = rng();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  }

  return {
    next() {
      let value = o.base + o.amplitude * Math.sin((2 * Math.PI * step) / o.period);
      value += gauss() * o.noise;
      const roll = o.spikeRate > 0 ? rng() : 1;
      if (roll < o.spikeRate && step >= o.calmSteps) {
        value += o.spikeSize * (0.75 + 0.5 * rng());
      }
      if (pending) {
        value += pending;
        pending = 0;
      }
      step += 1;
      const ceil = Number.isFinite(Number(o.ceil)) ? Number(o.ceil) : Infinity;
      return Math.round(Math.min(ceil, Math.max(o.floor, value)) * 100) / 100;
    },
    injectSpike(size = o.spikeSize) {
      pending = Number.isFinite(Number(size)) ? Number(size) : o.spikeSize;
    },
    get step() {
      return step;
    }
  };
}

/* ---------- announcements that do not spam ---------- */

export function createAnnouncer({ gapMs = 5000, now = () => Date.now() } = {}) {
  let last = -Infinity;
  let lastText = '';
  return {
    /** Returns the text to announce, or null when it should stay quiet. */
    next(text, { force = false } = {}) {
      const t = now();
      if (!text || text === lastText) return null;
      if (!force && t - last < gapMs) return null;
      last = t;
      lastText = text;
      return text;
    }
  };
}

export function buildAriaLabel(summary, profile = SPARKLINE_PROFILE) {
  if (!summary.count) return `${profile.metric} sparkline, no samples yet.`;
  const n = summary.anomalyCount;
  const anomalies = n === 0 ? 'no anomalies' : n === 1 ? '1 anomaly' : `${n} anomalies`;
  return (
    `${profile.metric} sparkline over the last ${summary.count} samples. ` +
    `Latest ${summary.latest.toFixed(profile.decimals)} ${profile.unit}, ` +
    `range ${summary.min.toFixed(profile.decimals)} to ${summary.max.toFixed(profile.decimals)}, ${anomalies}.`
  );
}

/** 'high' when the larger score is positive, 'low' when it is negative. */
export function anomalyDirection(item) {
  const z = Number(item && item.z) || 0;
  const mad = Number(item && item.mad) || 0;
  const pick = Math.abs(mad) > Math.abs(z) ? mad : z;
  return pick < 0 ? 'low' : 'high';
}

/** Domain note for a flagged sample, chosen by direction. */
export function describeAnomaly(item, profile = SPARKLINE_PROFILE) {
  const notes = (profile && profile.notes) || {};
  return notes[anomalyDirection(item)] || '';
}

/* ---------- engine ---------- */

export class EdtechAcademySparklineMonitor {
  constructor(options = {}) {
    this.capacity = clampInt(options.capacity, 2, 5000, 60);
    this.warmup = clampInt(options.warmup, 2, this.capacity, Math.min(12, this.capacity));
    this.threshold = positive(options.threshold, 3.5);
    this.method = METHODS.includes(options.method) ? options.method : 'either';
    this.values = new Float64Array(this.capacity);
    this.zScores = new Float64Array(this.capacity);
    this.madScores = new Float64Array(this.capacity);
    this.scored = new Uint8Array(this.capacity);
    this.head = 0;
    this.size = 0;
    this.total = 0;
  }

  reset() {
    this.head = 0;
    this.size = 0;
    this.total = 0;
    this.values.fill(0);
    this.zScores.fill(0);
    this.madScores.fill(0);
    this.scored.fill(0);
  }

  physical(i) {
    return (this.head - this.size + i + this.capacity * 2) % this.capacity;
  }

  /** Oldest to newest copy of the current window. */
  toArray() {
    const out = new Array(this.size);
    for (let i = 0; i < this.size; i += 1) out[i] = this.values[this.physical(i)];
    return out;
  }

  /**
   * Add one sample. Each sample is scored against the window that existed
   * before it, so a spike cannot hide itself by inflating its own baseline.
   * Non-finite input is ignored and returns null.
   */
  pushSample(value) {
    if (value === null || value === '' || typeof value === 'boolean') return null;
    const x = Number(value);
    if (!Number.isFinite(x)) return null;

    let z = 0;
    let mad = 0;
    const scored = this.total >= this.warmup && this.size >= 2;
    if (scored) {
      const base = this.toArray();
      const stats = welford(base);
      z = safeScore(x - stats.mean, stats.std, stats.mean);

      const sorted = base.slice().sort((a, b) => a - b);
      const med = median(sorted);
      const dev = sorted.map((v) => Math.abs(v - med)).sort((a, b) => a - b);
      let sigma = MAD_TO_SIGMA * median(dev);
      if (sigma <= EPSILON * Math.max(1, Math.abs(med))) {
        let meanAbs = 0;
        for (const v of base) meanAbs += Math.abs(v - med);
        sigma = (MEAN_ABS_TO_SIGMA * meanAbs) / base.length;
      }
      mad = safeScore(x - med, sigma, med);
    }

    const slot = this.head;
    this.values[slot] = x;
    this.zScores[slot] = z;
    this.madScores[slot] = mad;
    this.scored[slot] = scored ? 1 : 0;
    this.head = (this.head + 1) % this.capacity;
    this.size = Math.min(this.size + 1, this.capacity);
    this.total += 1;

    return {
      id: this.total - 1,
      value: x,
      z,
      mad,
      scored,
      anomaly: scored && this.isFlagged(z, mad, this.threshold)
    };
  }

  isFlagged(z, mad, threshold = this.threshold) {
    const zHit = Math.abs(z) > threshold;
    const mHit = Math.abs(mad) > threshold;
    if (this.method === 'z') return zHit;
    if (this.method === 'mad') return mHit;
    if (this.method === 'both') return zHit && mHit;
    return zHit || mHit;
  }

  /** Anomalies currently inside the window for the given threshold. */
  detectAnomalies(thresholdZ = this.threshold) {
    const limit = positive(thresholdZ, this.threshold);
    const found = [];
    for (let i = 0; i < this.size; i += 1) {
      const p = this.physical(i);
      if (!this.scored[p]) continue;
      if (this.isFlagged(this.zScores[p], this.madScores[p], limit)) {
        found.push({
          index: i,
          id: this.total - this.size + i,
          value: this.values[p],
          z: this.zScores[p],
          mad: this.madScores[p]
        });
      }
    }
    return found;
  }

  /** Mean and standard deviation of the current window (Welford, population). */
  getRollingStats() {
    const stats = welford(this.toArray());
    return { count: stats.count, mean: stats.mean, variance: stats.variance, std: stats.std };
  }

  getSummaryStats(thresholdZ = this.threshold) {
    const data = this.toArray();
    const rolling = welford(data);
    const anomalies = this.detectAnomalies(thresholdZ);
    return {
      count: data.length,
      total: this.total,
      latest: data.length ? data[data.length - 1] : 0,
      min: data.length ? Math.min(...data) : 0,
      max: data.length ? Math.max(...data) : 0,
      avg: rolling.mean,
      std: rolling.std,
      anomalyCount: anomalies.length,
      latestAnomaly: anomalies.length ? anomalies[anomalies.length - 1] : null,
      threshold: positive(thresholdZ, this.threshold),
      warmedUp: this.total >= this.warmup
    };
  }

  /**
   * Geometry for the chart: line path, closed area path and per-point
   * coordinates. Min/max scaling; a flat or single-sample series is drawn
   * centred so no coordinate is ever NaN.
   */
  buildSvgGeometry(width, height, options = {}) {
    const w = positive(width, 300);
    const h = positive(height, 80);
    const pad = Math.max(0, Number.isFinite(Number(options.padding)) ? Number(options.padding) : 6);
    const innerW = Math.max(0, w - pad * 2);
    const innerH = Math.max(0, h - pad * 2);
    const data = this.toArray();
    const empty = { line: '', area: '', points: [], min: 0, max: 0, flat: true };
    if (!data.length) return empty;

    let min = Infinity;
    let max = -Infinity;
    for (const v of data) {
      if (v < min) min = v;
      if (v > max) max = v;
    }
    const range = max - min;
    const flat = range <= EPSILON * Math.max(1, Math.abs(max));
    const stepX = this.capacity > 1 ? innerW / (this.capacity - 1) : 0;
    const flagged = new Set(this.detectAnomalies(options.thresholdZ).map((a) => a.index));

    const points = data.map((value, i) => {
      const x = data.length === 1 ? pad + innerW / 2 : pad + i * stepX;
      const y = flat ? pad + innerH / 2 : pad + innerH * (1 - (value - min) / range);
      return { x: Number(fmt(x)), y: Number(fmt(y)), value, index: i, anomaly: flagged.has(i) };
    });

    const line = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${fmt(p.x)} ${fmt(p.y)}`).join(' ');
    let area = '';
    if (points.length > 1) {
      const bottom = fmt(pad + innerH);
      const first = points[0];
      const last = points[points.length - 1];
      area = `${line} L${fmt(last.x)} ${bottom} L${fmt(first.x)} ${bottom} Z`;
    }
    return { line, area, points, min, max, flat };
  }

  buildSvgPath(width, height, options = {}) {
    return this.buildSvgGeometry(width, height, options).line;
  }
}

/* ---------- DOM view (browser only) ---------- */

const SVG_NS = 'http://www.w3.org/2000/svg';

export class EdtechAcademySparklineView {
  constructor(root, options = {}) {
    this.root = root;
    this.profile = options.profile || SPARKLINE_PROFILE;
    this.monitor = options.monitor || new EdtechAcademySparklineMonitor(this.profile.monitor);
    this.generator = options.generator || createStreamGenerator();
    this.intervalMs = options.intervalMs || this.profile.intervalMs || 900;
    this.viewW = (this.profile.chart && this.profile.chart.w) || 600;
    this.viewH = (this.profile.chart && this.profile.chart.h) || 170;
    this.announcer = createAnnouncer({ gapMs: 6000 });
    this.timer = null;
    this.running = false;
    this.hiddenPause = false;
    this.reducedMotion = false;
    this.logged = new Set();
    this.cleanups = [];
    this.bind();
  }

  q(id) {
    return this.root.querySelector(`[data-ref="${id}"]`);
  }

  on(target, type, handler) {
    target.addEventListener(type, handler);
    this.cleanups.push(() => target.removeEventListener(type, handler));
  }

  bind() {
    this.svg = this.q('svg');
    this.areaPath = this.q('area');
    this.linePath = this.q('line');
    this.markers = this.q('markers');
    this.toggleBtn = this.q('toggle');
    this.spikeBtn = this.q('spike');
    this.stepBtn = this.q('step');
    this.thresholdInput = this.q('threshold');
    this.thresholdOut = this.q('threshold-out');
    this.status = this.q('status');
    this.note = this.q('note');
    this.log = this.q('log');

    this.on(this.toggleBtn, 'click', () => this.toggle());
    this.on(this.spikeBtn, 'click', () => this.injectSpike());
    this.on(this.stepBtn, 'click', () => this.step());
    this.on(this.thresholdInput, 'input', () => {
      this.monitor.threshold = Number(this.thresholdInput.value);
      this.thresholdOut.textContent = `${this.monitor.threshold.toFixed(1)} sigma`;
      this.render();
    });

    if (typeof window !== 'undefined' && window.matchMedia) {
      const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.reducedMotion = mq.matches;
      const onChange = (e) => {
        this.reducedMotion = e.matches;
        this.applyMotion();
        if (e.matches) this.pause(true);
      };
      this.on(mq, 'change', onChange);
    }
    this.on(document, 'visibilitychange', () => this.onVisibility());
    this.on(window, 'pagehide', () => this.destroy());
  }

  start() {
    for (let i = 0; i < 40; i += 1) this.monitor.pushSample(this.generator.next());
    this.thresholdInput.value = String(this.monitor.threshold);
    this.thresholdOut.textContent = `${this.monitor.threshold.toFixed(1)} sigma`;
    this.applyMotion();
    this.render();
    if (this.reducedMotion) this.pause(true);
    else this.resume(true);
    return this;
  }

  applyMotion() {
    this.root.toggleAttribute('data-reduced-motion', this.reducedMotion);
    this.note.hidden = !this.reducedMotion;
  }

  resume(silent = false) {
    if (this.timer) return;
    this.running = true;
    this.timer = setInterval(() => this.step(), this.intervalMs);
    this.syncToggle();
    if (!silent) this.say('Stream resumed.', true);
  }

  pause(silent = false) {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.running = false;
    this.syncToggle();
    if (!silent) this.say('Stream paused.', true);
  }

  toggle() {
    this.hiddenPause = false;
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
    const labels = this.profile.labels || {};
    this.toggleBtn.textContent = this.running ? labels.pause || 'Pause stream' : labels.resume || 'Resume stream';
    this.toggleBtn.setAttribute('aria-pressed', String(!this.running));
    this.root.setAttribute('data-state', this.running ? 'live' : 'paused');
  }

  injectSpike() {
    this.generator.injectSpike();
    this.step(true);
  }

  step(force = false) {
    const result = this.monitor.pushSample(this.generator.next());
    this.render();
    if (result && result.anomaly) {
      const d = this.profile.decimals;
      const msg =
        `Anomaly: ${result.value.toFixed(d)} ${this.profile.unit}, ` +
        `${Math.max(Math.abs(result.z), Math.abs(result.mad)).toFixed(1)} sigma from normal. ${describeAnomaly(result, this.profile)}`.trim();
      this.say(msg, force);
    }
  }

  say(text, force) {
    const out = this.announcer.next(text, { force });
    if (out) this.status.textContent = out;
  }

  render() {
    const m = this.monitor;
    const d = this.profile.decimals;
    const summary = m.getSummaryStats();
    const geo = m.buildSvgGeometry(this.viewW, this.viewH, { padding: 10 });

    this.linePath.setAttribute('d', geo.line);
    this.areaPath.setAttribute('d', geo.area);
    this.svg.setAttribute('aria-label', buildAriaLabel(summary, this.profile));

    this.markers.textContent = '';
    geo.points.forEach((p, i) => {
      const last = i === geo.points.length - 1;
      if (!p.anomaly && !last) return;
      const g = document.createElementNS(SVG_NS, 'g');
      g.setAttribute('class', p.anomaly ? 'marker anomaly' : 'marker latest');
      if (p.anomaly) {
        const ring = document.createElementNS(SVG_NS, 'circle');
        ring.setAttribute('class', 'marker-pulse');
        ring.setAttribute('cx', p.x);
        ring.setAttribute('cy', p.y);
        ring.setAttribute('r', '7');
        g.appendChild(ring);
      }
      const dot = document.createElementNS(SVG_NS, 'circle');
      dot.setAttribute('class', 'marker-dot');
      dot.setAttribute('cx', p.x);
      dot.setAttribute('cy', p.y);
      dot.setAttribute('r', p.anomaly ? '4.5' : '3.5');
      g.appendChild(dot);
      this.markers.appendChild(g);
    });

    const set = (ref, text) => {
      this.q(ref).textContent = text;
    };
    set('stat-latest', summary.latest.toFixed(d));
    set('stat-min', summary.min.toFixed(d));
    set('stat-max', summary.max.toFixed(d));
    set('stat-avg', summary.avg.toFixed(d));
    set('stat-anomalies', String(summary.anomalyCount));
    this.root.setAttribute('data-anomalies', String(summary.anomalyCount));

    this.renderLog(m.detectAnomalies());
  }

  renderLog(anomalies) {
    const d = this.profile.decimals;
    const recent = anomalies.slice(-4).reverse();
    this.log.textContent = '';
    if (!recent.length) {
      const li = document.createElement('li');
      li.className = 'log-empty';
      li.textContent = this.profile.emptyLog || 'No anomalies in the current window.';
      this.log.appendChild(li);
      return;
    }
    for (const a of recent) {
      const li = document.createElement('li');
      const score = Math.max(Math.abs(a.z), Math.abs(a.mad));
      li.textContent = `${this.profile.noun || 'Sample'} #${a.id + 1}: ${a.value.toFixed(d)} ${this.profile.unit} (${score.toFixed(1)} sigma, ${anomalyDirection(a)})`;
      const note = describeAnomaly(a, this.profile);
      if (note) {
        const span = document.createElement('span');
        span.className = 'log-note';
        span.textContent = note;
        li.appendChild(span);
      }
      this.log.appendChild(li);
    }
  }

  destroy() {
    this.pause(true);
    this.cleanups.forEach((fn) => fn());
    this.cleanups = [];
  }
}

if (typeof document !== 'undefined') {
  const boot = () => {
    const root = document.querySelector('[data-sparkline-root]');
    if (root && !root.__sparkline) {
      root.__sparkline = new EdtechAcademySparklineView(root).start();
      window.sparklineMonitor = root.__sparkline;
    }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
}

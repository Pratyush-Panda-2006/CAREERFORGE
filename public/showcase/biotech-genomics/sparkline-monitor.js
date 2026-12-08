/**
 * GENOME-LAB - sequencer flow cell active-pore stream with anomaly highlighter.
 *
 * The engine (ring buffer, rolling Welford stats, z-score and MAD scoring,
 * SVG path building, seeded stream generator, announcer) is pure and runs
 * under `node --test`. The DOM view at the bottom only runs in a browser.
 */

export const SPARKLINE_PROFILE = {
  brand: 'GENOME-LAB',
  metric: 'Flow cell active pores',
  unit: 'pores',
  decimals: 0,
  threshold: 3.5,
  intervalMs: 800,
  stream: {
    seed: 55020,
    base: 1180,
    amplitude: 14,
    noise: 5,
    period: 44,
    floor: 0,
    spikeRate: 0.01,
    calmSteps: 40,
    spikeSize: 190
  },
  notes: {
    high: 'Sudden jump in active pores. Check for a re-mux or a calibration reset.',
    low: 'Sharp drop in active pores. Look for an air bubble or a clogged flow cell.'
  }
};

const MAX_SCORE = 99;
const EPSILON = 1e-9;
const MAD_TO_SIGMA = 1.4826;
const MEAN_ABS_TO_SIGMA = 1.2533;
export const METHODS = ['either', 'both', 'z', 'mad'];

/* ---------- small pure helpers ---------- */

/** Seeded generator (mulberry32). Same seed, same sequence. */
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

/** Deviation divided by scale, always finite and never NaN. */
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

/** One Welford pass: count, mean, population variance and std. */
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

/** Two-decimal number for SVG attributes, never "NaN". */
function num(n) {
  return String(Math.round((Number.isFinite(n) ? n : 0) * 100) / 100);
}

export function formatValue(value, decimals = SPARKLINE_PROFILE.decimals) {
  const v = Number.isFinite(value) ? value : 0;
  return v.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

/* ---------- seeded demo stream ---------- */

export function createStreamGenerator(options = {}) {
  const o = { ...SPARKLINE_PROFILE.stream, ...options };
  const rng = createRng(o.seed);
  const scale = Math.pow(10, SPARKLINE_PROFILE.decimals);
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
        const sign = rng() < 0.5 ? -1 : 1;
        value += sign * o.spikeSize * (0.75 + 0.5 * rng());
      }
      if (pending) {
        value += pending;
        pending = 0;
      }
      step += 1;
      return Math.round(Math.max(o.floor, value) * scale) / scale;
    },
    /** Queue a one-off offset for the next sample (negative for a dip). */
    inject(delta = o.spikeSize) {
      pending = Number.isFinite(Number(delta)) ? Number(delta) : o.spikeSize;
    },
    get step() {
      return step;
    }
  };
}

/* ---------- announcements that do not spam ---------- */

export function createAnnouncer({ gapMs = 6000, now = () => Date.now() } = {}) {
  let last = -Infinity;
  let lastText = '';
  return {
    /** Text to announce, or null when it should stay quiet. */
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
    `${profile.metric} sparkline, last ${summary.count} samples. ` +
    `Latest ${formatValue(summary.latest, profile.decimals)} ${profile.unit}, ` +
    `range ${formatValue(summary.min, profile.decimals)} to ${formatValue(summary.max, profile.decimals)}, ${anomalies}.`
  );
}

export function describeAnomaly(entry, profile = SPARKLINE_PROFILE) {
  const side = entry.direction === 'low' ? 'below' : 'above';
  const note = profile.notes[entry.direction === 'low' ? 'low' : 'high'];
  return (
    `${formatValue(entry.value, profile.decimals)} ${profile.unit}, ` +
    `${entry.score.toFixed(1)} sigma ${side} normal. ${note}`
  );
}

/* ---------- engine ---------- */

export class BiotechGenomicsSparklineMonitor {
  constructor(options = {}) {
    this.capacity = clampInt(options.capacity, 2, 5000, 60);
    this.warmup = clampInt(options.warmup, 2, this.capacity, Math.min(12, this.capacity));
    this.threshold = positive(options.threshold, SPARKLINE_PROFILE.threshold);
    this.method = METHODS.includes(options.method) ? options.method : 'either';
    this.values = new Float64Array(this.capacity);
    this.zScores = new Float64Array(this.capacity);
    this.madScores = new Float64Array(this.capacity);
    this.ids = new Float64Array(this.capacity);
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
    this.ids.fill(0);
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

  flags(z, mad, threshold = this.threshold, method = this.method) {
    const zHit = Math.abs(z) > threshold;
    const madHit = Math.abs(mad) > threshold;
    if (method === 'z') return zHit;
    if (method === 'mad') return madHit;
    if (method === 'both') return zHit && madHit;
    return zHit || madHit;
  }

  /**
   * Add one sample. It is scored against the window as it was before the
   * sample arrived, so a spike cannot hide itself by inflating its own
   * baseline. Non-finite input is ignored and returns null.
   */
  pushSample(value) {
    if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null;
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
        // More than half of the window is identical, so MAD collapses to 0.
        let meanAbs = 0;
        for (const v of base) meanAbs += Math.abs(v - med);
        sigma = (MEAN_ABS_TO_SIGMA * meanAbs) / base.length;
      }
      mad = safeScore(x - med, sigma, med);
    }

    const slot = this.head;
    const id = this.total;
    this.values[slot] = x;
    this.zScores[slot] = z;
    this.madScores[slot] = mad;
    this.ids[slot] = id;
    this.scored[slot] = scored ? 1 : 0;
    this.head = (this.head + 1) % this.capacity;
    this.size = Math.min(this.size + 1, this.capacity);
    this.total += 1;

    return {
      id,
      value: x,
      z,
      mad,
      scored,
      anomaly: scored && this.flags(z, mad),
      direction: (z || mad) < 0 ? 'low' : 'high'
    };
  }

  /** Samples in the current window that exceed the threshold, oldest first. */
  detectAnomalies(thresholdZ = this.threshold, method = this.method) {
    const threshold = positive(thresholdZ, this.threshold);
    const m = METHODS.includes(method) ? method : this.method;
    const found = [];
    for (let i = 0; i < this.size; i += 1) {
      const p = this.physical(i);
      if (!this.scored[p]) continue;
      const z = this.zScores[p];
      const mad = this.madScores[p];
      if (!this.flags(z, mad, threshold, m)) continue;
      found.push({
        id: this.ids[p],
        index: i,
        value: this.values[p],
        z,
        mad,
        score: Math.max(Math.abs(z), Math.abs(mad)),
        direction: (z || mad) < 0 ? 'low' : 'high'
      });
    }
    return found;
  }

  /** Count, mean, variance and std of the current window (Welford). */
  getRollingStats() {
    return welford(this.toArray());
  }

  getSummaryStats() {
    const values = this.toArray();
    if (!values.length) {
      return { count: 0, total: this.total, latest: 0, min: 0, max: 0, avg: 0, std: 0, anomalyCount: 0 };
    }
    const stats = welford(values);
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
      avg: stats.mean,
      std: stats.std,
      anomalyCount: this.detectAnomalies().length
    };
  }

  /**
   * Line, area and per-point geometry for an SVG of `width` x `height`.
   * Samples fill the chart from the left, one slot per buffer position.
   * A flat series is drawn on the centre line.
   */
  buildSvgGeometry(width = 600, height = 160, { padding = 10 } = {}) {
    const w = positive(width, 600);
    const h = positive(height, 160);
    const pad = Math.min(Math.max(0, Number(padding) || 0), Math.min(w, h) / 4);
    const values = this.toArray();
    if (!values.length) return { line: '', area: '', points: [], min: 0, max: 0 };

    let min = values[0];
    let max = values[0];
    for (const v of values) {
      if (v < min) min = v;
      if (v > max) max = v;
    }
    const range = max - min;
    const flat = range <= EPSILON * Math.max(1, Math.abs(max));
    const stepX = (w - 2 * pad) / (this.capacity - 1);
    const innerH = h - 2 * pad;

    const hits = new Map(this.detectAnomalies().map((a) => [a.index, a]));
    const points = values.map((v, i) => {
      const hit = hits.get(i);
      return {
        index: i,
        x: pad + i * stepX,
        y: flat ? h / 2 : pad + (1 - (v - min) / range) * innerH,
        value: v,
        anomaly: Boolean(hit),
        direction: hit ? hit.direction : null
      };
    });

    const line = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${num(p.x)} ${num(p.y)}`).join(' ');
    const first = points[0];
    const last = points[points.length - 1];
    const area = points.length > 1 ? `${line} L${num(last.x)} ${num(h)} L${num(first.x)} ${num(h)} Z` : '';
    return { line, area, points, min, max };
  }

  buildSvgPath(width = 600, height = 160, options = {}) {
    return this.buildSvgGeometry(width, height, options).line;
  }
}

/**
 * Y coordinate of `value` on the same scale buildSvgGeometry used (min and max of the window map
 * to the bottom and top padding). Values outside the window range are clamped to the chart box.
 */
export function valueToY(value, min, max, height = 160, padding = 10) {
  const h = positive(height, 160);
  const pad = Math.min(Math.max(0, Number(padding) || 0), h / 4);
  const range = max - min;
  if (!Number.isFinite(value) || !(range > EPSILON * Math.max(1, Math.abs(max)))) return h / 2;
  const y = pad + (1 - (value - min) / range) * (h - 2 * pad);
  return Math.min(h, Math.max(0, y));
}

/**
 * The "normal" band drawn behind the line: rolling mean plus or minus `threshold` standard
 * deviations, as { top, height } in chart pixels, or null when there is nothing meaningful to draw.
 */
export function buildBand(stats, geo, threshold, height = 160, padding = 10) {
  if (!stats || stats.count < 2 || !(stats.std > 0) || !geo || geo.points.length < 2) return null;
  const hi = valueToY(stats.mean + threshold * stats.std, geo.min, geo.max, height, padding);
  const lo = valueToY(stats.mean - threshold * stats.std, geo.min, geo.max, height, padding);
  return { top: Math.min(hi, lo), height: Math.abs(lo - hi) };
}

/* ---------- DOM view ---------- */

const SVG_NS = 'http://www.w3.org/2000/svg';
const VIEW_W = 640;
const VIEW_H = 170;

export class BiotechGenomicsSparklineMonitorView {
  constructor(root, options = {}) {
    this.root = root;
    this.profile = SPARKLINE_PROFILE;
    this.monitor = new BiotechGenomicsSparklineMonitor({
      capacity: options.capacity || 60,
      warmup: 12,
      threshold: this.profile.threshold
    });
    this.generator = createStreamGenerator(options.stream);
    this.announcer = createAnnouncer({ gapMs: 6000 });
    this.intervalMs = options.intervalMs || this.profile.intervalMs;
    this.timer = null;
    this.running = false;
    this.hiddenPause = false;
    this.reducedMotion = false;
    this.cleanups = [];

    this.q = (ref) => root.querySelector(`[data-ref="${ref}"]`);
    this.on = (target, type, fn) => {
      target.addEventListener(type, fn);
      this.cleanups.push(() => target.removeEventListener(type, fn));
    };

    this.svg = this.q('svg');
    this.linePath = this.q('line');
    this.areaPath = this.q('area');
    this.markers = this.q('markers');
    this.toggleBtn = this.q('toggle');
    this.stepBtn = this.q('step');
    this.spikeBtn = this.q('spike');
    this.dipBtn = this.q('dip');
    this.thresholdInput = this.q('threshold');
    this.thresholdOut = this.q('threshold-out');
    this.methodSelect = this.q('method');
    this.status = this.q('status');
    this.note = this.q('note');
    this.log = this.q('log');
    this.band = this.q('band');

    this.on(this.toggleBtn, 'click', () => this.toggle());
    this.on(this.stepBtn, 'click', () => this.step(true));
    this.on(this.spikeBtn, 'click', () => this.inject(1));
    this.on(this.dipBtn, 'click', () => this.inject(-1));
    this.on(this.thresholdInput, 'input', () => {
      this.monitor.threshold = Number(this.thresholdInput.value);
      this.thresholdOut.textContent = `${this.monitor.threshold.toFixed(1)} sigma`;
      this.render();
    });
    this.on(this.methodSelect, 'change', () => {
      this.monitor.method = METHODS.includes(this.methodSelect.value) ? this.methodSelect.value : 'either';
      this.render();
    });

    if (typeof window !== 'undefined' && window.matchMedia) {
      const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.reducedMotion = mq.matches;
      this.on(mq, 'change', (e) => {
        this.reducedMotion = e.matches;
        this.applyMotion();
        if (e.matches) this.pause(true);
      });
    }
    this.on(document, 'visibilitychange', () => this.onVisibility());
    this.on(window, 'pagehide', () => this.destroy());
  }

  start() {
    for (let i = 0; i < this.profile.stream.calmSteps; i += 1) this.monitor.pushSample(this.generator.next());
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
    this.toggleBtn.textContent = this.running ? 'Pause stream' : 'Resume stream';
    this.toggleBtn.setAttribute('aria-pressed', String(!this.running));
    this.root.setAttribute('data-state', this.running ? 'live' : 'paused');
  }

  /** direction 1 queues a spike, -1 a dip, then adds that sample. */
  inject(direction) {
    this.generator.inject(direction * this.profile.stream.spikeSize);
    this.step(true);
  }

  step(force = false) {
    const result = this.monitor.pushSample(this.generator.next());
    this.render();
    if (result && result.anomaly) {
      const entry = { ...result, score: Math.max(Math.abs(result.z), Math.abs(result.mad)) };
      this.say(`Anomaly: ${describeAnomaly(entry, this.profile)}`, force);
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
    const geo = m.buildSvgGeometry(VIEW_W, VIEW_H, { padding: 10 });

    const band = buildBand(m.getRollingStats(), geo, m.threshold, VIEW_H, 10);
    this.band.setAttribute('y', band ? band.top.toFixed(2) : '0');
    this.band.setAttribute('height', band ? band.height.toFixed(2) : '0');
    this.linePath.setAttribute('d', geo.line);
    this.areaPath.setAttribute('d', geo.area);
    this.svg.setAttribute('aria-label', buildAriaLabel(summary, this.profile));

    this.markers.textContent = '';
    geo.points.forEach((p, i) => {
      const latest = i === geo.points.length - 1;
      if (!p.anomaly && !latest) return;
      const g = document.createElementNS(SVG_NS, 'g');
      g.setAttribute('class', p.anomaly ? `marker anomaly ${p.direction}` : 'marker latest');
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
    set('stat-latest', formatValue(summary.latest, d));
    set('stat-min', formatValue(summary.min, d));
    set('stat-max', formatValue(summary.max, d));
    set('stat-avg', formatValue(summary.avg, d));
    set('stat-anomalies', String(summary.anomalyCount));
    this.root.setAttribute('data-anomalies', String(summary.anomalyCount));

    this.renderLog(m.detectAnomalies());
  }

  renderLog(anomalies) {
    const recent = anomalies.slice(-4).reverse();
    this.log.textContent = '';
    if (!recent.length) {
      const li = document.createElement('li');
      li.className = 'log-empty';
      li.textContent = 'Nothing flagged in the current window.';
      this.log.appendChild(li);
      return;
    }
    for (const a of recent) {
      const li = document.createElement('li');
      li.className = a.direction;
      li.textContent = `#${a.id + 1} - ${describeAnomaly(a, this.profile)}`;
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
    const root = document.querySelector('[data-pore-monitor]');
    if (root && !root.__poreMonitor) {
      root.__poreMonitor = new BiotechGenomicsSparklineMonitorView(root).start();
      window.poreMonitor = root.__poreMonitor;
    }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
}

/**
 * Quantum Forge - real-time SVG sparkline monitor with anomaly highlighter.
 *
 * Streams a qubit readout-error metric (errors per 1,000 shots) into a sliding
 * window, scores each new sample against the window that existed before it
 * (z-score and modified z-score from the median absolute deviation) and builds
 * the SVG path strings for the line, the area fill and the anomaly markers.
 *
 * The engine below is pure (no DOM access) so it runs under `node --test`.
 * The view at the bottom only runs in a browser.
 */

export const QUBIT_PROFILE = {
  title: 'Readout error rate',
  unit: 'err / 1k shots',
  subject: 'qubit readout error rate',
  decimals: 1,
  stream: {
    seed: 2026,
    base: 24,
    amplitude: 3.2,
    period: 36,
    noise: 0.9,
    floor: 0,
    calmSteps: 40,
    driftRate: 0.02,
    driftSize: 16,
    spikeSize: 17
  }
};

const MAX_SCORE = 99;
const EPS = 1e-9;
const MAD_SCALE = 0.6745;

/* ---------- pure helpers ---------- */

/** Small seeded PRNG (mulberry32) so the demo stream is reproducible. */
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

function toInt(value, min, max, fallback) {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function toPositive(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/** deviation / scale, always finite. A zero scale gives 0 or +-MAX_SCORE. */
export function safeRatio(deviation, scale, reference = 0) {
  const limit = EPS * Math.max(1, Math.abs(reference));
  if (scale > limit) return Math.max(-MAX_SCORE, Math.min(MAX_SCORE, deviation / scale));
  if (Math.abs(deviation) <= limit) return 0;
  return deviation > 0 ? MAX_SCORE : -MAX_SCORE;
}

function medianOfSorted(sorted) {
  const n = sorted.length;
  if (!n) return 0;
  const mid = n >> 1;
  return n % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Welford's single-pass mean and population standard deviation. */
export function welford(values) {
  let count = 0;
  let mean = 0;
  let m2 = 0;
  for (const x of values) {
    count += 1;
    const d = x - mean;
    mean += d / count;
    m2 += d * (x - mean);
  }
  const variance = count ? Math.max(0, m2 / count) : 0;
  return { count, mean, variance, std: Math.sqrt(variance) };
}

/** Fixed-capacity ring buffer, oldest to newest iteration. */
export class RingBuffer {
  constructor(capacity) {
    this.capacity = toInt(capacity, 1, 100000, 60);
    this.items = new Array(this.capacity);
    this.start = 0;
    this.length = 0;
  }

  push(item) {
    if (this.length < this.capacity) {
      this.items[(this.start + this.length) % this.capacity] = item;
      this.length += 1;
      return undefined;
    }
    const dropped = this.items[this.start];
    this.items[this.start] = item;
    this.start = (this.start + 1) % this.capacity;
    return dropped;
  }

  at(i) {
    return i >= 0 && i < this.length ? this.items[(this.start + i) % this.capacity] : undefined;
  }

  toArray() {
    const out = [];
    for (let i = 0; i < this.length; i += 1) out.push(this.at(i));
    return out;
  }

  clear() {
    this.items = new Array(this.capacity);
    this.start = 0;
    this.length = 0;
  }
}

/* ---------- seeded demo stream ---------- */

export function createStream(options = {}) {
  const o = { ...QUBIT_PROFILE.stream, ...options };
  const rng = createRng(o.seed);
  let step = 0;
  let queued = 0;

  const gauss = () => {
    const u1 = Math.max(rng(), 1e-12);
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * rng());
  };

  return {
    next() {
      let v = o.base + o.amplitude * Math.sin((2 * Math.PI * step) / o.period) + gauss() * o.noise;
      // Random calibration drift only after the calm opening stretch.
      if (step >= o.calmSteps && o.driftRate > 0 && rng() < o.driftRate) {
        v += o.driftSize * (0.8 + 0.4 * rng());
      }
      if (queued) {
        v += queued;
        queued = 0;
      }
      step += 1;
      return Math.round(Math.max(o.floor, v) * 100) / 100;
    },
    inject(size = o.spikeSize) {
      queued = Number.isFinite(Number(size)) ? Number(size) : o.spikeSize;
    },
    get step() {
      return step;
    }
  };
}

/** Rate limiter for live-region text: returns text to speak, or null. */
export function createAnnouncer({ gapMs = 6000, now = () => Date.now() } = {}) {
  let last = -Infinity;
  let lastText = '';
  return {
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

/* ---------- engine ---------- */

export class QuantumForgeSparklineMonitor {
  constructor(options = {}) {
    this.capacity = toInt(options.capacity, 2, 5000, 60);
    this.warmup = toInt(options.warmup, 2, this.capacity, Math.min(10, this.capacity));
    this.threshold = toPositive(options.threshold, 3.5);
    this.buffer = new RingBuffer(this.capacity);
    this.total = 0;
  }

  reset() {
    this.buffer.clear();
    this.total = 0;
  }

  get size() {
    return this.buffer.length;
  }

  /** Samples oldest to newest as plain records. */
  samples() {
    return this.buffer.toArray();
  }

  /**
   * Add one numeric sample. It is scored against the samples that were in the
   * window before it, so a spike cannot hide by inflating its own baseline.
   * Non-numeric input is ignored and returns null.
   */
  pushSample(value) {
    if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null;
    const x = Number(value);
    if (!Number.isFinite(x)) return null;

    let z = 0;
    let mz = 0;
    const scored = this.total >= this.warmup && this.buffer.length >= 2;
    if (scored) {
      const prior = this.buffer.toArray().map((s) => s.value);
      const { mean, std } = welford(prior);
      z = safeRatio(x - mean, std, mean);

      const sorted = prior.slice().sort((a, b) => a - b);
      const med = medianOfSorted(sorted);
      const mad = medianOfSorted(prior.map((v) => Math.abs(v - med)).sort((a, b) => a - b));
      let sigma = mad / MAD_SCALE;
      if (sigma <= EPS * Math.max(1, Math.abs(med))) {
        // More than half of the window is identical: fall back to the mean deviation.
        sigma = (1.2533 * prior.reduce((s, v) => s + Math.abs(v - med), 0)) / prior.length;
      }
      mz = safeRatio(x - med, sigma, med);
    }

    const record = { id: this.total, value: x, z, mz, scored };
    this.buffer.push(record);
    this.total += 1;
    return { ...record, anomaly: this.isAnomaly(record, this.threshold) };
  }

  isAnomaly(record, thresholdZ = this.threshold) {
    return Boolean(record.scored) && (Math.abs(record.z) > thresholdZ || Math.abs(record.mz) > thresholdZ);
  }

  /** Anomalies inside the current window for a given threshold. */
  detectAnomalies(thresholdZ = this.threshold) {
    const limit = toPositive(thresholdZ, this.threshold);
    const found = [];
    this.buffer.toArray().forEach((s, index) => {
      if (this.isAnomaly(s, limit)) found.push({ index, id: s.id, value: s.value, z: s.z, mz: s.mz });
    });
    return found;
  }

  /**
   * SVG geometry for the current window. Returns path strings for the line and
   * the closed area plus the point list. Flat or single-sample windows draw a
   * centred horizontal line; the output never contains NaN.
   */
  buildSvgPath(width = 600, height = 160, { padding = 10, thresholdZ = this.threshold } = {}) {
    const w = toPositive(width, 600);
    const h = toPositive(height, 160);
    const pad = Math.min(Math.max(0, Number(padding) || 0), Math.min(w, h) / 3);
    const data = this.buffer.toArray();
    if (!data.length) return { line: '', area: '', points: [], min: 0, max: 0 };

    const values = data.map((s) => s.value);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const span = max - min;
    const innerW = w - pad * 2;
    const innerH = h - pad * 2;
    const flagged = new Set(this.detectAnomalies(thresholdZ).map((a) => a.index));
    const r2 = (n) => Math.round(n * 100) / 100;

    const points = data.map((s, i) => {
      const x = data.length === 1 ? w / 2 : pad + (innerW * i) / (data.length - 1);
      const y = span > EPS ? pad + innerH * (1 - (s.value - min) / span) : h / 2;
      return { x: r2(x), y: r2(y), value: s.value, index: i, anomaly: flagged.has(i) };
    });

    const line = points.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join(' ');
    const last = points[points.length - 1];
    const first = points[0];
    const base = r2(h - pad);
    const area = `${line} L${last.x} ${base} L${first.x} ${base} Z`;
    return { line, area, points, min, max };
  }

  getSummaryStats(thresholdZ = this.threshold) {
    const values = this.buffer.toArray().map((s) => s.value);
    const anomalyCount = this.detectAnomalies(thresholdZ).length;
    if (!values.length) {
      return { count: 0, min: 0, max: 0, avg: 0, std: 0, latest: 0, anomalyCount: 0, total: this.total };
    }
    const { mean, std } = welford(values);
    return {
      count: values.length,
      min: Math.min(...values),
      max: Math.max(...values),
      avg: mean,
      std,
      latest: values[values.length - 1],
      anomalyCount,
      total: this.total
    };
  }
}

export function describeSummary(stats, profile = QUBIT_PROFILE) {
  if (!stats.count) return `${profile.title}: no samples yet.`;
  const d = profile.decimals;
  const a = stats.anomalyCount;
  const flags = a === 0 ? 'no anomalies' : a === 1 ? '1 anomaly' : `${a} anomalies`;
  return `${profile.title}: latest ${stats.latest.toFixed(d)} ${profile.unit}, range ${stats.min.toFixed(d)} to ${stats.max.toFixed(d)}, ${flags} in the last ${stats.count} samples.`;
}

/* ---------- browser view ---------- */

function mountView(root) {
  const ref = (name) => root.querySelector(`[data-ref="${name}"]`);
  const el = {
    svg: ref('svg'), area: ref('area'), line: ref('line'), markers: ref('markers'),
    status: ref('status'), note: ref('note'), toggle: ref('toggle'), step: ref('step'),
    spike: ref('spike'), threshold: ref('threshold'), thresholdOut: ref('threshold-out'),
    latest: ref('stat-latest'), min: ref('stat-min'), max: ref('stat-max'), avg: ref('stat-avg'),
    anomalies: ref('stat-anomalies'), log: ref('log'), stateText: root.querySelector('.state-text')
  };
  const NS = 'http://www.w3.org/2000/svg';
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const monitor = new QuantumForgeSparklineMonitor({ capacity: 60, warmup: 10, threshold: 3.5 });
  const stream = createStream();
  const announcer = createAnnouncer({ gapMs: 6000 });
  const TICK_MS = 750;
  let timer = null;
  let running = false;

  const d = QUBIT_PROFILE.decimals;
  const fmt = (n) => Number(n).toFixed(d);

  function render() {
    const vb = el.svg.viewBox.baseVal;
    const geo = monitor.buildSvgPath(vb.width, vb.height, { padding: 12 });
    el.line.setAttribute('d', geo.line);
    el.area.setAttribute('d', geo.area);
    el.markers.textContent = '';
    for (const p of geo.points) {
      if (!p.anomaly) continue;
      const c = document.createElementNS(NS, 'circle');
      c.setAttribute('cx', p.x);
      c.setAttribute('cy', p.y);
      c.setAttribute('r', '5');
      c.setAttribute('class', 'anomaly-dot');
      el.markers.appendChild(c);
    }
    const last = geo.points[geo.points.length - 1];
    if (last) {
      const c = document.createElementNS(NS, 'circle');
      c.setAttribute('cx', last.x);
      c.setAttribute('cy', last.y);
      c.setAttribute('r', '3.5');
      c.setAttribute('class', 'head-dot');
      el.markers.appendChild(c);
    }

    const stats = monitor.getSummaryStats();
    el.latest.textContent = fmt(stats.latest);
    el.min.textContent = fmt(stats.min);
    el.max.textContent = fmt(stats.max);
    el.avg.textContent = fmt(stats.avg);
    el.anomalies.textContent = String(stats.anomalyCount);
    root.dataset.anomalies = String(stats.anomalyCount);
    root.dataset.samples = String(stats.count);
    el.svg.setAttribute('aria-label', describeSummary(stats));

    el.log.textContent = '';
    const found = monitor.detectAnomalies().slice(-6).reverse();
    if (!found.length) {
      const li = document.createElement('li');
      li.className = 'log-empty';
      li.textContent = 'No anomalies in the current window.';
      el.log.appendChild(li);
    }
    for (const a of found) {
      const li = document.createElement('li');
      const score = Math.max(Math.abs(a.z), Math.abs(a.mz));
      li.textContent = `Sample #${a.id + 1}: ${fmt(a.value)} ${QUBIT_PROFILE.unit} (score ${score.toFixed(1)})`;
      el.log.appendChild(li);
    }
    return stats;
  }

  function say(force = false) {
    const text = announcer.next(describeSummary(monitor.getSummaryStats()), { force });
    if (text) el.status.textContent = text;
  }

  function push() {
    const rec = monitor.pushSample(stream.next());
    const stats = render();
    if (rec && rec.anomaly) say(false);
    else if (stats.count % 20 === 0) say(false);
  }

  function setRunning(next) {
    running = next;
    window.clearInterval(timer);
    timer = running ? window.setInterval(push, TICK_MS) : null;
    root.dataset.state = running ? 'running' : 'paused';
    el.toggle.textContent = running ? 'Pause stream' : 'Resume stream';
    el.toggle.setAttribute('aria-pressed', String(!running));
    el.stateText.textContent = running ? 'Live' : 'Paused';
  }

  el.toggle.addEventListener('click', () => {
    setRunning(!running);
    say(true);
  });
  el.step.addEventListener('click', () => {
    if (running) setRunning(false);
    push();
    say(true);
  });
  el.spike.addEventListener('click', () => {
    stream.inject();
    if (!running) push();
    el.status.textContent = 'Calibration drift injected. The next sample will spike.';
  });
  el.threshold.addEventListener('input', () => {
    monitor.threshold = Number(el.threshold.value);
    el.thresholdOut.textContent = `${monitor.threshold.toFixed(1)} sigma`;
    render();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && running) setRunning(false);
  });
  window.addEventListener('pagehide', () => window.clearInterval(timer));

  // Pre-fill a calm window so the chart is never empty, then start.
  for (let i = 0; i < 30; i += 1) monitor.pushSample(stream.next());
  render();
  if (reduceMotion.matches) {
    el.note.hidden = false;
    setRunning(false);
  } else {
    setRunning(true);
  }
  say(true);

  return { monitor, stream, setRunning };
}

if (typeof document !== 'undefined') {
  const start = () => {
    const root = document.querySelector('[data-sparkline-root]');
    if (root) window.__sparkline = mountView(root);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
}

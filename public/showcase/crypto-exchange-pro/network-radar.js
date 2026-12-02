/**
 * VortexDEX - Connection quality monitor
 * Times small HEAD requests to this page's own URL (same origin, nothing else is
 * contacted), keeps a rolling window of results, and works out jitter, p95 and loss.
 * The latest round trip is drawn on a 270 degree canvas gauge with an
 * Online / Slow / Offline pill and a short note on what it means for trading.
 */

export const GAUGE_MAX_MS = 2000;
export const GAUGE_TICKS = [0, 50, 100, 300, 1000, 2000];
// Gauge sweep: starts bottom left (135 degrees) and turns 270 degrees clockwise.
export const GAUGE_START = (3 * Math.PI) / 4;
export const GAUGE_SWEEP = (3 * Math.PI) / 2;

const LABELS = { checking: 'Checking', online: 'Online', slow: 'Slow', offline: 'Offline' };
const ZONE_COLORS = { green: '#22c55e', amber: '#f59e0b', rose: '#f43f5e' };
const round1 = (value) => Math.round(value * 10) / 10;

// Log scale, so 20 ms and 80 ms look different but a 2 s stall still fits on the dial.
export function latencyToRatio(latencyMs, maxMs = GAUGE_MAX_MS) {
  if (!Number.isFinite(latencyMs) || latencyMs <= 0) return 0;
  return Math.min(1, Math.log10(1 + latencyMs) / Math.log10(1 + maxMs));
}

// Nearest-rank 95th percentile.
export function percentile95(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  return sorted[Math.ceil(sorted.length * 0.95) - 1];
}

export class CryptoExchangeProNetworkRadar {
  constructor(options = {}) {
    this.target = options.target || 'network-radar.html';
    this.fetchImpl = options.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    this.now = options.now || (() => performance.now());
    this.clock = options.clock || (() => Date.now());
    this.timers = options.timers || globalThis;
    this.nav = options.navigatorRef ?? (typeof navigator === 'undefined' ? null : navigator);
    this.timeoutMs = options.timeoutMs ?? 3000;
    this.intervalMs = options.intervalMs ?? 5000;
    this.windowSize = options.windowSize ?? 30;
    this.slowMs = options.slowMs ?? 300;
    this.criticalMs = options.criticalMs ?? 1000;
    this.slowJitterMs = options.slowJitterMs ?? 75;
    this.context = options.context || null;
    this.gaugeWidth = options.gaugeWidth ?? 260;
    this.gaugeHeight = options.gaugeHeight ?? 220;
    this.elements = options.elements || {};
    this.samples = [];
    this.pending = null;
    this.sequence = 0;
    this.auto = false;
    this.hidden = false;
    this.timerId = null;
    this.lastStatus = null;
  }

  browserOnline() {
    return this.nav?.onLine !== false;
  }

  // Concurrent callers get the request that is already on its way.
  measurePing() {
    if (!this.pending) this.pending = this.ping().finally(() => { this.pending = null; });
    return this.pending;
  }

  async ping() {
    if (!this.browserOnline()) return this.addSample({ ok: false, reason: 'offline' });
    if (!this.fetchImpl) return this.addSample({ ok: false, reason: 'unsupported' });

    this.sequence += 1;
    const url = `${this.target}${this.target.includes('?') ? '&' : '?'}rtt=${this.sequence}`;
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    let timer;
    const expired = new Promise((resolve, reject) => {
      timer = this.timers.setTimeout(() => {
        controller?.abort();
        const error = new Error('No answer in time');
        error.name = 'TimeoutError';
        reject(error);
      }, this.timeoutMs);
    });
    const sent = this.now();
    try {
      const response = await Promise.race([
        this.fetchImpl(url, { method: 'HEAD', cache: 'no-store', credentials: 'same-origin', signal: controller?.signal }),
        expired
      ]);
      const latencyMs = round1(Math.max(0, this.now() - sent));
      return this.addSample({ ok: true, latencyMs, httpStatus: response?.status ?? 0 });
    } catch (error) {
      const reason = error?.name === 'TimeoutError' || error?.name === 'AbortError' ? 'timeout' : 'network';
      return this.addSample({ ok: false, reason });
    } finally {
      this.timers.clearTimeout(timer);
    }
  }

  addSample(result) {
    const sample = { ...result, at: this.clock() };
    this.samples.push(sample);
    if (this.samples.length > this.windowSize) this.samples.splice(0, this.samples.length - this.windowSize);
    this.render();
    return sample;
  }

  // Jitter as the mean absolute change between back-to-back round trips
  // (the D value from RFC 3550, averaged instead of smoothed).
  calculateJitter(samples) {
    const values = (samples || []).filter(Number.isFinite);
    if (values.length < 2) return 0;
    let sum = 0;
    for (let i = 1; i < values.length; i += 1) sum += Math.abs(values[i] - values[i - 1]);
    return round1(sum / (values.length - 1));
  }

  getStats() {
    const times = this.samples.filter((s) => s.ok).map((s) => s.latencyMs);
    const last = this.samples.at(-1) || null;
    let failStreak = 0;
    for (let i = this.samples.length - 1; i >= 0 && !this.samples[i].ok; i -= 1) failStreak += 1;
    const stats = {
      checks: this.samples.length,
      latencyMs: last?.ok ? last.latencyMs : null,
      reason: last && !last.ok ? last.reason : null,
      jitterMs: this.calculateJitter(times),
      avgMs: times.length ? round1(times.reduce((a, b) => a + b, 0) / times.length) : null,
      p95Ms: percentile95(times),
      bestMs: times.length ? Math.min(...times) : null,
      worstMs: times.length ? Math.max(...times) : null,
      lossPercent: this.samples.length ? Math.round(((this.samples.length - times.length) / this.samples.length) * 100) : 0,
      failStreak
    };
    stats.status = this.classify(stats);
    return stats;
  }

  // One lost check counts as loss (and may make the link Slow); two in a row means Offline.
  classify(stats) {
    if (!this.browserOnline()) return 'offline';
    if (!stats.checks) return 'checking';
    if (stats.failStreak >= 2 || stats.failStreak === stats.checks) return 'offline';
    if (stats.reason || stats.latencyMs > this.slowMs || stats.jitterMs > this.slowJitterMs || stats.lossPercent >= 20) return 'slow';
    return 'online';
  }

  zoneFor(latencyMs) {
    if (latencyMs <= this.slowMs) return 'green';
    return latencyMs <= this.criticalMs ? 'amber' : 'rose';
  }

  // Draws the dial for one reading and returns the geometry it used.
  // `null` (no reading or offline) parks the needle at zero.
  renderGauge(latencyMs) {
    const hasValue = Number.isFinite(latencyMs);
    const ratio = hasValue ? latencyToRatio(latencyMs) : 0;
    const angle = GAUGE_START + ratio * GAUGE_SWEEP;
    const zone = hasValue ? this.zoneFor(latencyMs) : null;
    const ctx = this.context;
    if (ctx) {
      const w = this.gaugeWidth;
      const h = this.gaugeHeight;
      const cx = w / 2;
      const cy = h * 0.55;
      const r = Math.min(w, h) * 0.4;
      ctx.clearRect(0, 0, w, h);
      ctx.lineCap = 'round';
      // Track split into the three zones.
      const stops = [[0, latencyToRatio(this.slowMs), 'green'], [latencyToRatio(this.slowMs), latencyToRatio(this.criticalMs), 'amber'], [latencyToRatio(this.criticalMs), 1, 'rose']];
      ctx.lineWidth = 6;
      ctx.globalAlpha = 0.28;
      for (const [from, to, color] of stops) {
        ctx.strokeStyle = ZONE_COLORS[color];
        ctx.beginPath();
        ctx.arc(cx, cy, r, GAUGE_START + from * GAUGE_SWEEP, GAUGE_START + to * GAUGE_SWEEP);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      // Filled arc up to the reading.
      if (hasValue && ratio > 0) {
        ctx.lineWidth = 12;
        ctx.strokeStyle = ZONE_COLORS[zone];
        ctx.beginPath();
        ctx.arc(cx, cy, r, GAUGE_START, angle);
        ctx.stroke();
      }
      // Tick labels outside the arc.
      ctx.fillStyle = '#94a3b8';
      ctx.font = '11px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const tick of GAUGE_TICKS) {
        const a = GAUGE_START + latencyToRatio(tick) * GAUGE_SWEEP;
        ctx.fillText(tick >= 1000 ? `${tick / 1000}s` : String(tick), cx + Math.cos(a) * (r + 20), cy + Math.sin(a) * (r + 20));
      }
      // Needle and hub.
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(angle) * (r - 18), cy + Math.sin(angle) * (r - 18));
      ctx.stroke();
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.arc(cx, cy, 6, 0, Math.PI * 2);
      ctx.fill();
    }
    const { gaugeCanvas, latencyValue } = this.elements;
    if (latencyValue) latencyValue.textContent = hasValue ? String(Math.round(latencyMs)) : '--';
    gaugeCanvas?.setAttribute('aria-label', hasValue ? `Latency gauge at ${Math.round(latencyMs)} milliseconds` : 'Latency gauge, no reading');
    return { ratio: Math.round(ratio * 1000) / 1000, angle, zone };
  }

  advice(stats) {
    if (!this.browserOnline()) return 'The browser says it is offline. New orders cannot be sent from here until it reconnects.';
    if (stats.status === 'checking') return 'Waiting for the first check.';
    if (stats.status === 'offline') return 'The last checks got no answer. New orders cannot be sent from this browser right now.';
    if (stats.status === 'slow') {
      const why = stats.reason === 'timeout' ? `the last check took longer than ${this.timeoutMs / 1000} s` : stats.reason === 'network' ? 'the last check failed' : 'round trips are slow or uneven';
      return `Prices on screen may lag the market because ${why}. Limit orders are safer than market orders until this clears.`;
    }
    return 'Fast enough for live order book updates and market orders.';
  }

  render(stats = this.getStats()) {
    const el = this.elements;
    this.renderGauge(stats.status === 'offline' ? null : stats.latencyMs);
    if (el.root) el.root.dataset.status = stats.status;
    // The pill is a live region, so it is only rewritten when the status actually changes.
    if (el.statusText && stats.status !== this.lastStatus) {
      this.lastStatus = stats.status;
      el.statusText.textContent = LABELS[stats.status];
    }
    if (el.advice) el.advice.textContent = this.advice(stats);
    if (el.jitterBadge) el.jitterBadge.textContent = stats.checks > 1 ? `Jitter ${stats.jitterMs} ms` : 'Jitter -- ms';
    const ms = (value) => (value === null ? '--' : `${value} ms`);
    const fill = { avgValue: ms(stats.avgMs), p95Value: ms(stats.p95Ms), bestValue: ms(stats.bestMs), worstValue: ms(stats.worstMs), lossValue: stats.checks ? `${stats.lossPercent}%` : '--', checksValue: String(stats.checks) };
    for (const [key, text] of Object.entries(fill)) if (el[key]) el[key].textContent = text;
    if (el.log) this.renderLog(el.log);
  }

  // Newest first, last eight checks.
  renderLog(list) {
    const doc = list.ownerDocument;
    list.replaceChildren(...this.samples.slice(-8).reverse().map((sample) => {
      const item = doc.createElement('li');
      const time = doc.createElement('time');
      time.dateTime = new Date(sample.at).toISOString();
      time.textContent = new Date(sample.at).toLocaleTimeString();
      const value = doc.createElement('span');
      value.className = `log-value ${sample.ok ? `is-${this.zoneFor(sample.latencyMs)}` : 'is-failed'}`;
      value.textContent = sample.ok ? `${sample.latencyMs} ms` : sample.reason === 'timeout' ? 'timed out' : sample.reason === 'offline' ? 'offline' : 'failed';
      item.append(time, value);
      return item;
    }));
  }

  setAuto(enabled) {
    this.auto = Boolean(enabled);
    this.reschedule();
  }

  // Polls only while auto refresh is on, the tab is visible and the browser is online.
  reschedule() {
    if (this.timerId !== null) this.timers.clearInterval(this.timerId);
    this.timerId = null;
    if (this.auto && !this.hidden && this.browserOnline()) {
      this.timerId = this.timers.setInterval(() => this.measurePing(), this.intervalMs);
    }
  }

  bindNetworkListeners(win = globalThis.window, doc = globalThis.document) {
    const handlers = {
      online: () => {
        this.reschedule();
        this.measurePing();
      },
      offline: () => {
        this.reschedule();
        this.render();
      },
      visibilitychange: () => {
        const wasHidden = this.hidden;
        this.hidden = doc.visibilityState === 'hidden';
        this.reschedule();
        if (wasHidden && !this.hidden && this.auto) this.measurePing();
      }
    };
    win?.addEventListener('online', handlers.online);
    win?.addEventListener('offline', handlers.offline);
    doc?.addEventListener('visibilitychange', handlers.visibilitychange);
    if (doc) this.hidden = doc.visibilityState === 'hidden';
    return () => {
      win?.removeEventListener('online', handlers.online);
      win?.removeEventListener('offline', handlers.offline);
      doc?.removeEventListener('visibilitychange', handlers.visibilitychange);
    };
  }
}

function initRadar() {
  const root = document.getElementById('radar');
  if (!root) return;
  const $ = (id) => document.getElementById(id);
  const canvas = $('gauge');
  const ctx = canvas.getContext('2d');
  // Sharp lines on high density screens: draw in CSS pixels on a scaled backing store.
  const ratio = window.devicePixelRatio || 1;
  const width = Number(canvas.getAttribute('width'));
  const height = Number(canvas.getAttribute('height'));
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);

  const radar = new CryptoExchangeProNetworkRadar({
    target: window.location.pathname,
    context: ctx,
    gaugeWidth: width,
    gaugeHeight: height,
    elements: {
      root,
      gaugeCanvas: canvas,
      latencyValue: $('latencyValue'),
      statusText: $('statusText'),
      advice: $('advice'),
      jitterBadge: $('jitterBadge'),
      avgValue: $('avgValue'),
      p95Value: $('p95Value'),
      bestValue: $('bestValue'),
      worstValue: $('worstValue'),
      lossValue: $('lossValue'),
      checksValue: $('checksValue'),
      log: $('checkLog')
    }
  });

  const pingBtn = $('pingBtn');
  const autoToggle = $('autoToggle');
  pingBtn.addEventListener('click', async () => {
    // The button stays enabled so focus is never lost; a second click joins the running check.
    pingBtn.setAttribute('aria-busy', 'true');
    try {
      await radar.measurePing();
    } finally {
      pingBtn.removeAttribute('aria-busy');
    }
  });
  autoToggle.addEventListener('change', () => radar.setAuto(autoToggle.checked));
  radar.bindNetworkListeners(window, document);
  radar.render();
  radar.setAuto(autoToggle.checked);
  radar.measurePing();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initRadar);
  else initRadar();
}

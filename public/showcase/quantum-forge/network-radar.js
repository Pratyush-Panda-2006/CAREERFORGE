/**
 * Quantum Forge - network quality monitor
 * Times small HEAD requests to this page's own URL (same origin, nothing else is contacted), works out
 * jitter, spread and loss over the recent checks, and draws the latency on a canvas dial.
 */

export const DIAL_MIN_MS = 5;
export const DIAL_MAX_MS = 2000;
export const DIAL_TICKS = [5, 20, 100, 500, 2000];
// The dial sweeps 270 degrees, starting bottom left (135 degrees in canvas terms) and running clockwise.
export const DIAL_START = (3 * Math.PI) / 4;
export const DIAL_SWEEP = (3 * Math.PI) / 2;

const LABELS = { checking: 'Checking', online: 'Online', slow: 'Slow', offline: 'Offline' };
const COLORS = { online: '#34d399', slow: '#fbbf24', offline: '#fb7185', track: 'rgba(255, 255, 255, 0.12)', text: '#e9d5ff', needle: '#f8fafc' };
const round1 = (value) => Math.round(value * 10) / 10;

// Log scale, so 10 ms and 40 ms look different and a 2 s stall still fits on the dial.
export function latencyToRatio(latencyMs, min = DIAL_MIN_MS, max = DIAL_MAX_MS) {
  if (!Number.isFinite(latencyMs) || latencyMs <= min) return 0;
  if (latencyMs >= max) return 1;
  return Math.log(latencyMs / min) / Math.log(max / min);
}

export function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * sorted.length) - 1;
  return sorted[Math.min(sorted.length - 1, Math.max(0, rank))];
}

export class QuantumForgeNetworkRadar {
  constructor(options = {}) {
    this.target = options.target || 'network-radar.html';
    this.fetchImpl = options.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    this.now = options.now || (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()));
    this.clock = options.clock || (() => Date.now());
    this.timers = options.timers || globalThis;
    this.navigatorRef = options.navigatorRef ?? (typeof navigator !== 'undefined' ? navigator : null);
    this.timeoutMs = options.timeoutMs ?? 4000;
    this.intervalMs = options.intervalMs ?? 5000;
    this.windowSize = options.windowSize ?? 20;
    this.slowMs = options.slowMs ?? 300;
    this.slowJitterMs = options.slowJitterMs ?? 80;
    this.context = options.context || null;
    this.size = options.size || { width: 280, height: 230 };
    this.elements = options.elements || {};
    this.samples = [];
    this.last = null;
    this.pending = null;
    this.sequence = 0;
    this.auto = false;
    this.hidden = false;
    this.timerId = null;
    this.announced = null;
  }

  online() {
    return this.navigatorRef?.onLine !== false;
  }

  // One request at a time: a second call while one is running gets the same promise.
  measurePing() {
    if (!this.pending) this.pending = this.ping().finally(() => { this.pending = null; });
    return this.pending;
  }

  async ping() {
    if (!this.online()) return this.record({ ok: false, reason: 'offline' });
    if (!this.fetchImpl) return this.record({ ok: false, reason: 'unsupported' });

    this.sequence += 1;
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    let timer;
    const expired = new Promise((_, reject) => {
      timer = this.timers.setTimeout(() => {
        controller?.abort();
        reject(Object.assign(new Error('No answer in time'), { name: 'TimeoutError' }));
      }, this.timeoutMs);
    });
    // The query string keeps any cache between here and the server out of the measurement.
    const url = `${this.target}${this.target.includes('?') ? '&' : '?'}radar=${this.sequence}`;
    const started = this.now();
    try {
      const response = await Promise.race([
        this.fetchImpl(url, { method: 'HEAD', cache: 'no-store', credentials: 'same-origin', signal: controller?.signal }),
        expired,
      ]);
      const latencyMs = round1(Math.max(0, this.now() - started));
      return this.record({ ok: true, latencyMs, httpStatus: response?.status ?? 0 });
    } catch (error) {
      const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
      return this.record({ ok: false, reason: timedOut ? 'timeout' : 'network' });
    } finally {
      this.timers.clearTimeout(timer);
    }
  }

  record(result) {
    this.last = { ...result, at: this.clock() };
    this.samples.push(result.ok ? result.latencyMs : null);
    if (this.samples.length > this.windowSize) this.samples.splice(0, this.samples.length - this.windowSize);
    const stats = this.getStats();
    this.render(stats);
    return stats;
  }

  // Jitter as the mean absolute change between back to back samples (packet delay variation).
  calculateJitter(samples) {
    const values = (samples || []).filter(Number.isFinite);
    if (values.length < 2) return 0;
    let total = 0;
    for (let i = 1; i < values.length; i += 1) total += Math.abs(values[i] - values[i - 1]);
    return round1(total / (values.length - 1));
  }

  // Population standard deviation, the square root of the latency variance.
  calculateSpread(samples) {
    const values = (samples || []).filter(Number.isFinite);
    if (values.length < 2) return 0;
    const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
    const variance = values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length;
    return round1(Math.sqrt(variance));
  }

  getStats() {
    const good = this.samples.filter(Number.isFinite);
    const lost = this.samples.length - good.length;
    const stats = {
      ok: Boolean(this.last?.ok),
      latencyMs: this.last?.ok ? this.last.latencyMs : null,
      reason: this.last && !this.last.ok ? this.last.reason : null,
      jitterMs: this.calculateJitter(good),
      spreadMs: this.calculateSpread(good),
      medianMs: percentile(good, 50),
      p95Ms: percentile(good, 95),
      lossPercent: this.samples.length ? Math.round((lost / this.samples.length) * 100) : 0,
      checks: this.samples.length,
    };
    stats.status = this.classify(stats);
    return stats;
  }

  classify(stats) {
    if (!this.online()) return 'offline';
    if (!this.last) return 'checking';
    if (!stats.ok) return 'offline';
    if (stats.latencyMs > this.slowMs || stats.jitterMs > this.slowJitterMs || stats.lossPercent >= 25) return 'slow';
    return 'online';
  }

  zoneFor(latencyMs) {
    if (!Number.isFinite(latencyMs)) return 'offline';
    return latencyMs > this.slowMs ? 'slow' : 'online';
  }

  // Draws the dial for one reading and returns the geometry it used. `null` parks the needle at zero.
  renderGauge(latencyMs) {
    const ratio = latencyToRatio(latencyMs);
    const angle = DIAL_START + ratio * DIAL_SWEEP;
    const zone = this.zoneFor(latencyMs);
    const ctx = this.context;
    if (ctx) {
      const { width, height } = this.size;
      const cx = width / 2;
      const cy = height / 2 + 12;
      const radius = Math.min(width, height) / 2 - 22;
      ctx.clearRect(0, 0, width, height);
      ctx.lineCap = 'round';
      ctx.lineWidth = 14;
      ctx.strokeStyle = COLORS.track;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, DIAL_START, DIAL_START + DIAL_SWEEP);
      ctx.stroke();
      if (ratio > 0) {
        ctx.strokeStyle = COLORS[zone];
        ctx.beginPath();
        ctx.arc(cx, cy, radius, DIAL_START, angle);
        ctx.stroke();
      }
      ctx.fillStyle = COLORS.text;
      ctx.font = '11px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const tick of DIAL_TICKS) {
        const a = DIAL_START + latencyToRatio(tick) * DIAL_SWEEP;
        const r = radius + 16;
        ctx.fillText(tick >= 1000 ? `${tick / 1000}s` : String(tick), cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      }
      ctx.strokeStyle = COLORS.needle;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(angle) * (radius - 18), cy + Math.sin(angle) * (radius - 18));
      ctx.stroke();
      ctx.fillStyle = COLORS.needle;
      ctx.beginPath();
      ctx.arc(cx, cy, 6, 0, Math.PI * 2);
      ctx.fill();
    }
    const value = this.elements.latencyValue;
    if (value) value.textContent = Number.isFinite(latencyMs) ? String(Math.round(latencyMs)) : '--';
    return { ratio, angle, zone };
  }

  explain(stats) {
    if (!this.online()) return 'The browser says it has no network. Checks start again when it comes back.';
    if (stats.reason === 'timeout') return `No answer within ${this.timeoutMs / 1000} s on the last check.`;
    if (stats.reason === 'network') return 'The last check failed before the server answered.';
    if (stats.reason === 'unsupported') return 'This browser cannot send fetch requests.';
    if (stats.status === 'slow') {
      const reasons = [];
      if (stats.latencyMs > this.slowMs) reasons.push(`latency is over ${this.slowMs} ms`);
      if (stats.jitterMs > this.slowJitterMs) reasons.push(`jitter is over ${this.slowJitterMs} ms`);
      if (stats.lossPercent >= 25) reasons.push(`${stats.lossPercent}% of recent checks were lost`);
      return `Slow because ${reasons.join(' and ')}.`;
    }
    if (stats.status === 'online') return 'Round trips look healthy.';
    return 'Waiting for the first check.';
  }

  render(stats = this.getStats()) {
    const el = this.elements;
    // A reading taken before the link dropped is stale, so the dial falls back to zero when offline.
    this.renderGauge(stats.status === 'offline' ? null : stats.latencyMs);
    if (el.root) el.root.dataset.status = stats.status;
    // Only touch the live region when the status really changes, so screen readers are not spammed.
    if (el.statusText && this.announced !== stats.status) {
      this.announced = stats.status;
      el.statusText.textContent = LABELS[stats.status];
    }
    if (el.statusDetail) el.statusDetail.textContent = this.explain(stats);
    if (el.jitterBadge) el.jitterBadge.textContent = stats.checks > 1 ? `Jitter ${stats.jitterMs} ms` : 'Jitter -- ms';
    const ms = (value) => (value === null ? '--' : `${value} ms`);
    if (el.medianValue) el.medianValue.textContent = ms(stats.medianMs);
    if (el.p95Value) el.p95Value.textContent = ms(stats.p95Ms);
    if (el.spreadValue) el.spreadValue.textContent = stats.checks > 1 ? ms(stats.spreadMs) : '--';
    if (el.lossValue) el.lossValue.textContent = stats.checks ? `${stats.lossPercent}%` : '--';
    if (el.checksValue) el.checksValue.textContent = String(stats.checks);
    if (el.lastChecked && this.last) el.lastChecked.textContent = `Last check at ${new Date(this.last.at).toLocaleTimeString()}.`;
    if (el.history) this.renderHistory(el.history);
  }

  renderHistory(list) {
    list.replaceChildren(...this.samples.map((sample) => {
      const bar = list.ownerDocument.createElement('span');
      const ok = Number.isFinite(sample);
      bar.className = `history-bar ${ok ? (sample > this.slowMs ? 'is-slow' : '') : 'is-lost'}`.trim();
      bar.style.height = ok ? `${Math.max(8, latencyToRatio(sample) * 100)}%` : '100%';
      return bar;
    }));
  }

  startAuto() {
    this.auto = true;
    this.reschedule();
  }

  stopAuto() {
    this.auto = false;
    this.reschedule();
  }

  // Polls only while auto refresh is on, the tab is visible and the browser has a network.
  reschedule() {
    if (this.timerId !== null) {
      this.timers.clearInterval(this.timerId);
      this.timerId = null;
    }
    if (this.auto && !this.hidden && this.online()) {
      this.timerId = this.timers.setInterval(() => this.measurePing(), this.intervalMs);
    }
  }

  bindNetworkListeners(win = globalThis.window, doc = globalThis.document) {
    const handleOnline = () => {
      this.reschedule();
      this.measurePing();
    };
    const handleOffline = () => {
      this.reschedule();
      this.render();
    };
    const handleVisibility = () => {
      const wasHidden = this.hidden;
      this.hidden = doc.visibilityState === 'hidden';
      this.reschedule();
      // Coming back to the tab gives a fresh reading straight away instead of waiting for the next tick.
      if (wasHidden && !this.hidden && this.auto) this.measurePing();
    };
    win?.addEventListener('online', handleOnline);
    win?.addEventListener('offline', handleOffline);
    doc?.addEventListener('visibilitychange', handleVisibility);
    if (doc) this.hidden = doc.visibilityState === 'hidden';
    return () => {
      win?.removeEventListener('online', handleOnline);
      win?.removeEventListener('offline', handleOffline);
      doc?.removeEventListener('visibilitychange', handleVisibility);
    };
  }
}

function initRadar() {
  const root = document.getElementById('radarRoot');
  if (!root) return;
  const $ = (id) => document.getElementById(id);
  const canvas = $('dialCanvas');
  const size = { width: 280, height: 230 };
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round(size.width * ratio);
  canvas.height = Math.round(size.height * ratio);
  const context = canvas.getContext('2d');
  context.setTransform(ratio, 0, 0, ratio, 0, 0);

  const radar = new QuantumForgeNetworkRadar({
    target: window.location.pathname,
    context,
    size,
    elements: {
      root,
      latencyValue: $('latencyValue'),
      statusText: $('statusText'),
      statusDetail: $('statusDetail'),
      jitterBadge: $('jitterBadge'),
      medianValue: $('medianValue'),
      p95Value: $('p95Value'),
      spreadValue: $('spreadValue'),
      lossValue: $('lossValue'),
      checksValue: $('checksValue'),
      lastChecked: $('lastChecked'),
      history: $('history'),
    },
  });

  const pingBtn = $('pingBtn');
  const autoToggle = $('autoToggle');

  // The button stays enabled so focus is never dropped; extra clicks join the check in flight.
  const pingNow = async () => {
    pingBtn.setAttribute('aria-busy', 'true');
    try {
      await radar.measurePing();
    } finally {
      pingBtn.removeAttribute('aria-busy');
    }
  };

  pingBtn.addEventListener('click', pingNow);
  autoToggle.addEventListener('change', () => (autoToggle.checked ? radar.startAuto() : radar.stopAuto()));
  radar.bindNetworkListeners(window, document);
  radar.render();
  if (autoToggle.checked) radar.startAuto();
  pingNow();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initRadar);
  else initRadar();
}

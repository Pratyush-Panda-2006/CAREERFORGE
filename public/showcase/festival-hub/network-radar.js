/**
 * Pulse Wave 2026 - Venue network check
 * Times small HEAD requests to this page's own URL (same origin, nothing else is contacted),
 * keeps a rolling window of results for jitter and loss, and draws the latest round trip on
 * a radial canvas gauge next to an Online / Slow / Offline status pill.
 */

export const GAUGE_MAX_MS = 1000;
export const GAUGE_TICKS = [0, 50, 200, 500, 1000];
export const GAUGE_COLORS = { track: 'rgba(255, 255, 255, 0.1)', online: '#10b981', slow: '#fbbf24', offline: '#fb7185', tick: '#94a3b8', needle: '#f8fafc' };

// Gauge drawing space; the canvas is scaled to this so it stays sharp on any screen.
const VIEW = { width: 260, height: 150, cx: 130, cy: 132, radius: 100 };
const STATUS_LABELS = { checking: 'Checking', online: 'Online', slow: 'Slow', offline: 'Offline' };
const round1 = (value) => Math.round(value * 10) / 10;

// Square-root scale so ordinary 10-200 ms round trips still move the needle a fair way.
export function latencyToRatio(latencyMs, maxMs = GAUGE_MAX_MS) {
  if (!Number.isFinite(latencyMs) || latencyMs <= 0) return 0;
  return Math.sqrt(Math.min(latencyMs, maxMs) / maxMs);
}

export class FestivalHubNetworkRadar {
  constructor(options = {}) {
    this.target = options.target || 'network-radar.html';
    this.fetchImpl = options.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    this.now = options.now || (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()));
    this.timers = options.timers || globalThis;
    this.navigatorRef = options.navigatorRef ?? (typeof navigator !== 'undefined' ? navigator : null);
    this.timeoutMs = options.timeoutMs ?? 4000;
    this.intervalMs = options.intervalMs ?? 5000;
    this.windowSize = options.windowSize ?? 20;
    this.slowLatencyMs = options.slowLatencyMs ?? 300;
    this.slowJitterMs = options.slowJitterMs ?? 100;
    this.gaugeMaxMs = options.gaugeMaxMs ?? GAUGE_MAX_MS;
    this.elements = options.elements || {};
    this.samples = [];
    this.lastResult = null;
    this.pending = null;
    this.sequence = 0;
    this.autoRefresh = false;
    this.hidden = false;
    this.intervalId = null;
    this.announcedStatus = null;
  }

  get browserOnline() {
    return this.navigatorRef?.onLine !== false;
  }

  // A second click while a check is running joins that check instead of starting another.
  measurePing() {
    if (!this.pending) {
      this.pending = this.ping().finally(() => { this.pending = null; });
    }
    return this.pending;
  }

  async ping() {
    if (!this.browserOnline) return this.record({ ok: false, reason: 'offline' });
    if (!this.fetchImpl) return this.record({ ok: false, reason: 'unsupported' });

    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    let timer;
    const timeout = new Promise((resolve, reject) => {
      timer = this.timers.setTimeout(() => {
        controller?.abort();
        reject(Object.assign(new Error('Ping timed out'), { name: 'TimeoutError' }));
      }, this.timeoutMs);
    });
    this.sequence += 1;
    // The query string keeps caches and service workers from answering for the server.
    const url = `${this.target}${this.target.includes('?') ? '&' : '?'}ping=${this.sequence}`;
    const started = this.now();
    try {
      const response = await Promise.race([
        this.fetchImpl(url, { method: 'HEAD', cache: 'no-store', signal: controller?.signal }),
        timeout
      ]);
      return this.record({ ok: true, latencyMs: round1(Math.max(0, this.now() - started)), httpStatus: response?.status ?? 0 });
    } catch (error) {
      const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
      return this.record({ ok: false, reason: timedOut ? 'timeout' : 'network' });
    } finally {
      this.timers.clearTimeout(timer);
    }
  }

  record(result) {
    this.lastResult = { ...result, at: Date.now() };
    this.samples.push({ ok: result.ok, latencyMs: result.ok ? result.latencyMs : null });
    if (this.samples.length > this.windowSize) this.samples.splice(0, this.samples.length - this.windowSize);
    const stats = this.getStats();
    this.render(stats);
    return stats;
  }

  // Mean absolute change between back-to-back samples (the RFC 3550 idea without smoothing).
  calculateJitter(samples) {
    const values = (samples || []).filter((value) => Number.isFinite(value));
    if (values.length < 2) return 0;
    let total = 0;
    for (let i = 1; i < values.length; i += 1) total += Math.abs(values[i] - values[i - 1]);
    return round1(total / (values.length - 1));
  }

  getStats() {
    const times = this.samples.filter((entry) => entry.ok).map((entry) => entry.latencyMs);
    const failed = this.samples.length - times.length;
    const last = this.lastResult;
    const stats = {
      ok: Boolean(last?.ok),
      latencyMs: last?.ok ? last.latencyMs : null,
      reason: last && !last.ok ? last.reason : null,
      jitterMs: this.calculateJitter(times),
      avgMs: times.length ? round1(times.reduce((sum, value) => sum + value, 0) / times.length) : null,
      minMs: times.length ? Math.min(...times) : null,
      maxMs: times.length ? Math.max(...times) : null,
      lossPercent: this.samples.length ? Math.round((failed / this.samples.length) * 100) : 0,
      checks: this.samples.length
    };
    stats.status = this.classify(stats);
    return stats;
  }

  classify(stats) {
    if (!this.browserOnline) return 'offline';
    if (!this.lastResult) return 'checking';
    if (!stats.ok) return 'offline';
    if (stats.latencyMs > this.slowLatencyMs || stats.jitterMs > this.slowJitterMs || stats.lossPercent >= 25) return 'slow';
    return 'online';
  }

  // Draws the gauge on the canvas (when there is one) and returns the numbers it used.
  renderGauge(latencyMs) {
    const valid = Number.isFinite(latencyMs);
    const ratio = latencyToRatio(latencyMs, this.gaugeMaxMs);
    const angle = round1(Math.PI + ratio * Math.PI);
    const zone = !valid ? 'offline' : latencyMs > this.slowLatencyMs ? 'slow' : 'online';
    const { canvas, latencyValue } = this.elements;
    const ctx = canvas?.getContext?.('2d');
    if (ctx) {
      const scale = canvas.width / VIEW.width;
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.clearRect(0, 0, VIEW.width, VIEW.height);
      ctx.lineCap = 'round';
      ctx.lineWidth = 14;
      ctx.strokeStyle = GAUGE_COLORS.track;
      ctx.beginPath();
      ctx.arc(VIEW.cx, VIEW.cy, VIEW.radius, Math.PI, 2 * Math.PI);
      ctx.stroke();
      if (valid && ratio > 0) {
        ctx.strokeStyle = GAUGE_COLORS[zone];
        ctx.beginPath();
        ctx.arc(VIEW.cx, VIEW.cy, VIEW.radius, Math.PI, angle);
        ctx.stroke();
      }
      ctx.fillStyle = GAUGE_COLORS.tick;
      ctx.font = '600 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      for (const tick of GAUGE_TICKS) {
        const theta = Math.PI + latencyToRatio(tick, this.gaugeMaxMs) * Math.PI;
        ctx.fillText(String(tick), VIEW.cx + (VIEW.radius - 24) * Math.cos(theta), VIEW.cy + 4 + (VIEW.radius - 24) * Math.sin(theta));
      }
      ctx.strokeStyle = GAUGE_COLORS.needle;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(VIEW.cx, VIEW.cy);
      ctx.lineTo(VIEW.cx + (VIEW.radius - 12) * Math.cos(angle), VIEW.cy + (VIEW.radius - 12) * Math.sin(angle));
      ctx.stroke();
      ctx.fillStyle = GAUGE_COLORS.needle;
      ctx.beginPath();
      ctx.arc(VIEW.cx, VIEW.cy, 6, 0, 2 * Math.PI);
      ctx.fill();
    }
    canvas?.setAttribute?.('aria-label', valid ? `Latency gauge at ${Math.round(latencyMs)} milliseconds` : 'Latency gauge, no reading');
    if (latencyValue) latencyValue.textContent = valid ? String(Math.round(latencyMs)) : '--';
    return { ratio, angle, zone };
  }

  describe(stats) {
    if (!this.browserOnline) return 'Your browser says it has no network. Checks start again when it reconnects.';
    if (stats.reason === 'timeout') return `The last check got no reply within ${this.timeoutMs / 1000} s.`;
    if (stats.reason === 'network') return 'The last check failed before the server replied.';
    if (stats.reason === 'unsupported') return 'This browser cannot send fetch requests.';
    if (stats.status === 'slow') return `Latency over ${this.slowLatencyMs} ms, jitter over ${this.slowJitterMs} ms or a lot of failed checks. Set time updates may lag.`;
    if (stats.status === 'online') return 'Round trips look healthy.';
    return 'Waiting for the first check.';
  }

  render(stats = this.getStats()) {
    const el = this.elements;
    // An old reading is meaningless once the connection is gone, so the gauge drops to empty.
    this.renderGauge(stats.status === 'offline' ? null : stats.latencyMs);
    if (el.root) el.root.dataset.status = stats.status;
    // Only touch the live status text when it changes, so screen readers are not spammed.
    if (el.statusText && this.announcedStatus !== stats.status) {
      this.announcedStatus = stats.status;
      el.statusText.textContent = STATUS_LABELS[stats.status];
    }
    if (el.statusDetail) el.statusDetail.textContent = this.describe(stats);
    if (el.jitterBadge) el.jitterBadge.textContent = stats.checks > 1 ? `Jitter ${stats.jitterMs} ms` : 'Jitter -- ms';
    const ms = (value) => (value === null ? '--' : `${value} ms`);
    if (el.avgValue) el.avgValue.textContent = ms(stats.avgMs);
    if (el.minValue) el.minValue.textContent = ms(stats.minMs);
    if (el.maxValue) el.maxValue.textContent = ms(stats.maxMs);
    if (el.lossValue) el.lossValue.textContent = stats.checks ? `${stats.lossPercent}%` : '--';
    if (el.checksValue) el.checksValue.textContent = String(stats.checks);
    if (el.lastChecked && this.lastResult) el.lastChecked.textContent = `Last check at ${new Date(this.lastResult.at).toLocaleTimeString()}`;
    if (el.sampleStrip) this.renderStrip(el.sampleStrip);
  }

  renderStrip(strip) {
    strip.replaceChildren(...this.samples.map((entry) => {
      const bar = strip.ownerDocument.createElement('span');
      const state = !entry.ok ? 'failed' : entry.latencyMs > this.slowLatencyMs ? 'slow' : 'ok';
      bar.className = `sample-bar is-${state}`;
      bar.style.height = entry.ok ? `${Math.max(8, latencyToRatio(entry.latencyMs, this.gaugeMaxMs) * 100)}%` : '100%';
      return bar;
    }));
  }

  startAuto() {
    this.autoRefresh = true;
    this.schedule();
  }

  stopAuto() {
    this.autoRefresh = false;
    this.schedule();
  }

  // Polls only while auto refresh is on, the tab is visible and the browser is online.
  schedule() {
    if (this.intervalId !== null) {
      this.timers.clearInterval(this.intervalId);
      this.intervalId = null;
    }
    if (this.autoRefresh && !this.hidden && this.browserOnline) {
      this.intervalId = this.timers.setInterval(() => this.measurePing(), this.intervalMs);
    }
  }

  bindNetworkListeners(win = globalThis.window, doc = globalThis.document) {
    const onOnline = () => {
      this.schedule();
      this.measurePing();
    };
    const onOffline = () => {
      this.schedule();
      this.render();
    };
    const onVisibility = () => {
      const wasHidden = this.hidden;
      this.hidden = doc.visibilityState === 'hidden';
      this.schedule();
      if (wasHidden && !this.hidden && this.autoRefresh) this.measurePing();
    };

    win?.addEventListener('online', onOnline);
    win?.addEventListener('offline', onOffline);
    doc?.addEventListener('visibilitychange', onVisibility);
    if (doc) this.hidden = doc.visibilityState === 'hidden';

    return () => {
      win?.removeEventListener('online', onOnline);
      win?.removeEventListener('offline', onOffline);
      doc?.removeEventListener('visibilitychange', onVisibility);
    };
  }
}

function initRadarPage() {
  const root = document.getElementById('radarRoot');
  if (!root) return;
  const $ = (id) => document.getElementById(id);
  const canvas = $('gaugeCanvas');
  const radar = new FestivalHubNetworkRadar({
    target: window.location.pathname,
    elements: {
      root,
      canvas,
      latencyValue: $('latencyValue'),
      statusText: $('statusText'),
      statusDetail: $('statusDetail'),
      jitterBadge: $('jitterBadge'),
      avgValue: $('avgValue'),
      minValue: $('minValue'),
      maxValue: $('maxValue'),
      lossValue: $('lossValue'),
      checksValue: $('checksValue'),
      lastChecked: $('lastChecked'),
      sampleStrip: $('sampleStrip')
    }
  });

  // Backing store follows the device pixel ratio so the arc is not blurry.
  const sizeCanvas = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    canvas.width = Math.round(VIEW.width * dpr);
    canvas.height = Math.round(VIEW.height * dpr);
    radar.render();
  };

  const pingBtn = $('pingBtn');
  const autoToggle = $('autoToggle');

  // The button stays enabled so focus is never lost; extra clicks join the running check.
  async function pingNow() {
    pingBtn.setAttribute('aria-busy', 'true');
    try {
      await radar.measurePing();
    } finally {
      pingBtn.removeAttribute('aria-busy');
    }
  }

  pingBtn.addEventListener('click', pingNow);
  autoToggle.addEventListener('change', () => (autoToggle.checked ? radar.startAuto() : radar.stopAuto()));
  radar.bindNetworkListeners(window, document);
  // Browser zoom changes the pixel ratio and fires resize.
  let lastRatio = window.devicePixelRatio;
  window.addEventListener('resize', () => {
    if (window.devicePixelRatio === lastRatio) return;
    lastRatio = window.devicePixelRatio;
    sizeCanvas();
  });
  sizeCanvas();
  if (autoToggle.checked) radar.startAuto();
  pingNow();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initRadarPage);
  else initRadarPage();
}

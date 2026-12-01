/**
 * Real Estate Luxe - Viewing connection check
 * Times small same-origin HEAD requests (to this page's own URL) to measure the
 * round trip from the buyer's browser, works out jitter and loss over a rolling
 * window, draws a radial gauge on a canvas and says which remote viewing options
 * (live video walkthrough, 360 tour, brochure) the connection should handle.
 */

export const GAUGE_MAX_MS = 1000;
export const GAUGE_TICKS = [0, 50, 200, 500, 1000];
export const GAUGE_COLORS = { track: '#2e2e33', good: '#34d399', fair: '#fbbf24', poor: '#fb7185', needle: '#eab308', label: '#a1a1aa' };

// Rough guide for what each remote viewing format needs. Latency is only part of the
// story (this is not a bandwidth test), so the page says so next to the list.
export const VIEWING_NEEDS = [
  { id: 'live', label: 'Live video walkthrough with an agent', maxLatencyMs: 150, maxJitterMs: 30, maxLossPercent: 0 },
  { id: 'tour', label: '360° virtual tour', maxLatencyMs: 400, maxJitterMs: 120, maxLossPercent: 10 },
  { id: 'brochure', label: 'Listing photos and brochure', maxLatencyMs: Infinity, maxJitterMs: Infinity, maxLossPercent: 50 }
];

// Readiness needs a few samples so one lucky round trip does not promise a smooth video call.
export const READINESS_MIN_CHECKS = 3;

const STATUS_LABELS = { checking: 'Checking', online: 'Online', slow: 'Slow', offline: 'Offline' };
const round1 = (value) => Math.round(value * 10) / 10;

// Square-root scale so the 5-200 ms range people usually see still moves the needle.
export function latencyToRatio(latencyMs, maxMs = GAUGE_MAX_MS) {
  if (!Number.isFinite(latencyMs) || latencyMs <= 0) return 0;
  return Math.sqrt(Math.min(latencyMs, maxMs) / maxMs);
}

export function latencyZone(latencyMs, slowMs = 300) {
  if (!Number.isFinite(latencyMs)) return 'none';
  if (latencyMs <= 150) return 'good';
  return latencyMs <= slowMs ? 'fair' : 'poor';
}

export class RealEstateLuxeNetworkRadar {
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
    this.context = options.context || null;
    this.gaugeSize = options.gaugeSize || { width: 260, height: 150 };
    this.elements = options.elements || {};
    this.history = [];
    this.lastResult = null;
    this.inFlight = null;
    this.counter = 0;
    this.autoEnabled = false;
    this.pageHidden = false;
    this.intervalId = null;
    this.shownStatus = null;
  }

  isBrowserOnline() {
    return this.navigatorRef?.onLine !== false;
  }

  // Overlapping calls share the request that is already running.
  measurePing() {
    if (!this.inFlight) {
      this.inFlight = this.runPing().finally(() => { this.inFlight = null; });
    }
    return this.inFlight;
  }

  async runPing() {
    if (!this.isBrowserOnline()) return this.record({ ok: false, reason: 'offline' });
    if (!this.fetchImpl) return this.record({ ok: false, reason: 'unsupported' });

    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    let timeoutId;
    const timeout = new Promise((resolve, reject) => {
      timeoutId = this.timers.setTimeout(() => {
        controller?.abort();
        reject(Object.assign(new Error('Ping timed out'), { name: 'TimeoutError' }));
      }, this.timeoutMs);
    });
    this.counter += 1;
    const url = `${this.target}${this.target.includes('?') ? '&' : '?'}ping=${this.counter}`;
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
      this.timers.clearTimeout(timeoutId);
    }
  }

  record(result) {
    this.lastResult = { ...result, at: Date.now() };
    this.history.push({ ok: result.ok, latencyMs: result.ok ? result.latencyMs : null });
    if (this.history.length > this.windowSize) this.history.splice(0, this.history.length - this.windowSize);
    const stats = this.getStats();
    this.render(stats);
    return stats;
  }

  // Mean absolute difference between consecutive samples (the RFC 3550 idea, unsmoothed).
  calculateJitter(samples) {
    const values = (samples || []).filter((value) => Number.isFinite(value));
    if (values.length < 2) return 0;
    let total = 0;
    for (let i = 1; i < values.length; i += 1) total += Math.abs(values[i] - values[i - 1]);
    return round1(total / (values.length - 1));
  }

  getStats() {
    const samples = this.history.filter((entry) => entry.ok).map((entry) => entry.latencyMs);
    const failures = this.history.length - samples.length;
    const last = this.lastResult;
    const stats = {
      ok: Boolean(last?.ok),
      latencyMs: last?.ok ? last.latencyMs : null,
      reason: last && !last.ok ? last.reason : null,
      jitterMs: this.calculateJitter(samples),
      avgMs: samples.length ? round1(samples.reduce((sum, value) => sum + value, 0) / samples.length) : null,
      minMs: samples.length ? Math.min(...samples) : null,
      maxMs: samples.length ? Math.max(...samples) : null,
      lossPercent: this.history.length ? Math.round((failures / this.history.length) * 100) : 0,
      checks: this.history.length
    };
    stats.status = this.classify(stats);
    return stats;
  }

  classify(stats) {
    if (!this.isBrowserOnline()) return 'offline';
    if (!this.lastResult) return 'checking';
    if (!stats.ok) return 'offline';
    if (stats.latencyMs > this.slowLatencyMs || stats.jitterMs > this.slowJitterMs || stats.lossPercent >= 25) return 'slow';
    return 'online';
  }

  // Which remote viewing formats the recent checks support. Uses the window average so one
  // lucky or unlucky sample does not flip the answer.
  getViewingReadiness(stats = this.getStats()) {
    const usable = stats.status !== 'offline' && stats.status !== 'checking' && stats.avgMs !== null && stats.checks >= READINESS_MIN_CHECKS;
    return VIEWING_NEEDS.map((need) => ({
      id: need.id,
      label: need.label,
      ready: usable
        && stats.avgMs <= need.maxLatencyMs
        && stats.jitterMs <= need.maxJitterMs
        && stats.lossPercent <= need.maxLossPercent
    }));
  }

  // Draws the half-circle gauge on the canvas context (if there is one) and returns its geometry.
  renderGauge(latencyMs) {
    const ratio = latencyToRatio(latencyMs, this.gaugeMaxMs);
    const zone = latencyZone(latencyMs, this.slowLatencyMs);
    const angle = Math.PI + ratio * Math.PI;
    const ctx = this.context;
    if (ctx) {
      const { width, height } = this.gaugeSize;
      const cx = width / 2;
      const cy = height - 20;
      const radius = Math.min(cx - 40, cy - 10);
      ctx.clearRect(0, 0, width, height);
      ctx.lineCap = 'round';
      ctx.lineWidth = 14;
      ctx.strokeStyle = GAUGE_COLORS.track;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, Math.PI, 2 * Math.PI);
      ctx.stroke();
      if (ratio > 0) {
        ctx.strokeStyle = GAUGE_COLORS[zone] || GAUGE_COLORS.good;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, Math.PI, angle);
        ctx.stroke();
      }
      ctx.fillStyle = GAUGE_COLORS.label;
      ctx.font = '11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const tick of GAUGE_TICKS) {
        const theta = Math.PI + latencyToRatio(tick, this.gaugeMaxMs) * Math.PI;
        ctx.fillText(String(tick), cx + (radius + 19) * Math.cos(theta), cy + (radius + 19) * Math.sin(theta));
      }
      ctx.strokeStyle = GAUGE_COLORS.needle;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + (radius - 18) * Math.cos(angle), cy + (radius - 18) * Math.sin(angle));
      ctx.stroke();
      ctx.fillStyle = GAUGE_COLORS.needle;
      ctx.beginPath();
      ctx.arc(cx, cy, 7, 0, 2 * Math.PI);
      ctx.fill();
    }
    const { latencyValue } = this.elements;
    if (latencyValue) latencyValue.textContent = Number.isFinite(latencyMs) ? String(Math.round(latencyMs)) : '--';
    return { ratio, angleDeg: round1((angle * 180) / Math.PI), zone };
  }

  describe(stats) {
    if (!this.isBrowserOnline()) return 'The browser reports no network connection. Checks resume when it comes back.';
    if (stats.reason === 'timeout') return `The last check got no answer within ${this.timeoutMs / 1000} s.`;
    if (stats.reason === 'network') return 'The last check failed before the server answered.';
    if (stats.reason === 'unsupported') return 'This browser cannot send fetch requests.';
    if (stats.status === 'slow') return `Latency above ${this.slowLatencyMs} ms, jitter above ${this.slowJitterMs} ms or heavy loss.`;
    if (stats.status === 'online') return 'Round trips look healthy.';
    return 'Waiting for the first check.';
  }

  render(stats = this.getStats()) {
    const el = this.elements;
    // A reading from before the connection dropped is stale, so the gauge drops to zero.
    this.renderGauge(stats.status === 'offline' ? null : stats.latencyMs);
    if (el.root) el.root.dataset.status = stats.status;
    if (el.statusText && this.shownStatus !== stats.status) {
      this.shownStatus = stats.status;
      el.statusText.textContent = STATUS_LABELS[stats.status];
    }
    if (el.statusDetail) el.statusDetail.textContent = this.describe(stats);
    if (el.jitterBadge) el.jitterBadge.textContent = stats.checks > 1 ? `Jitter ${stats.jitterMs} ms` : 'Jitter -- ms';
    const show = (value) => (value === null ? '--' : `${value} ms`);
    if (el.avgValue) el.avgValue.textContent = show(stats.avgMs);
    if (el.minValue) el.minValue.textContent = show(stats.minMs);
    if (el.maxValue) el.maxValue.textContent = show(stats.maxMs);
    if (el.lossValue) el.lossValue.textContent = stats.checks ? `${stats.lossPercent}%` : '--';
    if (el.checksValue) el.checksValue.textContent = String(stats.checks);
    if (el.lastChecked && this.lastResult) {
      el.lastChecked.textContent = `Last check at ${new Date(this.lastResult.at).toLocaleTimeString()}`;
    }
    if (el.readinessList) this.renderReadiness(el.readinessList, stats);
    if (el.sampleStrip) this.renderStrip(el.sampleStrip);
  }

  renderReadiness(list, stats) {
    const waiting = stats.status === 'checking' || (stats.status !== 'offline' && stats.checks < READINESS_MIN_CHECKS);
    list.replaceChildren(...this.getViewingReadiness(stats).map((item) => {
      const row = list.ownerDocument.createElement('li');
      row.className = waiting ? 'is-waiting' : item.ready ? 'is-ready' : 'is-not-ready';
      const icon = list.ownerDocument.createElement('span');
      icon.className = 'ready-icon';
      icon.setAttribute('aria-hidden', 'true');
      icon.textContent = waiting ? '…' : item.ready ? '✓' : '✕';
      const text = list.ownerDocument.createElement('span');
      text.textContent = `${item.label}: ${waiting ? `waiting for ${READINESS_MIN_CHECKS} checks` : item.ready ? 'should work' : 'may struggle'}`;
      row.append(icon, text);
      return row;
    }));
  }

  renderStrip(strip) {
    strip.replaceChildren(...this.history.map((entry) => {
      const bar = strip.ownerDocument.createElement('span');
      bar.className = `sample-bar ${!entry.ok ? 'is-failed' : entry.latencyMs > this.slowLatencyMs ? 'is-slow' : ''}`;
      bar.style.height = entry.ok ? `${Math.max(6, latencyToRatio(entry.latencyMs, this.gaugeMaxMs) * 100)}%` : '100%';
      return bar;
    }));
  }

  startAuto() {
    this.autoEnabled = true;
    this.schedule();
  }

  stopAuto() {
    this.autoEnabled = false;
    this.schedule();
  }

  // Only polls while auto refresh is on, the tab is visible and the browser is online.
  schedule() {
    if (this.intervalId !== null) {
      this.timers.clearInterval(this.intervalId);
      this.intervalId = null;
    }
    if (this.autoEnabled && !this.pageHidden && this.isBrowserOnline()) {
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
      const wasHidden = this.pageHidden;
      this.pageHidden = doc.visibilityState === 'hidden';
      this.schedule();
      if (wasHidden && !this.pageHidden && this.autoEnabled) this.measurePing();
    };

    win?.addEventListener('online', onOnline);
    win?.addEventListener('offline', onOffline);
    doc?.addEventListener('visibilitychange', onVisibility);
    if (doc) this.pageHidden = doc.visibilityState === 'hidden';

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
  const byId = (id) => document.getElementById(id);
  const canvas = byId('gaugeCanvas');
  const size = { width: 260, height: 150 };
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round(size.width * ratio);
  canvas.height = Math.round(size.height * ratio);
  const context = canvas.getContext('2d');
  context?.setTransform(ratio, 0, 0, ratio, 0, 0);

  const radar = new RealEstateLuxeNetworkRadar({
    target: window.location.pathname,
    context,
    gaugeSize: size,
    elements: {
      root,
      latencyValue: byId('latencyValue'),
      statusText: byId('statusText'),
      statusDetail: byId('statusDetail'),
      jitterBadge: byId('jitterBadge'),
      avgValue: byId('avgValue'),
      minValue: byId('minValue'),
      maxValue: byId('maxValue'),
      lossValue: byId('lossValue'),
      checksValue: byId('checksValue'),
      lastChecked: byId('lastChecked'),
      readinessList: byId('readinessList'),
      sampleStrip: byId('sampleStrip')
    }
  });

  const pingBtn = byId('pingBtn');
  const autoToggle = byId('autoToggle');

  // The button stays enabled so keyboard focus is not lost; repeat clicks join the running check.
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
  radar.render();
  if (autoToggle.checked) radar.startAuto();
  pingNow();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initRadarPage);
  else initRadarPage();
}

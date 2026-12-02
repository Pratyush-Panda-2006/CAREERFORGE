/**
 * Smart IoT Nexus - Client network quality monitor
 * Times small same-origin HEAD requests (to this page's own URL) to measure
 * round-trip latency, works out jitter and loss over a rolling window, and shows
 * the result on a radial gauge with an Online / Slow / Offline status pill.
 */

export const GAUGE_MAX_MS = 1000;
export const GAUGE_TICKS = [0, 50, 200, 500, 1000];

const STATUS_LABELS = { checking: 'Checking', online: 'Online', slow: 'Slow', offline: 'Offline' };
const round1 = (value) => Math.round(value * 10) / 10;

// Square-root scale so the 5-200 ms range people usually see still moves the needle.
export function latencyToRatio(latencyMs, maxMs = GAUGE_MAX_MS) {
  if (!Number.isFinite(latencyMs) || latencyMs <= 0) return 0;
  return Math.sqrt(Math.min(latencyMs, maxMs) / maxMs);
}

export class SmartIotNexusNetworkRadar {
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

  renderGauge(latencyMs) {
    const ratio = latencyToRatio(latencyMs, this.gaugeMaxMs);
    const angle = round1(-90 + ratio * 180);
    const dashOffset = round1(100 - ratio * 100);
    const { gaugeArc, gaugeNeedle, latencyValue } = this.elements;
    gaugeArc?.setAttribute('stroke-dashoffset', String(dashOffset));
    if (gaugeNeedle) gaugeNeedle.style.transform = `rotate(${angle}deg)`;
    if (latencyValue) latencyValue.textContent = Number.isFinite(latencyMs) ? String(Math.round(latencyMs)) : '--';
    return { ratio, angle, dashOffset };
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
    if (el.sampleStrip) this.renderStrip(el.sampleStrip);
    this.renderConnectionInfo();
  }

  renderStrip(strip) {
    strip.replaceChildren(...this.history.map((entry) => {
      const bar = strip.ownerDocument.createElement('span');
      bar.className = `sample-bar ${!entry.ok ? 'is-failed' : entry.latencyMs > this.slowLatencyMs ? 'is-slow' : ''}`;
      bar.style.height = entry.ok ? `${Math.max(6, latencyToRatio(entry.latencyMs, this.gaugeMaxMs) * 100)}%` : '100%';
      return bar;
    }));
  }

  // Network Information API is Chromium-only, so this line is optional.
  renderConnectionInfo() {
    const target = this.elements.connectionInfo;
    if (!target) return;
    const info = this.navigatorRef?.connection;
    if (!info || !info.effectiveType) {
      target.textContent = 'This browser does not share a connection type estimate.';
      return;
    }
    const parts = [`type ${info.effectiveType}`];
    if (Number.isFinite(info.rtt)) parts.push(`about ${info.rtt} ms RTT`);
    if (Number.isFinite(info.downlink)) parts.push(`${info.downlink} Mb/s downlink`);
    target.textContent = `Browser estimate: ${parts.join(', ')}.`;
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
    const onConnection = () => this.renderConnectionInfo();
    const connection = this.navigatorRef?.connection;

    win?.addEventListener('online', onOnline);
    win?.addEventListener('offline', onOffline);
    doc?.addEventListener('visibilitychange', onVisibility);
    connection?.addEventListener?.('change', onConnection);
    if (doc) this.pageHidden = doc.visibilityState === 'hidden';

    return () => {
      win?.removeEventListener('online', onOnline);
      win?.removeEventListener('offline', onOffline);
      doc?.removeEventListener('visibilitychange', onVisibility);
      connection?.removeEventListener?.('change', onConnection);
    };
  }
}

function renderTicks(group) {
  const ns = 'http://www.w3.org/2000/svg';
  for (const tick of GAUGE_TICKS) {
    const theta = Math.PI * (1 - latencyToRatio(tick));
    const label = document.createElementNS(ns, 'text');
    label.setAttribute('x', (130 + 116 * Math.cos(theta)).toFixed(1));
    label.setAttribute('y', (134 - 116 * Math.sin(theta)).toFixed(1));
    label.setAttribute('text-anchor', 'middle');
    label.textContent = String(tick);
    group.append(label);
  }
}

function initRadarPage() {
  const root = document.getElementById('radarRoot');
  if (!root) return;
  const byId = (id) => document.getElementById(id);
  const radar = new SmartIotNexusNetworkRadar({
    target: window.location.pathname,
    elements: {
      root,
      gaugeArc: byId('gaugeArc'),
      gaugeNeedle: byId('gaugeNeedle'),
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
      sampleStrip: byId('sampleStrip'),
      connectionInfo: byId('connectionInfo')
    }
  });

  renderTicks(byId('gaugeTicks'));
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

/**
 * TerraInitia field connection check.
 * Times small HEAD requests to this page's own URL (same origin, nothing else is contacted),
 * keeps a rolling window of results, and works out latency, jitter, spread and loss.
 * The latest reading is drawn on a canvas gauge with an Online / Slow / Offline pill.
 */

export const GAUGE_MAX_MS = 1000;
export const GAUGE_TICKS = [0, 10, 50, 150, 400, 1000];
export const GAUGE_ZONES = [
  { upTo: 150, color: '#4ade80' },
  { upTo: 400, color: '#fbbf24' },
  { upTo: GAUGE_MAX_MS, color: '#fb7185' }
];

// The gauge sweeps 240 degrees, from lower left round to lower right.
export const SWEEP_START = 150;
export const SWEEP_DEGREES = 240;

const STATUS_LABELS = { checking: 'Checking', online: 'Online', slow: 'Slow', offline: 'Offline' };
const round1 = (value) => Math.round(value * 10) / 10;

// Log scale, so the 10 to 200 ms range most people see still moves the needle a lot.
export function latencyToRatio(latencyMs, maxMs = GAUGE_MAX_MS) {
  if (!Number.isFinite(latencyMs) || latencyMs <= 0) return 0;
  return Math.min(1, Math.log10(1 + latencyMs) / Math.log10(1 + maxMs));
}

export function gaugeGeometry(latencyMs, maxMs = GAUGE_MAX_MS) {
  const ratio = latencyToRatio(latencyMs, maxMs);
  return { ratio: Math.round(ratio * 1000) / 1000, angle: round1(SWEEP_START + ratio * SWEEP_DEGREES) };
}

// Population standard deviation of the samples, the "spread" figure.
export function standardDeviation(samples) {
  const values = (samples || []).filter((value) => Number.isFinite(value));
  if (values.length < 2) return 0;
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
  return round1(Math.sqrt(variance));
}

const SYNC_ADVICE = {
  checking: 'Run a check to see what this connection can handle.',
  good: 'Good enough for photo uploads and the live project map.',
  fair: 'Fine for text field reports. Leave photo uploads for a better connection.',
  poor: 'Write reports offline for now and sync them once the connection settles.',
  offline: 'No connection. Keep field notes on the device until you are back online.'
};

export class NonprofitImpactNetworkRadar {
  constructor(options = {}) {
    this.target = options.target || 'network-radar.html';
    this.fetchImpl = options.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    this.now = options.now || (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()));
    this.clock = options.clock || (() => Date.now());
    this.timers = options.timers || globalThis;
    this.navigatorRef = options.navigatorRef ?? (typeof navigator !== 'undefined' ? navigator : null);
    this.timeoutMs = options.timeoutMs ?? 5000;
    this.intervalMs = options.intervalMs ?? 8000;
    this.windowSize = options.windowSize ?? 24;
    this.slowLatencyMs = options.slowLatencyMs ?? 250;
    this.slowJitterMs = options.slowJitterMs ?? 80;
    this.slowLossPercent = options.slowLossPercent ?? 20;
    this.gaugeMaxMs = options.gaugeMaxMs ?? GAUGE_MAX_MS;
    this.ui = options.ui || {};
    this.history = [];
    this.lastResult = null;
    this.inFlight = null;
    this.sequence = 0;
    this.autoEnabled = false;
    this.pageHidden = false;
    this.intervalId = null;
    this.announcedStatus = null;
  }

  isBrowserOnline() {
    return this.navigatorRef?.onLine !== false;
  }

  // A second call while a check is running joins it instead of firing another request.
  measurePing() {
    if (!this.inFlight) {
      this.inFlight = this.probe().finally(() => { this.inFlight = null; });
    }
    return this.inFlight;
  }

  async probe() {
    if (!this.isBrowserOnline()) return this.record({ ok: false, reason: 'offline' });
    if (!this.fetchImpl) return this.record({ ok: false, reason: 'unsupported' });

    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    let timer;
    const timedOut = new Promise((resolve, reject) => {
      timer = this.timers.setTimeout(() => {
        controller?.abort();
        reject(Object.assign(new Error('Check timed out'), { name: 'TimeoutError' }));
      }, this.timeoutMs);
    });
    this.sequence += 1;
    const url = `${this.target}${this.target.includes('?') ? '&' : '?'}probe=${this.sequence}`;
    const started = this.now();
    try {
      const response = await Promise.race([
        this.fetchImpl(url, { method: 'HEAD', cache: 'no-store', credentials: 'same-origin', signal: controller?.signal }),
        timedOut
      ]);
      // Any HTTP answer, even an error page, is a full round trip to the server.
      return this.record({ ok: true, latencyMs: round1(Math.max(0, this.now() - started)), httpStatus: response?.status ?? 0 });
    } catch (error) {
      const timeout = error?.name === 'TimeoutError' || error?.name === 'AbortError';
      return this.record({ ok: false, reason: timeout ? 'timeout' : 'network' });
    } finally {
      this.timers.clearTimeout(timer);
    }
  }

  record(result) {
    this.lastResult = { ...result, at: this.clock() };
    this.history.push({ ok: result.ok, latencyMs: result.ok ? result.latencyMs : null, reason: result.reason ?? null, at: this.lastResult.at });
    if (this.history.length > this.windowSize) this.history.splice(0, this.history.length - this.windowSize);
    const stats = this.getStats();
    this.render(stats);
    return stats;
  }

  // Mean absolute change between back to back samples, the RFC 3550 idea without smoothing.
  calculateJitter(samples) {
    const values = (samples || []).filter((value) => Number.isFinite(value));
    if (values.length < 2) return 0;
    let total = 0;
    for (let i = 1; i < values.length; i += 1) total += Math.abs(values[i] - values[i - 1]);
    return round1(total / (values.length - 1));
  }

  getStats() {
    const samples = this.history.filter((entry) => entry.ok).map((entry) => entry.latencyMs);
    const lost = this.history.length - samples.length;
    const last = this.lastResult;
    const stats = {
      ok: Boolean(last?.ok),
      latencyMs: last?.ok ? last.latencyMs : null,
      reason: last && !last.ok ? last.reason : null,
      jitterMs: this.calculateJitter(samples),
      spreadMs: standardDeviation(samples),
      avgMs: samples.length ? round1(samples.reduce((sum, value) => sum + value, 0) / samples.length) : null,
      minMs: samples.length ? Math.min(...samples) : null,
      maxMs: samples.length ? Math.max(...samples) : null,
      lossPercent: this.history.length ? Math.round((lost / this.history.length) * 100) : 0,
      checks: this.history.length
    };
    stats.status = this.classify(stats);
    stats.advice = this.adviceFor(stats);
    return stats;
  }

  classify(stats) {
    if (!this.isBrowserOnline()) return 'offline';
    if (!this.lastResult) return 'checking';
    if (!stats.ok) return 'offline';
    const shaky = stats.latencyMs > this.slowLatencyMs || stats.jitterMs > this.slowJitterMs || stats.lossPercent >= this.slowLossPercent;
    return shaky ? 'slow' : 'online';
  }

  adviceFor(stats) {
    if (stats.status === 'offline') return 'offline';
    if (stats.status === 'checking') return 'checking';
    if (stats.status === 'online') return stats.latencyMs <= 150 ? 'good' : 'fair';
    return stats.latencyMs > 600 || stats.lossPercent >= 40 ? 'poor' : 'fair';
  }

  // Draws the gauge for one reading. null or a failed check parks the needle at zero.
  renderGauge(latencyMs) {
    const geometry = gaugeGeometry(latencyMs, this.gaugeMaxMs);
    const ctx = this.ui.canvas?.getContext?.('2d');
    if (ctx) drawGauge(ctx, this.ui.canvas, geometry, this.gaugeMaxMs);
    if (this.ui.latencyValue) this.ui.latencyValue.textContent = Number.isFinite(latencyMs) ? String(Math.round(latencyMs)) : '--';
    return geometry;
  }

  describe(stats) {
    if (!this.isBrowserOnline()) return 'The browser says it has no network. Checks start again when it reconnects.';
    if (stats.reason === 'timeout') return `The last check got no answer within ${this.timeoutMs / 1000} s.`;
    if (stats.reason === 'network') return 'The last check failed before the server answered.';
    if (stats.reason === 'unsupported') return 'This browser cannot send fetch requests.';
    if (stats.status === 'slow') return `Latency over ${this.slowLatencyMs} ms, jitter over ${this.slowJitterMs} ms or ${this.slowLossPercent}% of checks lost.`;
    if (stats.status === 'online') return 'Round trips look steady.';
    return 'Waiting for the first check.';
  }

  render(stats = this.getStats()) {
    const ui = this.ui;
    this.renderGauge(stats.status === 'offline' ? null : stats.latencyMs);
    if (ui.root) ui.root.dataset.status = stats.status;
    // Only touch the live region when the status changes, so screen readers are not spammed.
    if (ui.statusText && this.announcedStatus !== stats.status) {
      this.announcedStatus = stats.status;
      ui.statusText.textContent = STATUS_LABELS[stats.status];
    }
    if (ui.statusDetail) ui.statusDetail.textContent = this.describe(stats);
    if (ui.advice) {
      ui.advice.textContent = SYNC_ADVICE[stats.advice];
      ui.advice.dataset.level = stats.advice;
    }
    if (ui.jitterBadge) ui.jitterBadge.textContent = stats.checks > 1 ? `Jitter ${stats.jitterMs} ms` : 'Jitter -- ms';
    const ms = (value) => (value === null ? '--' : `${value} ms`);
    if (ui.avgValue) ui.avgValue.textContent = ms(stats.avgMs);
    if (ui.minValue) ui.minValue.textContent = ms(stats.minMs);
    if (ui.maxValue) ui.maxValue.textContent = ms(stats.maxMs);
    if (ui.spreadValue) ui.spreadValue.textContent = stats.checks > 1 ? `${stats.spreadMs} ms` : '--';
    if (ui.lossValue) ui.lossValue.textContent = stats.checks ? `${stats.lossPercent}%` : '--';
    if (ui.checksValue) ui.checksValue.textContent = String(stats.checks);
    if (ui.historyList) this.renderHistory(ui.historyList);
    this.renderConnectionInfo();
  }

  renderHistory(list) {
    const doc = list.ownerDocument;
    const recent = this.history.slice(-8).reverse();
    list.replaceChildren(...recent.map((entry) => {
      const item = doc.createElement('li');
      const time = doc.createElement('time');
      time.dateTime = new Date(entry.at).toISOString();
      time.textContent = new Date(entry.at).toLocaleTimeString();
      const value = doc.createElement('span');
      const slow = entry.ok && entry.latencyMs > this.slowLatencyMs;
      item.className = !entry.ok ? 'is-failed' : slow ? 'is-slow' : 'is-ok';
      value.textContent = entry.ok ? `${Math.round(entry.latencyMs)} ms${slow ? ', slow' : ''}` : `failed (${entry.reason})`;
      item.append(time, value);
      return item;
    }));
  }

  // The Network Information API only exists in Chromium browsers, so this line is optional.
  renderConnectionInfo() {
    const target = this.ui.connectionInfo;
    if (!target) return;
    const info = this.navigatorRef?.connection;
    if (!info?.effectiveType) {
      target.textContent = 'This browser does not share its own connection estimate.';
      return;
    }
    const parts = [`${info.effectiveType}`];
    if (info.rtt > 0) parts.push(`about ${info.rtt} ms round trip`);
    if (info.downlink > 0) parts.push(`${info.downlink} Mb/s down`);
    if (info.saveData) parts.push('data saver on');
    target.textContent = `Browser estimate: ${parts.join(', ')}.`;
  }

  startAuto() {
    this.autoEnabled = true;
    this.reschedule();
  }

  stopAuto() {
    this.autoEnabled = false;
    this.reschedule();
  }

  // Polls only while auto refresh is on, the tab is visible and the browser is online.
  reschedule() {
    if (this.intervalId !== null) {
      this.timers.clearInterval(this.intervalId);
      this.intervalId = null;
    }
    if (this.autoEnabled && !this.pageHidden && this.isBrowserOnline()) {
      this.intervalId = this.timers.setInterval(() => this.measurePing(), this.intervalMs);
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
      const wasHidden = this.pageHidden;
      this.pageHidden = doc.visibilityState === 'hidden';
      this.reschedule();
      if (wasHidden && !this.pageHidden && this.autoEnabled) this.measurePing();
    };
    const handleConnection = () => this.renderConnectionInfo();
    const connection = this.navigatorRef?.connection;

    win?.addEventListener('online', handleOnline);
    win?.addEventListener('offline', handleOffline);
    doc?.addEventListener('visibilitychange', handleVisibility);
    connection?.addEventListener?.('change', handleConnection);
    if (doc) this.pageHidden = doc.visibilityState === 'hidden';

    return () => {
      win?.removeEventListener('online', handleOnline);
      win?.removeEventListener('offline', handleOffline);
      doc?.removeEventListener('visibilitychange', handleVisibility);
      connection?.removeEventListener?.('change', handleConnection);
    };
  }
}

const toRadians = (degrees) => (degrees * Math.PI) / 180;

// Plain canvas drawing in CSS pixels; the canvas is scaled for the screen's pixel ratio.
function drawGauge(ctx, canvas, geometry, maxMs) {
  const scale = canvas.dataset?.scale ? Number(canvas.dataset.scale) : 1;
  const width = canvas.width / scale;
  const height = canvas.height / scale;
  const cx = width / 2;
  const cy = height * 0.56;
  const radius = Math.min(width, height) * 0.4;
  const css = canvas.ownerDocument?.defaultView?.getComputedStyle?.(canvas);
  const ink = css?.getPropertyValue('--gauge-ink').trim() || '#a7c9b2';
  const track = css?.getPropertyValue('--gauge-track').trim() || 'rgba(255, 255, 255, 0.08)';
  const needle = css?.getPropertyValue('--gauge-needle').trim() || '#f0fdf4';

  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.lineCap = 'round';

  ctx.lineWidth = 16;
  ctx.strokeStyle = track;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, toRadians(SWEEP_START), toRadians(SWEEP_START + SWEEP_DEGREES));
  ctx.stroke();

  // Faint coloured bands show where green, amber and rose start.
  let from = 0;
  ctx.lineWidth = 4;
  ctx.lineCap = 'butt';
  for (const zone of GAUGE_ZONES) {
    const to = latencyToRatio(zone.upTo, maxMs);
    ctx.strokeStyle = zone.color;
    ctx.globalAlpha = 0.45;
    ctx.beginPath();
    ctx.arc(cx, cy, radius + 14, toRadians(SWEEP_START + from * SWEEP_DEGREES), toRadians(SWEEP_START + to * SWEEP_DEGREES));
    ctx.stroke();
    from = to;
  }
  ctx.globalAlpha = 1;

  if (geometry.ratio > 0) {
    const zone = GAUGE_ZONES.find((item) => geometry.ratio <= latencyToRatio(item.upTo, maxMs)) ?? GAUGE_ZONES.at(-1);
    ctx.lineWidth = 16;
    ctx.lineCap = 'round';
    ctx.strokeStyle = zone.color;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, toRadians(SWEEP_START), toRadians(geometry.angle));
    ctx.stroke();
  }

  ctx.fillStyle = ink;
  ctx.font = '600 11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const tick of GAUGE_TICKS) {
    const angle = toRadians(SWEEP_START + latencyToRatio(tick, maxMs) * SWEEP_DEGREES);
    ctx.fillText(String(tick), cx + Math.cos(angle) * (radius - 26), cy + Math.sin(angle) * (radius - 26));
  }

  const tip = toRadians(geometry.angle);
  ctx.strokeStyle = needle;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(tip) * (radius - 38), cy + Math.sin(tip) * (radius - 38));
  ctx.stroke();
  ctx.fillStyle = needle;
  ctx.beginPath();
  ctx.arc(cx, cy, 6, 0, Math.PI * 2);
  ctx.fill();
}

function initRadarPage() {
  const root = document.getElementById('radarRoot');
  if (!root) return;
  const byId = (id) => document.getElementById(id);
  const canvas = byId('gaugeCanvas');

  const radar = new NonprofitImpactNetworkRadar({
    target: window.location.pathname,
    ui: {
      root,
      canvas,
      latencyValue: byId('latencyValue'),
      statusText: byId('statusText'),
      statusDetail: byId('statusDetail'),
      advice: byId('syncAdvice'),
      jitterBadge: byId('jitterBadge'),
      avgValue: byId('avgValue'),
      minValue: byId('minValue'),
      maxValue: byId('maxValue'),
      spreadValue: byId('spreadValue'),
      lossValue: byId('lossValue'),
      checksValue: byId('checksValue'),
      historyList: byId('historyList'),
      connectionInfo: byId('connectionInfo')
    }
  });

  // Keeps the canvas sharp on high density screens and redraws when the card resizes.
  const fitCanvas = () => {
    const scale = Math.min(window.devicePixelRatio || 1, 3);
    const width = Math.max(200, Math.round(canvas.clientWidth));
    const height = Math.round(width * 0.72);
    if (canvas.width === Math.round(width * scale) && canvas.dataset.scale === String(scale)) return;
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    canvas.dataset.scale = String(scale);
    radar.render();
  };
  if (typeof ResizeObserver === 'function') new ResizeObserver(fitCanvas).observe(canvas);
  else window.addEventListener('resize', fitCanvas);

  const pingBtn = byId('pingBtn');
  const autoToggle = byId('autoToggle');

  // The button stays enabled so focus is never lost; extra clicks join the running check.
  async function checkNow() {
    pingBtn.setAttribute('aria-busy', 'true');
    try {
      await radar.measurePing();
    } finally {
      pingBtn.removeAttribute('aria-busy');
    }
  }

  pingBtn.addEventListener('click', checkNow);
  autoToggle.addEventListener('change', () => (autoToggle.checked ? radar.startAuto() : radar.stopAuto()));
  radar.bindNetworkListeners(window, document);
  fitCanvas();
  if (autoToggle.checked) radar.startAuto();
  checkNow();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initRadarPage);
  else initRadarPage();
}

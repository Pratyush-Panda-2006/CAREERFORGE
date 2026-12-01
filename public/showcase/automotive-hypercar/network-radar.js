// Apex Dynamics telemetry link monitor. Times small HEAD requests to this page's own URL (same
// origin only, nothing else is contacted), keeps the last few results, and shows latency on a
// tach-style canvas gauge with jitter, loss and an Online / Slow / Offline status pill.

export const GAUGE_MAX_MS = 1000;
export const GAUGE_TICKS = [0, 50, 200, 500, 1000];
// The gauge sweeps 270 degrees like a tachometer: from bottom left, over the top, to bottom right.
export const SWEEP_START_DEG = 135;
export const SWEEP_DEG = 270;

const LABELS = { checking: 'Checking', online: 'Online', slow: 'Slow', offline: 'Offline' };
const COLORS = { track: '#1e293b', ok: '#22c55e', slow: '#fbbf24', redline: '#ef4444', needle: '#f8fafc', text: '#94a3b8' };
const round1 = (value) => Math.round(value * 10) / 10;
const toRadians = (deg) => (deg * Math.PI) / 180;

// Square root scale, so the 5 to 200 ms most connections sit in still moves the needle a lot.
export function latencyToRatio(latencyMs, maxMs = GAUGE_MAX_MS) {
  if (!Number.isFinite(latencyMs) || latencyMs <= 0) return 0;
  return Math.sqrt(Math.min(latencyMs, maxMs) / maxMs);
}

export class AutomotiveHypercarNetworkRadar {
  constructor(options = {}) {
    this.target = options.target || 'network-radar.html';
    this.fetchImpl = options.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    this.now = options.now || (() => performance.now());
    this.timers = options.timers || globalThis;
    this.navigatorRef = options.navigatorRef ?? (typeof navigator === 'undefined' ? null : navigator);
    this.timeoutMs = options.timeoutMs ?? 4000;
    this.intervalMs = options.intervalMs ?? 5000;
    this.windowSize = options.windowSize ?? 20;
    this.slowLatencyMs = options.slowLatencyMs ?? 250;
    this.slowJitterMs = options.slowJitterMs ?? 80;
    this.slowLossPercent = options.slowLossPercent ?? 20;
    this.context = options.context || null;
    this.gaugeSize = options.gaugeSize || { width: 280, height: 200 };
    this.elements = options.elements || {};
    this.history = [];
    this.last = null;
    this.inFlight = null;
    this.sequence = 0;
    this.auto = false;
    this.hidden = false;
    this.intervalId = null;
    this.announced = null;
  }

  isOnline() {
    return this.navigatorRef?.onLine !== false;
  }

  // Calls made while a check is running get that same check back instead of firing another one.
  measurePing() {
    if (!this.inFlight) this.inFlight = this.ping().finally(() => { this.inFlight = null; });
    return this.inFlight;
  }

  async ping() {
    if (!this.isOnline()) return this.record({ ok: false, reason: 'offline' });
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
    const url = `${this.target}${this.target.includes('?') ? '&' : '?'}ping=${this.sequence}`;
    const started = this.now();
    try {
      await Promise.race([this.fetchImpl(url, { method: 'HEAD', cache: 'no-store', signal: controller?.signal }), timeout]);
      return this.record({ ok: true, latencyMs: round1(Math.max(0, this.now() - started)) });
    } catch (error) {
      const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
      return this.record({ ok: false, reason: timedOut ? 'timeout' : 'network' });
    } finally {
      this.timers.clearTimeout(timer);
    }
  }

  record(result) {
    this.last = { ...result, at: new Date() };
    this.history.push(result.ok ? result.latencyMs : null);
    if (this.history.length > this.windowSize) this.history.splice(0, this.history.length - this.windowSize);
    const stats = this.getStats();
    this.render(stats);
    return stats;
  }

  // Jitter as ping tools report it: the mean change between one sample and the next.
  // Steady 40, 40, 40 ms gives 0; 20, 60, 20 ms gives 40 even though the average looks fine.
  calculateJitter(samples) {
    const values = (samples || []).filter(Number.isFinite);
    if (values.length < 2) return 0;
    let total = 0;
    for (let i = 1; i < values.length; i += 1) total += Math.abs(values[i] - values[i - 1]);
    return round1(total / (values.length - 1));
  }

  getStats() {
    const samples = this.history.filter((value) => value !== null);
    const checks = this.history.length;
    const stats = {
      latencyMs: this.last?.ok ? this.last.latencyMs : null,
      reason: this.last && !this.last.ok ? this.last.reason : null,
      jitterMs: this.calculateJitter(samples),
      avgMs: samples.length ? round1(samples.reduce((sum, value) => sum + value, 0) / samples.length) : null,
      bestMs: samples.length ? Math.min(...samples) : null,
      worstMs: samples.length ? Math.max(...samples) : null,
      lossPercent: checks ? Math.round(((checks - samples.length) / checks) * 100) : 0,
      checks,
    };
    stats.status = this.classify(stats);
    return stats;
  }

  classify(stats) {
    if (!this.isOnline()) return 'offline';
    if (!this.last) return 'checking';
    if (!this.last.ok) return 'offline';
    const slow = stats.latencyMs > this.slowLatencyMs || stats.jitterMs > this.slowJitterMs || stats.lossPercent >= this.slowLossPercent;
    return slow ? 'slow' : 'online';
  }

  // Works out where the needle goes and, when a canvas context is set, draws the gauge.
  renderGauge(latencyMs) {
    const ratio = latencyToRatio(latencyMs);
    const angleDeg = round1(SWEEP_START_DEG + ratio * SWEEP_DEG);
    const zone = !Number.isFinite(latencyMs) ? 'idle' : latencyMs > this.slowLatencyMs ? 'slow' : 'ok';
    if (this.context) this.drawGauge(ratio, angleDeg, zone);
    if (this.elements.latency) this.elements.latency.textContent = Number.isFinite(latencyMs) ? String(Math.round(latencyMs)) : '--';
    return { ratio, angleDeg, zone };
  }

  drawGauge(ratio, angleDeg, zone) {
    const ctx = this.context;
    const { width, height } = this.gaugeSize;
    const cx = width / 2;
    const cy = 112;
    const radius = 88;
    const start = toRadians(SWEEP_START_DEG);
    const end = toRadians(SWEEP_START_DEG + SWEEP_DEG);
    const at = (value) => toRadians(SWEEP_START_DEG + latencyToRatio(value) * SWEEP_DEG);
    const arc = (from, to, color, lineWidth) => {
      ctx.beginPath();
      ctx.strokeStyle = color;
      ctx.lineWidth = lineWidth;
      ctx.arc(cx, cy, radius, from, to);
      ctx.stroke();
    };

    ctx.clearRect(0, 0, width, height);
    ctx.lineCap = 'round';
    arc(start, end, COLORS.track, 14);
    if (ratio > 0) arc(start, toRadians(angleDeg), zone === 'slow' ? COLORS.slow : COLORS.ok, 14);
    // Thin redline band from the slow threshold to the end of the scale.
    ctx.lineCap = 'butt';
    ctx.beginPath();
    ctx.strokeStyle = COLORS.redline;
    ctx.lineWidth = 4;
    ctx.arc(cx, cy, radius + 13, at(this.slowLatencyMs), end);
    ctx.stroke();

    ctx.fillStyle = COLORS.text;
    ctx.font = '11px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const tick of GAUGE_TICKS) {
      const angle = at(tick);
      ctx.fillText(String(tick), cx + Math.cos(angle) * (radius - 26), cy + Math.sin(angle) * (radius - 26));
    }

    const needle = toRadians(angleDeg);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.strokeStyle = COLORS.needle;
    ctx.lineWidth = 3;
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(needle) * (radius - 4), cy + Math.sin(needle) * (radius - 4));
    ctx.stroke();
    ctx.beginPath();
    ctx.fillStyle = COLORS.needle;
    ctx.arc(cx, cy, 6, 0, Math.PI * 2);
    ctx.fill();
  }

  describe(stats) {
    if (!this.isOnline()) return 'The browser says it has no connection. Checks start again when it comes back.';
    if (stats.reason === 'timeout') return `The last check got no answer within ${this.timeoutMs / 1000} s.`;
    if (stats.reason === 'network') return 'The last check failed before the server answered.';
    if (stats.reason === 'unsupported') return 'This browser cannot send fetch requests.';
    if (stats.status === 'slow') {
      return `Slow link: over ${this.slowLatencyMs} ms latency, over ${this.slowJitterMs} ms jitter or ${this.slowLossPercent}% loss.`;
    }
    if (stats.status === 'online') return 'Round trips look healthy.';
    return 'Waiting for the first check.';
  }

  render(stats = this.getStats()) {
    const el = this.elements;
    // A reading taken before the link dropped is stale, so the gauge falls back to rest.
    this.renderGauge(stats.status === 'offline' ? null : stats.latencyMs);
    if (el.root) el.root.dataset.status = stats.status;
    // The pill is a live region, so it only changes when the status itself changes.
    if (el.status && this.announced !== stats.status) {
      this.announced = stats.status;
      el.status.textContent = LABELS[stats.status];
    }
    if (el.detail) el.detail.textContent = this.describe(stats);
    if (el.jitter) el.jitter.textContent = stats.checks > 1 ? `Jitter ${stats.jitterMs} ms` : 'Jitter -- ms';
    const ms = (value) => (value === null ? '--' : `${value} ms`);
    if (el.avg) el.avg.textContent = ms(stats.avgMs);
    if (el.best) el.best.textContent = ms(stats.bestMs);
    if (el.worst) el.worst.textContent = ms(stats.worstMs);
    if (el.loss) el.loss.textContent = stats.checks ? `${stats.lossPercent}%` : '--';
    if (el.checks) el.checks.textContent = String(stats.checks);
    if (el.lastCheck && this.last) el.lastCheck.textContent = `Last check at ${this.last.at.toLocaleTimeString()}`;
    if (el.strip) this.renderStrip(el.strip);
    this.renderConnectionInfo();
  }

  renderStrip(strip) {
    strip.replaceChildren(...this.history.map((value) => {
      const bar = strip.ownerDocument.createElement('span');
      bar.className = value === null ? 'bar failed' : value > this.slowLatencyMs ? 'bar slow' : 'bar';
      bar.style.height = value === null ? '100%' : `${Math.max(8, latencyToRatio(value) * 100)}%`;
      return bar;
    }));
  }

  // The Network Information API only exists in Chromium browsers, so this line is optional.
  renderConnectionInfo() {
    const target = this.elements.connection;
    if (!target) return;
    const info = this.navigatorRef?.connection;
    if (!info?.effectiveType) {
      target.textContent = 'This browser does not share its own connection estimate.';
      return;
    }
    const parts = [`${info.effectiveType} class`];
    if (info.rtt > 0) parts.push(`about ${info.rtt} ms round trip`);
    if (Number.isFinite(info.downlink)) parts.push(`${info.downlink} Mb/s down`);
    target.textContent = `Browser estimate: ${parts.join(', ')}.`;
  }

  setAuto(enabled) {
    this.auto = Boolean(enabled);
    this.schedule();
  }

  // Polls only while auto refresh is on, the tab is visible and the browser is online.
  schedule() {
    if (this.intervalId !== null) this.timers.clearInterval(this.intervalId);
    this.intervalId = null;
    if (this.auto && !this.hidden && this.isOnline()) {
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
      if (wasHidden && !this.hidden && this.auto) this.measurePing();
    };
    const onConnection = () => this.renderConnectionInfo();
    const connection = this.navigatorRef?.connection;
    win?.addEventListener('online', onOnline);
    win?.addEventListener('offline', onOffline);
    doc?.addEventListener('visibilitychange', onVisibility);
    connection?.addEventListener?.('change', onConnection);
    if (doc) this.hidden = doc.visibilityState === 'hidden';
    return () => {
      win?.removeEventListener('online', onOnline);
      win?.removeEventListener('offline', onOffline);
      doc?.removeEventListener('visibilitychange', onVisibility);
      connection?.removeEventListener?.('change', onConnection);
    };
  }
}

function initRadar() {
  const root = document.getElementById('radar');
  if (!root) return;
  const $ = (id) => document.getElementById(id);
  const canvas = $('gauge');
  const context = canvas.getContext('2d');
  const radar = new AutomotiveHypercarNetworkRadar({
    target: window.location.pathname,
    context,
    elements: {
      root,
      latency: $('latency'),
      status: $('status'),
      detail: $('detail'),
      jitter: $('jitter'),
      avg: $('avg'),
      best: $('best'),
      worst: $('worst'),
      loss: $('loss'),
      checks: $('checks'),
      lastCheck: $('last-check'),
      strip: $('strip'),
      connection: $('connection'),
    },
  });

  // Sharp lines on high density screens: draw at device pixels, keep the 280 x 200 layout.
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round(radar.gaugeSize.width * ratio);
  canvas.height = Math.round(radar.gaugeSize.height * ratio);
  context.setTransform(ratio, 0, 0, ratio, 0, 0);

  const pingButton = $('ping');
  const autoToggle = $('auto');
  // The button stays enabled so focus is never lost; extra presses join the check already running.
  pingButton.addEventListener('click', async () => {
    pingButton.setAttribute('aria-busy', 'true');
    try {
      await radar.measurePing();
    } finally {
      pingButton.removeAttribute('aria-busy');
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

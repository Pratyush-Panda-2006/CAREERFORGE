// DevCraft network radar. Times small HEAD requests to this page's own URL to get the
// round trip between the browser and the server hosting the portfolio, keeps a rolling
// window of results for jitter and loss, and draws the latest reading on a canvas gauge.
// No other host is ever contacted.

export const GAUGE_MAX_MS = 1000;
export const GAUGE_TICKS = [0, 50, 200, 500, 1000];
export const STATUS_COLORS = { checking: '#8b949e', online: '#3fb950', slow: '#d29922', offline: '#f85149' };

const STATUS_LABELS = { checking: 'Checking', online: 'Online', slow: 'Slow', offline: 'Offline' };
const LOG_LINES = 8;
const round1 = (value) => Math.round(value * 10) / 10;

// Gauge geometry in CSS pixels. The arc is the top half of a circle.
export const GAUGE = { width: 300, height: 170, cx: 150, cy: 148, radius: 108 };

// Square root scale, so the 5 to 200 ms range most people see still moves the needle.
export function latencyToRatio(latencyMs, maxMs = GAUGE_MAX_MS) {
  if (!Number.isFinite(latencyMs) || latencyMs <= 0) return 0;
  return Math.sqrt(Math.min(latencyMs, maxMs) / maxMs);
}

export class DeveloperPortfolioNetworkRadar {
  constructor(options = {}) {
    this.target = options.target || 'network-radar.html';
    this.fetchImpl = options.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    this.now = options.now || (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()));
    this.clock = options.clock || (() => Date.now());
    this.timers = options.timers || globalThis;
    this.navigatorRef = options.navigatorRef ?? (typeof navigator !== 'undefined' ? navigator : null);
    this.context = options.context || null;
    this.elements = options.elements || {};
    this.timeoutMs = options.timeoutMs ?? 4000;
    this.intervalMs = options.intervalMs ?? 5000;
    this.windowSize = options.windowSize ?? 20;
    this.slowLatencyMs = options.slowLatencyMs ?? 300;
    this.slowJitterMs = options.slowJitterMs ?? 100;
    this.gaugeMaxMs = options.gaugeMaxMs ?? GAUGE_MAX_MS;
    this.history = [];
    this.lastResult = null;
    this.inFlight = null;
    this.seq = 0;
    this.autoEnabled = false;
    this.pageHidden = false;
    this.intervalId = null;
    this.shownStatus = null;
    this.lastStatus = 'checking';
  }

  isBrowserOnline() {
    return this.navigatorRef?.onLine !== false;
  }

  // A second call while a check is running joins it instead of firing another request.
  measurePing() {
    if (!this.inFlight) {
      this.inFlight = this.runPing().finally(() => {
        this.inFlight = null;
      });
    }
    return this.inFlight;
  }

  async runPing() {
    this.seq += 1;
    const seq = this.seq;
    if (!this.isBrowserOnline()) return this.record({ seq, ok: false, reason: 'offline' });
    if (!this.fetchImpl) return this.record({ seq, ok: false, reason: 'unsupported' });

    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    let timeoutId;
    const timeout = new Promise((resolve, reject) => {
      timeoutId = this.timers.setTimeout(() => {
        controller?.abort();
        reject(Object.assign(new Error('Ping timed out'), { name: 'TimeoutError' }));
      }, this.timeoutMs);
    });
    // The query string keeps any cache between here and the server from answering for it.
    const url = `${this.target}${this.target.includes('?') ? '&' : '?'}ping=${seq}`;
    const started = this.now();
    try {
      const response = await Promise.race([
        this.fetchImpl(url, { method: 'HEAD', cache: 'no-store', signal: controller?.signal }),
        timeout,
      ]);
      const latencyMs = round1(Math.max(0, this.now() - started));
      return this.record({ seq, ok: true, latencyMs, httpStatus: response?.status ?? 0 });
    } catch (error) {
      const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
      return this.record({ seq, ok: false, reason: timedOut ? 'timeout' : 'network' });
    } finally {
      this.timers.clearTimeout(timeoutId);
    }
  }

  record(result) {
    const entry = { ...result, latencyMs: result.ok ? result.latencyMs : null, at: this.clock() };
    this.lastResult = entry;
    this.history.push(entry);
    if (this.history.length > this.windowSize) this.history.splice(0, this.history.length - this.windowSize);
    const stats = this.getStats();
    this.render(stats);
    return stats;
  }

  // Mean absolute difference between consecutive successful samples (the RFC 3550 idea, unsmoothed).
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
      checks: this.history.length,
    };
    stats.status = this.classify(stats);
    return stats;
  }

  classify(stats) {
    if (!this.isBrowserOnline()) return 'offline';
    if (!this.lastResult) return 'checking';
    if (!stats.ok) return 'offline';
    const slow = stats.latencyMs > this.slowLatencyMs || stats.jitterMs > this.slowJitterMs || stats.lossPercent >= 25;
    return slow ? 'slow' : 'online';
  }

  // Draws the gauge for one reading. `null` parks the needle at zero.
  // Returns the needle position so it can be checked without a canvas.
  renderGauge(latencyMs, status = this.lastStatus) {
    const ratio = latencyToRatio(latencyMs, this.gaugeMaxMs);
    const angle = round1(-90 + ratio * 180);
    const color = STATUS_COLORS[status] || STATUS_COLORS.checking;
    const { latencyValue } = this.elements;
    if (latencyValue) latencyValue.textContent = Number.isFinite(latencyMs) ? String(Math.round(latencyMs)) : '--';
    this.drawGauge(ratio, color);
    return { ratio, angle, color };
  }

  drawGauge(ratio, color) {
    const ctx = this.context;
    if (!ctx) return;
    const { width, height, cx, cy, radius } = GAUGE;
    const start = Math.PI;
    ctx.clearRect(0, 0, width, height);
    ctx.lineCap = 'round';

    ctx.lineWidth = 16;
    ctx.strokeStyle = '#21262d';
    ctx.beginPath();
    ctx.arc(cx, cy, radius, start, 2 * Math.PI);
    ctx.stroke();

    if (ratio > 0) {
      ctx.strokeStyle = color;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, start, start + ratio * Math.PI);
      ctx.stroke();
    }

    ctx.fillStyle = '#8b949e';
    ctx.font = '11px ui-monospace, "Fira Code", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const tick of GAUGE_TICKS) {
      const theta = start + latencyToRatio(tick, this.gaugeMaxMs) * Math.PI;
      ctx.fillText(String(tick), cx + Math.cos(theta) * (radius + 22), cy + Math.sin(theta) * (radius + 22));
    }

    const needle = start + ratio * Math.PI;
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#c9d1d9';
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(needle) * (radius - 24), cy + Math.sin(needle) * (radius - 24));
    ctx.stroke();
    ctx.fillStyle = '#c9d1d9';
    ctx.beginPath();
    ctx.arc(cx, cy, 7, 0, 2 * Math.PI);
    ctx.fill();
  }

  describe(stats) {
    if (!this.isBrowserOnline()) return 'The browser reports no network connection. Checks start again when it comes back.';
    if (stats.reason === 'timeout') return `The last check got no answer within ${this.timeoutMs / 1000} s.`;
    if (stats.reason === 'network') return 'The last check failed before the server answered.';
    if (stats.reason === 'unsupported') return 'This browser cannot send fetch requests.';
    if (stats.status === 'slow') return `Latency over ${this.slowLatencyMs} ms, jitter over ${this.slowJitterMs} ms or a quarter of checks lost.`;
    if (stats.status === 'online') return 'Round trips look healthy.';
    return 'Waiting for the first check.';
  }

  // One line per check, newest first, in the style of the ping command.
  logLines() {
    return this.history.slice(-LOG_LINES).reverse().map((entry) => {
      if (entry.ok) return `seq=${entry.seq} HEAD ${entry.httpStatus} time=${entry.latencyMs} ms`;
      if (entry.reason === 'timeout') return `seq=${entry.seq} timed out after ${this.timeoutMs / 1000} s`;
      if (entry.reason === 'offline') return `seq=${entry.seq} skipped, browser offline`;
      return `seq=${entry.seq} request failed`;
    });
  }

  render(stats = this.getStats()) {
    const el = this.elements;
    this.lastStatus = stats.status;
    // A reading from before the connection dropped is stale, so the gauge falls back to zero.
    this.renderGauge(stats.status === 'offline' ? null : stats.latencyMs, stats.status);
    if (el.root) el.root.dataset.status = stats.status;
    // Only touch the live region when the status really changes, so screen readers are not flooded.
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
    if (el.pingLog) {
      const doc = el.pingLog.ownerDocument;
      el.pingLog.replaceChildren(...this.logLines().map((line) => {
        const item = doc.createElement('li');
        item.textContent = line;
        return item;
      }));
    }
    if (el.lastChecked && this.lastResult) {
      el.lastChecked.textContent = `Last check at ${new Date(this.lastResult.at).toLocaleTimeString()}`;
    }
    this.renderConnectionInfo();
  }

  // The Network Information API is Chromium only, so this line is a bonus.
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

  // Polls only while auto refresh is on, the tab is visible and the browser is online.
  schedule() {
    if (this.intervalId !== null) {
      this.timers.clearInterval(this.intervalId);
      this.intervalId = null;
    }
    if (this.autoEnabled && !this.pageHidden && this.isBrowserOnline()) {
      this.intervalId = this.timers.setInterval(() => this.measurePing(), this.intervalMs);
    }
  }

  // Wires online/offline, tab visibility and connection change events. Returns an unbind function.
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

function initRadarPage() {
  const root = document.getElementById('radar');
  if (!root) return;
  const $ = (id) => document.getElementById(id);
  const canvas = $('gauge');
  const context = canvas.getContext('2d');
  const ratio = globalThis.devicePixelRatio || 1;
  canvas.width = Math.round(GAUGE.width * ratio);
  canvas.height = Math.round(GAUGE.height * ratio);
  context.setTransform(ratio, 0, 0, ratio, 0, 0);

  const radar = new DeveloperPortfolioNetworkRadar({
    target: window.location.pathname,
    context,
    elements: {
      root,
      latencyValue: $('latency'),
      statusText: $('status-text'),
      statusDetail: $('status-detail'),
      jitterBadge: $('jitter'),
      avgValue: $('avg'),
      minValue: $('min'),
      maxValue: $('max'),
      lossValue: $('loss'),
      checksValue: $('checks'),
      pingLog: $('ping-log'),
      lastChecked: $('last-checked'),
      connectionInfo: $('connection'),
    },
  });

  const pingButton = $('ping');
  const autoToggle = $('auto');

  // The button never gets disabled, so keyboard focus stays put; extra presses join the running check.
  const pingNow = async () => {
    pingButton.setAttribute('aria-busy', 'true');
    try {
      await radar.measurePing();
    } finally {
      pingButton.removeAttribute('aria-busy');
    }
  };

  pingButton.addEventListener('click', pingNow);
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

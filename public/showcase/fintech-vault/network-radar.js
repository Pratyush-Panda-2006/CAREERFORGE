// Fintech Vault - Network quality monitor.
// Times HEAD requests to this page's own URL (same origin only), keeps a rolling window of
// results for jitter and loss, and draws the latest round trip on a canvas gauge.
// The class takes its fetch, clock, timers and navigator from options so it runs in Node tests.

export const GAUGE_MAX_MS = 1000;
export const GAUGE_TICKS = [0, 50, 150, 300, 600, 1000];
export const GAUGE_WIDTH = 300;
export const GAUGE_HEIGHT = 180;
const CENTER_X = 150;
const CENTER_Y = 160;
const RADIUS = 118;
const LOG_SIZE = 8;
const FAILURE_TEXT = { offline: 'skipped, offline', timeout: 'no answer, timed out', network: 'request failed', unsupported: 'not supported' };

export const STATUS = {
  checking: { label: 'Checking', color: '#94a3b8' },
  online: { label: 'Online', color: '#10b981' },
  slow: { label: 'Slow', color: '#f59e0b' },
  offline: { label: 'Offline', color: '#f43f5e' },
};

const ADVICE = {
  checking: 'Running the first check.',
  online: 'Round trips look healthy. Pages in this demo vault should respond without lag.',
  slow: 'Requests are slow or uneven. If a form looks stuck, give it time instead of pressing submit twice.',
  offline: 'The server cannot be reached right now. Anything you change in the demo stays in this browser.',
};

const round1 = (value) => Math.round(value * 10) / 10;

// Log scale: the 10 to 300 ms range most people see takes up most of the dial,
// and anything past GAUGE_MAX_MS pins the needle at the end.
export function latencyToRatio(latencyMs, maxMs = GAUGE_MAX_MS) {
  if (!Number.isFinite(latencyMs) || latencyMs <= 0) return 0;
  return Math.min(1, Math.log1p(latencyMs / 20) / Math.log1p(maxMs / 20));
}

export class FintechVaultNetworkRadar {
  constructor(options = {}) {
    this.target = options.target || 'network-radar.html';
    this.fetchImpl = options.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    this.now = options.now || (() => (globalThis.performance ? performance.now() : Date.now()));
    this.clock = options.clock || (() => new Date());
    this.timers = options.timers || globalThis;
    this.navigatorRef = options.navigatorRef !== undefined ? options.navigatorRef : globalThis.navigator ?? null;
    this.context = options.context || null;
    this.elements = options.elements || {};
    this.timeoutMs = options.timeoutMs ?? 4000;
    this.intervalMs = options.intervalMs ?? 5000;
    this.windowSize = options.windowSize ?? 20;
    this.slowLatencyMs = options.slowLatencyMs ?? 300;
    this.slowJitterMs = options.slowJitterMs ?? 80;
    this.slowLossPercent = options.slowLossPercent ?? 20;
    this.history = [];
    this.sequence = 0;
    this.pending = null;
    this.autoRefresh = false;
    this.hidden = false;
    this.intervalId = null;
    this.lastStatus = null;
  }

  isOnline() {
    return this.navigatorRef?.onLine !== false;
  }

  // One request at a time: a click while a check is running waits for that check.
  measurePing() {
    if (!this.pending) {
      this.pending = this.ping().finally(() => {
        this.pending = null;
      });
    }
    return this.pending;
  }

  async ping() {
    if (!this.isOnline()) return this.record({ ok: false, reason: 'offline' });
    if (!this.fetchImpl) return this.record({ ok: false, reason: 'unsupported' });

    this.sequence += 1;
    const url = `${this.target}${this.target.includes('?') ? '&' : '?'}rtt=${this.sequence}`;
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    let timer = null;
    const timedOut = new Promise((resolve) => {
      timer = this.timers.setTimeout(() => {
        controller?.abort();
        resolve('timeout');
      }, this.timeoutMs);
    });
    const started = this.now();
    try {
      const outcome = await Promise.race([
        this.fetchImpl(url, { method: 'HEAD', cache: 'no-store', credentials: 'same-origin', signal: controller?.signal }),
        timedOut,
      ]);
      if (outcome === 'timeout') return this.record({ ok: false, reason: 'timeout' });
      return this.record({ ok: true, latencyMs: round1(Math.max(0, this.now() - started)), httpStatus: outcome?.status ?? 0 });
    } catch (error) {
      return this.record({ ok: false, reason: error?.name === 'AbortError' ? 'timeout' : 'network' });
    } finally {
      this.timers.clearTimeout(timer);
    }
  }

  record(result) {
    this.history.push({ ...result, at: this.clock() });
    if (this.history.length > this.windowSize) this.history.splice(0, this.history.length - this.windowSize);
    const stats = this.getStats();
    this.render(stats);
    return stats;
  }

  // Population standard deviation of the round trips, rounded to 0.1 ms.
  calculateJitter(samples) {
    const values = (samples || []).filter((value) => Number.isFinite(value));
    if (values.length < 2) return 0;
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
    return round1(Math.sqrt(variance));
  }

  getStats() {
    const samples = this.history.filter((entry) => entry.ok).map((entry) => entry.latencyMs);
    const last = this.history[this.history.length - 1] || null;
    const stats = {
      latencyMs: last?.ok ? last.latencyMs : null,
      reason: last && !last.ok ? last.reason : null,
      jitterMs: this.calculateJitter(samples),
      avgMs: samples.length ? round1(samples.reduce((sum, value) => sum + value, 0) / samples.length) : null,
      minMs: samples.length ? Math.min(...samples) : null,
      maxMs: samples.length ? Math.max(...samples) : null,
      lossPercent: this.history.length ? Math.round(((this.history.length - samples.length) / this.history.length) * 100) : 0,
      checks: this.history.length,
      answered: samples.length,
    };
    stats.status = this.classify(stats, last);
    return stats;
  }

  classify(stats, last) {
    if (!this.isOnline()) return 'offline';
    if (!last) return 'checking';
    if (!last.ok) return 'offline';
    if (stats.latencyMs > this.slowLatencyMs || stats.jitterMs > this.slowJitterMs || stats.lossPercent >= this.slowLossPercent) {
      return 'slow';
    }
    return 'online';
  }

  zoneColor(latencyMs) {
    if (!Number.isFinite(latencyMs)) return STATUS.checking.color;
    return latencyMs > this.slowLatencyMs ? STATUS.slow.color : STATUS.online.color;
  }

  // Draws the half-circle dial. Angles run from PI (left, 0 ms) to 2 PI (right, max).
  // Returns the numbers it drew with so they can be checked without a canvas.
  renderGauge(latencyMs) {
    const hasValue = Number.isFinite(latencyMs);
    const ratio = hasValue ? latencyToRatio(latencyMs) : 0;
    const angle = Math.PI + ratio * Math.PI;
    const tip = { x: round1(CENTER_X + Math.cos(angle) * (RADIUS - 18)), y: round1(CENTER_Y + Math.sin(angle) * (RADIUS - 18)) };
    const color = this.zoneColor(hasValue ? latencyMs : NaN);
    const ctx = this.context;

    if (ctx) {
      const slowStart = Math.PI + latencyToRatio(this.slowLatencyMs) * Math.PI;
      ctx.clearRect(0, 0, GAUGE_WIDTH, GAUGE_HEIGHT);
      ctx.lineCap = 'round';
      ctx.lineWidth = 14;
      // Background track in two zones: normal up to the slow threshold, amber after it.
      this.strokeArc(ctx, Math.PI, slowStart, 'rgba(16, 185, 129, 0.18)');
      this.strokeArc(ctx, slowStart, Math.PI * 2, 'rgba(245, 158, 11, 0.18)');
      if (hasValue && ratio > 0) this.strokeArc(ctx, Math.PI, angle, color);

      ctx.fillStyle = '#94a3b8';
      ctx.font = '11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      for (const tick of GAUGE_TICKS) {
        const tickAngle = Math.PI + latencyToRatio(tick) * Math.PI;
        ctx.fillText(String(tick), CENTER_X + Math.cos(tickAngle) * (RADIUS + 16), CENTER_Y + Math.sin(tickAngle) * (RADIUS + 16) + 4);
      }

      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(CENTER_X, CENTER_Y);
      ctx.lineTo(tip.x, tip.y);
      ctx.stroke();
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.arc(CENTER_X, CENTER_Y, 7, 0, Math.PI * 2);
      ctx.fill();
    }

    const { gauge, latencyValue } = this.elements;
    const shown = hasValue ? String(Math.round(latencyMs)) : '--';
    if (latencyValue) latencyValue.textContent = shown;
    gauge?.setAttribute('aria-label', hasValue ? `Latency gauge, ${shown} milliseconds` : 'Latency gauge, no reading');
    return { ratio, angle, tip, color };
  }

  strokeArc(ctx, from, to, color) {
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.arc(CENTER_X, CENTER_Y, RADIUS, from, to);
    ctx.stroke();
  }

  describe(stats) {
    if (!this.isOnline()) return 'The browser reports no network connection. Checks start again when it is back.';
    if (stats.reason === 'timeout') return `The last check got no answer within ${this.timeoutMs / 1000} s.`;
    if (stats.reason === 'network') return 'The last check failed before the server answered.';
    if (stats.reason === 'unsupported') return 'This browser cannot send fetch requests.';
    return ADVICE[stats.status];
  }

  render(stats = this.getStats()) {
    const el = this.elements;
    // An old reading is misleading once the connection is gone, so the dial drops back to zero.
    this.renderGauge(stats.status === 'offline' ? null : stats.latencyMs);
    if (el.root) el.root.dataset.status = stats.status;
    // Only touch the live region when the status really changes, so screen readers are not spammed.
    if (el.statusText && this.lastStatus !== stats.status) {
      this.lastStatus = stats.status;
      el.statusText.textContent = STATUS[stats.status].label;
    }
    if (el.advice) el.advice.textContent = this.describe(stats);
    const ms = (value) => (value === null ? '--' : `${value} ms`);
    if (el.jitterBadge) el.jitterBadge.textContent = `Jitter ${stats.answered > 1 ? stats.jitterMs : '--'} ms`;
    if (el.avgValue) el.avgValue.textContent = ms(stats.avgMs);
    if (el.minValue) el.minValue.textContent = ms(stats.minMs);
    if (el.maxValue) el.maxValue.textContent = ms(stats.maxMs);
    if (el.lossValue) el.lossValue.textContent = stats.checks ? `${stats.lossPercent}% of ${stats.checks}` : '--';
    if (el.checkLog) this.renderLog(el.checkLog);
    this.renderConnectionInfo();
  }

  // Newest check first, at most LOG_SIZE rows.
  renderLog(list) {
    const doc = list.ownerDocument;
    const rows = this.history.slice(-LOG_SIZE).reverse().map((entry) => {
      const item = doc.createElement('li');
      const time = doc.createElement('time');
      time.dateTime = entry.at.toISOString();
      time.textContent = entry.at.toLocaleTimeString();
      const value = doc.createElement('span');
      const slow = entry.ok && entry.latencyMs > this.slowLatencyMs;
      value.className = `log-value ${entry.ok ? (slow ? 'is-slow' : 'is-ok') : 'is-failed'}`;
      value.textContent = entry.ok ? `${entry.latencyMs} ms${slow ? ' (slow)' : ''}` : FAILURE_TEXT[entry.reason] || 'request failed';
      item.append(time, value);
      return item;
    });
    list.replaceChildren(...rows);
  }

  // The Network Information API only exists in Chromium browsers, so this line is a bonus.
  renderConnectionInfo() {
    const target = this.elements.connectionInfo;
    if (!target) return;
    const info = this.navigatorRef?.connection;
    if (!info?.effectiveType) {
      target.textContent = 'This browser does not share its own connection estimate.';
      return;
    }
    const parts = [`${info.effectiveType} class`];
    if (info.rtt > 0) parts.push(`about ${info.rtt} ms round trip`);
    if (info.downlink > 0) parts.push(`${info.downlink} Mb/s down`);
    target.textContent = `Browser estimate: ${parts.join(', ')}.`;
  }

  setAutoRefresh(enabled) {
    this.autoRefresh = Boolean(enabled);
    this.reschedule();
  }

  // Polls only while auto refresh is on, the tab is visible and the browser says it is online.
  reschedule() {
    if (this.intervalId !== null) {
      this.timers.clearInterval(this.intervalId);
      this.intervalId = null;
    }
    if (this.autoRefresh && !this.hidden && this.isOnline()) {
      this.intervalId = this.timers.setInterval(() => this.measurePing(), this.intervalMs);
    }
  }

  bindNetworkListeners(win = globalThis.window, doc = globalThis.document) {
    const onOnline = () => {
      this.reschedule();
      this.measurePing();
    };
    const onOffline = () => {
      this.reschedule();
      this.render();
    };
    const onVisibility = () => {
      const wasHidden = this.hidden;
      this.hidden = doc.visibilityState === 'hidden';
      this.reschedule();
      if (wasHidden && !this.hidden && this.autoRefresh) this.measurePing();
    };
    const onConnection = () => this.renderConnectionInfo();
    const connection = this.navigatorRef?.connection;

    if (doc) this.hidden = doc.visibilityState === 'hidden';
    win?.addEventListener('online', onOnline);
    win?.addEventListener('offline', onOffline);
    doc?.addEventListener('visibilitychange', onVisibility);
    connection?.addEventListener?.('change', onConnection);

    return () => {
      win?.removeEventListener('online', onOnline);
      win?.removeEventListener('offline', onOffline);
      doc?.removeEventListener('visibilitychange', onVisibility);
      connection?.removeEventListener?.('change', onConnection);
    };
  }
}

function initPage() {
  const root = document.getElementById('radar');
  if (!root) return;
  const $ = (id) => document.getElementById(id);
  const canvas = $('gauge');
  const ratio = globalThis.devicePixelRatio || 1;
  canvas.width = GAUGE_WIDTH * ratio;
  canvas.height = GAUGE_HEIGHT * ratio;
  const context = canvas.getContext('2d');
  context?.setTransform(ratio, 0, 0, ratio, 0, 0);

  const radar = new FintechVaultNetworkRadar({
    target: window.location.pathname,
    context,
    elements: {
      root,
      gauge: canvas,
      latencyValue: $('latencyValue'),
      statusText: $('statusText'),
      advice: $('advice'),
      jitterBadge: $('jitterBadge'),
      avgValue: $('avgValue'),
      minValue: $('minValue'),
      maxValue: $('maxValue'),
      lossValue: $('lossValue'),
      checkLog: $('checkLog'),
      connectionInfo: $('connectionInfo'),
    },
  });

  const pingBtn = $('pingBtn');
  const autoToggle = $('autoToggle');
  // The button is never disabled so keyboard focus stays on it between checks.
  const pingNow = async () => {
    pingBtn.setAttribute('aria-busy', 'true');
    try {
      await radar.measurePing();
    } finally {
      pingBtn.removeAttribute('aria-busy');
    }
  };

  pingBtn.addEventListener('click', pingNow);
  autoToggle.addEventListener('change', () => radar.setAutoRefresh(autoToggle.checked));
  radar.bindNetworkListeners(window, document);
  radar.render();
  radar.setAutoRefresh(autoToggle.checked);
  pingNow();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initPage);
  else initPage();
}

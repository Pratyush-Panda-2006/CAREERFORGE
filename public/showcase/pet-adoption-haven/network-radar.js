/**
 * PAWS & HAVEN // Pet Adoption Haven — Client Network Quality Monitor & Ping Radar
 * Measures same-origin HTTP HEAD round-trip latency, computes jitter variance,
 * renders a real-time radial canvas gauge, and tracks browser connectivity state.
 */

export const GAUGE_MAX_MS = 1000;
export const GAUGE_TICKS = [0, 50, 150, 300, 600, 1000];
export const GAUGE_WIDTH = 320;
export const GAUGE_HEIGHT = 196;

const CENTER_X = 160;
const CENTER_Y = 168;
const RADIUS = 122;
const LOG_LIMIT = 8;

export const STATUS = {
  checking: { label: 'Checking', color: '#94a3b8' },
  online: { label: 'Online', color: '#10b981' },
  slow: { label: 'Slow', color: '#f59e0b' },
  offline: { label: 'Offline', color: '#f43f5e' },
};

const ADVICE = {
  checking: 'Running initial shelter uplink probe...',
  online: 'Shelter uplink is healthy. Foster applications and live kennel availability sync in real time.',
  slow: 'High latency or jitter detected. Pet media uploads and foster matching syncs may lag slightly.',
  offline: 'No connection detected. Foster drafts remain local until shelter connectivity returns.',
};

const FAILURE_TEXT = {
  offline: 'skipped (offline)',
  timeout: 'timed out',
  network: 'request failed',
  http: 'server error',
  unsupported: 'fetch unavailable',
};

const round1 = (value) => Math.round(value * 10) / 10;

/**
 * Maps latency in ms onto [0, 1] using a logarithmic scale so typical
 * 10–300 ms responses use most of the dial while spikes clamp cleanly.
 */
export function latencyToRatio(latencyMs, maxMs = GAUGE_MAX_MS) {
  if (!Number.isFinite(latencyMs) || latencyMs <= 0) return 0;
  return Math.min(1, Math.log1p(latencyMs / 20) / Math.log1p(maxMs / 20));
}

export class PetAdoptionHavenNetworkRadar {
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

    this.samples = [];
    this.history = [];
    this.sequence = 0;
    this.pending = null;
    this.autoRefresh = false;
    this.hidden = false;
    this.intervalId = null;
    this.lastStatus = null;
    this.listenersBound = false;
  }

  isOnline() {
    return this.navigatorRef?.onLine !== false;
  }

  /**
   * Measures a single same-origin HTTP HEAD round-trip. Concurrent calls share
   * the in-flight probe instead of flooding the server.
   */
  measurePing() {
    if (!this.pending) {
      this.pending = this.runProbe().finally(() => {
        this.pending = null;
      });
    }
    return this.pending;
  }

  async runProbe() {
    if (!this.isOnline()) return this.record({ ok: false, reason: 'offline' });
    if (!this.fetchImpl) return this.record({ ok: false, reason: 'unsupported' });

    this.sequence += 1;
    const separator = this.target.includes('?') ? '&' : '?';
    const url = `${this.target}${separator}rtt=${this.sequence}`;
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    let timeoutId = null;

    const timeoutPromise = new Promise((resolve) => {
      timeoutId = this.timers.setTimeout(() => {
        controller?.abort();
        resolve('timeout');
      }, this.timeoutMs);
    });

    const started = this.now();
    try {
      const result = await Promise.race([
        this.fetchImpl(url, {
          method: 'HEAD',
          cache: 'no-store',
          credentials: 'same-origin',
          signal: controller?.signal,
        }),
        timeoutPromise,
      ]);

      if (result === 'timeout') {
        return this.record({ ok: false, reason: 'timeout' });
      }
      if (result && typeof result.status === 'number' && result.status >= 500) {
        return this.record({ ok: false, reason: 'http', httpStatus: result.status });
      }

      const latencyMs = round1(Math.max(0, this.now() - started));
      return this.record({ ok: true, latencyMs, httpStatus: result?.status ?? 200 });
    } catch (error) {
      const reason = error?.name === 'AbortError' ? 'timeout' : 'network';
      return this.record({ ok: false, reason });
    } finally {
      this.timers.clearTimeout(timeoutId);
    }
  }

  record(entry) {
    this.history.push({ ...entry, at: this.clock() });
    if (this.history.length > this.windowSize) {
      this.history.splice(0, this.history.length - this.windowSize);
    }
    this.samples = this.history.filter((item) => item.ok).map((item) => item.latencyMs);
    const stats = this.getStats();
    this.render(stats);
    return stats;
  }

  /**
   * Computes jitter as the population standard deviation (in ms, rounded to 0.1)
   * across valid finite latency samples.
   */
  calculateJitter(samples = this.samples) {
    const values = Array.isArray(samples) ? samples.filter((v) => Number.isFinite(v) && v >= 0) : [];
    if (values.length < 2) return 0;
    const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
    const variance = values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length;
    return round1(Math.sqrt(variance));
  }

  getStats() {
    const validSamples = this.history.filter((item) => item.ok).map((item) => item.latencyMs);
    const last = this.history[this.history.length - 1] || null;
    const checks = this.history.length;
    const answered = validSamples.length;
    const stats = {
      latencyMs: last?.ok ? last.latencyMs : null,
      reason: last && !last.ok ? last.reason : null,
      jitterMs: this.calculateJitter(validSamples),
      avgMs: answered ? round1(validSamples.reduce((sum, v) => sum + v, 0) / answered) : null,
      minMs: answered ? Math.min(...validSamples) : null,
      maxMs: answered ? Math.max(...validSamples) : null,
      lossPercent: checks ? Math.round(((checks - answered) / checks) * 100) : 0,
      checks,
      answered,
    };
    stats.status = this.classify(stats, last);
    return stats;
  }

  classify(stats, last) {
    if (!this.isOnline()) return 'offline';
    if (!last) return 'checking';
    if (!last.ok) return 'offline';
    if (
      stats.latencyMs > this.slowLatencyMs ||
      stats.jitterMs > this.slowJitterMs ||
      stats.lossPercent >= this.slowLossPercent
    ) {
      return 'slow';
    }
    return 'online';
  }

  zoneColor(latencyMs) {
    if (!Number.isFinite(latencyMs) || latencyMs < 0) {
      return this.isOnline() ? STATUS.checking.color : STATUS.offline.color;
    }
    return latencyMs > this.slowLatencyMs ? STATUS.slow.color : STATUS.online.color;
  }

  /**
   * Draws the radial 180-degree ping gauge and updates DOM latency labels if bound.
   * Returns geometry/color telemetry so rendering logic is testable without a real canvas.
   */
  renderGauge(latencyMs) {
    const hasValue = Number.isFinite(latencyMs) && latencyMs >= 0;
    const ratio = hasValue ? latencyToRatio(latencyMs) : 0;
    const angle = Math.PI + ratio * Math.PI;
    const tip = {
      x: round1(CENTER_X + Math.cos(angle) * (RADIUS - 18)),
      y: round1(CENTER_Y + Math.sin(angle) * (RADIUS - 18)),
    };
    const color = this.zoneColor(hasValue ? latencyMs : NaN);
    const ctx = this.context;

    if (ctx) {
      const slowStart = Math.PI + latencyToRatio(this.slowLatencyMs) * Math.PI;
      ctx.clearRect(0, 0, GAUGE_WIDTH, GAUGE_HEIGHT);
      ctx.lineCap = 'round';
      ctx.lineWidth = 14;

      this.strokeArc(ctx, Math.PI, slowStart, 'rgba(16, 185, 129, 0.2)');
      this.strokeArc(ctx, slowStart, Math.PI * 2, 'rgba(245, 158, 11, 0.2)');

      if (hasValue && ratio > 0) {
        this.strokeArc(ctx, Math.PI, angle, color);
      }

      ctx.fillStyle = '#94a3b8';
      ctx.font = '11px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      for (const tick of GAUGE_TICKS) {
        const tickAngle = Math.PI + latencyToRatio(tick) * Math.PI;
        const tx = CENTER_X + Math.cos(tickAngle) * (RADIUS + 18);
        const ty = CENTER_Y + Math.sin(tickAngle) * (RADIUS + 18) + 4;
        ctx.fillText(String(tick), tx, ty);
      }

      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(CENTER_X, CENTER_Y);
      ctx.lineTo(tip.x, tip.y);
      ctx.stroke();

      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(CENTER_X, CENTER_Y, 7, 0, Math.PI * 2);
      ctx.fill();
    }

    const { gauge, latencyValue } = this.elements;
    const displayText = hasValue ? String(Math.round(latencyMs)) : '--';
    if (latencyValue) latencyValue.textContent = displayText;
    gauge?.setAttribute(
      'aria-label',
      hasValue ? `Radial ping latency gauge, ${displayText} milliseconds` : 'Radial ping latency gauge, no reading'
    );

    return { ratio, angle, tip, color };
  }

  strokeArc(ctx, from, to, color) {
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.arc(CENTER_X, CENTER_Y, RADIUS, from, to);
    ctx.stroke();
  }

  describe(stats) {
    if (!this.isOnline()) {
      return 'Browser reports offline. Foster drafts remain cached locally until reconnect.';
    }
    if (stats.reason === 'timeout') {
      return `Probe timed out after ${this.timeoutMs / 1000} s without a response.`;
    }
    if (stats.reason === 'network' || stats.reason === 'http') {
      return 'Could not reach the showcase server. Check your connection and retry.';
    }
    if (stats.reason === 'unsupported') {
      return 'Fetch API is unavailable in this environment.';
    }
    return ADVICE[stats.status];
  }

  render(stats = this.getStats()) {
    const el = this.elements;
    this.renderGauge(stats.status === 'offline' ? null : stats.latencyMs);

    if (el.root) el.root.dataset.status = stats.status;
    if (el.statusPill) {
      el.statusPill.className = `status-pill status-${stats.status}`;
    }
    if (el.statusText && this.lastStatus !== stats.status) {
      this.lastStatus = stats.status;
      el.statusText.textContent = STATUS[stats.status].label;
    }
    if (el.statusAdvice) el.statusAdvice.textContent = this.describe(stats);

    const fmtMs = (val) => (val === null ? '--' : `${val} ms`);
    if (el.jitterBadge) {
      el.jitterBadge.textContent = `Jitter: ${stats.answered > 1 ? stats.jitterMs : '--'} ms`;
      el.jitterBadge.dataset.tone = stats.status;
    }
    if (el.avgValue) el.avgValue.textContent = fmtMs(stats.avgMs);
    if (el.minValue) el.minValue.textContent = fmtMs(stats.minMs);
    if (el.maxValue) el.maxValue.textContent = fmtMs(stats.maxMs);
    if (el.lossValue) el.lossValue.textContent = stats.checks ? `${stats.lossPercent}%` : '--';
    if (el.sampleCount) el.sampleCount.textContent = `${stats.checks} / ${this.windowSize} samples`;

    if (el.syncReadiness) this.renderReadiness(el.syncReadiness, stats);
    if (el.checkLog) this.renderLog(el.checkLog);
    this.renderConnectionInfo();
  }

  renderReadiness(listEl, stats) {
    const item = listEl.querySelector('.readiness-item');
    if (!item) return;
    item.dataset.level = stats.status;
    const tag = item.querySelector('.readiness-tag');
    if (!tag) return;
    const labels = {
      checking: 'Checking',
      online: 'Optimal',
      slow: 'Degraded',
      offline: 'Local Only',
    };
    tag.textContent = labels[stats.status] || 'Checking';
  }

  renderLog(listEl) {
    const doc = listEl.ownerDocument;
    if (!doc) return;
    const items = this.history
      .slice(-LOG_LIMIT)
      .reverse()
      .map((entry) => {
        const li = doc.createElement('li');
        const time = doc.createElement('time');
        time.dateTime = entry.at.toISOString();
        time.textContent = entry.at.toLocaleTimeString();

        const val = doc.createElement('span');
        const isSlow = entry.ok && entry.latencyMs > this.slowLatencyMs;
        val.className = `log-value ${entry.ok ? (isSlow ? 'is-slow' : 'is-ok') : 'is-failed'}`;
        val.textContent = entry.ok
          ? `${entry.latencyMs} ms${isSlow ? ' (slow)' : ''}`
          : FAILURE_TEXT[entry.reason] || 'failed';

        li.append(time, val);
        return li;
      });
    listEl.replaceChildren(...items);
  }

  renderConnectionInfo() {
    const target = this.elements.connectionInfo;
    if (!target) return;
    const info = this.navigatorRef?.connection;
    if (!info?.effectiveType) {
      target.textContent = 'Browser Network Information estimate unavailable in this browser.';
      return;
    }
    const details = [`${info.effectiveType.toUpperCase()} link`];
    if (info.rtt > 0) details.push(`~${info.rtt} ms estimated RTT`);
    if (info.downlink > 0) details.push(`${info.downlink} Mbps downlink`);
    target.textContent = `Browser link profile: ${details.join(' · ')}.`;
  }

  setAutoRefresh(enabled) {
    this.autoRefresh = Boolean(enabled);
    this.reschedule();
  }

  reschedule() {
    if (this.intervalId !== null) {
      this.timers.clearInterval(this.intervalId);
      this.intervalId = null;
    }
    if (this.autoRefresh && !this.hidden && this.isOnline()) {
      this.intervalId = this.timers.setInterval(() => this.measurePing(), this.intervalMs);
    }
  }

  /**
   * Binds online, offline, visibilitychange, and connection change listeners,
   * returning a cleanup function that detaches all handlers.
   */
  bindNetworkListeners(win = globalThis.window, doc = globalThis.document) {
    this.listenersBound = true;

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
      this.hidden = doc?.visibilityState === 'hidden';
      this.reschedule();
      if (wasHidden && !this.hidden && this.autoRefresh && this.isOnline()) {
        this.measurePing();
      }
    };
    const onConnectionChange = () => this.renderConnectionInfo();

    const connection = this.navigatorRef?.connection;
    if (doc) this.hidden = doc.visibilityState === 'hidden';

    win?.addEventListener('online', onOnline);
    win?.addEventListener('offline', onOffline);
    doc?.addEventListener('visibilitychange', onVisibility);
    connection?.addEventListener?.('change', onConnectionChange);

    return () => {
      this.listenersBound = false;
      win?.removeEventListener('online', onOnline);
      win?.removeEventListener('offline', onOffline);
      doc?.removeEventListener('visibilitychange', onVisibility);
      connection?.removeEventListener?.('change', onConnectionChange);
    };
  }
}

function initPage() {
  const root = document.querySelector('[data-network-radar]');
  if (!root) return;

  const byId = (id) => document.getElementById(id);
  const canvas = byId('latencyGauge');
  const dpr = globalThis.devicePixelRatio || 1;
  let context = null;

  if (canvas?.getContext) {
    canvas.width = GAUGE_WIDTH * dpr;
    canvas.height = GAUGE_HEIGHT * dpr;
    context = canvas.getContext('2d');
    context?.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  const radar = new PetAdoptionHavenNetworkRadar({
    target: window.location.pathname,
    context,
    elements: {
      root,
      gauge: canvas,
      latencyValue: byId('latencyValue'),
      statusPill: byId('statusPill'),
      statusText: byId('statusText'),
      statusAdvice: byId('statusAdvice'),
      jitterBadge: byId('jitterBadge'),
      avgValue: byId('avgValue'),
      minValue: byId('minValue'),
      maxValue: byId('maxValue'),
      lossValue: byId('lossValue'),
      sampleCount: byId('sampleCount'),
      syncReadiness: byId('syncReadiness'),
      checkLog: byId('checkLog'),
      connectionInfo: byId('connectionInfo'),
    },
  });

  const pingBtn = byId('pingBtn');
  const autoToggle = byId('autoToggle');

  const triggerPing = async () => {
    pingBtn?.setAttribute('aria-busy', 'true');
    try {
      await radar.measurePing();
    } finally {
      pingBtn?.removeAttribute('aria-busy');
    }
  };

  pingBtn?.addEventListener('click', triggerPing);
  autoToggle?.addEventListener('change', () => radar.setAutoRefresh(autoToggle.checked));

  radar.bindNetworkListeners(window, document);
  radar.render();
  radar.setAutoRefresh(Boolean(autoToggle?.checked));
  triggerPing();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initPage);
  } else {
    initPage();
  }
}

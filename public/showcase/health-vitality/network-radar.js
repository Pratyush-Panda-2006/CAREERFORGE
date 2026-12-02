/**
 * VitalityAI - Connection check
 * Times small HEAD requests to this page's own URL to measure round-trip latency,
 * works out jitter and loss over the recent checks, and shows them on a ring gauge
 * with an Online / Slow / Offline pill. No other host is contacted and no health
 * data is involved; it only looks at how quickly this server answers.
 */

export const GAUGE_MAX_MS = 1000;
export const GAUGE_TICKS = [0, 25, 100, 250, 500, 1000];
// The ring covers 270 degrees, starting bottom left and ending bottom right.
export const GAUGE_SWEEP = 270;

const STATUS_TEXT = { checking: 'Checking', online: 'Online', slow: 'Slow', offline: 'Offline' };
const round1 = (value) => Math.round(value * 10) / 10;

// Log scale, so 10 ms and 80 ms look clearly different while 1 s still fits.
export function latencyToRatio(latencyMs, maxMs = GAUGE_MAX_MS) {
  if (!Number.isFinite(latencyMs) || latencyMs <= 0) return 0;
  return Math.log1p(Math.min(latencyMs, maxMs)) / Math.log1p(maxMs);
}

// Polyline segments for the history chart. A failed check breaks the line and is
// returned in `failures` so it can be drawn as a marker instead.
export function sparkline(history, { width = 300, height = 60, maxMs = GAUGE_MAX_MS, slots = 20 } = {}) {
  const step = slots > 1 ? width / (slots - 1) : 0;
  const offset = Math.max(0, slots - history.length);
  const segments = [];
  const failures = [];
  let current = [];
  history.forEach((entry, i) => {
    const x = round1((offset + i) * step);
    if (!entry.ok) {
      if (current.length) segments.push(current.join(' '));
      current = [];
      failures.push(x);
      return;
    }
    const y = round1(height - latencyToRatio(entry.latencyMs, maxMs) * height);
    current.push(`${x},${y}`);
  });
  if (current.length) segments.push(current.join(' '));
  return { segments, failures };
}

export class HealthVitalityNetworkRadar {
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
    this.slowLatencyMs = options.slowLatencyMs ?? 250;
    this.slowJitterMs = options.slowJitterMs ?? 80;
    this.slowLossPercent = options.slowLossPercent ?? 20;
    this.gaugeMaxMs = options.gaugeMaxMs ?? GAUGE_MAX_MS;
    this.elements = options.elements || {};
    this.history = [];
    this.last = null;
    this.pending = null;
    this.sequence = 0;
    this.auto = false;
    this.hidden = false;
    this.timerId = null;
    this.announced = null;
  }

  isOnline() {
    return this.navigatorRef?.onLine !== false;
  }

  // A second call while a check is running gets the same promise instead of a new request.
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

    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    let timer;
    const timeout = new Promise((resolve, reject) => {
      timer = this.timers.setTimeout(() => {
        controller?.abort();
        reject(Object.assign(new Error('Check timed out'), { name: 'TimeoutError' }));
      }, this.timeoutMs);
    });
    this.sequence += 1;
    // The query string stops any cache from answering in place of the server.
    const url = `${this.target}${this.target.includes('?') ? '&' : '?'}rtt=${this.sequence}`;
    const started = this.now();
    try {
      const response = await Promise.race([
        this.fetchImpl(url, { method: 'HEAD', cache: 'no-store', credentials: 'same-origin', signal: controller?.signal }),
        timeout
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
    this.history.push({ ok: result.ok, latencyMs: result.ok ? result.latencyMs : null });
    if (this.history.length > this.windowSize) this.history.splice(0, this.history.length - this.windowSize);
    const stats = this.getStats();
    this.render(stats);
    return stats;
  }

  // Average change between back-to-back samples, the same idea as RFC 3550 interarrival
  // jitter but without its 1/16 smoothing, so a short window still reacts.
  calculateJitter(samples) {
    const values = (samples || []).filter((value) => Number.isFinite(value));
    if (values.length < 2) return 0;
    let total = 0;
    for (let i = 1; i < values.length; i += 1) total += Math.abs(values[i] - values[i - 1]);
    return round1(total / (values.length - 1));
  }

  getStats() {
    const samples = this.history.filter((entry) => entry.ok).map((entry) => entry.latencyMs);
    const failed = this.history.length - samples.length;
    const stats = {
      ok: Boolean(this.last?.ok),
      latencyMs: this.last?.ok ? this.last.latencyMs : null,
      reason: this.last && !this.last.ok ? this.last.reason : null,
      jitterMs: this.calculateJitter(samples),
      avgMs: samples.length ? round1(samples.reduce((sum, value) => sum + value, 0) / samples.length) : null,
      bestMs: samples.length ? Math.min(...samples) : null,
      worstMs: samples.length ? Math.max(...samples) : null,
      lossPercent: this.history.length ? Math.round((failed / this.history.length) * 100) : 0,
      checks: this.history.length
    };
    stats.status = this.classify(stats);
    return stats;
  }

  classify(stats) {
    if (!this.isOnline()) return 'offline';
    if (!this.last) return 'checking';
    if (!stats.ok) return 'offline';
    const slow = stats.latencyMs > this.slowLatencyMs
      || stats.jitterMs > this.slowJitterMs
      || stats.lossPercent >= this.slowLossPercent;
    return slow ? 'slow' : 'online';
  }

  renderGauge(latencyMs) {
    const ratio = latencyToRatio(latencyMs, this.gaugeMaxMs);
    const angle = round1(-GAUGE_SWEEP / 2 + ratio * GAUGE_SWEEP);
    const filled = round1((ratio * GAUGE_SWEEP) / 360 * 100);
    const { gaugeValue, gaugeNeedle, latencyValue } = this.elements;
    gaugeValue?.setAttribute('stroke-dasharray', `${filled} 100`);
    if (gaugeNeedle) gaugeNeedle.style.transform = `rotate(${angle}deg)`;
    if (latencyValue) latencyValue.textContent = Number.isFinite(latencyMs) ? String(Math.round(latencyMs)) : '--';
    return { ratio, angle, filled };
  }

  explain(stats) {
    if (!this.isOnline()) return 'Your browser says it is offline. Checks start again when the connection is back.';
    if (stats.reason === 'timeout') return `The last check had no reply within ${this.timeoutMs / 1000} seconds.`;
    if (stats.reason === 'network') return 'The last check failed before the server replied.';
    if (stats.reason === 'unsupported') return 'This browser cannot send fetch requests.';
    if (stats.status === 'slow') {
      return `Slower than usual: over ${this.slowLatencyMs} ms, jitter over ${this.slowJitterMs} ms, or ${this.slowLossPercent}% or more of checks failing. Syncing may take a while.`;
    }
    if (stats.status === 'online') return 'Replies are coming back quickly. Syncing should be smooth.';
    return 'Running the first check.';
  }

  render(stats = this.getStats()) {
    const el = this.elements;
    // A reading from before the connection dropped is stale, so the gauge falls back to zero.
    this.renderGauge(stats.status === 'offline' ? null : stats.latencyMs);
    if (el.root) el.root.dataset.status = stats.status;
    // Only touch the live region when the status actually changes, so it is not chatty.
    if (el.statusText && this.announced !== stats.status) {
      this.announced = stats.status;
      el.statusText.textContent = STATUS_TEXT[stats.status];
    }
    if (el.statusDetail) el.statusDetail.textContent = this.explain(stats);
    if (el.jitterBadge) el.jitterBadge.textContent = stats.checks > 1 ? `Jitter ${stats.jitterMs} ms` : 'Jitter -- ms';
    const ms = (value) => (value === null ? '--' : `${value} ms`);
    if (el.lastValue) el.lastValue.textContent = ms(stats.latencyMs);
    if (el.avgValue) el.avgValue.textContent = ms(stats.avgMs);
    if (el.bestValue) el.bestValue.textContent = ms(stats.bestMs);
    if (el.worstValue) el.worstValue.textContent = ms(stats.worstMs);
    if (el.lossValue) el.lossValue.textContent = stats.checks ? `${stats.lossPercent}%` : '--';
    if (el.checksValue) el.checksValue.textContent = String(stats.checks);
    if (el.lastChecked && this.last) el.lastChecked.textContent = `Last check at ${new Date(this.last.at).toLocaleTimeString()}.`;
    if (el.historyLine) this.renderHistory();
    this.renderConnectionInfo();
  }

  renderHistory() {
    const { historyLine, historyFailures } = this.elements;
    const { segments, failures } = sparkline(this.history, { width: 300, height: 60, maxMs: this.gaugeMaxMs, slots: this.windowSize });
    const doc = historyLine.ownerDocument;
    const ns = 'http://www.w3.org/2000/svg';
    historyLine.replaceChildren(...segments.map((points) => {
      // A lone sample has no line to draw, so it gets a dot instead.
      if (!points.includes(' ')) {
        const [cx, cy] = points.split(',');
        const dot = doc.createElementNS(ns, 'circle');
        dot.setAttribute('cx', cx);
        dot.setAttribute('cy', cy);
        dot.setAttribute('r', '2.5');
        return dot;
      }
      const line = doc.createElementNS(ns, 'polyline');
      line.setAttribute('points', points);
      return line;
    }));
    historyFailures?.replaceChildren(...failures.map((x) => {
      const mark = doc.createElementNS(ns, 'circle');
      mark.setAttribute('cx', String(x));
      mark.setAttribute('cy', '60');
      mark.setAttribute('r', '3.5');
      return mark;
    }));
  }

  // The Network Information API only exists in Chromium browsers, so this is a bonus line.
  renderConnectionInfo() {
    const target = this.elements.connectionInfo;
    if (!target) return;
    const info = this.navigatorRef?.connection;
    if (!info?.effectiveType) {
      target.textContent = 'This browser does not share its own connection estimate.';
      return;
    }
    const parts = [`${info.effectiveType} class`];
    // Some browsers report 0 for a local or unknown link, which says nothing useful.
    if (Number.isFinite(info.rtt) && info.rtt > 0) parts.push(`around ${info.rtt} ms round trip`);
    if (Number.isFinite(info.downlink)) parts.push(`${info.downlink} Mb/s down`);
    target.textContent = `Browser's own estimate: ${parts.join(', ')}.`;
  }

  startAuto() {
    this.auto = true;
    this.reschedule();
  }

  stopAuto() {
    this.auto = false;
    this.reschedule();
  }

  // Polls only while auto refresh is on, the tab is visible and the browser is online.
  reschedule() {
    if (this.timerId !== null) {
      this.timers.clearInterval(this.timerId);
      this.timerId = null;
    }
    if (this.auto && !this.hidden && this.isOnline()) {
      this.timerId = this.timers.setInterval(() => this.measurePing(), this.intervalMs);
    }
  }

  bindNetworkListeners(win = globalThis.window, doc = globalThis.document) {
    const connection = this.navigatorRef?.connection;
    const handlers = {
      online: () => {
        this.reschedule();
        this.measurePing();
      },
      offline: () => {
        this.reschedule();
        this.render();
      },
      visibility: () => {
        const wasHidden = this.hidden;
        this.hidden = doc.visibilityState === 'hidden';
        this.reschedule();
        if (wasHidden && !this.hidden && this.auto) this.measurePing();
      },
      connection: () => this.renderConnectionInfo()
    };

    win?.addEventListener('online', handlers.online);
    win?.addEventListener('offline', handlers.offline);
    doc?.addEventListener('visibilitychange', handlers.visibility);
    connection?.addEventListener?.('change', handlers.connection);
    if (doc) this.hidden = doc.visibilityState === 'hidden';

    return () => {
      win?.removeEventListener('online', handlers.online);
      win?.removeEventListener('offline', handlers.offline);
      doc?.removeEventListener('visibilitychange', handlers.visibility);
      connection?.removeEventListener?.('change', handlers.connection);
    };
  }
}

function drawTicks(group) {
  const ns = 'http://www.w3.org/2000/svg';
  for (const tick of GAUGE_TICKS) {
    const theta = ((-GAUGE_SWEEP / 2 + latencyToRatio(tick) * GAUGE_SWEEP) * Math.PI) / 180;
    const label = document.createElementNS(ns, 'text');
    label.setAttribute('x', (110 + 101 * Math.sin(theta)).toFixed(1));
    label.setAttribute('y', (114 - 101 * Math.cos(theta)).toFixed(1));
    label.setAttribute('text-anchor', 'middle');
    label.textContent = tick >= 1000 ? '1 s' : String(tick);
    group.append(label);
  }
}

function initRadarPage() {
  const root = document.getElementById('radarRoot');
  if (!root) return;
  const $ = (id) => document.getElementById(id);
  const radar = new HealthVitalityNetworkRadar({
    target: window.location.pathname,
    elements: {
      root,
      gaugeValue: $('gaugeValue'),
      gaugeNeedle: $('gaugeNeedle'),
      latencyValue: $('latencyValue'),
      statusText: $('statusText'),
      statusDetail: $('statusDetail'),
      jitterBadge: $('jitterBadge'),
      lastValue: $('lastValue'),
      avgValue: $('avgValue'),
      bestValue: $('bestValue'),
      worstValue: $('worstValue'),
      lossValue: $('lossValue'),
      checksValue: $('checksValue'),
      lastChecked: $('lastChecked'),
      historyLine: $('historyLine'),
      historyFailures: $('historyFailures'),
      connectionInfo: $('connectionInfo')
    }
  });

  drawTicks($('gaugeTicks'));
  const pingButton = $('pingButton');
  const autoToggle = $('autoToggle');

  // The button stays enabled so focus is never lost; extra clicks join the running check.
  async function checkNow() {
    pingButton.setAttribute('aria-busy', 'true');
    try {
      await radar.measurePing();
    } finally {
      pingButton.removeAttribute('aria-busy');
    }
  }

  pingButton.addEventListener('click', checkNow);
  autoToggle.addEventListener('change', () => (autoToggle.checked ? radar.startAuto() : radar.stopAuto()));
  radar.bindNetworkListeners(window, document);
  radar.render();
  if (autoToggle.checked) radar.startAuto();
  checkNow();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initRadarPage);
  else initRadarPage();
}

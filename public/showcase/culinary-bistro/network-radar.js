/**
 * Lumière Bistro - Connection check for the order screen
 * Times small HEAD requests to this page's own URL (same origin only) to get the
 * round trip, works out jitter, spread and loss over the last checks, and shows
 * them on a radial gauge with an Online / Slow / Offline status pill.
 */

export const GAUGE_MAX_MS = 1500;
export const GAUGE_SWEEP_DEG = 240;
export const GAUGE_TICKS = [0, 10, 50, 250, 800, 1500];
export const GAUGE_CENTER = { x: 120, y: 120, r: 92 };

const STATUS_TEXT = { checking: 'Checking', online: 'Online', slow: 'Slow', offline: 'Offline' };
const round1 = (value) => Math.round(value * 10) / 10;

// Log scale: a 5 ms local round trip and a 900 ms one both get a readable spot on the dial.
export function latencyToRatio(latencyMs, maxMs = GAUGE_MAX_MS) {
  if (!Number.isFinite(latencyMs) || latencyMs <= 0) return 0;
  return Math.min(1, Math.log1p(latencyMs) / Math.log1p(maxMs));
}

// Angle in degrees from straight up, -120 at the left end of the dial and +120 at the right.
export function ratioToAngle(ratio) {
  const clamped = Math.min(1, Math.max(0, Number(ratio) || 0));
  return round1(-GAUGE_SWEEP_DEG / 2 + clamped * GAUGE_SWEEP_DEG);
}

export function polarPoint(angleDeg, { x, y, r } = GAUGE_CENTER) {
  const rad = (angleDeg * Math.PI) / 180;
  return { x: round1(x + r * Math.sin(rad)), y: round1(y - r * Math.cos(rad)) };
}

// SVG arc between two dial angles, drawn clockwise.
export function arcPath(startDeg, endDeg, center = GAUGE_CENTER) {
  const start = polarPoint(startDeg, center);
  const end = polarPoint(endDeg, center);
  const largeArc = endDeg - startDeg > 180 ? 1 : 0;
  return `M ${start.x} ${start.y} A ${center.r} ${center.r} 0 ${largeArc} 1 ${end.x} ${end.y}`;
}

export function standardDeviation(samples) {
  const values = (samples || []).filter((value) => Number.isFinite(value));
  if (values.length < 2) return 0;
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
  return round1(Math.sqrt(variance));
}

// Points for the history sparkline. Failed checks sit on the top edge so they stand out.
export function sparklinePoints(history, width = 280, height = 60, maxMs = GAUGE_MAX_MS) {
  if (!history.length) return [];
  const gap = history.length > 1 ? width / (history.length - 1) : 0;
  return history.map((entry, i) => ({
    x: round1(history.length > 1 ? i * gap : width / 2),
    y: entry.ok ? round1(height - latencyToRatio(entry.latencyMs, maxMs) * (height - 4) - 2) : 2,
    ok: entry.ok
  }));
}

export class CulinaryBistroNetworkRadar {
  constructor(options = {}) {
    this.target = options.target || 'network-radar.html';
    this.fetchImpl = options.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    this.now = options.now || (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()));
    this.timers = options.timers || globalThis;
    this.nav = options.navigatorRef ?? (typeof navigator !== 'undefined' ? navigator : null);
    this.timeoutMs = options.timeoutMs ?? 5000;
    this.intervalMs = options.intervalMs ?? 6000;
    this.windowSize = options.windowSize ?? 24;
    this.slowLatencyMs = options.slowLatencyMs ?? 250;
    this.slowJitterMs = options.slowJitterMs ?? 100;
    this.slowLossPercent = options.slowLossPercent ?? 20;
    this.gaugeMaxMs = options.gaugeMaxMs ?? GAUGE_MAX_MS;
    this.el = options.elements || {};
    this.history = [];
    this.last = null;
    this.pending = null;
    this.sequence = 0;
    this.autoRefresh = false;
    this.tabHidden = false;
    this.timerId = null;
    this.announced = null;
  }

  get browserOnline() {
    return this.nav?.onLine !== false;
  }

  // A second call while a ping is running gets the same promise instead of a new request.
  measurePing() {
    if (!this.pending) this.pending = this.ping().finally(() => { this.pending = null; });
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
        const error = new Error('Ping timed out');
        error.name = 'TimeoutError';
        reject(error);
      }, this.timeoutMs);
    });
    this.sequence += 1;
    const url = `${this.target}${this.target.includes('?') ? '&' : '?'}radar=${this.sequence}`;
    const started = this.now();
    try {
      const response = await Promise.race([
        this.fetchImpl(url, { method: 'HEAD', cache: 'no-store', credentials: 'same-origin', signal: controller?.signal }),
        timeout
      ]);
      // Any HTTP answer means the server was reached, so it counts as a round trip.
      return this.record({ ok: true, latencyMs: round1(Math.max(0, this.now() - started)), httpStatus: response?.status ?? 0 });
    } catch (error) {
      const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
      return this.record({ ok: false, reason: timedOut ? 'timeout' : 'network' });
    } finally {
      this.timers.clearTimeout(timer);
    }
  }

  record(result) {
    this.last = { ...result, at: Date.now() };
    this.history.push({ ok: result.ok, latencyMs: result.ok ? result.latencyMs : null });
    if (this.history.length > this.windowSize) this.history.splice(0, this.history.length - this.windowSize);
    const stats = this.getStats();
    this.render(stats);
    return stats;
  }

  // Jitter as the mean absolute change between back-to-back samples (RFC 3550 idea, no smoothing).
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
      spreadMs: standardDeviation(samples),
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
    if (!this.browserOnline) return 'offline';
    if (!this.last) return 'checking';
    if (!stats.ok) return 'offline';
    if (stats.latencyMs > this.slowLatencyMs || stats.jitterMs > this.slowJitterMs || stats.lossPercent >= this.slowLossPercent) return 'slow';
    return 'online';
  }

  renderGauge(latencyMs) {
    const ratio = latencyToRatio(latencyMs, this.gaugeMaxMs);
    const angle = ratioToAngle(ratio);
    const dashOffset = round1(100 - ratio * 100);
    const { gaugeArc, gaugeNeedle, latencyValue, gaugeMeter } = this.el;
    const shown = Number.isFinite(latencyMs) ? String(Math.round(latencyMs)) : '--';
    gaugeArc?.setAttribute('stroke-dashoffset', String(dashOffset));
    if (gaugeNeedle) gaugeNeedle.style.transform = `rotate(${angle}deg)`;
    if (latencyValue) latencyValue.textContent = shown;
    if (gaugeMeter) {
      gaugeMeter.setAttribute('aria-valuenow', String(Number.isFinite(latencyMs) ? Math.min(Math.round(latencyMs), this.gaugeMaxMs) : 0));
      gaugeMeter.setAttribute('aria-valuetext', Number.isFinite(latencyMs) ? `${shown} milliseconds` : 'No reading');
    }
    return { ratio, angle, dashOffset };
  }

  explain(stats) {
    if (!this.browserOnline) return 'This device says it has no network. Checks start again when it reconnects.';
    if (stats.reason === 'timeout') return `The last check got no answer within ${this.timeoutMs / 1000} seconds.`;
    if (stats.reason === 'network') return 'The last check failed before the server answered.';
    if (stats.reason === 'unsupported') return 'This browser cannot send fetch requests.';
    if (stats.status === 'slow') {
      return `Round trip over ${this.slowLatencyMs} ms, jitter over ${this.slowJitterMs} ms or ${this.slowLossPercent}% of checks lost.`;
    }
    if (stats.status === 'online') return 'Round trips look healthy.';
    return 'Running the first check.';
  }

  advice(status) {
    return {
      checking: 'Hold on while the first check runs.',
      online: 'Good to go. Orders and table bookings should go through straight away.',
      slow: 'Pages may take a few seconds. Wait for the order screen to answer before tapping again.',
      offline: 'No route to the bistro server right now. Reconnect before sending an order.'
    }[status];
  }

  render(stats = this.getStats()) {
    const el = this.el;
    // A reading taken before the connection dropped is stale, so the needle drops back to zero.
    this.renderGauge(stats.status === 'offline' ? null : stats.latencyMs);
    if (el.root) el.root.dataset.status = stats.status;
    if (el.statusText && this.announced !== stats.status) {
      this.announced = stats.status;
      el.statusText.textContent = STATUS_TEXT[stats.status];
    }
    if (el.statusDetail) el.statusDetail.textContent = this.explain(stats);
    if (el.advice) el.advice.textContent = this.advice(stats.status);
    if (el.jitterBadge) el.jitterBadge.textContent = stats.checks > 1 ? `Jitter ${stats.jitterMs} ms` : 'Jitter -- ms';
    const ms = (value) => (value === null ? '--' : `${value} ms`);
    if (el.avgValue) el.avgValue.textContent = ms(stats.avgMs);
    if (el.bestValue) el.bestValue.textContent = ms(stats.bestMs);
    if (el.worstValue) el.worstValue.textContent = ms(stats.worstMs);
    if (el.spreadValue) el.spreadValue.textContent = stats.checks > 1 ? `${stats.spreadMs} ms` : '--';
    if (el.lossValue) el.lossValue.textContent = stats.checks ? `${stats.lossPercent}%` : '--';
    if (el.checksValue) el.checksValue.textContent = `${stats.checks} of ${this.windowSize}`;
    if (el.lastChecked && this.last) el.lastChecked.textContent = `Last check at ${new Date(this.last.at).toLocaleTimeString()}.`;
    if (el.sparkLine) this.renderSparkline();
    this.renderConnectionHint();
  }

  renderSparkline() {
    const { sparkLine, sparkDots } = this.el;
    const width = Number(sparkLine.ownerSVGElement?.viewBox?.baseVal?.width) || 280;
    const height = Number(sparkLine.ownerSVGElement?.viewBox?.baseVal?.height) || 60;
    const points = sparklinePoints(this.history, width, height, this.gaugeMaxMs);
    sparkLine.setAttribute('points', points.filter((p) => p.ok).map((p) => `${p.x},${p.y}`).join(' '));
    if (!sparkDots) return;
    const ns = 'http://www.w3.org/2000/svg';
    sparkDots.replaceChildren(...points.map((point) => {
      const dot = sparkDots.ownerDocument.createElementNS(ns, 'circle');
      dot.setAttribute('cx', String(point.x));
      dot.setAttribute('cy', String(point.y));
      dot.setAttribute('r', point.ok ? '2.5' : '3.5');
      dot.setAttribute('class', point.ok ? 'spark-dot' : 'spark-dot is-failed');
      return dot;
    }));
  }

  // The Network Information API only exists in Chromium browsers, so this line is a bonus.
  renderConnectionHint() {
    const target = this.el.connectionInfo;
    if (!target) return;
    const info = this.nav?.connection;
    if (!info?.effectiveType) {
      target.textContent = 'This browser does not share a connection type estimate.';
      return;
    }
    const parts = [`${info.effectiveType} class`];
    // Some browsers report 0 when they have no estimate yet, so only real values are shown.
    if (info.rtt > 0) parts.push(`about ${info.rtt} ms round trip`);
    if (info.downlink > 0) parts.push(`${info.downlink} Mb/s down`);
    target.textContent = `Browser estimate: ${parts.join(', ')}.`;
  }

  startAuto() {
    this.autoRefresh = true;
    this.reschedule();
  }

  stopAuto() {
    this.autoRefresh = false;
    this.reschedule();
  }

  // Polls only while auto refresh is on, the tab is visible and the device is online.
  reschedule() {
    if (this.timerId !== null) {
      this.timers.clearInterval(this.timerId);
      this.timerId = null;
    }
    if (this.autoRefresh && !this.tabHidden && this.browserOnline) {
      this.timerId = this.timers.setInterval(() => this.measurePing(), this.intervalMs);
    }
  }

  bindNetworkListeners(win = globalThis.window, doc = globalThis.document) {
    const connection = this.nav?.connection;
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
        const wasHidden = this.tabHidden;
        this.tabHidden = doc.visibilityState === 'hidden';
        this.reschedule();
        if (wasHidden && !this.tabHidden && this.autoRefresh) this.measurePing();
      },
      connection: () => this.renderConnectionHint()
    };
    win?.addEventListener('online', handlers.online);
    win?.addEventListener('offline', handlers.offline);
    doc?.addEventListener('visibilitychange', handlers.visibility);
    connection?.addEventListener?.('change', handlers.connection);
    if (doc) this.tabHidden = doc.visibilityState === 'hidden';

    return () => {
      win?.removeEventListener('online', handlers.online);
      win?.removeEventListener('offline', handlers.offline);
      doc?.removeEventListener('visibilitychange', handlers.visibility);
      connection?.removeEventListener?.('change', handlers.connection);
    };
  }
}

function drawDial(radar, byId) {
  const ns = 'http://www.w3.org/2000/svg';
  const half = GAUGE_SWEEP_DEG / 2;
  const slowAngle = ratioToAngle(latencyToRatio(radar.slowLatencyMs, radar.gaugeMaxMs));
  const badAngle = ratioToAngle(latencyToRatio(800, radar.gaugeMaxMs));
  const full = arcPath(-half, half);
  byId('gaugeTrack').setAttribute('d', full);
  byId('gaugeArc').setAttribute('d', full);
  byId('zoneGood').setAttribute('d', arcPath(-half, slowAngle, { ...GAUGE_CENTER, r: 106 }));
  byId('zoneSlow').setAttribute('d', arcPath(slowAngle, badAngle, { ...GAUGE_CENTER, r: 106 }));
  byId('zoneBad').setAttribute('d', arcPath(badAngle, half, { ...GAUGE_CENTER, r: 106 }));
  const ticks = byId('gaugeTicks');
  for (const tick of GAUGE_TICKS) {
    const angle = ratioToAngle(latencyToRatio(tick, radar.gaugeMaxMs));
    const point = polarPoint(angle, { ...GAUGE_CENTER, r: 70 });
    const label = document.createElementNS(ns, 'text');
    label.setAttribute('x', String(point.x));
    label.setAttribute('y', String(point.y + 4));
    label.setAttribute('text-anchor', 'middle');
    label.textContent = String(tick);
    ticks.append(label);
  }
}

function initRadarPage() {
  const root = document.getElementById('radarRoot');
  if (!root) return;
  const byId = (id) => document.getElementById(id);
  const radar = new CulinaryBistroNetworkRadar({
    target: window.location.pathname,
    elements: {
      root,
      gaugeArc: byId('gaugeArc'),
      gaugeNeedle: byId('gaugeNeedle'),
      gaugeMeter: byId('gaugeMeter'),
      latencyValue: byId('latencyValue'),
      statusText: byId('statusText'),
      statusDetail: byId('statusDetail'),
      advice: byId('advice'),
      jitterBadge: byId('jitterBadge'),
      avgValue: byId('avgValue'),
      bestValue: byId('bestValue'),
      worstValue: byId('worstValue'),
      spreadValue: byId('spreadValue'),
      lossValue: byId('lossValue'),
      checksValue: byId('checksValue'),
      lastChecked: byId('lastChecked'),
      sparkLine: byId('sparkLine'),
      sparkDots: byId('sparkDots'),
      connectionInfo: byId('connectionInfo')
    }
  });

  drawDial(radar, byId);
  const pingBtn = byId('pingBtn');
  const autoToggle = byId('autoToggle');

  // The button never gets disabled, so keyboard focus stays put; extra presses join the running check.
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

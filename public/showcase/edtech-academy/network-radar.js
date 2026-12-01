/**
 * Edtech Academy - Live class network check
 * Issue #4635 - NSoC '26
 * Times small same-origin HEAD requests (to this page's own URL), works out jitter and
 * loss over the last checks, and shows the result on a radial gauge, an Online / Slow /
 * Offline pill and a "can I join a live class?" readiness list.
 * The class only touches the elements it is given, so it can be tested in Node.
 */

export const GAUGE_MAX_MS = 1000;
export const GAUGE_START = 150; // degrees clockwise from +x in SVG space, so the arc opens at the bottom
export const GAUGE_SWEEP = 240;
export const GAUGE_TICKS = [0, 25, 100, 300, 1000];
export const GAUGE_ZONES = [
  { from: 0, to: 150, tone: 'good' },
  { from: 150, to: 300, tone: 'fair' },
  { from: 300, to: GAUGE_MAX_MS, tone: 'poor' }
];

// Rough limits for what a class activity needs. Latency and jitter are in ms, loss in percent.
export const CLASS_ACTIVITIES = [
  { id: 'video', label: 'Live video lecture', ready: { latency: 150, jitter: 30, loss: 2 }, limited: { latency: 300, jitter: 100, loss: 10 } },
  { id: 'audio', label: 'Audio and slides only', ready: { latency: 300, jitter: 75, loss: 5 }, limited: { latency: 600, jitter: 150, loss: 20 } },
  { id: 'recorded', label: 'Recorded lessons and quizzes', ready: { latency: 1000, jitter: Infinity, loss: 25 }, limited: { latency: Infinity, jitter: Infinity, loss: 60 } }
];

const STATUS_TEXT = { checking: 'Checking', online: 'Online', slow: 'Slow', offline: 'Offline' };
const LEVEL_TEXT = { ready: 'Good to go', limited: 'May lag', blocked: 'Not recommended', offline: 'No connection', unknown: 'Checking' };
const round1 = (value) => Math.round(value * 10) / 10;
const round2 = (value) => Math.round(value * 100) / 100;

// Log scale, so 10 ms already moves the needle and 100 ms sits about halfway round.
export function latencyToRatio(latencyMs, maxMs = GAUGE_MAX_MS) {
  if (!Number.isFinite(latencyMs) || latencyMs <= 0) return 0;
  return Math.log10(1 + Math.min(latencyMs, maxMs) / 10) / Math.log10(1 + maxMs / 10);
}

export function ratioToAngle(ratio) {
  return round1(GAUGE_START + Math.min(1, Math.max(0, ratio)) * GAUGE_SWEEP);
}

export function polarPoint(cx, cy, radius, degrees) {
  const rad = (degrees * Math.PI) / 180;
  return [round2(cx + radius * Math.cos(rad)), round2(cy + radius * Math.sin(rad))];
}

// SVG path for a clockwise arc between two angles (in the same degree space as GAUGE_START).
export function describeArc(cx, cy, radius, fromDeg, toDeg) {
  const [x1, y1] = polarPoint(cx, cy, radius, fromDeg);
  const [x2, y2] = polarPoint(cx, cy, radius, toDeg);
  const largeArc = toDeg - fromDeg > 180 ? 1 : 0;
  return `M ${x1} ${y1} A ${radius} ${radius} 0 ${largeArc} 1 ${x2} ${y2}`;
}

// Points for the recent checks sparkline. Failed checks sit on the top edge and are flagged.
export function sparklinePoints(history, width, height, maxMs = GAUGE_MAX_MS) {
  if (!history.length) return [];
  const gap = history.length > 1 ? width / (history.length - 1) : 0;
  return history.map((entry, index) => {
    const x = round1(history.length > 1 ? index * gap : width / 2);
    if (!entry.ok) return { x, y: 0, ok: false };
    return { x, y: round1(height - latencyToRatio(entry.latencyMs, maxMs) * height), ok: true };
  });
}

const within = (stats, limit) => stats.avgMs <= limit.latency && stats.jitterMs <= limit.jitter && stats.lossPercent <= limit.loss;

// Maps the averaged stats onto each class activity: ready, limited, blocked, offline or unknown.
export function assessReadiness(stats, activities = CLASS_ACTIVITIES) {
  return activities.map(({ id, label, ready, limited }) => {
    let level = 'blocked';
    if (!stats || stats.status === 'checking') level = 'unknown';
    else if (stats.status === 'offline') level = 'offline';
    else if (stats.avgMs === null) level = 'unknown';
    else if (within(stats, ready)) level = 'ready';
    else if (within(stats, limited)) level = 'limited';
    return { id, label, level, text: LEVEL_TEXT[level] };
  });
}

export class EdtechAcademyNetworkRadar {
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
    this.slowLossPercent = options.slowLossPercent ?? 25;
    this.elements = options.elements || {};
    this.history = [];
    this.last = null;
    this.pending = null;
    this.sequence = 0;
    this.autoRefresh = false;
    this.hidden = false;
    this.timerId = null;
    this.announced = null;
  }

  isOnline() {
    return this.navigatorRef?.onLine !== false;
  }

  // One request at a time: a second call while a check is running gets the same promise.
  measurePing() {
    if (!this.pending) {
      this.pending = this.sendPing().finally(() => {
        this.pending = null;
      });
    }
    return this.pending;
  }

  async sendPing() {
    if (!this.isOnline()) return this.addResult({ ok: false, reason: 'offline' });
    if (!this.fetchImpl) return this.addResult({ ok: false, reason: 'unsupported' });

    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    let timer;
    const timedOut = new Promise((resolve, reject) => {
      timer = this.timers.setTimeout(() => {
        controller?.abort();
        const error = new Error('Ping timed out');
        error.name = 'TimeoutError';
        reject(error);
      }, this.timeoutMs);
    });

    this.sequence += 1;
    const joiner = this.target.includes('?') ? '&' : '?';
    const url = `${this.target}${joiner}ping=${this.sequence}`;
    const startedAt = this.now();
    try {
      const response = await Promise.race([
        this.fetchImpl(url, { method: 'HEAD', cache: 'no-store', credentials: 'same-origin', signal: controller?.signal }),
        timedOut
      ]);
      const latencyMs = round1(Math.max(0, this.now() - startedAt));
      return this.addResult({ ok: true, latencyMs, httpStatus: response?.status ?? 0 });
    } catch (error) {
      const reason = error?.name === 'TimeoutError' || error?.name === 'AbortError' ? 'timeout' : 'network';
      return this.addResult({ ok: false, reason });
    } finally {
      this.timers.clearTimeout(timer);
    }
  }

  addResult(result) {
    this.last = { ...result, at: Date.now() };
    this.history.push({ ok: result.ok, latencyMs: result.ok ? result.latencyMs : null });
    while (this.history.length > this.windowSize) this.history.shift();
    const stats = this.getStats();
    this.render(stats);
    return stats;
  }

  // Jitter as the mean absolute change between consecutive samples (RFC 3550 idea, no smoothing).
  calculateJitter(samples) {
    const values = (samples || []).filter((value) => Number.isFinite(value));
    if (values.length < 2) return 0;
    let sum = 0;
    for (let i = 1; i < values.length; i += 1) sum += Math.abs(values[i] - values[i - 1]);
    return round1(sum / (values.length - 1));
  }

  getStats() {
    const good = this.history.filter((entry) => entry.ok).map((entry) => entry.latencyMs);
    const failed = this.history.length - good.length;
    const stats = {
      ok: Boolean(this.last?.ok),
      latencyMs: this.last?.ok ? this.last.latencyMs : null,
      reason: this.last && !this.last.ok ? this.last.reason : null,
      jitterMs: this.calculateJitter(good),
      avgMs: good.length ? round1(good.reduce((total, value) => total + value, 0) / good.length) : null,
      minMs: good.length ? Math.min(...good) : null,
      maxMs: good.length ? Math.max(...good) : null,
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
    const slow = stats.latencyMs > this.slowLatencyMs || stats.jitterMs > this.slowJitterMs || stats.lossPercent >= this.slowLossPercent;
    return slow ? 'slow' : 'online';
  }

  // Moves the needle and fills the arc. Returns the numbers so tests can check the maths.
  renderGauge(latencyMs) {
    const ratio = round2(latencyToRatio(latencyMs));
    const angle = ratioToAngle(ratio);
    const dashOffset = round1(100 - ratio * 100);
    const { gaugeFill, gaugeNeedle, latencyValue } = this.elements;
    gaugeFill?.setAttribute('stroke-dashoffset', String(dashOffset));
    if (gaugeNeedle) gaugeNeedle.style.transform = `rotate(${angle}deg)`;
    if (latencyValue) latencyValue.textContent = Number.isFinite(latencyMs) ? String(Math.round(latencyMs)) : '--';
    return { ratio, angle, dashOffset };
  }

  explain(stats) {
    if (!this.isOnline()) return 'Your browser says it is offline. Checks start again when the connection is back.';
    if (stats.reason === 'timeout') return `The last check had no answer within ${this.timeoutMs / 1000} s.`;
    if (stats.reason === 'network') return 'The last check failed before the server answered.';
    if (stats.reason === 'unsupported') return 'This browser cannot send fetch requests.';
    if (stats.status === 'slow') return `Latency over ${this.slowLatencyMs} ms, jitter over ${this.slowJitterMs} ms or a lot of failed checks. Live video may stutter.`;
    if (stats.status === 'online') return 'Round trips look healthy for a live class.';
    return 'Waiting for the first check.';
  }

  render(stats = this.getStats()) {
    const el = this.elements;
    // An old reading is meaningless once the connection is gone, so the gauge drops to zero.
    this.renderGauge(stats.status === 'offline' ? null : stats.latencyMs);
    if (el.root) el.root.dataset.status = stats.status;
    // The pill is a live region, so it only changes when the status really changes.
    if (el.statusLabel && this.announced !== stats.status) {
      this.announced = stats.status;
      el.statusLabel.textContent = STATUS_TEXT[stats.status];
    }
    if (el.statusDetail) el.statusDetail.textContent = this.explain(stats);
    if (el.jitterBadge) el.jitterBadge.textContent = stats.checks > 1 ? `Jitter ${stats.jitterMs} ms` : 'Jitter -- ms';
    const ms = (value) => (value === null ? '--' : `${value} ms`);
    if (el.avgValue) el.avgValue.textContent = ms(stats.avgMs);
    if (el.minValue) el.minValue.textContent = ms(stats.minMs);
    if (el.maxValue) el.maxValue.textContent = ms(stats.maxMs);
    if (el.lossValue) el.lossValue.textContent = stats.checks ? `${stats.lossPercent}%` : '--';
    if (el.checksValue) el.checksValue.textContent = String(stats.checks);
    if (el.lastChecked && this.last) el.lastChecked.textContent = `Last check at ${new Date(this.last.at).toLocaleTimeString()}`;
    if (el.readinessList) this.renderReadiness(el.readinessList, stats);
    if (el.sparkline) this.renderSparkline(el.sparkline);
    this.renderConnectionInfo();
  }

  renderReadiness(list, stats) {
    const doc = list.ownerDocument;
    list.replaceChildren(...assessReadiness(stats).map((item) => {
      const row = doc.createElement('li');
      row.className = 'readiness-item';
      row.dataset.level = item.level;
      const name = doc.createElement('span');
      name.textContent = item.label;
      const badge = doc.createElement('span');
      badge.className = 'readiness-badge';
      badge.textContent = item.text;
      row.append(name, badge);
      return row;
    }));
  }

  renderSparkline(svg) {
    const ns = 'http://www.w3.org/2000/svg';
    const doc = svg.ownerDocument;
    const width = 200;
    const height = 48;
    const points = sparklinePoints(this.history, width, height);
    const line = doc.createElementNS(ns, 'polyline');
    line.setAttribute('class', 'spark-line');
    line.setAttribute('points', points.filter((p) => p.ok).map((p) => `${p.x},${p.y}`).join(' '));
    // Zero length paths with round caps draw as dots that stay round when the SVG stretches.
    const marks = points.map((p) => {
      const mark = doc.createElementNS(ns, 'path');
      mark.setAttribute('class', p.ok ? 'spark-dot' : 'spark-fail');
      mark.setAttribute('d', `M ${p.x} ${p.ok ? p.y : 2} h 0`);
      return mark;
    });
    svg.replaceChildren(line, ...marks);
  }

  // The Network Information API only exists in Chromium browsers, so this line is optional.
  renderConnectionInfo() {
    const target = this.elements.connectionInfo;
    if (!target) return;
    const info = this.navigatorRef?.connection;
    if (!info?.effectiveType) {
      target.textContent = 'This browser does not share its own connection estimate.';
      return;
    }
    const parts = [`effective type ${info.effectiveType}`];
    if (Number.isFinite(info.rtt)) parts.push(`about ${info.rtt} ms RTT`);
    if (Number.isFinite(info.downlink)) parts.push(`${info.downlink} Mb/s down`);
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

  // Polls only while auto refresh is on, the tab is visible and the browser is online.
  reschedule() {
    if (this.timerId !== null) {
      this.timers.clearInterval(this.timerId);
      this.timerId = null;
    }
    if (this.autoRefresh && !this.hidden && this.isOnline()) {
      this.timerId = this.timers.setInterval(() => this.measurePing(), this.intervalMs);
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
      const wasHidden = this.hidden;
      this.hidden = doc.visibilityState === 'hidden';
      this.reschedule();
      if (wasHidden && !this.hidden && this.autoRefresh) this.measurePing();
    };
    const handleConnection = () => this.renderConnectionInfo();
    const connection = this.navigatorRef?.connection;

    win?.addEventListener('online', handleOnline);
    win?.addEventListener('offline', handleOffline);
    doc?.addEventListener('visibilitychange', handleVisibility);
    connection?.addEventListener?.('change', handleConnection);
    if (doc) this.hidden = doc.visibilityState === 'hidden';

    return () => {
      win?.removeEventListener('online', handleOnline);
      win?.removeEventListener('offline', handleOffline);
      doc?.removeEventListener('visibilitychange', handleVisibility);
      connection?.removeEventListener?.('change', handleConnection);
    };
  }
}

const GAUGE_CX = 120;
const GAUGE_CY = 120;

function drawGaugeFace(byId) {
  const ns = 'http://www.w3.org/2000/svg';
  const end = GAUGE_START + GAUGE_SWEEP;
  const arc = describeArc(GAUGE_CX, GAUGE_CY, 88, GAUGE_START, end);
  byId('gaugeTrack').setAttribute('d', arc);
  byId('gaugeFill').setAttribute('d', arc);

  byId('gaugeZones').replaceChildren(...GAUGE_ZONES.map((zone) => {
    const path = document.createElementNS(ns, 'path');
    const from = ratioToAngle(latencyToRatio(zone.from));
    const to = ratioToAngle(latencyToRatio(zone.to));
    path.setAttribute('d', describeArc(GAUGE_CX, GAUGE_CY, 102, from, to));
    path.setAttribute('class', `gauge-zone zone-${zone.tone}`);
    return path;
  }));

  byId('gaugeTicks').replaceChildren(...GAUGE_TICKS.map((tick) => {
    const [x, y] = polarPoint(GAUGE_CX, GAUGE_CY + 4, 66, ratioToAngle(latencyToRatio(tick)));
    const label = document.createElementNS(ns, 'text');
    label.setAttribute('x', String(x));
    label.setAttribute('y', String(y));
    label.setAttribute('text-anchor', 'middle');
    label.textContent = String(tick);
    return label;
  }));
}

function initNetworkRadar() {
  const root = document.getElementById('radarRoot');
  if (!root) return;
  const byId = (id) => document.getElementById(id);
  drawGaugeFace(byId);

  const radar = new EdtechAcademyNetworkRadar({
    target: window.location.pathname,
    elements: {
      root,
      gaugeFill: byId('gaugeFill'),
      gaugeNeedle: byId('gaugeNeedle'),
      latencyValue: byId('latencyValue'),
      statusLabel: byId('statusLabel'),
      statusDetail: byId('statusDetail'),
      jitterBadge: byId('jitterBadge'),
      avgValue: byId('avgValue'),
      minValue: byId('minValue'),
      maxValue: byId('maxValue'),
      lossValue: byId('lossValue'),
      checksValue: byId('checksValue'),
      lastChecked: byId('lastChecked'),
      readinessList: byId('readinessList'),
      sparkline: byId('sparkline'),
      connectionInfo: byId('connectionInfo')
    }
  });

  const pingButton = byId('pingButton');
  const autoToggle = byId('autoToggle');

  // The button stays enabled so keyboard focus never drops; extra presses join the running check.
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
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initNetworkRadar);
  else initNetworkRadar();
}

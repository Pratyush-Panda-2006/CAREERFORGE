/**
 * CloudPulse - Dashboard link radar
 * Issue #4588 - NSoC '26
 * Times tiny same-origin HEAD requests (to this page's own URL, never another host),
 * works out jitter, spread, p95 and loss over the recent checks, and shows the result on
 * a radial gauge, an Online / Slow / Offline pill and a "what can this link handle" list.
 * Fetch, clock and timers can be swapped in, so the class runs in Node tests.
 */

export const GAUGE_MAX_MS = 800;
export const GAUGE_START = 135; // degrees clockwise from +x (SVG y points down), so the gap sits at the bottom
export const GAUGE_SWEEP = 270;
export const GAUGE_TICKS = [0, 50, 200, 400, 800];
export const GAUGE_BANDS = [
  { from: 0, to: 120, tone: 'good' },
  { from: 120, to: 300, tone: 'fair' },
  { from: 300, to: GAUGE_MAX_MS, tone: 'poor' }
];

// Rough needs of each dashboard feature. Latency and jitter in ms, loss in percent.
export const WORKLOADS = [
  { id: 'stream', label: 'Live telemetry stream', smooth: { latency: 120, jitter: 30, loss: 1 }, usable: { latency: 300, jitter: 80, loss: 5 } },
  { id: 'tokens', label: 'Streaming token output', smooth: { latency: 250, jitter: 60, loss: 3 }, usable: { latency: 600, jitter: 150, loss: 10 } },
  { id: 'reports', label: 'Reports and CSV exports', smooth: { latency: 800, jitter: Infinity, loss: 10 }, usable: { latency: Infinity, jitter: Infinity, loss: 40 } }
];

const STATUS_LABEL = { checking: 'Checking', online: 'Online', slow: 'Slow', offline: 'Offline' };
const GRADE_LABEL = { smooth: 'Smooth', usable: 'Laggy', poor: 'Too slow', offline: 'No link', pending: 'Waiting' };
const round1 = (value) => Math.round(value * 10) / 10;
const round2 = (value) => Math.round(value * 100) / 100;

// Square root scale: small numbers still move the needle, and 200 ms lands at the halfway mark.
export function latencyToRatio(latencyMs, maxMs = GAUGE_MAX_MS) {
  if (!Number.isFinite(latencyMs) || latencyMs <= 0) return 0;
  return Math.sqrt(Math.min(latencyMs, maxMs) / maxMs);
}

export function ratioToAngle(ratio) {
  return round1(GAUGE_START + Math.min(1, Math.max(0, ratio)) * GAUGE_SWEEP);
}

export function pointOnCircle(cx, cy, radius, degrees) {
  const rad = (degrees * Math.PI) / 180;
  return [round2(cx + radius * Math.cos(rad)), round2(cy + radius * Math.sin(rad))];
}

// Clockwise SVG arc path between two angles in the gauge's degree space.
export function arcPath(cx, cy, radius, fromDeg, toDeg) {
  const [x1, y1] = pointOnCircle(cx, cy, radius, fromDeg);
  const [x2, y2] = pointOnCircle(cx, cy, radius, toDeg);
  return `M ${x1} ${y1} A ${radius} ${radius} 0 ${toDeg - fromDeg > 180 ? 1 : 0} 1 ${x2} ${y2}`;
}

// Nearest-rank percentile, so the value is always one of the real samples.
export function percentile(values, p) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const rank = Math.ceil((Math.min(100, Math.max(0, p)) / 100) * sorted.length);
  return sorted[Math.max(0, rank - 1)];
}

// Population standard deviation, the square root of the latency variance.
export function standardDeviation(values) {
  const list = values.filter(Number.isFinite);
  if (list.length < 2) return 0;
  const mean = list.reduce((sum, value) => sum + value, 0) / list.length;
  return round1(Math.sqrt(list.reduce((sum, value) => sum + (value - mean) ** 2, 0) / list.length));
}

// Bars for the recent checks chart, filling `slots` columns from the left so bars keep one width.
// Failed checks get a full height bar flagged as failed.
export function historyBars(history, width, height, slots = history.length, maxMs = GAUGE_MAX_MS) {
  if (!history.length) return [];
  const slot = width / Math.max(slots, history.length);
  return history.map((entry, index) => {
    const barHeight = entry.ok ? Math.max(2, round1(latencyToRatio(entry.latencyMs, maxMs) * height)) : height;
    return { x: round1(index * slot + slot * 0.15), width: round1(slot * 0.7), height: barHeight, y: round1(height - barHeight), ok: entry.ok };
  });
}

const fits = (stats, need) => stats.avgMs <= need.latency && stats.jitterMs <= need.jitter && stats.lossPercent <= need.loss;

// Grades each dashboard feature from the averaged stats.
export function gradeWorkloads(stats, workloads = WORKLOADS) {
  return workloads.map(({ id, label, smooth, usable }) => {
    let grade;
    if (stats?.status === 'offline') grade = 'offline';
    else if (!stats || stats.status === 'checking' || stats.avgMs === null) grade = 'pending';
    else if (fits(stats, smooth)) grade = 'smooth';
    else if (fits(stats, usable)) grade = 'usable';
    else grade = 'poor';
    return { id, label, grade, text: GRADE_LABEL[grade] };
  });
}

export class SaasLaunchpadNetworkRadar {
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
    this.slowJitterMs = options.slowJitterMs ?? 80;
    this.slowLossPercent = options.slowLossPercent ?? 20;
    this.elements = options.elements || {};
    this.history = [];
    this.last = null;
    this.inFlight = null;
    this.count = 0;
    this.autoRefresh = false;
    this.pageHidden = false;
    this.intervalId = null;
    this.spokenStatus = null;
  }

  get online() {
    return this.navigatorRef?.onLine !== false;
  }

  // Only one request runs at a time. Calls made while it runs share its promise.
  measurePing() {
    if (!this.inFlight) {
      this.inFlight = this.ping().finally(() => {
        this.inFlight = null;
      });
    }
    return this.inFlight;
  }

  async ping() {
    if (!this.online) return this.record({ ok: false, reason: 'offline' });
    if (!this.fetchImpl) return this.record({ ok: false, reason: 'unsupported' });

    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    let timeoutId;
    const timeout = new Promise((_, reject) => {
      timeoutId = this.timers.setTimeout(() => {
        controller?.abort();
        reject(Object.assign(new Error('Ping timed out'), { name: 'TimeoutError' }));
      }, this.timeoutMs);
    });

    this.count += 1;
    const url = `${this.target}${this.target.includes('?') ? '&' : '?'}radar=${this.count}`;
    const started = this.now();
    try {
      const response = await Promise.race([
        this.fetchImpl(url, { method: 'HEAD', cache: 'no-store', credentials: 'same-origin', signal: controller?.signal }),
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
    this.last = { ...result, at: Date.now() };
    this.history.push({ ok: result.ok, latencyMs: result.ok ? result.latencyMs : null });
    if (this.history.length > this.windowSize) this.history.splice(0, this.history.length - this.windowSize);
    const stats = this.getStats();
    this.render(stats);
    return stats;
  }

  // Mean absolute change between back to back samples, the same idea as RFC 3550 jitter without smoothing.
  calculateJitter(samples) {
    const list = (samples || []).filter(Number.isFinite);
    if (list.length < 2) return 0;
    let total = 0;
    for (let i = 1; i < list.length; i += 1) total += Math.abs(list[i] - list[i - 1]);
    return round1(total / (list.length - 1));
  }

  getStats() {
    const samples = this.history.filter((entry) => entry.ok).map((entry) => entry.latencyMs);
    const failed = this.history.length - samples.length;
    const stats = {
      ok: Boolean(this.last?.ok),
      latencyMs: this.last?.ok ? this.last.latencyMs : null,
      reason: this.last && !this.last.ok ? this.last.reason : null,
      avgMs: samples.length ? round1(samples.reduce((sum, value) => sum + value, 0) / samples.length) : null,
      p95Ms: percentile(samples, 95),
      jitterMs: this.calculateJitter(samples),
      spreadMs: standardDeviation(samples),
      lossPercent: this.history.length ? Math.round((failed / this.history.length) * 100) : 0,
      checks: this.history.length
    };
    stats.status = this.classify(stats);
    return stats;
  }

  classify(stats) {
    if (!this.online) return 'offline';
    if (!this.last) return 'checking';
    if (!stats.ok) return 'offline';
    const slow = stats.latencyMs > this.slowLatencyMs || stats.jitterMs > this.slowJitterMs || stats.lossPercent >= this.slowLossPercent;
    return slow ? 'slow' : 'online';
  }

  // Moves the needle and the filled arc. Returns the numbers so tests can check them.
  renderGauge(latencyMs) {
    const ratio = round2(latencyToRatio(latencyMs));
    const angle = ratioToAngle(ratio);
    const dashOffset = round1(100 - ratio * 100);
    const { gaugeArc, gaugeNeedle, gaugeValue } = this.elements;
    gaugeArc?.setAttribute('stroke-dashoffset', String(dashOffset));
    // With round caps an empty arc would still show a dot at the start, so it is hidden at zero.
    gaugeArc?.setAttribute('stroke-opacity', ratio > 0 ? '1' : '0');
    if (gaugeNeedle) gaugeNeedle.style.transform = `rotate(${angle}deg)`;
    if (gaugeValue) gaugeValue.textContent = Number.isFinite(latencyMs) ? String(Math.round(latencyMs)) : '--';
    return { ratio, angle, dashOffset };
  }

  describe(stats) {
    if (!this.online) return 'Your browser reports no network. Checks resume when it comes back.';
    if (stats.reason === 'timeout') return `No answer within ${this.timeoutMs / 1000} s on the last check.`;
    if (stats.reason === 'network') return 'The last check failed before the server replied.';
    if (stats.reason === 'unsupported') return 'This browser cannot send fetch requests.';
    if (stats.status === 'slow') return `Latency above ${this.slowLatencyMs} ms, jitter above ${this.slowJitterMs} ms or too many failed checks. Live charts may lag.`;
    if (stats.status === 'online') return 'Round trips are healthy enough for live charts.';
    return 'Running the first check.';
  }

  render(stats = this.getStats()) {
    const el = this.elements;
    // A stale reading means nothing once the link is down, so the gauge falls back to zero.
    this.renderGauge(stats.status === 'offline' ? null : stats.latencyMs);
    if (el.root) el.root.dataset.status = stats.status;
    // The pill is a live region, so its text only changes when the status does.
    if (el.statusText && this.spokenStatus !== stats.status) {
      this.spokenStatus = stats.status;
      el.statusText.textContent = STATUS_LABEL[stats.status];
    }
    if (el.statusNote) el.statusNote.textContent = this.describe(stats);
    if (el.jitterBadge) el.jitterBadge.textContent = stats.checks > 1 ? `Jitter ${stats.jitterMs} ms` : 'Jitter -- ms';
    const ms = (value) => (value === null ? '--' : `${value} ms`);
    if (el.avgValue) el.avgValue.textContent = ms(stats.avgMs);
    if (el.p95Value) el.p95Value.textContent = ms(stats.p95Ms);
    if (el.spreadValue) el.spreadValue.textContent = stats.checks > 1 ? `±${stats.spreadMs} ms` : '--';
    if (el.lossValue) el.lossValue.textContent = stats.checks ? `${stats.lossPercent}%` : '--';
    if (el.checksValue) el.checksValue.textContent = String(stats.checks);
    if (el.lastCheck && this.last) el.lastCheck.textContent = `Last check at ${new Date(this.last.at).toLocaleTimeString()}`;
    if (el.workloadList) this.renderWorkloads(el.workloadList, stats);
    if (el.historyChart) this.renderHistory(el.historyChart);
    this.renderBrowserEstimate();
  }

  renderWorkloads(list, stats) {
    const doc = list.ownerDocument;
    list.replaceChildren(...gradeWorkloads(stats).map((item) => {
      const row = doc.createElement('li');
      row.className = 'workload';
      row.dataset.grade = item.grade;
      const name = doc.createElement('span');
      name.textContent = item.label;
      const badge = doc.createElement('span');
      badge.className = 'workload-badge';
      badge.textContent = item.text;
      row.append(name, badge);
      return row;
    }));
  }

  renderHistory(svg) {
    const ns = 'http://www.w3.org/2000/svg';
    const doc = svg.ownerDocument;
    svg.replaceChildren(...historyBars(this.history, 200, 60, this.windowSize).map((bar) => {
      const rect = doc.createElementNS(ns, 'rect');
      rect.setAttribute('class', bar.ok ? 'bar' : 'bar bar-failed');
      for (const key of ['x', 'y', 'width', 'height']) rect.setAttribute(key, String(bar[key]));
      rect.setAttribute('rx', '1.5');
      return rect;
    }));
  }

  // navigator.connection is Chromium only, so this line is a bonus when it exists.
  renderBrowserEstimate() {
    const target = this.elements.browserEstimate;
    if (!target) return;
    const info = this.navigatorRef?.connection;
    if (!info?.effectiveType) {
      target.textContent = 'This browser does not share its own connection estimate.';
      return;
    }
    const parts = [`${info.effectiveType} class link`];
    if (info.rtt > 0) parts.push(`about ${info.rtt} ms RTT`);
    if (Number.isFinite(info.downlink)) parts.push(`${info.downlink} Mb/s down`);
    target.textContent = `Browser estimate: ${parts.join(', ')}.`;
  }

  startAuto() {
    this.autoRefresh = true;
    this.schedule();
  }

  stopAuto() {
    this.autoRefresh = false;
    this.schedule();
  }

  // The interval only runs while auto refresh is on, the tab is visible and the browser is online.
  schedule() {
    if (this.intervalId !== null) {
      this.timers.clearInterval(this.intervalId);
      this.intervalId = null;
    }
    if (this.autoRefresh && !this.pageHidden && this.online) {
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
      if (wasHidden && !this.pageHidden && this.autoRefresh) this.measurePing();
    };
    const onConnection = () => this.renderBrowserEstimate();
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

const CX = 120;
const CY = 120;

function drawGaugeFace(byId) {
  const ns = 'http://www.w3.org/2000/svg';
  const full = arcPath(CX, CY, 86, GAUGE_START, GAUGE_START + GAUGE_SWEEP);
  byId('gaugeTrack').setAttribute('d', full);
  byId('gaugeArc').setAttribute('d', full);
  byId('gaugeBands').replaceChildren(...GAUGE_BANDS.map((band) => {
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', arcPath(CX, CY, 102, ratioToAngle(latencyToRatio(band.from)), ratioToAngle(latencyToRatio(band.to))));
    path.setAttribute('class', `gauge-band band-${band.tone}`);
    return path;
  }));
  byId('gaugeTicks').replaceChildren(...GAUGE_TICKS.map((tick) => {
    const [x, y] = pointOnCircle(CX, CY + 4, 64, ratioToAngle(latencyToRatio(tick)));
    const label = document.createElementNS(ns, 'text');
    label.setAttribute('x', String(x));
    label.setAttribute('y', String(y));
    label.setAttribute('text-anchor', 'middle');
    label.textContent = String(tick);
    return label;
  }));
}

function initNetworkRadar() {
  const root = document.getElementById('radarApp');
  if (!root) return;
  const byId = (id) => document.getElementById(id);
  drawGaugeFace(byId);

  const radar = new SaasLaunchpadNetworkRadar({
    target: window.location.pathname,
    elements: {
      root,
      gaugeArc: byId('gaugeArc'),
      gaugeNeedle: byId('gaugeNeedle'),
      gaugeValue: byId('gaugeValue'),
      statusText: byId('statusText'),
      statusNote: byId('statusNote'),
      jitterBadge: byId('jitterBadge'),
      avgValue: byId('avgValue'),
      p95Value: byId('p95Value'),
      spreadValue: byId('spreadValue'),
      lossValue: byId('lossValue'),
      checksValue: byId('checksValue'),
      lastCheck: byId('lastCheck'),
      workloadList: byId('workloadList'),
      historyChart: byId('historyChart'),
      browserEstimate: byId('browserEstimate')
    }
  });

  const pingButton = byId('pingButton');
  const autoToggle = byId('autoToggle');

  // The button stays enabled so focus never drops; extra presses join the running check.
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

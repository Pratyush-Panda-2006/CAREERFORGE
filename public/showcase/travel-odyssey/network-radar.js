/**
 * Travel Odyssey - Trip connection check
 * Times small HEAD requests to this page's own URL (same origin only) to get
 * the round-trip latency, works out jitter and loss over the recent checks and
 * shows them on a radial gauge with an Online / Slow / Offline pill. It also
 * gives a rough guide to what the connection is good for on the road.
 */

export const GAUGE_MAX_MS = 2000;
export const GAUGE_TICKS = [0, 50, 150, 400, 2000];
// Coloured bands behind the gauge: good, fair, poor.
export const GAUGE_ZONES = [
  { from: 0, to: 150, tone: 'good' },
  { from: 150, to: 400, tone: 'fair' },
  { from: 400, to: GAUGE_MAX_MS, tone: 'poor' }
];
// The arc runs from -135 to +135 degrees, so 270 degrees in total.
const SWEEP_DEG = 270;

const LABELS = { checking: 'Checking', online: 'Online', slow: 'Slow', offline: 'Offline' };
const oneDecimal = (value) => Math.round(value * 10) / 10;

// Log scale: the 10-300 ms range most connections live in gets most of the dial.
export function latencyToRatio(latencyMs, maxMs = GAUGE_MAX_MS) {
  if (!Number.isFinite(latencyMs) || latencyMs <= 0) return 0;
  return Math.log10(1 + Math.min(latencyMs, maxMs)) / Math.log10(1 + maxMs);
}

export class TravelOdysseyNetworkRadar {
  constructor(options = {}) {
    this.url = options.url || 'network-radar.html';
    this.fetchImpl = options.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    this.now = options.now || (() => (typeof performance === 'undefined' ? Date.now() : performance.now()));
    this.timers = options.timers || globalThis;
    this.nav = options.navigatorRef !== undefined ? options.navigatorRef : (typeof navigator === 'undefined' ? null : navigator);
    this.timeoutMs = options.timeoutMs ?? 4000;
    this.intervalMs = options.intervalMs ?? 5000;
    this.windowSize = options.windowSize ?? 20;
    this.slowMs = options.slowMs ?? 400;
    this.slowJitterMs = options.slowJitterMs ?? 100;
    this.els = options.elements || {};
    this.samples = [];
    this.last = null;
    this.pending = null;
    this.sequence = 0;
    this.auto = false;
    this.hidden = false;
    this.timerId = null;
    this.announced = null;
  }

  get online() {
    return this.nav?.onLine !== false;
  }

  // A second call while a check is running gets the same promise instead of a new request.
  measurePing() {
    if (!this.pending) this.pending = this.ping().finally(() => { this.pending = null; });
    return this.pending;
  }

  async ping() {
    if (!this.online) return this.addSample({ ok: false, reason: 'offline' });
    if (!this.fetchImpl) return this.addSample({ ok: false, reason: 'unsupported' });

    this.sequence += 1;
    const url = `${this.url}${this.url.includes('?') ? '&' : '?'}radar=${this.sequence}`;
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    let timer;
    const timeout = new Promise((resolve, reject) => {
      timer = this.timers.setTimeout(() => {
        controller?.abort();
        const error = new Error('No answer in time');
        error.name = 'TimeoutError';
        reject(error);
      }, this.timeoutMs);
    });
    const start = this.now();
    try {
      await Promise.race([this.fetchImpl(url, { method: 'HEAD', cache: 'no-store', signal: controller?.signal }), timeout]);
      return this.addSample({ ok: true, ms: oneDecimal(Math.max(0, this.now() - start)) });
    } catch (error) {
      const reason = error?.name === 'TimeoutError' || error?.name === 'AbortError' ? 'timeout' : 'network';
      return this.addSample({ ok: false, reason });
    } finally {
      this.timers.clearTimeout(timer);
    }
  }

  addSample(sample) {
    this.last = { ...sample, at: Date.now() };
    this.samples.push({ ok: sample.ok, ms: sample.ok ? sample.ms : null });
    while (this.samples.length > this.windowSize) this.samples.shift();
    const stats = this.getStats();
    this.render(stats);
    return stats;
  }

  // Jitter as the mean absolute change between back-to-back round trips (RFC 3550 style, no smoothing).
  calculateJitter(samples) {
    const list = (samples || []).filter(Number.isFinite);
    if (list.length < 2) return 0;
    let sum = 0;
    for (let i = 1; i < list.length; i += 1) sum += Math.abs(list[i] - list[i - 1]);
    return oneDecimal(sum / (list.length - 1));
  }

  getStats() {
    const times = this.samples.filter((s) => s.ok).map((s) => s.ms);
    const failed = this.samples.length - times.length;
    const stats = {
      ok: Boolean(this.last?.ok),
      latencyMs: this.last?.ok ? this.last.ms : null,
      reason: this.last && !this.last.ok ? this.last.reason : null,
      jitterMs: this.calculateJitter(times),
      avgMs: times.length ? oneDecimal(times.reduce((a, b) => a + b, 0) / times.length) : null,
      bestMs: times.length ? Math.min(...times) : null,
      worstMs: times.length ? Math.max(...times) : null,
      lossPercent: this.samples.length ? Math.round((failed / this.samples.length) * 100) : 0,
      checks: this.samples.length
    };
    stats.status = this.statusFor(stats);
    return stats;
  }

  statusFor(stats) {
    if (!this.online) return 'offline';
    if (!this.last) return 'checking';
    if (!stats.ok) return 'offline';
    const shaky = stats.latencyMs > this.slowMs || stats.jitterMs > this.slowJitterMs || stats.lossPercent >= 20;
    return shaky ? 'slow' : 'online';
  }

  // Rough guide for travellers. Based on round trips to this site only, not a speed test.
  assessUseCases(stats = this.getStats()) {
    const down = stats.status === 'offline' || stats.status === 'checking';
    const { latencyMs: ms, jitterMs: jitter, lossPercent: loss } = stats;
    const grade = (good, usable) => (down ? 'no' : good ? 'good' : usable ? 'patchy' : 'no');
    return [
      { id: 'messages', label: 'Messages and offline maps sync', grade: grade(loss < 20, loss < 50) },
      { id: 'uploads', label: 'Itinerary sync and photo uploads', grade: grade(ms <= 400 && loss < 10, ms <= 1000 && loss < 30) },
      { id: 'video', label: 'Video call with the trip team', grade: grade(ms <= 150 && jitter <= 30 && loss < 5, ms <= 400 && jitter <= 100 && loss < 15) }
    ];
  }

  renderGauge(latencyMs) {
    const ratio = latencyToRatio(latencyMs);
    const angle = oneDecimal(-SWEEP_DEG / 2 + ratio * SWEEP_DEG);
    const offset = oneDecimal(100 - ratio * 100);
    const { gaugeValue, gaugeNeedle, latencyText } = this.els;
    gaugeValue?.setAttribute('stroke-dashoffset', String(offset));
    if (gaugeNeedle) gaugeNeedle.style.transform = `rotate(${angle}deg)`;
    if (latencyText) latencyText.textContent = Number.isFinite(latencyMs) ? String(Math.round(latencyMs)) : '--';
    return { ratio: oneDecimal(ratio * 1000) / 1000, angle, offset };
  }

  explain(stats) {
    if (!this.online) return 'Your device says it has no connection. Checks start again when it is back.';
    if (stats.reason === 'timeout') return `No answer within ${this.timeoutMs / 1000} s on the last check.`;
    if (stats.reason === 'network') return 'The last check failed before the server answered.';
    if (stats.reason === 'unsupported') return 'This browser can not send fetch requests.';
    if (stats.status === 'slow') return `Over ${this.slowMs} ms, jitter over ${this.slowJitterMs} ms, or too many lost checks.`;
    if (stats.status === 'online') return 'Round trips look steady.';
    return 'Running the first check.';
  }

  render(stats = this.getStats()) {
    const el = this.els;
    // An old reading is meaningless once the connection is gone, so the needle drops back.
    this.renderGauge(stats.status === 'offline' ? null : stats.latencyMs);
    if (el.root) el.root.dataset.status = stats.status;
    if (el.statusText && this.announced !== stats.status) {
      this.announced = stats.status;
      el.statusText.textContent = LABELS[stats.status];
    }
    if (el.statusNote) el.statusNote.textContent = this.explain(stats);
    if (el.jitterBadge) el.jitterBadge.textContent = stats.checks > 1 ? `Jitter ${stats.jitterMs} ms` : 'Jitter -- ms';
    const ms = (value) => (value === null ? '--' : `${value} ms`);
    if (el.avgText) el.avgText.textContent = ms(stats.avgMs);
    if (el.bestText) el.bestText.textContent = ms(stats.bestMs);
    if (el.worstText) el.worstText.textContent = ms(stats.worstMs);
    if (el.lossText) el.lossText.textContent = stats.checks ? `${stats.lossPercent}%` : '--';
    if (el.checksText) el.checksText.textContent = String(stats.checks);
    if (el.lastText && this.last) el.lastText.textContent = `Last check at ${new Date(this.last.at).toLocaleTimeString()}`;
    if (el.historyStrip) this.renderHistory(el.historyStrip);
    if (el.useCases) this.renderUseCases(el.useCases, stats);
    this.renderEstimate();
  }

  renderHistory(strip) {
    const doc = strip.ownerDocument;
    strip.replaceChildren(...this.samples.map((sample) => {
      const bar = doc.createElement('span');
      bar.className = 'history-bar';
      if (!sample.ok) bar.classList.add('is-lost');
      else if (sample.ms > this.slowMs) bar.classList.add('is-slow');
      bar.style.height = sample.ok ? `${Math.max(8, latencyToRatio(sample.ms) * 100)}%` : '100%';
      return bar;
    }));
  }

  renderUseCases(list, stats) {
    const doc = list.ownerDocument;
    const words = { good: 'Good', patchy: 'Patchy', no: 'Not now' };
    list.replaceChildren(...this.assessUseCases(stats).map((item) => {
      const li = doc.createElement('li');
      li.dataset.grade = item.grade;
      const name = doc.createElement('span');
      name.textContent = item.label;
      const verdict = doc.createElement('strong');
      verdict.textContent = words[item.grade];
      li.append(name, verdict);
      return li;
    }));
  }

  // navigator.connection is only in Chromium browsers, so this line is a bonus.
  renderEstimate() {
    const target = this.els.estimateText;
    if (!target) return;
    const info = this.nav?.connection;
    if (!info?.effectiveType) {
      target.textContent = 'This browser does not share its own connection estimate.';
      return;
    }
    const bits = [`${info.effectiveType} class`];
    if (info.rtt > 0) bits.push(`about ${info.rtt} ms round trip`);
    if (Number.isFinite(info.downlink)) bits.push(`${info.downlink} Mb/s down`);
    if (info.saveData) bits.push('data saver on');
    target.textContent = `Browser estimate: ${bits.join(', ')}.`;
  }

  startAuto() {
    this.auto = true;
    this.reschedule();
  }

  stopAuto() {
    this.auto = false;
    this.reschedule();
  }

  // Polls only while auto check is on, the tab is visible and the device is online.
  reschedule() {
    if (this.timerId !== null) {
      this.timers.clearInterval(this.timerId);
      this.timerId = null;
    }
    if (this.auto && !this.hidden && this.online) {
      this.timerId = this.timers.setInterval(() => this.measurePing(), this.intervalMs);
    }
  }

  bindNetworkListeners(win = globalThis.window, doc = globalThis.document) {
    const handlers = {
      online: () => { this.reschedule(); this.measurePing(); },
      offline: () => { this.reschedule(); this.render(); },
      visibility: () => {
        const wasHidden = this.hidden;
        this.hidden = doc.visibilityState === 'hidden';
        this.reschedule();
        if (wasHidden && !this.hidden && this.auto) this.measurePing();
      },
      connection: () => this.renderEstimate()
    };
    const connection = this.nav?.connection;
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

// Point on the dial for a ratio, at the given radius around (120, 120).
function dialPoint(ratio, radius) {
  const rad = ((-SWEEP_DEG / 2 + ratio * SWEEP_DEG) * Math.PI) / 180;
  return [120 + radius * Math.sin(rad), 120 - radius * Math.cos(rad)];
}

function drawDial(zonesGroup, ticksGroup) {
  const ns = 'http://www.w3.org/2000/svg';
  for (const zone of GAUGE_ZONES) {
    const start = latencyToRatio(zone.from) * 100;
    const length = latencyToRatio(zone.to) * 100 - start;
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', 'M 54.9 185.1 A 92 92 0 1 1 185.1 185.1');
    path.setAttribute('pathLength', '100');
    path.setAttribute('class', `gauge-zone zone-${zone.tone}`);
    path.setAttribute('stroke-dasharray', `${length.toFixed(2)} 100`);
    path.setAttribute('stroke-dashoffset', (-start).toFixed(2));
    zonesGroup.append(path);
  }
  for (const tick of GAUGE_TICKS) {
    const [x, y] = dialPoint(latencyToRatio(tick), 74);
    const text = document.createElementNS(ns, 'text');
    text.setAttribute('x', x.toFixed(1));
    text.setAttribute('y', (y + 4).toFixed(1));
    text.setAttribute('text-anchor', 'middle');
    text.textContent = String(tick);
    ticksGroup.append(text);
  }
}

function startRadarPage() {
  const root = document.getElementById('radarRoot');
  if (!root) return;
  const $ = (id) => document.getElementById(id);
  const radar = new TravelOdysseyNetworkRadar({
    url: window.location.pathname,
    elements: {
      root,
      gaugeValue: $('gaugeValue'),
      gaugeNeedle: $('gaugeNeedle'),
      latencyText: $('latencyText'),
      statusText: $('statusText'),
      statusNote: $('statusNote'),
      jitterBadge: $('jitterBadge'),
      avgText: $('avgText'),
      bestText: $('bestText'),
      worstText: $('worstText'),
      lossText: $('lossText'),
      checksText: $('checksText'),
      lastText: $('lastText'),
      historyStrip: $('historyStrip'),
      useCases: $('useCases'),
      estimateText: $('estimateText')
    }
  });

  drawDial($('gaugeZones'), $('gaugeTicks'));
  const pingBtn = $('pingBtn');
  const autoCheck = $('autoCheck');

  // The button is never disabled, so keyboard focus stays put; extra presses join the running check.
  async function checkNow() {
    pingBtn.setAttribute('aria-busy', 'true');
    try {
      await radar.measurePing();
    } finally {
      pingBtn.removeAttribute('aria-busy');
    }
  }

  pingBtn.addEventListener('click', checkNow);
  autoCheck.addEventListener('change', () => (autoCheck.checked ? radar.startAuto() : radar.stopAuto()));
  radar.bindNetworkListeners(window, document);
  radar.render();
  if (autoCheck.checked) radar.startAuto();
  checkNow();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startRadarPage);
  else startRadarPage();
}

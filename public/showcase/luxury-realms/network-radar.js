// Aura Realm concierge connection check.
// Times small HEAD requests to this page's own URL (same origin, never another host), works
// out jitter, spread and loss over the last few checks, draws the latest round trip on a
// canvas gauge and suggests which concierge channel will work best on this connection.
// Fetch, clock, timers and navigator can all be injected, so the class runs in Node tests.

// Gauge zones. Each zone gets a fixed share of the arc so the healthy range stays readable.
export const ZONES = [
  { id: 'good', upTo: 150, arcEnd: 0.5, color: '#34d399' },
  { id: 'fair', upTo: 400, arcEnd: 0.8, color: '#fbbf24' },
  { id: 'poor', upTo: 1000, arcEnd: 1, color: '#fb7185' }
];

const STATUS_TEXT = { checking: 'Checking', online: 'Online', slow: 'Slow', offline: 'Offline' };

const ADVICE = {
  checking: ['Measuring', 'The first check is on its way.'],
  online: ['Video walkthrough', 'Round trips are quick and steady, so a live video tour of the residence should run smoothly.'],
  slow: ['Voice call', 'The connection is slow or uneven. A voice call or chat with the concierge will hold up better than video.'],
  offline: ['Reconnect first', 'No answer from the server. Messages to the concierge will wait until you are back online.']
};

const round1 = (value) => Math.round(value * 10) / 10;

// Where on the arc (0 to 1) a latency sits. Linear inside each zone, capped at the last one.
export function latencyToArc(latencyMs) {
  if (!Number.isFinite(latencyMs) || latencyMs <= 0) return 0;
  let fromMs = 0;
  let fromArc = 0;
  for (const zone of ZONES) {
    if (latencyMs <= zone.upTo) return fromArc + ((latencyMs - fromMs) / (zone.upTo - fromMs)) * (zone.arcEnd - fromArc);
    fromMs = zone.upTo;
    fromArc = zone.arcEnd;
  }
  return 1;
}

export function zoneFor(latencyMs) {
  return ZONES.find((zone) => latencyMs <= zone.upTo) ?? ZONES[ZONES.length - 1];
}

// Population standard deviation, used for the spread figure next to jitter.
export function standardDeviation(samples) {
  const values = (samples ?? []).filter(Number.isFinite);
  if (values.length < 2) return 0;
  const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
  const variance = values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length;
  return round1(Math.sqrt(variance));
}

// Only relative paths or root paths are allowed, so a ping can never leave this origin.
export function pingUrl(target, counter) {
  const path = String(target ?? '');
  if (!path || /^[a-z][a-z\d+.-]*:/i.test(path) || path.startsWith('//') || path.startsWith('\\')) {
    throw new TypeError('The ping target has to be a path on this site, not a full URL');
  }
  return `${path}${path.includes('?') ? '&' : '?'}ping=${counter}`;
}

export class LuxuryRealmsNetworkRadar {
  constructor(options = {}) {
    this.target = options.target ?? 'network-radar.html';
    pingUrl(this.target, 0);
    this.fetchImpl = options.fetchImpl ?? (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    this.now = options.now ?? (() => performance.now());
    this.timers = options.timers ?? globalThis;
    this.navigatorRef = options.navigatorRef ?? (typeof navigator === 'undefined' ? null : navigator);
    this.timeoutMs = options.timeoutMs ?? 3000;
    this.intervalMs = options.intervalMs ?? 6000;
    this.windowSize = options.windowSize ?? 15;
    this.slowLatencyMs = options.slowLatencyMs ?? 400;
    this.slowJitterMs = options.slowJitterMs ?? 60;
    this.slowLossPercent = options.slowLossPercent ?? 20;
    this.canvas = options.canvas ?? null;
    this.elements = options.elements ?? {};
    this.reducedMotion = options.reducedMotion ?? (() => false);
    this.raf = options.raf ?? globalThis.requestAnimationFrame?.bind(globalThis) ?? null;
    this.samples = [];
    this.last = null;
    this.pending = null;
    this.count = 0;
    this.auto = false;
    this.hidden = false;
    this.intervalId = null;
    this.needleArc = 0;
    this.frame = null;
    this.announced = null;
  }

  get online() {
    return this.navigatorRef?.onLine !== false;
  }

  // Calls made while a check is running get that same check instead of starting another.
  measurePing() {
    this.pending ??= this.ping().finally(() => { this.pending = null; });
    return this.pending;
  }

  async ping() {
    if (!this.online) return this.record({ ok: false, reason: 'offline' });
    if (!this.fetchImpl) return this.record({ ok: false, reason: 'unsupported' });
    this.count += 1;
    const url = pingUrl(this.target, this.count);
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    let timer = null;
    const expired = new Promise((_, reject) => {
      timer = this.timers.setTimeout(() => {
        controller?.abort();
        reject(Object.assign(new Error('No answer in time'), { name: 'TimeoutError' }));
      }, this.timeoutMs);
    });
    const started = this.now();
    try {
      const response = await Promise.race([
        this.fetchImpl(url, { method: 'HEAD', cache: 'no-store', credentials: 'same-origin', signal: controller?.signal }),
        expired
      ]);
      return this.record({ ok: true, latencyMs: round1(Math.max(0, this.now() - started)), httpStatus: response?.status ?? 0 });
    } catch (error) {
      const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
      return this.record({ ok: false, reason: timedOut ? 'timeout' : 'network' });
    } finally {
      this.timers.clearTimeout(timer);
    }
  }

  record(result) {
    this.last = { ...result, at: new Date() };
    this.samples.push(result.ok ? result.latencyMs : null);
    if (this.samples.length > this.windowSize) this.samples.splice(0, this.samples.length - this.windowSize);
    const stats = this.getStats();
    this.render(stats);
    return stats;
  }

  // Mean absolute change between back to back round trips (packet delay variation).
  calculateJitter(samples) {
    const values = (samples ?? []).filter(Number.isFinite);
    if (values.length < 2) return 0;
    let total = 0;
    for (let i = 1; i < values.length; i += 1) total += Math.abs(values[i] - values[i - 1]);
    return round1(total / (values.length - 1));
  }

  getStats() {
    const good = this.samples.filter(Number.isFinite);
    const failed = this.samples.length - good.length;
    const stats = {
      latencyMs: this.last?.ok ? this.last.latencyMs : null,
      reason: this.last && !this.last.ok ? this.last.reason : null,
      httpStatus: this.last?.httpStatus ?? null,
      jitterMs: this.calculateJitter(good),
      spreadMs: standardDeviation(good),
      avgMs: good.length ? round1(good.reduce((sum, v) => sum + v, 0) / good.length) : null,
      bestMs: good.length ? Math.min(...good) : null,
      worstMs: good.length ? Math.max(...good) : null,
      lossPercent: this.samples.length ? Math.round((failed / this.samples.length) * 100) : 0,
      checks: this.samples.length
    };
    stats.status = this.classify(stats);
    return stats;
  }

  classify(stats) {
    if (!this.online) return 'offline';
    if (!this.last) return 'checking';
    if (!this.last.ok) return 'offline';
    const uneven = stats.checks > 1 && stats.jitterMs > this.slowJitterMs;
    if (stats.latencyMs > this.slowLatencyMs || uneven || stats.lossPercent >= this.slowLossPercent) return 'slow';
    return 'online';
  }

  // Moves the needle to a latency. Draws on the canvas when there is one and returns the
  // geometry either way. The needle glides there unless reduced motion is on.
  renderGauge(latencyMs) {
    const arc = latencyToArc(latencyMs);
    const zone = Number.isFinite(latencyMs) && latencyMs > 0 ? zoneFor(latencyMs).id : null;
    const angleDeg = round1(180 + arc * 180);
    if (this.frame !== null) {
      globalThis.cancelAnimationFrame?.(this.frame);
      this.frame = null;
    }
    const ctx = this.canvas?.getContext?.('2d');
    if (!ctx || !this.raf || this.reducedMotion()) {
      this.needleArc = arc;
      if (ctx) this.drawGauge(ctx, arc, latencyMs);
    } else {
      const from = this.needleArc;
      const startedAt = this.now();
      const step = () => {
        const t = Math.min(1, (this.now() - startedAt) / 450);
        const eased = 1 - (1 - t) ** 3;
        this.needleArc = from + (arc - from) * eased;
        this.drawGauge(ctx, this.needleArc, latencyMs);
        this.frame = t < 1 ? this.raf(step) : null;
      };
      step();
    }
    if (this.canvas) {
      const reading = Number.isFinite(latencyMs) ? `${Math.round(latencyMs)} milliseconds` : 'no reading';
      this.canvas.setAttribute?.('aria-label', `Latency gauge: ${reading}`);
    }
    return { arc: round1(arc * 1000) / 1000, angleDeg, zone };
  }

  drawGauge(ctx, arc, latencyMs) {
    const canvas = this.canvas;
    const ratio = globalThis.devicePixelRatio || 1;
    const cssWidth = canvas.clientWidth || 300;
    const cssHeight = Math.round(cssWidth * 0.62);
    if (canvas.width !== Math.round(cssWidth * ratio)) {
      canvas.width = Math.round(cssWidth * ratio);
      canvas.height = Math.round(cssHeight * ratio);
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, cssWidth, cssHeight);
    const cx = cssWidth / 2;
    const cy = cssHeight - 22;
    // Leaves room for the tick labels outside the arc.
    const radius = Math.min(cx - 36, cy - 14);
    const at = (fraction) => Math.PI + fraction * Math.PI;

    ctx.lineCap = 'butt';
    ctx.lineWidth = 14;
    let start = 0;
    for (const zone of ZONES) {
      ctx.strokeStyle = `${zone.color}33`;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, at(start), at(zone.arcEnd));
      ctx.stroke();
      start = zone.arcEnd;
    }
    if (arc > 0) {
      ctx.strokeStyle = zoneFor(latencyMs).color;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, at(0), at(arc));
      ctx.stroke();
    }

    ctx.fillStyle = '#94a3b8';
    ctx.font = '11px ui-monospace, monospace';
    ctx.textAlign = 'center';
    for (const [label, fraction] of [['0', 0], ['150', 0.5], ['400', 0.8], ['1s+', 1]]) {
      const angle = at(fraction);
      ctx.fillText(label, cx + (radius + 18) * Math.cos(angle), cy + (radius + 18) * Math.sin(angle) + 4);
    }

    const needle = at(arc);
    ctx.strokeStyle = '#faca79';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + (radius - 10) * Math.cos(needle), cy + (radius - 10) * Math.sin(needle));
    ctx.stroke();
    ctx.fillStyle = '#faca79';
    ctx.beginPath();
    ctx.arc(cx, cy, 6, 0, Math.PI * 2);
    ctx.fill();
  }

  describe(stats) {
    if (!this.online) return 'The browser says it has no network. Checks start again when it comes back.';
    if (stats.reason === 'timeout') return `The last check got no answer within ${this.timeoutMs / 1000} seconds.`;
    if (stats.reason === 'network') return 'The last check failed before the server answered.';
    if (stats.reason === 'unsupported') return 'This browser cannot send fetch requests.';
    if (stats.status === 'slow') return `Over ${this.slowLatencyMs} ms, jitter over ${this.slowJitterMs} ms, or ${this.slowLossPercent}% or more of checks lost.`;
    if (stats.status === 'online') return 'Round trips look healthy.';
    return 'Waiting for the first check.';
  }

  render(stats = this.getStats()) {
    const el = this.elements;
    // A reading from before the connection dropped is stale, so the gauge goes back to zero.
    this.renderGauge(stats.status === 'offline' ? null : stats.latencyMs);
    const ms = (value) => (value === null ? '--' : `${value} ms`);
    const set = (key, text) => { if (el[key]) el[key].textContent = text; };
    if (el.root) el.root.dataset.status = stats.status;
    // The pill is a live region, so it only changes when the status itself changes.
    if (el.statusText && this.announced !== stats.status) {
      this.announced = stats.status;
      el.statusText.textContent = STATUS_TEXT[stats.status];
    }
    set('latencyValue', stats.status === 'offline' || stats.latencyMs === null ? '--' : String(Math.round(stats.latencyMs)));
    set('statusDetail', this.describe(stats));
    set('jitterBadge', stats.checks > 1 ? `Jitter ${stats.jitterMs} ms` : 'Jitter -- ms');
    set('spreadValue', stats.checks > 1 ? `${stats.spreadMs} ms` : '--');
    set('avgValue', ms(stats.avgMs));
    set('bestValue', ms(stats.bestMs));
    set('worstValue', ms(stats.worstMs));
    set('lossValue', stats.checks ? `${stats.lossPercent}%` : '--');
    set('checksValue', String(stats.checks));
    const [channel, why] = ADVICE[stats.status];
    set('adviceTitle', channel);
    set('adviceText', why);
    if (this.last) set('lastChecked', `Last check ${this.last.at.toLocaleTimeString()}${stats.httpStatus ? `, HTTP ${stats.httpStatus}` : ''}`);
    if (el.history) this.renderHistory(el.history);
    this.renderConnectionHint();
  }

  renderHistory(list) {
    const doc = list.ownerDocument;
    list.replaceChildren(...this.samples.map((value) => {
      const bar = doc.createElement('span');
      const zone = Number.isFinite(value) ? zoneFor(value).id : 'lost';
      bar.className = `bar bar-${zone}`;
      bar.style.height = Number.isFinite(value) ? `${Math.max(8, latencyToArc(value) * 100)}%` : '100%';
      return bar;
    }));
  }

  // The Network Information API only exists in Chromium browsers, so this line is optional.
  renderConnectionHint() {
    const target = this.elements.connectionHint;
    if (!target) return;
    const info = this.navigatorRef?.connection;
    if (!info?.effectiveType) {
      target.textContent = 'This browser does not share a connection type estimate.';
      return;
    }
    const bits = [`${info.effectiveType} class link`];
    if (info.rtt > 0) bits.push(`about ${info.rtt} ms round trip`);
    if (Number.isFinite(info.downlink)) bits.push(`${info.downlink} Mb/s down`);
    target.textContent = `Browser estimate: ${bits.join(', ')}.`;
  }

  setAuto(enabled) {
    this.auto = Boolean(enabled);
    this.reschedule();
  }

  // Polls only while auto refresh is on, the tab is visible and the browser is online.
  reschedule() {
    if (this.intervalId !== null) {
      this.timers.clearInterval(this.intervalId);
      this.intervalId = null;
    }
    if (this.auto && !this.hidden && this.online) {
      this.intervalId = this.timers.setInterval(() => this.measurePing(), this.intervalMs);
    }
  }

  bindNetworkListeners(win = globalThis.window, doc = globalThis.document) {
    const handlers = {
      online: () => { this.reschedule(); this.measurePing(); },
      offline: () => { this.reschedule(); this.render(); },
      visibilitychange: () => {
        const wasHidden = this.hidden;
        this.hidden = doc.visibilityState === 'hidden';
        this.reschedule();
        if (wasHidden && !this.hidden && this.auto) this.measurePing();
      },
      connection: () => this.renderConnectionHint()
    };
    const connection = this.navigatorRef?.connection;
    win?.addEventListener('online', handlers.online);
    win?.addEventListener('offline', handlers.offline);
    doc?.addEventListener('visibilitychange', handlers.visibilitychange);
    connection?.addEventListener?.('change', handlers.connection);
    if (doc) this.hidden = doc.visibilityState === 'hidden';
    return () => {
      win?.removeEventListener('online', handlers.online);
      win?.removeEventListener('offline', handlers.offline);
      doc?.removeEventListener('visibilitychange', handlers.visibilitychange);
      connection?.removeEventListener?.('change', handlers.connection);
    };
  }
}

function initRadar() {
  const root = document.getElementById('radar');
  if (!root) return;
  const $ = (id) => document.getElementById(id);
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const ids = ['latencyValue', 'statusText', 'statusDetail', 'jitterBadge', 'spreadValue', 'avgValue', 'bestValue', 'worstValue',
    'lossValue', 'checksValue', 'adviceTitle', 'adviceText', 'lastChecked', 'history', 'connectionHint'];
  const radar = new LuxuryRealmsNetworkRadar({
    target: window.location.pathname,
    canvas: $('gauge'),
    reducedMotion: () => motion.matches,
    elements: { root, ...Object.fromEntries(ids.map((id) => [id, $(id)])) }
  });
  const pingButton = $('pingButton');
  const autoToggle = $('autoToggle');

  // The button stays enabled during a check so focus is never lost; extra presses join the
  // check that is already running.
  const checkNow = async () => {
    pingButton.setAttribute('aria-busy', 'true');
    try {
      await radar.measurePing();
    } finally {
      pingButton.removeAttribute('aria-busy');
    }
  };

  pingButton.addEventListener('click', checkNow);
  autoToggle.addEventListener('change', () => radar.setAuto(autoToggle.checked));
  window.addEventListener('resize', () => radar.drawGauge($('gauge').getContext('2d'), radar.needleArc, radar.getStats().latencyMs));
  radar.bindNetworkListeners(window, document);
  radar.render();
  radar.setAuto(autoToggle.checked);
  checkNow();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initRadar);
  else initRadar();
}

/**
 * Sonora stream link monitor.
 * Live voice previews arrive as a stream of small audio chunks, so a slow or
 * jumpy connection is heard as stutter. This module times HEAD requests to the
 * page's own URL (same origin only), works out jitter and loss over the recent
 * checks, draws a radial latency gauge on a canvas and suggests a playback
 * buffer for streamed audio.
 */

export const GAUGE_MAX_MS = 1000;
export const GAUGE_TICKS = [0, 50, 150, 250, 500, 1000];
export const AUDIO_FRAME_MS = 20;

const LABELS = { checking: 'Checking', online: 'Online', slow: 'Slow', offline: 'Offline' };
const TONES = { checking: '#94a3b8', online: '#34d399', slow: '#fbbf24', offline: '#fb7185' };
const oneDecimal = (value) => Math.round(value * 10) / 10;

// Log scale: 10 ms and 100 ms both get a fair share of the dial, 1 s is the end stop.
export function latencyToRatio(latencyMs, maxMs = GAUGE_MAX_MS) {
  if (!Number.isFinite(latencyMs) || latencyMs <= 0) return 0;
  return Math.min(1, Math.log1p(latencyMs) / Math.log1p(maxMs));
}

// Rough jitter buffer: twice the jitter rounded up to whole audio frames, one spare frame, never under two frames.
export function suggestBufferMs(jitterMs, frameMs = AUDIO_FRAME_MS) {
  const jitter = Number.isFinite(jitterMs) && jitterMs > 0 ? jitterMs : 0;
  return Math.max(2, Math.ceil((jitter * 2) / frameMs) + 1) * frameMs;
}

export class AiVoiceStudioNetworkRadar {
  constructor(options = {}) {
    this.target = options.target || 'network-radar.html';
    this.fetchImpl = options.fetchImpl ?? (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    this.now = options.now || (() => performance.now());
    this.wallClock = options.wallClock || (() => Date.now());
    this.timers = options.timers || globalThis;
    this.nav = options.navigatorRef ?? (typeof navigator !== 'undefined' ? navigator : null);
    this.requestFrame = options.requestFrame ?? null;
    this.cancelFrame = options.cancelFrame ?? null;
    this.prefersReducedMotion = options.prefersReducedMotion || (() => false);
    this.timeoutMs = options.timeoutMs ?? 3000;
    this.intervalMs = options.intervalMs ?? 0;
    this.windowSize = options.windowSize ?? 15;
    this.slowLatencyMs = options.slowLatencyMs ?? 250;
    this.slowJitterMs = options.slowJitterMs ?? 50;
    this.slowLossPercent = options.slowLossPercent ?? 20;
    this.ctx = options.ctx || null;
    this.size = { width: 320, height: 190 };
    this.el = options.elements || {};
    this.history = [];
    this.pending = null;
    this.sequence = 0;
    this.timerId = null;
    this.hidden = false;
    this.shownStatus = null;
    this.dialValue = null;
    this.frameId = null;
  }

  isOnline() {
    return this.nav?.onLine !== false;
  }

  // One check at a time: a second call while a check is running gets the same promise.
  measurePing() {
    if (!this.pending) {
      this.pending = this.runCheck().finally(() => {
        this.pending = null;
        this.scheduleNext();
      });
    }
    return this.pending;
  }

  async runCheck() {
    if (!this.isOnline()) return this.addSample({ ok: false, reason: 'offline' });
    if (!this.fetchImpl) return this.addSample({ ok: false, reason: 'unsupported' });

    const controller = new AbortController();
    let timedOut = false;
    const timeoutId = this.timers.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this.timeoutMs);
    this.sequence += 1;
    const url = `${this.target}${this.target.includes('?') ? '&' : '?'}ping=${this.sequence}`;
    const started = this.now();
    try {
      // Any HTTP answer, even a 404, means the round trip completed.
      const response = await this.fetchImpl(url, { method: 'HEAD', cache: 'no-store', credentials: 'same-origin', signal: controller.signal });
      return this.addSample({ ok: true, latencyMs: oneDecimal(Math.max(0, this.now() - started)), httpStatus: response?.status ?? 0 });
    } catch (error) {
      return this.addSample({ ok: false, reason: timedOut ? 'timeout' : 'network' });
    } finally {
      this.timers.clearTimeout(timeoutId);
    }
  }

  addSample(result) {
    this.history.push({ ...result, at: this.wallClock() });
    if (this.history.length > this.windowSize) this.history.shift();
    const stats = this.getStats();
    this.render(stats);
    return stats;
  }

  // Mean change between back to back samples (RFC 3550 style, without the 1/16 smoothing).
  calculateJitter(samples) {
    const values = (samples || []).filter(Number.isFinite);
    if (values.length < 2) return 0;
    let sum = 0;
    for (let i = 1; i < values.length; i += 1) sum += Math.abs(values[i] - values[i - 1]);
    return oneDecimal(sum / (values.length - 1));
  }

  getStats() {
    const latencies = this.history.filter((entry) => entry.ok).map((entry) => entry.latencyMs);
    const last = this.history[this.history.length - 1] || null;
    const jitterMs = this.calculateJitter(latencies);
    const stats = {
      checks: this.history.length,
      latencyMs: last?.ok ? last.latencyMs : null,
      reason: last && !last.ok ? last.reason : null,
      jitterMs,
      avgMs: latencies.length ? oneDecimal(latencies.reduce((a, b) => a + b, 0) / latencies.length) : null,
      bestMs: latencies.length ? Math.min(...latencies) : null,
      worstMs: latencies.length ? Math.max(...latencies) : null,
      lossPercent: this.history.length ? Math.round(((this.history.length - latencies.length) / this.history.length) * 100) : 0,
      bufferMs: latencies.length > 1 ? suggestBufferMs(jitterMs) : null
    };
    stats.status = this.classify(stats, last);
    return stats;
  }

  classify(stats, last) {
    if (!this.isOnline()) return 'offline';
    if (!last) return 'checking';
    if (!last.ok) return 'offline';
    if (stats.latencyMs > this.slowLatencyMs || stats.jitterMs > this.slowJitterMs || stats.lossPercent >= this.slowLossPercent) return 'slow';
    return 'online';
  }

  setCanvasSize(width, height) {
    this.size = { width, height };
  }

  // Draws the dial for one value. Returns the geometry so it can be checked without a canvas.
  renderGauge(latencyMs) {
    const ratio = latencyToRatio(latencyMs, GAUGE_MAX_MS);
    const angle = Math.PI * (1 + ratio);
    const ctx = this.ctx;
    if (ctx) {
      const { width, height } = this.size;
      const cx = width / 2;
      const cy = height - 22;
      const radius = Math.max(40, Math.min(cx - 44, cy - 20));
      const status = this.shownStatus || 'checking';
      ctx.clearRect(0, 0, width, height);
      ctx.lineCap = 'butt';
      ctx.lineWidth = 12;
      // Faint zones: fine for live preview, likely to stutter, close to timing out.
      const zones = [[0, this.slowLatencyMs, 'rgba(52, 211, 153, 0.22)'], [this.slowLatencyMs, 700, 'rgba(251, 191, 36, 0.22)'], [700, GAUGE_MAX_MS, 'rgba(251, 113, 133, 0.22)']];
      for (const [from, to, colour] of zones) {
        ctx.beginPath();
        ctx.strokeStyle = colour;
        ctx.arc(cx, cy, radius, Math.PI * (1 + latencyToRatio(from)), Math.PI * (1 + latencyToRatio(to)));
        ctx.stroke();
      }
      if (ratio > 0) {
        ctx.beginPath();
        ctx.lineCap = 'round';
        ctx.strokeStyle = TONES[status];
        ctx.arc(cx, cy, radius, Math.PI, angle);
        ctx.stroke();
      }
      ctx.fillStyle = '#94a3b8';
      ctx.font = '11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const tick of GAUGE_TICKS) {
        const theta = Math.PI * (1 + latencyToRatio(tick));
        ctx.fillText(String(tick), cx + (radius + 18) * Math.cos(theta), cy + (radius + 18) * Math.sin(theta));
      }
      ctx.beginPath();
      ctx.lineCap = 'round';
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#f8fafc';
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + (radius - 16) * Math.cos(angle), cy + (radius - 16) * Math.sin(angle));
      ctx.stroke();
      ctx.beginPath();
      ctx.fillStyle = '#f8fafc';
      ctx.arc(cx, cy, 6, 0, Math.PI * 2);
      ctx.fill();
    }
    return { ratio, angle };
  }

  // Eases the needle to the new value, or jumps straight there with reduced motion or no animation frames.
  moveNeedle(latencyMs) {
    const target = Number.isFinite(latencyMs) ? latencyMs : 0;
    const from = this.dialValue ?? 0;
    this.dialValue = target;
    if (this.frameId !== null && this.cancelFrame) this.cancelFrame(this.frameId);
    this.frameId = null;
    if (!this.requestFrame || this.prefersReducedMotion() || from === target) {
      this.renderGauge(target);
      return;
    }
    const startedAt = this.now();
    const step = () => {
      const t = Math.min(1, (this.now() - startedAt) / 450);
      const eased = 1 - (1 - t) ** 3;
      this.renderGauge(from + (target - from) * eased);
      this.frameId = t < 1 ? this.requestFrame(step) : null;
    };
    this.frameId = this.requestFrame(step);
  }

  describe(stats) {
    if (!this.isOnline()) return 'The browser says it is offline. Checks start again when the connection is back.';
    if (stats.reason === 'timeout') return `The last check got no answer within ${this.timeoutMs / 1000} s.`;
    if (stats.reason === 'network') return 'The last check failed before the host answered.';
    if (stats.reason === 'unsupported') return 'This browser cannot send fetch requests.';
    if (stats.status === 'slow') return `Above ${this.slowLatencyMs} ms latency, ${this.slowJitterMs} ms jitter or ${this.slowLossPercent}% lost checks.`;
    if (stats.status === 'online') return 'Round trips look healthy.';
    return 'Waiting for the first check.';
  }

  outlook(status) {
    if (status === 'online') return 'Good for live preview. Streamed takes should play without gaps.';
    if (status === 'slow') return 'Live preview may stutter. Use a bigger buffer, or let the clip render fully before playing it.';
    if (status === 'offline') return 'Live preview would not play right now.';
    return 'Run a check to see how streaming would hold up.';
  }

  render(stats = this.getStats()) {
    const el = this.el;
    const ms = (value) => (value === null ? '--' : `${value} ms`);
    if (el.root) el.root.dataset.status = stats.status;
    if (el.statusText && this.shownStatus !== stats.status) el.statusText.textContent = LABELS[stats.status];
    this.shownStatus = stats.status;
    // An old reading is meaningless once the link is down, so the dial drops back to zero.
    const shown = stats.status === 'offline' ? null : stats.latencyMs;
    this.moveNeedle(shown);
    if (el.latency) el.latency.textContent = shown === null ? '--' : String(Math.round(shown));
    if (el.canvas) {
      el.canvas.setAttribute('aria-label', shown === null
        ? `Latency gauge, ${LABELS[stats.status].toLowerCase()}`
        : `Latency gauge, ${Math.round(shown)} milliseconds, ${LABELS[stats.status].toLowerCase()}`);
    }
    if (el.detail) el.detail.textContent = this.describe(stats);
    if (el.verdict) el.verdict.textContent = this.outlook(stats.status);
    if (el.jitter) el.jitter.textContent = stats.checks > 1 ? `Jitter ${stats.jitterMs} ms` : 'Jitter -- ms';
    if (el.avg) el.avg.textContent = ms(stats.avgMs);
    if (el.best) el.best.textContent = ms(stats.bestMs);
    if (el.worst) el.worst.textContent = ms(stats.worstMs);
    if (el.loss) el.loss.textContent = stats.checks ? `${stats.lossPercent}% of ${stats.checks}` : '--';
    if (el.buffer) el.buffer.textContent = ms(stats.bufferMs);
    if (el.log) this.renderLog(el.log);
    this.renderEstimate();
  }

  renderLog(list) {
    const doc = list.ownerDocument;
    const reasons = { timeout: 'timed out', network: 'failed', offline: 'offline', unsupported: 'not supported' };
    list.replaceChildren(...this.history.slice(-8).reverse().map((entry) => {
      const item = doc.createElement('li');
      const time = doc.createElement('time');
      time.dateTime = new Date(entry.at).toISOString();
      time.textContent = new Date(entry.at).toLocaleTimeString();
      const value = doc.createElement('span');
      value.className = !entry.ok ? 'bad' : entry.latencyMs > this.slowLatencyMs ? 'warn' : 'good';
      value.textContent = entry.ok ? `${Math.round(entry.latencyMs)} ms` : reasons[entry.reason] || 'failed';
      item.append(time, value);
      return item;
    }));
  }

  // The Network Information API only exists in Chromium browsers, so this line is optional.
  renderEstimate() {
    const target = this.el.estimate;
    if (!target) return;
    const info = this.nav?.connection;
    if (!info?.effectiveType) {
      target.textContent = 'This browser does not share its own connection estimate.';
      return;
    }
    const parts = [`${info.effectiveType}`];
    if (info.rtt > 0) parts.push(`about ${info.rtt} ms round trip`);
    if (info.downlink > 0) parts.push(`${info.downlink} Mb/s down`);
    target.textContent = `Browser's own estimate: ${parts.join(', ')}.`;
  }

  setAutoInterval(ms) {
    this.intervalMs = Number(ms) > 0 ? Number(ms) : 0;
    this.scheduleNext();
  }

  // Auto checks are chained (next one starts after the last one ends), and only while visible and online.
  scheduleNext() {
    if (this.timerId !== null) this.timers.clearTimeout(this.timerId);
    this.timerId = null;
    if (this.intervalMs > 0 && !this.hidden && this.isOnline() && !this.pending) {
      this.timerId = this.timers.setTimeout(() => {
        this.timerId = null;
        this.measurePing();
      }, this.intervalMs);
    }
  }

  bindNetworkListeners(win = globalThis.window, doc = globalThis.document) {
    const onOnline = () => this.measurePing();
    const onOffline = () => {
      this.scheduleNext();
      this.render();
    };
    const onVisibility = () => {
      const wasHidden = this.hidden;
      this.hidden = doc.visibilityState === 'hidden';
      if (wasHidden && !this.hidden && this.intervalMs > 0) this.measurePing();
      else this.scheduleNext();
    };
    const onConnectionChange = () => this.renderEstimate();
    const connection = this.nav?.connection;
    if (doc) this.hidden = doc.visibilityState === 'hidden';
    win?.addEventListener('online', onOnline);
    win?.addEventListener('offline', onOffline);
    doc?.addEventListener('visibilitychange', onVisibility);
    connection?.addEventListener?.('change', onConnectionChange);
    return () => {
      win?.removeEventListener('online', onOnline);
      win?.removeEventListener('offline', onOffline);
      doc?.removeEventListener('visibilitychange', onVisibility);
      connection?.removeEventListener?.('change', onConnectionChange);
    };
  }
}

function initStreamMonitor() {
  const root = document.getElementById('radar');
  if (!root) return;
  const $ = (id) => document.getElementById(id);
  const canvas = $('gauge');
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const radar = new AiVoiceStudioNetworkRadar({
    target: window.location.pathname,
    ctx: canvas.getContext('2d'),
    requestFrame: (fn) => window.requestAnimationFrame(fn),
    cancelFrame: (id) => window.cancelAnimationFrame(id),
    prefersReducedMotion: () => motion.matches,
    elements: {
      root,
      canvas,
      statusText: $('status-text'),
      detail: $('status-detail'),
      latency: $('latency'),
      verdict: $('verdict'),
      jitter: $('jitter-badge'),
      avg: $('avg'),
      best: $('best'),
      worst: $('worst'),
      loss: $('loss'),
      buffer: $('buffer'),
      log: $('log'),
      estimate: $('browser-estimate')
    }
  });

  // Sharp lines on high density screens: draw in CSS pixels on a scaled backing store.
  const fitCanvas = () => {
    const width = Math.round(canvas.clientWidth) || 320;
    const height = Math.round(width * 0.6);
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    radar.ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    radar.setCanvasSize(width, height);
    radar.renderGauge(radar.dialValue);
  };
  fitCanvas();
  if (typeof ResizeObserver === 'function') new ResizeObserver(fitCanvas).observe(canvas);
  else window.addEventListener('resize', fitCanvas);

  const pingButton = $('ping');
  const autoSelect = $('auto');
  // The button never gets disabled, so focus stays put; extra presses join the running check.
  pingButton.addEventListener('click', async () => {
    pingButton.setAttribute('aria-busy', 'true');
    try {
      await radar.measurePing();
    } finally {
      pingButton.removeAttribute('aria-busy');
    }
  });
  autoSelect.addEventListener('change', () => radar.setAutoInterval(autoSelect.value));
  radar.bindNetworkListeners(window, document);
  radar.render();
  radar.intervalMs = Number(autoSelect.value) || 0;
  pingButton.click();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initStreamMonitor);
  else initStreamMonitor();
}

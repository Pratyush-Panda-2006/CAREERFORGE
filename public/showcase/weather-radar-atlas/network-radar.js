/**
 * ATLAS-METEO (weather-radar-atlas) — Client Network Quality Monitor
 * Measures same-origin HTTP HEAD round-trip latency, computes jitter variance and
 * packet loss over a rolling window, renders a logarithmic radial ping gauge,
 * and adapts connectivity health indicators to browser online/offline/visibility state.
 */

export const DIAL_MIN_MS = 5;
export const DIAL_MAX_MS = 2000;
export const DIAL_TICKS = [5, 20, 100, 500, 2000];
// Sweep 270 degrees clockwise starting from bottom-left (135 deg in Canvas radians).
export const DIAL_START = (3 * Math.PI) / 4;
export const DIAL_SWEEP = (3 * Math.PI) / 2;

const STATUS_LABELS = {
  checking: 'Checking',
  online: 'Online',
  slow: 'Slow',
  offline: 'Offline',
};

const GAUGE_COLORS = {
  online: '#34d399',
  slow: '#fbbf24',
  offline: '#fb7185',
  track: 'rgba(255, 255, 255, 0.12)',
  ticks: '#bae6fd',
  needle: '#f8fafc',
};

const round1 = (value) => Math.round(value * 10) / 10;

/**
 * Maps latency in milliseconds onto a 0..1 logarithmic ratio across [min, max].
 */
export function latencyToRatio(latencyMs, min = DIAL_MIN_MS, max = DIAL_MAX_MS) {
  if (!Number.isFinite(latencyMs) || latencyMs <= min) return 0;
  if (latencyMs >= max) return 1;
  return Math.log(latencyMs / min) / Math.log(max / min);
}

/**
 * Computes the p-th percentile (nearest-rank) for a numeric array.
 */
export function percentile(values, p) {
  if (!Array.isArray(values) || values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * sorted.length) - 1;
  return sorted[Math.min(sorted.length - 1, Math.max(0, rank))];
}

/**
 * Isolated client-side network quality & latency monitor for Weather Radar Atlas.
 */
export class WeatherRadarAtlasNetworkRadar {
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
    this.slowMs = options.slowMs ?? 300;
    this.slowJitterMs = options.slowJitterMs ?? 80;
    this.context = options.context || null;
    this.size = options.size || { width: 280, height: 230 };
    this.elements = options.elements || {};

    this.samples = [];
    this.last = null;
    this.pending = null;
    this.sequence = 0;
    this.auto = false;
    this.hidden = false;
    this.timerId = null;
    this.announcedStatus = null;
  }

  isBrowserOnline() {
    return this.navigatorRef?.onLine !== false;
  }

  /**
   * Executes a deduplicated HTTP round-trip ping probe and returns updated telemetry stats.
   */
  measurePing() {
    if (!this.pending) {
      this.pending = this.executePing().finally(() => {
        this.pending = null;
      });
    }
    return this.pending;
  }

  async executePing() {
    if (!this.isBrowserOnline()) {
      return this.record({ ok: false, reason: 'offline' });
    }
    if (!this.fetchImpl) {
      return this.record({ ok: false, reason: 'unsupported' });
    }

    this.sequence += 1;
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    let timeoutId;

    const timeoutPromise = new Promise((_, reject) => {
      timeoutId = this.timers.setTimeout(() => {
        controller?.abort();
        reject(Object.assign(new Error('Ping probe timed out'), { name: 'TimeoutError' }));
      }, this.timeoutMs);
    });

    const separator = this.target.includes('?') ? '&' : '?';
    const probeUrl = `${this.target}${separator}radar=${this.sequence}`;
    const startedAt = this.now();

    try {
      const response = await Promise.race([
        this.fetchImpl(probeUrl, {
          method: 'HEAD',
          cache: 'no-store',
          credentials: 'same-origin',
          signal: controller?.signal,
        }),
        timeoutPromise,
      ]);
      const latencyMs = round1(Math.max(0, this.now() - startedAt));
      return this.record({ ok: true, latencyMs, httpStatus: response?.status ?? 0 });
    } catch (error) {
      const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
      return this.record({ ok: false, reason: timedOut ? 'timeout' : 'network' });
    } finally {
      this.timers.clearTimeout(timeoutId);
    }
  }

  record(result) {
    this.last = { ...result, at: this.clock() };
    this.samples.push(result.ok ? result.latencyMs : null);
    if (this.samples.length > this.windowSize) {
      this.samples.splice(0, this.samples.length - this.windowSize);
    }
    const stats = this.getStats();
    this.render(stats);
    return stats;
  }

  /**
   * Calculates inter-packet delay variation (mean absolute delta across consecutive finite samples).
   */
  calculateJitter(samples) {
    const valid = (samples || []).filter(Number.isFinite);
    if (valid.length < 2) return 0;
    let deltaSum = 0;
    for (let i = 1; i < valid.length; i += 1) {
      deltaSum += Math.abs(valid[i] - valid[i - 1]);
    }
    return round1(deltaSum / (valid.length - 1));
  }

  /**
   * Calculates population standard deviation across valid latency samples.
   */
  calculateSpread(samples) {
    const valid = (samples || []).filter(Number.isFinite);
    if (valid.length < 2) return 0;
    const mean = valid.reduce((sum, val) => sum + val, 0) / valid.length;
    const variance = valid.reduce((sum, val) => sum + (val - mean) ** 2, 0) / valid.length;
    return round1(Math.sqrt(variance));
  }

  getStats() {
    const valid = this.samples.filter(Number.isFinite);
    const lostCount = this.samples.length - valid.length;
    const stats = {
      ok: Boolean(this.last?.ok),
      latencyMs: this.last?.ok ? this.last.latencyMs : null,
      reason: this.last && !this.last.ok ? this.last.reason : null,
      jitterMs: this.calculateJitter(valid),
      spreadMs: this.calculateSpread(valid),
      medianMs: percentile(valid, 50),
      p95Ms: percentile(valid, 95),
      lossPercent: this.samples.length ? Math.round((lostCount / this.samples.length) * 100) : 0,
      checks: this.samples.length,
    };
    stats.status = this.classify(stats);
    return stats;
  }

  classify(stats) {
    if (!this.isBrowserOnline()) return 'offline';
    if (!this.last) return 'checking';
    if (!stats.ok) return 'offline';
    if (stats.latencyMs > this.slowMs || stats.jitterMs > this.slowJitterMs || stats.lossPercent >= 25) {
      return 'slow';
    }
    return 'online';
  }

  zoneFor(latencyMs) {
    if (!Number.isFinite(latencyMs)) return 'offline';
    return latencyMs > this.slowMs ? 'slow' : 'online';
  }

  /**
   * Draws the radial latency gauge on the Canvas 2D context and updates the readout element.
   */
  renderGauge(latencyMs) {
    const ratio = latencyToRatio(latencyMs);
    const angle = DIAL_START + ratio * DIAL_SWEEP;
    const zone = this.zoneFor(latencyMs);
    const ctx = this.context;

    if (ctx) {
      const { width, height } = this.size;
      const cx = width / 2;
      const cy = height / 2 + 12;
      const radius = Math.min(width, height) / 2 - 22;

      ctx.clearRect(0, 0, width, height);
      ctx.lineCap = 'round';
      ctx.lineWidth = 14;

      // Background track arc
      ctx.strokeStyle = GAUGE_COLORS.track;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, DIAL_START, DIAL_START + DIAL_SWEEP);
      ctx.stroke();

      // Active latency arc
      if (ratio > 0) {
        ctx.strokeStyle = GAUGE_COLORS[zone];
        ctx.beginPath();
        ctx.arc(cx, cy, radius, DIAL_START, angle);
        ctx.stroke();
      }

      // Logarithmic scale tick labels
      ctx.fillStyle = GAUGE_COLORS.ticks;
      ctx.font = '11px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const tick of DIAL_TICKS) {
        const tickAngle = DIAL_START + latencyToRatio(tick) * DIAL_SWEEP;
        const labelRadius = radius + 16;
        const label = tick >= 1000 ? `${tick / 1000}s` : String(tick);
        ctx.fillText(label, cx + Math.cos(tickAngle) * labelRadius, cy + Math.sin(tickAngle) * labelRadius);
      }

      // Gauge needle and center hub
      ctx.strokeStyle = GAUGE_COLORS.needle;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(angle) * (radius - 18), cy + Math.sin(angle) * (radius - 18));
      ctx.stroke();

      ctx.fillStyle = GAUGE_COLORS.needle;
      ctx.beginPath();
      ctx.arc(cx, cy, 6, 0, Math.PI * 2);
      ctx.fill();
    }

    const readoutEl = this.elements.latencyValue;
    if (readoutEl) {
      readoutEl.textContent = Number.isFinite(latencyMs) ? String(Math.round(latencyMs)) : '--';
    }

    return { ratio, angle, zone };
  }

  explain(stats) {
    if (!this.isBrowserOnline()) {
      return 'Browser reports offline status. Probing resumes automatically on reconnect.';
    }
    if (stats.reason === 'timeout') {
      return `Probe timed out after ${this.timeoutMs / 1000} s without server response.`;
    }
    if (stats.reason === 'network') {
      return 'Probe failed before reaching the ATLAS-METEO host.';
    }
    if (stats.reason === 'unsupported') {
      return 'Fetch API is unavailable in this environment.';
    }
    if (stats.status === 'slow') {
      const reasons = [];
      if (stats.latencyMs > this.slowMs) reasons.push(`latency exceeds ${this.slowMs} ms`);
      if (stats.jitterMs > this.slowJitterMs) reasons.push(`jitter exceeds ${this.slowJitterMs} ms`);
      if (stats.lossPercent >= 25) reasons.push(`${stats.lossPercent}% packet loss detected`);
      return `Degraded link: ${reasons.join(' and ')}.`;
    }
    if (stats.status === 'online') {
      return 'Uplink healthy — Doppler telemetry stream ready.';
    }
    return 'Waiting for initial radar uplink check...';
  }

  render(stats = this.getStats()) {
    const el = this.elements;
    this.renderGauge(stats.status === 'offline' ? null : stats.latencyMs);

    if (el.root) {
      el.root.dataset.status = stats.status;
    }

    if (el.statusText && this.announcedStatus !== stats.status) {
      this.announcedStatus = stats.status;
      el.statusText.textContent = STATUS_LABELS[stats.status];
    }

    if (el.statusDetail) {
      el.statusDetail.textContent = this.explain(stats);
    }

    if (el.jitterBadge) {
      el.jitterBadge.textContent = stats.checks > 1 ? `Jitter ${stats.jitterMs} ms` : 'Jitter -- ms';
    }

    const formatMs = (val) => (val === null ? '--' : `${val} ms`);
    if (el.medianValue) el.medianValue.textContent = formatMs(stats.medianMs);
    if (el.p95Value) el.p95Value.textContent = formatMs(stats.p95Ms);
    if (el.spreadValue) el.spreadValue.textContent = stats.checks > 1 ? formatMs(stats.spreadMs) : '--';
    if (el.lossValue) el.lossValue.textContent = stats.checks ? `${stats.lossPercent}%` : '--';
    if (el.checksValue) el.checksValue.textContent = String(stats.checks);

    if (el.lastChecked && this.last) {
      el.lastChecked.textContent = `Last probe at ${new Date(this.last.at).toLocaleTimeString()}.`;
    }

    if (el.history) {
      this.renderHistory(el.history);
    }
  }

  renderHistory(container) {
    container.replaceChildren(
      ...this.samples.map((sample) => {
        const bar = container.ownerDocument.createElement('span');
        const isValid = Number.isFinite(sample);
        bar.className = `history-bar ${isValid ? (sample > this.slowMs ? 'is-slow' : '') : 'is-lost'}`.trim();
        bar.style.height = isValid ? `${Math.max(8, latencyToRatio(sample) * 100)}%` : '100%';
        return bar;
      })
    );
  }

  startAuto() {
    this.auto = true;
    this.reschedule();
  }

  stopAuto() {
    this.auto = false;
    this.reschedule();
  }

  reschedule() {
    if (this.timerId !== null) {
      this.timers.clearInterval(this.timerId);
      this.timerId = null;
    }
    if (this.auto && !this.hidden && this.isBrowserOnline()) {
      this.timerId = this.timers.setInterval(() => this.measurePing(), this.intervalMs);
    }
  }

  /**
   * Binds online, offline, and visibilitychange listeners and returns a cleanup callback.
   */
  bindNetworkListeners(win = globalThis.window, doc = globalThis.document) {
    const onOnline = () => {
      this.reschedule();
      this.measurePing();
    };
    const onOffline = () => {
      this.reschedule();
      this.render();
    };
    const onVisibilityChange = () => {
      const wasHidden = this.hidden;
      this.hidden = doc?.visibilityState === 'hidden';
      this.reschedule();
      if (wasHidden && !this.hidden && this.auto) {
        this.measurePing();
      }
    };

    win?.addEventListener('online', onOnline);
    win?.addEventListener('offline', onOffline);
    doc?.addEventListener('visibilitychange', onVisibilityChange);
    if (doc) {
      this.hidden = doc.visibilityState === 'hidden';
    }

    return () => {
      win?.removeEventListener('online', onOnline);
      win?.removeEventListener('offline', onOffline);
      doc?.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }
}

function initNetworkRadar() {
  const root = document.getElementById('radarRoot');
  if (!root) return;

  const byId = (id) => document.getElementById(id);
  const canvas = byId('dialCanvas');
  const size = { width: 280, height: 230 };
  let context = null;

  if (canvas && typeof canvas.getContext === 'function') {
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(size.width * dpr);
    canvas.height = Math.round(size.height * dpr);
    context = canvas.getContext('2d');
    if (context && typeof context.setTransform === 'function') {
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }

  const radar = new WeatherRadarAtlasNetworkRadar({
    target: window.location.pathname || 'network-radar.html',
    context,
    size,
    elements: {
      root,
      latencyValue: byId('latencyValue'),
      statusText: byId('statusText'),
      statusDetail: byId('statusDetail'),
      jitterBadge: byId('jitterBadge'),
      medianValue: byId('medianValue'),
      p95Value: byId('p95Value'),
      spreadValue: byId('spreadValue'),
      lossValue: byId('lossValue'),
      checksValue: byId('checksValue'),
      lastChecked: byId('lastChecked'),
      history: byId('history'),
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
  autoToggle?.addEventListener('change', () => {
    if (autoToggle.checked) radar.startAuto();
    else radar.stopAuto();
  });

  radar.bindNetworkListeners(window, document);
  radar.render();
  if (autoToggle?.checked) radar.startAuto();
  triggerPing();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initNetworkRadar);
  } else {
    initNetworkRadar();
  }
}

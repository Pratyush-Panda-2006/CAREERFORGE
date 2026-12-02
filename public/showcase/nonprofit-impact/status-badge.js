// Health status pill for TerraInitia's satellite canopy feed (Nonprofit Impact).
// NonprofitImpactStatusIndicator keeps the status and a rolling window of pings with no DOM
// code, so it can be tested in Node. The page below wires it to the pill and a simulator.

export const FEED_STATES = Object.freeze({
  operational: Object.freeze({
    label: 'Operational',
    lamp: 'green',
    detail: 'Satellite tiles are syncing and plots verify on schedule.',
  }),
  degraded: Object.freeze({
    label: 'Degraded',
    lamp: 'amber',
    detail: 'Tiles are arriving slowly, so some plot checks run late.',
  }),
  maintenance: Object.freeze({
    label: 'Maintenance',
    lamp: 'red',
    detail: 'Planned maintenance. Plot checks are paused and resume afterwards.',
  }),
});

export class NonprofitImpactStatusIndicator {
  constructor({
    service = 'Satellite canopy feed',
    state = 'operational',
    windowSize = 20,
    timeoutMs = 1500,
    now = () => Date.now(),
    onStatusChange = () => {},
  } = {}) {
    this.service = service;
    this.windowSize = Math.max(1, Math.floor(windowSize));
    this.timeoutMs = timeoutMs;
    this.now = now;
    this.onStatusChange = onStatusChange;
    this.pings = [];
    this.state = NonprofitImpactStatusIndicator.normalise(state);
  }

  static normalise(state) {
    const key = String(state ?? '').trim().toLowerCase();
    if (!Object.hasOwn(FEED_STATES, key)) {
      throw new RangeError(`Unknown status "${state}". Use Operational, Degraded or Maintenance.`);
    }
    return key;
  }

  // Accepts "operational", "Degraded", "MAINTENANCE" and so on. Throws on anything else.
  // Returns true when the status actually changed; the callback only fires in that case.
  setStatus(state) {
    const next = NonprofitImpactStatusIndicator.normalise(state);
    if (next === this.state) return false;
    const previous = this.state;
    this.state = next;
    this.onStatusChange({ state: next, previous, ...FEED_STATES[next] });
    return true;
  }

  getStatus() {
    return { state: this.state, ...FEED_STATES[this.state] };
  }

  // Stores one ping. A latency that is not a finite number, is negative, or is over the
  // timeout counts as a failed ping. Only the last windowSize pings are kept.
  recordPing(latencyMs) {
    const value = typeof latencyMs === 'number' ? latencyMs : Number.NaN;
    const ok = Number.isFinite(value) && value >= 0 && value <= this.timeoutMs;
    const entry = { ok, latencyMs: ok ? Math.round(value) : null, at: this.now() };
    this.pings.push(entry);
    if (this.pings.length > this.windowSize) this.pings.splice(0, this.pings.length - this.windowSize);
    return entry;
  }

  // Numbers for the uptime tooltip. With no pings the uptime is null ("no data"), not 100%.
  getUptimeStats() {
    const okPings = this.pings.filter((p) => p.ok);
    const latencies = okPings.map((p) => p.latencyMs);
    const total = this.pings.length;
    const sum = latencies.reduce((acc, ms) => acc + ms, 0);
    return {
      service: this.service,
      state: this.state,
      total,
      ok: okPings.length,
      failed: total - okPings.length,
      uptimePercent: total ? Math.round((okPings.length / total) * 1000) / 10 : null,
      averageLatencyMs: latencies.length ? Math.round(sum / latencies.length) : null,
      fastestLatencyMs: latencies.length ? Math.min(...latencies) : null,
      slowestLatencyMs: latencies.length ? Math.max(...latencies) : null,
      lastPing: total ? { ...this.pings[total - 1] } : null,
      history: this.pings.map((p) => ({ ...p })),
    };
  }
}

// Fake latency for the demo, shaped by the chosen status. Returns null for a timed-out ping.
// random is injectable so tests get fixed numbers.
export function simulatePingLatency(state, random = Math.random) {
  if (state === 'maintenance') return null;
  if (state === 'degraded') {
    return random() < 0.2 ? null : Math.round(450 + random() * 950);
  }
  return random() < 0.03 ? null : Math.round(70 + random() * 150);
}

const formatMs = (ms) => (ms === null ? 'n/a' : `${ms} ms`);

function renderStats(doc, indicator) {
  const stats = indicator.getUptimeStats();
  const $ = (id) => doc.getElementById(id);
  const pctText = stats.uptimePercent === null ? '--' : `${stats.uptimePercent}%`;

  $('np-pill-uptime').textContent = stats.uptimePercent === null ? 'no pings yet' : `${pctText} uptime`;
  $('np-uptime-pct').textContent = pctText;
  $('np-gauge').style.setProperty('--pct', String(stats.uptimePercent ?? 0));
  $('np-m-counts').textContent = `${stats.ok} ok, ${stats.failed} failed`;
  $('np-m-avg').textContent = formatMs(stats.averageLatencyMs);
  $('np-m-range').textContent = stats.fastestLatencyMs === null
    ? 'n/a'
    : `${stats.fastestLatencyMs} / ${stats.slowestLatencyMs} ms`;
  $('np-m-last').textContent = stats.lastPing
    ? `${stats.lastPing.ok ? `${stats.lastPing.latencyMs} ms` : 'timed out'} at ${new Date(stats.lastPing.at).toLocaleTimeString()}`
    : 'n/a';

  const history = $('np-history');
  history.replaceChildren(...stats.history.map((ping) => {
    const bar = doc.createElement('span');
    bar.className = ping.ok ? 'np-bar' : 'np-bar np-bar-fail';
    const height = ping.ok ? Math.max(12, Math.min(100, (ping.latencyMs / indicator.timeoutMs) * 100)) : 100;
    bar.style.setProperty('--h', `${height}%`);
    return bar;
  }));
  let summary = 'No pings yet';
  if (stats.total === 1) summary = `1 ping so far: ${stats.ok ? 'ok' : 'failed'}`;
  if (stats.total > 1) summary = `Last ${stats.total} pings: ${stats.ok} ok, ${stats.failed} failed`;
  history.setAttribute('aria-label', summary);
}

export function mountStatusPill(doc) {
  const pill = doc.getElementById('np-pill');
  const panel = doc.getElementById('np-uptime');
  const announcer = doc.getElementById('np-announcer');
  const pingNow = doc.getElementById('np-ping-now');
  const autoBtn = doc.getElementById('np-auto');
  const paused = doc.getElementById('np-paused');
  let autoTimer = null;

  const indicator = new NonprofitImpactStatusIndicator({
    onStatusChange({ label, lamp, detail }) {
      pill.dataset.lamp = lamp;
      doc.getElementById('np-pill-state').textContent = label;
      doc.getElementById('np-state-detail').textContent = detail;
      announcer.textContent = `${indicator.service} status: ${label}.`;
      syncPingControls();
    },
  });

  const ping = () => {
    indicator.recordPing(simulatePingLatency(indicator.state));
    renderStats(doc, indicator);
  };

  const stopAuto = () => {
    clearInterval(autoTimer);
    autoTimer = null;
  };

  function syncPingControls() {
    const inMaintenance = indicator.state === 'maintenance';
    pingNow.disabled = inMaintenance;
    autoBtn.disabled = inMaintenance;
    paused.hidden = !inMaintenance;
    stopAuto();
    if (!inMaintenance && autoBtn.getAttribute('aria-pressed') === 'true') {
      autoTimer = setInterval(ping, 3000);
    }
  }

  const setOpen = (open) => {
    pill.setAttribute('aria-expanded', String(open));
    panel.hidden = !open;
  };

  pill.addEventListener('click', () => setOpen(panel.hidden));
  doc.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !panel.hidden) {
      setOpen(false);
      pill.focus();
    }
  });

  doc.querySelectorAll('input[name="np-state"]').forEach((radio) => {
    radio.addEventListener('change', () => {
      if (radio.checked) indicator.setStatus(radio.value);
    });
  });
  pingNow.addEventListener('click', ping);
  autoBtn.addEventListener('click', () => {
    const on = autoBtn.getAttribute('aria-pressed') !== 'true';
    autoBtn.setAttribute('aria-pressed', String(on));
    syncPingControls();
  });

  ping();
  syncPingControls();
  return indicator;
}

if (typeof document !== 'undefined') {
  mountStatusPill(document);
}

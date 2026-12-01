/**
 * SOLIS-GRID - service health status pill
 * Tracks the state of one microgrid service (Operational / Degraded / Maintenance),
 * keeps a rolling window of heartbeat pings and works out uptime and latency from it.
 * Pings on the demo page are simulated in the browser; nothing goes over the network.
 */

export const STATUS_STATES = Object.freeze({
  operational: { label: 'Operational', lamp: 'green' },
  degraded: { label: 'Degraded', lamp: 'amber' },
  maintenance: { label: 'Maintenance', lamp: 'red' },
});

const round1 = (value) => Math.round(value * 10) / 10;

export class RenewableMicrogridStatusIndicator {
  constructor(options = {}) {
    this.serviceName = options.serviceName || 'Battery dispatch controller';
    this.windowSize = options.windowSize ?? 50;
    this.slowMs = options.slowMs ?? 250;
    this.now = options.now || (() => Date.now());
    this.state = 'operational';
    this.pings = [];
    this.seq = 0;
    if (options.state) this.setStatus(options.state);
  }

  setStatus(state) {
    const key = String(state ?? '').trim().toLowerCase();
    if (!Object.hasOwn(STATUS_STATES, key)) {
      throw new RangeError(`Unknown status "${state}". Use operational, degraded or maintenance.`);
    }
    const changed = key !== this.state;
    this.state = key;
    return { state: key, label: STATUS_STATES[key].label, changed };
  }

  // latencyMs: a round trip in ms, or null for a missed ping (timeout).
  recordPing(latencyMs) {
    const missed = latencyMs === null;
    if (!missed && (typeof latencyMs !== 'number' || !Number.isFinite(latencyMs) || latencyMs < 0)) {
      throw new TypeError('Latency has to be a finite number of ms (0 or more), or null for a missed ping.');
    }
    const entry = {
      id: ++this.seq,
      at: this.now(),
      state: this.state,
      latencyMs: missed ? null : Math.round(latencyMs),
      missed,
      slow: !missed && latencyMs > this.slowMs,
    };
    this.pings.push(entry);
    if (this.pings.length > this.windowSize) this.pings.splice(0, this.pings.length - this.windowSize);
    return entry;
  }

  // Pings taken during a planned maintenance window do not count against uptime.
  getUptimeStats() {
    const counted = this.pings.filter((p) => p.state !== 'maintenance');
    const answered = counted.filter((p) => !p.missed);
    const latencies = answered.map((p) => p.latencyMs);
    const last = this.pings[this.pings.length - 1] || null;
    return {
      state: this.state,
      label: STATUS_STATES[this.state].label,
      totalPings: this.pings.length,
      countedPings: counted.length,
      missedPings: counted.length - answered.length,
      maintenancePings: this.pings.length - counted.length,
      slowPings: answered.filter((p) => p.slow).length,
      uptimePercent: counted.length ? round1((answered.length / counted.length) * 100) : null,
      avgLatencyMs: latencies.length ? round1(latencies.reduce((a, b) => a + b, 0) / latencies.length) : null,
      maxLatencyMs: latencies.length ? Math.max(...latencies) : null,
      lastLatencyMs: last ? last.latencyMs : null,
    };
  }

  clear() {
    this.pings = [];
  }
}

// Rough latency profile for each state, used by the demo's simulated pings.
export function simulateLatency(state, random = Math.random) {
  const profiles = {
    operational: { min: 18, spread: 30, missRate: 0.02 },
    degraded: { min: 180, spread: 320, missRate: 0.2 },
    maintenance: { min: 400, spread: 600, missRate: 0.6 },
  };
  const profile = profiles[state] || profiles.operational;
  if (random() < profile.missRate) return null;
  return Math.round(profile.min + random() * profile.spread);
}

export function formatPercent(value) {
  return value === null ? 'No data' : `${value.toFixed(1)}%`;
}

export function formatLatency(value) {
  return value === null ? 'n/a' : `${value} ms`;
}

function mount(root) {
  const indicator = new RenewableMicrogridStatusIndicator();
  const $ = (sel) => root.querySelector(sel);
  const pill = $('#sb-pill');
  const pillText = $('#sb-pill-text');
  const toggle = $('#sb-metrics-toggle');
  const panel = $('#sb-metrics');
  const log = $('#sb-log');
  const empty = $('#sb-empty');
  const autoBtn = $('#sb-auto');
  const announcer = $('#sb-announce');
  const stateButtons = [...root.querySelectorAll('[data-set-state]')];
  let autoTimer = null;
  let pulseTimer = null;

  function renderStats() {
    const stats = indicator.getUptimeStats();
    $('#sb-uptime').textContent = formatPercent(stats.uptimePercent);
    $('#sb-avg').textContent = formatLatency(stats.avgLatencyMs);
    $('#sb-last').textContent = stats.totalPings ? (stats.lastLatencyMs === null ? 'Missed' : formatLatency(stats.lastLatencyMs)) : 'n/a';
    $('#sb-missed').textContent = String(stats.missedPings);
    $('#sb-counted').textContent = `${stats.countedPings} of ${stats.totalPings}`;
    $('#sb-summary').textContent = stats.uptimePercent === null
      ? 'No pings counted yet'
      : `${formatPercent(stats.uptimePercent)} uptime, avg ${formatLatency(stats.avgLatencyMs)}`;

    log.replaceChildren();
    indicator.pings.slice(-8).reverse().forEach((p) => {
      const li = document.createElement('li');
      li.className = `sb-log-item is-${p.missed ? 'missed' : p.slow ? 'slow' : 'ok'}`;
      const time = document.createElement('span');
      time.className = 'sb-log-time';
      time.textContent = new Date(p.at).toLocaleTimeString();
      const result = document.createElement('span');
      result.textContent = p.missed ? 'Missed (timeout)' : `${p.latencyMs} ms${p.slow ? ' (slow)' : ''}`;
      const state = document.createElement('span');
      state.className = 'sb-log-state';
      state.textContent = STATUS_STATES[p.state].label;
      li.append(time, result, state);
      log.append(li);
    });
    empty.hidden = indicator.pings.length > 0;
  }

  function renderState() {
    const { state } = indicator;
    pill.dataset.state = state;
    pillText.textContent = STATUS_STATES[state].label;
    stateButtons.forEach((btn) => btn.setAttribute('aria-pressed', String(btn.dataset.setState === state)));
  }

  // Manual pings are read out; auto pings are not, so a screen reader is not interrupted every 2 s.
  function ping(announce = false) {
    const entry = indicator.recordPing(simulateLatency(indicator.state));
    if (announce) {
      announcer.textContent = entry.missed ? 'Ping missed (timeout)' : `Ping answered in ${entry.latencyMs} ms${entry.slow ? ', slow' : ''}`;
    }
    pill.classList.remove('is-pinging');
    void pill.offsetWidth;
    pill.classList.add('is-pinging');
    clearTimeout(pulseTimer);
    pulseTimer = setTimeout(() => pill.classList.remove('is-pinging'), 700);
    renderStats();
  }

  function setAuto(on) {
    clearInterval(autoTimer);
    autoTimer = on ? setInterval(() => ping(false), 2000) : null;
    autoBtn.setAttribute('aria-pressed', String(on));
  }

  function setPanel(open, focusToggle = false) {
    panel.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    if (focusToggle) toggle.focus();
  }

  stateButtons.forEach((btn) => btn.addEventListener('click', () => {
    indicator.setStatus(btn.dataset.setState);
    renderState();
    renderStats();
  }));
  $('#sb-ping').addEventListener('click', () => ping(true));
  autoBtn.addEventListener('click', () => setAuto(autoBtn.getAttribute('aria-pressed') !== 'true'));
  $('#sb-reset').addEventListener('click', () => {
    indicator.clear();
    announcer.textContent = 'Ping history cleared';
    renderStats();
  });
  toggle.addEventListener('click', () => setPanel(panel.hidden));
  root.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !panel.hidden && (panel.contains(event.target) || event.target === toggle)) {
      setPanel(false, true);
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) setAuto(false);
  });

  renderState();
  renderStats();
}

if (typeof document !== 'undefined') {
  const root = document.querySelector('[data-status-badge]');
  if (root) mount(root);
}

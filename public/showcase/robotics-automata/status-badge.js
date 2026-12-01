/**
 * AUTOMATA - robot cell health pills and service pings
 * One RoboticsAutomataStatusIndicator per service. Each keeps its state, how long it
 * spent in each state, and a rolling window of pings for uptime and latency percentiles.
 * The demo pings are simulated in the browser; nothing goes over the network.
 */

export const STATES = Object.freeze({
  operational: Object.freeze({ label: 'Operational', tone: 'green', rank: 0 }),
  degraded: Object.freeze({ label: 'Degraded', tone: 'amber', rank: 1 }),
  maintenance: Object.freeze({ label: 'Maintenance', tone: 'red', rank: 2 }),
});

const round1 = (n) => Math.round(n * 10) / 10;

// Nearest-rank percentile; null for an empty list.
export function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1];
}

export class RoboticsAutomataStatusIndicator {
  constructor(options = {}) {
    this.name = options.name || 'Arm controller';
    this.maxPings = options.maxPings ?? 40;
    this.slowMs = options.slowMs ?? 150;
    this.now = options.now || (() => Date.now());
    this.state = 'operational';
    this.since = this.now();
    this.timeInState = { operational: 0, degraded: 0, maintenance: 0 };
    this.pings = [];
    if (options.state) this.setStatus(options.state);
  }

  // Returns true when the state actually changed.
  setStatus(state) {
    if (!Object.hasOwn(STATES, state)) {
      throw new RangeError(`Unknown status "${state}" (use operational, degraded or maintenance)`);
    }
    if (state === this.state) return false;
    const at = this.now();
    this.timeInState[this.state] += Math.max(0, at - this.since);
    this.state = state;
    this.since = at;
    return true;
  }

  // latencyMs is the round trip in ms, or null when the ping timed out.
  recordPing(latencyMs) {
    const timedOut = latencyMs === null;
    if (!timedOut && !(typeof latencyMs === 'number' && Number.isFinite(latencyMs) && latencyMs >= 0)) {
      throw new TypeError('recordPing expects a latency in ms (0 or more) or null for a timeout');
    }
    const ping = {
      at: this.now(),
      state: this.state,
      latencyMs: timedOut ? null : Math.round(latencyMs),
      ok: !timedOut,
      slow: !timedOut && latencyMs > this.slowMs,
    };
    this.pings.push(ping);
    if (this.pings.length > this.maxPings) this.pings.shift();
    return ping;
  }

  // Pings taken in planned maintenance are not counted against uptime.
  getUptimeStats() {
    const counted = this.pings.filter((p) => p.state !== 'maintenance');
    const answered = counted.filter((p) => p.ok).map((p) => p.latencyMs);
    const timeInState = { ...this.timeInState };
    timeInState[this.state] += Math.max(0, this.now() - this.since);
    const last = this.pings.at(-1) || null;
    return {
      name: this.name,
      state: this.state,
      label: STATES[this.state].label,
      pings: this.pings.length,
      counted: counted.length,
      missed: counted.length - answered.length,
      uptimePercent: counted.length ? round1((answered.length / counted.length) * 100) : null,
      p50Ms: percentile(answered, 50),
      p95Ms: percentile(answered, 95),
      lastPing: last,
      timeInState,
    };
  }
}

// One line for the whole cell: the worst state wins the colour.
export function summarizeFleet(indicators) {
  const counts = { operational: 0, degraded: 0, maintenance: 0 };
  indicators.forEach((ind) => { counts[ind.state] += 1; });
  const worst = indicators.reduce((acc, ind) => (STATES[ind.state].rank > STATES[acc].rank ? ind.state : acc), 'operational');
  const plural = (n) => (n === 1 ? 'service' : 'services');
  let text = 'All systems operational';
  if (worst !== 'operational') {
    const parts = [];
    if (counts.degraded) parts.push(`${counts.degraded} ${plural(counts.degraded)} degraded`);
    if (counts.maintenance) parts.push(`${counts.maintenance} in maintenance`);
    text = parts.join(', ');
  }
  return { state: worst, tone: STATES[worst].tone, text, counts };
}

// Simulated round trip for the demo: base latency per service, worse when degraded.
export function simulatePing(baseMs, state, random = Math.random) {
  const missRate = { operational: 0.01, degraded: 0.15, maintenance: 0.7 }[state] ?? 0;
  if (random() < missRate) return null;
  const factor = state === 'operational' ? 1 : 5;
  return Math.round(baseMs * factor * (0.7 + random() * 0.6));
}

export const formatMs = (ms) => (ms === null ? 'n/a' : `${ms} ms`);

export function formatDuration(ms) {
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`;
}

const SERVICES = [
  { id: 'arm', name: 'Arm controller', detail: '3-link joint servo loop', baseMs: 12 },
  { id: 'vision', name: 'Vision pipeline', detail: 'Camera pose estimates', baseMs: 55 },
  { id: 'plc', name: 'Conveyor PLC link', detail: 'Part arrival signals', baseMs: 24 },
];

function mount(root) {
  const template = document.getElementById('fs-service-template');
  const list = root.querySelector('#fs-list');
  const summary = root.querySelector('#fs-summary');
  const summaryText = root.querySelector('#fs-summary-text');
  const live = root.querySelector('#fs-live');
  const autoBtn = root.querySelector('#fs-auto');
  let autoTimer = null;

  const say = (message) => {
    live.textContent = '';
    setTimeout(() => { live.textContent = message; }, 50);
  };

  const rows = SERVICES.map((service) => {
    const indicator = new RoboticsAutomataStatusIndicator({ name: service.name });
    const node = template.content.firstElementChild.cloneNode(true);
    const q = (sel) => node.querySelector(sel);
    const panelId = `fs-metrics-${service.id}`;
    const selectId = `fs-state-${service.id}`;
    q('.fs-name').textContent = service.name;
    q('.fs-detail').textContent = service.detail;
    const label = q('.fs-state-label');
    label.setAttribute('for', selectId);
    const which = document.createElement('span');
    which.className = 'fs-sr';
    which.textContent = ` of ${service.name}`;
    label.append(which);
    q('select').id = selectId;
    q('.fs-ping').setAttribute('aria-label', `Ping ${service.name}`);
    const toggle = q('.fs-toggle');
    const panel = q('.fs-metrics');
    panel.id = panelId;
    toggle.setAttribute('aria-controls', panelId);
    toggle.setAttribute('aria-label', `Uptime metrics for ${service.name}`);
    list.append(node);
    return { service, indicator, node, q, toggle, panel };
  });

  function renderRow(row) {
    const { indicator, node, q } = row;
    const stats = indicator.getUptimeStats();
    node.dataset.state = stats.state;
    q('.fs-pill-text').textContent = stats.label;
    q('select').value = stats.state;
    q('.fs-uptime').textContent = stats.uptimePercent === null ? 'No pings yet' : `${stats.uptimePercent.toFixed(1)}% uptime`;
    q('.fs-last').textContent = stats.lastPing ? (stats.lastPing.ok ? `last ${stats.lastPing.latencyMs} ms` : 'last ping timed out') : '';
    const values = {
      uptime: stats.uptimePercent === null ? 'No data' : `${stats.uptimePercent.toFixed(1)}%`,
      p50: formatMs(stats.p50Ms),
      p95: formatMs(stats.p95Ms),
      missed: `${stats.missed} of ${stats.counted}`,
      op: formatDuration(stats.timeInState.operational),
      deg: formatDuration(stats.timeInState.degraded),
      mnt: formatDuration(stats.timeInState.maintenance),
    };
    Object.entries(values).forEach(([key, value]) => { q(`[data-metric="${key}"]`).textContent = value; });
    // Latency strip, newest on the right. Purely visual; the numbers above say the same.
    q('.fs-strip').replaceChildren(...indicator.pings.slice(-24).map((p) => {
      const bar = document.createElement('span');
      bar.className = `fs-bar ${p.ok ? (p.slow ? 'is-slow' : 'is-ok') : 'is-miss'}`;
      bar.style.height = p.ok ? `${Math.max(12, Math.min(100, (p.latencyMs / 400) * 100))}%` : '100%';
      return bar;
    }));
  }

  function renderSummary() {
    const s = summarizeFleet(rows.map((r) => r.indicator));
    summary.dataset.state = s.state;
    // role="status" reads this out, so only touch it when the text changes.
    if (summaryText.textContent !== s.text) summaryText.textContent = s.text;
  }

  function ping(row, announce) {
    const entry = row.indicator.recordPing(simulatePing(row.service.baseMs, row.indicator.state));
    row.node.classList.remove('is-pinging');
    void row.node.offsetWidth;
    row.node.classList.add('is-pinging');
    renderRow(row);
    if (announce) say(`${row.service.name}: ${entry.ok ? `answered in ${entry.latencyMs} ms` : 'ping timed out'}`);
  }

  function setPanel(row, open, refocus = false) {
    row.panel.hidden = !open;
    row.toggle.setAttribute('aria-expanded', String(open));
    if (refocus) row.toggle.focus();
  }

  function setAuto(on) {
    clearInterval(autoTimer);
    autoTimer = on ? setInterval(() => rows.forEach((row) => ping(row, false)), 3000) : null;
    autoBtn.setAttribute('aria-pressed', String(on));
  }

  rows.forEach((row) => {
    row.q('select').addEventListener('change', (event) => {
      row.indicator.setStatus(event.target.value);
      renderRow(row);
      renderSummary();
    });
    row.q('.fs-ping').addEventListener('click', () => ping(row, true));
    row.toggle.addEventListener('click', () => setPanel(row, row.panel.hidden));
    row.node.addEventListener('keydown', (event) => {
      const fromMetrics = event.target === row.toggle || row.panel.contains(event.target);
      if (event.key === 'Escape' && !row.panel.hidden && fromMetrics) setPanel(row, false, true);
    });
    row.node.addEventListener('animationend', () => row.node.classList.remove('is-pinging'));
    renderRow(row);
  });

  root.querySelector('#fs-ping-all').addEventListener('click', () => {
    rows.forEach((row) => ping(row, false));
    const missed = rows.filter((row) => !row.indicator.pings.at(-1).ok).length;
    say(missed ? `Pinged all services, ${missed} timed out` : 'Pinged all services, all answered');
  });
  autoBtn.addEventListener('click', () => setAuto(autoBtn.getAttribute('aria-pressed') !== 'true'));
  document.addEventListener('visibilitychange', () => { if (document.hidden) setAuto(false); });
  // Keep the time-in-state figures moving while a panel is open.
  setInterval(() => rows.forEach((row) => { if (!row.panel.hidden) renderRow(row); }), 1000);

  renderSummary();
}

if (typeof document !== 'undefined') {
  const root = document.querySelector('[data-fleet-status]');
  if (root) mount(root);
}

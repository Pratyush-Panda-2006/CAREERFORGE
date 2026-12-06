// Quantum Forge simulator health: one status pill with a collapsible uptime tooltip and a simulated ping feed.
// Uptime here is time based (how long the backend spent in each state), and ping numbers come from the pings.
// QuantumForgeStatusIndicator takes its clock as an option so tests can move time by hand.

export const STATUS = {
  operational: { label: 'Operational', up: true },
  degraded: { label: 'Degraded', up: true },
  maintenance: { label: 'Maintenance', up: false },
};

const round1 = (value) => Math.round(value * 10) / 10;

export class QuantumForgeStatusIndicator {
  constructor({ state = 'operational', clock = () => Date.now(), maxPings = 50, onChange = () => {} } = {}) {
    if (!Object.hasOwn(STATUS, state)) throw new RangeError(`Unknown state "${state}"`);
    this.clock = clock;
    this.maxPings = Math.max(1, Math.floor(maxPings));
    this.onChange = onChange;
    this.state = state;
    this.periods = [{ state, start: clock(), end: null }];
    this.pings = [];
  }

  // Closes the current period and opens a new one. Returns false if the state is unchanged.
  setStatus(state) {
    const next = typeof state === 'string' ? state.trim().toLowerCase() : '';
    if (!Object.hasOwn(STATUS, next)) {
      throw new RangeError(`Unknown state "${state}". Expected operational, degraded or maintenance.`);
    }
    if (next === this.state) return false;
    const at = this.clock();
    this.periods[this.periods.length - 1].end = at;
    this.periods.push({ state: next, start: at, end: null });
    const previous = this.state;
    this.state = next;
    this.onChange({ state: next, previous, label: STATUS[next].label });
    return true;
  }

  // latencyMs: round trip in ms, or null when the ping timed out. Keeps the newest maxPings.
  recordPing(latencyMs) {
    if (latencyMs !== null && !(typeof latencyMs === 'number' && Number.isFinite(latencyMs) && latencyMs >= 0)) {
      throw new TypeError('latencyMs must be a finite number >= 0, or null for a timeout');
    }
    const ping = { at: this.clock(), state: this.state, latencyMs: latencyMs === null ? null : Math.round(latencyMs * 10) / 10 };
    this.pings.push(ping);
    if (this.pings.length > this.maxPings) this.pings.shift();
    return ping;
  }

  // Time in each state since the indicator started, the share of that time the backend was up
  // (degraded still counts as up, maintenance does not), and latency numbers from answered pings.
  getUptimeStats() {
    const now = this.clock();
    const time = { operational: 0, degraded: 0, maintenance: 0 };
    for (const period of this.periods) time[period.state] += Math.max(0, (period.end ?? now) - period.start);
    const observedMs = time.operational + time.degraded + time.maintenance;
    const upMs = time.operational + time.degraded;

    const answered = this.pings.filter((p) => p.latencyMs !== null).map((p) => p.latencyMs);
    const sorted = [...answered].sort((a, b) => a - b);
    let jitter = null;
    if (answered.length > 1) {
      let total = 0;
      for (let i = 1; i < answered.length; i += 1) total += Math.abs(answered[i] - answered[i - 1]);
      jitter = round1(total / (answered.length - 1));
    }

    return {
      state: this.state,
      label: STATUS[this.state].label,
      since: this.periods[this.periods.length - 1].start,
      observedMs,
      timeInState: time,
      uptimePercent: observedMs > 0 ? round1((upMs / observedMs) * 100) : null,
      pings: this.pings.length,
      timeouts: this.pings.length - answered.length,
      averageMs: answered.length ? round1(answered.reduce((a, b) => a + b, 0) / answered.length) : null,
      p95Ms: sorted.length ? sorted[Math.ceil(sorted.length * 0.95) - 1] : null,
      jitterMs: jitter,
      lastMs: this.pings.length ? this.pings[this.pings.length - 1].latencyMs : null,
    };
  }

  /** Returns true when the service is currently in the operational state. */
  isOperational() {
    return (this.state ?? this.status) === 'operational';
  }
}

// Demo pings, labelled as simulated on the page. Operational 12-30 ms, degraded 90-260 ms
// with 1 in 10 timing out, maintenance never answers.
export function simulatePing(state, random = Math.random) {
  if (state === 'maintenance') return null;
  if (state === 'degraded') return random() < 0.1 ? null : Math.round(90 + random() * 170);
  return Math.round(12 + random() * 18);
}

export function formatDuration(ms) {
  const total = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h) return `${h}h ${m}m`;
  if (m) return `${m}m ${s}s`;
  return `${s}s`;
}

function mount() {
  const $ = (id) => document.getElementById(id);
  const shell = $('status-shell');
  const pill = $('status-pill');
  const tip = $('uptime-tip');
  const live = $('status-live');
  const auto = $('auto-ping');
  const fmt = (value, unit = ' ms') => (value === null ? '--' : `${value}${unit}`);
  const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

  const indicator = new QuantumForgeStatusIndicator({
    onChange: ({ label }) => {
      live.textContent = '';
      setTimeout(() => { live.textContent = `Simulator backend is now ${label}.`; }, 60);
    },
  });

  function render() {
    const stats = indicator.getUptimeStats();
    shell.dataset.state = stats.state;
    $('pill-state').textContent = stats.label;
    $('uptime-inline').textContent = stats.uptimePercent === null ? 'Measuring uptime' : `${stats.uptimePercent.toFixed(1)}% uptime`;
    $('m-uptime').textContent = fmt(stats.uptimePercent === null ? null : stats.uptimePercent.toFixed(1), '%');
    $('m-avg').textContent = fmt(stats.averageMs);
    $('m-p95').textContent = fmt(stats.p95Ms);
    $('m-jitter').textContent = fmt(stats.jitterMs);
    $('m-timeouts').textContent = `${stats.timeouts} of ${stats.pings}`;
    $('m-since').textContent = `${stats.label} since ${clock(stats.since)}, watched for ${formatDuration(stats.observedMs)}.`;

    const split = $('state-split');
    for (const [state, ms] of Object.entries(stats.timeInState)) {
      split.querySelector(`[data-part="${state}"]`).style.flexGrow = String(ms);
      $(`t-${state}`).textContent = formatDuration(ms);
    }

    $('ping-log').replaceChildren(...indicator.pings.slice(-8).reverse().map((ping) => {
      const item = document.createElement('li');
      item.className = ping.latencyMs === null ? 'timeout' : ping.state;
      const time = document.createElement('time');
      time.dateTime = new Date(ping.at).toISOString();
      time.textContent = clock(ping.at);
      const value = document.createElement('span');
      value.textContent = ping.latencyMs === null ? 'No answer' : `${ping.latencyMs} ms`;
      item.append(time, ' ', value);
      return item;
    }));
  }

  const ping = () => {
    indicator.recordPing(simulatePing(indicator.state));
    render();
  };

  pill.addEventListener('click', () => {
    const open = pill.getAttribute('aria-expanded') !== 'true';
    pill.setAttribute('aria-expanded', String(open));
    tip.hidden = !open;
    if (open) render();
  });
  shell.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !tip.hidden) {
      pill.setAttribute('aria-expanded', 'false');
      tip.hidden = true;
      pill.focus();
    }
  });
  document.querySelectorAll('input[name="sim-state"]').forEach((radio) => {
    radio.addEventListener('change', () => {
      if (!radio.checked) return;
      indicator.setStatus(radio.value);
      ping();
    });
  });
  $('send-ping').addEventListener('click', ping);

  let timer = null;
  const syncAuto = () => {
    clearInterval(timer);
    timer = auto.checked && !document.hidden ? setInterval(ping, 2000) : null;
  };
  auto.addEventListener('change', syncAuto);
  document.addEventListener('visibilitychange', syncAuto);

  for (let i = 0; i < 6; i += 1) indicator.recordPing(simulatePing(indicator.state));
  render();
  syncAuto();
}

if (typeof document !== 'undefined') mount();

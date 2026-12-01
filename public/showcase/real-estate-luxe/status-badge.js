// Service status pill for the Vanguard Estates viewing scheduler.
// This is a showcase page, so the pings are simulated in the browser. No server is contacted.

export const STATES = {
  operational: { label: 'Operational', lamp: 'green', phrase: 'is operational' },
  degraded: { label: 'Degraded', lamp: 'amber', phrase: 'is degraded, replies are slow' },
  maintenance: { label: 'Maintenance', lamp: 'red', phrase: 'is down for maintenance' },
};

const round1 = (value) => Math.round(value * 10) / 10;

export class RealEstateLuxeStatusIndicator {
  constructor({ service = 'Private viewing scheduler', state = 'operational', keep = 30, now = () => Date.now() } = {}) {
    this.service = service;
    this.keep = keep;
    this.now = now;
    this.pings = [];
    this.state = 'operational';
    this.setStatus(state);
  }

  // Returns true when the state actually changed.
  setStatus(state) {
    if (!Object.hasOwn(STATES, state)) {
      throw new RangeError(`Unknown status "${state}". Use ${Object.keys(STATES).join(', ')}.`);
    }
    const changed = state !== this.state || !this.since;
    if (changed) {
      this.state = state;
      this.since = this.now();
    }
    return changed;
  }

  // A number is a reply time in ms. null means the ping got no reply.
  // Pings during maintenance are kept in the log but left out of the uptime figure,
  // the same way planned downtime is usually left out of an SLA.
  recordPing(latencyMs) {
    const failed = latencyMs === null;
    if (!failed && (typeof latencyMs !== 'number' || !Number.isFinite(latencyMs) || latencyMs < 0)) {
      throw new TypeError('latencyMs must be a number of milliseconds (0 or more) or null for no reply.');
    }
    const ping = {
      ok: !failed,
      latencyMs: failed ? null : Math.round(latencyMs),
      planned: this.state === 'maintenance',
      at: this.now(),
    };
    this.pings = [...this.pings, ping].slice(-this.keep);
    return ping;
  }

  getUptimeStats() {
    const counted = this.pings.filter((ping) => !ping.planned);
    const replies = counted.filter((ping) => ping.ok).map((ping) => ping.latencyMs);
    const last = this.pings[this.pings.length - 1] ?? null;
    return {
      state: this.state,
      label: STATES[this.state].label,
      checks: counted.length,
      planned: this.pings.length - counted.length,
      failed: counted.length - replies.length,
      uptimePercent: counted.length ? round1((replies.length / counted.length) * 100) : null,
      averageMs: replies.length ? Math.round(replies.reduce((sum, ms) => sum + ms, 0) / replies.length) : null,
      fastestMs: replies.length ? Math.min(...replies) : null,
      slowestMs: replies.length ? Math.max(...replies) : null,
      lastPing: last,
    };
  }
}

// Made-up reply times that look like each state. `random` is injectable for tests.
export function simulateLatency(state, random = Math.random) {
  if (state === 'maintenance') return null;
  if (state === 'degraded') return random() < 0.15 ? null : 450 + Math.round(random() * 850);
  return 60 + Math.round(random() * 120);
}

const formatMs = (ms) => (ms === null ? 'n/a' : `${ms} ms`);

function mount(doc, indicator) {
  const $ = (id) => doc.getElementById(id);
  const card = $('status-card');
  const pill = $('status-pill');
  const stateText = $('status-text');
  const panel = $('uptime-panel');
  const announcer = $('status-announcer');
  const log = $('ping-log');
  const auto = $('auto-ping');
  const stateButtons = [...doc.querySelectorAll('[data-state]')];
  const time = (at) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  let timer = null;

  function render() {
    const stats = indicator.getUptimeStats();
    card.dataset.lamp = STATES[stats.state].lamp;
    stateText.textContent = stats.label;
    stateButtons.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.state === stats.state)));

    $('stat-uptime').textContent = stats.uptimePercent === null ? 'No checks yet' : `${stats.uptimePercent.toFixed(1)}%`;
    $('stat-average').textContent = formatMs(stats.averageMs);
    $('stat-range').textContent = stats.fastestMs === null ? 'n/a' : `${stats.fastestMs} to ${stats.slowestMs} ms`;
    $('stat-checks').textContent = `${stats.checks} counted, ${stats.failed} without reply`
      + (stats.planned ? `, ${stats.planned} during maintenance (not counted)` : '');
    $('stat-since').textContent = time(indicator.since);

    log.replaceChildren(...[...indicator.pings].reverse().slice(0, 8).map((ping) => {
      const item = doc.createElement('li');
      item.className = ping.ok ? 'ok' : 'miss';
      const when = doc.createElement('span');
      when.className = 'log-time';
      when.textContent = time(ping.at);
      const what = doc.createElement('span');
      what.textContent = ping.ok ? `${ping.latencyMs} ms` : 'No reply';
      if (ping.planned) what.textContent += ' (maintenance)';
      item.append(when, what);
      return item;
    }));
    $('log-empty').hidden = indicator.pings.length > 0;
  }

  function ping() {
    indicator.recordPing(simulateLatency(indicator.state));
    render();
  }

  function setPanel(open) {
    pill.setAttribute('aria-expanded', String(open));
    panel.hidden = !open;
  }

  pill.addEventListener('click', () => setPanel(pill.getAttribute('aria-expanded') !== 'true'));
  doc.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !panel.hidden) {
      setPanel(false);
      pill.focus();
    }
  });
  doc.addEventListener('click', (event) => {
    if (!panel.hidden && !panel.contains(event.target) && !pill.contains(event.target)) setPanel(false);
  });

  stateButtons.forEach((button) => button.addEventListener('click', () => {
    if (indicator.setStatus(button.dataset.state)) {
      announcer.textContent = `${indicator.service} ${STATES[indicator.state].phrase}.`;
      ping();
    }
  }));
  $('ping-now').addEventListener('click', ping);

  function schedule() {
    clearInterval(timer);
    timer = auto.checked && !doc.hidden ? setInterval(ping, 5000) : null;
  }
  auto.addEventListener('change', schedule);
  doc.addEventListener('visibilitychange', schedule);

  ping();
  schedule();
}

if (typeof document !== 'undefined') {
  mount(document, new RealEstateLuxeStatusIndicator());
}

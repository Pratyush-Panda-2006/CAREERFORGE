// Health pill and heartbeat for the YIELD MATRIX pool price oracle.
// The pings on the demo page are simulated in the browser, nothing goes over the network.

export const STATES = {
  operational: { label: 'Operational', lamp: 'green', note: 'Price feeds and APY snapshots are updating on time.' },
  degraded: { label: 'Degraded', lamp: 'amber', note: 'Feeds are slow or some pings fail. APY numbers may lag a few blocks.' },
  maintenance: { label: 'Maintenance', lamp: 'red', note: 'Planned upgrade. Pings are paused and do not count against uptime.' },
};

// Latency profile used by the demo page for each state. `fail` is the share of pings that time out.
const PROFILES = {
  operational: { fail: 0.02, min: 60, spread: 120 },
  degraded: { fail: 0.2, min: 400, spread: 1000 },
};

// Returns a fake round trip in ms for the given state, or null for a timed out ping.
// Maintenance returns undefined because no ping is sent at all.
export function simulateLatency(state, random = Math.random) {
  const profile = PROFILES[state];
  if (!profile) return undefined;
  if (random() < profile.fail) return null;
  return Math.round(profile.min + random() * profile.spread);
}

export class DefiYieldMatrixStatusIndicator {
  constructor({ service = 'Pool price oracle', state = 'operational', windowSize = 30, slowMs = 800, now = () => Date.now() } = {}) {
    this.service = service;
    this.windowSize = windowSize;
    this.slowMs = slowMs;
    this.now = now;
    this.pings = [];
    this.state = 'operational';
    this.setStatus(state);
  }

  // Accepts any casing of a known state. Unknown states throw so a typo can't hide a real outage.
  setStatus(state) {
    const key = String(state ?? '').trim().toLowerCase();
    if (!Object.hasOwn(STATES, key)) throw new RangeError(`Unknown status "${state}"`);
    if (key !== this.state || this.since === undefined) this.since = this.now();
    this.state = key;
    return key;
  }

  getStatus() {
    return { key: this.state, ...STATES[this.state], since: this.since };
  }

  // A finite latency of 0 or more is a reply. Anything else (null, NaN, negative, Infinity) is a failed ping.
  // During maintenance nothing is recorded and null is returned.
  recordPing(latencyMs) {
    if (this.state === 'maintenance') return null;
    const value = typeof latencyMs === 'number' ? latencyMs : Number.NaN;
    const ok = Number.isFinite(value) && value >= 0;
    const entry = { at: this.now(), ok, latencyMs: ok ? Math.round(value) : null };
    this.pings = [...this.pings, entry].slice(-this.windowSize);
    return entry;
  }

  // Uptime is the share of answered pings in the window, to two decimals. Null fields mean there is no data yet.
  getUptimeStats() {
    const total = this.pings.length;
    const replies = this.pings.filter((ping) => ping.ok).map((ping) => ping.latencyMs);
    const last = this.pings[total - 1];
    return {
      total,
      successful: replies.length,
      failed: total - replies.length,
      uptimePercent: total ? Math.round((replies.length / total) * 10000) / 100 : null,
      averageLatencyMs: replies.length ? Math.round(replies.reduce((sum, ms) => sum + ms, 0) / replies.length) : null,
      maxLatencyMs: replies.length ? Math.max(...replies) : null,
      lastLatencyMs: last ? last.latencyMs : null,
      lastOk: last ? last.ok : null,
      slow: replies.filter((ms) => ms > this.slowMs).length,
    };
  }

  reset() {
    this.pings = [];
  }
}

if (typeof document !== 'undefined') {
  const $ = (id) => document.getElementById(id);
  const indicator = new DefiYieldMatrixStatusIndicator();
  const toggle = $('metrics-toggle');
  const panel = $('metrics');
  const auto = $('auto');
  let timer = null;

  const ms = (value) => (value === null ? 'No data' : `${value} ms`);

  const renderState = () => {
    const status = indicator.getStatus();
    $('pill').dataset.state = status.key;
    $('pill-text').textContent = status.label;
    $('state-note').textContent = status.note;
    document.querySelectorAll('[data-set-state]').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.setState === status.key));
    });
  };

  const renderStats = () => {
    const stats = indicator.getUptimeStats();
    const uptime = stats.uptimePercent === null ? 'No pings yet' : `${stats.uptimePercent.toFixed(1)}%`;
    $('uptime-short').textContent = uptime;
    $('m-uptime').textContent = uptime;
    $('m-total').textContent = String(stats.total);
    $('m-failed').textContent = String(stats.failed);
    $('m-avg').textContent = ms(stats.averageLatencyMs);
    $('m-max').textContent = ms(stats.maxLatencyMs);
    $('m-last').textContent = stats.lastOk === false ? 'Timed out' : ms(stats.lastLatencyMs);

    const bars = indicator.pings.map((ping) => {
      const bar = document.createElement('span');
      bar.className = ping.ok ? (ping.latencyMs > indicator.slowMs ? 'slow' : 'ok') : 'fail';
      bar.style.height = `${ping.ok ? Math.max(8, Math.min(100, ping.latencyMs / 14)) : 100}%`;
      return bar;
    });
    $('spark').replaceChildren(...bars);
  };

  // Manual pings are announced, timed pings only update the numbers so a screen reader is not flooded.
  const ping = (announce) => {
    if (indicator.state === 'maintenance') {
      if (announce) $('ping-result').textContent = 'Pings are paused during maintenance.';
      return;
    }
    const entry = indicator.recordPing(simulateLatency(indicator.state));
    renderStats();
    if (announce) $('ping-result').textContent = entry.ok ? `Reply in ${entry.latencyMs} ms.` : 'Ping timed out.';
  };

  const setOpen = (open) => {
    toggle.setAttribute('aria-expanded', String(open));
    panel.hidden = !open;
  };

  document.querySelectorAll('[data-set-state]').forEach((button) => {
    button.addEventListener('click', () => {
      indicator.setStatus(button.dataset.setState);
      renderState();
    });
  });

  $('ping').addEventListener('click', () => ping(true));

  auto.addEventListener('click', () => {
    const on = auto.getAttribute('aria-pressed') !== 'true';
    auto.setAttribute('aria-pressed', String(on));
    clearInterval(timer);
    timer = on ? setInterval(() => ping(false), 3000) : null;
    $('ping-result').textContent = on ? 'Auto ping on, every 3 seconds.' : 'Auto ping off.';
  });

  $('reset').addEventListener('click', () => {
    indicator.reset();
    renderStats();
    $('ping-result').textContent = 'Ping history cleared.';
  });

  toggle.addEventListener('click', () => setOpen(panel.hidden));

  [toggle, panel].forEach((el) => el.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !panel.hidden) {
      setOpen(false);
      toggle.focus();
    }
  }));

  $('service-name').textContent = indicator.service;
  renderState();
  renderStats();
}

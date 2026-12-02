// Service health pill for Lumière Bistro's online ordering. The indicator class keeps the
// current state and a rolling window of pings and works out the uptime numbers. It has no
// DOM code. The page only simulates pings in the browser; nothing is sent over the network.

export const STATES = {
  operational: { label: 'Operational', tone: 'green', note: 'Orders are going through normally.' },
  degraded: { label: 'Degraded', tone: 'amber', note: 'Orders still work but responses are slow and some fail.' },
  maintenance: { label: 'Maintenance', tone: 'red', note: 'Ordering is paused for planned maintenance. Pings are paused too.' },
};

const round1 = (value) => Math.round(value * 10) / 10;

export class CulinaryBistroStatusIndicator {
  constructor({ service = 'Online ordering', windowSize = 20, timeoutMs = 1500, now = () => Date.now() } = {}) {
    this.service = service;
    this.windowSize = Math.max(1, Math.floor(windowSize));
    this.timeoutMs = timeoutMs;
    this.now = now;
    this.state = 'operational';
    this.changedAt = now();
    this.pings = [];
  }

  // Switches to one of STATES. Unknown names throw so a typo can't show a blank badge.
  setStatus(state) {
    const key = String(state ?? '').toLowerCase();
    if (!Object.hasOwn(STATES, key)) {
      throw new RangeError(`Unknown status "${state}". Use ${Object.keys(STATES).join(', ')}.`);
    }
    if (key !== this.state) {
      this.state = key;
      this.changedAt = this.now();
    }
    return this.getStatus();
  }

  getStatus() {
    return { state: this.state, ...STATES[this.state], service: this.service, changedAt: this.changedAt };
  }

  // Stores one heartbeat. A finite latency within the timeout counts as up; null, NaN,
  // negative or anything over the timeout counts as a failed ping. Old pings fall out
  // of the window.
  recordPing(latencyMs) {
    const value = Number(latencyMs);
    const ok = latencyMs !== null && latencyMs !== undefined && Number.isFinite(value)
      && value >= 0 && value <= this.timeoutMs;
    const ping = { ok, latencyMs: ok ? Math.round(value) : null, at: this.now() };
    this.pings.push(ping);
    if (this.pings.length > this.windowSize) this.pings.splice(0, this.pings.length - this.windowSize);
    return { ...ping };
  }

  getUptimeStats() {
    const total = this.pings.length;
    const good = this.pings.filter((ping) => ping.ok);
    const latencies = good.map((ping) => ping.latencyMs);
    const last = this.pings[total - 1] || null;
    return {
      total,
      successful: good.length,
      failed: total - good.length,
      // No pings yet means no data, not 100 percent.
      uptimePercent: total ? round1((good.length / total) * 100) : null,
      avgLatencyMs: latencies.length ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length) : null,
      maxLatencyMs: latencies.length ? Math.max(...latencies) : null,
      lastPing: last ? { ...last } : null,
      windowSize: this.windowSize,
    };
  }

  getPings() {
    return this.pings.map((ping) => ({ ...ping }));
  }
}

// Made-up latency for the demo, shaped by the current state. Returns null for a timeout.
// Pass your own random() to get repeatable values.
export function simulatePing(state, random = Math.random) {
  if (state === 'maintenance') return null;
  if (state === 'degraded') {
    if (random() < 0.2) return null;
    return Math.round(380 + random() * 700);
  }
  if (random() < 0.03) return null;
  return Math.round(45 + random() * 130);
}

export function formatAgo(ms) {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 5) return 'just now';
  if (seconds < 60) return `${seconds} s ago`;
  return `${Math.round(seconds / 60)} min ago`;
}

export function mountStatusBadge(doc, indicator, { intervalMs = 3000 } = {}) {
  const card = doc.getElementById('status-card');
  const pillLabel = doc.getElementById('pill-label');
  const pillUptime = doc.getElementById('pill-uptime');
  const stateNote = doc.getElementById('state-note');
  const toggle = doc.getElementById('metrics-toggle');
  const panel = doc.getElementById('metrics');
  const fields = {
    uptime: doc.getElementById('m-uptime'),
    counts: doc.getElementById('m-counts'),
    avg: doc.getElementById('m-avg'),
    last: doc.getElementById('m-last'),
  };
  const bars = doc.getElementById('ping-bars');
  const pingBtn = doc.getElementById('ping-now');
  const autoBtn = doc.getElementById('auto-ping');
  const radios = [...doc.querySelectorAll('input[name="state"]')];
  let timer = null;

  function render() {
    const status = indicator.getStatus();
    const stats = indicator.getUptimeStats();
    card.dataset.state = status.state;
    // pillLabel sits in a role="status" region, so only touch it when the state really
    // changes. That way the regular refresh doesn't make screen readers repeat it.
    if (pillLabel.textContent !== status.label) pillLabel.textContent = status.label;
    stateNote.textContent = status.note;
    pillUptime.textContent = stats.uptimePercent === null ? 'no pings yet' : `${stats.uptimePercent}% up`;

    fields.uptime.textContent = stats.uptimePercent === null ? 'No pings yet' : `${stats.uptimePercent}% of the last ${stats.total} pings`;
    fields.counts.textContent = `${stats.successful} ok, ${stats.failed} failed`;
    fields.avg.textContent = stats.avgLatencyMs === null ? 'n/a' : `${stats.avgLatencyMs} ms (slowest ${stats.maxLatencyMs} ms)`;
    fields.last.textContent = !stats.lastPing ? 'n/a'
      : `${stats.lastPing.ok ? `${stats.lastPing.latencyMs} ms` : 'timed out'}, ${formatAgo(Date.now() - stats.lastPing.at)}`;

    const pings = indicator.getPings();
    bars.replaceChildren(...pings.map((ping) => {
      const bar = doc.createElement('span');
      bar.className = ping.ok ? 'bar' : 'bar bar-fail';
      bar.style.setProperty('--h', ping.ok ? Math.min(1, ping.latencyMs / indicator.timeoutMs).toFixed(3) : '1');
      return bar;
    }));
    bars.setAttribute('aria-label', pings.length
      ? `Last ${pings.length} pings: ${stats.successful} ok, ${stats.failed} failed`
      : 'No pings yet');

    const paused = status.state === 'maintenance';
    pingBtn.disabled = paused;
    autoBtn.disabled = paused;
  }

  function ping() {
    if (indicator.state === 'maintenance') return;
    indicator.recordPing(simulatePing(indicator.state));
    render();
  }

  function setAuto(on) {
    autoBtn.setAttribute('aria-pressed', String(on));
    clearInterval(timer);
    timer = on ? setInterval(ping, intervalMs) : null;
  }

  function openMetrics(open) {
    toggle.setAttribute('aria-expanded', String(open));
    panel.hidden = !open;
  }

  radios.forEach((radio) => radio.addEventListener('change', () => {
    if (!radio.checked) return;
    indicator.setStatus(radio.value);
    render();
  }));
  pingBtn.addEventListener('click', ping);
  autoBtn.addEventListener('click', () => setAuto(autoBtn.getAttribute('aria-pressed') !== 'true'));
  toggle.addEventListener('click', () => openMetrics(panel.hidden));
  // Escape closes the details from anywhere on the page, like a tooltip.
  doc.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || panel.hidden) return;
    openMetrics(false);
    if (card.contains(doc.activeElement)) toggle.focus();
  });

  // A few pings up front so the numbers are not empty on first load.
  for (let i = 0; i < 5; i += 1) indicator.recordPing(simulatePing(indicator.state));
  render();
  setAuto(true);
  // Keeps "last ping ... ago" fresh while auto ping is off.
  setInterval(render, 5000);
  return { render, ping, setAuto };
}

if (typeof document !== 'undefined') {
  mountStatusBadge(document, new CulinaryBistroStatusIndicator());
}

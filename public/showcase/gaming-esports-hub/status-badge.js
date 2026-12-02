// Vortex Arena service status: a colour + text status pill per service, a ping history and uptime numbers.
// GamingEsportsHubStatusIndicator has no DOM code. The pings on this page are simulated, not measured.

export const STATES = {
  operational: { label: 'Operational', tone: 'green' },
  degraded: { label: 'Degraded', tone: 'amber' },
  maintenance: { label: 'Maintenance', tone: 'red' },
};
const SEVERITY = ['operational', 'degraded', 'maintenance'];

export class GamingEsportsHubStatusIndicator {
  constructor({ service = 'Service', state = 'operational', maxSamples = 60, now = () => Date.now(), onChange = () => {} } = {}) {
    if (!Object.hasOwn(STATES, state)) throw new RangeError(`Unknown status "${state}"`);
    this.service = service;
    this.state = state;
    this.maxSamples = Math.max(1, Math.floor(maxSamples));
    this.now = now;
    this.onChange = onChange;
    this.since = now();
    this.samples = [];
  }

  // Accepts any casing. Returns false when the state did not change, so callers can skip announcing it.
  setStatus(state) {
    const next = String(state ?? '').trim().toLowerCase();
    if (!Object.hasOwn(STATES, next)) {
      throw new RangeError(`Unknown status "${state}". Use operational, degraded or maintenance.`);
    }
    if (next === this.state) return false;
    const previous = this.state;
    this.state = next;
    this.since = this.now();
    this.onChange({ service: this.service, state: next, previous, label: STATES[next].label });
    return true;
  }

  // latencyMs is the round trip in ms, or null for a ping that got no answer.
  // Only the newest maxSamples pings are kept.
  recordPing(latencyMs) {
    const lost = latencyMs === null;
    if (!lost && (typeof latencyMs !== 'number' || !Number.isFinite(latencyMs) || latencyMs < 0)) {
      throw new TypeError('latencyMs must be a number of 0 or more, or null for a lost ping');
    }
    const sample = { at: this.now(), latencyMs: lost ? null : Math.round(latencyMs), ok: !lost, state: this.state };
    this.samples.push(sample);
    if (this.samples.length > this.maxSamples) this.samples.splice(0, this.samples.length - this.maxSamples);
    return sample;
  }

  // A ping counts towards uptime when it was answered and the service was not in maintenance.
  // Latency numbers only use answered pings. With no pings yet the numbers are null, not a made-up 100%.
  getUptimeStats() {
    const total = this.samples.length;
    const latencies = this.samples.filter((s) => s.ok).map((s) => s.latencyMs);
    const up = this.samples.filter((s) => s.ok && s.state !== 'maintenance').length;
    const sum = latencies.reduce((acc, value) => acc + value, 0);
    return {
      service: this.service,
      state: this.state,
      label: STATES[this.state].label,
      since: this.since,
      samples: total,
      up,
      lost: total - latencies.length,
      uptimePercent: total ? Math.round((up / total) * 1000) / 10 : null,
      avgLatencyMs: latencies.length ? Math.round(sum / latencies.length) : null,
      minLatencyMs: latencies.length ? Math.min(...latencies) : null,
      maxLatencyMs: latencies.length ? Math.max(...latencies) : null,
      lastLatencyMs: total ? this.samples[total - 1].latencyMs : null,
    };
  }
}

// Demo ping generator. Healthy: 18-45 ms. Degraded: 140-380 ms and 15% of pings lost. Maintenance: no answer.
export function simulateLatency(state, random = Math.random) {
  if (state === 'maintenance') return null;
  if (state === 'degraded') return random() < 0.15 ? null : Math.round(140 + random() * 240);
  return Math.round(18 + random() * 27);
}

// The worst state across services, for the summary line at the top.
export function overallStatus(states) {
  return states.reduce((worst, state) => (SEVERITY.indexOf(state) > SEVERITY.indexOf(worst) ? state : worst), 'operational');
}

const SERVICES = [
  { id: 'match', name: 'Match servers', detail: 'Game servers for ranked and scrim lobbies.', state: 'operational' },
  { id: 'stream', name: 'Live stream relay', detail: 'Relay behind the Watch Live player.', state: 'degraded' },
  { id: 'queue', name: 'Ranked matchmaking', detail: 'Queue and team balancing for ranked play.', state: 'operational' },
];
const AUTO_PING_MS = 3000;
const HISTORY_BARS = 20;

function mount() {
  const grid = document.getElementById('service-grid');
  const template = document.getElementById('service-template');
  const overall = document.getElementById('overall');
  const announcer = document.getElementById('status-announcer');
  const autoToggle = document.getElementById('auto-ping');
  if (!grid || !template) return;

  const time = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const ms = (value) => (value === null ? '--' : `${value} ms`);
  const announce = (message) => {
    announcer.textContent = '';
    setTimeout(() => { announcer.textContent = message; }, 60);
  };

  const cards = SERVICES.map((service) => {
    const node = template.content.firstElementChild.cloneNode(true);
    const q = (selector) => node.querySelector(selector);
    const panelId = `metrics-${service.id}`;
    const selectId = `simulate-${service.id}`;
    q('.service-name').textContent = service.name;
    q('.service-detail').textContent = service.detail;
    q('.status-pill').setAttribute('aria-controls', panelId);
    q('.metrics').id = panelId;
    q('.metrics').setAttribute('aria-label', `${service.name} uptime metrics`);
    q('.simulate-label').htmlFor = selectId;
    q('.simulate').id = selectId;
    q('.ping-now .sr-only').textContent = ` ${service.name}`;

    const indicator = new GamingEsportsHubStatusIndicator({
      service: service.name,
      state: service.state,
      onChange: ({ service: name, label }) => announce(`${name} is now ${label}.`),
    });
    q('.simulate').value = service.state;
    return { node, q, indicator };
  });

  function render(card) {
    const { node, q, indicator } = card;
    const stats = indicator.getUptimeStats();
    node.dataset.state = stats.state;
    q('.state-label').textContent = stats.label;
    q('.stat-uptime').textContent = stats.uptimePercent === null ? 'No pings yet' : `${stats.uptimePercent.toFixed(1)}%`;
    q('.stat-avg').textContent = ms(stats.avgLatencyMs);
    q('.stat-last').textContent = stats.samples ? (stats.lastLatencyMs === null ? 'No answer' : `${stats.lastLatencyMs} ms`) : '--';
    q('.stat-range').textContent = stats.minLatencyMs === null ? '--' : `${stats.minLatencyMs} to ${stats.maxLatencyMs} ms`;
    q('.stat-lost').textContent = `${stats.lost} of ${stats.samples}`;
    q('.since').textContent = `${stats.label} since ${time(stats.since)}`;
    q('.history').replaceChildren(...indicator.samples.slice(-HISTORY_BARS).map((sample) => {
      const bar = document.createElement('span');
      bar.className = sample.ok ? `bar ${sample.state}` : 'bar lost';
      // Log scale so a 30 ms ping and a 300 ms ping both stay visible.
      const height = sample.ok ? Math.min(100, Math.max(12, (Math.log10(Math.max(sample.latencyMs, 10)) - 1) * 62)) : 100;
      bar.style.height = `${height}%`;
      return bar;
    }));
  }

  function renderOverall() {
    const states = cards.map((card) => card.indicator.state);
    const worst = overallStatus(states);
    const affected = cards.filter((card) => card.indicator.state === worst).map((card) => card.indicator.service);
    overall.dataset.state = worst;
    overall.querySelector('.overall-text').textContent = worst === 'operational'
      ? 'All systems operational'
      : `${STATES[worst].label}: ${affected.join(', ')}`;
  }

  function ping(card) {
    card.indicator.recordPing(simulateLatency(card.indicator.state));
    render(card);
  }

  for (const card of cards) {
    const { node, q, indicator } = card;
    const pill = q('.status-pill');
    const panel = q('.metrics');
    const setOpen = (open) => {
      pill.setAttribute('aria-expanded', String(open));
      panel.hidden = !open;
    };
    pill.addEventListener('click', () => setOpen(pill.getAttribute('aria-expanded') !== 'true'));
    node.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !panel.hidden) {
        setOpen(false);
        pill.focus();
      }
    });
    q('.simulate').addEventListener('change', (event) => {
      indicator.setStatus(event.target.value);
      ping(card);
      renderOverall();
    });
    q('.ping-now').addEventListener('click', () => ping(card));
    for (let i = 0; i < 12; i++) indicator.recordPing(simulateLatency(indicator.state));
    render(card);
    grid.append(node);
  }
  renderOverall();

  let timer = null;
  const syncAuto = () => {
    clearInterval(timer);
    timer = null;
    if (autoToggle.checked && !document.hidden) timer = setInterval(() => cards.forEach(ping), AUTO_PING_MS);
  };
  autoToggle.addEventListener('change', syncAuto);
  document.addEventListener('visibilitychange', syncAuto);
  document.getElementById('ping-all').addEventListener('click', () => cards.forEach(ping));
  syncAuto();
}

if (typeof document !== 'undefined') mount();

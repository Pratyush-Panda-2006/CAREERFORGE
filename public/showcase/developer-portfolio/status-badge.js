// DevCraft status pills: a colour-coded status lamp per service, a heartbeat of recent pings and
// an uptime panel. Pings on this page are simulated in the browser; the class itself only keeps
// the state and the ping window, so it runs in Node for the tests.

export const STATUS_STATES = {
  operational: { label: 'Operational', lamp: 'green' },
  degraded: { label: 'Degraded', lamp: 'amber' },
  outage: { label: 'Outage', lamp: 'red' },
  maintenance: { label: 'Maintenance', lamp: 'blue' },
};

export const SLOW_MS = 300;
export const PING_WINDOW = 50;

export class DeveloperPortfolioStatusIndicator {
  constructor({
    name = 'service',
    state = 'operational',
    windowSize = PING_WINDOW,
    slowMs = SLOW_MS,
    now = () => Date.now(),
  } = {}) {
    this.name = name;
    this.windowSize = windowSize;
    this.slowMs = slowMs;
    this.now = now;
    this.pings = [];
    this.state = STATUS_STATES[state] ? state : 'operational';
    this.changedAt = now();
  }

  get label() {
    return STATUS_STATES[this.state].label;
  }

  // Switches to one of the STATUS_STATES keys (case does not matter).
  // Returns false and keeps the current state for anything else.
  setStatus(state) {
    const key = String(state ?? '').trim().toLowerCase();
    if (!Object.hasOwn(STATUS_STATES, key)) return false;
    if (key !== this.state) {
      this.state = key;
      this.changedAt = this.now();
    }
    return true;
  }

  // Adds one ping to the rolling window. A finite latency of 0 or more is a reply; null, a
  // negative or a non-numeric value is a failed ping (timeout). While the service is in
  // maintenance, pings are not recorded, so planned downtime does not count against uptime.
  recordPing(latencyMs) {
    if (this.state === 'maintenance') return null;
    const value = latencyMs === null ? Number.NaN : Number(latencyMs);
    const ok = Number.isFinite(value) && value >= 0;
    const ping = {
      at: this.now(),
      ok,
      latency: ok ? Math.round(value) : null,
      slow: ok && value > this.slowMs,
    };
    this.pings.push(ping);
    if (this.pings.length > this.windowSize) this.pings.splice(0, this.pings.length - this.windowSize);
    return ping;
  }

  // Uptime is the share of replied pings in the window, to two decimals (null before the first
  // ping). Latency numbers only use pings that got a reply; p95 is the nearest-rank value.
  getUptimeStats() {
    const total = this.pings.length;
    const replies = this.pings.filter((ping) => ping.ok);
    const latencies = replies.map((ping) => ping.latency).sort((a, b) => a - b);
    const sum = latencies.reduce((acc, ms) => acc + ms, 0);
    const last = this.pings.at(-1) ?? null;
    return {
      total,
      ok: replies.length,
      failed: total - replies.length,
      slow: replies.filter((ping) => ping.slow).length,
      uptime: total ? Math.round((replies.length / total) * 10000) / 100 : null,
      avgLatency: latencies.length ? Math.round(sum / latencies.length) : null,
      p95Latency: latencies.length ? latencies[Math.ceil(latencies.length * 0.95) - 1] : null,
      lastLatency: last?.latency ?? null,
      lastOk: last ? last.ok : null,
    };
  }
}

// ---- Page wiring (browser only) ----

const SERVICES = [
  { id: 'router', name: 'hyper-mesh-router', about: 'HTTP/3 load balancer demo', state: 'operational' },
  { id: 'daemon', name: 'wasm-container-daemon', about: 'WASM runtime playground', state: 'degraded' },
  { id: 'blog', name: 'kernel-box blog', about: 'Articles and deep-dives', state: 'operational' },
];

// Made-up latencies per state, so each state looks different in the heartbeat.
function simulatedLatency(state) {
  const r = Math.random();
  if (state === 'outage') return null;
  if (state === 'degraded') return r < 0.15 ? null : 220 + Math.round(Math.random() * 600);
  return r < 0.02 ? null : 18 + Math.round(Math.random() * 60);
}

const fmt = (value, unit = '') => (value === null ? '--' : `${value}${unit}`);
const AUTO_MS = 3000;
const BEATS = 20;

if (typeof document !== 'undefined') {
  const list = document.getElementById('sb-list');
  const template = document.getElementById('sb-card-template');
  const announcer = document.getElementById('sb-announcer');
  const autoButton = document.getElementById('sb-auto');
  const pingAllButton = document.getElementById('sb-ping-all');
  const cards = [];

  const render = ({ indicator, root, els }) => {
    const stats = indicator.getUptimeStats();
    root.dataset.state = indicator.state;
    els.state.textContent = indicator.label;
    els.uptime.textContent = indicator.state === 'maintenance' && !stats.total ? 'paused' : fmt(stats.uptime, '%');
    els.uptimeBig.textContent = fmt(stats.uptime, '%');
    els.avg.textContent = fmt(stats.avgLatency, ' ms');
    els.p95.textContent = fmt(stats.p95Latency, ' ms');
    els.last.textContent = stats.lastOk === false ? 'timed out' : fmt(stats.lastLatency, ' ms');
    els.count.textContent = `${stats.ok} of ${stats.total}`;
    els.beats.replaceChildren(...indicator.pings.slice(-BEATS).map((ping) => {
      const beat = document.createElement('span');
      beat.className = `sb-beat ${ping.ok ? (ping.slow ? 'is-slow' : 'is-ok') : 'is-failed'}`;
      return beat;
    }));
    const recent = indicator.pings.slice(-BEATS);
    els.beatsText.textContent = recent.length
      ? `Last ${recent.length} pings: ${recent.filter((p) => p.ok && !p.slow).length} fast, ${recent.filter((p) => p.slow).length} slow, ${recent.filter((p) => !p.ok).length} failed.`
      : 'No pings yet.';
    els.note.hidden = indicator.state !== 'maintenance';
  };

  const ping = (card) => {
    card.indicator.recordPing(simulatedLatency(card.indicator.state));
    render(card);
  };

  const setOpen = (card, open) => {
    card.els.toggle.setAttribute('aria-expanded', String(open));
    card.els.details.hidden = !open;
  };

  for (const service of SERVICES) {
    const root = template.content.firstElementChild.cloneNode(true);
    const q = (selector) => root.querySelector(selector);
    const detailsId = `sb-details-${service.id}`;
    const els = {
      state: q('.sb-state'), uptime: q('.sb-uptime'), toggle: q('.sb-toggle'), details: q('.sb-details'),
      uptimeBig: q('[data-stat="uptime"]'), avg: q('[data-stat="avg"]'), p95: q('[data-stat="p95"]'),
      last: q('[data-stat="last"]'), count: q('[data-stat="count"]'), beats: q('.sb-beats'),
      beatsText: q('.sb-beats-text'), note: q('.sb-note'), select: q('select'), pingButton: q('.sb-ping'),
    };
    q('.sb-name').textContent = service.name;
    q('.sb-about').textContent = service.about;
    els.details.id = detailsId;
    els.toggle.setAttribute('aria-controls', detailsId);
    els.toggle.querySelector('.sr-only').textContent = ` for ${service.name}`;
    els.select.id = `sb-select-${service.id}`;
    q('.sb-select-label').htmlFor = els.select.id;
    els.pingButton.querySelector('.sr-only').textContent = ` ${service.name}`;

    const card = { indicator: new DeveloperPortfolioStatusIndicator({ name: service.name, state: service.state }), root, els };
    els.select.value = card.indicator.state;
    for (let i = 0; i < 12; i++) card.indicator.recordPing(simulatedLatency(card.indicator.state));

    els.toggle.addEventListener('click', () => setOpen(card, els.details.hidden));
    root.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !els.details.hidden) {
        setOpen(card, false);
        els.toggle.focus();
      }
    });
    els.select.addEventListener('change', () => {
      if (card.indicator.setStatus(els.select.value)) {
        render(card);
        announcer.textContent = `${service.name} status changed to ${card.indicator.label}.`;
      }
    });
    els.pingButton.addEventListener('click', () => ping(card));

    cards.push(card);
    render(card);
    list.append(root);
  }

  let timer = null;
  const setAuto = (on) => {
    clearInterval(timer);
    timer = on ? setInterval(() => cards.forEach(ping), AUTO_MS) : null;
    // The label stays the same; aria-pressed carries the on/off state.
    autoButton.setAttribute('aria-pressed', String(on));
    autoButton.querySelector('.sb-auto-state').textContent = on ? 'on' : 'off';
  };
  autoButton.addEventListener('click', () => setAuto(autoButton.getAttribute('aria-pressed') !== 'true'));
  pingAllButton.addEventListener('click', () => cards.forEach(ping));
  setAuto(true);
}

/**
 * Aetheria Studio - service health pills with a simulated heartbeat.
 * AgencyStudioStatusIndicator tracks one service: its state, its recent pings and the uptime
 * numbers. It has no DOM code. The pings on the page are generated in the browser by a seeded
 * simulator; no server is contacted.
 */

export const STATES = {
  operational: { label: 'Operational', lamp: 'green' },
  degraded: { label: 'Degraded', lamp: 'amber' },
  maintenance: { label: 'Maintenance', lamp: 'red' },
};

export class AgencyStudioStatusIndicator {
  constructor({ name = 'Service', slowMs = 300, windowSize = 30, recent = 3, badLimit = 2 } = {}) {
    this.name = name;
    this.slowMs = slowMs;
    this.windowSize = windowSize;
    this.recent = recent;
    this.badLimit = badLimit;
    this.state = 'operational';
    this.pings = [];
  }

  get label() {
    return STATES[this.state].label;
  }

  // Maintenance is set by hand and pauses ping tracking. Setting another state hands control back to the pings.
  setStatus(state) {
    if (!Object.hasOwn(STATES, state)) throw new RangeError(`Unknown status "${state}". Use ${Object.keys(STATES).join(', ')}.`);
    this.state = state;
    return this.state;
  }

  // latencyMs is the round trip in ms, or null when the ping got no answer.
  // The service is degraded when badLimit of the last `recent` pings were slow or unanswered,
  // so one blip does not flip the badge back and forth. Returns the new state.
  // Pings during maintenance are not counted against uptime.
  recordPing(latencyMs) {
    if (latencyMs !== null && !(typeof latencyMs === 'number' && Number.isFinite(latencyMs) && latencyMs >= 0)) {
      throw new RangeError('latencyMs must be a number of 0 or more, or null for no answer');
    }
    if (this.state === 'maintenance') return this.state;
    this.pings = [...this.pings, latencyMs === null ? null : Math.round(latencyMs)].slice(-this.windowSize);
    const bad = this.pings.slice(-this.recent).filter((ms) => ms === null || ms > this.slowMs).length;
    this.state = bad >= this.badLimit ? 'degraded' : 'operational';
    return this.state;
  }

  getUptimeStats() {
    const answered = this.pings.filter((ms) => ms !== null);
    const sorted = [...answered].sort((a, b) => a - b);
    const total = this.pings.length;
    return {
      total,
      answered: answered.length,
      failed: total - answered.length,
      slow: answered.filter((ms) => ms > this.slowMs).length,
      uptime: total ? Math.round((answered.length / total) * 1000) / 10 : null,
      averageMs: answered.length ? Math.round(answered.reduce((sum, ms) => sum + ms, 0) / answered.length) : null,
      p95Ms: sorted.length ? sorted[Math.ceil(sorted.length * 0.95) - 1] : null,
      lastMs: total ? this.pings[total - 1] : null,
    };
  }
}

// Small seeded random generator, so a given seed always gives the same ping sequence.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Returns a function that makes one fake ping: usually base + jitter, sometimes a slow spike, rarely no answer.
export function createPingSimulator({ seed = 1, baseMs = 80, jitterMs = 40, slowChance = 0.08, failChance = 0.03, spikeMs = 450 } = {}) {
  const random = mulberry32(seed);
  return () => {
    const roll = random();
    if (roll < failChance) return null;
    const latency = baseMs + random() * jitterMs;
    return Math.round(roll < failChance + slowChance ? latency + spikeMs * (0.6 + random() * 0.8) : latency);
  };
}

const SERVICES = [
  { id: 'portal', name: 'Client Portal', note: 'Project boards, approvals and invoices.', sim: { seed: 11, baseMs: 70, jitterMs: 60 } },
  { id: 'cdn', name: 'Asset CDN', note: 'Images, fonts and video for client sites.', sim: { seed: 23, baseMs: 18, jitterMs: 14, slowChance: 0.03, failChance: 0.01 } },
  { id: 'previews', name: 'Preview Builds', note: 'Staging links shared with clients for review.', sim: { seed: 37, baseMs: 150, jitterMs: 120, slowChance: 0.18, failChance: 0.05 } },
];

function initStatusPage() {
  const $ = (id) => document.getElementById(id);
  const list = $('serviceList');
  if (!list) return;
  const announce = (text) => { $('statusLive').textContent = text; };
  const template = $('serviceTemplate');
  const fmt = (ms) => (ms === null ? 'no answer' : `${ms} ms`);
  const rows = [];

  const updateSummary = () => {
    const counts = { operational: 0, degraded: 0, maintenance: 0 };
    rows.forEach(({ indicator }) => { counts[indicator.state] += 1; });
    const summary = $('summaryPill');
    let state = 'operational';
    let text = 'All systems operational';
    if (counts.degraded) {
      state = 'degraded';
      text = `${counts.degraded} ${counts.degraded === 1 ? 'service' : 'services'} degraded`;
    }
    if (counts.maintenance) {
      text = counts.degraded ? `${text}, ${counts.maintenance} in maintenance` : `${counts.maintenance} in maintenance, others operational`;
      if (!counts.degraded) state = 'maintenance';
    }
    summary.dataset.state = state;
    summary.querySelector('.summary-text').textContent = text;
  };

  const render = (row) => {
    const { indicator, el } = row;
    const stats = indicator.getUptimeStats();
    el.dataset.state = indicator.state;
    el.querySelector('.svc-state').textContent = indicator.label;
    el.querySelector('.svc-uptime').textContent = stats.uptime === null ? 'no pings yet' : `${stats.uptime}% up`;
    el.querySelector('[data-stat="uptime"]').textContent = stats.uptime === null ? '-' : `${stats.uptime}% of ${stats.total} pings`;
    el.querySelector('[data-stat="failed"]').textContent = `${stats.failed} failed, ${stats.slow} slow (over ${indicator.slowMs} ms)`;
    el.querySelector('[data-stat="average"]').textContent = stats.averageMs === null ? '-' : `${stats.averageMs} ms`;
    el.querySelector('[data-stat="p95"]').textContent = stats.p95Ms === null ? '-' : `${stats.p95Ms} ms`;
    el.querySelector('[data-stat="last"]').textContent = stats.total ? fmt(stats.lastMs) : '-';
    const bars = indicator.pings.map((ms) => {
      const bar = document.createElement('span');
      bar.className = ms === null ? 'bar is-fail' : ms > indicator.slowMs ? 'bar is-slow' : 'bar';
      bar.style.height = ms === null ? '100%' : `${Math.max(8, Math.min(100, (ms / 600) * 100))}%`;
      return bar;
    });
    el.querySelector('.spark').replaceChildren(...bars);
    const maintenance = el.querySelector('.maint-btn');
    maintenance.setAttribute('aria-pressed', String(indicator.state === 'maintenance'));
    el.querySelector('.ping-btn').disabled = indicator.state === 'maintenance';
    updateSummary();
  };

  const ping = (row) => {
    const before = row.indicator.state;
    const latency = row.simulate();
    row.indicator.recordPing(latency);
    render(row);
    // Only announce changes, so screen readers are not told the same state every few seconds.
    if (row.indicator.state !== before) announce(`${row.indicator.name} is now ${row.indicator.label}. Last ping ${fmt(latency)}.`);
  };

  for (const service of SERVICES) {
    const el = template.content.firstElementChild.cloneNode(true);
    const indicator = new AgencyStudioStatusIndicator({ name: service.name });
    const row = { indicator, el, simulate: createPingSimulator(service.sim) };
    const pill = el.querySelector('.svc-pill');
    const panel = el.querySelector('.svc-panel');
    panel.id = `panel-${service.id}`;
    pill.setAttribute('aria-controls', panel.id);
    el.querySelector('.svc-name').textContent = service.name;
    el.querySelector('.svc-note').textContent = service.note;

    const toggle = (open) => {
      pill.setAttribute('aria-expanded', String(open));
      panel.hidden = !open;
    };
    pill.addEventListener('click', () => toggle(pill.getAttribute('aria-expanded') !== 'true'));
    el.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !panel.hidden) {
        toggle(false);
        pill.focus();
      }
    });
    el.querySelector('.ping-btn').addEventListener('click', () => ping(row));
    el.querySelector('.maint-btn').addEventListener('click', () => {
      const entering = indicator.state !== 'maintenance';
      indicator.setStatus(entering ? 'maintenance' : 'operational');
      render(row);
      announce(entering ? `${service.name} is in maintenance. Pings are paused for it.` : `${service.name} maintenance ended. Pings resume.`);
    });

    list.append(el);
    rows.push(row);
    for (let i = 0; i < 6; i += 1) row.indicator.recordPing(row.simulate());
    render(row);
  }

  let timer = null;
  let paused = false;
  const tick = () => rows.forEach((row) => { if (row.indicator.state !== 'maintenance') ping(row); });
  const start = () => { if (!timer && !paused && !document.hidden) timer = setInterval(tick, 2500); };
  const stop = () => { clearInterval(timer); timer = null; };
  const pause = $('pauseBtn');
  pause.addEventListener('click', () => {
    paused = !paused;
    pause.setAttribute('aria-pressed', String(paused));
    announce(paused ? 'Heartbeat paused.' : 'Heartbeat resumed.');
    if (paused) stop();
    else start();
  });
  document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()));
  start();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initStatusPage);
  else initStatusPage();
}

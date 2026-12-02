// Odyssey service health: a status pill per trip service, a heartbeat lamp, and a collapsible
// uptime panel fed by simulated pings. Uptime is ping based over a rolling window, and checks
// made during planned maintenance are left out of it, the way most travel status pages count.
// TravelOdysseyStatusIndicator takes its clock as an option so tests can control time.

export const STATES = {
  operational: { label: 'Operational', lamp: 'green' },
  degraded: { label: 'Degraded', lamp: 'amber' },
  maintenance: { label: 'Maintenance', lamp: 'red' },
};

const oneDecimal = (value) => Math.round(value * 10) / 10;

export class TravelOdysseyStatusIndicator {
  constructor({ service = 'Service', state = 'operational', windowSize = 40, slowMs = 800, now = () => Date.now(), onStatusChange = () => {} } = {}) {
    this.service = String(service);
    this.state = Object.hasOwn(STATES, state) ? state : 'operational';
    this.windowSize = Math.max(1, Math.floor(windowSize) || 1);
    this.slowMs = slowMs;
    this.now = now;
    this.onStatusChange = onStatusChange;
    this.changedAt = now();
    this.pings = [];
  }

  // Accepts 'operational', 'degraded' or 'maintenance' in any case.
  // Returns true when the state changed, false for the same state or a name it does not know.
  setStatus(state) {
    const next = String(state ?? '').trim().toLowerCase();
    if (!Object.hasOwn(STATES, next) || next === this.state) return false;
    const previous = this.state;
    this.state = next;
    this.changedAt = this.now();
    this.onStatusChange({ service: this.service, state: next, previous, label: STATES[next].label });
    return true;
  }

  // latencyMs is the round trip in ms, or null when the ping got no answer.
  // Anything else (negative, NaN, a string) is a bug in the caller, so it throws.
  recordPing(latencyMs) {
    const timedOut = latencyMs === null;
    if (!timedOut && !(typeof latencyMs === 'number' && Number.isFinite(latencyMs) && latencyMs >= 0)) {
      throw new TypeError('latencyMs must be a number of 0 or more, or null for no answer');
    }
    const ping = {
      at: this.now(),
      state: this.state,
      ok: !timedOut,
      latencyMs: timedOut ? null : Math.round(latencyMs),
      slow: !timedOut && latencyMs > this.slowMs,
    };
    this.pings.push(ping);
    if (this.pings.length > this.windowSize) this.pings.splice(0, this.pings.length - this.windowSize);
    return ping;
  }

  // Numbers for the pill and the uptime panel, all from the pings in the window.
  // uptimePercent rounds down to one decimal, so a single missed check never shows as 100%.
  getUptimeStats() {
    const counted = this.pings.filter((ping) => ping.state !== 'maintenance');
    const answered = this.pings.filter((ping) => ping.ok);
    const latencies = answered.map((ping) => ping.latencyMs);
    const up = counted.filter((ping) => ping.ok).length;
    const last = this.pings[this.pings.length - 1] || null;
    return {
      service: this.service,
      state: this.state,
      label: STATES[this.state].label,
      changedAt: this.changedAt,
      checks: this.pings.length,
      countedChecks: counted.length,
      missed: counted.length - up,
      maintenanceChecks: this.pings.length - counted.length,
      slow: answered.filter((ping) => ping.slow).length,
      uptimePercent: counted.length ? Math.floor((up / counted.length) * 1000) / 10 : null,
      averageMs: latencies.length ? oneDecimal(latencies.reduce((sum, ms) => sum + ms, 0) / latencies.length) : null,
      fastestMs: latencies.length ? Math.min(...latencies) : null,
      slowestMs: latencies.length ? Math.max(...latencies) : null,
      lastMs: last ? last.latencyMs : null,
      lastOk: last ? last.ok : null,
    };
  }
}

// Simulated round trips for the demo, clearly labelled on the page. Nothing goes over the network.
// Operational: inside the service's normal range, 2% lost. Degraded: 3 to 5 times slower, 15% lost.
// Maintenance: the service is switched off, so nothing answers.
export function simulatePing(state, [min, max], random = Math.random) {
  if (state === 'maintenance') return null;
  const lossRate = state === 'degraded' ? 0.15 : 0.02;
  if (random() < lossRate) return null;
  const base = min + random() * (max - min);
  return Math.round(state === 'degraded' ? base * (3 + random() * 2) : base);
}

export function formatAgo(ms) {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

// The three services a trip depends on. The satellite link is slow even on a good day.
const SERVICES = [
  { key: 'booking', name: 'Voyage booking', blurb: 'Seat holds, payments and confirmations.', range: [45, 110], slowMs: 800, state: 'operational' },
  { key: 'itinerary', name: 'Itinerary sync', blurb: 'Day-by-day plans synced to travellers\' phones.', range: [60, 150], slowMs: 800, state: 'operational' },
  { key: 'satlink', name: 'Expedition sat-link', blurb: 'Check-ins from guides out of mobile range.', range: [550, 750], slowMs: 2500, state: 'degraded' },
];

function mount() {
  const grid = document.getElementById('to-services');
  const template = document.getElementById('to-card-template');
  const live = document.getElementById('to-status-live');
  const pauseButton = document.getElementById('to-pause');
  const autoNote = document.getElementById('to-auto-note');
  const fmtMs = (value) => (value === null ? '--' : `${value} ms`);
  let announceTimer = null;
  const announce = (message) => {
    live.textContent = '';
    clearTimeout(announceTimer);
    announceTimer = setTimeout(() => { live.textContent = message; }, 60);
  };

  const cards = SERVICES.map((service) => {
    const node = template.content.firstElementChild.cloneNode(true);
    const part = (name) => node.querySelector(`[data-part="${name}"]`);
    const panelId = `to-panel-${service.key}`;
    const selectId = `to-set-${service.key}`;
    part('name').textContent = service.name;
    part('name').id = `to-name-${service.key}`;
    node.setAttribute('aria-labelledby', part('name').id);
    part('blurb').textContent = service.blurb;
    node.querySelectorAll('[data-part="for-service"]').forEach((span) => { span.textContent = ` for ${service.name}`; });
    part('toggle').setAttribute('aria-controls', panelId);
    part('panel').id = panelId;
    part('select-label').htmlFor = selectId;
    part('select').id = selectId;
    part('select').value = service.state;
    grid.append(node);

    const indicator = new TravelOdysseyStatusIndicator({
      service: service.name,
      state: service.state,
      slowMs: service.slowMs,
      onStatusChange: ({ service: name, label }) => announce(`${name} is now ${label}.`),
    });
    return { service, node, part, indicator };
  });

  function render(card) {
    const { node, part, indicator } = card;
    const stats = indicator.getUptimeStats();
    node.dataset.state = stats.state;
    part('state').textContent = stats.label;
    part('uptime').textContent = stats.uptimePercent !== null
      ? `${stats.uptimePercent.toFixed(1)}% uptime`
      : stats.maintenanceChecks ? 'Not counted during maintenance' : 'No checks yet';
    part('m-uptime').textContent = stats.uptimePercent === null ? '--' : `${stats.uptimePercent.toFixed(1)}%`;
    part('m-avg').textContent = fmtMs(stats.averageMs);
    part('m-last').textContent = stats.lastOk === false ? 'No answer' : fmtMs(stats.lastMs);
    part('m-range').textContent = stats.fastestMs === null ? '--' : `${stats.fastestMs} to ${stats.slowestMs} ms`;
    part('m-missed').textContent = `${stats.missed} of ${stats.countedChecks}`;
    part('m-since').textContent = `${stats.label} for ${formatAgo(Date.now() - stats.changedAt)}. Last ${stats.checks} checks${stats.maintenanceChecks ? `, ${stats.maintenanceChecks} during maintenance (not counted)` : ''}.`;

    // Heartbeat strip: one tick per check, newest on the right. The text summary carries the meaning.
    const ticks = indicator.pings.slice(-24).map((ping) => {
      const tick = document.createElement('span');
      tick.className = `to-tick ${!ping.ok ? (ping.state === 'maintenance' ? 'is-off' : 'is-miss') : ping.slow || ping.state === 'degraded' ? 'is-slow' : 'is-ok'}`;
      return tick;
    });
    part('strip').replaceChildren(...ticks);
    const recent = indicator.pings.slice(-24);
    const answered = recent.filter((ping) => ping.ok).length;
    const off = recent.filter((ping) => ping.state === 'maintenance').length;
    part('strip-text').textContent = `${answered} of ${recent.length} recent checks answered${off ? `, ${off} during maintenance` : ''}`;
  }

  function ping(card) {
    card.indicator.recordPing(simulatePing(card.indicator.state, card.service.range));
    // Restart the one-shot ping ring on the lamp.
    const lamp = card.part('lamp');
    lamp.classList.remove('is-pinging');
    void lamp.offsetWidth;
    lamp.classList.add('is-pinging');
    render(card);
  }

  const closePanel = (card, returnFocus = false) => {
    card.part('toggle').setAttribute('aria-expanded', 'false');
    card.part('panel').hidden = true;
    if (returnFocus) card.part('toggle').focus();
  };

  for (const card of cards) {
    const toggle = card.part('toggle');
    toggle.addEventListener('click', () => {
      const open = toggle.getAttribute('aria-expanded') !== 'true';
      cards.forEach((other) => closePanel(other));
      toggle.setAttribute('aria-expanded', String(open));
      card.part('panel').hidden = !open;
      render(card);
    });
    card.node.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !card.part('panel').hidden) {
        event.preventDefault();
        closePanel(card, true);
      }
    });
    card.part('select').addEventListener('change', (event) => {
      card.indicator.setStatus(event.target.value);
      ping(card);
    });
    card.part('ping').addEventListener('click', () => ping(card));

    // A short history so the strip and numbers are not empty on first load (simulated as well).
    for (let i = 0; i < 12; i += 1) card.indicator.recordPing(simulatePing(card.indicator.state, card.service.range));
    render(card);
  }

  // Clicking anywhere outside an open panel closes it.
  document.addEventListener('click', (event) => {
    for (const card of cards) {
      if (!card.part('panel').hidden && !card.node.querySelector('.to-tip-wrap').contains(event.target)) closePanel(card);
    }
  });

  // Auto pings every 3 seconds, one service per tick. Paused with the button or when the tab is hidden.
  let paused = false;
  let timer = null;
  let turn = 0;
  const sync = () => {
    clearInterval(timer);
    timer = null;
    if (!paused && !document.hidden) {
      timer = setInterval(() => {
        ping(cards[turn % cards.length]);
        turn += 1;
      }, 3000);
    }
    pauseButton.textContent = paused ? 'Resume auto pings' : 'Pause auto pings';
    autoNote.textContent = paused ? 'Auto pings are paused.' : 'A simulated ping goes out every 3 seconds, one service at a time.';
  };
  pauseButton.addEventListener('click', () => {
    paused = !paused;
    sync();
  });
  document.addEventListener('visibilitychange', sync);
  sync();
}

if (typeof document !== 'undefined') mount();

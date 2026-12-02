export const STATES = {
  operational: { label: 'Operational', lamp: 'green' },
  degraded: { label: 'Degraded', lamp: 'amber' },
  maintenance: { label: 'Maintenance', lamp: 'red' },
};

export class VrMetaverseHubStatusIndicator {
  constructor({ slowMs = 250, windowSize = 60, recent = 3 } = {}) {
    this.slowMs = slowMs;
    this.windowSize = windowSize;
    this.recent = recent;
    this.state = 'operational';
    this.pings = [];
  }

  // Maintenance is set by an operator and stays until someone changes it.
  // Operational and degraded can be set by hand too, but the next ping re-checks them.
  setStatus(state) {
    const key = String(state ?? '').toLowerCase();
    if (!Object.hasOwn(STATES, key)) return false;
    this.state = key;
    return true;
  }

  // latencyMs is the round trip in ms, or null when the ping got no reply.
  recordPing(latencyMs) {
    const lost = latencyMs === null;
    if (!lost && !(Number.isFinite(latencyMs) && latencyMs >= 0)) return false;
    this.pings.push({ latency: lost ? null : Math.round(latencyMs), maintenance: this.state === 'maintenance' });
    if (this.pings.length > this.windowSize) this.pings.shift();
    if (this.state !== 'maintenance') this.state = this.healthFromRecent();
    return true;
  }

  // Degraded while any of the last few pings was lost or slow, so one good ping does not flip it back.
  healthFromRecent() {
    const last = this.pings.slice(-this.recent);
    const bad = last.some((ping) => ping.latency === null || ping.latency > this.slowMs);
    return bad ? 'degraded' : 'operational';
  }

  // Pings sent during planned maintenance are left out of uptime, like most status pages do.
  getUptimeStats() {
    const counted = this.pings.filter((ping) => !ping.maintenance);
    const answered = counted.filter((ping) => ping.latency !== null).map((ping) => ping.latency);
    const last = this.pings.at(-1);
    return {
      pings: counted.length,
      lost: counted.length - answered.length,
      uptime: counted.length ? Math.round((answered.length / counted.length) * 1000) / 10 : null,
      averageMs: answered.length ? Math.round(answered.reduce((sum, ms) => sum + ms, 0) / answered.length) : null,
      slowestMs: answered.length ? Math.max(...answered) : null,
      lastMs: last ? last.latency : null,
    };
  }
}

if (typeof document !== 'undefined') {
  const $ = (id) => document.getElementById(id);
  const indicator = new VrMetaverseHubStatusIndicator();
  const card = $('badge-card');
  const ms = (value) => (value === null ? 'none' : `${value} ms`);
  let timer = 0;

  const render = () => {
    const info = STATES[indicator.state];
    const stats = indicator.getUptimeStats();
    card.dataset.lamp = info.lamp;
    // Only touch the live region when the state really changes, so it is not read out on every ping.
    if ($('state-text').textContent !== info.label) $('state-text').textContent = info.label;
    $('uptime-short').textContent = stats.uptime === null ? 'no pings yet' : `${stats.uptime}% uptime`;
    $('m-uptime').textContent = stats.uptime === null ? '-' : `${stats.uptime}%`;
    $('m-pings').textContent = `${stats.pings} (${stats.lost} lost)`;
    $('m-last').textContent = indicator.pings.length ? (stats.lastMs === null ? 'no reply' : ms(stats.lastMs)) : '-';
    $('m-average').textContent = ms(stats.averageMs);
    $('m-slowest').textContent = ms(stats.slowestMs);
    $('spark').replaceChildren(...indicator.pings.slice(-24).map((ping) => {
      const bar = document.createElement('span');
      if (ping.latency === null) bar.className = 'lost';
      else if (ping.latency > indicator.slowMs) bar.className = 'slow';
      bar.style.height = ping.latency === null ? '100%' : `${Math.max(8, Math.min(100, (ping.latency / 400) * 100))}%`;
      return bar;
    }));
  };

  // Simulated relay: mostly quick replies, the odd slow one, and a rare lost ping. No network requests.
  const simulatePing = () => {
    const roll = Math.random();
    const latency = roll < 0.02 ? null : roll < 0.07 ? 260 + Math.random() * 240 : 35 + Math.random() * 90;
    indicator.recordPing(latency);
    render();
  };

  const start = () => {
    if (!timer) timer = setInterval(simulatePing, 2000);
  };
  const stop = () => {
    clearInterval(timer);
    timer = 0;
  };

  const details = $('details');
  const detailsToggle = $('details-toggle');
  const setOpen = (open) => {
    details.hidden = !open;
    detailsToggle.setAttribute('aria-expanded', String(open));
  };
  detailsToggle.addEventListener('click', () => setOpen(details.hidden));
  card.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !details.hidden) {
      setOpen(false);
      detailsToggle.focus();
    }
  });

  $('maintenance').addEventListener('change', (event) => {
    indicator.setStatus(event.target.checked ? 'maintenance' : 'operational');
    if (!event.target.checked && indicator.pings.length) indicator.setStatus(indicator.healthFromRecent());
    render();
  });
  $('ping-now').addEventListener('click', simulatePing);
  $('pause').addEventListener('click', (event) => {
    const paused = event.currentTarget.getAttribute('aria-pressed') !== 'true';
    event.currentTarget.setAttribute('aria-pressed', String(paused));
    if (paused) stop();
    else start();
  });

  simulatePing();
  start();
}

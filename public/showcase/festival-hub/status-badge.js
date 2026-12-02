// Health pill for a Pulse Wave on-site service. The class keeps the state and ping
// history with no DOM code, so it can be tested on its own. Pings on the demo page
// are simulated in the browser; nothing is requested from any server.

export const STATES = ['operational', 'degraded', 'maintenance'];

export class FestivalHubStatusIndicator {
  constructor({ slowMs = 400, recentWindow = 5, historySize = 60 } = {}) {
    this.slowMs = slowMs;
    this.recentWindow = recentWindow;
    this.historySize = historySize;
    this.state = 'operational';
    this.pings = [];
  }

  setStatus(state) {
    if (!STATES.includes(state)) throw new RangeError(`Unknown state "${state}". Use ${STATES.join(', ')}.`);
    this.state = state;
    return this.state;
  }

  // What the recent pings say: any missed ping or a slow average means degraded.
  evaluate() {
    const recent = this.pings.filter((ping) => !ping.planned).slice(-this.recentWindow);
    if (!recent.length) return 'operational';
    if (recent.some((ping) => ping.latency === null)) return 'degraded';
    const average = recent.reduce((sum, ping) => sum + ping.latency, 0) / recent.length;
    return average > this.slowMs ? 'degraded' : 'operational';
  }

  // latencyMs is the round trip in milliseconds, or null when the ping got no answer.
  // Maintenance is switched on by a person, so pings never switch it off, and pings
  // taken during maintenance do not count against uptime.
  recordPing(latencyMs) {
    if (latencyMs !== null && !(Number.isFinite(latencyMs) && latencyMs >= 0)) {
      throw new RangeError('A ping latency must be a number of milliseconds (0 or more) or null.');
    }
    const planned = this.state === 'maintenance';
    this.pings.push({ latency: latencyMs === null ? null : Math.round(latencyMs), planned });
    if (this.pings.length > this.historySize) this.pings.shift();
    if (!planned) this.state = this.evaluate();
    return this.state;
  }

  getUptimeStats() {
    const counted = this.pings.filter((ping) => !ping.planned);
    const answered = counted.filter((ping) => ping.latency !== null).map((ping) => ping.latency);
    const last = this.pings.at(-1);
    return {
      total: counted.length,
      answered: answered.length,
      missed: counted.length - answered.length,
      duringMaintenance: this.pings.length - counted.length,
      uptime: counted.length ? Math.round((answered.length / counted.length) * 1000) / 10 : null,
      averageMs: answered.length ? Math.round(answered.reduce((sum, ms) => sum + ms, 0) / answered.length) : null,
      slowestMs: answered.length ? Math.max(...answered) : null,
      lastMs: last ? last.latency : null,
    };
  }
}

if (typeof document !== 'undefined') {
  const $ = (id) => document.getElementById(id);
  const indicator = new FestivalHubStatusIndicator();
  const LABELS = { operational: 'Operational', degraded: 'Degraded', maintenance: 'Maintenance' };
  // Simulated network conditions so every state can be seen on the demo page.
  const NETWORKS = {
    normal: { base: 40, spread: 160, drop: 0.02 },
    busy: { base: 380, spread: 420, drop: 0.05 },
    dropping: { base: 60, spread: 200, drop: 0.45 },
  };
  const ms = (value) => (value === null ? '-' : `${value} ms`);
  let timer = null;

  const simulate = () => {
    const net = NETWORKS[$('sb-network').value] ?? NETWORKS.normal;
    return Math.random() < net.drop ? null : Math.round(net.base + Math.random() ** 2 * net.spread);
  };

  const render = () => {
    const stats = indicator.getUptimeStats();
    $('sb-pill').dataset.state = indicator.state;
    // Only write when the text changes, so screen readers hear state changes, not every ping.
    if ($('sb-state').textContent !== LABELS[indicator.state]) $('sb-state').textContent = LABELS[indicator.state];
    $('sb-uptime').textContent = stats.uptime === null ? '-' : `${stats.uptime}%`;
    $('sb-counted').textContent = `${stats.answered} of ${stats.total}`;
    $('sb-average').textContent = ms(stats.averageMs);
    $('sb-slowest').textContent = ms(stats.slowestMs);
    $('sb-last').textContent = stats.lastMs === null && indicator.pings.length ? 'no answer' : ms(stats.lastMs);
    $('sb-planned').textContent = String(stats.duringMaintenance);
    $('sb-spark').replaceChildren(...indicator.pings.slice(-24).map((ping) => {
      const bar = document.createElement('span');
      bar.className = ping.planned ? 'planned' : ping.latency === null ? 'missed' : ping.latency > indicator.slowMs ? 'slow' : 'ok';
      bar.style.height = `${ping.latency === null ? 100 : Math.max(8, Math.min(100, ping.latency / 8))}%`;
      return bar;
    }));
  };

  const ping = () => {
    indicator.recordPing(simulate());
    render();
  };

  const setAuto = (on) => {
    $('sb-auto').setAttribute('aria-pressed', String(on));
    clearInterval(timer);
    timer = on ? setInterval(() => { if (!document.hidden) ping(); }, 2500) : null;
  };

  const toggleMetrics = (open) => {
    $('sb-toggle').setAttribute('aria-expanded', String(open));
    $('sb-metrics').hidden = !open;
  };

  $('sb-toggle').addEventListener('click', () => toggleMetrics($('sb-metrics').hidden));
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !$('sb-metrics').hidden) {
      toggleMetrics(false);
      $('sb-toggle').focus();
    }
  });
  $('sb-ping').addEventListener('click', ping);
  $('sb-auto').addEventListener('click', () => setAuto($('sb-auto').getAttribute('aria-pressed') !== 'true'));
  $('sb-maintenance').addEventListener('click', () => {
    const on = $('sb-maintenance').getAttribute('aria-pressed') !== 'true';
    $('sb-maintenance').setAttribute('aria-pressed', String(on));
    indicator.setStatus(on ? 'maintenance' : indicator.evaluate());
    render();
  });

  ping();
  setAuto(true);
}

// Sonora service status pills. Each AiVoiceStudioStatusIndicator tracks one studio service:
// its state (Operational, Degraded, Maintenance), a rolling window of pings and the uptime
// worked out from them. The class has no DOM code, so the Node tests drive it directly.
// The pings on the demo page are simulated in the browser; nothing goes over the network.

export const STATES = Object.freeze({
  operational: Object.freeze({ label: 'Operational', lamp: 'green' }),
  degraded: Object.freeze({ label: 'Degraded', lamp: 'amber' }),
  maintenance: Object.freeze({ label: 'Maintenance', lamp: 'red' }),
});

// How many of the latest pings decide whether a service looks unhealthy.
const RECENT = 5;
// How many clean pings in a row it takes to clear an automatic "Degraded".
const RECOVER_AFTER = 3;

const average = (values) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null);

// Nearest-rank percentile on a list of numbers (p between 0 and 1).
export function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.min(sorted.length, Math.max(1, Math.ceil(p * sorted.length)));
  return sorted[rank - 1];
}

export class AiVoiceStudioStatusIndicator {
  #state = 'operational';
  #auto = false;

  constructor({
    service = 'Speech synthesis',
    state = 'operational',
    windowSize = 50,
    slowMs = 250,
    timeoutMs = 2000,
    now = () => Date.now(),
    onChange = () => {},
  } = {}) {
    this.service = String(service);
    this.windowSize = Math.max(RECENT, Math.floor(windowSize) || 50);
    this.slowMs = slowMs;
    this.timeoutMs = timeoutMs;
    this.now = now;
    this.onChange = onChange;
    this.pings = [];
    if (state in STATES) this.#state = state;
  }

  get state() {
    return this.#state;
  }

  get label() {
    return STATES[this.#state].label;
  }

  // Accepts 'operational', 'degraded' or 'maintenance' in any case. Unknown values are ignored.
  // Returns true when the state actually changed.
  setStatus(state, { auto = false } = {}) {
    const next = String(state ?? '').trim().toLowerCase();
    if (!(next in STATES)) return false;
    if (next === this.#state) {
      if (!auto) this.#auto = false;
      return false;
    }
    const previous = this.#state;
    this.#state = next;
    // Remember who set "Degraded": only an automatic one clears itself when pings recover.
    this.#auto = auto && next === 'degraded';
    this.onChange({ service: this.service, state: next, previous, auto });
    return true;
  }

  // latencyMs is the round trip time. Anything that is not a finite, non-negative number, or that
  // took longer than timeoutMs, counts as a failed ping. Pings are not counted during maintenance,
  // so planned downtime does not eat into uptime; in that case it returns null.
  recordPing(latencyMs) {
    if (this.#state === 'maintenance') return null;
    const ms = typeof latencyMs === 'number' ? latencyMs : Number.NaN;
    const ok = Number.isFinite(ms) && ms >= 0 && ms <= this.timeoutMs;
    const entry = { at: this.now(), ok, ms: ok ? Math.round(ms) : null };
    this.pings.push(entry);
    if (this.pings.length > this.windowSize) this.pings.splice(0, this.pings.length - this.windowSize);
    this.#checkHealth();
    return entry;
  }

  // Degraded when 2 of the last 5 pings failed or their average is above slowMs.
  // An automatic Degraded goes back to Operational after 3 clean, fast pings in a row.
  #checkHealth() {
    const recent = this.pings.slice(-RECENT);
    const failures = recent.filter((ping) => !ping.ok).length;
    const avg = average(recent.filter((ping) => ping.ok).map((ping) => ping.ms));
    const unhealthy = failures >= 2 || (avg !== null && avg > this.slowMs);
    if (this.#state === 'operational' && unhealthy) {
      this.setStatus('degraded', { auto: true });
      return;
    }
    const tail = this.pings.slice(-RECOVER_AFTER);
    const recovered = tail.length === RECOVER_AFTER && tail.every((ping) => ping.ok) && average(tail.map((ping) => ping.ms)) <= this.slowMs;
    if (this.#state === 'degraded' && this.#auto && recovered && !unhealthy) this.setStatus('operational', { auto: true });
  }

  // Uptime is the share of successful pings in the window, as a percentage with two decimals.
  // It is null (not 100) until there is at least one ping, so an idle service never looks perfect.
  getUptimeStats() {
    const total = this.pings.length;
    const latencies = this.pings.filter((ping) => ping.ok).map((ping) => ping.ms);
    const succeeded = latencies.length;
    const last = this.pings[total - 1] ?? null;
    const avg = average(latencies);
    return {
      service: this.service,
      state: this.#state,
      label: this.label,
      total,
      succeeded,
      failed: total - succeeded,
      uptime: total ? Math.round((succeeded / total) * 10000) / 100 : null,
      avgMs: avg === null ? null : Math.round(avg),
      p95Ms: percentile(latencies, 0.95),
      lastMs: last ? last.ms : null,
      lastOk: last ? last.ok : null,
      lastAt: last ? last.at : null,
      windowSize: this.windowSize,
    };
  }
}

export const formatUptime = (uptime) => (uptime === null ? 'No pings yet' : `${uptime.toFixed(2)}% up`);
export const formatMs = (ms) => (ms === null ? '-' : `${ms} ms`);

// Demo services. base is the typical latency in ms, failRate the chance a simulated ping fails.
const SERVICES = [
  { id: 'synthesis', service: 'Speech synthesis', base: 38, slowMs: 120, failRate: 0.01 },
  { id: 'cloning', service: 'Voice cloning queue', base: 210, slowMs: 450, failRate: 0.06 },
  { id: 'stream', service: 'Realtime stream', base: 64, slowMs: 160, failRate: 0.02 },
  { id: 'export', service: 'Audio export', base: 120, slowMs: 300, failRate: 0.02 },
];
const PING_EVERY_MS = 3000;
const PHRASES = { operational: 'operational', degraded: 'degraded', maintenance: 'in maintenance' };
const SPARK_BARS = 20;

// One made-up round trip: jitter around the base, an occasional spike, sometimes no answer at all.
function simulateLatency({ base, failRate }) {
  if (Math.random() < failRate) return null;
  const jitter = base * (0.7 + Math.random() * 0.6);
  return Math.random() < 0.07 ? jitter * (3 + Math.random() * 2) : jitter;
}

function mount() {
  const list = document.getElementById('sb-services');
  const template = document.getElementById('sb-service-tpl');
  if (!list || !template) return;
  const summary = document.getElementById('sb-summary');
  const summaryText = summary.querySelector('.sb-summary-text');
  const live = document.getElementById('sb-live');
  const pauseBtn = document.getElementById('sb-pause');
  const time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const cards = [];

  const updateSummary = () => {
    const counts = { operational: 0, degraded: 0, maintenance: 0 };
    cards.forEach(({ indicator }) => { counts[indicator.state] += 1; });
    summary.dataset.state = counts.degraded ? 'degraded' : counts.maintenance ? 'maintenance' : 'operational';
    summaryText.textContent = counts.operational === cards.length
      ? 'All studio services operational'
      : Object.keys(counts).filter((state) => counts[state]).map((state) => `${counts[state]} ${PHRASES[state]}`).join(', ');
  };

  const render = ({ indicator, card, spec }) => {
    const stats = indicator.getUptimeStats();
    const $ = (selector) => card.querySelector(selector);
    card.dataset.state = stats.state;
    $('.sb-state').textContent = stats.label;
    $('.sb-uptime').textContent = stats.state === 'maintenance' ? 'Pings paused' : formatUptime(stats.uptime);
    $('[data-stat="uptime"]').textContent = stats.uptime === null ? '-' : `${stats.uptime.toFixed(2)}%`;
    $('[data-stat="pings"]').textContent = `${stats.succeeded} of ${stats.total}`;
    $('[data-stat="avg"]').textContent = formatMs(stats.avgMs);
    $('[data-stat="p95"]').textContent = formatMs(stats.p95Ms);
    $('[data-stat="last"]').textContent = stats.lastAt === null ? '-' : `${stats.lastOk ? formatMs(stats.lastMs) : 'no answer'} at ${time.format(stats.lastAt)}`;
    $('.sb-ping').disabled = stats.state === 'maintenance';
    $('.sb-maint').setAttribute('aria-pressed', String(stats.state === 'maintenance'));

    const bars = indicator.pings.slice(-SPARK_BARS).map((ping) => {
      const bar = document.createElement('span');
      if (ping.ok) bar.style.height = `${Math.max(8, Math.min(100, (ping.ms / (spec.slowMs * 1.5)) * 100))}%`;
      else bar.className = 'fail';
      return bar;
    });
    $('.sb-spark').replaceChildren(...bars);
  };

  const closeTip = (entry, { focusPill = false } = {}) => {
    const pill = entry.card.querySelector('.sb-pill');
    pill.setAttribute('aria-expanded', 'false');
    entry.card.querySelector('.sb-tip').hidden = true;
    if (focusPill) pill.focus();
  };

  SERVICES.forEach((spec) => {
    const card = template.content.firstElementChild.cloneNode(true);
    const tipId = `sb-tip-${spec.id}`;
    const pill = card.querySelector('.sb-pill');
    const tip = card.querySelector('.sb-tip');
    tip.id = tipId;
    tip.setAttribute('aria-label', `${spec.service} uptime details`);
    pill.setAttribute('aria-controls', tipId);
    card.querySelector('.sb-name').textContent = spec.service;

    const entry = { spec, card, indicator: null };
    entry.indicator = new AiVoiceStudioStatusIndicator({
      service: spec.service,
      slowMs: spec.slowMs,
      onChange: ({ state, auto }) => {
        render(entry);
        updateSummary();
        live.textContent = `${spec.service} is now ${PHRASES[state]}${auto ? '' : ' (set by you)'}.`;
      },
    });
    cards.push(entry);
    card.querySelector('[data-stat-label="uptime"]').textContent = `Uptime (last ${entry.indicator.windowSize} pings)`;

    pill.addEventListener('click', () => {
      const open = pill.getAttribute('aria-expanded') === 'true';
      pill.setAttribute('aria-expanded', String(!open));
      tip.hidden = open;
    });
    card.querySelector('.sb-ping').addEventListener('click', () => {
      entry.indicator.recordPing(simulateLatency(spec));
      render(entry);
    });
    card.querySelector('.sb-maint').addEventListener('click', () => {
      entry.indicator.setStatus(entry.indicator.state === 'maintenance' ? 'operational' : 'maintenance');
    });
    card.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !tip.hidden) {
        event.preventDefault();
        closeTip(entry, { focusPill: true });
      }
    });

    list.append(card);
    // A few warm-up pings so the pills open with real numbers instead of empty stats.
    for (let i = 0; i < 8; i += 1) entry.indicator.recordPing(simulateLatency(spec));
    render(entry);
  });
  updateSummary();
  live.textContent = '';

  let paused = false;
  const tick = () => {
    if (paused || document.hidden) return;
    cards.forEach((entry) => {
      entry.indicator.recordPing(simulateLatency(entry.spec));
      render(entry);
    });
  };
  setInterval(tick, PING_EVERY_MS);
  pauseBtn.addEventListener('click', () => {
    paused = !paused;
    pauseBtn.setAttribute('aria-pressed', String(paused));
    pauseBtn.textContent = paused ? 'Resume pings' : 'Pause pings';
  });
}

if (typeof document !== 'undefined') mount();

// Health pill and heartbeat for the VortexDEX matching engine.
// Pings on the demo page are simulated in the browser. Nothing is sent over the network.

export const STATUS = Object.freeze({
  operational: { label: 'Operational', lamp: 'green', summary: 'Orders are matching normally.' },
  degraded: { label: 'Degraded', lamp: 'amber', summary: 'Matching is slow and some heartbeats are missed. Expect wider fills.' },
  maintenance: { label: 'Maintenance', lamp: 'red', summary: 'Order entry is paused for an upgrade. Heartbeats are not counted.' },
});

// Round trip profile per state for the simulator: lowest ms, spread above that, and the
// share of heartbeats that get no reply.
const PROFILE = {
  operational: { base: 18, spread: 42, drop: 0.01 },
  degraded: { base: 120, spread: 780, drop: 0.15 },
};

// Fake round trip for one heartbeat. null means no reply, undefined means no heartbeat
// is sent at all (maintenance).
export function simulateHeartbeat(state, rng = Math.random) {
  const profile = PROFILE[state];
  if (!profile) return undefined;
  if (rng() < profile.drop) return null;
  return Math.round(profile.base + rng() * profile.spread);
}

// Nearest rank percentile of a list of numbers, or null for an empty list.
export function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.min(sorted.length, Math.max(1, Math.ceil((p / 100) * sorted.length)));
  return sorted[rank - 1];
}

export class CryptoExchangeProStatusIndicator {
  constructor({ service = 'Matching engine', status = 'operational', keep = 40, slowMs = 250, clock = () => Date.now() } = {}) {
    this.service = service;
    this.keep = keep;
    this.slowMs = slowMs;
    this.clock = clock;
    this.beats = [];
    this.status = null;
    this.changedAt = null;
    this.setStatus(status);
  }

  // Takes a known state in any letter case and returns its key. Anything else throws, so a
  // typo never shows a green lamp by accident.
  setStatus(state) {
    const key = typeof state === 'string' ? state.trim().toLowerCase() : '';
    if (!Object.prototype.hasOwnProperty.call(STATUS, key)) throw new RangeError(`Unknown status: ${state}`);
    if (key !== this.status) {
      this.status = key;
      this.changedAt = this.clock();
    }
    return key;
  }

  describe() {
    return { key: this.status, ...STATUS[this.status], changedAt: this.changedAt };
  }

  // A finite number of 0 or more is a reply. null, NaN, negatives, Infinity and non numbers
  // are a missed heartbeat. Nothing is stored during maintenance and null is returned.
  recordPing(latencyMs) {
    if (this.status === 'maintenance') return null;
    const ok = typeof latencyMs === 'number' && Number.isFinite(latencyMs) && latencyMs >= 0;
    const beat = { at: this.clock(), ok, ms: ok ? Math.round(latencyMs) : null };
    this.beats.push(beat);
    if (this.beats.length > this.keep) this.beats.splice(0, this.beats.length - this.keep);
    return beat;
  }

  // Uptime is replies divided by heartbeats in the window, rounded to 2 decimals.
  // Fields are null until there is data for them.
  getUptimeStats() {
    const replies = this.beats.filter((beat) => beat.ok).map((beat) => beat.ms);
    const total = this.beats.length;
    const last = total ? this.beats[total - 1] : null;
    const round2 = (n) => Math.round(n * 100) / 100;
    return {
      total,
      replies: replies.length,
      missed: total - replies.length,
      uptimePercent: total ? round2((replies.length / total) * 100) : null,
      avgMs: replies.length ? Math.round(replies.reduce((sum, ms) => sum + ms, 0) / replies.length) : null,
      p95Ms: percentile(replies, 95),
      slow: replies.filter((ms) => ms > this.slowMs).length,
      last,
    };
  }

  clearHistory() {
    this.beats = [];
  }

  /** Returns true when the service is currently in the operational state. */
  isOperational() {
    return (this.state ?? this.status) === 'operational';
  }
}

function mount() {
  const $ = (id) => document.getElementById(id);
  const engine = new CryptoExchangeProStatusIndicator();
  const card = $('health-card');
  const toggle = $('uptime-toggle');
  const pop = $('uptime-pop');
  const autoSwitch = $('auto-beat');
  const result = $('beat-result');
  let loop = null;

  const fmtMs = (ms) => (ms === null ? 'n/a' : `${ms} ms`);
  const clockText = (at) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

  const paintStatus = () => {
    const info = engine.describe();
    card.dataset.status = info.key;
    $('status-text').textContent = info.label;
    $('status-summary').textContent = info.summary;
    $('beat-now').disabled = info.key === 'maintenance';
  };

  const paintStats = () => {
    const stats = engine.getUptimeStats();
    const uptime = stats.uptimePercent === null ? 'no data' : `${stats.uptimePercent.toFixed(2)}%`;
    $('uptime-short').textContent = uptime;
    $('u-uptime').textContent = uptime;
    $('u-total').textContent = String(stats.total);
    $('u-missed').textContent = String(stats.missed);
    $('u-avg').textContent = fmtMs(stats.avgMs);
    $('u-p95').textContent = fmtMs(stats.p95Ms);
    $('u-slow').textContent = String(stats.slow);
    const rows = engine.beats.slice(-8).reverse().map((beat) => {
      const li = document.createElement('li');
      li.className = beat.ok ? (beat.ms > engine.slowMs ? 'is-slow' : 'is-ok') : 'is-missed';
      const time = document.createElement('time');
      time.dateTime = new Date(beat.at).toISOString();
      time.textContent = clockText(beat.at);
      const value = document.createElement('span');
      value.textContent = beat.ok ? `${beat.ms} ms${beat.ms > engine.slowMs ? ' (slow)' : ''}` : 'no reply';
      li.append(time, value);
      return li;
    });
    $('beat-log').replaceChildren(...rows);
  };

  // Manual heartbeats are announced. Automatic ones only refresh the numbers, so a screen
  // reader is not interrupted every two seconds.
  const beat = (announce) => {
    const entry = engine.recordPing(simulateHeartbeat(engine.status));
    if (!entry) {
      if (announce) result.textContent = 'Heartbeats are paused during maintenance.';
      return;
    }
    paintStats();
    if (announce) result.textContent = entry.ok ? `Heartbeat reply in ${entry.ms} ms.` : 'Heartbeat got no reply.';
  };

  const setAuto = (on) => {
    autoSwitch.setAttribute('aria-checked', String(on));
    clearInterval(loop);
    loop = on ? setInterval(() => { if (!document.hidden) beat(false); }, 2000) : null;
  };

  const openPop = (open) => {
    toggle.setAttribute('aria-expanded', String(open));
    pop.hidden = !open;
  };

  document.querySelectorAll('input[name="engine-status"]').forEach((radio) => {
    radio.addEventListener('change', () => {
      engine.setStatus(radio.value);
      paintStatus();
    });
  });

  $('beat-now').addEventListener('click', () => beat(true));
  autoSwitch.addEventListener('click', () => {
    const on = autoSwitch.getAttribute('aria-checked') !== 'true';
    setAuto(on);
    result.textContent = on ? 'Auto heartbeat on, every 2 seconds.' : 'Auto heartbeat off.';
  });
  $('clear-beats').addEventListener('click', () => {
    engine.clearHistory();
    paintStats();
    result.textContent = 'Heartbeat history cleared.';
  });

  toggle.addEventListener('click', () => openPop(pop.hidden));
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !pop.hidden) {
      openPop(false);
      toggle.focus();
    }
  });
  document.addEventListener('click', (event) => {
    if (!pop.hidden && !pop.contains(event.target) && !toggle.contains(event.target)) openPop(false);
  });

  $('service-name').textContent = engine.service;
  paintStatus();
  paintStats();
}

if (typeof document !== 'undefined') mount();

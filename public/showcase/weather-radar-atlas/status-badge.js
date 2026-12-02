// ATLAS-METEO Doppler feed health: a status pill for the radar node, a heartbeat strip and an uptime
// tooltip. Uptime is heartbeat based: the share of recent beats that were answered within the timeout.
// WeatherRadarAtlasStatusIndicator has no DOM code, and its clock is passed in so tests control time.

export const FEED_STATES = {
  operational: { label: 'Operational', note: 'Volume scans are arriving on schedule.' },
  degraded: { label: 'Degraded', note: 'Scans are arriving late or partial. Expect gaps in the loop.' },
  maintenance: { label: 'Maintenance', note: 'The antenna is parked for planned work. No new scans until it is back.' },
};

const oneDecimal = (value) => Math.round(value * 10) / 10;

export class WeatherRadarAtlasStatusIndicator {
  constructor({ state = 'operational', timeoutMs = 800, windowSize = 30, now = () => Date.now(), onStateChange = () => {} } = {}) {
    if (!Object.hasOwn(FEED_STATES, state)) throw new RangeError(`Unknown feed state "${state}"`);
    if (!(timeoutMs > 0)) throw new RangeError('timeoutMs must be above 0');
    this.state = state;
    this.timeoutMs = timeoutMs;
    this.windowSize = Math.max(1, Math.floor(windowSize));
    this.now = now;
    this.onStateChange = onStateChange;
    this.since = now();
    this.changes = [];
    this.beats = [];
  }

  // Case-insensitive. Returns the change, or null when the feed was already in that state.
  setStatus(state) {
    const next = String(state ?? '').trim().toLowerCase();
    if (!Object.hasOwn(FEED_STATES, next)) {
      throw new RangeError(`Unknown feed state "${state}". Use operational, degraded or maintenance.`);
    }
    if (next === this.state) return null;
    const change = { from: this.state, to: next, label: FEED_STATES[next].label, at: this.now() };
    this.state = next;
    this.since = change.at;
    this.changes.push(change);
    if (this.changes.length > 10) this.changes.shift();
    this.onStateChange(change);
    return change;
  }

  // latencyMs is how long the heartbeat took to answer, or null if it never did.
  // An answer slower than timeoutMs is kept for display but counts as missed.
  recordPing(latencyMs) {
    if (latencyMs !== null && (typeof latencyMs !== 'number' || !Number.isFinite(latencyMs) || latencyMs < 0)) {
      throw new TypeError('latencyMs must be a finite number of 0 or more, or null when there was no answer');
    }
    const latency = latencyMs === null ? null : Math.round(latencyMs);
    const beat = {
      at: this.now(),
      state: this.state,
      latencyMs: latency,
      ok: latency !== null && latency <= this.timeoutMs,
      late: latency !== null && latency > this.timeoutMs,
    };
    this.beats.push(beat);
    if (this.beats.length > this.windowSize) this.beats.splice(0, this.beats.length - this.windowSize);
    return beat;
  }

  // Numbers for the last windowSize heartbeats. Everything that needs at least one beat (or one
  // answered beat) is null until there is one, so the badge never shows a made-up 100%.
  getUptimeStats() {
    const total = this.beats.length;
    const good = this.beats.filter((beat) => beat.ok);
    const times = good.map((beat) => beat.latencyMs).sort((a, b) => a - b);
    const mid = Math.floor(times.length / 2);
    let streak = 0;
    for (let i = total - 1; i >= 0 && this.beats[i].ok; i -= 1) streak += 1;

    return {
      state: this.state,
      label: FEED_STATES[this.state].label,
      since: this.since,
      beats: total,
      answered: good.length,
      missed: total - good.length,
      late: this.beats.filter((beat) => beat.late).length,
      uptimePercent: total ? oneDecimal((good.length / total) * 100) : null,
      medianMs: times.length ? (times.length % 2 ? times[mid] : oneDecimal((times[mid - 1] + times[mid]) / 2)) : null,
      worstMs: times.length ? times[times.length - 1] : null,
      lastMs: total ? this.beats[total - 1].latencyMs : null,
      lastGoodAt: good.length ? good[good.length - 1].at : null,
      streak,
    };
  }
}

// Demo heartbeats, labelled as simulated on the page. Operational answers in 45-140 ms. Degraded
// answers in 250-1100 ms (so some run past the 800 ms timeout) and 1 in 10 never answers.
// Maintenance never answers.
export function simulateHeartbeat(state, random = Math.random) {
  if (state === 'maintenance') return null;
  if (state === 'degraded') return random() < 0.1 ? null : Math.round(250 + random() * 850);
  return Math.round(45 + random() * 95);
}

const BEAT_EVERY_MS = 1500;

function mount() {
  const $ = (id) => document.getElementById(id);
  const card = $('feed-card');
  const pill = $('feed-pill');
  const metrics = $('feed-metrics');
  const strip = $('beat-strip');
  const live = $('feed-live');
  const select = $('sim-state');
  const pause = $('pause-beats');
  if (!card || !pill || !metrics || !strip) return;

  const clockText = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const msText = (value) => (value === null ? '--' : `${value} ms`);

  const feed = new WeatherRadarAtlasStatusIndicator({
    onStateChange: ({ label }) => {
      // Clear first so the same text twice in a row is still read out.
      live.textContent = '';
      setTimeout(() => { live.textContent = `Doppler feed AM-07 is now ${label}.`; }, 50);
    },
  });
  $('m-timeout').textContent = String(feed.timeoutMs);

  // One bar per slot, oldest first. Empty slots stay as faint placeholders until the window fills.
  const bars = Array.from({ length: feed.windowSize }, () => {
    const bar = document.createElement('span');
    bar.className = 'beat empty';
    strip.append(bar);
    return bar;
  });

  function render() {
    const stats = feed.getUptimeStats();
    card.dataset.state = stats.state;
    $('pill-state').textContent = stats.label;
    $('state-note').textContent = FEED_STATES[stats.state].note;
    const uptime = stats.uptimePercent === null ? '--' : `${stats.uptimePercent.toFixed(1)}%`;
    $('uptime-value').textContent = uptime;
    $('m-uptime').textContent = uptime;
    $('m-answered').textContent = `${stats.answered} of ${stats.beats}`;
    $('m-missed').textContent = stats.late ? `${stats.missed} (${stats.late} late)` : String(stats.missed);
    $('m-median').textContent = msText(stats.medianMs);
    $('m-worst').textContent = msText(stats.worstMs);
    $('m-streak').textContent = `${stats.streak} beat${stats.streak === 1 ? '' : 's'}`;
    $('m-last').textContent = `${stats.label} since ${clockText(stats.since)}. ${stats.lastGoodAt === null ? 'No good heartbeat yet.' : `Last good heartbeat at ${clockText(stats.lastGoodAt)}.`}`;

    const offset = bars.length - feed.beats.length;
    bars.forEach((bar, i) => {
      const beat = feed.beats[i - offset];
      if (!beat) {
        bar.className = 'beat empty';
        bar.style.removeProperty('--h');
        return;
      }
      bar.className = `beat ${beat.ok ? 'ok' : 'miss'}`;
      // Answered beats grow with latency, from 25% up to full height at the timeout.
      const height = beat.ok ? 25 + (75 * beat.latencyMs) / feed.timeoutMs : 100;
      bar.style.setProperty('--h', `${Math.round(height)}%`);
    });
    const latest = feed.beats[feed.beats.length - 1];
    let latestText = 'got no answer';
    if (latest?.ok) latestText = `took ${latest.latencyMs} ms`;
    else if (latest?.late) latestText = `answered too late, after ${latest.latencyMs} ms`;
    strip.setAttribute('aria-label', stats.beats
      ? `Last ${stats.beats} heartbeats: ${stats.answered} answered, ${stats.missed} missed. Latest ${latestText}.`
      : 'No heartbeats yet');
  }

  const beat = () => {
    feed.recordPing(simulateHeartbeat(feed.state));
    render();
  };

  const setOpen = (open) => {
    pill.setAttribute('aria-expanded', String(open));
    metrics.hidden = !open;
  };
  pill.addEventListener('click', () => setOpen(pill.getAttribute('aria-expanded') !== 'true'));
  card.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || metrics.hidden) return;
    setOpen(false);
    pill.focus();
  });

  select.addEventListener('change', () => {
    feed.setStatus(select.value);
    beat();
  });
  $('send-beat').addEventListener('click', beat);

  // The button label says what it will do next, so it does not also need aria-pressed.
  let timer = null;
  let paused = false;
  const syncTimer = () => {
    clearInterval(timer);
    timer = paused || document.hidden ? null : setInterval(beat, BEAT_EVERY_MS);
  };
  pause.addEventListener('click', () => {
    paused = !paused;
    pause.textContent = paused ? 'Resume heartbeats' : 'Pause heartbeats';
    syncTimer();
  });
  document.addEventListener('visibilitychange', syncTimer);

  select.value = feed.state;
  for (let i = 0; i < 12; i += 1) feed.recordPing(simulateHeartbeat(feed.state));
  render();
  syncTimer();
}

if (typeof document !== 'undefined') mount();

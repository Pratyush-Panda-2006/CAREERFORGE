// Renewable Microgrid dispatch countdown.
// A drift-compensated countdown to a grid event such as a peak-tariff window or
// a battery dispatch start. The
// target can be typed as wall-clock time in any IANA timezone (resolved with
// Intl.DateTimeFormat, no libraries). Every tick re-reads the clock and aims at
// the next whole-second boundary of the remaining time, so a late timer never
// accumulates error. The engine has no DOM access and takes an injectable
// clock and scheduler so it can be tested without waiting.

export const TIMEZONES = [
  { id: 'UTC', label: 'UTC (grid reference time)' },
  { id: 'America/Chicago', label: 'Chicago (Central, wind belt)' },
  { id: 'America/Phoenix', label: 'Phoenix (Mountain, solar farms)' },
  { id: 'Europe/Madrid', label: 'Madrid (Iberian solar)' },
  { id: 'Europe/Copenhagen', label: 'Copenhagen (North Sea wind)' },
  { id: 'Africa/Johannesburg', label: 'Johannesburg (SAST)' },
  { id: 'Asia/Dubai', label: 'Dubai (Gulf solar parks)' },
  { id: 'Asia/Kolkata', label: 'Kolkata (India)' },
  { id: 'Australia/Perth', label: 'Perth (Western Australia)' }
];

export const PAGE_CONFIG = {
  defaultTimezone: 'Asia/Dubai',
  defaultOffsetMs: 75 * 1000,
  quickEvents: [
    { id: 'dispatch', label: 'Battery dispatch in 30 s', offsetMs: 30 * 1000 },
    { id: 'peak', label: 'Peak tariff in 5 min', offsetMs: 5 * 60 * 1000 },
    { id: 'sunrise', label: 'Solar ramp in 2 h', offsetMs: 2 * 3600 * 1000 },
    { id: 'service', label: 'Inverter service in 3 d', offsetMs: 3 * 86400 * 1000 }
  ]
};

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/* ------------------------------------------------------------------ */
/* Pure helpers                                                         */
/* ------------------------------------------------------------------ */

// Whole days/hours/minutes/seconds left. Seconds are rounded UP, so the clock
// shows 00:00:01 until the very last millisecond and hits zero exactly at the
// target. Past targets, NaN and non-finite input all clamp to zero.
export function computeRemaining(targetMs, nowMs) {
  const diff = Number(targetMs) - Number(nowMs);
  if (!Number.isFinite(diff) || diff <= 0) {
    return { totalMs: 0, totalSeconds: 0, days: 0, hours: 0, minutes: 0, seconds: 0, expired: true };
  }
  const totalSeconds = Math.ceil(diff / SECOND);
  return {
    totalMs: diff,
    totalSeconds,
    days: Math.floor(totalSeconds / 86400),
    hours: Math.floor((totalSeconds % 86400) / 3600),
    minutes: Math.floor((totalSeconds % 3600) / 60),
    seconds: totalSeconds % 60,
    expired: false
  };
}

// Milliseconds until the next tick. The tick lands on the moment the displayed
// second changes (a multiple of one second before the target), never a fixed
// 1000 ms after the previous tick, which is what removes drift.
export function nextTickDelay(targetMs, nowMs) {
  const diff = Number(targetMs) - Number(nowMs);
  if (!Number.isFinite(diff) || diff <= 0) return 0;
  const toBoundary = diff % SECOND;
  return toBoundary === 0 ? SECOND : toBoundary;
}

// Share of the wait between arming and the event that has already passed,
// clamped to 0..1. A target at or before the start counts as fully elapsed.
export function windowProgress(startMs, targetMs, nowMs) {
  const span = Number(targetMs) - Number(startMs);
  const done = Number(nowMs) - Number(startMs);
  if (!Number.isFinite(span) || !Number.isFinite(done)) return 0;
  if (span <= 0) return 1;
  return Math.min(1, Math.max(0, done / span));
}

export function pad2(n) {
  return String(Math.max(0, Math.trunc(n))).padStart(2, '0');
}

export function isValidTimezone(tz) {
  if (typeof tz !== 'string' || tz.trim() === '') return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch (err) {
    return false;
  }
}

// Human readable date and time of an instant in a given zone. An unknown zone
// falls back to UTC instead of throwing, so the page never blanks.
export function formatInTimezone(date, tz) {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return 'Invalid date';
  const zone = isValidTimezone(tz) ? tz : 'UTC';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    timeZoneName: 'short'
  }).format(d);
}

// Offset (zone minus UTC) in ms of a zone at a given instant.
export function getZoneOffsetMs(utcMs, tz) {
  const zone = isValidTimezone(tz) ? tz : 'UTC';
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  }).formatToParts(new Date(utcMs));
  const v = {};
  for (const p of parts) if (p.type !== 'literal') v[p.type] = Number(p.value);
  const asUtc = Date.UTC(v.year, v.month - 1, v.day, v.hour % 24, v.minute, v.second);
  return asUtc - Math.floor(utcMs / SECOND) * SECOND;
}

const LOCAL_RE = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/;
const OFFSET_RE = /(Z|[+-]\d{2}:?\d{2})$/i;

// "2027-01-01T09:30" -> parts, or null when malformed or out of range
// (month 13, 30 February, hour 24 ...).
export function parseWallClock(text) {
  const m = LOCAL_RE.exec(String(text).trim());
  if (!m) return null;
  const [y, mo, d, h, mi, s] = [m[1], m[2], m[3], m[4], m[5], m[6] || '0'].map(Number);
  const probe = new Date(Date.UTC(y, mo - 1, d, h, mi, s));
  if (
    probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d ||
    probe.getUTCHours() !== h || probe.getUTCMinutes() !== mi || probe.getUTCSeconds() !== s
  ) return null;
  return { y, mo, d, h, mi, s };
}

// Wall-clock time in a zone -> UTC milliseconds. Two passes handle zones whose
// offset changes (DST) between the first guess and the real instant. A time
// that does not exist (spring-forward gap) resolves to the instant just after.
export function zonedWallClockToUtcMs(text, tz) {
  const w = parseWallClock(text);
  if (!w) return NaN;
  const zone = isValidTimezone(tz) ? tz : 'UTC';
  const guess = Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s);
  let utc = guess - getZoneOffsetMs(guess, zone);
  const second = getZoneOffsetMs(utc, zone);
  utc = guess - second;
  return utc;
}

// Value for <input type="datetime-local"> of an instant seen in a zone.
export function toWallClockInput(utcMs, tz) {
  const zone = isValidTimezone(tz) ? tz : 'UTC';
  const shifted = new Date(utcMs + getZoneOffsetMs(utcMs, zone));
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}` +
    `T${pad2(shifted.getUTCHours())}:${pad2(shifted.getUTCMinutes())}:${pad2(shifted.getUTCSeconds())}`;
}

// Throttled text for the aria-live region: only whole minutes, then the final
// ten seconds, so a screen reader is not read 86400 updates a day.
export function describeForAnnouncement(rem) {
  if (rem.expired) return 'The grid event window is open.';
  const bits = [];
  if (rem.days) bits.push(`${rem.days} ${rem.days === 1 ? 'day' : 'days'}`);
  if (rem.hours) bits.push(`${rem.hours} ${rem.hours === 1 ? 'hour' : 'hours'}`);
  if (rem.minutes) bits.push(`${rem.minutes} ${rem.minutes === 1 ? 'minute' : 'minutes'}`);
  if (rem.totalSeconds <= 60) bits.push(`${rem.seconds || 60} seconds`);
  return `${bits.join(' ')} until the grid event.`;
}

export function shouldAnnounce(rem, prev) {
  if (!prev) return true;
  if (rem.expired !== prev.expired) return true;
  if (rem.totalSeconds <= 10) return rem.totalSeconds !== prev.totalSeconds;
  if (rem.totalSeconds <= 60) return rem.totalSeconds === 60 || rem.totalSeconds === 30;
  return Math.floor((rem.totalSeconds - 1) / 60) !== Math.floor((prev.totalSeconds - 1) / 60);
}

/* ------------------------------------------------------------------ */
/* Engine                                                               */
/* ------------------------------------------------------------------ */

export class RenewableMicrogridCountdown {
  constructor(options = {}) {
    this.now = options.now || (() => Date.now());
    this.setTimer = options.setTimeout || ((fn, ms) => globalThis.setTimeout(fn, ms));
    this.clearTimer = options.clearTimeout || ((id) => globalThis.clearTimeout(id));
    this.timezone = isValidTimezone(options.timezone) ? options.timezone : 'UTC';
    this.onTick = typeof options.onTick === 'function' ? options.onTick : () => {};
    this.onComplete = typeof options.onComplete === 'function' ? options.onComplete : () => {};
    this.targetMs = null;
    this.timerId = null;
    this.running = false;
    this.completed = false;
    this.tickCount = 0;
  }

  setTimezone(tz) {
    if (!isValidTimezone(tz)) throw new RangeError(`Unknown timezone: ${tz}`);
    this.timezone = tz;
  }

  computeRemaining(targetMs, nowMs) {
    return computeRemaining(targetMs, nowMs);
  }

  formatInTimezone(date, tz) {
    return formatInTimezone(date, tz || this.timezone);
  }

  // Accepts a full ISO string with Z or an offset, or a wall-clock string
  // ("2027-01-01T09:30") read in this.timezone. Returns the first state.
  resolveTarget(targetIso) {
    const text = String(targetIso == null ? '' : targetIso).trim();
    if (!text) return NaN;
    if (OFFSET_RE.test(text) && /T/.test(text)) return Date.parse(text);
    return zonedWallClockToUtcMs(text, this.timezone);
  }

  start(targetIso) {
    const target = this.resolveTarget(targetIso);
    if (!Number.isFinite(target)) throw new RangeError(`Invalid target date: ${targetIso}`);
    this.stop();
    this.targetMs = target;
    this.completed = false;
    this.running = true;
    this.tickCount = 0;
    this.tick();
    return this.getState();
  }

  tick() {
    if (!this.running) return null;
    this.timerId = null;
    const rem = computeRemaining(this.targetMs, this.now());
    this.tickCount += 1;
    this.onTick(rem, this);
    if (rem.expired) {
      this.running = false;
      this.completed = true;
      this.onComplete(this.targetMs, this);
      return rem;
    }
    // Aim at the next second boundary using the clock as it is right now.
    const delay = Math.max(1, nextTickDelay(this.targetMs, this.now()));
    this.timerId = this.setTimer(() => this.tick(), delay);
    return rem;
  }

  // Re-sync immediately, e.g. when a background tab becomes visible again.
  resync() {
    if (!this.running) return null;
    if (this.timerId !== null) this.clearTimer(this.timerId);
    this.timerId = null;
    return this.tick();
  }

  stop() {
    if (this.timerId !== null) this.clearTimer(this.timerId);
    this.timerId = null;
    this.running = false;
  }

  reset() {
    this.stop();
    this.targetMs = null;
    this.completed = false;
    this.tickCount = 0;
  }

  getState() {
    return {
      running: this.running,
      completed: this.completed,
      targetMs: this.targetMs,
      timezone: this.timezone,
      remaining: this.targetMs === null ? null : computeRemaining(this.targetMs, this.now())
    };
  }
}

/* ------------------------------------------------------------------ */
/* DOM layer                                                            */
/* ------------------------------------------------------------------ */

const UNITS = ['days', 'hours', 'minutes', 'seconds'];

function unitText(unit, value) {
  return unit === 'days' && value > 99 ? String(value) : pad2(value);
}

export function initCountdown(doc = globalThis.document) {
  const root = doc.querySelector('[data-countdown]');
  if (!root) return null;
  const $ = (role) => root.querySelector(`[data-role="${role}"]`);
  const cards = {};
  for (const u of UNITS) cards[u] = root.querySelector(`[data-unit="${u}"]`);
  const dateInput = $('target');
  const zoneSelect = $('timezone');
  const startBtn = $('start');
  const resetBtn = $('reset');
  const errorEl = $('error');
  const targetOut = $('target-out');
  const localOut = $('local-out');
  const liveEl = $('live');
  const banner = $('banner');
  const stage = $('stage');
  const meter = $('meter');
  const meterFill = $('meter-fill');
  const reduceMotion = typeof globalThis.matchMedia === 'function' &&
    globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches;

  for (const z of TIMEZONES) {
    const opt = doc.createElement('option');
    opt.value = z.id;
    opt.textContent = z.label;
    zoneSelect.append(opt);
  }
  zoneSelect.value = PAGE_CONFIG.defaultTimezone;

  let previous = null;
  let lastShown = {};
  let armedAt = 0;

  const paint = (rem, flip) => {
    for (const u of UNITS) {
      const card = cards[u];
      const text = unitText(u, rem[u]);
      if (lastShown[u] === text) continue;
      lastShown[u] = text;
      const digits = card.querySelector('.cd-digits');
      digits.textContent = text;
      card.setAttribute('aria-label', `${rem[u]} ${u}`);
      if (flip && !reduceMotion) {
        card.classList.remove('is-flip');
        void card.offsetWidth; // restart the animation
        card.classList.add('is-flip');
      }
    }
  };

  const paintMeter = (rem) => {
    const pct = Math.round(windowProgress(armedAt, countdown.targetMs, countdown.now()) * 100);
    meterFill.style.width = `${pct}%`;
    meter.setAttribute('aria-valuenow', String(pct));
    meter.setAttribute('aria-valuetext', rem.expired ? 'Event window reached' : `${pct} percent of the wait has passed`);
  };

  const announce = (rem) => {
    if (!shouldAnnounce(rem, previous)) { previous = rem; return; }
    previous = rem;
    liveEl.textContent = describeForAnnouncement(rem);
  };

  const showError = (msg) => {
    errorEl.textContent = msg;
    errorEl.hidden = !msg;
    dateInput.setAttribute('aria-invalid', msg ? 'true' : 'false');
  };

  const countdown = new RenewableMicrogridCountdown({
    timezone: PAGE_CONFIG.defaultTimezone,
    onTick: (rem) => {
      paint(rem, rem.totalSeconds !== 0);
      paintMeter(rem);
      announce(rem);
      root.classList.toggle('is-urgent', !rem.expired && rem.totalSeconds <= 10);
    },
    onComplete: () => {
      root.classList.remove('is-urgent');
      root.classList.add('is-complete');
      stage.dataset.state = 'live';
      banner.hidden = false;
      startBtn.textContent = 'Arm countdown';
    }
  });

  const showTarget = () => {
    if (countdown.targetMs === null) {
      targetOut.textContent = '-';
      localOut.textContent = '-';
      return;
    }
    targetOut.textContent = formatInTimezone(new Date(countdown.targetMs), countdown.timezone);
    localOut.textContent = formatInTimezone(new Date(countdown.targetMs), 'UTC');
  };

  const begin = () => {
    showError('');
    countdown.setTimezone(zoneSelect.value);
    if (!dateInput.value) { showError('Pick the grid event date and time first.'); dateInput.focus(); return; }
    try {
      previous = null;
      lastShown = {};
      root.classList.remove('is-complete', 'is-urgent');
      banner.hidden = true;
      stage.dataset.state = 'counting';
      armedAt = countdown.now();
      countdown.start(dateInput.value);
      showTarget();
      startBtn.textContent = 'Re-arm countdown';
    } catch (err) {
      stage.dataset.state = 'idle';
      showError('That date is not valid. Use a real calendar date and time.');
      dateInput.focus();
    }
  };

  const setTarget = (offsetMs) => {
    const t = countdown.now() + offsetMs;
    dateInput.value = toWallClockInput(t, zoneSelect.value).slice(0, 19);
  };

  const reset = () => {
    countdown.reset();
    previous = null;
    lastShown = {};
    showError('');
    root.classList.remove('is-complete', 'is-urgent');
    banner.hidden = true;
    stage.dataset.state = 'idle';
    paint(computeRemaining(0, 0), false);
    meterFill.style.width = '0%';
    meter.setAttribute('aria-valuenow', '0');
    meter.setAttribute('aria-valuetext', 'No event armed');
    liveEl.textContent = 'Countdown reset.';
    showTarget();
    startBtn.textContent = 'Arm countdown';
    setTarget(PAGE_CONFIG.defaultOffsetMs);
  };

  startBtn.addEventListener('click', begin);
  resetBtn.addEventListener('click', reset);
  root.querySelectorAll('[data-quick]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const event = PAGE_CONFIG.quickEvents.find((q) => q.id === btn.dataset.quick);
      if (!event) return;
      setTarget(event.offsetMs);
      begin();
    });
  });
  zoneSelect.addEventListener('change', () => {
    // Keep the same instant but show it as wall-clock time of the new zone.
    if (countdown.targetMs !== null && countdown.running) {
      countdown.setTimezone(zoneSelect.value);
      dateInput.value = toWallClockInput(countdown.targetMs, zoneSelect.value);
      showTarget();
    } else {
      countdown.setTimezone(zoneSelect.value);
    }
  });
  dateInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') begin(); });
  doc.addEventListener('visibilitychange', () => { if (!doc.hidden) countdown.resync(); });

  paint(computeRemaining(0, 0), false);
  meter.setAttribute('aria-valuenow', '0');
  meter.setAttribute('aria-valuetext', 'No event armed');
  stage.dataset.state = 'idle';
  setTarget(PAGE_CONFIG.defaultOffsetMs);
  doc.defaultView.__microgridCountdown = countdown;
  return countdown;
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => initCountdown());
  } else {
    initCountdown();
  }
}

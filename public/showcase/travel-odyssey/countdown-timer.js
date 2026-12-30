// Odyssey Expeditions departure countdown.
// A drift-compensated countdown to the moment an expedition departs. The
// departure can be typed as wall-clock time in the destination's own IANA
// timezone (resolved with Intl.DateTimeFormat, no libraries). Every tick
// re-reads the clock and aims at the next whole-second boundary of the
// remaining time, so a late timer never accumulates error. The engine has no
// DOM access and takes an injectable clock and scheduler so it can be tested
// without waiting.

export const TIMEZONES = [
  { id: 'UTC', label: 'UTC (Coordinated Universal Time)' },
  { id: 'Atlantic/Reykjavik', label: 'Reykjavik' },
  { id: 'America/Punta_Arenas', label: 'Punta Arenas (Patagonia)' },
  { id: 'Asia/Tokyo', label: 'Tokyo / Kyoto' },
  { id: 'Europe/London', label: 'London' },
  { id: 'America/New_York', label: 'New York' },
  { id: 'Asia/Kolkata', label: 'Mumbai / Delhi' },
  { id: 'Australia/Sydney', label: 'Sydney' }
];

export const EXPEDITIONS = [
  { id: 'iceland', name: 'Iceland Aurora Circuit', tagline: '9 nights under the northern lights', timezone: 'Atlantic/Reykjavik', offsetMs: 6 * 3600 * 1000 },
  { id: 'patagonia', name: 'Patagonia Ridge Trek', tagline: '12 days across the Torres del Paine massif', timezone: 'America/Punta_Arenas', offsetMs: 2 * 86400 * 1000 },
  { id: 'kyoto', name: 'Kyoto Autumn Pilgrimage', tagline: '7 days of temples, tea houses and maple valleys', timezone: 'Asia/Tokyo', offsetMs: 10 * 60 * 1000 }
];

export const PAGE_CONFIG = {
  defaultExpedition: 'iceland',
  defaultOffsetMs: 90 * 1000,
  quickDepartures: [
    { id: 'in45s', label: 'In 45 seconds', offsetMs: 45 * 1000 },
    { id: 'in10m', label: 'In 10 minutes', offsetMs: 10 * 60 * 1000 },
    { id: 'in6h', label: 'In 6 hours', offsetMs: 6 * 3600 * 1000 },
    { id: 'in30d', label: 'In 30 days', offsetMs: 30 * 86400 * 1000 }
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
// shows 00:00:01 until the very last millisecond and reaches zero exactly at
// the departure. Past targets, NaN and non-finite input clamp to zero.
export function computeRemaining(targetMs, nowMs) {
  const diff = Number(targetMs) - Number(nowMs);
  if (!Number.isFinite(diff) || diff <= 0) {
    return { totalMs: 0, totalSeconds: 0, days: 0, hours: 0, minutes: 0, seconds: 0, expired: true };
  }
  const totalSeconds = Math.ceil(diff / SECOND);
  return {
    totalMs: diff,
    totalSeconds,
    days: Math.floor(totalSeconds / (DAY / SECOND)),
    hours: Math.floor((totalSeconds % (DAY / SECOND)) / (HOUR / SECOND)),
    minutes: Math.floor((totalSeconds % (HOUR / SECOND)) / (MINUTE / SECOND)),
    seconds: totalSeconds % 60,
    expired: false
  };
}

// Milliseconds until the next tick. The tick lands on the moment the shown
// second changes (a whole number of seconds before departure), never a fixed
// 1000 ms after the previous tick, which is what removes drift.
export function nextTickDelay(targetMs, nowMs) {
  const diff = Number(targetMs) - Number(nowMs);
  if (!Number.isFinite(diff) || diff <= 0) return 0;
  const toBoundary = diff % SECOND;
  return toBoundary === 0 ? SECOND : toBoundary;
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

// Readable date and time of an instant in a zone. An unknown zone falls back
// to UTC instead of throwing, so the page never blanks.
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
// offset changes (DST) between the first guess and the real instant.
export function zonedWallClockToUtcMs(text, tz) {
  const w = parseWallClock(text);
  if (!w) return NaN;
  const zone = isValidTimezone(tz) ? tz : 'UTC';
  const guess = Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s);
  const first = guess - getZoneOffsetMs(guess, zone);
  return guess - getZoneOffsetMs(first, zone);
}

// Value for <input type="datetime-local"> of an instant seen in a zone.
export function toWallClockInput(utcMs, tz) {
  const zone = isValidTimezone(tz) ? tz : 'UTC';
  const shifted = new Date(utcMs + getZoneOffsetMs(utcMs, zone));
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}` +
    `T${pad2(shifted.getUTCHours())}:${pad2(shifted.getUTCMinutes())}:${pad2(shifted.getUTCSeconds())}`;
}

// Throttled text for the aria-live region: whole minutes, then the final
// seconds, so a screen reader is not read 86400 updates a day.
export function describeForAnnouncement(rem, name = 'departure') {
  if (rem.expired) return `${name} is boarding now.`;
  const bits = [];
  if (rem.days) bits.push(`${rem.days} ${rem.days === 1 ? 'day' : 'days'}`);
  if (rem.hours) bits.push(`${rem.hours} ${rem.hours === 1 ? 'hour' : 'hours'}`);
  if (rem.minutes) bits.push(`${rem.minutes} ${rem.minutes === 1 ? 'minute' : 'minutes'}`);
  if (rem.totalSeconds <= 60) bits.push(`${rem.seconds || 60} seconds`);
  return `${bits.join(' ')} until ${name}.`;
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

export class TravelOdysseyCountdown {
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
  // ("2027-01-01T09:30") read in this.timezone. NaN when unusable.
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
  const voyageName = $('voyage-name');
  const voyageTag = $('voyage-tag');
  const reduceMotion = typeof globalThis.matchMedia === 'function' &&
    globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches;

  for (const z of TIMEZONES) {
    const opt = doc.createElement('option');
    opt.value = z.id;
    opt.textContent = z.label;
    zoneSelect.append(opt);
  }

  let expedition = EXPEDITIONS.find((e) => e.id === PAGE_CONFIG.defaultExpedition) || EXPEDITIONS[0];
  zoneSelect.value = expedition.timezone;

  let previous = null;
  let lastShown = {};

  const paint = (rem, flip) => {
    for (const u of UNITS) {
      const card = cards[u];
      const text = unitText(u, rem[u]);
      if (lastShown[u] === text) continue;
      lastShown[u] = text;
      card.querySelector('.to-digits').textContent = text;
      card.setAttribute('aria-label', `${rem[u]} ${u}`);
      if (flip && !reduceMotion) {
        card.classList.remove('is-flip');
        void card.offsetWidth; // restart the animation
        card.classList.add('is-flip');
      }
    }
  };

  const announce = (rem) => {
    const speak = shouldAnnounce(rem, previous);
    previous = rem;
    if (speak) liveEl.textContent = describeForAnnouncement(rem, expedition.name);
  };

  const showError = (msg) => {
    errorEl.textContent = msg;
    errorEl.hidden = !msg;
    dateInput.setAttribute('aria-invalid', msg ? 'true' : 'false');
  };

  const countdown = new TravelOdysseyCountdown({
    timezone: expedition.timezone,
    onTick: (rem) => {
      paint(rem, rem.totalSeconds !== 0);
      announce(rem);
      root.classList.toggle('is-urgent', !rem.expired && rem.totalSeconds <= 10);
    },
    onComplete: () => {
      root.classList.remove('is-urgent');
      root.classList.add('is-complete');
      stage.dataset.state = 'boarding';
      banner.hidden = false;
      startBtn.textContent = 'Start countdown';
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
    if (!dateInput.value) { showError('Pick a departure date and time first.'); dateInput.focus(); return; }
    try {
      previous = null;
      lastShown = {};
      root.classList.remove('is-complete', 'is-urgent');
      banner.hidden = true;
      stage.dataset.state = 'counting';
      countdown.start(dateInput.value);
      showTarget();
      startBtn.textContent = 'Restart countdown';
    } catch (err) {
      stage.dataset.state = 'idle';
      showError('That date is not valid. Use a real calendar date and time.');
      dateInput.focus();
    }
  };

  const setTarget = (offsetMs) => {
    dateInput.value = toWallClockInput(countdown.now() + offsetMs, zoneSelect.value);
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
    liveEl.textContent = 'Countdown reset.';
    showTarget();
    startBtn.textContent = 'Start countdown';
    setTarget(PAGE_CONFIG.defaultOffsetMs);
  };

  const voyageButtons = root.querySelectorAll('[data-expedition]');
  const chooseExpedition = (id) => {
    const found = EXPEDITIONS.find((e) => e.id === id);
    if (!found) return;
    expedition = found;
    zoneSelect.value = found.timezone;
    countdown.setTimezone(found.timezone);
    voyageName.textContent = found.name;
    voyageTag.textContent = found.tagline;
    voyageButtons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.expedition === id)));
    if (!countdown.running) setTarget(found.offsetMs);
  };

  voyageButtons.forEach((btn) => {
    btn.addEventListener('click', () => chooseExpedition(btn.dataset.expedition));
  });
  startBtn.addEventListener('click', begin);
  resetBtn.addEventListener('click', reset);
  root.querySelectorAll('[data-quick]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const evt = PAGE_CONFIG.quickDepartures.find((q) => q.id === btn.dataset.quick);
      if (!evt) return;
      setTarget(evt.offsetMs);
      begin();
    });
  });
  zoneSelect.addEventListener('change', () => {
    countdown.setTimezone(zoneSelect.value);
    // Keep the same instant but show it as the wall-clock time of the new zone.
    if (countdown.targetMs !== null && countdown.running) {
      dateInput.value = toWallClockInput(countdown.targetMs, zoneSelect.value);
      showTarget();
    }
  });
  dateInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') begin(); });
  doc.addEventListener('visibilitychange', () => { if (!doc.hidden) countdown.resync(); });

  paint(computeRemaining(0, 0), false);
  stage.dataset.state = 'idle';
  chooseExpedition(expedition.id);
  return countdown;
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => initCountdown());
  } else {
    initCountdown();
  }
}

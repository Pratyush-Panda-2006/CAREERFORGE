/*
 * Automotive Hypercar - hot lap stopwatch.
 * Pure engine (AutomotiveHypercarLapStopwatch) plus a small DOM controller that
 * only runs when a document exists, so the engine can be unit tested in Node.
 */

const MS_PER_SECOND = 1000;
const MS_PER_MINUTE = 60 * MS_PER_SECOND;
const MS_PER_HOUR = 60 * MS_PER_MINUTE;

const defaultClock = () =>
  typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();

/** Format milliseconds as M:SS.mmm style text: MM:SS.mmm, H:MM:SS.mmm from one hour up. */
export function formatMs(ms) {
  const value = Number.isFinite(ms) ? Math.max(0, Math.round(ms)) : 0;
  const hours = Math.floor(value / MS_PER_HOUR);
  const minutes = Math.floor((value % MS_PER_HOUR) / MS_PER_MINUTE);
  const seconds = Math.floor((value % MS_PER_MINUTE) / MS_PER_SECOND);
  const millis = value % MS_PER_SECOND;
  const body = `${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, '0')}:${body}`;
  return `${String(minutes).padStart(2, '0')}:${body}`;
}

/** Signed gap text such as +00:01.250 or -00:00.400. Null gives an em dash. */
export function formatDelta(ms) {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return '\u2014';
  const rounded = Math.round(ms);
  if (rounded === 0) return '\u00b100:00.000';
  return `${rounded > 0 ? '+' : '-'}${formatMs(Math.abs(rounded))}`;
}

function csvCell(value) {
  const text = String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export class AutomotiveHypercarLapStopwatch {
  /**
   * @param {() => number} clock monotonic millisecond clock, performance.now by default
   */
  constructor(clock = defaultClock) {
    this.clock = clock;
    this.running = false;
    this.startedAt = 0;
    this.accumulated = 0;
    this.lastLapTotal = 0;
    this.laps = [];
  }

  /** Read the clock but never let it run backwards past the last start mark. */
  _now() {
    const t = Number(this.clock());
    if (!Number.isFinite(t)) return this.startedAt;
    return this.running ? Math.max(t, this.startedAt) : t;
  }

  /** Total elapsed running time in milliseconds. */
  getElapsed() {
    if (!this.running) return this.accumulated;
    return this.accumulated + (this._now() - this.startedAt);
  }

  /** Time since the last lap was recorded (the lap currently being driven). */
  getCurrentLap() {
    return Math.max(0, this.getElapsed() - this.lastLapTotal);
  }

  start() {
    if (this.running) return false;
    this.startedAt = Number(this.clock());
    if (!Number.isFinite(this.startedAt)) this.startedAt = 0;
    this.running = true;
    return true;
  }

  pause() {
    if (!this.running) return false;
    this.accumulated += this._now() - this.startedAt;
    this.running = false;
    return true;
  }

  /**
   * Record a lap at the current elapsed time. Returns the lap, or null when no
   * time has passed since the previous lap (nothing started, or a double press
   * inside the same millisecond), so a zero-length lap never pollutes the stats.
   */
  recordLap() {
    const total = this.getElapsed();
    const split = total - this.lastLapTotal;
    if (!(split > 0)) return null;
    const lap = { index: this.laps.length + 1, split, total };
    this.laps.push(lap);
    this.lastLapTotal = total;
    return lap;
  }

  reset() {
    this.running = false;
    this.startedAt = 0;
    this.accumulated = 0;
    this.lastLapTotal = 0;
    this.laps = [];
  }

  /**
   * Summary of all laps. Each lap carries deltaPrev (split minus the previous
   * split, null for lap 1), deltaBest (split minus the fastest split) and
   * deltaAvg (split minus the mean split). Fastest and slowest flags are only
   * set from two laps up, and ties go to the earliest lap.
   */
  getLapStats() {
    const count = this.laps.length;
    if (count === 0) {
      return { count: 0, fastest: null, slowest: null, average: 0, totalLapTime: 0, laps: [] };
    }
    let fastest = this.laps[0];
    let slowest = this.laps[0];
    let sum = 0;
    for (const lap of this.laps) {
      sum += lap.split;
      if (lap.split < fastest.split) fastest = lap;
      if (lap.split > slowest.split) slowest = lap;
    }
    const average = sum / count;
    const flag = count >= 2;
    const laps = this.laps.map((lap, i) => ({
      index: lap.index,
      split: lap.split,
      total: lap.total,
      deltaPrev: i === 0 ? null : lap.split - this.laps[i - 1].split,
      deltaBest: lap.split - fastest.split,
      deltaAvg: lap.split - average,
      isFastest: flag && lap === fastest,
      isSlowest: flag && lap === slowest,
    }));
    return {
      count,
      fastest: { index: fastest.index, split: fastest.split, total: fastest.total },
      slowest: { index: slowest.index, split: slowest.split, total: slowest.total },
      average,
      totalLapTime: sum,
      laps,
    };
  }

  toJSON() {
    return JSON.stringify(this.getLapStats(), null, 2);
  }

  toCSV() {
    const rows = ['lap,split_ms,delta_prev_ms,delta_best_ms,delta_avg_ms,total_ms,flag'];
    for (const l of this.getLapStats().laps) {
      const flag = l.isFastest ? 'fastest' : l.isSlowest ? 'slowest' : '';
      rows.push(
        [
          l.index,
          l.split.toFixed(3),
          l.deltaPrev === null ? '' : l.deltaPrev.toFixed(3),
          l.deltaBest.toFixed(3),
          l.deltaAvg.toFixed(3),
          l.total.toFixed(3),
          flag,
        ]
          .map(csvCell)
          .join(',')
      );
    }
    return rows.join('\n');
  }
}

/* ------------------------------------------------------------------ DOM */

function mountStopwatch(doc) {
  const root = doc.querySelector('[data-hl]');
  if (!root) return null;
  const q = (name) => root.querySelector(`[data-hl-${name}]`);
  const el = {
    display: q('display'),
    current: q('current'),
    gauge: q('gauge'),
    state: q('state'),
    start: q('start'),
    pause: q('pause'),
    lap: q('lap'),
    reset: q('reset'),
    exportJson: q('export-json'),
    exportCsv: q('export-csv'),
    body: q('body'),
    empty: q('empty'),
    count: q('count'),
    fastest: q('fastest'),
    slowest: q('slowest'),
    average: q('average'),
    live: q('live'),
  };
  const sw = new AutomotiveHypercarLapStopwatch();
  let frame = null;

  const paintClock = () => {
    el.display.textContent = formatMs(sw.getElapsed());
    const lapTime = sw.getCurrentLap();
    el.current.textContent = formatMs(lapTime);
    const best = sw.laps.length ? sw.getLapStats().fastest.split : 0;
    const ratio = best > 0 ? Math.min(1, lapTime / best) : 0;
    el.gauge.style.setProperty('--hl-fill', `${(ratio * 100).toFixed(1)}%`);
    el.gauge.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
    el.gauge.dataset.over = best > 0 && lapTime > best ? 'true' : 'false';
  };
  const loop = () => {
    paintClock();
    if (sw.running) frame = requestAnimationFrame(loop);
  };
  const stopLoop = () => {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
  };

  const announce = (text) => {
    el.live.textContent = '';
    el.live.textContent = text;
  };

  const paintButtons = () => {
    const started = sw.getElapsed() > 0;
    el.start.disabled = sw.running;
    el.pause.disabled = !sw.running;
    el.lap.disabled = !sw.running;
    el.reset.disabled = !started && sw.laps.length === 0;
    el.start.textContent = started && !sw.running ? 'Resume' : 'Start';
    root.dataset.state = sw.running ? 'running' : started ? 'paused' : 'idle';
    el.state.textContent = sw.running ? 'On track' : started ? 'In the pits' : 'Pit lane';
    const hasLaps = sw.laps.length > 0;
    el.exportJson.disabled = !hasLaps;
    el.exportCsv.disabled = !hasLaps;
  };

  const paintLaps = () => {
    const stats = sw.getLapStats();
    el.count.textContent = String(stats.count);
    el.fastest.textContent = stats.count ? `L${stats.fastest.index} \u00b7 ${formatMs(stats.fastest.split)}` : '\u2014';
    el.slowest.textContent = stats.count ? `L${stats.slowest.index} \u00b7 ${formatMs(stats.slowest.split)}` : '\u2014';
    el.average.textContent = stats.count ? formatMs(stats.average) : '\u2014';
    el.empty.hidden = stats.count > 0;
    el.body.textContent = '';
    for (const lap of stats.laps.slice().reverse()) {
      const tr = doc.createElement('tr');
      if (lap.isFastest) tr.className = 'is-fastest';
      if (lap.isSlowest) tr.className = 'is-slowest';
      const cells = [
        ['th', `Lap ${lap.index}`, 'hl-order'],
        ['td', formatMs(lap.split), 'hl-num'],
        ['td', formatDelta(lap.deltaPrev), `hl-num ${lap.deltaPrev === null ? '' : lap.deltaPrev > 0 ? 'is-over' : 'is-under'}`],
        ['td', formatDelta(lap.deltaBest), 'hl-num'],
        ['td', formatMs(lap.total), 'hl-num'],
      ];
      for (const [tag, text, cls] of cells) {
        const cell = doc.createElement(tag);
        if (tag === 'th') cell.scope = 'row';
        cell.className = cls.trim();
        cell.textContent = text;
        tr.appendChild(cell);
      }
      const badge = doc.createElement('td');
      if (lap.isFastest || lap.isSlowest) {
        const pill = doc.createElement('span');
        pill.className = `hl-badge ${lap.isFastest ? 'hl-badge--fast' : 'hl-badge--slow'}`;
        pill.textContent = lap.isFastest ? 'Fastest' : 'Slowest';
        badge.appendChild(pill);
      }
      tr.appendChild(badge);
      el.body.appendChild(tr);
    }
  };

  const doStart = () => {
    if (!sw.start()) return;
    paintButtons();
    stopLoop();
    loop();
    announce('Timer running, car on track');
  };
  const doPause = () => {
    if (!sw.pause()) return;
    stopLoop();
    paintClock();
    paintButtons();
    announce(`Paused at ${formatMs(sw.getElapsed())}`);
  };
  const doLap = () => {
    if (!sw.running) return;
    const lap = sw.recordLap();
    if (!lap) return;
    paintLaps();
    paintButtons();
    paintClock();
    announce(`Lap ${lap.index} in ${formatMs(lap.split)}`);
  };
  const doReset = () => {
    sw.reset();
    stopLoop();
    paintClock();
    paintLaps();
    paintButtons();
    announce('Timer reset');
  };
  const download = (content, filename, type) => {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const a = doc.createElement('a');
    a.href = url;
    a.download = filename;
    doc.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  el.start.addEventListener('click', doStart);
  el.pause.addEventListener('click', doPause);
  el.lap.addEventListener('click', doLap);
  el.reset.addEventListener('click', doReset);
  el.exportJson.addEventListener('click', () => {
    if (sw.laps.length) download(sw.toJSON(), 'hypercar-hot-laps.json', 'application/json');
  });
  el.exportCsv.addEventListener('click', () => {
    if (sw.laps.length) download(sw.toCSV(), 'hypercar-hot-laps.csv', 'text/csv');
  });

  // Keyboard shortcuts: Space start/pause, L lap, R reset. Typing fields and
  // links are left alone, and Space on a focused button keeps its native click.
  doc.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target;
    const tag = target && target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'A') return;
    const key = event.key.toLowerCase();
    if (event.key === ' ') {
      if (tag === 'BUTTON') return;
      event.preventDefault();
      if (sw.running) doPause();
      else doStart();
    } else if (key === 'l') {
      doLap();
    } else if (key === 'r') {
      doReset();
    }
  });

  paintClock();
  paintLaps();
  paintButtons();
  return sw;
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => mountStopwatch(document));
  } else {
    mountStopwatch(document);
  }
}

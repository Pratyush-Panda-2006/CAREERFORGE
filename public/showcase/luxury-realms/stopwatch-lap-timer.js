export class LuxuryRealmsLapStopwatch {
  #now;
  #startedAt = null;
  #elapsed = 0;
  #laps = [];

  constructor(now = () => performance.now()) {
    this.#now = now;
  }

  get running() { return this.#startedAt !== null; }

  getElapsedMs() {
    return this.#elapsed + (this.running ? Math.max(0, this.#now() - this.#startedAt) : 0);
  }

  start() {
    if (this.running) return false;
    this.#startedAt = this.#now();
    return true;
  }

  pause() {
    if (!this.running) return false;
    this.#elapsed = this.getElapsedMs();
    this.#startedAt = null;
    return true;
  }

  recordLap() {
    if (!this.running) return null;
    const totalMs = this.getElapsedMs();
    const previous = this.#laps.at(-1);
    const splitMs = totalMs - (previous?.totalMs ?? 0);
    const lap = {
      index: this.#laps.length + 1, totalMs, splitMs,
      deltaMs: previous ? splitMs - previous.splitMs : null,
    };
    this.#laps.push(lap);
    return { ...lap };
  }

  reset() {
    this.#startedAt = null;
    this.#elapsed = 0;
    this.#laps = [];
  }

  getLaps() { return this.#laps.map(lap => ({ ...lap })); }

  getLapStats() {
    if (!this.#laps.length) return { count: 0, fastest: null, slowest: null, averageMs: null };
    let fastest = this.#laps[0];
    let slowest = this.#laps[0];
    let sum = 0;
    for (const lap of this.#laps) {
      if (lap.splitMs < fastest.splitMs) fastest = lap;
      if (lap.splitMs > slowest.splitMs) slowest = lap;
      sum += lap.splitMs;
    }
    return { count: this.#laps.length, fastest: { ...fastest }, slowest: { ...slowest }, averageMs: sum / this.#laps.length };
  }
}

function formatTime(ms) {
  const total = Math.floor(Math.max(0, ms));
  const hours = Math.floor(total / 3600000);
  const minutes = Math.floor(total / 60000) % 60;
  const seconds = Math.floor(total / 1000) % 60;
  const pad = value => String(value).padStart(2, '0');
  return pad(hours) + ':' + pad(minutes) + ':' + pad(seconds) + '.' + String(total % 1000).padStart(3, '0');
}

function formatDelta(ms) {
  if (ms === null) return '—';
  return (ms > 0 ? '+' : ms < 0 ? '−' : '') + formatTime(Math.abs(ms));
}

function mountStopwatch() {
  const watch = new LuxuryRealmsLapStopwatch();
  const get = id => document.getElementById(id);
  const start = get('start');
  const pause = get('pause');
  const lap = get('lap');
  const reset = get('reset');
  let frame = null;

  function drawTime() {
    get('timer').textContent = formatTime(watch.getElapsedMs());
    if (watch.running) frame = requestAnimationFrame(drawTime);
    else frame = null;
  }

  function updateControls() {
    start.disabled = watch.running;
    pause.disabled = !watch.running;
    lap.disabled = !watch.running;
    reset.disabled = !watch.running && watch.getElapsedMs() === 0 && !watch.getLapStats().count;
    get('state').textContent = watch.running ? 'Running' : reset.disabled ? 'Ready' : 'Paused';
    get('state').dataset.state = watch.running ? 'running' : 'idle';
    for (const id of ['export-json', 'export-csv']) get(id).disabled = !watch.getLapStats().count;
  }

  function renderLaps() {
    const stats = watch.getLapStats();
    get('count').textContent = stats.count;
    get('best').textContent = stats.fastest ? formatTime(stats.fastest.splitMs) : '—';
    get('worst').textContent = stats.slowest ? formatTime(stats.slowest.splitMs) : '—';
    get('average').textContent = stats.averageMs === null ? '—' : formatTime(stats.averageMs);
    const rows = document.createDocumentFragment();
    const distinct = stats.count > 1 && stats.fastest.splitMs !== stats.slowest.splitMs;
    for (const entry of watch.getLaps()) {
      const row = document.createElement('tr');
      row.insertCell().textContent = entry.index;
      const split = row.insertCell();
      split.textContent = formatTime(entry.splitMs);
      if (distinct && (entry.splitMs === stats.fastest.splitMs || entry.splitMs === stats.slowest.splitMs)) {
        const badge = document.createElement('span');
        const fast = entry.splitMs === stats.fastest.splitMs;
        badge.className = 'lap-badge ' + (fast ? 'fast' : 'slow');
        badge.textContent = fast ? 'Fastest' : 'Slowest';
        split.append(' ', badge);
      }
      row.insertCell().textContent = formatTime(entry.totalMs);
      row.insertCell().textContent = formatDelta(entry.deltaMs);
      rows.append(row);
    }
    get('laps').replaceChildren(rows);
    get('empty').hidden = stats.count > 0;
    updateControls();
  }

  start.addEventListener('click', () => {
    if (watch.start() && frame === null) drawTime();
    updateControls();
  });
  pause.addEventListener('click', () => {
    watch.pause();
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    drawTime();
    updateControls();
  });
  lap.addEventListener('click', () => {
    watch.recordLap();
    renderLaps();
  });
  reset.addEventListener('click', () => {
    watch.reset();
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    drawTime();
    renderLaps();
  });

  function exportLaps(format) {
    const laps = watch.getLaps();
    const content = format === 'json' ? JSON.stringify(laps, null, 2) :
      ['lap,split_ms,total_ms,delta_ms', ...laps.map(l => [l.index, l.splitMs, l.totalMs, l.deltaMs ?? ''].join(','))].join('\n');
    const blob = new Blob([content], { type: format === 'json' ? 'application/json' : 'text/csv' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'luxury-realms-laps.' + format;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  get('export-json').addEventListener('click', () => exportLaps('json'));
  get('export-csv').addEventListener('click', () => exportLaps('csv'));
  drawTime();
  renderLaps();
}

if (typeof document !== 'undefined' && document.getElementById('lap-stopwatch')) mountStopwatch();

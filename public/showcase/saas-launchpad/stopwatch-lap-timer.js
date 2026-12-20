export function formatMs(ms) {
  const safe = Math.max(0, ms);
  const minutes = Math.floor(safe / 60000);
  const seconds = Math.floor((safe % 60000) / 1000);
  const millis = Math.floor(safe % 1000);
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

export class SaasLaunchpadLapStopwatch {
  constructor(nowFn = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())) {
    this.now = nowFn;
    this.running = false;
    this.startTime = 0;
    this.elapsedBeforePause = 0;
    this.laps = [];
    this.lastLapTotal = 0;
  }

  getElapsed() {
    if (!this.running) return this.elapsedBeforePause;
    return this.elapsedBeforePause + (this.now() - this.startTime);
  }

  start() {
    if (this.running) return;
    this.startTime = this.now();
    this.running = true;
  }

  pause() {
    if (!this.running) return;
    this.elapsedBeforePause += this.now() - this.startTime;
    this.running = false;
  }

  recordLap() {
    const total = this.getElapsed();
    const split = total - this.lastLapTotal;
    this.lastLapTotal = total;
    const lap = {
      index: this.laps.length + 1,
      split,
      total,
    };
    this.laps.push(lap);
    return lap;
  }

  reset() {
    this.running = false;
    this.startTime = 0;
    this.elapsedBeforePause = 0;
    this.lastLapTotal = 0;
    this.laps = [];
  }

  getLapStats() {
    if (this.laps.length === 0) {
      return { count: 0, fastest: null, slowest: null, average: 0, laps: [] };
    }
    let fastest = this.laps[0];
    let slowest = this.laps[0];
    let sum = 0;
    for (const lap of this.laps) {
      sum += lap.split;
      if (lap.split < fastest.split) fastest = lap;
      if (lap.split > slowest.split) slowest = lap;
    }
    const average = sum / this.laps.length;
    const enriched = this.laps.map((lap) => ({
      ...lap,
      delta: lap.split - average,
      isFastest: lap.index === fastest.index,
      isSlowest: lap.index === slowest.index,
    }));
    return {
      count: this.laps.length,
      fastest,
      slowest,
      average,
      laps: enriched,
    };
  }

  toJSON() {
    return JSON.stringify(this.getLapStats(), null, 2);
  }

  toCSV() {
    const stats = this.getLapStats();
    const rows = ['lap,split_ms,delta_ms,total_ms'];
    for (const l of stats.laps) {
      rows.push(`${l.index},${l.split.toFixed(3)},${l.delta.toFixed(3)},${l.total.toFixed(3)}`);
    }
    return rows.join('\n');
  }
}

if (typeof document !== 'undefined') {
  const sw = new SaasLaunchpadLapStopwatch();
  const display = document.getElementById('display');
  const startBtn = document.getElementById('startBtn');
  const pauseBtn = document.getElementById('pauseBtn');
  const lapBtn = document.getElementById('lapBtn');
  const resetBtn = document.getElementById('resetBtn');
  const lapTableBody = document.getElementById('lapTableBody');
  const lapCount = document.getElementById('lapCount');
  const fastestVal = document.getElementById('fastestVal');
  const slowestVal = document.getElementById('slowestVal');
  const avgVal = document.getElementById('avgVal');
  let rafId = null;

  const renderLaps = () => {
    const stats = sw.getLapStats();
    lapCount.textContent = String(stats.count);
    fastestVal.textContent = stats.fastest ? formatMs(stats.fastest.split) : '—';
    slowestVal.textContent = stats.slowest ? formatMs(stats.slowest.split) : '—';
    avgVal.textContent = stats.count ? formatMs(stats.average) : '—';
    lapTableBody.innerHTML = stats.laps
      .slice()
      .reverse()
      .map((l) => {
        const sign = l.delta >= 0 ? '+' : '-';
        const tag = l.isFastest
          ? '<span class="pill pill-fast">FASTEST</span>'
          : l.isSlowest
            ? '<span class="pill pill-slow">SLOWEST</span>'
            : '';
        return `<tr>
          <td>#${l.index}</td>
          <td>${formatMs(l.split)}</td>
          <td>${sign}${formatMs(Math.abs(l.delta))}</td>
          <td>${formatMs(l.total)}</td>
          <td>${tag}</td>
        </tr>`;
      })
      .join('');
  };

  const tick = () => {
    display.textContent = formatMs(sw.getElapsed());
    if (sw.running) rafId = requestAnimationFrame(tick);
  };

  const download = (content, filename, type) => {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  startBtn?.addEventListener('click', () => {
    sw.start();
    startBtn.disabled = true;
    pauseBtn.disabled = false;
    lapBtn.disabled = false;
    tick();
  });

  pauseBtn?.addEventListener('click', () => {
    sw.pause();
    if (rafId) cancelAnimationFrame(rafId);
    startBtn.disabled = false;
    pauseBtn.disabled = true;
    lapBtn.disabled = true;
    display.textContent = formatMs(sw.getElapsed());
  });

  lapBtn?.addEventListener('click', () => {
    sw.recordLap();
    renderLaps();
  });

  resetBtn?.addEventListener('click', () => {
    sw.reset();
    if (rafId) cancelAnimationFrame(rafId);
    startBtn.disabled = false;
    pauseBtn.disabled = true;
    lapBtn.disabled = true;
    display.textContent = formatMs(0);
    renderLaps();
  });

  document.getElementById('exportJsonBtn')?.addEventListener('click', () => {
    download(sw.toJSON(), 'laps.json', 'application/json');
  });
  document.getElementById('exportCsvBtn')?.addEventListener('click', () => {
    download(sw.toCSV(), 'laps.csv', 'text/csv');
  });
}

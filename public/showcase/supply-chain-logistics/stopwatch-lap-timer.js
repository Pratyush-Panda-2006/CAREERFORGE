export class SupplyChainLogisticsLapStopwatch {
  constructor() {
    this.running = false;
    this.startTime = 0;
    this.elapsed = 0;
    this.laps = [];
  }

  start() {
    if (!this.running) {
      this.running = true;
      this.startTime = performance.now() - this.elapsed;
    }
  }

  pause() {
    if (this.running) {
      this.elapsed = performance.now() - this.startTime;
      this.running = false;
    }
  }

  getElapsed() {
    return this.running ? performance.now() - this.startTime : this.elapsed;
  }

  recordLap() {
    const total = this.getElapsed();
    const prevLap = this.laps.length ? this.laps[this.laps.length - 1] : null;
    const prevTotal = prevLap ? prevLap.total : 0;
    const split = total - prevTotal;
    const delta = prevLap ? split - prevLap.split : 0;
    const lap = {
      index: this.laps.length + 1,
      split,
      delta,
      total,
    };
    this.laps.push(lap);
    return lap;
  }

  reset() {
    this.running = false;
    this.startTime = 0;
    this.elapsed = 0;
    this.laps = [];
  }

  getLapStats() {
    if (this.laps.length === 0) {
      return { fastest: null, slowest: null, average: null, count: 0 };
    }
    const splits = this.laps.map((l) => l.split);
    const sum = splits.reduce((acc, v) => acc + v, 0);
    return {
      fastest: Math.min(...splits),
      slowest: Math.max(...splits),
      average: sum / splits.length,
      count: splits.length,
    };
  }

  exportJSON() {
    return JSON.stringify({ stats: this.getLapStats(), laps: this.laps }, null, 2);
  }

  exportCSV() {
    const header = 'lap,split_ms,delta_ms,total_ms';
    const rows = this.laps.map(
      (l) => `${l.index},${l.split.toFixed(2)},${l.delta.toFixed(2)},${l.total.toFixed(2)}`
    );
    return [header, ...rows].join('\n');
  }
}

const formatMs = (ms) => {
  const safe = Math.max(0, ms);
  const totalSec = Math.floor(safe / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const millis = Math.floor(safe % 1000);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
};

if (typeof document !== 'undefined') {
  const sw = new SupplyChainLogisticsLapStopwatch();
  const readoutEl = document.getElementById('sw-readout');
  const statsEl = document.getElementById('sw-stats');
  const bodyEl = document.getElementById('sw-laps');
  const statusEl = document.getElementById('sw-status');
  const startBtn = document.getElementById('sw-start');
  const pauseBtn = document.getElementById('sw-pause');
  const lapBtn = document.getElementById('sw-lap');
  const resetBtn = document.getElementById('sw-reset');
  const csvBtn = document.getElementById('sw-export-csv');
  const jsonBtn = document.getElementById('sw-export-json');

  let rafId = null;

  const updateControls = () => {
    startBtn.disabled = sw.running;
    pauseBtn.disabled = !sw.running;
    lapBtn.disabled = !sw.running && sw.getElapsed() === 0;
    const hasLaps = sw.laps.length > 0;
    csvBtn.disabled = !hasLaps;
    jsonBtn.disabled = !hasLaps;
  };

  const renderLaps = () => {
    const stats = sw.getLapStats();
    statsEl.textContent = stats.count
      ? `Laps: ${stats.count} · Avg: ${formatMs(stats.average)} · Fastest: ${formatMs(stats.fastest)} · Slowest: ${formatMs(stats.slowest)}`
      : 'No laps recorded yet.';

    const rows = sw.laps
      .slice()
      .reverse()
      .map((lap) => {
        const tr = document.createElement('tr');

        const tdIdx = document.createElement('td');
        tdIdx.textContent = `#${lap.index}`;

        const tdSplit = document.createElement('td');
        tdSplit.textContent = formatMs(lap.split);

        const tdDelta = document.createElement('td');
        if (lap.index === 1) {
          tdDelta.textContent = '—';
        } else {
          const sign = lap.delta >= 0 ? '+' : '-';
          tdDelta.textContent = `${sign}${formatMs(Math.abs(lap.delta))}`;
          tdDelta.className = lap.delta <= 0 ? 'delta-fast' : 'delta-slow';
        }

        const tdTotal = document.createElement('td');
        tdTotal.textContent = formatMs(lap.total);

        const tdTag = document.createElement('td');
        if (stats.count >= 2 && lap.split === stats.fastest) {
          const b = document.createElement('span');
          b.className = 'lap-badge fastest';
          b.textContent = 'Fastest';
          tdTag.appendChild(b);
        } else if (stats.count >= 2 && lap.split === stats.slowest) {
          const b = document.createElement('span');
          b.className = 'lap-badge slowest';
          b.textContent = 'Slowest';
          tdTag.appendChild(b);
        }

        tr.append(tdIdx, tdSplit, tdDelta, tdTotal, tdTag);
        return tr;
      });

    bodyEl.replaceChildren(...rows);
    updateControls();
  };

  const tick = () => {
    readoutEl.textContent = formatMs(sw.getElapsed());
    if (sw.running) {
      rafId = requestAnimationFrame(tick);
    }
  };

  const triggerDownload = (content, filename, mime) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  startBtn.addEventListener('click', () => {
    sw.start();
    statusEl.textContent = 'Timer running.';
    updateControls();
    tick();
  });

  pauseBtn.addEventListener('click', () => {
    sw.pause();
    if (rafId !== null) cancelAnimationFrame(rafId);
    readoutEl.textContent = formatMs(sw.getElapsed());
    statusEl.textContent = 'Timer paused.';
    updateControls();
  });

  lapBtn.addEventListener('click', () => {
    const lap = sw.recordLap();
    statusEl.textContent = `Recorded lap #${lap.index} (${formatMs(lap.split)}).`;
    renderLaps();
  });

  resetBtn.addEventListener('click', () => {
    sw.reset();
    if (rafId !== null) cancelAnimationFrame(rafId);
    readoutEl.textContent = formatMs(0);
    statusEl.textContent = 'Stopwatch reset.';
    renderLaps();
  });

  csvBtn.addEventListener('click', () => {
    triggerDownload(sw.exportCSV(), 'supply-chain-laps.csv', 'text/csv;charset=utf-8');
    statusEl.textContent = 'Exported laps as CSV.';
  });

  jsonBtn.addEventListener('click', () => {
    triggerDownload(sw.exportJSON(), 'supply-chain-laps.json', 'application/json;charset=utf-8');
    statusEl.textContent = 'Exported laps as JSON.';
  });

  renderLaps();
}

export class HealthVitalityLapStopwatch {
  constructor(nowFn = () => performance.now()) {
    this.nowFn = nowFn;
    this.running = false;
    this.startTime = 0;
    this.accumulatedMs = 0;
    this.laps = [];
  }

  getElapsedMs() {
    if (!this.running) return this.accumulatedMs;
    return this.accumulatedMs + (this.nowFn() - this.startTime);
  }

  start() {
    if (this.running) return false;
    this.startTime = this.nowFn();
    this.running = true;
    return true;
  }

  pause() {
    if (!this.running) return false;
    this.accumulatedMs += this.nowFn() - this.startTime;
    this.running = false;
    return true;
  }

  recordLap() {
    const totalMs = this.getElapsedMs();
    const prevTotal = this.laps.length > 0 ? this.laps[this.laps.length - 1].totalMs : 0;
    const splitMs = Math.max(0, totalMs - prevTotal);
    const lap = {
      index: this.laps.length + 1,
      splitMs,
      totalMs,
    };
    this.laps.push(lap);
    return lap;
  }

  reset() {
    this.running = false;
    this.startTime = 0;
    this.accumulatedMs = 0;
    this.laps = [];
  }

  getLapStats() {
    if (this.laps.length === 0) {
      return { count: 0, fastest: null, slowest: null, averageMs: 0 };
    }
    let fastest = this.laps[0];
    let slowest = this.laps[0];
    let sum = 0;
    for (const lap of this.laps) {
      sum += lap.splitMs;
      if (lap.splitMs < fastest.splitMs) fastest = lap;
      if (lap.splitMs > slowest.splitMs) slowest = lap;
    }
    return {
      count: this.laps.length,
      fastest,
      slowest,
      averageMs: sum / this.laps.length,
    };
  }
}

export function formatStopwatchMs(ms) {
  const clamped = Math.max(0, Math.floor(ms));
  const mins = Math.floor(clamped / 60000);
  const secs = Math.floor((clamped % 60000) / 1000);
  const millis = clamped % 1000;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

if (typeof document !== 'undefined') {
  const sw = new HealthVitalityLapStopwatch();
  let rafId = null;

  const displayEl = document.getElementById('timerDisplay');
  const startBtn = document.getElementById('startBtn');
  const pauseBtn = document.getElementById('pauseBtn');
  const lapBtn = document.getElementById('lapBtn');
  const resetBtn = document.getElementById('resetBtn');
  const fastestEl = document.getElementById('fastestStat');
  const slowestEl = document.getElementById('slowestStat');
  const avgEl = document.getElementById('avgStat');
  const lapBody = document.getElementById('lapBody');

  const renderLaps = () => {
    const stats = sw.getLapStats();
    fastestEl.textContent = stats.fastest ? `Lap #${stats.fastest.index} (${formatStopwatchMs(stats.fastest.splitMs)})` : '—';
    slowestEl.textContent = stats.slowest ? `Lap #${stats.slowest.index} (${formatStopwatchMs(stats.slowest.splitMs)})` : '—';
    avgEl.textContent = stats.count > 0 ? formatStopwatchMs(stats.averageMs) : '—';

    lapBody.replaceChildren();
    const reversed = [...sw.laps].reverse();
    for (const lap of reversed) {
      const tr = document.createElement('tr');
      if (stats.count > 1 && stats.fastest && lap.index === stats.fastest.index) tr.classList.add('fastest-row');
      if (stats.count > 1 && stats.slowest && lap.index === stats.slowest.index) tr.classList.add('slowest-row');

      const tdIdx = document.createElement('td');
      tdIdx.textContent = `#${lap.index}`;
      const tdSplit = document.createElement('td');
      tdSplit.textContent = formatStopwatchMs(lap.splitMs);
      const tdTotal = document.createElement('td');
      tdTotal.textContent = formatStopwatchMs(lap.totalMs);

      tr.append(tdIdx, tdSplit, tdTotal);
      lapBody.appendChild(tr);
    }
  };

  const tick = () => {
    displayEl.textContent = formatStopwatchMs(sw.getElapsedMs());
    if (sw.running) rafId = requestAnimationFrame(tick);
  };

  startBtn.addEventListener('click', () => {
    if (sw.start()) tick();
  });
  pauseBtn.addEventListener('click', () => {
    sw.pause();
    if (rafId) cancelAnimationFrame(rafId);
    displayEl.textContent = formatStopwatchMs(sw.getElapsedMs());
  });
  lapBtn.addEventListener('click', () => {
    sw.recordLap();
    renderLaps();
  });
  resetBtn.addEventListener('click', () => {
    sw.reset();
    if (rafId) cancelAnimationFrame(rafId);
    displayEl.textContent = formatStopwatchMs(0);
    renderLaps();
  });

  renderLaps();
}

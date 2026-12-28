export class NeurotechInterfaceLapStopwatch {
  constructor() { this.running = false; this.startTime = 0; this.elapsed = 0; this.laps = []; }
  start() { if (!this.running) { this.running = true; this.startTime = performance.now() - this.elapsed; } }
  pause() { if (this.running) { this.elapsed = performance.now() - this.startTime; this.running = false; } }
  getElapsed() { return this.running ? performance.now() - this.startTime : this.elapsed; }
  recordLap() { const total = this.getElapsed(); const prev = this.laps.length ? this.laps[this.laps.length - 1].total : 0; const lap = { index: this.laps.length + 1, split: total - prev, total }; this.laps.push(lap); return lap; }
  reset() { this.running = false; this.startTime = 0; this.elapsed = 0; this.laps = []; }
  getLapStats() { if (this.laps.length === 0) return { fastest: null, slowest: null }; const splits = this.laps.map((l) => l.split); return { fastest: Math.min(...splits), slowest: Math.max(...splits) }; }
}
if (typeof document !== 'undefined') {
  const sw = new NeurotechInterfaceLapStopwatch(); const readEl = document.getElementById('sw-readout'); const bodyEl = document.getElementById('sw-laps');
  const fmt = (ms) => { const s = Math.floor(ms / 1000); const m = Math.floor(s / 60); return `${String(m).padStart(2,'0')}:${String(s % 60).padStart(2,'0')}.${String(Math.floor(ms % 1000)).padStart(3,'0')}`; };
  const render = () => {
    readEl.textContent = fmt(sw.getElapsed());
    bodyEl.replaceChildren(...sw.laps.map((l) => {
      const tr = document.createElement('tr');
      [`#${l.index}`, l.split.toFixed(1), l.total.toFixed(1)].forEach((val) => {
        const td = document.createElement('td');
        td.textContent = val;
        tr.appendChild(td);
      });
      return tr;
    }));
  };
  document.getElementById('sw-start').addEventListener('click', () => { sw.start(); render(); });
  document.getElementById('sw-pause').addEventListener('click', () => { sw.pause(); render(); });
  document.getElementById('sw-lap').addEventListener('click', () => { sw.recordLap(); render(); });
  document.getElementById('sw-reset').addEventListener('click', () => { sw.reset(); render(); });
}
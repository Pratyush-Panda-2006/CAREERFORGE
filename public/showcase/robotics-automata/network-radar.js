export class RoboticsAutomataNetworkRadar {
  constructor() {
    this.samples = [];
    this.maxSamples = 20;
    this.listenersBound = false;
  }

  calculateJitter(samples = this.samples) {
    if (!Array.isArray(samples) || samples.length < 2) return 0;
    let sumDiff = 0;
    for (let i = 1; i < samples.length; i++) {
      sumDiff += Math.abs(samples[i] - samples[i - 1]);
    }
    return Math.round((sumDiff / (samples.length - 1)) * 100) / 100;
  }

  getStatus(latencyMs) {
    if (typeof latencyMs !== 'number' || latencyMs < 0 || !Number.isFinite(latencyMs)) {
      return 'offline';
    }
    if (latencyMs < 100) return 'online';
    if (latencyMs < 300) return 'slow';
    return 'offline';
  }

  async measurePing(url = 'index.html') {
    const start = performance.now();
    try {
      if (typeof fetch !== 'undefined') {
        await fetch(url, { method: 'HEAD', cache: 'no-store' });
      }
      const elapsed = Math.round(performance.now() - start);
      this.recordSample(elapsed);
      return elapsed;
    } catch {
      this.recordSample(999);
      return 999;
    }
  }

  recordSample(latencyMs) {
    this.samples.push(latencyMs);
    if (this.samples.length > this.maxSamples) {
      this.samples.shift();
    }
    return this.samples;
  }

  renderGauge(canvas, latencyMs) {
    if (!canvas || !canvas.getContext) return;
    const ctx = canvas.getContext('2d');
    const { width, height } = canvas;
    ctx.clearRect(0, 0, width, height);

    const cx = width / 2;
    const cy = height * 0.75;
    const radius = Math.min(width * 0.4, height * 0.6);

    // Draw background track
    ctx.beginPath();
    ctx.arc(cx, cy, radius, Math.PI, 0, false);
    ctx.lineWidth = 14;
    ctx.strokeStyle = '#1e293b';
    ctx.stroke();

    // Clamp latency between 0 and 500 ms for gauge angle
    const clamped = Math.min(500, Math.max(0, latencyMs || 0));
    const angleRatio = clamped / 500;
    const currentAngle = Math.PI + angleRatio * Math.PI;

    // Gradient fill based on quality
    const strokeColor = clamped < 100 ? '#10b981' : clamped < 300 ? '#f59e0b' : '#ef4444';

    ctx.beginPath();
    ctx.arc(cx, cy, radius, Math.PI, currentAngle, false);
    ctx.lineWidth = 14;
    ctx.strokeStyle = strokeColor;
    ctx.stroke();

    // Center latency readout text
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 22px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText(`${latencyMs} ms`, cx, cy - 10);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '12px system-ui';
    ctx.fillText(this.getStatus(latencyMs).toUpperCase(), cx, cy + 15);
  }

  bindNetworkListeners(callback) {
    if (typeof window === 'undefined') return;
    this.listenersBound = true;
    window.addEventListener('online', () => {
      if (callback) callback('online');
    });
    window.addEventListener('offline', () => {
      if (callback) callback('offline');
    });
  }
}

function mount() {
  const root = document.querySelector('[data-network-radar]');
  if (!root) return;

  const radar = new RoboticsAutomataNetworkRadar();
  const canvas = root.querySelector('#latency-gauge');
  const pingBtn = root.querySelector('#btn-ping');
  const jitterVal = root.querySelector('#metric-jitter');
  const statusPill = root.querySelector('#status-pill');

  async function testNetwork() {
    if (pingBtn) pingBtn.disabled = true;
    const ms = await radar.measurePing();
    const jitter = radar.calculateJitter();
    const status = radar.getStatus(ms);

    if (jitterVal) jitterVal.textContent = `${jitter} ms`;
    if (statusPill) {
      statusPill.textContent = status.toUpperCase();
      statusPill.className = `status-pill status-${status}`;
    }

    if (canvas) radar.renderGauge(canvas, ms);
    if (pingBtn) pingBtn.disabled = false;
  }

  if (pingBtn) pingBtn.addEventListener('click', testNetwork);
  radar.bindNetworkListeners((status) => {
    if (statusPill) {
      statusPill.textContent = status.toUpperCase();
      statusPill.className = `status-pill status-${status}`;
    }
  });

  testNetwork();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount);
  } else {
    mount();
  }
}

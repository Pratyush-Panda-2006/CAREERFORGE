// Pointer heatmap for streaming-cinema-hub. Points stay in memory only.

export const MAX_POINTS = 2000;

/** Colour stops from cold to hot, as [position, r, g, b]. */
const STOPS = [
  [0, 37, 99, 235],
  [0.35, 5, 150, 105],
  [0.65, 250, 204, 21],
  [1, 220, 38, 38],
];

export function heatColor(intensity) {
  const value = Math.min(1, Math.max(0, Number(intensity) || 0));
  const upper = STOPS.findIndex((stop) => stop[0] >= value);
  const high = STOPS[Math.max(upper, 1)];
  const low = STOPS[Math.max(upper, 1) - 1];
  const mix = (value - low[0]) / (high[0] - low[0]);
  return [1, 2, 3].map((i) => Math.round(low[i] + (high[i] - low[i]) * mix));
}

/** Gaussian kernel density on a coarse grid; values are scaled so the hottest cell is 1. */
export function densityGrid(points, width, height, cell = 8, radius = 32) {
  const columns = Math.max(1, Math.ceil(width / cell));
  const rows = Math.max(1, Math.ceil(height / cell));
  const values = new Float32Array(columns * rows);
  const sigma = radius / 2;
  let peak = 0;
  for (const point of points) {
    const left = Math.max(0, Math.floor((point.x - radius) / cell));
    const right = Math.min(columns - 1, Math.floor((point.x + radius) / cell));
    const top = Math.max(0, Math.floor((point.y - radius) / cell));
    const bottom = Math.min(rows - 1, Math.floor((point.y + radius) / cell));
    for (let row = top; row <= bottom; row += 1) {
      for (let column = left; column <= right; column += 1) {
        const dx = (column + 0.5) * cell - point.x;
        const dy = (row + 0.5) * cell - point.y;
        const distance = dx * dx + dy * dy;
        if (distance > radius * radius) continue;
        const index = row * columns + column;
        values[index] += point.weight * Math.exp(-distance / (2 * sigma * sigma));
        if (values[index] > peak) peak = values[index];
      }
    }
  }
  if (peak > 0) {
    for (let i = 0; i < values.length; i += 1) values[i] /= peak;
  }
  return { columns, rows, cell, values, peak };
}

export class StreamingCinemaHubHeatmapTracker {
  constructor(limit = MAX_POINTS) {
    this.limit = limit;
    this.points = [];
  }

  /** Coordinates are viewport pixels. Returns false for input that cannot be plotted. */
  recordPoint(x, y, weight = 1) {
    if (![x, y, weight].every(Number.isFinite) || x < 0 || y < 0 || weight <= 0) return false;
    this.points.push({ x, y, weight });
    if (this.points.length > this.limit) this.points.shift();
    return true;
  }

  renderHeatmap(canvas) {
    const context = canvas.getContext('2d');
    context.clearRect(0, 0, canvas.width, canvas.height);
    const grid = densityGrid(this.points, canvas.width, canvas.height);
    for (let i = 0; i < grid.values.length; i += 1) {
      const value = grid.values[i];
      if (value < 0.02) continue;
      const [r, g, b] = heatColor(value);
      context.fillStyle = `rgba(${r}, ${g}, ${b}, ${(0.2 + value * 0.6).toFixed(3)})`;
      context.fillRect(
        (i % grid.columns) * grid.cell,
        Math.floor(i / grid.columns) * grid.cell,
        grid.cell,
        grid.cell,
      );
    }
    return grid;
  }

  resetData() {
    this.points = [];
  }
}

if (typeof document !== 'undefined') {
  const canvas = document.getElementById('heat-canvas');
  const toggle = document.getElementById('heat-toggle');
  const opacity = document.getElementById('heat-opacity');
  const clear = document.getElementById('heat-clear');
  const readout = document.getElementById('heat-readout');
  const tracker = new StreamingCinemaHubHeatmapTracker();
  let visible = false;
  let queued = false;
  let lastMove = 0;

  const resize = () => {
    if (!canvas) return;
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    if (visible) tracker.renderHeatmap(canvas);
  };

  const scheduleRender = () => {
    if (queued || !visible || !canvas) return;
    queued = true;
    requestAnimationFrame(() => {
      tracker.renderHeatmap(canvas);
      queued = false;
    });
  };

  const updateReadout = () => {
    if (readout) readout.textContent = `${tracker.points.length} points`;
  };

  if (canvas && toggle) {
    window.addEventListener('resize', resize);
    resize();

    window.addEventListener('pointermove', (event) => {
      const now = performance.now();
      if (now - lastMove < 30) return;
      lastMove = now;
      if (tracker.recordPoint(event.clientX, event.clientY, 0.4)) {
        updateReadout();
        scheduleRender();
      }
    });

    window.addEventListener('click', (event) => {
      if (event.target.closest('.heat-dock')) return;
      if (tracker.recordPoint(event.clientX, event.clientY, 1.5)) {
        updateReadout();
        scheduleRender();
      }
    });

    toggle.addEventListener('click', () => {
      visible = !visible;
      canvas.hidden = !visible;
      toggle.setAttribute('aria-pressed', String(visible));
      toggle.textContent = visible ? 'Hide heatmap' : 'Show heatmap';
      if (visible) tracker.renderHeatmap(canvas);
    });

    if (opacity) {
      opacity.addEventListener('input', () => {
        canvas.style.opacity = String(Number(opacity.value) / 100);
      });
    }

    if (clear) {
      clear.addEventListener('click', () => {
        tracker.resetData();
        updateReadout();
        if (visible) tracker.renderHeatmap(canvas);
      });
    }
  }
}

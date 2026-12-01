/**
 * Aetheria Studio - launch day confetti.
 * AgencyStudioConfettiCannon owns the particles and the physics and only paints through the
 * 2D context it is handed, so the whole engine runs in Node tests without a browser.
 */

export const SHAPES = ['rectangle', 'circle', 'star'];
export const STUDIO_PALETTE = ['#a855f7', '#c084fc', '#22d3ee', '#f472b6', '#facc15', '#f9fafb'];
export const BURST_LIMIT = 350;

// Linear air drag per shape, in 1/s. A falling piece settles at gravity / drag:
// paper strips flutter down slowly, round sequins drop fastest.
export const AIR_DRAG = { rectangle: 2.8, circle: 1.5, star: 2.1 };

const LONGEST_STEP = 1 / 20;
const FADE_SECONDS = 0.5;

const finite = (value, fallback) => {
  if (value === null || value === '' || typeof value === 'boolean') return fallback;
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
};

// Outline of a star with `tips` points, starting at the top and going clockwise.
export function starOutline(radius, inset = 0.45, tips = 5) {
  const points = [];
  for (let i = 0; i < tips * 2; i += 1) {
    const r = i % 2 === 0 ? radius : radius * inset;
    const angle = (i * Math.PI) / tips - Math.PI / 2;
    points.push([Math.cos(angle) * r, Math.sin(angle) * r]);
  }
  return points;
}

export class AgencyStudioConfettiCannon {
  constructor(options = {}) {
    this.ctx = options.context ?? null;
    this.width = options.width ?? 1024;
    this.height = options.height ?? 768;
    this.gravity = options.gravity ?? 980;
    this.limit = options.limit ?? 900;
    this.random = options.random ?? Math.random;
    this.schedule = options.schedule ?? globalThis.requestAnimationFrame?.bind(globalThis) ?? null;
    this.unschedule = options.unschedule ?? globalThis.cancelAnimationFrame?.bind(globalThis) ?? null;
    this.particles = [];
    this.frame = null;
    this.previous = null;
  }

  get active() {
    return this.frame !== null;
  }

  setSize(width, height) {
    this.width = width;
    this.height = height;
  }

  // Launches `count` pieces from (originX, originY) inside a cone of `spread` degrees around
  // `angle`. Angles follow the canvas, where y points down, so -90 fires straight up.
  // Returns the number of pieces that were added.
  fireBurst(originX, originY, options = {}) {
    if (!Number.isFinite(originX) || !Number.isFinite(originY)) {
      throw new TypeError('fireBurst(originX, originY) needs two finite numbers.');
    }
    const count = Math.round(Math.max(1, Math.min(BURST_LIMIT, finite(options.count, 100))));
    const shape = SHAPES.includes(options.shape) ? options.shape : 'mixed';
    const angle = finite(options.angle, -90);
    const spread = Math.max(0, Math.min(360, finite(options.spread, 60)));
    const power = Math.max(0, finite(options.power, 900));
    const colors = Array.isArray(options.colors) && options.colors.length > 0 ? options.colors : STUDIO_PALETTE;

    for (let i = 0; i < count; i += 1) {
      // In a mixed burst the shapes take turns, so even a small burst shows all three.
      const kind = shape === 'mixed' ? SHAPES[i % SHAPES.length] : shape;
      const heading = ((angle + (this.random() - 0.5) * spread) * Math.PI) / 180;
      const speed = power * (0.5 + this.random() * 0.5);
      const ttl = 2.8 + this.random() * 1.6;
      this.particles.push({
        shape: kind,
        color: colors[Math.min(colors.length - 1, Math.floor(this.random() * colors.length))],
        x: originX,
        y: originY,
        vx: Math.cos(heading) * speed,
        vy: Math.sin(heading) * speed,
        size: 7 + this.random() * 6,
        tilt: this.random() * Math.PI * 2,
        tiltSpeed: (this.random() - 0.5) * 10,
        flutter: this.random() * Math.PI * 2,
        drag: AIR_DRAG[kind],
        ttl,
        age: 0,
      });
    }

    // Over the limit the oldest pieces go first, they are closest to fading out anyway.
    if (this.particles.length > this.limit) this.particles.splice(0, this.particles.length - this.limit);
    return count;
  }

  // Advances the simulation by `delta` seconds. Long frames (a tab coming back from the
  // background) are cut to a short step so pieces never teleport. Returns pieces still alive.
  updatePhysics(delta) {
    const dt = Math.min(LONGEST_STEP, finite(delta, 0));
    if (dt <= 0) return this.particles.length;

    const kept = [];
    for (const p of this.particles) {
      // Exact solution of dv/dt = g - k v over the step, so it stays stable for any dt.
      const decay = Math.exp(-p.drag * dt);
      const settle = this.gravity / p.drag;
      p.vx *= decay;
      p.vy = settle + (p.vy - settle) * decay;
      // Paper strips rock from side to side while they fall.
      const sway = p.shape === 'rectangle' ? Math.sin(p.flutter) * 35 : 0;
      p.x += (p.vx + sway) * dt;
      p.y += p.vy * dt;
      p.tilt += p.tiltSpeed * dt;
      p.flutter += 5 * dt;
      p.age += dt;

      const gone = p.age >= p.ttl || p.y - p.size > this.height || p.x < -60 || p.x > this.width + 60;
      if (!gone) kept.push(p);
    }
    this.particles = kept;
    return kept.length;
  }

  draw() {
    const ctx = this.ctx;
    if (!ctx) return;
    ctx.clearRect(0, 0, this.width, this.height);
    for (const p of this.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, (p.ttl - p.age) / FADE_SECONDS));
      ctx.fillStyle = p.color;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.tilt);
      ctx.beginPath();
      if (p.shape === 'rectangle') {
        // Scaling the height by the flutter makes the strip look like it is turning over.
        const h = Math.max(1, p.size * 0.55 * Math.abs(Math.cos(p.flutter)));
        ctx.rect(-p.size / 2, -h / 2, p.size, h);
      } else if (p.shape === 'circle') {
        ctx.arc(0, 0, p.size * 0.4, 0, Math.PI * 2);
      } else {
        starOutline(p.size * 0.6).forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
        ctx.closePath();
      }
      ctx.fill();
      ctx.restore();
    }
  }

  // Runs the animation loop. It stops by itself once the last piece is gone.
  start() {
    if (this.frame !== null || typeof this.schedule !== 'function') return false;
    this.previous = null;
    const tick = (now) => {
      const delta = this.previous === null ? 0 : (now - this.previous) / 1000;
      this.previous = now;
      this.updatePhysics(delta);
      this.draw();
      this.frame = this.particles.length > 0 ? this.schedule(tick) : null;
    };
    this.frame = this.schedule(tick);
    return true;
  }

  // Drops every piece, stops the loop and wipes the canvas.
  clearCanvas() {
    if (this.frame !== null && typeof this.unschedule === 'function') this.unschedule(this.frame);
    this.frame = null;
    this.previous = null;
    this.particles = [];
    this.ctx?.clearRect(0, 0, this.width, this.height);
  }
}

// Watches a progress value (0 to 100) and reports each milestone when progress rises to it.
// Falling back below a milestone arms it again, so unticking and reticking a task celebrates again.
export class AgencyStudioMilestoneTracker {
  constructor(milestones) {
    this.milestones = [...milestones].sort((a, b) => a.at - b.at);
    this.passed = new Set();
  }

  update(progress) {
    const reached = [];
    for (const milestone of this.milestones) {
      if (progress >= milestone.at) {
        if (!this.passed.has(milestone.at)) {
          this.passed.add(milestone.at);
          reached.push(milestone);
        }
      } else {
        this.passed.delete(milestone.at);
      }
    }
    return reached;
  }

  reset() {
    this.passed.clear();
  }
}

export const LAUNCH_MILESTONES = [
  { at: 50, label: 'Halfway to launch', message: 'Half of the launch checklist is done.', burst: { count: 80, spread: 55 } },
  { at: 100, label: 'Site launched', message: 'Every launch task is ticked off. Time to tell the client.', burst: { count: 150, spread: 70, power: 1100 } },
];

export function checklistProgress(done, total) {
  if (!(total > 0)) return 0;
  return Math.round((Math.max(0, Math.min(done, total)) / total) * 100);
}

function initConfettiPage() {
  const $ = (id) => document.getElementById(id);
  const canvas = $('confettiCanvas');
  if (!canvas) return;

  const reduceMotion = globalThis.matchMedia('(prefers-reduced-motion: reduce)');
  const cannon = new AgencyStudioConfettiCannon({ context: canvas.getContext('2d') });
  const tracker = new AgencyStudioMilestoneTracker(LAUNCH_MILESTONES);
  const tasks = [...document.querySelectorAll('#launchTasks input[type="checkbox"]')];
  const dialog = $('launchDialog');
  const count = $('particleCount');
  const shape = $('particleShape');

  const announce = (text) => {
    $('confettiStatus').textContent = text;
  };

  const fitCanvas = () => {
    const ratio = globalThis.devicePixelRatio || 1;
    const width = globalThis.innerWidth;
    const height = globalThis.innerHeight;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    cannon.ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    cannon.setSize(width, height);
  };

  const syncMotion = () => {
    $('motionNotice').hidden = !reduceMotion.matches;
    if (reduceMotion.matches) cannon.clearCanvas();
  };

  // Every burst on the page goes through here so reduced motion is honoured in one place.
  const celebrate = (bursts) => {
    if (reduceMotion.matches) return false;
    const base = { count: Number(count.value), shape: shape.value };
    for (const [x, y, extra] of bursts) cannon.fireBurst(x, y, { ...base, ...extra });
    cannon.start();
    return true;
  };

  const topCentre = (element) => {
    const box = element.getBoundingClientRect();
    return [box.left + box.width / 2, box.top];
  };

  const renderProgress = () => {
    const done = tasks.filter((task) => task.checked).length;
    const percent = checklistProgress(done, tasks.length);
    $('launchMeter').value = percent;
    $('launchMeterText').textContent = `${done} of ${tasks.length} tasks, ${percent}%`;
    document.querySelectorAll('[data-milestone]').forEach((badge) => {
      badge.classList.toggle('is-reached', percent >= Number(badge.dataset.milestone));
    });
    return percent;
  };

  count.addEventListener('input', () => {
    $('particleCountValue').textContent = count.value;
  });

  $('fireConfetti').addEventListener('click', () => {
    const [x, y] = topCentre($('fireConfetti'));
    announce(celebrate([[x, y, {}]]) ? `Fired ${count.value} pieces of confetti.` : 'Reduced motion is on, so the confetti stayed off.');
  });

  $('clearConfetti').addEventListener('click', () => {
    cannon.clearCanvas();
    announce('Confetti cleared.');
  });

  $('launchTasks').addEventListener('change', () => {
    const reached = tracker.update(renderProgress());
    if (reached.length === 0) return;
    const top = reached[reached.length - 1];
    if (top.at === 100) {
      // Launch fires from both bottom corners towards the middle of the screen.
      const { innerWidth: w, innerHeight: h } = globalThis;
      celebrate([[0, h, { ...top.burst, angle: -62 }], [w, h, { ...top.burst, angle: -118 }]]);
      dialog.showModal();
    } else {
      const [x, y] = topCentre($('launchMeter'));
      celebrate([[x, y, top.burst]]);
    }
    announce(`${top.label}. ${top.message}`);
  });

  $('resetChecklist').addEventListener('click', () => {
    tasks.forEach((task) => {
      task.checked = false;
    });
    tracker.reset();
    renderProgress();
    announce('Checklist cleared for the next launch.');
  });

  $('closeLaunchDialog').addEventListener('click', () => dialog.close());
  $('replayLaunch').addEventListener('click', () => {
    const { innerWidth: w, innerHeight: h } = globalThis;
    const burst = LAUNCH_MILESTONES[LAUNCH_MILESTONES.length - 1].burst;
    announce(celebrate([[0, h, { ...burst, angle: -62 }], [w, h, { ...burst, angle: -118 }]]) ? 'Launch confetti fired again.' : 'Reduced motion is on, so the confetti stayed off.');
  });

  globalThis.addEventListener('resize', fitCanvas);
  reduceMotion.addEventListener('change', syncMotion);
  fitCanvas();
  syncMotion();
  tracker.update(renderProgress());
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initConfettiPage);
  else initConfettiPage();
}

/**
 * CloudPulse - Launch confetti engine
 * Issue #4587 - NSoC '26
 * A zero dependency canvas confetti cannon (gravity, quadratic air drag, rectangles,
 * circles and stars) plus a launch checklist tracker that fires a DOM event each time
 * a workspace milestone is reached. The cannon only draws through the 2D context it is
 * given, so all the physics can be tested in Node.
 */

export const SHAPES = ['rectangle', 'circle', 'star'];
export const CLOUDPULSE_COLORS = ['#3b82f6', '#60a5fa', '#06b6d4', '#10b981', '#f59e0b', '#a78bfa', '#f3f4f6'];
export const MAX_BURST = 400;
export const MILESTONE_EVENT = 'cloudpulse:milestone';

// Quadratic drag per shape (per px/s). Flat paper strips catch the most air, so they float down slowest.
// A piece stops speeding up at sqrt(gravity / drag): about 335 px/s for a strip at the default gravity.
export const DRAG = { rectangle: 0.008, circle: 0.003, star: 0.005 };
const MAX_STEP = 1 / 20;
const FADE_OUT = 0.6;

const toNumber = (value, fallback) => {
  if (value === null || value === undefined || value === '') return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

// Star corners, top tip first, alternating between the outer and inner radius.
export function starPoints(cx, cy, outer, inner, tips = 5) {
  const points = [];
  for (let i = 0; i < tips * 2; i += 1) {
    const radius = i % 2 === 0 ? outer : inner;
    const angle = -Math.PI / 2 + (i * Math.PI) / tips;
    points.push([cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)]);
  }
  return points;
}

export class SaasLaunchpadConfettiCannon {
  constructor({
    context = null,
    width = 800,
    height = 600,
    gravity = 900,
    sway = 40,
    maxParticles = 900,
    random = Math.random,
    requestFrame = globalThis.requestAnimationFrame?.bind(globalThis),
    cancelFrame = globalThis.cancelAnimationFrame?.bind(globalThis)
  } = {}) {
    this.context = context;
    this.width = width;
    this.height = height;
    this.gravity = gravity;
    this.sway = sway;
    this.maxParticles = maxParticles;
    this.random = random;
    this.requestFrame = requestFrame;
    this.cancelFrame = cancelFrame;
    this.particles = [];
    this.frameId = null;
    this.lastTime = null;
  }

  get running() {
    return this.frameId !== null;
  }

  resize(width, height) {
    this.width = width;
    this.height = height;
  }

  // Shoots `count` pieces from (originX, originY) in a cone `spread` degrees wide around
  // `angle` (canvas y points down, so -90 is straight up). Returns how many were added.
  fireBurst(originX, originY, options = {}) {
    if (!Number.isFinite(originX) || !Number.isFinite(originY)) {
      throw new TypeError('fireBurst needs numeric originX and originY values.');
    }
    const count = Math.round(clamp(toNumber(options.count, 120), 1, MAX_BURST));
    const shape = SHAPES.includes(options.shape) ? options.shape : 'mixed';
    const angle = toNumber(options.angle, -90);
    const spread = clamp(toNumber(options.spread, 70), 0, 360);
    const speed = Math.max(0, toNumber(options.speed, 1000));
    const colors = Array.isArray(options.colors) && options.colors.length ? options.colors : CLOUDPULSE_COLORS;

    for (let i = 0; i < count; i += 1) {
      // Mixed bursts rotate through the shapes, so even a tiny burst shows all three.
      const kind = shape === 'mixed' ? SHAPES[i % SHAPES.length] : shape;
      const heading = ((angle + (this.random() - 0.5) * spread) * Math.PI) / 180;
      const launch = speed * (0.45 + this.random() * 0.55);
      this.particles.push({
        shape: kind,
        x: originX,
        y: originY,
        vx: Math.cos(heading) * launch,
        vy: Math.sin(heading) * launch,
        drag: DRAG[kind],
        color: colors[Math.floor(this.random() * colors.length) % colors.length],
        size: 6 + this.random() * 7,
        rotation: this.random() * Math.PI * 2,
        spin: (this.random() - 0.5) * 12,
        wobble: this.random() * Math.PI * 2,
        wobbleSpeed: 4 + this.random() * 6,
        age: 0,
        life: 3 + this.random() * 1.5
      });
    }

    // Over the cap the oldest pieces go first, they are the nearest to fading out.
    const overflow = this.particles.length - this.maxParticles;
    if (overflow > 0) this.particles.splice(0, overflow);
    return count;
  }

  // Moves every piece forward by `delta` seconds and drops finished ones. Returns how many are left.
  // A long gap (tab back from the background) is capped so pieces never jump across the screen.
  updatePhysics(delta) {
    const dt = Math.min(MAX_STEP, Number(delta));
    if (!(dt > 0)) return this.particles.length;

    const kept = [];
    for (const p of this.particles) {
      p.vy += this.gravity * dt;
      // Paper strips drift side to side as they flip over.
      if (p.shape === 'rectangle') p.vx += Math.sin(p.wobble) * this.sway * dt;
      // Semi-implicit drag stays stable for any step and settles at a real terminal speed.
      const slow = 1 / (1 + p.drag * Math.hypot(p.vx, p.vy) * dt);
      p.vx *= slow;
      p.vy *= slow;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rotation += p.spin * dt;
      p.wobble += p.wobbleSpeed * dt;
      p.age += dt;

      const offScreen = p.y - p.size > this.height || p.x < -p.size * 3 || p.x > this.width + p.size * 3;
      if (p.age < p.life && !offScreen) kept.push(p);
    }
    this.particles = kept;
    return kept.length;
  }

  draw() {
    const ctx = this.context;
    if (!ctx) return;
    ctx.clearRect(0, 0, this.width, this.height);
    for (const p of this.particles) {
      ctx.save();
      ctx.globalAlpha = clamp((p.life - p.age) / FADE_OUT, 0, 1);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      if (p.shape === 'rectangle') {
        // Squashing the height with cos(wobble) makes the strip look like it is turning over.
        const flip = Math.cos(p.wobble);
        ctx.rect(-p.size / 2, -p.size * 0.3 * flip, p.size, p.size * 0.6 * flip);
      } else if (p.shape === 'circle') {
        ctx.arc(0, 0, p.size / 2.6, 0, Math.PI * 2);
      } else {
        starPoints(0, 0, p.size / 1.6, p.size / 4).forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
        ctx.closePath();
      }
      ctx.fill();
      ctx.restore();
    }
  }

  // Starts the frame loop. It stops on its own once the last piece is gone.
  start() {
    if (this.running || typeof this.requestFrame !== 'function') return false;
    this.lastTime = null;
    const frame = (time) => {
      const delta = this.lastTime === null ? 0 : (time - this.lastTime) / 1000;
      this.lastTime = time;
      this.updatePhysics(delta);
      this.draw();
      this.frameId = this.particles.length ? this.requestFrame(frame) : null;
    };
    this.frameId = this.requestFrame(frame);
    return true;
  }

  // Drops every piece, stops the loop and wipes the canvas.
  clearCanvas() {
    if (this.frameId !== null && typeof this.cancelFrame === 'function') this.cancelFrame(this.frameId);
    this.frameId = null;
    this.particles = [];
    this.context?.clearRect(0, 0, this.width, this.height);
  }
}

// Follows how many launch tasks are done. Crossing a milestone upward fires MILESTONE_EVENT on
// `target`; dropping back below one (a task unticked) re-arms it so it can fire again later.
export class SaasLaunchpadMilestoneTracker {
  constructor(milestones, { total, target = null } = {}) {
    this.milestones = [...milestones].sort((a, b) => a.at - b.at);
    this.total = total ?? this.milestones.at(-1)?.at ?? 0;
    this.target = target;
    this.done = 0;
    this.reached = new Set();
  }

  // Sets the done count (clamped) and returns the milestones newly reached, lowest first.
  // `notify: false` syncs the state without firing the event (used for a restored page).
  update(value, { notify = true } = {}) {
    this.done = Math.round(clamp(toNumber(value, this.done), 0, this.total));
    for (const at of [...this.reached]) if (at > this.done) this.reached.delete(at);
    const fresh = this.milestones.filter((m) => m.at <= this.done && !this.reached.has(m.at));
    fresh.forEach((m) => this.reached.add(m.at));
    if (notify && fresh.length && this.target && typeof CustomEvent === 'function') {
      const detail = { milestone: fresh.at(-1), reached: fresh, done: this.done, total: this.total };
      this.target.dispatchEvent(new CustomEvent(MILESTONE_EVENT, { detail }));
    }
    return fresh;
  }

  get complete() {
    return this.total > 0 && this.done >= this.total;
  }

  reset() {
    this.done = 0;
    this.reached.clear();
  }
}

const LAUNCH_MILESTONES = [
  { at: 1, title: 'First signal', note: 'CloudPulse is receiving data from your workspace.', burst: { count: 60, spread: 50 } },
  { at: 3, title: 'Halfway there', note: 'Traces and alerts are wired up.', burst: { count: 120, spread: 70 } },
  { at: 5, title: 'Workspace live', note: 'Every launch task is done.', burst: { count: 160, spread: 80 } }
];

function initConfettiPage() {
  const $ = (id) => document.getElementById(id);
  const canvas = $('confettiCanvas');
  if (!canvas) return;
  const tasks = [...document.querySelectorAll('input[name="launchTask"]')];
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const cannon = new SaasLaunchpadConfettiCannon({ context: canvas.getContext('2d') });
  const tracker = new SaasLaunchpadMilestoneTracker(LAUNCH_MILESTONES, { total: tasks.length, target: document });
  const dialog = $('liveDialog');
  const announce = (text) => {
    $('celebrationStatus').textContent = text;
  };

  const fitCanvas = () => {
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(window.innerWidth * ratio);
    canvas.height = Math.round(window.innerHeight * ratio);
    cannon.context.setTransform(ratio, 0, 0, ratio, 0, 0);
    cannon.resize(window.innerWidth, window.innerHeight);
  };

  const syncMotion = () => {
    $('motionNote').hidden = !motion.matches;
    if (motion.matches) cannon.clearCanvas();
  };

  // Every burst goes through here, so reduced motion is handled in one place.
  const launch = (bursts) => {
    if (motion.matches) return false;
    const base = { count: Number($('particleCount').value), shape: $('shapeSelect').value };
    bursts.forEach(([x, y, extra]) => cannon.fireBurst(x, y, { ...base, ...extra }));
    cannon.start();
    return true;
  };

  const topMiddle = (element) => {
    const box = element.getBoundingClientRect();
    return [box.left + box.width / 2, box.top];
  };

  const sideCannons = (burst) => [
    [0, window.innerHeight * 0.85, { ...burst, angle: -55 }],
    [window.innerWidth, window.innerHeight * 0.85, { ...burst, angle: -125 }]
  ];

  const renderChecklist = () => {
    $('launchProgress').value = tracker.done;
    $('launchProgressText').textContent = `${tracker.done} of ${tracker.total} tasks done`;
    document.querySelectorAll('[data-milestone]').forEach((item) => {
      const reached = tracker.reached.has(Number(item.dataset.milestone));
      item.classList.toggle('is-reached', reached);
      item.querySelector('.milestone-state').textContent = reached ? 'Reached' : 'Not yet';
    });
  };

  // While the modal is open the canvas sits inside it, so confetti draws above the backdrop.
  let returnFocus = null;
  const openLiveCard = () => {
    if (dialog.open) return;
    returnFocus = document.activeElement;
    dialog.append(canvas);
    $('liveStatus').textContent = '';
    dialog.showModal();
    $('celebrateAgain').focus();
  };

  // Focus goes back to whatever opened the card, usually the last ticked task.
  dialog.addEventListener('close', () => {
    document.body.prepend(canvas);
    (returnFocus?.isConnected ? returnFocus : $('resetChecklist')).focus();
  });

  document.addEventListener(MILESTONE_EVENT, (event) => {
    const { milestone } = event.detail || {};
    if (!milestone) return;
    announce(`Milestone reached: ${milestone.title}. ${milestone.note}`);
    if (milestone.at >= tracker.total) {
      openLiveCard();
      launch(sideCannons(milestone.burst));
    } else {
      const [x, y] = topMiddle($('launchProgress'));
      launch([[x, y, milestone.burst]]);
    }
  });

  tasks.forEach((task) => task.addEventListener('change', () => {
    const fresh = tracker.update(tasks.filter((t) => t.checked).length);
    renderChecklist();
    if (!fresh.length) announce(`${tracker.done} of ${tracker.total} launch tasks done.`);
  }));

  $('particleCount').addEventListener('input', () => {
    $('particleCountValue').textContent = $('particleCount').value;
  });

  $('fireConfetti').addEventListener('click', () => {
    const [x, y] = topMiddle($('fireConfetti'));
    announce(launch([[x, y, {}]]) ? 'Confetti fired.' : 'Reduced motion is on, so no confetti was fired.');
  });

  $('clearConfetti').addEventListener('click', () => {
    cannon.clearCanvas();
    announce('Confetti cleared.');
  });

  $('resetChecklist').addEventListener('click', () => {
    tasks.forEach((task) => { task.checked = false; });
    tracker.reset();
    renderChecklist();
    announce('Launch checklist reset.');
  });

  // The page behind the modal is inert, so the modal has its own status line.
  $('celebrateAgain').addEventListener('click', () => {
    const fired = launch(sideCannons(LAUNCH_MILESTONES.at(-1).burst));
    $('liveStatus').textContent = fired ? 'Confetti fired.' : 'Reduced motion is on, so no confetti was fired.';
  });
  $('closeLiveCard').addEventListener('click', () => dialog.close());

  window.addEventListener('resize', fitCanvas);
  motion.addEventListener('change', syncMotion);
  fitCanvas();
  syncMotion();
  // Browsers can restore ticked boxes after a reload, so start quietly from what is on screen.
  tracker.update(tasks.filter((t) => t.checked).length, { notify: false });
  renderChecklist();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initConfettiPage);
  else initConfettiPage();
}

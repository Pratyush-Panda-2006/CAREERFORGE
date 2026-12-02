/**
 * Edtech Academy - Canvas confetti celebration engine
 * Issue #4634 - NSoC '26
 * A zero dependency particle cannon (gravity, air drag, rectangles / circles / stars) plus a
 * milestone tracker that fires a DOM event when a learner reaches a course checkpoint.
 * The cannon only draws through the 2D context it is given, so the physics runs in Node.
 */

export const CONFETTI_SHAPES = ['rectangle', 'circle', 'star'];
export const ACADEMY_COLORS = ['#6366f1', '#818cf8', '#a78bfa', '#34d399', '#fbbf24', '#f472b6', '#f3f4f6'];
export const MAX_BURST = 400;
export const MILESTONE_EVENT = 'edtech-academy:milestone';

// Quadratic air drag per shape (per px of speed). Flat paper strips catch the most air.
// Terminal speed is sqrt(gravity / drag), about 350 px/s for a rectangle at the default gravity.
export const SHAPE_DRAG = { rectangle: 0.008, circle: 0.0035, star: 0.0055 };
const MAX_DELTA = 1 / 20;
const FADE_SECONDS = 0.5;

const numberOr = (value, fallback) => {
  if (value === null || value === '' || value === undefined) return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

// Corners of a star, starting at the top tip and alternating outer and inner radius.
export function starVertices(cx, cy, outerRadius, innerRadius, tips = 5) {
  const vertices = [];
  for (let i = 0; i < tips * 2; i += 1) {
    const radius = i % 2 === 0 ? outerRadius : innerRadius;
    const angle = (i * Math.PI) / tips - Math.PI / 2;
    vertices.push([cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)]);
  }
  return vertices;
}

export class EdtechAcademyConfettiCannon {
  constructor({
    context = null,
    width = 800,
    height = 600,
    gravity = 1000,
    flutter = 45,
    maxParticles = 900,
    random = Math.random,
    requestFrame = globalThis.requestAnimationFrame?.bind(globalThis),
    cancelFrame = globalThis.cancelAnimationFrame?.bind(globalThis)
  } = {}) {
    this.context = context;
    this.width = width;
    this.height = height;
    this.gravity = gravity;
    this.flutter = flutter;
    this.maxParticles = maxParticles;
    this.random = random;
    this.requestFrame = requestFrame;
    this.cancelFrame = cancelFrame;
    this.particles = [];
    this.frameHandle = null;
    this.previousTime = null;
  }

  get isAnimating() {
    return this.frameHandle !== null;
  }

  setSize(width, height) {
    this.width = width;
    this.height = height;
  }

  // Launches `count` pieces from (originX, originY) inside a cone of `spread` degrees around
  // `angle` (canvas y points down, so -90 is straight up). Returns how many pieces were added.
  fireBurst(originX, originY, options = {}) {
    if (!Number.isFinite(originX) || !Number.isFinite(originY)) {
      throw new TypeError('fireBurst needs a numeric originX and originY.');
    }
    const count = Math.round(Math.min(MAX_BURST, Math.max(1, numberOr(options.count, 150))));
    const shape = CONFETTI_SHAPES.includes(options.shape) ? options.shape : 'mixed';
    const angle = numberOr(options.angle, -90);
    const spread = Math.min(360, Math.max(0, numberOr(options.spread, 60)));
    const speed = Math.max(0, numberOr(options.speed, 1100));
    const palette = Array.isArray(options.colors) && options.colors.length ? options.colors : ACADEMY_COLORS;

    for (let i = 0; i < count; i += 1) {
      // A mixed burst cycles through the shapes, so even a small burst shows all three.
      const kind = shape === 'mixed' ? CONFETTI_SHAPES[i % CONFETTI_SHAPES.length] : shape;
      const heading = ((angle + (this.random() - 0.5) * spread) * Math.PI) / 180;
      const launch = speed * (0.5 + this.random() * 0.5);
      this.particles.push({
        shape: kind,
        x: originX,
        y: originY,
        vx: Math.cos(heading) * launch,
        vy: Math.sin(heading) * launch,
        drag: SHAPE_DRAG[kind],
        color: palette[Math.floor(this.random() * palette.length) % palette.length],
        size: 7 + this.random() * 6,
        rotation: this.random() * Math.PI * 2,
        spin: (this.random() - 0.5) * 10,
        tilt: this.random() * Math.PI * 2,
        tiltSpeed: 5 + this.random() * 5,
        age: 0,
        lifetime: 3.2 + this.random() * 1.4
      });
    }

    // Over the cap, the oldest pieces go first. They are the closest to fading out anyway.
    const extra = this.particles.length - this.maxParticles;
    if (extra > 0) this.particles.splice(0, extra);
    return count;
  }

  // Advances every piece by `delta` seconds and drops finished ones. Returns the live count.
  // Long frames (a tab coming back from the background) are capped so nothing teleports.
  updatePhysics(delta) {
    const dt = Math.min(MAX_DELTA, Number(delta));
    if (!(dt > 0)) return this.particles.length;

    const alive = [];
    for (const p of this.particles) {
      p.vy += this.gravity * dt;
      // Strips sway sideways while they flip, which makes them read as paper.
      if (p.shape === 'rectangle') p.vx += Math.cos(p.tilt) * this.flutter * dt;
      // Semi-implicit quadratic drag: stable at any step and settles at a real terminal speed.
      const damping = 1 / (1 + p.drag * Math.hypot(p.vx, p.vy) * dt);
      p.vx *= damping;
      p.vy *= damping;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rotation += p.spin * dt;
      p.tilt += p.tiltSpeed * dt;
      p.age += dt;

      const gone = p.y - p.size > this.height || p.x < -p.size * 3 || p.x > this.width + p.size * 3;
      if (p.age < p.lifetime && !gone) alive.push(p);
    }
    this.particles = alive;
    return alive.length;
  }

  draw() {
    const ctx = this.context;
    if (!ctx) return;
    ctx.clearRect(0, 0, this.width, this.height);
    for (const p of this.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, (p.lifetime - p.age) / FADE_SECONDS));
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      if (p.shape === 'rectangle') {
        // Scaling the height by cos(tilt) makes the strip look like it is turning over.
        const flip = Math.cos(p.tilt);
        ctx.rect(-p.size / 2, -p.size * 0.3 * flip, p.size, p.size * 0.6 * flip);
      } else if (p.shape === 'circle') {
        ctx.arc(0, 0, p.size / 2.5, 0, Math.PI * 2);
      } else {
        starVertices(0, 0, p.size / 1.7, p.size / 4).forEach(([x, y], index) => (index === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
        ctx.closePath();
      }
      ctx.fill();
      ctx.restore();
    }
  }

  // Starts the animation loop. It stops by itself once the last piece is gone.
  start() {
    if (this.isAnimating || typeof this.requestFrame !== 'function') return false;
    this.previousTime = null;
    const tick = (time) => {
      const delta = this.previousTime === null ? 0 : (time - this.previousTime) / 1000;
      this.previousTime = time;
      this.updatePhysics(delta);
      this.draw();
      this.frameHandle = this.particles.length ? this.requestFrame(tick) : null;
    };
    this.frameHandle = this.requestFrame(tick);
    return true;
  }

  // Removes every piece, stops the loop and wipes the canvas.
  clearCanvas() {
    if (this.frameHandle !== null && typeof this.cancelFrame === 'function') this.cancelFrame(this.frameHandle);
    this.frameHandle = null;
    this.particles = [];
    this.context?.clearRect(0, 0, this.width, this.height);
  }
}

// Tracks lesson progress and fires MILESTONE_EVENT on `target` whenever a checkpoint is crossed.
// Any other script can trigger the same celebration by dispatching that event itself.
export class EdtechAcademyMilestoneTracker {
  constructor(milestones, { total, target = null } = {}) {
    this.milestones = [...milestones].sort((a, b) => a.at - b.at);
    this.total = total ?? this.milestones.at(-1)?.at ?? 0;
    this.target = target;
    this.progress = 0;
    this.reached = new Set();
  }

  // Moves progress to `value` (clamped) and returns the checkpoints crossed, lowest first.
  setProgress(value) {
    this.progress = Math.min(this.total, Math.max(0, Math.round(numberOr(value, this.progress))));
    const crossed = this.milestones.filter((m) => this.progress >= m.at && !this.reached.has(m.at));
    crossed.forEach((m) => this.reached.add(m.at));
    if (crossed.length && this.target && typeof CustomEvent === 'function') {
      const detail = { milestone: crossed.at(-1), crossed, progress: this.progress, total: this.total };
      this.target.dispatchEvent(new CustomEvent(MILESTONE_EVENT, { detail }));
    }
    return crossed;
  }

  advance(steps = 1) {
    return this.setProgress(this.progress + steps);
  }

  get complete() {
    return this.progress >= this.total;
  }

  reset() {
    this.progress = 0;
    this.reached.clear();
  }
}

const TOTAL_LESSONS = 8;
const COURSE_MILESTONES = [
  { at: 2, title: 'Foundations', note: 'Tokens, attention and the decode loop are done.', burst: { count: 70, spread: 50 } },
  { at: 4, title: 'PagedAttention', note: 'Halfway there: KV cache paging is unlocked.', burst: { count: 120, spread: 70 } },
  { at: 6, title: 'Multi-GPU serving', note: 'Tensor and pipeline parallel labs are done.', burst: { count: 150, spread: 80 } },
  { at: TOTAL_LESSONS, title: 'Capstone', note: 'Every lesson in the path is complete.', burst: { count: 170, spread: 90 } }
];

function initConfettiPage() {
  const $ = (id) => document.getElementById(id);
  const canvas = $('confettiCanvas');
  if (!canvas) return;
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const cannon = new EdtechAcademyConfettiCannon({ context: canvas.getContext('2d') });
  const tracker = new EdtechAcademyMilestoneTracker(COURSE_MILESTONES, { total: TOTAL_LESSONS, target: document });
  const dialog = $('certificateDialog');
  const say = (text) => {
    $('celebrationStatus').textContent = text;
  };

  const fitCanvas = () => {
    const scale = window.devicePixelRatio || 1;
    canvas.width = Math.round(window.innerWidth * scale);
    canvas.height = Math.round(window.innerHeight * scale);
    cannon.context.setTransform(scale, 0, 0, scale, 0, 0);
    cannon.setSize(window.innerWidth, window.innerHeight);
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

  const topCentre = (element) => {
    const box = element.getBoundingClientRect();
    return [box.left + box.width / 2, box.top];
  };

  const fromBothCorners = (burst) => [
    [0, window.innerHeight, { ...burst, angle: -60 }],
    [window.innerWidth, window.innerHeight, { ...burst, angle: -120 }]
  ];

  const renderProgress = () => {
    const done = tracker.progress;
    $('lessonProgress').value = done;
    $('lessonProgressText').textContent = `${done} of ${TOTAL_LESSONS} lessons`;
    document.querySelectorAll('[data-milestone]').forEach((item) => {
      const reached = tracker.reached.has(Number(item.dataset.milestone));
      item.classList.toggle('is-reached', reached);
      item.querySelector('.milestone-state').textContent = reached ? 'Reached' : 'Locked';
    });
    $('completeLesson').disabled = tracker.complete;
  };

  // The canvas lives in the modal while it is open, so the confetti draws above the backdrop.
  const openCertificate = () => {
    dialog.append(canvas);
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    $('celebrateAgain').focus();
  };

  dialog.addEventListener('close', () => {
    document.body.prepend(canvas);
    // "Complete next lesson" is disabled now, so focus goes to the reset button.
    $('resetProgress').focus();
  });

  document.addEventListener(MILESTONE_EVENT, (event) => {
    const { milestone } = event.detail || {};
    if (!milestone) return;
    say(`Milestone reached: ${milestone.title}. ${milestone.note}`);
    if (milestone.at >= TOTAL_LESSONS) {
      openCertificate();
      launch(fromBothCorners(milestone.burst));
    } else {
      const [x, y] = topCentre($('lessonProgress'));
      launch([[x, y, milestone.burst]]);
    }
  });

  $('particleCount').addEventListener('input', () => {
    $('particleCountValue').textContent = $('particleCount').value;
  });

  $('fireConfetti').addEventListener('click', () => {
    const [x, y] = topCentre($('fireConfetti'));
    say(launch([[x, y, {}]]) ? 'Confetti fired.' : 'Reduced motion is on, so no confetti was fired.');
  });

  $('clearConfetti').addEventListener('click', () => {
    cannon.clearCanvas();
    say('Confetti cleared.');
  });

  $('completeLesson').addEventListener('click', () => {
    const crossed = tracker.advance(1);
    renderProgress();
    if (!crossed.length) say(`Lesson ${tracker.progress} of ${TOTAL_LESSONS} complete.`);
  });

  $('resetProgress').addEventListener('click', () => {
    tracker.reset();
    renderProgress();
    say('Progress reset to 0 lessons.');
  });

  $('celebrateAgain').addEventListener('click', () => {
    launch(fromBothCorners(COURSE_MILESTONES.at(-1).burst));
  });

  $('closeCertificate').addEventListener('click', () => dialog.close());

  window.addEventListener('resize', fitCanvas);
  motion.addEventListener('change', syncMotion);
  fitCanvas();
  syncMotion();
  renderProgress();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initConfettiPage);
  else initConfettiPage();
}

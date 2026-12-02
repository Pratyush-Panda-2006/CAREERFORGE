// Apex Dynamics confetti cannon. Plain canvas, no libraries. Each piece has gravity and
// quadratic air drag based on a drag coefficient for its shape, the same idea the wind tunnel
// section uses for the car. The cannon only draws through the 2D context it is given, so the
// physics runs in tests without a browser.

export const SHAPES = ['rectangle', 'circle', 'star'];
export const COLORS = ['#00f0ff', '#73f7ff', '#ef4444', '#f8fafc', '#fbbf24', '#a1a1aa', '#f0abfc'];
export const MAX_BURST = 400;

// Rough drag coefficients: flat strip about 1.28, sphere about 0.47, a star sits in between.
export const DRAG_COEFFICIENTS = { rectangle: 1.28, circle: 0.47, star: 1.05 };
// Folds air density, frontal area and mass into one number for pixels per second.
const AIR_FACTOR = 0.0065;
const MAX_STEP = 0.05;
const FADE_SECONDS = 0.6;

// Speed where drag cancels gravity, in px/s. Rectangles flutter down slowest.
export function terminalSpeed(shape, gravity = 900) {
  return Math.sqrt(gravity / (AIR_FACTOR * DRAG_COEFFICIENTS[shape]));
}

// Corners of a star with `points` tips, going round between the outer and inner radius.
export function starPoints(cx, cy, outer, inner, points = 5) {
  return Array.from({ length: points * 2 }, (_, i) => {
    const radius = i % 2 === 0 ? outer : inner;
    const angle = -Math.PI / 2 + (i * Math.PI) / points;
    return [cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius];
  });
}

const numberOr = (value, fallback) => (value === null || value === '' || !Number.isFinite(Number(value)) ? fallback : Number(value));
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export class AutomotiveHypercarConfettiCannon {
  constructor({
    context = null,
    width = 800,
    height = 600,
    gravity = 900,
    maxParticles = 900,
    random = Math.random,
    reducedMotion = () => false,
    requestFrame = globalThis.requestAnimationFrame?.bind(globalThis),
    cancelFrame = globalThis.cancelAnimationFrame?.bind(globalThis),
  } = {}) {
    Object.assign(this, { context, width, height, gravity, maxParticles, random, reducedMotion, requestFrame, cancelFrame });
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

  // Shoots pieces out of (originX, originY) in a cone around `angle` degrees (-90 is straight up,
  // canvas y grows downwards). Returns how many were added: 0 when reduced motion is on.
  fireBurst(originX, originY, options = {}) {
    if (!Number.isFinite(originX) || !Number.isFinite(originY)) throw new TypeError('fireBurst needs a numeric origin.');
    if (this.reducedMotion()) return 0;
    const count = Math.round(clamp(numberOr(options.count, 120), 1, MAX_BURST));
    const shape = SHAPES.includes(options.shape) ? options.shape : 'mixed';
    const angle = numberOr(options.angle, -90);
    const spread = clamp(numberOr(options.spread, 70), 0, 360);
    const speed = Math.max(0, numberOr(options.speed, 1100));
    const colors = Array.isArray(options.colors) && options.colors.length ? options.colors : COLORS;

    for (let i = 0; i < count; i += 1) {
      // Mixed bursts cycle the shapes so even a small burst shows all three.
      const kind = shape === 'mixed' ? SHAPES[i % SHAPES.length] : shape;
      const heading = ((angle + (this.random() - 0.5) * spread) * Math.PI) / 180;
      const launch = speed * (0.45 + this.random() * 0.55);
      const life = 3 + this.random() * 1.5;
      this.particles.push({
        x: originX,
        y: originY,
        vx: Math.cos(heading) * launch,
        vy: Math.sin(heading) * launch,
        shape: kind,
        color: colors[Math.floor(this.random() * colors.length) % colors.length],
        size: 6 + this.random() * 6,
        rotation: this.random() * Math.PI * 2,
        spin: (this.random() - 0.5) * 12,
        flip: this.random() * Math.PI * 2,
        flipSpeed: 4 + this.random() * 6,
        drag: AIR_FACTOR * DRAG_COEFFICIENTS[kind],
        life,
      });
    }
    // Over the cap the oldest pieces go first; they are the closest to fading out anyway.
    const overflow = this.particles.length - this.maxParticles;
    if (overflow > 0) this.particles.splice(0, overflow);
    return count;
  }

  // Moves every piece on by `delta` seconds and drops the finished ones. Steps are capped so the
  // first frame after a hidden tab does not fling everything across the screen.
  updatePhysics(delta) {
    const dt = Math.min(MAX_STEP, Number(delta));
    if (!(dt > 0)) return this.particles.length;
    this.particles = this.particles.filter((p) => {
      p.vy += this.gravity * dt;
      // Flat strips slide sideways as they flip, like paper does.
      if (p.shape === 'rectangle') p.vx += Math.sin(p.flip) * 45 * dt;
      // Quadratic drag, applied semi-implicitly so it stays stable at any step size.
      const keep = 1 / (1 + p.drag * Math.hypot(p.vx, p.vy) * dt);
      p.vx *= keep;
      p.vy *= keep;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rotation += p.spin * dt;
      p.flip += p.flipSpeed * dt;
      p.life -= dt;
      const gone = p.y - p.size > this.height || p.x < -p.size * 4 || p.x > this.width + p.size * 4;
      return p.life > 0 && !gone;
    });
    return this.particles.length;
  }

  draw() {
    const ctx = this.context;
    if (!ctx) return;
    ctx.clearRect(0, 0, this.width, this.height);
    for (const p of this.particles) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, p.life / FADE_SECONDS);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      if (p.shape === 'rectangle') {
        // Squashing the strip with cos(flip) makes it look like it turns over.
        const h = p.size * 0.6 * Math.cos(p.flip);
        ctx.rect(-p.size / 2, -h / 2, p.size, h);
      } else if (p.shape === 'circle') {
        ctx.arc(0, 0, p.size / 2.4, 0, Math.PI * 2);
      } else {
        starPoints(0, 0, p.size / 1.8, p.size / 4.2).forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.closePath();
      }
      ctx.fill();
      ctx.restore();
    }
  }

  // Runs the animation loop until the last piece is gone, then stops by itself.
  play() {
    if (this.running || typeof this.requestFrame !== 'function' || !this.particles.length) return false;
    this.lastTime = null;
    const frame = (now) => {
      const delta = this.lastTime === null ? 0 : (now - this.lastTime) / 1000;
      this.lastTime = now;
      this.updatePhysics(delta);
      this.draw();
      this.frameId = this.particles.length ? this.requestFrame(frame) : null;
    };
    this.frameId = this.requestFrame(frame);
    return true;
  }

  // Drops every piece, stops the loop and wipes the canvas.
  clearCanvas() {
    if (this.frameId !== null) this.cancelFrame?.(this.frameId);
    this.frameId = null;
    this.particles = [];
    this.context?.clearRect(0, 0, this.width, this.height);
  }
}

// Demo charging session: each press adds 10 simulated minutes on a DC fast charger.
// Packs charge quickly up to 80% and slow down after that, so the steps get smaller.
export const MILESTONES = [
  { at: 50, title: '50% charge', note: 'Enough range for a few hot laps.', burst: { count: 70, spread: 55 } },
  { at: 80, title: '80% charge', note: 'Fast charging slows down from here to protect the pack.', burst: { count: 120, spread: 75 } },
  { at: 100, title: 'Fully charged', note: 'The Apex Zero is ready for the track.', burst: { count: 160, spread: 90 } },
];

export function chargeStep(percent) {
  return Math.min(100, percent + (percent < 80 ? 15 : 5));
}

// Reports each milestone once, the first time the charge reaches it. A jump past two returns both.
export function crossedMilestones(before, after, milestones = MILESTONES) {
  return milestones.filter((m) => before < m.at && after >= m.at);
}

const START_PERCENT = 20;

function initPage() {
  const $ = (id) => document.getElementById(id);
  const canvas = $('confetti');
  if (!canvas) return;
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const cannon = new AutomotiveHypercarConfettiCannon({ context: canvas.getContext('2d'), reducedMotion: () => motion.matches });
  const dialog = $('celebration');
  let charge = START_PERCENT;

  const fit = () => {
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(window.innerWidth * ratio);
    canvas.height = Math.round(window.innerHeight * ratio);
    cannon.context.setTransform(ratio, 0, 0, ratio, 0, 0);
    cannon.resize(window.innerWidth, window.innerHeight);
  };
  const say = (text) => { $('status').textContent = text; };
  const topCenter = (el) => {
    const box = el.getBoundingClientRect();
    return [box.left + box.width / 2, box.top];
  };
  const launcherOptions = () => ({ count: Number($('count').value), shape: $('shape').value });

  // Every burst goes through here, so reduced motion is handled in one place.
  const celebrate = (bursts) => {
    const fired = bursts.reduce((total, [x, y, extra]) => total + cannon.fireBurst(x, y, { ...launcherOptions(), ...extra }), 0);
    if (fired) cannon.play();
    return fired > 0;
  };

  const showMotionNote = () => {
    $('motion-note').hidden = !motion.matches;
    if (motion.matches) cannon.clearCanvas();
  };

  const renderSession = () => {
    $('charge').value = charge;
    $('charge-text').textContent = `${charge}%`;
    document.querySelectorAll('[data-at]').forEach((item) => {
      const reached = charge >= Number(item.dataset.at);
      item.classList.toggle('reached', reached);
      item.querySelector('.sr-only').textContent = reached ? ' (reached)' : '';
    });
    $('add').disabled = charge >= 100;
  };

  const resetSession = () => {
    charge = START_PERCENT;
    renderSession();
    say(`New session started at ${START_PERCENT}%.`);
  };

  $('count').addEventListener('input', () => { $('count-value').textContent = $('count').value; });

  $('fire').addEventListener('click', () => {
    const [x, y] = topCenter($('fire'));
    say(celebrate([[x, y, {}]]) ? 'Confetti fired.' : 'Reduced motion is on, so the confetti stays off.');
  });

  $('clear').addEventListener('click', () => {
    cannon.clearCanvas();
    say('Confetti cleared.');
  });

  $('add').addEventListener('click', () => {
    const before = charge;
    charge = chargeStep(charge);
    renderSession();
    const crossed = crossedMilestones(before, charge);
    if (!crossed.length) {
      say(`Charge is at ${charge}%.`);
      return;
    }
    const last = crossed[crossed.length - 1];
    say(`Milestone: ${last.title}. ${last.note}`);
    if (last.at === 100) {
      // The full charge fires from both bottom corners towards the middle and opens the card.
      const { innerWidth: w, innerHeight: h } = window;
      celebrate([[0, h, { ...last.burst, angle: -60 }], [w, h, { ...last.burst, angle: -120 }]]);
      dialog.returnValue = '';
      dialog.showModal();
    } else {
      const [x, y] = topCenter($('charge'));
      celebrate([[x, y, last.burst]]);
    }
  });

  $('reset').addEventListener('click', resetSession);

  // The add button is disabled at 100%, so focus goes somewhere useful when the card closes.
  dialog.addEventListener('close', () => {
    if (dialog.returnValue === 'new') {
      resetSession();
      $('add').focus();
    } else {
      $('reset').focus();
    }
  });

  window.addEventListener('resize', fit);
  motion.addEventListener('change', showMotionNote);
  fit();
  showMotionNote();
  renderSession();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initPage);
  else initPage();
}

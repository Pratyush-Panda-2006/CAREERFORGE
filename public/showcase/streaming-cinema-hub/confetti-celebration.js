/**
 * CINE-STREAM // Canvas Particle Confetti & Celebration Trigger Engine
 * Isolated Showcase Module for CAREERFORGE (public/showcase/streaming-cinema-hub/)
 * Zero dependencies; physics and milestone state run cleanly in both browser and Node.js.
 */

export const SHAPES = ['rectangle', 'circle', 'star'];

export const CINEMA_PALETTE = [
  '#f43f5e',
  '#fb7185',
  '#fbbf24',
  '#38bdf8',
  '#a78bfa',
  '#34d399',
  '#f8fafc',
];

export const MAX_BURST = 400;

// Quadratic aerodynamic drag per geometry. Paper strips catch more air and drift down slower.
// Terminal speed approaches sqrt(gravity / drag) (~331 px/s for rectangles at default gravity).
export const DRAG = {
  rectangle: 0.008,
  circle: 0.0036,
  star: 0.0056,
};

// Cap single-frame integration step so returning to a background tab does not fling particles off-screen.
export const MAX_STEP = 1 / 20;
const FADE_SECONDS = 0.7;

/**
 * Computes alternating outer/inner vertex coordinates for a star centered at (cx, cy),
 * with the first tip pointing straight up (-90 degrees).
 */
export function starPoints(cx, cy, outer, inner, tips = 5) {
  const corners = [];
  for (let i = 0; i < tips * 2; i += 1) {
    const radius = i % 2 === 0 ? outer : inner;
    const angle = -Math.PI / 2 + (i * Math.PI) / tips;
    corners.push([cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius]);
  }
  return corners;
}

const numberOr = (value, fallback) => {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') {
    return fallback;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

/**
 * Canvas 2D confetti particle cannon supporting gravity, quadratic drag,
 * multi-shape geometry (rectangle, circle, star), and bounded particle pools.
 */
export class StreamingCinemaHubConfettiCannon {
  constructor({
    context = null,
    width = 800,
    height = 600,
    gravity = 880,
    maxParticles = 900,
    random = Math.random,
    requestFrame = globalThis.requestAnimationFrame?.bind(globalThis),
    cancelFrame = globalThis.cancelAnimationFrame?.bind(globalThis),
  } = {}) {
    this.context = context;
    this.width = width;
    this.height = height;
    this.gravity = gravity;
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

  /**
   * Emits `count` particles from (originX, originY) inside a directional cone.
   * Canvas Y points downward, so -90 degrees launches straight up.
   * Returns the number of particles spawned.
   */
  fireBurst(originX, originY, options = {}) {
    if (!Number.isFinite(originX) || !Number.isFinite(originY)) {
      throw new TypeError('fireBurst requires finite numeric originX and originY.');
    }

    const count = Math.round(Math.min(MAX_BURST, Math.max(1, numberOr(options.count, 120))));
    const shape = SHAPES.includes(options.shape) ? options.shape : 'mixed';
    const angle = numberOr(options.angle, -90);
    const spread = Math.min(360, Math.max(0, numberOr(options.spread, 70)));
    const speed = Math.max(0, numberOr(options.speed, 1000));
    const colors = Array.isArray(options.colors) && options.colors.length ? options.colors : CINEMA_PALETTE;

    for (let i = 0; i < count; i += 1) {
      const kind = shape === 'mixed' ? SHAPES[i % SHAPES.length] : shape;
      const heading = ((angle + (this.random() - 0.5) * spread) * Math.PI) / 180;
      const launchSpeed = speed * (0.42 + this.random() * 0.58);
      const life = 3.1 + this.random() * 1.4;

      this.particles.push({
        x: originX,
        y: originY,
        vx: Math.cos(heading) * launchSpeed,
        vy: Math.sin(heading) * launchSpeed,
        shape: kind,
        color: colors[Math.floor(this.random() * colors.length) % colors.length],
        size: 7 + this.random() * 6,
        rotation: this.random() * Math.PI * 2,
        spin: (this.random() - 0.5) * 10,
        tilt: this.random() * Math.PI * 2,
        tiltSpeed: 5 + this.random() * 5,
        drag: DRAG[kind],
        life,
      });
    }

    const overflow = this.particles.length - this.maxParticles;
    if (overflow > 0) {
      this.particles.splice(0, overflow);
    }

    return count;
  }

  /**
   * Advances simulation by `delta` seconds using semi-implicit quadratic drag and gravity.
   * Returns the remaining active particle count.
   */
  updatePhysics(delta) {
    const step = Math.min(MAX_STEP, Number(delta));
    if (!(step > 0)) {
      return this.particles.length;
    }

    const surviving = [];
    for (const p of this.particles) {
      p.vy += this.gravity * step;

      // Rectangular strips flutter laterally as they tumble through the air.
      if (p.shape === 'rectangle') {
        p.vx += Math.cos(p.tilt) * 44 * step;
      }

      const damping = 1 / (1 + p.drag * Math.hypot(p.vx, p.vy) * step);
      p.vx *= damping;
      p.vy *= damping;

      p.x += p.vx * step;
      p.y += p.vy * step;
      p.rotation += p.spin * step;
      p.tilt += p.tiltSpeed * step;
      p.life -= step;

      const outOfBounds =
        p.y - p.size > this.height ||
        p.x < -p.size * 4 ||
        p.x > this.width + p.size * 4;

      if (p.life > 0 && !outOfBounds) {
        surviving.push(p);
      }
    }

    this.particles = surviving;
    return surviving.length;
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
        const tiltedHeight = p.size * 0.55 * Math.cos(p.tilt);
        ctx.rect(-p.size / 2, -tiltedHeight / 2, p.size, tiltedHeight);
      } else if (p.shape === 'circle') {
        ctx.arc(0, 0, p.size / 2.5, 0, Math.PI * 2);
      } else {
        const corners = starPoints(0, 0, p.size / 1.7, p.size / 4);
        corners.forEach(([x, y], idx) => (idx === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
        ctx.closePath();
      }

      ctx.fill();
      ctx.restore();
    }
  }

  play() {
    if (this.running || typeof this.requestFrame !== 'function') {
      return false;
    }

    this.lastTime = null;
    const tick = (timestamp) => {
      const delta = this.lastTime === null ? 0 : (timestamp - this.lastTime) / 1000;
      this.lastTime = timestamp;
      this.updatePhysics(delta);
      this.draw();
      this.frameId = this.particles.length > 0 ? this.requestFrame(tick) : null;
    };

    this.frameId = this.requestFrame(tick);
    return true;
  }

  /**
   * Stops the animation loop, clears all particles, and wipes the canvas.
   */
  clearCanvas() {
    if (this.frameId !== null && typeof this.cancelFrame === 'function') {
      this.cancelFrame(this.frameId);
    }
    this.frameId = null;
    this.lastTime = null;
    this.particles = [];
    this.context?.clearRect(0, 0, this.width, this.height);
  }
}

export const SCREENING_LENGTH = 10;

export const WATCH_PARTY_MILESTONES = [
  {
    at: 1,
    badge: '01',
    title: 'Curtain Up: 4K Premiere',
    note: 'Opening reel synced across all watch-party lounges.',
    burst: { count: 60, spread: 50, speed: 900 },
  },
  {
    at: 5,
    badge: '05',
    title: 'Intermission Highlight',
    note: 'Halfway through the festival feature with peak viewer turnout.',
    burst: { count: 110, spread: 70, speed: 1000 },
  },
  {
    at: SCREENING_LENGTH,
    badge: '4K',
    title: 'Standing Ovation Finale',
    note: 'All 10 festival reels screened. Encore celebration unlocked!',
    burst: { count: 160, spread: 85, speed: 1120 },
  },
];

/**
 * Programmable milestone trigger tracker: fires each threshold once in ascending order
 * and supports custom callback registration per milestone.
 */
export class StreamingCinemaHubMilestones {
  constructor(milestones = WATCH_PARTY_MILESTONES) {
    this.milestones = [...milestones].sort((a, b) => a.at - b.at);
    this.reached = new Set();
    this.listeners = new Map();
  }

  onMilestone(at, callback) {
    if (typeof callback !== 'function') {
      throw new TypeError('Milestone callback must be a function.');
    }
    const list = this.listeners.get(at) ?? [];
    list.push(callback);
    this.listeners.set(at, list);
    return () => {
      const next = (this.listeners.get(at) ?? []).filter((fn) => fn !== callback);
      if (next.length) this.listeners.set(at, next);
      else this.listeners.delete(at);
    };
  }

  update(value) {
    const crossed = this.milestones.filter((m) => value >= m.at && !this.reached.has(m.at));
    for (const milestone of crossed) {
      this.reached.add(milestone.at);
      const callbacks = this.listeners.get(milestone.at) ?? [];
      callbacks.forEach((cb) => cb(milestone));
    }
    return crossed;
  }

  reset() {
    this.reached.clear();
  }
}

if (typeof document !== 'undefined') {
  const $ = (id) => document.getElementById(id);
  const canvas = $('confetti-canvas');

  if (canvas) {
    const motionQuery = globalThis.matchMedia('(prefers-reduced-motion: reduce)');
    const cannon = new StreamingCinemaHubConfettiCannon({
      context: canvas.getContext('2d'),
    });
    const milestones = new StreamingCinemaHubMilestones(WATCH_PARTY_MILESTONES);
    let completedReels = 0;

    const fitCanvas = () => {
      const ratio = globalThis.devicePixelRatio || 1;
      const width = globalThis.innerWidth;
      const height = globalThis.innerHeight;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      cannon.context?.setTransform(ratio, 0, 0, ratio, 0, 0);
      cannon.resize(width, height);
    };

    const syncMotionPreference = () => {
      const note = $('motion-notice');
      if (note) note.hidden = !motionQuery.matches;
      if (motionQuery.matches) cannon.clearCanvas();
    };

    const announce = (text) => {
      const status = $('celebration-status');
      if (status) status.textContent = text;
    };

    const triggerCelebration = (bursts) => {
      if (motionQuery.matches) return false;
      const baseOptions = {
        count: Number($('particle-count')?.value ?? 120),
        shape: $('shape-select')?.value ?? 'mixed',
      };
      bursts.forEach(([x, y, overrides = {}]) => {
        cannon.fireBurst(x, y, { ...baseOptions, ...overrides });
      });
      cannon.play();
      return true;
    };

    const topCenter = (el) => {
      const rect = el.getBoundingClientRect();
      return [rect.left + rect.width / 2, rect.top];
    };

    const showModalCard = (milestone) => {
      const modal = $('celebration-modal');
      if (!modal) return;
      const badge = $('modal-badge');
      const title = $('modal-title');
      const description = $('modal-description');
      if (badge) badge.textContent = milestone.badge;
      if (title) title.textContent = milestone.title;
      if (description) description.textContent = milestone.note;
      modal.hidden = false;
      $('replay-screening-btn')?.focus();
    };

    const hideModalCard = () => {
      const modal = $('celebration-modal');
      if (modal) modal.hidden = true;
    };

    const renderWatchParty = () => {
      const progress = $('screening-progress');
      const text = $('screening-text');
      const next = $('next-reel');
      const advanceBtn = $('advance-screening-btn');

      if (progress) progress.value = completedReels;
      if (text) text.textContent = `${completedReels} of ${SCREENING_LENGTH} reels`;
      if (next) {
        next.textContent =
          completedReels >= SCREENING_LENGTH
            ? 'All festival reels completed'
            : `Up next: Reel ${completedReels + 1}`;
      }
      if (advanceBtn) advanceBtn.disabled = completedReels >= SCREENING_LENGTH;

      document.querySelectorAll('[data-at]').forEach((item) => {
        const at = Number(item.dataset.at);
        const isReached = milestones.reached.has(at);
        item.classList.toggle('reached', isReached);
        const badge = item.querySelector('.milestone-badge');
        if (badge) badge.classList.toggle('pulse', isReached);
        const srState = item.querySelector('.sr-only');
        if (srState) srState.textContent = isReached ? ' (unlocked)' : '';
      });
    };

    // Program milestone burst handlers cleanly via the trigger registry.
    milestones.onMilestone(1, (m) => {
      const progressEl = $('screening-progress') ?? $('advance-screening-btn');
      const [x, y] = topCenter(progressEl);
      triggerCelebration([[x, y, m.burst]]);
    });

    milestones.onMilestone(5, (m) => {
      const progressEl = $('screening-progress') ?? $('advance-screening-btn');
      const [x, y] = topCenter(progressEl);
      triggerCelebration([[x, y, m.burst]]);
    });

    milestones.onMilestone(SCREENING_LENGTH, (m) => {
      const width = globalThis.innerWidth;
      const height = globalThis.innerHeight;
      triggerCelebration([
        [0, height, { ...m.burst, angle: -60 }],
        [width, height, { ...m.burst, angle: -120 }],
      ]);
      showModalCard(m);
    });

    const slider = $('particle-count');
    const sliderReadout = $('particle-count-value');
    slider?.addEventListener('input', () => {
      if (sliderReadout) sliderReadout.textContent = slider.value;
    });

    $('fire-confetti-btn')?.addEventListener('click', () => {
      const btn = $('fire-confetti-btn');
      const [x, y] = topCenter(btn);
      const fired = triggerCelebration([[x, y]]);
      announce(
        fired
          ? `Launched ${slider?.value ?? 120} ${$('shape-select')?.value ?? 'mixed'} confetti particles.`
          : 'Reduced motion is active; confetti visuals are paused.'
      );
    });

    $('clear-confetti-btn')?.addEventListener('click', () => {
      cannon.clearCanvas();
      announce('Cleared all active confetti particles.');
    });

    $('advance-screening-btn')?.addEventListener('click', () => {
      if (completedReels >= SCREENING_LENGTH) return;
      completedReels += 1;
      const crossed = milestones.update(completedReels);
      renderWatchParty();

      if (crossed.length === 0) {
        announce(`Reel ${completedReels} completed.`);
        return;
      }

      const latest = crossed[crossed.length - 1];
      announce(`Milestone unlocked: ${latest.title}. ${latest.note}`);
    });

    const resetScreening = () => {
      completedReels = 0;
      milestones.reset();
      hideModalCard();
      renderWatchParty();
      announce('Watch party screening reset to Reel 0.');
    };

    $('reset-screening-btn')?.addEventListener('click', resetScreening);
    $('replay-screening-btn')?.addEventListener('click', () => {
      resetScreening();
      $('advance-screening-btn')?.focus();
    });
    $('dismiss-celebration-btn')?.addEventListener('click', () => {
      hideModalCard();
      $('reset-screening-btn')?.focus();
    });

    globalThis.addEventListener('resize', fitCanvas);
    motionQuery.addEventListener('change', syncMotionPreference);
    fitCanvas();
    syncMotionPreference();
    renderWatchParty();
  }
}

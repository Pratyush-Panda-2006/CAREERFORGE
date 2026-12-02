// Legal Smart Contracts (LEX-ESCROW) — Canvas particle confetti & celebration trigger engine.
// LegalSmartContractsConfettiCannon owns particle state and renders strictly through the
// injected 2D canvas context so physics and rendering logic can run headlessly in Node tests.

export const SHAPES = ['rectangle', 'circle', 'star'];
export const PALETTE = [
  '#4f46e5',
  '#818cf8',
  '#38bdf8',
  '#10b981',
  '#fbbf24',
  '#f59e0b',
  '#f8fafc',
];
export const MAX_BURST = 400;

// Linear aerodynamic drag coefficients (1/s) by geometry.
// Terminal fall velocity approaches gravity / drag, so flat slips flutter slowly while circles drop fastest.
export const DRAG = { rectangle: 2.4, circle: 1.1, star: 1.7 };
const MAX_STEP = 1 / 20;
const FADE_SECONDS = 0.7;

/**
 * Computes (x, y) vertices around (0, 0) for a symmetric multi-point star.
 */
export function starVertices(outerRadius, innerRadius, points = 5) {
  const vertices = [];
  for (let i = 0; i < points * 2; i += 1) {
    const radius = i % 2 === 0 ? outerRadius : innerRadius;
    const angle = (i * Math.PI) / points - Math.PI / 2;
    vertices.push([Math.cos(angle) * radius, Math.sin(angle) * radius]);
  }
  return vertices;
}

const finiteNumberOr = (value, fallback) => {
  if (value === null || value === '' || value === undefined) return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

/**
 * Zero-dependency canvas particle confetti engine with gravity, aerodynamic drag,
 * multi-shape geometry, and programmable burst triggers.
 */
export class LegalSmartContractsConfettiCannon {
  constructor({
    context = null,
    width = 800,
    height = 600,
    gravity = 900,
    wind = 0,
    maxParticles = 900,
    random = Math.random,
    reducedMotion = () => false,
    requestFrame = globalThis.requestAnimationFrame?.bind(globalThis),
    cancelFrame = globalThis.cancelAnimationFrame?.bind(globalThis),
  } = {}) {
    this.context = context;
    this.width = width;
    this.height = height;
    this.gravity = gravity;
    this.wind = wind;
    this.maxParticles = maxParticles;
    this.random = random;
    this.reducedMotion = reducedMotion;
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
   * Launches a cone of confetti particles from (originX, originY).
   * `angle` uses canvas coordinates (-90 points straight upward).
   * Returns the number of particles spawned (0 when reduced motion is enabled).
   */
  fireBurst(originX, originY, options = {}) {
    if (!Number.isFinite(originX) || !Number.isFinite(originY)) {
      throw new TypeError('fireBurst requires finite numeric originX and originY.');
    }
    if (this.reducedMotion()) return 0;

    const count = Math.round(Math.min(MAX_BURST, Math.max(1, finiteNumberOr(options.count, 120))));
    const shape = SHAPES.includes(options.shape) ? options.shape : 'mixed';
    const angle = finiteNumberOr(options.angle, -90);
    const spread = Math.min(360, Math.max(0, finiteNumberOr(options.spread, 65)));
    const speed = Math.max(0, finiteNumberOr(options.speed, 950));
    const colors = Array.isArray(options.colors) && options.colors.length ? options.colors : PALETTE;

    for (let i = 0; i < count; i += 1) {
      const kind = shape === 'mixed' ? SHAPES[i % SHAPES.length] : shape;
      const heading = ((angle + (this.random() - 0.5) * spread) * Math.PI) / 180;
      const launchSpeed = speed * (0.5 + this.random() * 0.5);
      const life = 2.8 + this.random() * 1.6;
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
        sway: kind === 'circle' ? 0 : 20 + this.random() * 40,
        swayPhase: this.random() * Math.PI * 2,
        swaySpeed: 3 + this.random() * 5,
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
   * Advances particle physics by `delta` seconds, clamping large gaps to prevent teleporting.
   * Returns the count of surviving particles.
   */
  updatePhysics(delta) {
    const dt = Math.min(MAX_STEP, Number(delta));
    if (!(dt > 0)) return this.particles.length;

    const alive = [];
    for (const p of this.particles) {
      p.vy += this.gravity * dt;
      p.vx += this.wind * dt;
      const decay = Math.exp(-p.drag * dt);
      p.vx *= decay;
      p.vy *= decay;
      p.swayPhase += p.swaySpeed * dt;
      p.x += (p.vx + Math.sin(p.swayPhase) * p.sway) * dt;
      p.y += p.vy * dt;
      p.rotation += p.spin * dt;
      p.life -= dt;

      const outside = p.y - p.size > this.height || p.x < -60 || p.x > this.width + 60;
      if (p.life > 0 && !outside) {
        alive.push(p);
      }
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
      ctx.globalAlpha = Math.min(1, p.life / FADE_SECONDS);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation);
      ctx.fillStyle = p.color;
      ctx.beginPath();

      if (p.shape === 'rectangle') {
        const flipHeight = p.size * 0.55 * Math.cos(p.swayPhase);
        ctx.rect(-p.size / 2, -flipHeight / 2, p.size, flipHeight);
      } else if (p.shape === 'circle') {
        ctx.arc(0, 0, p.size / 2.5, 0, Math.PI * 2);
      } else {
        starVertices(p.size / 1.7, p.size / 4).forEach(([vx, vy], idx) => {
          if (idx === 0) ctx.moveTo(vx, vy);
          else ctx.lineTo(vx, vy);
        });
        ctx.closePath();
      }

      ctx.fill();
      ctx.restore();
    }
  }

  start() {
    if (this.running || typeof this.requestFrame !== 'function') return false;
    this.lastTime = null;
    const tick = (now) => {
      const delta = this.lastTime === null ? 0 : (now - this.lastTime) / 1000;
      this.lastTime = now;
      this.updatePhysics(delta);
      this.draw();
      this.frameId = this.particles.length ? this.requestFrame(tick) : null;
    };
    this.frameId = this.requestFrame(tick);
    return true;
  }

  /**
   * Cancels the animation loop, removes all particles, and clears the canvas surface.
   */
  clearCanvas() {
    if (this.frameId !== null) this.cancelFrame?.(this.frameId);
    this.frameId = null;
    this.particles = [];
    this.context?.clearRect(0, 0, this.width, this.height);
  }
}

/**
 * Tracks Legal Smart Contract escrow execution milestones and emits newly crossed thresholds once.
 */
export class ContractMilestoneTracker {
  constructor({ target = 100, milestones = [25, 50, 75, 100] } = {}) {
    if (!Number.isFinite(target) || target <= 0) {
      throw new RangeError('target must be a positive finite number.');
    }
    this.target = target;
    this.milestones = [...milestones].sort((a, b) => a - b);
    this.reset();
  }

  get percent() {
    return Math.floor((this.completed / this.target) * 100);
  }

  get complete() {
    return this.completed >= this.target;
  }

  advance(amount) {
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) {
      throw new RangeError('Progress increment must be a positive number.');
    }
    this.completed = Math.min(this.target, this.completed + value);
    const crossed = this.milestones.filter((mark) => this.percent >= mark && !this.reached.has(mark));
    crossed.forEach((mark) => this.reached.add(mark));
    return crossed;
  }

  reset() {
    this.completed = 0;
    this.reached = new Set();
  }
}

const CONTRACT_TARGET = 100;
const STEP_INCREMENT = 25;
const MILESTONE_MESSAGES = {
  25: 'Milestone 25%: Counterparty KYC & cryptographic identities verified.',
  50: 'Milestone 50%: Multi-party smart contract clauses ratified & hashed.',
  75: 'Milestone 75%: Escrow vault collateral locked & audited on-chain.',
  100: 'Milestone 100%: Smart contract executed and escrow funds disbursed!',
};
const MILESTONE_BURSTS = {
  25: { count: 60, spread: 50 },
  50: { count: 95, spread: 65 },
  75: { count: 130, spread: 75 },
  100: { count: 170, spread: 75, speed: 1180 },
};

function initPage() {
  const $ = (id) => document.getElementById(id);
  const canvas = $('confetti-canvas');
  if (!canvas) return;

  const motionQuery = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  const cannon = new LegalSmartContractsConfettiCannon({
    context: canvas.getContext('2d'),
    reducedMotion: () => Boolean(motionQuery?.matches),
  });
  const tracker = new ContractMilestoneTracker({ target: CONTRACT_TARGET });
  const modal = $('celebration-modal');

  const announce = (text) => {
    $('celebration-status').textContent = text;
  };

  const fitCanvas = () => {
    const dpr = globalThis.devicePixelRatio || 1;
    const { innerWidth: width, innerHeight: height } = globalThis;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    cannon.context.setTransform(dpr, 0, 0, dpr, 0, 0);
    cannon.resize(width, height);
  };

  const syncReducedMotion = () => {
    $('motion-notice').hidden = !motionQuery?.matches;
    if (motionQuery?.matches) cannon.clearCanvas();
  };

  const currentLauncherOptions = () => ({
    count: Number($('particle-count').value),
    shape: $('shape-selector').value,
  });

  const topCenterOf = (el) => {
    const rect = el.getBoundingClientRect();
    return [rect.left + rect.width / 2, rect.top];
  };

  const celebrate = (shots) => {
    const spawned = shots.reduce(
      (sum, [x, y, overrides]) => sum + cannon.fireBurst(x, y, { ...currentLauncherOptions(), ...overrides }),
      0,
    );
    if (spawned > 0) cannon.start();
    return spawned > 0;
  };

  const renderMilestones = (justReached = []) => {
    $('contract-progress').value = tracker.completed;
    $('contract-progress-text').textContent = `${tracker.percent}% Executed`;
    document.querySelectorAll('[data-milestone]').forEach((item) => {
      const mark = Number(item.dataset.milestone);
      item.classList.toggle('reached', tracker.reached.has(mark));
      item.classList.toggle('just-reached', justReached.includes(mark));
    });
    $('advance-milestone-btn').disabled = tracker.complete;
  };

  $('particle-count').addEventListener('input', () => {
    const label = `${$('particle-count').value} particles`;
    $('particle-count-value').textContent = label;
    $('particle-count').setAttribute('aria-valuetext', label);
  });

  $('fire-burst-btn').addEventListener('click', () => {
    const [x, y] = topCenterOf($('fire-burst-btn'));
    const fired = celebrate([[x, y, {}]]);
    announce(
      fired
        ? `Confetti burst fired (${$('particle-count').value} ${$('shape-selector').value} particles).`
        : 'Reduced motion is active; particle animation skipped.',
    );
  });

  $('clear-canvas-btn').addEventListener('click', () => {
    cannon.clearCanvas();
    announce('Canvas cleared and active particles removed.');
  });

  $('advance-milestone-btn').addEventListener('click', () => {
    const crossed = tracker.advance(STEP_INCREMENT);
    renderMilestones(crossed);
    if (!crossed.length) return;

    const highest = crossed[crossed.length - 1];
    announce(MILESTONE_MESSAGES[highest]);

    if (highest === 100) {
      modal.showModal();
      modal.append(canvas);
      const { innerWidth: width, innerHeight: height } = globalThis;
      celebrate([
        [0, height, { ...MILESTONE_BURSTS[100], angle: -60 }],
        [width, height, { ...MILESTONE_BURSTS[100], angle: -120 }],
      ]);
    } else {
      const [x, y] = topCenterOf($('contract-progress'));
      celebrate([[x, y, MILESTONE_BURSTS[highest]]]);
    }
  });

  const resetContract = () => {
    tracker.reset();
    renderMilestones();
    announce('Escrow execution milestones reset to 0%.');
  };

  $('reset-milestone-btn').addEventListener('click', resetContract);

  modal.addEventListener('close', () => {
    document.body.prepend(canvas);
    if (modal.returnValue === 'restart') {
      resetContract();
      $('advance-milestone-btn').focus();
    } else {
      $('reset-milestone-btn').focus();
    }
    modal.returnValue = '';
  });

  globalThis.addEventListener('resize', fitCanvas);
  motionQuery?.addEventListener?.('change', syncReducedMotion);
  fitCanvas();
  syncReducedMotion();
  renderMilestones();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initPage);
  } else {
    initPage();
  }
}

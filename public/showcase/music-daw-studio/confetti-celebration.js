/**
 * BEAT-FORGE // Canvas Particle Confetti & Celebration Trigger Engine
 * Isolated showcase module for public/showcase/music-daw-studio/
 * Zero external dependencies; physics and milestone state run cleanly in both browser and Node.js.
 */

export const SHAPES = ['rectangle', 'circle', 'star'];

export const DAW_PALETTE = [
  '#d946ef',
  '#f472b6',
  '#38bdf8',
  '#22d3ee',
  '#34d399',
  '#fbbf24',
  '#f8fafc',
];

export const MAX_BURST = 400;

// Quadratic aerodynamic drag coefficients per geometry (1/px).
// Flat ribbon strips catch more air and decelerate faster than spherical particles.
export const DRAG = {
  rectangle: 0.008,
  circle: 0.004,
  star: 0.006,
};

// Cap frame delta so returning from a background tab never teleports particles off-screen.
export const MAX_DELTA = 1 / 20;
const FADE_SECONDS = 0.7;

const finiteNumber = (value, fallback) => {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') {
    return fallback;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

/**
 * Computes alternating outer/inner vertex coordinates for a symmetric star centered at (cx, cy),
 * with the primary tip pointing straight upward (-90 degrees).
 */
export function starVertices(cx, cy, outerRadius, innerRadius, tips = 5) {
  const vertices = [];
  for (let i = 0; i < tips * 2; i += 1) {
    const radius = i % 2 === 0 ? outerRadius : innerRadius;
    const angle = (i * Math.PI) / tips - Math.PI / 2;
    vertices.push([cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)]);
  }
  return vertices;
}

/**
 * Zero-dependency 2D canvas particle cannon simulating gravity, quadratic aerodynamic drag,
 * lateral ribbon flutter, and multi-shape geometry (rectangles, circles, stars).
 */
export class MusicDawStudioConfettiCannon {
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
    onFrame = null,
  } = {}) {
    this.context = context;
    this.width = Math.max(1, finiteNumber(width, 800));
    this.height = Math.max(1, finiteNumber(height, 600));
    this.gravity = finiteNumber(gravity, 900);
    this.wind = finiteNumber(wind, 0);
    this.maxParticles = Math.max(1, Math.round(finiteNumber(maxParticles, 900)));
    this.random = random;
    this.reducedMotion = typeof reducedMotion === 'function' ? reducedMotion : () => Boolean(reducedMotion);
    this.requestFrame = requestFrame;
    this.cancelFrame = cancelFrame;
    this.onFrame = typeof onFrame === 'function' ? onFrame : null;
    this.particles = [];
    this.frameId = null;
    this.previousTimestamp = null;
    this.triggers = new Map();
  }

  get running() {
    return this.frameId !== null;
  }

  resize(width, height) {
    this.width = Math.max(1, finiteNumber(width, this.width));
    this.height = Math.max(1, finiteNumber(height, this.height));
  }

  setWind(speed) {
    this.wind = finiteNumber(speed, this.wind);
    return this.wind;
  }

  /**
   * Registers a programmable named burst preset for user milestone events.
   */
  registerTrigger(eventKey, preset = {}) {
    if (typeof eventKey !== 'string' || !eventKey.trim()) {
      throw new TypeError('registerTrigger requires a non-empty string eventKey.');
    }
    this.triggers.set(eventKey, { ...preset });
    return this;
  }

  /**
   * Fires a previously registered programmable burst preset from (originX, originY).
   */
  triggerMilestone(eventKey, originX, originY, overrides = {}) {
    const preset = this.triggers.get(eventKey);
    if (!preset) return 0;
    return this.fireBurst(originX, originY, { ...preset, ...overrides });
  }

  /**
   * Spawns `count` particles at (originX, originY) inside a directional cone centered on `angle`.
   * Canvas Y increases downward, so -90 degrees launches straight upward.
   * Returns the number of particles spawned (0 when reduced motion is active).
   */
  fireBurst(originX, originY, options = {}) {
    if (!Number.isFinite(originX) || !Number.isFinite(originY)) {
      throw new TypeError('fireBurst requires finite numeric originX and originY.');
    }
    if (this.reducedMotion()) return 0;

    const count = Math.round(Math.min(MAX_BURST, Math.max(1, finiteNumber(options.count, 120))));
    const shape = SHAPES.includes(options.shape) ? options.shape : 'mixed';
    const angle = finiteNumber(options.angle, -90);
    const spread = Math.min(360, Math.max(0, finiteNumber(options.spread, 72)));
    const speed = Math.max(0, finiteNumber(options.speed, 1020));
    const colors =
      Array.isArray(options.colors) && options.colors.length > 0
        ? options.colors
        : DAW_PALETTE;

    for (let i = 0; i < count; i += 1) {
      const kind = shape === 'mixed' ? SHAPES[i % SHAPES.length] : shape;
      const heading = ((angle + (this.random() - 0.5) * spread) * Math.PI) / 180;
      const launchSpeed = speed * (0.4 + this.random() * 0.6);
      const life = 3.1 + this.random() * 1.6;

      this.particles.push({
        x: originX,
        y: originY,
        vx: Math.cos(heading) * launchSpeed,
        vy: Math.sin(heading) * launchSpeed,
        shape: kind,
        color: colors[Math.floor(this.random() * colors.length) % colors.length],
        size: 6 + this.random() * 7,
        angle: this.random() * Math.PI * 2,
        spin: (this.random() - 0.5) * 11,
        flip: this.random() * Math.PI * 2,
        flipRate: 5 + this.random() * 6,
        drag: DRAG[kind],
        life,
      });
    }

    // Evict oldest particles first when the pool exceeds maxParticles.
    const overflow = this.particles.length - this.maxParticles;
    if (overflow > 0) {
      this.particles.splice(0, overflow);
    }

    return count;
  }

  /**
   * Advances simulation state by `delta` seconds using gravity + quadratic aerodynamic drag.
   * Returns the number of active particles remaining.
   */
  updatePhysics(delta) {
    const dt = Math.min(MAX_DELTA, Number(delta));
    if (!(dt > 0)) return this.particles.length;

    const active = [];
    for (const p of this.particles) {
      p.vy += this.gravity * dt;

      // Quadratic aerodynamic drag relative to ambient airflow (wind).
      const relX = p.vx - this.wind;
      const airSpeed = Math.hypot(relX, p.vy);
      const damping = 1 / (1 + p.drag * airSpeed * dt);
      p.vx = this.wind + relX * damping;
      p.vy *= damping;

      // Rectangular confetti ribbons flutter laterally as they tumble.
      if (p.shape === 'rectangle') {
        p.vx += Math.sin(p.flip) * 35 * dt;
      }

      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.angle += p.spin * dt;
      p.flip += p.flipRate * dt;
      p.life -= dt;

      const margin = p.size * 4;
      const outOfBounds =
        p.y - p.size > this.height || p.x < -margin || p.x > this.width + margin;

      if (p.life > 0 && !outOfBounds) {
        active.push(p);
      }
    }

    this.particles = active;
    return active.length;
  }

  /**
   * Renders all active particles to the configured 2D canvas context.
   * Returns the count of particles drawn.
   */
  draw() {
    const ctx = this.context;
    if (!ctx) return 0;

    ctx.clearRect(0, 0, this.width, this.height);
    for (const p of this.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life / FADE_SECONDS));
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);
      ctx.fillStyle = p.color;
      ctx.beginPath();

      if (p.shape === 'rectangle') {
        const flippedHeight = p.size * 0.55 * Math.cos(p.flip);
        ctx.rect(-p.size / 2, -flippedHeight / 2, p.size, flippedHeight);
      } else if (p.shape === 'circle') {
        ctx.arc(0, 0, p.size / 2.5, 0, Math.PI * 2);
      } else {
        const pts = starVertices(0, 0, p.size / 1.7, p.size / 4, 5);
        for (let i = 0; i < pts.length; i += 1) {
          const [vx, vy] = pts[i];
          if (i === 0) ctx.moveTo(vx, vy);
          else ctx.lineTo(vx, vy);
        }
        ctx.closePath();
      }

      ctx.fill();
      ctx.restore();
    }

    return this.particles.length;
  }

  /**
   * Starts the requestAnimationFrame loop until all particles expire or clearCanvas() is called.
   */
  start() {
    if (this.running || typeof this.requestFrame !== 'function') return false;
    this.previousTimestamp = null;

    const step = (timestamp) => {
      const delta =
        this.previousTimestamp === null ? 0 : (timestamp - this.previousTimestamp) / 1000;
      this.previousTimestamp = timestamp;
      this.updatePhysics(delta);
      this.draw();
      this.onFrame?.(this.particles.length);
      this.frameId = this.particles.length > 0 ? this.requestFrame(step) : null;
    };

    this.frameId = this.requestFrame(step);
    return true;
  }

  /**
   * Immediately halts animation, empties the particle pool, and clears the canvas surface.
   */
  clearCanvas() {
    if (this.frameId !== null && typeof this.cancelFrame === 'function') {
      this.cancelFrame(this.frameId);
    }
    this.frameId = null;
    this.previousTimestamp = null;
    this.particles = [];
    this.context?.clearRect(0, 0, this.width, this.height);
    this.onFrame?.(0);
  }
}

/**
 * Simulated Music DAW Studio mastering milestones for programmable celebration triggers.
 */
export const DAW_MILESTONES = [
  {
    id: 'drum-stem-quantized',
    code: 'STAGE 01',
    title: '16-Step Drum Stem Quantized',
    detail: 'All kick, snare, and hi-hat transients locked tightly to the 120 BPM master grid.',
    badge: 'GRID LOCKED',
    burst: { count: 70, spread: 58, speed: 920 },
  },
  {
    id: 'synth-bus-balanced',
    code: 'STAGE 02',
    title: 'Polyphonic Synth Bus Balanced',
    detail: 'Harmonic stereo spread calibrated with zero clipping across sub-bass and lead buses.',
    badge: 'BUS BALANCED',
    burst: { count: 100, spread: 72, speed: 1000 },
  },
  {
    id: 'limiter-lufs-locked',
    code: 'STAGE 03',
    title: 'Master Limiter -14 LUFS Locked',
    detail: 'True-peak ceiling stabilized at -1.0 dBTP for streaming-ready dynamic loudness.',
    badge: '-14 LUFS OK',
    burst: { count: 130, spread: 80, speed: 1060 },
  },
  {
    id: 'master-track-exported',
    code: 'STAGE 04',
    title: '24-Bit Stereo Master Exported',
    detail: 'Final mixdown passed headroom verification at -14 LUFS and is ready for release distribution.',
    badge: 'MASTER EXPORTED',
    burst: { count: 180, spread: 86, speed: 1180 },
    final: true,
  },
];

/**
 * Stateful progression controller for DAW studio milestone events.
 */
export class MusicDawMilestoneTracker {
  constructor(milestones = DAW_MILESTONES) {
    if (!Array.isArray(milestones) || milestones.length === 0) {
      throw new TypeError('MusicDawMilestoneTracker requires at least one milestone.');
    }
    this.milestones = milestones;
    this.index = -1;
  }

  get current() {
    return this.index >= 0 ? this.milestones[this.index] : null;
  }

  get completed() {
    return this.index === this.milestones.length - 1;
  }

  get progressPercent() {
    return Math.round(((this.index + 1) / this.milestones.length) * 100);
  }

  advance() {
    if (this.completed) return null;
    this.index += 1;
    return this.current;
  }

  jumpTo(milestoneId) {
    const idx = this.milestones.findIndex((m) => m.id === milestoneId);
    if (idx === -1) return null;
    this.index = idx;
    return this.current;
  }

  isReached(position) {
    return position <= this.index;
  }

  reset() {
    this.index = -1;
  }
}

function initPage() {
  const byId = (id) => document.getElementById(id);
  const canvas = byId('confetti-canvas');
  if (!canvas) return;

  const motionQuery = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  const cannon = new MusicDawStudioConfettiCannon({
    context: canvas.getContext('2d') ?? null,
    reducedMotion: () => Boolean(motionQuery?.matches),
  });
  const tracker = new MusicDawMilestoneTracker(DAW_MILESTONES);

  for (const milestone of DAW_MILESTONES) {
    cannon.registerTrigger(milestone.id, milestone.burst);
  }

  const countInput = byId('particle-count');
  const countDisplay = byId('particle-count-value');
  const shapeSelect = byId('shape-select');
  const triggerBtn = byId('confetti-trigger-btn');
  const clearBtn = byId('clear-canvas-btn');
  const advanceBtn = byId('advance-milestone-btn');
  const resetBtn = byId('reset-milestone-btn');
  const progressBar = byId('mastering-progress');
  const progressText = byId('mastering-progress-text');
  const milestoneCard = byId('milestone-card');
  const milestoneBadge = byId('milestone-badge');
  const milestoneTitle = byId('milestone-title');
  const milestoneDetail = byId('milestone-detail');
  const milestoneList = [...document.querySelectorAll('#milestone-list li')];
  const modal = byId('celebration-modal');
  const modalBadge = byId('modal-badge');
  const modalTitle = byId('modal-title');
  const modalMessage = byId('modal-message');
  const modalCloseBtn = byId('modal-close-btn');
  const modalReplayBtn = byId('modal-replay-btn');
  const statusEl = byId('status-live');
  const motionNotice = byId('motion-notice');
  const activeCountEl = byId('active-particles-value');

  cannon.onFrame = (remaining) => {
    if (activeCountEl) activeCountEl.textContent = String(remaining);
  };

  const syncCanvasSize = () => {
    if (!cannon.context) return;
    const dpr = globalThis.devicePixelRatio || 1;
    const width = globalThis.innerWidth;
    const height = globalThis.innerHeight;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    cannon.context.setTransform(dpr, 0, 0, dpr, 0, 0);
    cannon.resize(width, height);
  };

  const announce = (text) => {
    if (statusEl) statusEl.textContent = text;
  };

  const updateParticleMetric = () => {
    if (activeCountEl) activeCountEl.textContent = String(cannon.particles.length);
  };

  const syncMotionPreference = () => {
    const reduced = Boolean(motionQuery?.matches);
    if (motionNotice) motionNotice.hidden = !reduced;
    if (reduced) {
      cannon.clearCanvas();
      updateParticleMetric();
    }
  };

  const elementTopCenter = (element) => {
    if (!element) return [cannon.width / 2, cannon.height * 0.6];
    const rect = element.getBoundingClientRect();
    return [rect.left + rect.width / 2, rect.top + rect.height * 0.2];
  };

  const launchBursts = (burstSpecs) => {
    if (motionQuery?.matches) {
      updateParticleMetric();
      return false;
    }

    const selectedShape = shapeSelect?.value ?? 'mixed';
    const manualOptions = {
      count: Number(countInput?.value ?? 120),
      shape: selectedShape,
    };

    let totalSpawned = 0;
    for (const spec of burstSpecs) {
      if (spec.eventKey) {
        totalSpawned += cannon.triggerMilestone(spec.eventKey, spec.x, spec.y, {
          shape: selectedShape,
          ...spec.overrides,
        });
      } else {
        totalSpawned += cannon.fireBurst(spec.x, spec.y, { ...manualOptions, ...spec.overrides });
      }
    }

    if (totalSpawned > 0) cannon.start();
    updateParticleMetric();
    return totalSpawned > 0;
  };

  const showCelebrationModal = (milestone) => {
    if (!modal) return;
    if (modalBadge) modalBadge.textContent = milestone.badge;
    if (modalTitle) modalTitle.textContent = milestone.title;
    if (modalMessage) modalMessage.textContent = milestone.detail;

    if (typeof modal.showModal === 'function') {
      if (!modal.open) {
        modal.showModal();
        modal.append(canvas);
      }
    } else {
      modal.setAttribute('open', '');
    }
  };

  const closeCelebrationModal = () => {
    if (!modal) return;
    if (canvas.parentElement === modal) {
      document.body.prepend(canvas);
    }
    if (typeof modal.close === 'function' && modal.open) {
      modal.close();
    } else {
      modal.removeAttribute('open');
    }
  };

  const renderMilestones = () => {
    const current = tracker.current;
    const pct = tracker.progressPercent;

    if (progressBar) progressBar.value = pct;
    if (progressText) progressText.textContent = `${pct}%`;

    milestoneList.forEach((item, index) => {
      const reached = tracker.isReached(index);
      item.classList.toggle('is-reached', reached);
      if (index === tracker.index) item.setAttribute('aria-current', 'step');
      else item.removeAttribute('aria-current');
    });

    if (current) {
      milestoneCard?.classList.add('is-unlocked');
      if (milestoneBadge) milestoneBadge.textContent = current.badge;
      if (milestoneTitle) milestoneTitle.textContent = current.title;
      if (milestoneDetail) milestoneDetail.textContent = current.detail;
    } else {
      milestoneCard?.classList.remove('is-unlocked');
      if (milestoneBadge) milestoneBadge.textContent = 'STANDBY';
      if (milestoneTitle) milestoneTitle.textContent = 'Awaiting Studio Session';
      if (milestoneDetail) {
        milestoneDetail.textContent =
          'Advance through the DAW mastering pipeline or click any studio milestone below to fire its programmed burst preset.';
      }
    }

    if (advanceBtn) advanceBtn.disabled = tracker.completed;
  };

  const celebrateMilestone = (milestone) => {
    renderMilestones();
    if (!milestone) return;

    if (milestone.final) {
      const width = globalThis.innerWidth;
      const height = globalThis.innerHeight;
      showCelebrationModal(milestone);
      launchBursts([
        { eventKey: milestone.id, x: 0, y: height, overrides: { angle: -60 } },
        { eventKey: milestone.id, x: width, y: height, overrides: { angle: -120 } },
      ]);
    } else {
      const [x, y] = elementTopCenter(milestoneCard);
      launchBursts([{ eventKey: milestone.id, x, y }]);
    }

    announce(`${milestone.code}: ${milestone.title}.`);
  };

  countInput?.addEventListener('input', () => {
    if (countDisplay) countDisplay.textContent = countInput.value;
    countInput.setAttribute('aria-valuetext', `${countInput.value} particles`);
  });

  triggerBtn?.addEventListener('click', () => {
    const [x, y] = elementTopCenter(triggerBtn);
    const launched = launchBursts([{ x, y }]);
    announce(
      launched
        ? `Fired ${countInput?.value ?? 120} ${shapeSelect?.value ?? 'mixed'} confetti particles.`
        : 'Reduced motion is active; confetti rendering skipped.'
    );
  });

  clearBtn?.addEventListener('click', () => {
    cannon.clearCanvas();
    updateParticleMetric();
    announce('Canvas cleared.');
  });

  advanceBtn?.addEventListener('click', () => {
    const milestone = tracker.advance();
    celebrateMilestone(milestone);
  });

  const resetSession = () => {
    tracker.reset();
    closeCelebrationModal();
    renderMilestones();
    announce('Studio mastering milestones reset to standby.');
  };

  resetBtn?.addEventListener('click', resetSession);

  milestoneList.forEach((item) => {
    item.querySelector('.milestone-trigger')?.addEventListener('click', () => {
      const milestone = tracker.jumpTo(item.dataset.milestoneId);
      celebrateMilestone(milestone);
    });
  });

  modal?.addEventListener('close', () => {
    if (canvas.parentElement === modal) {
      document.body.prepend(canvas);
    }
  });

  modalCloseBtn?.addEventListener('click', () => {
    closeCelebrationModal();
    resetBtn?.focus();
  });

  modalReplayBtn?.addEventListener('click', () => {
    resetSession();
    const first = tracker.advance();
    celebrateMilestone(first);
  });

  globalThis.addEventListener('resize', syncCanvasSize);
  motionQuery?.addEventListener?.('change', syncMotionPreference);

  syncCanvasSize();
  syncMotionPreference();
  renderMilestones();
  updateParticleMetric();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initPage);
  } else {
    initPage();
  }
}

/**
 * Docs Portal - Quickstart confetti celebrations
 * A small canvas particle engine (gravity, air drag, three shapes) plus a milestone
 * tracker for the API quickstart checklist. The cannon only draws through the 2D
 * context it is handed, so the physics runs in Node tests without a browser.
 */

export const SHAPES = ['rectangle', 'circle', 'star'];
// Pulled from the portal theme: sky accent, indigo, violet, plus a few brighter pops.
export const PALETTE = ['#38bdf8', '#6366f1', '#a855f7', '#22c55e', '#facc15', '#f472b6', '#f8fafc'];
export const BURST_LIMIT = 400;

// Air drag per shape (quadratic). A flat strip of paper catches more air than a dot,
// so it drifts down slower. Terminal speed works out to sqrt(gravity / drag).
const AIR_DRAG = { rectangle: 0.008, circle: 0.0035, star: 0.0055 };
const LONGEST_FRAME = 1 / 30;
const FADE_OUT = 0.5;

const numberOr = (value, fallback) => {
  if (value === null || value === undefined || value === '') return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

// Outline of a star with `tips` points, going round from the top and alternating
// between the outer and the inner radius.
export function starOutline(cx, cy, outer, inner, tips = 5) {
  const points = [];
  for (let i = 0; i < tips * 2; i += 1) {
    const radius = i % 2 === 0 ? outer : inner;
    const angle = -Math.PI / 2 + (i * Math.PI) / tips;
    points.push([cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius]);
  }
  return points;
}

export class DocsPortalConfettiCannon {
  constructor({
    context = null,
    width = 800,
    height = 600,
    gravity = 980,
    maxParticles = 900,
    random = Math.random,
    requestFrame = globalThis.requestAnimationFrame?.bind(globalThis),
    cancelFrame = globalThis.cancelAnimationFrame?.bind(globalThis)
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
    this.frameHandle = null;
    this.previousTime = null;
  }

  get isRunning() {
    return this.frameHandle !== null;
  }

  setSize(width, height) {
    this.width = width;
    this.height = height;
  }

  /**
   * Launches `options.count` pieces from (originX, originY) inside a cone of `spread`
   * degrees around `angle`. Canvas y points down, so -90 is straight up.
   * Returns how many pieces were added.
   */
  fireBurst(originX, originY, options = {}) {
    if (!Number.isFinite(originX) || !Number.isFinite(originY)) {
      throw new TypeError('fireBurst needs a numeric origin point.');
    }
    const count = Math.round(Math.min(BURST_LIMIT, Math.max(1, numberOr(options.count, 100))));
    const shape = SHAPES.includes(options.shape) ? options.shape : 'mixed';
    const angle = numberOr(options.angle, -90);
    const spread = Math.min(360, Math.max(0, numberOr(options.spread, 60)));
    const power = Math.max(0, numberOr(options.speed, 950));
    const colors = Array.isArray(options.colors) && options.colors.length ? options.colors : PALETTE;

    for (let i = 0; i < count; i += 1) {
      // Mixed bursts cycle through the shapes so a small burst still shows all three.
      const kind = shape === 'mixed' ? SHAPES[i % SHAPES.length] : shape;
      const heading = ((angle + (this.random() - 0.5) * spread) * Math.PI) / 180;
      const launch = power * (0.5 + this.random() * 0.5);
      const life = 2.8 + this.random() * 1.6;
      this.particles.push({
        x: originX,
        y: originY,
        vx: Math.cos(heading) * launch,
        vy: Math.sin(heading) * launch,
        shape: kind,
        color: colors[Math.floor(this.random() * colors.length) % colors.length],
        size: 7 + this.random() * 6,
        angle: this.random() * Math.PI * 2,
        spin: (this.random() - 0.5) * 10,
        flip: this.random() * Math.PI * 2,
        flipRate: 5 + this.random() * 5,
        drag: AIR_DRAG[kind],
        life,
        lifespan: life
      });
    }

    // Too many live pieces: drop the oldest first, they are closest to fading anyway.
    const extra = this.particles.length - this.maxParticles;
    if (extra > 0) this.particles.splice(0, extra);
    return count;
  }

  /**
   * Advances every particle by `delta` seconds and removes finished ones.
   * Long frames (a tab coming back from the background) are capped so pieces
   * do not teleport. Returns the number of particles still alive.
   */
  updatePhysics(delta) {
    const dt = Math.min(LONGEST_FRAME, Number(delta));
    if (!(dt > 0)) return this.particles.length;

    const survivors = [];
    for (const p of this.particles) {
      p.vy += this.gravity * dt;
      // Paper strips sway sideways as they flip over.
      if (p.shape === 'rectangle') p.vx += Math.sin(p.flip) * 45 * dt;
      // Semi-implicit quadratic drag: stays stable for any step and gives a real terminal speed.
      const damping = 1 / (1 + p.drag * Math.hypot(p.vx, p.vy) * dt);
      p.vx *= damping;
      p.vy *= damping;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.angle += p.spin * dt;
      p.flip += p.flipRate * dt;
      p.life -= dt;

      const gone = p.y - p.size > this.height || p.x < -p.size * 4 || p.x > this.width + p.size * 4;
      if (p.life > 0 && !gone) survivors.push(p);
    }
    this.particles = survivors;
    return survivors.length;
  }

  draw() {
    const ctx = this.context;
    if (!ctx) return;
    ctx.clearRect(0, 0, this.width, this.height);
    for (const p of this.particles) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, p.life / FADE_OUT);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      if (p.shape === 'rectangle') {
        // Squashing the strip with cos(flip) makes it look like it is turning over.
        const h = p.size * 0.55 * Math.cos(p.flip);
        ctx.rect(-p.size / 2, -h / 2, p.size, h);
      } else if (p.shape === 'circle') {
        ctx.arc(0, 0, p.size / 2.5, 0, Math.PI * 2);
      } else {
        starOutline(0, 0, p.size / 1.7, p.size / 4, 5).forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
        ctx.closePath();
      }
      ctx.fill();
      ctx.restore();
    }
  }

  // Starts the animation loop. It stops on its own once the last piece is gone.
  start() {
    if (this.isRunning || typeof this.requestFrame !== 'function') return false;
    this.previousTime = null;
    const tick = (now) => {
      const delta = this.previousTime === null ? 0 : (now - this.previousTime) / 1000;
      this.previousTime = now;
      this.updatePhysics(delta);
      this.draw();
      this.frameHandle = this.particles.length ? this.requestFrame(tick) : null;
    };
    this.frameHandle = this.requestFrame(tick);
    return true;
  }

  // Drops every particle, stops the loop and wipes the canvas.
  clearCanvas() {
    if (this.frameHandle !== null && typeof this.cancelFrame === 'function') this.cancelFrame(this.frameHandle);
    this.frameHandle = null;
    this.previousTime = null;
    this.particles = [];
    this.context?.clearRect(0, 0, this.width, this.height);
  }
}

/**
 * Tracks progress through a checklist and reports each milestone the first time it
 * is reached. Unticking an item does not re-arm a milestone, so ticking it again
 * will not fire twice. `reset()` starts a fresh run.
 */
export class DocsPortalMilestoneTracker {
  constructor(milestones) {
    this.milestones = [...milestones].sort((a, b) => a.at - b.at);
    this.reached = new Set();
  }

  // Returns the milestones crossed by this update, lowest first.
  update(progress) {
    const crossed = this.milestones.filter((m) => progress >= m.at && !this.reached.has(m.at));
    crossed.forEach((m) => this.reached.add(m.at));
    return crossed;
  }

  has(at) {
    return this.reached.has(at);
  }

  reset() {
    this.reached.clear();
  }
}

export const QUICKSTART_MILESTONES = [
  { at: 1, title: 'First step done', note: 'Nice start. Four more to go.', burst: { count: 50, spread: 45, speed: 750 } },
  { at: 3, title: 'Halfway there', note: 'Three of five quickstart steps are done.', burst: { count: 100, spread: 70 } },
  { at: 5, title: 'Quickstart complete', note: 'Every quickstart step is ticked off.', burst: { count: 150, spread: 80, speed: 1150 }, final: true }
];

function initConfettiPage() {
  const $ = (id) => document.getElementById(id);
  const canvas = $('confetti-canvas');
  if (!canvas) return;
  const reducedMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  const cannon = new DocsPortalConfettiCannon({ context: canvas.getContext('2d') });
  const tracker = new DocsPortalMilestoneTracker(QUICKSTART_MILESTONES);
  const items = [...document.querySelectorAll('#quickstart-list input[type="checkbox"]')];
  const total = items.length;
  const main = $('page');
  const modal = $('celebration');
  let opener = null;

  const motionOff = () => Boolean(reducedMotion?.matches);
  const announce = (text) => { $('status').textContent = text; };

  const fitCanvas = () => {
    const ratio = globalThis.devicePixelRatio || 1;
    const width = globalThis.innerWidth;
    const height = globalThis.innerHeight;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    cannon.context.setTransform(ratio, 0, 0, ratio, 0, 0);
    cannon.setSize(width, height);
  };

  const syncMotionNote = () => {
    $('motion-note').hidden = !motionOff();
    if (motionOff()) cannon.clearCanvas();
  };

  // Every burst goes through here, so reduced motion is handled in one place.
  const celebrate = (bursts) => {
    if (motionOff()) return false;
    const base = { count: Number($('particle-count').value), shape: $('shape-select').value };
    bursts.forEach(([x, y, extra]) => cannon.fireBurst(x, y, { ...base, ...extra }));
    cannon.start();
    return true;
  };

  const topCenter = (element) => {
    const box = element.getBoundingClientRect();
    return [box.left + box.width / 2, box.top];
  };

  const renderProgress = () => {
    const done = items.filter((item) => item.checked).length;
    $('quickstart-progress').value = done;
    $('quickstart-count').textContent = `${done} of ${total} done`;
    document.querySelectorAll('[data-milestone]').forEach((badge) => {
      badge.classList.toggle('reached', tracker.has(Number(badge.dataset.milestone)));
    });
    return done;
  };

  const openModal = (milestone) => {
    opener = document.activeElement;
    $('celebration-note').textContent = milestone.note;
    modal.hidden = false;
    main.inert = true;
    $('celebration-close').focus();
  };

  const closeModal = () => {
    if (modal.hidden) return;
    modal.hidden = true;
    main.inert = false;
    (opener && document.contains(opener) ? opener : $('reset-checklist')).focus();
    opener = null;
  };

  $('particle-count').addEventListener('input', () => {
    $('particle-count-value').textContent = $('particle-count').value;
  });

  $('fire-confetti').addEventListener('click', () => {
    const [x, y] = topCenter($('fire-confetti'));
    announce(celebrate([[x, y, {}]]) ? 'Confetti fired.' : 'Reduced motion is on, so the confetti stays off.');
  });

  $('clear-confetti').addEventListener('click', () => {
    cannon.clearCanvas();
    announce('Confetti cleared.');
  });

  $('quickstart-list').addEventListener('change', (event) => {
    if (!(event.target instanceof HTMLInputElement)) return;
    const done = items.filter((item) => item.checked).length;
    const crossed = tracker.update(done);
    renderProgress();
    if (!crossed.length) {
      announce(`${done} of ${total} quickstart steps done.`);
      return;
    }
    const latest = crossed[crossed.length - 1];
    if (latest.final) {
      // The last milestone fires from both bottom corners towards the middle.
      const { innerWidth: w, innerHeight: h } = globalThis;
      celebrate([[0, h, { ...latest.burst, angle: -62 }], [w, h, { ...latest.burst, angle: -118 }]]);
      announce(`Milestone: ${latest.title}. ${latest.note}`);
      openModal(latest);
    } else {
      const [x, y] = topCenter(event.target.closest('li') || $('quickstart-progress'));
      celebrate([[x, y, latest.burst]]);
      announce(`Milestone: ${latest.title}. ${latest.note}`);
    }
  });

  const resetChecklist = () => {
    items.forEach((item) => { item.checked = false; });
    tracker.reset();
    renderProgress();
    announce('Checklist reset.');
  };

  $('reset-checklist').addEventListener('click', resetChecklist);
  $('celebration-close').addEventListener('click', closeModal);
  $('celebration-again').addEventListener('click', () => {
    const [x, y] = topCenter($('celebration-again'));
    announce(celebrate([[x, y, { count: 120, spread: 100 }]]) ? 'One more round of confetti.' : 'Reduced motion is on, so the confetti stays off.');
  });
  // While the card is open: Escape closes it and Tab wraps between its buttons.
  document.addEventListener('keydown', (event) => {
    if (modal.hidden) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      closeModal();
      return;
    }
    if (event.key !== 'Tab') return;
    const buttons = [...modal.querySelectorAll('button')];
    const first = buttons[0];
    const last = buttons[buttons.length - 1];
    const inside = modal.contains(document.activeElement);
    if (event.shiftKey && (!inside || document.activeElement === first)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (!inside || document.activeElement === last)) {
      event.preventDefault();
      first.focus();
    }
  });
  modal.addEventListener('click', (event) => {
    if (event.target === modal) closeModal();
  });

  globalThis.addEventListener('resize', fitCanvas);
  reducedMotion?.addEventListener?.('change', syncMotionNote);
  fitCanvas();
  syncMotionNote();
  renderProgress();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initConfettiPage);
  else initConfettiPage();
}

// Fintech Vault - Canvas confetti celebrations.
// FintechVaultConfettiCannon owns the particle list and only draws through the 2D context it
// is handed, so the physics runs in Node tests without a browser.

export const SHAPES = ['rectangle', 'circle', 'star'];
export const PALETTE = ['#10b981', '#34d399', '#06b6d4', '#38bdf8', '#fbbf24', '#f59e0b', '#e2e8f0'];
export const MAX_BURST = 400;

// Linear air drag per shape in 1/s. Falling speed settles near gravity / drag, so flat
// rectangles drift down slowest and round pieces drop fastest.
export const DRAG = { rectangle: 2.4, circle: 1.1, star: 1.7 };
const MAX_STEP = 1 / 20;
const FADE_SECONDS = 0.7;

// Outline of a star around (0, 0): tips on the outer radius, valleys on the inner one.
export function starVertices(outer, inner, points = 5) {
  const vertices = [];
  for (let i = 0; i < points * 2; i += 1) {
    const radius = i % 2 === 0 ? outer : inner;
    const angle = (i * Math.PI) / points - Math.PI / 2;
    vertices.push([Math.cos(angle) * radius, Math.sin(angle) * radius]);
  }
  return vertices;
}

const numberOr = (value, fallback) => {
  if (value === null || value === '' || value === undefined) return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

export class FintechVaultConfettiCannon {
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

  // Launches a cone of particles from (originX, originY). `angle` is in degrees with canvas
  // axes, so -90 points straight up. Returns how many particles were added (0 under reduced motion).
  fireBurst(originX, originY, options = {}) {
    if (!Number.isFinite(originX) || !Number.isFinite(originY)) {
      throw new TypeError('fireBurst needs a numeric originX and originY.');
    }
    if (this.reducedMotion()) return 0;

    const count = Math.round(Math.min(MAX_BURST, Math.max(1, numberOr(options.count, 120))));
    const shape = SHAPES.includes(options.shape) ? options.shape : 'mixed';
    const angle = numberOr(options.angle, -90);
    const spread = Math.min(360, Math.max(0, numberOr(options.spread, 60)));
    const speed = Math.max(0, numberOr(options.speed, 950));
    const colors = Array.isArray(options.colors) && options.colors.length ? options.colors : PALETTE;

    for (let i = 0; i < count; i += 1) {
      // A mixed burst cycles through the shapes so even a tiny burst shows all three.
      const kind = shape === 'mixed' ? SHAPES[i % SHAPES.length] : shape;
      const heading = ((angle + (this.random() - 0.5) * spread) * Math.PI) / 180;
      const launch = speed * (0.5 + this.random() * 0.5);
      const life = 2.8 + this.random() * 1.6;
      this.particles.push({
        x: originX,
        y: originY,
        vx: Math.cos(heading) * launch,
        vy: Math.sin(heading) * launch,
        shape: kind,
        color: colors[Math.floor(this.random() * colors.length) % colors.length],
        size: 7 + this.random() * 6,
        rotation: this.random() * Math.PI * 2,
        spin: (this.random() - 0.5) * 10,
        // Paper and stars flutter from side to side, beads do not.
        sway: kind === 'circle' ? 0 : 20 + this.random() * 40,
        swayPhase: this.random() * Math.PI * 2,
        swaySpeed: 3 + this.random() * 5,
        drag: DRAG[kind],
        life,
      });
    }

    // Over the cap the oldest pieces go first, they are closest to fading out anyway.
    const extra = this.particles.length - this.maxParticles;
    if (extra > 0) this.particles.splice(0, extra);
    return count;
  }

  // Advances every particle by `delta` seconds. Long frames (a tab coming back from the
  // background) are cut to MAX_STEP so pieces do not teleport. Returns the particles left.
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
      if (p.life > 0 && !outside) alive.push(p);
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
        // Squeezing the height with the sway phase makes the strip look like it flips over.
        const height = p.size * 0.55 * Math.cos(p.swayPhase);
        ctx.rect(-p.size / 2, -height / 2, p.size, height);
      } else if (p.shape === 'circle') {
        ctx.arc(0, 0, p.size / 2.5, 0, Math.PI * 2);
      } else {
        starVertices(p.size / 1.7, p.size / 4).forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
        ctx.closePath();
      }
      ctx.fill();
      ctx.restore();
    }
  }

  // Runs the frame loop until the last particle is gone. Returns false if it was already running.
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

  // Drops every particle, stops the loop and wipes the canvas.
  clearCanvas() {
    if (this.frameId !== null) this.cancelFrame?.(this.frameId);
    this.frameId = null;
    this.particles = [];
    this.context?.clearRect(0, 0, this.width, this.height);
  }
}

// A savings goal for the demo card. Each milestone (a percent of the target) fires once.
export class FintechVaultGoalTracker {
  constructor({ target = 1000, milestones = [25, 50, 75, 100] } = {}) {
    if (!(target > 0)) throw new RangeError('target must be above zero.');
    this.target = target;
    this.milestones = [...milestones].sort((a, b) => a - b);
    this.reset();
  }

  get percent() {
    return Math.floor((this.saved / this.target) * 100);
  }

  get complete() {
    return this.saved >= this.target;
  }

  // Adds a positive amount (capped at the target) and returns every milestone it crossed, lowest first.
  deposit(amount) {
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) throw new RangeError('Deposit must be a positive number.');
    this.saved = Math.min(this.target, this.saved + value);
    const crossed = this.milestones.filter((mark) => this.percent >= mark && !this.reached.has(mark));
    crossed.forEach((mark) => this.reached.add(mark));
    return crossed;
  }

  reset() {
    this.saved = 0;
    this.reached = new Set();
  }
}

const TARGET = 1000;
const STEP = 100;
const MESSAGES = {
  25: 'Sample milestone: 25% of the goal is saved.',
  50: 'Sample milestone: halfway to the goal.',
  75: 'Sample milestone: three quarters saved.',
  100: 'Sample goal reached: $1,000 of $1,000.',
};
const BURSTS = {
  25: { count: 50, spread: 45 },
  50: { count: 90, spread: 60 },
  75: { count: 130, spread: 75 },
  100: { count: 160, spread: 70, speed: 1150 },
};

function initPage() {
  const $ = (id) => document.getElementById(id);
  const canvas = $('confetti-canvas');
  if (!canvas) return;
  const motion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  const cannon = new FintechVaultConfettiCannon({ context: canvas.getContext('2d'), reducedMotion: () => Boolean(motion?.matches) });
  const goal = new FintechVaultGoalTracker({ target: TARGET });
  const dialog = $('celebration');
  const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  const say = (text) => {
    $('status').textContent = text;
  };

  const fitCanvas = () => {
    const ratio = globalThis.devicePixelRatio || 1;
    const { innerWidth: width, innerHeight: height } = globalThis;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    cannon.context.setTransform(ratio, 0, 0, ratio, 0, 0);
    cannon.resize(width, height);
  };

  const syncMotion = () => {
    $('motion-note').hidden = !motion?.matches;
    if (motion?.matches) cannon.clearCanvas();
  };

  const launcherOptions = () => ({ count: Number($('count').value), shape: $('shape').value });
  const topCenterOf = (element) => {
    const box = element.getBoundingClientRect();
    return [box.left + box.width / 2, box.top];
  };

  // Every burst goes through here so reduced motion is handled in one place.
  const celebrate = (shots) => {
    const fired = shots.reduce((total, [x, y, extra]) => total + cannon.fireBurst(x, y, { ...launcherOptions(), ...extra }), 0);
    if (fired) cannon.start();
    return fired > 0;
  };

  const renderGoal = (justReached = []) => {
    $('goal-progress').value = goal.saved;
    $('goal-text').textContent = `${money.format(goal.saved)} of ${money.format(TARGET)}`;
    document.querySelectorAll('[data-percent]').forEach((item) => {
      const mark = Number(item.dataset.percent);
      item.classList.toggle('reached', goal.reached.has(mark));
      item.classList.toggle('just-reached', justReached.includes(mark));
    });
    $('deposit').disabled = goal.complete;
  };

  $('count').addEventListener('input', () => {
    const text = `${$('count').value} pieces`;
    $('count-value').textContent = text;
    $('count').setAttribute('aria-valuetext', text);
  });

  $('fire').addEventListener('click', () => {
    const [x, y] = topCenterOf($('fire'));
    say(celebrate([[x, y, {}]]) ? 'Confetti fired.' : 'Reduced motion is on, so no confetti was drawn.');
  });

  $('clear').addEventListener('click', () => {
    cannon.clearCanvas();
    say('Confetti cleared.');
  });

  $('deposit').addEventListener('click', () => {
    const crossed = goal.deposit(STEP);
    renderGoal(crossed);
    if (!crossed.length) {
      say(`Sample balance is now ${money.format(goal.saved)}.`);
      return;
    }
    const top = crossed[crossed.length - 1];
    say(MESSAGES[top]);
    if (top === 100) {
      // The modal sits in the top layer, so the canvas moves into it to stay visible above the backdrop.
      dialog.showModal();
      dialog.append(canvas);
      const { innerWidth: width, innerHeight: height } = globalThis;
      celebrate([[0, height, { ...BURSTS[100], angle: -60 }], [width, height, { ...BURSTS[100], angle: -120 }]]);
    } else {
      const [x, y] = topCenterOf($('goal-progress'));
      celebrate([[x, y, BURSTS[top]]]);
    }
  });

  const resetGoal = () => {
    goal.reset();
    renderGoal();
    say('Sample goal reset to $0.');
  };
  $('reset').addEventListener('click', resetGoal);

  dialog.addEventListener('close', () => {
    document.body.prepend(canvas);
    if (dialog.returnValue === 'restart') {
      resetGoal();
      $('deposit').focus();
    } else {
      // The deposit button is disabled at 100%, so focus goes to the reset button instead.
      $('reset').focus();
    }
    dialog.returnValue = '';
  });

  globalThis.addEventListener('resize', fitCanvas);
  motion?.addEventListener?.('change', syncMotion);
  fitCanvas();
  syncMotion();
  renderGoal();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initPage);
  else initPage();
}

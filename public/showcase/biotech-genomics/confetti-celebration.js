// Confetti celebrations for GENOME-LAB. The cannon keeps its own particle list and only
// draws through the 2D context it is given, so the physics can be tested without a browser.

export const SHAPES = ['rectangle', 'circle', 'star'];
export const COLORS = ['#10b981', '#34d399', '#38bdf8', '#a78bfa', '#f472b6', '#fbbf24', '#f8fafc'];
export const MAX_BURST = 400;

// Quadratic drag per shape. Flat paper catches the most air, so it falls slowest.
// Terminal speed is sqrt(gravity / drag): about 350 px/s for rectangles at the default gravity.
const DRAG = { rectangle: 0.0075, circle: 0.004, star: 0.0055 };
const MAX_STEP = 0.05;
const FADE_TIME = 0.6;

// Corner points of a star with `points` tips, alternating between the outer and inner radius.
export function starPoints(cx, cy, outer, inner, points = 5) {
  const corners = [];
  for (let i = 0; i < points * 2; i += 1) {
    const radius = i % 2 === 0 ? outer : inner;
    const angle = -Math.PI / 2 + (i * Math.PI) / points;
    corners.push([cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius]);
  }
  return corners;
}

const toNumber = (value, fallback) => (Number.isFinite(Number(value)) && value !== null && value !== '' ? Number(value) : fallback);

export class BiotechGenomicsConfettiCannon {
  constructor({
    context = null,
    width = 800,
    height = 600,
    gravity = 900,
    maxParticles = 800,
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
    this.running = false;
    this.frameId = null;
    this.lastTime = null;
  }

  resize(width, height) {
    this.width = width;
    this.height = height;
  }

  // Shoots `count` particles out of (originX, originY) in a cone around `angle` degrees.
  // Canvas y grows downwards, so -90 is straight up. Returns how many particles were added.
  fireBurst(originX, originY, options = {}) {
    if (!Number.isFinite(originX) || !Number.isFinite(originY)) {
      throw new TypeError('fireBurst needs a numeric origin.');
    }
    const count = Math.round(Math.min(MAX_BURST, Math.max(1, toNumber(options.count, 120))));
    const shape = SHAPES.includes(options.shape) ? options.shape : 'mixed';
    const angle = toNumber(options.angle, -90);
    const spread = Math.min(360, Math.max(0, toNumber(options.spread, 70)));
    const speed = Math.max(0, toNumber(options.speed, 1000));
    const colors = Array.isArray(options.colors) && options.colors.length ? options.colors : COLORS;
    const pick = (list) => list[Math.floor(this.random() * list.length) % list.length];

    for (let i = 0; i < count; i += 1) {
      // Mixed bursts take turns so every shape shows up even in a small burst.
      const kind = shape === 'mixed' ? SHAPES[i % SHAPES.length] : shape;
      const direction = ((angle + (this.random() - 0.5) * spread) * Math.PI) / 180;
      const launch = speed * (0.45 + this.random() * 0.55);
      const life = 3 + this.random() * 1.5;
      this.particles.push({
        x: originX,
        y: originY,
        vx: Math.cos(direction) * launch,
        vy: Math.sin(direction) * launch,
        shape: kind,
        color: pick(colors),
        size: 6 + this.random() * 6,
        rotation: this.random() * Math.PI * 2,
        spin: (this.random() - 0.5) * 12,
        wobble: this.random() * Math.PI * 2,
        wobbleSpeed: 4 + this.random() * 6,
        drag: DRAG[kind],
        life,
        maxLife: life,
      });
    }

    // Past the cap the oldest pieces go first. They are the ones about to fade anyway.
    const overflow = this.particles.length - this.maxParticles;
    if (overflow > 0) this.particles.splice(0, overflow);
    return count;
  }

  // Moves every particle forward by `delta` seconds and drops the ones that are done.
  // Steps are capped so a frame after a hidden tab does not throw pieces across the screen.
  updatePhysics(delta) {
    const step = Math.min(MAX_STEP, Number(delta));
    if (!(step > 0)) return this.particles.length;

    this.particles = this.particles.filter((p) => {
      p.vy += this.gravity * step;
      // Rectangles drift sideways a little as they flip, like real paper.
      if (p.shape === 'rectangle') p.vx += Math.sin(p.wobble) * 40 * step;
      // Semi-implicit quadratic drag: stable for any step size and gives a real terminal speed.
      const slow = 1 / (1 + p.drag * Math.hypot(p.vx, p.vy) * step);
      p.vx *= slow;
      p.vy *= slow;
      p.x += p.vx * step;
      p.y += p.vy * step;
      p.rotation += p.spin * step;
      p.wobble += p.wobbleSpeed * step;
      p.life -= step;

      const offScreen = p.y - p.size > this.height || p.x < -p.size * 4 || p.x > this.width + p.size * 4;
      return p.life > 0 && !offScreen;
    });
    return this.particles.length;
  }

  draw() {
    const ctx = this.context;
    if (!ctx) return;
    ctx.clearRect(0, 0, this.width, this.height);
    for (const p of this.particles) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, p.life / FADE_TIME);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      if (p.shape === 'rectangle') {
        // Squashing the height with the wobble makes the strip look like it is flipping.
        ctx.rect(-p.size / 2, (-p.size * 0.3) * Math.cos(p.wobble), p.size, p.size * 0.6 * Math.cos(p.wobble));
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

  // Runs the animation loop until the last particle is gone, then stops on its own.
  play() {
    if (this.running || typeof this.requestFrame !== 'function') return false;
    this.running = true;
    this.lastTime = null;
    const frame = (now) => {
      const delta = this.lastTime === null ? 0 : (now - this.lastTime) / 1000;
      this.lastTime = now;
      this.updatePhysics(delta);
      this.draw();
      if (this.particles.length) {
        this.frameId = this.requestFrame(frame);
      } else {
        this.running = false;
        this.frameId = null;
      }
    };
    this.frameId = this.requestFrame(frame);
    return true;
  }

  // Removes every particle, stops the loop and wipes the canvas.
  clearCanvas() {
    if (this.frameId !== null && typeof this.cancelFrame === 'function') this.cancelFrame(this.frameId);
    this.frameId = null;
    this.running = false;
    this.particles = [];
    this.context?.clearRect(0, 0, this.width, this.height);
  }
}

// Fires each milestone once, the first time the tracked value reaches it.
export class BiotechGenomicsMilestones {
  constructor(milestones) {
    this.milestones = [...milestones].sort((a, b) => a.at - b.at);
    this.reached = new Set();
  }

  // Returns the milestones crossed by this update, lowest first. A jump past several returns all of them.
  update(value) {
    const crossed = this.milestones.filter((m) => value >= m.at && !this.reached.has(m.at));
    crossed.forEach((m) => this.reached.add(m.at));
    return crossed;
  }

  reset() {
    this.reached.clear();
  }
}

const TARGET = 30;
const STEP = 5;
const MILESTONES = [
  { at: 10, title: '10x coverage', note: 'Enough depth to call common variants.', burst: { count: 60, spread: 50 } },
  { at: 20, title: '20x coverage', note: 'Most of the genome is now covered by several reads.', burst: { count: 110, spread: 70 } },
  { at: TARGET, title: '30x coverage', note: 'Target depth for a whole genome run.', burst: { count: 160, spread: 90 } },
];

if (typeof document !== 'undefined') {
  const $ = (id) => document.getElementById(id);
  const canvas = $('confetti-canvas');
  const motion = globalThis.matchMedia('(prefers-reduced-motion: reduce)');
  const cannon = new BiotechGenomicsConfettiCannon({ context: canvas.getContext('2d') });
  const milestones = new BiotechGenomicsMilestones(MILESTONES);
  let coverage = 0;

  const fitCanvas = () => {
    const ratio = globalThis.devicePixelRatio || 1;
    const { innerWidth: width, innerHeight: height } = globalThis;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    cannon.context.setTransform(ratio, 0, 0, ratio, 0, 0);
    cannon.resize(width, height);
  };

  const showMotionNote = () => {
    $('motion-note').hidden = !motion.matches;
    if (motion.matches) cannon.clearCanvas();
  };

  // Every burst goes through here so reduced motion is respected in one place.
  const celebrate = (bursts) => {
    if (motion.matches) return false;
    const options = { count: Number($('count').value), shape: $('shape').value };
    bursts.forEach(([x, y, extra]) => cannon.fireBurst(x, y, { ...options, ...extra }));
    cannon.play();
    return true;
  };

  const fromElement = (element) => {
    const box = element.getBoundingClientRect();
    return [box.left + box.width / 2, box.top];
  };

  const say = (text) => {
    $('status').textContent = text;
  };

  const renderRun = () => {
    $('coverage').value = coverage;
    $('coverage-text').textContent = `${coverage}x of ${TARGET}x`;
    document.querySelectorAll('[data-at]').forEach((item) => {
      item.classList.toggle('reached', milestones.reached.has(Number(item.dataset.at)));
    });
    $('sequence').disabled = coverage >= TARGET;
  };

  $('count').addEventListener('input', () => {
    $('count-value').textContent = $('count').value;
  });

  $('fire').addEventListener('click', () => {
    const [x, y] = fromElement($('fire'));
    say(celebrate([[x, y, {}]]) ? 'Confetti fired.' : 'Reduced motion is on, so no confetti was fired.');
  });

  $('clear').addEventListener('click', () => {
    cannon.clearCanvas();
    say('Confetti cleared.');
  });

  $('sequence').addEventListener('click', () => {
    coverage = Math.min(TARGET, coverage + STEP);
    const crossed = milestones.update(coverage);
    renderRun();
    if (!crossed.length) {
      say(`Coverage is now ${coverage}x.`);
      return;
    }
    const last = crossed[crossed.length - 1];
    if (last.at === TARGET) {
      // The final milestone fires from both bottom corners towards the middle.
      const { innerWidth: width, innerHeight: height } = globalThis;
      celebrate([[0, height, { ...last.burst, angle: -60 }], [width, height, { ...last.burst, angle: -120 }]]);
      $('celebration').hidden = false;
      // The sequence button just got disabled, so hand focus to the card instead of dropping it.
      $('new-run').focus();
    } else {
      const [x, y] = fromElement($('coverage'));
      celebrate([[x, y, last.burst]]);
    }
    say(`Milestone reached: ${last.title}. ${last.note}`);
  });

  const resetRun = () => {
    coverage = 0;
    milestones.reset();
    $('celebration').hidden = true;
    renderRun();
    say('New run started at 0x.');
  };
  $('reset').addEventListener('click', resetRun);
  $('new-run').addEventListener('click', () => {
    resetRun();
    $('sequence').focus();
  });
  $('dismiss').addEventListener('click', () => {
    $('celebration').hidden = true;
    // The sequence button is disabled at the target, so focus lands on the reset button instead.
    $('reset').focus();
  });

  globalThis.addEventListener('resize', fitCanvas);
  motion.addEventListener('change', showMotionNote);
  fitCanvas();
  showMotionNote();
  renderRun();
}

/**
 * Real Estate Luxe - Closing day confetti
 * A small canvas confetti engine (gravity, air drag, rectangles / circles / stars)
 * that celebrates each step of a demo purchase timeline, from accepted offer to
 * keys in hand. The cannon only draws through the 2D context it is given, so the
 * physics can be tested in Node without a browser.
 */

export const SHAPES = ['rectangle', 'circle', 'star'];
// Champagne golds with a little white and emerald, like the main page.
export const COLORS = ['#eab308', '#facc15', '#fde68a', '#a16207', '#f4f4f5', '#d4d4d8', '#10b981'];
export const MAX_BURST = 400;

// Quadratic drag per shape. Flat paper strips catch the most air and fall slowest.
// Terminal speed is sqrt(gravity / drag), about 330 px/s for a strip at the default gravity.
const DRAG = { rectangle: 0.008, circle: 0.0042, star: 0.006 };
const MAX_STEP = 0.05;
const FADE_TIME = 0.7;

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

const toNumber = (value, fallback) => (value !== null && value !== '' && Number.isFinite(Number(value)) ? Number(value) : fallback);
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

export class RealEstateLuxeConfettiCannon {
  constructor({
    context = null,
    width = 800,
    height = 600,
    gravity = 880,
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
    this.running = false;
    this.frameId = null;
    this.lastTime = null;
  }

  resize(width, height) {
    this.width = width;
    this.height = height;
  }

  // Shoots `count` particles from (originX, originY) in a cone of `spread` degrees around
  // `angle`. Canvas y grows downwards, so -90 is straight up. Returns how many were added.
  fireBurst(originX, originY, options = {}) {
    if (!Number.isFinite(originX) || !Number.isFinite(originY)) {
      throw new TypeError('fireBurst needs a numeric origin.');
    }
    const count = Math.round(clamp(toNumber(options.count, 120), 1, MAX_BURST));
    const shape = SHAPES.includes(options.shape) ? options.shape : 'mixed';
    const angle = toNumber(options.angle, -90);
    const spread = clamp(toNumber(options.spread, 70), 0, 360);
    const speed = Math.max(0, toNumber(options.speed, 1000));
    const colors = Array.isArray(options.colors) && options.colors.length ? options.colors : COLORS;

    for (let i = 0; i < count; i += 1) {
      // Mixed bursts take turns so every shape shows up even in a small burst.
      const kind = shape === 'mixed' ? SHAPES[i % SHAPES.length] : shape;
      const direction = ((angle + (this.random() - 0.5) * spread) * Math.PI) / 180;
      const launch = speed * (0.4 + this.random() * 0.6);
      const life = 3.2 + this.random() * 1.6;
      this.particles.push({
        x: originX,
        y: originY,
        vx: Math.cos(direction) * launch,
        vy: Math.sin(direction) * launch,
        shape: kind,
        color: colors[Math.floor(this.random() * colors.length) % colors.length],
        size: 6 + this.random() * 7,
        rotation: this.random() * Math.PI * 2,
        spin: (this.random() - 0.5) * 10,
        tilt: this.random() * Math.PI * 2,
        tiltSpeed: 3 + this.random() * 6,
        drag: DRAG[kind],
        life,
        maxLife: life
      });
    }

    // Past the cap the oldest pieces go first. They are the ones about to fade anyway.
    const overflow = this.particles.length - this.maxParticles;
    if (overflow > 0) this.particles.splice(0, overflow);
    return count;
  }

  // Moves every particle forward by `delta` seconds and drops the finished ones.
  // The step is capped so the first frame after a hidden tab does not fling pieces away.
  updatePhysics(delta) {
    const step = Math.min(MAX_STEP, Number(delta));
    if (!(step > 0)) return this.particles.length;

    this.particles = this.particles.filter((p) => {
      p.vy += this.gravity * step;
      // Paper strips flutter sideways as they flip.
      if (p.shape === 'rectangle') p.vx += Math.sin(p.tilt) * 45 * step;
      // Semi-implicit quadratic drag: stable for any step and gives a real terminal speed.
      const slow = 1 / (1 + p.drag * Math.hypot(p.vx, p.vy) * step);
      p.vx *= slow;
      p.vy *= slow;
      p.x += p.vx * step;
      p.y += p.vy * step;
      p.rotation += p.spin * step;
      p.tilt += p.tiltSpeed * step;
      p.life -= step;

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
      ctx.globalAlpha = Math.min(1, p.life / FADE_TIME);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      if (p.shape === 'rectangle') {
        // Squashing the height with the tilt makes the strip look like it is turning over.
        const h = p.size * 0.55 * Math.cos(p.tilt);
        ctx.rect(-p.size / 2, -h / 2, p.size, h);
      } else if (p.shape === 'circle') {
        ctx.arc(0, 0, p.size / 2.5, 0, Math.PI * 2);
      } else {
        starPoints(0, 0, p.size / 1.7, p.size / 4, 5).forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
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

// Demo purchase timeline. Each step is celebrated once; the last one gets the big finale.
export const CLOSING_MILESTONES = [
  { id: 'offer', title: 'Offer accepted', note: 'The seller countersigned. Earnest money is due within three business days.', burst: { count: 50, spread: 50 } },
  { id: 'inspection', title: 'Inspection cleared', note: 'No major defects, so the inspection contingency is released.', burst: { count: 70, spread: 60 } },
  { id: 'appraisal', title: 'Appraisal at value', note: 'The appraiser matched the offer price, so the loan amount holds.', burst: { count: 90, spread: 70 } },
  { id: 'loan', title: 'Clear to close', note: 'The lender signed off. Final walk-through is booked.', burst: { count: 110, spread: 80 } },
  { id: 'keys', title: 'Keys handed over', note: 'Deed recorded and keys in hand. Welcome home.', burst: { count: 160, spread: 90 }, finale: true }
];

export class RealEstateLuxeClosingTimeline {
  constructor(milestones = CLOSING_MILESTONES) {
    if (!Array.isArray(milestones) || milestones.length === 0) throw new TypeError('The timeline needs at least one milestone.');
    this.milestones = milestones;
    this.completed = 0;
  }

  get isDone() { return this.completed >= this.milestones.length; }
  get next() { return this.isDone ? null : this.milestones[this.completed]; }

  // Marks the next milestone done and returns it, or null when everything is done already.
  advance() {
    if (this.isDone) return null;
    const milestone = this.milestones[this.completed];
    this.completed += 1;
    return milestone;
  }

  states() {
    return this.milestones.map((m, i) => (i < this.completed ? 'done' : i === this.completed ? 'next' : 'pending'));
  }

  reset() {
    this.completed = 0;
  }
}

if (typeof document !== 'undefined') {
  const $ = (id) => document.getElementById(id);
  const canvas = $('confettiCanvas');
  const motion = globalThis.matchMedia('(prefers-reduced-motion: reduce)');
  const cannon = new RealEstateLuxeConfettiCannon({ context: canvas.getContext('2d') });
  const timeline = new RealEstateLuxeClosingTimeline();
  const dialog = $('celebrationDialog');
  const items = [...document.querySelectorAll('#milestoneList li')];

  const fitCanvas = () => {
    const ratio = globalThis.devicePixelRatio || 1;
    const { innerWidth: width, innerHeight: height } = globalThis;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    cannon.context.setTransform(ratio, 0, 0, ratio, 0, 0);
    cannon.resize(width, height);
  };

  const showMotionNote = () => {
    $('motionNote').hidden = !motion.matches;
    if (motion.matches) cannon.clearCanvas();
  };

  // Every burst goes through here so reduced motion is handled in one place.
  const celebrate = (bursts) => {
    if (motion.matches) return false;
    const options = { count: Number($('particleCount').value), shape: $('shapeSelect').value };
    bursts.forEach(([x, y, extra]) => cannon.fireBurst(x, y, { ...options, ...extra }));
    cannon.play();
    return true;
  };

  const topCentre = (element) => {
    const box = element.getBoundingClientRect();
    return [box.left + box.width / 2, box.top];
  };

  const say = (text) => {
    $('status').textContent = text;
  };

  const renderTimeline = () => {
    const states = timeline.states();
    items.forEach((item, i) => {
      item.dataset.state = states[i];
      item.querySelector('.sr-state').textContent = states[i] === 'done' ? ' (done)' : states[i] === 'next' ? ' (next)' : '';
    });
    $('advanceBtn').disabled = timeline.isDone;
    $('advanceBtn').textContent = timeline.isDone ? 'All milestones done' : `Mark done: ${timeline.next.title}`;
  };

  $('particleCount').addEventListener('input', () => {
    $('particleCountValue').textContent = $('particleCount').value;
  });

  $('fireBtn').addEventListener('click', () => {
    const [x, y] = topCentre($('fireBtn'));
    say(celebrate([[x, y, {}]]) ? 'Confetti fired.' : 'Reduced motion is on, so no confetti was fired.');
  });

  $('clearBtn').addEventListener('click', () => {
    cannon.clearCanvas();
    say('Confetti cleared.');
  });

  $('advanceBtn').addEventListener('click', () => {
    const milestone = timeline.advance();
    if (!milestone) return;
    renderTimeline();
    say(`Milestone reached: ${milestone.title}. ${milestone.note}`);
    if (milestone.finale) {
      // The finale fires from both bottom corners towards the middle, then opens the card.
      const { innerWidth: width, innerHeight: height } = globalThis;
      celebrate([[0, height, { ...milestone.burst, angle: -60 }], [width, height, { ...milestone.burst, angle: -120 }]]);
      dialog.showModal();
    } else {
      const item = items[timeline.completed - 1];
      celebrate([[...topCentre(item.querySelector('.milestone-badge') || item), milestone.burst]]);
    }
  });

  const resetTimeline = () => {
    timeline.reset();
    renderTimeline();
    say('Timeline reset to the start.');
  };

  $('resetBtn').addEventListener('click', resetTimeline);
  $('newPurchaseBtn').addEventListener('click', () => {
    dialog.close();
    resetTimeline();
    $('advanceBtn').focus();
  });
  $('closeDialogBtn').addEventListener('click', () => dialog.close());
  // Escape or the close button: the advance button is disabled now, so focus goes to reset.
  dialog.addEventListener('close', () => {
    if (!dialog.contains(document.activeElement) && document.activeElement !== document.body) return;
    (timeline.isDone ? $('resetBtn') : $('advanceBtn')).focus();
  });

  globalThis.addEventListener('resize', fitCanvas);
  motion.addEventListener('change', showMotionNote);
  fitCanvas();
  showMotionNote();
  renderTimeline();
}

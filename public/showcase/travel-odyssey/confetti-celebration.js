// Travel Odyssey confetti. The cannon owns its particle list and only touches the
// 2D context it is handed, so all of the physics runs (and is tested) without a browser.

export const SHAPES = ['rectangle', 'circle', 'star'];
export const PALETTE = ['#38bdf8', '#7dd3fc', '#34d399', '#fbbf24', '#f472b6', '#a78bfa', '#f8fafc'];
export const MAX_BURST = 400;

// Linear air drag per shape, in 1/s. Terminal speed is gravity / drag, so at the
// default 800 px/s^2 a paper strip settles near 364 px/s and a round sequin near 727 px/s.
export const DRAG = { rectangle: 2.2, star: 1.6, circle: 1.1 };
const LONGEST_STEP = 1 / 20;
const FADE_OUT = 0.5;

// Corners of a five pointed star, alternating outer and inner radius, first tip straight up.
export function starPath(outer, inner, points = 5) {
  const corners = [];
  for (let i = 0; i < points * 2; i += 1) {
    const r = i % 2 ? inner : outer;
    const a = (i * Math.PI) / points - Math.PI / 2;
    corners.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  return corners;
}

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const numberOr = (value, fallback) => {
  if (value === null || value === '' || typeof value === 'boolean') return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

export class TravelOdysseyConfettiCannon {
  constructor({
    context = null,
    width = 800,
    height = 600,
    gravity = 800,
    maxParticles = 900,
    random = Math.random,
    requestFrame = globalThis.requestAnimationFrame?.bind(globalThis),
    cancelFrame = globalThis.cancelAnimationFrame?.bind(globalThis)
  } = {}) {
    Object.assign(this, { context, width, height, gravity, maxParticles, random, requestFrame, cancelFrame });
    this.particles = [];
    this.frame = null;
    this.previous = null;
  }

  get running() {
    return this.frame !== null;
  }

  resize(width, height) {
    this.width = width;
    this.height = height;
  }

  // Launches particles from (originX, originY) in a cone centred on `angle` degrees
  // (canvas y points down, so -90 is straight up). Returns the number added.
  fireBurst(originX, originY, options = {}) {
    if (!Number.isFinite(originX) || !Number.isFinite(originY)) {
      throw new TypeError('fireBurst needs a numeric originX and originY.');
    }
    const count = Math.round(clamp(numberOr(options.count, 100), 1, MAX_BURST));
    const shape = SHAPES.includes(options.shape) ? options.shape : 'mixed';
    const angle = numberOr(options.angle, -90);
    const spread = clamp(numberOr(options.spread, 60), 0, 360);
    const power = Math.max(0, numberOr(options.power, 900));
    const colors = Array.isArray(options.colors) && options.colors.length ? options.colors : PALETTE;

    for (let i = 0; i < count; i += 1) {
      // In a mixed burst the shapes take turns, so even a tiny burst shows all three.
      const kind = shape === 'mixed' ? SHAPES[i % SHAPES.length] : shape;
      const heading = ((angle + (this.random() - 0.5) * spread) * Math.PI) / 180;
      const speed = power * (0.5 + this.random() * 0.5);
      const life = 2.8 + this.random() * 1.6;
      this.particles.push({
        x: originX,
        y: originY,
        vx: Math.cos(heading) * speed,
        vy: Math.sin(heading) * speed,
        shape: kind,
        drag: DRAG[kind],
        color: colors[Math.floor(this.random() * colors.length) % colors.length],
        size: 7 + this.random() * 6,
        angle: this.random() * Math.PI * 2,
        spin: (this.random() - 0.5) * 10,
        flip: this.random() * Math.PI * 2,
        life,
        ttl: life
      });
    }

    // Over the cap the oldest pieces go first; they are closest to fading anyway.
    const extra = this.particles.length - this.maxParticles;
    if (extra > 0) this.particles.splice(0, extra);
    return count;
  }

  // Advances every particle by `delta` seconds and drops finished ones. Returns how many are left.
  updatePhysics(delta) {
    const dt = Math.min(LONGEST_STEP, Number(delta));
    if (!(dt > 0)) return this.particles.length;
    const survivors = [];
    for (const p of this.particles) {
      // Exact solution of dv/dt = g - k v over the step, so big steps stay stable.
      const decay = Math.exp(-p.drag * dt);
      const terminal = this.gravity / p.drag;
      p.vx *= decay;
      p.vy = terminal + (p.vy - terminal) * decay;
      // Paper strips flutter side to side as they tumble.
      if (p.shape === 'rectangle') p.vx += Math.cos(p.flip) * 30 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.angle += p.spin * dt;
      p.flip += 7 * dt;
      p.life -= dt;
      const gone = p.y - p.size > this.height || p.x < -50 || p.x > this.width + 50;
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
        // Squashing the strip with the flip angle makes it look like it turns over.
        const h = p.size * 0.5 * Math.cos(p.flip);
        ctx.rect(-p.size / 2, -h / 2, p.size, h);
      } else if (p.shape === 'circle') {
        ctx.arc(0, 0, p.size / 2.5, 0, Math.PI * 2);
      } else {
        starPath(p.size / 1.7, p.size / 4).forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
        ctx.closePath();
      }
      ctx.fill();
      ctx.restore();
    }
  }

  // Keeps requesting frames until the last particle is gone, then stops by itself.
  play() {
    if (this.running || typeof this.requestFrame !== 'function') return false;
    this.previous = null;
    const tick = (time) => {
      const delta = this.previous === null ? 0 : (time - this.previous) / 1000;
      this.previous = time;
      this.updatePhysics(delta);
      this.draw();
      this.frame = this.particles.length ? this.requestFrame(tick) : null;
    };
    this.frame = this.requestFrame(tick);
    return true;
  }

  // Drops every particle, stops the loop and wipes the canvas.
  clearCanvas() {
    if (this.frame !== null && typeof this.cancelFrame === 'function') this.cancelFrame(this.frame);
    this.frame = null;
    this.particles = [];
    this.context?.clearRect(0, 0, this.width, this.height);
  }
}

// Tracks the trip prep checklist and says when a tick should be celebrated.
export class TravelOdysseyTripMilestones {
  constructor(tasks) {
    this.tasks = tasks.map((task) => task.id);
    this.done = new Set();
  }

  get total() {
    return this.tasks.length;
  }

  // Returns what changed: `ticked` for a newly done task, `complete` when this tick finished the list.
  toggle(id, checked) {
    if (!this.tasks.includes(id)) throw new RangeError(`Unknown task "${id}".`);
    const before = this.done.size;
    if (checked) this.done.add(id);
    else this.done.delete(id);
    const count = this.done.size;
    return {
      count,
      total: this.total,
      ticked: count > before,
      complete: count === this.total && before < this.total
    };
  }

  reset() {
    this.done.clear();
  }
}

const TASKS = [
  { id: 'passport', label: 'Passport valid for six months past the return date' },
  { id: 'flights', label: 'Flights to the meeting point booked' },
  { id: 'insurance', label: 'Travel insurance that covers remote areas' },
  { id: 'entry', label: 'Visa or entry permit sorted' },
  { id: 'packing', label: 'Bags packed from the expedition checklist' }
];

if (typeof document !== 'undefined') {
  const $ = (id) => document.getElementById(id);
  const canvas = $('confettiCanvas');
  const motion = globalThis.matchMedia('(prefers-reduced-motion: reduce)');
  const cannon = new TravelOdysseyConfettiCannon({ context: canvas.getContext('2d') });
  const milestones = new TravelOdysseyTripMilestones(TASKS);
  const say = (text) => { $('confettiStatus').textContent = text; };

  const fitCanvas = () => {
    const ratio = globalThis.devicePixelRatio || 1;
    const { innerWidth: w, innerHeight: h } = globalThis;
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
    cannon.context.setTransform(ratio, 0, 0, ratio, 0, 0);
    cannon.resize(w, h);
  };

  const syncMotion = () => {
    $('motionNote').hidden = !motion.matches;
    if (motion.matches) cannon.clearCanvas();
  };

  // Single gate for every burst, so reduced motion is honoured everywhere.
  const launch = (bursts) => {
    if (motion.matches) return false;
    const base = { count: Number($('particleCount').value), shape: $('shapeSelect').value };
    for (const [x, y, extra] of bursts) cannon.fireBurst(x, y, { ...base, ...extra });
    cannon.play();
    return true;
  };

  const topCentre = (el) => {
    const box = el.getBoundingClientRect();
    return [box.left + box.width / 2, box.top];
  };

  const list = $('prepList');
  list.replaceChildren(...TASKS.map((task) => {
    const li = document.createElement('li');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.id = `task-${task.id}`;
    input.dataset.task = task.id;
    const label = document.createElement('label');
    label.htmlFor = input.id;
    label.textContent = task.label;
    li.append(input, label);
    return li;
  }));

  const renderProgress = (count) => {
    $('prepProgress').value = count;
    $('prepCount').textContent = `${count} of ${milestones.total} done`;
  };

  list.addEventListener('change', (event) => {
    const input = event.target;
    if (!input.dataset.task) return;
    const result = milestones.toggle(input.dataset.task, input.checked);
    renderProgress(result.count);
    input.closest('li').classList.toggle('is-done', input.checked);
    if (result.complete) {
      const { innerWidth: w, innerHeight: h } = globalThis;
      launch([[0, h, { angle: -62, spread: 50, power: 1250 }], [w, h, { angle: -118, spread: 50, power: 1250 }]]);
      $('departureCard').hidden = false;
      $('departureTitle').focus();
      say('Every prep task is done. Ready for departure.');
    } else if (result.ticked) {
      const [x, y] = topCentre(input.closest('li'));
      launch([[x, y, { count: Math.max(10, Math.round(Number($('particleCount').value) / 4)), spread: 80, power: 600 }]]);
      say(`Ticked off. ${result.count} of ${result.total} prep tasks done.`);
    } else {
      $('departureCard').hidden = true;
      say(`${result.count} of ${result.total} prep tasks done.`);
    }
  });

  $('particleCount').addEventListener('input', () => {
    $('particleValue').textContent = $('particleCount').value;
  });

  $('fireButton').addEventListener('click', () => {
    const [x, y] = topCentre($('fireButton'));
    say(launch([[x, y, {}]]) ? 'Confetti away.' : 'Reduced motion is on, so the confetti stays off.');
  });

  $('clearButton').addEventListener('click', () => {
    cannon.clearCanvas();
    say('Confetti cleared.');
  });

  $('startOver').addEventListener('click', () => {
    milestones.reset();
    list.querySelectorAll('input').forEach((input) => {
      input.checked = false;
      input.closest('li').classList.remove('is-done');
    });
    renderProgress(0);
    $('departureCard').hidden = true;
    cannon.clearCanvas();
    say('Checklist cleared.');
    list.querySelector('input').focus();
  });

  $('closeCard').addEventListener('click', () => {
    $('departureCard').hidden = true;
    $('fireButton').focus();
  });

  globalThis.addEventListener('resize', fitCanvas);
  motion.addEventListener('change', syncMotion);
  fitCanvas();
  syncMotion();
  renderProgress(0);
}

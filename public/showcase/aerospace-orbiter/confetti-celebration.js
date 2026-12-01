// ORBITER-X launch celebrations. The cannon owns a plain particle list and only draws through the
// 2D context it is handed, so the physics and the ascent timeline can be tested in Node.

export const SHAPES = ['rectangle', 'circle', 'star'];
export const PALETTE = ['#38bdf8', '#7dd3fc', '#f8fafc', '#fb923c', '#facc15', '#a78bfa', '#f472b6'];
export const MAX_BURST = 400;

// Quadratic drag coefficients per shape (1/px). A flat strip catches the most air, a ball the least.
// In still air the terminal speed is sqrt(gravity / drag), so about 330 px/s for a strip at 900 px/s².
export const DRAG = { rectangle: 0.008, circle: 0.0042, star: 0.006 };

const MAX_DELTA = 1 / 20;
const FADE_SECONDS = 0.7;

const finite = (value, fallback) => {
  if (value === null || value === '' || value === undefined) return fallback;
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
};

// Corners of a star with `tips` points, starting at the top and alternating outer and inner radius.
export function starVertices(cx, cy, outer, inner, tips = 5) {
  const corners = [];
  for (let i = 0; i < tips * 2; i += 1) {
    const radius = i % 2 === 0 ? outer : inner;
    const angle = (i * Math.PI) / tips - Math.PI / 2;
    corners.push([cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)]);
  }
  return corners;
}

export class AerospaceOrbiterConfettiCannon {
  constructor({
    context = null,
    width = 800,
    height = 600,
    gravity = 900,
    wind = 0,
    maxParticles = 900,
    random = Math.random,
    requestFrame = globalThis.requestAnimationFrame?.bind(globalThis),
    cancelFrame = globalThis.cancelAnimationFrame?.bind(globalThis),
  } = {}) {
    this.context = context;
    this.width = width;
    this.height = height;
    this.gravity = gravity;
    this.wind = finite(wind, 0);
    this.maxParticles = maxParticles;
    this.random = random;
    this.requestFrame = requestFrame;
    this.cancelFrame = cancelFrame;
    this.particles = [];
    this.frameId = null;
    this.previous = null;
  }

  get running() {
    return this.frameId !== null;
  }

  resize(width, height) {
    this.width = width;
    this.height = height;
  }

  // Horizontal air speed in px/s. Positive blows to the right. Drag pulls every piece towards it.
  setWind(speed) {
    this.wind = finite(speed, this.wind);
    return this.wind;
  }

  // Launches `count` pieces from (originX, originY) inside a cone of `spread` degrees around `angle`.
  // Canvas y points down, so -90 is straight up. Returns the number of pieces added.
  fireBurst(originX, originY, options = {}) {
    if (!Number.isFinite(originX) || !Number.isFinite(originY)) {
      throw new TypeError('fireBurst needs a numeric origin.');
    }
    const count = Math.round(Math.min(MAX_BURST, Math.max(1, finite(options.count, 120))));
    const shape = SHAPES.includes(options.shape) ? options.shape : 'mixed';
    const angle = finite(options.angle, -90);
    const spread = Math.min(360, Math.max(0, finite(options.spread, 70)));
    const speed = Math.max(0, finite(options.speed, 1050));
    const colors = Array.isArray(options.colors) && options.colors.length ? options.colors : PALETTE;

    for (let i = 0; i < count; i += 1) {
      // A mixed burst cycles through the shapes so even a tiny burst shows all three.
      const kind = shape === 'mixed' ? SHAPES[i % SHAPES.length] : shape;
      const heading = ((angle + (this.random() - 0.5) * spread) * Math.PI) / 180;
      const launch = speed * (0.4 + this.random() * 0.6);
      const life = 3.2 + this.random() * 1.6;
      this.particles.push({
        x: originX,
        y: originY,
        vx: Math.cos(heading) * launch,
        vy: Math.sin(heading) * launch,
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

    // Over the cap, drop the oldest pieces first. They are closest to fading out anyway.
    const extra = this.particles.length - this.maxParticles;
    if (extra > 0) this.particles.splice(0, extra);
    return count;
  }

  // Advances every piece by `delta` seconds and removes the finished ones. Returns how many are left.
  updatePhysics(delta) {
    const dt = Math.min(MAX_DELTA, Number(delta));
    if (!(dt > 0)) return this.particles.length;

    const survivors = [];
    for (const p of this.particles) {
      p.vy += this.gravity * dt;
      // Drag acts on the speed relative to the moving air, so pieces end up drifting with the wind.
      const relX = p.vx - this.wind;
      const damping = 1 / (1 + p.drag * Math.hypot(relX, p.vy) * dt);
      p.vx = this.wind + relX * damping;
      p.vy *= damping;
      // Strips flutter sideways as they flip over.
      if (p.shape === 'rectangle') p.vx += Math.sin(p.flip) * 35 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.angle += p.spin * dt;
      p.flip += p.flipRate * dt;
      p.life -= dt;

      const margin = p.size * 4;
      const gone = p.y - p.size > this.height || p.x < -margin || p.x > this.width + margin;
      if (p.life > 0 && !gone) survivors.push(p);
    }
    this.particles = survivors;
    return survivors.length;
  }

  draw() {
    const ctx = this.context;
    if (!ctx) return 0;
    ctx.clearRect(0, 0, this.width, this.height);
    for (const p of this.particles) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, p.life / FADE_SECONDS);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      if (p.shape === 'rectangle') {
        // Scaling the height by cos(flip) makes the strip look like it turns over in the air.
        const h = p.size * 0.55 * Math.cos(p.flip);
        ctx.rect(-p.size / 2, -h / 2, p.size, h);
      } else if (p.shape === 'circle') {
        ctx.arc(0, 0, p.size / 2.5, 0, Math.PI * 2);
      } else {
        starVertices(0, 0, p.size / 1.7, p.size / 4, 5).forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
        ctx.closePath();
      }
      ctx.fill();
      ctx.restore();
    }
    return this.particles.length;
  }

  // Runs the frame loop until the last piece is gone, then stops by itself.
  start() {
    if (this.running || typeof this.requestFrame !== 'function') return false;
    this.previous = null;
    const tick = (now) => {
      const delta = this.previous === null ? 0 : (now - this.previous) / 1000;
      this.previous = now;
      this.updatePhysics(delta);
      this.draw();
      this.frameId = this.particles.length ? this.requestFrame(tick) : null;
    };
    this.frameId = this.requestFrame(tick);
    return true;
  }

  // Drops every piece, cancels the pending frame and wipes the canvas.
  clearCanvas() {
    if (this.frameId !== null && typeof this.cancelFrame === 'function') this.cancelFrame(this.frameId);
    this.frameId = null;
    this.previous = null;
    this.particles = [];
    this.context?.clearRect(0, 0, this.width, this.height);
  }
}

// Walks through a list of flight events one at a time. Events with a `burst` are worth celebrating.
export class AerospaceOrbiterAscentTimeline {
  constructor(events) {
    if (!Array.isArray(events) || events.length === 0) throw new TypeError('The timeline needs at least one event.');
    this.events = events;
    this.index = -1;
  }

  get current() {
    return this.events[this.index] ?? null;
  }

  get done() {
    return this.index === this.events.length - 1;
  }

  // Share of the events reached so far, from 0 to 1.
  get progress() {
    return (this.index + 1) / this.events.length;
  }

  // Moves to the next event and returns it, or null when the last one was already reached.
  advance() {
    if (this.done) return null;
    this.index += 1;
    return this.current;
  }

  isReached(position) {
    return position <= this.index;
  }

  reset() {
    this.index = -1;
  }
}

// Rounded example timings for a two stage launch to a low parking orbit. Not a real mission log.
export const ASCENT_EVENTS = [
  { id: 'liftoff', label: 'Liftoff', time: 'T+0:00', altitudeKm: 0, burst: { count: 70, spread: 55 } },
  { id: 'maxq', label: 'Max Q', time: 'T+1:10', altitudeKm: 12 },
  { id: 'meco', label: 'Main engine cutoff', time: 'T+2:35', altitudeKm: 68 },
  { id: 'staging', label: 'Stage separation', time: 'T+2:38', altitudeKm: 71, burst: { count: 110, spread: 75 } },
  { id: 'fairing', label: 'Fairing separation', time: 'T+3:15', altitudeKm: 115 },
  { id: 'orbit', label: 'Orbit insertion', time: 'T+8:45', altitudeKm: 210, burst: { count: 170, spread: 85 }, final: true },
];

if (typeof document !== 'undefined') {
  const $ = (id) => document.getElementById(id);
  const canvas = $('confetti-canvas');
  const motion = globalThis.matchMedia('(prefers-reduced-motion: reduce)');
  const cannon = new AerospaceOrbiterConfettiCannon({ context: canvas.getContext('2d') });
  const timeline = new AerospaceOrbiterAscentTimeline(ASCENT_EVENTS);
  const dialog = $('celebration');
  const eventItems = [...document.querySelectorAll('#ascent-events li')];

  const fitCanvas = () => {
    const ratio = globalThis.devicePixelRatio || 1;
    const { innerWidth: width, innerHeight: height } = globalThis;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    cannon.context.setTransform(ratio, 0, 0, ratio, 0, 0);
    cannon.resize(width, height);
  };

  const announce = (text) => {
    $('status').textContent = text;
  };

  const syncMotion = () => {
    $('motion-note').hidden = !motion.matches;
    if (motion.matches) cannon.clearCanvas();
  };

  // Every burst goes through here, so reduced motion is handled in one place.
  const launch = (bursts) => {
    if (motion.matches) return false;
    const base = { count: Number($('count').value), shape: $('shape').value };
    for (const [x, y, extra] of bursts) cannon.fireBurst(x, y, { ...base, ...extra });
    cannon.start();
    return true;
  };

  const topCentre = (element) => {
    const box = element.getBoundingClientRect();
    return [box.left + box.width / 2, box.top];
  };

  const renderTimeline = () => {
    eventItems.forEach((item, i) => {
      const reached = timeline.isReached(i);
      item.classList.toggle('reached', reached);
      item.querySelector('.state').textContent = reached ? ', done' : '';
      if (i === timeline.index) item.setAttribute('aria-current', 'step');
      else item.removeAttribute('aria-current');
    });
    const current = timeline.current;
    $('ascent').value = timeline.index + 1;
    $('ascent-text').textContent = current ? `${current.time}, ${current.altitudeKm} km` : 'On the pad';
    $('advance').disabled = timeline.done;
  };

  const windText = () => {
    const value = Number($('wind').value);
    if (value === 0) return 'Calm';
    return `${Math.abs(value)} px/s ${value > 0 ? 'to the right' : 'to the left'}`;
  };

  $('count').addEventListener('input', () => {
    $('count-value').textContent = $('count').value;
  });

  $('wind').addEventListener('input', () => {
    cannon.setWind(Number($('wind').value));
    $('wind-value').textContent = windText();
  });

  $('fire').addEventListener('click', () => {
    const [x, y] = topCentre($('fire'));
    announce(launch([[x, y, {}]]) ? 'Confetti fired.' : 'Reduced motion is on, so no confetti was fired.');
  });

  $('clear').addEventListener('click', () => {
    cannon.clearCanvas();
    announce('Confetti cleared.');
  });

  $('advance').addEventListener('click', () => {
    const event = timeline.advance();
    renderTimeline();
    if (!event) return;
    if (event.final) {
      // The last event fires from both bottom corners towards the middle of the screen.
      const { innerWidth: width, innerHeight: height } = globalThis;
      launch([[0, height, { ...event.burst, angle: -62 }], [width, height, { ...event.burst, angle: -118 }]]);
      dialog.showModal();
    } else if (event.burst) {
      launch([[...topCentre($('ascent')), event.burst]]);
    }
    announce(`${event.time}: ${event.label}, ${event.altitudeKm} km.${event.final ? ' Orbit reached.' : ''}`);
  });

  const resetAscent = () => {
    timeline.reset();
    renderTimeline();
    announce('Ascent reset. Vehicle back on the pad.');
  };

  $('reset').addEventListener('click', resetAscent);
  // The advance button is disabled once orbit is reached, so focus goes somewhere useful on close.
  dialog.addEventListener('close', () => {
    if (dialog.returnValue === 'again') {
      resetAscent();
      $('advance').focus();
    } else {
      $('reset').focus();
    }
    dialog.returnValue = '';
  });

  globalThis.addEventListener('resize', fitCanvas);
  motion.addEventListener('change', syncMotion);
  fitCanvas();
  syncMotion();
  renderTimeline();
  $('wind-value').textContent = windText();
}

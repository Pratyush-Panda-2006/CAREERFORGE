// Confetti celebrations for Sentinel. The cannon owns a plain particle list and only draws through
// the 2D context it is handed, so all of the physics runs (and is tested) without a browser.

export const SHAPES = ['rectangle', 'circle', 'star'];
export const PALETTE = ['#10b981', '#34d399', '#38bdf8', '#fbbf24', '#e5e7eb', '#a78bfa'];
export const BURST_LIMIT = 350;

// Fixed physics step. Big frame gaps are split into these, and anything past MAX_FRAME is dropped
// so a tab that was hidden for a minute does not fling every piece off the screen at once.
export const SUBSTEP = 1 / 120;
export const MAX_FRAME = 0.1;

// Air resistance per shape (quadratic, so terminal speed = sqrt(gravity / k)).
// Flat paper strips catch the most air and drift down slowest, round pieces fall fastest.
export const AIR_RESISTANCE = { rectangle: 0.009, circle: 0.0035, star: 0.006 };

const FADE_OUT = 0.5;

const finiteOr = (value, fallback) => {
  if (value === null || value === '' || typeof value === 'boolean') return fallback;
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
};

// Outline of a star: tips on the outer radius, notches on the inner one, first tip straight up.
export function starOutline(outer, inner, tips = 5) {
  const points = [];
  for (let i = 0; i < tips * 2; i += 1) {
    const radius = i % 2 ? inner : outer;
    const angle = (i * Math.PI) / tips - Math.PI / 2;
    points.push({ x: Math.cos(angle) * radius, y: Math.sin(angle) * radius });
  }
  return points;
}

export class CybersecuritySentinelConfettiCannon {
  constructor({
    context = null,
    width = 800,
    height = 600,
    gravity = 950,
    maxParticles = 900,
    random = Math.random,
    requestFrame = globalThis.requestAnimationFrame?.bind(globalThis),
    cancelFrame = globalThis.cancelAnimationFrame?.bind(globalThis),
  } = {}) {
    Object.assign(this, { context, width, height, gravity, maxParticles, random, requestFrame, cancelFrame });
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

  // Launches `options.count` pieces from (originX, originY) inside a cone of `spread` degrees
  // around `direction` (canvas y points down, so -90 is straight up). Returns how many were added.
  fireBurst(originX, originY, options = {}) {
    if (!Number.isFinite(originX) || !Number.isFinite(originY)) {
      throw new TypeError('fireBurst(originX, originY) needs two finite numbers.');
    }
    const count = Math.round(Math.min(BURST_LIMIT, Math.max(1, finiteOr(options.count, 100))));
    const shape = SHAPES.includes(options.shape) ? options.shape : 'mixed';
    const direction = finiteOr(options.direction, -90);
    const spread = Math.min(360, Math.max(0, finiteOr(options.spread, 60)));
    const power = Math.max(0, finiteOr(options.power, 950));
    const colors = Array.isArray(options.colors) && options.colors.length ? options.colors : PALETTE;

    for (let i = 0; i < count; i += 1) {
      // A mixed burst cycles through the shapes so even a tiny burst shows all three.
      const kind = shape === 'mixed' ? SHAPES[i % SHAPES.length] : shape;
      const heading = ((direction + (this.random() - 0.5) * spread) * Math.PI) / 180;
      const launchSpeed = power * (0.5 + this.random() * 0.5);
      const lifetime = 2.8 + this.random() * 1.6;
      this.particles.push({
        shape: kind,
        x: originX,
        y: originY,
        vx: Math.cos(heading) * launchSpeed,
        vy: Math.sin(heading) * launchSpeed,
        k: AIR_RESISTANCE[kind],
        size: 7 + this.random() * 5,
        color: colors[Math.floor(this.random() * colors.length) % colors.length],
        angle: this.random() * Math.PI * 2,
        turn: (this.random() * 2 - 1) * 10,
        flip: this.random() * Math.PI * 2,
        flipRate: 5 + this.random() * 5,
        age: 0,
        lifetime,
      });
    }

    // Over the cap the oldest pieces leave first; they are the ones closest to fading out anyway.
    if (this.particles.length > this.maxParticles) {
      this.particles.splice(0, this.particles.length - this.maxParticles);
    }
    return count;
  }

  // One fixed-size integration step for a single particle.
  step(p, dt) {
    p.vy += this.gravity * dt;
    // Paper strips sway sideways as they flip over.
    if (p.shape === 'rectangle') p.vx += Math.cos(p.flip) * 55 * dt;
    // Quadratic drag applied as an exponential decay of the speed, which stays stable for any step.
    const decay = Math.exp(-p.k * Math.hypot(p.vx, p.vy) * dt);
    p.vx *= decay;
    p.vy *= decay;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.angle += p.turn * dt;
    p.flip += p.flipRate * dt;
    p.age += dt;
  }

  // Advances the simulation by `delta` seconds and removes finished or off-screen pieces.
  // Returns how many particles are still alive.
  updatePhysics(delta) {
    const elapsed = Math.min(MAX_FRAME, Number(delta));
    if (!(elapsed > 0)) return this.particles.length;
    const steps = Math.ceil(elapsed / SUBSTEP - 1e-9);
    const dt = elapsed / steps;
    const margin = 40;
    this.particles = this.particles.filter((p) => {
      for (let i = 0; i < steps; i += 1) this.step(p, dt);
      const gone = p.y > this.height + margin || p.x < -margin || p.x > this.width + margin;
      return p.age < p.lifetime && !gone;
    });
    return this.particles.length;
  }

  draw() {
    const ctx = this.context;
    if (!ctx) return;
    ctx.clearRect(0, 0, this.width, this.height);
    for (const p of this.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, (p.lifetime - p.age) / FADE_OUT));
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      if (p.shape === 'rectangle') {
        // Shrinking the strip with cos(flip) makes it look like it is turning over in the air.
        const tall = p.size * 0.55 * Math.cos(p.flip);
        ctx.rect(-p.size / 2, -tall / 2, p.size, tall);
      } else if (p.shape === 'circle') {
        ctx.arc(0, 0, p.size * 0.4, 0, Math.PI * 2);
      } else {
        const [first, ...rest] = starOutline(p.size * 0.6, p.size * 0.26);
        ctx.moveTo(first.x, first.y);
        rest.forEach((point) => ctx.lineTo(point.x, point.y));
        ctx.closePath();
      }
      ctx.fill();
      ctx.restore();
    }
  }

  // Starts the animation loop if it is not already running. The loop ends on its own
  // after the last particle is gone, so an idle page does not keep burning frames.
  start() {
    if (this.isRunning || typeof this.requestFrame !== 'function') return false;
    this.previousTime = null;
    const tick = (time) => {
      const delta = this.previousTime === null ? 0 : (time - this.previousTime) / 1000;
      this.previousTime = time;
      this.updatePhysics(delta);
      this.draw();
      this.frameHandle = this.particles.length ? this.requestFrame(tick) : null;
    };
    this.frameHandle = this.requestFrame(tick);
    return true;
  }

  // Drops every particle, cancels the pending frame and wipes the canvas.
  clearCanvas() {
    if (this.frameHandle !== null) this.cancelFrame?.(this.frameHandle);
    this.frameHandle = null;
    this.previousTime = null;
    this.particles = [];
    this.context?.clearRect(0, 0, this.width, this.height);
  }
}

// Milestone triggers: each one fires once, the first time the tracked count reaches it.
export class CybersecuritySentinelMilestoneTriggers {
  constructor(milestones = []) {
    this.milestones = [...milestones].sort((a, b) => a.at - b.at);
    this.fired = new Set();
  }

  // Returns the milestones this value crossed, lowest first (several if it jumped past them).
  check(value) {
    const crossed = this.milestones.filter((m) => value >= m.at && !this.fired.has(m.id));
    crossed.forEach((m) => this.fired.add(m.id));
    return crossed;
  }

  hasFired(id) {
    return this.fired.has(id);
  }

  rearm() {
    this.fired.clear();
  }
}

// Sample queue for the demo. These are made up alerts, not data from a real environment.
const ALERTS = [
  { host: 'FS-02', text: 'Ransom note written to the finance file share' },
  { host: 'WS-114', text: 'Beacon every 60 s to a domain on the C2 blocklist' },
  { host: 'DC-01', text: 'LSASS memory read by an unsigned binary' },
  { host: 'VPN-GW', text: 'Admin login from a country never seen before' },
  { host: 'LAPTOP-37', text: 'EDR agent stopped by a local user' },
  { host: 'SQL-03', text: 'Bulk export of the customers table at 03:12' },
];

const MILESTONES = [
  { id: 'first', at: 1, title: 'First critical closed', note: 'The queue is moving.', burst: { count: 50, spread: 45 } },
  { id: 'half', at: 3, title: 'Half the queue cleared', note: 'Three of six critical alerts are closed.', burst: { count: 100, spread: 70 } },
  { id: 'zero', at: ALERTS.length, title: 'Zero open criticals', note: 'Every critical alert in the queue is closed.', burst: { count: 150, spread: 80 } },
];

function setUpPage() {
  const $ = (id) => document.getElementById(id);
  const canvas = $('confetti-layer');
  const reducedMotion = globalThis.matchMedia('(prefers-reduced-motion: reduce)');
  const cannon = new CybersecuritySentinelConfettiCannon({ context: canvas.getContext('2d') });
  const triggers = new CybersecuritySentinelMilestoneTriggers(MILESTONES);
  const resolved = new Set();

  const say = (text) => {
    $('status').textContent = text;
  };

  const fitCanvas = () => {
    const scale = globalThis.devicePixelRatio || 1;
    const { innerWidth: width, innerHeight: height } = globalThis;
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    cannon.context.setTransform(scale, 0, 0, scale, 0, 0);
    cannon.setSize(width, height);
  };

  const syncMotion = () => {
    $('motion-note').hidden = !reducedMotion.matches;
    if (reducedMotion.matches) cannon.clearCanvas();
  };

  // All bursts go through here, so reduced motion is handled in one place.
  const celebrate = (bursts) => {
    if (reducedMotion.matches) return false;
    const base = { count: Number($('burst-size').value), shape: $('burst-shape').value };
    // The milestone bursts scale with the slider: its default (120) gives the preset size.
    const scale = base.count / 120;
    bursts.forEach(({ x, y, preset = {}, direction }) => {
      const count = preset.count ? Math.round(preset.count * scale) : base.count;
      cannon.fireBurst(x, y, { ...preset, shape: base.shape, count, direction: direction ?? preset.direction });
    });
    cannon.start();
    return true;
  };

  const topCentre = (element) => {
    const box = element.getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top };
  };

  const renderQueue = () => {
    const open = ALERTS.length - resolved.size;
    $('open-count').textContent = String(open);
    $('open-badge').dataset.state = open ? 'open' : 'clear';
    $('queue-progress').value = resolved.size;
    $('queue-progress-text').textContent = `${resolved.size} of ${ALERTS.length} closed`;
    document.querySelectorAll('[data-milestone]').forEach((item) => {
      const reached = triggers.hasFired(item.dataset.milestone);
      item.classList.toggle('reached', reached);
      item.querySelector('.milestone-state').textContent = reached ? 'reached' : 'not reached yet';
    });
  };

  const buildQueue = () => {
    $('alert-list').replaceChildren(...ALERTS.map((alert, index) => {
      const item = document.createElement('li');
      item.className = 'alert';
      const text = document.createElement('div');
      const host = document.createElement('span');
      host.className = 'host';
      host.textContent = alert.host;
      const detail = document.createElement('span');
      detail.id = `alert-${index}-text`;
      detail.textContent = alert.text;
      text.append(host, detail);
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = 'Mark resolved';
      button.dataset.alert = String(index);
      button.setAttribute('aria-describedby', detail.id);
      item.append(text, button);
      return item;
    }));
  };

  const resolveAlert = (index, button) => {
    if (resolved.has(index)) return;
    resolved.add(index);
    const item = button.closest('li');
    item.classList.add('resolved');
    const tag = document.createElement('span');
    tag.className = 'resolved-tag';
    tag.textContent = 'Resolved';
    button.replaceWith(tag);

    const crossed = triggers.check(resolved.size);
    renderQueue();
    const nextButton = $('alert-list').querySelector('button[data-alert]');

    if (!crossed.length) {
      const open = ALERTS.length - resolved.size;
      say(`${ALERTS[index].host} resolved. ${open} critical ${open === 1 ? 'alert' : 'alerts'} still open.`);
      nextButton?.focus();
      return;
    }
    const top = crossed[crossed.length - 1];
    if (top.id === 'zero') {
      // Zero open criticals: two cannons from the bottom corners aimed in towards the middle.
      const { innerWidth: width, innerHeight: height } = globalThis;
      celebrate([
        { x: 0, y: height, preset: top.burst, direction: -65 },
        { x: width, y: height, preset: top.burst, direction: -115 },
      ]);
      $('celebration').showModal();
    } else {
      celebrate([{ ...topCentre(item), preset: top.burst }]);
      nextButton?.focus();
    }
    say(`Milestone: ${top.title}. ${top.note}`);
  };

  const resetQueue = () => {
    resolved.clear();
    triggers.rearm();
    buildQueue();
    renderQueue();
    say('Queue reset. 6 critical alerts open.');
  };

  $('burst-size').addEventListener('input', () => {
    $('burst-size-value').textContent = $('burst-size').value;
  });
  $('fire').addEventListener('click', () => {
    const { x, y } = topCentre($('fire'));
    const fired = celebrate([{ x, y }]);
    say(fired ? `Fired ${$('burst-size').value} pieces.` : 'Reduced motion is on, so no confetti was fired.');
  });
  $('clear').addEventListener('click', () => {
    cannon.clearCanvas();
    say('Confetti cleared.');
  });
  $('alert-list').addEventListener('click', (event) => {
    const button = event.target.closest('button[data-alert]');
    if (button) resolveAlert(Number(button.dataset.alert), button);
  });
  $('reset-queue').addEventListener('click', resetQueue);
  // The button that opened the dialog is gone by the time it closes (Close, Escape or a new shift),
  // so focus is placed by hand instead of falling back to the top of the page.
  let focusAfterClose = null;
  $('new-shift').addEventListener('click', () => {
    resetQueue();
    focusAfterClose = $('alert-list').querySelector('button');
    $('celebration').close();
  });
  $('close-celebration').addEventListener('click', () => $('celebration').close());
  $('celebration').addEventListener('close', () => {
    (focusAfterClose ?? $('reset-queue')).focus();
    focusAfterClose = null;
  });

  globalThis.addEventListener('resize', fitCanvas);
  reducedMotion.addEventListener('change', syncMotion);
  fitCanvas();
  syncMotion();
  buildQueue();
  renderQueue();
}

if (typeof document !== 'undefined') setUpPage();

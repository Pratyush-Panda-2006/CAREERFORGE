/**
 * VortexDEX - Confetti celebrations
 * A small canvas particle engine (gravity, air drag, wind, three shapes) plus a demo
 * that fires it when a simulated 30-day trading volume reaches the next fee tier from
 * vip-fees.js. The cannon only draws through the 2D context it is given, so the
 * physics runs in Node tests without a browser.
 */
import { VIP_TIERS } from './vip-fees.js';

export const CONFETTI_SHAPES = ['rectangle', 'circle', 'star'];
export const CONFETTI_COLORS = ['#22c55e', '#4ade80', '#38bdf8', '#fbbf24', '#a78bfa', '#f8fafc'];
export const BURST_LIMIT = 350;

// Quadratic drag coefficient per shape (1/px). A flat strip catches the most air;
// its drag also changes as it tumbles, see dragFor().
const DRAG = { rectangle: 0.011, circle: 0.0045, star: 0.007 };
const SUBSTEP = 1 / 120;
const MAX_DELTA = 0.1;
const FADE_SECONDS = 0.5;

const numberOr = (value, fallback) => {
  if (value === null || value === undefined || value === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

// Five-pointed star outline around (0, 0), first tip pointing up.
export function starPath(outer, inner, tips = 5) {
  return Array.from({ length: tips * 2 }, (_, i) => {
    const radius = i % 2 ? inner : outer;
    const angle = (i * Math.PI) / tips - Math.PI / 2;
    return [Math.cos(angle) * radius, Math.sin(angle) * radius];
  });
}

export class CryptoExchangeProConfettiCannon {
  constructor({
    context = null,
    width = 800,
    height = 600,
    gravity = 980,
    wind = 0,
    maxParticles = 900,
    random = Math.random,
    requestFrame = globalThis.requestAnimationFrame?.bind(globalThis),
    cancelFrame = globalThis.cancelAnimationFrame?.bind(globalThis)
  } = {}) {
    Object.assign(this, { context, width, height, gravity, wind, maxParticles, random, requestFrame, cancelFrame });
    this.particles = [];
    this.frame = null;
    this.previous = null;
  }

  get active() {
    return this.frame !== null;
  }

  resize(width, height) {
    this.width = width;
    this.height = height;
  }

  // Launches a burst from (originX, originY). Options: count, shape ('mixed' or one of
  // CONFETTI_SHAPES), angle in degrees (-90 is straight up, canvas y points down),
  // spread in degrees, power in px/s and colors. Returns the number of particles added.
  fireBurst(originX, originY, options = {}) {
    if (!Number.isFinite(originX) || !Number.isFinite(originY)) throw new TypeError('fireBurst needs a numeric origin.');
    const count = Math.round(clamp(numberOr(options.count, 100), 1, BURST_LIMIT));
    const shape = CONFETTI_SHAPES.includes(options.shape) ? options.shape : 'mixed';
    const angle = numberOr(options.angle, -90);
    const spread = clamp(numberOr(options.spread, 60), 0, 360);
    const power = Math.max(0, numberOr(options.power, 1100));
    const colors = Array.isArray(options.colors) && options.colors.length ? options.colors : CONFETTI_COLORS;

    for (let i = 0; i < count; i += 1) {
      // Mixed bursts rotate through the shapes so even a small burst shows all three.
      const kind = shape === 'mixed' ? CONFETTI_SHAPES[i % CONFETTI_SHAPES.length] : shape;
      const heading = ((angle + (this.random() - 0.5) * spread) * Math.PI) / 180;
      const speed = power * (0.5 + this.random() * 0.5);
      const life = 2.8 + this.random() * 1.6;
      this.particles.push({
        shape: kind,
        color: colors[Math.floor(this.random() * colors.length) % colors.length],
        x: originX,
        y: originY,
        vx: Math.cos(heading) * speed,
        vy: Math.sin(heading) * speed,
        size: 7 + this.random() * 5,
        angle: this.random() * Math.PI * 2,
        spin: (this.random() - 0.5) * 10,
        tumble: this.random() * Math.PI * 2,
        tumbleRate: 5 + this.random() * 5,
        life,
        lifespan: life
      });
    }
    // Over the cap the oldest pieces go first; they are closest to fading out anyway.
    if (this.particles.length > this.maxParticles) this.particles.splice(0, this.particles.length - this.maxParticles);
    return count;
  }

  // A tumbling strip shows its face, then its edge, so its drag swings between 0.4x and 1.4x.
  dragFor(p) {
    const base = DRAG[p.shape];
    return p.shape === 'rectangle' ? base * (0.4 + Math.abs(Math.sin(p.tumble))) : base;
  }

  // Advances the simulation by `delta` seconds in fixed substeps and drops finished
  // particles. A long gap (hidden tab) is capped at 0.1 s so nothing teleports.
  // Returns how many particles are still alive.
  updatePhysics(delta) {
    let remaining = Math.min(MAX_DELTA, Number(delta));
    if (!(remaining > 0)) return this.particles.length;
    while (remaining > 1e-9) {
      const h = Math.min(SUBSTEP, remaining);
      remaining -= h;
      for (const p of this.particles) {
        const k = this.dragFor(p);
        const speed = Math.hypot(p.vx, p.vy);
        p.vx += (this.wind - k * speed * p.vx) * h;
        p.vy += (this.gravity - k * speed * p.vy) * h;
        p.x += p.vx * h;
        p.y += p.vy * h;
        p.angle += p.spin * h;
        p.tumble += p.tumbleRate * h;
        p.life -= h;
      }
    }
    const margin = 40;
    this.particles = this.particles.filter((p) => p.life > 0 && p.y < this.height + margin && p.x > -margin && p.x < this.width + margin);
    return this.particles.length;
  }

  draw() {
    const ctx = this.context;
    if (!ctx) return;
    ctx.clearRect(0, 0, this.width, this.height);
    for (const p of this.particles) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, p.life / FADE_SECONDS);
      ctx.fillStyle = p.color;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);
      ctx.beginPath();
      if (p.shape === 'rectangle') {
        // Scaling the height by cos(tumble) makes the strip look like it flips over.
        const h = p.size * 0.55 * Math.cos(p.tumble);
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

  // Runs the animation until the last particle is gone. Safe to call while running.
  start() {
    if (this.frame !== null || typeof this.requestFrame !== 'function') return false;
    this.previous = null;
    const tick = (now) => {
      const delta = this.previous === null ? 0 : (now - this.previous) / 1000;
      this.previous = now;
      this.updatePhysics(delta);
      this.draw();
      this.frame = this.particles.length ? this.requestFrame(tick) : null;
    };
    this.frame = this.requestFrame(tick);
    return true;
  }

  // Drops every particle, stops the loop and wipes the canvas.
  clearCanvas() {
    if (this.frame !== null) this.cancelFrame?.(this.frame);
    this.frame = null;
    this.particles = [];
    this.context?.clearRect(0, 0, this.width, this.height);
  }
}

// Tracks simulated volume and reports the fee tiers it crosses.
export class CryptoExchangeProVolumeMilestones {
  constructor(tiers = VIP_TIERS) {
    this.tiers = [...tiers].filter((tier) => tier.minVolume > 0).sort((a, b) => a.minVolume - b.minVolume);
    this.volume = 0;
  }

  get reached() {
    return this.tiers.filter((tier) => this.volume >= tier.minVolume);
  }

  get next() {
    return this.tiers.find((tier) => this.volume < tier.minVolume) || null;
  }

  get target() {
    return this.tiers.at(-1)?.minVolume ?? 0;
  }

  // Adds a filled order's notional and returns the tiers it pushed us past, lowest first.
  addVolume(notional) {
    if (!Number.isFinite(notional) || notional <= 0) throw new RangeError('Order notional must be a positive number.');
    const before = this.volume;
    this.volume += notional;
    return this.tiers.filter((tier) => before < tier.minVolume && this.volume >= tier.minVolume);
  }

  reset() {
    this.volume = 0;
  }
}

const usd = (value) => `${Math.round(value).toLocaleString('en-US')} USDT`;

if (typeof document !== 'undefined') {
  const $ = (id) => document.getElementById(id);
  const canvas = $('confettiCanvas');
  const dialog = $('tierDialog');
  const motion = globalThis.matchMedia('(prefers-reduced-motion: reduce)');
  const cannon = new CryptoExchangeProConfettiCannon({ context: canvas.getContext('2d') });
  const milestones = new CryptoExchangeProVolumeMilestones();

  const fitCanvas = () => {
    const ratio = globalThis.devicePixelRatio || 1;
    const { innerWidth: w, innerHeight: h } = globalThis;
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
    cannon.context.setTransform(ratio, 0, 0, ratio, 0, 0);
    cannon.resize(w, h);
  };

  const announce = (text) => { $('status').textContent = text; };
  const topCenter = (el) => {
    const box = el.getBoundingClientRect();
    return [box.left + box.width / 2, box.top];
  };

  // Every burst goes through here so reduced motion is handled in one place.
  const celebrate = (bursts) => {
    if (motion.matches) return false;
    const base = { count: Number($('particleCount').value), shape: $('shapeSelect').value };
    bursts.forEach(([x, y, extra]) => cannon.fireBurst(x, y, { ...base, ...extra }));
    cannon.start();
    return true;
  };

  const renderVolume = () => {
    const { volume, target } = milestones;
    $('volumeBar').max = target;
    $('volumeBar').value = Math.min(volume, target);
    $('volumeText').textContent = `${usd(volume)} of ${usd(target)}`;
    const next = milestones.next;
    $('nextTier').textContent = next ? `Next: VIP ${next.level} at ${usd(next.minVolume)}` : 'Top tier reached.';
    document.querySelectorAll('[data-tier]').forEach((item) => {
      item.classList.toggle('reached', volume >= Number(item.dataset.tier));
    });
    $('fillBtn').disabled = !next;
  };

  // The tier list comes from the same table the fee page uses, so the numbers cannot drift.
  const renderTiers = () => {
    $('tierList').replaceChildren(...milestones.tiers.map((tier) => {
      const item = document.createElement('li');
      item.dataset.tier = String(tier.minVolume);
      const badge = document.createElement('span');
      badge.className = 'badge';
      badge.textContent = `VIP ${tier.level}`;
      const text = document.createElement('span');
      text.textContent = `${usd(tier.minVolume)}: maker ${tier.maker}%, taker ${tier.taker}%`;
      item.append(badge, text);
      return item;
    }));
  };

  const showMotionNote = () => {
    $('motionNote').hidden = !motion.matches;
    if (motion.matches) cannon.clearCanvas();
  };

  // While the dialog is open the canvas moves inside it, so the confetti renders above
  // the modal backdrop instead of behind it.
  const openDialog = (tier) => {
    $('dialogTier').textContent = `VIP ${tier.level}`;
    $('dialogFees').textContent = `Maker ${tier.maker}% and taker ${tier.taker}% from now on in this demo.`;
    dialog.prepend(canvas);
    dialog.showModal();
  };
  dialog.addEventListener('close', () => {
    document.body.prepend(canvas);
    $('resetBtn').focus();
  });

  $('particleCount').addEventListener('input', () => {
    $('countValue').textContent = $('particleCount').value;
  });

  $('fireBtn').addEventListener('click', () => {
    const [x, y] = topCenter($('fireBtn'));
    announce(celebrate([[x, y, {}]]) ? 'Confetti fired.' : 'Reduced motion is on, so no confetti was fired.');
  });

  $('clearBtn').addEventListener('click', () => {
    cannon.clearCanvas();
    announce('Confetti cleared.');
  });

  $('fillBtn').addEventListener('click', () => {
    const size = Number($('orderSize').value);
    const crossed = milestones.addVolume(size);
    renderVolume();
    if (!crossed.length) {
      announce(`Demo order for ${usd(size)} filled. Volume is ${usd(milestones.volume)}.`);
      return;
    }
    const top = crossed.at(-1);
    announce(`VIP ${top.level} reached at ${usd(milestones.volume)}: maker ${top.maker}%, taker ${top.taker}%.`);
    if (milestones.next) {
      const [x, y] = topCenter($('volumeBar'));
      celebrate([[x, y, { spread: 50 + crossed.length * 20 }]]);
      return;
    }
    // Top tier: open the card first so the canvas is inside it, then fire from both bottom corners.
    openDialog(top);
    const { innerWidth: w, innerHeight: h } = globalThis;
    celebrate([[0, h, { angle: -62, spread: 40, power: 1500 }], [w, h, { angle: -118, spread: 40, power: 1500 }]]);
  });

  $('resetBtn').addEventListener('click', () => {
    milestones.reset();
    cannon.clearCanvas();
    renderVolume();
    announce('Demo volume reset to 0.');
  });

  $('dialogClose').addEventListener('click', () => dialog.close());
  globalThis.addEventListener('resize', fitCanvas);
  motion.addEventListener('change', showMotionNote);
  fitCanvas();
  showMotionNote();
  renderTiers();
  renderVolume();
}

// Confetti celebrations for Waveform. The cannon owns its particle list and only draws through
// the 2D context it is handed, so all of the physics runs in Node tests without a browser.

export const SHAPES = ['rectangle', 'circle', 'star'];
export const PALETTE = ['#ec4899', '#f472b6', '#f9a8d4', '#a78bfa', '#38bdf8', '#facc15', '#f4f4f5'];
export const MAX_BURST = 400;

// Quadratic air drag per shape. Flat paper strips catch the most air, so they float down slowest.
// A falling piece settles at sqrt(gravity / drag), about 330 px/s for a strip at the default gravity.
export const DRAG = { rectangle: 0.008, circle: 0.0035, star: 0.0055 };
// Longest step one frame may take. Coming back to a hidden tab would otherwise fling pieces off screen.
export const MAX_STEP = 1 / 20;
const FADE_SECONDS = 0.7;

// Corners of a star with `tips` points, alternating between the outer and inner radius, first tip up.
export function starPoints(cx, cy, outer, inner, tips = 5) {
  const corners = [];
  for (let i = 0; i < tips * 2; i += 1) {
    const radius = i % 2 === 0 ? outer : inner;
    const angle = -Math.PI / 2 + (i * Math.PI) / tips;
    corners.push([cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius]);
  }
  return corners;
}

const numberOr = (value, fallback) => {
  if (value === null || value === '' || typeof value === 'boolean') return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

export class PodcastAudioStreamConfettiCannon {
  constructor({
    context = null,
    width = 800,
    height = 600,
    gravity = 880,
    maxParticles = 900,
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

  // Throws `count` pieces out of (originX, originY) in a cone of `spread` degrees around `angle`.
  // Canvas y grows downwards, so -90 is straight up. Returns how many pieces were added.
  fireBurst(originX, originY, options = {}) {
    if (!Number.isFinite(originX) || !Number.isFinite(originY)) {
      throw new TypeError('fireBurst needs a numeric originX and originY.');
    }
    const count = Math.round(Math.min(MAX_BURST, Math.max(1, numberOr(options.count, 120))));
    const shape = SHAPES.includes(options.shape) ? options.shape : 'mixed';
    const angle = numberOr(options.angle, -90);
    const spread = Math.min(360, Math.max(0, numberOr(options.spread, 70)));
    const speed = Math.max(0, numberOr(options.speed, 1000));
    const colors = Array.isArray(options.colors) && options.colors.length ? options.colors : PALETTE;

    for (let i = 0; i < count; i += 1) {
      // A mixed burst cycles through the shapes so even a tiny burst shows all three.
      const kind = shape === 'mixed' ? SHAPES[i % SHAPES.length] : shape;
      const heading = ((angle + (this.random() - 0.5) * spread) * Math.PI) / 180;
      const launch = speed * (0.4 + this.random() * 0.6);
      const life = 3.2 + this.random() * 1.4;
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
        tilt: this.random() * Math.PI * 2,
        tiltSpeed: 5 + this.random() * 5,
        drag: DRAG[kind],
        life,
      });
    }

    // Past the cap the oldest pieces go first, they are closest to fading out anyway.
    const extra = this.particles.length - this.maxParticles;
    if (extra > 0) this.particles.splice(0, extra);
    return count;
  }

  // Advances every piece by `delta` seconds and drops the finished ones. Returns how many are left.
  updatePhysics(delta) {
    const step = Math.min(MAX_STEP, Number(delta));
    if (!(step > 0)) return this.particles.length;

    const kept = [];
    for (const p of this.particles) {
      p.vy += this.gravity * step;
      // Strips flutter sideways as they flip over, the way paper confetti does.
      if (p.shape === 'rectangle') p.vx += Math.cos(p.tilt) * 45 * step;
      // Semi-implicit quadratic drag. It stays stable for big steps and gives a real terminal speed.
      const slow = 1 / (1 + p.drag * Math.hypot(p.vx, p.vy) * step);
      p.vx *= slow;
      p.vy *= slow;
      p.x += p.vx * step;
      p.y += p.vy * step;
      p.rotation += p.spin * step;
      p.tilt += p.tiltSpeed * step;
      p.life -= step;

      const gone = p.y - p.size > this.height || p.x < -p.size * 4 || p.x > this.width + p.size * 4;
      if (p.life > 0 && !gone) kept.push(p);
    }
    this.particles = kept;
    return kept.length;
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
        // Squashing the strip with the tilt makes it look like it is turning over.
        const h = p.size * 0.55 * Math.cos(p.tilt);
        ctx.rect(-p.size / 2, -h / 2, p.size, h);
      } else if (p.shape === 'circle') {
        ctx.arc(0, 0, p.size / 2.5, 0, Math.PI * 2);
      } else {
        starPoints(0, 0, p.size / 1.7, p.size / 4).forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
        ctx.closePath();
      }
      ctx.fill();
      ctx.restore();
    }
  }

  // Starts the animation loop. It ends by itself after the last piece is gone.
  play() {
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

  // Drops every piece, stops the loop and wipes the canvas.
  clearCanvas() {
    if (this.frameId !== null && typeof this.cancelFrame === 'function') this.cancelFrame(this.frameId);
    this.frameId = null;
    this.particles = [];
    this.context?.clearRect(0, 0, this.width, this.height);
  }
}

// Fires each milestone once, the first time the tracked count reaches it.
export class PodcastAudioStreamMilestones {
  constructor(milestones) {
    this.milestones = [...milestones].sort((a, b) => a.at - b.at);
    this.reached = new Set();
  }

  // Milestones crossed by this update, lowest first. Skipping past several returns all of them.
  update(value) {
    const crossed = this.milestones.filter((m) => value >= m.at && !this.reached.has(m.at));
    crossed.forEach((m) => this.reached.add(m.at));
    return crossed;
  }

  reset() {
    this.reached.clear();
  }
}

export const SEASON_LENGTH = 10;
export const LISTENING_MILESTONES = [
  { at: 1, title: 'First episode finished', note: 'Season 4 is underway.', burst: { count: 50, spread: 45 } },
  { at: 5, title: 'Halfway through the season', note: 'Five of ten episodes done.', burst: { count: 100, spread: 65 } },
  { at: SEASON_LENGTH, title: 'Season 4 complete', note: 'Every episode of the season is finished.', burst: { count: 150, spread: 85 } },
];

if (typeof document !== 'undefined') {
  const $ = (id) => document.getElementById(id);
  const canvas = $('confetti-canvas');
  const motion = globalThis.matchMedia('(prefers-reduced-motion: reduce)');
  const cannon = new PodcastAudioStreamConfettiCannon({ context: canvas.getContext('2d') });
  const milestones = new PodcastAudioStreamMilestones(LISTENING_MILESTONES);
  let finished = 0;

  const fitCanvas = () => {
    const ratio = globalThis.devicePixelRatio || 1;
    const { innerWidth: width, innerHeight: height } = globalThis;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    cannon.context.setTransform(ratio, 0, 0, ratio, 0, 0);
    cannon.resize(width, height);
  };

  const syncMotion = () => {
    $('motion-note').hidden = !motion.matches;
    if (motion.matches) cannon.clearCanvas();
  };

  const say = (text) => {
    $('status').textContent = text;
  };

  // Every burst goes through here, so reduced motion is handled in one place.
  const celebrate = (bursts) => {
    if (motion.matches) return false;
    const base = { count: Number($('count').value), shape: $('shape').value };
    bursts.forEach(([x, y, extra]) => cannon.fireBurst(x, y, { ...base, ...extra }));
    cannon.play();
    return true;
  };

  const topCenter = (element) => {
    const box = element.getBoundingClientRect();
    return [box.left + box.width / 2, box.top];
  };

  const renderSeason = () => {
    $('season-progress').value = finished;
    $('season-text').textContent = `${finished} of ${SEASON_LENGTH} episodes`;
    document.querySelectorAll('[data-at]').forEach((item) => {
      const reached = milestones.reached.has(Number(item.dataset.at));
      item.classList.toggle('reached', reached);
      item.querySelector('.sr-only').textContent = reached ? ' (reached)' : '';
    });
    $('finish-episode').disabled = finished >= SEASON_LENGTH;
    $('next-episode').textContent = finished >= SEASON_LENGTH ? 'Season finished' : `Up next: episode ${finished + 1}`;
  };

  $('count').addEventListener('input', () => {
    $('count-value').textContent = $('count').value;
  });

  $('fire').addEventListener('click', () => {
    const [x, y] = topCenter($('fire'));
    say(celebrate([[x, y, {}]]) ? 'Confetti fired.' : 'Reduced motion is on, so no confetti was fired.');
  });

  $('clear').addEventListener('click', () => {
    cannon.clearCanvas();
    say('Confetti cleared.');
  });

  $('finish-episode').addEventListener('click', () => {
    finished = Math.min(SEASON_LENGTH, finished + 1);
    const crossed = milestones.update(finished);
    renderSeason();
    if (!crossed.length) {
      say(`Episode ${finished} marked as finished.`);
      return;
    }
    const last = crossed[crossed.length - 1];
    if (last.at === SEASON_LENGTH) {
      // The season finale fires from both bottom corners towards the middle.
      const { innerWidth: width, innerHeight: height } = globalThis;
      celebrate([[0, height, { ...last.burst, angle: -62 }], [width, height, { ...last.burst, angle: -118 }]]);
      $('celebration').hidden = false;
      // The finish button just got disabled, so hand focus to the card instead of losing it.
      $('new-season').focus();
    } else {
      const [x, y] = topCenter($('season-progress'));
      celebrate([[x, y, last.burst]]);
    }
    say(`Milestone: ${last.title}. ${last.note}`);
  });

  const resetSeason = () => {
    finished = 0;
    milestones.reset();
    $('celebration').hidden = true;
    renderSeason();
    say('Season progress reset to 0 episodes.');
  };
  $('reset-season').addEventListener('click', resetSeason);
  $('new-season').addEventListener('click', () => {
    resetSeason();
    $('finish-episode').focus();
  });
  $('dismiss').addEventListener('click', () => {
    $('celebration').hidden = true;
    // The finish button is disabled once the season is done, so focus moves to reset instead.
    $('reset-season').focus();
  });

  globalThis.addEventListener('resize', fitCanvas);
  motion.addEventListener('change', syncMotion);
  fitCanvas();
  syncMotion();
  renderSeason();
}

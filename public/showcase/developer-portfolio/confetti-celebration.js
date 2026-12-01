// DevCraft confetti engine. The cannon owns a plain particle list and only draws through the
// 2D context it is handed, so all of the physics runs (and is tested) without a browser.

export const SHAPES = ['rectangle', 'circle', 'star'];
// GitHub dark palette plus the portfolio's terminal green.
export const COLORS = ['#3fb950', '#7ee787', '#58a6ff', '#d2a8ff', '#ff7b72', '#f2cc60', '#f0f6fc'];
export const MAX_BURST = 400;

// Quadratic air drag per shape. Paper strips catch the most air, so they float down slowest.
// A falling piece settles at sqrt(gravity / drag): about 350 px/s for a strip at default gravity.
export const DRAG = { rectangle: 0.0075, circle: 0.004, star: 0.0055 };
const MAX_STEP = 0.05;
const FADE_SECONDS = 0.6;

// Corners of a star with `points` tips, alternating between the outer and inner radius.
export function starPoints(cx, cy, outer, inner, points = 5) {
  const corners = [];
  for (let i = 0; i < points * 2; i += 1) {
    const radius = i % 2 === 0 ? outer : inner;
    const angle = -Math.PI / 2 + (i * Math.PI) / points;
    corners.push([cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius]);
  }
  return corners;
}

const numberOr = (value, fallback) => {
  if (value === null || value === '' || typeof value === 'boolean') return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

export class DeveloperPortfolioConfettiCannon {
  constructor({
    context = null,
    width = 800,
    height = 600,
    gravity = 900,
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
    this.running = false;
    this.frameId = null;
    this.lastTime = null;
  }

  resize(width, height) {
    this.width = width;
    this.height = height;
  }

  // Shoots `count` pieces out of (originX, originY) in a cone of `spread` degrees around `angle`.
  // Canvas y grows downwards, so -90 is straight up. Returns the number of pieces added.
  fireBurst(originX, originY, options = {}) {
    if (!Number.isFinite(originX) || !Number.isFinite(originY)) {
      throw new TypeError('fireBurst needs a numeric origin');
    }
    const count = Math.round(Math.min(MAX_BURST, Math.max(1, numberOr(options.count, 120))));
    const shape = SHAPES.includes(options.shape) ? options.shape : 'mixed';
    const angle = numberOr(options.angle, -90);
    const spread = Math.min(360, Math.max(0, numberOr(options.spread, 70)));
    const speed = Math.max(0, numberOr(options.speed, 1000));
    const colors = Array.isArray(options.colors) && options.colors.length ? options.colors : COLORS;

    for (let i = 0; i < count; i += 1) {
      // A mixed burst takes turns, so even a small one shows every shape.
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
        color: colors[Math.floor(this.random() * colors.length) % colors.length],
        size: 6 + this.random() * 6,
        rotation: this.random() * Math.PI * 2,
        spin: (this.random() - 0.5) * 12,
        flutter: this.random() * Math.PI * 2,
        flutterRate: 4 + this.random() * 6,
        drag: DRAG[kind],
        life,
      });
    }

    // Over the cap the oldest pieces go first; they are the ones about to fade out anyway.
    const overflow = this.particles.length - this.maxParticles;
    if (overflow > 0) this.particles.splice(0, overflow);
    return count;
  }

  // Advances every particle by `delta` seconds and drops the finished ones.
  // The step is capped so the first frame after a hidden tab does not fling pieces off screen.
  updatePhysics(delta) {
    const step = Math.min(MAX_STEP, Number(delta));
    if (!(step > 0)) return this.particles.length;

    this.particles = this.particles.filter((p) => {
      p.vy += this.gravity * step;
      // Strips drift sideways as they flip over, like real paper.
      if (p.shape === 'rectangle') p.vx += Math.sin(p.flutter) * 40 * step;
      // Semi-implicit quadratic drag: stable at any step size and gives a real terminal speed.
      const slow = 1 / (1 + p.drag * Math.hypot(p.vx, p.vy) * step);
      p.vx *= slow;
      p.vy *= slow;
      p.x += p.vx * step;
      p.y += p.vy * step;
      p.rotation += p.spin * step;
      p.flutter += p.flutterRate * step;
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
      ctx.globalAlpha = Math.min(1, p.life / FADE_SECONDS);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      if (p.shape === 'rectangle') {
        // Squashing the strip with the flutter makes it look like it is turning over.
        const squash = Math.cos(p.flutter);
        ctx.rect(-p.size / 2, -p.size * 0.3 * squash, p.size, p.size * 0.6 * squash);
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

  // Runs the animation loop until the last particle is gone, then stops by itself.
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

  // Drops every particle, stops the loop and wipes the canvas.
  clearCanvas() {
    if (this.frameId !== null && typeof this.cancelFrame === 'function') this.cancelFrame(this.frameId);
    this.frameId = null;
    this.running = false;
    this.particles = [];
    this.context?.clearRect(0, 0, this.width, this.height);
  }
}

// Fires each milestone once, the first time the tracked count reaches it.
export class DeveloperPortfolioMilestones {
  constructor(milestones) {
    this.milestones = [...milestones].sort((a, b) => a.at - b.at);
    this.reached = new Set();
  }

  // Milestones crossed by this update, lowest first. Jumping past several returns all of them.
  update(value) {
    const crossed = this.milestones.filter((m) => value >= m.at && !this.reached.has(m.at));
    crossed.forEach((m) => this.reached.add(m.at));
    return crossed;
  }

  reset() {
    this.reached.clear();
  }
}

// Demo release train for the kernel-box project. Pull request titles are examples, nothing is merged for real.
export const DEMO_PULLS = [
  'eBPF: trace tcp_retransmit_skb per cgroup',
  'router: drop idle upstream connections after 90 s',
  'wasm: cache compiled modules on disk',
  'ci: run Miri on the unsafe allocator code',
  'mesh: retry budget per route instead of per host',
  'docs: write up the zero-copy receive path',
  'kernel: fix off-by-one in the ring buffer wrap',
  'bench: add p99 latency to the nightly report',
  'k8s: readiness probe waits for the BPF maps',
  'router: HTTP/3 behind a feature flag',
  'release: bump MSRV to 1.79',
  'changelog: notes for v1.0.0',
];

export const RELEASE_MILESTONES = [
  { at: 4, tag: 'v0.9.0-beta', note: 'Beta tag cut. Early users can start testing.', burst: { count: 70, spread: 50 } },
  { at: 8, tag: 'v1.0.0-rc.1', note: 'Release candidate is out. Only fixes from here.', burst: { count: 120, spread: 70 } },
  { at: 12, tag: 'v1.0.0', note: 'Stable release shipped.', burst: { count: 160, spread: 80 } },
];

const TARGET = DEMO_PULLS.length;

if (typeof document !== 'undefined') {
  const $ = (id) => document.getElementById(id);
  const canvas = $('confetti');
  const motion = globalThis.matchMedia('(prefers-reduced-motion: reduce)');
  const cannon = new DeveloperPortfolioConfettiCannon({ context: canvas.getContext('2d') });
  const milestones = new DeveloperPortfolioMilestones(RELEASE_MILESTONES);
  const dialog = $('celebration');
  let merged = 0;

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

  // Every burst goes through here so reduced motion is handled in one place.
  const celebrate = (bursts) => {
    if (motion.matches) return false;
    const base = { count: Number($('count').value), shape: $('shape').value };
    bursts.forEach(([x, y, extra]) => cannon.fireBurst(x, y, { ...base, ...extra }));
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

  const renderTrain = () => {
    $('progress').value = merged;
    $('progress-text').textContent = `${merged} of ${TARGET} merged`;
    $('merged-list').replaceChildren(...DEMO_PULLS.slice(0, merged).reverse().map((title, i) => {
      const item = document.createElement('li');
      item.textContent = `#${merged - i} ${title}`;
      return item;
    }));
    $('merged-empty').hidden = merged > 0;
    document.querySelectorAll('[data-at]').forEach((item) => {
      const done = milestones.reached.has(Number(item.dataset.at));
      item.classList.toggle('reached', done);
      item.querySelector('.state').textContent = done ? ' (tagged)' : '';
    });
    $('merge').disabled = merged >= TARGET;
  };

  const closeCelebration = () => {
    if (!dialog.open) return;
    dialog.close();
    // The merge button is disabled at the target, so focus goes to the reset button.
    $('reset').focus();
  };

  $('count').addEventListener('input', () => {
    $('count-value').textContent = $('count').value;
  });

  $('fire').addEventListener('click', () => {
    const [x, y] = topCentre($('fire'));
    say(celebrate([[x, y, {}]]) ? 'Confetti fired.' : 'Reduced motion is on, so no confetti was fired.');
  });

  $('clear').addEventListener('click', () => {
    cannon.clearCanvas();
    say('Confetti cleared.');
  });

  $('merge').addEventListener('click', () => {
    merged = Math.min(TARGET, merged + 1);
    const crossed = milestones.update(merged);
    renderTrain();
    if (!crossed.length) {
      say(`Merged #${merged}: ${DEMO_PULLS[merged - 1]}.`);
      return;
    }
    const last = crossed[crossed.length - 1];
    if (last.at === TARGET) {
      // The release fires from both bottom corners towards the middle of the screen.
      const { innerWidth: width, innerHeight: height } = globalThis;
      celebrate([[0, height, { ...last.burst, angle: -60 }], [width, height, { ...last.burst, angle: -120 }]]);
      dialog.show();
      $('new-release').focus();
    } else {
      const [x, y] = topCentre($('progress'));
      celebrate([[x, y, last.burst]]);
    }
    say(`Milestone reached: ${last.tag} tagged. ${last.note}`);
  });

  const resetTrain = () => {
    merged = 0;
    milestones.reset();
    if (dialog.open) dialog.close();
    renderTrain();
    say('Release train reset to 0 merged pull requests.');
  };

  $('reset').addEventListener('click', resetTrain);
  $('new-release').addEventListener('click', () => {
    resetTrain();
    $('merge').focus();
  });
  $('dismiss').addEventListener('click', closeCelebration);
  // A non-modal dialog does not close on Escape by itself.
  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeCelebration();
    }
  });

  globalThis.addEventListener('resize', fitCanvas);
  motion.addEventListener('change', syncMotion);
  fitCanvas();
  syncMotion();
  renderTrain();
}

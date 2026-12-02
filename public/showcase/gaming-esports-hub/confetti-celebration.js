// Confetti for Vortex Arena match wins. The cannon owns its particle list and only draws
// through the 2D context it is handed, so the physics runs in Node tests without a browser.

export const SHAPES = ['rectangle', 'circle', 'star'];
export const ARENA_COLORS = ['#a855f7', '#c084fc', '#06b6d4', '#f59e0b', '#f43f5e', '#10b981', '#ffffff'];
export const MAX_BURST = 400;

// Air drag per shape (quadratic). A flat strip catches the most air and drifts down slowest.
// Terminal fall speed works out to sqrt(gravity / drag), about 330 px/s for strips.
const DRAG = { rectangle: 0.008, circle: 0.0042, star: 0.0058 };
// Longest physics step in seconds. Keeps a frame after a background tab from teleporting pieces.
const MAX_STEP = 0.05;
const FADE_SECONDS = 0.6;

const numberOr = (value, fallback) => {
  if (value === null || value === undefined || value === '') return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

// Corners of a star with `tips` points, switching between the outer and inner radius. First tip points up.
export function starPoints(cx, cy, outer, inner, tips = 5) {
  const corners = [];
  for (let i = 0; i < tips * 2; i += 1) {
    const radius = i % 2 === 0 ? outer : inner;
    const angle = -Math.PI / 2 + (i * Math.PI) / tips;
    corners.push([cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius]);
  }
  return corners;
}

export class GamingEsportsHubConfettiCannon {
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
    this.running = false;
    this.frameId = null;
    this.lastTime = null;
  }

  resize(width, height) {
    this.width = width;
    this.height = height;
  }

  // Launches `count` pieces from (originX, originY) in a cone of `spread` degrees around `angle`.
  // Canvas y points down, so -90 is straight up. Returns the number of pieces added.
  fireBurst(originX, originY, options = {}) {
    if (!Number.isFinite(originX) || !Number.isFinite(originY)) {
      throw new TypeError('fireBurst needs a numeric origin.');
    }
    const count = Math.round(Math.min(MAX_BURST, Math.max(1, numberOr(options.count, 120))));
    const shape = SHAPES.includes(options.shape) ? options.shape : 'mixed';
    const angle = numberOr(options.angle, -90);
    const spread = Math.min(360, Math.max(0, numberOr(options.spread, 70)));
    const speed = Math.max(0, numberOr(options.speed, 1000));
    const colors = Array.isArray(options.colors) && options.colors.length ? options.colors : ARENA_COLORS;

    for (let i = 0; i < count; i += 1) {
      // Mixed bursts rotate through the shapes so even a tiny burst shows all three.
      const kind = shape === 'mixed' ? SHAPES[i % SHAPES.length] : shape;
      const heading = ((angle + (this.random() - 0.5) * spread) * Math.PI) / 180;
      const launch = speed * (0.45 + this.random() * 0.55);
      const life = 3 + this.random() * 1.5;
      this.particles.push({
        x: originX,
        y: originY,
        vx: Math.cos(heading) * launch,
        vy: Math.sin(heading) * launch,
        shape: kind,
        color: colors[Math.floor(this.random() * colors.length) % colors.length],
        size: 6 + this.random() * 6,
        rotation: this.random() * Math.PI * 2,
        spin: (this.random() - 0.5) * 12,
        flip: this.random() * Math.PI * 2,
        flipSpeed: 4 + this.random() * 6,
        drag: DRAG[kind],
        life,
      });
    }

    // Over the cap, the oldest pieces go first since they are closest to fading out.
    const extra = this.particles.length - this.maxParticles;
    if (extra > 0) this.particles.splice(0, extra);
    return count;
  }

  // Advances every piece by `delta` seconds and drops the ones that left the screen or ran out of life.
  updatePhysics(delta) {
    const step = Math.min(MAX_STEP, Number(delta));
    if (!(step > 0)) return this.particles.length;

    this.particles = this.particles.filter((p) => {
      p.vy += this.gravity * step;
      // Strips flutter sideways as they flip over, like real paper confetti.
      if (p.shape === 'rectangle') p.vx += Math.sin(p.flip) * 40 * step;
      // Semi-implicit quadratic drag: stays stable at any step size and gives a real terminal speed.
      const damping = 1 / (1 + p.drag * Math.hypot(p.vx, p.vy) * step);
      p.vx *= damping;
      p.vy *= damping;
      p.x += p.vx * step;
      p.y += p.vy * step;
      p.rotation += p.spin * step;
      p.flip += p.flipSpeed * step;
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
        // Scaling the strip height by cos(flip) makes it look like it is turning over.
        const height = p.size * 0.6 * Math.cos(p.flip);
        ctx.rect(-p.size / 2, -height / 2, p.size, height);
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

  // Runs the frame loop until the last piece is gone, then stops by itself.
  play() {
    if (this.running || typeof this.requestFrame !== 'function') return false;
    this.running = true;
    this.lastTime = null;
    const tick = (now) => {
      const delta = this.lastTime === null ? 0 : (now - this.lastTime) / 1000;
      this.lastTime = now;
      this.updatePhysics(delta);
      this.draw();
      if (this.particles.length) {
        this.frameId = this.requestFrame(tick);
      } else {
        this.running = false;
        this.frameId = null;
      }
    };
    this.frameId = this.requestFrame(tick);
    return true;
  }

  // Drops every piece, stops the loop and wipes the canvas.
  clearCanvas() {
    if (this.frameId !== null && typeof this.cancelFrame === 'function') this.cancelFrame(this.frameId);
    this.frameId = null;
    this.running = false;
    this.particles = [];
    this.context?.clearRect(0, 0, this.width, this.height);
  }
}

// Keeps score in a best-of-N series and says which celebration moments a map result unlocks.
// "home" is the team you are cheering for, "away" is the opponent.
export class GamingEsportsHubSeriesTracker {
  constructor({ bestOf = 5 } = {}) {
    if (!Number.isInteger(bestOf) || bestOf < 1 || bestOf % 2 === 0) {
      throw new RangeError('bestOf must be an odd whole number.');
    }
    this.bestOf = bestOf;
    this.winsNeeded = (bestOf + 1) / 2;
    this.reset();
  }

  reset() {
    this.maps = [];
    this.reached = new Set();
  }

  get score() {
    const home = this.maps.filter((side) => side === 'home').length;
    return { home, away: this.maps.length - home };
  }

  get winner() {
    const { home, away } = this.score;
    if (home >= this.winsNeeded) return 'home';
    if (away >= this.winsNeeded) return 'away';
    return null;
  }

  // Records one map and returns the moments it triggered, smallest first. Each moment fires once
  // per series. Maps after the series is decided are ignored.
  recordMap(side) {
    if (side !== 'home' && side !== 'away') throw new TypeError('side must be "home" or "away".');
    if (this.winner) return [];
    this.maps.push(side);
    const { home, away } = this.score;
    const moments = [];
    const unlock = (id) => {
      if (this.reached.has(id)) return;
      this.reached.add(id);
      moments.push(id);
    };
    if (side === 'home') {
      if (home === 1) unlock('first-map');
      if (home === this.winsNeeded - 1 && this.winsNeeded > 1) unlock('match-point');
      if (away === this.winsNeeded - 1 && home === this.winsNeeded - 1) unlock('decider');
      if (home === this.winsNeeded) unlock(away === 0 ? 'sweep' : 'series');
    }
    return moments;
  }
}

const TEAMS = { home: 'Team Cyber', away: 'Phantom Squad' };
const MOMENTS = {
  'first-map': { title: 'First map on the board', burst: { count: 60, spread: 50 } },
  'match-point': { title: 'Match point', burst: { count: 110, spread: 70 } },
  decider: { title: 'Forced a deciding map', burst: { count: 110, spread: 80 } },
  series: { title: 'Series won', heading: 'win the series', burst: { count: 160, spread: 90 } },
  sweep: { title: 'Clean sweep', heading: 'sweep the series', burst: { count: 200, spread: 100 } },
};

if (typeof document !== 'undefined') {
  const $ = (id) => document.getElementById(id);
  const canvas = $('confetti-canvas');
  const dialog = $('celebration');
  const motion = globalThis.matchMedia('(prefers-reduced-motion: reduce)');
  const cannon = new GamingEsportsHubConfettiCannon({ context: canvas.getContext('2d') });
  let series = new GamingEsportsHubSeriesTracker({ bestOf: Number($('best-of').value) });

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

  // Every burst passes through here so reduced motion is handled in one place.
  const celebrate = (bursts) => {
    if (motion.matches) return false;
    const base = { count: Number($('count').value), shape: $('shape').value };
    bursts.forEach(([x, y, extra]) => cannon.fireBurst(x, y, { ...base, ...extra }));
    cannon.play();
    return true;
  };

  const topCenterOf = (element) => {
    const box = element.getBoundingClientRect();
    return [box.left + box.width / 2, box.top];
  };

  const say = (text) => {
    $('status').textContent = text;
  };

  const renderSeries = () => {
    const { home, away } = series.score;
    $('score-home').textContent = String(home);
    $('score-away').textContent = String(away);
    $('series-format').textContent = `Best of ${series.bestOf}, first to ${series.winsNeeded}`;
    const list = $('maps');
    list.replaceChildren(...Array.from({ length: series.bestOf }, (_, i) => {
      const item = document.createElement('li');
      const side = series.maps[i];
      item.dataset.result = side ?? 'open';
      item.textContent = side ? `Map ${i + 1}: ${TEAMS[side]}` : `Map ${i + 1}: not played`;
      return item;
    }));
    const matchPoint = !series.winner && series.score.home === series.winsNeeded - 1 && series.winsNeeded > 1;
    $('match-point').hidden = !matchPoint;
    $('home-win').disabled = Boolean(series.winner);
    $('away-win').disabled = Boolean(series.winner);
  };

  // The canvas moves into the open dialog so confetti draws above the modal backdrop, then moves back.
  const openCelebration = (moment) => {
    const { home, away } = series.score;
    $('celebration-title').textContent = `${TEAMS.home} ${moment.heading}`;
    $('celebration-score').textContent = `${home} - ${away} against ${TEAMS.away} in a best of ${series.bestOf}.`;
    dialog.append(canvas);
    dialog.showModal();
  };

  dialog.addEventListener('close', () => {
    document.body.prepend(canvas);
    // The win buttons stay disabled while the series is decided, so focus goes to the reset button then.
    (series.winner ? $('reset') : $('home-win')).focus();
  });

  $('count').addEventListener('input', () => {
    $('count-value').textContent = $('count').value;
  });

  $('fire').addEventListener('click', () => {
    const [x, y] = topCenterOf($('fire'));
    say(celebrate([[x, y, {}]]) ? 'Confetti fired.' : 'Reduced motion is on, so no confetti was fired.');
  });

  $('clear').addEventListener('click', () => {
    cannon.clearCanvas();
    say('Confetti cleared.');
  });

  const play = (side) => {
    const moments = series.recordMap(side);
    renderSeries();
    const { home, away } = series.score;
    const scoreLine = `${TEAMS.home} ${home} - ${away} ${TEAMS.away}.`;
    if (series.winner === 'away') {
      say(`${TEAMS.away} take the series. ${scoreLine}`);
      $('reset').focus();
      return;
    }
    if (!moments.length) {
      say(`Map ${series.maps.length} to ${TEAMS[side]}. ${scoreLine}`);
      return;
    }
    const moment = MOMENTS[moments[moments.length - 1]];
    if (series.winner === 'home') {
      // The series win fires from both bottom corners towards the middle of the screen.
      const { innerWidth: width, innerHeight: height } = globalThis;
      openCelebration(moment);
      celebrate([[0, height, { ...moment.burst, angle: -60 }], [width, height, { ...moment.burst, angle: -120 }]]);
    } else {
      const [x, y] = topCenterOf($('scoreboard'));
      celebrate([[x, y, moment.burst]]);
    }
    say(`${moment.title}! ${scoreLine}`);
  };

  $('home-win').addEventListener('click', () => play('home'));
  $('away-win').addEventListener('click', () => play('away'));

  const resetSeries = () => {
    series = new GamingEsportsHubSeriesTracker({ bestOf: Number($('best-of').value) });
    renderSeries();
  };

  $('best-of').addEventListener('change', () => {
    resetSeries();
    say(`New best of ${series.bestOf} series started.`);
  });

  $('reset').addEventListener('click', () => {
    resetSeries();
    say('Series reset to 0 - 0.');
    $('home-win').focus();
  });

  $('new-series').addEventListener('click', () => {
    resetSeries();
    say('Series reset to 0 - 0.');
    dialog.close();
  });

  $('dismiss').addEventListener('click', () => dialog.close());

  globalThis.addEventListener('resize', fitCanvas);
  motion.addEventListener('change', syncMotion);
  fitCanvas();
  syncMotion();
  renderSeries();
}

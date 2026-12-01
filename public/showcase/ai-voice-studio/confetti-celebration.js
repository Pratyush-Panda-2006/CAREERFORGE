/**
 * Sonora render celebrations.
 * A small canvas confetti engine (gravity, air drag, ribbons, dots and stars)
 * plus a simulated audiobook render batch that fires bursts when it reaches
 * its milestones. With prefers-reduced-motion no confetti is drawn at all.
 */

export const SHAPES = ['rectangle', 'circle', 'star'];
export const PALETTE = ['#06b6d4', '#76d7e7', '#a78bfa', '#f472b6', '#fbbf24', '#34d399'];
export const GRAVITY = 900; // px per second squared
// Linear drag per shape (1/s). Terminal fall speed is GRAVITY / drag, so ribbons float down slowest.
export const DRAG = { rectangle: 3.2, circle: 1.6, star: 2.4 };
export const MAX_STEP = 0.05;
const MIN_BURST = 1;
const MAX_BURST = 400;

const toRadians = (degrees) => (degrees * Math.PI) / 180;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

// Corner points of a star, alternating outer and inner radius, first point straight up.
export function starPoints(outer, inner = outer * 0.45, points = 5) {
  const list = [];
  for (let i = 0; i < points * 2; i += 1) {
    const radius = i % 2 === 0 ? outer : inner;
    const theta = -Math.PI / 2 + (i * Math.PI) / points;
    list.push([radius * Math.cos(theta), radius * Math.sin(theta)]);
  }
  return list;
}

export class AiVoiceStudioConfettiCannon {
  constructor(options = {}) {
    this.ctx = options.ctx || null;
    this.random = options.random || Math.random;
    this.requestFrame = options.requestFrame ?? null;
    this.cancelFrame = options.cancelFrame ?? null;
    this.reducedMotion = options.reducedMotion || (() => false);
    this.maxParticles = options.maxParticles ?? 900;
    this.width = options.width ?? 1280;
    this.height = options.height ?? 800;
    this.particles = [];
    this.frameId = null;
    this.lastTime = null;
  }

  resize(width, height) {
    this.width = width;
    this.height = height;
  }

  /**
   * Launches particles from (originX, originY) in CSS pixels.
   * options: count, shape ('mixed' or one of SHAPES), angle in degrees (-90 is straight up),
   * spread in degrees, speed in px/s and colors.
   * Returns how many particles were added (0 when reduced motion is on).
   */
  fireBurst(originX, originY, options = {}) {
    if (!Number.isFinite(originX) || !Number.isFinite(originY)) {
      throw new TypeError('fireBurst needs a numeric origin');
    }
    if (this.reducedMotion()) return 0;
    const requested = Math.round(Number(options.count));
    const count = Number.isFinite(requested) ? clamp(requested, MIN_BURST, MAX_BURST) : 120;
    const shape = SHAPES.includes(options.shape) ? options.shape : 'mixed';
    const angle = Number.isFinite(options.angle) ? options.angle : -90;
    const spread = Number.isFinite(options.spread) ? clamp(options.spread, 0, 360) : 70;
    const speed = Number.isFinite(options.speed) ? Math.max(0, options.speed) : 620;
    const colors = Array.isArray(options.colors) && options.colors.length ? options.colors : PALETTE;
    const rand = this.random;

    for (let i = 0; i < count; i += 1) {
      const direction = toRadians(angle + (rand() - 0.5) * spread);
      const velocity = speed * (0.55 + rand() * 0.45);
      this.particles.push({
        x: originX,
        y: originY,
        vx: Math.cos(direction) * velocity,
        vy: Math.sin(direction) * velocity,
        shape: shape === 'mixed' ? SHAPES[i % SHAPES.length] : shape,
        color: colors[Math.floor(rand() * colors.length) % colors.length],
        size: 6 + rand() * 6,
        rotation: rand() * Math.PI * 2,
        spin: (rand() - 0.5) * 12,
        flip: rand() * Math.PI * 2,
        sway: 20 + rand() * 40,
        age: 0,
        life: 3 + rand() * 2.5
      });
    }
    // Oldest pieces go first when a lot of bursts stack up.
    if (this.particles.length > this.maxParticles) this.particles.splice(0, this.particles.length - this.maxParticles);
    this.start();
    return count;
  }

  /** Advances every particle by delta seconds (capped) and drops the finished ones. Returns how many are left. */
  updatePhysics(delta) {
    const dt = clamp(Number(delta) || 0, 0, MAX_STEP);
    if (dt === 0) return this.particles.length;
    const survivors = [];
    for (const p of this.particles) {
      const damping = Math.exp(-DRAG[p.shape] * dt);
      p.vy = (p.vy + GRAVITY * dt) * damping;
      p.vx *= damping;
      p.flip += dt * 7;
      // Flat pieces drift side to side as they flutter.
      p.x += (p.vx + Math.cos(p.flip) * p.sway) * dt;
      p.y += p.vy * dt;
      p.rotation += p.spin * dt;
      p.age += dt;
      const gone = p.age >= p.life || p.y > this.height + 40 || p.x < -80 || p.x > this.width + 80;
      if (!gone) survivors.push(p);
    }
    this.particles = survivors;
    return survivors.length;
  }

  draw() {
    const ctx = this.ctx;
    if (!ctx) return;
    ctx.clearRect(0, 0, this.width, this.height);
    for (const p of this.particles) {
      const remaining = p.life - p.age;
      ctx.save();
      ctx.globalAlpha = remaining < 0.7 ? Math.max(0, remaining / 0.7) : 1;
      ctx.fillStyle = p.color;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation);
      ctx.beginPath();
      if (p.shape === 'circle') {
        ctx.arc(0, 0, p.size / 2.6, 0, Math.PI * 2);
      } else if (p.shape === 'star') {
        const corners = starPoints(p.size / 1.6);
        ctx.moveTo(corners[0][0], corners[0][1]);
        for (const [x, y] of corners.slice(1)) ctx.lineTo(x, y);
        ctx.closePath();
      } else {
        // Squashing the height with the flip angle makes ribbons look like they tumble.
        const height = Math.max(0.6, Math.abs(Math.cos(p.flip)) * p.size * 0.5);
        ctx.rect(-p.size / 2, -height / 2, p.size, height);
      }
      ctx.fill();
      ctx.restore();
    }
  }

  start() {
    if (this.frameId !== null || !this.requestFrame) return;
    this.lastTime = null;
    this.frameId = this.requestFrame((time) => this.tick(time));
  }

  tick(time) {
    const delta = this.lastTime === null ? 1 / 60 : (time - this.lastTime) / 1000;
    this.lastTime = time;
    const left = this.updatePhysics(delta);
    this.draw();
    // The loop ends by itself once the last piece is gone.
    this.frameId = left > 0 ? this.requestFrame((next) => this.tick(next)) : null;
  }

  clearCanvas() {
    this.particles = [];
    if (this.frameId !== null && this.cancelFrame) this.cancelFrame(this.frameId);
    this.frameId = null;
    this.lastTime = null;
    this.ctx?.clearRect(0, 0, this.width, this.height);
  }
}

export const MILESTONES = [
  { id: 'first', label: 'First chapter rendered', test: (done) => done >= 1 },
  { id: 'half', label: 'Halfway through the batch', test: (done, total) => done * 2 >= total },
  { id: 'done', label: 'Whole batch rendered', test: (done, total) => done === total }
];

// Simulated render queue: no audio is produced, it only walks through the chapter list.
export class AiVoiceStudioRenderBatch {
  constructor(chapters) {
    if (!Array.isArray(chapters) || chapters.length === 0) throw new TypeError('A batch needs at least one chapter');
    this.chapters = chapters.map((chapter) => ({ ...chapter }));
    this.reset();
  }

  reset() {
    this.done = 0;
    this.reached = new Set();
  }

  get total() {
    return this.chapters.length;
  }

  get finished() {
    return this.done === this.total;
  }

  totalSeconds() {
    return this.chapters.reduce((sum, chapter) => sum + chapter.seconds, 0);
  }

  // Marks the next chapter done and returns the milestones crossed by this step (each fires once).
  completeNext() {
    if (this.finished) return { chapter: null, milestones: [] };
    const chapter = this.chapters[this.done];
    this.done += 1;
    const milestones = MILESTONES.filter((m) => !this.reached.has(m.id) && m.test(this.done, this.total));
    milestones.forEach((m) => this.reached.add(m.id));
    return { chapter, milestones };
  }
}

// 'm:ss' for list rows, or '54 min 51 s' / '1 h 5 min' for sentences.
export function formatDuration(totalSeconds, long = false) {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (!long) return `${hours * 60 + minutes}:${String(seconds).padStart(2, '0')}`;
  if (hours) return `${hours} h ${minutes} min`;
  return seconds ? `${minutes} min ${seconds} s` : `${minutes} min`;
}

const SAMPLE_CHAPTERS = [
  { title: 'Prologue', voice: 'Aria', seconds: 252 },
  { title: 'The lighthouse keeper', voice: 'Marcus', seconds: 708 },
  { title: 'Low tide', voice: 'Marcus', seconds: 641 },
  { title: 'Signals in the fog', voice: 'Elena', seconds: 815 },
  { title: 'The long swim back', voice: 'Leo', seconds: 577 },
  { title: 'Epilogue', voice: 'Aria', seconds: 298 }
];

function initCelebrationPage() {
  const canvas = document.getElementById('confetti');
  if (!canvas) return;
  const $ = (id) => document.getElementById(id);
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const cannon = new AiVoiceStudioConfettiCannon({
    ctx: canvas.getContext('2d'),
    requestFrame: (fn) => window.requestAnimationFrame(fn),
    cancelFrame: (id) => window.cancelAnimationFrame(id),
    reducedMotion: () => motion.matches
  });
  const status = $('status');
  const say = (text) => { status.textContent = text; };

  const fit = () => {
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(window.innerWidth * ratio);
    canvas.height = Math.round(window.innerHeight * ratio);
    canvas.getContext('2d').setTransform(ratio, 0, 0, ratio, 0, 0);
    cannon.resize(window.innerWidth, window.innerHeight);
  };
  fit();
  window.addEventListener('resize', fit);

  const motionNote = $('motion-note');
  const syncMotion = () => {
    motionNote.hidden = !motion.matches;
    if (motion.matches) cannon.clearCanvas();
  };
  syncMotion();
  motion.addEventListener('change', syncMotion);

  // Launcher card
  const count = $('count');
  const countOut = $('count-out');
  const shape = $('shape');
  count.addEventListener('input', () => { countOut.textContent = count.value; });
  $('fire').addEventListener('click', (event) => {
    const box = event.currentTarget.getBoundingClientRect();
    const added = cannon.fireBurst(box.left + box.width / 2, box.top, { count: Number(count.value), shape: shape.value });
    const name = shape.options[shape.selectedIndex].text.toLowerCase();
    say(added ? `Fired ${added} pieces (${name}).` : 'Confetti is off because your system asks for reduced motion.');
  });
  $('clear').addEventListener('click', () => {
    cannon.clearCanvas();
    say('Confetti cleared.');
  });

  // Simulated render batch
  const batch = new AiVoiceStudioRenderBatch(SAMPLE_CHAPTERS);
  const list = $('chapters');
  const progress = $('batch-progress');
  const progressText = $('batch-text');
  const runButton = $('run-batch');
  const card = $('celebration');
  let timer = null;

  list.replaceChildren(...batch.chapters.map((chapter) => {
    const item = document.createElement('li');
    const name = document.createElement('span');
    name.className = 'chapter-name';
    name.textContent = chapter.title;
    const meta = document.createElement('span');
    meta.className = 'chapter-meta';
    meta.textContent = `${chapter.voice}, ${formatDuration(chapter.seconds)}`;
    const state = document.createElement('span');
    state.className = 'chapter-state';
    item.append(name, meta, state);
    return item;
  }));

  const paint = () => {
    progress.value = batch.done;
    progressText.textContent = `${batch.done} of ${batch.total} chapters rendered`;
    [...list.children].forEach((item, index) => {
      const state = index < batch.done ? 'done' : index === batch.done && timer !== null ? 'rendering' : 'queued';
      item.dataset.state = state;
      item.querySelector('.chapter-state').textContent = { done: 'Done', rendering: 'Rendering', queued: 'Queued' }[state];
    });
    document.querySelectorAll('.milestones li').forEach((item) => {
      item.classList.toggle('reached', batch.reached.has(item.dataset.milestone));
    });
    runButton.textContent = batch.finished ? 'Reset batch' : timer !== null ? 'Pause render' : batch.done ? 'Resume render' : 'Start render';
  };

  const celebrate = (milestone) => {
    const { innerWidth: w, innerHeight: h } = window;
    if (milestone.id === 'first') {
      const box = progress.getBoundingClientRect();
      cannon.fireBurst(box.left + box.width * (batch.done / batch.total), box.top, { count: 60, spread: 50, speed: 480 });
    } else if (milestone.id === 'half') {
      cannon.fireBurst(w / 2, h, { count: 160, spread: 60, speed: 900, shape: 'star' });
    } else {
      cannon.fireBurst(0, h, { count: 200, angle: -60, spread: 40, speed: 1100 });
      cannon.fireBurst(w, h, { count: 200, angle: -120, spread: 40, speed: 1100 });
    }
  };

  const openCard = () => {
    $('celebration-time').textContent = formatDuration(batch.totalSeconds(), true);
    $('celebration-voices').textContent = String(new Set(batch.chapters.map((chapter) => chapter.voice)).size);
    card.show();
    $('card-close').focus();
  };
  const closeCard = (focusTarget = runButton) => {
    if (card.open) card.close();
    focusTarget.focus();
  };

  const stop = () => {
    window.clearTimeout(timer);
    timer = null;
  };
  const step = () => {
    const { chapter, milestones } = batch.completeNext();
    timer = batch.finished ? null : window.setTimeout(step, 700);
    paint();
    const notes = milestones.map((m) => m.label).join('. ');
    say(`${chapter.title} rendered.${notes ? ` ${notes}.` : ''}`);
    milestones.forEach(celebrate);
    if (batch.finished) openCard();
  };

  runButton.addEventListener('click', () => {
    if (batch.finished) {
      batch.reset();
      paint();
      say('Batch reset. Six chapters queued.');
      return;
    }
    if (timer !== null) {
      stop();
      paint();
      say(`Paused after ${batch.done} of ${batch.total} chapters.`);
      return;
    }
    timer = window.setTimeout(step, 700);
    paint();
    say(`Rendering ${batch.chapters[batch.done].title}.`);
  });

  $('card-close').addEventListener('click', () => closeCard());
  $('card-new').addEventListener('click', () => {
    batch.reset();
    paint();
    cannon.clearCanvas();
    closeCard();
    say('New batch queued. Press Start render to run it.');
  });
  card.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeCard();
    }
  });

  paint();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initCelebrationPage);
  else initCelebrationPage();
}

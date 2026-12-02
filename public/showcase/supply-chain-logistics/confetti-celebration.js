export class SupplyChainLogisticsConfettiCannon {
  constructor() {
    this.particles = [];
    this.colors = ['#38bdf8', '#34d399', '#fbbf24', '#f43f5e', '#a855f7', '#60a5fa'];
    this.shapes = ['rectangle', 'circle', 'star'];
  }

  fireBurst(originX, originY, options = {}) {
    const count = options.count || 45;
    const spread = options.spread || 360;
    const speed = options.speed || 8;
    const shape = options.shape || 'all';

    for (let i = 0; i < count; i++) {
      const angle = (Math.random() * spread * Math.PI) / 180;
      const velocity = (Math.random() * 0.7 + 0.3) * speed;
      const chosenShape = shape === 'all'
        ? this.shapes[Math.floor(Math.random() * this.shapes.length)]
        : shape;

      this.particles.push({
        x: originX,
        y: originY,
        vx: Math.cos(angle) * velocity * (Math.random() > 0.5 ? 1 : -1),
        vy: -Math.abs(Math.sin(angle) * velocity) - Math.random() * 2,
        size: Math.random() * 6 + 4,
        color: this.colors[Math.floor(Math.random() * this.colors.length)],
        shape: chosenShape,
        rotation: Math.random() * 360,
        rotationSpeed: (Math.random() - 0.5) * 10,
        opacity: 1,
        drag: 0.96,
        gravity: 0.25
      });
    }

    return this.particles.length;
  }

  updatePhysics(delta = 1) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.vx *= p.drag;
      p.vy = p.vy * p.drag + p.gravity;
      p.x += p.vx * delta;
      p.y += p.vy * delta;
      p.rotation += p.rotationSpeed * delta;
      p.opacity -= 0.015 * delta;

      if (p.opacity <= 0 || p.y > 2000) {
        this.particles.splice(i, 1);
      }
    }
    return this.particles.length;
  }

  clearCanvas(canvas) {
    this.particles = [];
    if (canvas && canvas.getContext) {
      canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
    }
  }

  getParticleCount() {
    return this.particles.length;
  }

  render(canvas) {
    if (!canvas || !canvas.getContext) return;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    for (const p of this.particles) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate((p.rotation * Math.PI) / 180);
      ctx.globalAlpha = Math.max(0, p.opacity);
      ctx.fillStyle = p.color;

      if (p.shape === 'circle') {
        ctx.beginPath();
        ctx.arc(0, 0, p.size / 2, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.shape === 'star') {
        ctx.beginPath();
        ctx.moveTo(0, -p.size);
        ctx.lineTo(p.size * 0.4, p.size * 0.4);
        ctx.lineTo(-p.size * 0.4, p.size * 0.4);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6);
      }

      ctx.restore();
    }
  }
}

function mount() {
  const root = document.querySelector('[data-confetti-lab]');
  if (!root) return;

  const cannon = new SupplyChainLogisticsConfettiCannon();
  const canvas = root.querySelector('#confetti-canvas');
  const triggerBtn = root.querySelector('#btn-fire');
  const countSlider = root.querySelector('#slider-count');
  const shapeSelect = root.querySelector('#select-shape');
  const activeCountEl = root.querySelector('#active-particles');

  function resizeCanvas() {
    if (canvas) {
      canvas.width = canvas.parentElement.clientWidth;
      canvas.height = 360;
    }
  }
  window.addEventListener('resize', resizeCanvas);
  resizeCanvas();

  let animFrame = null;
  function loop() {
    cannon.updatePhysics(1);
    if (canvas) cannon.render(canvas);
    if (activeCountEl) activeCountEl.textContent = cannon.getParticleCount();

    if (cannon.getParticleCount() > 0) {
      animFrame = requestAnimationFrame(loop);
    } else {
      animFrame = null;
    }
  }

  if (triggerBtn && canvas) {
    triggerBtn.addEventListener('click', () => {
      const rect = canvas.getBoundingClientRect();
      const ox = rect.width / 2;
      const oy = rect.height * 0.6;
      const count = countSlider ? parseInt(countSlider.value, 10) : 50;
      const shape = shapeSelect ? shapeSelect.value : 'all';

      cannon.fireBurst(ox, oy, { count, shape });
      if (!animFrame) animFrame = requestAnimationFrame(loop);
    });
  }
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount);
  } else {
    mount();
  }
}

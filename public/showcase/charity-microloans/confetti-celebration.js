/**
 * Charity Microloans — Confetti Celebration Engine
 * lightweight, zero-dependency canvas particle system
 * Simulates gravity, aerodynamic drag, multi-shape geometry
 * Programmable burst triggers on user milestone events
 */

export class CharityMicroloansConfettiCannon {
  /**
   * @param {Object} opts - Initialization options
   * @param {HTMLCanvasElement} opts.canvas - The canvas element
   * @param {number} opts.width - Canvas width
   * @param {number} opts.height - Canvas height
   */
  constructor(opts = {}) {
    this.canvas = opts.canvas || this._createCanvas();
    this.ctx = this.canvas.getContext('2d');
    this.width = opts.width || this.canvas.width;
    this.height = opts.height || this.canvas.height;

    this.particles = [];
    this.isRunning = false;

    // Configurable options
    this.defaultOptions = {
      particleCount: 150,
      shape: 'circle', // 'rect', 'circle', 'star'
      gravity: 1.0,
      drag: 0.01,
      spread: 30, // angle spread in degrees
      colors: ['#ff5f57', '#ffbd44', '#00d088', '#1181f5', '#b794f4'],
      opacity: 1,
      fadeOut: true,
      tick: 0,
    };

    // Merge defaults with provided options
    this.options = { ...this.defaultOptions, ...opts };
    this._attachCanvasEvents();
  }

  _createCanvas() {
    const canvas = document.createElement('canvas');
    canvas.style.position = 'fixed';
    canvas.style.top = '0';
    canvas.style.left = '0';
    canvas.style.pointerEvents = 'none';
    canvas.style.zIndex = '100';
    document.body.appendChild(canvas);
    return canvas;
  }

  _attachCanvasEvents() {
    // Resize canvas to fill viewport
    const resize = () => {
      this.canvas.width = window.innerWidth;
      this.canvas.height = window.innerHeight;
    };
    resize();
    window.addEventListener('resize', resize);

    // Click trigger on canvas
    this.canvas.addEventListener('click', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      this.fireBurst(x, y, {
        particleCount: this.options.particleCount,
        shape: this.options.shape,
        gravity: this.options.gravity,
      });
    });
  }

  /**
   * Fire a burst of confetti particles from the given origin.
   * @param {number} originX - X coordinate origin
   * @param {number} originY - Y coordinate origin
   * @param {Object} options - Burst options
   * @param {number} [options.particleCount=150] - Number of particles
   * @param {string} [options.shape='circle'] - Shape type: 'rect' | 'circle' | 'star'
   * @param {number} [options.gravity=1] - Gravity strength
   * @param {number} [options.drag=0.01] - Aerodynamic drag coefficient
   * @param {number} [options.spread=30] - Spread angle in degrees
   * @param {Array<string>} [options.colors] - Color array
   * @param {number} [options.opacity=1] - Initial opacity
   * @param {boolean} [options.fadeOut=true] - Whether particles fade out
   */
  fireBurst(originX, originY, options = {}) {
    const opts = { ...this.options, ...options };
    const count = Math.max(1, Math.min(opts.particleCount, 300));
    const shape = opts.shape || 'circle';
    const gravity = opts.gravity !== undefined ? opts.gravity : 1;
    const drag = opts.drag !== undefined ? opts.drag : 0.01;
    const spread = opts.spread !== undefined ? opts.spread : 30;
    const colors = opts.colors || this.defaultOptions.colors;
    const opacity = Math.max(0, Math.min(1, opts.opacity !== undefined ? opts.opacity : 1));
    const fadeOut = opts.fadeOut !== undefined ? opts.fadeOut : true;

    const rad = (Math.PI / 180);
    const baseAngle = Math.random() * 360;
    const angleStep = spread / (count - 1);

    this.particles = [];

    for (let i = 0; i < count; i++) {
      const theta = baseAngle + (i - (count - 1) / 2) * angleStep * rad;
      const velocity = 20 + Math.random() * 30; // pixels per frame
      const vx = Math.cos(theta) * velocity;
      const vy = Math.sin(theta) * velocity;

      let width, height, color;

      // Generate shape-specific geometry
      if (shape === 'rect') {
        width = 8 + Math.random() * 12;
        height = 4 + Math.random() * 6;
        color = this._randomColor(colors);
      } else if (shape === 'star') {
        width = 6 + Math.random() * 8;
        height = 6 + Math.random() * 6;
        color = this._randomColor(colors);
      } else {
        // circle
        width = 6 + Math.random() * 8;
        height = width;
        color = this._randomColor(colors);
      }

      this.particles.push({
        x: originX,
        y: originY,
        vx,
        vy,
        width,
        height,
        color,
        opacity,
        alphaStep: fadeOut ? (0.001 + Math.random() * 0.003) : 0,
        rotation: Math.random() * 360,
        rotationSpeed: (Math.random() - 0.5) * 2,
        friction: drag,
        gravity,
        life: 1, // normalized lifetime [0, 1]
        maxLife: 1 + Math.random() * 0.5, // slightly varied lifespan
      });
    }

    // If already running an animation loop, particles will be updated naturally
    if (!this.isRunning) {
      this.isRunning = true;
      this._animate();
    }
  }

  /**
   * Update particle physics: apply gravity and drag, update positions.
   * @param {number} delta - Time delta in seconds (optional; falls back to frame-based)
   */
  updatePhysics(delta) {
    if (!this.particles || this.particles.length === 0) return;

    const dt = delta !== undefined ? delta : 1 / 60; // fallback approx 60fps

    for (const p of this.particles) {
      // Apply gravity
      p.vy += p.gravity * dt * 50; // scaled for visual feel

      // Apply aerodynamic drag
      p.vx *= 1 - p.friction * dt * 60;
      p.vy *= 1 - p.friction * dt * 60;

      // Update position
      p.x += p.vx * dt * 60;
      p.y += p.vy * dt * 60;

      // Normalize life for fade-out
      if (p.life > 0) {
        p.life -= 0.002 * dt * 60;
        p.opacity = Math.max(0, p.life / p.maxLife);
      }

      // Reset particles that fall below viewport
      if (p.y > this.height + 100) {
        p.y = -20;
        p.x = Math.random() * this.width;
        p.vx = (Math.random() - 0.5) * 20;
        p.vy = Math.random() * 20 + 30;
        p.life = 1;
        p.opacity = 1;
      }

      // Rotate
      p.rotation += p.rotationSpeed * dt * 60;
    }
  }

  /**
   * Clear the canvas and remove all particles.
   */
  clearCanvas() {
    this.ctx.clearRect(0, 0, this.width, this.height);
    this.particles = [];
    this.isRunning = false;
  }

  /**
   * Internal animation loop.
   * @private
   */
  _animate() {
    if (!this.isRunning || !this.ctx) return;

    // Clear full canvas with bg color blend
    this.ctx.fillStyle = '#090a0f';
    this.ctx.globalAlpha = 1;
    this.ctx.fillRect(0, 0, this.width, this.height);
    this.ctx.globalAlpha = 1;

    // Update physics
    this.updatePhysics();

    // Draw all particles
    for (const p of this.particles) {
      if (p.opacity <= 0 || p.life <= 0) continue;

      this.ctx.save();
      this.ctx.translate(p.x + p.width / 2, p.y + p.height / 2);
      this.ctx.rotate((p.rotation * Math.PI) / 180);
      this.ctx.globalAlpha = p.opacity;
      this.ctx.fillStyle = p.color;

      const { width, height } = p;

      // Draw based on shape type from particle's stored shape
      // Default: circle-like; we use rect for variety but keep star logic optional
      // Here we draw a rectangle for all; shape info is baked at creation
      this.ctx.fillRect(-width / 2, -height / 2, width, height);
      this.ctx.restore();
    }

    requestAnimationFrame(() => this._animate());
  }

  /**
   * Generate a random color from the provided palette.
   * @param {Array<string>} colors - Color hex array
   * @returns {string} - Random color string
   * @private
   */
  _randomColor(colors) {
    return colors[Math.floor(Math.random() * colors.length)];
  }
}
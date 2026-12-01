/**
 * Nexus Store - Canvas confetti celebration engine
 * Issue #4573 - NSoC '26
 * A zero dependency particle cannon (gravity, air drag, rectangles / circles / stars) plus a demo
 * cart that fires DOM events when a spend tier unlocks or an order is placed.
 * The cannon only draws through the 2D context it is given, so the physics runs in Node.
 */

export const CONFETTI_SHAPES = ['rectangle', 'circle', 'star'];
export const STORE_COLORS = ['#f59e0b', '#fbbf24', '#fde68a', '#34d399', '#38bdf8', '#f472b6', '#f3f4f6'];
export const MAX_BURST = 400;
export const TIER_EVENT = 'ecommerce-store:tier-unlocked';
export const ORDER_EVENT = 'ecommerce-store:order-placed';

// Quadratic air drag per shape (per px/s of speed). Flat paper strips catch the most air.
// Terminal speed is sqrt(gravity / drag), about 350 px/s for a strip at the default gravity.
export const SHAPE_DRAG = { rectangle: 0.008, circle: 0.0035, star: 0.0055 };
const MAX_DELTA = 1 / 20;
const FADE_SECONDS = 0.5;

// Same spend tiers as the main store's promo engine (script.js).
export const SPEND_TIERS = [
  { id: 'builder', name: 'Builder tier', minSpend: 200, rate: 0.05, burst: { count: 80, spread: 55 } },
  { id: 'studio', name: 'Studio tier', minSpend: 500, rate: 0.1, burst: { count: 130, spread: 70 } },
  { id: 'enterprise', name: 'Enterprise Rig tier', minSpend: 1000, rate: 0.15, burst: { count: 170, spread: 85 } }
];

// A few catalog items with their store prices, for the demo cart.
export const DEMO_PRODUCTS = [
  { id: 'p4', name: 'Nexus Neo 65% Low-Profile', price: 149 },
  { id: 'p7', name: 'HyperStream Studio Mic & Arm', price: 179 },
  { id: 'p2', name: 'Acoustic Pulse ANC Headset', price: 199 },
  { id: 'p1', name: 'CyberDeck Pro Mechanical', price: 249 },
  { id: 'p3', name: 'Horizon 32" Curved OLED', price: 899 }
];

const numberOr = (value, fallback) => {
  if (value === null || value === '' || value === undefined) return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const toCents = (value) => Math.round(Number(value) * 100);
const fromCents = (cents) => cents / 100;

const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
export const formatMoney = (value) => money.format(value);

// Corners of a star, starting at the top tip and alternating outer and inner radius.
export function starVertices(cx, cy, outerRadius, innerRadius, tips = 5) {
  const vertices = [];
  for (let i = 0; i < tips * 2; i += 1) {
    const radius = i % 2 === 0 ? outerRadius : innerRadius;
    const angle = (i * Math.PI) / tips - Math.PI / 2;
    vertices.push([cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)]);
  }
  return vertices;
}

// Highest tier the subtotal qualifies for, or null below the first one.
export function tierFor(subtotal, tiers = SPEND_TIERS) {
  let match = null;
  for (const tier of tiers) if (subtotal >= tier.minSpend) match = tier;
  return match;
}

// Subtotal, tier discount and total, worked out in cents so nothing drifts.
export function orderTotals(subtotal, tiers = SPEND_TIERS) {
  const tier = tierFor(subtotal, tiers);
  const subtotalCents = toCents(subtotal);
  const discountCents = tier ? Math.round(subtotalCents * tier.rate) : 0;
  return {
    subtotal: fromCents(subtotalCents),
    tier,
    discount: fromCents(discountCents),
    total: fromCents(subtotalCents - discountCents)
  };
}

export class EcommerceStoreConfettiCannon {
  constructor({
    context = null,
    width = 800,
    height = 600,
    gravity = 1000,
    flutter = 45,
    maxParticles = 900,
    random = Math.random,
    requestFrame = globalThis.requestAnimationFrame?.bind(globalThis),
    cancelFrame = globalThis.cancelAnimationFrame?.bind(globalThis)
  } = {}) {
    this.context = context;
    this.width = width;
    this.height = height;
    this.gravity = gravity;
    this.flutter = flutter;
    this.maxParticles = maxParticles;
    this.random = random;
    this.requestFrame = requestFrame;
    this.cancelFrame = cancelFrame;
    this.particles = [];
    this.frameHandle = null;
    this.previousTime = null;
  }

  get isAnimating() {
    return this.frameHandle !== null;
  }

  setSize(width, height) {
    this.width = width;
    this.height = height;
  }

  // Launches `count` pieces from (originX, originY) in a cone of `spread` degrees around `angle`
  // (canvas y points down, so -90 is straight up). Returns how many pieces were added.
  fireBurst(originX, originY, options = {}) {
    if (!Number.isFinite(originX) || !Number.isFinite(originY)) {
      throw new TypeError('fireBurst needs a numeric originX and originY.');
    }
    const count = Math.round(Math.min(MAX_BURST, Math.max(1, numberOr(options.count, 140))));
    const shape = CONFETTI_SHAPES.includes(options.shape) ? options.shape : 'mixed';
    const angle = numberOr(options.angle, -90);
    const spread = Math.min(360, Math.max(0, numberOr(options.spread, 60)));
    const speed = Math.max(0, numberOr(options.speed, 1100));
    const palette = Array.isArray(options.colors) && options.colors.length ? options.colors : STORE_COLORS;

    for (let i = 0; i < count; i += 1) {
      // A mixed burst cycles through the shapes, so even a small one shows all three.
      const kind = shape === 'mixed' ? CONFETTI_SHAPES[i % CONFETTI_SHAPES.length] : shape;
      const heading = ((angle + (this.random() - 0.5) * spread) * Math.PI) / 180;
      const launch = speed * (0.5 + this.random() * 0.5);
      this.particles.push({
        shape: kind,
        x: originX,
        y: originY,
        vx: Math.cos(heading) * launch,
        vy: Math.sin(heading) * launch,
        drag: SHAPE_DRAG[kind],
        color: palette[Math.floor(this.random() * palette.length) % palette.length],
        size: 7 + this.random() * 6,
        rotation: this.random() * Math.PI * 2,
        spin: (this.random() - 0.5) * 10,
        tilt: this.random() * Math.PI * 2,
        tiltSpeed: 5 + this.random() * 5,
        age: 0,
        lifetime: 3.2 + this.random() * 1.4
      });
    }

    // Over the cap the oldest pieces go first; they are the closest to fading out anyway.
    const extra = this.particles.length - this.maxParticles;
    if (extra > 0) this.particles.splice(0, extra);
    return count;
  }

  // Moves every piece on by `delta` seconds and drops finished ones. Returns the live count.
  // Long frames (a tab coming back from the background) are capped so nothing teleports.
  updatePhysics(delta) {
    const dt = Math.min(MAX_DELTA, Number(delta));
    if (!(dt > 0)) return this.particles.length;

    const alive = [];
    for (const p of this.particles) {
      p.vy += this.gravity * dt;
      // Strips sway sideways while they flip, which is what makes them read as paper.
      if (p.shape === 'rectangle') p.vx += Math.cos(p.tilt) * this.flutter * dt;
      // Semi-implicit quadratic drag: stable at any step and settles at a real terminal speed.
      const damping = 1 / (1 + p.drag * Math.hypot(p.vx, p.vy) * dt);
      p.vx *= damping;
      p.vy *= damping;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rotation += p.spin * dt;
      p.tilt += p.tiltSpeed * dt;
      p.age += dt;

      const gone = p.y - p.size > this.height || p.x < -p.size * 3 || p.x > this.width + p.size * 3;
      if (p.age < p.lifetime && !gone) alive.push(p);
    }
    this.particles = alive;
    return alive.length;
  }

  draw() {
    const ctx = this.context;
    if (!ctx) return;
    ctx.clearRect(0, 0, this.width, this.height);
    for (const p of this.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, (p.lifetime - p.age) / FADE_SECONDS));
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      if (p.shape === 'rectangle') {
        // Squashing the height by cos(tilt) makes the strip look like it is turning over.
        const flip = Math.cos(p.tilt);
        ctx.rect(-p.size / 2, -p.size * 0.3 * flip, p.size, p.size * 0.6 * flip);
      } else if (p.shape === 'circle') {
        ctx.arc(0, 0, p.size / 2.5, 0, Math.PI * 2);
      } else {
        starVertices(0, 0, p.size / 1.7, p.size / 4).forEach(([x, y], index) => (index === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
        ctx.closePath();
      }
      ctx.fill();
      ctx.restore();
    }
  }

  // Starts the animation loop. It stops on its own once the last piece is gone.
  start() {
    if (this.isAnimating || typeof this.requestFrame !== 'function') return false;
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

  // Removes every piece, stops the loop and wipes the canvas.
  clearCanvas() {
    if (this.frameHandle !== null && typeof this.cancelFrame === 'function') this.cancelFrame(this.frameHandle);
    this.frameHandle = null;
    this.particles = [];
    this.context?.clearRect(0, 0, this.width, this.height);
  }
}

// Demo cart that dispatches TIER_EVENT when the subtotal crosses a spend tier and ORDER_EVENT
// when the order is placed. Any other script can trigger a celebration by dispatching them too.
export class EcommerceStoreRewardCart {
  constructor({ tiers = SPEND_TIERS, target = null } = {}) {
    this.tiers = [...tiers].sort((a, b) => a.minSpend - b.minSpend);
    this.target = target;
    this.lines = new Map();
    this.unlocked = new Set();
  }

  get subtotal() {
    let cents = 0;
    for (const line of this.lines.values()) cents += toCents(line.price) * line.qty;
    return fromCents(cents);
  }

  get itemCount() {
    let count = 0;
    for (const line of this.lines.values()) count += line.qty;
    return count;
  }

  emit(type, detail) {
    if (this.target && typeof CustomEvent === 'function') this.target.dispatchEvent(new CustomEvent(type, { detail }));
  }

  // Adds one unit and returns the tiers this pushed the cart into, lowest first.
  addItem(product) {
    const price = Number(product?.price);
    if (!product?.id || !Number.isFinite(price) || price < 0) throw new TypeError('addItem needs a product with an id and a price.');
    const line = this.lines.get(product.id) ?? { id: product.id, name: product.name ?? product.id, price, qty: 0 };
    line.qty += 1;
    this.lines.set(product.id, line);

    const subtotal = this.subtotal;
    const crossed = this.tiers.filter((tier) => subtotal >= tier.minSpend && !this.unlocked.has(tier.id));
    crossed.forEach((tier) => this.unlocked.add(tier.id));
    if (crossed.length) this.emit(TIER_EVENT, { tier: crossed.at(-1), crossed, subtotal });
    return crossed;
  }

  // An emptied cart starts again from no tier, so the tiers can be unlocked (and celebrated) again.
  empty() {
    this.lines.clear();
    this.unlocked.clear();
  }

  // Returns the order summary and empties the cart, or null when there is nothing to order.
  placeOrder() {
    if (!this.itemCount) return null;
    const order = { items: this.itemCount, lines: [...this.lines.values()].map((line) => ({ ...line })), ...orderTotals(this.subtotal, this.tiers) };
    this.empty();
    this.emit(ORDER_EVENT, order);
    return order;
  }
}

function initConfettiPage() {
  const $ = (id) => document.getElementById(id);
  const canvas = $('confettiCanvas');
  if (!canvas) return;
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const cannon = new EcommerceStoreConfettiCannon({ context: canvas.getContext('2d') });
  const cart = new EcommerceStoreRewardCart({ target: document });
  const topTier = SPEND_TIERS.at(-1);
  const dialog = $('orderDialog');
  const say = (text) => {
    $('celebrationStatus').textContent = text;
  };

  const fitCanvas = () => {
    const scale = window.devicePixelRatio || 1;
    canvas.width = Math.round(window.innerWidth * scale);
    canvas.height = Math.round(window.innerHeight * scale);
    cannon.context.setTransform(scale, 0, 0, scale, 0, 0);
    cannon.setSize(window.innerWidth, window.innerHeight);
  };

  const syncMotion = () => {
    $('motionNote').hidden = !motion.matches;
    if (motion.matches) cannon.clearCanvas();
  };

  // Every burst goes through here, so reduced motion is handled in one place.
  const launch = (bursts) => {
    if (motion.matches) return false;
    const base = { count: Number($('particleCount').value), shape: $('shapeSelect').value };
    bursts.forEach(([x, y, extra]) => cannon.fireBurst(x, y, { ...base, ...extra }));
    cannon.start();
    return true;
  };

  const topCentre = (element) => {
    const box = element.getBoundingClientRect();
    return [box.left + box.width / 2, box.top];
  };

  const fromBothCorners = (burst) => [
    [0, window.innerHeight, { ...burst, angle: -60 }],
    [window.innerWidth, window.innerHeight, { ...burst, angle: -120 }]
  ];

  const renderCart = () => {
    const subtotal = cart.subtotal;
    const { tier, discount, total } = orderTotals(subtotal);
    $('spendProgress').value = Math.min(subtotal, topTier.minSpend);
    $('spendProgressText').textContent = subtotal >= topTier.minSpend
      ? `${formatMoney(subtotal)}, top tier reached`
      : `${formatMoney(subtotal)} of ${formatMoney(topTier.minSpend)}`;
    if (!cart.itemCount) {
      $('cartSummary').textContent = 'Cart is empty.';
    } else {
      const items = `${cart.itemCount} ${cart.itemCount === 1 ? 'item' : 'items'}`;
      const saving = tier ? `, ${tier.name} saves ${formatMoney(discount)}, total ${formatMoney(total)}` : `, ${formatMoney(SPEND_TIERS[0].minSpend - subtotal)} more to reach ${SPEND_TIERS[0].name}`;
      $('cartSummary').textContent = `${items}${saving}.`;
    }
    document.querySelectorAll('[data-tier]').forEach((item) => {
      const reached = cart.unlocked.has(item.dataset.tier);
      item.classList.toggle('is-reached', reached);
      item.querySelector('.milestone-state').textContent = reached ? 'Unlocked' : 'Locked';
    });
    $('placeOrder').disabled = !cart.itemCount;
    $('emptyCart').disabled = !cart.itemCount;
  };

  $('productList').replaceChildren(...DEMO_PRODUCTS.map((product) => {
    const item = document.createElement('li');
    const name = document.createElement('span');
    name.className = 'product-name';
    name.textContent = product.name;
    const price = document.createElement('span');
    price.className = 'product-price';
    price.textContent = formatMoney(product.price);
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'btn btn-add';
    add.textContent = 'Add';
    add.setAttribute('aria-label', `Add ${product.name}, ${formatMoney(product.price)}, to the demo cart`);
    add.addEventListener('click', () => {
      const crossed = cart.addItem(product);
      renderCart();
      if (!crossed.length) say(`${product.name} added. Subtotal ${formatMoney(cart.subtotal)}.`);
    });
    item.append(name, price, add);
    return item;
  }));

  // The canvas sits inside the modal while it is open, so the confetti draws above the backdrop.
  const openOrder = (order) => {
    $('orderText').textContent = `${order.items} ${order.items === 1 ? 'item' : 'items'} on the way. ${order.tier ? `${order.tier.name} discount applied.` : 'No spend tier this time.'}`;
    const rows = [['Subtotal', formatMoney(order.subtotal)], ['Tier discount', order.discount ? `-${formatMoney(order.discount)}` : formatMoney(0)], ['Total', formatMoney(order.total)]];
    $('orderTotals').replaceChildren(...rows.map(([label, value]) => {
      const row = document.createElement('div');
      const dt = document.createElement('dt');
      dt.textContent = label;
      const dd = document.createElement('dd');
      dd.textContent = value;
      row.append(dt, dd);
      return row;
    }));
    dialog.append(canvas);
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    $('celebrateAgain').focus();
  };

  dialog.addEventListener('close', () => {
    document.body.prepend(canvas);
    // The cart is empty now, so "Place demo order" is disabled; start the next order from the first Add.
    $('productList').querySelector('button')?.focus();
  });

  document.addEventListener(TIER_EVENT, (event) => {
    const { tier, subtotal } = event.detail || {};
    if (!tier) return;
    say(`${tier.name} unlocked at ${formatMoney(subtotal)}: ${Math.round(tier.rate * 100)}% off this order.`);
    const [x, y] = topCentre($('spendProgress'));
    launch([[x, y, tier.burst]]);
  });

  document.addEventListener(ORDER_EVENT, (event) => {
    const order = event.detail;
    if (!order) return;
    say(`Demo order placed: ${formatMoney(order.total)}.`);
    openOrder(order);
    launch(fromBothCorners(topTier.burst));
  });

  $('particleCount').addEventListener('input', () => {
    $('particleCountValue').textContent = $('particleCount').value;
  });

  $('fireConfetti').addEventListener('click', () => {
    const [x, y] = topCentre($('fireConfetti'));
    say(launch([[x, y, {}]]) ? 'Confetti fired.' : 'Reduced motion is on, so no confetti was fired.');
  });

  $('clearConfetti').addEventListener('click', () => {
    cannon.clearCanvas();
    say('Confetti cleared.');
  });

  $('placeOrder').addEventListener('click', () => {
    cart.placeOrder();
    renderCart();
  });

  $('emptyCart').addEventListener('click', () => {
    cart.empty();
    renderCart();
    say('Cart emptied. Tiers are locked again.');
    $('productList').querySelector('button')?.focus();
  });

  $('celebrateAgain').addEventListener('click', () => {
    launch(fromBothCorners(topTier.burst));
  });

  $('closeOrder').addEventListener('click', () => dialog.close());

  window.addEventListener('resize', fitCanvas);
  motion.addEventListener('change', syncMotion);
  fitCanvas();
  syncMotion();
  renderCart();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initConfettiPage);
  else initConfettiPage();
}

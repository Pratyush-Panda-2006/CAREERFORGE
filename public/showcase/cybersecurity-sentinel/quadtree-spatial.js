export class CybersecuritySentinelQuadtree {
  constructor(boundary = { x: 0, y: 0, w: 400, h: 260 }, capacity = 4) {
    this.boundary = boundary;
    this.capacity = capacity;
    this.points = [];
    this.divided = false;
    this.nw = null; this.ne = null; this.sw = null; this.se = null;
  }
  #contains(b, p) {
    return p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;
  }
  #intersects(a, b) {
    return !(b.x > a.x + a.w || b.x + b.w < a.x || b.y > a.y + a.h || b.y + b.h < a.y);
  }
  subdivide() {
    if (this.divided) return;
    const { x, y, w, h } = this.boundary;
    const hw = w / 2; const hh = h / 2;
    this.nw = new CybersecuritySentinelQuadtree({ x, y, w: hw, h: hh }, this.capacity);
    this.ne = new CybersecuritySentinelQuadtree({ x: x + hw, y, w: hw, h: hh }, this.capacity);
    this.sw = new CybersecuritySentinelQuadtree({ x, y: y + hh, w: hw, h: hh }, this.capacity);
    this.se = new CybersecuritySentinelQuadtree({ x: x + hw, y: y + hh, w: hw, h: hh }, this.capacity);
    this.divided = true;
  }
  insert(point) {
    if (!point || !this.#contains(this.boundary, point)) return false;
    if (this.points.length < this.capacity && !this.divided) {
      this.points.push(point);
      return true;
    }
    if (!this.divided) this.subdivide();
    return this.nw.insert(point) || this.ne.insert(point) || this.sw.insert(point) || this.se.insert(point);
  }
  queryRange(rect, found = []) {
    if (!this.#intersects(this.boundary, rect)) return found;
    for (const p of this.points) {
      if (this.#contains(rect, p)) found.push(p);
    }
    if (this.divided) {
      this.nw.queryRange(rect, found);
      this.ne.queryRange(rect, found);
      this.sw.queryRange(rect, found);
      this.se.queryRange(rect, found);
    }
    return found;
  }
  queryRadius(cx, cy, r) {
    const candidates = this.queryRange({ x: cx - r, y: cy - r, w: r * 2, h: r * 2 });
    const r2 = r * r;
    return candidates.filter((p) => (p.x - cx) ** 2 + (p.y - cy) ** 2 <= r2);
  }
}
if (typeof document !== 'undefined') {
  const qt = new CybersecuritySentinelQuadtree({ x: 0, y: 0, w: 400, h: 260 }, 4);
  [[80,60],[120,90],[210,130],[220,140],[310,200]].forEach(([x,y]) => qt.insert({ x, y }));
  const canvas = document.getElementById('qt-canvas'); const ctx = canvas.getContext('2d');
  const out = document.getElementById('qt-out'); const status = document.getElementById('qt-status');
  const drawNode = (node) => {
    ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.strokeRect(node.boundary.x, node.boundary.y, node.boundary.w, node.boundary.h);
    ctx.fillStyle = '#38bdf8';
    for (const p of node.points) { ctx.beginPath(); ctx.arc(p.x, p.y, 3, 0, Math.PI * 2); ctx.fill(); }
    if (node.divided) { drawNode(node.nw); drawNode(node.ne); drawNode(node.sw); drawNode(node.se); }
  };
  const render = () => { ctx.clearRect(0, 0, 400, 260); drawNode(qt); };
  canvas.addEventListener('click', (ev) => {
    const r = canvas.getBoundingClientRect();
    qt.insert({ x: ((ev.clientX - r.left) / r.width) * 400, y: ((ev.clientY - r.top) / r.height) * 260 });
    render(); status.textContent = 'Inserted point';
  });
  document.getElementById('qrect-btn').addEventListener('click', () => { out.textContent = JSON.stringify(qt.queryRange({ x: 100, y: 50, w: 150, h: 120 })); });
  document.getElementById('qrad-btn').addEventListener('click', () => { out.textContent = JSON.stringify(qt.queryRadius(200, 130, 80)); });
  render();
}
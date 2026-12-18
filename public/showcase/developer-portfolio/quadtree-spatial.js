export class DeveloperPortfolioQuadtree {
  constructor(boundary = { x: 0, y: 0, w: 400, h: 260 }, capacity = 4) {
    this.boundary = boundary; this.capacity = capacity; this.points = []; this.divided = false;
    this.nw = null; this.ne = null; this.sw = null; this.se = null;
  }
  #contains(b, p) { return p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h; }
  #intersects(a, b) { return !(b.x > a.x + a.w || b.x + b.w < a.x || b.y > a.y + a.h || b.y + b.h < a.y); }
  subdivide() {
    if (this.divided) return;
    const { x, y, w, h } = this.boundary; const hw = w / 2; const hh = h / 2;
    this.nw = new DeveloperPortfolioQuadtree({ x, y, w: hw, h: hh }, this.capacity); this.ne = new DeveloperPortfolioQuadtree({ x: x + hw, y, w: hw, h: hh }, this.capacity);
    this.sw = new DeveloperPortfolioQuadtree({ x, y: y + hh, w: hw, h: hh }, this.capacity); this.se = new DeveloperPortfolioQuadtree({ x: x + hw, y: y + hh, w: hw, h: hh }, this.capacity);
    this.divided = true;
  }
  insert(point) {
    if (!point || !this.#contains(this.boundary, point)) return false;
    if (this.points.length < this.capacity && !this.divided) { this.points.push(point); return true; }
    if (!this.divided) this.subdivide();
    return this.nw.insert(point) || this.ne.insert(point) || this.sw.insert(point) || this.se.insert(point);
  }
  queryRange(rect, found = []) {
    if (!this.#intersects(this.boundary, rect)) return found;
    for (const p of this.points) if (this.#contains(rect, p)) found.push(p);
    if (this.divided) { this.nw.queryRange(rect, found); this.ne.queryRange(rect, found); this.sw.queryRange(rect, found); this.se.queryRange(rect, found); }
    return found;
  }
  queryRadius(cx, cy, r) { const r2 = r * r; return this.queryRange({ x: cx - r, y: cy - r, w: r * 2, h: r * 2 }).filter((p) => (p.x - cx) ** 2 + (p.y - cy) ** 2 <= r2); }
}
if (typeof document !== 'undefined') {
  const qt = new DeveloperPortfolioQuadtree(); [[80,60],[120,90],[210,130]].forEach(([x,y]) => qt.insert({ x, y }));
  document.getElementById('qt-status').textContent = `Points: ${qt.queryRange({ x:0, y:0, w:400, h:260 }).length}`;
}
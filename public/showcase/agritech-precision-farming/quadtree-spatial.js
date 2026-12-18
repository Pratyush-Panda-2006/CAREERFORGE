export class AgritechPrecisionFarmingQuadtree {
  constructor(boundary = { x: 0, y: 0, w: 100, h: 100 }, capacity = 4) {
    this.boundary = boundary;
    this.capacity = capacity;
    this.points = [];
    this.divided = false;
    this.nw = null;
    this.ne = null;
    this.sw = null;
    this.se = null;
  }

  #contains(rect, pt) {
    return pt.x >= rect.x && pt.x <= rect.x + rect.w && pt.y >= rect.y && pt.y <= rect.y + rect.h;
  }

  #intersects(a, b) {
    return !(b.x > a.x + a.w || b.x + b.w < a.x || b.y > a.y + a.h || b.y + b.h < a.y);
  }

  subdivide() {
    const { x, y, w, h } = this.boundary;
    const hw = w / 2;
    const hh = h / 2;
    this.nw = new AgritechPrecisionFarmingQuadtree({ x, y, w: hw, h: hh }, this.capacity);
    this.ne = new AgritechPrecisionFarmingQuadtree({ x: x + hw, y, w: hw, h: hh }, this.capacity);
    this.sw = new AgritechPrecisionFarmingQuadtree({ x, y: y + hh, w: hw, h: hh }, this.capacity);
    this.se = new AgritechPrecisionFarmingQuadtree({ x: x + hw, y: y + hh, w: hw, h: hh }, this.capacity);
    this.divided = true;
  }

  insert(point) {
    if (!this.#contains(this.boundary, point)) return false;
    if (this.points.length < this.capacity && !this.divided) {
      this.points.push(point);
      return true;
    }
    if (!this.divided) this.subdivide();
    return (
      this.nw.insert(point) ||
      this.ne.insert(point) ||
      this.sw.insert(point) ||
      this.se.insert(point)
    );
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
    const rSq = r * r;
    return candidates.filter((p) => (p.x - cx) ** 2 + (p.y - cy) ** 2 <= rSq);
  }
}

if (typeof document !== 'undefined') {
  const qt = new AgritechPrecisionFarmingQuadtree({ x: 0, y: 0, w: 200, h: 200 }, 2);
  [{ x: 10, y: 20 }, { x: 40, y: 50 }, { x: 150, y: 150 }].forEach((p) => qt.insert(p));
  document.getElementById('qt-stage').textContent = `Points in [0..60, 0..60]: ${qt.queryRange({ x: 0, y: 0, w: 60, h: 60 }).length}`;
}

export class AgritechPrecisionFarmingAhoCorasick {
  constructor() {
    this.root = { next: new Map(), fail: null, out: [] };
    this.built = false;
  }

  addPattern(pattern) {
    const p = String(pattern);
    if (!p) return false;
    let node = this.root;
    for (const ch of p) {
      if (!node.next.has(ch)) {
        node.next.set(ch, { next: new Map(), fail: null, out: [] });
      }
      node = node.next.get(ch);
    }
    if (!node.out.includes(p)) node.out.push(p);
    this.built = false;
    return true;
  }

  buildFailureLinks() {
    const queue = [];
    this.root.fail = this.root;
    for (const child of this.root.next.values()) {
      child.fail = this.root;
      queue.push(child);
    }
    while (queue.length > 0) {
      const curr = queue.shift();
      for (const [ch, child] of curr.next.entries()) {
        let f = curr.fail;
        while (f !== this.root && !f.next.has(ch)) {
          f = f.fail;
        }
        child.fail = f.next.get(ch) || this.root;
        child.out = [...child.out, ...child.fail.out];
        queue.push(child);
      }
    }
    this.built = true;
  }

  search(text) {
    if (!this.built) this.buildFailureLinks();
    const s = String(text);
    const matches = [];
    let node = this.root;
    for (let i = 0; i < s.length; i += 1) {
      const ch = s[i];
      while (node !== this.root && !node.next.has(ch)) {
        node = node.fail;
      }
      node = node.next.get(ch) || this.root;
      for (const pattern of node.out) {
        matches.push({ pattern, index: i - pattern.length + 1 });
      }
    }
    return matches;
  }
}

if (typeof document !== 'undefined') {
  const ac = new AgritechPrecisionFarmingAhoCorasick();
  ['he', 'she', 'hers', 'his'].forEach((p) => ac.addPattern(p));
  ac.buildFailureLinks();
  const hits = ac.search('ahishers');
  document.getElementById('ac-stage').textContent = hits.map((h) => `${h.pattern}@${h.index}`).join(', ');
}

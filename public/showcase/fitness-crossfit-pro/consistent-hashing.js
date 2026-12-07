// Consistent hashing ring with virtual nodes for Fitness Crossfit Pro.
// The engine (hash + ring) is pure and has no DOM access, so it can be unit tested
// with `node --test`. The visualizer at the bottom only runs when a document exists.

const UINT32 = 0x100000000;

/** 32-bit FNV-1a over the UTF-16 code units of a string. */
export function fnv1a32(str) {
  let h = 0x811c9dc5;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** MurmurHash3 32-bit finalizer. Spreads the weak low-entropy output of FNV for similar strings. */
export function fmix32(h) {
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Stable 32-bit ring position for any string: FNV-1a followed by the Murmur3 finalizer. */
export function hash32(str) {
  return fmix32(fnv1a32(str));
}

/** Small seeded PRNG (mulberry32) so tests and the demo get reproducible key sets. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / UINT32;
  };
}

/** Deterministic list of synthetic member/session keys. */
export function generateKeys(count, seed = 1) {
  const rand = mulberry32(seed);
  const keys = new Array(count);
  for (let i = 0; i < count; i++) {
    keys[i] = 'athlete:' + Math.floor(rand() * UINT32).toString(36) + ':' + i;
  }
  return keys;
}

export class FitnessCrossfitProHashRing {
  constructor(options = {}) {
    const { defaultVnodes = 100 } = options;
    this.#assertVnodes(defaultVnodes);
    this.defaultVnodes = defaultVnodes;
    this.nodes = new Map(); // nodeId -> vnode count
    this.points = []; // sorted [{ hash, nodeId, index }]
  }

  #assertVnodes(v) {
    if (!Number.isInteger(v) || v < 1) {
      throw new RangeError('Virtual node count must be a positive integer');
    }
  }

  get size() {
    return this.nodes.size;
  }

  hasNode(nodeId) {
    return this.nodes.has(String(nodeId));
  }

  getNodeIds() {
    return [...this.nodes.keys()];
  }

  /** Place a physical node on the ring as `vnodes` virtual points. Returns the new point count. */
  addNode(nodeId, vnodes = this.defaultVnodes) {
    if (typeof nodeId !== 'string' && typeof nodeId !== 'number') {
      throw new TypeError('nodeId must be a string or number');
    }
    const id = String(nodeId);
    if (id.length === 0) throw new TypeError('nodeId must not be empty');
    this.#assertVnodes(vnodes);
    if (this.nodes.has(id)) throw new Error('Node already exists: ' + id);
    this.nodes.set(id, vnodes);
    for (let i = 0; i < vnodes; i++) {
      this.points.push({ hash: hash32(id + '#' + i), nodeId: id, index: i });
    }
    this.points.sort(FitnessCrossfitProHashRing.#compare);
    return vnodes;
  }

  /** Remove a node and all of its virtual points. Returns false when the node is unknown. */
  removeNode(nodeId) {
    const id = String(nodeId);
    if (!this.nodes.delete(id)) return false;
    this.points = this.points.filter((p) => p.nodeId !== id);
    return true;
  }

  static #compare(a, b) {
    if (a.hash !== b.hash) return a.hash - b.hash;
    if (a.nodeId !== b.nodeId) return a.nodeId < b.nodeId ? -1 : 1;
    return a.index - b.index;
  }

  /** Index of the first point with hash >= target, wrapping to 0 past the end (binary search). */
  #successorIndex(target) {
    const pts = this.points;
    let lo = 0;
    let hi = pts.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (pts[mid].hash < target) lo = mid + 1;
      else hi = mid;
    }
    return lo === pts.length ? 0 : lo;
  }

  /** Node that owns `key`, or null when the ring is empty. */
  getNodeForKey(key) {
    if (this.points.length === 0) return null;
    return this.points[this.#successorIndex(hash32(key))].nodeId;
  }

  /** The point that owns `key` (hash, nodeId, index), or null. Used by the visualizer. */
  locate(key) {
    if (this.points.length === 0) return null;
    return this.points[this.#successorIndex(hash32(key))];
  }

  /** Up to `count` distinct physical nodes walking clockwise from the key: primary first, then replicas. */
  getNodesForKey(key, count = 1) {
    if (!Number.isInteger(count) || count < 1) {
      throw new RangeError('Replica count must be a positive integer');
    }
    if (this.points.length === 0) return [];
    const wanted = Math.min(count, this.nodes.size);
    const out = [];
    const seen = new Set();
    const start = this.#successorIndex(hash32(key));
    for (let step = 0; step < this.points.length && out.length < wanted; step++) {
      const id = this.points[(start + step) % this.points.length].nodeId;
      if (!seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
    return out;
  }

  /** Per-node key counts and balance statistics for the given keys. */
  measureDistribution(keys) {
    const list = Array.from(keys);
    const counts = new Map();
    for (const id of this.nodes.keys()) counts.set(id, 0);
    let assigned = 0;
    for (const k of list) {
      const id = this.getNodeForKey(k);
      if (id !== null) {
        counts.set(id, counts.get(id) + 1);
        assigned++;
      }
    }
    const n = this.nodes.size;
    const mean = n === 0 ? 0 : assigned / n;
    const perNode = [...counts].map(([nodeId, count]) => ({
      nodeId,
      vnodes: this.nodes.get(nodeId),
      count,
      share: assigned === 0 ? 0 : count / assigned,
    }));
    let variance = 0;
    for (const p of perNode) variance += (p.count - mean) ** 2;
    const stdDev = n === 0 ? 0 : Math.sqrt(variance / n);
    const max = perNode.reduce((m, p) => Math.max(m, p.count), 0);
    const min = perNode.length ? perNode.reduce((m, p) => Math.min(m, p.count), Infinity) : 0;
    return {
      total: list.length,
      assigned,
      nodeCount: n,
      idealShare: n === 0 ? 0 : 1 / n,
      mean,
      stdDev,
      coefficientOfVariation: mean === 0 ? 0 : stdDev / mean,
      maxOverMean: mean === 0 ? 0 : max / mean,
      minOverMean: mean === 0 ? 0 : min / mean,
      perNode,
    };
  }

  /** Map of key -> owning node for the given keys. */
  snapshot(keys) {
    const map = new Map();
    for (const k of keys) map.set(k, this.getNodeForKey(k));
    return map;
  }

  /** Independent copy of the ring (same nodes, same points). */
  clone() {
    const copy = new FitnessCrossfitProHashRing({ defaultVnodes: this.defaultVnodes });
    copy.nodes = new Map(this.nodes);
    copy.points = this.points.map((p) => ({ ...p }));
    return copy;
  }

  /** Compare two snapshots: how many keys changed owner, and where they went. */
  static diffSnapshots(before, after) {
    let moved = 0;
    const flows = new Map();
    for (const [key, from] of before) {
      const to = after.get(key);
      if (from !== to) {
        moved++;
        const label = (from === null ? '(none)' : from) + ' -> ' + (to === null ? '(none)' : to);
        flows.set(label, (flows.get(label) || 0) + 1);
      }
    }
    const total = before.size;
    return {
      total,
      moved,
      movedFraction: total === 0 ? 0 : moved / total,
      flows: Object.fromEntries(flows),
    };
  }

  /**
   * Measure key remapping caused by adding a node, without changing this ring.
   * `idealFraction` is 1/(N+1): the minimum that must move for a perfectly even split.
   */
  measureAddNode(nodeId, vnodes, keys) {
    const list = Array.from(keys);
    const next = this.clone();
    next.addNode(nodeId, vnodes);
    const diff = FitnessCrossfitProHashRing.diffSnapshots(this.snapshot(list), next.snapshot(list));
    return { ...diff, idealFraction: 1 / next.size };
  }

  /** Measure key remapping caused by removing a node, without changing this ring. */
  measureRemoveNode(nodeId, keys) {
    const list = Array.from(keys);
    const next = this.clone();
    if (!next.removeNode(nodeId)) throw new Error('Unknown node: ' + nodeId);
    const diff = FitnessCrossfitProHashRing.diffSnapshots(this.snapshot(list), next.snapshot(list));
    return { ...diff, idealFraction: 1 / this.size };
  }
}

// ---------------------------------------------------------------------------
// Visualizer (browser only)
// ---------------------------------------------------------------------------

const NODE_COLORS = ['#f97316', '#38bdf8', '#a3e635', '#e879f9', '#facc15', '#2dd4bf', '#fb7185', '#a78bfa', '#4ade80', '#60a5fa'];
const DEMO_KEYS = 4000;
const SAMPLE_KEYS = 160;
const SVG_NS = 'http://www.w3.org/2000/svg';
const CENTER = 200;
const RADIUS = 160;

function initVisualizer() {
  const $ = (id) => document.getElementById(id);
  const ring = new FitnessCrossfitProHashRing();
  const keys = generateKeys(DEMO_KEYS, 2026);
  const sampleKeys = keys.slice(0, SAMPLE_KEYS);
  const colors = new Map();
  let nextNodeNumber = 1;
  let lastChange = null;
  let lookupKey = '';

  const els = {
    svg: $('ring-svg'),
    nodeName: $('node-name'),
    addBtn: $('add-node'),
    slider: $('vnode-slider'),
    sliderOut: $('vnode-value'),
    rebuild: $('rebuild-all'),
    reset: $('reset-ring'),
    status: $('status'),
    tbody: $('dist-body'),
    badge: $('migration-badge'),
    badgeNote: $('migration-note'),
    stats: $('balance-stats'),
    lookupInput: $('lookup-key'),
    lookupResult: $('lookup-result'),
    replicas: $('replica-count'),
    legend: $('legend'),
  };

  function colorFor(id) {
    if (!colors.has(id)) colors.set(id, NODE_COLORS[colors.size % NODE_COLORS.length]);
    return colors.get(id);
  }

  function polar(hash, r) {
    const angle = (hash / UINT32) * Math.PI * 2 - Math.PI / 2;
    return [CENTER + r * Math.cos(angle), CENTER + r * Math.sin(angle)];
  }

  function el(name, attrs) {
    const node = document.createElementNS(SVG_NS, name);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    return node;
  }

  function say(message) {
    els.status.textContent = message;
  }

  function pct(x, digits = 1) {
    return (x * 100).toFixed(digits) + '%';
  }

  function drawRing() {
    const svg = els.svg;
    svg.textContent = '';
    svg.appendChild(el('circle', { class: 'ring-track', cx: CENTER, cy: CENTER, r: RADIUS }));
    // Virtual node ticks, colored by owner.
    for (const p of ring.points) {
      const [x1, y1] = polar(p.hash, RADIUS - 7);
      const [x2, y2] = polar(p.hash, RADIUS + 7);
      svg.appendChild(el('line', { class: 'vnode-tick', x1, y1, x2, y2, stroke: colorFor(p.nodeId) }));
    }
    // Sample keys inside the ring, colored by the node that owns them.
    for (const k of sampleKeys) {
      const owner = ring.getNodeForKey(k);
      if (owner === null) break;
      const [cx, cy] = polar(hash32(k), RADIUS - 22);
      svg.appendChild(el('circle', { class: 'key-dot', cx, cy, r: 2.2, fill: colorFor(owner) }));
    }
    // Lookup: key marker, clockwise arc to the owning virtual node.
    if (lookupKey && ring.size > 0) {
      const kh = hash32(lookupKey);
      const owner = ring.locate(lookupKey);
      const [kx, ky] = polar(kh, RADIUS - 22);
      const [ox, oy] = polar(owner.hash, RADIUS);
      const sweep = (owner.hash - kh + UINT32) % UINT32;
      const large = sweep > UINT32 / 2 ? 1 : 0;
      const [ax, ay] = polar(kh, RADIUS);
      svg.appendChild(el('path', {
        class: 'lookup-arc',
        d: 'M ' + ax + ' ' + ay + ' A ' + RADIUS + ' ' + RADIUS + ' 0 ' + large + ' 1 ' + ox + ' ' + oy,
      }));
      svg.appendChild(el('circle', { class: 'lookup-key', cx: kx, cy: ky, r: 5 }));
      svg.appendChild(el('circle', { class: 'lookup-owner', cx: ox, cy: oy, r: 7, stroke: colorFor(owner.nodeId) }));
    }
    const label = el('text', { class: 'ring-label', x: CENTER, y: CENTER - 4, 'text-anchor': 'middle' });
    label.textContent = ring.size + (ring.size === 1 ? ' node' : ' nodes');
    const sub = el('text', { class: 'ring-sub', x: CENTER, y: CENTER + 16, 'text-anchor': 'middle' });
    sub.textContent = ring.points.length + ' virtual points';
    svg.appendChild(label);
    svg.appendChild(sub);
  }

  function swatch(id) {
    const s = document.createElement('span');
    s.className = 'swatch';
    s.style.background = colorFor(id);
    s.setAttribute('aria-hidden', 'true');
    return s;
  }

  function renderTable() {
    const dist = ring.measureDistribution(keys);
    els.tbody.textContent = '';
    if (ring.size === 0) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 5;
      td.className = 'empty';
      td.textContent = 'The ring is empty. Add a node to start routing keys.';
      tr.appendChild(td);
      els.tbody.appendChild(tr);
    }
    for (const p of dist.perNode) {
      const tr = document.createElement('tr');
      const nameCell = document.createElement('th');
      nameCell.scope = 'row';
      nameCell.append(swatch(p.nodeId), document.createTextNode(p.nodeId));
      const vCell = document.createElement('td');
      vCell.textContent = String(p.vnodes);
      const kCell = document.createElement('td');
      kCell.textContent = p.count.toLocaleString('en-US');
      const sCell = document.createElement('td');
      const bar = document.createElement('div');
      bar.className = 'bar';
      bar.setAttribute('role', 'img');
      bar.setAttribute('aria-label', p.nodeId + ' owns ' + pct(p.share) + ' of keys, ideal ' + pct(dist.idealShare));
      const fill = document.createElement('div');
      fill.className = 'bar-fill';
      fill.style.width = Math.min(100, p.share * 100 * 2) + '%';
      fill.style.background = colorFor(p.nodeId);
      bar.appendChild(fill);
      const num = document.createElement('span');
      num.className = 'bar-num';
      num.textContent = pct(p.share);
      sCell.append(bar, num);
      const act = document.createElement('td');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-danger';
      btn.textContent = 'Remove';
      btn.setAttribute('aria-label', 'Remove node ' + p.nodeId);
      btn.addEventListener('click', () => removeNode(p.nodeId));
      act.appendChild(btn);
      tr.append(nameCell, vCell, kCell, sCell, act);
      els.tbody.appendChild(tr);
    }
    els.stats.textContent = ring.size === 0
      ? 'No distribution to report.'
      : 'Ideal share ' + pct(dist.idealShare) + ' per node. Busiest node holds ' + dist.maxOverMean.toFixed(2) +
        'x the mean, lightest ' + dist.minOverMean.toFixed(2) + 'x. Coefficient of variation ' + pct(dist.coefficientOfVariation) + '.';
    els.legend.textContent = '';
    for (const id of ring.getNodeIds()) {
      const li = document.createElement('li');
      li.append(swatch(id), document.createTextNode(id));
      els.legend.appendChild(li);
    }
  }

  function renderBadge() {
    if (!lastChange) {
      els.badge.textContent = 'No change yet';
      els.badge.className = 'badge';
      els.badgeNote.textContent = 'Add or remove a node to see how many of the ' + DEMO_KEYS.toLocaleString('en-US') + ' demo keys have to move.';
      return;
    }
    const c = lastChange;
    els.badge.textContent = pct(c.movedFraction) + ' of keys moved';
    if (c.rebuild) {
      els.badge.className = 'badge';
      els.badgeNote.textContent = c.label + ': ' + c.moved.toLocaleString('en-US') + ' of ' + c.total.toLocaleString('en-US') +
        ' keys remapped because every node got new virtual points.';
      return;
    }
    els.badge.className = 'badge ' + (c.movedFraction <= c.idealFraction * 1.5 ? 'badge-good' : 'badge-warn');
    els.badgeNote.textContent = c.label + ': ' + c.moved.toLocaleString('en-US') + ' of ' + c.total.toLocaleString('en-US') +
      ' keys remapped. Ideal minimum is ' + pct(c.idealFraction) + ' (1/N). A modulo hash would move about ' +
      pct(c.naiveFraction) + '.';
  }

  function renderLookup() {
    if (!lookupKey) {
      els.lookupResult.textContent = 'Type a key such as athlete:42 to trace it clockwise to its node.';
      return;
    }
    if (ring.size === 0) {
      els.lookupResult.textContent = 'The ring is empty, so "' + lookupKey + '" has no owner.';
      return;
    }
    const owners = ring.getNodesForKey(lookupKey, Number(els.replicas.value));
    els.lookupResult.textContent = '"' + lookupKey + '" hashes to ' + hash32(lookupKey) + ' and lands on ' + owners[0] +
      (owners.length > 1 ? '. Replicas: ' + owners.slice(1).join(', ') + '.' : '.');
  }

  function renderAll() {
    drawRing();
    renderTable();
    renderBadge();
    renderLookup();
  }

  // Share of keys a modulo-N hash would move when the node count changes.
  function naive(oldN, newN) {
    if (oldN === 0 || newN === 0) return 1;
    return 1 - Math.min(oldN, newN) / Math.max(oldN, newN);
  }

  function addNode() {
    let name = els.nodeName.value.trim();
    if (!name) {
      while (ring.hasNode('gym-' + nextNodeNumber)) nextNodeNumber++;
      name = 'gym-' + nextNodeNumber;
    }
    if (ring.hasNode(name)) {
      say('Node "' + name + '" already exists. Choose another name.');
      els.nodeName.focus();
      return;
    }
    const vnodes = Number(els.slider.value);
    const before = ring.size;
    lastChange = before > 0
      ? { ...ring.measureAddNode(name, vnodes, keys), label: 'Added ' + name, naiveFraction: naive(before, before + 1) }
      : null;
    ring.addNode(name, vnodes);
    nextNodeNumber++;
    els.nodeName.value = '';
    renderAll();
    say('Added ' + name + ' with ' + vnodes + ' virtual nodes. ' + ring.size + ' nodes on the ring.' +
      (lastChange ? ' ' + pct(lastChange.movedFraction) + ' of keys moved.' : ''));
  }

  function removeNode(id) {
    const before = ring.size;
    const m = ring.measureRemoveNode(id, keys);
    lastChange = { ...m, label: 'Removed ' + id, naiveFraction: naive(before, before - 1) };
    ring.removeNode(id);
    renderAll();
    say('Removed ' + id + '. ' + pct(m.movedFraction) + ' of keys moved. ' + ring.size + ' nodes remain.');
    els.nodeName.focus();
  }

  function rebuildAll() {
    const ids = ring.getNodeIds();
    if (ids.length === 0) {
      say('Add a node first.');
      return;
    }
    const vnodes = Number(els.slider.value);
    const beforeSnap = ring.snapshot(keys);
    for (const id of ids) ring.removeNode(id);
    for (const id of ids) ring.addNode(id, vnodes);
    const diff = FitnessCrossfitProHashRing.diffSnapshots(beforeSnap, ring.snapshot(keys));
    lastChange = { ...diff, rebuild: true, label: 'Rebuilt all nodes at ' + vnodes + ' virtual nodes' };
    renderAll();
    say('Rebuilt ' + ids.length + ' nodes with ' + vnodes + ' virtual nodes each. ' + pct(diff.movedFraction) + ' of keys moved.');
  }

  function resetRing() {
    for (const id of ring.getNodeIds()) ring.removeNode(id);
    nextNodeNumber = 1;
    lastChange = null;
    for (let i = 0; i < 4; i++) ring.addNode('gym-' + nextNodeNumber++, Number(els.slider.value));
    renderAll();
    say('Ring reset to 4 nodes.');
  }

  els.addBtn.addEventListener('click', addNode);
  els.nodeName.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addNode();
    }
  });
  els.slider.addEventListener('input', () => {
    els.sliderOut.textContent = els.slider.value;
  });
  els.rebuild.addEventListener('click', rebuildAll);
  els.reset.addEventListener('click', resetRing);
  els.lookupInput.addEventListener('input', () => {
    lookupKey = els.lookupInput.value.trim();
    drawRing();
    renderLookup();
  });
  els.replicas.addEventListener('change', renderLookup);

  els.sliderOut.textContent = els.slider.value;
  resetRing();
  say('Ready. 4 nodes on the ring.');
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initVisualizer);
  else initVisualizer();
}

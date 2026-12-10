import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FitnessCrossfitProHashRing,
  fnv1a32,
  hash32,
  generateKeys,
} from './consistent-hashing.js';

const KEYS = generateKeys(10000, 42);

function buildRing(n, vnodes) {
  const ring = new FitnessCrossfitProHashRing({ defaultVnodes: vnodes });
  for (let i = 1; i <= n; i++) ring.addNode('node-' + i, vnodes);
  return ring;
}

test('fnv1a32 matches published reference vectors', () => {
  assert.equal(fnv1a32(''), 0x811c9dc5);
  assert.equal(fnv1a32('a'), 0xe40c292c);
  assert.equal(fnv1a32('foobar'), 0xbf9cf968);
});

test('hash32 is deterministic and within uint32 range', () => {
  assert.equal(hash32('athlete:1'), hash32('athlete:1'));
  assert.notEqual(hash32('athlete:1'), hash32('athlete:2'));
  for (const k of KEYS.slice(0, 200)) {
    const h = hash32(k);
    assert.ok(Number.isInteger(h) && h >= 0 && h <= 0xffffffff);
  }
});

test('routing is deterministic across rings built the same way', () => {
  const a = buildRing(5, 64);
  const b = buildRing(5, 64);
  for (const k of KEYS.slice(0, 1000)) {
    assert.equal(a.getNodeForKey(k), b.getNodeForKey(k));
  }
});

test('insertion order of nodes does not change routing', () => {
  const a = new FitnessCrossfitProHashRing();
  const b = new FitnessCrossfitProHashRing();
  ['x', 'y', 'z'].forEach((id) => a.addNode(id, 50));
  ['z', 'x', 'y'].forEach((id) => b.addNode(id, 50));
  for (const k of KEYS.slice(0, 1000)) {
    assert.equal(a.getNodeForKey(k), b.getNodeForKey(k));
  }
});

test('empty ring returns null / empty results', () => {
  const ring = new FitnessCrossfitProHashRing();
  assert.equal(ring.getNodeForKey('anything'), null);
  assert.deepEqual(ring.getNodesForKey('anything', 3), []);
  const d = ring.measureDistribution(['a', 'b']);
  assert.equal(d.assigned, 0);
  assert.equal(d.nodeCount, 0);
  assert.deepEqual(d.perNode, []);
});

test('single node owns every key', () => {
  const ring = buildRing(1, 10);
  for (const k of KEYS.slice(0, 200)) assert.equal(ring.getNodeForKey(k), 'node-1');
});

test('duplicate and invalid arguments are rejected', () => {
  const ring = buildRing(2, 5);
  assert.throws(() => ring.addNode('node-1', 5), /already exists/);
  assert.throws(() => ring.addNode('fresh', 0), RangeError);
  assert.throws(() => ring.addNode('fresh', 2.5), RangeError);
  assert.throws(() => ring.addNode('', 5), TypeError);
  assert.throws(() => ring.addNode({}, 5), TypeError);
  assert.throws(() => new FitnessCrossfitProHashRing({ defaultVnodes: -1 }), RangeError);
  assert.throws(() => ring.getNodesForKey('k', 0), RangeError);
  assert.equal(ring.size, 2);
  assert.equal(ring.points.length, 10);
});

test('removeNode returns false for unknown ids and drops all vnodes otherwise', () => {
  const ring = buildRing(3, 20);
  assert.equal(ring.removeNode('missing'), false);
  assert.equal(ring.removeNode('node-2'), true);
  assert.equal(ring.size, 2);
  assert.equal(ring.points.length, 40);
  assert.ok(ring.points.every((p) => p.nodeId !== 'node-2'));
});

test('lookup wraps around past the highest ring position', () => {
  const ring = buildRing(3, 8);
  const maxHash = ring.points[ring.points.length - 1].hash;
  const first = ring.points[0];
  // Find a key hashing above the last virtual node; it must wrap to the first point.
  let found = null;
  for (let i = 0; i < 2000000 && !found; i++) {
    const k = 'wrap-probe-' + i;
    if (hash32(k) > maxHash) found = k;
  }
  assert.ok(found, 'expected a key past the last virtual node');
  assert.equal(ring.getNodeForKey(found), first.nodeId);
  assert.equal(ring.locate(found), ring.points[0]);
});

test('adding a node only moves keys onto the new node, within a computed bound', () => {
  const n = 5;
  const ring = buildRing(n, 150);
  const before = ring.snapshot(KEYS);
  const m = ring.measureAddNode('node-new', 150, KEYS);
  ring.addNode('node-new', 150);
  const after = ring.snapshot(KEYS);

  // Every key that moved must have moved to the new node (no shuffling among old nodes).
  for (const [k, from] of before) {
    const to = after.get(k);
    if (from !== to) assert.equal(to, 'node-new');
  }
  assert.equal(m.idealFraction, 1 / (n + 1));
  // Bound: ideal 1/(N+1) plus 40% slack for vnode variance; far below the ~83% a modulo hash would move.
  assert.ok(m.movedFraction > 0, 'new node must take some keys');
  assert.ok(m.movedFraction <= m.idealFraction * 1.4, 'moved ' + m.movedFraction);
  assert.ok(m.movedFraction < 0.5);
  assert.equal(m.moved, Object.values(m.flows).reduce((a, b) => a + b, 0));
});

test('removing a node only moves the keys it owned, within a computed bound', () => {
  const n = 6;
  const ring = buildRing(n, 150);
  const before = ring.snapshot(KEYS);
  const m = ring.measureRemoveNode('node-3', KEYS);
  ring.removeNode('node-3');
  const after = ring.snapshot(KEYS);

  let owned = 0;
  for (const [k, from] of before) {
    const to = after.get(k);
    if (from === 'node-3') {
      owned++;
      assert.notEqual(to, 'node-3');
    } else {
      assert.equal(to, from, 'key not on removed node must stay put');
    }
  }
  assert.equal(m.moved, owned);
  assert.ok(m.movedFraction <= (1 / n) * 1.4, 'moved ' + m.movedFraction);
});

test('measure helpers do not mutate the ring', () => {
  const ring = buildRing(3, 30);
  const sizeBefore = ring.points.length;
  ring.measureAddNode('temp', 30, KEYS.slice(0, 500));
  ring.measureRemoveNode('node-1', KEYS.slice(0, 500));
  assert.equal(ring.size, 3);
  assert.equal(ring.points.length, sizeBefore);
  assert.throws(() => ring.measureRemoveNode('nope', KEYS), /Unknown node/);
});

test('enough virtual nodes balance load; one vnode per node does not (fixed seed)', () => {
  const keys = generateKeys(20000, 7);
  const many = buildRing(8, 200).measureDistribution(keys);
  const few = buildRing(8, 1).measureDistribution(keys);

  assert.equal(many.assigned, 20000);
  assert.equal(many.perNode.reduce((s, p) => s + p.count, 0), 20000);
  assert.ok(many.maxOverMean < 1.3, 'max/mean ' + many.maxOverMean);
  assert.ok(many.minOverMean > 0.7, 'min/mean ' + many.minOverMean);
  assert.ok(many.coefficientOfVariation < few.coefficientOfVariation);
  assert.ok(many.coefficientOfVariation < 0.15);
});

test('measureDistribution reports shares that sum to one', () => {
  const d = buildRing(4, 100).measureDistribution(KEYS);
  const sum = d.perNode.reduce((s, p) => s + p.share, 0);
  assert.ok(Math.abs(sum - 1) < 1e-9);
  assert.equal(d.idealShare, 0.25);
});

test('replica placement returns distinct nodes, primary first, capped by node count', () => {
  const ring = buildRing(4, 50);
  for (const k of KEYS.slice(0, 300)) {
    const owners = ring.getNodesForKey(k, 3);
    assert.equal(owners.length, 3);
    assert.equal(new Set(owners).size, 3);
    assert.equal(owners[0], ring.getNodeForKey(k));
  }
  assert.equal(ring.getNodesForKey('k', 10).length, 4);
});

test('clone is independent of the original', () => {
  const ring = buildRing(3, 10);
  const copy = ring.clone();
  copy.addNode('extra', 10);
  assert.equal(ring.size, 3);
  assert.equal(copy.size, 4);
  assert.equal(ring.points.length, 30);
});

test('generateKeys is reproducible for a seed', () => {
  assert.deepEqual(generateKeys(50, 3), generateKeys(50, 3));
  assert.notDeepEqual(generateKeys(50, 3), generateKeys(50, 4));
});

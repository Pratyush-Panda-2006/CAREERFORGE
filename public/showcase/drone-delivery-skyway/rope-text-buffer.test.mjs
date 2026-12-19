import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DroneDeliverySkywayRopeBuffer,
  fibonacciMaxHeight,
} from './rope-text-buffer.js';

/**
 * Recursively verifies Rope binary-tree structural invariants:
 * - Non-empty ropes have strictly positive leaf chunks <= chunkSize.
 * - Internal nodes have two non-null children and exact cached weight/length/height/leafCount.
 */
function assertRopeInvariants(rope) {
  const { root, chunkSize } = rope;
  assert.ok(root, 'Rope must always have a root node');

  if (rope.length === 0) {
    assert.equal(root.left, null);
    assert.equal(root.right, null);
    assert.equal(root.text, '');
    assert.equal(root.weight, 0);
    assert.equal(root.totalLength, 0);
    assert.equal(root.height, 0);
    return;
  }

  function inspect(node) {
    if (node.left === null && node.right === null) {
      assert.ok(node.text.length >= 1, 'Non-empty rope must not retain empty leaf nodes');
      assert.ok(
        node.text.length <= chunkSize,
        `Leaf chunk "${node.text}" (${node.text.length}) exceeded chunkSize (${chunkSize})`,
      );
      assert.equal(node.weight, node.text.length);
      assert.equal(node.totalLength, node.text.length);
      assert.equal(node.height, 0);
      assert.equal(node.leafCount, 1);
      return node.text.length;
    }

    assert.ok(node.left !== null && node.right !== null, 'Internal node must have both children');
    const leftLen = inspect(node.left);
    const rightLen = inspect(node.right);

    assert.equal(node.weight, leftLen, 'Internal weight must equal left subtree length');
    assert.equal(node.totalLength, leftLen + rightLen, 'Internal totalLength must equal sum of subtrees');
    assert.equal(
      node.height,
      1 + Math.max(node.left.height, node.right.height),
      'Internal height must match 1 + max(left.height, right.height)',
    );
    assert.equal(
      node.leafCount,
      node.left.leafCount + node.right.leafCount,
      'Internal leafCount must match sum of children',
    );
    return leftLen + rightLen;
  }

  const total = inspect(root);
  assert.equal(total, rope.length);
}

/** Deterministic PRNG (Mulberry32) for reproducible fuzz tests. */
function createRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('DroneDeliverySkywayRopeBuffer — Chunk Splitting & Invariants', () => {
  test('splits initial string into bounded leaf chunks and maintains subtree weights', () => {
    const text = 'CORRIDOR-ALPHA-77-ALT-120M-CLEAR-FOR-DISPATCH';
    const rope = new DroneDeliverySkywayRopeBuffer(text, 6);

    assert.equal(rope.toString(), text);
    assert.equal(rope.length, text.length);
    assert.ok(rope.isBalanced);
    assertRopeInvariants(rope);

    const leaves = rope.getNodeSummary().filter((n) => n.isLeaf);
    assert.ok(leaves.length >= Math.ceil(text.length / 6));
    assert.equal(leaves.map((l) => l.text).join(''), text);
  });

  test('splits large inserted payloads into <= chunkSize chunks', () => {
    const rope = new DroneDeliverySkywayRopeBuffer('HEAD|TAIL', 4);
    const payload = '_MIDDLE_PAYLOAD_CHUNKED_PROPERLY_';
    rope.insert(5, payload);

    assert.equal(rope.toString(), 'HEAD|' + payload + 'TAIL');
    assertRopeInvariants(rope);
  });

  test('handles empty initialization and invalid/default chunkSize safely', () => {
    const empty = new DroneDeliverySkywayRopeBuffer('');
    assert.equal(empty.length, 0);
    assert.equal(empty.toString(), '');
    assert.equal(empty.charAt(0), '');
    assert.equal(empty.slice(0, 5), '');
    assertRopeInvariants(empty);

    const fallback = new DroneDeliverySkywayRopeBuffer('SKYWAY', 0);
    assert.equal(fallback.chunkSize, 16);
    assert.equal(fallback.toString(), 'SKYWAY');
    assertRopeInvariants(fallback);
  });
});

describe('DroneDeliverySkywayRopeBuffer — Mid-Chunk Insertion & Deletion', () => {
  test('inserts inside the middle of a leaf chunk, at boundaries, and clamps out-of-range indices', () => {
    let native = 'AlphaBetaGammaDelta';
    const rope = new DroneDeliverySkywayRopeBuffer(native, 6);

    // Mid-chunk insert inside first chunk ("AlphaB" -> index 3)
    rope.insert(3, '++');
    native = native.slice(0, 3) + '++' + native.slice(3);
    assert.equal(rope.toString(), native);
    assertRopeInvariants(rope);

    // Mid-chunk insert inside deeper chunk
    rope.insert(12, '[NAV]');
    native = native.slice(0, 12) + '[NAV]' + native.slice(12);
    assert.equal(rope.toString(), native);
    assertRopeInvariants(rope);

    // Negative index clamps to 0; oversized index clamps to length
    rope.insert(-50, 'START:');
    native = 'START:' + native;
    rope.insert(99999, ':END');
    native += ':END';
    assert.equal(rope.toString(), native);
    assertRopeInvariants(rope);

    // Empty insert is a clean no-op
    rope.insert(4, '');
    assert.equal(rope.toString(), native);
  });

  test('deletes mid-chunk ranges, cross-chunk spans, and full-document clears', () => {
    let native = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    const rope = new DroneDeliverySkywayRopeBuffer(native, 5);

    // Strictly within one leaf chunk
    rope.delete(1, 4);
    native = native.slice(0, 1) + native.slice(4);
    assert.equal(rope.toString(), native);
    assertRopeInvariants(rope);

    // Spanning across multiple chunks
    rope.delete(6, 21);
    native = native.slice(0, 6) + native.slice(21);
    assert.equal(rope.toString(), native);
    assertRopeInvariants(rope);

    // Inverted / zero-width deletes are no-ops
    rope.delete(5, 5);
    rope.delete(10, 3);
    assert.equal(rope.toString(), native);

    // Full delete resets cleanly to empty buffer and allows subsequent inserts
    rope.delete(0, rope.length);
    assert.equal(rope.length, 0);
    assert.equal(rope.toString(), '');
    assertRopeInvariants(rope);

    rope.insert(0, 'RECOVERED');
    assert.equal(rope.toString(), 'RECOVERED');
    assertRopeInvariants(rope);
  });
});

describe('DroneDeliverySkywayRopeBuffer — Indexing & Slice Boundaries', () => {
  test('charAt matches native String across all positions and out-of-bounds indices', () => {
    const text = 'DRONE-704::ALT-150M::CORRIDOR-B9';
    const rope = new DroneDeliverySkywayRopeBuffer(text, 4);

    for (let i = 0; i < text.length; i += 1) {
      assert.equal(rope.charAt(i), text.charAt(i));
    }

    assert.equal(rope.charAt(-1), '');
    assert.equal(rope.charAt(text.length), '');
    assert.equal(rope.charAt(text.length + 50), '');
    assert.equal(rope.charAt(NaN), '');
    assert.equal(rope.charAt(Infinity), '');
    assert.equal(rope.charAt(3.9), text.charAt(3));
  });

  test('slice matches native String.prototype.slice across all boundary forms', () => {
    const text = 'SKYWAY-EXPRESS-AUTONOMOUS-CORRIDOR-09';
    const rope = new DroneDeliverySkywayRopeBuffer(text, 5);

    const pairs = [
      [undefined, undefined],
      [0, text.length],
      [0, 0],
      [text.length, text.length],
      [5, 5],
      [12, 4],
      [0, 1],
      [text.length - 1, text.length],
      [3, 19],
      [5, 25],
      [-5, undefined],
      [-12, -3],
      [4, -4],
      [-999, 7],
      [10, 9999],
      [-999, -998],
    ];

    for (const [start, end] of pairs) {
      assert.equal(
        rope.slice(start, end),
        text.slice(start, end),
        `Mismatch for slice(${String(start)}, ${String(end)})`,
      );
    }
  });
});

describe('DroneDeliverySkywayRopeBuffer — Split, Concat & Fibonacci Rebalancing', () => {
  test('split and concat are non-destructive and preserve exact content and invariants', () => {
    const text = 'ALPHA-BRAVO-CHARLIE-DELTA-ECHO-FOXTROT';
    const rope = new DroneDeliverySkywayRopeBuffer(text, 5);

    for (const idx of [0, 1, 5, rope.root.weight, 17, text.length]) {
      const [left, right] = rope.split(idx);
      assert.equal(left.toString(), text.slice(0, idx));
      assert.equal(right.toString(), text.slice(idx));
      assert.equal(left.toString() + right.toString(), text);
      assertRopeInvariants(left);
      assertRopeInvariants(right);

      const rejoined = left.concat(right);
      assert.equal(rejoined.toString(), text);
      assertRopeInvariants(rejoined);
    }

    // Original buffer remains untouched by non-destructive split
    assert.equal(rope.toString(), text);

    const combined = DroneDeliverySkywayRopeBuffer.concat(
      new DroneDeliverySkywayRopeBuffer('PREFIX:', 4),
      rope,
    );
    assert.equal(combined.toString(), 'PREFIX:' + text);
    assert.equal(combined.chunkSize, 5);
    assert.equal(rope.toString(), text);
    assertRopeInvariants(combined);

    const withString = DroneDeliverySkywayRopeBuffer.concat('HEAD:', rope);
    assert.equal(withString.toString(), 'HEAD:' + text);
    assert.equal(withString.chunkSize, rope.chunkSize);
    assertRopeInvariants(withString);
  });

  test('detects skew when autoRebalance is disabled and restores Fibonacci balance on rebalance()', () => {
    const rope = new DroneDeliverySkywayRopeBuffer('BASE_ROUTE', {
      chunkSize: 4,
      autoRebalance: false,
    });

    for (let i = 0; i < 32; i += 1) {
      rope.insert(0, `W${i % 10}-`);
    }

    assert.equal(rope.isBalanced, false);
    assert.ok(rope.height > rope.fibonacciLimit);

    const beforeText = rope.toString();
    const result = rope.rebalance('test');
    assert.equal(result.rebalanced, true);
    assert.ok(result.afterHeight < result.beforeHeight);
    assert.equal(rope.isBalanced, true);
    assert.ok(rope.height <= fibonacciMaxHeight(rope.length));
    assert.equal(rope.toString(), beforeText);
    assertRopeInvariants(rope);
  });

  test('maintains logarithmic height under hundreds of skewed front insertions when autoRebalance is enabled', () => {
    const rope = new DroneDeliverySkywayRopeBuffer('CORRIDOR', {
      chunkSize: 8,
      autoRebalance: true,
    });

    let native = 'CORRIDOR';
    for (let i = 0; i < 400; i += 1) {
      const token = `[${i}]`;
      rope.insert(0, token);
      native = token + native;
    }

    assert.equal(rope.toString(), native);
    assert.ok(rope.isBalanced);
    assert.ok(rope.height <= rope.fibonacciLimit);
    assert.ok(rope.rebalanceCount > 0);
    assertRopeInvariants(rope);
  });
});

describe('DroneDeliverySkywayRopeBuffer — Large-String Equivalence Against Native String', () => {
  test('matches native String across 300 mixed small-chunk edits with full invariant checks', () => {
    const rng = createRng(0x51a72026);
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_/: ';
    const randomText = (len) => {
      let s = '';
      for (let i = 0; i < len; i += 1) {
        s += alphabet[Math.floor(rng() * alphabet.length)];
      }
      return s;
    };

    let native = randomText(120);
    let rope = new DroneDeliverySkywayRopeBuffer(native, 8);

    for (let step = 0; step < 300; step += 1) {
      const opRoll = rng();
      if (opRoll < 0.45 || native.length === 0) {
        const idx = Math.floor(rng() * (native.length + 1));
        const chunk = randomText(1 + Math.floor(rng() * 18));
        rope.insert(idx, chunk);
        native = native.slice(0, idx) + chunk + native.slice(idx);
      } else if (opRoll < 0.85) {
        const a = Math.floor(rng() * native.length);
        const b = Math.min(native.length, a + 1 + Math.floor(rng() * 24));
        rope.delete(a, b);
        native = native.slice(0, a) + native.slice(b);
      } else {
        const pivot = Math.floor(rng() * (native.length + 1));
        const [left, right] = rope.split(pivot);
        assert.equal(left.toString(), native.slice(0, pivot));
        assert.equal(right.toString(), native.slice(pivot));
        rope = left.concat(right);
      }

      assert.equal(rope.length, native.length);
      assert.equal(rope.toString(), native);
      assert.ok(rope.isBalanced);
      assertRopeInvariants(rope);

      const probe = Math.floor(rng() * (native.length + 2)) - 1;
      assert.equal(rope.charAt(probe), native.charAt(probe));

      const s = Math.floor(rng() * (native.length + 10)) - 5;
      const e = Math.floor(rng() * (native.length + 10)) - 5;
      assert.equal(rope.slice(s, e), native.slice(s, e));
    }
  });

  test('matches native String on 60,000+ character document across 250 random edits and slices', () => {
    const rng = createRng(0x7171beef);
    const seedSegment = 'SKYWAY-CORRIDOR-120M-VECTOR-CLEARANCE::';
    let native = seedSegment.repeat(1600); // 62,400 chars
    const rope = new DroneDeliverySkywayRopeBuffer(native, 64);

    assert.equal(rope.length, native.length);
    assert.ok(rope.height <= rope.fibonacciLimit);

    for (let step = 0; step < 250; step += 1) {
      if (step % 3 !== 2) {
        const idx = Math.floor(rng() * (native.length + 1));
        const addition = `[OP-${step}:${'X'.repeat((step % 23) + 1)}]`;
        rope.insert(idx, addition);
        native = native.slice(0, idx) + addition + native.slice(idx);
      } else {
        const start = Math.floor(rng() * Math.max(1, native.length - 10));
        const end = Math.min(native.length, start + 1 + Math.floor(rng() * 180));
        rope.delete(start, end);
        native = native.slice(0, start) + native.slice(end);
      }

      assert.equal(rope.length, native.length);

      const checkIdx = Math.floor(rng() * native.length);
      assert.equal(rope.charAt(checkIdx), native.charAt(checkIdx));

      const sliceStart = Math.floor(rng() * native.length);
      const sliceEnd = Math.min(native.length, sliceStart + Math.floor(rng() * 400));
      assert.equal(rope.slice(sliceStart, sliceEnd), native.slice(sliceStart, sliceEnd));
    }

    assert.equal(rope.toString(), native);
    assert.ok(rope.isBalanced);
    assertRopeInvariants(rope);
  });
});

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FitnessCrossfitProRopeBuffer,
  fibonacciMaxHeight,
} from './rope-text-buffer.js';

/**
 * Recursively verifies Rope binary-tree structural invariants:
 * - Non-empty ropes contain strictly positive leaf chunks <= chunkSize.
 * - Internal nodes have two non-null children and exact cached weight,
 *   totalLength, height, and leafCount metadata.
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
    assert.equal(node.totalLength, leftLen + rightLen, 'Internal totalLength must match subtree sum');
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

describe('FitnessCrossfitProRopeBuffer — Chunk Splitting & Invariants', () => {
  test('splits initial string into bounded leaf chunks and maintains subtree weights', () => {
    const text = 'WOD-FRAN // 21-15-9 THRUSTERS@43KG + PULLUPS // CAP:08:00';
    const rope = new FitnessCrossfitProRopeBuffer(text, 6);

    assert.equal(rope.toString(), text);
    assert.equal(rope.length, text.length);
    assert.ok(rope.isBalanced);
    assertRopeInvariants(rope);

    const leaves = rope.getNodeSummary().filter((n) => n.isLeaf);
    assert.ok(leaves.length >= Math.ceil(text.length / 6));
    assert.equal(leaves.map((l) => l.text).join(''), text);
  });

  test('splits large inserted payloads into <= chunkSize leaf chunks', () => {
    const rope = new FitnessCrossfitProRopeBuffer('AMRAP|20MIN', 4);
    const payload = '_BURPEES_BOXJUMPS_CLEANANDJERK_';
    rope.insert(5, payload);

    assert.equal(rope.toString(), `AMRAP${payload}|20MIN`);
    assertRopeInvariants(rope);
  });

  test('handles empty initialization and invalid/default chunkSize safely', () => {
    const empty = new FitnessCrossfitProRopeBuffer('');
    assert.equal(empty.length, 0);
    assert.equal(empty.toString(), '');
    assert.equal(empty.charAt(0), '');
    assert.equal(empty.slice(0, 5), '');
    assertRopeInvariants(empty);

    const fallback = new FitnessCrossfitProRopeBuffer('PULSE-WOD', 0);
    assert.equal(fallback.chunkSize, 16);
    assert.equal(fallback.toString(), 'PULSE-WOD');
    assertRopeInvariants(fallback);
  });
});

describe('FitnessCrossfitProRopeBuffer — Mid-Chunk Insertion & Deletion', () => {
  test('inserts inside the middle of a leaf chunk, at boundaries, and clamps out-of-range indices', () => {
    let native = 'ThrusterPullupSnatchBoxJump';
    const rope = new FitnessCrossfitProRopeBuffer(native, 6);

    // Mid-chunk insert inside first leaf chunk
    rope.insert(3, '++');
    native = native.slice(0, 3) + '++' + native.slice(3);
    assert.equal(rope.toString(), native);
    assertRopeInvariants(rope);

    // Mid-chunk insert inside deeper leaf chunk
    rope.insert(14, '[EMOM]');
    native = native.slice(0, 14) + '[EMOM]' + native.slice(14);
    assert.equal(rope.toString(), native);
    assertRopeInvariants(rope);

    // Out-of-bounds indices clamp cleanly
    rope.insert(-25, 'START:');
    native = 'START:' + native;
    rope.insert(99999, ':END');
    native += ':END';
    assert.equal(rope.toString(), native);
    assertRopeInvariants(rope);

    // Empty insert is a no-op
    rope.insert(4, '');
    assert.equal(rope.toString(), native);
  });

  test('deletes mid-chunk ranges, cross-chunk spans, and full-document clears', () => {
    let native = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    const rope = new FitnessCrossfitProRopeBuffer(native, 5);

    // Strictly inside one leaf chunk
    rope.delete(1, 4);
    native = native.slice(0, 1) + native.slice(4);
    assert.equal(rope.toString(), native);
    assertRopeInvariants(rope);

    // Spanning across multiple chunks and internal nodes
    rope.delete(6, 22);
    native = native.slice(0, 6) + native.slice(22);
    assert.equal(rope.toString(), native);
    assertRopeInvariants(rope);

    // Inverted or zero-width deletes are no-ops
    rope.delete(5, 5);
    rope.delete(10, 3);
    assert.equal(rope.toString(), native);

    // Full delete resets cleanly and accepts subsequent inserts
    rope.delete(0, rope.length);
    assert.equal(rope.length, 0);
    assert.equal(rope.toString(), '');
    assertRopeInvariants(rope);

    rope.insert(0, 'MURPH-RX');
    assert.equal(rope.toString(), 'MURPH-RX');
    assertRopeInvariants(rope);
  });
});

describe('FitnessCrossfitProRopeBuffer — Indexing & Slice Boundaries', () => {
  test('charAt and traceCharAt match native String across valid and out-of-bounds indices', () => {
    const text = 'PULSE-WOD::FRAN-21-15-9::HR-178BPM';
    const rope = new FitnessCrossfitProRopeBuffer(text, 4);

    for (let i = 0; i < text.length; i += 1) {
      assert.equal(rope.charAt(i), text.charAt(i));
      const trace = rope.traceCharAt(i);
      assert.equal(trace.found, true);
      assert.equal(trace.char, text.charAt(i));
      assert.ok(trace.pathKeys.length >= 1);
      assert.equal(trace.pathKeys[0], '0');
    }

    assert.equal(rope.charAt(-1), '');
    assert.equal(rope.charAt(text.length), '');
    assert.equal(rope.charAt(text.length + 50), '');
    assert.equal(rope.charAt(NaN), '');
    assert.equal(rope.charAt(Infinity), '');
    assert.equal(rope.charAt(3.9), text.charAt(3));
    assert.equal(rope.traceCharAt(-1).found, false);
    assert.equal(rope.traceCharAt(NaN).found, false);
  });

  test('slice matches native String.prototype.slice across all boundary forms', () => {
    const text = 'FITNESS-CROSSFIT-PRO-TABATA-40S-20S';
    const rope = new FitnessCrossfitProRopeBuffer(text, 5);

    const pairs = [
      [undefined, undefined],
      [undefined, 7],
      [8, undefined],
      [0, text.length],
      [0, 0],
      [text.length, text.length],
      [5, 5],
      [14, 4],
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
      [NaN, 6],
      [0, Infinity],
      [-Infinity, 5],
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

describe('FitnessCrossfitProRopeBuffer — Split, Concat & Fibonacci Rebalancing', () => {
  test('split and concat are non-destructive and preserve content and tree invariants', () => {
    const text = 'ROW500M-KETTLEBELL24KG-WALLBALL9KG-SPRINT';
    const rope = new FitnessCrossfitProRopeBuffer(text, 5);

    for (const idx of [0, 1, 5, rope.root.weight, 19, text.length]) {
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

    assert.equal(rope.toString(), text);

    const combined = FitnessCrossfitProRopeBuffer.concat(
      new FitnessCrossfitProRopeBuffer('HEAT1:', 4),
      rope,
    );
    assert.equal(combined.toString(), `HEAT1:${text}`);
    assert.equal(combined.chunkSize, 5);
    assert.equal(rope.toString(), text);
    assertRopeInvariants(combined);

    const withString = FitnessCrossfitProRopeBuffer.concat('HEAD:', rope);
    assert.equal(withString.toString(), `HEAD:${text}`);
    assert.equal(withString.chunkSize, rope.chunkSize);
    assertRopeInvariants(withString);
  });

  test('detects skew when autoRebalance is disabled and restores Fibonacci balance on rebalance()', () => {
    const rope = new FitnessCrossfitProRopeBuffer('WOD-BASE', {
      chunkSize: 4,
      autoRebalance: false,
    });

    for (let i = 0; i < 32; i += 1) {
      rope.insert(0, `R${String(i % 10).padStart(2, '0')}:`);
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
    const rope = new FitnessCrossfitProRopeBuffer('FINISHER', {
      chunkSize: 8,
      autoRebalance: true,
    });

    let native = 'FINISHER';
    for (let i = 0; i < 400; i += 1) {
      const token = `[R${i}]`;
      rope.insert(0, token);
      native = token + native;
    }

    assert.equal(rope.toString(), native);
    assert.ok(rope.isBalanced);
    assert.ok(rope.height <= rope.fibonacciLimit);
    assert.ok(rope.rebalanceCount > 0);
    assertRopeInvariants(rope);
  });

  test('exposes consistent telemetry stats and bounded tree model metadata', () => {
    const rope = new FitnessCrossfitProRopeBuffer('ABCDEFGHIJKLMNOPQRSTUVWXYZ', 6);
    const stats = rope.getStats();
    assert.equal(stats.length, 26);
    assert.equal(stats.leafCount, 5);
    assert.equal(stats.internalCount, 4);
    assert.equal(stats.totalNodes, 9);
    assert.equal(stats.isBalanced, true);

    const fullModel = rope.getTreeModel();
    assert.equal(fullModel.truncated, false);
    assert.equal(fullModel.renderedNodes, 9);

    const cappedModel = rope.getTreeModel(3);
    assert.equal(cappedModel.truncated, true);
    assert.equal(cappedModel.renderedNodes, 3);
  });
});

describe('FitnessCrossfitProRopeBuffer — Large-String Equivalence Against Native String', () => {
  test('matches native String across 350 mixed small-chunk edits with full invariant checks', () => {
    const rng = createRng(0x2026f175);
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_/: ';
    const randomText = (len) => {
      let s = '';
      for (let i = 0; i < len; i += 1) {
        s += alphabet[Math.floor(rng() * alphabet.length)];
      }
      return s;
    };

    let native = randomText(140);
    let rope = new FitnessCrossfitProRopeBuffer(native, 8);

    for (let step = 0; step < 350; step += 1) {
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

  test('matches native String on 65,000+ character document across 300 random edits and slices', () => {
    const rng = createRng(0x9a11e707);
    const seedSegment = 'PULSE-WOD-TELEMETRY-EMOM-HR172-MET11.4::';
    let native = seedSegment.repeat(1650); // 66,000 chars
    const rope = new FitnessCrossfitProRopeBuffer(native, 64);

    assert.equal(rope.length, native.length);
    assert.ok(rope.height <= rope.fibonacciLimit);

    for (let step = 0; step < 300; step += 1) {
      if (step % 3 !== 2) {
        const idx = Math.floor(rng() * (native.length + 1));
        const addition = `[SET-${step}:${'W'.repeat((step % 21) + 1)}]`;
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

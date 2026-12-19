import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CharityMicroloansRopeBuffer,
  fibonacciMaxHeight,
} from './rope-text-buffer.js';

/**
 * Recursively verifies Rope binary-tree invariants:
 * - Non-empty ropes hold strictly non-empty leaf chunks of length <= chunkSize.
 * - Internal nodes have two non-null children with exact cached weight, totalLength, height, and leafCount.
 */
function assertRopeInvariants(rope) {
  const { root, chunkSize } = rope;
  assert.ok(root, 'Rope must always maintain a root node');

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
      assert.ok(node.text.length >= 1, 'Non-empty rope must not keep empty leaf chunks');
      assert.ok(
        node.text.length <= chunkSize,
        `Leaf chunk "${node.text}" (${node.text.length}) exceeds chunkSize (${chunkSize})`,
      );
      assert.equal(node.weight, node.text.length);
      assert.equal(node.totalLength, node.text.length);
      assert.equal(node.height, 0);
      assert.equal(node.leafCount, 1);
      return node.text.length;
    }

    assert.ok(node.left !== null && node.right !== null, 'Internal node must have left and right children');
    const leftLen = inspect(node.left);
    const rightLen = inspect(node.right);

    assert.equal(node.weight, leftLen, 'Internal node weight must equal left subtree length');
    assert.equal(node.totalLength, leftLen + rightLen, 'Internal node totalLength must equal sum of subtrees');
    assert.equal(
      node.height,
      1 + Math.max(node.left.height, node.right.height),
      'Internal node height must equal 1 + max child height',
    );
    assert.equal(
      node.leafCount,
      node.left.leafCount + node.right.leafCount,
      'Internal node leafCount must equal sum of child leafCounts',
    );
    return leftLen + rightLen;
  }

  const total = inspect(root);
  assert.equal(total, rope.length);
}

/** Deterministic Mulberry32 PRNG for reproducible fuzz testing. */
function createRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('CharityMicroloansRopeBuffer — Chunk Splitting & Invariants', () => {
  test('splits initial ledger string into bounded leaf chunks and maintains subtree weights', () => {
    const text = 'LOAN-KE-408//PRINCIPAL:$2500//AMARA-COOP//ACTIVE';
    const rope = new CharityMicroloansRopeBuffer(text, 6);

    assert.equal(rope.toString(), text);
    assert.equal(rope.length, text.length);
    assert.ok(rope.isBalanced);
    assertRopeInvariants(rope);

    const leaves = rope.getNodeSummary().filter((n) => n.isLeaf);
    assert.ok(leaves.length >= Math.ceil(text.length / 6));
    assert.equal(leaves.map((l) => l.text).join(''), text);
  });

  test('splits large inserted payloads into chunks bounded by chunkSize', () => {
    const rope = new CharityMicroloansRopeBuffer('START|END', 4);
    const payload = '_DISBURSEMENT_COVENANT_VERIFIED_';
    rope.insert(6, payload);

    assert.equal(rope.toString(), 'START|' + payload + 'END');
    assertRopeInvariants(rope);
  });

  test('handles empty, nullish, and invalid chunkSize initialization safely', () => {
    const empty = new CharityMicroloansRopeBuffer('');
    assert.equal(empty.length, 0);
    assert.equal(empty.toString(), '');
    assert.equal(empty.charAt(0), '');
    assert.equal(empty.slice(0, 5), '');
    assertRopeInvariants(empty);

    const nullInit = new CharityMicroloansRopeBuffer(null, 0);
    assert.equal(nullInit.chunkSize, 16);
    assert.equal(nullInit.toString(), '');
    assertRopeInvariants(nullInit);

    const fallback = new CharityMicroloansRopeBuffer('MICRO-IMPACT', -4);
    assert.equal(fallback.chunkSize, 16);
    assert.equal(fallback.toString(), 'MICRO-IMPACT');
    assertRopeInvariants(fallback);
  });
});

describe('CharityMicroloansRopeBuffer — Mid-Chunk Insertion & Deletion', () => {
  test('inserts mid-chunk, at start/end boundaries, and clamps out-of-range indices', () => {
    let native = 'BorrowerAmaraKenyaCoop';
    const rope = new CharityMicroloansRopeBuffer(native, 5);

    // Mid-chunk insert inside first leaf ("Borro")
    rope.insert(3, '++');
    native = native.slice(0, 3) + '++' + native.slice(3);
    assert.equal(rope.toString(), native);
    assertRopeInvariants(rope);

    // Mid-chunk insert inside deeper leaf
    rope.insert(14, '[KE]');
    native = native.slice(0, 14) + '[KE]' + native.slice(14);
    assert.equal(rope.toString(), native);
    assertRopeInvariants(rope);

    // Negative index clamps to 0; oversized index clamps to length
    rope.insert(-25, 'HEAD:');
    native = 'HEAD:' + native;
    rope.insert(99999, ':TAIL');
    native = native + ':TAIL';
    assert.equal(rope.toString(), native);
    assertRopeInvariants(rope);

    // Empty or nullish insert is a no-op
    rope.insert(4, '');
    rope.insert(4, null);
    assert.equal(rope.toString(), native);
    assertRopeInvariants(rope);
  });

  test('deletes mid-chunk and across multiple chunks while preserving invariants', () => {
    let native = 'LOAN-001|TRANCHE-A|DISBURSED-2500|REPAID-500';
    const rope = new CharityMicroloansRopeBuffer(native, 6);

    // Mid-chunk delete inside a single chunk
    rope.delete(2, 4);
    native = native.slice(0, 2) + native.slice(4);
    assert.equal(rope.toString(), native);
    assertRopeInvariants(rope);

    // Multi-chunk spanning delete
    rope.delete(7, 23);
    native = native.slice(0, 7) + native.slice(23);
    assert.equal(rope.toString(), native);
    assertRopeInvariants(rope);

    // Zero-width and inverted deletes are safe no-ops
    rope.delete(4, 4);
    rope.delete(12, 3);
    assert.equal(rope.toString(), native);
    assertRopeInvariants(rope);

    // Full deletion resets cleanly to empty rope and allows fresh inserts
    rope.delete(0, rope.length);
    assert.equal(rope.length, 0);
    assert.equal(rope.toString(), '');
    assertRopeInvariants(rope);

    rope.insert(0, 'NEW-GRANT');
    assert.equal(rope.toString(), 'NEW-GRANT');
    assertRopeInvariants(rope);
  });
});

describe('CharityMicroloansRopeBuffer — O(log n) Indexing & Slice Boundaries', () => {
  test('charAt matches native String across every index and out-of-bounds inputs', () => {
    const text = 'MICRO-IMPACT::LOAN-KE-408::4.5%-APR';
    const rope = new CharityMicroloansRopeBuffer(text, 4);

    for (let i = 0; i < text.length; i += 1) {
      assert.equal(rope.charAt(i), text.charAt(i));
    }

    assert.equal(rope.charAt(-1), '');
    assert.equal(rope.charAt(text.length), '');
    assert.equal(rope.charAt(text.length + 100), '');
    assert.equal(rope.charAt(NaN), '');
    assert.equal(rope.charAt(Infinity), '');
    assert.equal(rope.charAt(5.9), text.charAt(5));
  });

  test('slice matches native String.prototype.slice across all boundary combinations', () => {
    const text = 'GLOBAL-PEER-TO-PEER-MICROFINANCE-LEDGER-2026';
    const rope = new CharityMicroloansRopeBuffer(text, 5);

    const boundaries = [
      [undefined, undefined],
      [0, text.length],
      [0, 0],
      [text.length, text.length],
      [6, 6],
      [15, 5],
      [0, 1],
      [text.length - 1, text.length],
      [4, 21],
      [7, 31],
      [-6, undefined],
      [-15, -4],
      [5, -5],
      [-999, 9],
      [12, 9999],
      [-999, -995],
      [NaN, 6],
    ];

    for (const [start, end] of boundaries) {
      assert.equal(
        rope.slice(start, end),
        text.slice(start, end),
        `Slice mismatch for slice(${String(start)}, ${String(end)})`,
      );
    }
  });
});

describe('CharityMicroloansRopeBuffer — Split, Concat & Fibonacci Rebalancing', () => {
  test('split and concat are non-destructive and keep both buffers valid', () => {
    const text = 'TRANCHE1-TRANCHE2-TRANCHE3-TRANCHE4-ESCROW';
    const rope = new CharityMicroloansRopeBuffer(text, 5);

    for (const idx of [0, 1, 5, rope.root.weight, 19, text.length]) {
      const [left, right] = rope.split(idx);
      assert.equal(left.toString(), text.slice(0, idx));
      assert.equal(right.toString(), text.slice(idx));
      assert.equal(left.toString() + right.toString(), text);
      assert.ok(left.isBalanced);
      assert.ok(right.isBalanced);
      assertRopeInvariants(left);
      assertRopeInvariants(right);

      const rejoined = left.concat(right);
      assert.equal(rejoined.toString(), text);
      assertRopeInvariants(rejoined);
    }

    assert.equal(rope.toString(), text);

    const combined = CharityMicroloansRopeBuffer.concat(
      new CharityMicroloansRopeBuffer('LEDGER:', 4),
      rope,
    );
    assert.equal(combined.toString(), 'LEDGER:' + text);
    assert.equal(combined.chunkSize, 5);
    assert.equal(rope.toString(), text);
    assertRopeInvariants(combined);

    const withStringPrefix = CharityMicroloansRopeBuffer.concat('HEAD:', rope);
    assert.equal(withStringPrefix.toString(), 'HEAD:' + text);
    assert.equal(withStringPrefix.chunkSize, rope.chunkSize);
    assertRopeInvariants(withStringPrefix);
  });

  test('flags skew when autoRebalance is false and restores Fibonacci bound via rebalance()', () => {
    const rope = new CharityMicroloansRopeBuffer('LEDGER_BASE', {
      chunkSize: 4,
      autoRebalance: false,
    });

    for (let i = 0; i < 36; i += 1) {
      rope.insert(0, `T${i % 10}-`);
    }

    assert.equal(rope.isBalanced, false);
    assert.ok(rope.height > rope.fibonacciLimit);

    const beforeText = rope.toString();
    const res = rope.rebalance('test');
    assert.equal(res.rebalanced, true);
    assert.ok(res.afterHeight < res.beforeHeight);
    assert.equal(rope.isBalanced, true);
    assert.ok(rope.height <= fibonacciMaxHeight(rope.length));
    assert.equal(rope.toString(), beforeText);
    assertRopeInvariants(rope);
  });

  test('enforces logarithmic height across 400 skewed prepends with autoRebalance enabled', () => {
    const rope = new CharityMicroloansRopeBuffer('COVENANT', {
      chunkSize: 8,
      autoRebalance: true,
    });

    let native = 'COVENANT';
    for (let i = 0; i < 400; i += 1) {
      const tag = `[L${i}]`;
      rope.insert(0, tag);
      native = tag + native;
    }

    assert.equal(rope.toString(), native);
    assert.ok(rope.isBalanced);
    assert.ok(rope.height <= rope.fibonacciLimit);
    assert.ok(rope.rebalanceCount > 0);
    assertRopeInvariants(rope);
  });

  test('getStats and getTreeModel report accurate topology and truncation bounds', () => {
    const text = 'A'.repeat(120);
    const rope = new CharityMicroloansRopeBuffer(text, 4);
    const stats = rope.getStats();
    assert.equal(stats.length, 120);
    assert.equal(stats.leafCount, 30);
    assert.equal(stats.internalCount, 29);
    assert.equal(stats.totalNodes, 59);

    const bounded = rope.getTreeModel(15);
    assert.equal(bounded.truncated, true);
    assert.equal(bounded.renderedNodes, 15);
  });
});

describe('CharityMicroloansRopeBuffer — Large-String Equivalence Against Native String', () => {
  test('matches native String across 350 randomized small-chunk edits with full invariant validation', () => {
    const rng = createRng(0x71602026);
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-$%/: ';
    const randomText = (len) => {
      let s = '';
      for (let i = 0; i < len; i += 1) {
        s += alphabet[Math.floor(rng() * alphabet.length)];
      }
      return s;
    };

    let native = randomText(140);
    let rope = new CharityMicroloansRopeBuffer(native, 7);

    for (let step = 0; step < 350; step += 1) {
      const roll = rng();
      if (roll < 0.45 || native.length === 0) {
        const idx = Math.floor(rng() * (native.length + 1));
        const chunk = randomText(1 + Math.floor(rng() * 19));
        rope.insert(idx, chunk);
        native = native.slice(0, idx) + chunk + native.slice(idx);
      } else if (roll < 0.85) {
        const a = Math.floor(rng() * native.length);
        const b = Math.min(native.length, a + 1 + Math.floor(rng() * 25));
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

  test('matches native String on 65,000+ character ledger across 300 edits, charAt, and slices', () => {
    const rng = createRng(0x7160beef);
    const seedSegment = 'LOAN-KE-408::PRINCIPAL-$2500::REPAY-12M::';
    let native = seedSegment.repeat(1600); // 65,600 chars
    const rope = new CharityMicroloansRopeBuffer(native, 64);

    assert.equal(rope.length, native.length);
    assert.ok(rope.height <= rope.fibonacciLimit);

    for (let step = 0; step < 300; step += 1) {
      if (step % 3 !== 2) {
        const idx = Math.floor(rng() * (native.length + 1));
        const addition = `[TX-${step}:${'R'.repeat((step % 21) + 1)}]`;
        rope.insert(idx, addition);
        native = native.slice(0, idx) + addition + native.slice(idx);
      } else {
        const start = Math.floor(rng() * Math.max(1, native.length - 10));
        const end = Math.min(native.length, start + 1 + Math.floor(rng() * 190));
        rope.delete(start, end);
        native = native.slice(0, start) + native.slice(end);
      }

      assert.equal(rope.length, native.length);

      const checkIdx = Math.floor(rng() * native.length);
      assert.equal(rope.charAt(checkIdx), native.charAt(checkIdx));

      const sliceStart = Math.floor(rng() * native.length);
      const sliceEnd = Math.min(native.length, sliceStart + Math.floor(rng() * 450));
      assert.equal(rope.slice(sliceStart, sliceEnd), native.slice(sliceStart, sliceEnd));
    }

    assert.equal(rope.toString(), native);
    assert.ok(rope.isBalanced);
    assertRopeInvariants(rope);
  });
});

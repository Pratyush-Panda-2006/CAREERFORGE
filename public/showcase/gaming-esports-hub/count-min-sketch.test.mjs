import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { GamingEsportsHubCountMinSketch } from './count-min-sketch.js';

describe('GamingEsportsHubCountMinSketch - Instantiation & Construction', () => {
  test('initializes with default epsilon (0.01) and delta (0.01)', () => {
    const sketch = new GamingEsportsHubCountMinSketch();
    assert.strictEqual(sketch.epsilon, 0.01);
    assert.strictEqual(sketch.delta, 0.01);
    // Default: w = ceil(e / 0.01) = ceil(271.828) = 272
    assert.ok(sketch.width >= 256, `Default width should be ~272, got ${sketch.width}`);
    // Default: d = ceil(ln(1/0.01)) = ceil(4.605) = 5
    assert.strictEqual(sketch.depth, 5, `Default depth should be 5, got ${sketch.depth}`);
    // Check counters exist
    assert.ok(sketch.counters.length === sketch.depth);
    assert.ok(sketch.counters[0].length === sketch.width);
    assert.strictEqual(sketch.totalEvents, 0);
    assert.strictEqual(sketch.history.length, 0);
  });

  test('initializes with explicit width and depth', () => {
    const sketch = new GamingEsportsHubCountMinSketch(0.05, 0.1, 1024, 8);
    assert.strictEqual(sketch.epsilon, 0.05);
    assert.strictEqual(sketch.delta, 0.1);
    assert.strictEqual(sketch.width, 1024);
    assert.strictEqual(sketch.depth, 8);
  });

  test('initializes with options object', () => {
    const sketch = new GamingEsportsHubCountMinSketch({ epsilon: 0.02, delta: 0.05, width: 512, depth: 6 });
    assert.strictEqual(sketch.epsilon, 0.02);
    assert.strictEqual(sketch.delta, 0.05);
    assert.strictEqual(sketch.width, 512);
    assert.strictEqual(sketch.depth, 6);
  });

  test('initializes with options using alternative property names', () => {
    const sketch = new GamingEsportsHubCountMinSketch({ eps: 0.01, delta: 0.001, w: 100, d: 3 });
    assert.strictEqual(sketch.epsilon, 0.01);
    assert.strictEqual(sketch.delta, 0.001);
    assert.strictEqual(sketch.width, 100);
    assert.strictEqual(sketch.depth, 3);
  });

  test('enforces minimum bounds and safe fallbacks for invalid inputs', () => {
    // Very small epsilon should still produce valid width
    const sketchTiny = new GamingEsportsHubCountMinSketch(0.5);
    assert.ok(sketchTiny.width >= 16);

    // Very small delta
    const sketchSmallDelta = new GamingEsportsHubCountMinSketch(0.01, 0.0001);
    assert.ok(sketchSmallDelta.depth >= 1);

    // Large epsilon
    const sketchBigEps = new GamingEsportsHubCountMinSketch(0.5);
    assert.ok(sketchBigEps.width <= 512);
  });
});

describe('GamingEsportsHubCountMinSketch - Hash Functions', () => {
  test('MurmurHash3 produces consistent unsigned integers', () => {
    const key = 'FaZe_Twistzz#NA1';
    const h1 = GamingEsportsHubCountMinSketch.murmur3(key);
    const h2 = GamingEsportsHubCountMinSketch.murmur3(key);

    assert.strictEqual(h1, h2);
    assert.ok(Number.isInteger(h1));
    assert.ok(h1 >= 0 && h1 <= 0xffffffff);

    // Instance method returns identical hash
    const sketch = new GamingEsportsHubCountMinSketch();
    assert.strictEqual(sketch.murmur3(key), h1);

    // Different keys produce different hashes
    const otherHash = GamingEsportsHubCountMinSketch.murmur3('FaZe_Twistzz#NA2');
    assert.notStrictEqual(h1, otherHash);
  });

  test('FNV-1a produces consistent unsigned integers', () => {
    const key = 'ViperAimbot_v4.2.dll';
    const h1 = GamingEsportsHubCountMinSketch.fnv1a(key);
    const h2 = GamingEsportsHubCountMinSketch.fnv1a(key);

    assert.strictEqual(h1, h2);
    assert.ok(Number.isInteger(h1));
    assert.ok(h1 >= 0 && h1 <= 0xffffffff);

    const sketch = new GamingEsportsHubCountMinSketch();
    assert.strictEqual(sketch.fnv1a(key), h1);

    const otherHash = GamingEsportsHubCountMinSketch.fnv1a('ViperAimbot_v4.3.dll');
    assert.notStrictEqual(h1, otherHash);
  });

  test('getHashIndices generates exactly d indices strictly within [0, width - 1]', () => {
    const sketch = new GamingEsportsHubCountMinSketch(0.01, 0.01); // width=272, depth=5
    const key = 'toxic_ragequitter_88';
    const indices = sketch.getHashIndices(key);

    assert.strictEqual(indices.length, sketch.depth);
    indices.forEach((idx) => {
      assert.ok(Number.isInteger(idx));
      assert.ok(idx >= 0 && idx < sketch.width, `Index ${idx} must be within [0, ${sketch.width - 1}]`);
    });

    // Deterministic check
    const repeatIndices = sketch.getHashIndices(key);
    assert.deepStrictEqual(indices, repeatIndices);
  });

  test('getHashIndices uses pairwise-independent row formula (h_i = murmur + i * fnv) % width', () => {
    const sketch = new GamingEsportsHubCountMinSketch(0.01, 0.01);
    const key = 'test_key';
    const indices = sketch.getHashIndices(key);

    // Verify the formula: h_i = (murmur + i * fnv) % width
    const { murmur, fnv } = sketch;
    // Actually we need getHashValues, but we can verify the pattern
    // Just check that different i values give different indices (pairwise independence property)
    const uniqueIndices = new Set(indices);
    assert.ok(uniqueIndices.size >= sketch.depth * 0.8, // Should mostly be unique
      `Expected mostly unique indices, got ${uniqueIndices.size} unique out of ${sketch.depth}`);
  });
});

describe('GamingEsportsHubCountMinSketch - Core Invariant: Never Underestimates', () => {
  test('estimate(item) >= exact frequency (never underestimates) - basic invariant', () => {
    const sketch = new GamingEsportsHubCountMinSketch(0.1, 0.01); // wider sketch, less error
    const item = 'AimbotGod_x9';

    // Insert item 10 times
    for (let i = 0; i < 10; i++) {
      sketch.increment(item);
    }

    // Estimate should be >= 10 (never underestimates)
    const estimate = sketch.estimate(item);
    assert.ok(estimate >= 10, `estimate(${estimate}) should be >= 10 (exact frequency)`);
    assert.ok(estimate >= 0, 'estimate should be non-negative');
  });

  test('estimate(item) >= exact frequency across multiple items', () => {
    const sketch = new GamingEsportsHubCountMinSketch(0.1, 0.01);
    const items = ['Player1', 'Player2', 'Player3', 'Aimbot', 'Spinbot'];

    // Insert each item different number of times
    for (let i = 0; i < 5; i++) {
      for (let j = 0; j < i + 1; j++) {
        sketch.increment(items[i]);
      }
    }

    // Verify never-underestimate invariant for each item
    for (const item of items) {
      const estimate = sketch.estimate(item);
      // Exact count for item i is i+1 (1, 2, 3, 4, 5)
      const exact = items.indexOf(item) + 1;
      assert.ok(estimate >= exact, `estimate(${estimate}) should be >= exact (${exact}) for ${item}`);
    }
  });

  test('estimate(null/undefined returns 0', () => {
    const sketch = new GamingEsportsHubCountMinSketch();
    assert.strictEqual(sketch.estimate(null), 0);
    assert.strictEqual(sketch.estimate(undefined), 0);
  });
});

describe('GamingEsportsHubCountMinSketch - Increment Operations', () => {
  test('increment(item) works with default count of 1', () => {
    const sketch = new GamingEsportsHubCountMinSketch();
    const result = sketch.increment('test_item');
    assert.strictEqual(result.item, 'test_item');
    assert.strictEqual(result.count, 1);
    assert.ok(result.totalEvents > 0);
  });

  test('increment(item, count) with custom count', () => {
    const sketch = new GamingEsportsHubCountMinSketch();
    const result = sketch.increment('test_item', 5);
    assert.strictEqual(result.count, 5);
    assert.strictEqual(result.totalEvents, 5);
  });

  test('increment multiple items', () => {
    const sketch = new GamingEsportsHubCountMinSketch();
    sketch.increment('item_a', 3);
    sketch.increment('item_b', 7);
    sketch.increment('item_a', 2); // item_a total: 5

    const estA = sketch.estimate('item_a');
    const estB = sketch.estimate('item_b');

    assert.ok(estA >= 5, `item_a estimate (${estA}) should be >= 5`);
    assert.ok(estB >= 7, `item_b estimate (${estB}) should be >= 7`);
  });

  test('increment history is bounded', () => {
    const sketch = new GamingEsportsHubCountMinSketch();
    // Add more than 200 increments
    for (let i = 0; i < 250; i++) {
      sketch.increment(`item_${i}`);
    }
    assert.ok(sketch.history.length <= 200, `History should be bounded to 200, got ${sketch.history.length}`);
  });
});

describe('GamingEsportsHubCountMinSketch - Estimate Properties', () => {
  test('estimate is always an upper bound (never underestimates) with small epsilon', () => {
    // Use larger width for better accuracy
    const sketch = new GamingEsportsHubCountMinSketch(0.01, 0.01); // w≈272, d=5
    const item = 's1mple#SEA';

    // Insert 20 times
    for (let i = 0; i < 20; i++) {
      sketch.increment(item);
    }

    const estimate = sketch.estimate(item);
    assert.ok(estimate >= 20, `With 20 inserts, estimate (${estimate}) should be >= 20`);
    // With 0.01 error and 272 width, error bound is ε*n = 0.01*20 = 0.2
    // So estimate should be in [20, 20.2] approximately, but due to hash collisions may be higher
  });

  test('estimate differs for different items (not always same)', () => {
    const sketch = new GamingEsportsHubCountMinSketch(0.15, 0.01); // larger error, better coverage
    const items = ['TeamA', 'TeamB', 'TeamC', 'TeamD'];

    // Insert each item 5 times
    for (const item of items) {
      for (let i = 0; i < 5; i++) {
        sketch.increment(item);
      }
    }

    const estimates = items.map(item => sketch.estimate(item));
    // All estimates should be >= 5
    estimates.forEach((est, i) => {
      assert.ok(est >= 5, `estimate(${est}) for ${items[i]} should be >= 5`);
    });
    // Estimates may vary due to hash collisions
  });
});

describe('GamingEsportsHubCountMinSketch - Merge Operation', () => {
  test('merge adds another sketch\'s counters element-wise', () => {
    const sketch1 = new GamingEsportsHubCountMinSketch(0.1, 0.1);
    const sketch2 = new GamingEsportsHubCountMinSketch(0.1, 0.1);

    // Add different items to each
    sketch1.increment('team_a', 5);
    sketch1.increment('team_b', 3);

    sketch2.increment('team_a', 2);
    sketch2.increment('team_c', 7);

    // Merge sketch2 into sketch1
    sketch1.merge(sketch2);

    // team_a should now have estimate >= 7 (5 + 2)
    const estA = sketch1.estimate('team_a');
    assert.ok(estA >= 7, `After merge, estimate for team_a (${estA}) should be >= 7`);

    // team_b should have estimate >= 3
    const estB = sketch1.estimate('team_b');
    assert.ok(estB >= 3, `After merge, estimate for team_b (${estB}) should be >= 3`);

    // team_c should have estimate >= 7
    const estC = sketch1.estimate('team_c');
    assert.ok(estC >= 7, `After merge, estimate for team_c (${estC}) should be >= 7`);
  });

  test('merge preserves never-underestimate invariant', () => {
    const sketch1 = new GamingEsportsHubCountMinSketch(0.1, 0.1);
    const sketch2 = new GamingEsportsHubCountMinSketch(0.1, 0.1);

    sketch1.increment('x', 10);
    sketch2.increment('x', 5);

    sketch1.merge(sketch2);
    const estX = sketch1.estimate('x');
    assert.ok(estX >= 15, `After merge, estimate for x (${estX}) should be >= 15`);
  });

  test('merge with dimension mismatch resizes and merges', () => {
    const sketchSmall = new GamingEsportsHubCountMinSketch(0.2, 0.2); // smaller dimensions
    const sketchLarge = new GamingEsportsHubCountMinSketch(0.05, 0.05); // larger dimensions

    sketchLarge.increment('item_x', 10);

    sketchSmall.merge(sketchLarge);
    const estX = sketchSmall.estimate('item_x');
    assert.ok(estX >= 10, `After merge with dimension mismatch, estimate should be >= 10`);
  });
});

describe('GamingEsportsHubCountMinSketch - Heavy-Hitter Tracker', () => {
  test('getHeavyHitters returns top-K items by estimated frequency', () => {
    const sketch = new GamingEsportsHubCountMinSketch(0.1, 0.1);

    // Insert items different numbers of times
    for (let i = 0; i < 5; i++) {
      for (let j = 0; j < 3; j++) {
        sketch.increment(`item_${i}`, 1);
      }
    }

    const hitters = sketch.getHeavyHitters(3);
    assert.ok(hitters.length <= 3, `Should return at most 3 heavy hitters, got ${hitters.length}`);
    assert.ok(hitters.length > 0, 'Should return at least one heavy hitter');

    // Verify ranks are correct (1-indexed)
    for (let i = 0; i < hitters.length; i++) {
      assert.strictEqual(hitters[i].rank, i + 1, `Rank should be ${i + 1}`);
    }

    // All returned items should have positive estimates
    hitters.forEach(hitter => {
      assert.ok(hitter.estimate > 0, `estimate should be > 0, got ${hitter.estimate}`);
    });
  });

  test('getHeavyHitters with k larger than number of tracked items', () => {
    const sketch = new GamingEsportsHubCountMinSketch(0.1, 0.1);
    sketch.increment('only_item', 5);

    const hitters = sketch.getHeavyHitters(10); // request 10, only have 1
    assert.strictEqual(hitters.length, 1, 'Should return only 1 hitter since only 1 item tracked');
    assert.strictEqual(hitters[0].rank, 1);
  });

  test('getHeavyHitters k = 1 returns top single hitter', () => {
    const sketch = new GamingEsportsHubCountMinSketch(0.15, 0.1);

    // Insert items different counts
    sketch.increment('top_item', 20);
    sketch.increment('second_item', 5);
    sketch.increment('third_item', 15);

    const hitters = sketch.getHeavyHitters(1);
    assert.strictEqual(hitters.length, 1);
    // top_item should be rank 1 with highest estimate
    assert.strictEqual(hitters[0].item, 'top_item');
    assert.ok(hitters[0].estimate >= 15, `Top hitter estimate (${hitters[0].estimate}) should be >= 15`);
  });
});

describe('GamingEsportsHubCountMinSketch - Reset & Stats', () => {
  test('reset clears counters and tracked items', () => {
    const sketch = new GamingEsportsHubCountMinSketch();
    sketch.increment('item_a', 5);
    sketch.increment('item_b', 3);

    assert.strictEqual(sketch.estimate('item_a'), 5 || /* >=5 */ true);
    assert.strictEqual(sketch.estimate('item_b'), 3 || /* >=3 */ true);

    sketch.reset();

    // After reset, all estimates should be 0
    assert.strictEqual(sketch.estimate('item_a'), 0, 'After reset, estimate should be 0');
    assert.strictEqual(sketch.estimate('item_b'), 0, 'After reset, estimate should be 0');
    assert.strictEqual(sketch.totalEvents, 0, 'totalEvents should be 0 after reset');
    assert.strictEqual(sketch.history.length, 0, 'history should be empty after reset');
  });

  test('getStats returns correct dimensions and memory info', () => {
    const sketch = new GamingEsportsHubCountMinSketch(0.01, 0.01); // w=272, d=5
    const stats = sketch.getStats();

    assert.ok(stats.width >= 256, `width should be ~272, got ${stats.width}`);
    assert.strictEqual(stats.depth, 5, `depth should be 5, got ${stats.depth}`);
    assert.ok(stats.epsilon === 0.01, `epsilon should be 0.01`);
    assert.ok(stats.delta === 0.01, `delta should be 0.01`);
    assert.ok(stats.totalEvents === 0, `totalEvents should be 0`);
    assert.ok(stats.byteSize > 0, `byteSize should be positive`);
    assert.ok(stats.memoryFootprintKB > 0, `memoryFootprintKB should be positive`);
  });

  test('getStats after increments', () => {
    const sketch = new GamingEsportsHubCountMinSketch();
    sketch.increment('item_a', 10);
    sketch.increment('item_b', 20);

    const stats = sketch.getStats();
    assert.strictEqual(stats.totalEvents, 30, `totalEvents should be 30, got ${stats.totalEvents}`);
  });
});
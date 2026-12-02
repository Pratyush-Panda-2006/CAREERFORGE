import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  RealEstateLuxeVectorIndex,
  DEFAULT_LUXE_ESTATES,
  LUXE_DIMENSION_LABELS,
  createDefaultLuxeIndex,
} from './vector-similarity.js';

const EPSILON = 1e-12;

function assertNear(actual, expected, tolerance = EPSILON, message = '') {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${message ? `${message}: ` : ''}expected ${actual} to be within ${tolerance} of ${expected}`
  );
}

describe('RealEstateLuxeVectorIndex (#4611)', () => {
  it('computes exact cosine similarity for parallel, orthogonal, inverse, and known-angle vectors', () => {
    const index = new RealEstateLuxeVectorIndex();

    // Parallel vectors (scaled magnitudes)
    assertNear(index.cosineSimilarity([1, 2, 3], [2, 4, 6]), 1.0, EPSILON, 'parallel vectors');
    assertNear(index.cosineSimilarity([0.5, 0.5, 0.5], [10, 10, 10]), 1.0, EPSILON, 'scaled parallel');

    // Orthogonal vectors (90 degrees)
    assertNear(index.cosineSimilarity([1, 0, 0], [0, 1, 0]), 0.0, EPSILON, 'orthogonal basis');
    assertNear(index.cosineSimilarity([1, 1, 0], [1, -1, 0]), 0.0, EPSILON, 'orthogonal diagonal');

    // Inverse / opposite vectors (180 degrees)
    assertNear(index.cosineSimilarity([1, -2, 3], [-2, 4, -6]), -1.0, EPSILON, 'inverse vectors');

    // 45-degree and 60-degree known cosines
    assertNear(index.cosineSimilarity([1, 0], [1, 1]), Math.SQRT1_2, EPSILON, '45-degree angle');
    assertNear(
      index.cosineSimilarity([1, 0], [0.5, Math.sqrt(3) / 2]),
      0.5,
      EPSILON,
      '60-degree angle'
    );

    // Zero-vector safety (must not return NaN)
    assert.equal(index.cosineSimilarity([0, 0, 0], [1, 2, 3]), 0);
    assert.equal(index.cosineSimilarity([1, 2, 3], [0, 0, 0]), 0);
  });

  it('normalizes vectors to unit L2 length without mutating inputs', () => {
    const index = new RealEstateLuxeVectorIndex();
    const raw = [3, -4, 0, 0];
    const unit = index.normalizeVector(raw);

    assert.deepEqual(raw, [3, -4, 0, 0]);
    assertNear(unit[0], 0.6, EPSILON);
    assertNear(unit[1], -0.8, EPSILON);
    assertNear(unit[2], 0, EPSILON);
    assertNear(unit[3], 0, EPSILON);

    const norm = Math.sqrt(unit.reduce((acc, v) => acc + v * v, 0));
    assertNear(norm, 1.0, EPSILON, 'L2 norm after normalization');

    // TypedArray input and zero-vector normalization
    const typedUnit = index.normalizeVector(new Float32Array([1, 1, 1, 1]));
    for (const component of typedUnit) {
      assertNear(component, 0.5, 1e-6);
    }
    assert.deepEqual(index.normalizeVector([0, 0, 0]), [0, 0, 0]);
  });

  it('computes accurate Euclidean L2 distances', () => {
    const index = new RealEstateLuxeVectorIndex();
    assertNear(index.euclideanDistance([0, 0], [3, 4]), 5.0);
    assertNear(index.euclideanDistance([1, 2, 3], [1, 2, 3]), 0.0);
    assertNear(
      index.euclideanDistance([2, 5, 1], [6, 2, 1]),
      index.euclideanDistance([6, 2, 1], [2, 5, 1])
    );
  });

  it('handles empty index bounds and invalid k values gracefully', () => {
    const index = new RealEstateLuxeVectorIndex();
    assert.equal(index.size, 0);
    assert.deepEqual(index.listVectors(), []);

    assert.deepEqual(index.queryTopK([1, 0, 0], 5), []);
    assert.deepEqual(index.queryTopK([0.5, 0.5, 0.5], 0), []);
    assert.deepEqual(index.queryTopK([0.5, 0.5, 0.5], -10), []);

    // Adding then clearing restores empty behavior and dimension flexibility
    index.addVector('temp-villa', [1, 0, 0], { name: 'Temp' });
    assert.equal(index.size, 1);
    assert.deepEqual(index.queryTopK([1, 0, 0], 0), []);
    assert.deepEqual(index.queryTopK([1, 0, 0], -2), []);

    index.clear();
    assert.equal(index.size, 0);
    assert.deepEqual(index.queryTopK([1, 0, 0, 0], 5), []);
  });

  it('ranks Top-K results accurately by Cosine similarity and Euclidean distance', () => {
    const index = new RealEstateLuxeVectorIndex();
    index.addVector('villa-exact', [1, 0, 0], { name: 'Exact Match' });
    index.addVector('villa-close', [0.9, 0.4, 0], { name: 'Close Match' });
    index.addVector('villa-scaled', [10, 0, 0], { name: 'Scaled Parallel' });
    index.addVector('villa-ortho', [0, 1, 0], { name: 'Orthogonal Estate' });
    index.addVector('villa-opposite', [-1, 0, 0], { name: 'Opposite Estate' });

    // Cosine Top-3: parallel vectors (exact & scaled) tie at 1.0 (tie-break: lower distance first -> villa-exact)
    const cosineTop3 = index.queryTopK([1, 0, 0], 3, { metric: 'cosine' });
    assert.equal(cosineTop3.length, 3);
    assert.deepEqual(
      cosineTop3.map((r) => r.id),
      ['villa-exact', 'villa-scaled', 'villa-close']
    );
    assert.equal(cosineTop3[0].rank, 1);
    assertNear(cosineTop3[0].similarity, 1.0);
    assertNear(cosineTop3[1].similarity, 1.0);
    assert.ok(cosineTop3[2].similarity > 0.9 && cosineTop3[2].similarity < 1.0);

    // Euclidean Top-3: scaled [10, 0, 0] is far in L2 distance, so close [0.9, 0.4, 0] beats it
    const euclidTop3 = index.queryTopK([1, 0, 0], 3, { metric: 'euclidean' });
    assert.deepEqual(
      euclidTop3.map((r) => r.id),
      ['villa-exact', 'villa-close', 'villa-ortho']
    );
    assertNear(euclidTop3[0].distance, 0);
    assert.ok(euclidTop3[1].distance < euclidTop3[2].distance);

    // k exceeding index size clamps cleanly to all available records
    const allResults = index.queryTopK([1, 0, 0], 100);
    assert.equal(allResults.length, 5);

    // Threshold filtering for cosine and euclidean
    const highCosine = index.queryTopK([1, 0, 0], 10, { metric: 'cosine', threshold: 0.95 });
    assert.deepEqual(
      highCosine.map((r) => r.id),
      ['villa-exact', 'villa-scaled']
    );

    const tightEuclid = index.queryTopK([1, 0, 0], 10, { metric: 'euclidean', threshold: 0.5 });
    assert.deepEqual(
      tightEuclid.map((r) => r.id),
      ['villa-exact', 'villa-close']
    );
  });

  it('enforces input validation, dimension consistency, and defensive cloning', () => {
    const index = new RealEstateLuxeVectorIndex();
    const sourceVec = [0.8, 0.6];
    const sourceMeta = { name: 'Cliffside Villa', tags: ['ocean'] };

    index.addVector('cliffside-1', sourceVec, sourceMeta);
    sourceVec[0] = -999;
    sourceMeta.tags.push('tampered');

    const stored = index.getVector('cliffside-1');
    assert.deepEqual(stored.vector, [0.8, 0.6]);
    assert.deepEqual(stored.metadata.tags, ['ocean']);

    // Mutating returned object does not mutate index
    stored.vector[1] = -999;
    assert.deepEqual(index.getVector('cliffside-1').vector, [0.8, 0.6]);

    // Updating existing id updates vector & metadata without duplicating entry
    index.addVector('cliffside-1', [0.6, 0.8], { name: 'Cliffside Updated' });
    assert.equal(index.size, 1);
    assert.equal(index.getVector('cliffside-1').metadata.name, 'Cliffside Updated');

    // Invalid inputs and dimension mismatches
    assert.throws(() => index.addVector('', [1, 2]), TypeError);
    assert.throws(() => index.addVector('bad-empty', []), RangeError);
    assert.throws(() => index.addVector('bad-nan', [1, Number.NaN]), RangeError);
    assert.throws(() => index.addVector('bad-dim', [1, 2, 3]), RangeError);
    assert.throws(() => index.queryTopK([1, 2, 3], 3), RangeError);
    assert.throws(() => index.cosineSimilarity([1, 2], [1, 2, 3]), RangeError);
    assert.throws(() => index.euclideanDistance([1, 2], [1, 2, 3]), RangeError);

    assert.equal(index.removeVector('cliffside-1'), true);
    assert.equal(index.removeVector('nonexistent'), false);
    assert.equal(index.size, 0);
  });

  it('creates curated Real Estate Luxe index and runs high-volume Top-K queries accurately', () => {
    const luxeIndex = createDefaultLuxeIndex();
    assert.equal(luxeIndex.size, DEFAULT_LUXE_ESTATES.length);
    assert.equal(luxeIndex.dimensions, LUXE_DIMENSION_LABELS.length);

    const coastalQuery = [0.91, 0.99, 0.78, 0.76, 0.85, 0.86];
    const matches = luxeIndex.queryTopK(coastalQuery, 3);
    assert.equal(matches.length, 3);
    assert.equal(matches[0].id, 'carbon-beach-pavilion-malibu');
    assertNear(matches[0].similarity, 1.0);

    // High-volume sub-millisecond benchmark sanity check (1,500 vectors x 32D)
    const largeIndex = new RealEstateLuxeVectorIndex({ dimensions: 32 });
    for (let i = 0; i < 1500; i += 1) {
      const vec = new Array(32);
      for (let d = 0; d < 32; d += 1) {
        vec[d] = Math.sin((i + 1) * 0.37 + d * 1.13);
      }
      largeIndex.addVector(`estate-${i}`, vec, { idx: i });
    }

    const query = new Array(32).fill(0).map((_, d) => Math.sin(43 * 0.37 + d * 1.13));
    const t0 = performance.now();
    const top5 = largeIndex.queryTopK(query, 5);
    const elapsedMs = performance.now() - t0;

    assert.equal(top5.length, 5);
    assert.equal(top5[0].id, 'estate-42');
    assertNear(top5[0].similarity, 1.0);
    assert.ok(elapsedMs < 50, `Expected fast execution, took ${elapsedMs.toFixed(2)} ms`);
  });
});

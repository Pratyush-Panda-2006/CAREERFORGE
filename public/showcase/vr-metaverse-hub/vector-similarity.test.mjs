import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEFAULT_VR_EMBEDDINGS,
  VR_DIMENSION_LABELS,
  VrMetaverseHubVectorIndex,
  parseVectorInput
} from './vector-similarity.js';

const EPSILON = 1e-12;

describe('VrMetaverseHubVectorIndex', () => {
  it('computes exact cosine similarity for parallel, orthogonal, inverse, and known-angle vectors', () => {
    const index = new VrMetaverseHubVectorIndex();

    // Parallel vectors (0 deg -> cos = 1)
    assert.ok(Math.abs(index.cosineSimilarity([3, 4, 0], [6, 8, 0]) - 1) < EPSILON);

    // Orthogonal vectors (90 deg -> cos = 0)
    assert.ok(Math.abs(index.cosineSimilarity([1, 0, 0], [0, 1, 0])) < EPSILON);
    assert.ok(Math.abs(index.cosineSimilarity([2, -2, 1], [1, 1, 0])) < EPSILON);

    // Inverse / anti-parallel vectors (180 deg -> cos = -1)
    assert.ok(Math.abs(index.cosineSimilarity([1, -2, 3], [-2, 4, -6]) + 1) < EPSILON);

    // 45-degree angle -> cos(45°) = 1 / sqrt(2)
    assert.ok(
      Math.abs(index.cosineSimilarity([1, 0], [1, 1]) - Math.SQRT1_2) < EPSILON
    );

    // Zero vector safely returns 0 instead of NaN
    assert.equal(index.cosineSimilarity([0, 0, 0], [1, 2, 3]), 0);
    assert.equal(index.cosineSimilarity([1, 2, 3], [0, 0, 0]), 0);
  });

  it('normalizes vectors to unit L2 magnitude and preserves zero vectors safely', () => {
    const index = new VrMetaverseHubVectorIndex();
    const raw = [3, 4, 0];
    const normalized = index.normalizeVector(raw);

    assert.ok(Math.abs(normalized[0] - 0.6) < EPSILON);
    assert.ok(Math.abs(normalized[1] - 0.8) < EPSILON);
    assert.ok(Math.abs(normalized[2] - 0.0) < EPSILON);
    assert.ok(Math.abs(index.magnitude(normalized) - 1) < EPSILON);

    // Input array is not mutated
    assert.deepEqual(raw, [3, 4, 0]);

    // Zero vector normalizes to zero vector without division by zero
    assert.deepEqual(index.normalizeVector([0, 0, 0, 0]), [0, 0, 0, 0]);
  });

  it('stores document embeddings with metadata and enforces dimensional consistency', () => {
    const index = new VrMetaverseHubVectorIndex();
    const record = index.addVector('XR-LOUNGE-1', [3, 4, 0], { zone: 'Lounge' });

    assert.equal(index.size, 1);
    assert.equal(index.dimensions, 3);
    assert.equal(record.id, 'XR-LOUNGE-1');
    assert.deepEqual(record.vector, [3, 4, 0]);
    assert.ok(Math.abs(record.magnitude - 5) < EPSILON);
    assert.deepEqual(record.metadata, { zone: 'Lounge' });

    // Updating same id replaces cleanly
    index.addVector('XR-LOUNGE-1', [0, 5, 12], { zone: 'Updated Lounge' });
    assert.equal(index.size, 1);

    // Mismatched dimensions throw
    assert.throws(() => index.addVector('XR-BAD', [1, 2]), /Dimension mismatch/);
    assert.throws(() => index.addVector('  ', [1, 2, 3]), /non-empty string/);
  });

  it('ranks Top-K nearest neighbors in strict descending cosine order', () => {
    const index = new VrMetaverseHubVectorIndex();
    index.addVector('NODE-INVERSE', [-1, 0, 0], { zone: 'Inverse' });
    index.addVector('NODE-ORTHOGONAL', [0, 1, 0], { zone: 'Orthogonal' });
    index.addVector('NODE-NEAR', [0.8, 0.6, 0], { zone: 'Near' });
    index.addVector('NODE-EXACT', [5, 0, 0], { zone: 'Exact' });

    const top3 = index.queryTopK([1, 0, 0], 3, { metric: 'cosine' });

    assert.equal(top3.length, 3);
    assert.deepEqual(
      top3.map((r) => r.id),
      ['NODE-EXACT', 'NODE-NEAR', 'NODE-ORTHOGONAL']
    );
    assert.deepEqual(
      top3.map((r) => r.rank),
      [1, 2, 3]
    );
    assert.ok(Math.abs(top3[0].similarity - 1) < EPSILON);
    assert.ok(Math.abs(top3[1].similarity - 0.8) < EPSILON);
    assert.ok(Math.abs(top3[2].similarity - 0) < EPSILON);
    assert.ok(Math.abs(top3[0].angleDegrees) < EPSILON);
    assert.ok(Math.abs(top3[2].angleDegrees - 90) < EPSILON);
  });

  it('supports Euclidean distance ranking and threshold filtering for both metrics', () => {
    const index = new VrMetaverseHubVectorIndex();
    index.addVector('FAR', [10, 10]);
    index.addVector('CLOSE', [1, 1]);
    index.addVector('MID', [3, 4]);

    const euclideanRanked = index.queryTopK([0, 0], 5, { metric: 'euclidean' });
    assert.deepEqual(
      euclideanRanked.map((r) => r.id),
      ['CLOSE', 'MID', 'FAR']
    );
    assert.ok(Math.abs(euclideanRanked[1].distance - 5) < EPSILON);

    const cosineFiltered = index.queryTopK([1, 1], 5, {
      metric: 'cosine',
      threshold: 0.99
    });
    assert.deepEqual(
      cosineFiltered.map((r) => r.id),
      ['CLOSE', 'FAR']
    );

    const euclideanFiltered = index.queryTopK([0, 0], 5, {
      metric: 'euclidean',
      threshold: 5.5
    });
    assert.deepEqual(
      euclideanFiltered.map((r) => r.id),
      ['CLOSE', 'MID']
    );
  });

  it('handles empty index bounds, out-of-range k, removal, and invalid query errors cleanly', () => {
    const index = new VrMetaverseHubVectorIndex();

    // Empty index returns []
    assert.deepEqual(index.queryTopK([1, 0, 0], 5), []);

    index.addVector('ANCHOR-A', [1, 0]);
    assert.deepEqual(index.queryTopK([1, 0], 0), []);
    assert.deepEqual(index.queryTopK([1, 0], -2), []);
    assert.deepEqual(index.queryTopK([1, 0], Number.NaN), []);
    assert.equal(index.queryTopK([1, 0], 100).length, 1);

    assert.throws(() => index.queryTopK([1, 0, 0], 2), /Dimension mismatch/);
    assert.throws(() => index.queryTopK([], 2), /non-empty/);
    assert.throws(() => index.queryTopK([1, 0], 2, { metric: 'manhattan' }), /Unsupported metric/);

    // Removing last entry resets unconstrained dimensionality
    assert.equal(index.removeVector('ANCHOR-A'), true);
    assert.equal(index.size, 0);
    assert.equal(index.dimensions, null);
    index.addVector('ANCHOR-3D', [1, 2, 3]);
    assert.equal(index.dimensions, 3);
  });

  it('parses formatted vector input strings and validates preset VR embeddings', () => {
    assert.deepEqual(parseVectorInput('[0.5, -1.25, 3]'), [0.5, -1.25, 3]);
    assert.deepEqual(parseVectorInput('0.1 0.2 0.3'), [0.1, 0.2, 0.3]);
    assert.throws(() => parseVectorInput('   '), /Enter comma-separated/);
    assert.throws(() => parseVectorInput('0.5, xyz, 1'), /Invalid numeric/);

    const index = new VrMetaverseHubVectorIndex({ dimensions: VR_DIMENSION_LABELS.length });
    for (const item of DEFAULT_VR_EMBEDDINGS) {
      index.addVector(item.id, item.vector, item.metadata);
    }
    assert.equal(index.size, DEFAULT_VR_EMBEDDINGS.length);
    assert.equal(index.dimensions, 8);

    const top = index.queryTopK(DEFAULT_VR_EMBEDDINGS[0].vector, 1);
    assert.equal(top[0].id, DEFAULT_VR_EMBEDDINGS[0].id);
    assert.ok(Math.abs(top[0].similarity - 1) < EPSILON);
  });
});

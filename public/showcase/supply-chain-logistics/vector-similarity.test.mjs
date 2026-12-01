import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  SupplyChainLogisticsVectorIndex,
  parseVectorInput
} from './vector-similarity.js';

const EPSILON = 1e-12;

describe('SupplyChainLogisticsVectorIndex', () => {
  it('computes exact cosine angles for parallel, orthogonal, and inverse vectors', () => {
    const index = new SupplyChainLogisticsVectorIndex();

    // Parallel vectors -> cos(0°) = 1
    assert.ok(Math.abs(index.cosineSimilarity([3, 4, 0], [6, 8, 0]) - 1) < EPSILON);

    // Orthogonal vectors -> cos(90°) = 0
    assert.ok(Math.abs(index.cosineSimilarity([1, 0, 0], [0, 1, 0])) < EPSILON);
    assert.ok(Math.abs(index.cosineSimilarity([2, -2], [2, 2])) < EPSILON);

    // Inverse (anti-parallel) vectors -> cos(180°) = -1
    assert.ok(Math.abs(index.cosineSimilarity([1, -2, 3], [-2, 4, -6]) + 1) < EPSILON);

    // Zero vector returns 0 rather than NaN
    assert.equal(index.cosineSimilarity([0, 0, 0], [1, 2, 3]), 0);
  });

  it('normalizes vectors to unit L2 magnitude and preserves zero vectors safely', () => {
    const index = new SupplyChainLogisticsVectorIndex();
    const normalized = index.normalizeVector([3, 4, 0]);

    assert.ok(Math.abs(normalized[0] - 0.6) < EPSILON);
    assert.ok(Math.abs(normalized[1] - 0.8) < EPSILON);
    assert.ok(Math.abs(normalized[2] - 0.0) < EPSILON);
    assert.ok(Math.abs(index.magnitude(normalized) - 1) < EPSILON);

    assert.deepEqual(index.normalizeVector([0, 0, 0]), [0, 0, 0]);
  });

  it('stores document embeddings and enforces dimensional consistency', () => {
    const index = new SupplyChainLogisticsVectorIndex();
    const record = index.addVector('DOC-1', [3, 4], { category: 'Air' });

    assert.equal(index.size, 1);
    assert.equal(index.dimensions, 2);
    assert.equal(record.id, 'DOC-1');
    assert.deepEqual(record.vector, [3, 4]);
    assert.ok(Math.abs(record.magnitude - 5) < EPSILON);
    assert.deepEqual(record.metadata, { category: 'Air' });

    assert.throws(() => index.addVector('DOC-BAD', [1, 2, 3]), /Dimension mismatch/);
  });

  it('executes Top-K nearest neighbor ranking in strict descending cosine order', () => {
    const index = new SupplyChainLogisticsVectorIndex();
    index.addVector('INV', [-1, 0, 0], { label: 'inverse' });
    index.addVector('ORTH', [0, 1, 0], { label: 'orthogonal' });
    index.addVector('NEAR', [0.8, 0.6, 0], { label: 'near' });
    index.addVector('EXACT', [2, 0, 0], { label: 'parallel' });

    const top3 = index.queryTopK([1, 0, 0], 3);
    assert.equal(top3.length, 3);
    assert.deepEqual(
      top3.map((r) => r.id),
      ['EXACT', 'NEAR', 'ORTH']
    );
    assert.deepEqual(
      top3.map((r) => r.rank),
      [1, 2, 3]
    );
    assert.ok(Math.abs(top3[0].similarity - 1) < EPSILON);
    assert.ok(Math.abs(top3[1].similarity - 0.8) < EPSILON);
    assert.ok(Math.abs(top3[2].similarity - 0) < EPSILON);
  });

  it('supports Euclidean distance ranking and threshold filtering', () => {
    const index = new SupplyChainLogisticsVectorIndex();
    index.addVector('FAR', [10, 10]);
    index.addVector('CLOSE', [1, 1]);
    index.addVector('MID', [3, 4]);

    const ranked = index.queryTopK([0, 0], 5, { metric: 'euclidean' });
    assert.deepEqual(
      ranked.map((r) => r.id),
      ['CLOSE', 'MID', 'FAR']
    );
    assert.ok(Math.abs(ranked[1].distance - 5) < EPSILON);

    const filteredCosine = index.queryTopK([1, 1], 5, { metric: 'cosine', threshold: 0.99 });
    assert.deepEqual(
      filteredCosine.map((r) => r.id),
      ['CLOSE', 'FAR']
    );

    const filteredDist = index.queryTopK([0, 0], 5, { metric: 'euclidean', threshold: 5.5 });
    assert.deepEqual(
      filteredDist.map((r) => r.id),
      ['CLOSE', 'MID']
    );
  });

  it('handles empty index bounds, out-of-range k, and dimension mismatches cleanly', () => {
    const index = new SupplyChainLogisticsVectorIndex();

    assert.deepEqual(index.queryTopK([1, 0, 0], 5), []);

    index.addVector('A', [1, 0]);
    assert.deepEqual(index.queryTopK([1, 0], 0), []);
    assert.deepEqual(index.queryTopK([1, 0], -3), []);
    assert.equal(index.queryTopK([1, 0], 99).length, 1);

    assert.throws(() => index.queryTopK([1, 0, 0], 2), /Dimension mismatch/);
    assert.throws(() => index.queryTopK([], 2), /non-empty/);
  });

  it('parses vector input strings and rejects malformed components', () => {
    assert.deepEqual(parseVectorInput('0.5, -1.25, 3'), [0.5, -1.25, 3]);
    assert.throws(() => parseVectorInput('   '), /Enter comma-separated/);
    assert.throws(() => parseVectorInput('0.5, abc, 1'), /Invalid numeric/);
  });
});

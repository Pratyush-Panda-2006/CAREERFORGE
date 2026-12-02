import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  CybersecuritySentinelVectorIndex,
  SAMPLE_THREAT_VECTORS,
  parseVectorInput
} from './vector-similarity.js';

const EPSILON = 1e-12;

describe('CybersecuritySentinelVectorIndex', () => {
  it('computes exact cosine angles for orthogonal, parallel, and inverse vectors', () => {
    const index = new CybersecuritySentinelVectorIndex();

    // Parallel vectors -> cos(0 deg) = 1
    assert.ok(Math.abs(index.cosineSimilarity([3, 4, 0], [6, 8, 0]) - 1) < EPSILON);

    // Orthogonal vectors -> cos(90 deg) = 0
    assert.ok(Math.abs(index.cosineSimilarity([1, 0, 0], [0, 1, 0])) < EPSILON);
    assert.ok(Math.abs(index.cosineSimilarity([2, -2], [2, 2])) < EPSILON);

    // Inverse (anti-parallel) vectors -> cos(180 deg) = -1
    assert.ok(Math.abs(index.cosineSimilarity([1, -2, 3], [-2, 4, -6]) + 1) < EPSILON);

    // Zero vectors safely evaluate to 0 rather than NaN
    assert.equal(index.cosineSimilarity([0, 0, 0], [1, 2, 3]), 0);
    assert.equal(index.cosineSimilarity([1, 2, 3], [0, 0, 0]), 0);

    // Mismatched dimensions throw
    assert.throws(() => index.cosineSimilarity([1, 2], [1, 2, 3]), /Dimension mismatch/);
  });

  it('normalizes vectors to unit L2 magnitude and handles zero vectors safely', () => {
    const index = new CybersecuritySentinelVectorIndex();
    const normalized = index.normalizeVector([3, 4, 0]);

    assert.ok(Math.abs(normalized[0] - 0.6) < EPSILON);
    assert.ok(Math.abs(normalized[1] - 0.8) < EPSILON);
    assert.ok(Math.abs(normalized[2] - 0.0) < EPSILON);
    assert.ok(Math.abs(index.magnitude(normalized) - 1) < EPSILON);

    assert.deepEqual(index.normalizeVector([0, 0, 0]), [0, 0, 0]);
  });

  it('stores embeddings with metadata, clones inputs defensively, and enforces dimension checks', () => {
    const index = new CybersecuritySentinelVectorIndex();
    const rawVec = [3, 4];
    const meta = { title: 'C2 Beacon', category: 'Network', severity: 'CRITICAL' };
    const stored = index.addVector('SIG-1', rawVec, meta);

    // Mutate caller references to verify defensive copy
    rawVec[0] = 999;
    meta.title = 'Tampered';

    assert.equal(index.size, 1);
    assert.equal(index.dimensions, 2);
    assert.equal(stored.id, 'SIG-1');
    assert.deepEqual(stored.vector, [3, 4]);
    assert.ok(Math.abs(stored.magnitude - 5) < EPSILON);
    assert.deepEqual(stored.metadata, {
      title: 'C2 Beacon',
      category: 'Network',
      severity: 'CRITICAL'
    });

    assert.throws(() => index.addVector('SIG-BAD', [1, 2, 3]), /Dimension mismatch/);
    assert.throws(() => index.addVector('   ', [1, 2]), /non-empty/);
    assert.throws(() => index.addVector('SIG-INF', [1, Number.POSITIVE_INFINITY]), /finite number/);
  });

  it('ranks Top-K nearest neighbors in strict descending cosine similarity order', () => {
    const index = new CybersecuritySentinelVectorIndex();
    index.addVector('SIG-INV', [-1, 0, 0], { label: 'inverse' });
    index.addVector('SIG-ORTH', [0, 1, 0], { label: 'orthogonal' });
    index.addVector('SIG-NEAR', [0.8, 0.6, 0], { label: 'near' });
    index.addVector('SIG-EXACT', [2, 0, 0], { label: 'parallel' });

    const top3 = index.queryTopK([1, 0, 0], 3);
    assert.equal(top3.length, 3);
    assert.deepEqual(
      top3.map((r) => r.id),
      ['SIG-EXACT', 'SIG-NEAR', 'SIG-ORTH']
    );
    assert.deepEqual(
      top3.map((r) => r.rank),
      [1, 2, 3]
    );
    assert.ok(Math.abs(top3[0].similarity - 1) < EPSILON);
    assert.ok(Math.abs(top3[1].similarity - 0.8) < EPSILON);
    assert.ok(Math.abs(top3[2].similarity - 0) < EPSILON);
  });

  it('supports Euclidean distance ordering and metric-specific threshold filtering', () => {
    const index = new CybersecuritySentinelVectorIndex();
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

  it('handles empty index bounds, invalid or oversized k, removal, and dimension mismatches', () => {
    const index = new CybersecuritySentinelVectorIndex();

    // Empty index always returns empty array
    assert.deepEqual(index.queryTopK([1, 0, 0], 5), []);

    index.addVector('A', [1, 0]);
    assert.deepEqual(index.queryTopK([1, 0], 0), []);
    assert.deepEqual(index.queryTopK([1, 0], -2), []);
    assert.deepEqual(index.queryTopK([1, 0], Number.NaN), []);
    assert.equal(index.queryTopK([1, 0], 100).length, 1);

    assert.throws(() => index.queryTopK([1, 0, 0], 2), /Dimension mismatch/);
    assert.throws(() => index.queryTopK([], 2), /non-empty/);

    assert.equal(index.removeVector('A'), true);
    assert.equal(index.removeVector('MISSING'), false);
    assert.equal(index.size, 0);
    assert.equal(index.dimensions, null);
    assert.deepEqual(index.queryTopK([1, 0, 0], 3), []);
  });

  it('indexes cybersecurity threat vectors and parses query vector inputs accurately', () => {
    const index = new CybersecuritySentinelVectorIndex();
    for (const doc of SAMPLE_THREAT_VECTORS) {
      index.addVector(doc.id, doc.vector, doc.metadata);
    }

    assert.equal(index.size, 10);
    assert.equal(index.dimensions, 8);

    const results = index.queryTopK([0.91, 0.87, 0.84, 0.96, 0.89, 0.72, 0.94, 0.88], 3);
    assert.equal(results.length, 3);
    assert.equal(results[0].id, 'SIG-APT-01');
    assert.ok(Math.abs(results[0].similarity - 1) < EPSILON);
    assert.ok(index.lastQueryDurationMs >= 0);

    assert.deepEqual(parseVectorInput('0.5, -1.25, 3'), [0.5, -1.25, 3]);
    assert.throws(() => parseVectorInput('   '), /Enter comma-separated/);
    assert.throws(() => parseVectorInput('0.5, bad, 1'), /Invalid numeric/);
  });
});

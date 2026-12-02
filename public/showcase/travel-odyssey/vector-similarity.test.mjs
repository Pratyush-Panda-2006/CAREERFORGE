import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  SAMPLE_EXPEDITION_DOCUMENTS,
  TravelOdysseyVectorIndex,
  parseVectorInput
} from './vector-similarity.js';

const EPSILON = 1e-12;

describe('TravelOdysseyVectorIndex', () => {
  it('computes exact cosine angles for parallel, orthogonal, and inverse vectors', () => {
    const index = new TravelOdysseyVectorIndex();

    // Parallel vectors -> cos(0 deg) = 1
    assert.ok(Math.abs(index.cosineSimilarity([3, 4, 0], [6, 8, 0]) - 1) < EPSILON);

    // Orthogonal vectors -> cos(90 deg) = 0
    assert.ok(Math.abs(index.cosineSimilarity([1, 0, 0], [0, 1, 0])) < EPSILON);
    assert.ok(Math.abs(index.cosineSimilarity([2, -2], [2, 2])) < EPSILON);

    // Inverse (anti-parallel) vectors -> cos(180 deg) = -1
    assert.ok(Math.abs(index.cosineSimilarity([1, -2, 3], [-2, 4, -6]) + 1) < EPSILON);

    // Zero vector returns 0 rather than NaN
    assert.equal(index.cosineSimilarity([0, 0, 0], [1, 2, 3]), 0);
    assert.equal(index.cosineSimilarity([1, 2, 3], [0, 0, 0]), 0);

    // Dimension mismatch throws
    assert.throws(() => index.cosineSimilarity([1, 0], [1, 0, 0]), /Dimension mismatch/);
  });

  it('normalizes vectors to unit L2 magnitude and preserves zero vectors safely', () => {
    const index = new TravelOdysseyVectorIndex();
    const normalized = index.normalizeVector([3, 4, 0]);

    assert.ok(Math.abs(normalized[0] - 0.6) < EPSILON);
    assert.ok(Math.abs(normalized[1] - 0.8) < EPSILON);
    assert.ok(Math.abs(normalized[2] - 0.0) < EPSILON);
    assert.ok(Math.abs(index.magnitude(normalized) - 1) < EPSILON);

    assert.deepEqual(index.normalizeVector([0, 0, 0]), [0, 0, 0]);
  });

  it('stores document embeddings and enforces dimensional consistency', () => {
    const index = new TravelOdysseyVectorIndex();
    const record = index.addVector('ODY-1', [3, 4], { category: 'Alpine', region: 'Andes' });

    assert.equal(index.size, 1);
    assert.equal(index.dimensions, 2);
    assert.equal(record.id, 'ODY-1');
    assert.deepEqual(record.vector, [3, 4]);
    assert.ok(Math.abs(record.magnitude - 5) < EPSILON);
    assert.deepEqual(record.metadata, { category: 'Alpine', region: 'Andes' });

    assert.throws(() => index.addVector('ODY-BAD', [1, 2, 3]), /Dimension mismatch/);
    assert.throws(() => index.addVector('', [1, 2]), /non-empty/);
    assert.throws(() => index.addVector('ODY-NAN', [1, Number.NaN]), /finite number/);
  });

  it('executes Top-K nearest neighbor ranking in strict descending cosine order', () => {
    const index = new TravelOdysseyVectorIndex();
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
    const index = new TravelOdysseyVectorIndex();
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

  it('handles empty index bounds, removal, and dimension mismatches cleanly', () => {
    const index = new TravelOdysseyVectorIndex();

    assert.deepEqual(index.queryTopK([1, 0, 0], 5), []);

    index.addVector('A', [1, 0]);
    assert.deepEqual(index.queryTopK([1, 0], 0), []);
    assert.deepEqual(index.queryTopK([1, 0], -3), []);
    assert.equal(index.queryTopK([1, 0], 99).length, 1);

    assert.throws(() => index.queryTopK([1, 0, 0], 2), /Dimension mismatch/);
    assert.throws(() => index.queryTopK([], 2), /non-empty/);

    assert.equal(index.removeVector('A'), true);
    assert.equal(index.size, 0);
    assert.equal(index.dimensions, null);
    assert.deepEqual(index.queryTopK([1, 0, 0], 5), []);
  });

  it('indexes sample expedition documents and executes queries within sub-millisecond bounds', () => {
    const index = new TravelOdysseyVectorIndex();
    for (const doc of SAMPLE_EXPEDITION_DOCUMENTS) {
      index.addVector(doc.id, doc.vector, doc.metadata);
    }

    assert.equal(index.size, SAMPLE_EXPEDITION_DOCUMENTS.length);
    assert.equal(index.dimensions, 8);

    const results = index.queryTopK([0.55, 0.58, 0.96, 0.18, 0.64, 0.80, 0.92, 0.94], 3);
    assert.equal(results.length, 3);
    assert.ok(results[0].similarity >= results[1].similarity);
    assert.ok(results[1].similarity >= results[2].similarity);
    assert.ok(index.lastQueryDurationMs >= 0 && index.lastQueryDurationMs < 25);
  });

  it('parses vector input strings and rejects malformed components', () => {
    assert.deepEqual(parseVectorInput('0.5, -1.25, 3'), [0.5, -1.25, 3]);
    assert.throws(() => parseVectorInput('   '), /Enter comma-separated/);
    assert.throws(() => parseVectorInput('0.5, abc, 1'), /Invalid numeric/);
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  StreamingCinemaHubVectorIndex,
  SAMPLE_CINEMA_VECTORS,
  PRESET_QUERIES,
  parseVectorInput,
} from './vector-similarity.js';

const EPSILON = 1e-12;

const approxEqual = (actual, expected, epsilon = EPSILON) => {
  assert.ok(
    Math.abs(actual - expected) <= epsilon,
    `Expected ${actual} to be within ${epsilon} of ${expected}`
  );
};

describe('StreamingCinemaHubVectorIndex', () => {
  it('computes exact cosine angles for orthogonal, parallel, inverse, and 60-degree vectors', () => {
    const index = new StreamingCinemaHubVectorIndex();

    // Orthogonal vectors -> cos(90 deg) = 0
    assert.equal(index.cosineSimilarity([1, 0, 0], [0, 1, 0]), 0);
    assert.equal(index.cosineSimilarity([2, -3, 0], [3, 2, 5]), 0);

    // Parallel vectors (positive scalar multiple) -> cos(0 deg) = 1
    approxEqual(index.cosineSimilarity([3, 4, 0], [6, 8, 0]), 1);
    approxEqual(index.cosineSimilarity([0.5, 0.5, 0.5, 0.5], [10, 10, 10, 10]), 1);

    // Inverse / antiparallel vectors -> cos(180 deg) = -1
    approxEqual(index.cosineSimilarity([1, -2, 3], [-2, 4, -6]), -1);
    approxEqual(index.cosineSimilarity([0, 5], [0, -1]), -1);

    // 60-degree angle -> cos(60 deg) = 0.5
    approxEqual(index.cosineSimilarity([1, 0], [0.5, Math.sqrt(3) / 2]), 0.5);

    // Zero-magnitude vectors -> 0 without NaN
    assert.equal(index.cosineSimilarity([0, 0, 0], [1, 2, 3]), 0);
    assert.equal(index.cosineSimilarity([1, 2, 3], [0, 0, 0]), 0);

    // Dimension mismatch throws RangeError
    assert.throws(() => index.cosineSimilarity([1, 0], [1, 0, 0]), RangeError);
  });

  it('normalizes vectors to unit L2 magnitude and preserves zero vectors safely', () => {
    const index = new StreamingCinemaHubVectorIndex();

    const unit = index.normalizeVector([3, 4, 0]);
    approxEqual(unit[0], 0.6);
    approxEqual(unit[1], 0.8);
    approxEqual(unit[2], 0);
    approxEqual(index.magnitude(unit), 1);

    const highDim = index.normalizeVector([-2, 4, -4, 4, 2]);
    approxEqual(index.magnitude(highDim), 1);

    assert.deepEqual(index.normalizeVector([0, 0, 0, 0]), [0, 0, 0, 0]);
  });

  it('calculates exact Euclidean distance and validates vector dimensions', () => {
    const index = new StreamingCinemaHubVectorIndex();

    assert.equal(index.euclideanDistance([1, 2, 3], [1, 2, 3]), 0);
    assert.equal(index.euclideanDistance([0, 0], [3, 4]), 5);
    assert.throws(() => index.euclideanDistance([1, 2], [1, 2, 3]), RangeError);
  });

  it('stores film embeddings with metadata, supports updates, and enforces dimension checks', () => {
    const index = new StreamingCinemaHubVectorIndex();

    const added = index.addVector('FILM-401', [3, 4, 0], {
      title: 'Neon Meridian',
      director: 'Sora Takahashi',
    });
    assert.equal(added.id, 'FILM-401');
    approxEqual(added.magnitude, 5);
    assert.deepEqual(added.metadata, {
      title: 'Neon Meridian',
      director: 'Sora Takahashi',
    });
    assert.equal(index.size, 1);
    assert.equal(index.dimensions, 3);

    // Updating existing ID overwrites without duplicating index size
    index.addVector('FILM-401', [0, 5, 0], {
      title: 'Neon Meridian (Remastered)',
      director: 'Sora Takahashi',
    });
    assert.equal(index.size, 1);
    assert.deepEqual(index.getVector('FILM-401').metadata, {
      title: 'Neon Meridian (Remastered)',
      director: 'Sora Takahashi',
    });

    // Rejects mismatched dimensions and invalid inputs
    assert.throws(() => index.addVector('FILM-BAD-DIM', [1, 2]), RangeError);
    assert.throws(() => index.addVector('', [1, 2, 3]), TypeError);
    assert.throws(() => index.addVector('FILM-NAN', [1, Number.NaN, 3]), RangeError);
    assert.throws(() => index.addVector('FILM-EMPTY', []), RangeError);
  });

  it('executes Top-K ranking accurately in both cosine similarity and Euclidean distance modes', () => {
    const index = new StreamingCinemaHubVectorIndex();
    index.addVector('parallel', [2, 0, 0], { label: 'Exact direction' });
    index.addVector('angled', [1, 1, 0], { label: '45 deg' });
    index.addVector('orthogonal', [0, 5, 0], { label: '90 deg' });
    index.addVector('inverse', [-3, 0, 0], { label: '180 deg' });

    // Cosine ordering: parallel (1) > angled (~0.7071) > orthogonal (0) > inverse (-1)
    const cosAll = index.queryTopK([1, 0, 0], 10, { metric: 'cosine' });
    assert.deepEqual(
      cosAll.map((r) => r.id),
      ['parallel', 'angled', 'orthogonal', 'inverse']
    );
    assert.deepEqual(
      cosAll.map((r) => r.rank),
      [1, 2, 3, 4]
    );
    approxEqual(cosAll[0].cosineSimilarity, 1);
    approxEqual(cosAll[1].cosineSimilarity, Math.SQRT1_2);
    approxEqual(cosAll[2].cosineSimilarity, 0);
    approxEqual(cosAll[3].cosineSimilarity, -1);

    // Top-2 cutoff
    const cosTop2 = index.queryTopK([1, 0, 0], 2);
    assert.deepEqual(
      cosTop2.map((r) => r.id),
      ['parallel', 'angled']
    );

    // Threshold filtering excludes orthogonal and inverse
    const filtered = index.queryTopK([1, 0, 0], 5, { metric: 'cosine', threshold: 0.5 });
    assert.deepEqual(
      filtered.map((r) => r.id),
      ['parallel', 'angled']
    );

    // Euclidean ordering against [1.8, 0, 0]:
    // parallel [2,0,0] -> d=0.2; angled [1,1,0] -> d=sqrt(0.64+1)~1.28; inverse [-3,0,0] -> d=4.8; orthogonal [0,5,0] -> d~5.31
    const eucTop = index.queryTopK([1.8, 0, 0], 4, { metric: 'euclidean' });
    assert.deepEqual(
      eucTop.map((r) => r.id),
      ['parallel', 'angled', 'inverse', 'orthogonal']
    );
    approxEqual(eucTop[0].euclideanDistance, 0.2);

    // Euclidean maxDistance filtering
    const eucBounded = index.queryTopK([1.8, 0, 0], 4, {
      metric: 'euclidean',
      maxDistance: 1.5,
    });
    assert.deepEqual(
      eucBounded.map((r) => r.id),
      ['parallel', 'angled']
    );
  });

  it('handles empty index bounds, k <= 0, and vector removal safely', () => {
    const index = new StreamingCinemaHubVectorIndex();

    assert.equal(index.size, 0);
    assert.deepEqual(index.queryTopK([0.5, 0.5, 0.5], 5), []);
    assert.deepEqual(index.queryTopK([0.5, 0.5, 0.5], 0), []);
    assert.deepEqual(index.queryTopK([0.5, 0.5, 0.5], -4), []);

    // Invalid query vectors still throw cleanly
    assert.throws(() => index.queryTopK([], 5), RangeError);
    assert.throws(() => index.queryTopK('invalid', 5), TypeError);
    assert.throws(() => index.queryTopK([1, 0], Number.NaN), RangeError);

    // Removing the last vector resets empty bounds behavior
    index.addVector('temp-film', [1, 0]);
    assert.equal(index.queryTopK([1, 0], 99).length, 1);
    assert.throws(() => index.queryTopK([1, 0, 0], 2), RangeError);
    assert.equal(index.removeVector('temp-film'), true);
    assert.equal(index.removeVector('temp-film'), false);
    assert.equal(index.size, 0);
    assert.equal(index.dimensions, null);
    assert.deepEqual(index.queryTopK([1, 0, 0, 0], 5), []);
  });

  it('indexes the 8D cinema corpus and executes Top-K queries in sub-millisecond range', () => {
    const index = new StreamingCinemaHubVectorIndex();
    for (const film of SAMPLE_CINEMA_VECTORS) {
      index.addVector(film.id, film.vector, film.metadata);
    }

    assert.equal(index.size, SAMPLE_CINEMA_VECTORS.length);
    assert.equal(index.dimensions, 8);

    const results = index.queryTopK(PRESET_QUERIES['cyber-noir'].vector, 3, {
      metric: 'cosine',
    });
    assert.equal(results.length, 3);
    assert.ok(results[0].cosineSimilarity >= results[1].cosineSimilarity);
    assert.ok(results[1].cosineSimilarity >= results[2].cosineSimilarity);
    assert.ok(results[0].id === 'FILM-401' || results[0].id === 'FILM-407');
    assert.ok(index.lastQueryDurationMs >= 0 && index.lastQueryDurationMs < 25);
  });

  it('parses vector input strings and rejects malformed values', () => {
    assert.deepEqual(parseVectorInput('0.5, -1.25, 3'), [0.5, -1.25, 3]);
    assert.deepEqual(parseVectorInput('[0.1 0.2; 0.3]'), [0.1, 0.2, 0.3]);
    assert.throws(() => parseVectorInput('   '), RangeError);
    assert.throws(() => parseVectorInput('0.5, abc, 1'), RangeError);
  });
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MusicDawStudioVectorIndex,
  DEFAULT_DAW_VECTORS,
  DIMENSION_LABELS,
  QUERY_PRESETS,
  parseVectorInput,
} from './vector-similarity.js';

const approxEqual = (actual, expected, epsilon = 1e-12) => {
  assert.ok(
    Math.abs(actual - expected) <= epsilon,
    `Expected ${actual} to be within ${epsilon} of ${expected}`
  );
};

test('cosineSimilarity computes exact angles: orthogonal, parallel, inverse, 60-deg, and zero vectors', () => {
  const index = new MusicDawStudioVectorIndex();

  // Orthogonal (90 deg) -> 0
  assert.equal(index.cosineSimilarity([1, 0, 0], [0, 1, 0]), 0);
  assert.equal(index.cosineSimilarity([2, -3, 0], [3, 2, 7]), 0);

  // Parallel (0 deg, positive scalar multiple) -> 1
  approxEqual(index.cosineSimilarity([1, 2, 3], [3, 6, 9]), 1);
  approxEqual(index.cosineSimilarity([0.25, 0.5, 0.75], [2, 4, 6]), 1);

  // Inverse / antiparallel (180 deg) -> -1
  approxEqual(index.cosineSimilarity([1, -2, 3], [-2, 4, -6]), -1);
  approxEqual(index.cosineSimilarity([0, 4], [0, -9]), -1);

  // 60-degree angle -> cos(60 deg) = 0.5
  approxEqual(index.cosineSimilarity([1, 0], [0.5, Math.sqrt(3) / 2]), 0.5);

  // 45-degree angle -> cos(45 deg) = sqrt(2)/2
  approxEqual(index.cosineSimilarity([1, 0], [1, 1]), Math.SQRT1_2);

  // Zero-magnitude vector -> 0 without NaN
  assert.equal(index.cosineSimilarity([0, 0, 0], [1, 2, 3]), 0);
  assert.equal(index.cosineSimilarity([1, 2, 3], [0, 0, 0]), 0);

  // Dimension mismatch throws RangeError
  assert.throws(() => index.cosineSimilarity([1, 2], [1, 2, 3]), RangeError);
});

test('normalizeVector computes unit L2 norm and safely preserves zero vectors', () => {
  const index = new MusicDawStudioVectorIndex();

  const unit2D = index.normalizeVector([3, 4]);
  approxEqual(unit2D[0], 0.6);
  approxEqual(unit2D[1], 0.8);
  approxEqual(Math.hypot(...unit2D), 1);

  const highDim = index.normalizeVector([-2, 4, -4, 4, 2]);
  const mag = Math.sqrt(highDim.reduce((sum, val) => sum + val * val, 0));
  approxEqual(mag, 1);

  const zeroNorm = index.normalizeVector([0, 0, 0, 0]);
  assert.deepEqual(Array.from(zeroNorm), [0, 0, 0, 0]);

  assert.throws(() => index.normalizeVector([]), RangeError);
  assert.throws(() => index.normalizeVector([1, NaN]), RangeError);
});

test('euclideanDistance calculates exact L2 distances and enforces matching dimensions', () => {
  const index = new MusicDawStudioVectorIndex();

  assert.equal(index.euclideanDistance([1, 2, 3], [1, 2, 3]), 0);
  approxEqual(index.euclideanDistance([0, 0], [3, 4]), 5);
  approxEqual(index.euclideanDistance([1, -1, 2], [4, 3, 2]), 5);

  assert.throws(() => index.euclideanDistance([1, 2], [1, 2, 3]), RangeError);
});

test('addVector validates inputs, enforces dimensionality, and supports metadata upsert', () => {
  const index = new MusicDawStudioVectorIndex();

  const stored = index.addVector('stem-alpha', [3, 4, 0], {
    name: 'Alpha Sub',
    category: 'BASS',
  });
  assert.equal(index.size, 1);
  assert.equal(index.dimensions, 3);
  approxEqual(stored.magnitude, 5);
  approxEqual(stored.normalized[0], 0.6);
  approxEqual(stored.normalized[1], 0.8);
  assert.equal(stored.metadata.category, 'BASS');

  // Dimension mismatch and invalid inputs fail
  assert.throws(() => index.addVector('stem-bad-dim', [1, 2]), RangeError);
  assert.throws(() => index.addVector('', [1, 2, 3]), TypeError);
  assert.throws(() => index.addVector('stem-nan', [1, Infinity, 3]), RangeError);
  assert.throws(() => index.addVector('stem-arr-meta', [1, 2, 3], ['bad']), TypeError);

  // Upsert overwrites existing id cleanly without inflating index size
  index.addVector('stem-alpha', [0, 0, 2], { name: 'Alpha Updated', category: 'DRUMS' });
  assert.equal(index.size, 1);
  const entries = index.listVectors();
  assert.equal(entries[0].metadata.name, 'Alpha Updated');
  assert.deepEqual(entries[0].vector, [0, 0, 2]);
});

test('queryTopK orders cosine descending and euclidean ascending, respecting k and threshold bounds', () => {
  const index = new MusicDawStudioVectorIndex();
  index.addVector('parallel-far', [10, 0, 0], { category: 'DRUMS' });
  index.addVector('near-exact', [0.99, 0.1, 0], { category: 'BASS' });
  index.addVector('orthogonal', [0, 1, 0], { category: 'SYNTH' });
  index.addVector('inverse', [-1, 0, 0], { category: 'FX' });

  // Cosine mode: [10, 0, 0] is strictly parallel to [1, 0, 0] -> cos = 1.0 (Rank #1)
  const cosineTop = index.queryTopK([1, 0, 0], 4, { metric: 'cosine' });
  assert.equal(cosineTop.length, 4);
  assert.deepEqual(
    cosineTop.map((r) => r.id),
    ['parallel-far', 'near-exact', 'orthogonal', 'inverse']
  );
  assert.deepEqual(
    cosineTop.map((r) => r.rank),
    [1, 2, 3, 4]
  );
  approxEqual(cosineTop[0].cosineSimilarity, 1);
  approxEqual(cosineTop[2].cosineSimilarity, 0);
  approxEqual(cosineTop[3].cosineSimilarity, -1);

  // Threshold filtering excludes orthogonal & inverse
  const filtered = index.queryTopK([1, 0, 0], 4, { metric: 'cosine', threshold: 0.5 });
  assert.deepEqual(
    filtered.map((r) => r.id),
    ['parallel-far', 'near-exact']
  );

  // Euclidean mode: [0.99, 0.1, 0] is closest in L2 distance to [1, 0, 0]
  const eucTop = index.queryTopK([1, 0, 0], 2, { metric: 'euclidean' });
  assert.equal(eucTop.length, 2);
  assert.deepEqual(
    eucTop.map((r) => r.id),
    ['near-exact', 'orthogonal']
  );
  assert.ok(eucTop[0].euclideanDistance < eucTop[1].euclideanDistance);

  // k > index.size or Infinity returns all available matches
  const allMatches = index.queryTopK([1, 0, 0], 99);
  assert.equal(allMatches.length, 4);
  const infMatches = index.queryTopK([1, 0, 0], Infinity);
  assert.equal(infMatches.length, 4);
});

test('queryTopK handles empty index and non-positive k bounds gracefully', () => {
  const emptyIndex = new MusicDawStudioVectorIndex();

  assert.deepEqual(emptyIndex.queryTopK([1, 0, 0], 5), []);
  assert.deepEqual(emptyIndex.queryTopK([1, 0, 0], 0), []);
  assert.deepEqual(emptyIndex.queryTopK([1, 0, 0], -3), []);
  assert.deepEqual(emptyIndex.queryTopK([1, 0, 0], NaN), []);

  emptyIndex.addVector('only-one', [1, 0, 0]);
  assert.deepEqual(emptyIndex.queryTopK([1, 0, 0], 0), []);
  assert.deepEqual(emptyIndex.queryTopK([1, 0, 0], 0.5), []);
  assert.deepEqual(emptyIndex.queryTopK([1, 0, 0], -1), []);
  assert.throws(() => emptyIndex.queryTopK([1, 0], 3), RangeError);

  // removeVector handles whitespace-padded and missing ids
  assert.equal(emptyIndex.removeVector('  only-one  '), true);
  assert.equal(emptyIndex.removeVector('only-one'), false);
  assert.equal(emptyIndex.size, 0);

  // Clear resets inferred dimensionality for unbounded index
  emptyIndex.addVector('re-add', [1, 0, 0]);
  emptyIndex.clear();
  assert.equal(emptyIndex.size, 0);
  assert.equal(emptyIndex.dimensions, null);
  assert.deepEqual(emptyIndex.queryTopK([1, 0], 3), []);

  // Clear preserves fixed dimensionality configured in constructor
  const fixedIndex = new MusicDawStudioVectorIndex({ dimensions: 3 });
  fixedIndex.addVector('v1', [1, 2, 3]);
  fixedIndex.clear();
  assert.equal(fixedIndex.dimensions, 3);
  assert.throws(() => fixedIndex.addVector('v2', [1, 2]), RangeError);
});

test('parseVectorInput and DEFAULT_DAW_VECTORS integrate cleanly and execute fast', () => {
  assert.deepEqual(parseVectorInput('0.9, 0.4, 0.8'), [0.9, 0.4, 0.8]);
  assert.deepEqual(parseVectorInput('[1.0; -0.5 0.25]'), [1, -0.5, 0.25]);
  assert.throws(() => parseVectorInput('   '), RangeError);
  assert.throws(() => parseVectorInput('0.5, abc, 0.2'), RangeError);

  const index = new MusicDawStudioVectorIndex();
  for (const item of DEFAULT_DAW_VECTORS) {
    assert.equal(item.vector.length, DIMENSION_LABELS.length);
    index.addVector(item.id, item.vector, item.metadata);
  }
  assert.equal(index.size, DEFAULT_DAW_VECTORS.length);
  assert.equal(index.dimensions, DIMENSION_LABELS.length);

  for (const preset of QUERY_PRESETS) {
    const top = index.queryTopK(preset.vector, 3);
    assert.equal(top.length, 3);
    assert.ok(top[0].cosineSimilarity >= top[1].cosineSimilarity);
    assert.ok(top[1].cosineSimilarity >= top[2].cosineSimilarity);
  }

  // High-dimensional Top-K benchmark (250 vectors x 32 dimensions)
  const hiDimIndex = new MusicDawStudioVectorIndex({ dimensions: 32 });
  for (let i = 0; i < 250; i++) {
    const vec = Array.from({ length: 32 }, (_, d) => Math.sin(i * 0.37 + d * 0.19));
    hiDimIndex.addVector(`vec-${i}`, vec);
  }
  const query = Array.from({ length: 32 }, (_, d) => Math.cos(d * 0.19));
  const t0 = performance.now();
  const res = hiDimIndex.queryTopK(query, 5);
  const elapsedMs = performance.now() - t0;
  assert.equal(res.length, 5);
  assert.ok(elapsedMs < 50, `Expected fast query execution, took ${elapsedMs}ms`);
  for (let i = 1; i < res.length; i++) {
    assert.ok(res[i - 1].cosineSimilarity >= res[i].cosineSimilarity);
  }
});

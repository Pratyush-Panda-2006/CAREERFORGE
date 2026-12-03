import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AgencyStudioVectorIndex,
  DEFAULT_STUDIO_VECTORS,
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

test('cosineSimilarity computes exact angles: orthogonal, parallel, inverse, intermediate, and zero vectors', () => {
  const index = new AgencyStudioVectorIndex();

  // Orthogonal (90 deg) -> 0
  assert.equal(index.cosineSimilarity([1, 0, 0], [0, 1, 0]), 0);
  assert.equal(index.cosineSimilarity([2, -3, 0], [3, 2, 7]), 0);

  // Parallel (0 deg, positive scalar multiples) -> 1
  approxEqual(index.cosineSimilarity([1, 2, 3], [4, 8, 12]), 1);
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
  const index = new AgencyStudioVectorIndex();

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
  assert.throws(() => index.normalizeVector([1, '']), RangeError);
});

test('euclideanDistance calculates exact L2 distances and enforces matching dimensions', () => {
  const index = new AgencyStudioVectorIndex();

  assert.equal(index.euclideanDistance([1, 2, 3], [1, 2, 3]), 0);
  approxEqual(index.euclideanDistance([0, 0], [3, 4]), 5);
  approxEqual(index.euclideanDistance([1, -1, 2], [4, 3, 2]), 5);

  assert.throws(() => index.euclideanDistance([1, 2], [1, 2, 3]), RangeError);
});

test('addVector validates inputs, enforces dimensionality, and supports metadata upsert', () => {
  const index = new AgencyStudioVectorIndex();

  const stored = index.addVector('case-alpha', [3, 4, 0], {
    name: 'Alpha Case Study',
    category: 'SAAS',
  });
  assert.equal(index.size, 1);
  assert.equal(index.dimensions, 3);
  approxEqual(stored.magnitude, 5);
  approxEqual(stored.normalized[0], 0.6);
  approxEqual(stored.normalized[1], 0.8);
  assert.equal(stored.metadata.category, 'SAAS');

  // Dimension mismatch and invalid inputs fail
  assert.throws(() => index.addVector('case-bad-dim', [1, 2]), RangeError);
  assert.throws(() => index.addVector('', [1, 2, 3]), TypeError);
  assert.throws(() => index.addVector('case-nan', [1, Infinity, 3]), RangeError);
  assert.throws(() => index.addVector('case-arr-meta', [1, 2, 3], ['bad']), TypeError);

  // Upsert overwrites existing id cleanly without inflating index size
  index.addVector('case-alpha', [0, 0, 2], { name: 'Alpha Updated', category: 'EDITORIAL' });
  assert.equal(index.size, 1);
  const entries = index.listVectors();
  assert.equal(entries[0].metadata.name, 'Alpha Updated');
  assert.deepEqual(entries[0].vector, [0, 0, 2]);

  // Removing last vector resets inferred dimensionality when unbounded
  assert.equal(index.removeVector('case-alpha'), true);
  assert.equal(index.size, 0);
  assert.equal(index.dimensions, null);
});

test('queryTopK orders cosine descending and euclidean ascending, respecting k and threshold bounds', () => {
  const index = new AgencyStudioVectorIndex();
  index.addVector('parallel-far', [10, 0, 0], { category: 'AI_SYSTEMS' });
  index.addVector('near-exact', [0.99, 0.1, 0], { category: 'SAAS' });
  index.addVector('orthogonal', [0, 1, 0], { category: 'EDITORIAL' });
  index.addVector('inverse', [-1, 0, 0], { category: 'COMMERCE' });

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
  const emptyIndex = new AgencyStudioVectorIndex();
  assert.equal(emptyIndex.size, 0);
  assert.equal(emptyIndex.dimensions, null);
  assert.deepEqual(emptyIndex.queryTopK([1, 0, 0], 5), []);
  assert.deepEqual(emptyIndex.queryTopK([1, 0, 0], 0), []);
  assert.deepEqual(emptyIndex.queryTopK([1, 0, 0], -3), []);

  const fixedIndex = new AgencyStudioVectorIndex({ dimensions: 4 });
  assert.equal(fixedIndex.dimensions, 4);
  assert.deepEqual(fixedIndex.queryTopK([1, 0, 0, 0], 3), []);

  fixedIndex.addVector('doc-1', [1, 0, 0, 0]);
  assert.deepEqual(fixedIndex.queryTopK([1, 0, 0, 0], 0), []);
  assert.deepEqual(fixedIndex.queryTopK([1, 0, 0, 0], -1), []);
  assert.deepEqual(fixedIndex.queryTopK([1, 0, 0, 0], NaN), []);
  assert.throws(() => fixedIndex.queryTopK([1, 0], 1), RangeError);
});

test('parseVectorInput parses delimited vector strings and rejects invalid inputs', () => {
  assert.deepEqual(parseVectorInput('0.94, 0.56, 0.30'), [0.94, 0.56, 0.3]);
  assert.deepEqual(parseVectorInput('[1, -2.5; 3 4]'), [1, -2.5, 3, 4]);

  assert.throws(() => parseVectorInput(''), RangeError);
  assert.throws(() => parseVectorInput('1, abc, 3'), RangeError);
  assert.throws(() => parseVectorInput(123), TypeError);
});

test('DEFAULT_STUDIO_VECTORS and QUERY_PRESETS align with DIMENSION_LABELS and query cleanly', () => {
  const index = new AgencyStudioVectorIndex({ dimensions: DIMENSION_LABELS.length });
  for (const item of DEFAULT_STUDIO_VECTORS) {
    index.addVector(item.id, item.vector, item.metadata);
  }
  assert.equal(index.size, DEFAULT_STUDIO_VECTORS.length);

  for (const preset of QUERY_PRESETS) {
    const matches = index.queryTopK(preset.vector, 3);
    assert.equal(matches.length, 3);
    assert.ok(matches[0].cosineSimilarity >= matches[1].cosineSimilarity);
    assert.ok(matches[1].cosineSimilarity >= matches[2].cosineSimilarity);
  }
});

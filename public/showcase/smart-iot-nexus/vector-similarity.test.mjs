import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SmartIotNexusVectorIndex,
  parseVectorInput,
  DEFAULT_IOT_VECTORS,
} from './vector-similarity.js';

const approxEqual = (actual, expected, epsilon = 1e-12) => {
  assert.ok(
    Math.abs(actual - expected) <= epsilon,
    `Expected ${actual} to be within ${epsilon} of ${expected}`
  );
};

test('cosineSimilarity verifies exact angles: orthogonal, parallel, inverse, 60-deg, and zero vectors', () => {
  const index = new SmartIotNexusVectorIndex();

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

  // Zero-magnitude vector -> 0 without NaN
  assert.equal(index.cosineSimilarity([0, 0, 0], [1, 2, 3]), 0);
  assert.equal(index.cosineSimilarity([1, 2, 3], [0, 0, 0]), 0);

  // Dimension mismatch throws RangeError
  assert.throws(() => index.cosineSimilarity([1, 2], [1, 2, 3]), RangeError);
});

test('normalizeVector computes unit L2 norm and safely preserves zero vectors', () => {
  const index = new SmartIotNexusVectorIndex();

  const unit2D = index.normalizeVector([3, 4]);
  approxEqual(unit2D[0], 0.6);
  approxEqual(unit2D[1], 0.8);
  approxEqual(Math.hypot(...unit2D), 1);

  const highDim = index.normalizeVector([-2, 4, -4, 4, 2]);
  const normMag = Math.sqrt(highDim.reduce((sum, v) => sum + v * v, 0));
  approxEqual(normMag, 1);

  const zeroNorm = index.normalizeVector([0, 0, 0, 0]);
  assert.deepEqual(Array.from(zeroNorm), [0, 0, 0, 0]);
});

test('euclideanDistance calculates exact L2 distance and validates matching dimensions', () => {
  const index = new SmartIotNexusVectorIndex();

  assert.equal(index.euclideanDistance([2, 5, 9], [2, 5, 9]), 0);
  assert.equal(index.euclideanDistance([0, 0], [3, 4]), 5);
  approxEqual(index.euclideanDistance([1, 2, 3], [4, 6, 3]), 5);
  assert.throws(() => index.euclideanDistance([1, 2], [1, 2, 3]), RangeError);
});

test('addVector stores embeddings with metadata, supports updates, and enforces dimensionality', () => {
  const index = new SmartIotNexusVectorIndex();

  const stored = index.addVector('sensor-a1', [3, 4, 0], {
    name: 'Turbine A1',
    status: 'NOMINAL',
  });
  assert.equal(stored.id, 'sensor-a1');
  assert.equal(stored.magnitude, 5);
  assert.deepEqual(stored.metadata, { name: 'Turbine A1', status: 'NOMINAL' });
  assert.equal(index.size, 1);
  assert.equal(index.dimensions, 3);

  // Upsert overwrites without duplicating count
  index.addVector('sensor-a1', [0, 6, 0], { name: 'Turbine A1 Rev2', status: 'ELEVATED' });
  assert.equal(index.size, 1);
  assert.deepEqual(index.getVector('sensor-a1').metadata, {
    name: 'Turbine A1 Rev2',
    status: 'ELEVATED',
  });

  // Invalid inputs & mismatched dimensions throw
  assert.throws(() => index.addVector('wrong-dim', [1, 2]), RangeError);
  assert.throws(() => index.addVector('', [1, 2, 3]), TypeError);
  assert.throws(() => index.addVector('nan-vec', [1, Number.NaN, 3]), RangeError);
  assert.throws(() => index.addVector('inf-vec', [1, Number.POSITIVE_INFINITY, 3]), RangeError);
  assert.throws(() => index.addVector('empty-vec', []), RangeError);
});

test('queryTopK returns accurately ordered nearest neighbors for cosine and euclidean metrics', () => {
  const index = new SmartIotNexusVectorIndex();
  index.addVector('parallel', [2, 0, 0], { name: 'Parallel Node' });
  index.addVector('angled-45', [1, 1, 0], { name: '45-Deg Node' });
  index.addVector('orthogonal', [0, 5, 0], { name: 'Orthogonal Node' });
  index.addVector('inverse', [-3, 0, 0], { name: 'Inverse Node' });

  // Cosine descending: parallel (1) > angled-45 (sqrt(1/2)) > orthogonal (0) > inverse (-1)
  const cosAll = index.queryTopK([1, 0, 0], 10, { metric: 'cosine' });
  assert.deepEqual(
    cosAll.map((r) => r.id),
    ['parallel', 'angled-45', 'orthogonal', 'inverse']
  );
  assert.deepEqual(
    cosAll.map((r) => r.rank),
    [1, 2, 3, 4]
  );
  approxEqual(cosAll[0].cosineSimilarity, 1);
  approxEqual(cosAll[1].cosineSimilarity, Math.SQRT1_2);
  approxEqual(cosAll[2].cosineSimilarity, 0);
  approxEqual(cosAll[3].cosineSimilarity, -1);

  // Top-2 truncation
  const cosTop2 = index.queryTopK([1, 0, 0], 2);
  assert.deepEqual(
    cosTop2.map((r) => r.id),
    ['parallel', 'angled-45']
  );

  // Threshold filtering excludes orthogonal and inverse
  const cosFiltered = index.queryTopK([1, 0, 0], 5, { metric: 'cosine', threshold: 0.5 });
  assert.deepEqual(
    cosFiltered.map((r) => r.id),
    ['parallel', 'angled-45']
  );

  // Euclidean ascending from [1.8, 0, 0]
  const eucTop = index.queryTopK([1.8, 0, 0], 4, { metric: 'euclidean' });
  assert.deepEqual(
    eucTop.map((r) => r.id),
    ['parallel', 'angled-45', 'inverse', 'orthogonal']
  );
  approxEqual(eucTop[0].euclideanDistance, 0.2);
});

test('empty index and k bounds handling return empty arrays without throwing', () => {
  const emptyIndex = new SmartIotNexusVectorIndex();

  assert.equal(emptyIndex.size, 0);
  assert.deepEqual(emptyIndex.queryTopK([0.5, 0.5, 0.5], 5), []);
  assert.deepEqual(emptyIndex.queryTopK([0.5, 0.5, 0.5], 0), []);
  assert.deepEqual(emptyIndex.queryTopK([0.5, 0.5, 0.5], -2), []);

  assert.throws(() => emptyIndex.queryTopK([], 5), RangeError);
  assert.throws(() => emptyIndex.queryTopK('invalid', 5), TypeError);
  assert.throws(() => emptyIndex.queryTopK([1, 2, 3], Number.NaN), RangeError);

  emptyIndex.addVector('temp-node', [1, 0]);
  assert.equal(emptyIndex.queryTopK([1, 0], 5).length, 1);
  assert.equal(emptyIndex.removeVector('temp-node'), true);
  assert.equal(emptyIndex.removeVector('temp-node'), false);
  assert.deepEqual(emptyIndex.queryTopK([1, 0, 0, 0], 5), []);
});

test('default IoT telemetry corpus, parseVectorInput, and 128D queries work accurately', () => {
  const index = new SmartIotNexusVectorIndex();
  for (const item of DEFAULT_IOT_VECTORS) {
    index.addVector(item.id, item.vector, item.metadata);
  }
  assert.equal(index.size, DEFAULT_IOT_VECTORS.length);

  const turbineQuery = parseVectorInput('0.35, 0.66, 0.80, 0.90, 0.78, 0.96');
  const topNodes = index.queryTopK(turbineQuery, 3);
  assert.equal(topNodes.length, 3);
  assert.equal(topNodes[0].id, 'node-turbine-a1');

  assert.throws(() => parseVectorInput(''), RangeError);
  assert.throws(() => parseVectorInput('0.1, bad, 0.3'), RangeError);

  // 128-dimensional high-dim vector index verification
  const hiDim = new SmartIotNexusVectorIndex({ dimensions: 128 });
  for (let i = 0; i < 128; i++) {
    const vec = new Float32Array(128);
    vec[i] = 1;
    vec[(i + 1) % 128] = 0.25;
    hiDim.addVector(`iot-hd-${i}`, vec, { channel: i });
  }

  const target = new Float32Array(128);
  target[19] = 1;
  target[20] = 0.25;
  const matches = hiDim.queryTopK(target, 3);
  assert.equal(matches.length, 3);
  assert.equal(matches[0].id, 'iot-hd-19');
  approxEqual(matches[0].cosineSimilarity, 1);
});

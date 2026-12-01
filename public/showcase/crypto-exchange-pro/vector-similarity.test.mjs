import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CryptoExchangeProVectorIndex,
  parseVectorInput,
  DEFAULT_MARKET_VECTORS,
} from './vector-similarity.js';

const approxEqual = (actual, expected, epsilon = 1e-12) => {
  assert.ok(
    Math.abs(actual - expected) <= epsilon,
    `Expected ${actual} to be within ${epsilon} of ${expected}`
  );
};

test('cosineSimilarity computes exact angles for orthogonal, parallel, inverse, and 60-degree vectors', () => {
  const index = new CryptoExchangeProVectorIndex();

  // Orthogonal vectors -> 0
  assert.equal(index.cosineSimilarity([1, 0, 0], [0, 1, 0]), 0);
  assert.equal(index.cosineSimilarity([2, -3, 0], [3, 2, 5]), 0);

  // Parallel vectors (positive scalar multiple) -> 1
  approxEqual(index.cosineSimilarity([1, 2, 3], [2, 4, 6]), 1);
  approxEqual(index.cosineSimilarity([0.5, 0.5, 0.5, 0.5], [10, 10, 10, 10]), 1);

  // Inverse / antiparallel vectors -> -1
  approxEqual(index.cosineSimilarity([1, -2, 3], [-2, 4, -6]), -1);
  approxEqual(index.cosineSimilarity([0, 5], [0, -1]), -1);

  // 60-degree angle -> cos(60 deg) = 0.5
  approxEqual(index.cosineSimilarity([1, 0], [0.5, Math.sqrt(3) / 2]), 0.5);

  // Zero-magnitude vector -> 0 without NaN
  assert.equal(index.cosineSimilarity([0, 0, 0], [1, 2, 3]), 0);
  assert.equal(index.cosineSimilarity([1, 2, 3], [0, 0, 0]), 0);
});

test('normalizeVector produces unit L2 norm and handles zero vectors safely', () => {
  const index = new CryptoExchangeProVectorIndex();

  const unit = index.normalizeVector([3, 4]);
  approxEqual(unit[0], 0.6);
  approxEqual(unit[1], 0.8);
  approxEqual(Math.hypot(...unit), 1);

  const highDim = index.normalizeVector([-2, 4, -4, 4, 2]);
  const highMag = Math.sqrt(highDim.reduce((acc, v) => acc + v * v, 0));
  approxEqual(highMag, 1);

  const zeroNorm = index.normalizeVector([0, 0, 0, 0]);
  assert.deepEqual(Array.from(zeroNorm), [0, 0, 0, 0]);
});

test('euclideanDistance calculates exact L2 distance and validates dimensions', () => {
  const index = new CryptoExchangeProVectorIndex();

  assert.equal(index.euclideanDistance([1, 2, 3], [1, 2, 3]), 0);
  assert.equal(index.euclideanDistance([0, 0], [3, 4]), 5);
  assert.throws(() => index.euclideanDistance([1, 2], [1, 2, 3]), RangeError);
  assert.throws(() => index.cosineSimilarity([1, 2], [1, 2, 3]), RangeError);
});

test('addVector stores embeddings with metadata, supports updates, and rejects invalid dimensions', () => {
  const index = new CryptoExchangeProVectorIndex();

  const added = index.addVector('pair-1', [3, 4, 0], { venue: 'VortexDEX', leverageMax: 100 });
  assert.equal(added.id, 'pair-1');
  assert.equal(added.magnitude, 5);
  assert.deepEqual(added.metadata, { venue: 'VortexDEX', leverageMax: 100 });
  assert.equal(index.size, 1);
  assert.equal(index.dimensions, 3);

  // Updating existing ID overwrites without duplicating size
  index.addVector('pair-1', [0, 5, 0], { venue: 'VortexDEX', leverageMax: 50 });
  assert.equal(index.size, 1);
  assert.deepEqual(index.getVector('pair-1').metadata, { venue: 'VortexDEX', leverageMax: 50 });

  // Dimension mismatch and invalid vector inputs throw
  assert.throws(() => index.addVector('bad-dim', [1, 2]), RangeError);
  assert.throws(() => index.addVector('', [1, 2, 3]), TypeError);
  assert.throws(() => index.addVector('nan-vec', [1, Number.NaN, 3]), RangeError);
  assert.throws(() => index.addVector('empty-vec', []), RangeError);
});

test('queryTopK orders results accurately for cosine similarity and euclidean distance', () => {
  const index = new CryptoExchangeProVectorIndex();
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

  // Euclidean ordering against [1.8, 0, 0]
  const eucTop = index.queryTopK([1.8, 0, 0], 4, { metric: 'euclidean' });
  assert.deepEqual(
    eucTop.map((r) => r.id),
    ['parallel', 'angled', 'inverse', 'orthogonal']
  );
  approxEqual(eucTop[0].euclideanDistance, 0.2);
});

test('empty index and k bounds handling return empty arrays safely without throwing', () => {
  const emptyIndex = new CryptoExchangeProVectorIndex();

  assert.equal(emptyIndex.size, 0);
  assert.deepEqual(emptyIndex.queryTopK([0.5, 0.5, 0.5], 5), []);
  assert.deepEqual(emptyIndex.queryTopK([0.5, 0.5, 0.5], 0), []);
  assert.deepEqual(emptyIndex.queryTopK([0.5, 0.5, 0.5], -3), []);

  // Invalid query vector still throws cleanly
  assert.throws(() => emptyIndex.queryTopK([], 5), RangeError);
  assert.throws(() => emptyIndex.queryTopK('not-a-vector', 5), TypeError);

  // Removing last vector restores empty bounds behavior
  emptyIndex.addVector('temp', [1, 0]);
  assert.equal(emptyIndex.queryTopK([1, 0], 5).length, 1);
  assert.equal(emptyIndex.removeVector('temp'), true);
  assert.equal(emptyIndex.removeVector('temp'), false);
  assert.deepEqual(emptyIndex.queryTopK([1, 0, 0, 0], 5), []);
});

test('high-dimensional queries and default market corpus execute cleanly', () => {
  const index = new CryptoExchangeProVectorIndex();
  for (const item of DEFAULT_MARKET_VECTORS) {
    index.addVector(item.id, item.vector, item.metadata);
  }
  assert.equal(index.size, DEFAULT_MARKET_VECTORS.length);

  const btcQuery = parseVectorInput('0.98, 0.97, 0.91, 0.42, 0.98, 0.96');
  const topBtcPairs = index.queryTopK(btcQuery, 3);
  assert.equal(topBtcPairs.length, 3);
  assert.equal(topBtcPairs[0].id, 'pair-btc-perp');

  const ethQuery = parseVectorInput('0.96, 0.95, 0.90, 0.45, 0.96, 0.95');
  const topEthPairs = index.queryTopK(ethQuery, 3);
  assert.equal(topEthPairs.length, 3);
  assert.equal(topEthPairs[0].id, 'pair-eth-perp');

  // 128-dimensional high-dim vector corpus verification
  const hiDim = new CryptoExchangeProVectorIndex({ dimensions: 128 });
  for (let i = 0; i < 128; i++) {
    const vec = new Float32Array(128);
    vec[i] = 1;
    vec[(i + 1) % 128] = 0.25;
    hiDim.addVector(`hd-${i}`, vec, { idx: i });
  }
  const target = new Float32Array(128);
  target[42] = 1;
  target[43] = 0.25;
  const matches = hiDim.queryTopK(target, 3);
  assert.equal(matches.length, 3);
  assert.equal(matches[0].id, 'hd-42');
  approxEqual(matches[0].cosineSimilarity, 1);
});

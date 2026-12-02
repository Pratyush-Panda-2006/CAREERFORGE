import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SaasLaunchpadVectorIndex,
  DEFAULT_SAAS_DOCUMENTS,
  parseVectorInput,
} from './vector-similarity.js';

const approxEqual = (actual, expected, epsilon = 1e-12) => {
  assert.ok(
    Math.abs(actual - expected) <= epsilon,
    `Expected ${actual} to be within ${epsilon} of ${expected}`
  );
};

test('cosineSimilarity computes exact angles for orthogonal, parallel, inverse, and zero vectors', () => {
  const index = new SaasLaunchpadVectorIndex();

  // Orthogonal vectors (90 deg -> 0)
  assert.equal(index.cosineSimilarity([1, 0, 0], [0, 1, 0]), 0);
  assert.equal(index.cosineSimilarity([2, -3, 0], [3, 2, 5]), 0);

  // Parallel vectors (0 deg -> 1)
  approxEqual(index.cosineSimilarity([1, 2, 3], [2, 4, 6]), 1);
  approxEqual(index.cosineSimilarity(new Float32Array([0.5, 0.5]), new Float64Array([9, 9])), 1);

  // Inverse / antiparallel vectors (180 deg -> -1)
  approxEqual(index.cosineSimilarity([1, -2, 3], [-2, 4, -6]), -1);
  approxEqual(index.cosineSimilarity([0, 4], [0, -10]), -1);

  // 60-degree angle (cos 60° = 0.5)
  approxEqual(index.cosineSimilarity([1, 0], [0.5, Math.sqrt(3) / 2]), 0.5);

  // Zero-magnitude vectors -> 0 without NaN
  assert.equal(index.cosineSimilarity([0, 0, 0], [1, 2, 3]), 0);
  assert.equal(index.cosineSimilarity([1, 2, 3], [0, 0, 0]), 0);

  // Dimension mismatch & type validation
  assert.throws(() => index.cosineSimilarity([1, 2], [1, 2, 3]), RangeError);
  assert.throws(() => index.cosineSimilarity('bad', [1, 2]), TypeError);
});

test('normalizeVector produces unit L2 norm and handles zero vectors safely', () => {
  const index = new SaasLaunchpadVectorIndex();

  const unit2d = index.normalizeVector([3, 4]);
  assert.ok(unit2d instanceof Float64Array);
  approxEqual(unit2d[0], 0.6);
  approxEqual(unit2d[1], 0.8);
  approxEqual(Math.hypot(...unit2d), 1);

  const unit5d = index.normalizeVector([-2, 4, -4, 4, 2]);
  const norm = Math.sqrt(unit5d.reduce((sum, val) => sum + val * val, 0));
  approxEqual(norm, 1);

  const zero = index.normalizeVector([0, 0, 0, 0]);
  assert.deepEqual(Array.from(zero), [0, 0, 0, 0]);

  assert.throws(() => index.normalizeVector([]), RangeError);
  assert.throws(() => index.normalizeVector([1, Number.POSITIVE_INFINITY]), RangeError);
});

test('addVector stores embeddings with metadata, updates existing ids, and enforces dimensionality', () => {
  const index = new SaasLaunchpadVectorIndex();

  const first = index.addVector('doc-a', [3, 4, 0], { category: 'Observability', tier: 'Core' });
  assert.equal(first.id, 'doc-a');
  assert.equal(first.magnitude, 5);
  assert.deepEqual(first.metadata, { category: 'Observability', tier: 'Core' });
  assert.equal(index.size, 1);
  assert.equal(index.dimensions, 3);

  // Updating an existing ID replaces the embedding without inflating size
  index.addVector('doc-a', [0, 5, 0], { category: 'FinOps', tier: 'Scale' });
  assert.equal(index.size, 1);
  assert.deepEqual(index.getVector('doc-a').metadata, { category: 'FinOps', tier: 'Scale' });
  approxEqual(index.getVector('doc-a').normalized[1], 1);

  // Validation guards
  assert.throws(() => index.addVector('doc-bad-dim', [1, 2]), RangeError);
  assert.throws(() => index.addVector('', [1, 2, 3]), TypeError);
  assert.throws(() => index.addVector('doc-nan', [1, Number.NaN, 3]), RangeError);
  assert.throws(() => index.addVector('doc-empty', []), RangeError);
});

test('queryTopK orders results accurately for cosine similarity and euclidean distance', () => {
  const index = new SaasLaunchpadVectorIndex();
  index.addVector('parallel', [2, 0, 0], { title: 'Parallel Match' });
  index.addVector('angled', [1, 1, 0], { title: '45 Degree Match' });
  index.addVector('orthogonal', [0, 5, 0], { title: '90 Degree Orthogonal' });
  index.addVector('inverse', [-3, 0, 0], { title: '180 Degree Inverse' });

  // Cosine descending: parallel (1) > angled (~0.7071) > orthogonal (0) > inverse (-1)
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
  const top2 = index.queryTopK([1, 0, 0], 2);
  assert.deepEqual(
    top2.map((r) => r.id),
    ['parallel', 'angled']
  );

  // Similarity threshold filtering
  const filtered = index.queryTopK([1, 0, 0], 5, { metric: 'cosine', threshold: 0.5 });
  assert.deepEqual(
    filtered.map((r) => r.id),
    ['parallel', 'angled']
  );

  // Euclidean ascending around [1.8, 0, 0]:
  // parallel [2,0,0] -> d=0.2; angled [1,1,0] -> d=sqrt(1.64)~1.28;
  // inverse [-3,0,0] -> d=4.8; orthogonal [0,5,0] -> d=sqrt(28.24)~5.31
  const eucTop = index.queryTopK([1.8, 0, 0], 4, { metric: 'euclidean' });
  assert.deepEqual(
    eucTop.map((r) => r.id),
    ['parallel', 'angled', 'inverse', 'orthogonal']
  );
  approxEqual(eucTop[0].euclideanDistance, 0.2);

  assert.throws(() => index.queryTopK([1, 0, 0], 2, { metric: 'manhattan' }), RangeError);
});

test('empty index and k bounds handling behave safely without throwing', () => {
  const emptyIndex = new SaasLaunchpadVectorIndex();

  assert.equal(emptyIndex.size, 0);
  assert.equal(emptyIndex.dimensions, null);
  assert.deepEqual(emptyIndex.queryTopK([0.4, 0.8, 0.2], 5), []);
  assert.deepEqual(emptyIndex.queryTopK([0.4, 0.8, 0.2], 0), []);
  assert.deepEqual(emptyIndex.queryTopK([0.4, 0.8, 0.2], -4), []);

  // Invalid query vectors and invalid k still throw explicitly
  assert.throws(() => emptyIndex.queryTopK([], 5), RangeError);
  assert.throws(() => emptyIndex.queryTopK('invalid', 5), TypeError);
  assert.throws(() => emptyIndex.queryTopK([1, 2], Number.NaN), RangeError);

  // Removing last vector resets dynamic dimensionality and restores empty bounds behavior
  emptyIndex.addVector('temp-doc', [1, 0]);
  assert.equal(emptyIndex.queryTopK([1, 0], 5).length, 1);
  assert.equal(emptyIndex.removeVector('temp-doc'), true);
  assert.equal(emptyIndex.removeVector('temp-doc'), false);
  assert.equal(emptyIndex.dimensions, null);
  assert.deepEqual(emptyIndex.queryTopK([1, 0, 0, 0], 5), []);
});

test('default SaaS Launchpad corpus and high-dimensional queries execute cleanly', () => {
  const index = new SaasLaunchpadVectorIndex();
  for (const doc of DEFAULT_SAAS_DOCUMENTS) {
    index.addVector(doc.id, doc.vector, doc.metadata);
  }
  assert.equal(index.size, DEFAULT_SAAS_DOCUMENTS.length);

  const ragQuery = parseVectorInput('0.75, 0.50, 0.99, 0.45, 0.38, 0.95, 0.80, 0.50');
  const ragMatches = index.queryTopK(ragQuery, 3);
  assert.equal(ragMatches.length, 3);
  assert.equal(ragMatches[0].id, 'doc-rag-reranker');

  // Verify 128D index works seamlessly
  const highDim = new SaasLaunchpadVectorIndex({ dimensions: 128 });
  const baseVec = Array.from({ length: 128 }, (_, i) => ((i % 7) + 1) / 10);
  highDim.addVector('hd-1', baseVec, { title: '128D Vector' });
  const hdTop = highDim.queryTopK(baseVec, 1);
  assert.equal(hdTop.length, 1);
  approxEqual(hdTop[0].cosineSimilarity, 1);
});

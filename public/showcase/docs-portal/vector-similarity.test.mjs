import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DocsPortalVectorIndex,
  parseVectorInput,
  DEFAULT_DOC_VECTORS,
} from './vector-similarity.js';

const approxEqual = (actual, expected, epsilon = 1e-12) => {
  assert.ok(
    Math.abs(actual - expected) <= epsilon,
    `Expected ${actual} to be within ${epsilon} of ${expected}`
  );
};

test('cosineSimilarity verifies exact angles: orthogonal, parallel, inverse, 60-deg, and zero vectors', () => {
  const index = new DocsPortalVectorIndex();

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
  const index = new DocsPortalVectorIndex();

  const unit2D = index.normalizeVector([3, 4]);
  approxEqual(unit2D[0], 0.6);
  approxEqual(unit2D[1], 0.8);
  approxEqual(Math.hypot(...unit2D), 1);

  const highDim = index.normalizeVector([-2, 4, -4, 4, 2]);
  const normMag = Math.sqrt(highDim.reduce((sum, v) => sum + v * v, 0));
  approxEqual(normMag, 1);

  const zeroNorm = index.normalizeVector([0, 0, 0, 0]);
  assert.deepEqual(Array.from(zeroNorm), [0, 0, 0, 0]);

  const typedNorm = DocsPortalVectorIndex.normalizeVector(new Float32Array([0, 5, 12]));
  approxEqual(typedNorm[1], 5 / 13, 1e-6);
  approxEqual(typedNorm[2], 12 / 13, 1e-6);
});

test('euclideanDistance calculates exact L2 distance and validates matching dimensions', () => {
  const index = new DocsPortalVectorIndex();

  assert.equal(index.euclideanDistance([2, 5, 9], [2, 5, 9]), 0);
  assert.equal(index.euclideanDistance([0, 0], [3, 4]), 5);
  approxEqual(index.euclideanDistance([1, 2, 3], [4, 6, 3]), 5);
  assert.throws(() => index.euclideanDistance([1, 2], [1, 2, 3]), RangeError);
});

test('addVector stores doc embeddings with metadata, supports updates, and enforces dimensionality', () => {
  const index = new DocsPortalVectorIndex();

  const metaInput = {
    title: 'Authentication & OAuth2 Scopes',
    category: 'SECURITY',
  };
  const stored = index.addVector('doc-auth-1', [3, 4, 0], metaInput);
  assert.equal(stored.id, 'doc-auth-1');
  assert.equal(stored.magnitude, 5);
  assert.deepEqual(stored.metadata, metaInput);
  assert.equal(index.size, 1);
  assert.equal(index.dimensions, 3);

  // Mutating caller metadata object does not mutate stored entry
  metaInput.category = 'MUTATED';
  assert.equal(index.getVector('doc-auth-1').metadata.category, 'SECURITY');

  // Upsert overwrites without duplicating count
  index.addVector('doc-auth-1', [0, 6, 0], {
    title: 'Authentication & OAuth2 v2',
    category: 'CORE API',
  });
  assert.equal(index.size, 1);
  assert.deepEqual(index.getVector('doc-auth-1').metadata, {
    title: 'Authentication & OAuth2 v2',
    category: 'CORE API',
  });

  // Invalid inputs & mismatched dimensions throw
  assert.throws(() => index.addVector('wrong-dim', [1, 2]), RangeError);
  assert.throws(() => index.addVector('', [1, 2, 3]), TypeError);
  assert.throws(() => index.addVector('bad-meta', [1, 2, 3], 'invalid'), TypeError);
  assert.throws(() => index.addVector('nan-vec', [1, Number.NaN, 3]), RangeError);
  assert.throws(() => index.addVector('inf-vec', [1, Number.POSITIVE_INFINITY, 3]), RangeError);
  assert.throws(() => index.addVector('empty-vec', []), RangeError);
});

test('queryTopK returns accurately ordered nearest neighbors for cosine and euclidean metrics', () => {
  const index = new DocsPortalVectorIndex();
  index.addVector('parallel', [2, 0, 0], { title: 'Parallel Doc' });
  index.addVector('angled-45', [1, 1, 0], { title: '45-Deg Doc' });
  index.addVector('orthogonal', [0, 5, 0], { title: 'Orthogonal Doc' });
  index.addVector('inverse', [-3, 0, 0], { title: 'Inverse Doc' });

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

  // maxDistance filtering on Euclidean queries
  const eucMaxDist = index.queryTopK([1.8, 0, 0], 4, { metric: 'euclidean', maxDistance: 1.5 });
  assert.deepEqual(
    eucMaxDist.map((r) => r.id),
    ['parallel', 'angled-45']
  );
});

test('empty index and k bounds handling return empty arrays without throwing', () => {
  const emptyIndex = new DocsPortalVectorIndex();

  assert.equal(emptyIndex.size, 0);
  assert.deepEqual(emptyIndex.queryTopK([0.5, 0.5, 0.5], 5), []);
  assert.deepEqual(emptyIndex.queryTopK([0.5, 0.5, 0.5], 0), []);
  assert.deepEqual(emptyIndex.queryTopK([0.5, 0.5, 0.5], -2), []);

  assert.throws(() => emptyIndex.queryTopK([], 5), RangeError);
  assert.throws(() => emptyIndex.queryTopK('invalid', 5), TypeError);
  assert.throws(() => emptyIndex.queryTopK([1, 2, 3], Number.NaN), RangeError);

  emptyIndex.addVector('temp-doc', [1, 0]);
  assert.equal(emptyIndex.queryTopK([1, 0], 5).length, 1);
  assert.equal(emptyIndex.removeVector('temp-doc'), true);
  assert.equal(emptyIndex.removeVector('temp-doc'), false);
  // After removing all entries on an unfixed index, querying with a different dimension returns []
  assert.deepEqual(emptyIndex.queryTopK([1, 0, 0, 0], 5), []);
});

test('default Docs Portal corpus, parseVectorInput, and 256D high-dim queries work accurately', () => {
  const index = new DocsPortalVectorIndex();
  for (const item of DEFAULT_DOC_VECTORS) {
    index.addVector(item.id, item.vector, item.metadata);
  }
  assert.equal(index.size, DEFAULT_DOC_VECTORS.length);

  const sseQuery = parseVectorInput('[0.28, 0.68, 0.98; 0.46 0.31, 0.72]');
  const topDocs = index.queryTopK(sseQuery, 3);
  assert.equal(topDocs.length, 3);
  assert.equal(topDocs[0].id, 'doc-sse-streaming');
  approxEqual(topDocs[0].cosineSimilarity, 1);

  assert.throws(() => parseVectorInput(''), RangeError);
  assert.throws(() => parseVectorInput('0.1, bad, 0.3'), RangeError);
  assert.throws(() => parseVectorInput(123), TypeError);

  // 256-dimensional high-dim vector index verification
  const hiDim = new DocsPortalVectorIndex({ dimensions: 256 });
  for (let i = 0; i < 200; i++) {
    const vec = new Float32Array(256);
    vec[i] = 1;
    vec[(i + 1) % 256] = 0.25;
    hiDim.addVector(`doc-hd-${i}`, vec, { sectionIndex: i });
  }

  const target = new Float32Array(256);
  target[42] = 1;
  target[43] = 0.25;
  const t0 = performance.now();
  const matches = hiDim.queryTopK(target, 3);
  const elapsedMs = performance.now() - t0;

  assert.equal(matches.length, 3);
  assert.equal(matches[0].id, 'doc-hd-42');
  approxEqual(matches[0].cosineSimilarity, 1);
  assert.ok(elapsedMs < 20, `Expected fast 256D query, got ${elapsedMs}ms`);
});

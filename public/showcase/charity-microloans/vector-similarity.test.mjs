import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CharityMicroloansVectorIndex } from './vector-similarity.js';

// ---------------------------
// Helper: create a vector index with known data
// ---------------------------

function makeIndex() {
  const idx = new CharityMicroloansVectorIndex();

  // 2D vectors for easy verification
  idx.addVector('a', [1, 0], { label: 'x-axis' });
  idx.addVector('b', [0, 1], { label: 'y-axis' });
  idx.addVector('c', [1, 1], { label: '45-degree' });
  idx.addVector('d', [-1, -1], { label: 'inverse-45' });

  return idx;
}

// ---------------------------
// Cosine similarity angle correctness
// ---------------------------

test('cosine similarity: parallel vectors (angle 0°, similarity = 1)', () => {
  const idx = new CharityMicroloansVectorIndex();
  const sim = idx.cosineSimilarity([3, 0], [5, 0]);
  assert.equal(sim, 1, 'parallel positive vectors should have similarity 1');
});

test('cosine similarity: inverse vectors (angle 180°, similarity = -1)', () => {
  const idx = new CharityMicroloansVectorIndex();
  const sim = idx.cosineSimilarity([1, 2], [-1, -2]);
  assert.equal(sim, -1, 'inverse vectors should have similarity -1');
});

test('cosine similarity: orthogonal vectors (angle 90°, similarity = 0)', () => {
  const idx = new CharityMicroloansVectorIndex();
  const sim = idx.cosineSimilarity([1, 0], [0, 1]);
  assert.equal(sim, 0, 'orthogonal vectors should have similarity 0');
});

test('cosine similarity: identical vectors', () => {
  const idx = new CharityMicroloansVectorIndex();
  const sim = idx.cosineSimilarity([2, 3, -1], [2, 3, -1]);
  assert.equal(sim, 1, 'identical vectors should have similarity 1');
});

test('cosine similarity: 3D vectors at known angle', () => {
  const idx = new CharityMicroloansVectorIndex();
  // v1 = (1, 2, 3), v2 = (2, 4, 6) = 2 * v1 => parallel, sim = 1
  const sim = idx.cosineSimilarity([1, 2, 3], [2, 4, 6]);
  assert.equal(sim, 1, 'scalar multiples should have similarity 1');
});

// ---------------------------
// Vector normalization / magnitude
// ---------------------------

test('cosine similarity handles unit vectors', () => {
  const idx = new CharityMicroloansVectorIndex();
  // Both vectors are already unit length: ||(1,0)|| = 1
  const sim = idx.cosineSimilarity([1, 0], [0, 1]);
  assert.equal(sim, 0);
});

test('cosine similarity: non-unit vectors reduce correctly', () => {
  const idx = new CharityMicroloansVectorIndex();
  // [3, 0] has mag 3, [0, 4] has mag 4, dot = 0 => sim = 0
  const sim = idx.cosineSimilarity([3, 0], [0, 4]);
  assert.equal(sim, 0);
});

// ---------------------------
// queryTopK ranking ordering
// ---------------------------

test('queryTopK returns results sorted by cosine similarity (highest first)', () => {
  const idx = makeIndex();
  // query is [1, 0] which is the x-axis: similar to 'a' (sim=1), less similar to 'c' (sim≈0.707), orthogonal to 'b' (sim=0)
  const results = idx.queryTopK([1, 0], 3, { metric: 'cosine' });
  assert.equal(results.length, 3);
  // Order should be: a (sim=1), c (sim=1/sqrt(2)≈0.707), b (sim=0)
  assert.equal(results[0].id, 'a', ' highest similarity should be first');
  assert.equal(results[1].id, 'c', 'second should be c');
  assert.equal(results[2].id, 'b', 'third should be b');
  // Verify similarity ordering
  assert.ok(results[0].similarity >= results[1].similarity, 'similarity should be non-increasing');
  assert.ok(results[1].similarity >= results[2].similarity, 'similarity should be non-increasing');
});

test('queryTopK k=1 returns only the nearest neighbor', () => {
  const idx = makeIndex();
  const results = idx.queryTopK([1, 0], 1, { metric: 'cosine' });
  assert.equal(results.length, 1);
  assert.equal(results[0].id, 'a');
});

test('queryTopK respects k larger than index size', () => {
  const idx = makeIndex();
  const results = idx.queryTopK([1, 0], 100, { metric: 'cosine' });
  assert.equal(results.length, 4); // only 4 non-zero vectors
});

test('queryTopK with Euclidean metric', () => {
  const idx = makeIndex();
  // query [1, 0]: distances to a=[1,0]=0, b=[0,1]=sqrt(2), c=[1,1]=1, d=[-1,-1]=sqrt(5)
  const results = idx.queryTopK([1, 0], 4, { metric: 'euclidean' });
  assert.equal(results.length, 4);
  // Closest: a (dist=0), c (dist=1), b (dist=sqrt(2)≈1.414), d (dist=sqrt(5)≈2.236)
  assert.equal(results[0].id, 'a');
  assert.equal(results[1].id, 'c');
  assert.equal(results[2].id, 'b');
  assert.equal(results[3].id, 'd');
});

// ---------------------------
// Empty index / bounds handling
// ---------------------------

test('queryTopK on empty index returns empty array', () => {
  const idx = new CharityMicroloansVectorIndex();
  const results = idx.queryTopK([1, 0], 5, { metric: 'cosine' });
  assert.deepEqual(results, []);
});

test('queryTopK with k=0 returns empty array', () => {
  const idx = makeIndex();
  const results = idx.queryTopK([1, 0], 0, { metric: 'cosine' });
  assert.deepEqual(results, []);
});

test('queryTopK with k<0 returns empty array', () => {
  const idx = makeIndex();
  const results = idx.queryTopK([1, 0], -5, { metric: 'cosine' });
  assert.deepEqual(results, []);
});

test('cosineSimilarity throws on zero-magnitude vector', () => {
  const idx = new CharityMicroloansVectorIndex();
  assert.throws(
    () => idx.cosineSimilarity([0, 0], [1, 1]),
    /zero-magnitude/i,
    'should throw on zero vector',
  );
});

test('cosineSimilarity throws on dimension mismatch', () => {
  const idx = new CharityMicroloansVectorIndex();
  assert.throws(
    () => idx.cosineSimilarity([1, 2, 3], [1, 2]),
    /dimension mismatch/i,
    'should throw on dimension mismatch',
  );
});

test('queryTopK threshold filter with cosine metric', () => {
  const idx = new CharityMicroloansVectorIndex();
  idx.addVector('high-sim', [1, 0], { score: 10 });
  idx.addVector('low-sim', [0, 1], { score: 20 });
  // query [1, 0] has sim=1 with high-sim and sim=0 with low-sim
  const results = idx.queryTopK([1, 0], 10, { metric: 'cosine', threshold: 0.5 });
  const ids = results.map((r) => r.id);
  assert.ok(ids.includes('high-sim'), 'should include high-sim vector');
  assert.ok(!ids.includes('low-sim'), 'should exclude low-sim vector below threshold');
});

test('queryTopK threshold filter with Euclidean metric', () => {
  const idx = new CharityMicroloansVectorIndex();
  idx.addVector('close', [1, 0], { score: 10 });
  idx.addVector('far', [10, 10], { score: 20 });
  // query [1, 0]: close has dist=0, far has dist=sqrt(200)≈14.14
  const results = idx.queryTopK([1, 0], 10, { metric: 'euclidean', threshold: 0.5 });
  const ids = results.map((r) => r.id);
  assert.ok(ids.includes('close'), 'should include close vector');
});

// ---------------------------
// Edge cases
// ---------------------------

test('queryTopK with duplicate IDs adds separate entries', () => {
  const idx = new CharityMicroloansVectorIndex();
  idx.addVector('v1', [1, 0], { m: 1 });
  idx.addVector('v1', [0, 1], { m: 2 }); // same id, different vector
  const results = idx.queryTopK([1, 0], 5, { metric: 'cosine' });
  // Both entries should appear; the query vector [1,0] has sim=1 with first, sim=0 with second
  assert.equal(results.length, 2, 'duplicate IDs should both be queryable');
});

// Run the test: run with `node vector-similarity.test.mjs`
console.log('All tests defined in vector-similarity.test.mjs');
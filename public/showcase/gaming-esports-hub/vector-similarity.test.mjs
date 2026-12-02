import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GamingEsportsHubVectorIndex,
  ESPORTS_EMBEDDING_PRESETS,
  parseVectorInput
} from './vector-similarity.js';

const APPROX_EPS = 1e-10;

function assertApprox(actual, expected, eps = APPROX_EPS) {
  assert.ok(
    Math.abs(actual - expected) <= eps,
    `Expected ${actual} to be within ${eps} of ${expected}`
  );
}

test('GamingEsportsHubVectorIndex - computes exact cosine angles (parallel, orthogonal, inverse, acute)', () => {
  const index = new GamingEsportsHubVectorIndex();

  // Parallel (identical and positively scaled)
  assertApprox(index.cosineSimilarity([1, 2, 3], [1, 2, 3]), 1);
  assertApprox(index.cosineSimilarity([1, 2, 3], [5, 10, 15]), 1);

  // Orthogonal (90 degrees)
  assertApprox(index.cosineSimilarity([1, 0, 0], [0, 1, 0]), 0);
  assertApprox(index.cosineSimilarity([1, 2, -3], [3, 0, 1]), 0);

  // Inverse / anti-parallel (180 degrees)
  assertApprox(index.cosineSimilarity([3, -4, 5], [-3, 4, -5]), -1);
  assertApprox(index.cosineSimilarity([1, 1], [-4, -4]), -1);

  // Known 60-degree angle -> cos(60deg) = 0.5
  assertApprox(index.cosineSimilarity([1, 0], [1, Math.sqrt(3)]), 0.5);

  // Known 45-degree angle -> cos(45deg) = sqrt(2) / 2
  assertApprox(index.cosineSimilarity([1, 0], [1, 1]), Math.SQRT1_2);

  // Zero-magnitude vector safely yields 0 without NaN
  assert.equal(index.cosineSimilarity([0, 0, 0], [1, 2, 3]), 0);
  assert.equal(index.cosineSimilarity([1, 2, 3], [0, 0, 0]), 0);
});

test('GamingEsportsHubVectorIndex - normalizes vectors to unit L2 length and handles zero vectors', () => {
  const index = new GamingEsportsHubVectorIndex();

  const unit = index.normalizeVector([3, 4]);
  assertApprox(unit[0], 0.6);
  assertApprox(unit[1], 0.8);
  assertApprox(index.vectorNorm(unit), 1);

  const highDim = index.normalizeVector([2, -2, 1, -4, 0, 2]);
  assertApprox(index.vectorNorm(highDim), 1);
  assertApprox(index.cosineSimilarity([2, -2, 1, -4, 0, 2], highDim), 1);

  const zeroNorm = index.normalizeVector([0, 0, 0, 0]);
  assert.deepEqual(zeroNorm, [0, 0, 0, 0]);
});

test('GamingEsportsHubVectorIndex - computes exact Euclidean distance', () => {
  const index = new GamingEsportsHubVectorIndex();

  assertApprox(index.euclideanDistance([1, 2, 3], [1, 2, 3]), 0);
  assertApprox(index.euclideanDistance([0, 0], [3, 4]), 5);
  assertApprox(
    index.euclideanDistance([1, -2, 3], [4, 2, 3]),
    index.euclideanDistance([4, 2, 3], [1, -2, 3])
  );
});

test('GamingEsportsHubVectorIndex - validates vector dimensions, numeric inputs, and upserts', () => {
  const index = new GamingEsportsHubVectorIndex();

  const inserted = index.addVector('player-1', [0.8, 0.6, 0.2], { role: 'Duelist' });
  assert.equal(inserted.id, 'player-1');
  assert.equal(inserted.dimensions, 3);
  assert.equal(index.size, 1);
  assert.equal(index.dimensions, 3);

  // Updating an existing ID replaces in-place without duplicating size
  index.addVector('player-1', [0.9, 0.1, 0.0], { role: 'IGL' });
  assert.equal(index.size, 1);
  assert.equal(index.getVector('player-1').metadata.role, 'IGL');

  // Dimension mismatch throws RangeError
  assert.throws(() => index.addVector('bad-dim', [1, 2]), RangeError);

  // Invalid numeric coordinates throw
  assert.throws(() => index.addVector('bad-nan', [1, Number.NaN, 0]), TypeError);
  assert.throws(() => index.addVector('bad-inf', [1, Number.POSITIVE_INFINITY, 0]), TypeError);

  // Empty ID or empty vector throws
  assert.throws(() => index.addVector('   ', [1, 2, 3]), TypeError);
  assert.throws(() => index.addVector('empty-vec', []), RangeError);

  // Removal works cleanly
  assert.equal(index.removeVector('player-1'), true);
  assert.equal(index.removeVector('player-1'), false);
  assert.equal(index.size, 0);
});

test('GamingEsportsHubVectorIndex - ranks Top-K nearest neighbors accurately for Cosine and Euclidean metrics', () => {
  const index = new GamingEsportsHubVectorIndex({ dimensions: 3 });

  index.addVector('parallel', [2, 0, 0], { label: 'Exact Direction' });
  index.addVector('acute', [1, 1, 0], { label: '45deg Offset' });
  index.addVector('orthogonal', [0, 1, 0], { label: '90deg Orthogonal' });
  index.addVector('inverse', [-1, 0, 0], { label: '180deg Opposite' });
  index.addVector('close-l2', [1.05, 0.05, 0], { label: 'Very Close L2' });

  const cosineTop3 = index.queryTopK([1, 0, 0], 3, { metric: 'cosine' });
  assert.equal(cosineTop3.length, 3);
  assert.equal(cosineTop3[0].id, 'parallel');
  assertApprox(cosineTop3[0].cosineSimilarity, 1);
  assert.equal(cosineTop3[1].id, 'close-l2');
  assert.equal(cosineTop3[2].id, 'acute');
  assertApprox(cosineTop3[2].cosineSimilarity, Math.SQRT1_2);

  // Strict monotonic cosine ordering across all 5 entries
  const cosineAll = index.queryTopK([1, 0, 0], 5, { metric: 'cosine' });
  assert.deepEqual(
    cosineAll.map((r) => r.id),
    ['parallel', 'close-l2', 'acute', 'orthogonal', 'inverse']
  );
  assertApprox(cosineAll[3].cosineSimilarity, 0);
  assertApprox(cosineAll[4].cosineSimilarity, -1);

  // Euclidean favors geometric proximity ([1.05, 0.05, 0] is closer to [1, 0, 0] than [2, 0, 0]);
  // 'acute' [1,1,0] and 'parallel' [2,0,0] both sit at L2 distance 1.0 and tie-break by id.
  const euclideanTop3 = index.queryTopK([1, 0, 0], 3, { metric: 'euclidean' });
  assert.deepEqual(
    euclideanTop3.map((r) => r.id),
    ['close-l2', 'acute', 'parallel']
  );
  assertApprox(euclideanTop3[0].euclideanDistance, Math.hypot(0.05, 0.05));
  assertApprox(euclideanTop3[1].euclideanDistance, 1);
  assertApprox(euclideanTop3[2].euclideanDistance, 1);
});

test('GamingEsportsHubVectorIndex - enforces similarity threshold filtering', () => {
  const index = new GamingEsportsHubVectorIndex({ dimensions: 2 });
  index.addVector('a', [1, 0]);
  index.addVector('b', [1, 1]); // cos = ~0.7071
  index.addVector('c', [0, 1]); // cos = 0
  index.addVector('d', [-1, 0]); // cos = -1

  const filtered = index.queryTopK([1, 0], 10, { metric: 'cosine', threshold: 0.7 });
  assert.deepEqual(filtered.map((r) => r.id), ['a', 'b']);

  const strictFiltered = index.queryTopK([1, 0], 10, { metric: 'cosine', threshold: 0.99 });
  assert.deepEqual(strictFiltered.map((r) => r.id), ['a']);
});

test('GamingEsportsHubVectorIndex - handles empty index and k boundary values safely', () => {
  const emptyIndex = new GamingEsportsHubVectorIndex();

  assert.deepEqual(emptyIndex.queryTopK([1, 2, 3], 5), []);
  assert.equal(emptyIndex.getLastQueryMetrics().scannedCount, 0);

  const index = new GamingEsportsHubVectorIndex({ dimensions: 2 });
  index.addVector('v1', [1, 0]);
  index.addVector('v2', [0, 1]);

  // k <= 0 returns empty array cleanly
  assert.deepEqual(index.queryTopK([1, 0], 0), []);
  assert.deepEqual(index.queryTopK([1, 0], -5), []);

  // k larger than index size clamps cleanly to index.size without undefined slots
  const overshot = index.queryTopK([1, 0], 100);
  assert.equal(overshot.length, 2);
  assert.deepEqual(overshot.map((r) => r.rank), [1, 2]);

  // Query with wrong dimensionality throws RangeError
  assert.throws(() => index.queryTopK([1, 0, 0], 2), RangeError);
});

test('GamingEsportsHubVectorIndex - executes high-dimensional 64D Top-K query accurately and fast', () => {
  const dim = 64;
  const index = new GamingEsportsHubVectorIndex({ dimensions: dim });

  for (let i = 0; i < 500; i += 1) {
    const vec = Array.from({ length: dim }, (_, d) => Math.sin((i + 1) * (d + 1) * 0.13));
    index.addVector(`doc-${i}`, vec, { idx: i });
  }

  const target = Array.from({ length: dim }, (_, d) => Math.sin(42 * (d + 1) * 0.13));
  // doc-41 has i=41 -> (i+1)=42, so exact match!
  const results = index.queryTopK(target, 5, { metric: 'cosine' });
  const metrics = index.getLastQueryMetrics();

  assert.equal(results.length, 5);
  assert.equal(results[0].id, 'doc-41');
  assertApprox(results[0].cosineSimilarity, 1);
  assert.equal(metrics.scannedCount, 500);
  assert.ok(metrics.durationMs < 50, `Expected fast query, took ${metrics.durationMs}ms`);
});

test('Esports presets and parseVectorInput helper behave consistently', () => {
  const index = new GamingEsportsHubVectorIndex({ dimensions: 8 });
  for (const preset of ESPORTS_EMBEDDING_PRESETS) {
    index.addVector(preset.id, preset.vector, preset.metadata);
  }

  const parsedCsv = parseVectorInput('0.95, 0.92, 0.58, 0.84, 0.62, 0.74, 0.98, 0.76', 8);
  const parsedJson = parseVectorInput('[0.95, 0.92, 0.58, 0.84, 0.62, 0.74, 0.98, 0.76]', 8);
  assert.deepEqual(parsedCsv, parsedJson);

  const top = index.queryTopK(parsedCsv, 1);
  assert.equal(top[0].id, 'pro-tenz-duelist');
  assertApprox(top[0].cosineSimilarity, 1);
});

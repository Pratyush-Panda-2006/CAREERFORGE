import test from 'node:test';
import assert from 'node:assert/strict';
import { SaasLaunchpadVectorIndex } from './vector-similarity.js';

const closeTo = (actual, expected, tolerance = 1e-12) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not within ${tolerance} of ${expected}`);

test('cosine similarity returns exact parallel, orthogonal, and inverse scores', () => {
  const index = new SaasLaunchpadVectorIndex();
  closeTo(index.cosineSimilarity([1, 0], [5, 0]), 1);
  closeTo(index.cosineSimilarity([1, 0], [0, 7]), 0);
  closeTo(index.cosineSimilarity([1, 0], [-3, 0]), -1);
});

test('indexed vectors preserve source values and provide normalized copies', () => {
  const index = new SaasLaunchpadVectorIndex({ dimensions: 3 });
  const source = [3, 4, 0];
  index.addVector('a', source, { title: 'A' });
  source[0] = 99;
  const stored = index.getVector('a');
  assert.deepEqual(stored.vector, [3, 4, 0]);
  closeTo(stored.normalizedVector[0], 0.6);
  closeTo(stored.normalizedVector[1], 0.8);
  closeTo(Math.hypot(...stored.normalizedVector), 1);
});

test('Top-K cosine ranking is descending and Euclidean ranking is ascending', () => {
  const index = new SaasLaunchpadVectorIndex({ dimensions: 2 });
  index.addVector('far', [-1, 0], { title: 'Far' });
  index.addVector('orthogonal', [0, 2], { title: 'Orthogonal' });
  index.addVector('near', [1.1, 0.1], { title: 'Near' });
  assert.deepEqual(index.queryTopK([1, 0], 2).map((item) => item.id), ['near', 'orthogonal']);
  assert.deepEqual(index.queryTopK([1, 0], 3, { metric: 'euclidean' }).map((item) => item.id), ['near', 'far', 'orthogonal']);
});

test('query threshold filters similarity minimum or distance maximum', () => {
  const index = new SaasLaunchpadVectorIndex({ dimensions: 2 });
  index.addVector('parallel', [1, 0]);
  index.addVector('diagonal', [1, 1]);
  index.addVector('opposite', [-1, 0]);
  assert.deepEqual(index.queryTopK([1, 0], 5, { threshold: 0.8 }).map((item) => item.id), ['parallel']);
  assert.deepEqual(index.queryTopK([1, 0], 5, { metric: 'euclidean', threshold: 1.5 }).map((item) => item.id), ['parallel', 'diagonal']);
});

test('zero vectors have safe cosine semantics and deterministic distance', () => {
  const index = new SaasLaunchpadVectorIndex({ dimensions: 2 });
  index.addVector('zero', [0, 0]);
  closeTo(index.cosineSimilarity([0, 0], [1, 1]), 0);
  closeTo(index.euclideanDistance([0, 0], [3, 4]), 5);
  assert.deepEqual(index.getVector('zero').normalizedVector, [0, 0]);
});

test('empty index and k bounds are handled without invalid results', () => {
  const index = new SaasLaunchpadVectorIndex();
  assert.deepEqual(index.queryTopK([1, 2], 3), []);
  assert.deepEqual(index.queryTopK([1, 2], 0), []);
  assert.throws(() => index.queryTopK([1], -1), RangeError);
  assert.throws(() => index.queryTopK([1], 1.2), RangeError);
});

test('invalid dimensions, duplicate ids, and non-finite vectors are rejected', () => {
  const index = new SaasLaunchpadVectorIndex({ dimensions: 2 });
  assert.throws(() => index.addVector('bad', [1]), RangeError);
  assert.throws(() => index.addVector('bad', [1, Number.NaN]), TypeError);
  index.addVector('ok', [1, 2]);
  assert.throws(() => index.addVector('ok', [2, 3]), /already exists/);
  assert.throws(() => index.queryTopK([1, 2, 3], 1), RangeError);
});

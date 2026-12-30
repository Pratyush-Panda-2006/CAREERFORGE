import test from 'node:test';
import assert from 'node:assert/strict';
import { AgencyStudioVectorIndex as VectorIndex } from './vector-similarity.js';

test('cosine similarity returns parallel, orthogonal and inverse angles', () => {
  const index = new VectorIndex();
  assert.equal(index.cosineSimilarity([1, 0], [8, 0]), 1);
  assert.equal(index.cosineSimilarity([1, 0], [0, 1]), 0);
  assert.equal(index.cosineSimilarity([1, 0], [-2, 0]), -1);
});

test('normalizes stored vectors and does not expose mutable index data', () => {
  const index = new VectorIndex();
  const vector = [3, 4];
  const metadata = { title: 'Guide' };
  index.addVector('a', vector, metadata);
  vector[0] = 900;
  metadata.title = 'Changed';
  const stored = index.getVectors()[0];
  assert.deepEqual(stored.vector, [0.6, 0.8]);
  assert.equal(stored.metadata.title, 'Guide');
  stored.vector[0] = 0;
  assert.deepEqual(index.getVectors()[0].vector, [0.6, 0.8]);
});

test('cosine and Euclidean top-K ordering returns closest documents first', () => {
  const index = new VectorIndex();
  index.addVector('parallel', [10, 0], { title: 'Parallel' });
  index.addVector('near', [1, 0.2], { title: 'Near' });
  index.addVector('orthogonal', [0, 4], { title: 'Orthogonal' });
  index.addVector('inverse', [-1, 0], { title: 'Inverse' });
  assert.deepEqual(index.queryTopK([1, 0], 3).map(x => x.id), ['parallel', 'near', 'orthogonal']);
  assert.deepEqual(index.queryTopK([1, 0], 3, 'euclidean').map(x => x.id),
    ['parallel', 'near', 'orthogonal']);
  assert.equal(index.queryTopK([1, 0], 3)[0].score, 1);
});

test('empty index supports valid bounded queries and rejects invalid dimensions', () => {
  const index = new VectorIndex();
  assert.deepEqual(index.queryTopK([1, 2], 5), []);
  assert.deepEqual(index.queryTopK([1, 2], 0), []);
  assert.equal(index.size, 0);
  index.addVector('x', [1, 2], {});
  assert.throws(() => index.addVector('y', [1], {}), RangeError);
  assert.throws(() => index.queryTopK([1, 2, 3], 1), RangeError);
});

test('validates zero vectors, duplicate identifiers, metadata and query bounds', () => {
  const index = new VectorIndex();
  assert.throws(() => index.addVector('zero', [0, 0]), RangeError);
  index.addVector('one', [1, 0]);
  assert.throws(() => index.addVector('one', [0, 1]), RangeError);
  assert.throws(() => index.addVector('bad', [1, 0], []), TypeError);
  assert.throws(() => index.queryTopK([1, 0], -1), RangeError);
  assert.throws(() => index.queryTopK([1, 0], 1, 'manhattan'), TypeError);
  assert.throws(() => index.cosineSimilarity([1, 2], [1]), RangeError);
});

test('Euclidean distance uses original coordinates for direct calculations', () => {
  const index = new VectorIndex();
  assert.equal(index.euclideanDistance([0, 0], [3, 4]), 5);
});
